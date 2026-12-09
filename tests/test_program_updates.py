"""Help → Updates in every program built from this code (Accounting Basics and Plus, POS, Invoices, Bookings, Estimate).
Without Riyeser Central (owner, 9 Dec 2026): the installed version and "Download the latest", the program's own
installer from the public downloads repository, and that installing over the top keeps the records."""
import pytest

from riyeser import __version__, create_app, program_updates as pu
from riyeser.db import init_db

EDITIONS = {"pos": ("Riyeser POS", "RiyeserPOS-Setup.exe"), "plus": ("Riyeser Accounting Plus", "RiyeserAccountingPlus-Setup.exe"),
            "basics": ("Riyeser Accounting Basics", "RiyeserAccountingBasics-Setup.exe"),
            "invoices": ("Riyeser Invoices", "RiyeserInvoices-Setup.exe"),
            "bookings": ("Riyeser Bookings", "RiyeserBookings-Setup.exe"), "estimate": ("Riyeser Estimate", "RiyeserEstimate-Setup.exe")}


def client(tmp_path, monkeypatch, edition):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    with app.app_context():
        init_db("Sample Trading Co", "demo-pass1")
    c = app.test_client()
    assert c.post("/login", data={"username": "admin", "password": "demo-pass1"}).status_code in (302, 303)
    return c


@pytest.mark.parametrize("edition", list(EDITIONS))
def test_every_program_shows_its_version_and_downloads_its_own_installer(tmp_path, monkeypatch, edition):
    name, setup = EDITIONS[edition]
    c = client(tmp_path, monkeypatch, edition)
    html = c.get("/help/updates").get_data(as_text=True)
    assert f"{name} {__version__}" in html and f"Version {__version__}" in html
    url = f"https://github.com/raka1987/riyeser-downloads/releases/latest/download/{setup}"
    assert f'href="{url}"' in html and "Download the latest" in html
    assert "Your records stay: install over the top." in html
    assert "Central" not in html
    assert c.get("/help/updates/status.json").get_json()["download"] == url


def test_no_update_dot_and_no_requests_to_central(tmp_path, monkeypatch):
    c = client(tmp_path, monkeypatch, "pos")
    html = c.get("/help/updates").get_data(as_text=True)
    assert "updot" not in html.split("</header>")[0]
    assert c.post("/help/updates/ask", json={"action": "now"}).status_code in (404, 405)
    assert c.post("/help/updates/central").status_code in (404, 405)


def test_installer_names_come_from_the_edition():
    assert pu.installer_url("pos").endswith("/releases/latest/download/RiyeserPOS-Setup.exe")
    assert pu.installer_url("enterprise").endswith("/RiyeserAccountingPlus-Setup.exe")
    assert pu.installer_url("unknown").endswith("/RiyeserAccountingPlus-Setup.exe")
