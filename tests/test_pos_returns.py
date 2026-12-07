"""Riyeser POS 2.12.0 returns: faulty items aren't put back on the shelf (their cost is written off), any receipt can be
found by its number or by scanning its barcode, and an exchange is one sale: the items coming back pay towards what
the customer takes instead, and only the difference changes hands. Synthetic data only. Every test that moves money
ends with the books check."""
import json

import pytest

from riyeser import barcode128, drawer as D
from riyeser.db import get_db, linked
from riyeser.views.pos import shift_figures, open_shift
from tests.test_pos_pins import shop, books_ok, till_pc, unlock  # noqa: F401  (the fixture)
from tests.test_pos_gaps import second_item

TEA = 332          # the fixture's Tea: 3.02 + 10% GST; 50 bought at 1.17 each
TEA_COST = 117


def q(s, sql, *a):
    with s["app"].app_context():
        return get_db().execute(sql, a).fetchall()


def one(s, sql, *a):
    return q(s, sql, *a)[0][0]


def stock(s, iid):
    return one(s, "SELECT qty_on_hand FROM items WHERE id=?", iid)


def balance(s, key):
    with s["app"].app_context():
        db = get_db()
        acct = linked(db, key)
        return db.execute("SELECT COALESCE(SUM(debit - credit), 0) FROM journal_lines WHERE account_id=?",
                          (acct,)).fetchone()[0]


def cash_sale(c, lines, tendered=10000, **kw):
    return c.post("/pos/sale", json={"tenders": [{"method": "cash", "tendered": tendered}], "till_id": 1,
                                     "lines": lines, **kw}).get_json()


def line_of(s, sid):
    return one(s, "SELECT l.id FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?",
               sid)


def expected_cash(s):
    with s["app"].app_context():
        db = get_db()
        return shift_figures(db, open_shift(db, 1))["expected"]


@pytest.fixture
def till(shop):
    c = shop["admin"]
    c.post("/pos/shift/open", json={"till_id": 1, "float": "100"})
    return shop


# ------------------------------------------------------------ 1. faulty returns
def test_a_faulty_return_is_refunded_but_not_put_back_on_the_shelf(till):
    s, c = till, till["admin"]
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": 3}])["sale_id"]
    lid = line_of(s, sid)
    on_hand, cogs, adj = stock(s, s["tea"]), balance(s, "cogs"), balance(s, "stock_adjust")
    # one good tea back on the shelf
    r = c.post(f"/pos/sale/{sid}/refund", json={"reason": "Faulty item", "lines": {str(lid): 1}, "method": "cash", "till_id": 1}).get_json()
    assert r["ok"] and r["amount"] == TEA and r["written_off"] == {}
    assert stock(s, s["tea"]) == on_hand + 1
    assert balance(s, "cogs") == cogs - TEA_COST                       # its cost comes back off cost of sales
    # one faulty tea: refunded in full, but not restocked, and its cost is written off
    r = c.post(f"/pos/sale/{sid}/refund", json={"reason": "Faulty item", "lines": {str(lid): 1}, "restock": {str(lid): False},
                                                "method": "cash", "till_id": 1}).get_json()
    assert r["ok"] and r["amount"] == TEA and r["written_off"] == {str(lid): 1}
    assert stock(s, s["tea"]) == on_hand + 1                           # unchanged: it isn't on the shelf
    assert balance(s, "cogs") == cogs - 2 * TEA_COST                   # out of cost of sales...
    assert balance(s, "stock_adjust") == adj + TEA_COST                # ...and into stock written off
    ref = q(s, "SELECT * FROM pos_refunds ORDER BY id DESC LIMIT 1")[0]
    assert json.loads(ref["written_off"]) == {str(lid): 1}
    # the third: nothing left to refund after it
    assert c.post(f"/pos/sale/{sid}/refund", json={"reason": "Faulty item", "lines": {str(lid): 2}, "method": "cash", "till_id": 1}
                  ).status_code == 400
    lines = c.get(f"/pos/sale/{sid}/lines").get_json()["lines"]
    assert lines[0]["left"] == 1 and lines[0]["stocked"] is True
    # the owner sees it in Sales reports
    page = c.get("/pos/reports?p=today").get_data(as_text=True)
    assert "faulty: 1 written off, not restocked" in page
    books_ok(s)


def test_a_faulty_non_stock_item_is_just_refunded(till):
    s, c = till, till["admin"]
    scone = second_item(s)                                             # not an inventoried item
    sid = cash_sale(c, [{"item_id": scone, "qty": 1}])["sale_id"]
    lid = line_of(s, sid)
    assert c.get(f"/pos/sale/{sid}/lines").get_json()["lines"][0]["stocked"] is False
    r = c.post(f"/pos/sale/{sid}/refund", json={"reason": "Faulty item", "lines": {str(lid): 1}, "restock": {str(lid): False},
                                                "method": "cash", "till_id": 1}).get_json()
    assert r["ok"] and r["written_off"] == {}
    books_ok(s)


# ------------------------------------------------------------ 2. find any receipt (typed or scanned)
def test_find_a_receipt_by_its_number(till):
    s, c = till, till["admin"]
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": 1}])["sale_id"]
    number = one(s, "SELECT d.number FROM pos_sales p JOIN documents d ON d.id=p.document_id WHERE p.id=?", sid)
    for typed in (number, number.lower(), " " + number[:3] + " " + number[3:] + " "):
        d = c.get("/pos/sale/find", query_string={"q": typed}).get_json()
        assert d["ok"] and d["sale_id"] == sid and d["number"] == number, typed
    r = c.get("/pos/sale/find?q=INV99999")
    assert r.status_code == 404 and "No sale has the receipt number INV99999" in r.get_json()["error"]
    assert c.get("/pos/sale/find?q=").status_code == 400
    c.post(f"/pos/sale/{sid}/void", data={"reason": "Wrong item"})
    r = c.get("/pos/sale/find", query_string={"q": number})
    assert r.status_code == 400 and "voided" in r.get_json()["error"]


def test_receipts_carry_a_scannable_barcode_of_their_number(till):
    s, c = till, till["admin"]
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": 1}])["sale_id"]
    number = one(s, "SELECT d.number FROM pos_sales p JOIN documents d ON d.id=p.document_id WHERE p.id=?", sid)
    html = c.get(f"/pos/receipt/{sid}").get_data(as_text=True)
    assert f'aria-label="Barcode {number}"' in html and "<rect" in html
    # receipt printers draw it themselves: GS k, Code 128 (73), code set B
    data = D.receipt_bytes({"number": number, "lines": [], "total": TEA})
    assert b"\x1dk\x49" + bytes([len(number) + 2]) + b"{B" + number.encode() in data
    assert data.index(b"\x1dk\x49") < data.index(D.CUT)
    assert D.receipt_barcode("") == b"" and D.receipt_barcode("café") == b""


def test_code_128_matches_the_standard():
    # the widths of "A" and "INV00012" in code set B, as the standard (and reportlab, and every scanner) has them
    assert "".join(map(str, barcode128.modules("A"))) == "2112141113231311232331112"
    w = barcode128.modules("INV00012")
    assert sum(w) == 11 * (1 + 8 + 1) + 13 and len(w) == 6 * 10 + 7     # start, 8 characters, check, stop
    assert barcode128.values("INV00012")[-2] == (104 + sum(i * (ord(ch) - 32) for i, ch in
                                                           enumerate("INV00012", 1))) % 103
    with pytest.raises(ValueError):
        barcode128.values("")


def test_refund_is_on_every_receipt_screen_and_the_till_has_return_or_exchange(till):
    s, c = till, till["admin"]
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": 1}])["sale_id"]
    view = c.get(f"/pos/receipt/{sid}/view").get_data(as_text=True)
    assert f'data-return="{sid}"' in view and 'id="mRet"' in view
    assert f'data-return="{sid}"' in c.get("/pos/sales/all").get_data(as_text=True)
    assert f'data-return="{sid}"' in c.get("/pos/sales").get_data(as_text=True)
    till_page = c.get("/pos/").get_data(as_text=True)
    assert 'id="retBtn"' in till_page and 'id="mFind"' in till_page and 'id="exRow"' in till_page


# ------------------------------------------------------------ 3. exchanges
def exchange(c, sid, lid, qty, new_lines, tenders=None, **x):
    return c.post("/pos/sale", json={"till_id": 1, "lines": new_lines, "tenders": tenders or [],
                                     "exchange": {"sale_id": sid, "lines": {str(lid): qty}, **x}}).get_json()


def test_an_even_exchange_moves_no_money(till):
    s, c = till, till["admin"]
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": 2}])["sale_id"]
    lid, before, on_hand = line_of(s, sid), expected_cash(s), stock(s, s["tea"])
    bun = second_item(s, "Bun", 302, "Food")                          # 3.02 + GST: the same as a tea
    d = exchange(c, sid, lid, 1, [{"item_id": bun, "qty": 1}])
    assert d["ok"], d
    assert d["change"] == 0 and expected_cash(s) == before            # nothing changed hands
    assert stock(s, s["tea"]) == on_hand + 1                          # the tea is back on the shelf
    new = q(s, "SELECT * FROM pos_sales WHERE id=?", d["sale_id"])[0]
    ref = q(s, "SELECT * FROM pos_refunds")[0]
    assert new["exchanged_from"] == sid and ref["exchange_sale_id"] == d["sale_id"] and ref["amount"] == TEA
    number = one(s, "SELECT d.number FROM pos_sales p JOIN documents d ON d.id=p.document_id WHERE p.id=?", sid)
    assert "Exchange for " + number in one(s, "SELECT notes FROM documents WHERE id=?", new["document_id"])
    assert c.get(f"/pos/sale/{sid}/lines").get_json()["lines"][0]["left"] == 1
    page = c.get("/pos/reports?p=today").get_data(as_text=True)
    assert "Exchange for " in page
    books_ok(s)


def test_an_exchange_for_something_dearer_the_customer_pays_the_difference(till):
    s, c = till, till["admin"]
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": 1}])["sale_id"]
    lid, before = line_of(s, sid), expected_cash(s)
    cake = second_item(s, "Cake", 700, "Food")                        # 7.70 inc GST
    # by card for the difference (no card machine linked: the cashier keys it in)
    d = exchange(c, sid, lid, 1, [{"item_id": cake, "qty": 1}], [{"method": "card", "amount": 770 - TEA}])
    assert d["ok"], d
    assert d["change"] == 0 and expected_cash(s) == before            # the cash side nets to nothing
    sid2 = cash_sale(c, [{"item_id": s["tea"], "qty": 1}])["sale_id"]
    before = expected_cash(s)
    # in cash: hands over 10.00, gets the change
    d = exchange(c, sid2, line_of(s, sid2), 1, [{"item_id": cake, "qty": 1}], [{"method": "cash", "tendered": 1000}])
    assert d["ok"], d
    assert d["change"] == 1000 - (770 - TEA)
    assert expected_cash(s) == before + (770 - TEA)
    books_ok(s)


def test_an_exchange_for_something_cheaper_gives_the_difference_back(till):
    s, c = till, till["admin"]
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": 2}])["sale_id"]
    lid, before = line_of(s, sid), expected_cash(s)
    mint = second_item(s, "Mint", 100, "Food")                        # 1.10 inc GST
    d = exchange(c, sid, lid, 2, [{"item_id": mint, "qty": 1}])
    assert d["ok"], d
    assert d["change"] == 2 * TEA - 110                               # given back from the drawer
    assert expected_cash(s) == before - (2 * TEA - 110)
    books_ok(s)


def test_an_exchange_can_return_a_faulty_item(till):
    s, c = till, till["admin"]
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": 1}])["sale_id"]
    lid, on_hand = line_of(s, sid), stock(s, s["tea"])
    d = exchange(c, sid, lid, 1, [{"item_id": s["tea"], "qty": 1}], restock={str(lid): False})
    assert d["ok"], d
    assert stock(s, s["tea"]) == on_hand - 1                          # the faulty one isn't back; a new one went out
    assert json.loads(q(s, "SELECT written_off FROM pos_refunds")[0][0]) == {str(lid): 1}
    books_ok(s)


def test_a_failed_exchange_changes_nothing(till):
    s, c = till, till["admin"]
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": 1}])["sale_id"]
    lid = line_of(s, sid)
    sales, on_hand = one(s, "SELECT COUNT(*) FROM pos_sales"), stock(s, s["tea"])
    bad = [exchange(c, sid, lid, 2, [{"item_id": s["tea"], "qty": 1}]),                    # more than was sold
           exchange(c, 9999, lid, 1, [{"item_id": s["tea"], "qty": 1}]),                   # no such receipt
           exchange(c, sid, lid, 1, [{"item_id": s["tea"], "qty": 3}])]                    # short of 3 x 3.32 - 3.32
    assert [b["ok"] for b in bad] == [False, False, False]
    assert "more than was sold" in bad[0]["error"] and "wasn't found" in bad[1]["error"]
    assert one(s, "SELECT COUNT(*) FROM pos_sales") == sales and one(s, "SELECT COUNT(*) FROM pos_refunds") == 0
    assert stock(s, s["tea"]) == on_hand
    books_ok(s)


def test_a_cashier_needs_a_managers_approval_for_an_exchange(shop):
    s = shop
    p = till_pc(s)
    c = p["c"]
    assert unlock(c, "1111").get_json()["ok"]                          # Maria at the till
    c.post("/pos/shift/open", json={"till_id": 1, "float": "100"})
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": 1}])["sale_id"]
    lid = line_of(s, sid)
    bun = second_item(s, "Bun", 302, "Food")
    d = exchange(c, sid, lid, 1, [{"item_id": bun, "qty": 1}])
    assert not d["ok"] and "manager" in d["error"]
    assert one(s, "SELECT COUNT(*) FROM pos_refunds") == 0
    a = c.post("/pos/approve", json={"action": "refund", "ref": sid, "amount": TEA, "reason": "Wrong item",
                                     "pin": "9999", "till_id": 1}).get_json()
    assert a["ok"]
    d = exchange(c, sid, lid, 1, [{"item_id": bun, "qty": 1}], approval_id=a["approval_id"])
    assert d["ok"], d
    ref = q(s, "SELECT * FROM pos_refunds")[0]
    assert ref["user_id"] == p["maria"] and ref["approval_id"] == a["approval_id"] and ref["reason"] == "Wrong item"
    books_ok(s)
