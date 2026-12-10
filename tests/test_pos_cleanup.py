"""POS cleanup (owner, 8 Dec 2026): POS keeps one business (no Companies link or Add company); Start again lives in
Settings → General settings, in every program."""
import json

import pytest
from werkzeug.security import generate_password_hash

from riyeser import create_app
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

# ---------------------------------------------------------------- Settings
def test_settings_page_matches_the_mock_up(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    c = _login(app)
    page = c.get("/settings/general").get_data(as_text=True)
    for s in ("Start again", "Moved here from Company", "Your password", "Type Harbour Café to confirm", "Start Harbour Café again",
              "Company is only for the business's details", "There's no \"Add company\" in POS any more"):
        assert s in page, s
    for s in ("Features", "Show today's bookings on the till", "Online orders &amp; bookings"):   # Bookings and
        assert s not in page, s                                                              # online orders are gone


def test_cashier_cannot_change_settings_or_start_again(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    c = _login(app, "sam", "staff-pass1")
    c.post("/settings/general", data={"what": "features"})
    with app.app_context():
        assert get_db().execute("SELECT bookings_on FROM company").fetchone()[0] == 1
    page = c.get("/settings/general").get_data(as_text=True)
    assert "Start Harbour Café again" not in page


def test_no_companies_in_pos(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    c = _login(app)
    page = c.get("/settings/general").get_data(as_text=True)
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


def test_start_again_comes_back_to_settings(tmp_path, monkeypatch):
    app = _app(tmp_path, monkeypatch)
    c = _login(app)
    r = c.post("/companies/start-again", data={"password": "wrong", "confirm_name": "Harbour Café"})
    assert r.status_code in (302, 303) and r.headers["Location"].endswith("/settings/general#start-again")


@pytest.mark.parametrize("edition", ["plus", "invoices"])
def test_other_programs_link_to_general_settings(tmp_path, monkeypatch, edition):
    """Every program's Setup menu links to General settings (not only POS)."""
    app = _app(tmp_path, monkeypatch, edition=edition)
    c = _login(app)
    page = c.get("/settings/general").get_data(as_text=True)
    assert 'href="/settings/general"' in page and "Bookings" not in page
