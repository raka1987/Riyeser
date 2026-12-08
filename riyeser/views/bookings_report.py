"""Riyeser Bookings: the Bookings report (owner, 8 Dec 2026).

"With today's sales or bookings give me a detail report with graphs and/or calendar. If we have say a salon booking
etc., this should be customizable."

A day, week or month as a calendar (one column per staff member, table or room on a day; the days of a week; a month
grid), coloured by staff, service or status, and a summary with charts: bookings by day, by service and by staff,
cancellations and no-shows, the hours booked and, for administrators, what the invoices made from those bookings came
to. Every booking opens. Filters by staff and service; which parts show is remembered for each user; the bookings
download as a CSV and the report as a PDF.
"""
import csv
import io
from calendar import monthrange
from datetime import date, datetime, time, timedelta

from flask import render_template, request, Response, redirect, url_for, g

from ..db import get_db, audit
from ..listing import load_pref, save_pref
from .bookings import bp, day_bookings, resources, services, ends, M, STATUSES, COLOURS, _hours

VIEWS = [("day", "Day"), ("week", "Week"), ("month", "Month"), ("list", "List")]
SECTIONS = [("calendar", "Calendar"), ("summary", "Bookings, cancellations and no-shows"), ("by_service", "By service"),
            ("by_staff", "By staff"), ("by_day", "Bookings by day"), ("list", "Every booking")]
COLOUR_BY = [("service", "service"), ("staff", "staff"), ("status", "status")]
PREF = "bookings:report"
STATUS_COLOURS = {"booked": "#2563eb", "confirmed": "#0891b2", "started": "#d97706", "done": "#16a34a",
                  "cancelled": "#94a3b8", "no_show": "#dc2626"}
LIVE = ("booked", "confirmed", "started", "done")


def _day(v):
    try:
        return date.fromisoformat(v)
    except (TypeError, ValueError):
        from ..biz_time import today
        try:
            return date.fromisoformat(today(get_db()))
        except Exception:
            return date.today()


def period(view, d):
    """(first day, the day after the last) for a day, the Monday-to-Sunday week, or the month around d."""
    if view == "day":
        return d, d + timedelta(days=1)
    if view == "month":
        first = d.replace(day=1)
        return first, first + timedelta(days=monthrange(d.year, d.month)[1])
    start = d - timedelta(days=d.weekday())
    return start, start + timedelta(days=7)


def step(view, d, back=False):
    if view == "day":
        return d + timedelta(days=-1 if back else 1)
    if view in ("week", "list"):
        return d + timedelta(days=-7 if back else 7)
    m = d.month + (-1 if back else 1)
    y = d.year + (m - 1) // 12
    m = (m - 1) % 12 + 1
    return date(y, m, min(d.day, monthrange(y, m)[1]))


def _int(v):
    try:
        return int(v)
    except (TypeError, ValueError):
        return None


def _filtered(db, start, stop, staff, service):
    return [b for b in day_bookings(db, start, stop)
            if (not staff or b["resource_id"] == staff) and (not service or b["service_id"] == service)]


def chosen(db, args):
    """(the choices, the bookings they show). Opens on today, by staff, coloured by service (the approved design)."""
    view = args.get("view") if args.get("view") in dict(VIEWS) else "day"
    d = _day(args.get("d"))
    start, stop = period(view, d)
    staff, service, colour = _int(args.get("staff")), _int(args.get("service")), args.get("colour") or "service"
    rows = _filtered(db, start, stop, staff, service)
    return dict(view=view, d=d, start=start, stop=stop, staff=staff, service=service,
                colour=colour if colour in dict(COLOUR_BY) else "service"), rows


def summary_rows(db, ch, rows):
    """(what the side figures cover, their bookings): a day's calendar sits beside its whole week's figures."""
    if ch["view"] != "day":
        return ("month" if ch["view"] == "month" else "week"), rows
    start, stop = period("week", ch["d"])
    return "week", _filtered(db, start, stop, ch["staff"], ch["service"])


def colour_of(b, by, service_colours):
    if by == "status":
        return STATUS_COLOURS.get(b["status"], "#64748b")
    if by == "service":
        return service_colours.get(b["service_id"], "#64748b")
    return b["colour"] or ("#64748b" if not b["resource_id"] else COLOURS[(b["resource_id"] - 1) % len(COLOURS)])


def summary(db, rows, start, stop, money_ok):
    """The counts, hours and (for administrators) invoiced amount; by day, service and staff."""
    live = [b for b in rows if b["status"] in LIVE]
    out = dict(total=len(rows), live=len(live), done=sum(1 for b in rows if b["status"] == "done"),
               cancelled=sum(1 for b in rows if b["status"] == "cancelled"),
               no_show=sum(1 for b in rows if b["status"] == "no_show"),
               minutes=sum(b["minutes"] or 0 for b in live))
    out["no_show_rate"] = round(out["no_show"] / len(rows) * 100, 1) if rows else 0
    docs = {b["document_id"] for b in rows if b["document_id"]}
    out["invoiced"] = None
    if money_ok:
        out["invoiced"] = sum(r["total"] for r in db.execute(
            f"SELECT total FROM documents WHERE id IN ({','.join('?' * len(docs))})", sorted(docs))) if docs else 0
        out["invoiced_count"] = len(docs)
    days = []
    d = start
    while d < stop:
        k = d.isoformat()
        days.append(dict(date=k, label=f"{d:%a %d}", count=sum(1 for b in live if b["starts_at"][:10] == k),
                         lost=sum(1 for b in rows if b["starts_at"][:10] == k and b["status"] in ("cancelled", "no_show"))))
        d += timedelta(days=1)
    by_service, by_staff = {}, {}
    for b in rows:
        s = by_service.setdefault(b["service"] or "No service", dict(name=b["service"] or "No service", count=0,
                                                                     minutes=0, lost=0))
        p = by_staff.setdefault(b["resource"] or "Not given to anyone", dict(name=b["resource"] or "Not given to anyone",
                                                                             count=0, minutes=0, lost=0, done=0))
        for x in (s, p):
            if b["status"] in LIVE:
                x["count"] += 1
                x["minutes"] += b["minutes"] or 0
            else:
                x["lost"] += 1
        if b["status"] == "done":
            p["done"] += 1
    out["by_day"] = days
    out["by_service"] = sorted(by_service.values(), key=lambda x: (-x["count"], x["name"].lower()))
    out["by_staff"] = sorted(by_staff.values(), key=lambda x: (-x["count"], x["name"].lower()))
    return out


HOUR_PX = 64   # the calendar's height for an hour


def hour_range(db, rows):
    """(first hour, the hour after the last) the time grid shows: the business's booking hours, widened to fit."""
    h1, h2 = _hours(db)
    for b in rows:
        try:
            a = datetime.fromisoformat(b["starts_at"])
        except ValueError:
            continue
        e = ends(b)
        h1 = min(h1, a.hour)
        if e.date() == a.date():
            h2 = max(h2, e.hour + (1 if e.minute else 0))
        else:
            h2 = 24
    return h1, min(max(h2, h1 + 1), 24)


def _item(b, by, service_colours, h1, h2, day):
    """One booking on a day's column: where it sits (px from the top) and how tall, cut to the hours shown."""
    a = datetime.fromisoformat(b["starts_at"])
    e = ends(b)
    top_m = max((a - datetime.combine(day, time(h1))).total_seconds() / 60, 0)
    end_m = min((e - datetime.combine(day, time(h1))).total_seconds() / 60, (h2 - h1) * 60)
    return dict(b=b, start=f"{a:%H:%M}", end=f"{e:%H:%M}", colour=colour_of(b, by, service_colours),
                top=round(top_m * HOUR_PX / 60, 1), height=round(max(end_m - top_m, 15) * HOUR_PX / 60 - 4, 1),
                who=b["customer"] or b["title"] or "Booking", what=b["service"] or "", lost=b["status"] in ("cancelled", "no_show"))


def _on(b, day):
    """True when the booking is on that day (a long one shows on each day it covers)."""
    a = datetime.fromisoformat(b["starts_at"])
    return a.date() <= day <= (ends(b) - timedelta(seconds=1)).date()


def lanes(items):
    """Side by side where bookings overlap in one column: each gets a lane, and the lanes share the width of the
    group of bookings it overlaps (left and width in %, like a calendar app)."""
    items = sorted(items, key=lambda it: (it["top"], -it["height"]))
    group, ends_at, out = [], [], []

    def close():
        n = max((it["lane"] for it in group), default=-1) + 1
        for it in group:
            it["left"], it["width"] = round(it["lane"] * 100 / n, 2), round(100 / n, 2)
        out.extend(group)

    for it in items:
        if group and it["top"] >= max(x["top"] + x["height"] for x in group):
            close()
            group, ends_at = [], []
        free = next((i for i, e in enumerate(ends_at) if e <= it["top"]), None)
        if free is None:
            ends_at.append(it["top"] + it["height"])
            it["lane"] = len(ends_at) - 1
        else:
            ends_at[free] = it["top"] + it["height"]
            it["lane"] = free
        group.append(it)
    if group:
        close()
    return out


def calendar_cells(db, ch, rows, by, service_colours, hours):
    """What the calendar draws: day = one column per staff member; week = 7 day columns; month = weeks of 7 cells."""
    h1, h2 = hours
    if ch["view"] == "day":
        cols = {}
        for r in resources(db):
            if not ch["staff"] or r["id"] == ch["staff"]:
                cols[r["id"]] = dict(name=r["name"], items=[])
        for b in rows:
            cols.setdefault(b["resource_id"], dict(name=b["resource"] or "Not given to anyone", items=[]))
            cols[b["resource_id"]]["items"].append(_item(b, by, service_colours, h1, h2, ch["d"]))
        for c in cols.values():
            c["items"] = lanes(c["items"])
        return list(cols.values())
    if ch["view"] in ("week", "list"):
        out = []
        for i in range(7):
            day = ch["start"] + timedelta(days=i)
            out.append(dict(name=f"{day:%a} {day.day}", date=day.isoformat(),
                            items=lanes([_item(b, by, service_colours, h1, h2, day) for b in rows if _on(b, day)])))
        return out
    first = ch["start"] - timedelta(days=ch["start"].weekday())
    weeks, d = [], first
    while d < ch["stop"]:
        week = []
        for _ in range(7):
            week.append(dict(day=d.day, date=d.isoformat(), inside=ch["start"] <= d < ch["stop"],
                             items=[dict(b=b, start=b["starts_at"][11:16], colour=colour_of(b, by, service_colours),
                                         who=b["customer"] or b["title"] or "Booking", what=b["service"] or "",
                                         lost=b["status"] in ("cancelled", "no_show"))
                                    for b in rows if _on(b, d)]))
            d += timedelta(days=1)
        weeks.append(week)
    return weeks


def _money_ok():
    u = g.get("user")
    return bool(u) and u["role"] == "admin"


def _sections(db):
    uid = g.user["id"] if g.get("user") else None
    keep = load_pref(db, uid, PREF).get("show")
    valid = [k for k, _ in SECTIONS]
    # until they choose: everything but the list of every booking (the List tab shows it)
    return [k for k in keep if k in valid] if isinstance(keep, list) else [k for k in valid if k != "list"]


def _q(ch):
    return {k: v for k, v in dict(view=ch["view"], d=ch["d"].isoformat(), staff=ch["staff"], service=ch["service"],
                                  colour=ch["colour"]).items() if v}


def _label(ch):
    if ch["view"] == "day":
        return f"{ch['d']:%A} {ch['d'].day} {ch['d']:%B %Y}"
    if ch["view"] == "month":
        return f"{ch['start']:%B %Y}"
    last = ch["stop"] - timedelta(days=1)
    return f"Week of {ch['start'].day} {ch['start']:%B} to {last.day} {last:%B %Y}"


def _no_separate_bookings():
    """True in Riyeser Bookings itself, where each booking opens; elsewhere a booking shows its details on hover."""
    from ..edition import is_pos_app, is_accounting_app, is_invoices_app, is_estimate_app
    return not (is_pos_app() or is_accounting_app() or is_invoices_app() or is_estimate_app())


@bp.route("/report", methods=["GET", "POST"])
def report():
    db = get_db()
    if request.method == "POST":   # Customise: which parts show, remembered for this person
        keep = [k for k, _ in SECTIONS if request.form.get("s_" + k)]
        save_pref(db, g.user["id"], PREF, {"show": keep})
        db.commit()
        back = request.form.get("back") or ""
        return redirect(back if back.startswith("/") and not back.startswith("//") else url_for("bookings.report"))
    ch, rows = chosen(db, request.args)
    svc = services(db, True)
    service_colours = {s["id"]: COLOURS[i % len(COLOURS)] for i, s in enumerate(svc)}
    span, srows = summary_rows(db, ch, rows)
    hours = hour_range(db, rows if ch["view"] in ("day", "week", "list") else [])
    sm = summary(db, srows, *(period(span, ch["d"]) if ch["view"] == "day" else (ch["start"], ch["stop"])), _money_ok())
    legend = ([(s["name"], service_colours[s["id"]]) for s in svc if any(b["service_id"] == s["id"] for b in rows)]
              if ch["colour"] == "service" else
              [(r["resource"] or "Not given to anyone", colour_of(r, "staff", service_colours))
               for r in {b["resource_id"]: b for b in rows}.values()] if ch["colour"] == "staff" else
              [(dict(STATUSES).get(k, k), c) for k, c in STATUS_COLOURS.items() if any(b["status"] == k for b in rows)])
    return render_template("bookings/report.html", ch=ch, rows=rows, label=_label(ch), m=M(), views=VIEWS,
                           cal=calendar_cells(db, ch, rows, ch["colour"], service_colours, hours), hours=hours,
                           hour_px=HOUR_PX, sm=sm, span=span, legend=legend,
                           staff=resources(db, True), services=svc, colour_by=COLOUR_BY,
                           statuses=dict(STATUSES), q=_q(ch), open_ok=_no_separate_bookings(),
                           prev=step(ch["view"], ch["d"], True), next=step(ch["view"], ch["d"]),
                           sections=SECTIONS, show=_sections(db), today_iso=_day(None).isoformat())


def csv_rows(rows, money_ok):
    head = ["Date", "Start", "End", "Minutes", "Customer", "Staff / table", "Service", "Status", "Invoice"]
    out = [[b["starts_at"][:10], b["starts_at"][11:16], ends(b).strftime("%H:%M"), b["minutes"] or 0,
            b["customer"] or b["title"] or "", b["resource"] or "", b["service"] or "",
            dict(STATUSES).get(b["status"], b["status"]), (b["inv_no"] or "") if money_ok else ""] for b in rows]
    return head, out


@bp.route("/report.csv")
def report_csv():
    from .pos_reports import _safe_cell
    db = get_db()
    ch, rows = chosen(db, request.args)
    head, out_rows = csv_rows(rows, _money_ok())
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(head)
    for r in out_rows:
        w.writerow([_safe_cell(v) for v in r])
    audit(db, "bookings_report_export", f"csv {ch['start']} to {ch['stop']}")
    db.commit()
    last = ch["stop"] - timedelta(days=1)
    name = f"Bookings {ch['start']}.csv" if ch["start"] == last else f"Bookings {ch['start']} to {last}.csv"
    return Response("﻿" + out.getvalue(), mimetype="text/csv",   # the BOM: Excel reads it as UTF-8
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


def report_pdf(db, ch, rows, sm, label):
    """The summary and every booking as an A4 PDF (the same PDF code as invoices and the sales report)."""
    from .. import pdf as P
    company = P._company(db)
    doc = P._PDF(company, db)
    doc.set_title(f"{company['name']}: bookings report, {label}")
    doc.add_page()
    last = ch["stop"] - timedelta(days=1)
    doc.header_block("Bookings report", label, [("From", P.C.show_date(ch["start"].isoformat(), company)),
                                                ("To", P.C.show_date(last.isoformat(), company)),
                                                ("Printed", P.C.show_date(date.today().isoformat(), company))])
    full = doc.w - doc.l_margin - doc.r_margin

    def table(cols, body, widths, aligns):
        doc.table(cols, body, [w * full / sum(widths) for w in widths], aligns)

    srows = [["Bookings", str(sm["live"])], ["Done", str(sm["done"])], ["Cancelled", str(sm["cancelled"])],
             ["No-shows", f"{sm['no_show']} ({sm['no_show_rate']}%)"], ["Hours booked", f"{sm['minutes'] / 60:g}"]]
    if sm["invoiced"] is not None:
        srows.append(["Invoiced from these bookings", P.fmt_money(sm["invoiced"])])
    table(["", ""], srows, [120, 58], ["L", "R"])
    doc.ln(3)
    table(["Staff", "Bookings", "Hours", "Cancelled / no-show"],
          [[x["name"], str(x["count"]), f"{x['minutes'] / 60:g}", str(x["lost"])] for x in sm["by_staff"]],
          [80, 30, 30, 38], ["L", "R", "R", "R"])
    doc.ln(3)
    head, body = csv_rows(rows, sm["invoiced"] is not None)
    table(["Date", "Time", "Customer", "Staff", "Service", "Status"],
          [[r[0], f"{r[1]}-{r[2]}", r[4], r[5], r[6], r[7]] for r in body], [22, 22, 40, 30, 36, 24],
          ["L", "L", "L", "L", "L", "L"])
    return bytes(doc.output())


@bp.route("/report.pdf")
def report_pdf_route():
    db = get_db()
    ch, rows = chosen(db, request.args)
    label = f"{ch['start']:%d %B %Y}" + ("" if ch["view"] == "day" else f" to {(ch['stop'] - timedelta(days=1)):%d %B %Y}")
    data = report_pdf(db, ch, rows, summary(db, rows, ch["start"], ch["stop"], _money_ok()), label)
    audit(db, "bookings_report_export", f"pdf {ch['start']} to {ch['stop']}")
    db.commit()
    return Response(data, mimetype="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="Bookings {ch["start"]}.pdf"'})
