"""POS cleanup (owner, 8 Dec 2026):
- "Riyeser Bookings" is just "Bookings", and Bookings can be turned off in Settings (nothing is deleted);
- Online orders & bookings is switched off for now (features.ONLINE_ORDERS_ON);
- POS keeps one business: no Companies link or Add company; Start again lives in Settings;
- the till's From Bookings tab lists today's bookings on the till, with Check in and Start sale, and can be turned off.
"""
import json

import pytest
from werkzeug.security import generate_password_hash

from riyeser import create_app, features
from riyeser import bk_local as K
from riyeser.db import get_db, init_db


def _app(tmp_path, monkeypatch, edition="pos"):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    monkeypatch.setenv("APPDATA", str(tmp_path / "Roaming"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "Local"))
    monkeypatch.setenv("RIYESER_HOME", str(tmp_path / "home"))
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    with app.app_context():
        init_db("Harbour Café", "demo-pass1")
        db = get_db()
        db.execute("INSERT INTO users (username, password_hash, full_name, role, perms) VALUES ('sam',?,?,?,?)",
                   (generate_password_hash("staff-pass1"), "Sam", "accountant", json.dumps({"sales": 2, "setup": 0, "bookings": 0, "stock": 0})))
        db.commit()
    return app


def _login(app, user="admin", pw="demo-pass1"):
    c = app.test_client()
    r = c.post("/login", data={"username": user, "password": pw})
    assert r.status_code in (302, 303), r.data[:300]
    return c


def _seed_bookings(app):
    """Three bookings today (one already checked in), one tomorrow, one cancelled; a service sold as a product."""
    from riyeser import biz_time
    with app.app_context():
        db = get_db()
        K.ensure_schema(db)
        day = biz_time.today_iso(db)
        from datetime import date, timedelta
        tomorrow = (date.fromisoformat(day) + timedelta(days=1)).isoformat()
        db.execute("INSERT INTO items (sku, name, sell_price, is_sold, is_inventoried) VALUES ('CUT-W', 'Women''s cut', 6500, 1, 0)")
        db.execute("INSERT INTO contacts (kind, name) VALUES ('customer', 'Mia Chen')")
        mia = db.execute("SELECT id FROM contacts WHERE name='Mia Chen'").fetchone()[0]
        db.execute("INSERT INTO contacts (kind, name) VALUES ('customer', 'Tom Reid')")
        tom = db.execute("SELECT id FROM contacts WHERE name='Tom Reid'").fetchone()[0]
        db.execute("INSERT INTO bk2_services (id, name, minutes, price_cents, product_ref) VALUES ('s1', 'Women''s cut', 45, 6500, 'CUT-W')")
        db.execute("INSERT INTO bk2_services (id, name, minutes, price_cents) VALUES ('s2', 'Men''s cut', 30, 3500)")
        db.execute("INSERT INTO bk2_resources (id, name) VALUES ('r1', 'Ana')")
        db.execute("INSERT INTO bk2_resources (id, name) VALUES ('r2', 'Ben')")
        rows = [("b1", "BK-0001", "s1", mia, f"{day} 09:30", f"{day} 10:15", "checked_in", "r1"),
                ("b2", "BK-0002", "s2", tom, f"{day} 10:15", f"{day} 10:45", "booked", "r2"),
                ("b3", "BK-0003", "s1", tom, f"{day} 11:00", f"{day} 11:45", "booked", "r1"),
                ("b4", "BK-0004", "s2", tom, f"{tomorrow} 09:00", f"{tomorrow} 09:30", "booked", "r2"),
                ("b5", "BK-0005", "s2", mia, f"{day} 15:00", f"{day} 15:30", "cancelled", "r2")]
        for bid, ref, sid, cid, s, e, st, rid in rows:
            db.execute("INSERT INTO bk2_bookings (id, ref, service_id, contact_id, starts, ends, status) VALUES (?,?,?,?,?,?,?)",
                       (bid, ref, sid, cid, s, e, st))
            db.execute("INSERT INTO bk2_allocations (booking_id, resource_id, hold_from, hold_to) VALUES (?,?,?,?)", (bid, rid, s, e))
        db.commit()


def _set(app, **kw):
    with app.app_context():
        db = get_db()
        for k, v in kw.items():
            db.execute(f"UPDATE company SET {k}=? WHERE id=1", (v,))
        db.commit()


# ---------------------------------------------------------------- the till's From Bookings list
@pytest.mark.usefixtures("bookings_in_other_programs")
def test_till_lists_todays_bookings(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    _seed_bookings(app)
    c = _login(app, "sam", "staff-pass1")      # a cashier with Sales access, no Bookings access
    till = c.get("/pos/").get_data(as_text=True)
    assert 'id="bkPanel" hidden' in till and "Back to products" in till and 'data-open="bookings"' in till
    assert "/from-bookings/\"" not in till     # the tab stays on the till, not the back office's list
    d = c.get("/from-bookings/today.json").get_json()
    assert d["ok"] is True
    got = [(b["time"], b["customer"], b["service"], b["staff"], b["here"]) for b in d["bookings"]]
    assert got == [("9:30", "Mia Chen", "Women's cut", "Ana", True), ("10:15", "Tom Reid", "Men's cut", "Ben", False),
                   ("11:00", "Tom Reid", "Women's cut", "Ana", False)]   # not tomorrow's, not the cancelled one


@pytest.mark.usefixtures("bookings_in_other_programs")
def test_check_in_marks_the_booking(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    _seed_bookings(app)
    c = _login(app, "sam", "staff-pass1")
    r = c.post("/from-bookings/till/check-in", json={"id": "b2"})
    assert r.status_code == 200 and r.get_json()["ok"], r.data
    with app.app_context():
        assert get_db().execute("SELECT status FROM bk2_bookings WHERE id='b2'").fetchone()[0] == "checked_in"
    here = {b["id"]: b["here"] for b in c.get("/from-bookings/today.json").get_json()["bookings"]}
    assert here["b2"] is True


@pytest.mark.usefixtures("bookings_in_other_programs")
def test_start_sale_puts_service_and_customer_on_the_sale(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    _seed_bookings(app)
    c = _login(app, "sam", "staff-pass1")
    d = c.post("/from-bookings/till/start-sale", json={"id": "b1"}).get_json()
    assert d["ok"] and d["order_id"]
    again = c.post("/from-bookings/till/start-sale", json={"id": "b1"}).get_json()
    assert again["order_id"] == d["order_id"]          # tapped twice: still one sale
    with app.app_context():
        db = get_db()
        o = db.execute("SELECT * FROM pos_orders WHERE id=?", (d["order_id"],)).fetchone()
        assert o["status"] == "open"
        assert db.execute("SELECT name FROM contacts WHERE id=?", (o["customer_id"],)).fetchone()[0] == "Mia Chen"
        lines = json.loads(o["lines"])
        item = db.execute("SELECT sku FROM items WHERE id=?", (lines[0]["item_id"],)).fetchone()[0]
        assert len(lines) == 1 and item == "CUT-W"
        assert db.execute("SELECT destination, state FROM bk2_conversions WHERE booking_id='b1'").fetchone()[:] == ("pos", "draft")
    held = c.get("/pos/orders").get_json()
    assert any(x["id"] == d["order_id"] for x in held)    # the till opens it from its own held sales


@pytest.mark.usefixtures("bookings_in_other_programs")
def test_start_sale_refuses_a_billed_booking(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    _seed_bookings(app)
    c = _login(app, "sam", "staff-pass1")
    oid = c.post("/from-bookings/till/start-sale", json={"id": "b3"}).get_json()["order_id"]
    with app.app_context():
        db = get_db()
        db.execute("UPDATE pos_orders SET status='cancelled' WHERE id=?", (oid,))
        db.commit()
    assert c.post("/from-bookings/till/start-sale", json={"id": "nope"}).get_json()["ok"] is False


@pytest.mark.usefixtures("bookings_in_other_programs")
@pytest.mark.parametrize("off", [{"till_bookings_on": 0}, {"bookings_on": 0}])
def test_switching_off_hides_the_till_list(tmp_path, monkeypatch, off):
    app = _app(tmp_path, monkeypatch)
    _seed_bookings(app)
    _set(app, **off)
    c = _login(app, "sam", "staff-pass1")
    till = c.get("/pos/").get_data(as_text=True)
    assert 'id="bkPanel" hidden' not in till and '<span>From Bookings</span>' not in till
    assert c.get("/from-bookings/today.json").status_code in (200, 404)
    if "till_bookings_on" in off:
        assert c.get("/from-bookings/today.json").status_code == 404
        assert c.post("/from-bookings/till/start-sale", json={"id": "b1"}).status_code == 404
    else:   # Bookings off: every Bookings screen says so, and nothing is deleted
        page = c.get("/from-bookings/today.json").get_data(as_text=True)
        assert "Bookings is turned off" in page
        with app.app_context():
            assert get_db().execute("SELECT COUNT(*) FROM bk2_bookings").fetchone()[0] == 5


# ---------------------------------------------------------------- Settings
@pytest.mark.usefixtures("bookings_in_other_programs")
def test_settings_page_matches_the_mock_up(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    c = _login(app)
    page = c.get("/settings/general").get_data(as_text=True)
    for s in ("Features", "Show today's bookings on the till", "Online orders &amp; bookings", "Removed for now. It comes back when it's ready.",
              "Start again", "Moved here from Company", "Your password", "Type Harbour Café to confirm", "Start Harbour Café again",
              "Company is only for the business's details", "There's no \"Add company\" in POS any more"):
        assert s in page, s
    assert 'name="bookings_on" value="1" aria-label="Bookings" checked' in page


@pytest.mark.usefixtures("bookings_in_other_programs")
def test_settings_switches_save(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    c = _login(app)
    c.post("/settings/general", data={"what": "features", "bookings_on": "1"})           # till switch off
    with app.app_context():
        assert tuple(get_db().execute("SELECT bookings_on, till_bookings_on FROM company").fetchone()) == (1, 0)
    c.post("/settings/general", data={"what": "features", "bookings_on": "1", "till_bookings_on": "1"})
    c.post("/settings/general", data={"what": "features"})                               # Bookings off: till kept as it was
    with app.app_context():
        assert tuple(get_db().execute("SELECT bookings_on, till_bookings_on FROM company").fetchone()) == (0, 1)
    c.post("/settings/general", data={"what": "features", "bookings_on": "1"})           # back on: still kept
    with app.app_context():
        assert tuple(get_db().execute("SELECT bookings_on, till_bookings_on FROM company").fetchone()) == (1, 1)


def test_cashier_cannot_change_settings_or_start_again(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    c = _login(app, "sam", "staff-pass1")
    c.post("/settings/general", data={"what": "features"})
    with app.app_context():
        assert get_db().execute("SELECT bookings_on FROM company").fetchone()[0] == 1
    page = c.get("/settings/general").get_data(as_text=True)
    assert "Start Harbour Café again" not in page


@pytest.mark.usefixtures("bookings_in_other_programs")
def test_bookings_off_hides_it_everywhere(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    _set(app, bookings_on=0)
    c = _login(app)
    page = c.get("/pos/sales").get_data(as_text=True) + c.get("/settings/general").get_data(as_text=True)
    assert ">Bookings</span>" not in page and '<span>From Bookings</span>' not in page and ">From Bookings</a>" not in page
    r = c.get("/from-bookings/")
    assert r.status_code == 200 and "Bookings is turned off" in r.get_data(as_text=True) and "Turn it on in Settings" in r.get_data(as_text=True)


@pytest.mark.usefixtures("bookings_in_other_programs")
def test_bookings_label_and_no_companies_in_pos(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    c = _login(app)
    page = c.get("/settings/general").get_data(as_text=True)
    assert "Riyeser Bookings" not in page and ">Bookings</span>" in page
    assert ">Companies<" not in page and "Switch company" not in page and "All companies &amp; overview" not in page
    assert "General settings" in page
    r = c.get("/companies/")
    assert r.status_code in (302, 303) and "/branding" in r.headers["Location"]
    r = c.post("/companies/add", data={"name": "Second Shop", "start": "blank"})
    assert r.status_code in (302, 303) and "/branding" in r.headers["Location"]


def test_accounting_keeps_companies(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch, edition="plus")
    c = _login(app)
    page = c.get("/companies/").get_data(as_text=True)
    assert r"+ Add company" in page and "Settings → General settings" in page and "Switch company" in page
    page = c.get("/settings/general").get_data(as_text=True)
    assert "Start again" in page and "Show today's bookings on the till" not in page


def test_online_orders_off_for_now(tmp_path, monkeypatch):
    assert features.ONLINE_ORDERS_ON is False
    app = _app(tmp_path, monkeypatch, edition="plus")
    c = _login(app)
    r = c.get("/online/")
    assert r.status_code == 200 and "Not available yet" in r.get_data(as_text=True)
    page = c.get("/online/settings").get_data(as_text=True)
    assert "Online connections" in page and 'href="/online/"' not in page


def test_start_again_comes_back_to_settings(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    c = _login(app)
    r = c.post("/companies/start-again", data={"password": "wrong", "confirm_name": "Harbour Café"})
    assert r.status_code in (302, 303) and r.headers["Location"].endswith("/settings/general#start-again")


@pytest.mark.usefixtures("bookings_in_other_programs")
def test_start_sale_finds_the_product_by_the_service_name(tmp_path, monkeypatch):
    """A service with no product linked: the product sold under the same name goes on the sale."""
    app = _app(tmp_path, monkeypatch)
    _seed_bookings(app)
    with app.app_context():
        db = get_db()
        db.execute("INSERT INTO items (sku, name, sell_price, is_sold, is_inventoried) VALUES ('CUT-M', 'Men''s Cut', 3500, 1, 0)")
        db.commit()
    c = _login(app, "sam", "staff-pass1")
    oid = c.post("/from-bookings/till/start-sale", json={"id": "b2"}).get_json()["order_id"]
    with app.app_context():
        db = get_db()
        lines = json.loads(db.execute("SELECT lines FROM pos_orders WHERE id=?", (oid,)).fetchone()[0])
        assert [db.execute("SELECT sku FROM items WHERE id=?", (x["item_id"],)).fetchone()[0] for x in lines] == ["CUT-M"]


@pytest.mark.usefixtures("bookings_in_other_programs")
@pytest.mark.parametrize("edition", ["plus", "invoices"])
def test_other_programs_link_to_general_settings(tmp_path, monkeypatch, edition):
    """Bookings on/off is in General settings, so every program's Setup menu links to it (not only POS)."""
    app = _app(tmp_path, monkeypatch, edition=edition)
    c = _login(app)
    page = c.get("/settings/general").get_data(as_text=True)
    assert 'href="/settings/general"' in page and "Bookings" in page
