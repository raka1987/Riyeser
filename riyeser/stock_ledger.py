"""A product's stock ledger (owner, 9 Dec 2026, from the reference POS: "a live stock level per product backed by an
append-only movement ledger"). Riyeser already records every change in stock_movements; this reads it as a ledger:
each movement's kind in plain words, the signed quantity, where it came from, who did it and the running balance, and
whether the ledger adds up to the product's on hand figure.
"""
KINDS = {"opening": "Opening stock", "sale": "Sale", "purchase": "Purchase (received)", "void": "Void",
         "refund": "Refund", "return": "Return", "adjustment": "Adjustment", "stocktake": "Stocktake",
         "transfer": "Transfer"}
ADJUST_REASONS = ["Received stock", "Damaged", "Theft or loss", "Expired", "Count correction", "Returned to supplier",
                  "Used in the business", "Other"]


def kind_of(m):
    t, memo = m["source_type"], (m["memo"] or "")
    if t == "invoice":
        return "sale"
    if t in ("bill", "receive"):
        return "purchase"
    if t == "void":
        return "void"
    if t == "pos_refund":
        return "refund"
    if t in ("pos_return", "credit"):
        return "return"
    if t.startswith("transfer"):
        return "transfer"
    if t == "stock_adj":
        if memo.startswith("Stocktake"):
            return "stocktake"
        if memo.lower().startswith("opening"):
            return "opening"
        return "adjustment"
    return "adjustment"


def _who(db):
    users = {u["id"]: u["full_name"] or u["username"] for u in db.execute("SELECT id, full_name, username FROM users")}
    till = {r[0]: r[1] for r in db.execute("SELECT document_id, user_id FROM pos_sales")} \
        if db.execute("SELECT 1 FROM sqlite_master WHERE name='pos_sales'").fetchone() else {}
    made = {r[0]: r[1] for r in db.execute("SELECT id, created_by FROM journal_entries WHERE created_by IS NOT NULL")}

    def who(m):
        if m["source_type"] == "invoice" and m["source_id"] in till:
            return users.get(till[m["source_id"]], "")
        if m["source_type"] == "stock_adj" and m["source_id"] in made:
            return users.get(made[m["source_id"]], "")
        return ""
    return who


def _refs(db):
    docs = {r[0]: r[1] for r in db.execute("SELECT id, number FROM documents")}

    def ref(m):
        if m["source_type"] in ("invoice", "bill", "void", "receive", "credit"):
            return docs.get(m["source_id"], "")
        return ""
    return ref


def ledger(db, item_id, start=None, end=None, kind=None, location_id=None):
    """(rows newest first, summary). Each row: date, kind, kind_name, qty (signed), balance (after it), memo,
    reference, who, location. The balance runs over every movement (at the location, when one is chosen), so it's
    right whatever the date filter. summary: on hand, the ledger's total, whether they match, in and out in range."""
    locs = {r[0]: r[1] for r in db.execute("SELECT id, name FROM stock_locations")} \
        if db.execute("SELECT 1 FROM sqlite_master WHERE name='stock_locations'").fetchone() else {}
    cols = {r[1] for r in db.execute("PRAGMA table_info(stock_movements)")}
    who, ref = _who(db), _refs(db)
    bal, rows, qin, qout = 0.0, [], 0.0, 0.0
    for m in db.execute("SELECT * FROM stock_movements WHERE item_id=? ORDER BY date, id", (item_id,)).fetchall():
        loc = m["location_id"] if "location_id" in cols else None
        if location_id and loc != location_id:
            continue
        bal = round(bal + m["qty"], 6)
        k = kind_of(m)
        if (start and m["date"] < start) or (end and m["date"] > end) or (kind and k != kind):
            continue
        qin += m["qty"] if m["qty"] > 0 else 0
        qout += -m["qty"] if m["qty"] < 0 else 0
        rows.append(dict(id=m["id"], date=m["date"], kind=k, kind_name=KINDS[k], qty=m["qty"], balance=bal,
                         memo=m["memo"] or "", reference=ref(m), who=who(m), location=locs.get(loc, ""),
                         unit_cost=m["unit_cost"]))
    item = db.execute("SELECT qty_on_hand FROM items WHERE id=?", (item_id,)).fetchone()
    total = db.execute("SELECT COALESCE(SUM(qty),0) FROM stock_movements WHERE item_id=?", (item_id,)).fetchone()[0]
    on_hand = item["qty_on_hand"] if item else 0
    rows.reverse()
    return rows, dict(on_hand=on_hand, ledger_total=round(total, 6), matches=abs(total - on_hand) < 1e-6,
                      qty_in=qin, qty_out=qout, balance=bal)


def reconcile_all(db):
    """[(sku, name, on hand, ledger total)] for every stocked product whose ledger doesn't add up (should be none)."""
    return [(r["sku"], r["name"], r["qty_on_hand"], r["t"]) for r in db.execute(
        "SELECT i.sku, i.name, i.qty_on_hand, COALESCE((SELECT SUM(qty) FROM stock_movements m WHERE m.item_id=i.id),0)"
        " t FROM items i WHERE i.is_inventoried=1") if abs(r["t"] - r["qty_on_hand"]) > 1e-6]
