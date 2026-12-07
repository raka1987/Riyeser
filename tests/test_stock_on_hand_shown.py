"""Stock on hand shows for a product added in Riyeser POS, editing stock is easy to find, and so are the business's
details (7 Dec 2026). Before: a new product's "I inventory this item" box was unticked, and its opening quantity was
dropped without a word, so the product had no stock anywhere (list, product page, till). Synthetic data only."""
import json
import re

from tests.test_pos_p51_fixtures import nz, q  # noqa: F401


def _new(c, **over):
    form = {"sku": "HAM1", "name": "Claw hammer", "is_sold": "1", "is_bought": "1", "sell_price": "25.00",
            "opening_qty": "20", "opening_cost": "12.00", "active": "1", "category": "Tools"}
    form.update(over)
    return c.post("/inventory/new", data={k: v for k, v in form.items() if v is not None})


def _till_items(c):
    page = c.get("/pos/").get_data(as_text=True)
    m = re.search(r"ITEMS=(\[.*?\]), CATS=", page, re.S)
    assert m, "the till's product list isn't on the page"
    return {i["sku"]: i for i in json.loads(m.group(1))}


def test_a_new_pos_product_counts_its_stock_by_default(nz):
    a = nz["admin"]
    form = a.get("/inventory/new").get_data(as_text=True)
    assert re.search(r'name="is_inventoried" value="1" checked', form), "new POS products should track stock"
    # sent the way the form now sends it (box ticked): the opening 20 is on hand everywhere
    r = _new(a, is_inventoried="1")
    assert r.status_code == 302
    iid, inv, qty = q(nz, "SELECT id, is_inventoried, qty_on_hand FROM items WHERE sku='HAM1'")[0]
    assert (inv, qty) == (1, 20)
    view = a.get(f"/inventory/{iid}").get_data(as_text=True)
    assert re.search(r'On hand</div><div class="val">20<', view)
    assert 'href="#adjust">Adjust stock</a>' in view and "Adjust stock on hand" in view
    assert _till_items(a)["HAM1"]["stock"] == 20


def test_an_opening_quantity_is_never_dropped_silently(nz):
    a = nz["admin"]
    r = _new(a, is_inventoried=None)            # box unticked, 20 typed: refused with a reason, nothing saved
    assert r.status_code == 302
    assert q(nz, "SELECT COUNT(*) FROM items WHERE sku='HAM1'")[0][0] == 0
    with a.session_transaction() as s:
        msgs = " ".join(m for _, m in s.get("_flashes", []))
    assert "tick \"I inventory this item\"" in msgs
    # a service with no opening quantity still saves as non-stock, and its page says how to start counting
    assert _new(a, sku="SVC1", name="Key cutting", opening_qty="", opening_cost="", is_inventoried=None).status_code == 302
    sid, inv = q(nz, "SELECT id, is_inventoried FROM items WHERE sku='SVC1'")[0]
    assert inv == 0
    view = a.get(f"/inventory/{sid}").get_data(as_text=True)
    assert "Stock isn't counted for this product" in view and "Start counting its stock" in view


def test_business_details_are_one_click_away(nz):
    a = nz["admin"]
    back = a.get("/inventory/").get_data(as_text=True)
    assert "Business details: address, email, logo" in back
    till = a.get("/pos/").get_data(as_text=True)
    assert re.search(r'<a href="/setup/branding/">Business details</a>', till)
    page = a.get("/setup/branding/").get_data(as_text=True)
    for f in ('name="address"', 'name="phone"', 'name="email"', 'name="logo"'):
        assert f in page, f
