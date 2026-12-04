"""POS 2.13.0 (Phase 5.1, P1): product fields for administrators only (POS-06), barcodes for products without one
and printable barcode labels (POS-05). Synthetic data only (the NZ company from the fixtures)."""
from riyeser.db import get_db
from tests.test_pos_p51_fixtures import nz, q  # noqa: F401
from tests.test_pos_p51_discounts import staff


def _stock_staff(s):
    c, uid = staff(s, "priya", "stock_staff")
    return c


def test_cost_supplier_reorder_and_accounts_are_for_administrators_only(nz):
    a, w = nz["admin"], nz["w"]
    sup = q(nz, "SELECT id FROM contacts WHERE kind='supplier'")[0][0]
    page = a.get(f"/inventory/{w}/edit").get_data(as_text=True)
    for f in ('name="buy_price"', 'name="supplier_id"', 'name="reorder_level"', 'name="item_type"',
              'name="supplier_code"', 'name="income_account_id"', "Administrators only"):
        assert f in page, f
    item = q(nz, "SELECT * FROM items WHERE id=?", w)[0]
    form = {"sku": "W100", "name": "Widget", "is_sold": "1", "is_bought": "1", "is_inventoried": "1",
            "sell_price": "100.00", "buy_price": "60.00", "income_account_id": item["income_account_id"],
            "expense_account_id": item["expense_account_id"], "asset_account_id": item["asset_account_id"],
            "sale_tax_code_id": item["sale_tax_code_id"], "purchase_tax_code_id": item["sale_tax_code_id"],
            "reorder_level": "10", "reorder_up_to": "40", "supplier_id": sup, "supplier_code": "SUP-W-1",
            "item_type": "stock", "active": "1", "category": "Gadgets"}
    assert a.post(f"/inventory/{w}/edit", data=form).status_code == 302
    keep = q(nz, "SELECT buy_price, reorder_level, reorder_up_to, supplier_id, supplier_code, item_type,"
                 " income_account_id FROM items WHERE id=?", w)[0]
    assert tuple(keep) == (6000, 10, 40, sup, "SUP-W-1", "stock", item["income_account_id"])
    # a "Stock & products" person: none of it is on the page, and what they send for it is ignored
    p = _stock_staff(nz)
    page = p.get(f"/inventory/{w}/edit").get_data(as_text=True)
    assert p.get(f"/inventory/{w}/edit").status_code == 200
    for f in ('name="buy_price"', 'name="supplier_id"', 'name="reorder_level"', 'name="item_type"',
              'name="supplier_code"', 'name="income_account_id"', "60.00", "SUP-W-1"):
        assert f not in page, f
    assert "set by an administrator" in page and 'name="sell_price"' in page
    r = p.post(f"/inventory/{w}/edit", data=dict(form, name="Widget Mk2", buy_price="1.00", reorder_level="0",
                                                 supplier_code="HACK", item_type="other", income_account_id="",
                                                 reorder_up_to=""))
    assert r.status_code == 302
    now = q(nz, "SELECT name, buy_price, reorder_level, reorder_up_to, supplier_id, supplier_code, item_type,"
                " income_account_id FROM items WHERE id=?", w)[0]
    assert tuple(now) == ("Widget Mk2", 6000, 10, 40, sup, "SUP-W-1", "stock", item["income_account_id"])
    # the list, the item page and the variants CSV carry no costs for them
    lst = p.get("/inventory/").get_data(as_text=True)
    assert "Avg cost" not in lst and "Inventory value" not in lst and "Widget Mk2" in lst
    assert "Avg cost" in a.get("/inventory/").get_data(as_text=True)
    view = p.get(f"/inventory/{w}").get_data(as_text=True)
    assert "Average cost" not in view and "Unit cost" not in view
    assert "Average cost" in a.get(f"/inventory/{w}").get_data(as_text=True)
    # a new product made by them starts at the business's defaults (no cost, no reorder level)
    r = p.post("/inventory/new", data={"sku": "N1", "name": "Synthetic Beanie", "is_sold": "1", "sell_price": "20",
                                       "buy_price": "999", "reorder_level": "50",
                                       "sale_tax_code_id": item["sale_tax_code_id"]})
    assert r.status_code == 302
    n = q(nz, "SELECT buy_price, reorder_level, income_account_id FROM items WHERE sku='N1'")[0]
    assert n[0] == 0 and n[1] == 0 and n[2] is not None
    # the till's product list never carries cost or supplier
    till = a.get("/pos/").get_data(as_text=True)
    assert "SUP-W-1" not in till and "buy_price" not in till


def test_location_reorder_levels_are_for_administrators_only(nz):
    nz["admin"].post("/inventory/locations", data={"new_name": "Branch"})
    br = q(nz, "SELECT id FROM stock_locations WHERE name='Branch'")[0][0]
    p = _stock_staff(nz)
    page = p.get(f"/inventory/locations/{br}").get_data(as_text=True)
    assert "level_" not in page and "set by an administrator" in page
    p.post(f"/inventory/locations/{br}", data={f"level_{nz['w']}": "5"})
    assert q(nz, "SELECT COUNT(*) FROM location_levels")[0][0] == 0
    nz["admin"].post(f"/inventory/locations/{br}", data={f"level_{nz['w']}": "5"})
    assert q(nz, "SELECT reorder_level FROM location_levels")[0][0] == 5


def test_barcodes_unique_generated_and_scanned_at_the_till(nz):
    from riyeser import barcodes as BC
    a = nz["admin"]
    with nz["app"].app_context():
        db = get_db()
        tc = db.execute("SELECT sale_tax_code_id FROM items WHERE id=?", (nz["w"],)).fetchone()[0]
        mug = db.execute("INSERT INTO items (sku, name, is_sold, sell_price, sale_tax_code_id, barcodes) VALUES"
                         " ('M1','Synthetic Mug',1,1000,?,'9300000000017')", (tc,)).lastrowid
        db.commit()
    # the same barcode on another product is refused on the product page
    item = q(nz, "SELECT * FROM items WHERE id=?", nz["w"])[0]
    r = a.post(f"/inventory/{nz['w']}/edit", data={"sku": "W100", "name": "Widget", "is_sold": "1",
                                                    "sell_price": "100", "barcodes": "9300000000017",
                                                    "sale_tax_code_id": item["sale_tax_code_id"], "active": "1",
                                                    "is_inventoried": "1"}, follow_redirects=True)
    assert "already on M1" in r.get_data(as_text=True)
    assert q(nz, "SELECT barcodes FROM items WHERE id=?", nz["w"])[0][0] is None
    # one product's own barcode from its page
    page = a.get(f"/inventory/{nz['w']}/edit").get_data(as_text=True)
    assert "Make a barcode" in page and "Print a label" in page
    a.post(f"/inventory/{nz['w']}/barcode")
    code = q(nz, "SELECT barcodes FROM items WHERE id=?", nz["w"])[0][0]
    assert BC.is_ean13(code) and code.startswith("20")
    assert q(nz, "SELECT barcodes FROM items WHERE id=?", mug)[0][0] == "9300000000017"
    assert f'"{code}"' in a.get("/pos/").get_data(as_text=True)                 # the till scans it
    # every product without one, at once
    with nz["app"].app_context():
        db = get_db()
        db.execute("INSERT INTO items (sku, name, is_sold, sell_price) VALUES ('C1','Synthetic Cap',1,500)")
        db.commit()
    page = a.get("/inventory/labels").get_data(as_text=True)
    assert "1 product has no barcode" in page and "Make barcodes" in page
    r = a.post("/inventory/labels/barcodes", follow_redirects=True)
    assert "1 product now has a barcode" in r.get_data(as_text=True)
    codes = [r[0] for r in q(nz, "SELECT barcodes FROM items")]
    assert len(set(codes)) == len(codes) and all(codes)
    assert "Every product already has a barcode" in a.post("/inventory/labels/barcodes",
                                                           follow_redirects=True).get_data(as_text=True)


def test_label_sheets_and_rolls(nz):
    a, w = nz["admin"], nz["w"]
    a.post(f"/inventory/{w}/barcode")
    code = q(nz, "SELECT barcodes FROM items WHERE id=?", w)[0][0]
    sheet = a.get(f"/inventory/labels/sheet?size=a4-24&skip=4&show=name,price,barcode&items={w}x3").get_data(as_text=True)
    assert sheet.count('class="lb"') == 3 and sheet.count("<svg") == 3 and "$115.00" in sheet and code in sheet
    assert "size:A4" in sheet and "repeat(3,63.5mm)" in sheet and sheet.count("<div></div>") == 4
    assert "onload" not in sheet
    assert "window.print()" in a.get(f"/inventory/labels/sheet?items={w}x1&print=1").get_data(as_text=True)
    roll = a.get(f"/inventory/labels/sheet?size=roll-58&show=name,price&items={w}x2").get_data(as_text=True)
    assert "size:58mm auto" in roll and roll.count('class="pg"') == 2 and "<svg" not in roll
    many = a.get(f"/inventory/labels/sheet?size=a4-65&items={w}x70").get_data(as_text=True)
    assert many.count('class="pg"') == 2 and many.count('class="lb"') == 70
    assert "No labels chosen" in a.get("/inventory/labels/sheet").get_data(as_text=True)
    # Stock & products staff can print labels; a cashier (no Products access) can't open them
    p = _stock_staff(nz)
    assert p.get("/inventory/labels").status_code == 200
    cash, _ = staff(nz, "tevita", "cashier")
    assert cash.get("/inventory/labels").status_code == 302
    # making barcodes needs Stock: Add & edit
    ro, _ = staff(nz, "alex", "readonly")
    with nz["app"].app_context():
        db = get_db()
        db.execute("INSERT INTO items (sku, name, is_sold, sell_price) VALUES ('C2','Synthetic Scarf',1,500)")
        db.commit()
    ro.post("/inventory/labels/barcodes")
    assert q(nz, "SELECT barcodes FROM items WHERE sku='C2'")[0][0] is None


def test_code128_and_ean13_encoding():
    from riyeser import barcodes as BC
    assert len(BC.CODE128) == 107 and len(set(BC.CODE128)) == 107
    assert all(sum(map(int, p)) == 11 for p in BC.CODE128[:106]) and sum(map(int, BC.CODE128[106])) == 13
    assert BC.code128_values("AB-1") == [104, 33, 34, 13, 17, (104 + 33 + 68 + 39 + 68) % 103, 106]
    assert BC.code128_values("123456") == [105, 12, 34, 56, (105 + 12 + 68 + 168) % 103, 106]
    assert BC.ean_check_digit("400638133393") == "1" and BC.is_ean13("4006381333931")
    bars = BC.ean13_modules("4006381333931")
    assert len(bars) == 95 and bars[:3] == "101" and bars[45:50] == "01010" and bars[-3:] == "101"
    a, b = BC.new_ean13(7), BC.new_ean13(8)
    assert a.startswith("20") and BC.is_ean13(a) and a != b and BC.new_ean13(7, taken={a}) != a
    assert BC.svg("4006381333931").startswith("<svg") and BC.svg("café") == ""


def test_code128_and_ean13_bars_match_reportlab():
    """ReportLab's own tables, where it is installed (the desktop build doesn't need it)."""
    import pytest
    pytest.importorskip("reportlab")
    from riyeser import barcodes as BC
    import reportlab.graphics.barcode.code128 as rl
    for v in range(107):
        assert "".join(str(ord(ch.lower()) - 96) for ch in rl._patterns[v]) == BC.CODE128[v]
    bars = BC.ean13_modules("4006381333931")
    from reportlab.graphics.barcode.eanbc import Ean13BarcodeWidget
    wdg = Ean13BarcodeWidget("4006381333931")
    left = []
    wdg._encode_left("4006381333931", left.append)
    assert bars[3:45] == "".join(left) and bars[50:92] == "".join(wdg._right[int(ch)] for ch in "333931")
