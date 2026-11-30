"""Riyeser Bookings on the PC (riyeser/bk_local.py through /bk2/api): the online engine's rules, with the bookings in the
company file. Working hours, travel before and time kept free after, leave, outside hours only for Full access (never
over another booking), a move that can't be had changes nothing, someone else's change wins (version), cancelling frees
the time, View-only staff change only their own jobs' steps, the same email is the same customer, and Convert to Sale:
one open draft per booking, Billed only when POS or Invoices finished it."""
import json

import pytest
from werkzeug.security import generate_password_hash

from riyeser import create_app
from riyeser.db import get_db, init_db

from datetime import date, timedelta
_d = date.today() + timedelta(days=14)
MON = (_d + timedelta(days=(7 - _d.weekday()) % 7)).isoformat()      # a Monday two or three weeks ahead


@pytest.fixture
def bk(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "bookings")
    monkeypatch.setenv("APPDATA", str(tmp_path / "R"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "L"))
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    with app.app_context():
        init_db("Arknet Fiji", "demo-pass1")
        db = get_db()
        db.execute("INSERT INTO users (username, password_hash, full_name, role, perms) VALUES ('henry',?,?,?,?)",
                   (generate_password_hash("staff-pass1"), "Henry T", "accountant", json.dumps({"bookings": 1})))
        db.commit()
        henry = db.execute("SELECT id FROM users WHERE username='henry'").fetchone()[0]
    c = app.test_client()
    c.post("/login", data={"username": "admin", "password": "demo-pass1"})
    post = lambda path, body: c.post("/bk2/api/" + path, json=body)   # noqa: E731
    svc = post("service", {"name": "Call-out", "minutes": 60, "travel_minutes": 30, "buffer_after": 15, "at_customer": True, "price_cents": 4000}).get_json()
    mon_fri = [{"weekday": d, "starts": "08:00", "ends": "16:00"} for d in range(1, 6)]
    h = post("resource", {"name": "Henry T", "kind": "staff", "user_id": henry, "hours": mon_fri}).get_json()
    r = post("resource", {"name": "Ricky M", "kind": "staff", "hours": mon_fri}).get_json()
    return dict(app=app, c=c, post=post, svc=svc, henry=h, ricky=r, henry_user=henry)


def book(s, at, staff=None, **kw):
    return s["post"]("book", {"service_id": s["svc"], "start_at": f"{MON} {at}", "customer": kw.pop("customer", {"name": "Mere Waqa"}),
                               **({"resource_id": staff} if staff else {}), **kw})


def err(r):
    return (r.get_json() or {}).get("error", {}).get("message", "")


def test_travel_and_time_kept_free_block_the_next_job(bk):
    a = book(bk, "10:00", bk["henry"]).get_json()
    assert a["local_start"] == f"{MON}T10:00" and a["resources"] == [bk["henry"]]
    for t in ("10:59", "11:14", "09:31"):       # 09:30-11:15 is Henry's (30 min travel before, 15 after)
        r = book(bk, t, bk["henry"])
        assert r.status_code == 400 and "isn't free" in err(r), t
    assert book(bk, "11:45", bk["henry"]).status_code == 200      # 11:15 + 30 travel = 11:45 is fine
    assert book(bk, "10:00").get_json()["resources"] == [bk["ricky"]]   # anyone free: Ricky


def test_working_hours_leave_and_outside_hours(bk):
    assert "isn't free" in err(book(bk, "16:30", bk["henry"]))           # after 16:00
    assert "isn't free" in err(book(bk, "07:00", bk["henry"]))
    r = book(bk, "16:30", bk["henry"], override_hours=True)              # Full access may, outside hours
    assert r.status_code == 200
    assert "isn't free" in err(book(bk, "16:30", bk["henry"], override_hours=True))  # never over another booking
    bk["post"]("leave", {"resource": bk["ricky"], "starts": f"{MON} 12:00", "ends": f"{MON} 14:00", "note": "Dentist"})
    assert "isn't free" in err(book(bk, "12:30", bk["ricky"]))
    free = bk["c"].get(f"/bk2/api/free?svc={bk['svc']}&d={MON}&staff={bk['ricky']}").get_json()
    mins = {x["t"] for x in free}
    assert 12 * 60 + 30 not in mins and 9 * 60 in mins and 15 * 60 in mins and 15 * 60 + 15 not in mins   # ends by 16:00


def test_move_that_cant_be_had_changes_nothing_and_stale_version(bk):
    a = book(bk, "10:00", bk["henry"]).get_json()
    book(bk, "13:00", bk["henry"])
    r = bk["post"]("move", {"id": a["id"], "version": a["version"], "start_at": f"{MON} 13:15", "resource_id": bk["henry"]})
    assert r.status_code == 400
    st = bk["c"].get("/bk2/api/state").get_json()
    me = next(b for b in st["bookings"] if b["id"] == a["id"])
    assert me["starts"] == f"{MON} 10:00" and me["staff"] == bk["henry"] and me["version"] == 1
    ok = bk["post"]("move", {"id": a["id"], "version": 1, "start_at": f"{MON} 14:30"}).get_json()
    assert ok["local_start"] == f"{MON}T14:30" and ok["version"] == 2
    assert "Someone else changed" in err(bk["post"]("move", {"id": a["id"], "version": 1, "start_at": f"{MON} 08:30"}))
    assert book(bk, "10:00", bk["henry"]).status_code == 200      # the old time is free again


def test_cancel_frees_the_time_and_keeps_the_reason(bk):
    a = book(bk, "10:00", bk["henry"]).get_json()
    bk["post"]("cancel", {"id": a["id"], "version": 1, "reason": "Customer cancelled: rang", "late_fee": False})
    assert book(bk, "10:00", bk["henry"]).status_code == 200
    st = bk["c"].get("/bk2/api/state").get_json()
    mere = next(c for c in st["customers"] if c["name"] == "Mere Waqa")
    assert mere["cancelled"] == 1 and mere["lastOff"]["why"] == "Customer cancelled: rang"
    r = bk["post"]("convert", {"id": a["id"], "destination": "pos", "description": "x", "amount_cents": None})
    assert r.status_code == 400 and "nothing to charge" in err(r)


def test_view_only_staff(bk):
    a = book(bk, "10:00", bk["henry"]).get_json()
    b = book(bk, "10:00", bk["ricky"]).get_json()
    h = bk["app"].test_client()
    h.post("/login", data={"username": "henry", "password": "staff-pass1"})
    st = h.get("/bk2/api/state").get_json()
    assert [x["id"] for x in st["bookings"]] == [a["id"]] and [c["name"] for c in st["customers"]] == ["Mere Waqa"]
    assert h.post("/bk2/api/status", json={"id": a["id"], "status": "on_way"}).status_code == 200
    assert h.post("/bk2/api/status", json={"id": b["id"], "status": "on_way"}).status_code == 403
    assert h.post("/bk2/api/book", json={"service_id": bk["svc"], "start_at": f"{MON} 12:00", "customer": {"name": "Y"}}).status_code == 403
    assert h.post("/bk2/api/service", json={"name": "Free"}).status_code == 403


def test_customers_are_the_company_files_and_the_same_email_is_the_same(bk):
    book(bk, "09:00", customer={"name": "James", "company": "Food Villa", "email": "Orders@FoodVilla.example"})
    book(bk, "12:00", customer={"name": "Jim", "email": "orders@foodvilla.example"})
    with bk["app"].app_context():
        rows = get_db().execute("SELECT name, contact_person, email FROM contacts WHERE kind='customer'").fetchall()
    assert [(r["name"], r["contact_person"], r["email"]) for r in rows] == [("Food Villa", "James", "orders@foodvilla.example")]
    assert "doesn't look right" in err(book(bk, "14:00", customer={"name": "Bad", "email": "bad@"}))


def test_convert_to_sale_one_draft_and_billed_only_when_finished(bk):
    a = book(bk, "10:00", bk["henry"]).get_json()
    c1 = bk["post"]("convert", {"id": a["id"], "destination": "pos", "description": "Call-out", "amount_cents": None}).get_json()
    assert c1["state"] == "draft" and c1["pos_order_id"]
    assert bk["post"]("convert", {"id": a["id"], "destination": "pos", "description": "Call-out", "amount_cents": None}).get_json()["id"] == c1["id"]
    assert "already in POS" in err(bk["post"]("convert", {"id": a["id"], "destination": "invoices", "description": "x", "amount_cents": 0}))
    with bk["app"].app_context():
        db = get_db()
        o = db.execute("SELECT * FROM pos_orders WHERE id=?", (c1["pos_order_id"],)).fetchone()
        assert o["status"] == "open" and "agreed not priced" in o["note"]
    st = lambda: next(b for b in bk["c"].get("/bk2/api/state").get_json()["bookings"] if b["id"] == a["id"])   # noqa: E731
    assert st()["bill"] != "billed"
    with bk["app"].app_context():          # the till finishes it
        db = get_db()
        doc = db.execute("INSERT INTO documents (side, status, number, contact_id, date, total, amount_paid) VALUES"
                         " ('sale','paid','S-0042',?,date('now'),4000,4000)", (o["customer_id"],)).lastrowid
        sid = db.execute("INSERT INTO pos_sales (document_id, method) VALUES (?, 'cash')", (doc,)).lastrowid
        db.execute("UPDATE pos_orders SET status='paid', sale_id=? WHERE id=?", (sid, o["id"]))
        db.commit()
    assert st()["bill"] == "billed" and st()["billed_ref"] == "S-0042"
    conv = bk["c"].get(f"/bk2/api/conversions?id={a['id']}").get_json()[0]
    assert conv["state"] == "billed" and conv["payment"] == "paid"
    assert "already billed" in err(bk["post"]("convert", {"id": a["id"], "destination": "pos", "description": "x", "amount_cents": 1}))


def test_a_closed_draft_isnt_billed_and_can_go_to_invoices(bk):
    a = book(bk, "10:00", bk["henry"]).get_json()
    c1 = bk["post"]("convert", {"id": a["id"], "destination": "pos", "description": "Call-out", "amount_cents": 4000}).get_json()
    assert bk["post"]("conversion-close", {"id": c1["id"]}).get_json()["state"] == "closed"
    c2 = bk["post"]("convert", {"id": a["id"], "destination": "invoices", "description": "Call-out", "amount_cents": 15000}).get_json()
    with bk["app"].app_context():
        q = get_db().execute("SELECT d.status, l.unit_price, d.reference FROM documents d JOIN document_lines l ON l.document_id=d.id WHERE d.id=?",
                             (c2["document_id"],)).fetchone()
    assert (q["status"], q["unit_price"]) == ("quote", 15000) and "BK-" in q["reference"]


def test_currency_is_the_company_files_own(bk):
    """Owner, 30 Nov: Bookings had its own currency. Now it's the one the business's country set, like POS and Invoices."""
    with bk["app"].app_context():
        db = get_db()
        db.execute("UPDATE company SET currency='FJD' WHERE id=1")
        db.commit()
    assert bk["c"].get("/bk2/api/state").get_json()["currency"] == "FJD"
    bk["post"]("settings", {"currency": "USD"})            # the old Bookings-only setting is ignored
    assert bk["c"].get("/bk2/api/state").get_json()["currency"] == "FJD"
    page = bk["c"].get("/bk2/").get_data(as_text=True)
    assert '"currency": "FJD"' in page and "settings_url" in page
    b = book(bk, "10:00", bk["henry"]).get_json()
    bk["post"]("convert", {"id": b["id"], "destination": "pos", "description": "Call-out", "amount_cents": 8000})
    with bk["app"].app_context():
        note = get_db().execute("SELECT note FROM pos_orders ORDER BY id DESC LIMIT 1").fetchone()[0]
    assert "FJD $80.00" in note


def test_delete_a_customer_or_clear_one_with_records(bk):
    c = bk["post"]("customer", {"name": "Spare Person", "phone": "+679 555 0101"}).get_json()
    chk = bk["c"].get(f"/bk2/api/customer-check?id={c}").get_json()
    assert chk["can_delete"] is True
    assert bk["post"]("customer-delete", {"id": c}).get_json()["done"] == "deleted"
    with bk["app"].app_context():
        assert get_db().execute("SELECT 1 FROM contacts WHERE id=?", (c,)).fetchone() is None
    # someone with a booking: cleared and hidden, the booking keeps the name
    b = book(bk, "10:00", bk["henry"], customer={"name": "Mere Waqa", "phone": "+679 555 0102", "email": "mere@example.com"}).get_json()
    cid = next(x["id"] for x in bk["c"].get("/bk2/api/state").get_json()["customers"] if x["name"] == "Mere Waqa")
    chk = bk["c"].get(f"/bk2/api/customer-check?id={cid}").get_json()
    assert chk["can_delete"] is False and chk["uses"] == ["1 booking"]
    assert bk["post"]("customer-delete", {"id": cid}).get_json()["done"] == "cleared"
    st = bk["c"].get("/bk2/api/state").get_json()
    assert all(x.get("hidden") for x in st["customers"] if x["id"] == cid)   # the name only, for the booking; not in lists
    assert next(x for x in st["bookings"] if x["id"] == b["id"])["cust"] == cid
    with bk["app"].app_context():
        r = get_db().execute("SELECT name, phone, email, active FROM contacts WHERE id=?", (cid,)).fetchone()
        assert (r["name"], r["phone"], r["email"], r["active"]) == ("Mere Waqa", None, None, 0)
        assert get_db().execute("SELECT COUNT(*) FROM audit_log WHERE action='customer_cleared'").fetchone()[0] == 1


def test_export_customers_and_bookings(bk):
    book(bk, "10:00", bk["henry"], customer={"name": "=cmd", "phone": "+679 555 0103"})
    r = bk["c"].get("/bk2/api/export/customers.csv")
    assert r.status_code == 200 and "attachment" in r.headers["Content-Disposition"]
    text = r.get_data(as_text=True)
    assert text.startswith("﻿Name,Business,Phone") and "'=cmd" in text and "+679 555 0103" in text
    t = bk["c"].get("/bk2/api/export/bookings.csv").get_data(as_text=True)
    assert "Reference,Day,Start" in t and "Henry T" in t and "Confirmed" in t


def test_delete_and_export_need_full_access(bk):
    c = bk["c"]
    c.get("/logout")
    c.post("/login", data={"username": "henry", "password": "staff-pass1"})
    assert c.get("/bk2/api/export/customers.csv").status_code == 403
    assert c.get("/bk2/api/customer-check?id=1").status_code == 403
    assert c.post("/bk2/api/customer-delete", json={"id": 1}).status_code == 403


def test_anyone_free_spreads_the_work(bk):
    """Owner, 30 Nov: 'Anyone free' always went back to Henry (first by name). Now the one with fewest jobs that day."""
    a = book(bk, "09:00", bk["henry"]).get_json()
    assert a["resources"] == [bk["henry"]]
    b = book(bk, "13:00").get_json()                       # Henry has one that day, Ricky none: Ricky
    assert b["resources"] == [bk["ricky"]]
    c = book(bk, "11:00").get_json()                       # one each: by name, Henry
    assert c["resources"] == [bk["henry"]]
    # move Henry's 09:00 with Anyone free: Henry has 2 others? no: Henry 1 other (11:00), Ricky 1 (13:00): by name
    m = bk["post"]("move", {"id": a["id"], "version": a["version"], "start_at": f"{MON} 09:00", "resource_id": None}).get_json()
    assert m["resources"] == [bk["henry"]]
    d = book(bk, "15:00", bk["henry"]).get_json()          # now Henry 3 that day, Ricky 1
    m = bk["post"]("move", {"id": a["id"], "version": m["version"], "start_at": f"{MON} 09:00", "resource_id": None}).get_json()
    assert m["resources"] == [bk["ricky"]] and d
