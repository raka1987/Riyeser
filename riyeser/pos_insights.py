"""POS 2.13.0 (Phase 5.1, P1): the detailed reports and the rows behind each dashboard figure.

One shared layer for Retail and Restaurant (and the shop counter in Accounting). Every report here takes the same
filters (dates, location, till, cashier, category, product, hour, how paid), shows a table with a total row, and
downloads as a CSV with exactly the same filters, so the screen, the file and the dashboard always agree.

The rules are the Today screen's and the Sales reports' (riyeser/views/pos_reports.py):
  * a sale counts on its invoice date, a refund on the day it was given; voided sales are left out;
  * money is whole cents; an amount is what the customer paid (tax included);
  * a sale's location is its own (documents.location_id) or else its till's, else the default location.

Reports:
  sales        the sales (and refunds) behind a figure: Today's takings, a sales-by-hour bar, a payment method,
               a cashier
  items        the lines sold behind a figure (a best seller, a category)
  by_item, by_category, by_cashier, by_location, by_hour
               sales less refunds, grouped (with quantities, discounts and gross profit)
  discounts    every discounted line, the cashier's own discount kept apart from promotions
  approvals    manager and administrator approvals (discounts, voids, refunds, No sale, selling below zero)
  movements    every stock movement (sales, purchases, adjustments, transfers, stocktakes, refunds)
  transfers    stock transfers, line by line: asked, sent, received, damaged, short
  stocktakes   stocktake differences (expected, counted, difference, value, reason)
  overrides    sales an administrator let go below zero
"""
import json
from collections import OrderedDict
from datetime import date

UNCATEGORISED = "No category"

# what each report is, in plain words: (title, intro, admin only)
KINDS = OrderedDict([
    ("sales", ("Sales", "Each sale (and refund) behind the figure, with its receipt.", False)),
    ("items", ("Items sold", "Each line sold behind the figure.", False)),
    ("by_item", ("Sales by product", "What each product sold, less refunds.", True)),
    ("by_category", ("Sales by category", "What each category sold, less refunds.", True)),
    ("by_cashier", ("Sales by cashier", "Who sold what, less the refunds they gave.", True)),
    ("by_location", ("Sales by location", "Each shop or stock location's sales, less refunds.", True)),
    ("by_hour", ("Sales by hour", "When in the day the sales came in.", True)),
    ("discounts", ("Discounts", "Every discounted line: the cashier's own discount apart from promotions.", True)),
    ("approvals", ("Approvals", "Who asked, who approved, what and why.", True)),
    ("movements", ("Stock movements", "Every change to stock: sales, deliveries, adjustments, transfers, counts.", True)),
    ("transfers", ("Stock transfers", "Each transfer line: asked for, sent, received, damaged and short.", True)),
    ("stocktakes", ("Stocktake differences", "What was counted against what was expected.", True)),
    ("overrides", ("Sold below zero", "Sales an administrator let go below zero, with the reason.", True)),
])
SALES_KINDS = ("by_item", "by_category", "by_cashier", "by_location", "by_hour", "discounts", "approvals")
STOCK_KINDS = ("movements", "transfers", "stocktakes", "overrides")
DRILL_KINDS = ("sales", "items")

MOVE_NAMES = {"invoice": "Sale", "bill": "Delivery (bill)", "stock_adj": "Adjustment", "transfer_transit": "Transfer",
              "transfer": "Transfer", "pos_refund": "Refund", "pos_return": "Return (no receipt)",
              "stocktake": "Stocktake", "credit": "Credit note", "receive": "Delivery"}
APPROVAL_NAMES = {"discount": "Discount", "void": "Void", "refund": "Refund", "no_sale": "No sale",
                  "stock": "Below zero", "return": "Return", "close": "Close till", "price": "Price change"}
FILTER_KEYS = ("loc", "till", "user", "cat", "item", "hour", "method")


def _int(v):
    try:
        return int(str(v).strip())
    except (TypeError, ValueError):
        return None


def filters_from(args):
    """The filters asked for (only the ones given): {loc, till, user, cat, item, hour, method}."""
    f = {}
    for k in ("loc", "till", "user", "item", "hour"):
        v = _int(args.get(k))
        if v is not None and (k != "hour" or 0 <= v <= 23):
            f[k] = v
    if (args.get("cat") or "").strip():
        f["cat"] = args.get("cat").strip()
    if (args.get("method") or "").strip():
        f["method"] = args.get("method").strip()[:20]
    return f


def _users(db):
    return {u["id"]: u["full_name"] or u["username"] for u in db.execute("SELECT id, full_name, username FROM users")}


def _locs(db):
    return {r["id"]: r["name"] for r in db.execute("SELECT id, name FROM stock_locations")}


def _default(db):
    from .locations import default_id
    return default_id(db)


def _hour(stamp):
    try:
        return int(str(stamp)[11:13])
    except (TypeError, ValueError):
        return None


def hour_label(h):
    return f"{(h % 12) or 12}{'am' if h < 12 else 'pm'}" if h is not None else ""


# ------------------------------------------------------------ sales and refunds, with everything they are filtered by
def sales(db, start, end):
    """Live and voided sales in the dates, each with its location, hour and tenders."""
    from .biz_time import half_open
    lo, hi = half_open(start, end)
    dflt = _default(db)
    rows = db.execute(
        "SELECT p.id, p.document_id, p.till_id, p.user_id, p.method, p.voided, p.created_at, d.date, d.number,"
        " d.total, d.tax_total, c.name cname, COALESCE(d.location_id, t.location_id, ?) loc"
        " FROM pos_sales p JOIN documents d ON d.id=p.document_id LEFT JOIN contacts c ON c.id=d.contact_id"
        " LEFT JOIN pos_tills t ON t.id=p.till_id WHERE d.date >= ? AND d.date < ? ORDER BY d.date, p.created_at, p.id",
        (dflt, lo, hi)).fetchall()
    tenders = {}
    if rows:
        for t in db.execute("SELECT t.sale_id, t.method, SUM(t.amount) a FROM pos_tenders t JOIN pos_sales p ON"
                            " p.id=t.sale_id JOIN documents d ON d.id=p.document_id WHERE d.date >= ? AND d.date < ?"
                            " GROUP BY t.sale_id, t.method", (lo, hi)):
            tenders.setdefault(t["sale_id"], {})[t["method"]] = t["a"]
    return [dict(r, hour=_hour(r["created_at"]), tenders=tenders.get(r["id"], {})) for r in rows]


def _share(amount, part, whole):
    if not whole:
        return 0
    return int(round(amount * min(part / whole, 1)))


def refunds(db, start, end):
    """Refunds (with a receipt) and returns without one, given in the dates: each with its lines
    [dict(item_id, name, sku, cat, qty, gross, tax)] whose amounts add up to exactly what was paid back."""
    from .biz_time import half_open
    lo, hi = half_open(start, end)
    dflt = _default(db)
    out = []
    for r in db.execute(
            "SELECT r.*, d.number, p.till_id, COALESCE(d.location_id, t.location_id, ?) loc FROM pos_refunds r"
            " JOIN pos_sales p ON p.id=r.sale_id JOIN documents d ON d.id=p.document_id LEFT JOIN pos_tills t"
            " ON t.id=p.till_id WHERE r.created_at >= ? AND r.created_at < ? ORDER BY r.created_at, r.id",
            (dflt, lo, hi)).fetchall():
        try:
            want = {int(k): float(v) for k, v in json.loads(r["lines"] or "{}").items()}
        except (ValueError, TypeError, AttributeError):
            want = {}
        got = []
        for lid, q in want.items():
            l = db.execute(
                "SELECT l.*, i.name iname, i.sku, COALESCE(NULLIF(i.category,''), NULLIF(par.category,''), '') cat"
                " FROM document_lines l LEFT JOIN items i ON i.id=l.item_id LEFT JOIN items par ON par.id=i.parent_id"
                " WHERE l.id=?", (lid,)).fetchone()
            if l:
                got.append(dict(item_id=l["item_id"], name=l["iname"] or l["description"] or "", sku=l["sku"] or "",
                                cat=l["cat"] or "", qty=q, gross=_share(l["net_amount"] + l["tax_amount"], q, l["qty"]),
                                tax=_share(l["tax_amount"], q, l["qty"]),
                                cost=round((l["unit_cost"] or 0) * q) if "unit_cost" in l.keys() else 0))
        if got:   # put any cent left over on the biggest line, so the parts add up to what was paid back
            big = max(got, key=lambda x: x["gross"])
            big["gross"] += r["amount"] - sum(x["gross"] for x in got)
            big["tax"] += r["tax"] - sum(x["tax"] for x in got)
        out.append(dict(id=r["id"], kind="refund", created_at=r["created_at"], number=r["number"], sale_id=r["sale_id"],
                        till_id=r["till_id"], user_id=r["user_id"], method=r["method"], amount=r["amount"],
                        tax=r["tax"], reason=r["reason"] or "", loc=r["loc"], hour=_hour(r["created_at"]), lines=got))
    for r in db.execute("SELECT r.*, COALESCE(t.location_id, ?) loc FROM pos_returns r LEFT JOIN pos_tills t"
                        " ON t.id=r.till_id WHERE r.created_at >= ? AND r.created_at < ? ORDER BY r.id",
                        (dflt, lo, hi)).fetchall():
        got = []
        for x in json.loads(r["lines"] or "[]"):
            it = db.execute("SELECT i.name, i.sku, COALESCE(NULLIF(i.category,''), NULLIF(par.category,''), '') cat,"
                            " i.avg_cost FROM items i LEFT JOIN items par ON par.id=i.parent_id WHERE i.id=?",
                            (x.get("item_id"),)).fetchone()
            got.append(dict(item_id=x.get("item_id"), name=(it["name"] if it else x.get("name")) or "",
                            sku=it["sku"] if it else "", cat=it["cat"] if it else "", qty=float(x.get("qty") or 0),
                            gross=int(x.get("gross") or 0), tax=int(x.get("tax") or 0),
                            cost=round((it["avg_cost"] if it else 0) * float(x.get("qty") or 0))))
        out.append(dict(id=r["id"], kind="return", created_at=r["created_at"], number="No receipt", sale_id=None,
                        till_id=r["till_id"], user_id=r["user_id"], method=r["method"], amount=r["amount"],
                        tax=r["tax"], reason=r["reason"] or "", loc=r["loc"], hour=_hour(r["created_at"]), lines=got))
    out.sort(key=lambda r: (r["created_at"], r["id"]))
    return out


def lines(db, start, end):
    """The lines of live sales in the dates, each with its sale's till, cashier, location and hour, its category,
    the discount in cents and the part of it that came from promotions."""
    from .biz_time import half_open
    lo, hi = half_open(start, end)
    dflt = _default(db)
    rows = db.execute(
        "SELECT l.*, d.date, d.number, p.id sale_id, p.till_id, p.user_id, p.created_at,"
        " COALESCE(d.location_id, t.location_id, ?) loc, i.name iname, i.sku,"
        " COALESCE(NULLIF(i.category,''), NULLIF(par.category,''), '') cat"
        " FROM pos_sales p JOIN documents d ON d.id=p.document_id JOIN document_lines l ON l.document_id=d.id"
        " LEFT JOIN items i ON i.id=l.item_id LEFT JOIN items par ON par.id=i.parent_id"
        " LEFT JOIN pos_tills t ON t.id=p.till_id WHERE d.date >= ? AND d.date < ? AND p.voided=0"
        " ORDER BY d.date, p.created_at, l.id", (dflt, lo, hi)).fetchall()
    promo = {}
    if rows:
        for r in db.execute("SELECT s.line_id, SUM(s.amount) a, GROUP_CONCAT(s.name, ', ') names FROM pos_sale_promos s"
                            " JOIN documents d ON d.id=s.document_id WHERE d.date >= ? AND d.date < ?"
                            " GROUP BY s.line_id", (lo, hi)):
            promo[r["line_id"]] = (r["a"] or 0, r["names"] or "")
    out = []
    for l in rows:
        disc = int(round(l["qty"] * l["unit_price"] * (l["discount_pct"] or 0) / 100.0))
        p_amt, p_names = promo.get(l["id"], (0, ""))
        # the cashier's own part, from what the line kept (manual_pct, 2.13.0): the line before the cashier's
        # discount was final / (1 - manual%); the rest of the discount came from promotions. Older lines: the
        # promotions' amounts (recorded with tax) brought to the same basis as the line.
        final = l["qty"] * l["unit_price"] - disc
        mp = l["manual_pct"]
        if disc and mp is not None and mp < 100:
            manual = int(round(final / (1 - mp / 100.0) - final)) if mp > 0 else 0
            p_amt = max(disc - manual, 0)
        else:
            gross = l["net_amount"] + l["tax_amount"]
            p_amt = min(int(round(p_amt * l["net_amount"] / gross)) if gross else p_amt, disc) if disc else 0
        cost = round((l["unit_cost"] or 0) * l["qty"]) if l["unit_cost"] is not None else None
        out.append(dict(id=l["id"], sale_id=l["sale_id"], number=l["number"], date=l["date"],
                        created_at=l["created_at"], hour=_hour(l["created_at"]), till_id=l["till_id"],
                        user_id=l["user_id"], loc=l["loc"], item_id=l["item_id"],
                        name=l["iname"] or l["description"] or "(no description)", sku=l["sku"] or "",
                        cat=l["cat"] or "", qty=l["qty"], gross=l["net_amount"] + l["tax_amount"],
                        tax=l["tax_amount"], net=l["net_amount"], discount=disc, promo=p_amt, promo_names=p_names,
                        manual=max(disc - p_amt, 0), manual_pct=l["manual_pct"], pct=l["discount_pct"] or 0,
                        cost=cost))
    return out


def _sale_ok(s, f):
    if "till" in f and s["till_id"] != f["till"]:
        return False
    if "user" in f and s["user_id"] != f["user"]:
        return False
    if "loc" in f and s["loc"] != f["loc"]:
        return False
    if "hour" in f and s["hour"] != f["hour"]:
        return False
    return True


def _line_ok(l, f):
    if "item" in f and l["item_id"] != f["item"]:
        return False
    if "cat" in f and (l["cat"] or UNCATEGORISED) != f["cat"] and l["cat"] != f["cat"]:
        return False
    return True


def _cat(c):
    return c or UNCATEGORISED


# ------------------------------------------------------------ the reports
def col(key, label, kind="text"):
    return dict(key=key, label=label, kind=kind)


def report(db, kind, start, end, f, money=None):
    """dict(kind, title, intro, cols, rows, total, note) for one report with its filters."""
    title, intro, _admin = KINDS[kind]
    out = globals()["_r_" + kind](db, start, end, f)
    out.update(kind=kind, title=title, intro=out.get("intro") or intro)
    out.setdefault("note", "")
    return out


def _r_sales(db, start, end, f):
    """Each sale (and refund) behind a figure. With a product or category filter, a sale's amount is its matching
    lines; with a payment method, the part of the sale paid that way. Refunds are listed (as minus amounts) except
    for an hour, product or category, so the total is the dashboard's figure exactly."""
    users, locs, tills = _users(db), _locs(db), _tills(db)
    want_lines = "item" in f or "cat" in f
    by_sale = {}
    if want_lines:
        for l in lines(db, start, end):
            if _line_ok(l, f):
                x = by_sale.setdefault(l["sale_id"], [0, 0])
                x[0] += l["gross"]
                x[1] += l["tax"]
    rows = []
    for s in sales(db, start, end):
        if s["voided"] or not _sale_ok(s, f):
            continue
        amount, tax = s["total"], s["tax_total"]
        if want_lines:
            if s["id"] not in by_sale:
                continue
            amount, tax = by_sale[s["id"]]
        if "method" in f:
            if f["method"] not in s["tenders"]:
                continue
            amount, tax = s["tenders"][f["method"]], None
        rows.append(dict(when=s["created_at"][:16], receipt=s["number"], sale_id=s["id"], customer=s["cname"] or "",
                         till=tills.get(s["till_id"], ""), who=users.get(s["user_id"], "Unknown"),
                         location=locs.get(s["loc"], ""), paid=_paid(s), amount=amount, tax=tax))
    if not ("hour" in f or want_lines):
        for r in refunds(db, start, end):
            if "till" in f and r["till_id"] != f["till"] or "user" in f and r["user_id"] != f["user"] \
                    or "loc" in f and r["loc"] != f["loc"] or "method" in f and r["method"] != f["method"]:
                continue
            rows.append(dict(when=r["created_at"][:16], receipt=("Refund of " + r["number"]) if r["sale_id"]
                             else "Return without a receipt", sale_id=r["sale_id"], customer="",
                             till=tills.get(r["till_id"], ""), who=users.get(r["user_id"], "Unknown"),
                             location=locs.get(r["loc"], ""), paid=_method_name(r["method"]), amount=-r["amount"],
                             tax=None if "method" in f else -r["tax"], refund=True))
        rows.sort(key=lambda x: x["when"])
    count = sum(1 for r in rows if not r.get("refund"))
    cols = [col("when", "When", "when"), col("receipt", "Receipt", "receipt"), col("customer", "Customer"),
            col("till", "Till"), col("who", "Cashier"), col("location", "Location"), col("paid", "Paid by"),
            col("amount", "Amount", "money")]
    if "method" not in f:
        cols.append(col("tax", "Tax", "money"))
    total = dict(when=f"{count} sale{'' if count == 1 else 's'}", amount=sum(r["amount"] for r in rows),
                 tax=sum(r["tax"] or 0 for r in rows))
    return dict(cols=cols, rows=rows, total=total, count=count)


def _tills(db):
    return {t["id"]: t["name"] for t in db.execute("SELECT id, name FROM pos_tills")}


def _method_name(m):
    try:
        from .views.pos import METHOD_LABELS
        return METHOD_LABELS.get(m, (m or "").title())
    except Exception:  # noqa: BLE001
        return (m or "").title()


def _paid(s):
    ms = [m for m in s["tenders"] if s["tenders"][m]] or [s["method"]]
    return " + ".join(_method_name(m) for m in ms)


def _r_items(db, start, end, f):
    users, tills = _users(db), _tills(db)
    sale_ok = {s["id"] for s in sales(db, start, end) if not s["voided"] and _sale_ok(s, f)}
    rows = []
    for l in lines(db, start, end):
        if l["sale_id"] not in sale_ok or not _line_ok(l, f):
            continue
        rows.append(dict(when=l["created_at"][:16], receipt=l["number"], sale_id=l["sale_id"], product=l["name"],
                         sku=l["sku"], category=_cat(l["cat"]), qty=l["qty"], discount=l["discount"],
                         amount=l["gross"], who=users.get(l["user_id"], "Unknown"), till=tills.get(l["till_id"], "")))
    cols = [col("when", "When", "when"), col("receipt", "Receipt", "receipt"), col("product", "Product"),
            col("sku", "Code"), col("category", "Category"), col("who", "Cashier"), col("qty", "Qty", "qty"),
            col("discount", "Discount", "money"), col("amount", "Amount", "money")]
    total = dict(when=f"{len(rows)} line{'' if len(rows) == 1 else 's'}", qty=sum(r["qty"] for r in rows),
                 discount=sum(r["discount"] for r in rows), amount=sum(r["amount"] for r in rows))
    return dict(cols=cols, rows=rows, total=total)


def _grouped(db, start, end, f, key, name):
    """Sales less refunds grouped by key(line-or-refund) -> group id, name(group id) -> label."""
    sale_rows = {s["id"]: s for s in sales(db, start, end) if not s["voided"] and _sale_ok(s, f)}
    groups = {}

    def g(k):
        return groups.setdefault(k, dict(group=k, name=name(k), sales=set(), qty=0.0, gross=0, refunds=0,
                                         refund_qty=0.0, discount=0, tax=0, cost=0, cost_known=True))
    for l in lines(db, start, end):
        if l["sale_id"] not in sale_rows or not _line_ok(l, f):
            continue
        x = g(key(l))
        x["sales"].add(l["sale_id"])
        x["qty"] += l["qty"]
        x["gross"] += l["gross"]
        x["tax"] += l["tax"]
        x["discount"] += l["discount"]
        if l["cost"] is None:
            x["cost_known"] = False
        else:
            x["cost"] += l["cost"]
    for r in refunds(db, start, end):
        if "till" in f and r["till_id"] != f["till"] or "user" in f and r["user_id"] != f["user"] \
                or "loc" in f and r["loc"] != f["loc"] or "hour" in f and r["hour"] != f["hour"]:
            continue
        for l in r["lines"]:
            ll = dict(l, user_id=r["user_id"], loc=r["loc"], hour=r["hour"], till_id=r["till_id"])
            if not _line_ok(ll, f):
                continue
            x = g(key(ll))
            x["refunds"] += l["gross"]
            x["refund_qty"] += l["qty"]
            x["tax"] -= l["tax"]
            x["cost"] -= l["cost"] or 0
    rows = []
    for x in groups.values():
        x["count"] = len(x.pop("sales"))
        x["net_qty"] = x["qty"] - x["refund_qty"]
        x["net"] = x["gross"] - x["refunds"]
        x["net_ex"] = x["net"] - x["tax"]
        x["profit"] = (x["net_ex"] - x["cost"]) if x["cost_known"] else None
        rows.append(x)
    return rows


def _money_total(rows, keys):
    return {k: sum((r.get(k) or 0) for r in rows) for k in keys}


GROUP_COLS = [col("count", "Sales", "int"), col("net_qty", "Qty", "qty"), col("gross", "Sold", "money"),
              col("refunds", "Refunded", "money"), col("discount", "Discounts", "money"), col("net", "Net", "money"),
              col("tax", "Tax", "money"), col("profit", "Gross profit", "money")]
GROUP_SUMS = ("net_qty", "gross", "refunds", "discount", "net", "tax", "profit")


def _group_report(rows, first, sort):
    rows.sort(key=sort)
    total = _money_total(rows, GROUP_SUMS)
    total["name"] = "Total"
    total["count"] = None
    return dict(cols=[first] + GROUP_COLS, rows=rows, total=total,
                note="Gross profit is net sales before tax, less what the items cost when they were sold. A line "
                     "sold before 2.13.0 has no recorded cost, so its product shows no profit.")


def _r_by_item(db, start, end, f):
    items = {r["id"]: r for r in db.execute("SELECT id, name, sku FROM items")}
    rows = _grouped(db, start, end, f, lambda l: l["item_id"] or ("d", l.get("name")),
                    lambda k: (items[k]["name"] if k in items else (k[1] if isinstance(k, tuple) else "")))
    for r in rows:
        r["sku"] = items[r["group"]]["sku"] if r["group"] in items else ""
        r["drill"] = dict(item=r["group"]) if r["group"] in items else None
    out = _group_report(rows, col("name", "Product", "drill"), lambda x: (-x["net"], x["name"].lower()))
    out["cols"].insert(1, col("sku", "Code"))
    return out


def _r_by_category(db, start, end, f):
    rows = _grouped(db, start, end, f, lambda l: _cat(l["cat"]), lambda k: k)
    for r in rows:
        r["drill"] = dict(cat=r["group"])
    return _group_report(rows, col("name", "Category", "drill"), lambda x: (-x["net"], x["name"].lower()))


def _r_by_cashier(db, start, end, f):
    users = _users(db)
    rows = _grouped(db, start, end, f, lambda l: l["user_id"], lambda k: users.get(k, "Unknown"))
    for r in rows:
        r["drill"] = dict(user=r["group"]) if r["group"] else None
    return _group_report(rows, col("name", "Cashier", "drill"), lambda x: (-x["net"], x["name"].lower()))


def _r_by_location(db, start, end, f):
    locs = _locs(db)
    rows = _grouped(db, start, end, f, lambda l: l["loc"], lambda k: locs.get(k, "Main"))
    for r in rows:
        r["drill"] = dict(loc=r["group"])
    return _group_report(rows, col("name", "Location", "drill"), lambda x: (-x["net"], x["name"].lower()))


def _r_by_hour(db, start, end, f):
    rows = _grouped(db, start, end, f, lambda l: l["hour"], hour_label)
    for r in rows:
        r["drill"] = dict(hour=r["group"]) if r["group"] is not None else None
    out = _group_report(rows, col("name", "Hour", "drill"), lambda x: (x["group"] is None, x["group"] or 0))
    out["note"] = "Refunds count in the hour they were given. " + out["note"]
    return out


def _r_discounts(db, start, end, f):
    users = _users(db)
    sale_ok = {s["id"] for s in sales(db, start, end) if not s["voided"] and _sale_ok(s, f)}
    rows = []
    for l in lines(db, start, end):
        if not l["discount"] or l["sale_id"] not in sale_ok or not _line_ok(l, f):
            continue
        rows.append(dict(when=l["created_at"][:16], receipt=l["number"], sale_id=l["sale_id"], product=l["name"],
                         who=users.get(l["user_id"], "Unknown"), pct=l["pct"], manual=l["manual"], promo=l["promo"],
                         promo_names=l["promo_names"], discount=l["discount"], amount=l["gross"]))
    cols = [col("when", "When", "when"), col("receipt", "Receipt", "receipt"), col("product", "Product"),
            col("who", "Cashier"), col("pct", "Discount %", "pct"), col("manual", "Cashier's discount", "money"),
            col("promo", "Promotions", "money"), col("promo_names", "Promotion"), col("discount", "Total off", "money"),
            col("amount", "Sold for", "money")]
    total = _money_total(rows, ("manual", "promo", "discount", "amount"))
    total["when"] = f"{len(rows)} line{'' if len(rows) == 1 else 's'}"
    return dict(cols=cols, rows=rows, total=total,
                note="“Cashier's discount” is what the cashier took off by hand (a line or the whole sale); "
                     "“Promotions” is what promotions took off. Approvals for the bigger discounts are under Approvals.")


def _r_approvals(db, start, end, f):
    from .biz_time import half_open
    lo, hi = half_open(start, end)
    users, tills = _users(db), _tills(db)
    have = {r["name"] for r in db.execute("PRAGMA table_info(pos_approvals)")}
    rows = []
    for a in db.execute("SELECT * FROM pos_approvals WHERE created_at >= ? AND created_at < ? ORDER BY created_at, id",
                        (lo, hi)).fetchall():
        if "user" in f and a["requested_by"] != f["user"] and a["approved_by"] != f["user"]:
            continue
        if "till" in f and a["till_id"] != f["till"]:
            continue
        if "loc" in f and "location_id" in have and a["location_id"] not in (None, f["loc"]):
            continue
        detail = ""
        if "pct" in have and a["pct"] is not None:
            detail = f"{a['pct']:g}%"
        if "original_total" in have and a["original_total"] is not None and a["final_total"] is not None:
            detail = (detail + " · " if detail else "") + f"{a['original_total'] / 100:,.2f} → {a['final_total'] / 100:,.2f}"
        rows.append(dict(when=a["created_at"][:16], what=APPROVAL_NAMES.get(a["action"], a["action"].title()),
                         asked=users.get(a["requested_by"], ""), approved=users.get(a["approved_by"], ""),
                         till=tills.get(a["till_id"], ""), detail=detail, reason=a["reason"] or "",
                         rule=(a["policy"] or "") if "policy" in have else "",
                         used="Yes" if a["used_at"] else "Not used", how=(a["method"] or "").upper()))
    cols = [col("when", "When", "when"), col("what", "What"), col("asked", "Asked by"), col("approved", "Approved by"),
            col("till", "Till"), col("detail", "Details"), col("rule", "Rule"), col("reason", "Reason"),
            col("used", "Used")]
    return dict(cols=cols, rows=rows, total=dict(when=f"{len(rows)} approval{'' if len(rows) == 1 else 's'}"))


def _items_meta(db):
    return {r["id"]: r for r in db.execute(
        "SELECT i.id, i.name, i.sku, i.avg_cost, COALESCE(NULLIF(i.category,''), NULLIF(p.category,''), '') cat"
        " FROM items i LEFT JOIN items p ON p.id=i.parent_id")}


def _r_movements(db, start, end, f):
    from .biz_time import half_open
    lo, hi = half_open(start, end)
    items, locs = _items_meta(db), _locs(db)
    rows = []
    for m in db.execute("SELECT * FROM stock_movements WHERE date >= ? AND date < ? ORDER BY date, id",
                        (lo, hi)).fetchall():
        it = items.get(m["item_id"])
        if not it or ("item" in f and m["item_id"] != f["item"]) or ("cat" in f and _cat(it["cat"]) != f["cat"]) \
                or ("loc" in f and m["location_id"] != f["loc"]):
            continue
        rows.append(dict(when=m["date"], product=it["name"], sku=it["sku"], location=locs.get(m["location_id"], ""),
                         what=MOVE_NAMES.get(m["source_type"], m["source_type"].replace("_", " ").title()),
                         memo=m["memo"] or "", qty_in=m["qty"] if m["qty"] > 0 else 0,
                         qty_out=-m["qty"] if m["qty"] < 0 else 0, value=int(round(m["qty"] * m["unit_cost"]))))
    cols = [col("when", "Date", "date"), col("product", "Product"), col("sku", "Code"), col("location", "Location"),
            col("what", "What"), col("memo", "Details"), col("qty_in", "In", "qty"), col("qty_out", "Out", "qty"),
            col("value", "Value", "money")]
    total = _money_total(rows, ("qty_in", "qty_out", "value"))
    total["when"] = f"{len(rows)} movement{'' if len(rows) == 1 else 's'}"
    return dict(cols=cols, rows=rows, total=total, note="Value is at cost (a minus value is stock going out).")


def _r_transfers(db, start, end, f):
    from .biz_time import half_open
    from .transfers import STATUS
    lo, hi = half_open(start, end)
    items, locs = _items_meta(db), _locs(db)
    rows = []
    for t in db.execute("SELECT * FROM stock_transfers WHERE created_at >= ? AND created_at < ? ORDER BY created_at,"
                        " id", (lo, hi)).fetchall():
        if "loc" in f and f["loc"] not in (t["from_id"], t["to_id"]):
            continue
        for l in db.execute("SELECT * FROM stock_transfer_lines WHERE transfer_id=? ORDER BY id", (t["id"],)):
            it = items.get(l["item_id"])
            if not it or ("item" in f and l["item_id"] != f["item"]) or ("cat" in f and _cat(it["cat"]) != f["cat"]):
                continue
            sent = l["qty_sent"] if l["qty_sent"] is not None else 0
            arrived = l["qty_received"] or 0
            damaged = l["qty_damaged"] or 0
            short = max(sent - arrived - damaged - (l["qty_returned"] or 0), 0) \
                if t["status"] in ("partial", "received", "reconciled", "closed") else 0
            rows.append(dict(when=t["created_at"][:10], number=t["number"], transfer_id=t["id"],
                             route=f"{locs.get(t['from_id'], '')} → {locs.get(t['to_id'], '')}",
                             status=STATUS.get(t["status"], t["status"]), product=it["name"], asked=l["qty"],
                             sent=sent, received=arrived, damaged=damaged, short=short,
                             extra=l["qty_excess"] or 0, reason=l["reason"] or ""))
    cols = [col("when", "Made", "date"), col("number", "Transfer", "transfer"), col("route", "From → to"),
            col("status", "Status"), col("product", "Product"), col("asked", "Asked", "qty"), col("sent", "Sent", "qty"),
            col("received", "Received", "qty"), col("damaged", "Damaged", "qty"), col("short", "Short", "qty"),
            col("extra", "Extra", "qty"), col("reason", "Reason")]
    total = _money_total(rows, ("asked", "sent", "received", "damaged", "short", "extra"))
    total["when"] = f"{len({r['transfer_id'] for r in rows})} transfer{'' if len({r['transfer_id'] for r in rows}) == 1 else 's'}"
    return dict(cols=cols, rows=rows, total=total)


def _r_stocktakes(db, start, end, f):
    from .biz_time import half_open
    lo, hi = half_open(start, end)
    items, locs, users = _items_meta(db), _locs(db), _users(db)
    rows = []
    for s in db.execute("SELECT * FROM stocktakes WHERE status='approved' AND approved_at >= ? AND approved_at < ?"
                        " ORDER BY approved_at, id", (lo, hi)).fetchall():
        if "loc" in f and s["location_id"] != f["loc"]:
            continue
        for l in db.execute("SELECT * FROM stocktake_lines WHERE stocktake_id=? ORDER BY id", (s["id"],)):
            it = items.get(l["item_id"])
            if not it or ("item" in f and l["item_id"] != f["item"]) or ("cat" in f and _cat(it["cat"]) != f["cat"]):
                continue
            if abs(l["variance"]) < 1e-9:
                continue
            value = int(round(l["variance"] * (it["avg_cost"] or 0)))
            rows.append(dict(when=(s["approved_at"] or "")[:10], count=f"#{s['id']}", location=locs.get(s["location_id"], ""),
                             product=it["name"], sku=it["sku"], expected=l["expected"], counted=l["counted"],
                             sold=l["moved_since"] or 0, variance=l["variance"], value=value,
                             reason=l["reason"] or "", approved=users.get(s["approved_by"], "")))
    cols = [col("when", "Approved", "date"), col("count", "Count"), col("location", "Location"),
            col("product", "Product"), col("sku", "Code"), col("expected", "Expected", "qty"),
            col("counted", "Counted", "qty"), col("sold", "Moved during count", "qty"),
            col("variance", "Difference", "qty"), col("value", "Value", "money"), col("reason", "Reason"),
            col("approved", "Approved by")]
    total = _money_total(rows, ("variance", "value"))
    total["when"] = f"{len(rows)} difference{'' if len(rows) == 1 else 's'}"
    return dict(cols=cols, rows=rows, total=total, note="Only approved counts, and only products that came out "
                                                        "different. Value is at cost.")


def _r_overrides(db, start, end, f):
    from .biz_time import half_open
    lo, hi = half_open(start, end)
    items, locs, users = _items_meta(db), _locs(db), _users(db)
    rows = []
    for o in db.execute("SELECT * FROM stock_overrides WHERE created_at >= ? AND created_at < ? ORDER BY created_at,"
                        " id", (lo, hi)).fetchall():
        it = items.get(o["item_id"])
        if not it or ("item" in f and o["item_id"] != f["item"]) or ("cat" in f and _cat(it["cat"]) != f["cat"]) \
                or ("loc" in f and o["location_id"] != f["loc"]) or \
                ("user" in f and f["user"] not in (o["requested_by"], o["approved_by"])):
            continue
        rows.append(dict(when=o["created_at"][:16], product=it["name"], sku=it["sku"],
                         location=locs.get(o["location_id"], ""), qty=o["qty"], on_hand=o["on_hand"],
                         below=max(o["qty"] - max(o["on_hand"], 0), 0), source=o["source"], ref=o["ref"] or "",
                         asked=users.get(o["requested_by"], ""), approved=users.get(o["approved_by"], ""),
                         reason=o["reason"]))
    cols = [col("when", "When", "when"), col("product", "Product"), col("sku", "Code"), col("location", "Location"),
            col("qty", "Sold", "qty"), col("on_hand", "In stock then", "qty"), col("below", "Below zero by", "qty"),
            col("source", "Where"), col("ref", "Receipt / invoice"), col("asked", "Asked by"),
            col("approved", "Administrator"), col("reason", "Reason")]
    total = _money_total(rows, ("qty", "below"))
    total["when"] = f"{len(rows)} override{'' if len(rows) == 1 else 's'}"
    return dict(cols=cols, rows=rows, total=total)


# ------------------------------------------------------------ the filter choices
def choices(db):
    """What each filter box offers."""
    cats = sorted({r[0] for r in db.execute("SELECT DISTINCT category FROM items WHERE COALESCE(category,'')<>''")},
                  key=str.casefold)
    staff = db.execute("SELECT DISTINCT u.id, COALESCE(NULLIF(u.full_name,''), u.username) name FROM users u WHERE"
                       " u.id IN (SELECT user_id FROM pos_sales) OR u.active=1 ORDER BY 2 COLLATE NOCASE").fetchall()
    return dict(locations=db.execute("SELECT id, name FROM stock_locations WHERE kind='store' ORDER BY is_default DESC,"
                                     " name COLLATE NOCASE").fetchall(),
                tills=db.execute("SELECT id, name FROM pos_tills ORDER BY id").fetchall(),
                staff=staff, categories=cats + [UNCATEGORISED])


def describe(db, f):
    """[(key, 'Hour: 2pm')] for the filters in use, to show (and clear) above the table."""
    out = []
    if "loc" in f:
        out.append(("loc", "Location: " + _locs(db).get(f["loc"], "?")))
    if "till" in f:
        out.append(("till", "Till: " + _tills(db).get(f["till"], "?")))
    if "user" in f:
        out.append(("user", "Cashier: " + _users(db).get(f["user"], "?")))
    if "cat" in f:
        out.append(("cat", "Category: " + f["cat"]))
    if "item" in f:
        r = db.execute("SELECT name FROM items WHERE id=?", (f["item"],)).fetchone()
        out.append(("item", "Product: " + (r["name"] if r else "?")))
    if "hour" in f:
        out.append(("hour", f"Hour: {hour_label(f['hour'])} to {hour_label((f['hour'] + 1) % 24)}"))
    if "method" in f:
        out.append(("method", "Paid by: " + _method_name(f["method"])))
    return out


def one_day(start, end):
    return start == end and bool(start) and date.fromisoformat(start) is not None
