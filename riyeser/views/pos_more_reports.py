"""Three more POS reports (owner, 9 Dec 2026, from the reference POS: "sales, trends, product performance, inventory
... reporting with date ranges"), in the back office's Reports beside the Sales report:

/pos/reports/trends      sales by day, week or month over the chosen dates, against the same length just before
/pos/reports/products    product performance: best and slowest sellers, quantity, sales, cost and margin
/pos/reports/stock-value stock value at cost and at retail, by category (as it is now)

Every money figure comes from pos_reports.figures(), the same sums as the Reports screen, the Sales report and the
Z report, so they always agree. Each has CSV and Print. Administrators only, like the other reports.
"""
from datetime import date, timedelta

from flask import render_template, request, Response

from ..db import get_db
from .pos import bp
from .pos_reports import _guard, chosen_period, period_label, figures, PRESETS

QUICK = [k for k in PRESETS if k[0] in ("this_week", "last_week", "this_month", "last_month", "this_quarter",
                                         "this_fy", "last_fy")]
BY = {"day": "Day", "week": "Week", "month": "Month"}


def _d(v):
    return date.fromisoformat(v)


def _default(args, key="this_month"):
    return args if (args.get("p") or args.get("start")) else dict(args, p=key)


def _bucket(d, by):
    if by == "month":
        return d.replace(day=1)
    if by == "week":
        return d - timedelta(days=d.weekday())
    return d


def _label(d, by):
    if by == "month":
        return f"{d:%b %Y}", f"{d:%B %Y}"
    if by == "week":
        return f"{d.day} {d:%b}", f"Week of {d:%a} {d.day} {d:%b %Y}"
    return f"{d.day} {d:%b}", f"{d:%a} {d.day} {d:%b %Y}"


def _series(fig, start, end, by):
    """[(bucket date, net cents, number of sales)] for every bucket from start to end, empty ones included."""
    per = {}
    for x in fig["by_day"]:
        b = _bucket(_d(x["date"]), by)
        n, c = per.get(b, (0, 0))
        per[b] = (n + x["net"], c + x["count"])
    out, d = [], _bucket(_d(start), by)
    while d <= _d(end):
        out.append((d, *per.get(d, (0, 0))))
        d = (d.replace(day=28) + timedelta(days=4)).replace(day=1) if by == "month" else d + timedelta(
            days=7 if by == "week" else 1)
    return out


def trends_data(db, start, end, by):
    days = (_d(end) - _d(start)).days + 1
    p_end = _d(start) - timedelta(days=1)
    p_start = p_end - timedelta(days=days - 1)
    fig = figures(db, start, end)
    pfig = figures(db, p_start.isoformat(), p_end.isoformat())
    cur = _series(fig, start, end, by)
    prev = _series(pfig, p_start.isoformat(), p_end.isoformat(), by)
    from ..biz_time import today_iso
    today = _d(today_iso(db))
    points = []
    for i, (b, net, n) in enumerate(cur):
        short, long = _label(b, by)
        pv = prev[i] if i < len(prev) else None
        points.append(dict(label=short, long=long, cur=None if b > today else net, n=n, prev=pv[1] if pv else 0,
                           prev_long=_label(pv[0], by)[1] if pv else ""))
    t, pt = fig["totals"], pfig["totals"]
    so_far = [p for p in points if p["cur"] is not None]      # days still to come aren't drawn or averaged
    best = max(so_far, key=lambda p: p["cur"]) if any(p["cur"] for p in so_far) else None
    return dict(points=points, total=t["net"], prev_total=pt["net"], count=t["count"], prev_count=pt["count"],
                change=_pct(t["net"], pt["net"]), count_change=_pct(t["count"], pt["count"]), best=best,
                average=(t["net"] // len(so_far)) if so_far else 0, so_far=len(so_far),
                prev_words=f"{p_start.day} {p_start:%b} to {p_end.day} {p_end:%b %Y}")


def _pct(now, before):
    if not before:
        return None
    return round((now - before) / abs(before) * 100)


def products_data(db, start, end):
    """Every product sold (less refunds), with cost at the time it was sold and the margin, best first; and the
    stocked products that sold nothing in these dates (the slowest)."""
    from ..biz_time import half_open
    fig = figures(db, start, end)
    lo, hi = half_open(start, end)
    cost = {}   # item_id: cost of what went out on these sales, less what came back on refunds (cents)
    for r in db.execute("SELECT m.item_id, SUM(-m.qty * m.unit_cost) c FROM stock_movements m JOIN pos_sales p ON"
                        " p.document_id=m.source_id JOIN documents d ON d.id=p.document_id WHERE m.source_type='invoice'"
                        " AND p.voided=0 AND d.date >= ? AND d.date < ? GROUP BY m.item_id", (lo, hi)):
        cost[r["item_id"]] = r["c"] or 0
    for r in db.execute("SELECT item_id, SUM(qty * unit_cost) c FROM stock_movements WHERE source_type IN"
                        " ('pos_refund','pos_return') AND date >= ? AND date < ? GROUP BY item_id", (lo, hi)):
        cost[r["item_id"]] = cost.get(r["item_id"], 0) - (r["c"] or 0)
    rows = []
    total = sum(max(p["net"], 0) for p in fig["products"]) or 0
    for p in fig["products"]:
        ex = round(p["net"] * (p["gross"] - p["tax"]) / p["gross"]) if p["gross"] else p["net"]
        c = round(cost[p["item_id"]]) if p["item_id"] in cost else None
        margin = ex - c if c is not None else None
        rows.append(dict(p, ex_tax=ex, cost=c, margin=margin,
                         margin_pct=round(margin / ex * 100) if margin is not None and ex else None,
                         share=round(p["net"] / total * 100, 1) if total > 0 else 0))
    sold = {p["item_id"] for p in fig["products"] if p["item_id"]}
    unsold = [dict(r) for r in db.execute(
        "SELECT i.id, i.sku, i.name, COALESCE(NULLIF(i.category,''),'No category') category, i.qty_on_hand,"
        " i.avg_cost FROM items i WHERE i.is_sold=1 AND i.is_inventoried=1 AND i.active=1 ORDER BY i.name")
        if r["id"] not in sold]
    for u in unsold:
        u["value"] = round(max(u["qty_on_hand"], 0) * u["avg_cost"])
    return dict(rows=rows, unsold=unsold, totals=fig["totals"],
                margin=sum(r["margin"] for r in rows if r["margin"] is not None),
                ex_tax=sum(r["ex_tax"] for r in rows), cost=sum(r["cost"] for r in rows if r["cost"] is not None))


def stock_value_data(db):
    """Stock on hand now, by category: units, value at cost (average cost) and at retail (the products' sell prices,
    ex tax). Stock below zero counts as none."""
    cats, items = {}, []
    for r in db.execute("SELECT i.id, i.sku, i.name, COALESCE(NULLIF(i.category,''),'No category') category,"
                        " i.qty_on_hand, i.avg_cost, i.sell_price FROM items i WHERE i.is_inventoried=1 AND i.active=1"
                        " ORDER BY i.name"):
        q = max(r["qty_on_hand"], 0)
        at_cost, at_retail = round(q * r["avg_cost"]), round(q * r["sell_price"])
        items.append(dict(r, at_cost=at_cost, at_retail=at_retail, below=r["qty_on_hand"] < 0))
        c = cats.setdefault(r["category"], dict(name=r["category"], products=0, units=0.0, at_cost=0, at_retail=0))
        c["products"] += 1
        c["units"] += q
        c["at_cost"] += at_cost
        c["at_retail"] += at_retail
    rows = sorted(cats.values(), key=lambda c: (-c["at_cost"], c["name"].lower()))
    tc, tr = sum(c["at_cost"] for c in rows), sum(c["at_retail"] for c in rows)
    for c in rows:
        c["share"] = round(c["at_cost"] / tc * 100, 1) if tc else 0
        c["markup"] = round((c["at_retail"] - c["at_cost"]) / c["at_cost"] * 100) if c["at_cost"] else None
    return dict(rows=rows, products=items, at_cost=tc, at_retail=tr, units=sum(c["units"] for c in rows),
                below=[i for i in items if i["below"]])


def _csv(name, head, rows):
    from ..stock_csv import write
    return Response(write(head, rows), mimetype="text/csv", headers={"Content-Disposition": f"attachment; filename={name}"})


def _m(c):
    return "" if c is None else f"{c / 100:.2f}"


@bp.route("/reports/trends")
def trends_report():
    stop = _guard()
    if stop:
        return stop
    db = get_db()
    start, end, key = chosen_period(db, _default(request.args))
    by = request.args.get("by") if request.args.get("by") in BY else ("month" if (_d(end) - _d(start)).days > 92
                                                                     else "week" if (_d(end) - _d(start)).days > 31
                                                                     else "day")
    t = trends_data(db, start, end, by)
    if request.args.get("format") == "csv":
        return _csv(f"sales-trends-{start}-to-{end}.csv", [BY[by], "Sales", "Number of sales", "Before", "Sales before"],
                    [[p["long"], _m(p["cur"]), p["n"] if p["cur"] is not None else "", p["prev_long"], _m(p["prev"])]
                     for p in t["points"]])
    return render_template("pos/more_reports.html", kind="trends", t=t, by=by, bys=BY, start=start, end=end,
                           preset=key, quick=QUICK, presets=PRESETS, label=period_label(start, end))


@bp.route("/reports/products")
def products_report():
    stop = _guard()
    if stop:
        return stop
    db = get_db()
    start, end, key = chosen_period(db, _default(request.args))
    pr = products_data(db, start, end)
    if request.args.get("format") == "csv":
        return _csv(f"product-performance-{start}-to-{end}.csv",
                    ["SKU", "Product", "Category", "Qty sold", "Sales", "Sales ex tax", "Cost", "Margin", "Margin %",
                     "Share %"],
                    [[r["sku"], r["name"], r["category"], r["net_qty"], _m(r["net"]), _m(r["ex_tax"]), _m(r["cost"]),
                      _m(r["margin"]), "" if r["margin_pct"] is None else r["margin_pct"], r["share"]]
                     for r in pr["rows"]] + [[u["sku"], u["name"], u["category"], 0, "0.00", "0.00", "", "", "", 0]
                                             for u in pr["unsold"]])
    return render_template("pos/more_reports.html", kind="products", pr=pr, start=start, end=end, preset=key,
                           quick=QUICK, presets=PRESETS, label=period_label(start, end))


@bp.route("/reports/stock-value")
def stock_value_report():
    stop = _guard()
    if stop:
        return stop
    db = get_db()
    sv = stock_value_data(db)
    if request.args.get("format") == "csv":
        return _csv("stock-value.csv", ["SKU", "Product", "Category", "On hand", "Average cost", "Value at cost",
                                        "Sell price", "Value at retail"],
                    [[i["sku"], i["name"], i["category"], i["qty_on_hand"], _m(i["avg_cost"]), _m(i["at_cost"]),
                      _m(i["sell_price"]), _m(i["at_retail"])] for i in sv["products"]])
    start, end, key = chosen_period(db, _default(request.args))   # kept for the other tabs; stock is as it is now
    return render_template("pos/more_reports.html", kind="stock", sv=sv, start=start, end=end, preset=key,
                           presets=PRESETS, health=stock_health(db, start, end))


def stock_health(db, start, end):
    """The Inventory tab's extra figures: low and out of stock now, and stock movements in the dates."""
    h = db.execute("SELECT SUM(reorder_level>0 AND qty_on_hand<=reorder_level) low, SUM(qty_on_hand<=0) out_"
                   " FROM items WHERE is_inventoried=1 AND active=1").fetchone()
    from .. import stock_ledger as SL
    kinds = {}
    for m in db.execute("SELECT source_type, memo, qty FROM stock_movements WHERE date BETWEEN ? AND ?", (start, end)):
        k = SL.kind_of(m)
        kinds[k] = kinds.get(k, 0) + m["qty"]
    return dict(low=h["low"] or 0, out=h["out_"] or 0,
                moves=[(SL.KINDS[k], q) for k, q in sorted(kinds.items(), key=lambda kv: SL.KINDS[kv[0]])])
