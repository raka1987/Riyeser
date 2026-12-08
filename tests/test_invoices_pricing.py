"""Riyeser Invoices is in the Pro Tools plan (pricing v4, 1 Dec 2026; owner, 8 Dec 2026): free for 90 days, then new
invoices need the licence. Quotes, customers, payments and every record keep working."""
from riyeser.db import get_db
from tests.test_book_job import _setup, _count
from tests.test_pos_app import make, _trial


def _invoice(c, cust, item):
    return c.post("/sale/new", data={"contact_id": cust, "date": "2026-12-08", "status": "open", "line_item": item,
                                     "line_description": "Callout", "line_qty": "1", "line_price": "165",
                                     "line_discount": "", "line_account": "", "line_tax": "", "line_job": ""},
                  follow_redirects=True).get_data(as_text=True)


def test_invoices_trial_then_pro_tools(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    _trial(tmp_path, 30)
    page = c.get("/").get_data(as_text=True)
    assert "Free trial · 60 days left" in page and "Free forever" not in page
    _invoice(c, cust, item)
    assert _count(app, "SELECT COUNT(*) FROM documents WHERE side='sale' AND status='open'") == 1
    _trial(tmp_path, 95)
    assert "Free trial ended" in c.get("/").get_data(as_text=True)
    page = _invoice(c, cust, item)
    assert "trial has ended" in page and "Pro Tools" in page
    assert _count(app, "SELECT COUNT(*) FROM documents WHERE side='sale' AND status='open'") == 1   # kept as a quote
    _trial(tmp_path, 95, licensed=True)
    assert "Free trial" not in c.get("/").get_data(as_text=True)
    _invoice(c, cust, item)
    assert _count(app, "SELECT COUNT(*) FROM documents WHERE side='sale' AND status='open'") == 2
