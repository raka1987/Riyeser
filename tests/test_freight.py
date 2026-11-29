"""Freight (the owner): its own box at the foot of quotes and invoices, typed each time, not a product. It is a line on
Freight Collected, so it adds to the total with its tax, reports apart from sales, and carries from a quote to its
invoice."""
import re

from tests.test_riyeser import app, client, ids  # noqa: F401  (fixtures)
from riyeser.db import get_db


def _cust(client):
    r = client.post("/cards/customer/new", data={"name": "Demo Customer", "terms_days": "14", "active": "1"})
    return int(re.search(r"/cards/view/(\d+)", r.location).group(1))


def _doc(client, acc, tc, cid, status, freight="25.00"):
    r = client.post("/sale/new", data={
        "contact_id": cid, "date": "2026-09-01", "status": status, "freight": freight,
        "line_item": [""], "line_description": ["Repair"], "line_qty": ["1"], "line_price": ["100"],
        "line_discount": [""], "line_account": [acc["4-2000"]], "line_tax": [tc["GST"]], "line_job": [""]})
    assert r.status_code == 302, r.get_data(as_text=True)[:400]
    return int(r.location.rsplit("/", 1)[1])


def test_freight_is_added_to_the_invoice_on_freight_collected(client, app):
    with app.app_context():
        acc, tc = ids(get_db())
    assert 'name="freight"' in client.get("/sale/new").get_data(as_text=True)
    did = _doc(client, acc, tc, _cust(client), "open")
    with app.app_context():
        db = get_db()
        d = db.execute("SELECT subtotal, tax_total, total FROM documents WHERE id=?", (did,)).fetchone()
        fl = db.execute("SELECT l.*, a.code FROM document_lines l JOIN accounts a ON a.id=l.account_id"
                        " WHERE l.document_id=? AND l.description='Freight'", (did,)).fetchone()
    assert (d["subtotal"], d["tax_total"]) == (12500, 1250) and fl["code"] == "4-3000" and fl["unit_price"] == 2500
    assert "Freight" in client.get(f"/document/{did}").get_data(as_text=True)


def test_freight_comes_back_in_its_box_and_carries_from_quote_to_invoice(client, app):
    with app.app_context():
        acc, tc = ids(get_db())
    qid = _doc(client, acc, tc, _cust(client), "quote", freight="40")
    page = client.get(f"/sale/{qid}/edit").get_data(as_text=True)
    assert re.search(r'name="freight"[^>]*value="40\.00"', page)            # in its box, not a line
    assert 'value="Freight"' not in page
    r = client.post(f"/document/{qid}/convert", data={"to": "open"})
    assert r.status_code == 302
    with app.app_context():
        db = get_db()
        inv = db.execute("SELECT converted_to FROM documents WHERE id=?", (qid,)).fetchone()["converted_to"]
        n = db.execute("SELECT SUM(unit_price) FROM document_lines WHERE document_id=? AND description='Freight'",
                       (inv,)).fetchone()[0]
    assert inv and n == 4000


def test_no_freight_no_line(client, app):
    with app.app_context():
        acc, tc = ids(get_db())
    did = _doc(client, acc, tc, _cust(client), "open", freight="")
    with app.app_context():
        assert not get_db().execute("SELECT 1 FROM document_lines WHERE document_id=? AND description='Freight'",
                                    (did,)).fetchone()


def test_a_sales_line_lists_sales_and_services_accounts_only(client, app):
    with app.app_context():
        types = {str(r["id"]): r["type"] for r in get_db().execute("SELECT id, type FROM accounts")}
        names = {str(r["id"]): r["name"] for r in get_db().execute("SELECT id, name FROM accounts")}
    page = client.get("/sale/new").get_data(as_text=True)
    sel = re.search(r'<select name="line_account".*?</select>', page, re.S).group(0)
    got = re.findall(r'<option value="(\d+)"', sel)
    assert got and all(types[i] == "income" and ("Sales" in names[i] or "Service" in names[i]) for i in got)
    buy = client.get("/purchase/new").get_data(as_text=True)                   # bills keep every account
    assert len(re.findall(r'<option value="(\d+)"', re.search(r'<select name="line_account".*?</select>', buy, re.S).group(0))) > len(got)
