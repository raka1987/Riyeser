"""Till order and colours, and sub-categories (owner, 7 Dec 2026, from the Aronium comparison): the order and colour
of each category's tab on the till, the order of a category's products, and a category under another ("Drinks ›
Hot drinks"). Synthetic data only."""
import json
import re

from riyeser.db import get_db
from riyeser import categories as C
from tests.test_pos_p51_fixtures import nz, q  # noqa: F401
from tests.test_pos_p51_discounts import shop, staff, cart, sell  # noqa: F401


def _till(c):
    page = c.get("/pos/").get_data(as_text=True)
    cats = json.loads(re.search(r"CATS=(\[.*?\]),SUBS=", page, re.S).group(1))
    subs = json.loads(re.search(r"SUBS=(\{.*?\});", page, re.S).group(1))
    items = json.loads(re.search(r"ITEMS=(\[.*?\]), CATS=", page, re.S).group(1))
    return cats, subs, items


def _add_items(s, rows):
    """rows: [(sku, name, category)]; sold, not counted, $5."""
    with s["app"].app_context():
        db = get_db()
        w = db.execute("SELECT * FROM items WHERE id=?", (s["w"],)).fetchone()
        ids = {}
        for sku, name, cat in rows:
            ids[sku] = db.execute("INSERT INTO items (sku, name, is_inventoried, is_sold, income_account_id, sell_price,"
                                  " sale_tax_code_id, category, active) VALUES (?,?,0,1,?,500,?,?,1)",
                                  (sku, name, w["income_account_id"], w["sale_tax_code_id"], cat)).lastrowid
        db.commit()
        return ids


def _cat(a, **form):
    return a.post("/inventory/categories", data=form)


def test_without_settings_the_till_is_as_before(nz):
    _add_items(nz, [("T1", "Tea", "Drinks"), ("C1", "Coffee", "Drinks"), ("B1", "Bun", "Bakery")])
    cats, subs, items = _till(nz["admin"])
    assert cats == ["Bakery", "Drinks", "Gadgets"] and subs == {}                          # A to Z, as before
    drinks = [i["name"] for i in items if i["cat"] == "Drinks"]
    assert drinks == ["Coffee", "Tea"]                                                       # tiles by name
    assert all(i["top"] == i["cat"] for i in items)


def test_tab_order_and_colour_are_saved_and_used_by_the_till(nz):
    a = nz["admin"]
    _add_items(nz, [("T1", "Tea", "Drinks"), ("B1", "Bun", "Bakery")])
    # the arrow buttons: Gadgets moves up to first
    _cat(a, action="move", old="Gadgets", dir="up")
    _cat(a, action="move", old="Gadgets", dir="up")
    assert _till(a)[0] == ["Gadgets", "Bakery", "Drinks"]
    # drag and drop sends the whole order
    _cat(a, action="order", order="Drinks\nGadgets\nBakery")
    assert _till(a)[0] == ["Drinks", "Gadgets", "Bakery"]
    page = a.get("/inventory/categories").get_data(as_text=True)
    assert page.index('data-name="Drinks"') < page.index('data-name="Gadgets"') < page.index('data-name="Bakery"')
    # a colour from the list, used on the tab and its tiles; anything else is refused
    _cat(a, action="color", old="Bakery", color="#be185d")
    _, _, items = _till(a)
    assert {i["color"] for i in items if i["cat"] == "Bakery"} == {"#be185d"}
    r = _cat(a, action="color", old="Bakery", color="#ffffff")
    assert "Choose one of the colours" in a.get(r.headers["Location"]).get_data(as_text=True)
    assert q(nz, "SELECT color FROM item_categories WHERE name='Bakery'")[0][0] == "#be185d"
    _cat(a, action="color", old="Bakery", color="")                                       # back to automatic
    assert q(nz, "SELECT color FROM item_categories WHERE name='Bakery'")[0][0] is None


def test_products_are_sorted_and_reset(nz):
    a = nz["admin"]
    ids = _add_items(nz, [("A1", "Apple pie", "Bakery"), ("B1", "Bun", "Bakery"), ("C1", "Croissant", "Bakery")])
    page = a.get("/inventory/categories/sort?c=Bakery").get_data(as_text=True)
    assert "Sort Bakery" in page and page.index("Apple pie") < page.index("Bun") < page.index("Croissant")
    order = [ids["C1"], ids["A1"], ids["B1"]]
    a.post("/inventory/categories/sort?c=Bakery", data={"c": "Bakery", "ids": ",".join(map(str, order))})
    bakery = [i["id"] for i in _till(a)[2] if i["cat"] == "Bakery"]
    assert bakery == order
    # another category's product can't be slipped in
    a.post("/inventory/categories/sort?c=Bakery", data={"c": "Bakery", "ids": f"{nz['w']},{ids['B1']}"})
    assert q(nz, "SELECT pos_sort FROM items WHERE id=?", nz["w"])[0][0] is None
    # Reset: back to A to Z
    a.post("/inventory/categories/sort?c=Bakery", data={"c": "Bakery", "action": "reset"})
    assert [i["name"] for i in _till(a)[2] if i["cat"] == "Bakery"] == ["Apple pie", "Bun", "Croissant"]
    assert a.get("/inventory/categories/sort?c=Nothing").status_code == 404


def test_sub_categories_are_made_moved_renamed_and_removed(nz):
    a = nz["admin"]
    _add_items(nz, [("T1", "Tea", "Hot drinks"), ("J1", "Juice", "Cold drinks"), ("W1", "Water", "Drinks")])
    _cat(a, action="parent", old="Hot drinks", parent="Drinks")
    _cat(a, action="add", name="Smoothies", parent="Drinks")                             # added straight under it
    _cat(a, action="parent", old="Cold drinks", parent="Drinks")
    rows = {c["name"]: c for c in _rows(nz)}
    assert rows["Hot drinks"]["parent"] == "Drinks" and rows["Hot drinks"]["label"] == "Drinks › Hot drinks"
    assert rows["Drinks"]["children"] == ["Cold drinks", "Hot drinks", "Smoothies"]
    page = a.get("/inventory/categories").get_data(as_text=True)
    assert "in Drinks" in page and "Has 3 sub-categories" in page
    # one level: a category with sub-categories can't go under another, and nothing goes under a sub-category
    r = _cat(a, action="parent", old="Drinks", parent="Gadgets")
    assert "has its own sub-categories" in a.get(r.headers["Location"]).get_data(as_text=True)
    r = _cat(a, action="parent", old="Gadgets", parent="Hot drinks")
    assert "Choose a main category" in a.get(r.headers["Location"]).get_data(as_text=True)
    # renaming the main one keeps its sub-categories under it, and products stay in theirs
    _cat(a, action="rename", old="Drinks", name="Beverages")
    rows = {c["name"]: c for c in _rows(nz)}
    assert rows["Hot drinks"]["parent"] == "Beverages" and q(nz, "SELECT category FROM items WHERE sku='T1'")[0][0] == "Hot drinks"
    # renaming a sub-category keeps it under its main one
    _cat(a, action="rename", old="Hot drinks", name="Hot")
    assert {c["name"]: c for c in _rows(nz)}["Hot"]["parent"] == "Beverages"
    # back to a main category
    _cat(a, action="parent", old="Smoothies", parent="")
    assert {c["name"]: c for c in _rows(nz)}["Smoothies"]["parent"] is None
    # removing the main one asks where its products go, and what happens to its sub-categories
    _cat(a, action="remove", old="Beverages", move_to="Gadgets", children_to="Gadgets")
    rows = {c["name"]: c for c in _rows(nz)}
    assert "Beverages" not in rows and rows["Hot"]["parent"] == "Gadgets" and rows["Cold drinks"]["parent"] == "Gadgets"
    assert q(nz, "SELECT category FROM items WHERE sku='W1'")[0][0] == "Gadgets"
    _cat(a, action="remove", old="Gadgets", move_to="Smoothies")                       # sub-categories become main
    rows = {c["name"]: c for c in _rows(nz)}
    assert rows["Hot"]["parent"] is None and rows["Cold drinks"]["parent"] is None


def _rows(s):
    with s["app"].app_context():
        return C.all_categories(get_db())


def test_the_product_form_groups_sub_categories(nz):
    a = nz["admin"]
    _add_items(nz, [("T1", "Tea", "Hot drinks")])
    _cat(a, action="add", name="Drinks")
    _cat(a, action="parent", old="Hot drinks", parent="Drinks")
    form = a.get("/inventory/new").get_data(as_text=True)
    m = re.search(r'<optgroup label="Drinks">(.*?)</optgroup>', form, re.S)
    assert m and '<option value="Drinks"' in m.group(1) and '<option value="Hot drinks"' in m.group(1)
    assert '<option value="Gadgets"' in form and form.index('<option value="Gadgets"') >= m.end()   # not grouped


def test_the_till_shows_a_main_category_with_its_sub_categories(nz):
    a = nz["admin"]
    _add_items(nz, [("T1", "Tea", "Hot drinks"), ("J1", "Juice", "Cold drinks"), ("W1", "Water", "Drinks")])
    _cat(a, action="parent", old="Hot drinks", parent="Drinks")
    _cat(a, action="parent", old="Cold drinks", parent="Drinks")
    _cat(a, action="color", old="Drinks", color="#0369a1")
    cats, subs, items = _till(a)
    assert cats == ["Drinks", "Gadgets"]                                                   # only main tabs
    assert subs == {"Drinks": ["Cold drinks", "Hot drinks"]}
    by = {i["name"]: i for i in items}
    assert by["Tea"]["top"] == "Drinks" and by["Tea"]["cat"] == "Hot drinks" and by["Water"]["top"] == "Drinks"
    assert by["Tea"]["color"] == "#0369a1" and by["Water"]["color"] == "#0369a1"         # sub-categories share it
    page = a.get("/pos/").get_data(as_text=True)
    assert "data-sub=" in page and "(i.top||i.cat)===cat&&(!sub||i.cat===sub)" in page


def test_a_promotion_on_a_main_category_covers_its_sub_categories(shop):
    a = shop["admin"]
    _cat(a, action="add", name="Electronics")
    _cat(a, action="parent", old="Gadgets", parent="Electronics")             # the Widget is in Gadgets
    a.post("/pos/promotions", data={"what": "save", "name": "Electronics week", "kind": "percent", "value": "40",
                                    "scope": "category", "category": "Electronics", "active": "1"})
    d = sell(shop["cass"], cart(shop, line=0, basket=0)).get_json()
    assert d["ok"] and d["total"] == 6900                                     # $115 inc GST, 40% off
    _, _, items = _till(a)
    w = next(i for i in items if i["id"] == shop["w"])
    assert w["pcat"] == "Gadgets" and w["ptop"] == "Electronics"              # the till prices it the same way
    assert "it.ptop!==p.category" in a.get("/pos/").get_data(as_text=True)
