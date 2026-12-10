"""Stock and products from online (owner, 11 Dec 2026): what the owner or an admin changed in the Control centre
(Shops), done here at the till.

"This also allows admin to control stock and inventory from backend ... only if they are admin, and we keep a record
somewhere when changes or entries are done." Riyeser online keeps the record (who, when, why; never edited) and decides
who may make a change. This PC collects its shop's changes with its own key (shop_sync: sync_pull), does each one in
its company file once, and says how it went (sync_pull_ack). The online change wins (owner): a till that was offline
takes it when it is back. Then it sends fresh stock figures, so the Control centre shows the result.

  stock_adjust   set a product's stock at this shop to a count, or add / take away (a stock adjustment, with the reason)
  stock_receive  a delivery from a supplier: a supplier bill for what arrived (stock in, and what is owed)
  transfer_out   stock leaving this shop for another one (never below zero here)
  transfer_in    that stock arriving here (only after it left the other shop)
  product        a product's name, price, category, reorder level, on or off; or a new product

A change is done whole or not at all (a savepoint per change). Each one done is kept in online_changes with how it
went, so a second copy (a lost answer, two PCs sharing one company file) is never done twice. Products are found by
their id across files (items.uid) and then by SKU; nothing here ever asks a question at the till.
"""
from datetime import date, timedelta

from . import multishop as M

KINDS = ("stock_adjust", "stock_receive", "transfer_out", "transfer_in", "product")


class NotDone(Exception):
    """The change can't be done here, with the reason in plain words (it goes back to the record online)."""


def ensure_schema(db):
    db.execute("""CREATE TABLE IF NOT EXISTS online_changes (
        id INTEGER PRIMARY KEY,                 -- the change's number online (shop_changes.id)
        kind TEXT NOT NULL, ok INTEGER NOT NULL, result TEXT NOT NULL,
        made_by TEXT, why TEXT,
        done_at TEXT NOT NULL DEFAULT (datetime('now')),
        answered_at TEXT)                       -- Riyeser online has the answer""")


def _loc(db):
    from . import locations
    s = M.site(db) or {}
    return s.get("location_id") or locations.default_id(db)


def _item(db, line):
    """The product a line means: its id across files, else its SKU. NotDone when there isn't one."""
    k, sku = str(line.get("key") or ""), str(line.get("sku") or "")
    r = db.execute("SELECT * FROM items WHERE uid=?", (k,)).fetchone() if k else None
    if r is None and sku:
        r = db.execute("SELECT * FROM items WHERE sku=? COLLATE NOCASE", (sku,)).fetchone()
    if r is None:
        raise NotDone(f"No product {sku or line.get('name') or k} at this shop.")
    if not r["is_inventoried"]:
        raise NotDone(f"{r['name']} doesn't count its stock here.")
    return r


def _qty(q):
    return f"{q:g}"


def _cost(item, line=None):
    c = (line or {}).get("cost")
    return int(c) if c not in (None, "") and int(c) > 0 else (round(item["avg_cost"] or 0) or item["buy_price"] or None)


def _memo(c, words):
    who = c.get("made_by") or "an administrator"
    return f"{words} (online, by {who}: {(c.get('why') or '')[:120]})"


def _move(db, item, delta, memo, loc, line=None, below_zero_ok=False):
    from .ledger import stock_adjust, PostingError
    if abs(delta) < 1e-9:
        return
    try:
        stock_adjust(db, item["id"], date.today().isoformat(), delta, _cost(item, line) if delta > 0 else None, memo,
                     location_id=loc, below_zero_ok=below_zero_ok)
    except PostingError as e:
        raise NotDone(f"{item['name']}: {e}")


def _adjust(db, c):
    from . import locations
    loc, said = _loc(db), []
    for l in c["payload"]["lines"]:
        it = _item(db, l)
        now = locations.qty_at(db, it["id"], loc)
        q = float(l["qty"])
        delta = q - now if l.get("mode", "set") == "set" else q
        # a count is the truth (as a stocktake); taking away can't go below zero
        _move(db, it, delta, _memo(c, "Stock count" if l.get("mode", "set") == "set" else "Stock adjustment"), loc, l,
              below_zero_ok=l.get("mode", "set") == "set")
        said.append(f"{it['name']} {_qty(now)} → {_qty(now + delta)}")
    return "; ".join(said)


def _receive(db, c):
    from .ledger import save_document, PostingError
    p, loc = c["payload"], _loc(db)
    lines = []
    for l in p["lines"]:
        it = _item(db, l)
        cost = _cost(it, l)
        if not cost:
            raise NotDone(f"{it['name']}: type its cost (it has never been bought).")
        lines.append(dict(item_id=it["id"], description=it["name"], qty=float(l["qty"]), unit_price=cost, discount_pct=0,
                          account_id=None, tax_code_id=it["purchase_tax_code_id"], job_id=None))
    name = " ".join(str(p.get("supplier") or "").split())[:120]
    sup = db.execute("SELECT id, terms_days FROM contacts WHERE kind='supplier' AND name=? COLLATE NOCASE", (name,)).fetchone()
    if sup:
        sid, terms = sup["id"], sup["terms_days"]
    else:
        sid, terms = db.execute("INSERT INTO contacts (kind, name) VALUES ('supplier', ?)", (name,)).lastrowid, None
    if terms is None:
        r = db.execute("SELECT default_terms_days FROM company WHERE id=1").fetchone()
        terms = (r[0] if r else None) or 30
    on = date.today()
    try:
        bill = save_document(db, "purchase", dict(contact_id=sid, date=on.isoformat(), due_date=(on + timedelta(days=terms)).isoformat(),
                                                  reference=(p.get("reference") or "")[:60] or "Online delivery",
                                                  notes=_memo(c, "Delivery recorded online"), tax_inclusive=False, location_id=loc),
                             lines, "open")
    except PostingError as e:
        raise NotDone(str(e))
    n = db.execute("SELECT number FROM documents WHERE id=?", (bill,)).fetchone()
    return f"Bill {n[0] if n else bill} from {name}: " + ", ".join(f"{_qty(l['qty'])} {l['description']}" for l in lines)


def _transfer(db, c, out):
    loc, said = _loc(db), []
    other = c["payload"].get("other_name") or "another shop"
    for l in c["payload"]["lines"]:
        it = _item(db, l)
        q = float(l["qty"])
        _move(db, it, -q if out else q, _memo(c, f"Moved to {other}" if out else f"Moved from {other}"), loc, l)
        said.append(f"{_qty(q)} {it['name']}")
    return ("Sent to " if out else "Received from ") + other + ": " + ", ".join(said)


def _product(db, c):
    from .categories import remember
    p = c["payload"]
    r = db.execute("SELECT * FROM items WHERE sku=? COLLATE NOCASE", (p["sku"],)).fetchone()
    if r is None:
        if not p.get("new"):
            raise NotDone(f"No product with SKU {p['sku']} here.")
        from .countries import tax_code_id
        from .db import linked
        tax = tax_code_id(db, "standard")
        iid = db.execute("INSERT INTO items (sku, name, is_sold, is_bought, is_inventoried, sell_price, buy_price, income_account_id,"
                         " expense_account_id, asset_account_id, sale_tax_code_id, purchase_tax_code_id, reorder_level, active)"
                         " VALUES (?,?,1,1,1,?,0,?,?,?,?,?,?,1)",
                         (p["sku"][:64], p["name"][:120], int(p["price"]), linked(db, "default_income"), linked(db, "cogs"),
                          linked(db, "inventory"), tax, tax, float(p.get("reorder") or 0))).lastrowid
        import uuid
        db.execute("UPDATE items SET uid=? WHERE id=? AND uid IS NULL", (str(uuid.uuid4()), iid))
        if p.get("category"):
            db.execute("UPDATE items SET category=? WHERE id=?", (p["category"], iid))
            remember(db, p["category"])
        return f"Added {p['name']} ({p['sku']})"
    sets, said = [], []
    if p.get("name"):
        sets.append(("name", p["name"][:120]))
        said.append(f"name {p['name']}")
    if p.get("price") is not None:
        sets.append(("sell_price", int(p["price"])))
        said.append(f"price {int(p['price']) / 100:.2f}")
    if "category" in p:
        sets.append(("category", p["category"] or None))
        said.append(f"category {p['category'] or 'none'}")
        remember(db, p["category"])
    if p.get("reorder") is not None:
        sets.append(("reorder_level", float(p["reorder"])))
        said.append(f"reorder at {_qty(float(p['reorder']))}")
    if p.get("active") is not None:
        sets.append(("active", 1 if p["active"] else 0))
        said.append("on sale" if p["active"] else "taken off sale")
    if sets:
        db.execute(f"UPDATE items SET {', '.join(k + '=?' for k, _ in sets)} WHERE id=?", [v for _, v in sets] + [r["id"]])
    return f"{r['name']}: " + ", ".join(said)


DO = {"stock_adjust": _adjust, "stock_receive": _receive, "transfer_out": lambda db, c: _transfer(db, c, True),
      "transfer_in": lambda db, c: _transfer(db, c, False), "product": _product}


def apply(db, c):
    """Do one change from online, whole or not at all. Returns {'id', 'ok', 'result'} for sync_pull_ack."""
    ensure_schema(db)
    cid = int(c["id"])
    had = db.execute("SELECT ok, result FROM online_changes WHERE id=?", (cid,)).fetchone()
    if had:
        return dict(id=cid, ok=bool(had[0]), result=had[1])
    from .db import write_txn, audit
    write_txn(db)
    db.execute("SAVEPOINT online_change")
    try:
        if c.get("kind") not in DO:
            raise NotDone("This program doesn't know that kind of change yet. Update it from Help → Updates.")
        result, ok = DO[c["kind"]](db, c), True
        db.execute("RELEASE online_change")
    except NotDone as e:
        db.execute("ROLLBACK TO online_change")
        db.execute("RELEASE online_change")
        result, ok = str(e), False
    except Exception as e:  # noqa: BLE001  (anything else: not done, and said so; the till carries on)
        db.execute("ROLLBACK TO online_change")
        db.execute("RELEASE online_change")
        result, ok = f"Couldn't do it here: {str(e)[:200]}", False
    result = (result or ("Done" if ok else "Not done"))[:480]
    db.execute("INSERT INTO online_changes (id, kind, ok, result, made_by, why) VALUES (?,?,?,?,?,?)",
               (cid, c.get("kind") or "", 1 if ok else 0, result, (c.get("made_by") or "")[:120], (c.get("why") or "")[:300]))
    audit(db, "online_change", f"{'Done' if ok else 'Not done'} #{cid} {c.get('kind')}: {result}"[:500])
    return dict(id=cid, ok=ok, result=result)


def apply_all(db, changes):
    """Every change collected, in order; then fresh stock figures for the Control centre. Committed here."""
    out = [apply(db, c) for c in changes or []]
    if out:
        M.stock_snapshot(db)
    db.commit()
    return out


def unanswered(db):
    """Changes done here whose answer Riyeser online hasn't taken yet (a lost answer): sent again."""
    ensure_schema(db)
    return [dict(id=r[0], ok=bool(r[1]), result=r[2]) for r in
            db.execute("SELECT id, ok, result FROM online_changes WHERE answered_at IS NULL ORDER BY id LIMIT 100")]


def answered(db, ids):
    if ids:
        db.execute("UPDATE online_changes SET answered_at=datetime('now') WHERE id IN (%s)" % ",".join("?" * len(ids)), list(ids))


def recent(db, n=20):
    ensure_schema(db)
    return db.execute("SELECT * FROM online_changes ORDER BY id DESC LIMIT ?", (n,)).fetchall()
