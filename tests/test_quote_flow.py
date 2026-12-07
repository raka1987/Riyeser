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
    assert "Replace hot water system" in page and "Customer said yes" in page and "Where every quote is" in page
    view = c.get(f"/document/{q}").get_data(as_text=True)
    assert "Is the customer happy with it?" in view and "take the 25% deposit" in view
    r = c.post(f"/invoices/quotes/{q}/approve", data={"source": "email", "po": "PR-PO-88217",
                                                       "accepted_name": "Leba", "next": "invoice"})
    assert r.status_code == 302
    inv = _count(app, "SELECT converted_to FROM documents WHERE id=?", q)
    assert inv and _count(app, "SELECT reference FROM documents WHERE id=?", inv) == "PR-PO-88217"
    with app.app_context():
        assert QF.details(get_db(), inv)["title"] == "Replace hot water system"   # the job goes on the invoice
    page = c.get("/invoices/quotes?tab=approved").get_data(as_text=True)
    assert "Replace hot water system" not in page          # invoiced: not under Quotes any more
    lst = c.get("/invoices/list").get_data(as_text=True)
    assert "Owed to you" in lst and "How late is the" in lst and "PR-PO-88217" in lst
    assert "Orders" not in lst and ">Quotes ·" not in lst


def test_deposit_changes_and_decline(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    q = _quote(c, app, cust, item)
    r = c.post(f"/invoices/quotes/{q}/approve", data={"source": "phone", "next": "deposit"})
    assert "/sale/pay" in r.headers["Location"] and "amount=" in r.headers["Location"]
    assert _count(app, "SELECT quote_status FROM documents WHERE id=?", q) == "accepted"
    assert "Make the invoice" in c.get("/invoices/quotes?tab=approved").get_data(as_text=True)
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
