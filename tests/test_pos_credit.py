"""Riyeser POS 2.12.0: store credit (refund to a voucher, spend it at the till in part or all) and returns without a
receipt (a manager always approves; paid back in cash or as store credit). Synthetic data only. Every test that moves
money ends with the books check, and the Store Credit Owed account always equals the vouchers' balances."""
import json

import pytest

from riyeser.db import get_db, linked
from riyeser.views.pos import shift_figures, open_shift
from tests.test_pos_pins import shop, books_ok, till_pc, unlock  # noqa: F401  (the fixture)
from tests.test_pos_gaps import second_item

TEA = 332          # the fixture's Tea: 3.02 + 10% GST; 50 bought at 1.17 each
TEA_GST = 30


def q(s, sql, *a):
    with s["app"].app_context():
        return get_db().execute(sql, a).fetchall()


def one(s, sql, *a):
    return q(s, sql, *a)[0][0]


def balance(s, key):
    with s["app"].app_context():
        db = get_db()
        acct = db.execute("SELECT account_id FROM linked_accounts WHERE key=?", (key,)).fetchone()
        if not acct:
            return 0
        return db.execute("SELECT COALESCE(SUM(debit - credit), 0) FROM journal_lines WHERE account_id=?",
                          (acct[0],)).fetchone()[0]


def owed_ok(s):
    """What the shop owes in store credit (the liability) is exactly the vouchers' balances."""
    assert -balance(s, "pos_store_credit") == one(s, "SELECT COALESCE(SUM(balance),0) FROM pos_vouchers")


def expected_cash(s):
    with s["app"].app_context():
        db = get_db()
        return shift_figures(db, open_shift(db, 1))["expected"]


def stock(s, iid):
    return one(s, "SELECT qty_on_hand FROM items WHERE id=?", iid)


def cash_sale(c, lines, tendered=10000):
    return c.post("/pos/sale", json={"tenders": [{"method": "cash", "tendered": tendered}], "till_id": 1,
                                     "lines": lines}).get_json()


def line_of(s, sid):
    return one(s, "SELECT l.id FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?",
               sid)


@pytest.fixture
def till(shop):
    shop["admin"].post("/pos/shift/open", json={"till_id": 1, "float": "100"})
    return shop


def credit_from_refund(s, n=2):
    c = s["admin"]
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": n}])["sale_id"]
    r = c.post(f"/pos/sale/{sid}/refund", json={"reason": "Faulty item", "lines": {str(line_of(s, sid)): n}, "method": "credit",
                                                "till_id": 1}).get_json()
    assert r["ok"], r
    return r


# ------------------------------------------------------------ store credit from a refund
def test_a_refund_can_be_given_as_store_credit(till):
    s, c = till, till["admin"]
    before = expected_cash(s) + 2 * TEA          # the sale's cash is in the drawer
    r = credit_from_refund(s)
    v = r["voucher"]
    assert r["amount"] == 2 * TEA and v["amount"] == 2 * TEA and v["code"].startswith("SC-") and len(v["code"]) == 11
    assert expected_cash(s) == before                                     # no cash left the drawer
    assert -balance(s, "pos_store_credit") == 2 * TEA                     # the shop owes it
    assert r["voucher_url"].endswith(f"/pos/credit/{v['id']}")
    slip = c.get(r["voucher_url"] + "?view=1").get_data(as_text=True)
    assert "STORE CREDIT" in slip and v["code"] in slip and f'aria-label="Barcode {v["code"]}"' in slip
    ref = q(s, "SELECT * FROM pos_refunds")[0]
    assert ref["method"] == "credit" and one(s, "SELECT refund_id FROM pos_vouchers") == ref["id"]
    # the Z-report: not a cash refund
    with s["app"].app_context():
        db = get_db()
        f = shift_figures(db, open_shift(db, 1))
    assert f["refund_cash"] == 0 and f["refund_card"] == 0 and f["refunds"] == 1
    owed_ok(s)
    books_ok(s)


def test_store_credit_is_found_by_its_code(till):
    s, c = till, till["admin"]
    v = credit_from_refund(s, 1)["voucher"]
    for typed in (v["code"], v["code"].lower(), v["code"].replace("-", ""), " " + v["code"] + " "):
        d = c.get("/pos/credit", query_string={"code": typed}).get_json()
        assert d["ok"] and d["code"] == v["code"] and d["balance"] == TEA, typed
    assert c.get("/pos/credit?code=SC-AAAAAAAA").status_code == 404


# ------------------------------------------------------------ spending it at the till
def pay(c, lines, tenders):
    return c.post("/pos/sale", json={"till_id": 1, "lines": lines, "tenders": tenders}).get_json()


def test_spend_part_of_it_and_the_rest_stays(till):
    s, c = till, till["admin"]
    v = credit_from_refund(s, 2)["voucher"]                               # 6.64 of credit
    cash = expected_cash(s)
    d = pay(c, [{"item_id": s["tea"], "qty": 1}], [{"method": "credit", "code": v["code"], "amount": TEA}])
    assert d["ok"], d
    assert one(s, "SELECT balance FROM pos_vouchers") == TEA              # 3.32 stays on it
    assert one(s, "SELECT method FROM pos_sales WHERE id=?", d["sale_id"]) == "credit"
    assert expected_cash(s) == cash                                       # it isn't cash
    use = q(s, "SELECT * FROM pos_voucher_uses")[0]
    assert use["sale_id"] == d["sale_id"] and use["amount"] == TEA
    assert one(s, "SELECT status FROM documents WHERE id=(SELECT document_id FROM pos_sales WHERE id=?)",
               d["sale_id"]) == "paid"
    owed_ok(s)
    # the rest, plus cash for what it doesn't cover
    d = pay(c, [{"item_id": s["tea"], "qty": 2}], [{"method": "credit", "code": v["code"], "amount": TEA},
                                                   {"method": "cash", "tendered": 500}])
    assert d["ok"], d
    assert d["change"] == 500 - TEA and one(s, "SELECT balance FROM pos_vouchers") == 0
    assert expected_cash(s) == cash + TEA                                 # only the cash part is in the drawer
    assert c.get("/pos/credit", query_string={"code": v["code"]}).status_code == 400   # all used
    owed_ok(s)
    books_ok(s)


def test_store_credit_cant_be_overspent_or_used_twice(till):
    s, c = till, till["admin"]
    v = credit_from_refund(s, 1)["voucher"]
    sales = one(s, "SELECT COUNT(*) FROM pos_sales")
    tea2 = [{"item_id": s["tea"], "qty": 2}]
    bad = [pay(c, tea2, [{"method": "credit", "code": v["code"], "amount": TEA + 1}, {"method": "cash", "tendered": 900}]),
           pay(c, tea2, [{"method": "credit", "code": "SC-AAAAAAAA", "amount": 100}, {"method": "cash", "tendered": 900}]),
           pay(c, tea2, [{"method": "credit", "code": v["code"], "amount": 100},
                         {"method": "credit", "code": v["code"], "amount": 100}, {"method": "cash", "tendered": 900}]),
           pay(c, tea2, [{"method": "credit", "code": v["code"], "amount": 100}])]          # the rest isn't paid
    assert [b["ok"] for b in bad] == [False] * 4
    assert "only 3.32 left" in bad[0]["error"] and "No store credit has the code" in bad[1]["error"]
    assert "twice" in bad[2]["error"] and "still to pay" in bad[3]["error"]
    assert one(s, "SELECT COUNT(*) FROM pos_sales") == sales and one(s, "SELECT balance FROM pos_vouchers") == TEA
    assert one(s, "SELECT COUNT(*) FROM pos_voucher_uses") == 0
    owed_ok(s)
    books_ok(s)


def test_store_credit_and_an_exchange_are_kept_apart(till):
    s, c = till, till["admin"]
    v = credit_from_refund(s, 1)["voucher"]
    sid = cash_sale(c, [{"item_id": s["tea"], "qty": 1}])["sale_id"]
    d = c.post("/pos/sale", json={"till_id": 1, "lines": [{"item_id": s["tea"], "qty": 2}],
                                  "tenders": [{"method": "credit", "code": v["code"], "amount": 100}],
                                  "exchange": {"sale_id": sid, "lines": {str(line_of(s, sid)): 1}}}).get_json()
    assert not d["ok"] and "store credit" in d["error"]
    assert one(s, "SELECT COUNT(*) FROM pos_refunds") == 1               # only the first refund
    owed_ok(s)
    books_ok(s)


def test_managers_see_every_voucher_and_what_is_owed(till):
    s, c = till, till["admin"]
    v = credit_from_refund(s, 1)["voucher"]
    page = c.get("/pos/credits").get_data(as_text=True)
    assert v["code"] in page and "Store credit" in page and "$3.32" in page
    assert 'href="/pos/credits"' in c.get("/inventory/").get_data(as_text=True)    # Till > Store credit
    p = till_pc(s)
    k = s["app"].test_client()
    k.post("/login", data={"username": "maria", "password": "pw-synthetic1"})
    assert k.get("/pos/credits").status_code == 302                      # a cashier: back to the till


# ------------------------------------------------------------ returns without a receipt
def no_receipt(c, lines, method="cash", **kw):
    return c.post("/pos/return", json={"lines": lines, "method": method, "till_id": 1, "reason": "No receipt",
                                       **kw}).get_json()


def test_a_return_without_a_receipt_in_cash(till):
    s, c = till, till["admin"]
    on_hand, cash, gst = stock(s, s["tea"]), expected_cash(s), balance(s, "gst_collected")
    d = no_receipt(c, [{"item_id": s["tea"], "qty": 2}])
    assert d["ok"], d
    assert d["amount"] == 2 * TEA and d["voucher"] is None
    assert stock(s, s["tea"]) == on_hand + 2                             # back on the shelf
    assert expected_cash(s) == cash - 2 * TEA                            # paid out of the drawer
    assert balance(s, "gst_collected") == gst + 2 * TEA_GST              # the GST comes off
    r = q(s, "SELECT * FROM pos_returns")[0]
    assert r["method"] == "cash" and r["tax"] == 2 * TEA_GST and r["reason"] == "No receipt"
    assert json.loads(r["lines"])[0]["qty"] == 2
    today = c.get("/pos/sales").get_data(as_text=True)
    assert "No receipt" in today
    rep = c.get("/pos/reports?p=today").get_data(as_text=True)
    assert "No receipt: Cash" in rep
    books_ok(s)


def test_a_return_without_a_receipt_as_store_credit_at_a_lower_price_and_faulty(till):
    s, c = till, till["admin"]
    on_hand, cash = stock(s, s["tea"]), expected_cash(s)
    d = no_receipt(c, [{"item_id": s["tea"], "qty": 1, "each": 250, "faulty": True}], "credit")
    assert d["ok"], d
    assert d["amount"] == 250 and d["voucher"]["amount"] == 250 and d["voucher_url"]
    assert stock(s, s["tea"]) == on_hand and expected_cash(s) == cash   # not restocked; no cash out
    assert one(s, "SELECT voucher_id FROM pos_returns") == d["voucher"]["id"]
    owed_ok(s)
    books_ok(s)


def test_a_return_without_a_receipt_is_checked(till):
    s, c = till, till["admin"]
    bad = [no_receipt(c, [{"item_id": s["tea"], "qty": 1, "each": TEA + 1}]),          # more than it sells for
           no_receipt(c, [{"item_id": s["tea"], "qty": 1}], method="card"),            # cash or store credit only
           no_receipt(c, []),
           no_receipt(c, [{"item_id": 9999, "qty": 1}]),
           c.post("/pos/return", json={"lines": [{"item_id": s["tea"], "qty": 1}], "method": "cash",
                                       "till_id": 1}).get_json()]                      # no reason
    assert [b["ok"] for b in bad] == [False] * 5
    assert "can't be more than it sells for" in bad[0]["error"] and "cash or store credit" in bad[1]["error"]
    assert "Choose a reason" in bad[4]["error"]
    assert one(s, "SELECT COUNT(*) FROM pos_returns") == 0
    items = c.get("/pos/return/items").get_json()["items"]
    tea = next(i for i in items if i["id"] == s["tea"])
    assert tea["price"] == TEA and tea["stocked"] is True and "9300000000017" in tea["barcodes"]
    books_ok(s)


def test_a_cashier_always_needs_a_manager_for_a_return_without_a_receipt(shop):
    s = shop
    p = till_pc(s)
    c = p["c"]
    assert unlock(c, "1111").get_json()["ok"]                            # Maria at the till
    c.post("/pos/shift/open", json={"till_id": 1, "float": "100"})
    d = no_receipt(c, [{"item_id": s["tea"], "qty": 1}])
    assert not d["ok"] and "manager" in d["error"]
    a = c.post("/pos/approve", json={"action": "return", "ref": "noreceipt", "amount": 100, "reason": "No receipt",
                                     "pin": "9999", "till_id": 1}).get_json()
    assert a["ok"]
    d = no_receipt(c, [{"item_id": s["tea"], "qty": 1}], approval_id=a["approval_id"])
    assert not d["ok"]                                                   # approved for 1.00, not 3.32
    a = c.post("/pos/approve", json={"action": "return", "ref": "noreceipt", "amount": TEA, "reason": "No receipt",
                                     "pin": "9999", "till_id": 1}).get_json()
    d = no_receipt(c, [{"item_id": s["tea"], "qty": 1}], approval_id=a["approval_id"])
    assert d["ok"], d
    r = q(s, "SELECT * FROM pos_returns")[0]
    assert r["user_id"] == p["maria"] and r["approval_id"] == a["approval_id"]
    # Maria's figures count it as a refund
    with s["app"].app_context():
        from riyeser.views.pos import cashier_totals
        db = get_db()
        maria = next(x for x in cashier_totals(db, shift=open_shift(db, 1)) if x["user_id"] == p["maria"])
    assert maria["refunds"] == 1 and maria["refund_total"] == TEA
    books_ok(s)


def test_the_till_has_store_credit_and_no_receipt_returns(till):
    s, c = till, till["admin"]
    page = c.get("/pos/").get_data(as_text=True)
    assert 'data-m="credit"' in page and 'id="scForm"' in page
    assert 'id="fdNoRc"' in page and 'id="mNoRc"' in page and 'data-rtm="credit"' in page
