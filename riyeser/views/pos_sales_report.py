"""Riyeser POS: the back-office Sales report ("Today's sales") and the Promotions report (owner, 8 Dec 2026).

"Today's sales opens POS again, not showing in backend. A detailed quick report should be able to click and download."
"Can we give a better visual of daily sales etc., like nice graphs and visuals." "How are promotions monitored in
reports as well for sales?"

The Sales report opens in the back office (not the till) on today: four headline figures, each against the same day
last week with the last 14 days drawn under it; sales by hour against the same weekday last week (or, for a week or a
month, by day against the one before); how people paid; the last 14 days; the busiest times over the last 4 weeks;
sales by category; the promotions used; and the top products. Quick dates, Pick dates, and a till / branch / cashier
filter. Every figure comes from pos_reports.figures(): the same sums as the Reports screen, the Today screen and the
Z-report, only narrowed by the filters; nothing here adds money up in a new way. Each chart has its figures as a
table too, every point and bar shows its figures on hover, and the report downloads as a CSV and a PDF. Which parts
show is remembered for each user ("Customise").

The Promotions report lists each promotion's use (sales, items, discount given, what those sales came to) and its
discount by day, from pos_sale_promos, which the till fills in for every sale (riyeser/pos_promos.remember()).
"""
import csv
import io
from datetime import date, timedelta

from flask import render_template, request, Response, redirect, url_for, g, abort

from ..db import get_db, audit
from ..listing import load_pref, save_pref
from .pos import bp, _tills
from .pos_reports import (_guard, chosen_period, period_label, figures, csv_rows, CSV_KINDS, _safe_cell, _money,
                          _qty, report_pdf, pdf_name, can_see_reports)

QUICK = [("today", "Today"), ("yesterday", "Yesterday"), ("this_week", "This week"), ("this_month", "This month")]
SECTIONS = [("hours", "Sales by hour (or by day)"), ("payments", "Payment mix"), ("days", "Last 14 days"),
            ("heat", "Busiest times"), ("categories", "Sales by category"), ("promotions", "Promotions"),
            ("products", "Top products")]
PREF = "pos:sales_report"
PALETTE = ["#0f7b4b", "#2563eb", "#d97706", "#9333ea"]   # validated categorical order; the rest are grey
OTHER = "#94a3b8"
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


# ------------------------------------------------------------ filters
def _int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def branches(db):
    """[(location id, name)] when the business has more than one shop or branch, else []."""
    from .. import locations
    try:
        if not locations.several(db):
            return []
        return [(r["id"], r["name"]) for r in locations.stores(db)]
    except Exception:   # an older file without locations
        return []


def chosen_scope(db, args):
    """(scope for figures(), the choices as a dict). A branch is every till whose shop is that branch."""
    from .. import locations
    till, branch, cashier = _int(args.get("till")), _int(args.get("branch")), _int(args.get("cashier"))
    tills = None
    if branch:
        want = locations.resolve(db, branch)
        tills = {t["id"] for t in db.execute("SELECT id FROM pos_tills") if locations.till_location(db, t["id"]) == want}
    if till:
        tills = {till} if tills is None else tills & {till}
    scope = dict(tills=tills, user=cashier) if (tills is not None or cashier) else None
    return scope, dict(till=till, branch=branch, cashier=cashier)


def cashiers(db):
    return [(u["id"], u["full_name"] or u["username"]) for u in
            db.execute("SELECT id, full_name, username FROM users WHERE id IN (SELECT DISTINCT user_id FROM pos_sales)"
                       " ORDER BY COALESCE(NULLIF(full_name,''), username)")]


# ------------------------------------------------------------ the parts that aren't in figures()
def by_hour(fig):
    """{hour: (count, cents)} of the (not voided) sales, by the time they were rung up, like the Today screen."""
    out = {}
    for s in fig["sales"]:
        if s["voided"]:
            continue
        try:
            h = int((s["created_at"] or "")[11:13])
        except ValueError:
            continue
        c, t = out.get(h, (0, 0))
        out[h] = (c + 1, t + s["total"])
    return out


def tips(db, start, end, scope=None):
    """Card tips added on the card machine for the (not voided) sales in start..end. Not part of the sales: they're
    owed to staff (riyeser/views/pos.py _post_card_extras)."""
    from ..biz_time import half_open
    from .pos_reports import _scope_sql
    lo, hi = half_open(start, end)
    sq, sa = _scope_sql(scope, "p.till_id", "p.user_id")
    try:
        r = db.execute("SELECT COALESCE(SUM(x.tip),0) FROM pos_tenders t JOIN pos_terminal_txns x ON x.id=t.terminal_txn_id"
                       " JOIN pos_sales p ON p.id=t.sale_id JOIN documents d ON d.id=p.document_id"
                       " WHERE p.voided=0 AND d.date >= ? AND d.date < ?" + sq, (lo, hi, *sa)).fetchone()
        return int(r[0] or 0)
    except Exception:   # a file without card terminals
        return 0


def promotions(db, start, end, scope=None):
    """Each promotion's use in start..end: dict(rows=[...], days=[(date, cents)], total=cents, sales=count).
    rows: name, promo_id, sales (how many sales it was on), qty (quantity it came off), discount (cents it took
    off), value (what those items, or for an amount off the whole sale those sales, came to after it)."""
    from ..biz_time import half_open
    from .pos_reports import _scope_sql
    lo, hi = half_open(start, end)
    sq, sa = _scope_sql(scope, "p.till_id", "p.user_id")
    try:
        found = db.execute(
            "SELECT sp.promo_id, sp.name, sp.whole, sp.amount, d.date, p.id sale_id, d.total sale_total,"
            " l.qty, COALESCE(l.net_amount + l.tax_amount, 0) line_total FROM pos_sale_promos sp"
            " JOIN documents d ON d.id=sp.document_id JOIN pos_sales p ON p.document_id=d.id"
            " LEFT JOIN document_lines l ON l.id=sp.line_id"
            " WHERE d.date >= ? AND d.date < ? AND p.voided=0" + sq + " ORDER BY d.date, sp.id",
            (lo, hi, *sa)).fetchall()
    except Exception:   # a file from before promotions
        found = []
    rows, days, all_sales = {}, {}, set()
    for r in found:
        key = r["promo_id"] if r["promo_id"] is not None else ("n", r["name"])
        x = rows.setdefault(key, dict(promo_id=r["promo_id"], name=r["name"], sales=set(), qty=0.0, discount=0,
                                      value=0, whole=bool(r["whole"]), whole_sales=set(), days={}))
        x["sales"].add(r["sale_id"])
        all_sales.add(r["sale_id"])
        x["discount"] += r["amount"]
        x["days"][r["date"]] = x["days"].get(r["date"], 0) + r["amount"]
        days[r["date"]] = days.get(r["date"], 0) + r["amount"]
        if r["whole"]:
            if r["sale_id"] not in x["whole_sales"]:
                x["whole_sales"].add(r["sale_id"])
                x["value"] += r["sale_total"]
        else:
            x["qty"] += r["qty"] or 0
            x["value"] += r["line_total"]
    out = []
    for x in rows.values():
        out.append(dict(promo_id=x["promo_id"], name=x["name"], sales=len(x["sales"]), qty=x["qty"],
                        discount=x["discount"], value=x["value"], whole=x["whole"],
                        days=sorted(x["days"].items())))
    out.sort(key=lambda x: (-x["discount"], x["name"].lower()))
    return dict(rows=out, days=sorted(days.items()), total=sum(x["discount"] for x in out), sales=len(all_sales))


def promo_csv_rows(promo):
    head = ["Promotion", "Sales", "Items", "Discount given", "Sales value with the promotion"]
    rows = [[x["name"], x["sales"], "" if x["whole"] else _qty(x["qty"]), _money(x["discount"]), _money(x["value"])]
            for x in promo["rows"]]
    rows += [[f"{x['name']}: {d}", "", "", _money(a), ""] for x in promo["rows"] for d, a in x["days"]]
    return head, rows


# ------------------------------------------------------------ the comparison and the charts
def _d(v):
    return date.fromisoformat(v)


def compare_range(start, end, upto):
    """(start, end, words) of what the dates are measured against: one day against the same weekday last week, up
    to a week against the week before, whole calendar months against as many months just before (a quarter against
    the quarter before), anything else against the same number of days just before it. upto: the last day that has
    happened (a week or month still running is compared day for day, so this week so far is set against last week up
    to the same weekday)."""
    a = _d(start)
    b = min(_d(end), _d(upto)) if _d(upto) >= a else _d(end)
    n = (b - a).days + 1
    if n == 1:
        p = a - timedelta(days=7)
        return p.isoformat(), p.isoformat(), f"last {p:%A}"
    if n <= 7 and (_d(end) - a).days + 1 <= 7:
        return (a - timedelta(days=7)).isoformat(), (b - timedelta(days=7)).isoformat(), "last week"
    if a.day == 1 and (_d(end) + timedelta(days=1)).day == 1:   # whole months: the same number of months before
        k = (_d(end).year - a.year) * 12 + _d(end).month - a.month + 1
        y, m = divmod(a.year * 12 + a.month - 1 - k, 12)
        pm_end, pm = a - timedelta(days=1), date(y, m + 1, 1)
        words = {1: "last month", 3: "last quarter", 12: "last year"}.get(k, f"the {k} months before")
        done = b == _d(end)   # finished: all of those months; still running: day for day
        return pm.isoformat(), (pm_end if done else min(pm + timedelta(days=n - 1), pm_end)).isoformat(), words
    return (a - timedelta(days=n)).isoformat(), (a - timedelta(days=1)).isoformat(), f"the {n} days before"


def _pct(now, before):
    """The change as a whole percentage, or None when there's nothing to measure against."""
    if not before:
        return None
    return int(round((now - before) / abs(before) * 100))


def _days(a, b):
    d = _d(a)
    while d <= _d(b):
        yield d
        d += timedelta(days=1)


def heat(db, end, scope=None, weeks=4):
    """Sales (cents and count) by weekday and hour over the 4 weeks to end: dict(hours, rows, best)."""
    from ..biz_time import half_open
    from .pos_reports import _scope_sql
    first = (_d(end) - timedelta(days=7 * weeks - 1)).isoformat()
    lo, hi = half_open(first, end)
    sq, sa = _scope_sql(scope, "p.till_id", "p.user_id")
    cells = {}
    for s in db.execute("SELECT p.created_at, d.date, d.total FROM pos_sales p JOIN documents d ON d.id=p.document_id"
                        " WHERE p.voided=0 AND d.date >= ? AND d.date < ?" + sq, (lo, hi, *sa)):
        try:
            h = int((s["created_at"] or "")[11:13])
            wd = _d(s["date"][:10]).weekday()
        except ValueError:
            continue
        c = cells.setdefault((wd, h), [0, 0])
        c[0] += s["total"]
        c[1] += 1
    hrs = [h for _, h in cells]
    h1, h2 = min([7] + hrs), max([16] + hrs)
    top = max([v[0] for v in cells.values()] + [0])
    rows = []
    for wd in range(7):
        rows.append(dict(day=WEEKDAYS[wd][:3], name=WEEKDAYS[wd],
                         cells=[dict(h=h, cents=cells.get((wd, h), [0, 0])[0], count=cells.get((wd, h), [0, 0])[1],
                                     level=round(cells.get((wd, h), [0, 0])[0] / top, 3) if top > 0 else 0)
                                for h in range(h1, h2 + 1)]))
    best = max(cells.items(), key=lambda kv: kv[1][0]) if cells and top > 0 else None
    return dict(hours=list(range(h1, h2 + 1)), rows=rows, weeks=weeks, first=first,
                best=dict(day=WEEKDAYS[best[0][0]], h=best[0][1], cents=best[1][0]) if best else None)


def hour_name(h):
    """7am, 12pm, 1pm."""
    return f"{(h % 12) or 12}{'am' if h % 24 < 12 else 'pm'}"


def hour_axis(h, first):
    """The axis under the hour chart, like a clock face: 7am, 8, 9 ... 12, 1pm, 2, 3."""
    if h == first or h == 13 or h == 0:
        return hour_name(h)
    return str((h % 12) or 12)


NAMES = {"today": "Today", "this_week": "This week", "this_month": "This month", "last_week": "Last week",
         "last_month": "Last month"}


def dashboard(db, start, end, scope=None, preset=None):
    """Everything the Sales report draws, for start..end, in whole cents. The headline figures are figures()'s own
    totals (so they match the Reports screen, the Today screen and the Z-report); the rest is grouped from it."""
    from ..biz_time import now as biz_now
    now = biz_now(db)
    today = now.date().isoformat()
    upto = min(end, today) if start <= today else end
    fig = figures(db, start, end, scope)
    c_start, c_end, c_words = compare_range(start, end, upto)
    cmp_fig = figures(db, c_start, c_end, scope)
    t, ct = fig["totals"], cmp_fig["totals"]
    one_day = start == end

    # the last 14 days, to the last day of the dates (or today, for dates still running)
    d14 = (_d(upto) - timedelta(days=13)).isoformat()
    f14 = figures(db, d14, upto, scope)
    per = {x["date"]: x for x in f14["by_day"]}
    last14 = []
    for d in _days(d14, upto):
        x = per.get(d.isoformat()) or {}
        n = x.get("count", 0)
        last14.append(dict(date=d.isoformat(), label=f"{d:%a}", long=f"{d:%a} {d.day} {d:%b}", net=x.get("net", 0),
                           count=n, discounts=x.get("discounts", 0), average=(x.get("gross", 0) // n) if n else 0))

    disc_sales = len({x["number"] for x in fig["exceptions"]["discounts"]})
    kpis = [
        dict(key="net", label="Sales" + (f" ({request_tax_inc()})" if request_tax_inc() else ""), cents=t["net"],
             change=_pct(t["net"], ct["net"]), series=[x["net"] for x in last14], money=True),
        dict(key="count", label="Number of sales", value=t["count"], change=_pct(t["count"], ct["count"]),
             series=[x["count"] for x in last14], money=False),
        dict(key="discounts", label="Discounts & promotions", cents=t["discounts"],
             change=_pct(t["discounts"], ct["discounts"]), series=[x["discounts"] for x in last14], money=True,
             note=f"on {disc_sales} sale{'' if disc_sales == 1 else 's'}"),
        dict(key="average", label="Average sale", cents=t["average"], change=_pct(t["average"], ct["average"]),
             series=[x["average"] for x in last14], money=True),
    ]
    for k in kpis:
        k.setdefault("note", f"vs {c_words}")

    # sales by hour (one day) or by day (more than one), against what they're compared with
    if one_day:
        cur, prev = by_hour(fig), by_hour(cmp_fig)
        live_hours = [h for h in cur] + [h for h in prev]
        is_today = start == today
        h1 = min([7] + live_hours)
        h2 = max([16] + live_hours + ([now.hour] if is_today else []))
        last_h = now.hour if is_today else h2
        points = [dict(label=hour_name(h), axis=hour_axis(h, h1), long=f"{hour_name(h)}–{hour_name(h + 1)}", h=h,
                       cur=(cur.get(h, (0, 0))[1] if h <= last_h else None), cur_n=cur.get(h, (0, 0))[0],
                       prev=prev.get(h, (0, 0))[1], prev_n=prev.get(h, (0, 0))[0]) for h in range(h1, h2 + 1)]
        trend = dict(kind="hour", title="Sales by hour", points=points,
                     now=(now.hour + now.minute / 60 - h1) if is_today else None,
                     now_label=f"now {(now.hour % 12) or 12}:{now.minute:02d} {'am' if now.hour < 12 else 'pm'}"
                     if is_today else "", cur_name="Today" if is_today else f"{_d(start):%A}",
                     prev_name=f"Last {_d(c_start):%A}", prev_short=f"Last {_d(c_start):%a}")
    else:
        cur = {x["date"]: x for x in fig["by_day"]}
        prev_days = list(_days(c_start, c_end))
        prev = {x["date"]: x for x in cmp_fig["by_day"]}
        days = list(_days(start, end))
        n = len(days)
        points = []
        for i, d in enumerate(days):
            pd = prev_days[i] if i < len(prev_days) else None
            x, y = cur.get(d.isoformat()) or {}, (prev.get(pd.isoformat()) or {}) if pd else {}
            points.append(dict(label=f"{d:%a}" if n <= 7 else str(d.day), long=f"{d:%a} {d.day} {d:%b}",
                               date=d.isoformat(), axis=f"{d:%a}" if n <= 7 else str(d.day),
                               cur=x.get("net", 0) if d.isoformat() <= upto else None, cur_n=x.get("count", 0),
                               prev=y.get("net", 0) if pd else None, prev_n=y.get("count", 0),
                               prev_label=f"{pd:%a} {pd.day} {pd:%b}" if pd else ""))
        trend = dict(kind="day", title="Sales by day", points=points, now=None, now_label="",
                     cur_name=NAMES.get(preset, "These dates"),
                     prev_name=c_words[0].upper() + c_words[1:], prev_short=c_words[0].upper() + c_words[1:])

    # how people paid: each way's money in, less what was paid back that way
    ms = [m for m in fig["methods"] if m["taken"] or m["refunded"]]
    ms.sort(key=lambda m: -m["net"])
    pos_total = sum(max(m["net"], 0) for m in ms)
    pay = [dict(name=m["name"], key=m["key"], cents=m["net"], colour=PALETTE[i] if i < len(PALETTE) else OTHER,
                share=(int(round(max(m["net"], 0) / pos_total * 100)) if pos_total > 0 else 0)) for i, m in enumerate(ms)]
    pay_note = ""
    if pay and pos_total > 0:
        top = pay[0]
        c_total = sum(max(m["net"], 0) for m in cmp_fig["methods"])
        c_top = next((m["net"] for m in cmp_fig["methods"] if m["key"] == top["key"]), 0)
        if c_total > 0:
            diff = top["share"] - int(round(max(c_top, 0) / c_total * 100))
            pay_note = (f"{top['name']} is the same share as {c_words}." if diff == 0 else
                        f"{top['name']} is {'up' if diff > 0 else 'down'} {abs(diff)} point{'' if abs(diff) == 1 else 's'}"
                        f" on {c_words}.")

    # top products, with how many more or fewer than the dates they're compared with
    before = {}
    for p in cmp_fig["products"]:
        before[(p["item_id"], p["name"] if not p["item_id"] else "")] = p["net_qty"]
    prods = []
    for p in fig["products"][:8]:
        if p["net"] <= 0 and p["net_qty"] <= 0:
            continue
        b = before.get((p["item_id"], p["name"] if not p["item_id"] else ""))
        delta = None if b is None else p["net_qty"] - b
        prods.append(dict(name=p["name"], category=p["category"], item_id=p["item_id"], qty=p["net_qty"],
                          cents=p["net"], delta=delta))
    cats = [dict(name=c["name"], cents=c["net"], share=c["share"]) for c in fig["categories"] if c["net"] > 0][:6]
    return dict(fig=fig, totals=t, kpis=kpis, trend=trend, last14=last14, pay=pay, pay_note=pay_note,
                heat=heat(db, upto, scope), cats=cats, products=prods, promo=promotions(db, start, end, scope),
                tips=tips(db, start, end, scope),
                compare=dict(start=c_start, end=c_end, words=c_words, short=_short_words(c_words)),
                upto=upto, today=today, is_today=one_day and start == today, now=now, one_day=one_day)


def _short_words(words):
    """'last Tuesday' -> 'last Tue' (the Top products column)."""
    for day in WEEKDAYS:
        words = words.replace(day, day[:3])
    return words


def request_tax_inc():
    """'inc GST' when the business charges a sales tax, else ''."""
    try:
        from ..countries import request_labels
        tl = request_labels()
        return tl.get("inc") if tl.get("has_tax") else ""
    except Exception:
        return ""


def chart_data(dash):
    """The figures the page's script draws (cents and labels only: no names of customers or staff)."""
    return dict(trend=dash["trend"], last14=dash["last14"],
                spark={k["key"]: k["series"] for k in dash["kpis"]},
                best14=max(range(len(dash["last14"])), key=lambda i: dash["last14"][i]["net"]) if dash["last14"] else None)


# ------------------------------------------------------------ the screens
def _sections(db):
    """The parts this person shows (all of them until they untick some)."""
    uid = g.user["id"] if g.get("user") else None
    keep = load_pref(db, uid, PREF).get("show")
    valid = [k for k, _ in SECTIONS]
    return [k for k in keep if k in valid] if isinstance(keep, list) else valid


def _csv(filename, head, rows):
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(head)
    for r in rows:
        w.writerow([_safe_cell(v) for v in r])
    return Response("﻿" + out.getvalue(), mimetype="text/csv",   # the BOM: Excel reads it as UTF-8
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})


def _filters_args(choice):
    return {k: v for k, v in choice.items() if v}


def _scope_words(db, choice, tills, branch_list, people):
    bits = []
    if choice.get("branch"):
        bits.append(next((n for i, n in branch_list if i == choice["branch"]), "one branch"))
    bits.append(next((t["name"] for t in tills if t["id"] == choice.get("till")), "one till") if choice.get("till")
                else "all tills")
    bits.append(next((n for i, n in people if i == choice.get("cashier")), "one cashier") if choice.get("cashier")
                else "all staff")
    return bits


@bp.route("/sales-report", methods=["GET", "POST"])
def sales_report():
    stop = _guard()
    if stop:
        return stop
    db = get_db()
    if request.method == "POST":   # Customise: "Show these parts", remembered for this person
        keep = [k for k, _ in SECTIONS if request.form.get("s_" + k)]
        save_pref(db, g.user["id"], PREF, {"show": keep})
        db.commit()
        back = request.form.get("back") or ""
        return redirect(back if back.startswith("/") and not back.startswith("//") else url_for("pos.sales_report"))
    args = request.args if (request.args.get("p") or request.args.get("start")) else dict(request.args, p="today")
    start, end, key = chosen_period(db, args)
    scope, choice = chosen_scope(db, request.args)
    dash = dashboard(db, start, end, scope, key)
    tills, branch_list, people = _tills(db), branches(db), cashiers(db)
    return render_template("pos/sales_report.html", d=dash, fig=dash["fig"], start=start, end=end, preset=key,
                           quick=QUICK, label=period_label(start, end), chart=chart_data(dash),
                           tills=tills, branches=branch_list, cashiers=people, choice=choice,
                           scope_words=_scope_words(db, choice, tills, branch_list, people),
                           q=dict(start=start, end=end, **_filters_args(choice)), fq=_filters_args(choice),
                           quick_keys=[k for k, _ in QUICK], sections=SECTIONS, show=_sections(db))


@bp.route("/sales-report/<kind>.csv")
def sales_report_csv(kind):
    stop = _guard()
    if stop:
        return stop
    db = get_db()
    start, end, _key = chosen_period(db, request.args)
    scope, _choice = chosen_scope(db, request.args)
    if kind == "promotions":
        head, rows = promo_csv_rows(promotions(db, start, end, scope))
        what = "promotions"
    elif kind in CSV_KINDS:
        head, rows = csv_rows(kind, figures(db, start, end, scope))
        what = CSV_KINDS[kind].lower()
    else:
        abort(404)
    audit(db, "pos_report_export", f"sales report {kind} {start} to {end}")
    db.commit()
    when = start if start == end else f"{start} to {end}"
    return _csv(f"POS {what} {when}.csv", head, rows)


@bp.route("/sales-report/report.pdf")
def sales_report_pdf():
    stop = _guard()
    if stop:
        return stop
    db = get_db()
    start, end, _key = chosen_period(db, request.args)
    scope, _choice = chosen_scope(db, request.args)
    data = report_pdf(db, figures(db, start, end, scope), period_label(start, end))
    audit(db, "pos_report_export", f"sales report pdf {start} to {end}")
    db.commit()
    return Response(data, mimetype="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{pdf_name(start, end)}"'})


@bp.route("/reports/promotions")
def promotions_report():
    stop = _guard()
    if stop:
        return stop
    db = get_db()
    args = request.args if (request.args.get("p") or request.args.get("start")) else dict(request.args, p="this_month")
    start, end, key = chosen_period(db, args)
    scope, choice = chosen_scope(db, request.args)
    promo = promotions(db, start, end, scope)
    per = dict(promo["days"])
    days = [dict(date=d.isoformat(), label=str(d.day) if (_d(end) - _d(start)).days > 6 else f"{d:%a}",
                 long=f"{d:%a} {d.day} {d:%b}", cents=per.get(d.isoformat(), 0))
            for d in _days(start, end)] if (_d(end) - _d(start)).days <= 92 else \
        [dict(date=k, label=k[5:], long=k, cents=v) for k, v in promo["days"]]
    return render_template("pos/promotions_report.html", promo=promo, days=days, start=start, end=end,
                           preset=key, quick=QUICK + [("last_month", "Last month")], label=period_label(start, end),
                           q=dict(start=start, end=end, **_filters_args(choice)))


@bp.app_template_global()
def sales_report_ok():
    """For the menu: the back-office Sales report is for administrators (the figures are confidential)."""
    try:
        return can_see_reports()
    except Exception:
        return False
