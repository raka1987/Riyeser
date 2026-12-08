"""Setup → Templates (riyeser/setup_templates.py, views/doc_templates.py): invoice and quote layouts, job templates
and email wording."""
import uuid
from datetime import date

from riyeser import setup_templates as ST
from riyeser.db import get_db
from tests.test_book_job import _book, _count, _invoice, _setup
from tests.test_pos_app import make


def test_columns_fill_the_page_whatever_is_chosen():
    plain = [dict(discount_pct=0)]
    disc = [dict(discount_pct=10)]
    for lay in (ST.DEFAULT_LAYOUT, dict(ST.DEFAULT_LAYOUT, show_sku=True, discount="always"),
                dict(ST.DEFAULT_LAYOUT, line_tax=False, discount="never")):
        for lines in (plain, disc):
            cols = ST.columns(lay, lines, "GST")
            assert sum(w for _, _, w, _ in cols) == 178 and cols[-1][0] == "amount"
    keys = lambda lay, lines: [k for k, *_ in ST.columns(lay, lines, "GST")]   # noqa: E731
    assert keys(ST.DEFAULT_LAYOUT, plain) == ["description", "qty", "price", "tax", "amount"]
    assert keys(ST.DEFAULT_LAYOUT, disc) == ["description", "qty", "price", "disc", "tax", "amount"]
    assert keys(dict(ST.DEFAULT_LAYOUT, show_sku=True, line_tax=False), plain)[0] == "sku"


def test_job_template_fills_notes_and_the_invoice(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    r = c.post("/setup/templates/job", data={
        "name": "Hot water install", "minutes": "180", "price": "900", "description": "Supply and fit cylinder",
        "job_notes": "- Isolate water at the mains\n- Photos before and after", "at_customer": "1",
        "line_item": ["", ""], "line_description": ["Labour", "Call-out fee"], "line_qty": ["3", "1"],
        "line_price": ["95", "60"]}, follow_redirects=True)
    assert "Hot water install saved" in r.get_data(as_text=True)
    with app.app_context():
        sid = get_db().execute("SELECT id FROM bk2_services WHERE name='Hot water install'").fetchone()["id"]
        assert [(l["description"], l["qty"], l["unit_price"]) for l in ST.job_lines(get_db(), sid)] == \
            [("Labour", 3.0, 9500), ("Call-out fee", 1.0, 6000)]
    panel = c.get("/jobs/new?panel=1").get_data(as_text=True)
    assert 'data-notes="- Isolate water at the mains' in panel
    jobs = c.get("/setup/templates/?tab=jobs").get_data(as_text=True)
    assert "Hot water install" in jobs and "2 standard lines" in jobs
    again = c.post("/setup/templates/job", data={"name": "hot water INSTALL", "minutes": "60", "price": "1"},
                   follow_redirects=True).get_data(as_text=True)
    assert "already a job type called" in again
    # a job with no quote: Create invoice starts with the template's lines
    b = c.post("/jobs/book", json=dict(token=uuid.uuid4().hex, customer_id=cust, service_id=sid,
                                       date=date.today().isoformat(), time="08:00", resource_id="none")).json
    form = c.get(c.get(f"/jobs/{b['id']}/invoice").headers["Location"]).get_data(as_text=True)
    assert 'value="Labour"' in form and 'value="Call-out fee"' in form and "95.00" in form


def test_email_wording_saves_resets_and_fills(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    with app.app_context():
        subject, body, changed = ST.email(get_db(), "send_invoice")
    assert not changed
    # Riyeser's wording is the same as before templates
    assert ST.fill(body, dict(customer="Jo", title="Tax Invoice", number="INV-1", amount="$10.00",
                              due_date="2026-12-20", company="Coral Coast")) == \
        "Hello Jo,\n\nPlease find attached Tax Invoice INV-1 for $10.00, due 2026-12-20.\n\nThank you,\nCoral Coast"
    assert ST.fill(body, dict(customer="Jo", title="Tax Invoice", number="INV-1", amount="$10.00", due_date="",
                              company="C")) == "Hello Jo,\n\nPlease find attached Tax Invoice INV-1.\n\nThank you,\nC"
    c.post("/setup/templates/email", data={"key": "send_invoice", "subject": "Your invoice {number}",
                                           "body": "Kia ora {customer}, here's {number}."})
    with app.app_context():
        subject, body, changed = ST.email(get_db(), "send_invoice")
    assert changed and subject == "Your invoice {number}"
    assert "Your wording" in c.get("/setup/templates/?tab=emails").get_data(as_text=True)
    c.post("/setup/templates/email", data={"key": "send_invoice", "reset": "1"})
    with app.app_context():
        assert not ST.email(get_db(), "send_invoice")[2]
    assert c.post("/setup/templates/email", data={"key": "nope", "subject": "x", "body": "y"}).status_code == 404


def test_templates_page_tabs_and_setup_link(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    side = c.get("/").get_data(as_text=True)
    assert 'href="/setup/templates/"' in side
    for tab, words in (("business", ("Business details", "Logo", "Save business details")),
                       ("layouts", ("PDF templates", "Standard", "Default", "+ New template", "Credit notes")),
                       ("jobs", ("+ New job type", "Standard lines")),
                       ("emails", ("Sending an invoice", "Job confirmation", "{customer}"))):
        page = c.get(f"/setup/templates/?tab={tab}").get_data(as_text=True)
        assert all(w in page for w in words), (tab, [w for w in words if w not in page])
    # saving business details from the tab comes back to it
    r = c.post("/setup/branding/", data={"name": "Coral Coast Plumbing", "abn": "12 345 678",
                                         "next": "/setup/templates/?tab=business"})
    assert r.headers["Location"].endswith("/setup/templates/?tab=business")


def test_pdf_templates_like_zoho(tmp_path, monkeypatch):
    """Each kind of document has templates and a default; + New starts from a style in the gallery; edit, set as
    default, clone (to another kind too) and delete; a customer can have their own."""
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    doc = _invoice(c, cust, item)
    page = c.get("/setup/templates/?tab=layouts&kind=quote&new=1").get_data(as_text=True)
    assert "Choose a style for the new template" in page and "Spreadsheet" in page and "Use this" in page
    r = c.post("/setup/templates/pdf/new", data={"kind": "invoice", "style": "spreadsheet"})
    tid = int(r.headers["Location"].rstrip("/").split("/")[-1])
    ed = c.get(f"/setup/templates/pdf/{tid}").get_data(as_text=True)
    for w in ("General", "Header &amp; business", "Document details", "Table", "Totals", "Other details",
              "Terms &amp; conditions", 'id="tpl-paper"'):
        assert w in ed, w
    c.post(f"/setup/templates/pdf/{tid}", data={"name": "Trade", "style": "spreadsheet", "paper": "A5",
                                                "font_size": "11", "accent": "#AA3300", "title": "Trade Invoice",
                                                "label_balance": "Amount due", "col_amount": "Total", "show_logo": "1",
                                                "show_sku": "1", "discount": "never", "terms": "Pay in 14 days",
                                                "how_to_pay": "1", "show_notes": "1"})
    with app.app_context():
        t = ST.get(get_db(), tid)
    s = t["s"]
    assert t["name"] == "Trade" and s["paper"] == "A5" and s["font_size"] == 11 and s["accent"] == "#aa3300"
    assert s["show_sku"] and not s["line_tax"] and not s["show_name"] and s["terms"] == "Pay in 14 days"
    # not the default yet: the invoice still prints with Standard
    assert "Trade Invoice" not in c.get(f"/document/{doc}?print=1").get_data(as_text=True)
    c.post(f"/setup/templates/pdf/{tid}/action", data={"do": "default"})
    assert "Trade Invoice" in c.get(f"/document/{doc}?print=1").get_data(as_text=True)
    with app.app_context():
        db = get_db()
        assert [x["name"] for x in ST.templates(db, "invoice") if x["is_default"]] == ["Trade"]
        std = [x["id"] for x in ST.templates(db, "invoice") if x["name"] == "Standard"][0]
    # a customer with their own template
    c.post(f"/cards/customer/{cust}/edit", data={"name": "Pacific Resorts", "active": "1",
                                                 "invoice_template_id": std})
    assert "Trade Invoice" not in c.get(f"/document/{doc}?print=1").get_data(as_text=True)
    form = c.get(f"/cards/customer/{cust}/edit").get_data(as_text=True)
    assert "Their own PDF templates" in form and f'value="{std}" selected' in form
    gone = c.post(f"/setup/templates/pdf/{std}/action", data={"do": "delete"}, follow_redirects=True)
    assert "uses this template" in gone.get_data(as_text=True)                   # in use: kept
    assert "default" in c.post(f"/setup/templates/pdf/{tid}/action", data={"do": "delete"},
                               follow_redirects=True).get_data(as_text=True)     # the default: kept
    cl = c.post(f"/setup/templates/pdf/{tid}/action", data={"do": "clone", "to": "quote"})
    with app.app_context():
        q = [x for x in ST.templates(get_db(), "quote") if x["name"] == "Trade"]
    assert q and q[0]["s"]["terms"] == "Pay in 14 days" and cl.headers["Location"].endswith(f"/pdf/{q[0]['id']}")
    c.post(f"/setup/templates/pdf/{q[0]['id']}/action", data={"do": "delete"})
    with app.app_context():
        assert not [x for x in ST.templates(get_db(), "quote") if x["name"] == "Trade"]


def test_a_damaged_template_prints_with_riyesers_layout(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    with app.app_context():
        db = get_db()
        ST.templates(db)
        db.execute("UPDATE pdf_templates SET settings=? WHERE kind='invoice'",
                   ('{"style": "neon", "paper": "A2", "font_size": "huge", "accent": "red", "discount": "x"}',))
        s = ST.templates(db, "invoice")[0]["s"]
    assert s["style"] == "standard" and s["paper"] == "A4" and s["font_size"] == 9.5 and s["accent"] == ""
    assert s["discount"] == "auto"


def test_first_version_layout_carries_over(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    import json
    with app.app_context():
        db = get_db()
        ST.ensure(db)
        db.execute("INSERT INTO doc_templates (key, value) VALUES ('layout', ?)",
                   (json.dumps(dict(style="classic", show_sku=True, quote_title="Estimate")),))
        tq = ST.templates(db, "quote")[0]["s"]
    assert tq["title"] == "Estimate" and tq["show_sku"] and tq["style"] == "standard"


def test_only_setup_access_changes_templates(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    with app.app_context():
        tid = ST.templates(get_db(), "invoice")[0]["id"]
        get_db().commit()
    c.post("/users/save", data={"username": "viewer", "password": "pw-staff1", "preset": "readonly"})
    v = app.test_client()
    v.post("/login", data={"username": "viewer", "password": "pw-staff1"})
    page = v.get(f"/setup/templates/pdf/{tid}").get_data(as_text=True)
    assert "Ask the owner to change templates" in page and "Save template" not in page
    assert v.post(f"/setup/templates/pdf/{tid}", data={"name": "X", "style": "modern"}).status_code in (302, 403)
    assert v.post("/setup/templates/pdf/new", data={"kind": "invoice", "style": "modern"}).status_code in (302, 403)
    with app.app_context():
        assert [t["name"] for t in ST.templates(get_db(), "invoice")] == ["Standard"]


def test_job_types_are_in_setup_and_the_booking_form(tmp_path, monkeypatch):
    from tests.test_pos_app import make
    app, c, _item = make(tmp_path, monkeypatch, "invoices")
    nav = c.get("/").get_data(as_text=True)
    assert "tab=jobs" in nav and ">Job types</a>" in nav
    panel = c.get("/jobs/new?panel=1").get_data(as_text=True)
    assert "+ add a job type" in panel
    r = c.post(app.test_request_context().app.url_map.bind("x").build("doc_templates.save_job"), data={"name": "Hot water service", "minutes": "90", "price": "180"},
               follow_redirects=True)
    assert "Hot water service" in r.get_data(as_text=True)
    assert "Hot water service" in c.get("/jobs/new?panel=1").get_data(as_text=True)
