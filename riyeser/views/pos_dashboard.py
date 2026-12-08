"""The POS back office's Today page (owner, 8 Dec 2026, from the reference POS's workflow): four sections.

  Today's performance  sales, average sale, refunds and voids, cash in the open tills; against last week's same day
  Selected period      7 days, 30 days, this month or chosen dates: sales by day, top products, how people paid
  Inventory health     low stock, out of stock, stock value (each opens Inventory → Stock with that filter)
  Operations           purchase orders to receive, stocktakes waiting, open orders, card payments to check, backup

Every sales figure comes from pos_reports.figures(), the same sums as Reports and the Z report, so they agree.
"""
from datetime import date, timedelta

from flask import current_app, request

RANGES = [("7", "7 days"), ("30", "30 days"), ("month", "This month")]


def _table(db, name):
    return bool(db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (name,)).fetchone())


def dashboard_data(db):
    from .pos_reports import figures, period_label, _iso
    from ..biz_time import today_iso
    today = today_iso(db)
    t = date.fromisoformat(today)

    # ---- today's performance
    now = figures(db, today, today)["totals"]
    last = figures(db, (t - timedelta(days=7)).isoformat(), (t - timedelta(days=7)).isoformat())["totals"]
    change = round((now["net"] - last["net"]) / last["net"] * 100) if last["net"] > 0 else None
    by_hour = {}
    for r in db.execute("SELECT substr(p.created_at,12,2) h, COUNT(*) n FROM pos_sales p JOIN documents d"
                        " ON d.id=p.document_id WHERE d.date=? AND p.voided=0 GROUP BY h", (today,)):
        by_hour[r["h"]] = r["n"]
    busiest = max(by_hour.items(), key=lambda kv: kv[1])[0] if by_hour else None
    drawers, open_tills = 0, 0
    if _table(db, "pos_shifts"):
        from .pos import shift_figures
        for sh in db.execute("SELECT * FROM pos_shifts WHERE status='open'").fetchall():
            open_tills += 1
            drawers += shift_figures(db, sh)["expected"]

    # ---- the selected period
    rng = request.args.get("range") or "30"
    start, end = _iso(request.args.get("start")), _iso(request.args.get("end"))
    if rng == "custom" and start and end:
        start, end = min(start, end), max(start, end)
    elif rng == "month":
        start, end = t.replace(day=1).isoformat(), today
    else:
        rng = "7" if rng == "7" else "30"
        start, end = (t - timedelta(days=int(rng) - 1)).isoformat(), today
    fig = figures(db, start, end)
    days, per = [], {x["date"]: x for x in fig["by_day"]}
    d = date.fromisoformat(start)
    while d <= date.fromisoformat(end) and len(days) < 370:
        x = per.get(d.isoformat())
        days.append(dict(date=d.isoformat(), label=f"{d:%a} {d.day} {d:%b}", net=x["net"] if x else 0,
                         count=x["count"] if x else 0))
        d += timedelta(days=1)
    top = sorted((p for p in fig["products"] if p.get("net", 0) > 0), key=lambda p: -p["net"])[:5]
    methods = [m for m in fig["methods"] if m["net"]]

    # ---- inventory health
    inv = db.execute("SELECT COUNT(*) n, SUM(reorder_level>0 AND qty_on_hand<=reorder_level) low,"
                     " SUM(qty_on_hand<=0) out_, COALESCE(SUM(qty_on_hand*avg_cost),0) value FROM items"
                     " WHERE is_inventoried=1 AND active=1").fetchone()
    out_names = [r[0] for r in db.execute("SELECT name FROM items WHERE is_inventoried=1 AND active=1"
                                          " AND qty_on_hand<=0 ORDER BY name LIMIT 3")]

    # ---- operations
    from .pos_purchases import STATE_SQL, PO_WHERE
    to_receive = db.execute(f"SELECT COUNT(*) FROM documents d WHERE {PO_WHERE} AND ({STATE_SQL}) IN ('ordered','part')"
                            ).fetchone()[0]
    late = db.execute(f"SELECT COUNT(*) FROM documents d WHERE {PO_WHERE} AND ({STATE_SQL}) IN ('ordered','part')"
                      " AND d.expected_date IS NOT NULL AND d.expected_date < ?", (today,)).fetchone()[0]
    stocktakes = db.execute("SELECT COUNT(*) FROM stocktakes WHERE status='submitted'").fetchone()[0] \
        if _table(db, "stocktakes") else 0
    open_orders = db.execute("SELECT COUNT(*) FROM pos_orders WHERE status='open'").fetchone()[0] \
        if _table(db, "pos_orders") else 0
    try:
        from ..terminals import store as T
        card_checks = len(T.unresolved(db))
    except Exception:  # noqa: BLE001  (no card machine tables yet)
        card_checks = 0
    try:
        from ..backups import last_backup
        backup = last_backup(current_app.config["DATABASE"])
    except Exception:  # noqa: BLE001
        backup = None
    return dict(today=today, today_label=period_label(today, today), now=now, last=last, change=change, busiest=busiest, drawers=drawers, open_tills=open_tills,
                rng=rng, ranges=RANGES, start=start, end=end, period=period_label(start, end), fig=fig, days=days,
                day_max=max([x["net"] for x in days] + [1]), top=top, methods=methods,
                inv=inv, out_names=out_names, to_receive=to_receive, late=late, stocktakes=stocktakes,
                open_orders=open_orders, card_checks=card_checks, backup=backup)
