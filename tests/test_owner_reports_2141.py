"""POS 2.14.1, the owner's reports on the live 2.14.0 (5 Dec 2026). Synthetic data only (Sample Trading Co).

* Setup → Kitchen & screens opened the till instead of its settings page (in Retail the server bounced it to the till
  with a red banner). Every back-office menu link must open its own page, in both business types.
* After switching Restaurant → Retail the till showed "The till is set up for Retail, so tables and the kitchen are
  off…". The till never mentions the other type: no banner, no table or kitchen buttons; a restaurant page opened
  directly goes quietly to the till (actions are still refused with 403).
"""
import re

import pytest

from tests.test_pos_p51_fixtures import nz, q  # noqa: F401
from tests.test_pos_p51_mode import to

OTHER_TYPE = re.compile(r"set up for Retail|Restaurant|tables and the kitchen", re.I)


def menu_links(page):
    nav = page[page.find("<aside"):page.find("</aside>")]
    return [(h, l) for h, l in re.findall(r'<a href="([^"#]+)"[^>]*>([^<]+)</a>', nav) if not h.startswith("http")]


@pytest.mark.parametrize("business", ["retail", "restaurant"])
def test_every_back_office_menu_link_opens_its_own_page(nz, business):
    a = nz["admin"]
    if business == "restaurant":
        to(a, "restaurant", feature_restaurant=["tables", "kitchen"])
    links = menu_links(a.get("/pos/setup").get_data(as_text=True))
    assert len(links) > 25
    for href, label in links:
        r = a.get(href)
        loc = r.headers.get("Location", "")
        if label in ("Open POS", "Sell"):
            continue
        assert r.status_code < 400, (business, label, href, r.status_code)
        assert not loc.rstrip("/").endswith("/pos"), f"{business}: {label} ({href}) opens the till instead of its page"
    labels = [l for _, l in links]
    if business == "restaurant":
        assert "Kitchen &amp; screens" in labels
        page = a.get("/pos/kitchen").get_data(as_text=True)
        assert "<h1>Kitchen &amp; screens</h1>" in page
    else:
        assert "Kitchen &amp; screens" not in labels and "Tables" not in labels


def test_retail_till_never_mentions_the_other_type(nz):
    a = nz["admin"]
    to(a, "restaurant", feature_restaurant=["tables", "kitchen"])
    to(a, "retail", why="Synthetic test: no more table service")
    assert q(nz, "SELECT pos_mode FROM company")[0][0] == "retail"
    assert "Switched to Retail" in a.get("/pos/setup").get_data(as_text=True)   # the setup page says it, not the till
    # restaurant pages opened directly: quietly to the till (settings pages: to POS setup), no banner afterwards
    for url, where in (("/pos/kitchen", "/pos/setup"), ("/pos/tables", "/pos/setup"), ("/kds/", "/pos/")):
        r = a.get(url)
        assert r.status_code == 302 and r.headers["Location"].endswith(where), (url, r.headers.get("Location"))
    till = a.get("/pos/").get_data(as_text=True)
    assert 'class="flash' not in till and not OTHER_TYPE.search(re.sub(r"<script.*?</script>", "", till, flags=re.S))
    assert 'id="tableBtn"' not in till and 'id="tact"' not in till and "kds/" not in till
    # actions are still refused, without naming the other type
    r = a.post("/pos/order", json={"order_type": "dine_in", "table_no": "2", "lines": [{"item_id": nz["w"], "qty": 1}]})
    assert r.status_code == 403 and not OTHER_TYPE.search(r.get_json()["error"])
