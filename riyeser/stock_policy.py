"""Selling below zero (POS 2.13.0; the owner's decision of 4 December 2026).

A sale, or any other stock movement, that would take a product below zero at its location is refused, unless
  * the product allows selling below zero ("Allow selling below zero" on the product, or the business-wide default
    in POS setup when the product says "Use the business setting"), or
  * an administrator approves that one sale with their PIN and a reason. Each such override is recorded
    (who asked, which administrator, the product, the quantity, what was in stock, the reason and the time).

company.pos_negative_stock
  'block'  refuse: every company file, new or upgraded from 2.12.0 (the owner, 4 Dec 2026: "update all"; there is no
           longer a "Sell anyway?" at the till, and nothing to choose after upgrading)
  'allow'  allow (a product can still say Never); only an administrator chooses this in POS setup
  NULL     treated as 'block' (an upgraded file is set to 'block' when it is opened)
items.allow_negative
  NULL = the business setting, 1 = allow, 0 = never (2.12.0's "Never sell more than is in stock" becomes 0).

Online orders (already paid on a website) are not refused: a paid order is never lost (the old rules apply there).
"""
import hashlib
import json
from collections import defaultdict

MODES = {"block": "Block — refuse a sale that would take stock below zero (an administrator can override one sale)",
         "allow": "Allow — products can be sold below zero unless the product says Never"}
ITEM_CHOICES = {"": "Use the business setting", "1": "Allow selling below zero", "0": "Never sell below zero"}


def ensure_schema(db):
    have = {r["name"] for r in db.execute("PRAGMA table_info(company)")}
    if "pos_negative_stock" not in have:
        db.execute("ALTER TABLE company ADD COLUMN pos_negative_stock TEXT")
    # every file blocks unless an administrator has chosen Allow (an upgraded 2.12.0 file no longer warns first)
    db.execute("UPDATE company SET pos_negative_stock='block' WHERE pos_negative_stock IS NULL"
               " OR pos_negative_stock NOT IN ('block','allow')")
    have = {r["name"] for r in db.execute("PRAGMA table_info(items)")}
    if "allow_negative" not in have:
        db.execute("ALTER TABLE items ADD COLUMN allow_negative INTEGER")
        db.execute("UPDATE items SET allow_negative=0 WHERE block_oversell=1")
    db.execute("""CREATE TABLE IF NOT EXISTS stock_overrides (
        id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id),
        location_id INTEGER REFERENCES stock_locations(id), qty REAL NOT NULL, on_hand REAL NOT NULL,
        reason TEXT NOT NULL, source TEXT NOT NULL, ref TEXT,
        requested_by INTEGER REFERENCES users(id), approved_by INTEGER NOT NULL REFERENCES users(id),
        approval_id INTEGER REFERENCES pos_approvals(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")


def mode(db):
    r = db.execute("SELECT pos_negative_stock FROM company WHERE id=1").fetchone()
    m = r[0] if r else None
    return m if m in MODES else "block"     # not set (an upgraded file before it is saved): block


def set_mode(db, m, user):
    from .db import audit
    if m not in MODES:
        raise ValueError("Choose Block or Allow.")
    old = mode(db)
    db.execute("UPDATE company SET pos_negative_stock=? WHERE id=1", (m,))
    audit(db, "stock_negative_setting", f"{old} -> {m} by {user['username']}")


def allowed(item, m):
    """Whether this product may go below zero under business setting m ('block' / 'allow')."""
    a = item["allow_negative"] if "allow_negative" in item.keys() else None
    if a is not None:
        return bool(a)
    return m == "allow"


def _fmt(q):
    return f"{max(q, 0):g}"


def short_lines(db, lines, location_id):
    """[dict(item, have, want, where)] for each product the lines would take below zero at the location."""
    from .locations import several, qty_at, name_of, default_id
    at = location_id if location_id and several(db) else None
    want = defaultdict(float)
    for l in lines:
        if l.get("item_id"):
            want[l["item_id"]] += float(l.get("qty") or 0)
    out = []
    for iid, q in want.items():
        it = db.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone()
        if not it or not it["is_inventoried"] or q <= 0:
            continue
        have = qty_at(db, iid, at) if at else it["qty_on_hand"]
        if q <= have + 1e-9:
            continue
        out.append(dict(item=it, have=have, want=q, where=name_of(db, at or default_id(db))))
    return out


def message(shorts):
    """'Only 2 in stock at Main — ask an admin to override' (with the product named when there are several)."""
    if len(shorts) == 1:
        s = shorts[0]
        return f"Only {_fmt(s['have'])} in stock at {s['where']} — ask an admin to override. ({s['item']['name']}, selling {s['want']:g})"
    return "; ".join(f"{s['item']['name']}: only {_fmt(s['have'])} in stock at {s['where']}" for s in shorts) + \
        " — ask an admin to override."


def fingerprint(shorts, location_id, till_id, user_id):
    body = dict(items=sorted([s["item"]["id"], round(s["want"], 6)] for s in shorts), loc=location_id, till=till_id,
                user=user_id)
    return hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()[:32]


def record(db, shorts, location_id, reason, source, ref, requested_by, approved_by, approval_id=None):
    from .db import audit
    for s in shorts:
        from .biz_time import stamp   # the business's own clock: the "Sold below zero" report counts it on that day
        db.execute("INSERT INTO stock_overrides (item_id, location_id, qty, on_hand, reason, source, ref, requested_by,"
                   " approved_by, approval_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                   (s["item"]["id"], location_id, s["want"], s["have"], reason, source, ref, requested_by, approved_by,
                    approval_id, stamp(db)))
        audit(db, "stock_override", f"{s['item']['sku']} selling {s['want']:g} with {s['have']:g} at {s['where']}"
                                    f" ({source} {ref or ''}): {reason}")


def guard_move(db, item_id, location_id, qty_out):
    """A movement other than a sale (an adjustment, a transfer) that would take stock below zero at a location is
    refused under 'block' (or 'allow' when the product says Never)."""
    m = mode(db)
    if qty_out <= 0:
        return
    from .ledger import PostingError
    shorts = [s for s in short_lines(db, [dict(item_id=item_id, qty=qty_out)], location_id)
              if not allowed(s["item"], m)]
    if shorts:
        s = shorts[0]
        raise PostingError(f"Only {_fmt(s['have'])} {s['item']['name']} in stock at {s['where']}, so"
                           f" {qty_out:g} can't come out. Stock can't go below zero.")
