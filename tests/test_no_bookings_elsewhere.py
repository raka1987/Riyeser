"""Owner, 9 Dec 2026: "remove bookings completely" from Riyeser POS, Invoices and Accounting ("like we are starting a
whole new build"). Riyeser Bookings keeps everything, and no booking is deleted (riyeser/features.py)."""
import re

import pytest

from riyeser import create_app, features
from riyeser.db import get_db, init_db


def _app(tmp_path, monkeypatch, edition):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    for k in ("APPDATA", "LOCALAPPDATA", "RIYESER_HOME"):
        monkeypatch.setenv(k, str(tmp_path / k))
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    with app.app_context():
        init_db("Harbour Café", "demo-pass1")
        from riyeser.demo import seed_demo
        seed_demo(get_db())
        get_db().commit()
    c = app.test_client()
    assert c.post("/login", data={"username": "admin", "password": "demo-pass1"}).status_code in (302, 303)
    return app, c


def _visible(html):
    """The page's text as a person sees it: no scripts, styles, hidden rows or hidden form fields."""
    html = re.sub(r"(?s)<(script|style)\b.*?</\1>", " ", html)
    html = re.sub(r"(?s)<tr hidden>.*?</tr>", " ", html)
    html = re.sub(r'(?s)<div class="card ol-opts" hidden>.*?</div>\s*\n', " ", html)
    html = re.sub(r"<input[^>]*>", " ", html)
    return re.sub(r"<[^>]+>", " ", html)


@pytest.mark.parametrize("edition", ["pos", "invoices", "enterprise", "basic"])
def test_no_bookings_in_menus_today_till_or_customer_pages(tmp_path, monkeypatch, edition):
    app, c = _app(tmp_path, monkeypatch, edition)
    pages = ["/today", "/settings/general", "/cards/view/1", "/setup/branding/", "/setup/email/"]
    if edition == "pos":
        pages.append("/pos/")
    for url in pages:
        r = c.get(url, follow_redirects=True)
        assert r.status_code == 200, url
        html = r.get_data(as_text=True)
        side = html[html.find('id="side"'):html.find("</aside>")] if 'id="side"' in html else ""
        for bad in ("/bookings", "/from-bookings", "/setup/bookings-app", "From Bookings", ">Bookings<"):
            assert bad not in side, (url, bad)
        text = _visible(html)
        assert not re.search(r"\bbookings?\b", text, re.I), (url, re.findall(r".{40}\bbookings?\b.{40}", text, re.I)[:3])


@pytest.mark.parametrize("edition", ["pos", "invoices", "enterprise"])
def test_bookings_addresses_say_they_are_in_riyeser_bookings(tmp_path, monkeypatch, edition):
    app, c = _app(tmp_path, monkeypatch, edition)
    for url in ("/bookings/", "/setup/bookings-app", "/from-bookings/"):
        r = c.get(url)
        page = r.get_data(as_text=True)
        assert r.status_code == 200 and "Bookings are in Riyeser Bookings" in page and 'class="tnav"' not in page, url


def test_settings_have_no_bookings_switches_and_saving_keeps_booking_settings(tmp_path, monkeypatch):
    app, c = _app(tmp_path, monkeypatch, "pos")
    page = c.get("/settings/general").get_data(as_text=True)
    assert 'name="bookings_on"' not in page and 'name="till_bookings_on"' not in page
    # the booking footer and website-booking settings are kept (hidden) when the pages are saved here
    assert 'type="hidden" name="footer_booking"' in c.get("/setup/branding/").get_data(as_text=True)
    assert 'name="booking_status"' in c.get("/online/settings").get_data(as_text=True)


def test_riyeser_bookings_keeps_everything(tmp_path, monkeypatch):
    app, c = _app(tmp_path, monkeypatch, "bookings")
    with app.test_request_context():
        assert features.bookings_on()
    html = c.get("/cards/view/1").get_data(as_text=True)
    assert "Bookings are in Riyeser Bookings" not in html
    assert "/bookings/" in html
    assert c.get("/bookings/", follow_redirects=True).status_code == 200
    assert "Bookings are in Riyeser Bookings" not in c.get("/bookings/", follow_redirects=True).get_data(as_text=True)
