import pytest
"""Convert to Sale from Riyeser Bookings on this PC (handover BK-06 / BK-07): the From Bookings tab in POS and Invoices
opens a real draft (a held sale on the till, or a quote) with the customer chosen, reports its number, then the finished
sale's or issued invoice's own number (billed), payment, closing without billing, or voiding. Pressing Open twice makes
one draft. Each report is a file Riyeser Central sends (bookings-handoff-out)."""
import json
import os

from werkzeug.security import generate_password_hash

from riyeser import create_app, booking_handoff as bh
from riyeser.db import get_db, init_db

pytestmark = pytest.mark.usefixtures("bookings_in_other_programs")   # booking screens in other programs: see conftest

C1 = "11111111-aaaa-4bbb-8ccc-000000000001"
C2 = "11111111-aaaa-4bbb-8ccc-000000000002"


def _setup(tmp_path, monkeypatch, edition):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    monkeypatch.setenv("APPDATA", str(tmp_path / "Roaming"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "Local"))
    rd = tmp_path / "Roaming" / "Riyeser"
    rd.mkdir(parents=True)
    (rd / "company.json").write_text(json.dumps({"name": "Test Plumbing", "mode": "online", "workspace_id": "w1", "company_code": "RIY-TEST-01"}))
    item = lambda cid, dest, amt: {"id": cid, "state": "requested", "description": "Plumbing call-out", "amount_cents": amt, "currency": "FJD",  # noqa: E731
                                   "booking_ref": "BK-ABC123", "local_start": "2026-12-03T10:00", "service": "Plumbing call-out", "product_ref": "CALLOUT",
                                   "customer": {"name": "James Wilson", "company": "Food Villa", "email": "orders@foodvilla.example", "phone": "+679 700 0000", "address": "12 Queens Rd"}}
    (rd / "bookings-handoff.json").write_text(json.dumps({"ws": "w1", "at": "2026-11-30T09:00:00Z", "pos": [item(C1, "pos", 15000)], "invoices": [item(C2, "invoices", None)]}))
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    with app.app_context():
        init_db("Test Plumbing", "demo-pass1")
        db = get_db()
        db.execute("INSERT INTO users (username, password_hash, full_name, role, perms) VALUES ('sam',?,?,?,?)",
                   (generate_password_hash("staff-pass1"), "Sam", "accountant", json.dumps({"sales": 2})))
        db.execute("INSERT INTO items (sku, name, sell_price, is_sold, is_inventoried) VALUES ('CALLOUT', 'Call-out', 15000, 1, 0)")
        db.commit()
    c = app.test_client()
    r = c.post("/login", data={"username": "sam", "password": "staff-pass1"})
    assert r.status_code in (302, 303), r.data[:300]
    return app, c, rd


def _reports(rd):
    d = rd / "bookings-handoff-out"
    return [json.loads((d / f).read_text()) for f in sorted(os.listdir(d))] if d.exists() else []


def test_pos_held_sale_then_paid(tmp_path, monkeypatch):
    app, c, rd = _setup(tmp_path, monkeypatch, "pos")
    page = c.get("/from-bookings/").get_data(as_text=True)
    assert "BK-ABC123" in page and "Food Villa" in page and "FJD $150.00" in page and "Open" in page
    c.post(f"/from-bookings/{C1}/open")
    c.post(f"/from-bookings/{C1}/open")     # pressed twice: still one held sale
    with app.app_context():
        db = get_db()
        orders = db.execute("SELECT * FROM pos_orders").fetchall()
        assert len(orders) == 1 and orders[0]["status"] == "open" and orders[0]["order_type"] == "retail"
        assert json.loads(orders[0]["lines"])[0]["item_id"] and "agreed FJD $150.00" in orders[0]["note"]
        assert db.execute("SELECT name FROM contacts WHERE id=?", (orders[0]["customer_id"],)).fetchone()["name"] == "Food Villa"
        r = _reports(rd)
        assert [x["what"] for x in r] == ["draft"] and r[0]["ref"] == f"Parked sale {orders[0]['id']}"
        # the till finishes it (as pos.complete does): a sale with its own document number
        doc = db.execute("INSERT INTO documents (side, status, number, contact_id, date, total, amount_paid) VALUES ('sale','paid','S-0099',?, date('now'), 15000, 15000)",
                         (orders[0]["customer_id"],)).lastrowid
        sid = db.execute("INSERT INTO pos_sales (document_id, method) VALUES (?, 'cash')", (doc,)).lastrowid
        db.execute("UPDATE pos_orders SET status='paid', sale_id=? WHERE id=?", (sid, orders[0]["id"]))
        db.commit()
    page = c.get("/from-bookings/").get_data(as_text=True)
    assert "Billed · S-0099" in page and "BK-ABC123" in page
    r = _reports(rd)
    assert [x["what"] for x in r] == ["draft", "billed"] and r[1]["ref"] == "S-0099" and r[1]["pay"] == "paid"
    c.get("/from-bookings/")
    assert len(_reports(rd)) == 2, "each change reported once"
    with app.app_context():   # voided on the till: reported as voided (Bookings makes no new sale)
        db = get_db(); db.execute("UPDATE pos_sales SET voided=1"); db.commit()
    c.get("/from-bookings/")
    assert [x["what"] for x in _reports(rd)] == ["draft", "billed", "voided"]


def test_pos_draft_closed_is_not_billed(tmp_path, monkeypatch):
    app, c, rd = _setup(tmp_path, monkeypatch, "pos")
    c.post(f"/from-bookings/{C1}/open")
    c.post(f"/from-bookings/{C1}/close")
    with app.app_context():
        assert get_db().execute("SELECT status FROM pos_orders").fetchone()["status"] == "cancelled"
    assert [x["what"] for x in _reports(rd)] == ["draft", "closed"]
    assert "Closed, not billed" in c.get("/from-bookings/").get_data(as_text=True)


def test_invoices_quote_then_invoice(tmp_path, monkeypatch):
    app, c, rd = _setup(tmp_path, monkeypatch, "invoices")
    page = c.get("/from-bookings/").get_data(as_text=True)
    assert "not priced" in page and C1 not in page   # only what was sent to Invoices
    r = c.post(f"/from-bookings/{C2}/open")
    assert r.status_code in (302, 303)
    with app.app_context():
        db = get_db()
        q = db.execute("SELECT * FROM documents WHERE status='quote'").fetchone()
        line = db.execute("SELECT * FROM document_lines WHERE document_id=?", (q["id"],)).fetchone()
        assert line["description"] == "Plumbing call-out" and line["unit_price"] == 0 and q["reference"] == "Booking BK-ABC123"
    assert [x["what"] for x in _reports(rd)] == ["draft"] and _reports(rd)[0]["ref"] == q["number"]
    c.post(f"/document/{q['id']}/convert", data={"to": "open"})
    with app.app_context():
        inv = get_db().execute("SELECT * FROM documents WHERE status IN ('open','paid')").fetchone()
    assert inv is not None
    c.get("/from-bookings/")
    r = _reports(rd)
    assert [x["what"] for x in r] == ["draft", "billed"] and r[1]["ref"] == inv["number"] and r[1]["pay"] == "unpaid"


def test_not_linked_says_so(tmp_path, monkeypatch):
    app, c, rd = _setup(tmp_path, monkeypatch, "invoices")
    (rd / "bookings-handoff.json").unlink()
    assert "isn't getting bookings yet" in c.get("/from-bookings/").get_data(as_text=True)


def test_bad_file_is_ignored(tmp_path, monkeypatch):
    app, c, rd = _setup(tmp_path, monkeypatch, "pos")
    (rd / "bookings-handoff.json").write_text(json.dumps({"ws": "w1", "pos": [{"id": "not-a-uuid", "description": "<script>"}, "junk"]}))
    page = c.get("/from-bookings/").get_data(as_text=True)
    assert "Nothing waiting" in page and "<script>" not in page
