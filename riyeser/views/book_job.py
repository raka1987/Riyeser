"""Jobs, in Invoices (and Accounting): its own tab, with the jobs booked and Book a job. A job is a booking in Riyeser
Bookings' own calendar, for a customer and, if it's for one, a reference: one of that customer's invoices or quotes
(the owner, 7 Dec 2026: "a separate tab where we can select the customer and reference number to attend, not with
individual invoices"). One record: the booking is a row in bk2_bookings (riyeser/bk_local.py), so the calendar, this panel and the
invoice's Scheduled job card all show the same thing, and a move or a cancel in either place is seen in both.

A booking for a reference is put on that invoice or quote with the same link Convert to Sale makes (bk2_conversions),
so the calendar shows it as billed by that invoice. An invoice can have several visits (a return visit goes on the
same reference); a booking is on one. A booking made first gets its invoice later: Create invoice opens a new
invoice with the customer, site and job filled in, and saving it puts the booking on it.

Who can: booking needs Bookings access of Edit or more (the same as the calendar); making the invoice needs Sales
access of Edit or more. A save sent twice (a double click, a retry after a lost reply) makes one booking: each
panel carries a one-off token, kept with the booking it made."""
import re
from datetime import date, datetime, timedelta

from flask import Blueprint, abort, flash, g, jsonify, redirect, render_template, request, url_for

from .. import bk_local as K
from .. import perms
from ..db import get_db, write_txn

bp = Blueprint("jobs", __name__, url_prefix="/jobs")

DURATIONS = [(30, "30 minutes"), (60, "1 hour"), (90, "1½ hours"), (120, "2 hours"), (180, "3 hours"),
             (240, "4 hours"), (360, "6 hours"), (480, "A full day (8 hours)")]
STATUS_WORDS = {"pending": "Pending", "booked": "Scheduled", "confirmed": "Confirmed", "acknowledged": "Confirmed",
                "on_way": "On the way", "arrived": "On site", "checked_in": "On site", "in_progress": "In progress",
                "done": "Completed", "cancelled": "Cancelled", "no_show": "No access / no show"}


def level():
    from .bk2 import level as bk_level
    return bk_level()


def can_book():
    return level() >= 2


def _uid():
    return g.user["id"] if g.get("user") else None


def _ready(db):
    K.ensure_schema(db)
    if not db.execute("SELECT 1 FROM bk2_services WHERE active=1 LIMIT 1").fetchone():
        # nothing set up in Riyeser Bookings yet: one plain kind of job, so the first booking can be made from here
        db.execute("INSERT INTO bk2_services (id, name, minutes, at_customer, online) VALUES (?,?,?,?,?)",
                   (__import__("uuid").uuid4().hex, "Job", 60, 1, 0))
    if not K.setting(db, "quote_visit_added"):
        # booking someone out to look at a job before quoting it (the owner, 8 Dec 2026); added once, can be archived
        K.set_setting(db, "quote_visit_added", "1")
        if not db.execute("SELECT 1 FROM bk2_services WHERE lower(name)=?", (QUOTE_VISIT.lower(),)).fetchone():
            from .. import setup_templates as ST
            ST.ensure_jobs(db)
            db.execute("INSERT INTO bk2_services (id, name, minutes, at_customer, online, price_cents, description,"
                       " job_notes) VALUES (?,?,?,?,?,?,?,?)",
                       (__import__("uuid").uuid4().hex, QUOTE_VISIT, 60, 1, 0, 0, "Site visit to measure and quote",
                        "- Measure up\n- Photos of the work and access\n- Note materials needed\n- Then: Make the quote"))


QUOTE_VISIT = "Site visit to quote"
WEEKDAYS = [(1, "Monday"), (2, "Tuesday"), (3, "Wednesday"), (4, "Thursday"), (5, "Friday"), (6, "Saturday"),
            (0, "Sunday")]   # bk2_hours counts 0 = Sunday, as the Bookings screens do


def _sites(db, cid):
    """Where this customer's jobs have been: their address, then the sites on their bookings (newest first)."""
    if not cid:
        return []
    out = []
    c = db.execute("SELECT address FROM contacts WHERE id=?", (cid,)).fetchone()
    if c and (c["address"] or "").strip():
        out.append(c["address"].strip())
    for r in db.execute("SELECT site_address FROM bk2_bookings WHERE contact_id=? AND site_address IS NOT NULL"
                        " AND site_address<>'' GROUP BY site_address ORDER BY MAX(starts) DESC LIMIT 8", (cid,)):
        if r["site_address"] not in out:
            out.append(r["site_address"])
    return out


def _refs(db, cid):
    """What a job can be for (the owner's sequence, 7 Dec 2026: quote, then booking, then an optional deposit, then
    the final invoice once the job is completed): this customer's quotes still waiting or accepted, newest first;
    then their unpaid invoices, for work that was invoiced first."""
    if not cid:
        return []
    from .. import countries as C
    out = []
    for r in db.execute(
            "SELECT id, number, total, date, reference, quote_status FROM documents WHERE side='sale' AND kind='invoice'"
            " AND contact_id=? AND status='quote' AND converted_to IS NULL AND COALESCE(quote_status,'') <> 'declined'"
            " ORDER BY CASE quote_status WHEN 'accepted' THEN 0 ELSE 1 END, date DESC, id DESC LIMIT 30", (cid,)):
        text = f"{r['number']} · {'accepted' if r['quote_status'] == 'accepted' else 'quote'} · {C.request_money(r['total'])}"
        out.append(dict(id=r["id"], group="Quotes", text=(text + (f" · {r['reference']}" if r["reference"] else ""))[:90]))
    for r in db.execute(
            "SELECT id, number, total, amount_paid, reference FROM documents WHERE side='sale' AND kind='invoice'"
            " AND contact_id=? AND status='open' ORDER BY date DESC, id DESC LIMIT 20", (cid,)):
        text = f"{r['number']} · unpaid · {C.request_money(r['total'] - r['amount_paid'])}"
        out.append(dict(id=r["id"], group="Invoices", text=(text + (f" · {r['reference']}" if r["reference"] else ""))[:90]))
    return out


def _next_slot(now=None):
    """The next half hour from now, or 9:00 tomorrow after 4 pm."""
    now = now or datetime.now()
    t = (now + timedelta(minutes=30 - now.minute % 30)).replace(second=0, microsecond=0)
    if t.hour >= 16 or t.hour < 7:
        t = (t + timedelta(days=1 if t.hour >= 16 else 0)).replace(hour=9, minute=0)
    return t


def panel_context(db, doc_id=None, again=None):
    """What the Book a job panel needs: customers, jobs, people, and what's filled in already."""
    _ready(db)
    doc = None
    if doc_id:
        doc = db.execute("SELECT d.id, d.number, d.status, d.contact_id, d.side, d.kind FROM documents d WHERE d.id=?",
                         (doc_id,)).fetchone()
        if not doc or doc["side"] != "sale":
            doc = None
    prev = db.execute("SELECT * FROM bk2_bookings WHERE id=?", (again,)).fetchone() if again else None
    cid = (doc["contact_id"] if doc else None) or (prev["contact_id"] if prev else None) or \
        (int(request.args["customer"]) if (request.args.get("customer") or "").isdigit() else None)
    if prev and not doc:
        doc = K.document_of(db, prev["id"])   # a return visit: the same reference
    sites = _sites(db, cid)
    from .. import setup_templates as ST
    ST.ensure_jobs(db)   # job templates: their notes or checklist fill in the job notes (Setup → Templates)
    services = db.execute("SELECT * FROM bk2_services WHERE active=1 ORDER BY lower(name)").fetchall()
    staff = db.execute("SELECT * FROM bk2_resources WHERE active=1 AND kind='staff' ORDER BY lower(name)").fetchall()
    svc = (prev["service_id"] if prev else None) or (services[0]["id"] if services else None)
    if request.args.get("service") == "visit" and not prev:   # New quote → Site visit first
        svc = next((s["id"] for s in services if s["name"].lower() == QUOTE_VISIT.lower()), svc)
    mins = 60
    for s in services:
        if s["id"] == svc:
            mins = s["minutes"]
    when = _next_slot()
    return dict(doc=doc, again=prev, customers=db.execute(
                    "SELECT id, name, address FROM contacts WHERE kind='customer' AND active=1 ORDER BY lower(name)").fetchall(),
                services=services, staff=staff, durations=_durations(mins),
                pre=dict(customer=cid, site=(prev["site_address"] if prev and prev["site_address"] else
                                             sites[0] if sites else ""),
                         service=svc, date=_arg_date() or when.strftime("%Y-%m-%d"),
                         time=_arg_time() or when.strftime("%H:%M"), minutes=mins,
                         who=request.args.get("who") if any(r["id"] == request.args.get("who") for r in staff) else "none",
                         notes=next((x["job_notes"] or "" for x in services if x["id"] == svc), "") if not prev else ""),
                sites=sites, refs=_refs(db, cid), token=__import__("uuid").uuid4().hex, can_invoice=perms.can("sales", perms.EDIT))


def _arg_date():
    v = (request.args.get("date") or "")[:10]   # from a free slot on the calendar
    return v if re.fullmatch(r"\d{4}-\d{2}-\d{2}", v) else None


def _arg_time():
    v = (request.args.get("time") or "")[:5]
    return v if re.fullmatch(r"\d{2}:\d{2}", v) else None


def _durations(mins):
    have = [m for m, _ in DURATIONS]
    out = list(DURATIONS)
    if mins and mins not in have:
        out.append((mins, f"{mins // 60} h {mins % 60} min" if mins >= 60 else f"{mins} minutes"))
        out.sort()
    return out


SHOWS = {"upcoming": "Upcoming", "today": "Today", "past": "Past", "unassigned": "Unassigned", "all": "All"}


@bp.route("/")
def index():
    """The Jobs tab: every job booked, soonest first, with its customer, reference and who's doing it."""
    if level() < 1:
        flash("You don't have access to Bookings. Ask the owner.", "error")
        return redirect(url_for("core.dashboard"))
    db = get_db()
    _ready(db)
    K.reconcile(db)
    db.commit()
    show = request.args.get("show", "upcoming")
    if show not in SHOWS:
        show = "upcoming"
    today = date.today().isoformat()
    where, args, order = "1=1", [], "b.starts"
    if show == "upcoming":
        where, args = "b.starts >= ? AND b.status NOT IN ('cancelled','no_show','done')", [today]
    elif show == "today":
        where, args = "substr(b.starts,1,10) = ?", [today]
    elif show == "past":
        where, args, order = "b.starts < ?", [today], "b.starts DESC"
    elif show == "unassigned":
        where = ("b.status NOT IN ('cancelled','no_show','done') AND NOT EXISTS (SELECT 1 FROM bk2_allocations a"
                 " JOIN bk2_resources r ON r.id=a.resource_id WHERE a.booking_id=b.id AND r.kind='staff')")
    else:
        order = "b.starts DESC"
    q = (request.args.get("q") or "").strip()
    if q:
        where += " AND (c.name LIKE ? OR b.ref LIKE ? OR d.number LIKE ? OR b.site_address LIKE ?)"
        args += [f"%{q}%"] * 4
    rows = db.execute(
        "SELECT b.*, s.name sname, c.name cname, d.id doc_id, d.number doc_number, d.status doc_status FROM bk2_bookings b"
        " LEFT JOIN bk2_services s ON s.id=b.service_id LEFT JOIN contacts c ON c.id=b.contact_id"
        " LEFT JOIN bk2_conversions v ON v.booking_id=b.id AND v.state IN ('draft','billed')"
        " LEFT JOIN documents d ON d.id=COALESCE((SELECT converted_to FROM documents x WHERE x.id=v.document_id), v.document_id)"
        f" WHERE {where} ORDER BY {order} LIMIT 300", args).fetchall()
    jobs = []
    for r in rows:
        st, en = K._t(r["starts"]), K._t(r["ends"])
        jobs.append(dict(r, start=st, day=f"{st:%a} {st.day} {st:%b}", time=f"{_hm(st.hour * 60 + st.minute)} – "
                         f"{_hm(en.hour * 60 + en.minute)}", who=K.who_of(db, r["id"]),
                         status_word=STATUS_WORDS.get(r["status"], r["status"])))
    counts = dict(today=db.execute("SELECT COUNT(*) FROM bk2_bookings WHERE substr(starts,1,10)=? AND status NOT IN"
                                   " ('cancelled','no_show')", (today,)).fetchone()[0],
                  unassigned=db.execute(
                      "SELECT COUNT(*) FROM bk2_bookings b WHERE b.starts >= ? AND b.status NOT IN ('cancelled','no_show','done')"
                      " AND NOT EXISTS (SELECT 1 FROM bk2_allocations a JOIN bk2_resources r ON r.id=a.resource_id"
                      " WHERE a.booking_id=b.id AND r.kind='staff')", (today,)).fetchone()[0])
    return render_template("jobs/index.html", jobs=jobs, show=show, shows=SHOWS, q=q, counts=counts,
                           can_edit=can_book())


def _lanes(cluster):
    """Jobs that overlap: each takes the first lane free at its start."""
    ends = []
    for j in cluster:
        lane = next((i for i, e in enumerate(ends) if e <= j["start"]), None)
        if lane is None:
            ends.append(j["end"])
            lane = len(ends) - 1
        else:
            ends[lane] = j["end"]
        j["lane"] = lane
    for j in cluster:
        j["lanes"] = len(ends)


# technicians' colours on the calendar: a fixed order (never cycled by rank), then grey
TECH_COLOURS = ("#2a6fdb", "#0f9d8a", "#c2410c", "#7c3aed", "#b45309", "#be185d", "#4d7c0f", "#0e7490")


@bp.route("/calendar")
def calendar():
    """The Jobs tab as a week calendar: the same bookings as Riyeser Bookings (one company file), so a job booked
    there shows here at once. Show everyone, one technician, my own jobs, or the unassigned ones; click a free time
    to book a job then, or a job to open it."""
    if level() < 1:
        flash("You don't have access to Bookings. Ask the owner.", "error")
        return redirect(url_for("core.dashboard"))
    db = get_db()
    _ready(db)
    db.commit()
    try:
        day = date.fromisoformat((request.args.get("week") or "")[:10])
    except ValueError:
        day = date.today()
    monday = day - timedelta(days=day.weekday())
    days = [monday + timedelta(days=i) for i in range(7)]
    staff = db.execute("SELECT * FROM bk2_resources WHERE kind='staff' ORDER BY active DESC, lower(name), id").fetchall()
    own = {x["resource_id"]: x["colour"] for x in db.execute("SELECT resource_id, colour FROM staff_profiles"
                                                               " WHERE colour IS NOT NULL")}
    colour = {r["id"]: own.get(r["id"]) or (TECH_COLOURS[i] if i < len(TECH_COLOURS) else "#64748b")
              for i, r in enumerate(staff)}
    me = [r["id"] for r in staff if g.get("user") and r["user_id"] == g.user["id"]]
    who = request.args.get("who") or "all"
    if who not in ("all", "mine", "none") and who not in colour:
        who = "all"
    rows = db.execute(
        "SELECT b.*, s.name sname, c.name cname FROM bk2_bookings b LEFT JOIN bk2_services s ON s.id=b.service_id"
        " LEFT JOIN contacts c ON c.id=b.contact_id WHERE b.starts < ? AND b.ends > ? AND b.status NOT IN"
        " ('cancelled','no_show') ORDER BY b.starts", (f"{days[-1] + timedelta(days=1)} 00:00", f"{monday} 00:00")).fetchall()
    alloc = {}
    for a in db.execute("SELECT a.booking_id, a.resource_id FROM bk2_allocations a JOIN bk2_resources r ON"
                        " r.id=a.resource_id WHERE r.kind='staff'"):
        alloc.setdefault(a["booking_id"], []).append(a["resource_id"])
    names = {r["id"]: r["name"] for r in staff}
    jobs = []
    for b in rows:
        people = alloc.get(b["id"], [])
        if who == "mine" and not set(people) & set(me):
            continue
        if who == "none" and people:
            continue
        if who not in ("all", "mine", "none") and who not in people:
            continue
        st, en = K._t(b["starts"]), K._t(b["ends"])
        jobs.append(dict(id=b["id"], ref=b["ref"], day=st.date(), start=st, end=en, sname=b["sname"] or "Job",
                         cname=b["cname"] or "", site=b["site_address"] or "", status=b["status"],
                         who=", ".join(names.get(p, "") for p in people) or "Unassigned",
                         colour=colour.get(people[0], "#64748b") if people else "#94a3b8",
                         unassigned=not people))
    # the hours shown: 7 am to 6 pm, wider when a job is earlier or later
    lo = min([j["start"].hour for j in jobs] + [7])
    hi = max([j["end"].hour + (1 if j["end"].minute else 0) for j in jobs if j["end"].date() == j["day"]] + [18])
    hi = min(max(hi, lo + 6), 24)
    for d in days:   # side by side when jobs overlap on a day: each group of overlapping jobs shares the width
        cluster, cluster_end = [], None
        for j in sorted([j for j in jobs if j["day"] == d], key=lambda j: (j["start"], j["end"])):
            if cluster and j["start"] >= cluster_end:
                _lanes(cluster)
                cluster = []
            cluster.append(j)
            cluster_end = max(cluster_end, j["end"]) if len(cluster) > 1 else j["end"]
        _lanes(cluster)
    for j in jobs:
        top = (j["start"].hour + j["start"].minute / 60 - lo)
        end_h = 24 if j["end"].date() > j["day"] else j["end"].hour + j["end"].minute / 60
        j.update(top=max(top, 0), height=max(end_h - lo - max(top, 0), 0.4),
                 time=f"{_hm(j['start'].hour * 60 + j['start'].minute)} – {_hm(j['end'].hour * 60 + j['end'].minute)}")
    away = []
    if who not in ("all", "none", "mine") or (who == "mine" and me):
        ids = [who] if who not in ("mine",) else me
        q = ",".join("?" * len(ids))
        for e in db.execute(f"SELECT * FROM bk2_exceptions WHERE resource_id IN ({q}) AND starts < ? AND ends > ?",
                            (*ids, f"{days[-1] + timedelta(days=1)} 00:00", f"{monday} 00:00")):
            es, ee = K._t(e["starts"]), K._t(e["ends"])
            for d in days:
                a0 = max(es, datetime.combine(d, datetime.min.time()))
                a1 = min(ee, datetime.combine(d + timedelta(days=1), datetime.min.time()))
                if a0 < a1:
                    t0 = max(a0.hour + a0.minute / 60 - lo, 0)
                    t1 = min((24 if a1.date() > d else a1.hour + a1.minute / 60) - lo, hi - lo)
                    if t1 > t0:
                        away.append(dict(day=d, top=t0, height=t1 - t0, note=e["note"] or "Away"))
    return render_template("jobs/calendar.html", days=days, jobs=jobs, away=away, hours=list(range(lo, hi)), lo=lo,
                           staff=staff, colour=colour, who=who, me=me, monday=monday, today=date.today(),
                           prev_week=(monday - timedelta(days=7)).isoformat(), next_week=(monday + timedelta(days=7)).isoformat(),
                           can_edit=can_book(), hm=_hm, count=len(jobs))


@bp.route("/new")
def new():
    """The Book a job panel. ?panel=1: just the panel (it slides in over the screen it was opened from); without it,
    a page of its own (phones, or a link opened in a new tab)."""
    if not can_book():
        flash("Booking jobs needs Bookings access (Edit or Full). Ask the owner.", "error")
        return redirect(request.referrer or url_for("core.dashboard"))
    db = get_db()
    ctx = panel_context(db, request.args.get("doc", type=int), request.args.get("again"))
    db.commit()
    if request.args.get("panel"):
        return render_template("jobs/_panel.html", **ctx)
    return render_template("jobs/new.html", **ctx)


@bp.route("/customer")
def customer():
    """For the panel, when the customer is chosen: their sites and the references a job can be for."""
    db = get_db()
    cid = request.args.get("customer", type=int)
    return jsonify(sites=_sites(db, cid), refs=_refs(db, cid))


def _hm(m):
    """Minutes after midnight as 9:30 am (no %-I: that's not on Windows)."""
    h, mm = divmod(int(m), 60)
    return f"{h % 12 or 12}:{mm:02d} {'am' if h < 12 else 'pm'}"


def _free_times(db, sid, day, pref, asked=None):
    """A few free start times that day, nearest the time asked for, to offer when that time isn't free. Within
    working hours where they're set (the engine checks); otherwise between 7 am and 6 pm, not the small hours."""
    try:
        got = K.availability(db, sid, day, pref or None, step=30, level=max(level(), 1))
    except Exception:  # noqa: BLE001
        return []
    try:
        h, m = (asked or "09:00").split(":")[:2]
        want = int(h) * 60 + int(m)
    except ValueError:
        want = 540
    mins = [t["t"] for t in got if 7 * 60 <= t["t"] <= 18 * 60]
    near = sorted(sorted(mins, key=lambda t: (abs(t - want), t))[:6])
    return [dict(at=f"{t // 60:02d}:{t % 60:02d}", text=_hm(t)) for t in near]


def length_text(mins):
    h, m = divmod(int(mins), 60)
    return " ".join(x for x in (f"{h} h" if h else "", f"{m} min" if m else "") if x) or "0 min"


def _fail(message, code="invalid", status=400, **more):
    return jsonify(error=dict(message=message, code=code), **more), status


@bp.route("/free")
def free():
    """For the panel: the technician's hours that day, their time off, and free start times for this job."""
    db = get_db()
    _ready(db)
    who, day, sid = request.args.get("who") or "", (request.args.get("date") or "")[:10], request.args.get("service")
    if who in ("", "none", "any") or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
        return jsonify(hours=None, free=[], away=[])
    r = db.execute("SELECT * FROM bk2_resources WHERE id=?", (who,)).fetchone()
    if not r:
        return jsonify(hours=None, free=[], away=[])
    wd = (date.fromisoformat(day).weekday() + 1) % 7
    hrs = db.execute("SELECT * FROM bk2_hours WHERE resource_id=? AND weekday=? ORDER BY starts", (who, wd)).fetchall()
    any_hours = db.execute("SELECT 1 FROM bk2_hours WHERE resource_id=? LIMIT 1", (who,)).fetchone()
    hours = ", ".join(f"{_hm(K._min(h['starts']))} – {_hm(1440 if h['ends'].startswith('00:00') else K._min(h['ends']))}"
                      for h in hrs) if hrs else ("Not working" if any_hours else "No hours set: any time")
    away = [dict(text=f"{e['note'] or 'Away'}, {_span(e['starts'], e['ends'])}") for e in db.execute(
        "SELECT * FROM bk2_exceptions WHERE (resource_id=? OR (resource_id IS NULL AND kind='closed')) AND starts < ?"
        " AND ends > ?", (who, f"{day} 23:59", f"{day} 00:00"))]
    try:
        got = K.availability(db, sid, day, who, step=30, level=max(level(), 1))
    except K.BookingError:
        got = []
    mins = [t["t"] for t in got if (hrs or 7 * 60 <= t["t"] <= 18 * 60)]
    return jsonify(name=r["name"], hours=hours, away=away,
                   free=[dict(at=f"{t // 60:02d}:{t % 60:02d}", text=_hm(t)) for t in mins[:12]])


@bp.route("/book", methods=["POST"])
def book():
    """Save the panel. Always JSON: {ok, ref, url, message} or {error: {message, code}, free: [...]}; on an error
    nothing is saved and the panel keeps what was typed."""
    if not can_book():
        return _fail("Booking jobs needs Bookings access (Edit or Full). Ask the owner.", "forbidden", 403)
    d = request.get_json(silent=True) or request.form.to_dict()
    token = re.sub(r"[^0-9a-f]", "", str(d.get("token") or ""))[:64]
    db = get_db()
    _ready(db)
    try:
        write_txn(db)   # one writer at a time: two people can't take the same time, and a second copy waits here
        if token:
            done = db.execute("SELECT booking_id FROM bk2_requests WHERE token=?", (token,)).fetchone()
            if done:   # sent twice: the first one made it
                db.rollback()
                return jsonify(_done(db, done["booking_id"], d, again=True))
        try:
            cid = int(d.get("customer_id") or 0)
        except (TypeError, ValueError):
            cid = 0
        if not cid:
            raise K.BookingError("invalid", "Choose the customer.")
        day, at = str(d.get("date") or "")[:10], str(d.get("time") or "")[:5]
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day) or not re.fullmatch(r"\d{2}:\d{2}", at):
            raise K.BookingError("invalid", "Choose the date and time.")
        who = str(d.get("resource_id") or "")
        args = dict(service_id=d.get("service_id"), start_at=f"{day} {at}", customer=dict(id=cid),
                    resource_id=who if who not in ("", "any", "none") else None, unassigned=who in ("", "none"),
                    minutes=d.get("minutes") or None, notes=d.get("notes"), site_address=d.get("site"), source="desk")
        doc_id = int(d.get("doc_id") or 0) or None
        if doc_id:
            doc = db.execute("SELECT id, contact_id, status FROM documents WHERE id=? AND side='sale'", (doc_id,)).fetchone()
            if not doc:
                raise K.BookingError("not_found", "That invoice isn't there any more. Open it again and try again.")
            if doc["status"] == "void":
                raise K.BookingError("invalid", "That invoice is void, so a job can't go on it.")
            if doc["contact_id"] != cid:
                raise K.BookingError("invalid", "That reference is another customer's. Choose one of theirs, or none.")
        made = K.book(db, args, level(), _uid())
        if doc_id:
            svc = K.service(db, d.get("service_id"))
            K.link_document(db, made["id"], doc_id, svc["name"])
        if token:
            db.execute("INSERT INTO bk2_requests (token, booking_id) VALUES (?,?)", (token, made["id"]))
        db.execute("DELETE FROM bk2_requests WHERE created_at < datetime('now','localtime','-7 days')")
        db.commit()
    except K.BookingError as e:
        db.rollback()
        free = []
        if e.code == "conflict":
            free = _free_times(db, d.get("service_id"), str(d.get("date") or "")[:10], d.get("resource_id")
                               if d.get("resource_id") not in ("", "any", "none") else None, str(d.get("time") or ""))
        return _fail(str(e), e.code, 403 if e.code == "forbidden" else 409 if e.code == "conflict" else 400, free=free)
    except (ValueError, TypeError) as e:
        db.rollback()
        return _fail(str(e) or "Check the details and try again.")
    return jsonify(_done(db, made["id"], d))


def _done(db, bid, d, again=False):
    b = db.execute("SELECT b.*, s.name sname, c.name cname FROM bk2_bookings b LEFT JOIN bk2_services s ON s.id=b.service_id"
                   " LEFT JOIN contacts c ON c.id=b.contact_id WHERE b.id=?", (bid,)).fetchone()
    who = K.who_of(db, bid)
    when = K._t(b["starts"])
    words = f"{b['sname']} for {b['cname']}, {when:%a} {when.day} {when:%b} at {_hm(when.hour * 60 + when.minute)}"
    words += f" with {who}" if who else " (unassigned)"
    return dict(ok=True, id=b["id"], ref=b["ref"], url=url_for("jobs.view", bid=b["id"]), again=again,
                message=("Already booked: " if again else "Job booked: ") + words + ".")


def _booking(db, bid):
    K.ensure_schema(db)
    b = db.execute("SELECT b.*, s.name sname, s.minutes smin, c.name cname, c.phone cphone, c.email cemail"
                   " FROM bk2_bookings b LEFT JOIN bk2_services s ON s.id=b.service_id"
                   " LEFT JOIN contacts c ON c.id=b.contact_id WHERE b.id=?", (bid,)).fetchone()
    if not b:
        abort(404)
    return b


# ------------------------------------------------------------------ Setup → Team: the staff record
PROFILE = ("role", "phone", "email", "colour", "started", "vehicle", "area", "emergency", "notes")


def _team(db):
    """Everyone who can be booked, with what they're doing right now (free, on a job, time off)."""
    now = datetime.now().strftime("%Y-%m-%d %H:%M")
    out = []
    staff = db.execute("SELECT r.*, p.role, p.colour FROM bk2_resources r LEFT JOIN staff_profiles p"
                       " ON p.resource_id=r.id WHERE r.kind='staff' ORDER BY r.active DESC, lower(r.name)").fetchall()
    for i, r in enumerate(staff):
        busy = db.execute("SELECT 1 FROM bk2_allocations a JOIN bk2_bookings b ON b.id=a.booking_id WHERE"
                          " a.resource_id=? AND b.starts <= ? AND b.ends > ? AND b.status NOT IN ('cancelled','no_show')",
                          (r["id"], now, now)).fetchone()
        away = db.execute("SELECT 1 FROM bk2_exceptions WHERE resource_id=? AND starts <= ? AND ends > ?",
                          (r["id"], now, now)).fetchone()
        out.append(dict(r, status="Time off" if away else "On a job" if busy else "Free",
                        colour=r["colour"] or (TECH_COLOURS[i] if i < len(TECH_COLOURS) else "#64748b"),
                        initials="".join(w[0] for w in r["name"].split()[:2]).upper()))
    return out


def colour_of(db, rid, fallback):
    r = db.execute("SELECT colour FROM staff_profiles WHERE resource_id=?", (rid,)).fetchone()
    return (r["colour"] if r and r["colour"] else fallback)


@bp.route("/team")
def team():
    """Setup → Team: everyone who can be booked. Opens the first person's record."""
    if level() < 1:
        flash("You don't have access to Bookings. Ask the owner.", "error")
        return redirect(url_for("core.dashboard"))
    db = get_db()
    _ready(db)
    db.commit()
    people = _team(db)
    if people:
        return redirect(url_for("jobs.person", rid=people[0]["id"]))
    return render_template("jobs/team.html", people=[], p=None, full=level() >= 3)


@bp.route("/team/<rid>")
def person(rid):
    """A staff record: who they are, this week, working hours, time off, jobs they can do, licences, rates,
    details and their next jobs."""
    if level() < 1:
        flash("You don't have access to Bookings. Ask the owner.", "error")
        return redirect(url_for("core.dashboard"))
    db = get_db()
    _ready(db)
    db.commit()
    people = _team(db)
    p = next((x for x in people if x["id"] == rid), None) or abort(404)
    prof = db.execute("SELECT * FROM staff_profiles WHERE resource_id=?", (rid,)).fetchone()
    prof = dict(prof) if prof else {}
    user = db.execute("SELECT username, full_name FROM users WHERE id=?", (p["user_id"],)).fetchone() if p["user_id"] else None
    today = date.today()
    monday = today - timedelta(days=today.weekday())
    hrs = {h["weekday"]: h for h in db.execute("SELECT * FROM bk2_hours WHERE resource_id=?", (rid,))}
    mins = lambda h: (1440 if h["ends"].startswith("00:00") else K._min(h["ends"])) - K._min(h["starts"])  # noqa: E731
    week = []
    for wd, name in WEEKDAYS:
        h = hrs.get(wd)
        if h:
            a, z = K._min(h["starts"]), (1440 if h["ends"].startswith("00:00") else K._min(h["ends"]))
            week.append(dict(day=name, text=f"{_hm(a)} – {_hm(z)}", left=max(a - 360, 0) / 960 * 100,
                             width=min(z - max(a, 360), 960) / 960 * 100))
        else:
            week.append(dict(day=name, text="Not working" if hrs else "Any time", left=0, width=0 if hrs else 100,
                             any=not hrs))
    avail = round(sum(mins(h) for h in hrs.values()) / 60, 1) if hrs else None
    wk = db.execute("SELECT COUNT(*) n, COALESCE(SUM((julianday(b.ends)-julianday(b.starts))*24),0) h,"
                    " SUM(CASE WHEN s.name=? THEN 1 ELSE 0 END) visits FROM bk2_bookings b JOIN bk2_allocations a"
                    " ON a.booking_id=b.id LEFT JOIN bk2_services s ON s.id=b.service_id WHERE a.resource_id=?"
                    " AND b.starts >= ? AND b.starts < ? AND b.status NOT IN ('cancelled','no_show')",
                    (QUOTE_VISIT, rid, f"{monday} 00:00", f"{monday + timedelta(days=7)} 00:00")).fetchone()
    billed = db.execute("SELECT COALESCE(SUM(d.total),0) s, COUNT(DISTINCT d.id) n FROM bk2_conversions c"
                        " JOIN bk2_allocations a ON a.booking_id=c.booking_id JOIN documents d ON d.id=c.document_id"
                        " WHERE a.resource_id=? AND c.state='billed' AND d.status IN ('open','paid') AND d.date >= ?",
                        (rid, today.replace(day=1).isoformat())).fetchone()
    # next free: the first free half hour from now in the next 7 days (a one-hour site visit fits)
    nxt = None
    svc = next((x for x in db.execute("SELECT id FROM bk2_services WHERE active=1 ORDER BY (name=?) DESC, minutes",
                                      (QUOTE_VISIT,)).fetchall() if K.can_do(db, rid, x["id"])), None)   # a job they do
    for i in range(7):
        d = today + timedelta(days=i)
        try:
            got = K.availability(db, svc["id"], d.isoformat(), rid, step=30, level=3) if svc else []
        except K.BookingError:
            got = []
        if got:
            t = got[0]["t"]
            nxt = ("Today" if i == 0 else "Tomorrow" if i == 1 else f"{d:%a} {d.day} {d:%b}") + f" {_hm(t)}"
            break
    leave = [dict(e, when=_span(e["starts"], e["ends"])) for e in db.execute(
        "SELECT * FROM bk2_exceptions WHERE resource_id=? AND ends >= ? ORDER BY starts", (rid, f"{today} 00:00"))]
    skills = db.execute("SELECT s.id, s.name, (k.service_id IS NOT NULL) ticked FROM bk2_services s LEFT JOIN"
                        " staff_skills k ON k.service_id=s.id AND k.resource_id=? WHERE s.active=1 ORDER BY lower(s.name)",
                        (rid,)).fetchall()
    lic = []
    for l in db.execute("SELECT * FROM staff_licences WHERE resource_id=? ORDER BY expires IS NULL, expires", (rid,)):
        days_left = (date.fromisoformat(l["expires"]) - today).days if l["expires"] else None
        lic.append(dict(l, days=days_left, state="No expiry" if days_left is None else "Expired" if days_left < 0
                        else "Due soon" if days_left <= 30 else "Current"))
    jobs = []
    for b in db.execute("SELECT b.*, s.name sname, c.name cname FROM bk2_bookings b JOIN bk2_allocations a ON"
                        " a.booking_id=b.id LEFT JOIN bk2_services s ON s.id=b.service_id LEFT JOIN contacts c ON"
                        " c.id=b.contact_id WHERE a.resource_id=? AND b.ends >= ? AND b.status NOT IN"
                        " ('cancelled','no_show','done') ORDER BY b.starts LIMIT 8", (rid, f"{today} 00:00")):
        st = K._t(b["starts"])
        doc = K.document_of(db, b["id"])
        jobs.append(dict(id=b["id"], when=("Today" if st.date() == today else f"{st:%a} {st.day} {st:%b}") +
                         f" {_hm(st.hour * 60 + st.minute)}", cname=b["cname"] or "", sname=b["sname"] or "Job",
                         doc=doc, status=STATUS_WORDS.get(b["status"], b["status"]), raw=b["status"]))
    done = []
    for b in db.execute("SELECT b.*, s.name sname, c.name cname FROM bk2_bookings b JOIN bk2_allocations a ON"
                        " a.booking_id=b.id LEFT JOIN bk2_services s ON s.id=b.service_id LEFT JOIN contacts c ON"
                        " c.id=b.contact_id WHERE a.resource_id=? AND (b.status='done' OR b.ends < ?) AND b.status NOT IN"
                        " ('cancelled','no_show') ORDER BY b.starts DESC LIMIT 10", (rid, f"{today} 00:00")):
        st = K._t(b["starts"])
        done.append(dict(id=b["id"], when=f"{st:%a} {st.day} {st:%b}", cname=b["cname"] or "", sname=b["sname"] or "Job",
                         doc=K.document_of(db, b["id"]), status=STATUS_WORDS.get(b["status"], b["status"]), raw=b["status"]))
    return render_template("jobs/team.html", people=people, p=p, prof=prof, user=user, week=week, avail=avail,
                           leave_owed=_leave_owed(db, prof, leave, hrs), done=done,
                           booked=round(wk["h"] or 0, 1), njobs=wk["n"], visits=wk["visits"] or 0, billed=billed,
                           nxt=nxt, leave=leave, skills=skills, any_skill=not any(x["ticked"] for x in skills),
                           licences=lic, jobs=jobs, full=level() >= 3, mine=bool(g.get("user") and
                                                                                p["user_id"] == g.user["id"]),
                           can_sales=perms.can("sales"), today=today)


def _leave_owed(db, prof, leave, hrs):
    """Annual leave from Riyeser Payroll (employees.leave_hours: what pay runs have built up), the leave already
    booked ahead on the calendar, and what's left after it. Pay information: only for people with Payroll access."""
    if not perms.can("payroll"):
        return dict(hidden=True)
    if not prof.get("employee_id"):
        return dict(linked=False)
    e = db.execute("SELECT * FROM employees WHERE id=?", (prof["employee_id"],)).fetchone()
    if not e:
        return dict(linked=False)
    per_day = (e["std_hours"] or 38) / 5
    ahead = 0.0
    for x in leave:   # booked leave still to come, counted on the days they'd have worked
        if not (x["note"] or "").startswith("Leave"):
            continue
        s, z = K._t(x["starts"]), K._t(x["ends"])
        d = max(s.date(), date.today())
        while d <= z.date():
            h = hrs.get((d.weekday() + 1) % 7)
            if h or not hrs:
                if s.date() == z.date() and (s.hour, s.minute) != (0, 0):
                    ahead += (z - s).total_seconds() / 3600
                else:
                    ahead += per_day if not h else \
                        ((1440 if h["ends"].startswith("00:00") else K._min(h["ends"])) - K._min(h["starts"])) / 60
            d += timedelta(days=1)
    owed = e["leave_hours"] or 0
    return dict(linked=True, name=f"{e['first_name']} {e['last_name']}", id=e["id"], owed=round(owed, 1),
                owed_days=round(owed / per_day, 1), ahead=round(ahead, 1), ahead_days=round(ahead / per_day, 1),
                left=round(owed - ahead, 1), left_days=round((owed - ahead) / per_day, 1), per_day=round(per_day, 1))


def _span(a, z):
    s, e = K._t(a), K._t(z)
    if s.date() == e.date():
        return f"{s:%a} {s.day} {s:%b}, {_hm(s.hour * 60 + s.minute)} – {_hm(e.hour * 60 + e.minute)}"
    last = e - timedelta(minutes=1) if (e.hour, e.minute) == (0, 0) else e
    whole = (s.hour, s.minute) == (0, 0) and ((e.hour, e.minute) in ((0, 0), (23, 59)))
    if whole and s.date() == last.date():
        return f"{s:%a} {s.day} {s:%b} (all day)"
    return f"{s.day} {s:%b} – {last.day} {last:%b}" if whole else \
        f"{s.day} {s:%b} {_hm(s.hour * 60 + s.minute)} – {last.day} {last:%b} {_hm(e.hour * 60 + e.minute)}"


@bp.route("/team/new", methods=["GET", "POST"])
@bp.route("/team/<rid>/edit", methods=["GET", "POST"])
def edit_person(rid=None):
    """Add or change a technician: name, role, contact, sign-in, colour, hours, the jobs they do, rates, details."""
    db = get_db()
    _ready(db)
    if level() < 3:
        flash("Only Full access to Bookings can change the team. Ask the owner.", "error")
        return redirect(url_for("jobs.team"))
    r = db.execute("SELECT * FROM bk2_resources WHERE id=? AND kind='staff'", (rid,)).fetchone() if rid else None
    if rid and not r:
        abort(404)
    if request.method == "POST":
        f = request.form
        try:
            write_txn(db)
            name = " ".join((f.get("name") or "").split())
            if not name:
                raise K.BookingError("invalid", "Type the technician's name.")
            hours = [dict(weekday=wd, starts=f.get(f"start_{wd}") or "08:00", ends=f.get(f"end_{wd}") or "17:00")
                     for wd, _ in WEEKDAYS if f.get(f"on_{wd}")]
            rid = K.resource_save(db, dict(id=rid, name=name, kind="staff", user_id=f.get("user_id") or None,
                                           active=bool(f.get("active")) if rid else True, hours=hours), level())
            from ..db import to_cents
            vals = {k: (" ".join((f.get(k) or "").split()) if k != "notes" else (f.get(k) or "").strip())[:500] or None
                    for k in PROFILE}
            from ..setup_templates import colour
            vals["colour"] = colour(vals["colour"]) or None
            rates = {}
            for k in ("charge_rate", "cost_rate"):
                try:
                    rates[k] = to_cents(f.get(k)) if (f.get(k) or "").strip() else None
                except ValueError:
                    raise K.BookingError("invalid", f"\"{f.get(k)}\" isn't an amount.")
            db.execute("INSERT INTO staff_profiles (resource_id) VALUES (?) ON CONFLICT(resource_id) DO NOTHING", (rid,))
            db.execute("UPDATE staff_profiles SET " + ", ".join(f"{k}=?" for k in (*PROFILE, "charge_rate", "cost_rate")) +
                       " WHERE resource_id=?", (*[vals[k] for k in PROFILE], rates["charge_rate"], rates["cost_rate"], rid))
            if perms.can("payroll") and "employee_id" in f:   # their Payroll employee: leave owed on the record
                eid = int(f["employee_id"]) if (f.get("employee_id") or "").isdigit() else None
                if eid and not db.execute("SELECT 1 FROM employees WHERE id=?", (eid,)).fetchone():
                    eid = None
                db.execute("UPDATE staff_profiles SET employee_id=? WHERE resource_id=?", (eid, rid))
            db.execute("DELETE FROM staff_skills WHERE resource_id=?", (rid,))
            for sid in f.getlist("skill"):
                if db.execute("SELECT 1 FROM bk2_services WHERE id=?", (sid,)).fetchone():
                    db.execute("INSERT OR IGNORE INTO staff_skills (resource_id, service_id) VALUES (?,?)", (rid, sid))
            db.commit()
        except K.BookingError as e:
            db.rollback()
            flash(str(e), "error")
            return redirect(request.path)
        flash(f"{name} saved. Bookings use their hours and jobs from now on.", "ok")
        return redirect(url_for("jobs.person", rid=rid))
    prof = db.execute("SELECT * FROM staff_profiles WHERE resource_id=?", (rid,)).fetchone() if rid else None
    hrs = {h["weekday"]: h for h in db.execute("SELECT * FROM bk2_hours WHERE resource_id=?", (rid,))} if rid else {}
    skills = db.execute("SELECT s.id, s.name, (k.service_id IS NOT NULL) ticked FROM bk2_services s LEFT JOIN staff_skills"
                        " k ON k.service_id=s.id AND k.resource_id=? WHERE s.active=1 ORDER BY lower(s.name)",
                        (rid or "",)).fetchall()
    users = db.execute("SELECT id, username, full_name FROM users WHERE active=1 ORDER BY lower(COALESCE(full_name,"
                       " username))").fetchall()
    employees = []
    if perms.can("payroll"):
        employees = db.execute("SELECT id, first_name, last_name FROM employees WHERE active=1 ORDER BY lower(first_name),"
                               " lower(last_name)").fetchall()
    return render_template("jobs/team_edit.html", r=r, prof=dict(prof) if prof else {}, hrs=hrs, weekdays=WEEKDAYS,
                           employees=employees,
                           skills=skills, users=users, new=not rid, colours=TECH_COLOURS)


@bp.route("/team/<rid>/do", methods=["POST"])
def person_action(rid):
    """Time off (add, remove) and licences (add, remove) on a record."""
    db = get_db()
    _ready(db)
    r = db.execute("SELECT * FROM bk2_resources WHERE id=? AND kind='staff'", (rid,)).fetchone() or abort(404)
    f = request.form
    full = level() >= 3
    own = bool(g.get("user") and r["user_id"] == g.user["id"])
    try:
        write_txn(db)
        do = f.get("do")
        if do == "leave_add":
            kind = f.get("kind") if f.get("kind") in ("Leave", "Training", "Booked out", "Sick") else "Leave"
            note = " ".join((f.get("note") or "").split())[:180]
            K.leave_add(db, rid, f"{f.get('from_date')} {f.get('from_time') or '00:00'}",
                        f"{f.get('to_date') or f.get('from_date')} {f.get('to_time') or '23:59'}",
                        f"{kind}: {note}" if note else kind, level(), _uid())
            msg = "Added. Nobody can be booked over it."
        elif do == "leave_remove":
            if not (full or own):
                raise K.BookingError("forbidden", "Only Full access can change someone else's time off.")
            db.execute("DELETE FROM bk2_exceptions WHERE id=? AND resource_id=?", (f.get("id", type=int), rid))
            msg = "Removed. That time can be booked again."
        elif do == "licence_add":
            if not full:
                raise K.BookingError("forbidden", "Only Full access can change licences.")
            name = " ".join((f.get("name") or "").split())[:120]
            if not name:
                raise K.BookingError("invalid", "Type the licence or certificate.")
            exp = (f.get("expires") or "")[:10] or None
            if exp and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", exp):
                raise K.BookingError("invalid", "Choose the expiry date.")
            db.execute("INSERT INTO staff_licences (resource_id, name, number, expires) VALUES (?,?,?,?)",
                       (rid, name, " ".join((f.get("number") or "").split())[:60] or None, exp))
            msg = f"{name} added." + (" You'll be reminded on Home 30 days before it runs out." if exp else "")
        elif do == "licence_remove":
            if not full:
                raise K.BookingError("forbidden", "Only Full access can change licences.")
            db.execute("DELETE FROM staff_licences WHERE id=? AND resource_id=?", (f.get("id", type=int), rid))
            msg = "Removed."
        else:
            abort(400)
        db.commit()
    except K.BookingError as e:
        db.rollback()
        flash(str(e), "error")
        return redirect(url_for("jobs.person", rid=rid) + "#" + (f.get("back") or ""))
    flash(msg, "ok")
    return redirect(url_for("jobs.person", rid=rid) + "#" + (f.get("back") or ""))


def licences_due(db, days=30):
    """For Home: licences and certificates running out in the next month (or already out)."""
    try:
        K.ensure_schema(db)
        return db.execute("SELECT l.*, r.name rname, r.id rid FROM staff_licences l JOIN bk2_resources r ON r.id=l.resource_id"
                          " WHERE r.active=1 AND l.expires IS NOT NULL AND l.expires <= date('now', ?) ORDER BY l.expires",
                          (f"+{days} days",)).fetchall()
    except Exception:  # noqa: BLE001
        return []


@bp.route("/<bid>")
def view(bid):
    """One booking: when, where, who, its status, its invoice, and the other visits on that invoice."""
    if level() < 1:
        flash("You don't have access to Bookings. Ask the owner.", "error")
        return redirect(url_for("core.dashboard"))
    db = get_db()
    b = _booking(db, bid)
    K.reconcile(db)
    db.commit()
    doc = K.document_of(db, b["id"])
    visits = K.visits_of_document(db, doc["id"]) if doc else []
    start, end = K._t(b["starts"]), K._t(b["ends"])
    staff = db.execute("SELECT * FROM bk2_resources WHERE active=1 AND kind='staff' ORDER BY lower(name)").fetchall()
    mine = db.execute("SELECT a.resource_id FROM bk2_allocations a JOIN bk2_resources r ON r.id=a.resource_id"
                      " WHERE a.booking_id=? AND r.kind='staff' LIMIT 1", (b["id"],)).fetchone()
    deposits = []
    if b["contact_id"]:
        deposits = db.execute("SELECT p.id, p.date, p.amount, p.memo FROM payments p WHERE p.direction='in' AND p.voided=0"
                              " AND p.contact_id=? AND p.memo LIKE ?", (b["contact_id"], f"%{b['ref']}%")).fetchall()
    return render_template("jobs/view.html", b=b, doc=doc, visits=visits, start=start, end=end, deposits=deposits,
                           minutes=int((end - start).total_seconds() // 60), who=K.who_of(db, b["id"]),
                           status_word=STATUS_WORDS.get(b["status"], b["status"]), staff=staff,
                           current=mine["resource_id"] if mine else "", can_edit=can_book(),
                           can_invoice=perms.can("sales", perms.EDIT),
                           live=b["status"] not in ("cancelled", "no_show", "done"), hm=_hm, length_text=length_text,
                           services=db.execute("SELECT id, name FROM bk2_services WHERE active=1 OR id=?"
                                               " ORDER BY lower(name)", (b["service_id"],)).fetchall())


def _back(b, msg=None, kind="ok"):
    if msg:
        flash(msg, kind)
    nxt = request.form.get("next") or ""
    if nxt.startswith("/") and not nxt.startswith("//"):
        return redirect(nxt)
    return redirect(url_for("jobs.view", bid=b["id"]))


@bp.route("/<bid>/details", methods=["POST"])
def details(bid):
    """Change what the job is, the site and the notes, whatever state it's in (not a cancelled one)."""
    if not can_book():
        abort(403)
    db = get_db()
    b = _booking(db, bid)
    if b["status"] == "cancelled":
        return _back(b, "This booking was cancelled: book a new job instead.", "error")
    f = request.form
    sid = f.get("service_id") or b["service_id"]
    if not db.execute("SELECT 1 FROM bk2_services WHERE id=?", (sid,)).fetchone():
        sid = b["service_id"]
    write_txn(db)
    db.execute("UPDATE bk2_bookings SET service_id=?, site_address=?, notes=?, version=version+1,"
               " updated_at=datetime('now','localtime') WHERE id=?",
               (sid, (f.get("site") or "").strip()[:300] or None, (f.get("notes") or "").strip()[:4000] or None, b["id"]))
    db.commit()
    return _back(b, f"{b['ref']} saved.")


@bp.route("/<bid>/move", methods=["POST"])
def move(bid):
    """Reschedule or reassign. A time that isn't free leaves the booking exactly as it was."""
    if not can_book():
        abort(403)
    db = get_db()
    b = _booking(db, bid)
    f = request.form
    who = f.get("resource_id") or ""
    try:
        write_txn(db)
        K.reschedule(db, b["id"], f.get("version", type=int), dict(
            start_at=f"{(f.get('date') or '')[:10]} {(f.get('time') or '')[:5]}",
            resource_id=who if who not in ("", "any", "none") else None, unassigned=who in ("", "none")), level())
        db.commit()
    except K.BookingError as e:
        db.rollback()
        return _back(b, str(e), "error")
    nb = _booking(db, bid)
    when = K._t(nb["starts"])
    who = K.who_of(db, nb["id"])
    return _back(b, f"Moved to {when:%a} {when.day} {when:%b} at {_hm(when.hour * 60 + when.minute)}"
                    f"{' with ' + who if who else ', unassigned'}. The calendar shows it there now.")


@bp.route("/<bid>/status", methods=["POST"])
def status(bid):
    """Start the job, or mark it completed (then Create invoice makes the final invoice)."""
    db = get_db()
    b = _booking(db, bid)
    to = request.form.get("status")
    if to == "reopen":   # owner, 8 Dec 2026: a completed job can be opened again to change it
        if b["status"] != "done":
            abort(400)
        to = "confirmed"
    elif to not in ("in_progress", "done"):
        abort(400)
    try:
        write_txn(db)
        K.set_status(db, b["id"], to, level(), _uid())
        db.commit()
    except K.BookingError as e:
        db.rollback()
        return _back(b, str(e), "error")
    if to == "confirmed":
        return _back(b, f"{b['ref']} is open again: reschedule it, change the notes, or mark it completed again.")
    if to == "done":
        return _back(b, f"{b['ref']} completed."
                        + (" Create the invoice now: add any extra materials or overtime first." if
                           perms.can("sales", perms.EDIT) else ""))
    return _back(b, f"{b['ref']} started.")


@bp.route("/<bid>/email", methods=["POST"])
def email(bid):
    """Email the customer a confirmation of the job, in the business's wording (Setup → Templates)."""
    if not can_book():
        abort(403)
    from .. import setup_templates as ST
    from .email import send_or_queue
    db = get_db()
    b = _booking(db, bid)
    to = (request.form.get("to") or b["cemail"] or "").strip()
    if not to:
        return _back(b, f"Add {b['cname']}'s email address first.", "error")
    st = K._t(b["starts"])
    values = dict(customer=b["cname"], job=b["sname"] or "your job", job_date=f"{st:%A} {st.day} {st:%B %Y}",
                  job_time=_hm(st.hour * 60 + st.minute), site=b["site_address"] or "", technician=K.who_of(db, b["id"]) or "",
                  booking=b["ref"], company=g.company["name"])
    subject, body, _ = ST.email(db, "job_confirmation")
    try:
        msg = send_or_queue(db, to, ST.fill(subject, values), ST.fill(body, values), None, "booking", None)
        db.commit()
    except ValueError as e:
        db.rollback()
        return _back(b, str(e), "error")
    return _back(b, msg)


@bp.route("/<bid>/cancel", methods=["POST"])
def cancel(bid):
    if not can_book():
        abort(403)
    db = get_db()
    b = _booking(db, bid)
    try:
        write_txn(db)
        K.cancel(db, b["id"], request.form.get("version", type=int), request.form.get("reason"), False, level())
        db.commit()
    except K.BookingError as e:
        db.rollback()
        return _back(b, str(e), "error")
    return _back(b, f"{b['ref']} cancelled. The time is free again in the calendar.")


@bp.route("/<bid>/invoice")
def invoice(bid):
    """View invoice, or Create invoice: the final invoice, made from the job's quote when it has one (its lines, for
    extra materials or overtime to be added), else from the job; customer, site and job filled in. Saving it makes the
    quote into that invoice and puts the booking on it; until then nothing is made, so opening it twice makes nothing
    twice."""
    db = get_db()
    b = _booking(db, bid)
    K.reconcile(db)
    db.commit()
    doc = K.document_of(db, b["id"])
    if doc and doc["status"] != "quote":
        return redirect(url_for("documents.view", doc_id=doc["id"]))
    if not perms.can("sales", perms.EDIT):
        flash("Making an invoice needs Sales access (Edit or Full). Ask the owner.", "error")
        return redirect(url_for("jobs.view", bid=b["id"]))
    return redirect(url_for("documents.edit", side="sale", booking=b["id"]))


def quote_preset(db, bid):
    """Make the quote, from a site visit: the customer and site filled in; the lines are typed from what was seen."""
    K.ensure_schema(db)
    b = db.execute("SELECT b.*, s.name sname FROM bk2_bookings b LEFT JOIN bk2_services s ON s.id=b.service_id"
                   " WHERE b.id=?", (bid,)).fetchone()
    if not b or K.document_of(db, b["id"]):
        return None
    when = K._t(b["starts"])
    notes = [f"From our visit on {when:%a} {when.day} {when:%b %Y} ({b['ref']})."]
    # the site and what was seen go on the quote's Site and Scope (riyeser/quote_flow.py); the customer's PO number
    # is asked when they approve it, so there's no reference yet
    return dict(id=b["id"], ref=b["ref"], contact_id=b["contact_id"], reference="", site=b["site_address"],
                visit_notes=b["notes"], notes="\n".join(notes), lines=[], service=b["sname"] or "Visit", quote=None,
                tax_inclusive=True, making_quote=True)


def invoice_preset(db, bid):
    """What the final invoice from a job starts with (documents.edit): the customer, a reference, a note with the
    site and visit, and the quote's lines (or one line for the job when there's no quote)."""
    K.ensure_schema(db)
    b = db.execute("SELECT b.*, s.name sname, s.description sdesc, s.price_cents FROM bk2_bookings b"
                   " LEFT JOIN bk2_services s ON s.id=b.service_id WHERE b.id=?", (bid,)).fetchone()
    if not b:
        return None
    have = K.document_of(db, b["id"])
    if have and have["status"] != "quote":
        return None                                   # already invoiced
    quote = db.execute("SELECT * FROM documents WHERE id=?", (have["id"],)).fetchone() if have else None
    when = K._t(b["starts"])
    notes = []
    if quote and quote["notes"]:
        notes.append(quote["notes"])
    if b["site_address"]:
        notes.append(f"Site: {b['site_address']}")
    notes.append(f"Job {b['ref']} on {when:%a} {when.day} {when:%b %Y}.")
    lines = []
    if quote:
        lines = [dict(item_id=l["item_id"], description=l["description"], qty=l["qty"], unit_price=l["unit_price"],
                      discount_pct=l["discount_pct"], account_id=l["account_id"], tax_code_id=l["tax_code_id"],
                      job_id=l["job_id"])
                 for l in db.execute("SELECT * FROM document_lines WHERE document_id=? ORDER BY id", (quote["id"],))]
    if not lines:   # no quote: the job template's standard lines (Setup → Templates), else one line for the job
        from .. import setup_templates as ST
        lines = ST.job_lines(db, b["service_id"])
    if not lines:
        desc = (b["sname"] or "Job") + (f": {b['sdesc']}" if b["sdesc"] else "")
        lines = [dict(description=desc[:200], qty=1, unit_price=b["price_cents"] or 0)]
    return dict(id=b["id"], ref=b["ref"], contact_id=b["contact_id"],
                reference=(quote["reference"] or quote["number"]) if quote else f"Job {b['ref']}",
                notes="\n".join(notes), lines=lines, service=b["sname"] or "Job",
                quote=dict(id=quote["id"], number=quote["number"]) if quote else None,
                tax_inclusive=bool(quote["tax_inclusive"]) if quote else True)


def after_invoice_saved(db, bid, doc_id):
    """documents._save: the final invoice from a job is saved. A job on a quote: the quote is made into this invoice
    (kept as quoted, linked to it), so the booking follows it to the invoice. Otherwise the booking goes on it."""
    try:
        K.ensure_schema(db)
        b = db.execute("SELECT b.id, b.ref, s.name FROM bk2_bookings b LEFT JOIN bk2_services s ON s.id=b.service_id"
                       " WHERE b.id=?", (bid,)).fetchone()
        if not b:
            return None
        have = K.document_of(db, b["id"])
        if have and have["status"] == "quote":
            db.execute("UPDATE documents SET converted_to=? WHERE id=? AND converted_to IS NULL", (doc_id, have["id"]))
            from . import quotes
            quotes.after_convert(db, have["id"], doc_id)
            K.reconcile(db)
            return b["ref"]
        K.link_document(db, b["id"], doc_id, b["name"] or "Job")
        return b["ref"]
    except K.BookingError:
        pass   # already on another invoice (someone made it at the same time): the invoice is still saved
    return None


def visits_for(db, doc_id):
    """The Scheduled job card on an invoice."""
    try:
        K.ensure_schema(db)
        out = []
        for v in K.visits_of_document(db, doc_id):
            s, e = K._t(v["starts"]), K._t(v["ends"])
            out.append(dict(v, start=s, end=e, when=f"{s:%a} {s.day} {s:%b %Y}",
                            time=f"{_hm(s.hour * 60 + s.minute)} – {_hm(e.hour * 60 + e.minute)}",
                            status_word=STATUS_WORDS.get(v["status"], v["status"]),
                            past=s.date() < date.today()))
        return out
    except Exception:  # noqa: BLE001  (no Bookings tables in a very old file: no card)
        return []
