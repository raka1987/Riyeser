"""Products -> Import products / Export products (owner, 7 Dec 2026, from the Aronium comparison). Synthetic data only.

The NZ test shop (tests/test_pos_p51_fixtures.nz): GST 15%, prices typed ex tax, a Widget W100 at $100 that cost $60."""
import re

import pytest

from riyeser import product_import as pi
from riyeser.db import get_db
from tests.test_pos_p51_fixtures import nz, q  # noqa: F401
from tests.test_pos_p51_discounts import staff

ARONIUM = "Code,Name,Group,Barcode,Price,Cost,Tax,Quantity,Unit\n"


def upload(c, text):
    r = c.post("/inventory/import", data={"paste": text})
    assert r.status_code == 302 and "/inventory/import/" in r.headers["Location"], r.get_data(as_text=True)[:500]
    return r.headers["Location"]


def cols(page):
    """The column choices the matching step shows (what was matched for you)."""
    out = {}
    for m in re.finditer(r'<select id="col(\d+)" name="col\d+"[^>]*>(.*?)</select>', page, re.S):
        sel = re.search(r'<option value="([a-z_]*)" selected', m.group(2))
        out[f"col{m.group(1)}"] = sel.group(1) if sel else ""
    return out


def do_import(c, text, existing="update", change=None):
    url = upload(c, text)
    page = c.get(url).get_data(as_text=True)
    form = dict(cols(page), has_header="1", existing=existing, action="import")
    form.update(change or {})
    return c.post(url, data=form)


def item(s, sku):
    r = q(s, "SELECT * FROM items WHERE sku=?", sku)
    return r[0] if r else None


def test_headings_are_matched_for_you_including_aronium_ones():
    m = pi.auto_match(["Code", "Name", "Group", "Barcode", "Price", "Cost", "Tax", "Quantity", "Unit", "Something"])
    assert m == {0: "sku", 1: "name", 2: "category", 3: "barcodes", 4: "sell_price", 5: "buy_price", 6: "tax",
                 7: "opening_qty", 8: "ignore"}
    assert pi.auto_match(["SKU", "Product name", "Category", "Selling price", "Buy price", "On hand"]) == {
        0: "sku", 1: "name", 2: "category", 3: "sell_price", 4: "buy_price", 5: "opening_qty"}
    assert pi.parse("a;b;c\n1;2;3\n") == [["a", "b", "c"], ["1", "2", "3"]]        # semicolons (European Excel)
    assert pi.parse("a\tb\n1\t2\n") == [["a", "b"], ["1", "2"]]                     # tabs (pasted from a sheet)


def test_the_matching_step_shows_the_columns_and_a_preview(nz):
    url = upload(nz["admin"], ARONIUM + "MUG1,Mug,Kitchen,9400000000017,8.00,3.00,GST,10,each\n")
    page = nz["admin"].get(url).get_data(as_text=True)
    assert cols(page) == {"col0": "sku", "col1": "name", "col2": "category", "col3": "barcodes", "col4": "sell_price",
                          "col5": "buy_price", "col6": "tax", "col7": "opening_qty", "col8": ""}
    assert "<td>Mug</td>" in page and "<b>1</b> new" in page
    assert "unit of measure" in page                                    # the Unit column is left out, and it says so
    assert item(nz, "MUG1") is None                                     # nothing saved before Import


def test_problems_are_listed_by_row_and_nothing_is_imported(nz):
    text = ARONIUM + ("A1,,Kitchen,,8.00,3.00,GST,,\n"            # no name
                      "A2,Bowl,Kitchen,,eight,3.00,GST,,\n"       # price isn't a number
                      "A2,Bowl again,Kitchen,,8.00,3.00,GST,,\n"  # the same SKU twice
                      "A3,Plate,Kitchen,,8.00,3.00,9%,,\n"        # no 9% tax code
                      "A4,Cup,Kitchen,,8.00,,GST,5,\n"            # stock with no cost
                      "A5,Saucer,Kitchen,,8.00,3.00,GST,,\n")     # fine on its own
    url = upload(nz["admin"], text)
    page = nz["admin"].get(url).get_data(as_text=True).replace("&#34;", '"').replace("&#39;", "'")
    assert "Row 2" in page and "the name is empty" in page
    assert 'the selling price "eight" isn\'t a number' in page
    assert "SKU A2 is also on row 3" in page
    assert "there's no tax code at 9%" in page
    assert "an opening quantity needs a cost" in page
    assert re.search(r"<button class=\"btn pri\" name=\"action\" value=\"import\" disabled", page)
    r = nz["admin"].post(url, data=dict(cols(page), has_header="1", existing="update", action="import"))
    assert "Nothing was imported" in r.get_data(as_text=True)
    assert item(nz, "A5") is None                                       # all or nothing


def test_new_products_updated_ones_and_skipped_ones(nz):
    r = do_import(nz["admin"], ARONIUM + "W100,Widget deluxe,Gadgets,,120.00,60.00,GST,,\n"
                                         "NEW1,Gadget,Gadgets,,15.50,7.25,15%,,\n")
    page = r.get_data(as_text=True)
    assert "Products imported" in page and "<b>1</b> new" in page and "<b>1</b> updated" in page
    w = item(nz, "W100")
    assert w["sell_price"] == 12000 and w["name"] == "Widget deluxe" and w["qty_on_hand"] == 120   # stock untouched
    n = item(nz, "NEW1")
    assert (n["sell_price"], n["buy_price"], n["category"]) == (1550, 725, "Gadgets")
    assert n["is_sold"] == 1 and n["is_bought"] == 1 and n["active"] == 1
    # skip: an existing SKU is left exactly as it is
    do_import(nz["admin"], ARONIUM + "W100,Widget again,Gadgets,,1.00,1.00,GST,,\n", existing="skip")
    assert item(nz, "W100")["sell_price"] == 12000 and item(nz, "W100")["name"] == "Widget deluxe"
    assert q(nz, "SELECT 1 FROM audit_log WHERE action='import_products'")


def test_an_update_only_changes_the_columns_in_the_file(nz):
    before = item(nz, "W100")
    do_import(nz["admin"], "SKU,Price\nW100,99.95\n")
    after = item(nz, "W100")
    assert after["sell_price"] == 9995
    for k in ("name", "buy_price", "category", "sale_tax_code_id", "income_account_id", "asset_account_id",
              "is_inventoried", "active", "reorder_level"):
        assert after[k] == before[k], k


def test_opening_stock_posts_exactly_like_the_product_form(nz):
    do_import(nz["admin"], "SKU,Name,Cost,Quantity\nIMP1,Imported jar,4.40,25\n")
    nz["admin"].post("/inventory/new", data={"sku": "FRM1", "name": "Form jar", "is_sold": "1", "is_bought": "1",
                                             "buy_price": "4.40", "sell_price": "0", "active": "1", "opening_qty": "25",
                                             "income_account_id": item(nz, "IMP1")["income_account_id"],
                                             "expense_account_id": item(nz, "IMP1")["expense_account_id"],
                                             "asset_account_id": item(nz, "IMP1")["asset_account_id"],
                                             "sale_tax_code_id": item(nz, "IMP1")["sale_tax_code_id"],
                                             "purchase_tax_code_id": item(nz, "IMP1")["purchase_tax_code_id"],
                                             "reorder_level": "0"})
    a, b = item(nz, "IMP1"), item(nz, "FRM1")
    assert a["is_inventoried"] == b["is_inventoried"] == 1
    assert (a["qty_on_hand"], a["avg_cost"]) == (b["qty_on_hand"], b["avg_cost"]) == (25, 440)

    def posted(sku):
        return q(nz, "SELECT SUM(l.debit), SUM(l.credit) FROM journal_lines l JOIN journal_entries e ON e.id=l.entry_id"
                     " WHERE e.source_type='stock_adj' AND e.memo LIKE ?", f"%{sku}%")[0][:]
    assert posted("IMP1") == posted("FRM1") == (11000, 11000)


def test_barcodes_split_and_a_barcode_already_used_is_refused(nz):
    do_import(nz["admin"], ARONIUM + "BC1,Tea,Drinks,111|222;333,4.00,2.00,GST,,\n")
    assert item(nz, "BC1")["barcodes"] == "111,222,333"
    url = upload(nz["admin"], ARONIUM + "BC2,Coffee,Drinks,222,4.00,2.00,GST,,\n")
    page = nz["admin"].get(url).get_data(as_text=True)
    assert "barcode 222 is already on BC1" in page and item(nz, "BC2") is None


def test_tax_by_code_name_or_rate(nz):
    tc = {r["code"]: r["id"] for r in q(nz, "SELECT id, code FROM tax_codes")}
    do_import(nz["admin"], "SKU,Name,Tax\nT1,Taxed,15%\nT2,Taxed too,0.15\nT3,By code,gst\nT4,Free,0\n")
    assert item(nz, "T1")["sale_tax_code_id"] == item(nz, "T2")["sale_tax_code_id"] == tc["GST"]
    assert item(nz, "T3")["sale_tax_code_id"] == tc["GST"] and item(nz, "T3")["purchase_tax_code_id"] == tc["GST"]
    assert q(nz, "SELECT rate FROM tax_codes WHERE id=?", item(nz, "T4")["sale_tax_code_id"])[0][0] == 0


def test_categories_are_made_and_a_group_path_uses_its_last_part(nz):
    r = do_import(nz["admin"], ARONIUM + "C1,Latte,Drinks/Hot drinks,,5.00,1.00,GST,,\nC2,Juice,Cold drinks,,4.00,1.00,GST,,\n")
    assert "sub-categories" in r.get_data(as_text=True)
    assert item(nz, "C1")["category"] == "Hot drinks" and item(nz, "C2")["category"] == "Cold drinks"
    do_import(nz["admin"], "SKU,Name,Category\nC3,Gizmo,gadgets\nC4,Mocha,hot DRINKS\n")   # joins the ones already here
    assert item(nz, "C3")["category"] == "Gadgets" and item(nz, "C4")["category"] == "Hot drinks"
    page = nz["admin"].get("/inventory/categories").get_data(as_text=True)
    assert "Hot drinks" in page and "Cold drinks" in page


def test_export_then_import_changes_nothing(nz):
    do_import(nz["admin"], ARONIUM + "E1,Spoon,Kitchen,555|556,2.50,1.10,GST,4,\n")
    before = [dict(r) for r in q(nz, "SELECT sku, name, category, barcodes, sell_price, buy_price, sale_tax_code_id,"
                                     " qty_on_hand, reorder_level, active, is_sold, is_bought, is_inventoried FROM items ORDER BY sku")]
    out = nz["admin"].get("/inventory/export.csv")
    assert out.status_code == 200 and out.mimetype == "text/csv"
    text = out.get_data(as_text=True).lstrip("﻿")
    assert text.splitlines()[0] == "SKU,Name,Category,Barcodes,Price ex tax,Cost ex tax,Tax,On hand,Reorder level," \
                                   "Description,Active,Sold,Bought,Count stock"
    r = do_import(nz["admin"], text)
    assert "<b>0</b> new" in r.get_data(as_text=True)
    after = [dict(r) for r in q(nz, "SELECT sku, name, category, barcodes, sell_price, buy_price, sale_tax_code_id,"
                                    " qty_on_hand, reorder_level, active, is_sold, is_bought, is_inventoried FROM items ORDER BY sku")]
    assert after == before


def test_cashiers_and_other_staff_cant_import_or_export(nz):
    cass, _ = staff(nz, "cass", "cashier", "1111")
    for url in ("/inventory/import", "/inventory/export.csv"):
        assert cass.get(url).status_code in (302, 403)
    assert cass.post("/inventory/import", data={"paste": "SKU,Name\nX9,Sneaky\n"}).status_code in (302, 403)
    assert item(nz, "X9") is None


def test_a_row_that_fails_while_saving_rolls_back_the_whole_import(nz, monkeypatch):
    from riyeser.views import inventory
    real = inventory.save_item
    calls = []

    def flaky(db, f, iid=None, check_barcodes=True, known_categories=None):
        calls.append(f["sku"])
        if f["sku"] == "R2":
            raise ValueError("Something went wrong saving R2.")
        return real(db, f, iid, check_barcodes, known_categories)
    monkeypatch.setattr(inventory, "save_item", flaky)
    r = do_import(nz["admin"], "SKU,Name\nR1,First\nR2,Second\n")
    assert "Nothing was imported" in r.get_data(as_text=True) and "Something went wrong saving R2" in r.get_data(as_text=True)
    assert calls == ["R1", "R2"] and item(nz, "R1") is None


def test_invoices_can_import_too(tmp_path, monkeypatch):
    from riyeser import create_app
    from riyeser.db import init_db
    monkeypatch.setenv("RIYESER_APP_EDITION", "invoices")
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "inv.db")})
    with app.app_context():
        init_db("Synthetic Invoicing Pty Ltd")
        get_db().commit()
    c = app.test_client()
    c.post("/login", data={"username": "admin", "password": "admin"})
    r = c.get("/inventory/import")
    assert r.status_code == 200 and "Import products" in r.get_data(as_text=True)
    assert "accounting-basics" not in (c.post("/inventory/import", data={"paste": "SKU,Name,Price\nS1,Design hour,95\n"})
                                       .headers.get("Location", ""))
