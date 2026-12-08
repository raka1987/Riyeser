"""Owner, 9 Dec 2026: the reference POS's inventory and report features in Riyeser POS, and the owner's own request:
"low stock should be able to set a value and pick items or category and it brings up a report. with those items we
should be able to open to view and order or amend if required. stocktake ... by item type category. have a stock on
hand figure and a blank box to correct the actual amount. stock take should also be downloadable to csv or printable.
both should be able to upload and download as required so staff can do a physical count without having to close off
pos". Synthetic data (the NZ shop from test_pos_p51_fixtures: a Widget, 120 on hand, cost $60)."""
import io
import re

from riyeser.db import get_db
from riyeser import categories as CAT, stock_ledger as SL
from tests.test_pos_p51_fixtures import nz, q, sell, books_ok, figures, TODAY  # noqa: F401


def _add(s, sku, name, cat, qty, level=0, cost=1000, price=2500):
    """A stocked product with opening stock bought in (so it has a cost and a ledger)."""
    from riyeser import ledger as L
    with s["app"].app_context():
        db = get_db()
        w = db.execute("SELECT * FROM items WHERE id=?", (s["w"],)).fetchone()
        iid = db.execute("INSERT INTO items (sku, name, is_inventoried, is_sold, is_bought, income_account_id,"
                         " expense_account_id, asset_account_id, sell_price, buy_price, sale_tax_code_id, category,"
                         " reorder_level, active) VALUES (?,?,1,1,1,?,?,?,?,?,?,?,?,1)",
                         (sku, name, w["income_account_id"], w["expense_account_id"], w["asset_account_id"], price,
                          cost, w["sale_tax_code_id"], cat, level)).lastrowid
        if qty:
            sup = db.execute("SELECT id FROM contacts WHERE kind='supplier'").fetchone()[0]
            zer = db.execute("SELECT id FROM tax_codes WHERE code='ZER'").fetchone()[0]
            L.save_document(db, "purchase", dict(contact_id=sup, date=TODAY),
                            [dict(item_id=iid, qty=qty, unit_price=cost, tax_code_id=zer)], "open")
        db.commit()
        return iid


def _cats(s):
    with s["app"].app_context():
        db = get_db()
        for n in ("Drinks", "Hot drinks", "Snacks"):
            CAT.add(db, n)
        CAT.set_parent(db, "Hot drinks", "Drinks")
        db.commit()


def _shop(s):
    _cats(s)
    return dict(cola=_add(s, "COLA", "Cola", "Drinks", 4, level=6),
                tea=_add(s, "TEA", "Tea bags", "Hot drinks", 3, level=2),
                chips=_add(s, "CHIP", "Chips", "Snacks", 8, level=5))


def _text(r):
    return r.get_data(as_text=True)


def _low(a, qs=""):
    """The low stock report's table only (the product picker above it lists every product)."""
    page = _text(a.get("/inventory/low-stock" + qs))
    return page[page.index('class="tbl low-tbl"'):] if 'class="tbl low-tbl"' in page else ""


# ------------------------------------------------------------ low stock: a value, categories, products
def test_low_stock_report_by_value_category_and_products(nz):
    p = _shop(nz)
    a = nz["admin"]
    page = _low(a)                                              # each product's reorder level: Cola 4 <= 6 only
    assert "COLA" in page and "CHIP" not in page and "TEA" not in page
    page = _low(a, "?mode=value&upto=8")
    assert "CHIP" in page and "COLA" in page and "TEA" in page and "W100" not in page
    assert "8 or fewer" in _text(a.get("/inventory/low-stock?mode=value&upto=8"))
    page = _low(a, "?mode=value&upto=8&c=Drinks")                # Drinks includes Hot drinks
    assert "COLA" in page and "TEA" in page and "CHIP" not in page
    page = _low(a, f"?mode=value&upto=200&i={nz['w']}&i={p['chips']}")
    assert "W100" in page and "CHIP" in page and "COLA" not in page
    csv = _text(a.get("/inventory/low-stock?mode=value&upto=8&c=Snacks&format=csv"))
    assert csv.startswith("﻿SKU,Name,Category,On hand") and "CHIP,Chips,Snacks,8" in csv and "COLA" not in csv
    pr = _text(a.get("/inventory/low-stock?mode=value&upto=8&format=print"))
    assert "Products with 8 or fewer on hand" in pr and "Chips" in pr and 'class="tnav"' not in pr
    assert "SKU,Reorder level" in _text(a.get("/inventory/low-stock?template=1"))


def test_low_stock_orders_from_pos_stay_in_the_back_office(nz):
    p = _shop(nz)
    a = nz["admin"]
    sup = q(nz, "SELECT id FROM contacts WHERE kind='supplier'")[0][0]
    page = _text(a.get("/inventory/low-stock"))
    assert 'name="pick"' in page and "Order these" in page        # POS can order now
    r = a.post("/inventory/low-stock/order", data={"pick": [p["cola"]], f"qty_{p['cola']}": "10",
                                                   f"supplier_{p['cola']}": sup})
    # POS has its own Purchases screens now (9 Dec 2026): the order opens there, still in the back office
    assert r.status_code == 302 and "/pos/purchases" in r.headers["Location"]
    po = q(nz, "SELECT d.id, d.status, l.qty FROM documents d JOIN document_lines l ON l.document_id=d.id"
               " WHERE d.side='purchase' AND d.status='order'")
    assert len(po) == 1 and po[0]["qty"] == 10
    sheet = _text(a.get(r.headers["Location"]))
    assert "Purchase order" in sheet and "Cola" in sheet and 'class="tnav"' not in sheet
    assert q(nz, "SELECT qty_on_hand FROM items WHERE id=?", p["cola"])[0][0] == 4   # ordering changes no stock
    books_ok(nz)


def test_reorder_levels_upload_previews_and_refuses_a_bad_file(nz):
    p = _shop(nz)
    a = nz["admin"]
    bad = "SKU,Reorder level,Reorder up to,Supplier\r\nCOLA,abc,,\r\nNOPE,3,,\r\nCHIP,4,,\r\n"
    page = _text(a.post("/inventory/low-stock/upload", data={"file": (io.BytesIO(bad.encode()), "r.csv")},
                        content_type="multipart/form-data"))
    assert "Row 2" in page and "Row 3" in page and "Nothing was saved" in page
    assert q(nz, "SELECT reorder_level FROM items WHERE id=?", p["chips"])[0][0] == 5     # nothing saved
    good = "SKU,Reorder level,Reorder up to,Supplier\r\nCOLA,3,12,Synthetic Supplier NZ\r\nCHIP,,,\r\n"
    page = _text(a.post("/inventory/low-stock/upload", data={"file": (io.BytesIO(good.encode()), "r.csv")},
                        content_type="multipart/form-data"))
    assert "reorder level 6 → 3" in page and "No change" in page
    text = re.search(r'name="text" value="([^"]*)"', page).group(1).replace("&#13;", "\r").replace("&#10;", "\n")
    a.post("/inventory/low-stock/upload", data={"text": good, "confirm": "1"})
    r = q(nz, "SELECT reorder_level, reorder_up_to, supplier_id FROM items WHERE id=?", p["cola"])[0]
    assert (r[0], r[1]) == (3, 12) and r[2] is not None and text


# ------------------------------------------------------------ stocktake by category, draft, CSV, print, upload
def _start(c, qs=""):
    page = _text(c.get("/inventory/count" + qs))
    return int(re.search(r'name="stocktake_id" value="(\d+)"', page).group(1)), page


def test_stocktake_by_category_with_on_hand_and_blank_counts(nz):
    p = _shop(nz)
    a = nz["admin"]
    sid, page = _start(a, "?c=Drinks")
    assert "Cola" in page and "Tea bags" in page and "Chips" not in page and "Widget" not in page
    assert f'name="count_{p["cola"]}"' in page and "Difference" in page
    csv = _text(a.get("/inventory/count?c=Drinks&format=csv"))
    assert csv.splitlines()[0] == "﻿SKU,Name,Category,Barcode,On hand,Counted,Reason"
    assert "COLA,Cola,Drinks,,4,," in csv and "CHIP" not in csv
    pr = _text(a.get("/inventory/count?c=Drinks&format=print&blank=1"))
    assert "Stocktake count sheet" in pr and pr.count('class="box"') == 2 and "Sales can carry on" in pr


def test_stocktake_draft_then_finish_later(nz):
    p = _shop(nz)
    a = nz["admin"]
    sid, _ = _start(a, "?c=Drinks")
    a.post("/inventory/count", data={"stocktake_id": sid, "c": "Drinks", f"count_{p['cola']}": "5", "draft": "1",
                                     "date": TODAY})
    assert q(nz, "SELECT status FROM stocktakes WHERE id=?", sid)[0][0] == "counting"
    assert q(nz, "SELECT qty_on_hand FROM items WHERE id=?", p["cola"])[0][0] == 4       # nothing changed yet
    sid2, page = _start(a, "?c=Drinks")
    assert sid2 == sid and re.search(rf'name="count_{p["cola"]}"[^>]*value="5"', page)      # the draft comes back
    a.post("/inventory/count", data={"stocktake_id": sid, "c": "Drinks", f"count_{p['tea']}": "3", "date": TODAY})
    assert q(nz, "SELECT status FROM stocktakes WHERE id=?", sid)[0][0] == "approved"
    assert q(nz, "SELECT qty_on_hand FROM items WHERE id=?", p["cola"])[0][0] == 5        # the draft's count posted
    books_ok(nz)


def test_stocktake_upload_names_bad_rows_and_loads_good_ones(nz):
    p = _shop(nz)
    a = nz["admin"]
    sid, _ = _start(a, "?c=Drinks")
    bad = "SKU,Counted,Reason\r\nCOLA,x,\r\nCHIP,3,\r\n"
    r = a.post("/inventory/count/upload", data={"c": "Drinks", "file": (io.BytesIO(bad.encode()), "c.csv")},
               content_type="multipart/form-data", follow_redirects=True)
    page = _text(r)
    assert "Nothing was loaded" in page and "Row 2" in page and "Row 3" in page and "isn" in page
    assert q(nz, "SELECT COUNT(*) FROM stocktake_lines WHERE stocktake_id=?", sid)[0][0] == 0
    good = "SKU,Counted,Reason\r\nCOLA,7,Not recorded when received\r\nTEA,,\r\n"
    page = _text(a.post("/inventory/count/upload", data={"c": "Drinks", "file": (io.BytesIO(good.encode()), "c.csv")},
                        content_type="multipart/form-data", follow_redirects=True))
    assert "1 count loaded" in page and 'value="7"' in page
    a.post("/inventory/count", data={"stocktake_id": sid, "c": "Drinks", "date": TODAY})
    assert q(nz, "SELECT qty_on_hand FROM items WHERE id=?", p["cola"])[0][0] == 7
    assert q(nz, "SELECT reason FROM stocktake_lines WHERE stocktake_id=? AND item_id=?", sid, p["cola"])[0][0] == \
        "Not recorded when received"


def test_a_sale_during_the_count_is_not_lost(nz):
    """Count without closing the till: 120 Widgets when counting starts, 3 sold meanwhile, 118 counted (the count
    was of the shelf before those 3 went) -> 115, not 118."""
    a = nz["admin"]
    sid, page = _start(a, "?c=Gadgets")
    assert "sales made meanwhile still count" in page
    assert sell(nz, [{"item_id": nz["w"], "qty": 3}])["ok"]
    csv = _text(a.get("/inventory/count?c=Gadgets&format=csv"))
    assert "W100,Widget,Gadgets,,120," in csv                     # the sheet still shows what was there at the start
    up = "SKU,Counted\r\nW100,118\r\n"
    a.post("/inventory/count/upload", data={"c": "Gadgets", "file": (io.BytesIO(up.encode()), "c.csv")},
           content_type="multipart/form-data")
    a.post("/inventory/count", data={"stocktake_id": sid, "c": "Gadgets", "date": TODAY})
    assert q(nz, "SELECT qty_on_hand FROM items WHERE id=?", nz["w"])[0][0] == 115
    books_ok(nz)


def test_a_whole_count_of_one_category_needs_only_that_category(nz):
    p = _shop(nz)
    a = nz["admin"]
    sid, _ = _start(a, "?c=Snacks")
    a.post("/inventory/count", data={"stocktake_id": sid, "c": "Snacks", "scope": "full", f"count_{p['chips']}": "8",
                                     "date": TODAY})
    assert q(nz, "SELECT status, scope FROM stocktakes WHERE id=?", sid)[0][:] == ("approved", "full")


# ------------------------------------------------------------ the stock ledger
def test_the_ledger_adds_up_with_kinds_reasons_and_running_balance(nz):
    a = nz["admin"]
    from tests.test_pos_p51_fixtures import biz_today
    assert sell(nz, [{"item_id": nz["w"], "qty": 2}])["ok"]
    with nz["app"].app_context():
        day = biz_today(get_db())          # the business's date (NZ): the sale is dated on it too
    a.post(f"/inventory/{nz['w']}/adjust", data={"qty": "-1", "date": day, "reason": "Damaged", "memo": "dropped"})
    with nz["app"].app_context():
        rows, s = SL.ledger(get_db(), nz["w"])
        assert SL.reconcile_all(get_db()) == []
    assert s["matches"] and s["on_hand"] == 117
    assert [(r["kind"], r["qty"], r["balance"]) for r in reversed(rows)] == [("purchase", 120, 120), ("sale", -2, 118),
                                                                             ("adjustment", -1, 117)]
    assert rows[0]["memo"].startswith("Damaged: dropped") and rows[1]["who"]
    page = _text(a.get(f"/inventory/{nz['w']}/ledger"))
    assert "The ledger adds up to this" in page and "Purchase (received)" in page
    assert "Sale" in _text(a.get(f"/inventory/{nz['w']}/ledger?kind=sale")) and \
        "Damaged" not in _text(a.get(f"/inventory/{nz['w']}/ledger?kind=sale"))
    csv = _text(a.get(f"/inventory/{nz['w']}/ledger?format=csv"))
    assert csv.splitlines()[0] == "﻿Date,Kind,Qty,Balance,Reference,Details,Who,Location" and ",Sale,-2,118," in csv
    assert "Full stock ledger" in _text(a.get(f"/inventory/{nz['w']}"))


# ------------------------------------------------------------ reports: trends, product performance, stock value
def test_reports_match_the_z_report_figures(nz):
    p = _shop(nz)
    a = nz["admin"]
    assert sell(nz, [{"item_id": nz["w"], "qty": 2}])["ok"]
    assert sell(nz, [{"item_id": p["chips"], "qty": 1}])["ok"]
    fig = figures(nz)["totals"]
    from riyeser.views import pos_more_reports as M
    with nz["app"].test_request_context():
        from flask import g
        db = get_db()
        g.company = db.execute("SELECT * FROM company WHERE id=1").fetchone()
        from tests.test_pos_p51_fixtures import biz_today
        day = biz_today(db)
        t = M.trends_data(db, day, day, "day")
        pr = M.products_data(db, day, day)
        sv = M.stock_value_data(db)
    assert t["total"] == fig["net"] and t["count"] == fig["count"] == 2
    assert sum(r["net"] for r in pr["rows"]) == fig["net"]
    w = next(r for r in pr["rows"] if r["item_id"] == nz["w"])
    assert w["cost"] == 12000 and w["ex_tax"] == 20000 and w["margin"] == 8000       # 2 x $100 ex, cost 2 x $60
    assert any(u["id"] == p["cola"] for u in pr["unsold"])                          # sold nothing: the slowest
    assert sv["at_cost"] == 118 * 6000 + 4 * 1000 + 3 * 1000 + 7 * 1000
    assert {c["name"] for c in sv["rows"]} >= {"Gadgets", "Drinks", "Hot drinks", "Snacks"}
    for url in ("/pos/reports/trends", "/pos/reports/products", "/pos/reports/stock-value"):
        page = _text(a.get(url))
        assert "Download CSV" in page and 'class="tnav"' not in page
    assert _text(a.get("/pos/reports/trends?format=csv")).startswith("﻿Day,Sales,Number of sales")
    assert "W100,Widget,Gadgets,2," in _text(a.get("/pos/reports/products?format=csv"))
    assert "COLA,Cola,Drinks,4," in _text(a.get("/pos/reports/stock-value?format=csv"))
    side = _text(a.get("/pos/reports/trends"))
    assert "/pos/reports/products" in side and "/pos/reports/stock-value" in side


def test_reports_are_for_administrators_and_stay_in_the_back_office(nz):
    a = nz["admin"]
    from riyeser import perms
    levels = dict(perms.PRESETS["stock_staff"][1])
    a.post("/users/save", data={"username": "kim", "password": "pw-synthetic1", "preset": "stock_staff",
                                "full_name": "Kim", **{f"perm_{k}": v for k, v in levels.items()}})
    kim = nz["app"].test_client()
    kim.post("/login", data={"username": "kim", "password": "pw-synthetic1"})
    r = kim.get("/pos/reports/trends")
    assert r.status_code == 302 and "/pos" not in r.headers["Location"]      # the back office, never the till
