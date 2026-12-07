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
    colour = {r["id"]: TECH_COLOURS[i] if i < len(TECH_COLOURS) else "#64748b" for i, r in enumerate(staff)}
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
                           live=b["status"] not in ("cancelled", "no_show", "done"), hm=_hm, length_text=length_text)


def _back(b, msg=None, kind="ok"):
    if msg:
        flash(msg, kind)
    nxt = request.form.get("next") or ""
    if nxt.startswith("/") and not nxt.startswith("//"):
        return redirect(nxt)
    return redirect(url_for("jobs.view", bid=b["id"]))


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
    if to not in ("in_progress", "done"):
        abort(400)
    try:
        write_txn(db)
        K.set_status(db, b["id"], to, level(), _uid())
        db.commit()
    except K.BookingError as e:
        db.rollback()
        return _back(b, str(e), "error")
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
