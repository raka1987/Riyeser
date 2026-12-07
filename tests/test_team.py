"""Setup → Team (riyeser/views/book_job.py): the staff record. Working hours and time off are Riyeser Bookings' own
(bk2_hours, bk2_exceptions), so the calendar and Book a job check them; the jobs a person can do limit who can be
booked; licences warn on Home; a site visit to quote leads to the quote."""
import uuid
from datetime import date, timedelta

from riyeser.db import get_db
from tests.test_book_job import DAY, _book, _count, _setup
from tests.test_pos_app import make


def _add(c, name="Mere Vula", **more):
    data = {"name": name, "role": "Plumber", "phone": "022 111 222", "email": "mere@example.com", "colour": "#0f9d8a",
            "charge_rate": "95", "cost_rate": "38", "vehicle": "Van FJ 204", "area": "Nadi depot",
            "emergency": "Losana, 027 111 2233", "started": "March 2021", "notes": "Has the drain camera",
            "on_1": "1", "start_1": "07:00", "end_1": "16:00", "on_2": "1", "start_2": "07:00", "end_2": "16:00",
            "on_3": "1", "start_3": "07:00", "end_3": "16:00", "on_4": "1", "start_4": "07:00", "end_4": "16:00",
            "on_5": "1", "start_5": "07:00", "end_5": "15:00"}
    data.update(more)
    r = c.post("/jobs/team/new", data=data)
    assert r.status_code == 302, r.get_data(as_text=True)[:400]
    return r.headers["Location"].rstrip("/").split("/")[-1]


def test_team_is_in_setup_and_a_record_shows_everything(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    _setup(app, staff=())
    assert 'href="/jobs/team"' in c.get("/").get_data(as_text=True)
    assert "Add your first technician" in c.get("/jobs/team", follow_redirects=True).get_data(as_text=True)
    rid = _add(c, skill=["callout"])
    assert c.get("/jobs/team").headers["Location"].endswith(f"/jobs/team/{rid}")
    page = c.get(f"/jobs/team/{rid}").get_data(as_text=True)
    for w in ("Mere Vula", "Plumber", "022 111 222", "mere@example.com", "Working hours", "7:00 am – 4:00 pm",
              "Not working", "Time off &amp; booked out", "Jobs Mere can do", "Plumbing callout",
              "Licences &amp; certificates", "$95.00 an hour", "$38.00 an hour", "Van FJ 204", "Losana",
              "Has the drain camera", "JOBS THIS WEEK", "of 44 h", "Coming up", "Book Mere"):
        assert w in page, w
    with app.app_context():
        assert get_db().execute("SELECT COUNT(*) FROM bk2_hours WHERE resource_id=?", (rid,)).fetchone()[0] == 5


def test_hours_time_off_and_jobs_they_can_do_limit_bookings(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app, staff=())
    rid = _add(c, skill=["callout"])
    day = date.fromisoformat(DAY)
    while day.weekday() > 3:          # a Monday to Thursday, when she works 7 to 4
        day += timedelta(days=1)
    d = day.isoformat()
    body = lambda at, **k: dict(token=uuid.uuid4().hex, customer_id=cust, service_id="callout", date=d, time=at,  # noqa: E731
                                minutes="60", resource_id=rid, **k)
    assert c.post("/jobs/book", json=body("17:00")).status_code == 409          # after her hours
    assert c.post("/jobs/book", json=body("09:00")).status_code == 200
    # booked out: nobody can be booked over it
    c.post(f"/jobs/team/{rid}/do", data={"do": "leave_add", "kind": "Booked out", "note": "Van service",
                                         "from_date": d, "from_time": "13:00", "to_time": "15:00"})
    assert c.post("/jobs/book", json=body("13:30")).status_code == 409
    page = c.get(f"/jobs/team/{rid}").get_data(as_text=True)
    assert "Booked out" in page and "Van service" in page and "1:00 pm – 3:00 pm" in page
    # a job she isn't set up for
    with app.app_context():
        db = get_db()
        db.execute("INSERT INTO bk2_services (id, name, minutes) VALUES ('gas','Gas fitting',60)")
        db.commit()
    r = c.post("/jobs/book", json=dict(body("10:30"), service_id="gas"))
    assert r.status_code == 400 and "isn't set up to do Gas fitting" in r.json["error"]["message"]
    # the panel shows her day
    free = c.get(f"/jobs/free?who={rid}&date={d}&service=callout").json
    assert free["hours"] == "7:00 am – 4:00 pm" and any("Van service" in a["text"] for a in free["away"])
    assert free["free"] and "09:00" not in [f["at"] for f in free["free"]]
    assert c.get(f"/jobs/free?who={rid}&date={(day + timedelta(days=(6 - day.weekday()))).isoformat()}"
                 "&service=callout").json["hours"] == "Not working"


def test_licences_warn_on_home(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    _setup(app, staff=())
    rid = _add(c)
    soon = (date.today() + timedelta(days=21)).isoformat()
    c.post(f"/jobs/team/{rid}/do", data={"do": "licence_add", "name": "Gas fitting licence", "number": "GF-1187",
                                         "expires": soon})
    c.post(f"/jobs/team/{rid}/do", data={"do": "licence_add", "name": "Plumbing licence", "expires": "2030-06-30"})
    page = c.get(f"/jobs/team/{rid}").get_data(as_text=True)
    assert "Due soon" in page and "runs out in 21 days" in page and "Current" in page
    home = c.get("/").get_data(as_text=True)
    assert "Licences running out" in home and "Gas fitting licence" in home and "Plumbing licence" not in home


def test_a_site_visit_leads_to_the_quote(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    c.get("/jobs/new?panel=1")   # sets up the "Site visit to quote" job template
    with app.app_context():
        sid = get_db().execute("SELECT id FROM bk2_services WHERE name='Site visit to quote'").fetchone()["id"]
    b = c.post("/jobs/book", json=dict(token=uuid.uuid4().hex, customer_id=cust, service_id=sid, date=DAY,
                                       time="09:00", resource_id="henry", site="Denarau Island")).json
    page = c.get(f"/jobs/{b['id']}").get_data(as_text=True)
    assert "Make the quote" in page and "Create invoice" not in page
    form = c.get(f"/sale/new?status=quote&booking={b['id']}").get_data(as_text=True)
    assert "Quote from site visit" in form and "Site: Denarau Island" in form
    income = _count(app, "SELECT id FROM accounts WHERE code='4-1000'")
    c.post("/sale/new", data={"booking": b["id"], "contact_id": cust, "date": date.today().isoformat(),
                              "status": "quote", "tax_inclusive": "1", "line_item": "", "line_description":
                              "Replace cylinder", "line_qty": "1", "line_price": "1450", "line_discount": "",
                              "line_account": income, "line_tax": "", "line_job": ""})
    with app.app_context():
        from riyeser import bk_local as K
        d = K.document_of(get_db(), b["id"])
    assert d and d["status"] == "quote"
    assert f"Quote {d['number']}" in c.get(f"/jobs/{b['id']}").get_data(as_text=True)


def test_only_full_access_changes_the_team(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    _setup(app, staff=())
    rid = _add(c)
    c.post("/users/save", data={"username": "sales1", "password": "pw-staff1", "preset": "sales"})
    v = app.test_client()
    v.post("/login", data={"username": "sales1", "password": "pw-staff1"})
    page = v.get(f"/jobs/team/{rid}").get_data(as_text=True)
    assert "Mere Vula" in page and "+ Add technician" not in page and ">Edit<" not in page
    assert v.get(f"/jobs/team/{rid}/edit").status_code == 302
    v.post(f"/jobs/team/{rid}/do", data={"do": "licence_add", "name": "X"})
    assert _count(app, "SELECT COUNT(*) FROM staff_licences") == 0
