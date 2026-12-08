"""POS 2.11.3: the Riyeser Bookings page offered the download even with Bookings installed on this computer."""
import pytest

from riyeser import create_app
from riyeser.db import init_db
from riyeser.views import links

pytestmark = pytest.mark.usefixtures("bookings_in_other_programs")   # booking screens in other programs: see conftest


def _client(tmp_path):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    with app.app_context():
        init_db("Demo Cafe", "demo-pass1")
    c = app.test_client()
    assert c.post("/login", data={"username": "admin", "password": "demo-pass1"}).status_code == 302
    return c



@pytest.mark.parametrize("edition", ["pos", "invoices", "plus"])
def test_installed_bookings_opens_instead_of_downloading(tmp_path, monkeypatch, edition):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    exe = tmp_path / "Programs" / "Riyeser Bookings" / "Riyeser Bookings.exe"
    exe.parent.mkdir(parents=True)
    exe.write_bytes(b"")
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    started = []
    monkeypatch.setattr(links, "open_app", started.append)
    c = _client(tmp_path)
    page = c.get("/setup/bookings-app").get_data(as_text=True)
    assert "Open Riyeser Bookings" in page and "Download Riyeser Bookings" not in page
    c.post("/setup/bookings-app")
    assert started == [str(exe)]


def test_not_installed_offers_the_download(tmp_path, monkeypatch):
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path))
    c = _client(tmp_path)
    page = c.get("/setup/bookings-app").get_data(as_text=True)
    assert "Download Riyeser Bookings" in page and "Open Riyeser Bookings" not in page
    c.post("/setup/bookings-app")       # nothing to open: nothing happens
