"""The product form made simpler (owner, 7 Dec 2026): selling below zero is a yes/no, an opening quantity turns stock
counting on by itself, and categories are made and looked after from Products → Categories (and "+ New category…" on
the form). Synthetic data only."""
import json
import re

from riyeser.db import get_db
from tests.test_pos_p51_fixtures import nz, q  # noqa: F401
from tests.test_pos_p51_negative import two, body, on_hand  # noqa: F401
from tests.test_pos_p51_discounts import shop, staff  # noqa: F401


def _new(c, **over):
    form = {"sku": "MUG1", "name": "Mug", "is_sold": "1", "is_bought": "1", "sell_price": "8.00", "active": "1",
            "opening_qty": "", "opening_cost": "", "allow_negative_shown": "1"}
    form.update(over)
    return c.post("/inventory/new", data={k: v for k, v in form.items() if v is not None})


def _edit(c, iid, c_app=None, **over):
    page = c.get(f"/inventory/{iid}/edit").get_data(as_text=True)
    r = q(c_app, "SELECT * FROM items WHERE id=?", iid)[0]      # everything else as it is: only the tick changes
    form = {"sku": r["sku"], "name": r["name"], "is_sold": "1", "is_bought": "1", "is_inventoried": "1",
            "sell_price": f"{r['sell_price'] / 100:.2f}", "buy_price": f"{r['buy_price'] / 100:.2f}", "active": "1",
            "income_account_id": r["income_account_id"], "expense_account_id": r["expense_account_id"],
            "asset_account_id": r["asset_account_id"], "sale_tax_code_id": r["sale_tax_code_id"],
            "purchase_tax_code_id": r["purchase_tax_code_id"], "reorder_level": "0", "allow_negative_shown": "1"}
    form.update(over)
    return page, c.post(f"/inventory/{iid}/edit", data={k: v for k, v in form.items() if v is not None})


def _neg(s, iid):
    return q(s, "SELECT allow_negative FROM items WHERE id=?", iid)[0][0]


# ---------------------------------------------------------------- selling below zero: a yes/no
def test_selling_below_zero_is_one_tick_box(two):
    a = two["admin"]
    page, _ = _edit(a, two["g"], two)
    assert 'type="checkbox" id="item-neg" name="allow_negative" value="1"' in page
    assert "Use the business setting" not in page and "<select id=\"item-neg\"" not in page
    assert not re.search(r'id="item-neg"[^>]*checked', page)            # the business blocks, the product follows it
    # ticked: different from the business (block), so saved as this product's own "allow", and the till sells it
    _edit(a, two["g"], two, allow_negative="1")
    assert _neg(two, two["g"]) == 1
    assert two["cass"].post("/pos/sale", json=body(two)).get_json()["ok"]
    assert on_hand(two) == -1
    # unticked: the same as the business, so it follows the business again (stored as before: NULL)
    _edit(a, two["g"], two, allow_negative=None)
    assert _neg(two, two["g"]) is None
    r = two["cass"].post("/pos/sale", json=body(two, 1)).get_json()
    assert not r["ok"] and "in stock" in r["error"]


def test_an_explicit_never_is_kept_and_the_business_setting_still_counts(two):
    a = two["admin"]
    with two["app"].app_context():
        db = get_db(); db.execute("UPDATE items SET allow_negative=0 WHERE id=?", (two["g"],)); db.commit()
    _edit(a, two["g"], two, allow_negative=None)                                 # saved untouched: its "never" stays
    assert _neg(two, two["g"]) == 0
    a.post("/pos/setup/negative-stock", data={"negative_stock": "allow"})
    page, _ = _edit(a, two["g"], two, allow_negative=None)
    assert not re.search(r'id="item-neg"[^>]*checked', page)            # shows the product's own "never"
    assert _neg(two, two["g"]) == 0
    _edit(a, two["g"], two, allow_negative="1")                                  # ticked = the business (allow): follow it
    assert _neg(two, two["g"]) is None
    # a new product starts ticked when the business allows it
    new = a.get("/inventory/new").get_data(as_text=True)
    assert re.search(r'id="item-neg"[^>]*checked', new)


def test_only_an_administrator_changes_it(two):
    _edit(two["cass"], two["g"], two, allow_negative="1")
    assert _neg(two, two["g"]) is None


# ---------------------------------------------------------------- stock counting turns on by itself
def test_an_opening_quantity_counts_the_stock_without_the_tick(nz):
    a = nz["admin"]
    assert _new(a, is_inventoried=None, opening_qty="12", opening_cost="3.00").status_code == 302
    assert tuple(q(nz, "SELECT is_inventoried, qty_on_hand FROM items WHERE sku='MUG1'")[0]) == (1, 12)
    # a service, nothing typed and unticked: not counted
    assert _new(a, sku="SVC1", name="Gift wrapping", is_inventoried=None).status_code == 302
    assert q(nz, "SELECT is_inventoried FROM items WHERE sku='SVC1'")[0][0] == 0
    form = a.get("/inventory/new").get_data(as_text=True)
    assert "Count this item&#39;s stock" in form or "Count this item's stock" in form
    assert "I inventory this item" not in form
    sid = q(nz, "SELECT id FROM items WHERE sku='SVC1'")[0][0]
    view = a.get(f"/inventory/{sid}").get_data(as_text=True)
    assert f'/inventory/{sid}/edit?count=1' in view
    assert re.search(r'id="item-inv" name="is_inventoried" value="1" checked', a.get(f"/inventory/{sid}/edit?count=1").get_data(as_text=True))


# ---------------------------------------------------------------- categories
def _till_cats(c):
    page = c.get("/pos/").get_data(as_text=True)
    m = re.search(r"CATS=(\[.*?\])", page, re.S)
    assert m, "the till's categories aren't on the page"
    return json.loads(m.group(1))


def test_categories_are_made_renamed_and_removed_from_the_products_menu(nz):
    a = nz["admin"]
    assert 'href="/inventory/categories"' in a.get("/inventory/").get_data(as_text=True)
    assert a.post("/inventory/categories", data={"action": "add", "name": "  Hot   drinks "}).status_code == 302
    assert a.post("/inventory/categories", data={"action": "add", "name": "hot drinks"}).status_code == 302   # same, refused
    assert tuple(q(nz, "SELECT name FROM item_categories")[0]) == ("Hot drinks",)
    # the form offers it, with "+ New category…"
    form = a.get("/inventory/new").get_data(as_text=True)
    assert '<option value="Hot drinks"' in form and '<option value="__new__">+ New category…</option>' in form
    # a product typed "hot drinks" joins the existing one instead of making a second tab
    _new(a, category="hot drinks", is_inventoried="1", opening_qty="5", opening_cost="2.00")
    _new(a, sku="TEA1", name="Tea", category="Cold food")            # typed in "+ New category…": made on save
    assert q(nz, "SELECT category FROM items WHERE sku='MUG1'")[0][0] == "Hot drinks"
    page = a.get("/inventory/categories").get_data(as_text=True)
    assert "Hot drinks" in page and "Cold food" in page
    assert set(_till_cats(a)) >= {"Hot drinks", "Cold food"}
    # rename: products and the till's tab follow
    a.post("/inventory/categories", data={"action": "rename", "old": "Hot drinks", "name": "Coffee"})
    assert q(nz, "SELECT category FROM items WHERE sku='MUG1'")[0][0] == "Coffee"
    assert "Coffee" in _till_cats(a) and "Hot drinks" not in _till_cats(a)
    # remove with products: refused until a category is chosen to move them to
    a.post("/inventory/categories", data={"action": "remove", "old": "Coffee"})
    assert q(nz, "SELECT category FROM items WHERE sku='MUG1'")[0][0] == "Coffee"
    a.post("/inventory/categories", data={"action": "remove", "old": "Coffee", "move_to": "Cold food"})
    assert q(nz, "SELECT category FROM items WHERE sku='MUG1'")[0][0] == "Cold food"
    names = [r[0] for r in q(nz, "SELECT name FROM item_categories")]
    assert "Coffee" not in names
    # an empty one goes straight away
    a.post("/inventory/categories", data={"action": "add", "name": "Specials"})
    a.post("/inventory/categories", data={"action": "remove", "old": "Specials"})
    assert "Specials" not in [r[0] for r in q(nz, "SELECT name FROM item_categories")]
