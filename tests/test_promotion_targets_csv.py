"""Promotions for several categories and products, and promotions as a CSV file (owner, 8 Dec 2026: "select a
category then the items, and add more", "download and upload a CSV file so they can do bulk entry", "any CSV file that
can be uploaded: give the customer the option to download a template"). Synthetic data only."""
import csv
import io
import json
import re
import shutil
import subprocess
from datetime import datetime
from pathlib import Path

import pytest

from riyeser import pos_promos as PR, csv_templates, categories as C
from riyeser.db import get_db
from tests.test_pos_pins import shop, books_ok  # noqa: F401  (the fixture)
from tests.test_pos_gaps import q, promo, sell, second_item, TEA
from tests.test_pos_quantity_promos import P, L, totals, FRI

ROOT = Path(__file__).resolve().parent.parent


# ------------------------------------------------------------ the engine
def test_a_promotion_for_some_of_a_category_and_a_whole_other_one():
    tg = [dict(k="item", v=1), dict(k="item", v=2), dict(k="category", v="Desserts")]
    hh = P(name="Happy hour", kind="fixed", value=300, scope="list", targets=tg)
    lines = [L(1, 2, 450), L(2, 1, 500), L(3, 1, 450),              # flat white x2, latte, long black (not ticked)
             L(7, 1, 650, "Desserts"), L(8, 1, 900, "Mains")]
    assert totals([hh], lines) == ([600, 300, 450, 300, 900], ["Happy hour", "Happy hour", None, "Happy hour", None])
    # a variant counts through its product; a sub-category through its main category; capitals don't matter
    assert PR._fits(hh, L(44, 1, 450, parent_id=2)) and PR._fits(hh, dict(L(9, category="Cakes"),
                                                                           category_parent="desserts"))
    assert not PR._fits(hh, L(9, category="Dessert wine"))


def test_a_quantity_deal_across_its_categories_and_products():
    tg = [dict(k="category", v="Coffee"), dict(k="item", v=7)]
    deal = P(name="Any 3, cheapest free", value=100, scope="list", targets=tg, qty_mode="next", qty_buy=2, qty_get=1)
    lines = [L(1, 1, 500), L(7, 1, 300, "Desserts"), L(9, 1, 200, "Mains"), L(2, 1, 450)]
    assert totals([deal], lines) == ([500, 0, 200, 450], [None, "Any 3, cheapest free", None, None])


def test_promotions_made_before_still_work_without_any_targets():
    old_cat = P(name="Old", kind="amount", value=100, scope="category", category="Coffee")
    old_item = P(id=2, name="Old item", value=50, scope="item", item_id=9)
    assert PR.as_json(_row(old_cat), None)["targets"] == [dict(k="category", v="Coffee")]
    assert PR.as_json(_row(old_item), [])["targets"] == [dict(k="item", v=9)]
    assert totals([old_cat, old_item], [L(1, 1, 450), L(9, 2, 400, "Food")])[0] == [350, 400]


def _row(p):
    r = dict(p, start_date=p["start"], end_date=p["end"])
    r["days"] = json.dumps(p["days"]) if p["days"] else None
    return r


# ------------------------------------------------------------ the screen
def _cats(shop):
    """Drinks (Tea) with a sub-category Hot drinks (Chai), Food (Scone, Muffin)."""
    scone = second_item(shop, "Scone", 550, "Food")
    muffin = second_item(shop, "Muffin", 600, "Food")
    chai = second_item(shop, "Chai", 480, "Hot drinks")
    with shop["app"].app_context():
        db = get_db()
        have = {n.lower() for n in C.names(db)}
        for n in ("Drinks", "Food", "Hot drinks"):
            if n.lower() not in have:     # a product's category may already have made it
                C.add(db, n)
        C.set_parent(db, "Hot drinks", "Drinks")
        db.commit()
    return scone, muffin, chai


def test_choose_several_categories_and_products_on_the_screen(shop):
    c = shop["admin"]
    scone, muffin, chai = _cats(shop)
    page = c.get("/pos/promotions?new=1").get_data(as_text=True)
    for bit in ("Applies to", "+ Add another category or product", "Download CSV", "Upload CSV", "Download a template",
                'id="psave"', ">Deal<", "Example"):
        assert bit in page, bit
    r = promo(c, name="Morning tea", kind="fixed", value="4.00", scope="list",
              target=["category:drinks", f"item:{scone}"]).get_data(as_text=True)
    assert "Morning tea saved" in r and "Drinks, Scone" in r
    p = q(shop, "SELECT * FROM pos_promotions")[0]
    assert p["scope"] == "list" and p["category"] is None and p["item_id"] is None
    assert [tuple(x) for x in q(shop, "SELECT kind, value FROM pos_promo_targets ORDER BY id")] == \
        [("category", "Drinks"), ("item", str(scone))]
    # the till knows them, and sells by them: tea and chai (a sub-category of Drinks) and the scone at $4.00 each
    # (never dearer than their own price), the muffin at its own price ($6.00 + 10% GST)
    till = c.get("/pos/").get_data(as_text=True)
    assert '"targets": [{"k": "category", "v": "Drinks"}, {"k": "item", "v": %d}]' % scone in till
    d = sell(c, [{"item_id": shop["tea"], "qty": 1}, {"item_id": chai, "qty": 1}, {"item_id": scone, "qty": 2},
                 {"item_id": muffin, "qty": 1}]).get_json()
    assert d["ok"] and d["total"] == TEA + 400 + 800 + 660, d
    books_ok(shop)
    # changing it: the editor starts with what it is for
    edit = c.get(f"/pos/promotions?edit={p['id']}").get_data(as_text=True)
    assert "<h1>Morning tea</h1>" in edit
    start = json.loads(re.search(r"START=(\[.*?\]),DAYS", edit).group(1))
    assert start == [dict(k="category", v="Drinks"), dict(k="item", v=scone)]
    # one target is kept the way promotions were before; nothing chosen, or something not here, says so
    promo(c, id=p["id"], name="Morning tea", kind="fixed", value="4.00", scope="list", target=[f"item:{muffin}"])
    p = q(shop, "SELECT * FROM pos_promotions")[0]
    assert (p["scope"], p["item_id"]) == ("item", muffin) and q(shop, "SELECT COUNT(*) FROM pos_promo_targets")[0][0] == 1
    assert "at least one category or product" in promo(c, name="X", scope="list").get_data(as_text=True)
    assert "no category called Cakes" in promo(c, name="X", scope="list", target=["category:Cakes"]).get_data(as_text=True)
    assert "no product 99999" in promo(c, name="X", scope="list", target=["item:99999"]).get_data(as_text=True)
    # the whole sale has no targets
    promo(c, id=p["id"], name="Morning tea", value="10", scope="sale", target=[f"item:{muffin}"])
    assert q(shop, "SELECT COUNT(*) FROM pos_promo_targets")[0][0] == 0


def test_renaming_or_removing_a_category_keeps_its_promotions_right(shop):
    c = shop["admin"]
    scone, muffin, chai = _cats(shop)
    promo(c, name="Cakes", value="10", scope="list", target=["category:Food", "category:Drinks"])
    with shop["app"].app_context():
        db = get_db()
        C.rename(db, "Food", "Bakery")
        C.add(db, "Empty")
        db.commit()
    promo(c, name="Nothing", value="10", scope="list", target=["category:Empty", "item:%d" % scone])
    with shop["app"].app_context():
        db = get_db()
        C.remove(db, "Empty")
        db.commit()
    vals = sorted(r[0] for r in q(shop, "SELECT value FROM pos_promo_targets WHERE kind='category'"))
    assert vals == ["Bakery", "Drinks"]


def test_removing_a_promotion_removes_its_targets(shop):
    c = shop["admin"]
    scone, muffin, chai = _cats(shop)
    promo(c, name="Two", value="10", scope="list", target=["category:Food", f"item:{chai}"])
    pid = q(shop, "SELECT id FROM pos_promotions")[0][0]
    c.post("/pos/promotions", data={"what": "delete", "id": pid})
    assert q(shop, "SELECT COUNT(*) FROM pos_promo_targets")[0][0] == 0


# ------------------------------------------------------------ promotions as a CSV file
def _upload(c, text, go=False):
    data = {"csv_text": text}
    if go:
        data["go"] = "1"
    return c.post("/pos/promotions/import", data=data, follow_redirects=True).get_data(as_text=True)


def test_download_change_and_upload_promotions(shop):
    c = shop["admin"]
    scone, muffin, chai = _cats(shop)
    promo(c, name="Morning tea", kind="fixed", value="4.00", scope="list", target=["category:Drinks", f"item:{scone}"],
          days=["0", "1", "2", "3", "4"], time_from="09:00", time_to="11:00")
    promo(c, name="Buy 2 muffins", scope="item", item_id=muffin, qty_mode="next", qty_buy="2", qty_get="1",
          get_off="free")
    r = c.get("/pos/promotions/export.csv")
    assert r.mimetype == "text/csv" and "attachment" in r.headers["Content-Disposition"]
    text = r.get_data(as_text=True)
    rows = list(csv.DictReader(io.StringIO(text.lstrip("﻿"))))
    assert rows[0]["Applies to"] == "Category:Drinks|Item:SCO" and rows[0]["Days"] == "Mon,Tue,Wed,Thu,Fri"
    assert (rows[1]["Buy"], rows[1]["Get"], rows[1]["Value"]) == ("2", "1", "100")
    # uploading it again as it is changes nothing
    before = [tuple(r) for r in q(shop, "SELECT * FROM pos_promotions ORDER BY id")]
    page = _upload(c, text)
    assert "0 new, 2 to change" in page and "Import 2 promotions" in page
    assert "Promotions imported: 0 new, 2 changed." in _upload(c, text, go=True)
    assert [tuple(r) for r in q(shop, "SELECT * FROM pos_promotions ORDER BY id")] == before
    # a new one with Australian dates and a range of days, and a change to the first
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=list(rows[0]))
    w.writeheader()
    rows[0]["Value"] = "3.50"
    w.writerow(rows[0])
    w.writerow(dict({k: "" for k in rows[0]}, Name="Christmas", Kind="Percentage off", Value="15",
                    **{"Applies to": "Category:Food|Item:Chai", "Starts": "20/12/2026", "Ends": "24/12/2026",
                       "Days": "Mon-Fri", "Active": "no"}))
    page = _upload(c, out.getvalue())
    assert "1 new, 1 to change" in page
    assert q(shop, "SELECT COUNT(*) FROM pos_promotions")[0][0] == 2          # checking saves nothing
    _upload(c, out.getvalue(), go=True)
    xm = q(shop, "SELECT * FROM pos_promotions WHERE name='Christmas'")[0]
    assert (xm["kind"], xm["value"], xm["start_date"], xm["end_date"], json.loads(xm["days"]), xm["active"]) == \
        ("percent", 15, "2026-12-20", "2026-12-24", [0, 1, 2, 3, 4], 0)
    assert [tuple(r) for r in q(shop, "SELECT kind, value FROM pos_promo_targets WHERE promo_id=? ORDER BY id",
                                xm["id"])] == [("category", "Food"), ("item", str(chai))]
    assert q(shop, "SELECT value FROM pos_promotions WHERE name='Morning tea'")[0][0] == 350


def test_a_file_with_a_problem_imports_nothing_and_says_which_row(shop):
    c = shop["admin"]
    _cats(shop)
    text = ("Name,Kind,Value,Applies to,Days,Code\r\n"
            "Good one,percent,10,Everything,,\r\n"
            "Bad one,percent,150,Category:Food,,\r\n"
            "Nowhere,amount,1,Category:Cakes,,\r\n"
            "Odd day,percent,5,Everything,Funday,\r\n"
            "Same code,percent,5,Everything,,ABC\r\n"
            "Same code again,percent,5,Everything,,abc\r\n")
    page = _upload(c, text, go=True)
    assert "rows to fix first" in page and "Nothing was imported" in page
    for bit in ("Row 3: A percentage off is between 1 and 100", "Row 4: There", "Cakes", "Row 5: Days: funday",
                "Row 7: The code ABC is also on row 6"):
        assert bit in page, bit
    assert q(shop, "SELECT COUNT(*) FROM pos_promotions")[0][0] == 0
    assert "headings" in _upload(c, "Kind,Value\r\npercent,10\r\n")
    assert "Only an owner or administrator" not in c.get("/pos/promotions/import").get_data(as_text=True)


# ------------------------------------------------------------ a template beside every CSV upload
UPLOADS = [("/pos/promotions/import", "promotions"), ("/inventory/import", "products"),
           ("/inventory/variants/import", "variants"), ("/contacts/customer/import", "customers"),
           ("/contacts/supplier/import", "suppliers"), ("/banking/feed", "bank")]


def test_every_csv_upload_offers_a_template_that_uploads_cleanly(shop):
    c = shop["admin"]
    _cats(shop)
    for url, key in UPLOADS:
        page = c.get(url)
        if page.status_code != 200:                 # a page this edition doesn't have
            continue
        html = page.get_data(as_text=True)
        assert "template=1" in html and re.search(r"[Dd]ownload a template", html), url
        r = c.get(url + "?template=1")
        assert r.status_code == 200 and r.mimetype == "text/csv", url
        assert csv_templates.TEMPLATES[key][0] in r.headers["Content-Disposition"], url
        head = next(csv.reader(io.StringIO(r.get_data(as_text=True).lstrip("﻿"))))
        assert head == csv_templates.TEMPLATES[key][1], url
    # the promotions template goes straight in
    assert "Promotions imported: 2 new, 0 changed." in _upload(c, csv_templates.text("promotions"), go=True)
    names = [r[0] for r in q(shop, "SELECT name FROM pos_promotions ORDER BY id")]
    assert names == ["Weekend 10% off", "Welcome $5 off"]


def test_every_template_is_read_by_its_own_import():
    from riyeser import product_import, promo_csv, bank_import, contact_tools
    for key, (name, head, rows) in csv_templates.TEMPLATES.items():
        assert name.startswith("riyeser-") and name.endswith("-template.csv") and rows, key
        assert all(len(r) == len(head) for r in rows), key
    assert [h for h in csv_templates.TEMPLATES["promotions"][1]] == promo_csv.COLUMNS
    assert csv_templates.TEMPLATES["variants"][1] == __import__("riyeser.views.variants", fromlist=["x"]).CSV_COLS
    text = csv_templates.text("promotions")
    assert text.startswith("﻿") and len(promo_csv.read(text)) == 2


def test_the_template_links_are_on_the_pages_of_every_program():
    for f, link in (("pos/promotions.html", "pos.promotions_import', template=1"),
                    ("pos/promotions_import.html", "pos.promotions_import', template=1"),
                    ("inventory/import.html", "inventory.import_products', template=1"),
                    ("inventory/variants_import.html", "inventory.variants_import', template=1"),
                    ("contacts/import.html", "contacts.import_csv', kind=kind, template=1"),
                    ("banking/feed.html", "banking.feed', template=1"),
                    ("estimate/price_list.html", "estimate.price_list', template=1")):
        assert link in (ROOT / "riyeser/templates" / f).read_text(encoding="utf-8"), f


# ------------------------------------------------------------ the till's copy of the rules
@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_the_till_matches_targets_the_same_way_as_the_server():
    js = (ROOT / "riyeser/templates/pos/front.html").read_text(encoding="utf-8")
    lc = re.search(r"const lc=v=>[^;]*;", js).group(0)
    fits = re.search(r"function promoFits\(p,l\)\{.*?return true;\}", js, re.S).group(0)
    items = {1: dict(pcat="Coffee", ptop=None), 2: dict(pcat="Coffee", ptop=None), 44: dict(pcat="Coffee", parent=2),
             7: dict(pcat="Desserts", ptop=None), 9: dict(pcat="Cakes", ptop="Desserts"), 8: dict(pcat="Mains")}
    promos = [dict(scope="list", targets=[dict(k="item", v=2), dict(k="category", v="desserts")]),
              dict(scope="category", category="Coffee"), dict(scope="item", item_id=7), dict(scope="sale")]
    prog = f"""const BYID={json.dumps(items)};{lc}{fits}
const P={json.dumps(promos)};const out=[];
for(const p of P)for(const id of [1,2,44,7,9,8])out.push(promoFits(p,{{id}}));
console.log(JSON.stringify(out));"""
    till = json.loads(subprocess.run(["node", "-e", prog], capture_output=True, text=True, check=True).stdout)
    server = []
    for p in promos:
        p = dict(dict(category=None, item_id=None), **p)
        if p["scope"] != "list" and p["scope"] != "sale":
            p["targets"] = PR.legacy_targets(p)
        for i in (1, 2, 44, 7, 9, 8):
            it = items[i]
            server.append(PR._fits(p, dict(item_id=i, parent_id=it.get("parent"), category=it.get("pcat"),
                                           category_parent=it.get("ptop"))))
    assert till == server
    assert till[:6] == [False, True, True, True, True, False]
