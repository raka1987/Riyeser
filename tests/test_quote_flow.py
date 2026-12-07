"""Quotes in Riyeser Invoices (riyeser/quote_flow.py; owner, 8 Dec 2026): a quote has what the job is, the site,
the scope and the deposit (the business's standard from Quote settings); no Customer PO until the customer says yes;
one question ("Is the customer happy with it?") then the invoice; invoiced quotes leave Quotes; both screens show
their numbers and charts."""
from datetime import date

from riyeser import quote_flow as QF
from riyeser.db import get_db
from tests.test_book_job import _setup, _count
from tests.test_pos_app import make

TODAY = date.today().isoformat()


def _acct(app):
    with app.app_context():
        from riyeser.db import linked
        return linked(get_db(), "default_income")


def _quote(c, app, cust, item, **more):
    data = {"contact_id": cust, "date": TODAY, "status": "quote", "line_item": item, "line_description": "Hot water unit",
            "line_qty": "1", "line_price": "1000", "line_discount": "", "line_account": _acct(app), "line_tax": "",
            "line_job": "", "job_title": "Replace hot water system", "site": "Block C, Denarau",
            "scope": "Remove the old unit and fit the new one.", "deposit_pct": "25"}
    data.update(more)
    r = c.post("/sale/new", data=data)
    assert r.status_code == 302, r.get_data(as_text=True)
    return int(r.headers["Location"].rstrip("/").split("/")[-1])


def test_settings_new_quote_ways_and_the_form(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    _setup(app)
    r = c.post("/invoices/quotes/settings", data={"deposit_pct": "25", "valid_days": "14", "callout_price": "120",
                                                   "callout_text": "Call-out fee, first hour", "quote_terms": "Prices include VAT."})
    assert r.status_code == 302
    with app.app_context():
        s = QF.settings(get_db())
    assert s["deposit_pct"] == 25 and s["valid_days"] == 14 and s["callout_price"] == 12000
    page = c.get("/invoices/quotes/new").get_data(as_text=True)
    assert "Quote it now" in page and "Site visit first" in page and "Call-out fee, then parts" in page
    form = c.get("/sale/new?status=quote&callout=1").get_data(as_text=True)
    assert "Call-out fee, first hour" in form and 'value="120.00"' in form
    assert "What's the job?" in form and "Scope of work" in form and "Prices include VAT." in form
    assert 'id="ref-box" hidden' in form                    # no Customer PO on a quote
    assert '<option value="25" selected>25%</option>' in form   # the standard deposit
    assert "Order</option>" not in form                     # no orders in Invoices


def test_approve_with_po_makes_the_invoice_and_it_leaves_quotes(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    q = _quote(c, app, cust, item)
    with app.app_context():
        d = QF.details(get_db(), q)
    assert d["title"] == "Replace hot water system" and d["deposit_pct"] == 25
    page = c.get("/invoices/quotes").get_data(as_text=True)
    assert "Replace hot water system" in page and ">View</a>" in page and "Customer said yes" not in page
    assert "Where every quote is" in page
    view = c.get(f"/document/{q}").get_data(as_text=True)
    assert "Is the customer happy with it?" in view and "Convert to invoice" in view
    assert "Approve and" not in view                         # one button: Convert to invoice
    r = c.post(f"/invoices/quotes/{q}/approve", data={"source": "email", "po": "PR-PO-88217",
                                                       "accepted_name": "Leba", "next": "invoice"})
    assert r.status_code == 302
    inv = _count(app, "SELECT converted_to FROM documents WHERE id=?", q)
    assert inv and _count(app, "SELECT reference FROM documents WHERE id=?", inv) == "PR-PO-88217"
    with app.app_context():
        assert QF.details(get_db(), inv)["title"] == "Replace hot water system"   # the job goes on the invoice
    page = c.get("/invoices/quotes?tab=approved").get_data(as_text=True)
    assert "Replace hot water system" not in page          # invoiced: not under Quotes any more
    inv_page = c.get(f"/document/{inv}").get_data(as_text=True)
    assert "Charge the 25% deposit" in inv_page and f"alloc_{inv}=" in inv_page   # deposits once invoicing starts
    lst = c.get("/invoices/list").get_data(as_text=True)
    assert "Owed to you" in lst and "How late is the" in lst and "PR-PO-88217" in lst
    assert "Orders" not in lst and ">Quotes ·" not in lst


def test_deposit_changes_and_decline(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    q = _quote(c, app, cust, item)
    q2 = _quote(c, app, cust, item)
    r = c.post(f"/invoices/quotes/{q2}/changes", data={"note": "Use a 250 L unit"})
    assert f"/sale/{q2}/edit" in r.headers["Location"]
    assert "Use a 250 L unit" in c.get(f"/document/{q2}").get_data(as_text=True)
    c.post(f"/invoices/quotes/{q2}/decline", data={"note": "Too dear"})
    assert _count(app, "SELECT quote_status FROM documents WHERE id=?", q2) == "declined"
    assert "Too dear" not in c.get("/invoices/quotes").get_data(as_text=True)


def test_register_redirects_in_invoices_but_not_in_accounting(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    assert "/invoices/quotes" in c.get("/sale/list?status=quote").headers["Location"]
    assert "/invoices/list?tab=paid" in c.get("/sale/list?status=paid").headers["Location"]
    (tmp_path / "b").mkdir()
    app2, c2, _i = make(tmp_path / "b", monkeypatch, "basics")
    assert c2.get("/sale/list?status=quote").status_code == 200


def test_shipping_or_freight_can_be_added(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    with app.app_context():
        db = get_db()
        db.execute("UPDATE accounts SET active=0 WHERE code='4-3000'")   # a chart with no freight account
        db.commit()
    form = c.get("/sale/new").get_data(as_text=True)
    assert "+ Add shipping / freight" in form and 'id="freight-row" hidden' in form
    assert _count(app, "SELECT COUNT(*) FROM accounts WHERE active=1 AND type='income' AND name LIKE '%Freight%'") == 1
    q = _quote(c, app, cust, item, freight="45")
    assert _count(app, "SELECT COUNT(*) FROM document_lines WHERE document_id=? AND description='Freight'", q) == 1
    assert 'id="freight-row">' in c.get(f"/sale/{q}/edit").get_data(as_text=True)


def test_edit_an_unpaid_invoice_keeps_its_number(tmp_path, monkeypatch):
    from tests.test_book_job import _invoice
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    inv = _invoice(c, cust, item)
    num = _count(app, "SELECT number FROM documents WHERE id=?", inv)
    page = c.get(f"/document/{inv}").get_data(as_text=True)
    assert f"replace={inv}" in page
    form = c.get(f"/sale/new?clone={inv}&replace={inv}").get_data(as_text=True)
    assert "the new version keeps the number" in form and f'name="replace" value="{inv}"' in form
    r = c.post("/sale/new", data={"contact_id": cust, "date": TODAY, "status": "open", "replace": inv,
                                  "line_item": item, "line_description": "Callout, changed", "line_qty": "2",
                                  "line_price": "165", "line_discount": "", "line_account": _acct(app), "line_tax": "",
                                  "line_job": ""})
    new = int(r.headers["Location"].rstrip("/").split("/")[-1])
    assert new != inv and _count(app, "SELECT number FROM documents WHERE id=?", new) == num
    assert _count(app, "SELECT status FROM documents WHERE id=?", inv) == "void"
    assert _count(app, "SELECT number FROM documents WHERE id=?", inv) == f"{num} (replaced)"


def test_a_completed_job_can_be_reopened_and_changed(tmp_path, monkeypatch):
    from tests.test_book_job import _book
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    bid = _book(c, cust).json["id"]
    c.post(f"/jobs/{bid}/status", data={"status": "done"})
    page = c.get(f"/jobs/{bid}").get_data(as_text=True)
    assert "Reopen job" in page and "Job details" in page
    c.post(f"/jobs/{bid}/details", data={"service_id": "callout", "site": "Block D", "notes": "Bring the long ladder"})
    assert _count(app, "SELECT notes FROM bk2_bookings WHERE id=?", bid) == "Bring the long ladder"
    c.post(f"/jobs/{bid}/status", data={"status": "reopen"})
    assert _count(app, "SELECT status FROM bk2_bookings WHERE id=?", bid) == "confirmed"
    assert "Reschedule or reassign" in c.get(f"/jobs/{bid}").get_data(as_text=True)
