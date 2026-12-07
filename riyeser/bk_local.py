"""Riyeser Bookings on this PC (the owner, 30 Nov 2026: "desktop is where 90% of it will be run from").

The same screens as the online Riyeser Bookings (riyeser.com/link/bookings: app.js), with the bookings kept in the
company file on this PC, so it works without the internet and every till and program on this company file sees them
at once. The rules are the online engine's (team-chat.sql bk_pick / bk_book / bk_reschedule / bk_cancel), in Python:
  * a booking holds its people for its time, plus travel before (call-outs) and time kept free after;
  * within their working hours (Full access may book outside them, never over another booking or leave);
  * not on their leave; a person with no hours set can be booked any time;
  * a move that can't be had leaves the booking exactly as it was (version checked: someone else's change wins);
  * one writer at a time (BEGIN IMMEDIATE), so two tills can't take the same time.
Times are the business's local wall-clock time ("YYYY-MM-DD HH:MM"), the way the screens show them.
Customers are the company file's own customers (contacts), so POS and Invoices already have them.
Convert to Sale opens a held sale on the till or a quote straight away (same company file); it's Billed when the sale
is finished or the invoice issued (reconcile), with that sale's or invoice's own number."""
import json
import uuid
from datetime import datetime, timedelta

FMT = "%Y-%m-%d %H:%M"
STATUSES = ("pending", "booked", "confirmed", "acknowledged", "on_way", "arrived", "checked_in", "in_progress", "done",
            "cancelled", "no_show")
STEPS = ("confirmed", "acknowledged", "on_way", "arrived", "checked_in", "in_progress", "done", "no_show")
KINDS = ("staff", "room", "table", "vehicle", "equipment")


class BookingError(ValueError):
    """Refused, with a plain reason (code: conflict, invalid, not_found, forbidden, stale, already)."""

    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def fail(code, message):
    raise BookingError(code, message)


# ------------------------------------------------------------------ the tables
def ensure_schema(db):
    db.executescript("""
    CREATE TABLE IF NOT EXISTS bk2_settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE IF NOT EXISTS bk2_resources (
        id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'staff', name TEXT NOT NULL, user_id INTEGER,
        capacity INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE TABLE IF NOT EXISTS bk2_hours (
        id INTEGER PRIMARY KEY, resource_id TEXT NOT NULL REFERENCES bk2_resources(id) ON DELETE CASCADE,
        weekday INTEGER NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS bk2_services (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, minutes INTEGER NOT NULL DEFAULT 60,
        buffer_before INTEGER NOT NULL DEFAULT 0, buffer_after INTEGER NOT NULL DEFAULT 0,
        travel_minutes INTEGER NOT NULL DEFAULT 0, at_customer INTEGER NOT NULL DEFAULT 0,
        price_cents INTEGER NOT NULL DEFAULT 0, max_quantity INTEGER NOT NULL DEFAULT 1, product_ref TEXT,
        online INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE TABLE IF NOT EXISTS bk2_service_needs (
        service_id TEXT NOT NULL REFERENCES bk2_services(id) ON DELETE CASCADE, kind TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS bk2_exceptions (
        id INTEGER PRIMARY KEY, resource_id TEXT, kind TEXT NOT NULL DEFAULT 'leave',
        starts TEXT NOT NULL, ends TEXT NOT NULL, note TEXT);
    CREATE TABLE IF NOT EXISTS bk2_bookings (
        id TEXT PRIMARY KEY, ref TEXT NOT NULL UNIQUE, service_id TEXT NOT NULL REFERENCES bk2_services(id),
        contact_id INTEGER REFERENCES contacts(id), starts TEXT NOT NULL, ends TEXT NOT NULL,
        quantity INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'booked', source TEXT NOT NULL DEFAULT 'desk',
        version INTEGER NOT NULL DEFAULT 1, notes TEXT, site_address TEXT, cancel_reason TEXT,
        late_fee INTEGER NOT NULL DEFAULT 0, bill_state TEXT NOT NULL DEFAULT 'none', billed_ref TEXT,
        created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    CREATE INDEX IF NOT EXISTS bk2_bookings_when ON bk2_bookings(starts);
    CREATE TABLE IF NOT EXISTS bk2_allocations (
        booking_id TEXT NOT NULL REFERENCES bk2_bookings(id) ON DELETE CASCADE, resource_id TEXT NOT NULL,
        hold_from TEXT NOT NULL, hold_to TEXT NOT NULL, qty INTEGER NOT NULL DEFAULT 1);
    CREATE INDEX IF NOT EXISTS bk2_alloc_res ON bk2_allocations(resource_id, hold_from);
    CREATE TABLE IF NOT EXISTS bk2_conversions (
        id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES bk2_bookings(id), destination TEXT NOT NULL,
        description TEXT NOT NULL, amount_cents INTEGER, state TEXT NOT NULL DEFAULT 'draft', draft_ref TEXT,
        pos_order_id INTEGER, document_id INTEGER, financial_ref TEXT, payment TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), updated_at TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS bk2_conv_one ON bk2_conversions(booking_id) WHERE state IN ('draft','billed');
    CREATE TABLE IF NOT EXISTS bk2_requests (
        token TEXT PRIMARY KEY, booking_id TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
    """)
    db.executescript("""
    CREATE TABLE IF NOT EXISTS staff_profiles (       -- Setup → Team: the staff record (riyeser/views/book_job.py)
        resource_id TEXT PRIMARY KEY REFERENCES bk2_resources(id) ON DELETE CASCADE,
        role TEXT, phone TEXT, email TEXT, colour TEXT, started TEXT, charge_rate INTEGER, cost_rate INTEGER,
        vehicle TEXT, area TEXT, emergency TEXT, notes TEXT);
    CREATE TABLE IF NOT EXISTS staff_skills (          -- the job templates a person can be booked for; none = any
        resource_id TEXT NOT NULL REFERENCES bk2_resources(id) ON DELETE CASCADE,
        service_id TEXT NOT NULL REFERENCES bk2_services(id) ON DELETE CASCADE, PRIMARY KEY (resource_id, service_id));
    CREATE TABLE IF NOT EXISTS staff_licences (
        id INTEGER PRIMARY KEY, resource_id TEXT NOT NULL REFERENCES bk2_resources(id) ON DELETE CASCADE,
        name TEXT NOT NULL, number TEXT, expires TEXT);
    """)
    if "employee_id" not in {r["name"] for r in db.execute("PRAGMA table_info(staff_profiles)")}:
        db.execute("ALTER TABLE staff_profiles ADD COLUMN employee_id INTEGER")   # their Payroll employee (leave owed)
    if "minutes" not in {r["name"] for r in db.execute("PRAGMA table_info(bk2_bookings)")}:
        # a length chosen for this booking (Book a job in Invoices); NULL = the service's length
        db.execute("ALTER TABLE bk2_bookings ADD COLUMN minutes INTEGER")


def setting(db, key, default=None):
    r = db.execute("SELECT value FROM bk2_settings WHERE key=?", (key,)).fetchone()
    return r["value"] if r else default


def set_setting(db, key, value):
    db.execute("INSERT INTO bk2_settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
               (key, value))


# ------------------------------------------------------------------ small helpers
def _t(s):
    return datetime.strptime(str(s)[:16].replace("T", " "), FMT)


def _s(t):
    return t.strftime(FMT)


def _min(hhmm):
    h, m = str(hhmm).split(":")[:2]
    return int(h) * 60 + int(m)


def _hm(m):
    return f"{m // 60:02d}:{m % 60:02d}"


def _int(v, lo, hi, name, default=None):
    if v in (None, ""):
        if default is None:
            fail("invalid", f"{name} is needed.")
        return default
    try:
        n = int(v)
    except (TypeError, ValueError):
        fail("invalid", f"{name}: a whole number.")
    if n < lo or n > hi:
        fail("invalid", f"{name}: from {lo} to {hi}.")
    return n


def _txt(v, n):
    return (str(v or "").replace("\r", " ").strip())[:n]


def _new_ref(db):
    a = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"
    while True:
        r = "BK-" + "".join(a[b % len(a)] for b in uuid.uuid4().bytes[:6])
        if not db.execute("SELECT 1 FROM bk2_bookings WHERE ref=?", (r,)).fetchone():
            return r


def service(db, sid):
    s = db.execute("SELECT * FROM bk2_services WHERE id=?", (str(sid or ""),)).fetchone()
    if not s:
        fail("not_found", "Choose a service.")
    return s


def _hold(svc, start, end):
    before = svc["buffer_before"] + (svc["travel_minutes"] if svc["at_customer"] else 0)
    return start - timedelta(minutes=before), end + timedelta(minutes=svc["buffer_after"])


def in_hours(db, rid, start, end):
    """Within the person's working hours for every day the booking touches (no hours set: any time)."""
    hours = db.execute("SELECT * FROM bk2_hours WHERE resource_id=?", (rid,)).fetchall()
    if not hours:
        return True
    d = start.replace(hour=0, minute=0)
    while d < end:
        a, b = max(start, d), min(end, d + timedelta(days=1))
        dow = (d.weekday() + 1) % 7          # 0 Sunday ... 6 Saturday, as the screens and the server count
        ok = False
        for h in hours:
            if h["weekday"] != dow:
                continue
            hs = d + timedelta(minutes=_min(h["starts"]))
            he = d + timedelta(minutes=1440 if h["ends"].startswith("00:00") else _min(h["ends"]))
            if hs <= a and he >= b:
                ok = True
                break
        if not ok:
            return False
        d += timedelta(days=1)
    return True


def _away(db, rid, hf, ht):
    return db.execute("SELECT 1 FROM bk2_exceptions WHERE (resource_id=? OR (resource_id IS NULL AND kind='closed'))"
                      " AND starts < ? AND ends > ?", (rid, _s(ht), _s(hf))).fetchone() is not None


def _used(db, rid, hf, ht, skip=None):
    return db.execute("SELECT COALESCE(SUM(a.qty),0) FROM bk2_allocations a JOIN bk2_bookings b ON b.id=a.booking_id"
                      " WHERE a.resource_id=? AND a.hold_from < ? AND a.hold_to > ? AND b.status NOT IN ('cancelled','no_show')"
                      " AND (? IS NULL OR a.booking_id<>?)", (rid, _s(ht), _s(hf), skip, skip)).fetchone()[0]


def needs_of(db, sid):
    n = db.execute("SELECT kind, qty FROM bk2_service_needs WHERE service_id=? ORDER BY kind", (sid,)).fetchall()
    return [(x["kind"], x["qty"]) for x in n] or [("staff", 1)]


def pick(db, svc, start, end, quant=1, pref=None, override=False, skip=None):
    """The people (and things) that would serve one booking, or None. Deterministic: by name, then id."""
    hf, ht = _hold(svc, start, end)
    got = []
    for kind, need in needs_of(db, svc["id"]):
        found = 0
        pref_kind = db.execute("SELECT kind FROM bk2_resources WHERE id=?", (pref,)).fetchone() if pref else None
        rows = db.execute("SELECT * FROM bk2_resources WHERE active=1 AND kind=? ORDER BY lower(name), id", (kind,)).fetchall()
        if not pref and kind == "staff" and len(rows) > 1:
            # "Anyone free" (owner, 30 Nov: it always went back to Henry, first by name): the person with the fewest
            # jobs that day gets it; the same number: by name
            day = start.strftime("%Y-%m-%d")
            load = {x["resource_id"]: x["n"] for x in db.execute(
                "SELECT a.resource_id, COUNT(*) AS n FROM bk2_allocations a JOIN bk2_bookings b ON b.id=a.booking_id"
                " WHERE substr(b.starts,1,10)=? AND b.id IS NOT ? AND b.status NOT IN ('cancelled','no_show')"
                " GROUP BY a.resource_id", (day, skip))}
            rows = sorted(rows, key=lambda x: load.get(x["id"], 0))     # stable: by name within the same count
        for r in rows:
            if found >= need:
                break
            if r["id"] in got or (pref and pref_kind and pref_kind["kind"] == kind and r["id"] != pref):
                continue
            if kind == "staff" and not can_do(db, r["id"], svc["id"]):
                continue                     # not set up for this kind of job (Setup → Team)
            take = quant if r["capacity"] > 1 else 1
            if take > r["capacity"]:
                continue
            if not override and not in_hours(db, r["id"], start, end):
                continue
            if _away(db, r["id"], hf, ht):
                continue
            if _used(db, r["id"], hf, ht, skip) + take > r["capacity"]:
                continue
            got.append(r["id"])
            found += 1
        if found < need:
            return None
    return got


def can_do(db, rid, sid):
    """A person with no jobs ticked on their record can do any job; otherwise only those."""
    try:
        ticked = db.execute("SELECT service_id FROM staff_skills WHERE resource_id=?", (rid,)).fetchall()
    except Exception:  # noqa: BLE001  (an older file without the table)
        return True
    return not ticked or any(t["service_id"] == sid for t in ticked)


def _place(db, b, svc, pref, override):
    start, end = _t(b["starts"]), _t(b["ends"])
    if pref and not can_do(db, pref, svc["id"]):
        k = db.execute("SELECT name FROM bk2_resources WHERE id=?", (pref,)).fetchone()
        fail("invalid", f"{k['name'] if k else 'They'} isn't set up to do {svc['name']}. Choose someone else, or tick it "
                         "on their record (Setup, Team).")
    got = pick(db, svc, start, end, b["quantity"], pref, override, b["id"])
    if got is None:
        k = db.execute("SELECT name FROM bk2_resources WHERE id=?", (pref,)).fetchone() if pref else None
        fail("conflict", f"{k['name']} isn't free then. Choose another time or person." if k else
             "That time isn't free. Choose another time.")
    hf, ht = _hold(svc, start, end)
    caps = {r["id"]: r["capacity"] for r in db.execute("SELECT id, capacity FROM bk2_resources")}
    db.execute("DELETE FROM bk2_allocations WHERE booking_id=?", (b["id"],))
    for rid in got:
        db.execute("INSERT INTO bk2_allocations (booking_id, resource_id, hold_from, hold_to, qty) VALUES (?,?,?,?,?)",
                   (b["id"], rid, _s(hf), _s(ht), b["quantity"] if caps.get(rid, 1) > 1 else 1))
    return got


def _start(v):
    try:
        return _t(v)
    except (TypeError, ValueError):
        fail("invalid", "Choose a start time.")


# ------------------------------------------------------------------ customers (the company file's own)
def customer_json(c):
    """A contact as the screens show a customer: a person's name and, for a business, its name too."""
    person = (c["contact_person"] or "").strip()
    return dict(id=c["id"], name=person or c["name"], company=c["name"] if person else "", email=c["email"] or "",
                phone=c["phone"] or "", address=c["address"] or "")


def customer_from(db, c):
    """A customer from {id} or {name, company, email, phone, address}: the same email (or business / name) is the same."""
    if not isinstance(c, dict):
        return None
    if c.get("id"):
        r = db.execute("SELECT id FROM contacts WHERE id=? AND kind='customer'", (c["id"],)).fetchone()
        if not r:
            fail("not_found", "That customer isn't in this company file.")
        return r["id"]
    name, company = _txt(c.get("name"), 120), _txt(c.get("company"), 120)
    email, phone, address = _txt(c.get("email"), 200).lower(), _txt(c.get("phone"), 40), _txt(c.get("address"), 300)
    if email and ("@" not in email or " " in email or "." not in email.split("@")[-1]):
        fail("invalid", "That email address doesn't look right.")
    if not name and not company:
        fail("invalid", "Type the customer's name or their business name.")
    title = company or name
    r = None
    if email:
        r = db.execute("SELECT id FROM contacts WHERE kind='customer' AND lower(email)=? AND active=1 ORDER BY id LIMIT 1", (email,)).fetchone()
    if not r:
        r = db.execute("SELECT id FROM contacts WHERE kind='customer' AND lower(name)=lower(?) AND active=1"
                       " AND lower(COALESCE(contact_person,''))=lower(?) ORDER BY id LIMIT 1",
                       (title, name if company else "")).fetchone()
    if r:
        return r["id"]
    return db.execute("INSERT INTO contacts (kind, name, contact_person, email, phone, address) VALUES ('customer',?,?,?,?,?)",
                      (title, name if company and name != company else None, email or None, phone or None, address or None)).lastrowid


def customer_save(db, c):
    if not c.get("id"):
        return customer_from(db, {k: v for k, v in c.items() if k != "id"})
    cid = c["id"]
    if not db.execute("SELECT 1 FROM contacts WHERE id=? AND kind='customer'", (cid,)).fetchone():
        fail("not_found", "That customer isn't in this company file.")
    name, company = _txt(c.get("name"), 120), _txt(c.get("company"), 120)
    email = _txt(c.get("email"), 200).lower()
    if not name and not company:
        fail("invalid", "Type the customer's name.")
    if email and ("@" not in email or " " in email or "." not in email.split("@")[-1]):
        fail("invalid", "That email address doesn't look right.")
    db.execute("UPDATE contacts SET name=?, contact_person=?, email=?, phone=?, address=? WHERE id=?",
               (company or name, name if company and name != company else None, email or None,
                _txt(c.get("phone"), 40) or None, _txt(c.get("address"), 300) or None, cid))
    return cid


# ------------------------------------------------------------------ book, move, cancel, status
def book(db, args, level, user_id=None):
    if level < 2:
        fail("forbidden", "Your access to Bookings is View only. Ask the owner.")
    over = bool(args.get("override_hours"))
    if over and level < 3:
        fail("forbidden", "Only Full access can book outside working hours.")
    svc = service(db, args.get("service_id"))
    if not svc["active"]:
        fail("not_found", "Choose a service.")
    start = _start(args.get("start_at"))
    qty = _int(args.get("quantity"), 1, svc["max_quantity"], f"How many for {svc['name']}", default=1)
    pref = args.get("resource_id") or None
    if pref and not db.execute("SELECT 1 FROM bk2_resources WHERE id=? AND active=1", (pref,)).fetchone():
        fail("not_found", "Choose a person from this business.")
    unassigned = bool(args.get("unassigned")) and not pref   # the time is noted; someone is chosen later
    own = _int(args.get("minutes"), 15, 24 * 60, "How long", default=0) if args.get("minutes") not in (None, "") else None
    cid = customer_from(db, args.get("customer"))
    bid = str(uuid.uuid4())
    end = start + timedelta(minutes=own or svc["minutes"])
    db.execute("INSERT INTO bk2_bookings (id, ref, service_id, contact_id, starts, ends, quantity, status, source, notes,"
               " site_address, created_by, minutes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
               (bid, _new_ref(db), svc["id"], cid, _s(start), _s(end), qty, "booked",
                args.get("source") if args.get("source") in ("desk", "phone") else "desk", _txt(args.get("notes"), 2000) or None,
                _txt(args.get("site_address"), 300) or None, user_id, own))
    b = db.execute("SELECT * FROM bk2_bookings WHERE id=?", (bid,)).fetchone()
    if not unassigned:
        _place(db, b, svc, pref, over)
    return booking_json(db, bid)


def _booking(db, bid, version=None):
    b = db.execute("SELECT * FROM bk2_bookings WHERE id=?", (str(bid or ""),)).fetchone()
    if not b:
        fail("not_found", "That booking isn't there any more.")
    if version is not None and int(version) != b["version"]:
        fail("stale", "Someone else changed this booking just now. It has been reloaded: check it and try again.")
    return b


def reschedule(db, bid, version, args, level):
    if level < 2:
        fail("forbidden", "Your access to Bookings is View only. Ask the owner.")
    over = bool(args.get("override_hours"))
    if over and level < 3:
        fail("forbidden", "Only Full access can book outside working hours.")
    b = _booking(db, bid, version)
    if b["status"] in ("cancelled", "no_show", "done"):
        fail("invalid", "This booking can't be moved any more.")
    svc = service(db, b["service_id"])
    start = _start(args.get("start_at")) if args.get("start_at") else _t(b["starts"])
    end = start + timedelta(minutes=_own_minutes(b) or svc["minutes"])
    pref = args.get("resource_id") or None
    db.execute("SAVEPOINT bk2_move")
    try:
        db.execute("UPDATE bk2_bookings SET starts=?, ends=? WHERE id=?", (_s(start), _s(end), b["id"]))
        nb = db.execute("SELECT * FROM bk2_bookings WHERE id=?", (b["id"],)).fetchone()
        if args.get("unassigned") and not pref:
            db.execute("DELETE FROM bk2_allocations WHERE booking_id=?", (b["id"],))   # nobody yet: chosen later
        else:
            _place(db, nb, svc, pref, over)
    except BookingError:
        db.execute("ROLLBACK TO bk2_move")      # the booking stays exactly as it was
        db.execute("RELEASE bk2_move")
        raise
    db.execute("RELEASE bk2_move")
    db.execute("UPDATE bk2_bookings SET version=version+1, updated_at=datetime('now','localtime') WHERE id=?", (b["id"],))
    return booking_json(db, b["id"])


def _own_minutes(b):
    try:
        return b["minutes"]
    except (IndexError, KeyError):
        return None


def cancel(db, bid, version, reason, late_fee, level):
    if level < 2:
        fail("forbidden", "Your access to Bookings is View only. Ask the owner.")
    b = _booking(db, bid, version)
    if b["status"] == "cancelled":
        return booking_json(db, b["id"])
    db.execute("DELETE FROM bk2_allocations WHERE booking_id=?", (b["id"],))    # the time is free again straight away
    db.execute("UPDATE bk2_bookings SET status='cancelled', cancel_reason=?, late_fee=?, version=version+1,"
               " bill_state=CASE WHEN ? AND bill_state='none' THEN 'ready' ELSE bill_state END,"
               " updated_at=datetime('now','localtime') WHERE id=?",
               (_txt(reason, 300) or None, 1 if late_fee else 0, 1 if late_fee else 0, b["id"]))
    return booking_json(db, b["id"])


def mine(db, bid, user_id):
    return db.execute("SELECT 1 FROM bk2_allocations a JOIN bk2_resources r ON r.id=a.resource_id"
                      " WHERE a.booking_id=? AND r.user_id=?", (bid, user_id)).fetchone() is not None


def set_status(db, bid, status, level, user_id=None):
    b = _booking(db, bid)
    if level < 2 and not (level == 1 and mine(db, b["id"], user_id)):
        fail("forbidden", "That isn't one of your bookings.")
    if status not in STEPS:
        fail("invalid", "That isn't a status Riyeser knows.")
    if b["status"] == "cancelled":
        fail("invalid", "This booking was cancelled.")
    svc = service(db, b["service_id"])
    if status in ("on_way", "arrived") and not svc["at_customer"]:
        fail("invalid", "On my way and Arrived are only for services done at the customer's address.")
    if status == "no_show":
        db.execute("DELETE FROM bk2_allocations WHERE booking_id=?", (b["id"],))
    db.execute("UPDATE bk2_bookings SET status=?, version=version+1, updated_at=datetime('now','localtime'),"
               " bill_state=CASE WHEN ?='done' AND bill_state='none' THEN 'ready' ELSE bill_state END WHERE id=?",
               (status, status, b["id"]))
    return booking_json(db, b["id"])


def booking_json(db, bid):
    b = db.execute("SELECT * FROM bk2_bookings WHERE id=?", (bid,)).fetchone()
    return dict(id=b["id"], ref=b["ref"], status=b["status"], version=b["version"], bill_state=b["bill_state"],
                local_start=b["starts"].replace(" ", "T"),
                resources=[r["resource_id"] for r in db.execute("SELECT resource_id FROM bk2_allocations WHERE booking_id=?", (bid,))])


# ------------------------------------------------------------------ free times, and why not
def availability(db, sid, day, pref=None, step=15, level=1):
    if level < 1:
        fail("forbidden", "You don't have access to Bookings.")
    svc = service(db, sid)
    d0 = _t(f"{day} 00:00")
    now = datetime.now()
    out = []
    t = d0
    while t < d0 + timedelta(days=1):
        if t >= now and pick(db, svc, t, t + timedelta(minutes=svc["minutes"]), 1, pref) is not None:
            got = pick(db, svc, t, t + timedelta(minutes=svc["minutes"]), 1, pref)
            out.append(dict(t=(t - d0).seconds // 60, r=got[0] if got else None))
        t += timedelta(minutes=step)
    return out


def explain(db, sid, start_at, pref=None):
    svc = service(db, sid)
    start = _start(start_at)
    end = start + timedelta(minutes=svc["minutes"])
    hf, ht = _hold(svc, start, end)
    dow = (start.weekday() + 1) % 7
    rs = []
    for r in db.execute("SELECT * FROM bk2_resources WHERE active=1 AND (? IS NULL OR id=?) ORDER BY lower(name)", (pref, pref)):
        rs.append(dict(name=r["name"], kind=r["kind"], in_hours=in_hours(db, r["id"], start, end),
                       hours_that_day=[f"{h['starts']}-{h['ends']}" for h in db.execute(
                           "SELECT * FROM bk2_hours WHERE resource_id=? AND weekday=?", (r["id"], dow))],
                       away=_away(db, r["id"], hf, ht), booked_then=_used(db, r["id"], hf, ht)))
    return dict(timezone=setting(db, "timezone", "this PC's time"), locations=1, local_start=start.strftime("%a %Y-%m-%d %H:%M"), resources=rs)


# ------------------------------------------------------------------ setting up (Full access)
def service_save(db, s, level):
    if level < 3:
        fail("forbidden", "Only Full access can set up Bookings.")
    sid = s.get("id")
    if sid and not db.execute("SELECT 1 FROM bk2_services WHERE id=?", (sid,)).fetchone():
        fail("not_found", "That service isn't in this business.")
    if not sid:
        sid = str(uuid.uuid4())
        db.execute("INSERT INTO bk2_services (id, name) VALUES (?,?)", (sid, _txt(s.get("name"), 80) or "Service"))
    cur = db.execute("SELECT * FROM bk2_services WHERE id=?", (sid,)).fetchone()
    val = lambda k, lo, hi, name: _int(s[k], lo, hi, name) if k in s and s[k] not in (None, "") else cur[k]   # noqa: E731
    flag = lambda k: (1 if s[k] in (True, 1, "1", "true") else 0) if k in s else cur[k]   # noqa: E731
    db.execute("UPDATE bk2_services SET name=?, description=?, minutes=?, buffer_before=?, buffer_after=?, travel_minutes=?,"
               " at_customer=?, price_cents=?, max_quantity=?, product_ref=?, online=?, active=? WHERE id=?",
               (_txt(s.get("name"), 80) or cur["name"], s.get("description", cur["description"]),
                val("minutes", 5, 10080, "Length"), val("buffer_before", 0, 480, "Kept free before"),
                val("buffer_after", 0, 480, "Kept free after"), val("travel_minutes", 0, 480, "Travel"),
                flag("at_customer"), val("price_cents", 0, 10 ** 11, "Price"), val("max_quantity", 1, 1000, "How many"),
                (_txt(s.get("product_ref"), 64) or None) if "product_ref" in s else cur["product_ref"], flag("online"),
                flag("active"), sid))
    if "needs" in s:
        db.execute("DELETE FROM bk2_service_needs WHERE service_id=?", (sid,))
        for n in s.get("needs") or []:
            if n.get("kind") in KINDS:
                db.execute("INSERT INTO bk2_service_needs (service_id, kind, qty) VALUES (?,?,?)", (sid, n["kind"], int(n.get("qty") or 1)))
    return sid


def resource_save(db, r, level):
    if level < 3:
        fail("forbidden", "Only Full access can set up Bookings.")
    rid = r.get("id")
    if rid and not db.execute("SELECT 1 FROM bk2_resources WHERE id=?", (rid,)).fetchone():
        fail("not_found", "That person isn't in this business.")
    uid = r.get("user_id")
    if uid not in (None, ""):
        if not db.execute("SELECT 1 FROM users WHERE id=?", (uid,)).fetchone():
            fail("not_found", "Choose a person from this company file's users.")
    if not rid:
        rid = str(uuid.uuid4())
        db.execute("INSERT INTO bk2_resources (id, name, kind) VALUES (?,?,?)",
                   (rid, _txt(r.get("name"), 80) or "Staff", r.get("kind") if r.get("kind") in KINDS else "staff"))
    cur = db.execute("SELECT * FROM bk2_resources WHERE id=?", (rid,)).fetchone()
    db.execute("UPDATE bk2_resources SET name=?, user_id=?, capacity=?, active=? WHERE id=?",
               (_txt(r.get("name"), 80) or cur["name"], (int(uid) if uid not in (None, "") else None) if "user_id" in r else cur["user_id"],
                _int(r.get("capacity"), 1, 1000, "Capacity", default=cur["capacity"]),
                (1 if r["active"] in (True, 1, "1", "true") else 0) if "active" in r else cur["active"], rid))
    if "hours" in r:
        db.execute("DELETE FROM bk2_hours WHERE resource_id=?", (rid,))
        for h in r.get("hours") or []:
            wd = _int(h.get("weekday"), 0, 6, "Day")
            a, z = str(h.get("starts") or "")[:5], str(h.get("ends") or "")[:5]
            try:
                am, zm = _min(a), (1440 if z == "00:00" else _min(z))
            except (ValueError, IndexError):
                fail("invalid", "Working hours look like 08:00 to 17:00.")
            if zm <= am:
                fail("invalid", "Finish after the start (00:00 for midnight).")
            db.execute("INSERT INTO bk2_hours (resource_id, weekday, starts, ends) VALUES (?,?,?,?)", (rid, wd, a, z))
    return rid


def leave_add(db, rid, starts, ends, note, level, user_id=None):
    own = db.execute("SELECT 1 FROM bk2_resources WHERE id=? AND user_id=?", (rid, user_id)).fetchone() if user_id else None
    if level < 3 and not (own and level >= 1):
        fail("forbidden", "Only Full access can add leave for someone else.")
    a, z = _start(starts), _start(ends)
    if z <= a:
        fail("invalid", "The leave ends after it starts.")
    db.execute("INSERT INTO bk2_exceptions (resource_id, kind, starts, ends, note) VALUES (?,?,?,?,?)",
               (rid, "leave", _s(a), _s(z), _txt(note, 200) or None))


# ------------------------------------------------------------------ everything the screens show
def state(db, level, user_id=None):
    if level < 1:
        fail("forbidden", "You don't have access to Bookings.")
    reconcile(db)
    hours = {}
    for h in db.execute("SELECT * FROM bk2_hours"):
        hours.setdefault(h["resource_id"], {})[h["weekday"]] = [_min(h["starts"]), 1440 if h["ends"].startswith("00:00") else _min(h["ends"])]
    res = [dict(id=r["id"], name=r["name"], kind=r["kind"], capacity=r["capacity"], user_id=r["user_id"],
                hours=hours.get(r["id"])) for r in db.execute("SELECT * FROM bk2_resources WHERE active=1 ORDER BY lower(name)")]
    needs = {}
    for n in db.execute("SELECT * FROM bk2_service_needs"):
        needs.setdefault(n["service_id"], []).append(n["kind"])
    svcs = [dict(id=s["id"], name=s["name"], minutes=s["minutes"], travel=s["travel_minutes"], buffer=s["buffer_after"],
                 visit=bool(s["at_customer"]), price_cents=s["price_cents"], kinds=needs.get(s["id"]) or ["staff"],
                 capacity=s["max_quantity"], online=bool(s["online"]), product_ref=s["product_ref"] or "")
            for s in db.execute("SELECT * FROM bk2_services WHERE active=1 ORDER BY lower(name)")]
    lo = _s(datetime.now() - timedelta(days=45))
    hi = _s(datetime.now() + timedelta(days=366))
    alloc = {}
    staff_ids = {r["id"] for r in res if r["kind"] == "staff"}
    for a in db.execute("SELECT booking_id, resource_id FROM bk2_allocations"):
        if a["booking_id"] not in alloc or a["resource_id"] in staff_ids:
            alloc[a["booking_id"]] = a["resource_id"]
    mine_only = level < 2
    books = []
    for b in db.execute("SELECT * FROM bk2_bookings WHERE starts >= ? AND starts <= ? ORDER BY starts LIMIT 5000", (lo, hi)):
        if mine_only and not mine(db, b["id"], user_id):
            continue
        books.append(dict(id=b["id"], ref=b["ref"], starts=b["starts"], minutes=int((_t(b["ends"]) - _t(b["starts"])).total_seconds() // 60),
                          svc=b["service_id"], cust=b["contact_id"], staff=alloc.get(b["id"]), status=b["status"],
                          source=b["source"], version=b["version"], qty=b["quantity"], notes=b["notes"] or "",
                          where=b["site_address"] or "", bill=b["bill_state"], billed_ref=b["billed_ref"],
                          late_fee=bool(b["late_fee"]), reason=b["cancel_reason"] or "", created_at=b["created_at"],
                          updated_at=b["updated_at"]))
    custs = []
    if level < 2:   # their own jobs: the customer's name, phone and address for those only
        ids = sorted({b["cust"] for b in books if b["cust"]})
        custs = [customer_json(c) for c in db.execute(f"SELECT * FROM contacts WHERE id IN ({','.join('?' * len(ids))})", ids)] if ids else []
    if level >= 2:
        off = {}
        for x in db.execute("SELECT contact_id, status, starts, cancel_reason FROM bk2_bookings WHERE status IN ('cancelled','no_show')"
                            " AND contact_id IS NOT NULL ORDER BY starts"):
            o = off.setdefault(x["contact_id"], dict(cancelled=0, noshow=0, last=None))
            o["noshow" if x["status"] == "no_show" else "cancelled"] += 1
            o["last"] = dict(at=x["starts"], why="No-show" if x["status"] == "no_show" else (x["cancel_reason"] or "Cancelled"))
        for c in db.execute("SELECT * FROM contacts WHERE kind='customer' AND active=1 ORDER BY lower(COALESCE(contact_person, name)) LIMIT 5000"):
            j = customer_json(c)
            o = off.get(c["id"]) or {}
            j.update(cancelled=o.get("cancelled", 0), noshow=o.get("noshow", 0), lastOff=o.get("last"))
            custs.append(j)
        have = {c["id"] for c in custs}
        gone = sorted({b["cust"] for b in books if b["cust"] and b["cust"] not in have})
        if gone:   # deleted (cleared) customers still named on bookings: the name only, not offered in lists
            custs += [dict(customer_json(c), hidden=True) for c in db.execute(
                f"SELECT * FROM contacts WHERE id IN ({','.join('?' * len(gone))})", gone)]
    leave = [dict(res=x["resource_id"], starts=x["starts"], ends=x["ends"], why=x["note"] or ("Leave" if x["kind"] == "leave" else "Closed"))
             for x in db.execute("SELECT * FROM bk2_exceptions WHERE resource_id IS NOT NULL AND ends >= ?", (lo,))]
    users = [dict(user_id=u["id"], display_name=u["full_name"] or u["username"])
             for u in db.execute("SELECT id, username, full_name FROM users WHERE COALESCE(active,1)=1 ORDER BY lower(COALESCE(full_name, username))")] \
        if "active" in {r["name"] for r in db.execute("PRAGMA table_info(users)")} else \
        [dict(user_id=u["id"], display_name=u["full_name"] or u["username"]) for u in db.execute("SELECT id, username, full_name FROM users ORDER BY 2")]
    return dict(resources=res, services=svcs, bookings=books, customers=custs, leave=leave, members=users,
                timezone=setting(db, "timezone"), currency=company_currency(db))


def company_currency(db):
    """The company's own currency (Business settings: chosen with the country), the same one POS and Invoices use."""
    try:
        r = db.execute("SELECT currency FROM company WHERE id=1").fetchone()
        c = (r["currency"] or "").strip().upper() if r else ""
        return c if len(c) == 3 and c.isalpha() else "AUD"
    except Exception:  # noqa: BLE001
        return "AUD"


def money_text(db, cents):
    """An amount the way the company file writes money (its own symbol), with the currency code: 'AUD $80.00'."""
    if cents is None:
        return "not priced"
    cur = company_currency(db)
    try:
        from .countries import format_money, money_format
        co = db.execute("SELECT * FROM company WHERE id=1").fetchone()
        return f"{cur} {format_money(cents, money_format(dict(co) if co else {}))}"
    except Exception:  # noqa: BLE001
        return f"{cur} {cents / 100:,.2f}"


# ------------------------------------------------------------------ customers: delete or clear, and export
def _contact_uses(db, cid):
    """{table: rows} that point at this contact anywhere in the company file (sales, invoices, bookings, notes ...)."""
    out = {}
    for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").fetchall():
        for fk in db.execute(f'PRAGMA foreign_key_list("{t}")').fetchall():
            if fk["table"] == "contacts":
                n = db.execute(f'SELECT COUNT(*) FROM "{t}" WHERE "{fk["from"]}"=?', (cid,)).fetchone()[0]
                if n:
                    out[t] = out.get(t, 0) + n
    return out


USE_LABELS = {"bk2_bookings": "booking", "bookings": "booking (old Bookings)", "documents": "invoice or quote",
              "pos_orders": "held sale", "pos_sales": "sale", "contact_notes": "note"}


def customer_check(db, cid, level):
    """What deleting would do: removed for good (nothing uses them) or cleared (records keep the name)."""
    if level < 3:
        fail("forbidden", "Only Full access can delete customers.")
    c = db.execute("SELECT * FROM contacts WHERE id=? AND kind='customer'", (cid,)).fetchone()
    if not c:
        fail("not_found", "That customer isn't in this company file.")
    uses = _contact_uses(db, c["id"])
    words = []
    for t, n in sorted(uses.items()):
        w = USE_LABELS.get(t, "record")
        words.append(f"{n} {w}{'' if n == 1 else 's'}")
    return dict(id=c["id"], name=customer_json(c)["name"], can_delete=not uses, uses=words)


def customer_delete(db, cid, level):
    """Nothing uses them: deleted. Otherwise their phone, email and address are cleared and they're hidden from
    every list; the name stays on their past invoices, sales and bookings so your records still add up."""
    chk = customer_check(db, cid, level)
    if chk["can_delete"]:
        db.execute("DELETE FROM contacts WHERE id=?", (chk["id"],))
        return dict(chk, done="deleted")
    db.execute("UPDATE contacts SET email=NULL, phone=NULL, address=NULL, active=0 WHERE id=?", (chk["id"],))
    return dict(chk, done="cleared")


def customers_csv_rows(db):
    head = ["Name", "Business", "Phone", "Email", "Address", "Bookings", "Completed", "Cancelled", "No-shows",
            "First booking", "Last booking"]
    stats = {}
    for r in db.execute("SELECT contact_id, status, starts FROM bk2_bookings WHERE contact_id IS NOT NULL ORDER BY starts"):
        o = stats.setdefault(r["contact_id"], dict(n=0, done=0, cx=0, ns=0, first=r["starts"], last=None))
        o["n"] += 1
        o["done"] += r["status"] == "done"
        o["cx"] += r["status"] == "cancelled"
        o["ns"] += r["status"] == "no_show"
        o["last"] = r["starts"]
    rows = [head]
    for c in db.execute("SELECT * FROM contacts WHERE kind='customer' AND active=1 ORDER BY lower(COALESCE(contact_person, name))"):
        j, o = customer_json(c), stats.get(c["id"]) or {}
        rows.append([j["name"], j["company"], j["phone"], j["email"], j["address"], o.get("n", 0), o.get("done", 0),
                     o.get("cx", 0), o.get("ns", 0), (o.get("first") or "")[:16], (o.get("last") or "")[:16]])
    return rows


def bookings_csv_rows(db):
    rows = [["Reference", "Day", "Start", "Finish", "Service", "Customer", "Business", "Phone", "Assigned to", "Status",
             "Cancel reason", "Address", "Notes", "Billed as"]]
    staff = {a["booking_id"]: a["name"] for a in db.execute(
        "SELECT a.booking_id, r.name FROM bk2_allocations a JOIN bk2_resources r ON r.id=a.resource_id WHERE r.kind='staff'")}
    for b in db.execute("SELECT b.*, s.name AS sname FROM bk2_bookings b LEFT JOIN bk2_services s ON s.id=b.service_id ORDER BY b.starts"):
        c = db.execute("SELECT * FROM contacts WHERE id=?", (b["contact_id"],)).fetchone() if b["contact_id"] else None
        j = customer_json(c) if c else dict(name="", company="", phone="")
        rows.append([b["ref"], b["starts"][:10], b["starts"][11:16], b["ends"][11:16], b["sname"] or "", j["name"], j["company"],
                     j["phone"], staff.get(b["id"], ""), {"booked": "Confirmed", "pending": "Requested", "done": "Completed",
                     "no_show": "No-show"}.get(b["status"], b["status"].replace("_", " ").capitalize()),
                     b["cancel_reason"] or "", b["site_address"] or "", b["notes"] or "", b["billed_ref"] or ""])
    return rows


# ------------------------------------------------------------------ Convert to Sale (same company file: straight away)
def convert(db, bid, dest, desc, cents, level, user_id=None):
    if level < 2:
        fail("forbidden", "Your access to Bookings is View only. Ask the owner.")
    if dest not in ("pos", "invoices"):
        fail("invalid", "Choose POS or Invoices.")
    b = _booking(db, bid)
    reconcile(db)
    open_ = db.execute("SELECT * FROM bk2_conversions WHERE booking_id=? AND state IN ('draft','billed')", (b["id"],)).fetchone()
    if open_:
        if open_["state"] == "billed":
            fail("already", f"This booking is already billed ({open_['financial_ref']}).")
        if open_["destination"] != dest:
            fail("already", f"This booking is already in {'POS' if open_['destination'] == 'pos' else 'Invoices'}. Open it there, or close that draft first.")
        return conversion_json(open_)
    if b["status"] in ("cancelled", "no_show") and not b["late_fee"]:
        fail("invalid", "This booking was cancelled without a fee, so there's nothing to charge.")
    desc = _txt(desc, 200)
    if not desc:
        fail("invalid", "Type what the sale is for.")
    if cents is not None and (not isinstance(cents, int) or cents < 0):
        fail("invalid", "The amount can't be below zero.")
    svc = service(db, b["service_id"])
    c = db.execute("SELECT * FROM contacts WHERE id=?", (b["contact_id"],)).fetchone() if b["contact_id"] else None
    money = money_text(db, cents)
    note = f"{b['ref']}: {desc} · agreed {money}"
    cid = str(uuid.uuid4())
    if dest == "pos":
        lines = []
        if svc["product_ref"]:
            it = db.execute("SELECT id FROM items WHERE sku=? AND active=1 AND is_sold=1", (svc["product_ref"],)).fetchone()
            if it:
                lines.append(dict(item_id=it["id"], qty=1.0, discount_pct=0, note=desc[:120], uid=uuid.uuid4().hex[:12]))
        oid = db.execute("INSERT INTO pos_orders (order_type, customer_id, lines, note, user_id) VALUES ('retail',?,?,?,?)",
                         (c["id"] if c else None, json.dumps(lines), note[:200], user_id)).lastrowid
        db.execute("INSERT INTO bk2_conversions (id, booking_id, destination, description, amount_cents, draft_ref, pos_order_id)"
                   " VALUES (?,?,?,?,?,?,?)", (cid, b["id"], dest, desc, cents, f"Held sale {oid}", oid))
    else:
        from datetime import date
        from .ledger import save_document
        from .views.bookings import _gst, _income_account
        contact = c["id"] if c else customer_from(db, {"name": "Booking customer"})
        today = date.today()
        doc = save_document(db, "sale", dict(contact_id=contact, date=today.isoformat(), due_date=(today + timedelta(days=14)).isoformat(),
                                             reference=f"Booking {b['ref']}", notes=note, tax_inclusive=True),
                            [dict(description=desc, qty=1, unit_price=cents or 0, discount_pct=0, tax_code_id=_gst(db),
                                  account_id=_income_account(db))], "quote")
        num = db.execute("SELECT number FROM documents WHERE id=?", (doc,)).fetchone()["number"]
        db.execute("INSERT INTO bk2_conversions (id, booking_id, destination, description, amount_cents, draft_ref, document_id)"
                   " VALUES (?,?,?,?,?,?,?)", (cid, b["id"], dest, desc, cents, num, doc))
    return conversion_json(db.execute("SELECT * FROM bk2_conversions WHERE id=?", (cid,)).fetchone())


def conversion_json(c):
    return dict(id=c["id"], booking_id=c["booking_id"], destination=c["destination"], description=c["description"],
                amount_cents=c["amount_cents"], state=c["state"], draft_ref=c["draft_ref"], financial_ref=c["financial_ref"],
                payment=c["payment"], pos_order_id=c["pos_order_id"], document_id=c["document_id"])


def conversions_of(db, bid):
    reconcile(db)
    return [conversion_json(c) for c in db.execute("SELECT * FROM bk2_conversions WHERE booking_id=? ORDER BY created_at DESC, rowid DESC", (bid,))]


def conversion_close(db, conv_id, level):
    if level < 2:
        fail("forbidden", "Your access to Bookings is View only. Ask the owner.")
    c = db.execute("SELECT * FROM bk2_conversions WHERE id=? AND state='draft'", (conv_id,)).fetchone()
    if not c:
        fail("invalid", "Only a draft can be closed.")
    if c["pos_order_id"]:
        db.execute("UPDATE pos_orders SET status='cancelled', updated_at=datetime('now','localtime') WHERE id=? AND status='open'", (c["pos_order_id"],))
    b = db.execute("SELECT ref FROM bk2_bookings WHERE id=?", (c["booking_id"],)).fetchone()
    # only the draft quote Convert to Sale made is deleted; a quote someone booked a job from is theirs, so it stays
    if c["document_id"] and b and db.execute("SELECT 1 FROM documents WHERE id=? AND status='quote' AND converted_to IS NULL"
                                             " AND reference=?", (c["document_id"], f"Booking {b['ref']}")).fetchone():
        db.execute("UPDATE documents SET source_document_id=NULL WHERE source_document_id=?", (c["document_id"],))
        db.execute("DELETE FROM documents WHERE id=?", (c["document_id"],))
    elif c["document_id"]:   # the booking comes off that quote; the quote stays
        db.execute("UPDATE bk2_conversions SET state='closed', updated_at=datetime('now','localtime') WHERE id=?", (c["id"],))
    reconcile(db)
    return conversion_json(db.execute("SELECT * FROM bk2_conversions WHERE id=?", (conv_id,)).fetchone())


def _pay_of(doc):
    if doc["status"] == "paid" or (doc["total"] and doc["amount_paid"] >= doc["total"]):
        return "paid"
    return "part_paid" if doc["amount_paid"] else "unpaid"


def reconcile(db):
    """What happened in POS or Invoices to each draft: finished (Billed, with its own number), paid, closed, voided."""
    for c in db.execute("SELECT * FROM bk2_conversions WHERE state IN ('draft','billed')").fetchall():
        state, ref, pay = c["state"], c["financial_ref"], c["payment"]
        if c["pos_order_id"]:
            o = db.execute("SELECT * FROM pos_orders WHERE id=?", (c["pos_order_id"],)).fetchone()
            if not o or o["status"] == "cancelled":
                state = "closed" if c["state"] == "draft" else c["state"]
            elif o["status"] == "paid" and o["sale_id"]:
                s = db.execute("SELECT s.voided, d.number FROM pos_sales s JOIN documents d ON d.id=s.document_id WHERE s.id=?", (o["sale_id"],)).fetchone()
                if s:
                    state, ref, pay = ("voided", s["number"], "refunded") if s["voided"] else ("billed", s["number"], "paid")
        else:
            q = db.execute("SELECT * FROM documents WHERE id=?", (c["document_id"],)).fetchone()
            inv = db.execute("SELECT * FROM documents WHERE id=?", (q["converted_to"],)).fetchone() if q and q["converted_to"] else None
            if q and not inv and q["status"] in ("open", "paid"):
                inv = q
            if inv:
                state, ref = ("voided", inv["number"]) if inv["status"] == "void" else ("billed", inv["number"])
                pay = None if inv["status"] == "void" else _pay_of(inv)
            elif not q or q["status"] == "void":
                state = "closed" if c["state"] == "draft" else c["state"]
        if (state, ref, pay) == (c["state"], c["financial_ref"], c["payment"]):
            continue
        db.execute("UPDATE bk2_conversions SET state=?, financial_ref=?, payment=?, updated_at=datetime('now','localtime') WHERE id=?",
                   (state, ref, pay, c["id"]))
        b = db.execute("SELECT * FROM bk2_bookings WHERE id=?", (c["booking_id"],)).fetchone()
        if state == "billed":
            db.execute("UPDATE bk2_bookings SET bill_state='billed', billed_ref=? WHERE id=?", (ref, b["id"]))
        elif state in ("voided",) or (state == "closed" and b["bill_state"] == "billed"):
            db.execute("UPDATE bk2_bookings SET bill_state=CASE WHEN status='done' OR late_fee THEN 'ready' ELSE 'none' END, billed_ref=NULL WHERE id=?", (b["id"],))


# ------------------------------------------------------------------ bookings on an invoice (Book a job, Invoices)
def link_document(db, bid, doc_id, description):
    """Put a booking on an invoice (or quote): the same link Convert to Sale makes, so the calendar shows it as billed
    by that invoice and the invoice shows its visits. One invoice can have several visits; a booking has one invoice."""
    b = _booking(db, bid)
    reconcile(db)
    have = db.execute("SELECT * FROM bk2_conversions WHERE booking_id=? AND state IN ('draft','billed')", (b["id"],)).fetchone()
    if have:
        if have["document_id"] == doc_id:
            return conversion_json(have)
        fail("already", f"This booking is already on {have['financial_ref'] or have['draft_ref']}.")
    d = db.execute("SELECT id, number FROM documents WHERE id=? AND side='sale'", (doc_id,)).fetchone()
    if not d:
        fail("not_found", "That invoice isn't in this company file.")
    cid = str(uuid.uuid4())
    db.execute("INSERT INTO bk2_conversions (id, booking_id, destination, description, draft_ref, document_id)"
               " VALUES (?,?,?,?,?,?)", (cid, b["id"], "invoices", _txt(description, 200) or "Job", d["number"], d["id"]))
    reconcile(db)
    return conversion_json(db.execute("SELECT * FROM bk2_conversions WHERE id=?", (cid,)).fetchone())


def document_of(db, bid):
    """The invoice (or draft quote) a booking is on, or None."""
    c = db.execute("SELECT c.document_id, c.state FROM bk2_conversions c WHERE c.booking_id=? AND c.state IN ('draft','billed')"
                   " AND c.document_id IS NOT NULL ORDER BY c.created_at DESC LIMIT 1", (bid,)).fetchone()
    if not c:
        return None
    d = db.execute("SELECT id, number, status, converted_to FROM documents WHERE id=?", (c["document_id"],)).fetchone()
    if d and d["converted_to"]:   # a quote made into an invoice: the invoice
        d = db.execute("SELECT id, number, status, converted_to FROM documents WHERE id=?", (d["converted_to"],)).fetchone() or d
    return d


def visits_of_document(db, doc_id):
    """Every booking on an invoice (and on the quote it came from), soonest first, with who's doing it."""
    ids = [doc_id] + [r["id"] for r in db.execute("SELECT id FROM documents WHERE converted_to=?", (doc_id,))]
    q = ",".join("?" * len(ids))
    rows = db.execute(f"SELECT b.*, s.name sname FROM bk2_bookings b JOIN bk2_conversions c ON c.booking_id=b.id"
                      f" LEFT JOIN bk2_services s ON s.id=b.service_id WHERE c.document_id IN ({q})"
                      f" AND c.state IN ('draft','billed') ORDER BY b.starts", ids).fetchall()
    return [dict(r, who=who_of(db, r["id"])) for r in rows]


def who_of(db, bid):
    names = [r["name"] for r in db.execute("SELECT r.name FROM bk2_allocations a JOIN bk2_resources r ON r.id=a.resource_id"
                                           " WHERE a.booking_id=? AND r.kind='staff' ORDER BY lower(r.name)", (bid,))]
    return ", ".join(names) or None
