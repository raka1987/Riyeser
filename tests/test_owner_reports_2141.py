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


# ------------------------------------------------------------ 3. a void (and a refund) always needs a reason
from tests.test_pos_p51_fixtures import sell  # noqa: E402
from tests.test_pos_p51_discounts import staff  # noqa: E402


def voided(s, sid):
    return q(s, "SELECT voided, void_reason, voided_at IS NOT NULL, voided_by FROM pos_sales WHERE id=?", sid)[0]


def test_void_needs_a_reason_even_for_a_manager_and_other_needs_words(nz):
    a = nz["admin"]
    sid = sell(nz, [{"item_id": nz["w"], "qty": 1}])["sale_id"]
    for bad in ("", "   ", "Other", "Other: ", "Other: x"):
        r = a.post(f"/pos/sale/{sid}/void", data={"reason": bad}, headers={"Accept": "application/json"})
        assert voided(nz, sid)[0] == 0, f"voided with the reason {bad!r}"
    a.post(f"/pos/sale/{sid}/void", data={"reason": "Other: customer paid twice by mistake"})
    v = voided(nz, sid)
    assert v[0] == 1 and v[1] == "Other: customer paid twice by mistake" and v[2] and v[3] == 1
    # recorded: approvals/void report, the audit trail, sales history, the receipt and today's sales
    assert q(nz, "SELECT reason FROM pos_approvals WHERE action='void' AND ref=?", str(sid))[0][0] == v[1]
    assert any(v[1] in r[0] for r in q(nz, "SELECT details FROM audit_log WHERE action='pos_void'"))
    for page in ("/pos/sales/all", f"/pos/receipt/{sid}/view", "/pos/sales"):
        assert "customer paid twice by mistake" in a.get(page).get_data(as_text=True), page
    rep = a.get("/pos/reports").get_data(as_text=True)
    assert "customer paid twice by mistake" in rep


def test_a_cashier_void_still_needs_a_manager_and_keeps_the_reason(nz):
    cass, _ = staff(nz, "cass", "cashier", "1111")
    staff(nz, "sam", "supervisor", "9999")
    sid = sell(nz, [{"item_id": nz["w"], "qty": 1}])["sale_id"]
    cass.post(f"/pos/sale/{sid}/void", data={"reason": "Wrong item"})
    assert voided(nz, sid)[0] == 0                                              # Manager approvals → Void a sale
    r = cass.post("/pos/approve", json={"action": "void", "ref": sid, "reason": "Other", "pin": "9999", "till_id": 1})
    assert not r.get_json()["ok"] and "other reason" in r.get_json()["error"]
    a = cass.post("/pos/approve", json={"action": "void", "ref": sid, "reason": "Training/test", "pin": "9999",
                                        "till_id": 1}).get_json()
    cass.post(f"/pos/sale/{sid}/void", data={"approval_id": a["approval_id"]})
    assert voided(nz, sid)[:2] == (1, "Training/test")


def test_a_refund_needs_a_reason_too(nz):
    a = nz["admin"]
    sid = sell(nz, [{"item_id": nz["w"], "qty": 2}])["sale_id"]
    line = a.get(f"/pos/sale/{sid}/lines").get_json()["lines"][0]["id"]
    body = {"lines": {str(line): 1}, "method": "cash", "till_id": 1}
    r = a.post(f"/pos/sale/{sid}/refund", json=body)
    assert r.status_code == 400 and "reason" in r.get_json()["error"]
    r = a.post(f"/pos/sale/{sid}/refund", json={**body, "reason": "Faulty item"})
    assert r.get_json()["ok"]
    assert q(nz, "SELECT reason FROM pos_refunds WHERE sale_id=?", sid)[0][0] == "Faulty item"


# ------------------------------------------------------------ 6. the programs' icons are the website's
def test_in_app_icons_are_the_websites():
    """riyeser/static/icons are copies of the website's (website/assets/icons, from website/icons.mjs on
    module/desk-assistant). 2.14.0 still had Link's old phone handset and Payroll in orange instead of navy."""
    import os
    d = os.path.join(os.path.dirname(__file__), "..", "riyeser", "static", "icons")
    link = open(os.path.join(d, "link.svg")).read()
    payroll = open(os.path.join(d, "payroll.svg")).read()
    assert "M20 11.5c0 4.1-3.6 7.5-8 7.5" in link and "a1.7 1.7 0 0 0-1.7 1.9" not in link   # the chat bubble, no handset
    assert 'stroke="#1e3a8a"' in payroll and "#b45309" not in payroll                         # navy, as on the website
