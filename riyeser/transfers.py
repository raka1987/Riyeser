"""Stock transfers between locations (POS 2.13.0, Phase 5.1 c).

    Draft -> Approved (only when "Approve transfers before they're sent" is on) -> Dispatched -> Part received /
    Received -> Reconciled -> Closed.          A draft or approved transfer can be cancelled (no stock has moved).

Quantities on each line
    qty            asked for (the draft)
    qty_sent       really dispatched: it leaves the sending location and is "In transit"
    qty_received   arrived in good order: it moves from In transit to the receiving location (in parts if need be)
    qty_damaged    arrived damaged: reported with a reason, stays in transit until it is reconciled
    qty_excess     more arrived than was sent: reported with a reason; it only goes into stock when someone approves an
                   adjustment for it at reconciliation (qty_excess_ok); never by itself
    qty_returned   sent back to the sending location (at reconciliation)
    qty_written_off   written off (at reconciliation): a stock adjustment out of In transit, with a reason
    in transit (left) = qty_sent - qty_received - qty_returned - qty_written_off  (damaged and missing are in here)

Short or damaged items stay in transit until reconciled: sent back, written off, or received after all.
Every step is one transaction (BEGIN IMMEDIATE), checks the transfer's status inside it, and is recorded in
stock_transfer_events with the form's one-off token, so pressing a button twice (or two people at once) never moves
stock twice. Transfers move stock only; only a write-off or an approved extra posts to the books (a stock adjustment).
Who: the "Stock transfers" permission (riyeser/perms.py). Owner's decision (4 Dec 2026): administrators only; it can be
given to a manager later on the Users screen without any programming.
"""
import json

from .db import audit, write_txn
from .ledger import PostingError, _move, stock_adjust
from . import locations as LOC
from .biz_time import today_iso as _today

STATUS = {"draft": "Draft", "approved": "Approved", "dispatched": "Dispatched (in transit)", "partial": "Part received",
          "received": "Received", "reconciled": "Reconciled", "closed": "Closed", "cancelled": "Cancelled"}
BADGE = {"draft": "quote", "approved": "quote", "dispatched": "open", "partial": "open", "received": "open",
         "reconciled": "paid", "closed": "paid", "cancelled": "void"}
OPEN = ("draft", "approved", "dispatched", "partial", "received", "reconciled")
IN_TRANSIT = ("dispatched", "partial", "received")
REASONS = ["Damaged in transit", "Missing", "Counted wrong at dispatch", "Counted wrong on arrival", "Theft", "Other"]
EVENT_NAMES = {"created": "Made", "edited": "Changed", "approved": "Approved", "dispatched": "Dispatched",
               "received": "Received", "reconciled": "Reconciled", "closed": "Closed", "cancelled": "Cancelled"}


def ensure_schema(db):
    def add(table, cols):
        have = {r["name"] for r in db.execute(f"PRAGMA table_info({table})")}
        for col, ddl in cols:
            if col not in have:
                db.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")
    add("stock_transfers", (("approved_by", "INTEGER REFERENCES users(id)"), ("approved_at", "TEXT"),
                            ("reconciled_by", "INTEGER REFERENCES users(id)"), ("reconciled_at", "TEXT"),
                            ("closed_by", "INTEGER REFERENCES users(id)"), ("closed_at", "TEXT"),
                            ("cancelled_by", "INTEGER REFERENCES users(id)"), ("cancelled_at", "TEXT")))
    add("stock_transfer_lines", (("qty_sent", "REAL"), ("qty_damaged", "REAL NOT NULL DEFAULT 0"),
                                 ("qty_excess", "REAL NOT NULL DEFAULT 0"), ("qty_excess_ok", "REAL NOT NULL DEFAULT 0"),
                                 ("qty_written_off", "REAL NOT NULL DEFAULT 0"), ("reason", "TEXT")))
    add("company", (("transfer_approval", "INTEGER NOT NULL DEFAULT 0"),))
    db.execute("""CREATE TABLE IF NOT EXISTS stock_transfer_events (
        id INTEGER PRIMARY KEY, transfer_id INTEGER NOT NULL REFERENCES stock_transfers(id), action TEXT NOT NULL,
        details TEXT, user_id INTEGER REFERENCES users(id), token TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS stock_transfer_events_token ON stock_transfer_events(token)"
               " WHERE token IS NOT NULL")
    # 2.12.0's "sent" is 2.13.0's "dispatched"; what was sent then is what was asked for
    db.execute("UPDATE stock_transfers SET status='dispatched' WHERE status='sent'")
    db.execute("UPDATE stock_transfer_lines SET qty_sent=qty WHERE qty_sent IS NULL AND transfer_id IN"
               " (SELECT id FROM stock_transfers WHERE status NOT IN ('draft','approved','cancelled'))")


def needs_approval(db):
    return bool(db.execute("SELECT transfer_approval FROM company WHERE id=1").fetchone()[0])


def get(db, tid):
    return db.execute("SELECT t.*, f.name from_name, o.name to_name FROM stock_transfers t JOIN stock_locations f ON"
                      " f.id=t.from_id JOIN stock_locations o ON o.id=t.to_id WHERE t.id=?", (tid,)).fetchone()


def lines(db, tid):
    out = []
    for l in db.execute("SELECT l.*, i.sku, i.name, i.avg_cost FROM stock_transfer_lines l JOIN items i ON"
                        " i.id=l.item_id WHERE l.transfer_id=? ORDER BY l.id", (tid,)):
        d = dict(l)
        sent = d["qty_sent"] if d["qty_sent"] is not None else 0
        d["left"] = round(sent - d["qty_received"] - d["qty_returned"] - d["qty_written_off"], 6)
        d["missing"] = round(max(d["left"] - d["qty_damaged"], 0), 6)
        d["excess_open"] = round(d["qty_excess"] - d["qty_excess_ok"], 6) if d["qty_excess"] else 0
        out.append(d)
    return out


def history(db, tid):
    return db.execute("SELECT e.*, COALESCE(u.full_name, u.username) who FROM stock_transfer_events e LEFT JOIN users"
                      " u ON u.id=e.user_id WHERE e.transfer_id=? ORDER BY e.id", (tid,)).fetchall()


def _event(db, tid, action, user, token, **details):
    """One step in the transfer's history. The same token twice (the same form sent again) is refused, so the step
    and its stock movements are rolled back and happen once."""
    import sqlite3
    try:
        db.execute("INSERT INTO stock_transfer_events (transfer_id, action, details, user_id, token) VALUES (?,?,?,?,?)",
                   (tid, action, json.dumps(details, default=str) if details else None, user["id"], token or None))
    except sqlite3.IntegrityError:
        raise PostingError("That was already done (the form was sent twice).") from None
    t = get(db, tid)
    audit(db, f"transfer_{action}", f"{t['number']} {t['from_name']} -> {t['to_name']}"
                                    + (f": {json.dumps(details, default=str)[:300]}" if details else ""))


def _locked(db, tid, allowed, doing):
    """The transfer, read inside the write transaction, in one of the allowed states (else a plain refusal)."""
    write_txn(db)
    t = get(db, tid)
    if not t:
        raise PostingError("That transfer doesn't exist.")
    if t["status"] not in allowed:
        raise PostingError(f"Transfer {t['number']} is {STATUS[t['status']].lower()}, so it can't be {doing}.")
    return t


def _set(db, tid, status, who_col, user, before):
    cur = db.execute(f"UPDATE stock_transfers SET status=?, {who_col}_by=?, {who_col}_at=datetime('now','localtime')"
                     " WHERE id=? AND status=?", (status, user["id"], tid, before))
    if cur.rowcount != 1:
        raise PostingError("Someone else changed this transfer at the same moment. Open it again.")


def _num(v):
    try:
        x = float(str(v).strip()) if v not in (None, "") else 0.0
    except ValueError:
        raise PostingError("Type a number.") from None
    if x < 0:
        raise PostingError("Quantities can't be below 0.")
    return round(x, 6)


# ------------------------------------------------------------ the steps
def approve(db, tid, user, token=None):
    t = _locked(db, tid, ("draft",), "approved")
    _set(db, tid, "approved", "approved", user, "draft")
    _event(db, tid, "approved", user, token)
    return t


def dispatch(db, tid, user, sent=None, token=None, today=None):
    """Send it. sent: {line_id: qty really sent} (default: what was asked for). The stock leaves the sending location
    and is In transit. With approval on, only an approved transfer can be dispatched."""
    today = today or _today(db)
    t = _locked(db, tid, ("draft", "approved"), "dispatched")
    if t["status"] == "draft" and needs_approval(db):
        raise PostingError(f"Transfer {t['number']} needs approving before it is sent.")
    transit = LOC.transit_id(db)
    rows, short, total = [], [], 0
    for l in lines(db, tid):
        q = _num(sent.get(l["id"], l["qty"]) if sent is not None else l["qty"])
        have = LOC.qty_at(db, l["item_id"], t["from_id"])
        if q > have + 1e-9:
            short.append(f"{l['sku']} (only {max(have, 0):g} at {t['from_name']})")
        rows.append((l, q))
        total += q
    if short:
        raise PostingError("Not enough stock to send: " + ", ".join(short) + ".")
    if total <= 0:
        raise PostingError("Type how many of each item are being sent.")
    _set(db, tid, "dispatched", "sent", user, t["status"])
    for l, q in rows:
        db.execute("UPDATE stock_transfer_lines SET qty_sent=? WHERE id=?", (q, l["id"]))
        if q:
            memo = f"Transfer {t['number']} to {t['to_name']}"
            _move(db, l["item_id"], today, -q, l["avg_cost"], "transfer_out", tid, memo, t["from_id"])
            _move(db, l["item_id"], today, q, l["avg_cost"], "transfer_transit", tid, memo, transit)
    _event(db, tid, "dispatched", user, token, lines={l["sku"]: q for l, q in rows})
    return get(db, tid)


def receive(db, tid, user, got, token=None, today=None):
    """got: {line_id: dict(good, damaged, extra, reason)}. Good items go into the receiving location; damaged ones are
    reported and stay in transit; extra ones are reported and wait for an approved adjustment. What hasn't arrived
    stays in transit (Part received)."""
    today = today or _today(db)
    t = _locked(db, tid, ("dispatched", "partial"), "received")
    transit = LOC.transit_id(db)
    did = {}
    for l in lines(db, tid):
        g = got.get(l["id"]) or {}
        good, dmg, extra = _num(g.get("good")), _num(g.get("damaged")), _num(g.get("extra"))
        reason = (g.get("reason") or "").strip()[:120]
        if not (good or dmg or extra):
            continue
        room = l["left"] - l["qty_damaged"]          # still expected (not yet received or reported damaged)
        if good + dmg > room + 1e-9:
            raise PostingError(f"{l['sku']}: only {room:g} more {'is' if room == 1 else 'are'} expected. Put anything"
                               f" over that under Extra.")
        if extra and good + dmg < room - 1e-9:
            raise PostingError(f"{l['sku']}: extra items can only be reported once everything sent has arrived.")
        if (dmg or extra) and not reason:
            raise PostingError(f"{l['sku']}: say why (a reason) for damaged or extra items.")
        if good:
            memo = f"Transfer {t['number']} from {t['from_name']}"
            _move(db, l["item_id"], today, -good, l["avg_cost"], "transfer_transit", tid, memo, transit)
            _move(db, l["item_id"], today, good, l["avg_cost"], "transfer_in", tid, memo, t["to_id"])
        db.execute("UPDATE stock_transfer_lines SET qty_received=qty_received+?, qty_damaged=qty_damaged+?,"
                   " qty_excess=qty_excess+?, reason=COALESCE(NULLIF(?,''), reason) WHERE id=?",
                   (good, dmg, extra, reason, l["id"]))
        did[l["sku"]] = dict(good=good, damaged=dmg, extra=extra, reason=reason or None)
    if not did:
        raise PostingError("Type how many of each item arrived.")
    now = lines(db, tid)
    status = "received" if all(l["left"] <= 1e-9 for l in now) else "partial"
    _set(db, tid, status, "received", user, t["status"])
    _event(db, tid, "received", user, token, lines=did)
    return get(db, tid)


def reconcile(db, tid, user, plan, token=None, today=None):
    """Settle what's left: plan = {line_id: dict(action='return'|'write_off'|'receive', reason, excess='accept'|
    'reject')}. Each line still in transit must be settled; extra items are added to stock only with 'accept' (an
    approved stock adjustment at the receiving location, at the item's average cost)."""
    today = today or _today(db)
    t = _locked(db, tid, IN_TRANSIT, "reconciled")
    transit = LOC.transit_id(db)
    done = {}
    for l in lines(db, tid):
        p = plan.get(l["id"]) or {}
        reason = (p.get("reason") or l["reason"] or "").strip()[:120]
        step = {}
        if l["left"] > 1e-9:
            act = p.get("action")
            if act not in ("return", "write_off", "receive"):
                raise PostingError(f"{l['sku']}: {l['left']:g} still in transit. Choose: send back, write off, or"
                                   f" it arrived after all.")
            q = l["left"]
            if act == "return":
                memo = f"Transfer {t['number']}: not received, back to {t['from_name']}"
                _move(db, l["item_id"], today, -q, l["avg_cost"], "transfer_transit", tid, memo, transit)
                _move(db, l["item_id"], today, q, l["avg_cost"], "transfer_back", tid, memo, t["from_id"])
                db.execute("UPDATE stock_transfer_lines SET qty_returned=qty_returned+? WHERE id=?", (q, l["id"]))
            elif act == "receive":
                memo = f"Transfer {t['number']} from {t['from_name']} (arrived late)"
                _move(db, l["item_id"], today, -q, l["avg_cost"], "transfer_transit", tid, memo, transit)
                _move(db, l["item_id"], today, q, l["avg_cost"], "transfer_in", tid, memo, t["to_id"])
                db.execute("UPDATE stock_transfer_lines SET qty_received=qty_received+?, qty_damaged=0 WHERE id=?",
                           (q, l["id"]))
            else:
                if not reason:
                    raise PostingError(f"{l['sku']}: say why it is being written off.")
                stock_adjust(db, l["item_id"], today, -q, memo=f"Transfer {t['number']} write-off ({reason})",
                             location_id=transit)
                db.execute("UPDATE stock_transfer_lines SET qty_written_off=qty_written_off+? WHERE id=?", (q, l["id"]))
            step.update(action=act, qty=q)
        if l["excess_open"] > 1e-9:
            ex = p.get("excess")
            if ex not in ("accept", "reject"):
                raise PostingError(f"{l['sku']}: {l['excess_open']:g} extra arrived. Add it to stock (an adjustment)"
                                   f" or not.")
            if ex == "accept":
                stock_adjust(db, l["item_id"], today, l["excess_open"], unit_cost=l["avg_cost"] or None,
                             memo=f"Transfer {t['number']}: extra received ({reason or 'approved'})",
                             location_id=t["to_id"])
                db.execute("UPDATE stock_transfer_lines SET qty_excess_ok=qty_excess WHERE id=?", (l["id"],))
            else:
                db.execute("UPDATE stock_transfer_lines SET qty_excess=qty_excess_ok WHERE id=?", (l["id"],))
            step.update(excess=ex, extra=l["excess_open"])
        if reason and step:
            step["reason"] = reason
            db.execute("UPDATE stock_transfer_lines SET reason=? WHERE id=?", (reason, l["id"]))
        if step:
            done[l["sku"]] = step
    _set(db, tid, "reconciled", "reconciled", user, t["status"])
    _event(db, tid, "reconciled", user, token, lines=done)
    return get(db, tid)


def close(db, tid, user, token=None):
    _locked(db, tid, ("reconciled",), "closed")
    _set(db, tid, "closed", "closed", user, "reconciled")
    _event(db, tid, "closed", user, token)
    return get(db, tid)


def cancel(db, tid, user, token=None):
    t = _locked(db, tid, ("draft", "approved"), "cancelled (once it's dispatched, reconcile it instead)")
    _set(db, tid, "cancelled", "cancelled", user, t["status"])
    _event(db, tid, "cancelled", user, token)
    return get(db, tid)
