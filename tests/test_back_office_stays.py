"""Owner, 9 Dec 2026: "in backend when i click on some reports these open the pos. this should not be happening as i
want to review reports in backend. i should only go to pos if i select open pos"."""
import re
import pytest

from tests.test_pos_cleanup import _app, _login


@pytest.fixture
def pos_app(tmp_path, monkeypatch):
    return _app(tmp_path, monkeypatch)


def login(app):
    return _login(app)


def test_back_office_menu_has_no_way_to_the_till_but_open_pos(pos_app):
    c = login(pos_app)
    html = c.get("/today").get_data(as_text=True)
    side = html[html.index('<aside'):html.index('</aside>')] if '<aside' in html else html
    hrefs = re.findall(r'href="(/pos/[^"]*)"', side)
    till = [h for h in hrefs if h.split("?")[0] in ("/pos/", "/pos/close", "/pos/sales/all")]
    assert till == ["/pos/?me=1"], till
    assert ">Sell<" not in side and "Close till" not in side
    assert 'href="/pos/sales/list"' in side and 'class="brand pos" href="/today"' in side


def test_all_sales_and_receipts_open_in_the_back_office(pos_app):
    c = login(pos_app)
    page = c.get("/pos/sales/list").get_data(as_text=True)
    assert "<h1>All sales</h1>" in page and 'class="tnav"' not in page
    m = re.search(r'href="(/pos/receipt/(\d+)/office)"', page)
    if m:
        r = c.get(m.group(1)).get_data(as_text=True)
        assert 'class="tnav"' not in r and f'/pos/receipt/{m.group(2)}?view=1' in r and "Back to all sales" in r


def test_a_page_pos_doesnt_have_stays_in_the_back_office(pos_app):
    c = login(pos_app)
    r = c.get("/crm/tasks")
    assert r.status_code == 302 and r.headers["Location"].endswith("/today")
    for url, text in (("/today", "My tasks"), ("/inventory/", "Valuation report")):
        assert text not in c.get(url).get_data(as_text=True)
