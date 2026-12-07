"""POS 2.13.0 (P1): the detailed reports and the drill-through from the Today screen (riyeser/pos_insights.py).

/pos/insights/<kind>         a report with its filters (dates, location, till, cashier, category, product, hour,
                             how paid), a total row and links to the rows behind each figure
/pos/insights/<kind>.csv     the same report, with the same filters, as a CSV file

Administrators see every report (the business's figures are confidential, as on the Sales reports page). Staff who
can open the Today screen can open "Sales" and "Items sold" for one day only: the rows behind the figures that
screen already shows them.
"""
import csv
import io

from flask import render_template, request, redirect, url_for, flash, abort, g, Response

from ..db import get_db, audit
from .. import pos_insights as PI
from .pos import bp, METHOD_LABELS, approval_ctx
from .pos_reports import can_see_reports, chosen_period, period_label, PRESETS, _money, _qty, _safe_cell


def _allowed(kind, start, end):
    if can_see_reports():
        return True
    return kind in PI.DRILL_KINDS and start == end


def _args(start, end, f, **more):
    a = dict(start=start, end=end, p="custom")
    a.update({k: v for k, v in f.items()})
    a.update({k: v for k, v in more.items() if v is not None})
    return a


@bp.app_template_global()
def drill_url(kind, **kw):
    """A link to the rows behind a figure: drill_url('sales', start=day, end=day, hour=14)."""
    return url_for("pos.insight", kind=kind, **{k: v for k, v in kw.items() if v is not None and v != ""})


def _load(kind):
    if kind not in PI.KINDS:
        abort(404)
    db = get_db()
    start, end, key = chosen_period(db, request.args)
    if not _allowed(kind, start, end):
        return None
    f = PI.filters_from(request.args)
    return db, start, end, key, f, PI.report(db, kind, start, end, f)


@bp.route("/insights/<kind>")
def insight(kind):
    got = _load(kind)
    if got is None:
        flash("This report is for administrators." if request.args.get("start") == request.args.get("end") else
              "Staff can see one day's sales from the Today screen. Other reports are for administrators.", "error")
        return redirect(url_for("pos.sales"))
    db, start, end, key, f, rep = got
    links = {k: url_for("pos.insight", kind=k, **_args(start, end, f)) for k in PI.KINDS if k not in PI.DRILL_KINDS}
    clear = {k: url_for("pos.insight", kind=kind, **_args(start, end, {x: v for x, v in f.items() if x != k}))
             for k in f}
    return render_template("pos/insight.html", rep=rep, kind=kind, start=start, end=end, preset=key, presets=PRESETS,
                           label=period_label(start, end), f=f, used=PI.describe(db, f), clear=clear,
                           ch=PI.choices(db), links=links, admin=can_see_reports(), kinds=PI.KINDS,
                           sales_kinds=PI.SALES_KINDS, stock_kinds=PI.STOCK_KINDS, methods=METHOD_LABELS,
                           csv_url=url_for("pos.insight_csv", kind=kind, **_args(start, end, f)),
                           row_link=lambda r: _row_link(kind, r, start, end, f), **approval_ctx(db))


def _row_link(kind, r, start, end, f):
    """Where a row's first cell leads: a grouped row to the items behind it."""
    d = r.get("drill") if isinstance(r, dict) else None
    if not d:
        return None
    return url_for("pos.insight", kind="items", **_args(start, end, dict(f, **d)))


def _cell(c, v):
    if v is None:
        return ""
    if c["kind"] == "money":
        return _money(v)
    if c["kind"] == "qty":
        return _qty(v)
    if c["kind"] == "pct":
        return f"{v:g}"
    return v


@bp.route("/insights/<kind>.csv")
def insight_csv(kind):
    got = _load(kind)
    if got is None:
        abort(403)
    db, start, end, _key, f, rep = got
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow([c["label"] for c in rep["cols"]])
    for r in rep["rows"]:
        w.writerow([_safe_cell(_cell(c, r.get(c["key"]))) for c in rep["cols"]])
    if rep.get("total"):
        w.writerow([_safe_cell(_cell(c, rep["total"].get(c["key"]))) if n else
                    (rep["total"].get(c["key"]) or "Total") for n, c in enumerate(rep["cols"])])
    extra = "".join(f" {k}-{v}" for k, v in sorted(f.items()))
    name = f"POS {rep['title'].lower()} {start}" + (f" to {end}" if end != start else "") + extra + ".csv"
    name = "".join(ch for ch in name if ch.isalnum() or ch in " -_.")
    audit(db, "pos_report_export", f"{kind} {start} to {end}{extra}")
    db.commit()
    return Response("﻿" + out.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})
