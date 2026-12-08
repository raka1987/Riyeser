"""Stocktake (POS 2.13.0, Phase 5.1 d): a count at one location, the whole location or only some items.

When counting starts the stocktake remembers where the stock movements were up to (a snapshot). Selling and
receiving can carry on during the count. When the count is approved, the difference for each item is
    variance = counted - what was there when counting started
and the stock is moved by exactly that, so sales made during the count still count:
    120 there at the start, 118 counted, 3 sold meanwhile -> 117 now, variance -2 -> 115.
Each difference can have a reason. Someone with Full access to Stock approves it (administrators always; someone with
Full approves their own count in the same step); until then a submitted count changes nothing. An approved stocktake,
its lines and its adjustments can't be changed afterwards (the database refuses it).
"""
from .db import audit, write_txn
from .ledger import PostingError, stock_adjust, settle_stock_rounding
from . import locations as LOC

STATUS = {"counting": "Counting", "submitted": "Waiting for approval", "approved": "Approved", "cancelled": "Cancelled"}
REASONS = ["Count difference", "Damaged", "Theft or loss", "Expired", "Not recorded when received",
           "Not recorded when sold", "Counted wrong before", "Other"]


def ensure_schema(db):
    db.execute("""CREATE TABLE IF NOT EXISTS stocktakes (
        id INTEGER PRIMARY KEY, location_id INTEGER REFERENCES stock_locations(id),
        scope TEXT NOT NULL DEFAULT 'partial',                  -- full: every item must be counted; partial: some
        status TEXT NOT NULL DEFAULT 'counting',                -- counting, submitted, approved, cancelled
        snapshot_move_id INTEGER NOT NULL DEFAULT 0,            -- stock_movements up to here were in the count
        date TEXT, note TEXT,
        started_by INTEGER REFERENCES users(id), started_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        submitted_by INTEGER REFERENCES users(id), submitted_at TEXT,
        approved_by INTEGER REFERENCES users(id), approved_at TEXT)""")
    db.execute("""CREATE TABLE IF NOT EXISTS stocktake_lines (
        id INTEGER PRIMARY KEY, stocktake_id INTEGER NOT NULL REFERENCES stocktakes(id),
        item_id INTEGER NOT NULL REFERENCES items(id),
        expected REAL NOT NULL,          -- there when counting started
        counted REAL NOT NULL,
        variance REAL NOT NULL,          -- counted - expected
        moved_since REAL,                -- sold, received or moved there during the count (at approval)
        reason TEXT, entry_id INTEGER REFERENCES journal_entries(id),
        UNIQUE (stocktake_id, item_id))""")
    # once approved, a stocktake and its lines stay as they are
    db.execute("""CREATE TRIGGER IF NOT EXISTS stocktake_locked BEFORE UPDATE ON stocktakes
        WHEN OLD.status IN ('approved', 'cancelled')
        BEGIN SELECT RAISE(ABORT, 'An approved stocktake can''t be changed.'); END""")
    db.execute("""CREATE TRIGGER IF NOT EXISTS stocktake_no_delete BEFORE DELETE ON stocktakes
        WHEN OLD.status = 'approved'
        BEGIN SELECT RAISE(ABORT, 'An approved stocktake can''t be deleted.'); END""")
    db.execute("""CREATE TRIGGER IF NOT EXISTS stocktake_lines_locked BEFORE UPDATE ON stocktake_lines
        WHEN (SELECT status FROM stocktakes WHERE id=OLD.stocktake_id) = 'approved'
        BEGIN SELECT RAISE(ABORT, 'An approved stocktake can''t be changed.'); END""")
    db.execute("""CREATE TRIGGER IF NOT EXISTS stocktake_lines_no_delete BEFORE DELETE ON stocktake_lines
        WHEN (SELECT status FROM stocktakes WHERE id=OLD.stocktake_id) = 'approved'
        BEGIN SELECT RAISE(ABORT, 'An approved stocktake can''t be changed.'); END""")
    db.execute("""CREATE TRIGGER IF NOT EXISTS stocktake_lines_no_insert BEFORE INSERT ON stocktake_lines
        WHEN (SELECT status FROM stocktakes WHERE id=NEW.stocktake_id) IN ('approved', 'cancelled')
        BEGIN SELECT RAISE(ABORT, 'An approved stocktake can''t be changed.'); END""")


def _last_move(db):
    return db.execute("SELECT COALESCE(MAX(id),0) FROM stock_movements").fetchone()[0]


def start(db, location_id, user):
    """The open count at this location (one at a time), or a new one with its snapshot taken now."""
    loc = LOC.resolve(db, location_id)
    r = db.execute("SELECT * FROM stocktakes WHERE location_id=? AND status='counting' ORDER BY id DESC",
                   (loc,)).fetchone()
    if r:
        return r
    write_txn(db)
    sid = db.execute("INSERT INTO stocktakes (location_id, snapshot_move_id, started_by) VALUES (?,?,?)",
                     (loc, _last_move(db), user["id"])).lastrowid
    audit(db, "stocktake_start", f"#{sid} at {LOC.name_of(db, loc)}")
    return get(db, sid)


def get(db, sid):
    return db.execute("SELECT s.*, l.name location FROM stocktakes s LEFT JOIN stock_locations l ON l.id=s.location_id"
                      " WHERE s.id=?", (sid,)).fetchone()


def moved_since(db, st, item_id):
    """What came in or went out at the stocktake's location after counting started."""
    main = LOC.default_id(db)
    return db.execute("SELECT COALESCE(SUM(qty),0) FROM stock_movements WHERE item_id=? AND id>? AND"
                      " COALESCE(location_id, ?)=?", (item_id, st["snapshot_move_id"], main,
                                                      st["location_id"] or main)).fetchone()[0]


def expected(db, st, item_id):
    """What was at the location when counting started."""
    return round(LOC.qty_at(db, item_id, st["location_id"]) - moved_since(db, st, item_id), 6)


def lines(db, sid):
    return db.execute("SELECT l.*, i.sku, i.name, i.avg_cost FROM stocktake_lines l JOIN items i ON i.id=l.item_id"
                      " WHERE l.stocktake_id=? ORDER BY i.sku", (sid,)).fetchall()


def save_draft(db, sid, counts, reasons=None):
    """Keep the counts typed so far (owner, 9 Dec 2026: count over several sessions, or from a CSV) without sending
    the stocktake. Each is recorded against what was there when counting started, the same as when it's sent."""
    write_txn(db)
    st = get(db, sid)
    if not st or st["status"] != "counting":
        raise PostingError("This stocktake has already been sent (or cancelled). Start a new count.")
    reasons = reasons or {}
    for iid, counted in counts.items():
        exp = expected(db, st, iid)
        var = round(counted - exp, 6)
        why = (reasons.get(iid) or "").strip()[:120] or ("Count difference" if var else None)
        db.execute("INSERT INTO stocktake_lines (stocktake_id, item_id, expected, counted, variance, reason)"
                   " VALUES (?,?,?,?,?,?) ON CONFLICT(stocktake_id, item_id) DO UPDATE SET counted=excluded.counted,"
                   " variance=excluded.variance, reason=excluded.reason", (sid, iid, exp, counted, var, why))
    audit(db, "stocktake_draft", f"#{sid}: {len(counts)} counted so far")
    return len(counts)


def drafted(db, sid):
    """{item_id: (counted, reason)} saved so far on a count that hasn't been sent."""
    return {r["item_id"]: (r["counted"], r["reason"]) for r in
            db.execute("SELECT item_id, counted, reason FROM stocktake_lines WHERE stocktake_id=?", (sid,))}


def submit(db, sid, counts, user, scope="partial", day=None, reasons=None, required_ids=None):
    """counts: {item_id: counted}. Records the count against what was there when counting started.
    required_ids: for a whole count of one category, the products that must all be counted (else every product)."""
    write_txn(db)
    st = get(db, sid)
    if not st or st["status"] != "counting":
        raise PostingError("This stocktake has already been sent (or cancelled). Start a new count.")
    if scope == "full":
        stocked = list(required_ids) if required_ids is not None else \
            [r[0] for r in db.execute("SELECT id FROM items WHERE is_inventoried=1 AND active=1")]
        missing = [i for i in stocked if i not in counts]
        if missing:
            sku = db.execute("SELECT sku FROM items WHERE id=?", (missing[0],)).fetchone()[0]
            raise PostingError(f"A whole-location count needs every item counted ({len(missing)} not counted yet,"
                               f" for example {sku}). Or choose \"Only the items I count\".")
    if not counts:
        raise PostingError("Type at least one count.")
    reasons = reasons or {}
    for iid, counted in counts.items():
        exp = expected(db, st, iid)
        var = round(counted - exp, 6)
        why = (reasons.get(iid) or "").strip()[:120] or ("Count difference" if var else None)
        db.execute("INSERT INTO stocktake_lines (stocktake_id, item_id, expected, counted, variance, reason)"
                   " VALUES (?,?,?,?,?,?) ON CONFLICT(stocktake_id, item_id) DO UPDATE SET counted=excluded.counted,"
                   " variance=excluded.variance, reason=excluded.reason", (sid, iid, exp, counted, var, why))
    db.execute("UPDATE stocktakes SET status='submitted', scope=?, date=?, submitted_by=?,"
               " submitted_at=datetime('now','localtime') WHERE id=? AND status='counting'",
               ("full" if scope == "full" else "partial", day, user["id"], sid))
    audit(db, "stocktake_submit", f"#{sid}: {len(counts)} counted")
    return get(db, sid)


def approve(db, sid, user):
    """Post each difference (counted - what was there at the start) to the stock as it is now."""
    write_txn(db)
    st = get(db, sid)
    if not st or st["status"] != "submitted":
        raise PostingError("Only a stocktake waiting for approval can be approved.")
    n = 0
    where = f"Stocktake #{sid}" + (f" at {st['location']}" if LOC.several(db) else "")
    adjusted = []
    for l in lines(db, sid):
        ms = moved_since(db, st, l["item_id"])
        entry = None
        if l["variance"]:
            entry = stock_adjust(db, l["item_id"], st["date"], l["variance"], None,
                                 f"{where} ({l['reason'] or 'Count difference'})", location_id=st["location_id"],
                                 below_zero_ok=True)
            n += 1
        adjusted.append((ms, entry, l["id"]))
    for ms, entry, lid in adjusted:   # before the stocktake is approved (then its lines are locked)
        db.execute("UPDATE stocktake_lines SET moved_since=?, entry_id=? WHERE id=?", (ms, entry, lid))
    settle_stock_rounding(db, st["date"], "stocktake")   # a stocktake also clears leftover cents
    from .biz_time import stamp   # on the business's own clock, so the stocktake report counts it on that day
    db.execute("UPDATE stocktakes SET status='approved', approved_by=?, approved_at=?"
               " WHERE id=? AND status='submitted'", (user["id"], stamp(db), sid))
    audit(db, "stocktake_approve", f"#{sid}: {n} adjustments")
    return n


def cancel(db, sid, user):
    write_txn(db)
    st = get(db, sid)
    if not st or st["status"] not in ("counting", "submitted"):
        raise PostingError("Only a stocktake that hasn't been approved can be cancelled.")
    db.execute("UPDATE stocktakes SET status='cancelled' WHERE id=?", (sid,))
    audit(db, "stocktake_cancel", f"#{sid}")
