"""Quantity promotions and a fixed price (owner, 7 Dec 2026, from the Aronium comparison): "buy 2, get 1 free",
"3 or more: $2.00 off each", "coffee $3.00 during happy hour", the cheapest of mixed items free, a limit per sale,
and how they meet the promotions there were before (riyeser/pos_promos.py, the till's copy in pos/front.html)."""
import re
from datetime import datetime, timedelta

from riyeser import pos_promos as PR
from tests.test_pos_pins import shop, books_ok  # noqa: F401  (the fixture)
from tests.test_pos_gaps import q, promo, sell, second_item, TEA

FRI = datetime(2026, 11, 27, 15, 30)            # a Friday, 3:30 pm


def P(**kw):
    return dict(dict(id=kw.pop("id", 1), name="P", kind="percent", value=10, scope="sale", category=None, item_id=None,
                     start=None, end=None, days=[], time_from=None, time_to=None, code=None, qty_mode=None, qty_min=None,
                     qty_buy=None, qty_get=None, max_uses=None), **kw)


def L(item_id=1, qty=1, price=450, category="Coffee", parent_id=None, manual_pct=0):
    return dict(item_id=item_id, parent_id=parent_id, category=category, qty=qty, price=price, manual_pct=manual_pct)


def totals(promos, lines, now=FRI):
    out, whole = PR.price(promos, lines, now)
    return [x["total"] for x in out], [(x["promo"] or {}).get("name") for x in out]


# ------------------------------------------------------------ the engine
def test_a_fixed_price_only_during_its_hours():
    hh = P(name="Happy hour", kind="fixed", value=300, scope="category", category="Coffee", time_from="15:00",
           time_to="17:00")
    assert totals([hh], [L(qty=2)]) == ([600], ["Happy hour"])                     # 2 x 3.00 instead of 2 x 4.50
    assert totals([hh], [L(qty=2)], FRI.replace(hour=18)) == ([900], [None])       # after happy hour: full price
    assert totals([hh], [L(qty=1, price=250)]) == ([250], [None])                  # never dearer than its own price


def test_apply_to_all_once_they_buy_enough():
    three = P(name="3 or more", kind="amount", value=100, scope="category", category="Coffee", qty_mode="all", qty_min=3)
    assert totals([three], [L(qty=2)]) == ([900], [None])                          # 2 isn't enough
    assert totals([three], [L(qty=3)]) == ([1050], ["3 or more"])                  # 3 x 3.50
    # 2 flat whites and 1 latte on separate lines: 3 coffees, so all three count
    assert totals([three], [L(1, 2), L(2, 1, 500)]) == ([700, 400], ["3 or more", "3 or more"])
    pct = P(name="10% on 4+", value=10, scope="item", item_id=1, qty_mode="all", qty_min=4)
    assert totals([pct], [L(qty=4)]) == ([1620], ["10% on 4+"])


def test_buy_2_get_1_free_with_3_5_and_6():
    b2g1 = P(name="Buy 2, get 1 free", value=100, scope="item", item_id=1, qty_mode="next", qty_buy=2, qty_get=1)
    assert totals([b2g1], [L(qty=2)]) == ([900], [None])
    assert totals([b2g1], [L(qty=3)]) == ([900], ["Buy 2, get 1 free"])            # 1 free
    assert totals([b2g1], [L(qty=5)]) == ([1800], ["Buy 2, get 1 free"])           # still 1 free (one full set)
    assert totals([b2g1], [L(qty=6)]) == ([1800], ["Buy 2, get 1 free"])           # 2 free
    half = P(name="2nd half price", value=50, scope="item", item_id=1, qty_mode="next", qty_buy=1, qty_get=1)
    assert totals([half], [L(qty=2)]) == ([675], ["2nd half price"])


def test_mixed_items_of_a_category_the_cheapest_is_free():
    b2g1 = P(name="Coffee deal", value=100, scope="category", category="Coffee", qty_mode="next", qty_buy=2, qty_get=1)
    lines = [L(1, 1, 500), L(2, 1, 450), L(3, 1, 400)]
    assert totals([b2g1], lines) == ([500, 450, 0], [None, None, "Coffee deal"])   # only where money came off
    # 6 coffees in two sets: the cheapest of each set comes off
    lines = [L(1, 3, 500), L(2, 3, 400)]                # sorted 5,5,5 | 4,4,4 -> one 5.00 and one 4.00 free
    assert totals([b2g1], lines)[0] == [1000, 800]
    # a different category doesn't join in
    assert totals([b2g1], [L(1, 2, 500), L(9, 1, 300, category="Food")])[0] == [1000, 300]


def test_a_limit_per_sale():
    b2g1 = P(name="Once a sale", value=100, scope="item", item_id=1, qty_mode="next", qty_buy=2, qty_get=1, max_uses=1)
    assert totals([b2g1], [L(qty=9)]) == ([3600], ["Once a sale"])                 # 1 free, not 3
    all3 = P(name="First 3", kind="fixed", value=300, scope="item", item_id=1, qty_mode="all", qty_min=3, max_uses=3)
    assert totals([all3], [L(qty=5)]) == ([900 + 900], ["First 3"])                # 3 at 3.00, 2 at 4.50


def test_the_best_deal_wins_and_they_never_add_together():
    b2g1 = P(id=2, name="Buy 2, get 1 free", value=100, scope="item", item_id=1, qty_mode="next", qty_buy=2, qty_get=1)
    ten = P(id=1, name="Ten", value=10)
    # 3 coffees: a free one (4.50 off) beats 10% (1.35 off); the scone keeps its 10%
    assert totals([ten, b2g1], [L(qty=3), L(5, 1, 500, "Food")]) == ([900, 450], ["Buy 2, get 1 free", "Ten"])
    # 2 coffees: the deal doesn't apply, so 10% does
    assert totals([ten, b2g1], [L(qty=2)]) == ([810], ["Ten"])
    # half price beats buy 2 get 1 free on 3 coffees (6.75 off against 4.50)
    half = P(id=3, name="Half", value=50)
    assert totals([half, b2g1], [L(qty=3)]) == ([675], ["Half"])
    # a cashier's own bigger discount is kept, as before
    assert totals([b2g1], [L(qty=3, manual_pct=50)]) == ([675], [None])
    # an amount off the whole sale still comes off afterwards, once
    out, whole = PR.price([b2g1, P(id=4, name="Two off", kind="amount", value=200)], [L(qty=3)], FRI)
    assert whole["saved"] == 200 and out[0]["total"] == 700 and out[0]["promo"]["name"] == "Buy 2, get 1 free"


def test_the_promotions_list_says_what_each_one_is():
    assert PR.offer_text(P(qty_mode="next", qty_buy=2, qty_get=1, value=100)) == "Buy 2, get 1 free"
    assert PR.offer_text(P(qty_mode="next", qty_buy=1, qty_get=1, value=50)) == "Buy 1, get 1 at 50% off"
    assert PR.offer_text(P(value=10, qty_mode="all", qty_min=3)) == "10% off when they buy 3 or more"
    assert PR.offer_text(P(kind="fixed", value=300)) == "$3.00 each"


# ------------------------------------------------------------ the screen, the till, the receipt, the books
def test_make_a_buy_2_get_1_free_and_sell_it(shop):
    c = shop["admin"]
    page = c.get("/pos/promotions").get_data(as_text=True)
    assert "Buy some, get some" in page or "How many they need to buy" in page
    for bad, why in ((dict(qty_mode="next", qty_buy="", qty_get="1"), "how many they buy"),
                     (dict(qty_mode="all", qty_min="1"), "type 2 or more"),
                     (dict(kind="fixed", value="3.00", scope="sale"), "fixed price is for one product or a category")):
        assert why in promo(c, **bad).get_data(as_text=True), why
    r = promo(c, name="Tea deal", scope="item", item_id=shop["tea"], qty_mode="next", qty_buy="2", qty_get="1",
              get_off="free").get_data(as_text=True)
    assert "Tea deal saved" in r and "Buy 2, get 1 free" in r
    row = q(shop, "SELECT * FROM pos_promotions")[0]
    assert (row["kind"], row["value"], row["qty_mode"], row["qty_buy"], row["qty_get"]) == ("percent", 100, "next", 2, 1)
    assert '"qty_mode": "next"' in c.get("/pos/").get_data(as_text=True)          # the till knows it
    d = sell(c, [{"item_id": shop["tea"], "qty": 3}], expect_total=2 * TEA).get_json()
    assert d["ok"] and d["total"] == 2 * TEA
    html = c.get(f"/pos/receipt/{d['sale_id']}").get_data(as_text=True)
    assert "Tea deal" in html and f"-${TEA // 100}.{TEA % 100:02d}" in html and "You saved" in html
    # tax and the books: the line comes to exactly what was paid, GST worked out as for any discount
    line = q(shop, "SELECT l.* FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?",
             d["sale_id"])[0]
    assert line["net_amount"] + line["tax_amount"] == 2 * TEA
    assert abs(line["tax_amount"] - round(line["net_amount"] * 0.10)) <= 1
    books_ok(shop)


def test_a_fixed_price_happy_hour_at_the_till(shop):
    c = shop["admin"]
    now = datetime.now()
    if now.hour in (0, 23):
        return                                                       # a window around now can't cross midnight
    promo(c, name="Tea $2", kind="fixed", value="2.00", scope="item", item_id=shop["tea"],
          time_from=(now - timedelta(minutes=30)).strftime("%H:%M"), time_to=(now + timedelta(minutes=30)).strftime("%H:%M"))
    assert sell(c, [{"item_id": shop["tea"], "qty": 2}]).get_json()["total"] == 400
    books_ok(shop)


def test_mixed_items_cheapest_free_and_the_refund_gives_back_what_was_paid(shop):
    c = shop["admin"]
    scone = second_item(shop, category="Drinks")                       # 5.50, tea 3.32 is a Drink too
    with shop["app"].app_context():
        from riyeser.db import get_db
        db = get_db()
        db.execute("UPDATE items SET category='Drinks' WHERE id=?", (shop["tea"],))
        db.commit()
    promo(c, name="Drinks deal", scope="category", category="Drinks", qty_mode="next", qty_buy="2", qty_get="1")
    c.post("/pos/shift/open", json={"till_id": 1, "float": "100"})
    d = sell(c, [{"item_id": scone, "qty": 2}, {"item_id": shop["tea"], "qty": 1}]).get_json()
    assert d["ok"] and d["total"] == 2 * 550                           # the tea, the cheapest, is free
    sid = d["sale_id"]
    lines = q(shop, "SELECT l.* FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?"
                    " ORDER BY l.id", sid)
    assert [l["net_amount"] + l["tax_amount"] for l in lines] == [1100, 0]
    r = c.post(f"/pos/sale/{sid}/refund", json={"reason": "Changed mind", "lines": {str(lines[0]["id"]): 2},
                                                "method": "cash", "till_id": 1}).get_json()
    assert r["ok"], r
    refunded = q(shop, "SELECT amount FROM pos_refunds WHERE sale_id=?", sid)
    assert refunded and refunded[0]["amount"] == 1100                  # what was paid for them, no more
    books_ok(shop)


def test_the_till_script_has_the_same_rules():
    from pathlib import Path
    js = (Path(__file__).resolve().parent.parent / "riyeser/templates/pos/front.html").read_text(encoding="utf-8")
    for bit in ("function promoGroup(p,idx)", "p.qty_mode==='all'||p.qty_mode==='next'", "p.kind==='fixed'",
                "&&!p.qty_mode);"):
        assert bit in js, bit
    assert re.search(r"units\.sort\(\(a,b\)=>b\[0\]-a\[0\]\|\|a\[1\]-b\[1\]\)", js)   # dearest first, as the server
