"""Linked to Riyeser (the owner): every program shows which business this PC is linked to, its own programs and their
plans, and who is attached. Without Riyeser Central (owner, 9 Dec 2026): linking is signing in with a Riyeser account in
the program itself."""
import json

import pytest

from riyeser import create_app
from riyeser.db import init_db
from riyeser.views import links


def _client(tmp_path, monkeypatch, edition, linked=True):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    monkeypatch.setenv("APPDATA", str(tmp_path / "Roaming"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "Local"))
    rd = tmp_path / "Roaming" / "Riyeser"
    rd.mkdir(parents=True)
    for n in ("Riyeser Central", "Riyeser POS", "Riyeser Invoices"):
        d = tmp_path / "Local" / "Programs" / n
        d.mkdir(parents=True)
        (d / f"{n}.exe").write_bytes(b"")
    (rd / "company.json").write_text(json.dumps({"name": "Demo Cafe", "mode": "online" if linked else "local",
                                                 "company_code": "RIY-DEMO-01" if linked else ""}))
    (rd / "people.json").write_text(json.dumps({"ws": "w1", "at": "2026-11-29T01:00:00Z", "people": [
        {"name": "Demo Owner", "role": "owner", "job": "manager", "joined": "2026-11-02T00:00:00Z"},
        {"name": "Sam Cashier", "role": "member", "job": "cashier", "joined": "2026-11-20T00:00:00Z", "code": "JOIN-4K7P"}]}))
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    with app.app_context():
        init_db("Demo Cafe", "demo-pass1")
    c = app.test_client()
    assert c.post("/login", data={"username": "admin", "password": "demo-pass1"}).status_code == 302
    return c


@pytest.mark.parametrize("edition", ["pos", "invoices", "bookings", "estimate", "plus"])
def test_every_program_shows_the_business_its_programs_and_people(tmp_path, monkeypatch, edition):
    c = _client(tmp_path, monkeypatch, edition)
    page = c.get("/setup/linked").get_data(as_text=True)
    assert "✓ Linked" in page and "RIY-DEMO-01" in page and "Demo Cafe" in page
    assert "Riyeser POS" in page and "Riyeser Invoices" in page and "Riyeser Central" not in page
    assert "Riyeser Bookings" not in page.split("Your Riyeser programs")[1].split("People in")[0]   # not installed here
    assert "Sam Cashier" in page and "JOIN-4K7P" in page and "20 Nov 2026" in page and "Started the business" in page
    assert "Linked to Riyeser" in c.get("/setup/linked").get_data(as_text=True).split("</aside>")[0]   # in the menu


def test_not_linked_says_so_and_offers_the_riyeser_sign_in(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch, "pos", linked=False)
    page = c.get("/setup/linked").get_data(as_text=True)
    assert "Not linked" in page and "Log in with your Riyeser account" in page and "Sam Cashier" not in page
    assert 'action="/account/sign-in"' in page and "Central" not in page
    assert "https://riyeser.com/account/?signup" in page


def test_an_unknown_address_is_not_found_without_a_stray_message(tmp_path, monkeypatch):
    c = _client(tmp_path, monkeypatch, "pos")
    assert c.get("/favicon.ico").status_code == 404
    assert "part of Riyeser Accounting" not in c.get("/setup/linked").get_data(as_text=True)
