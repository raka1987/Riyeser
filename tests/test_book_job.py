"""The Jobs tab and Book a job in Invoices (riyeser/views/book_job.py): a job is booked for a customer and a reference
(one of their invoices or quotes); one booking record shared with the Riyeser Bookings calendar (bk2_bookings), with
conflicts, retries and access handled."""
import uuid
from datetime import date, timedelta

from riyeser.db import get_db
from tests.test_pos_app import make

DAY = (date.today() + timedelta(days=3)).isoformat()


def _setup(app, staff=("Henry",)):
    with app.app_context():
        db = get_db()
        from riyeser import bk_local as K
        K.ensure_schema(db)
        cid = db.execute("INSERT INTO contacts (kind, name, address) VALUES ('customer','Pacific Resorts',"
                         "'Denarau Island')").lastrowid
        db.execute("INSERT INTO bk2_services (id, name, minutes, at_customer, price_cents) VALUES"
                   " ('callout','Plumbing callout',60,0,16500)")
        for n in staff:
            db.execute("INSERT INTO bk2_resources (id, name, kind) VALUES (?,?, 'staff')", (n.lower(), n))
        db.commit()
    return cid


def _invoice(c, cust, item):
    r = c.post("/sale/new", data={"contact_id": cust, "date": date.today().isoformat(), "status": "open",
                                  "line_item": item, "line_description": "Callout", "line_qty": "1", "line_price": "165",
                                  "line_discount": "", "line_account": "", "line_tax": "", "line_job": ""})
    assert r.status_code == 302
    return int(r.headers["Location"].rstrip("/").split("/")[-1])


def _book(c, cust, doc=None, at="10:00", who="henry", token=None, **more):
    body = dict(token=token or uuid.uuid4().hex, customer_id=cust, site="Denarau Island", service_id="callout",
                date=DAY, time=at, minutes="60", resource_id=who, notes="Check the leaking service line.", **more)
    if doc:
        body["doc_id"] = doc
    return c.post("/jobs/book", json=body)


def _count(app, sql, *a):
    with app.app_context():
        return get_db().execute(sql, a).fetchone()[0]


def test_jobs_tab_books_for_a_customer_and_reference(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    doc = _invoice(c, cust, item)
    side = c.get("/").get_data(as_text=True)
    assert 'href="/jobs/"' in side and ">Jobs<" in side
    inv = c.get(f"/document/{doc}").get_data(as_text=True)
    assert "bj-btn" not in inv and "Scheduled job" not in inv          # not on each invoice: the Jobs tab
    tab = c.get("/jobs/").get_data(as_text=True)
    assert "+ Book a job" in tab and "No jobs coming up" in tab
    panel = c.get("/jobs/new?panel=1").get_data(as_text=True)
    assert 'id="bj-form"' in panel and "Quote / reference" in panel and "No quote (invoice it after the job)" in panel
    assert 'value="none"' in panel and "Unassigned" in panel and "<html" not in panel   # just the panel
    pick = c.get(f"/jobs/customer?customer={cust}").json
    assert pick["sites"] == ["Denarau Island"] and pick["refs"][0]["id"] == doc and "unpaid" in pick["refs"][0]["text"]
    r = _book(c, cust, doc)
    assert r.status_code == 200 and r.json["ok"], r.json
    assert "Job booked: Plumbing callout for Pacific Resorts" in r.json["message"] and "with Henry" in r.json["message"]
    tab = c.get("/jobs/").get_data(as_text=True)
    assert "Pacific Resorts" in tab and "INV" in tab and "Henry" in tab and "Scheduled<" in tab
    # the same record in the Riyeser Bookings calendar, shown as billed by that invoice
    with app.app_context():
        from riyeser import bk_local as K
        state = K.state(get_db(), 3)
    b = [x for x in state["bookings"] if x["id"] == r.json["id"]][0]
    assert b["staff"] == "henry" and b["where"] == "Denarau Island" and b["bill"] == "billed"
    assert b["billed_ref"].startswith("INV")
    view = c.get(r.json["url"]).get_data(as_text=True)
    assert "Invoice INV" in view and "Plumbing callout" in view and "Henry" in view


def test_a_reference_must_be_the_customers(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    doc = _invoice(c, cust, item)
    with app.app_context():
        other = get_db().execute("INSERT INTO contacts (kind, name) VALUES ('customer','Suva Cafe')").lastrowid
        get_db().commit()
    r = _book(c, other, doc)
    assert r.status_code == 400 and "another customer" in r.json["error"]["message"]
    assert _count(app, "SELECT COUNT(*) FROM bk2_bookings") == 0


def test_return_visit_and_cancel(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    doc = _invoice(c, cust, item)
    first = _book(c, cust, doc).json["id"]
    panel = c.get(f"/jobs/new?again={first}&panel=1").get_data(as_text=True)
    assert "Book a return visit" in panel and f'value="{doc}" selected' in panel   # the same reference
    second = _book(c, cust, doc, at="14:00").json["id"]
    assert "Every visit on INV" in c.get(f"/jobs/{first}").get_data(as_text=True)
    with app.app_context():
        v = get_db().execute("SELECT version FROM bk2_bookings WHERE id=?", (second,)).fetchone()[0]
    c.post(f"/jobs/{second}/cancel", data={"version": v, "reason": "Fixed on the first visit"})
    assert "Cancelled" in c.get(f"/jobs/{second}").get_data(as_text=True)
    assert second not in c.get("/jobs/").get_data(as_text=True)            # upcoming leaves out cancelled
    assert second in c.get("/jobs/?show=all").get_data(as_text=True)

def test_a_clash_keeps_the_details_and_offers_free_times(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    assert _book(c, cust).status_code == 200
    r = _book(c, cust, at="10:30")
    assert r.status_code == 409 and r.json["error"]["code"] == "conflict"
    assert "Henry isn't free then" in r.json["error"]["message"]
    assert r.json["free"] and all(":" in f["at"] for f in r.json["free"])
    assert _count(app, "SELECT COUNT(*) FROM bk2_bookings") == 1      # nothing half-saved
    assert _book(c, cust, at="10:30", who="none").status_code == 200   # unassigned: the office books it anyway


def test_sent_twice_makes_one_booking(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    doc = _invoice(c, cust, item)
    t = uuid.uuid4().hex
    a, b = _book(c, cust, doc, token=t), _book(c, cust, doc, token=t)
    assert a.json["id"] == b.json["id"] and b.json["again"] and b.json["message"].startswith("Already booked")
    assert _count(app, "SELECT COUNT(*) FROM bk2_bookings") == 1
    assert _count(app, "SELECT COUNT(*) FROM bk2_conversions") == 1


def test_unassigned_and_a_chosen_length_and_moving_keeps_it(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    r = c.post("/jobs/book", json=dict(token=uuid.uuid4().hex, customer_id=cust, service_id="callout", date=DAY,
                                       time="13:00", minutes="90", resource_id="none"))
    bid = r.json["id"]
    assert "(unassigned)" in r.json["message"]
    assert _count(app, "SELECT COUNT(*) FROM bk2_allocations WHERE booking_id=?", bid) == 0
    with app.app_context():
        b = get_db().execute("SELECT * FROM bk2_bookings WHERE id=?", (bid,)).fetchone()
    assert b["starts"] == f"{DAY} 13:00" and b["ends"] == f"{DAY} 14:30"
    page = c.get(f"/jobs/{bid}").get_data(as_text=True)
    assert "Unassigned" in page and "Reschedule or reassign" in page
    m = c.post(f"/jobs/{bid}/move", data={"version": b["version"], "date": DAY, "time": "15:00", "resource_id": "henry"},
               follow_redirects=True).get_data(as_text=True)
    assert "with Henry" in m
    with app.app_context():
        b = get_db().execute("SELECT * FROM bk2_bookings WHERE id=?", (bid,)).fetchone()
    assert b["starts"] == f"{DAY} 15:00" and b["ends"] == f"{DAY} 16:30"   # still 1½ hours


def test_booking_first_then_create_invoice(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    home = c.get("/").get_data(as_text=True)
    assert "Book a job" in home and 'href="/jobs/new" data-book-job' in home
    r = _book(c, cust)
    bid = r.json["id"]
    go = c.get(f"/jobs/{bid}/invoice")
    assert go.status_code == 302 and f"booking={bid}" in go.headers["Location"]
    form = c.get(go.headers["Location"]).get_data(as_text=True)
    assert "Final invoice for job" in form and "Site: Denarau Island" in form and "Plumbing callout" in form and "165.00" in form
    assert f'name="booking" value="{bid}"' in form
    income = _count(app, "SELECT id FROM accounts WHERE code='4-1000'")
    s = c.post("/sale/new", data={"booking": bid, "contact_id": cust, "date": date.today().isoformat(),
                                  "status": "open", "tax_inclusive": "1", "line_item": "", "line_description":
                                  "Plumbing callout", "line_qty": "1", "line_price": "165", "line_discount": "",
                                  "line_account": income, "line_tax": "", "line_job": ""}, follow_redirects=True)
    assert "is linked to booking BK-" in s.get_data(as_text=True)
    with app.app_context():
        from riyeser import bk_local as K
        d = K.document_of(get_db(), bid)
    assert d is not None
    assert c.get(f"/jobs/{bid}/invoice").headers["Location"].endswith(f"/document/{d['id']}")
    assert f"Invoice {d['number']}" in c.get(f"/jobs/{bid}").get_data(as_text=True)
    # Create invoice again makes nothing new
    again = c.get(f"/sale/new?booking={bid}")
    assert again.status_code == 302 and again.headers["Location"].endswith(f"/document/{d['id']}")


def test_access(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    bid = _book(c, cust).json["id"]
    c.post("/users/save", data={"username": "viewer", "password": "pw-staff1", "preset": "readonly"})
    v = app.test_client()
    v.post("/login", data={"username": "viewer", "password": "pw-staff1"})
    assert _book(v, cust, at="16:00").status_code == 403
    assert "Book a job" not in v.get("/").get_data(as_text=True)
    page = v.get(f"/jobs/{bid}").get_data(as_text=True)
    assert "Reschedule or reassign" not in page and "Create invoice" not in page
    assert v.get(f"/jobs/{bid}/invoice").status_code == 302   # back to the booking, with why


def test_pos_and_bookings_apps_have_no_book_a_job(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    assert "book_job.js" not in c.get("/today").get_data(as_text=True)


def _quote(c, cust, item, income):
    r = c.post("/sale/new", data={"contact_id": cust, "date": date.today().isoformat(), "status": "quote",
                                  "tax_inclusive": "1", "line_item": "", "line_description": "Replace hot water cylinder",
                                  "line_qty": "1", "line_price": "1450", "line_discount": "", "line_account": income,
                                  "line_tax": "", "line_job": ""})
    assert r.status_code == 302
    return int(r.headers["Location"].rstrip("/").split("/")[-1])


def test_quote_then_job_then_deposit_then_final_invoice(tmp_path, monkeypatch):
    """The owner's sequence: quote, a job booked for it, an optional deposit, completed, then the final invoice made
    from the quote's lines with the extras added."""
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    income = _count(app, "SELECT id FROM accounts WHERE code='4-1000'")
    q = _quote(c, cust, item, income)
    refs = c.get(f"/jobs/customer?customer={cust}").json["refs"]
    assert refs[0]["id"] == q and refs[0]["group"] == "Quotes"
    bid = _book(c, cust, q).json["id"]
    page = c.get(f"/jobs/{bid}").get_data(as_text=True)
    assert "bj-flow" in page and "Take a deposit" in page and "Mark completed" in page and "Quote Q" in page
    assert "memo=Deposit+for+job+BK-" in page
    with app.app_context():
        v = get_db().execute("SELECT version FROM bk2_bookings WHERE id=?", (bid,)).fetchone()[0]
    done = c.post(f"/jobs/{bid}/status", data={"status": "done"}, follow_redirects=True).get_data(as_text=True)
    assert "completed" in done and "Completed" in done
    go = c.get(f"/jobs/{bid}/invoice")
    assert f"booking={bid}" in go.headers["Location"]
    form = c.get(go.headers["Location"]).get_data(as_text=True)
    assert "from quote" in form and "Replace hot water cylinder" in form and "1450.00" in form
    s = c.post("/sale/new", data={"booking": bid, "contact_id": cust, "date": date.today().isoformat(), "status": "open",
                                  "tax_inclusive": "1",
                                  "line_item": ["", ""], "line_description": ["Replace hot water cylinder", "Overtime"],
                                  "line_qty": ["1", "1"], "line_price": ["1450", "120"], "line_discount": ["", ""],
                                  "line_account": [income, income], "line_tax": ["", ""], "line_job": ["", ""]},
               follow_redirects=True).get_data(as_text=True)
    assert "is linked to booking BK-" in s
    with app.app_context():
        db = get_db()
        quote = db.execute("SELECT * FROM documents WHERE id=?", (q,)).fetchone()
        inv = db.execute("SELECT * FROM documents WHERE id=?", (quote["converted_to"],)).fetchone()
        from riyeser import bk_local as K
        b = db.execute("SELECT * FROM bk2_bookings WHERE id=?", (bid,)).fetchone()
    assert inv["status"] == "open" and inv["total"] == 1570_00 and quote["total"] == 1450_00   # the quote stays as quoted
    assert b["bill_state"] == "billed" and b["billed_ref"] == inv["number"]
    assert f"Invoice {inv['number']}" in c.get(f"/jobs/{bid}").get_data(as_text=True)
    assert c.get(f"/jobs/{bid}/invoice").headers["Location"].endswith(f"/document/{inv['id']}")


def test_jobs_calendar_shows_bookings_by_technician(tmp_path, monkeypatch):
    """Jobs → Calendar: the same bookings as Riyeser Bookings, by week, for everyone, one technician, me, or the
    unassigned; overlapping jobs side by side; a free time books a job then."""
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app, staff=("Henry", "Mere"))
    with app.app_context():
        db = get_db()
        uid = db.execute("SELECT id FROM users WHERE username='admin'").fetchone()[0]
        db.execute("UPDATE bk2_resources SET user_id=? WHERE id='mere'", (uid,))
        db.execute("INSERT INTO bk2_exceptions (resource_id, kind, starts, ends, note) VALUES ('henry','leave',?,?,"
                   "'Dentist')", (f"{DAY} 15:00", f"{DAY} 17:00"))
        db.commit()
    a = _book(c, cust, at="10:00", who="henry").json["id"]
    b = _book(c, cust, at="10:30", who="mere").json["id"]
    u = _book(c, cust, at="10:15", who="none").json["id"]
    side = c.get("/").get_data(as_text=True)
    assert "Riyeser Bookings</span>" not in side and ">Jobs<" in side       # Jobs is the calendar now
    week = c.get(f"/jobs/calendar?week={DAY}").get_data(as_text=True)
    assert all(f"/jobs/{x}" in week for x in (a, b, u)) and "Henry" in week and "Mere" in week
    assert "calc(2 * 100% / 3)" in week          # three overlapping jobs share the width
    assert f"/jobs/new?date={DAY}&amp;time=09:00" in week and "data-book-job" in week
    henry = c.get(f"/jobs/calendar?week={DAY}&who=henry").get_data(as_text=True)
    assert f"/jobs/{a}" in henry and f"/jobs/{b}" not in henry and "Dentist" in henry
    assert f"who=henry" in henry                 # a free time books Henry
    mine = c.get(f"/jobs/calendar?week={DAY}&who=mine").get_data(as_text=True)
    assert f"/jobs/{b}" in mine and f"/jobs/{a}" not in mine and "My jobs" in mine
    none = c.get(f"/jobs/calendar?week={DAY}&who=none").get_data(as_text=True)
    assert f"/jobs/{u}" in none and f"/jobs/{a}" not in none
    panel = c.get(f"/jobs/new?panel=1&date={DAY}&time=13:30&who=henry").get_data(as_text=True)
    assert f'value="{DAY}"' in panel and 'value="13:30"' in panel and 'value="henry" selected' in panel
    # booked in Riyeser Bookings' own screens: here straight away
    with app.app_context():
        from riyeser import bk_local as K
        db = get_db()
        K.book(db, dict(service_id="callout", start_at=f"{DAY} 16:00", customer=dict(id=cust), resource_id="mere"), 3)
        db.commit()
    assert c.get(f"/jobs/calendar?week={DAY}&who=mere").get_data(as_text=True).count('class="cal-job') == 2
