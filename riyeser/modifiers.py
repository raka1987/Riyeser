"""Priced options ("modifiers") on products, shared by every program: Size (Small, Large +1.00), Extras (extra
shot +0.50)... An option group is a list of choices; a product uses any number of groups; a product with variants
gives its groups to every variant.

On a sale the chosen options are part of the item's own line: its price is the item's price plus the options'
(prices as the customer pays them, in the item's own tax), and its name says what was chosen. That keeps
promotions, discounts, refunds, tax and split bills exactly as for any other line. A choice can be tied to a stock
item ("extra shot" uses 1 of "Espresso shot"): then selling it takes that stock and posts its cost, like any sale.
"""
import json

from .db import linked, round_cents, write_txn


class OptionError(ValueError):
    pass


def groups(db, active_only=True):
    """Every option group with its choices: [{id, name, required, min, max, choices: [{id, name, price, ...}]}]."""
    out = []
    for g in db.execute("SELECT * FROM option_groups" + (" WHERE active=1" if active_only else "")
                        + " ORDER BY sort, name, id").fetchall():
        ch = db.execute("SELECT c.*, i.name stock_name FROM option_choices c LEFT JOIN items i ON i.id=c.stock_item_id"
                        " WHERE c.group_id=?" + (" AND c.active=1" if active_only else "") + " ORDER BY c.sort, c.id",
                        (g["id"],)).fetchall()
        out.append(dict(id=g["id"], name=g["name"], required=bool(g["required"]), min=g["min_pick"] or 0,
                        max=g["max_pick"] or 0, active=bool(g["active"]),
                        choices=[dict(id=c["id"], name=c["name"], price=c["price"], stock_item_id=c["stock_item_id"],
                                      stock_qty=c["stock_qty"], stock_name=c["stock_name"], active=bool(c["active"]))
                                 for c in ch]))
    return out


def item_groups(db):
    """{item id: [group ids]} for every product that has options (a variant uses its product's)."""
    own = {}
    for r in db.execute("SELECT x.item_id, x.group_id FROM item_option_groups x JOIN option_groups g ON g.id=x.group_id"
                        " WHERE g.active=1 ORDER BY x.sort, g.sort, g.id"):
        own.setdefault(r["item_id"], []).append(r["group_id"])
    out = dict(own)
    if own:
        for r in db.execute("SELECT id, parent_id FROM items WHERE parent_id IS NOT NULL"):
            if r["parent_id"] in own and r["id"] not in out:
                out[r["id"]] = own[r["parent_id"]]
    return out


def groups_of(db, item):
    ids = [r["group_id"] for r in db.execute(
        "SELECT x.group_id FROM item_option_groups x JOIN option_groups g ON g.id=x.group_id WHERE x.item_id IN (?,?)"
        " AND g.active=1 ORDER BY x.sort, g.sort, g.id", (item["id"], item["parent_id"] or -1))]
    seen, out = set(), []
    for g in ids:
        if g not in seen:
            seen.add(g)
            out.append(g)
    return out


def resolve(db, item, chosen):
    """Check what was chosen for this product against its groups' rules. Returns the choices, in the groups'
    order: [{choice_id, group, name, price, stock_item_id, stock_qty}]. Raises with a plain message."""
    try:
        want = [int(x) for x in (chosen or [])]
    except (TypeError, ValueError):
        raise OptionError("The sale has an option that isn't on file.")
    if len(set(want)) != len(want):
        raise OptionError("An option was chosen twice.")
    allowed = groups_of(db, item)
    out, used = [], set()
    for gid in allowed:
        g = db.execute("SELECT * FROM option_groups WHERE id=?", (gid,)).fetchone()
        picks = [c for c in db.execute("SELECT * FROM option_choices WHERE group_id=? AND active=1 ORDER BY sort, id",
                                       (gid,)) if c["id"] in want]
        low = max(g["min_pick"] or 0, 1 if g["required"] else 0)
        if len(picks) < low:
            raise OptionError(f"Choose {'a' if low == 1 else low} {g['name']} for {item['name']}." if low == 1 else
                              f"Choose at least {low} of {g['name']} for {item['name']}.")
        if g["max_pick"] and len(picks) > g["max_pick"]:
            raise OptionError(f"Only {g['max_pick']} of {g['name']} can be chosen for {item['name']}.")
        for c in picks:
            used.add(c["id"])
            out.append(dict(choice_id=c["id"], group=g["name"], name=c["name"], price=c["price"] or 0,
                            stock_item_id=c["stock_item_id"], stock_qty=c["stock_qty"] or 1))
    if set(want) - used:
        raise OptionError(f"{item['name']} doesn't have one of the options chosen. Take it off and add it again.")
    return out


def text(mods):
    return ", ".join(m["name"] for m in mods or [])


def after_sale(db, doc_id, lines):
    """Once the invoice is saved: keep what was chosen on each line (for reports), and take the stock of choices
    tied to a stock item, posting its cost like any sale (so voiding the sale puts it all back)."""
    if not any(l.get("options") for l in lines):
        return
    write_txn(db)
    from .ledger import stock_out
    doc = db.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
    ids = [r["id"] for r in db.execute("SELECT id FROM document_lines WHERE document_id=? ORDER BY id", (doc_id,))]
    for n, l in enumerate(lines):
        mods = l.get("options")
        if not mods or n >= len(ids):
            continue
        db.execute("UPDATE document_lines SET options=? WHERE id=?", (json.dumps(mods), ids[n]))
        for m in mods:
            if not m.get("stock_item_id"):
                continue
            item = db.execute("SELECT * FROM items WHERE id=?", (m["stock_item_id"],)).fetchone()
            if not item or not item["is_inventoried"]:
                continue
            qty = float(l["qty"]) * float(m.get("stock_qty") or 1)
            cost = stock_out(db, item["id"], qty, doc["date"], "invoice", doc_id, doc["number"],
                             location_id=doc["location_id"])
            if cost and doc["entry_id"]:
                for acct, dr, cr in ((item["expense_account_id"] or linked(db, "cogs"), cost, 0),
                                     (item["asset_account_id"] or linked(db, "inventory"), 0, cost)):
                    db.execute("INSERT INTO journal_lines (entry_id, account_id, debit, credit, memo) VALUES (?,?,?,?,?)",
                               (doc["entry_id"], acct, dr, cr, f"COGS {item['sku']} (option {m['name']})"))


def refund_stock(db, line, qty, entry_id, on, location_id, memo):
    """A line with options is refunded: the stock its choices used comes back, at the cost it went out at."""
    from .ledger import stock_in
    try:
        mods = json.loads(line["options"]) if line["options"] else []
    except ValueError:
        mods = []
    for m in mods:
        if not m.get("stock_item_id"):
            continue
        item = db.execute("SELECT * FROM items WHERE id=?", (m["stock_item_id"],)).fetchone()
        if not item or not item["is_inventoried"]:
            continue
        q = float(qty) * float(m.get("stock_qty") or 1)
        mv = db.execute("SELECT unit_cost FROM stock_movements WHERE source_type='invoice' AND source_id=? AND"
                        " item_id=? ORDER BY id LIMIT 1", (line["document_id"], item["id"])).fetchone()
        cost = mv["unit_cost"] if mv else item["avg_cost"]
        stock_in(db, item["id"], q, cost, on, "pos_refund", entry_id, memo, location_id=location_id)
        amt = round_cents(cost * q)
        if amt:
            for acct, dr, cr in ((item["asset_account_id"] or linked(db, "inventory"), amt, 0),
                                 (item["expense_account_id"] or linked(db, "cogs"), 0, amt)):
                db.execute("INSERT INTO journal_lines (entry_id, account_id, debit, credit, memo) VALUES (?,?,?,?,?)",
                           (entry_id, acct, dr, cr, f"Refund stock {item['sku']} (option)"))


def stock_wanted(lines):
    """Extra lines for the stock check: what the chosen options need from stock."""
    out = []
    for l in lines:
        for m in l.get("options") or []:
            if m.get("stock_item_id"):
                out.append(dict(item_id=m["stock_item_id"], qty=float(l["qty"]) * float(m.get("stock_qty") or 1)))
    return out


def sold(db, start, end):
    """What options sold in a period (live sales and invoices): [{group, name, count, value}], most sold first."""
    out = {}
    for r in db.execute("SELECT l.qty, l.options, l.discount_pct FROM document_lines l JOIN documents d ON"
                        " d.id=l.document_id WHERE d.side='sale' AND d.status IN ('open','paid') AND"
                        " COALESCE(d.kind,'invoice')='invoice' AND l.options IS NOT NULL AND d.date BETWEEN ? AND ?",
                        (start, end)):
        try:
            mods = json.loads(r["options"])
        except ValueError:
            continue
        for m in mods:
            k = (m.get("group") or "", m.get("name") or "")
            x = out.setdefault(k, dict(group=k[0], name=k[1], count=0, value=0))
            x["count"] += r["qty"]
            x["value"] += round_cents(r["qty"] * (m.get("price") or 0) * (1 - (r["discount_pct"] or 0) / 100.0))
    return sorted(out.values(), key=lambda x: (-x["count"], x["group"], x["name"]))
