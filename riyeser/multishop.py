"""Multi-shop, step 0 (foundations): which shop this company file belongs to, and a local outbox of append-only events.

Nothing changes for a file that isn't joined to a shop (company.site_id is NULL): no events are written and the till
looks exactly as before. Once an owner or admin joins this PC to a shop in the Control centre (Shops -> Shops & PCs),
Riyeser Central hands the shop's details and the PC's own sync token to this program (local API, /online/api/shop/join)
and from then on:

  * every sale, refund, return without a receipt, void and till close writes one event in sync_outbox, in the same
    transaction as the sale itself (a "transactional outbox"): a sale never exists without its event, nor the other
    way round. A sale that fails and is rolled back leaves no event;
  * each event has its own id (a time-ordered UUID, version 7) that is its idempotency key everywhere: the server
    keeps one row per id (sync_events.event_id) and answers "already had it" to a second copy, so an event sent twice
    (a lost reply, a retry after the PC slept) is only ever counted once;
  * events are facts and are never changed or deleted before Riyeser online has them (SQLite triggers refuse it);
    a correction is a new event (a refund, a void);
  * riyeser/shop_sync.py sends them in order in the background when there is internet and keeps them when there
    isn't. The till shows one calm chip: "Offline · 3 sales waiting to send". Never a pop-up.

The figures in an event are the POS's own report definitions (riyeser/pos_insights.py: lines(), sales(), refunds()),
taken from the same rows the till's reports read, so the Control centre's cross-shop totals match the POS exactly.
Costs travel with the event (to work out margins); Riyeser online only shows them to people allowed to see costs.
No PINs, card numbers or passwords are ever in an event.
"""
import hashlib
import json
import os
import secrets
import time
import uuid

EVENT_KINDS = ("sale", "refund", "return", "void", "till_close", "stock_snapshot")
SALE_KINDS = ("sale", "refund", "return", "void")       # what the till counts as "sales waiting to send"
SITE_ROLES = ("shop", "warehouse", "head_office")
DEVICE_ROLES = ("till", "shop_office", "head_office")
DAY_ENDS = ("midnight", "till_close")
STRUCTURES = ("one_company", "separate_companies")
PAYLOAD_MAX = 64 * 1024                                   # the server refuses bigger (as the website post box)
UPGRADE_MARK = "multishop_0"                              # data_fixes key: this file has the multi-shop tables
VERSION = 1                                               # the payload format


# ---------------------------------------------------------------- the tables (only adds; an older file opens as before)
def _cols(db, table):
    return {r[1] for r in db.execute(f"PRAGMA table_info({table})")}


def _add(db, table, cols):
    have = _cols(db, table)
    for col, ddl in cols:
        if col not in have:
            db.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")


def ensure_schema(db):
    _add(db, "company", (("site_id", "TEXT"),            # the shop's id online (sites.id); NULL = single site, as before
                         ("site_code", "TEXT"),          # SUVA, NADI ... (sale numbers can carry it later)
                         ("site_name", "TEXT"),
                         ("site_role", "TEXT"),          # shop | warehouse | head_office
                         ("site_workspace_id", "TEXT"),  # the business online (workspaces.id)
                         ("site_structure", "TEXT"),     # one_company | separate_companies (chosen at group setup)
                         ("site_day_end", "TEXT"),       # midnight | till_close (a per-shop setting, from online)
                         ("site_timezone", "TEXT"),
                         ("site_location_id", "INTEGER"),  # this shop's stock location in this file (NULL = Main)
                         ("site_device_role", "TEXT"),   # till | shop_office | head_office: what this PC does
                         ("site_joined_at", "TEXT")))
    _add(db, "items", (("uid", "TEXT"),))                # the product's id across files (head office makes it later)
    _add(db, "stock_locations", (("site_id", "TEXT"),))  # at head office: which shop a location is
    for r in db.execute("SELECT id FROM items WHERE uid IS NULL").fetchall():
        db.execute("UPDATE items SET uid=? WHERE id=?", (str(uuid.uuid4()), r[0]))
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS items_uid ON items(uid)")
    db.execute("""CREATE TABLE IF NOT EXISTS sync_outbox (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,          -- the order they happened in, per file (gaps are noticed online)
        event_id TEXT NOT NULL UNIQUE,                   -- the idempotency key (UUID v7)
        kind TEXT NOT NULL, site_id TEXT NOT NULL,
        occurred_at TEXT NOT NULL, business_date TEXT NOT NULL,
        payload TEXT NOT NULL, payload_hash TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        sent_at TEXT, acked_at TEXT,                     -- acked: Riyeser online has it (new or already had)
        tries INTEGER NOT NULL DEFAULT 0, refused TEXT)""")
    db.execute("CREATE INDEX IF NOT EXISTS sync_outbox_unsent ON sync_outbox(acked_at, seq)")
    # append-only: what happened can't be changed or taken back before Riyeser online has it
    db.execute("""CREATE TRIGGER IF NOT EXISTS sync_outbox_append_only BEFORE UPDATE OF event_id, kind, site_id,
        occurred_at, business_date, payload, payload_hash, seq ON sync_outbox
        BEGIN SELECT RAISE(ABORT, 'Sync events are never changed: make a new event instead.'); END""")
    db.execute("""CREATE TRIGGER IF NOT EXISTS sync_outbox_keep_unsent BEFORE DELETE ON sync_outbox
        WHEN OLD.acked_at IS NULL
        BEGIN SELECT RAISE(ABORT, 'An event Riyeser online does not have yet is never deleted.'); END""")
    db.execute("""CREATE TABLE IF NOT EXISTS sync_inbox (
        event_id TEXT PRIMARY KEY, kind TEXT NOT NULL, received_at TEXT NOT NULL DEFAULT (datetime('now')),
        applied_at TEXT, result TEXT)""")     # what this file has applied from others, once each (step B and later)
    db.execute("CREATE TABLE IF NOT EXISTS sync_state (key TEXT PRIMARY KEY, value TEXT)")


# ---------------------------------------------------------------- small pieces
def uuid7(now_ms=None):
    """A time-ordered UUID (RFC 9562 version 7): sorts in the order events happened, unique without a server."""
    ms = int(time.time() * 1000) if now_ms is None else int(now_ms)
    rand = int.from_bytes(os.urandom(10), "big")
    v = (ms & ((1 << 48) - 1)) << 80 | 0x7 << 76 | (rand >> 68 & 0xFFF) << 64 | 0b10 << 62 | (rand & ((1 << 62) - 1))
    return str(uuid.UUID(int=v))


def canonical(payload):
    """The one way a payload is written (sorted keys, no spaces), so its hash is the same every time."""
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def payload_hash(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def state_get(db, key, default=None):
    r = db.execute("SELECT value FROM sync_state WHERE key=?", (key,)).fetchone()
    return r[0] if r else default


def state_put(db, key, value):
    db.execute("INSERT INTO sync_state (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
               (key, None if value is None else str(value)))


def site(db):
    """This file's shop, or None (single site, as before)."""
    try:
        r = db.execute("SELECT site_id, site_code, site_name, site_role, site_workspace_id, site_structure,"
                       " site_day_end, site_timezone, site_location_id, site_device_role, site_joined_at"
                       " FROM company WHERE id=1").fetchone()
    except Exception:  # noqa: BLE001  a file not brought up to date yet
        return None
    if not r or not r[0]:
        return None
    keys = ("id", "code", "name", "role", "workspace_id", "structure", "day_end", "timezone", "location_id",
            "device_role", "joined_at")
    out = dict(zip(keys, tuple(r)))
    out["day_end"] = out["day_end"] if out["day_end"] in DAY_ENDS else "midnight"
    return out


def enabled(db):
    return site(db) is not None


def _tax_word(db):
    try:
        from .ledger import tax_word
        return tax_word(db)
    except Exception:  # noqa: BLE001
        return "GST"


def _currency(db):
    try:
        r = db.execute("SELECT currency FROM company WHERE id=1").fetchone()
        return (r[0] if r else None) or "USD"
    except Exception:  # noqa: BLE001
        return "USD"


def business_date(db, at, shift_id=None, s=None):
    """The day a sale counts on, by the shop's own setting: midnight in the shop's time zone (the sale's own date in
    business time), or till close (the day the till was opened, so a sale at 1 am before closing counts on the
    evening's day: late-night airport flights)."""
    s = s or site(db) or {}
    if s.get("day_end") == "till_close" and shift_id:
        r = db.execute("SELECT opened_at FROM pos_shifts WHERE id=?", (shift_id,)).fetchone()
        if r and r[0]:
            return str(r[0])[:10]
    return str(at)[:10]


# ---------------------------------------------------------------- writing an event (inside the caller's transaction)
def record(db, kind, payload, occurred_at, business_day, event_id=None):
    """Add one event to the outbox. The caller's transaction commits it together with the business change."""
    if kind not in EVENT_KINDS:
        raise ValueError(f"Unknown event kind: {kind}")
    s = site(db)
    if not s:
        return None
    body = dict(payload, v=VERSION, tax_word=_tax_word(db), currency=_currency(db))
    text = canonical(body)
    if len(text.encode("utf-8")) > PAYLOAD_MAX:
        raise ValueError("This sale is too big to send to head office in one piece.")
    eid = event_id or uuid7()
    db.execute("INSERT INTO sync_outbox (event_id, kind, site_id, occurred_at, business_date, payload, payload_hash)"
               " VALUES (?,?,?,?,?,?,?)", (eid, kind, s["id"], str(occurred_at), str(business_day), text,
                                           payload_hash(text)))
    return eid


def _names(db, table, col="name"):
    return {r[0]: r[1] for r in db.execute(f"SELECT id, {col} FROM {table}")}


def _user_name(db, uid):
    r = db.execute("SELECT full_name, username FROM users WHERE id=?", (uid,)).fetchone() if uid else None
    return (r[0] or r[1]) if r else "Unknown"


def _uid_of(db, item_id):
    r = db.execute("SELECT uid FROM items WHERE id=?", (item_id,)).fetchone() if item_id else None
    return r[0] if r else None


def sale_payload(db, sid):
    """One sale as pos_insights sees it: the sale row (pos_insights.sales) and its lines (pos_insights.lines)."""
    from . import pos_insights as PI
    d = db.execute("SELECT d.date FROM pos_sales p JOIN documents d ON d.id=p.document_id WHERE p.id=?",
                   (sid,)).fetchone()
    if not d:
        return None
    day = d[0]
    s = next((x for x in PI.sales(db, day, day) if x["id"] == sid), None)
    if s is None:
        return None
    lines = [dict(item_uid=_uid_of(db, l["item_id"]), sku=l["sku"], name=l["name"], cat=l["cat"], qty=l["qty"],
                  gross=l["gross"], tax=l["tax"], net=l["net"], discount=l["discount"], promo=l["promo"],
                  manual=l["manual"], cost=l["cost"])
             for l in PI.lines(db, day, day) if l["sale_id"] == sid]
    shift = db.execute("SELECT shift_id FROM pos_sales WHERE id=?", (sid,)).fetchone()[0]
    return dict(sale_id=sid, number=s["number"], date=s["date"], at=s["created_at"], hour=s["hour"],
                till=dict(id=s["till_id"], name=_names(db, "pos_tills").get(s["till_id"], "")),
                cashier=dict(id=s["user_id"], name=_user_name(db, s["user_id"])), method=s["method"],
                total=s["total"], tax=s["tax_total"], tenders=s["tenders"], customer=None, lines=lines,
                shift_id=shift)


def on_sale(db, sid):
    if not enabled(db):
        return None
    p = sale_payload(db, sid)
    if p is None:
        return None
    return record(db, "sale", p, p["at"], business_date(db, p["at"], p.pop("shift_id")))


def _refund_payload(db, rid, kind):
    from . import pos_insights as PI
    tbl = "pos_refunds" if kind == "refund" else "pos_returns"
    r = db.execute(f"SELECT created_at, shift_id FROM {tbl} WHERE id=?", (rid,)).fetchone()
    if not r:
        return None, None
    day = str(r[0])[:10]
    x = next((x for x in PI.refunds(db, day, day) if x["id"] == rid and x["kind"] == kind), None)
    if x is None:
        return None, None
    lines = [dict(item_uid=_uid_of(db, l["item_id"]), sku=l["sku"], name=l["name"], cat=l["cat"], qty=l["qty"],
                  gross=l["gross"], tax=l["tax"], cost=l["cost"]) for l in x["lines"]]
    return dict(refund_id=rid, kind=kind, sale_id=x["sale_id"], number=x["number"], at=x["created_at"],
                hour=x["hour"], till=dict(id=x["till_id"], name=_names(db, "pos_tills").get(x["till_id"], "")),
                cashier=dict(id=x["user_id"], name=_user_name(db, x["user_id"])), method=x["method"],
                amount=x["amount"], tax=x["tax"], reason=x["reason"], lines=lines), r[1]


def on_refund(db, rid, kind="refund"):
    if not enabled(db):
        return None
    p, shift = _refund_payload(db, rid, kind)
    if p is None:
        return None
    return record(db, kind, p, p["at"], business_date(db, p["at"], shift))


def on_void(db, sid):
    """A whole sale voided: the event names the sale's own event day, so it comes off the right day's takings."""
    if not enabled(db):
        return None
    r = db.execute("SELECT p.created_at, p.shift_id, p.till_id, d.number, d.total, d.tax_total, d.date, p.void_reason"
                   " FROM pos_sales p"
                   " JOIN documents d ON d.id=p.document_id WHERE p.id=?", (sid,)).fetchone()
    if not r:
        return None
    from .biz_time import stamp
    sold_on = business_date(db, r[0], r[1])
    first = db.execute("SELECT event_id FROM sync_outbox WHERE kind='sale' AND json_extract(payload,'$.sale_id')=?"
                       " ORDER BY seq LIMIT 1", (sid,)).fetchone()
    return record(db, "void", dict(sale_id=sid, number=r[3], total=r[4], tax=r[5], date=r[6], sold_on=sold_on,
                                   sale_event=first[0] if first else None, reason=r[7] or "",
                                   till=dict(id=r[2], name=_names(db, "pos_tills").get(r[2], ""))),
                  stamp(db), sold_on)


def on_till_close(db, shift_id):
    if not enabled(db):
        return None
    sh = db.execute("SELECT * FROM pos_shifts WHERE id=?", (shift_id,)).fetchone()
    if not sh:
        return None
    keys = sh.keys()
    variance = sh["variance"] or 0
    p = dict(shift_id=shift_id, till=dict(id=sh["till_id"], name=_names(db, "pos_tills").get(sh["till_id"], "")),
             opened_at=sh["opened_at"], closed_at=sh["closed_at"], expected=sh["expected"], counted=sh["counted"],
             variance=variance, balanced=variance == 0, reason=(sh["reason"] if "reason" in keys else None) or "",
             closed_by=_user_name(db, sh["closed_by"]))
    return record(db, "till_close", p, sh["closed_at"] or sh["opened_at"],
                  business_date(db, sh["closed_at"] or sh["opened_at"], shift_id))


def stock_snapshot(db):
    """Everything stocked at this shop's location now, with each shop's reorder level: the Control centre's Stock
    page. Sent when the PC joins and after every till close; costs only reach people allowed to see them."""
    if not enabled(db):
        return None
    from . import locations
    from .biz_time import stamp
    s = site(db)
    loc = s["location_id"] or locations.default_id(db)
    qty = locations.levels(db, loc)
    reorder = {r[0]: r[1] for r in db.execute("SELECT item_id, reorder_level FROM location_levels WHERE location_id=?",
                                              (loc,))}
    rows = []
    for it in db.execute("SELECT i.id, i.uid, i.sku, i.name, COALESCE(NULLIF(i.category,''), NULLIF(p.category,''), '')"
                         " cat, i.avg_cost, i.reorder_level FROM items i LEFT JOIN items p ON p.id=i.parent_id"
                         " WHERE i.is_inventoried=1 AND i.active=1 AND COALESCE(i.has_variants,0)=0 ORDER BY i.name"):
        rows.append(dict(item_uid=it[1], sku=it[2] or "", name=it[3], cat=it[4] or "", qty=round(qty.get(it[0], 0), 3),
                         reorder=reorder.get(it[0], it[6]), cost=round(it[5] or 0)))
    now = stamp(db)
    return record(db, "stock_snapshot", dict(items=rows[:1500], location=loc), now, now[:10])


# ---------------------------------------------------------------- joining this file to a shop (from Riyeser Central)
def join(db, d):
    """Central hands over the shop this PC was joined to and the PC's own sync token (made once by the server, kept
    here; the server only keeps its hash)."""
    st = d.get("site") or {}
    sid = str(st.get("id") or "").strip()
    try:
        uuid.UUID(sid)
    except ValueError:
        raise ValueError("Which shop is this? (a shop id from Riyeser online)")
    token = str(d.get("token") or "")
    if not (32 <= len(token) <= 128) or not all(c in "0123456789abcdef" for c in token):
        raise ValueError("The PC's sync token from Riyeser online is missing.")
    role = st.get("kind") if st.get("kind") in SITE_ROLES else "shop"
    dev_role = d.get("role") if d.get("role") in DEVICE_ROLES else "till"
    from .biz_time import stamp
    db.execute("UPDATE company SET site_id=?, site_code=?, site_name=?, site_role=?, site_workspace_id=?,"
               " site_structure=?, site_day_end=?, site_timezone=?, site_device_role=?, site_joined_at=? WHERE id=1",
               (sid, str(st.get("code") or "")[:12], str(st.get("name") or "")[:80], role,
                str(d.get("workspace_id") or "")[:40] or None,
                d.get("structure") if d.get("structure") in STRUCTURES else "one_company",
                st.get("day_end") if st.get("day_end") in DAY_ENDS else "midnight",
                str(st.get("timezone") or "")[:60] or None, dev_role, stamp(db)))
    state_put(db, "device_token", token)
    # joined on this PC, or from another PC and collected by itself (Riyeser Central's shop-pickup, once, when online)
    state_put(db, "joined_how", "collected" if d.get("picked_up") else "here")
    state_put(db, "device_id", str(d.get("device_id") or "")[:40])
    if d.get("url"):
        state_put(db, "server_url", str(d["url"])[:200])
    stock_snapshot(db)
    from .db import audit
    audit(db, "shop_join", f"Joined to {st.get('name') or sid} as {dev_role}")
    return site(db)


def apply_site(db, s):
    """The shop's settings as Riyeser online has them (they are set in the Control centre: the server wins)."""
    if not s or not enabled(db):
        return
    cur = site(db)
    if str(s.get("id") or "") != cur["id"]:
        return
    db.execute("UPDATE company SET site_name=COALESCE(?, site_name), site_code=COALESCE(?, site_code),"
               " site_day_end=COALESCE(?, site_day_end), site_timezone=COALESCE(?, site_timezone),"
               " site_structure=COALESCE(?, site_structure) WHERE id=1",
               (s.get("name") or None, s.get("code") or None, s.get("day_end") if s.get("day_end") in DAY_ENDS else None,
                s.get("timezone") or None, s.get("structure") if s.get("structure") in STRUCTURES else None))


def leave(db):
    """Stop being a shop file. Unsent events stay in the outbox (nothing is lost) until the PC joins again."""
    db.execute("UPDATE company SET site_id=NULL, site_device_role=NULL WHERE id=1")
    state_put(db, "device_token", None)
    from .db import audit
    audit(db, "shop_leave", "This PC no longer sends to Riyeser online")


def new_token():
    return secrets.token_hex(32)


# ---------------------------------------------------------------- what is waiting
def waiting(db):
    """(events not yet with Riyeser online, of which sales/refunds/voids)."""
    try:
        r = db.execute("SELECT COUNT(*), COALESCE(SUM(kind IN ('sale','refund','return','void')),0) FROM sync_outbox"
                       " WHERE acked_at IS NULL AND refused IS NULL").fetchone()
    except Exception:  # noqa: BLE001
        return 0, 0
    return r[0], r[1]


def unsent(db, limit=200):
    return db.execute("SELECT seq, event_id, kind, site_id, occurred_at, business_date, payload, payload_hash"
                      " FROM sync_outbox WHERE acked_at IS NULL AND refused IS NULL ORDER BY seq LIMIT ?",
                      (limit,)).fetchall()


# ---------------------------------------------------------------- the same reports, worked out from events
# Riyeser online and the Control centre (control-centre.js: shopReport) group events exactly like this, which is
# pos_insights._grouped: sales less refunds, voided sales left out, quantities, discounts, tax and gross profit
# (profit only when every line's cost is known). tests/test_multishop.py checks it against pos_insights on the same
# file, and writes tests/data/multishop-report-vectors.json, which the Control centre's tests check too.
GROUPS = ("item", "category", "cashier", "shop", "hour")


def _gkey(by, e, l):
    p = e["payload"]
    if by == "item":
        return (l.get("item_uid") or l.get("sku") or l.get("name") or "", l.get("name") or "")
    if by == "category":
        c = l.get("cat") or "No category"
        return (c, c)
    if by == "cashier":
        return ((p.get("cashier") or {}).get("name") or "Unknown",) * 2
    if by == "shop":
        return (e.get("site_id") or "", e.get("site_name") or e.get("site_id") or "")
    h = p.get("hour")
    return (h, h)


def report_from_events(events, by):
    """[{key, name, count, qty, gross, refunds, refund_qty, discount, tax, cost, cost_known, net_qty, net, net_ex,
    profit}] from sale / refund / return / void events (dicts with kind, site_id and payload)."""
    if by not in GROUPS:
        raise ValueError(by)
    voided = {(e.get("site_id"), e["payload"].get("sale_id")) for e in events if e["kind"] == "void"}
    groups = {}

    def g(k):
        return groups.setdefault(k[0], dict(key=k[0], name=k[1], sales=set(), qty=0.0, gross=0, refunds=0,
                                            refund_qty=0.0, discount=0, tax=0, cost=0, cost_known=True))
    for e in events:
        p = e["payload"]
        if e["kind"] == "sale" and (e.get("site_id"), p.get("sale_id")) not in voided:
            for l in p.get("lines") or []:
                x = g(_gkey(by, e, l))
                x["sales"].add((e.get("site_id"), p.get("sale_id")))
                x["qty"] += l["qty"]
                x["gross"] += l["gross"]
                x["tax"] += l["tax"]
                x["discount"] += l.get("discount") or 0
                if l.get("cost") is None:
                    x["cost_known"] = False
                else:
                    x["cost"] += l["cost"]
        elif e["kind"] in ("refund", "return"):
            for l in p.get("lines") or []:
                x = g(_gkey(by, e, l))
                x["refunds"] += l["gross"]
                x["refund_qty"] += l["qty"]
                x["tax"] -= l["tax"]
                x["cost"] -= l.get("cost") or 0
    out = []
    for x in groups.values():
        x["count"] = len(x.pop("sales"))
        x["net_qty"] = x["qty"] - x["refund_qty"]
        x["net"] = x["gross"] - x["refunds"]
        x["net_ex"] = x["net"] - x["tax"]
        x["profit"] = (x["net_ex"] - x["cost"]) if x["cost_known"] else None
        out.append(x)
    return out
