"""Riyeser POS 2.12: the extras built in the shared retail layer (riyeser/retail.py), so Invoices, Accounting and
Bookings use the same balances and items as the till. Synthetic data only; a fake printer, nothing is printed.
Every test that moves money ends with the books check. The upgrade tests open tests/data/company_2_11_0.sql, a
company file exactly as the released 2.11.0 wrote it (tests/data/make_company_2_11_0.py)."""
import sqlite3
from pathlib import Path

import pytest

from riyeser import create_app, retail, backups
from riyeser import store_credit as SC
from riyeser import ledger as L
from riyeser.db import get_db, linked
from tests.test_pos_pins import shop, books_ok, add_user  # noqa: F401  (the fixture)
from tests.test_qa_apps import books_consistent, TODAY

ROOT = Path(__file__).resolve().parent.parent
FIXTURE = ROOT / "tests" / "data" / "company_2_11_0.sql"
TEA = 332          # the fixture's Tea: 3.02 + 10% GST


def q(s, sql, *a):
    with s["app"].app_context():
        return get_db().execute(sql, a).fetchall()


def one(s, sql, *a):
    return q(s, sql, *a)[0][0]


def sell(c, lines, tenders=None, **kw):
    return c.post("/pos/sale", json={"tenders": tenders if tenders is not None else
                                     [{"method": "cash", "tendered": 100000}], "till_id": 1, "lines": lines, **kw})


def bal(s, key):
    """A linked account's balance, as a positive number for a liability or income account."""
    with s["app"].app_context():
        db = get_db()
        row = db.execute("SELECT account_id FROM linked_accounts WHERE key=?", (key,)).fetchone()
        return -L.account_balance(db, row[0]) if row else 0


def customer(s, name="Sample Customer", **kw):
    with s["app"].app_context():
        db = get_db()
        cid = db.execute("INSERT INTO contacts (kind, name, phone, email, terms_days) VALUES ('customer',?,?,?,?)",
                         (name, kw.get("phone"), kw.get("email"), kw.get("terms", 14))).lastrowid
        db.commit()
    return cid


@pytest.fixture
def old(tmp_path, monkeypatch):
    """The 2.11.0 company file, opened by this version (which upgrades it on the first request)."""
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    path = tmp_path / "old.db"
    con = sqlite3.connect(path)
    con.executescript(FIXTURE.read_text(encoding="utf-8"))
    tables = {r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    con.close()
    kept = tmp_path / "before-upgrade.db"
    backups.copy_db(str(path), str(kept))                                 # a backup made before upgrading
    app = create_app({"TESTING": True, "DATABASE": str(path)})
    c = app.test_client()
    assert c.post("/login", data={"username": "admin", "password": "admin"}).status_code == 302
    return dict(app=app, admin=c, path=path, tea=1, mug=2, tables=tables, backup=kept)


# ================================================================ the upgrade from 2.11.0
def test_a_2_11_0_company_file_upgrades_and_keeps_everything(old):
    assert "gift_cards" not in old["tables"] and "pos_sales" in old["tables"]   # really a 2.11.0 file
    c = old["admin"]
    assert c.get("/pos/").status_code == 200                              # opening it upgrades it
    assert one(old, "SELECT COUNT(*) FROM pos_sales") == 2 and one(old, "SELECT COUNT(*) FROM pos_refunds") == 1
    assert one(old, "SELECT COUNT(*) FROM pos_orders WHERE status='open'") == 1    # the held sale is still held
    assert one(old, "SELECT COUNT(*) FROM pos_shifts WHERE status='open'") == 1    # the till is still open
    with old["app"].app_context():
        db = get_db()
        assert books_consistent(db) == []
        for t in ("gift_cards", "gift_card_txns"):
            assert db.execute("SELECT COUNT(*) FROM " + t).fetchone()[0] == 0
        assert retail.switches(db)["gift_cards"] is True                  # harmless extras start switched on
    # the old sales still show, refund and report as before, and a new sale works
    assert c.get("/pos/sales/all").status_code == 200 and c.get("/pos/close").status_code == 200
    r = sell(c, [{"item_id": old["tea"], "qty": 1}]).get_json()
    assert r["ok"] and r["total"] == TEA
    with old["app"].app_context():
        assert books_consistent(get_db()) == []


def test_upgrading_twice_changes_nothing_and_a_backup_from_before_restores(old, tmp_path):
    """Opening the upgraded file again adds nothing more, and the file as it was before the upgrade (a backup)
    still opens: the upgrade only adds tables and columns."""
    kept = old["backup"]
    c = old["admin"]
    assert c.get("/pos/").status_code == 200
    sell(c, [{"gift": {"amount": 5000, "code": "FIXT-0001"}}])
    schema = q(old, "SELECT name, sql FROM sqlite_master ORDER BY name")
    from riyeser import db as dbmod
    with old["app"].app_context():
        dbmod.migrate(get_db())
        get_db().commit()
    assert [tuple(r) for r in q(old, "SELECT name, sql FROM sqlite_master ORDER BY name")] == [tuple(r) for r in schema]
    assert one(old, "SELECT balance FROM gift_cards WHERE code='FIXT0001'") == 5000
    # restore the backup over the live file: it is the 2.11.0 file again, and opens (and upgrades) again
    backups.restore_over(str(kept), str(old["path"]))
    app = create_app({"TESTING": True, "DATABASE": str(old["path"])})
    c2 = app.test_client()
    c2.post("/login", data={"username": "admin", "password": "admin"})
    assert c2.get("/pos/").status_code == 200
    s2 = dict(app=app)
    assert one(s2, "SELECT COUNT(*) FROM pos_sales") == 2 and one(s2, "SELECT COUNT(*) FROM gift_cards") == 0
    with app.app_context():
        assert books_consistent(get_db()) == []


# ================================================================ the switches on POS setup
def test_an_extra_switched_off_shows_nowhere_and_does_nothing(shop):
    c = shop["admin"]
    assert b'data-m="gift"' in c.get("/pos/").data and b"Gift cards &amp; store credit" in c.get("/pos/setup").data
    assert b"Gift cards &amp; store credit" in c.get("/inventory/").data            # in the menu
    r = c.post("/pos/setup", data={"mode": "retail", "features_for": "retail", "extras_shown": "1"},
               follow_redirects=True)                                              # every extra off
    assert r.status_code == 200
    page = c.get("/pos/").data
    assert b'data-m="gift"' not in page and b"mGift" not in page
    assert b"retail/gift-cards" not in c.get("/inventory/").data
    assert b"is turned off" in c.get("/retail/gift-cards").data
    assert c.get("/retail/gift-cards/lookup?code=1234").status_code == 400
    r = sell(c, [{"gift": {"amount": 5000}}])
    assert r.status_code == 400 and "turned off" in r.get_json()["error"]
    r = sell(c, [{"item_id": shop["tea"], "qty": 1}], tenders=[{"method": "gift", "amount": TEA, "code": "X1234"}])
    assert r.status_code == 400 and "turned off" in r.get_json()["error"]
    assert one(shop, "SELECT COUNT(*) FROM pos_sales") == 0
    # an ordinary save of POS setup from an older form (no Extras card) leaves the switches alone
    c.post("/pos/setup", data={"mode": "retail", "features_for": "retail", "extras_shown": "1", "extra": "gift_cards"})
    c.post("/pos/setup", data={"mode": "retail", "features_for": "retail"})
    with shop["app"].app_context():
        assert retail.on(get_db(), "gift_cards")


def test_only_an_owner_changes_the_extras(shop):
    uid, _ = add_user(shop, "casey", "cashier")
    c = shop["app"].test_client()
    c.post("/login", data={"username": "casey", "password": "pw-synthetic1"})
    c.post("/pos/setup", data={"mode": "retail", "features_for": "retail", "extras_shown": "1"})
    with shop["app"].app_context():
        assert retail.on(get_db(), "gift_cards")
    r = c.post("/retail/gift-cards/settings", data={"tax": "sale"}, follow_redirects=True)
    with shop["app"].app_context():
        assert SC.conf(get_db())["tax"] == "redeem"


# ================================================================ 1. gift cards and store credit
def gift(c, amount=5000, code="GC-1000-2000", **kw):
    return sell(c, [{"gift": {"amount": amount, "code": code}}], **kw)


def test_selling_a_gift_card_is_a_liability_with_no_tax_and_no_income(shop):
    c = shop["admin"]
    r = gift(c).get_json()
    assert r["ok"] and r["total"] == 5000
    card = q(shop, "SELECT * FROM gift_cards")[0]
    assert card["code"] == "GC10002000" and card["balance"] == 5000 and card["kind"] == "gift" and not card["tax_rate"]
    assert bal(shop, "gift_cards") == 5000                                 # owed to the customer
    doc = q(shop, "SELECT d.* FROM documents d JOIN pos_sales p ON p.document_id=d.id")[0]
    assert doc["tax_total"] == 0 and doc["total"] == 5000 and doc["status"] == "paid"
    with shop["app"].app_context():
        db = get_db()
        inc = db.execute("SELECT COALESCE(SUM(l.credit-l.debit),0) FROM journal_lines l JOIN accounts a ON"
                         " a.id=l.account_id WHERE a.type='income'").fetchone()[0]
        assert inc == 0                                                    # not a sale yet
        assert L.account_balance(db, linked(db, "pos_cash")) == 5000
    # the receipt shows the code (so the customer can use it) and what is on the card
    rc = c.get(f"/pos/receipt/{r['sale_id']}?view=1").data.decode()
    assert "GC10 0020 00" in rc and "50.00" in rc and "Gift card" in rc
    assert any("GC10 0020 00" in n["text"] for n in r["notes"])
    books_ok(shop)


def test_a_code_is_made_when_none_is_typed_and_a_top_up_adds_to_the_same_card(shop):
    c = shop["admin"]
    r = sell(c, [{"gift": {"amount": 2000}}]).get_json()
    assert r["ok"]
    card = q(shop, "SELECT * FROM gift_cards")[0]
    assert len(card["code"]) == 12 and card["code"].isdigit() and card["balance"] == 2000
    r = sell(c, [{"gift": {"amount": 3000, "code": card["code"]}}]).get_json()
    assert r["ok"]
    assert one(shop, "SELECT COUNT(*) FROM gift_cards") == 1 and one(shop, "SELECT balance FROM gift_cards") == 5000
    assert [t["kind"] for t in q(shop, "SELECT kind FROM gift_card_txns ORDER BY id")] == ["issue", "topup"]
    assert bal(shop, "gift_cards") == 5000
    # bad amounts and codes are refused in plain words, and nothing is saved
    for bad, word in (({"amount": 0}, "amount"), ({"amount": 500, "code": "ab"}, "at least 4")):
        r = sell(c, [{"gift": bad}])
        assert r.status_code == 400 and word in r.get_json()["error"]
    assert one(shop, "SELECT COUNT(*) FROM pos_sales") == 2
    books_ok(shop)


def test_paying_with_a_gift_card_in_part_with_cash_for_the_rest(shop):
    c = shop["admin"]
    gift(c, 500)
    r = sell(c, [{"item_id": shop["tea"], "qty": 2}],                      # 6.64: 5.00 from the card, the rest cash
             tenders=[{"method": "gift", "amount": 500, "code": "gc 1000 2000"}, {"method": "cash", "tendered": 200}])
    d = r.get_json()
    assert d["ok"] and d["total"] == 2 * TEA and d["change"] == 200 - (2 * TEA - 500) and d["method"] == "split"
    assert one(shop, "SELECT balance FROM gift_cards") == 0 and bal(shop, "gift_cards") == 0
    tenders = q(shop, "SELECT method, amount FROM pos_tenders WHERE sale_id=? ORDER BY id", d["sale_id"])
    assert [(t["method"], t["amount"]) for t in tenders] == [("gift", 500), ("cash", 2 * TEA - 500)]
    doc = q(shop, "SELECT d.* FROM documents d JOIN pos_sales p ON p.document_id=d.id WHERE p.id=?", d["sale_id"])[0]
    assert doc["status"] == "paid" and doc["tax_total"] == 60              # the tax is charged now, on the tea
    rc = c.get(f"/pos/receipt/{d['sale_id']}?view=1").data.decode()
    assert "Gift card / store credit" in rc and "balance left" in rc
    books_ok(shop)


def test_a_gift_card_cannot_be_overspent_reused_when_empty_expired_or_off(shop):
    c = shop["admin"]
    gift(c, 300)
    tea = [{"item_id": shop["tea"], "qty": 1}]
    r = sell(c, tea, tenders=[{"method": "gift", "amount": TEA, "code": "GC10002000"}])
    assert r.status_code == 400 and "3.00 left" in r.get_json()["error"]
    assert sell(c, tea, tenders=[{"method": "gift", "amount": TEA, "code": "NOPE-9999"}]).status_code == 400
    assert one(shop, "SELECT COUNT(*) FROM pos_sales") == 1 and one(shop, "SELECT balance FROM gift_cards") == 300
    assert one(shop, "SELECT qty_on_hand FROM items WHERE id=?", shop["tea"]) == 50     # nothing left half done
    with shop["app"].app_context():
        db = get_db()
        db.execute("UPDATE gift_cards SET expires='2020-01-01'")
        db.commit()
    r = sell(c, tea, tenders=[{"method": "gift", "amount": 300, "code": "GC10002000"}, {"method": "cash", "tendered": 100}])
    assert r.status_code == 400 and "expired" in r.get_json()["error"]
    cid = one(shop, "SELECT id FROM gift_cards")
    c.post(f"/retail/gift-cards/{cid}/change", data={"what": "expiry", "expires": ""})
    c.post(f"/retail/gift-cards/{cid}/change", data={"what": "off"})
    r = sell(c, tea, tenders=[{"method": "gift", "amount": 300, "code": "GC10002000"}, {"method": "cash", "tendered": 100}])
    assert r.status_code == 400 and "turned off" in r.get_json()["error"]
    look = c.get("/retail/gift-cards/lookup?code=GC10002000").get_json()
    assert look["ok"] and look["card"]["state"] == "off" and look["card"]["balance"] == 300
    # written off: no longer owed, shown as other income
    c.post(f"/retail/gift-cards/{cid}/change", data={"what": "writeoff"})
    assert one(shop, "SELECT balance FROM gift_cards") == 0 and bal(shop, "gift_cards") == 0
    assert bal(shop, "gift_breakage") == 300
    books_ok(shop)


def test_voiding_puts_the_money_back_on_the_card_and_takes_a_sold_card_off(shop):
    c = shop["admin"]
    g1 = gift(c, 1000).get_json()
    d = sell(c, [{"item_id": shop["tea"], "qty": 1}],
             tenders=[{"method": "gift", "amount": TEA, "code": "GC10002000"}]).get_json()
    assert d["ok"] and one(shop, "SELECT balance FROM gift_cards") == 1000 - TEA
    # the sale that sold the card can't be voided now that the card has been used
    r = c.post(f"/pos/sale/{g1['sale_id']}/void", data={"reason": "Wrong item"}, follow_redirects=True)
    assert b"already been used" in r.data and one(shop, "SELECT voided FROM pos_sales WHERE id=?", g1["sale_id"]) == 0
    # voiding the tea sale puts the money back on the card
    c.post(f"/pos/sale/{d['sale_id']}/void", data={"reason": "Wrong item"})
    assert one(shop, "SELECT balance FROM gift_cards") == 1000 and bal(shop, "gift_cards") == 1000
    assert one(shop, "SELECT qty_on_hand FROM items WHERE id=?", shop["tea"]) == 50
    # now the card is unused again, the sale that sold it can be voided: nothing is owed any more
    c.post(f"/pos/sale/{g1['sale_id']}/void", data={"reason": "Wrong item"})
    assert one(shop, "SELECT balance FROM gift_cards") == 0 and bal(shop, "gift_cards") == 0
    books_ok(shop)


def test_a_refund_to_store_credit_is_spent_like_a_gift_card(shop):
    c = shop["admin"]
    known = customer(shop)
    d = sell(c, [{"item_id": shop["tea"], "qty": 2}]).get_json()
    lid = one(shop, "SELECT l.id FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?",
              d["sale_id"])
    r = c.post(f"/pos/sale/{d['sale_id']}/refund", json={"lines": {str(lid): 1}, "method": "credit", "till_id": 1,
                                                         "reason": "Customer changed mind"}).get_json()
    assert r["ok"] and r["amount"] == TEA and r["store_credit"]["balance"] == TEA and r["store_credit"]["kind"] == "credit"
    code = r["store_credit"]["code"]
    assert bal(shop, "gift_cards") == TEA                                  # owed instead of paid out
    with shop["app"].app_context():
        db = get_db()
        assert L.account_balance(db, linked(db, "pos_cash")) == 2 * TEA    # no cash left the drawer
    assert one(shop, "SELECT qty_on_hand FROM items WHERE id=?", shop["tea"]) == 49
    assert c.get(f"/retail/gift-cards/{r['store_credit']['id']}/slip").status_code == 200
    # spent on the next sale
    d2 = sell(c, [{"item_id": shop["tea"], "qty": 1}], tenders=[{"method": "gift", "amount": TEA, "code": code}]).get_json()
    assert d2["ok"] and d2["method"] == "gift" and bal(shop, "gift_cards") == 0
    # a customer with a card keeps one store credit that grows
    for _ in range(2):
        s2 = sell(c, [{"item_id": shop["tea"], "qty": 1}], customer_id=known).get_json()
        l2 = one(shop, "SELECT l.id FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?",
                 s2["sale_id"])
        rr = c.post(f"/pos/sale/{s2['sale_id']}/refund", json={"lines": {str(l2): 1}, "method": "credit",
                                                               "till_id": 1}).get_json()
        assert rr["ok"] and rr["store_credit"]["customer"] == "Sample Customer"
    assert one(shop, "SELECT COUNT(*) FROM gift_cards WHERE contact_id=?", known) == 1
    assert one(shop, "SELECT balance FROM gift_cards WHERE contact_id=?", known) == 2 * TEA
    books_ok(shop)


def test_refunding_a_gift_card_line_takes_it_off_the_card(shop):
    c = shop["admin"]
    g1 = gift(c, 2000).get_json()
    lid = one(shop, "SELECT l.id FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?",
              g1["sale_id"])
    r = c.post(f"/pos/sale/{g1['sale_id']}/refund", json={"lines": {str(lid): 1}, "method": "cash", "till_id": 1})
    assert r.get_json()["ok"]
    assert one(shop, "SELECT balance FROM gift_cards") == 0 and bal(shop, "gift_cards") == 0
    books_ok(shop)


def test_tax_at_sale_charges_the_tax_once_when_the_card_is_sold(shop):
    """Some countries want the tax when a voucher is sold. Then spending the card takes that tax back off the
    sale, so it is charged once."""
    c = shop["admin"]
    c.post("/retail/gift-cards/settings", data={"tax": "sale", "expiry_months": "12", "print_code": "1"})
    r = gift(c, 1100).get_json()
    assert r["ok"]
    doc = q(shop, "SELECT d.* FROM documents d JOIN pos_sales p ON p.document_id=d.id")[0]
    assert doc["tax_total"] == 100 and doc["total"] == 1100
    card = q(shop, "SELECT * FROM gift_cards")[0]
    assert card["balance"] == 1100 and card["tax_rate"] == 10 and card["expires"] > TODAY
    assert bal(shop, "gift_cards") == 1000 and bal(shop, "gst_collected") == 100
    d = sell(c, [{"item_id": shop["tea"], "qty": 1}],
             tenders=[{"method": "gift", "amount": TEA, "code": card["code"]}]).get_json()
    assert d["ok"]
    # tea: 3.02 + 0.30 tax. The card pays 3.32, of which 0.30 was the tax already charged when it was sold.
    assert bal(shop, "gst_collected") == 100 + 30 - 30
    assert bal(shop, "gift_cards") == 1000 - 302
    with shop["app"].app_context():
        out = SC.outstanding(get_db())
        assert out["total"] == 1100 - TEA and out["ledger"] == out["total"] - out["tax_inside"]
    books_ok(shop)


def test_the_gift_card_screens_open_with_cards_without_and_for_other_programs(shop, monkeypatch):
    c = shop["admin"]
    empty = c.get("/retail/gift-cards").data
    assert b"No gift cards yet" in empty and b"Still owed to customers" in empty
    gift(c, 2500)
    page = c.get("/retail/gift-cards").data.decode()
    assert "GC10 0020 00" in page and "Matches the cards" in page and "25.00" in page
    cid = one(shop, "SELECT id FROM gift_cards")
    one_card = c.get(f"/retail/gift-cards/{cid}").data
    assert b"History" in one_card and b"Sold" in one_card
    assert c.get("/retail/gift-cards/999").status_code == 404
    assert b"No cards match" in c.get("/retail/gift-cards?q=zzzz").data
    # the same card pays an invoice in Riyeser Invoices / Accounting (Receive payments)
    cust = customer(shop, "Account Customer")
    with shop["app"].app_context():
        db = get_db()
        tea = db.execute("SELECT * FROM items WHERE id=?", (shop["tea"],)).fetchone()
        doc = L.save_document(db, "sale", dict(contact_id=cust, date=TODAY, due_date=TODAY, tax_inclusive=True),
                              [dict(item_id=tea["id"], qty=3, unit_price=TEA, tax_code_id=tea["sale_tax_code_id"])],
                              "open")
        db.commit()
    for ed in ("invoices", "plus"):
        monkeypatch.setenv("RIYESER_APP_EDITION", ed)
        pay = c.get(f"/sale/pay?contact={cust}")
        assert pay.status_code == 200 and b"Pay with a gift card or store credit" in pay.data
        assert c.get("/retail/gift-cards").status_code == 200
    r = c.post("/retail/gift-cards/pay", data={"document_id": doc, "code": "GC10002000", "amount": "", "date": TODAY},
               follow_redirects=True)
    assert b"paid by gift card" in r.data
    d = q(shop, "SELECT * FROM documents WHERE id=?", doc)[0]
    assert d["amount_paid"] == 3 * TEA and d["status"] == "paid"
    assert one(shop, "SELECT balance FROM gift_cards") == 2500 - 3 * TEA == bal(shop, "gift_cards")
    # voiding that payment in Accounting puts the money back on the card
    pid = one(shop, "SELECT MAX(id) FROM payments")
    c.post(f"/payment/{pid}/void")
    assert one(shop, "SELECT balance FROM gift_cards") == 2500 == bal(shop, "gift_cards")
    books_ok(shop)


def test_the_close_till_figures_count_gift_cards_apart_from_cash(shop):
    c = shop["admin"]
    assert c.post("/pos/shift/open", json={"till_id": 1, "float": "100.00"}).get_json()["ok"]
    gift(c, 1000)                                                           # 10.00 cash in
    sell(c, [{"item_id": shop["tea"], "qty": 1}], tenders=[{"method": "gift", "amount": TEA, "code": "GC10002000"}])
    with shop["app"].app_context():
        from riyeser.views import pos as P
        db = get_db()
        sh = P.open_shift(db, 1)
        with shop["app"].test_request_context():
            fig = P.shift_figures(db, sh)
    assert fig["cash"] == 1000 and fig["expected"] == 10000 + 1000         # the drawer only has the cash
    assert fig["other"] == [["Gift card / store credit", TEA]] and fig["total"] == 1000 + TEA
    page = c.get("/pos/close").data.decode()
    assert "Gift card / store credit" in page


# ================================================================ 2. loyalty points
def loyalty_on(s, **rates):
    c = s["admin"]
    c.post("/pos/setup", data={"mode": "retail", "features_for": "retail", "extras_shown": "1",
                               "feature_retail": ["scan", "stock", "sku", "hold", "customer", "discount", "notes"],
                               "extra": list(retail.EXTRA_KEYS)})
    if rates:
        data = {"points": "1", "spend": "1.00", "redeem_points": "100", "redeem_value": "1.00", "min_redeem": "100"}
        data.update(rates)
        c.post("/retail/loyalty/settings", data=data)


def points(s, cid):
    return one(s, "SELECT loyalty_points FROM contacts WHERE id=?", cid)


def test_loyalty_is_off_until_it_is_turned_on(shop):
    c = shop["admin"]
    cust = customer(shop)
    with shop["app"].app_context():
        assert not retail.on(get_db(), "loyalty")
    assert sell(c, [{"item_id": shop["tea"], "qty": 4}], customer_id=cust).get_json()["ok"]
    assert points(shop, cust) == 0 and b"mPoints" not in c.get("/pos/").data
    assert b"is turned off" in c.get("/retail/loyalty").data
    r = sell(c, [{"item_id": shop["tea"], "qty": 1}], customer_id=cust, tenders=[{"method": "points", "amount": TEA}])
    assert r.status_code == 400 and "turned off" in r.get_json()["error"]


def test_a_customer_earns_points_on_what_they_spend_and_not_on_gift_cards(shop):
    loyalty_on(shop)
    c = shop["admin"]
    cust = customer(shop)
    d = sell(c, [{"item_id": shop["tea"], "qty": 4}, {"gift": {"amount": 5000}}], customer_id=cust).get_json()
    assert d["ok"] and d["total"] == 4 * TEA + 5000
    assert points(shop, cust) == 13                                       # 13.28 spent on tea: 13 points
    assert d["customer"] == {"id": cust, "points": 13}
    assert {n["text"] for n in d["notes"]} >= {"Points earned: 13", "Points balance: 13"}
    assert "Points earned: 13" in c.get(f"/pos/receipt/{d['sale_id']}?view=1").data.decode()
    # nobody chosen (the walk-in customer): no points for anyone
    assert sell(c, [{"item_id": shop["tea"], "qty": 4}]).get_json()["ok"]
    assert one(shop, "SELECT COUNT(*) FROM loyalty_txns") == 1
    # 2 points for every 5.00
    c.post("/retail/loyalty/settings", data={"points": "2", "spend": "5.00", "redeem_points": "100",
                                             "redeem_value": "1.00", "min_redeem": "0"})
    sell(c, [{"item_id": shop["tea"], "qty": 4}], customer_id=cust)
    assert points(shop, cust) == 13 + 4
    books_ok(shop)


def test_points_pay_part_of_a_sale_and_post_to_loyalty_rewards(shop):
    loyalty_on(shop, redeem_points="100", redeem_value="1.00", min_redeem="100")
    c = shop["admin"]
    cust = customer(shop)
    with shop["app"].app_context():
        db = get_db()
        db.execute("UPDATE contacts SET loyalty_points=250 WHERE id=?", (cust,))
        db.commit()
    tea = [{"item_id": shop["tea"], "qty": 1}]
    # 2.00 with 200 points, the rest (1.32) in cash
    d = sell(c, tea, customer_id=cust, tenders=[{"method": "points", "amount": 200},
                                                {"method": "cash", "tendered": 200}]).get_json()
    assert d["ok"] and d["change"] == 200 - 132
    assert points(shop, cust) == 250 - 200 + 1                             # earned on the 1.32 paid in money
    assert bal(shop, "loyalty_rewards") == -200                            # an expense: what the programme cost
    doc = q(shop, "SELECT d.* FROM documents d JOIN pos_sales p ON p.document_id=d.id WHERE p.id=?", d["sale_id"])[0]
    assert doc["status"] == "paid" and doc["tax_total"] == 30              # the sale and its tax are unchanged
    assert one(shop, "SELECT ref FROM pos_tenders WHERE sale_id=? AND method='points'", d["sale_id"]) == "200"
    rc = c.get(f"/pos/receipt/{d['sale_id']}?view=1").data.decode()
    assert "Loyalty points" in rc and "Points used: 200" in rc and "Points balance: 51" in rc
    # not enough points, under the minimum, or nobody chosen: refused, nothing saved
    r = sell(c, tea, customer_id=cust, tenders=[{"method": "points", "amount": 300}, {"method": "cash", "tendered": 100}])
    assert r.status_code == 400 and "isn't enough" in r.get_json()["error"]
    r = sell(c, tea, customer_id=cust, tenders=[{"method": "points", "amount": 50}, {"method": "cash", "tendered": 500}])
    assert r.status_code == 400 and "from 100 points" in r.get_json()["error"]
    r = sell(c, tea, tenders=[{"method": "points", "amount": 100}, {"method": "cash", "tendered": 500}])
    assert r.status_code == 400 and "Choose the customer" in r.get_json()["error"]
    assert one(shop, "SELECT COUNT(*) FROM pos_sales") == 1 and points(shop, cust) == 51
    books_ok(shop)


def test_a_void_and_a_refund_put_points_right(shop):
    loyalty_on(shop)
    c = shop["admin"]
    cust = customer(shop)
    with shop["app"].app_context():
        db = get_db()
        db.execute("UPDATE contacts SET loyalty_points=300 WHERE id=?", (cust,))
        db.commit()
    d = sell(c, [{"item_id": shop["tea"], "qty": 4}], customer_id=cust,
             tenders=[{"method": "points", "amount": 300}, {"method": "cash", "tendered": 2000}]).get_json()
    assert d["ok"] and points(shop, cust) == 10                            # 300 used, 10 earned on 10.28
    c.post(f"/pos/sale/{d['sale_id']}/void", data={"reason": "Wrong item"})
    assert points(shop, cust) == 300 and bal(shop, "loyalty_rewards") == 0
    # a refund takes back what the refunded amount earned
    d = sell(c, [{"item_id": shop["tea"], "qty": 4}], customer_id=cust).get_json()
    assert points(shop, cust) == 313
    lid = one(shop, "SELECT l.id FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?",
              d["sale_id"])
    assert c.post(f"/pos/sale/{d['sale_id']}/refund", json={"lines": {str(lid): 2}, "method": "cash",
                                                            "till_id": 1}).get_json()["ok"]
    assert points(shop, cust) == 313 - 6                                   # 6.64 refunded: 6 points back
    assert c.post(f"/pos/sale/{d['sale_id']}/refund", json={"lines": {str(lid): 2}, "method": "cash",
                                                            "till_id": 1}).get_json()["ok"]
    assert points(shop, cust) == 313 - 12                                  # never more than the sale earned (13)
    books_ok(shop)


def test_adjusting_points_needs_a_manager_and_a_reason(shop):
    loyalty_on(shop)
    cust = customer(shop)
    sup, _ = add_user(shop, "sam", "supervisor", "9999", "Sam Supervisor")
    add_user(shop, "casey", "cashier")
    c = shop["app"].test_client()
    c.post("/login", data={"username": "casey", "password": "pw-synthetic1"})
    page = c.get(f"/retail/loyalty/{cust}").data
    assert b"Manager PIN" in page and b"No points yet" in page
    r = c.post(f"/retail/loyalty/{cust}/adjust", data={"direction": "add", "points": "50", "reason": "Goodwill",
                                                       "manager_pin": "1234"}, follow_redirects=True)
    assert b"A manager needs to approve this" in r.data and points(shop, cust) == 0
    r = c.post(f"/retail/loyalty/{cust}/adjust", data={"direction": "add", "points": "50", "reason": "Goodwill",
                                                       "manager_pin": "9999"}, follow_redirects=True)
    assert b"50 points added" in r.data and points(shop, cust) == 50
    log = q(shop, "SELECT * FROM pos_approvals WHERE action='points'")[0]
    assert log["approved_by"] == sup and log["amount"] == 50 and log["reason"] == "Goodwill"
    # the owner approves their own; more than the customer has can't come off
    a = shop["admin"]
    assert b"You can approve this yourself" in a.get(f"/retail/loyalty/{cust}").data
    r = a.post(f"/retail/loyalty/{cust}/adjust", data={"direction": "off", "points": "80", "reason": "Correction"},
               follow_redirects=True)
    assert b"only has 50 points" in r.data and points(shop, cust) == 50
    a.post(f"/retail/loyalty/{cust}/adjust", data={"direction": "off", "points": "20", "reason": "Correction"})
    assert points(shop, cust) == 30
    assert [t["kind"] for t in q(shop, "SELECT kind FROM loyalty_txns ORDER BY id")] == ["adjust", "adjust"]


def test_finding_a_customer_by_phone_or_card_and_adding_one_at_the_till(shop):
    loyalty_on(shop)
    c = shop["admin"]
    cust = customer(shop, phone="0400 000 001")
    c.post(f"/retail/loyalty/{cust}/card", data={"code": "loyal-0001"})
    page = c.get("/pos/").data.decode()
    assert '"phone": "0400000001"' in page and '"code": "LOYAL0001"' in page and "Add a new customer" in page
    assert b"Sample Customer" in c.get("/retail/loyalty?q=000+001").data
    assert b"Sample Customer" in c.get("/retail/loyalty?q=LOYAL-0001").data
    assert b"No customer matches" in c.get("/retail/loyalty?q=zzzz").data
    other = customer(shop, "Other Customer")
    r = c.post(f"/retail/loyalty/{other}/card", data={"code": "LOYAL 0001"}, follow_redirects=True)
    assert b"Another customer already has that loyalty card" in r.data
    new = c.post("/retail/customers/quick", json={"name": "New Shopper", "phone": "0400 000 009"}).get_json()
    assert new["ok"] and new["phone"] == "0400000009"
    dup = c.post("/retail/customers/quick", json={"name": "Someone Else", "phone": "0400-000-001"})
    assert dup.status_code == 400 and "Sample Customer already has that phone number" in dup.get_json()["error"]
    assert c.post("/retail/customers/quick", json={"name": " "}).status_code == 400
    assert sell(c, [{"item_id": shop["tea"], "qty": 1}], customer_id=new["id"]).get_json()["customer"]["points"] == 3
    rep = c.get("/retail/loyalty").data.decode()
    assert "New Shopper" in rep and "Points customers hold" in rep


def test_points_stay_on_the_shared_customer_for_the_other_programs(shop, monkeypatch):
    loyalty_on(shop)
    c = shop["admin"]
    cust = customer(shop)
    sell(c, [{"item_id": shop["tea"], "qty": 4}], customer_id=cust)
    for ed in ("invoices", "plus", "bookings"):
        monkeypatch.setenv("RIYESER_APP_EDITION", ed)
        page = c.get("/retail/loyalty")
        assert page.status_code == 200 and b"Sample Customer" in page.data
        assert b"Earned on a sale" in c.get(f"/retail/loyalty/{cust}").data
    assert c.get("/retail/loyalty/9999").status_code == 404


def test_the_2_11_0_file_gets_loyalty_columns_with_everyone_at_zero(old):
    c = old["admin"]
    c.get("/pos/")
    assert one(old, "SELECT COUNT(*) FROM contacts WHERE loyalty_points<>0") == 0
    loyalty_on(old)
    cust = one(old, "SELECT id FROM contacts WHERE name='Sample Customer'")
    assert sell(c, [{"item_id": old["tea"], "qty": 4}], customer_id=cust).get_json()["customer"]["points"] == 13
    with old["app"].app_context():
        assert books_consistent(get_db()) == []


# ================================================================ 3. priced options (modifiers)
def option_group(c, name="Size", required=True, max_pick="1", choices=(("Small", "", "", "1"), ("Large", "1.00", "", "1")),
                 items=(), gid=None):
    data = {"name": name, "max_pick": max_pick, "choice_id": [""] * len(choices),
            "choice_name": [x[0] for x in choices], "choice_price": [x[1] for x in choices],
            "choice_stock": [str(x[2]) for x in choices], "choice_qty": [x[3] for x in choices],
            "item": [str(i) for i in items]}
    if required:
        data["required"] = "1"
    return c.post(f"/retail/options/group/{gid}" if gid else "/retail/options/group", data=data, follow_redirects=True)


def choice(s, name):
    return one(s, "SELECT id FROM option_choices WHERE name=? AND active=1", name)


def stock_item(s, sku="SHOT", name="Espresso shot", cost=40, qty=100):
    with s["app"].app_context():
        db = get_db()
        tea = db.execute("SELECT * FROM items WHERE id=?", (s["tea"],)).fetchone()
        sup = db.execute("SELECT id FROM contacts WHERE kind='supplier'").fetchone()[0]
        iid = db.execute("INSERT INTO items (sku, name, is_inventoried, is_sold, is_bought, income_account_id,"
                         " expense_account_id, asset_account_id, sell_price, buy_price, sale_tax_code_id, active)"
                         " VALUES (?,?,1,0,1,?,?,?,0,?,?,1)", (sku, name, tea["income_account_id"],
                                                             tea["expense_account_id"], tea["asset_account_id"], cost,
                                                             tea["sale_tax_code_id"])).lastrowid
        L.save_document(db, "purchase", dict(contact_id=sup, date=TODAY),
                        [dict(item_id=iid, qty=qty, unit_price=cost, tax_code_id=tea["sale_tax_code_id"])], "open")
        db.commit()
    return iid


def test_options_add_to_the_price_show_on_the_receipt_and_must_be_chosen_when_required(shop):
    c = shop["admin"]
    assert b"No options yet" in c.get("/retail/options").data
    r = option_group(c, items=[shop["tea"]])
    assert b"Size saved: 2 choices on 1 product" in r.data
    option_group(c, "Extras", required=False, max_pick="any",
                 choices=(("Honey", "0.50", "", "1"), ("Lemon", "", "", "1")), items=[shop["tea"]])
    page = c.get("/pos/").data.decode()
    assert '"options"' in page and "mOpt" in page and '"Large"' in page
    small, large, honey, lemon = (choice(shop, n) for n in ("Small", "Large", "Honey", "Lemon"))
    # the size must be chosen
    r = sell(c, [{"item_id": shop["tea"], "qty": 1}])
    assert r.status_code == 400 and r.get_json()["error"] == "Choose a Size for Tea."
    r = sell(c, [{"item_id": shop["tea"], "qty": 1, "mods": [small, large]}])
    assert r.status_code == 400 and "Only 1 of Size" in r.get_json()["error"]
    r = sell(c, [{"item_id": shop["tea"], "qty": 1, "mods": [large, 9999]}])
    assert r.status_code == 400 and "doesn't have one of the options" in r.get_json()["error"]
    assert one(shop, "SELECT COUNT(*) FROM pos_sales") == 0
    # Large (+1.00) with honey (+0.50) and lemon: 3.32 + 1.50 each, tax included
    d = sell(c, [{"item_id": shop["tea"], "qty": 2, "mods": [large, honey, lemon], "note": "extra hot"}]).get_json()
    assert d["ok"] and d["total"] == 2 * (TEA + 150)
    line = q(shop, "SELECT l.* FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?",
             d["sale_id"])[0]
    assert line["description"] == "Tea (Large, Honey, Lemon; extra hot)" and line["unit_price"] == TEA + 150
    assert line["tax_amount"] == round(2 * (TEA + 150) / 11)
    import json as J
    assert [(m["group"], m["name"], m["price"]) for m in J.loads(line["options"])] == [
        ("Size", "Large", 100), ("Extras", "Honey", 50), ("Extras", "Lemon", 0)]
    assert "Tea (Large, Honey, Lemon; extra hot)" in c.get(f"/pos/receipt/{d['sale_id']}?view=1").data.decode()
    # the report: what sold
    rep = c.get("/retail/options").data.decode()
    assert "What sold" in rep and "Honey" in rep and "$1.00" in rep and "$2.00" in rep
    books_ok(shop)


def test_an_option_tied_to_a_stock_item_takes_stock_and_a_refund_or_void_puts_it_back(shop):
    c = shop["admin"]
    shot = stock_item(shop)
    option_group(c, "Extras", required=False, max_pick="any", choices=(("Extra shot", "0.50", shot, "2"),),
                 items=[shop["tea"]])
    extra = choice(shop, "Extra shot")
    d = sell(c, [{"item_id": shop["tea"], "qty": 3, "mods": [extra]}]).get_json()
    assert d["ok"] and d["total"] == 3 * (TEA + 50)
    assert one(shop, "SELECT qty_on_hand FROM items WHERE id=?", shot) == 100 - 6      # 2 shots each
    assert one(shop, "SELECT qty_on_hand FROM items WHERE id=?", shop["tea"]) == 47
    books_ok(shop)                                                          # stock value == the Inventory account
    lid = one(shop, "SELECT l.id FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?",
              d["sale_id"])
    assert c.post(f"/pos/sale/{d['sale_id']}/refund", json={"lines": {str(lid): 1}, "method": "cash",
                                                            "till_id": 1}).get_json()["amount"] == TEA + 50
    assert one(shop, "SELECT qty_on_hand FROM items WHERE id=?", shot) == 96
    books_ok(shop)
    d2 = sell(c, [{"item_id": shop["tea"], "qty": 1, "mods": [extra]}]).get_json()
    c.post(f"/pos/sale/{d2['sale_id']}/void", data={"reason": "Wrong item"})
    assert one(shop, "SELECT qty_on_hand FROM items WHERE id=?", shot) == 96
    assert one(shop, "SELECT qty_on_hand FROM items WHERE id=?", shop["tea"]) == 48
    # not enough of the option's stock: the same "sell anyway?" question as any item
    with shop["app"].app_context():
        db = get_db()
        L.stock_adjust(db, shot, TODAY, -95)
        db.commit()
    r = sell(c, [{"item_id": shop["tea"], "qty": 1, "mods": [extra]}])
    assert r.status_code == 409 and "Espresso shot" in r.get_json()["error"]
    books_ok(shop)


def test_options_work_with_promotions_held_sales_and_changes_to_the_group(shop):
    c = shop["admin"]
    option_group(c, items=[shop["tea"]])
    large = choice(shop, "Large")
    c.post("/pos/promotions", data={"what": "save", "name": "Tea time", "kind": "percent", "value": "10",
                                    "scope": "item", "item_id": str(shop["tea"])})
    d = sell(c, [{"item_id": shop["tea"], "qty": 1, "mods": [large]}], expect_total=round((TEA + 100) * 0.9)).get_json()
    assert d["ok"] and d["total"] == 389                                    # 10% off the item with its option
    # a held sale keeps the options, with the right price
    h = c.post("/pos/order", json={"order_type": "retail", "lines": [{"item_id": shop["tea"], "qty": 2,
                                                                      "mods": [large]}]}).get_json()
    assert h["ok"] and h["order"]["lines"][0]["opts"] == "Large" and h["order"]["lines"][0]["price"] == TEA + 100
    assert h["order"]["lines"][0]["mods"] == [large] and h["order"]["total"] == round(2 * (TEA + 100) * 0.9)
    # renaming a choice and taking one off: past sales keep what they said
    gid = one(shop, "SELECT id FROM option_groups")
    small = choice(shop, "Small")
    r = c.post(f"/retail/options/group/{gid}", data={
        "name": "Cup size", "max_pick": "1", "required": "1", "choice_id": [str(large), ""],
        "choice_name": ["Jumbo", ""], "choice_price": ["1.50", ""], "choice_stock": ["", ""], "choice_qty": ["1", "1"],
        "item": [str(shop["tea"])]}, follow_redirects=True)
    assert b"Cup size saved: 1 choice on 1 product" in r.data
    assert one(shop, "SELECT active FROM option_choices WHERE id=?", small) == 0
    assert sell(c, [{"item_id": shop["tea"], "qty": 1, "mods": [small]}]).status_code == 400
    assert "Tea (Large)" in c.get(f"/pos/receipt/{d['sale_id']}?view=1").data.decode()
    # removing the group: the product sells plainly again
    c.post(f"/retail/options/group/{gid}", data={"what": "remove"})
    assert sell(c, [{"item_id": shop["tea"], "qty": 1}], expect_total=round(TEA * 0.9)).get_json()["ok"]
    books_ok(shop)


def test_options_switched_off_are_ignored_and_the_screens_say_so(shop):
    c = shop["admin"]
    option_group(c, items=[shop["tea"]])
    c.post("/pos/setup", data={"mode": "retail", "features_for": "retail", "extras_shown": "1"})
    assert b"is turned off" in c.get("/retail/options").data and b"mOpt" not in c.get("/pos/").data
    d = sell(c, [{"item_id": shop["tea"], "qty": 1}]).get_json()             # no size asked for
    assert d["ok"] and d["total"] == TEA
    books_ok(shop)


def test_the_options_page_for_one_product_and_who_may_change_it(shop):
    c = shop["admin"]
    option_group(c)                                                          # no products yet
    gid = one(shop, "SELECT id FROM option_groups")
    page = c.get(f"/retail/options?item={shop['tea']}").data.decode()
    assert "Options on Tea" in page and "Size" in page
    c.post(f"/retail/options/item/{shop['tea']}", data={"group": [str(gid)]})
    assert one(shop, "SELECT COUNT(*) FROM item_option_groups WHERE item_id=?", shop["tea"]) == 1
    assert b"Options (sizes, extras" in c.get(f"/inventory/{shop['tea']}/edit").data
    add_user(shop, "casey", "cashier")
    cash = shop["app"].test_client()
    cash.post("/login", data={"username": "casey", "password": "pw-synthetic1"})
    r = cash.post(f"/retail/options/item/{shop['tea']}", data={}, follow_redirects=True)
    assert one(shop, "SELECT COUNT(*) FROM item_option_groups WHERE item_id=?", shop["tea"]) == 1
    assert cash.get("/retail/options/group/999").status_code == 404


# ================================================================ 4. laybys, and sales charged to account
def layby(c, s, cust, qty=10, deposit=1000, **kw):
    return c.post("/pos/layby", json={"lines": [{"item_id": s["tea"], "qty": qty}], "customer_id": cust,
                                      "deposit": deposit, "method": "cash", "till_id": 1, **kw})


def cash_in_till(s):
    with s["app"].app_context():
        db = get_db()
        return L.account_balance(db, linked(db, "pos_cash"))


def test_a_layby_holds_a_deposit_as_a_liability_until_it_is_completed(shop):
    c = shop["admin"]
    cust = customer(shop)
    assert b"No open laybys" in c.get("/retail/laybys").data
    c.post("/pos/shift/open", json={"till_id": 1, "float": "100.00"})
    r = layby(c, shop, None)
    assert r.status_code == 400 and "Choose the customer" in r.get_json()["error"]
    r = layby(c, shop, cust, deposit=3320)
    assert r.status_code == 400 and "normal sale" in r.get_json()["error"]
    d = layby(c, shop, cust).get_json()                                     # 10 teas = 33.20, 10.00 deposit
    assert d["ok"] and d["total"] == 3320 and d["paid"] == 1000 and d["balance"] == 2320 and d["number"] == "LB00001"
    lid = d["id"]
    assert bal(shop, "layby_deposits") == 1000 and cash_in_till(shop) == 1000
    assert one(shop, "SELECT COUNT(*) FROM pos_sales") == 0                   # not a sale yet
    assert one(shop, "SELECT qty_on_hand FROM items WHERE id=?", shop["tea"]) == 50   # stock stays until handed over
    with shop["app"].app_context():
        db = get_db()
        inc = db.execute("SELECT COALESCE(SUM(l.credit-l.debit),0) FROM journal_lines l JOIN accounts a ON"
                         " a.id=l.account_id WHERE a.type='income'").fetchone()[0]
        assert inc == 0 and bal(shop, "gst_collected") == 0                   # no income or tax on a deposit
    # a later payment; paying it all here is refused (use "pay the rest")
    r = c.post(f"/retail/laybys/{lid}/pay", data={"amount": "5.00", "method": "card"}, follow_redirects=True)
    assert b"is left to pay on LB00001" in r.data
    r = c.post(f"/retail/laybys/{lid}/pay", data={"amount": "18.20", "method": "cash"}, follow_redirects=True)
    assert b"to finish it" in r.data
    assert bal(shop, "layby_deposits") == 1500
    page = c.get(f"/retail/laybys/{lid}").data.decode()
    assert "Take a payment" in page and "$18.20" in page and "Deposit" in page
    assert c.get(f"/retail/laybys/{lid}/slip").status_code == 200
    # the till's close screen counts the cash deposit in the drawer
    with shop["app"].app_context():
        from riyeser.views import pos as P
        db = get_db()
        with shop["app"].test_request_context():
            fig = P.shift_figures(db, P.open_shift(db, 1))
    assert fig["expected"] == 10000 + 1000 and fig["layby"]["taken"] == 1500 and fig["layby"]["card"] == 500
    # complete it: the sale is made now, paid by the deposits held and the rest in cash
    r = c.post(f"/retail/laybys/{lid}/complete", data={"method": "cash", "tendered": "20.00"}, follow_redirects=True)
    assert b"paid in full and handed over" in r.data and b"change" in r.data
    lb = q(shop, "SELECT * FROM laybys WHERE id=?", lid)[0]
    assert lb["status"] == "completed" and lb["sale_id"]
    doc = q(shop, "SELECT * FROM documents WHERE id=?", lb["document_id"])[0]
    assert doc["status"] == "paid" and doc["total"] == 3320 and doc["tax_total"] == 302
    assert bal(shop, "layby_deposits") == 0 and bal(shop, "gst_collected") == 302
    assert one(shop, "SELECT qty_on_hand FROM items WHERE id=?", shop["tea"]) == 40
    tenders = q(shop, "SELECT method, amount FROM pos_tenders WHERE sale_id=? ORDER BY id", lb["sale_id"])
    assert [(t["method"], t["amount"]) for t in tenders] == [("deposit", 1500), ("cash", 1820)]
    assert cash_in_till(shop) == 1000 + 1820
    assert "Layby deposits" in c.get(f"/pos/receipt/{lb['sale_id']}?view=1").data.decode()
    assert b"LB00001" in c.get("/retail/laybys?show=completed").data
    books_ok(shop)


def test_cancelling_a_layby_pays_back_the_deposit_less_the_fee_kept(shop):
    c = shop["admin"]
    cust = customer(shop)
    c.post("/retail/laybys/settings", data={"min_deposit_pct": "20", "weeks": "4", "cancel_fee_pct": "10",
                                            "cancel_fee_min": "2.00"})
    r = layby(c, shop, cust, deposit=100)
    lid = layby(c, shop, cust, deposit=1000).get_json()["id"]
    assert b'value="3.32"' in c.get(f"/retail/laybys/{lid}").data             # 10% of 33.20
    r = c.post(f"/retail/laybys/{lid}/cancel", data={"fee": "3.30", "refund_method": "cash", "reason": "Moved away"},
               follow_redirects=True)
    assert b"cancelled" in r.data and b"6.70" in r.data
    assert bal(shop, "layby_deposits") == 100                                  # the other (small) layby's
    assert bal(shop, "layby_fees") == 300 and bal(shop, "gst_collected") == 30       # the fee is income, with tax
    assert cash_in_till(shop) == 100 + 1000 - 670
    assert one(shop, "SELECT status FROM laybys WHERE id=?", lid) == "cancelled"
    assert one(shop, "SELECT COUNT(*) FROM pos_approvals WHERE action='refund'") == 1
    # to store credit instead of cash
    lid2 = one(shop, "SELECT id FROM laybys WHERE status='open'")
    r = c.post(f"/retail/laybys/{lid2}/cancel", data={"fee": "0", "refund_method": "credit"}, follow_redirects=True)
    assert b"Store credit code" in r.data and bal(shop, "gift_cards") == 100 and bal(shop, "layby_deposits") == 0
    assert one(shop, "SELECT balance FROM gift_cards WHERE contact_id=?", cust) == 100
    books_ok(shop)


def test_a_small_deposit_and_a_cancellation_need_a_manager(shop):
    cust = customer(shop)
    add_user(shop, "sam", "supervisor", "9999", "Sam Supervisor")
    add_user(shop, "casey", "cashier")
    c = shop["app"].test_client()
    c.post("/login", data={"username": "casey", "password": "pw-synthetic1"})
    r = layby(c, shop, cust, deposit=100)                                     # under 20%
    assert r.status_code == 400 and "at least 20%" in r.get_json()["error"]
    lid = layby(c, shop, cust, deposit=700).get_json()["id"]
    assert b"Manager PIN" in c.get(f"/retail/laybys/{lid}").data
    r = c.post(f"/retail/laybys/{lid}/cancel", data={"fee": "0", "refund_method": "cash", "manager_pin": "0000"},
               follow_redirects=True)
    assert b"A manager needs to approve this" in r.data and one(shop, "SELECT status FROM laybys") == "open"
    r = c.post(f"/retail/laybys/{lid}/cancel", data={"fee": "0", "refund_method": "cash", "manager_pin": "9999"},
               follow_redirects=True)
    assert one(shop, "SELECT status FROM laybys") == "cancelled" and bal(shop, "layby_deposits") == 0
    books_ok(shop)


def test_a_layby_keeps_the_days_prices_and_promotions(shop):
    c = shop["admin"]
    cust = customer(shop)
    c.post("/pos/promotions", data={"what": "save", "name": "Tea time", "kind": "percent", "value": "10",
                                    "scope": "sale"})
    lid = layby(c, shop, cust, deposit=1000).get_json()["id"]
    assert one(shop, "SELECT total FROM laybys WHERE id=?", lid) == 2988      # 33.20 less 10%
    with shop["app"].app_context():
        db = get_db()
        db.execute("UPDATE pos_promotions SET active=0")
        db.execute("UPDATE items SET sell_price=500 WHERE id=?", (shop["tea"],))     # the price goes up later
        db.commit()
    c.post(f"/retail/laybys/{lid}/complete", data={"method": "card"})
    doc = q(shop, "SELECT d.* FROM documents d JOIN laybys l ON l.document_id=d.id WHERE l.id=?", lid)[0]
    assert doc["total"] == 2988 and doc["status"] == "paid"
    books_ok(shop)


def account_customer(s, cust, limit="", terms="14"):
    return s["admin"].post(f"/retail/accounts/{cust}", data={"account_customer": "1", "credit_limit": limit,
                                                             "terms_days": terms}, follow_redirects=True)


def test_charging_a_sale_to_account_leaves_an_open_invoice_in_the_shared_books(shop, monkeypatch):
    c = shop["admin"]
    cust = customer(shop, "Example Builders Pty Ltd")
    tea = [{"item_id": shop["tea"], "qty": 10}]
    on_acct = [{"method": "account", "amount": 3320}]
    r = sell(c, tea, customer_id=cust, tenders=on_acct)
    assert r.status_code == 400 and "Only an account customer" in r.get_json()["error"]
    assert b"No account customers yet" in c.get("/retail/accounts").data
    assert b"can now charge sales" in account_customer(shop, cust, limit="50.00").data
    assert '"account_sales"' in c.get("/pos/").data.decode() and f'"{cust}": ' in c.get("/pos/").data.decode()
    d = sell(c, tea, customer_id=cust, tenders=on_acct).get_json()
    assert d["ok"] and d["method"] == "account" and d["change"] == 0
    doc = q(shop, "SELECT d.* FROM documents d JOIN pos_sales p ON p.document_id=d.id WHERE p.id=?", d["sale_id"])[0]
    assert doc["status"] == "open" and doc["amount_paid"] == 0 and doc["total"] == 3320
    from datetime import date, timedelta
    assert doc["due_date"] == (date.today() + timedelta(days=14)).isoformat()
    assert cash_in_till(shop) == 0 and one(shop, "SELECT qty_on_hand FROM items WHERE id=?", shop["tea"]) == 40
    with shop["app"].app_context():
        db = get_db()
        assert L.account_balance(db, linked(db, "receivables")) == 3320
    # over the credit limit: refused, nothing sold
    r = sell(c, tea, customer_id=cust, tenders=on_acct)
    assert r.status_code == 400 and "over their credit limit" in r.get_json()["error"]
    assert one(shop, "SELECT COUNT(*) FROM pos_sales") == 1
    # part cash, the rest on account
    d2 = sell(c, [{"item_id": shop["tea"], "qty": 2}], customer_id=cust,
              tenders=[{"method": "account", "amount": 500}, {"method": "cash", "tendered": 200}]).get_json()
    assert d2["ok"] and d2["change"] == 200 - 164
    # Invoices and Accounting see the same invoice, and take the payment
    for ed in ("invoices", "plus"):
        monkeypatch.setenv("RIYESER_APP_EDITION", ed)
        assert doc["number"].encode() in c.get(f"/sale/pay?contact={cust}").data
        assert b"Example Builders" in c.get("/retail/accounts").data
    with shop["app"].app_context():
        db = get_db()
        L.record_payment(db, "in", cust, linked(db, "default_bank"), TODAY, [(doc["id"], 3320)])
        db.commit()
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    assert one(shop, "SELECT status FROM documents WHERE id=?", doc["id"]) == "paid"
    books_ok(shop)


def test_a_refund_of_an_account_sale_comes_off_what_they_owe(shop):
    c = shop["admin"]
    cust = customer(shop, "Example Builders Pty Ltd")
    account_customer(shop, cust)
    d = sell(c, [{"item_id": shop["tea"], "qty": 4}], customer_id=cust,
             tenders=[{"method": "account", "amount": 4 * TEA}]).get_json()
    info = c.get(f"/pos/sale/{d['sale_id']}/lines").get_json()
    assert info["method"] == "account" and info["on_account"] == 4 * TEA
    lid = info["lines"][0]["id"]
    r = c.post(f"/pos/sale/{d['sale_id']}/refund", json={"lines": {str(lid): 1}, "method": "account", "till_id": 1})
    assert r.get_json()["ok"]
    doc = q(shop, "SELECT d.* FROM documents d JOIN pos_sales p ON p.document_id=d.id WHERE p.id=?", d["sale_id"])[0]
    assert doc["total"] - doc["amount_paid"] == 3 * TEA and doc["status"] == "open" and cash_in_till(shop) == 0
    with shop["app"].app_context():
        db = get_db()
        assert L.account_balance(db, linked(db, "receivables")) == 3 * TEA
        L.record_payment(db, "in", cust, linked(db, "default_bank"), TODAY, [(doc["id"], 3 * TEA)])
        db.commit()
    r = c.post(f"/pos/sale/{d['sale_id']}/refund", json={"lines": {str(lid): 1}, "method": "account", "till_id": 1})
    assert r.status_code == 400 and "still owing" in r.get_json()["error"]     # it is paid now: refund another way
    books_ok(shop)


def test_laybys_and_account_sales_off_and_on_the_2_11_0_file(old):
    c = old["admin"]
    c.get("/pos/")
    cust = one(old, "SELECT id FROM contacts WHERE name='Sample Customer'")
    assert one(old, "SELECT account_customer FROM contacts WHERE id=?", cust) == 0
    d = c.post("/pos/layby", json={"lines": [{"item_id": old["mug"], "qty": 2}], "customer_id": cust,
                                   "deposit": 1000, "method": "cash", "till_id": 1}).get_json()
    assert d["ok"] and d["total"] == 3000
    c.post(f"/retail/laybys/{d['id']}/complete", data={"method": "cash"})
    assert one(old, "SELECT status FROM laybys") == "completed"
    with old["app"].app_context():
        assert books_consistent(get_db()) == []
    c.post("/pos/setup", data={"mode": "retail", "features_for": "retail", "extras_shown": "1"})
    assert b"is turned off" in c.get("/retail/laybys").data and b"is turned off" in c.get("/retail/accounts").data
    r = c.post("/pos/layby", json={"lines": [{"item_id": old["mug"], "qty": 1}], "customer_id": cust, "deposit": 500})
    assert r.status_code == 400 and "turned off" in r.get_json()["error"]


def test_an_account_customer_pays_at_the_till_oldest_invoice_first(shop):
    c = shop["admin"]
    cust = customer(shop, "Example Builders Pty Ltd")
    account_customer(shop, cust)
    c.post("/pos/shift/open", json={"till_id": 1, "float": "100.00"})
    for n in (1, 2):
        assert sell(c, [{"item_id": shop["tea"], "qty": n}], customer_id=cust,
                    tenders=[{"method": "account", "amount": n * TEA}]).get_json()["ok"]
    page = c.get("/retail/accounts").data.decode()
    assert "Take a payment" in page and "$9.96" in page                       # 3 teas owed
    r = c.post(f"/retail/accounts/{cust}/pay", data={"amount": "20.00", "method": "cash"}, follow_redirects=True)
    assert b"more than their open invoices" in r.data
    r = c.post(f"/retail/accounts/{cust}/pay", data={"amount": "5.00", "method": "cash"}, follow_redirects=True)
    assert b"Payment taken" in r.data
    docs = q(shop, "SELECT total, amount_paid, status FROM documents WHERE contact_id=? ORDER BY id", cust)
    assert [(d["amount_paid"], d["status"]) for d in docs] == [(TEA, "paid"), (500 - TEA, "open")]
    assert cash_in_till(shop) == 500
    with shop["app"].app_context():
        from riyeser.views import pos as P
        db = get_db()
        with shop["app"].test_request_context():
            fig = P.shift_figures(db, P.open_shift(db, 1))
    assert fig["expected"] == 10000 + 500 and fig["account_paid"] == 500 and fig["cash"] == 0
    assert "On account" in dict(map(tuple, fig["other"]))
    books_ok(shop)


# ================================================================ 5. exchanges in one step
def mug(s, price=1364, qty=20, cost=500):
    """A second stocked product: Mug, 15.00 with tax."""
    with s["app"].app_context():
        db = get_db()
        tea = db.execute("SELECT * FROM items WHERE id=?", (s["tea"],)).fetchone()
        sup = db.execute("SELECT id FROM contacts WHERE kind='supplier'").fetchone()[0]
        iid = db.execute("INSERT INTO items (sku, name, is_inventoried, is_sold, is_bought, income_account_id,"
                         " expense_account_id, asset_account_id, sell_price, buy_price, sale_tax_code_id, category,"
                         " active) VALUES ('MUG','Mug',1,1,1,?,?,?,?,?,?,'Homewares',1)",
                         (tea["income_account_id"], tea["expense_account_id"], tea["asset_account_id"], price, cost,
                          tea["sale_tax_code_id"])).lastrowid
        L.save_document(db, "purchase", dict(contact_id=sup, date=TODAY),
                        [dict(item_id=iid, qty=qty, unit_price=cost, tax_code_id=tea["sale_tax_code_id"])], "open")
        db.commit()
    return iid


def first_line(s, sale_id):
    return one(s, "SELECT l.id FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?"
                  " ORDER BY l.id", sale_id)


def stock(s, iid):
    return one(s, "SELECT qty_on_hand FROM items WHERE id=?", iid)


def test_an_exchange_for_something_dearer_takes_the_difference(shop):
    c = shop["admin"]
    m = mug(shop)
    c.post("/pos/shift/open", json={"till_id": 1, "float": "100.00"})
    old_sale = sell(c, [{"item_id": shop["tea"], "qty": 3}]).get_json()         # 9.96
    lid = first_line(shop, old_sale["sale_id"])
    ret = {"ret": {"sale_id": old_sale["sale_id"], "line_id": lid, "qty": 2}}       # 2 teas back: 6.64
    d = sell(c, [ret, {"item_id": m, "qty": 1}], tenders=[{"method": "cash", "tendered": 1000}],
             expect_total=1500 - 2 * TEA).get_json()
    assert d["ok"] and d["total"] == 1500 and d["change"] == 1000 - (1500 - 2 * TEA) and d["method"] == "split"
    assert d["exchange"] == {"returned": 2 * TEA, "towards": 2 * TEA, "back": 0, "method": "exchange",
                             "store_credit": None}
    assert stock(shop, shop["tea"]) == 49 and stock(shop, m) == 19              # 2 teas back on the shelf, a mug gone
    tenders = q(shop, "SELECT method, amount FROM pos_tenders WHERE sale_id=? ORDER BY id", d["sale_id"])
    assert [(t["method"], t["amount"]) for t in tenders] == [("exchange", 2 * TEA), ("cash", 1500 - 2 * TEA)]
    rf = q(shop, "SELECT * FROM pos_refunds")[0]
    assert rf["amount"] == 2 * TEA and rf["exchange_amount"] == 2 * TEA and rf["method"] == "exchange" \
        and rf["exchange_sale_id"] == d["sale_id"] and rf["tax"] == 61
    assert bal(shop, "exchange_clearing") == 0                                   # nothing left in between
    assert bal(shop, "gst_collected") == 91 - 61 + 136                           # 3 teas, less 2 back, plus the mug
    assert cash_in_till(shop) == 3 * TEA + 1500 - 2 * TEA
    rc = c.get(f"/pos/receipt/{d['sale_id']}?view=1").data.decode()
    assert "Returned (" in rc and "2 x Tea" in rc and "Returned items" in rc
    with shop["app"].app_context():
        from riyeser.views import pos as P
        db = get_db()
        with shop["app"].test_request_context():
            fig = P.shift_figures(db, P.open_shift(db, 1))
    assert fig["refund_cash"] == 0 and fig["expected"] == 10000 + cash_in_till(shop)   # no cash went back
    # the exchange's new sale can't be voided (the return would be left hanging); its items can be refunded
    r = c.post(f"/pos/sale/{d['sale_id']}/void", data={"reason": "Wrong item"}, follow_redirects=True)
    assert b"part of an exchange" in r.data
    books_ok(shop)


def test_an_exchange_for_something_cheaper_gives_the_difference_back(shop):
    c = shop["admin"]
    m = mug(shop)
    c.post("/pos/shift/open", json={"till_id": 1, "float": "100.00"})
    old_sale = sell(c, [{"item_id": m, "qty": 1}]).get_json()                    # 15.00
    lid = first_line(shop, old_sale["sale_id"])
    ret = {"ret": {"sale_id": old_sale["sale_id"], "line_id": lid, "qty": 1}}
    d = sell(c, [ret, {"item_id": shop["tea"], "qty": 1}], tenders=[], refund_method="cash",
             expect_total=TEA - 1500).get_json()
    assert d["ok"] and d["total"] == TEA and d["method"] == "exchange" and d["drawer"] is True
    assert d["exchange"]["returned"] == 1500 and d["exchange"]["towards"] == TEA and d["exchange"]["back"] == 1500 - TEA
    assert cash_in_till(shop) == 1500 - (1500 - TEA) and bal(shop, "exchange_clearing") == 0
    assert stock(shop, m) == 20 and stock(shop, shop["tea"]) == 49
    with shop["app"].app_context():
        from riyeser.views import pos as P
        db = get_db()
        with shop["app"].test_request_context():
            fig = P.shift_figures(db, P.open_shift(db, 1))
    assert fig["refund_cash"] == 1500 - TEA and fig["expected"] == 10000 + TEA
    # the difference as store credit instead
    old2 = sell(c, [{"item_id": m, "qty": 1}]).get_json()
    ret2 = {"ret": {"sale_id": old2["sale_id"], "line_id": first_line(shop, old2["sale_id"]), "qty": 1}}
    d2 = sell(c, [ret2, {"item_id": shop["tea"], "qty": 1}], tenders=[], refund_method="credit").get_json()
    assert d2["ok"] and d2["exchange"]["store_credit"]["balance"] == 1500 - TEA == bal(shop, "gift_cards")
    books_ok(shop)


def test_an_even_swap_a_plain_return_and_what_is_refused(shop):
    c = shop["admin"]
    old_sale = sell(c, [{"item_id": shop["tea"], "qty": 2}]).get_json()
    lid = first_line(shop, old_sale["sale_id"])
    ret = lambda n: {"ret": {"sale_id": old_sale["sale_id"], "line_id": lid, "qty": n}}
    # even: one tea back, one tea out, nothing to pay
    d = sell(c, [ret(1), {"item_id": shop["tea"], "qty": 1}], tenders=[], expect_total=0).get_json()
    assert d["ok"] and d["exchange"]["back"] == 0 and stock(shop, shop["tea"]) == 48
    # only returning: an ordinary refund, no new sale
    d = sell(c, [ret(1)], tenders=[], refund_method="cash").get_json()
    assert d["ok"] and d["refund_only"] and d["amount"] == TEA and d["paid_back"] == TEA
    assert one(shop, "SELECT COUNT(*) FROM pos_sales") == 2 and stock(shop, shop["tea"]) == 49
    # nothing left to return on that receipt; two receipts at once; a voided sale
    r = sell(c, [ret(1), {"item_id": shop["tea"], "qty": 1}], tenders=[])
    assert r.status_code == 400 and "more than was sold" in r.get_json()["error"]
    other = sell(c, [{"item_id": shop["tea"], "qty": 1}]).get_json()
    r = sell(c, [ret(1), {"ret": {"sale_id": other["sale_id"], "line_id": first_line(shop, other["sale_id"]), "qty": 1}},
                 {"item_id": shop["tea"], "qty": 1}], tenders=[])
    assert r.status_code == 400 and "one receipt at a time" in r.get_json()["error"]
    assert one(shop, "SELECT COUNT(*) FROM pos_sales") == 3 and one(shop, "SELECT COUNT(*) FROM pos_refunds") == 2
    found = c.get("/pos/exchange/find?q=" + one(shop, "SELECT number FROM documents WHERE side='sale' ORDER BY id")).get_json()
    assert len(found["sales"]) == 1 and len(c.get("/pos/exchange/find").get_json()["sales"]) == 3
    books_ok(shop)


def test_staff_need_a_manager_for_the_return_side_of_an_exchange(shop):
    add_user(shop, "sam", "supervisor", "9999", "Sam Supervisor")
    add_user(shop, "casey", "cashier")
    c = shop["app"].test_client()
    c.post("/login", data={"username": "casey", "password": "pw-synthetic1"})
    old_sale = sell(c, [{"item_id": shop["tea"], "qty": 2}]).get_json()
    ret = {"ret": {"sale_id": old_sale["sale_id"], "line_id": first_line(shop, old_sale["sale_id"]), "qty": 1}}
    r = sell(c, [ret, {"item_id": shop["tea"], "qty": 2}])
    assert r.status_code == 400 and "manager" in r.get_json()["error"]
    assert one(shop, "SELECT COUNT(*) FROM pos_sales") == 1 and stock(shop, shop["tea"]) == 48
    ap = c.post("/pos/approve", json={"action": "refund", "ref": old_sale["sale_id"], "amount": TEA,
                                      "reason": "Wrong item", "pin": "9999"}).get_json()
    d = sell(c, [ret, {"item_id": shop["tea"], "qty": 2}], return_approval_id=ap["approval_id"]).get_json()
    assert d["ok"] and d["exchange"]["returned"] == TEA and stock(shop, shop["tea"]) == 47
    books_ok(shop)


def test_exchanges_off_and_on_a_2_11_0_file(old):
    c = old["admin"]
    c.get("/pos/")
    sid = one(old, "SELECT MIN(id) FROM pos_sales")                              # the fixture's sale: 2 teas + a mug
    lid = one(old, "SELECT l.id FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id WHERE p.id=?"
                   " AND l.item_id=?", sid, old["mug"])
    ret = {"ret": {"sale_id": sid, "line_id": lid, "qty": 1}}
    d = sell(c, [ret, {"item_id": old["tea"], "qty": 5}], tenders=[{"method": "cash", "tendered": 500}]).get_json()
    assert d["ok"] and d["exchange"]["returned"] == 1500 and d["total"] == 5 * TEA
    with old["app"].app_context():
        assert books_consistent(get_db()) == []
    c.post("/pos/setup", data={"mode": "retail", "features_for": "retail", "extras_shown": "1"})
    r = sell(c, [{"ret": {"sale_id": sid, "line_id": lid, "qty": 1}}, {"item_id": old["tea"], "qty": 1}])
    assert r.status_code == 400 and "turned off" in r.get_json()["error"]
    assert b"mExch" not in c.get("/pos/").data


# ================================================================ 6. barcode and shelf labels
def test_code128_and_ean13_are_encoded_to_the_standard():
    """Checked against ReportLab's own barcode tables (ReportLab is already used for the PDFs): the same bars."""
    from riyeser import barcodes as BC
    assert len(BC.CODE128) == 107 and len(set(BC.CODE128)) == 107
    assert all(sum(map(int, p)) == 11 for p in BC.CODE128[:106]) and sum(map(int, BC.CODE128[106])) == 13
    import reportlab.graphics.barcode.code128 as rl
    for v in range(107):
        assert "".join(str(ord(ch.lower()) - 96) for ch in rl._patterns[v]) == BC.CODE128[v]
    # set B for text, set C (two numbers a symbol) for an even run of numbers; check symbol = weighted sum mod 103
    assert BC.code128_values("AB-1") == [104, 33, 34, 13, 17, (104 + 33 + 68 + 39 + 68) % 103, 106]
    assert BC.code128_values("123456") == [105, 12, 34, 56, (105 + 12 + 68 + 168) % 103, 106]
    assert BC.code128_values("12345")[0] == 104                              # an odd count of numbers: set B
    bits = BC.code128_modules("TEA-01")
    assert len(bits) == 11 * (1 + 6 + 1) + 13 and bits.startswith("11010010000") and bits.endswith("1100011101011")
    with pytest.raises(ValueError):
        BC.code128_values("café")
    # EAN-13: check digit, the 95 bars, and the same left / right halves as ReportLab
    assert BC.ean_check_digit("400638133393") == "1" and BC.is_ean13("4006381333931")
    assert not BC.is_ean13("4006381333932") and BC.as_ean13("036000291452") == "0036000291452"      # a UPC-A
    bars = BC.ean13_modules("4006381333931")
    assert len(bars) == 95 and bars[:3] == "101" and bars[45:50] == "01010" and bars[-3:] == "101"
    from reportlab.graphics.barcode.eanbc import Ean13BarcodeWidget
    w = Ean13BarcodeWidget("4006381333931")
    left = []
    w._encode_left("4006381333931", left.append)
    assert bars[3:45] == "".join(left)
    assert bars[50:92] == "".join(w._right[int(ch)] for ch in "333931")
    # an in-store barcode: the 20 range, valid, different for every product, and never one already used
    a, b2 = BC.new_ean13(7), BC.new_ean13(8)
    assert a.startswith("20") and BC.is_ean13(a) and BC.is_ean13(b2) and a != b2
    assert BC.new_ean13(7, taken={a}) != a
    assert BC.modules("9300000000017")[0] == "code128"                       # 13 numbers with a wrong check digit
    svg = BC.svg("4006381333931")
    assert svg.startswith("<svg") and "crispEdges" in svg and svg.count("<rect") == 1 + 30 and BC.svg("café") == ""


def test_the_labels_screen_makes_barcodes_and_lays_out_each_label_size(shop):
    c = shop["admin"]
    m = mug(shop)                                                               # no barcode yet
    page = c.get("/retail/labels").data.decode()
    assert "1 product has no barcode" in page and "Make barcodes" in page and "Tea" in page and "Mug" in page
    assert "$15.00" in page and "9300000000017" in page                        # the price as the customer pays it
    r = c.post("/retail/labels/barcodes", follow_redirects=True)
    assert b"1 product now has a barcode" in r.data
    from riyeser import barcodes as BC
    code = one(shop, "SELECT barcodes FROM items WHERE id=?", m)
    assert BC.is_ean13(code) and code.startswith("20")
    assert one(shop, "SELECT barcodes FROM items WHERE id=?", shop["tea"]) == "9300000000017"     # untouched
    assert b"Every product already has a barcode" in c.post("/retail/labels/barcodes", follow_redirects=True).data
    assert f'"barcodes": ["{code}"]' in c.get("/pos/").data.decode()            # the till scans it
    # a sheet: 3 mugs and 2 teas after 4 used labels; name, price, barcode on each
    sheet = c.get(f"/retail/labels/sheet?size=a4-24&skip=4&show=name,price,barcode&items={m}x3,{shop['tea']}x2").data.decode()
    assert sheet.count('class="lb"') == 5 and sheet.count("<svg") == 5 and sheet.count("$15.00") == 3
    assert "size:A4" in sheet and "repeat(3,63.5mm)" in sheet and sheet.count("<div></div>") == 4
    assert "onload" not in sheet and code in sheet
    assert 'onload="setTimeout(()=>window.print(),300)"' in c.get(f"/retail/labels/sheet?items={m}x1&print=1").data.decode()
    for size, mark in (("a4-65", "repeat(5,38.1mm)"), ("a4-21", "repeat(3,63.5mm)"), ("a4-14", "repeat(2,99.1mm)"),
                       ("letter-30", "size:letter"), ("letter-10", "repeat(2,101.6mm)")):
        assert mark in c.get(f"/retail/labels/sheet?size={size}&items={m}x40").data.decode()
    roll = c.get(f"/retail/labels/sheet?size=roll-58&show=name,price&items={m}x2").data.decode()
    assert "size:58mm auto" in roll and roll.count('class="pg"') == 2 and "<svg" not in roll
    assert "size:80mm auto" in c.get(f"/retail/labels/sheet?size=roll-80&items={m}x1").data.decode()
    assert b"No labels chosen" in c.get("/retail/labels/sheet").data
    many = c.get(f"/retail/labels/sheet?size=a4-65&items={m}x70").data.decode()
    assert many.count('class="pg"') == 2 and many.count('class="lb"') == 70      # a second sheet after 65
    assert b"Print a label" in c.get(f"/inventory/{m}/edit").data
    assert b"No product matches" in c.get("/retail/labels?q=zzzz").data


def test_labels_off_and_who_may_make_barcodes(shop):
    c = shop["admin"]
    m = mug(shop)
    add_user(shop, "casey", "cashier")
    cash = shop["app"].test_client()
    cash.post("/login", data={"username": "casey", "password": "pw-synthetic1"})
    assert cash.get("/retail/labels").status_code == 200                        # a cashier can print labels
    cash.post("/retail/labels/barcodes")
    assert one(shop, "SELECT barcodes FROM items WHERE id=?", m) is None        # but not change products
    c.post("/pos/setup", data={"mode": "retail", "features_for": "retail", "extras_shown": "1"})
    assert b"is turned off" in c.get("/retail/labels").data and b"is turned off" in c.get("/retail/labels/sheet").data


# ================================================================ 7. buy X get Y, and bundles
def promo(c, **kw):
    data = {"what": "save", "name": "Deal", "kind": "percent", "value": "10", "scope": "sale"}
    data.update(kw)
    return c.post("/pos/promotions", data=data, follow_redirects=True)


def deal(**kw):
    """A promotion as riyeser.pos_promos.price() takes it."""
    p = dict(id=1, name="Deal", kind="bxgy", value=100, scope="sale", category=None, item_id=None, start=None,
             end=None, days=[], time_from=None, time_to=None, code=None, buy_qty=2, get_qty=1, get_scope="same",
             get_item_id=None, get_category=None, bundle=[])
    p.update(kw)
    return p


def cart(*rows):
    return [dict(item_id=i, parent_id=None, category=cat, qty=q, price=p, manual_pct=0) for i, cat, q, p in rows]


def test_buy_x_get_y_frees_the_cheapest_and_never_stacks():
    from riyeser import pos_promos as PR
    # buy 2 get 1 free on anything: 3 teas -> one free; 6 -> two free; 5 -> one free
    for qty, free in ((2, 0), (3, 1), (5, 1), (6, 2)):
        out, _w = PR.price([deal()], cart((1, "Drinks", qty, 332)))
        assert out[0]["total"] == (qty - free) * 332 and (out[0]["promo"] or {}).get("saved", 0) == free * 332
    # mixed prices: the cheapest of each three is the free one
    out, _w = PR.price([deal()], cart((1, "Drinks", 1, 332), (2, "Homewares", 2, 1500)))
    assert [x["total"] for x in out] == [0, 3000] and out[0]["promo"]["name"] == "Deal" and out[1]["promo"] is None
    # only one category counts; 50% off instead of free
    out, _w = PR.price([deal(scope="category", category="Drinks", value=50)],
                       cart((1, "Drinks", 3, 332), (2, "Homewares", 3, 1500)))
    assert [x["total"] for x in out] == [3 * 332 - 166, 4500]
    # buy a mug, get a tea free (another product): one tea free for each mug, no more
    p = deal(scope="item", item_id=2, buy_qty=1, get_qty=1, get_scope="item", get_item_id=1)
    out, _w = PR.price([p], cart((1, "Drinks", 3, 332), (2, "Homewares", 2, 1500)))
    assert [x["total"] for x in out] == [332, 3000]
    out, _w = PR.price([p], cart((1, "Drinks", 3, 332)))                       # no mug: no deal
    assert out[0]["total"] == 996 and out[0]["promo"] is None
    # it never adds to another promotion: the item gets whichever takes more off
    ten = deal(id=2, name="Ten", kind="percent", value=10)
    out, _w = PR.price([deal(), ten], cart((1, "Drinks", 3, 332), (2, "Homewares", 1, 1500)))
    assert out[0]["total"] == 664 and out[0]["promo"]["name"] == "Deal"       # a free tea beats 10% off the teas
    assert out[1]["total"] == 1350 and out[1]["promo"]["name"] == "Ten"       # the mug only has the 10%
    eighty = deal(id=2, name="Eighty", kind="percent", value=80)
    out, _w = PR.price([deal(), eighty], cart((1, "Drinks", 3, 332)))
    assert out[0]["total"] == 199 and out[0]["promo"]["name"] == "Eighty"
    # an item sold by weight (1.5 of it) isn't part of a deal
    out, _w = PR.price([deal()], cart((1, "Drinks", 1.5, 332), (1, "Drinks", 1.5, 332)))
    assert all(x["promo"] is None for x in out)
    # a code: only with the code
    assert PR.price([deal(code="B2G1")], cart((1, "Drinks", 3, 332)))[0][0]["total"] == 996
    assert PR.price([deal(code="B2G1")], cart((1, "Drinks", 3, 332)), codes=["b2g1"])[0][0]["total"] == 664


def test_a_bundle_prices_the_whole_set_and_shares_the_saving_to_the_cent():
    from riyeser import pos_promos as PR
    b = deal(kind="bundle", value=1500, bundle=[dict(item_id=1, qty=2), dict(item_id=2, qty=1)])   # 2 teas + a mug
    out, _w = PR.price([b], cart((1, "Drinks", 2, 332), (2, "Homewares", 1, 1500)))
    assert sum(x["total"] for x in out) == 1500 and out[0]["promo"]["saved"] + out[1]["promo"]["saved"] == 664
    out, _w = PR.price([b], cart((1, "Drinks", 5, 332), (2, "Homewares", 2, 1500)))   # two sets, one tea over
    assert sum(x["total"] for x in out) == 2 * 1500 + 332
    out, _w = PR.price([b], cart((1, "Drinks", 1, 332), (2, "Homewares", 1, 1500)))   # not the whole set
    assert sum(x["total"] for x in out) == 1832 and all(x["promo"] is None for x in out)
    # a set split over several lines (one with a typed discount that is smaller than the deal)
    lines = cart((1, "Drinks", 1, 332), (2, "Homewares", 1, 1500), (1, "Drinks", 1, 332))
    lines[2]["manual_pct"] = 5
    assert sum(x["total"] for x in PR.price([b], lines)[0]) == 1500
    # an item in the bundle isn't also in a buy 2 get 1 made later
    out, _w = PR.price([b, deal(id=2, name="B2G1")], cart((1, "Drinks", 3, 332), (2, "Homewares", 1, 1500)))
    assert sum(x["total"] for x in out) == 1500 + 332


def test_deals_at_the_till_on_the_receipt_and_in_the_books(shop):
    c = shop["admin"]
    m = mug(shop)
    r = promo(c, name="Tea 3 for 2", kind="bxgy", buy_qty="2", get_qty="1", get_pct="100", scope="item",
              item_id=str(shop["tea"]), get_scope="same")
    assert b"Tea 3 for 2 saved" in r.data and b"Buy 2 get 1 free" in r.data
    r = promo(c, name="Tea set", kind="bundle", bundle_item=[str(shop["tea"]), str(m), "", "", ""],
              bundle_qty=["2", "1", "1", "1", "1"], bundle_price="16.00")
    assert b"Tea set saved" in r.data and b"Bundle for $16.00" in r.data
    lines = [{"item_id": shop["tea"], "qty": 3}]
    # the till asks the server for the price (the deal isn't worked out in the till's own script)
    p = c.post("/pos/price", json={"lines": lines}).get_json()
    assert p["ok"] and p["lines"][0]["total"] == 664 and p["lines"][0]["promo"] == {"name": "Tea 3 for 2", "saved": 332}
    assert sell(c, lines, expect_total=996).status_code == 409                   # the wrong total is refused
    d = sell(c, lines, expect_total=664).get_json()
    assert d["ok"] and d["total"] == 664
    doc = q(shop, "SELECT d.* FROM documents d JOIN pos_sales p ON p.document_id=d.id WHERE p.id=?", d["sale_id"])[0]
    assert doc["total"] == 664 and doc["tax_total"] == 60                        # tax on what was paid
    assert stock(shop, shop["tea"]) == 47                                        # all three left the shelf
    rc = c.get(f"/pos/receipt/{d['sale_id']}?view=1").data.decode()
    assert "Tea 3 for 2" in rc and "-$3.32" in rc and "$9.96" in rc
    # 2 teas + a mug: the bundle (16.00, saving 5.64) beats nothing else here
    d = sell(c, [{"item_id": shop["tea"], "qty": 2}, {"item_id": m, "qty": 1}], expect_total=1600).get_json()
    assert d["ok"] and "Tea set" in c.get(f"/pos/receipt/{d['sale_id']}?view=1").data.decode()
    # a held sale shows the deal's total too
    h = c.post("/pos/order", json={"order_type": "retail", "lines": lines}).get_json()
    assert h["order"]["total"] == 664
    books_ok(shop)


def test_deal_forms_are_checked_and_the_switch_turns_deals_off(shop):
    c = shop["admin"]
    m = mug(shop)
    page = c.get("/pos/promotions?new=1").data.decode()
    assert "Buy X get Y" in page and "Bundle price" in page
    assert b"how many to buy" in promo(c, kind="bxgy", buy_qty="0", get_qty="1").data
    assert b"Choose the product they get" in promo(c, kind="bxgy", buy_qty="1", get_qty="1", get_scope="item").data
    assert b"at least two items" in promo(c, kind="bundle", bundle_item=[str(m)], bundle_qty=["1"],
                                           bundle_price="5.00").data
    assert b"must be less" in promo(c, kind="bundle", bundle_item=[str(m), str(shop["tea"])],
                                    bundle_qty=["1", "1"], bundle_price="20.00").data
    assert one(shop, "SELECT COUNT(*) FROM pos_promotions") == 0
    promo(c, name="B2G1", kind="bxgy", buy_qty="2", get_qty="1", scope="sale")
    assert one(shop, "SELECT COUNT(*) FROM pos_promotions") == 1
    assert c.post("/pos/price", json={"lines": [{"item_id": shop["tea"], "qty": 3}]}).get_json()["lines"][0]["total"] == 664
    # off in POS setup: the deal stops running (it is kept), and can't be made
    c.post("/pos/setup", data={"mode": "retail", "features_for": "retail", "extras_shown": "1"})
    assert c.post("/pos/price", json={"lines": [{"item_id": shop["tea"], "qty": 3}]}).get_json()["lines"][0]["total"] == 996
    assert sell(c, [{"item_id": shop["tea"], "qty": 3}], expect_total=996).get_json()["ok"]
    page = c.get("/pos/promotions").data.decode()
    assert "is off in POS setup" in page and "Bundle price" not in c.get("/pos/promotions?new=1").data.decode()
    assert b"turned off in POS setup" in promo(c, name="Again", kind="bxgy", buy_qty="2", get_qty="1").data
    books_ok(shop)


def test_a_gift_card_on_a_sale_is_never_discounted_by_a_promotion(shop):
    c = shop["admin"]
    promo(c, name="Ten off all", kind="percent", value="10", scope="sale")
    d = sell(c, [{"item_id": shop["tea"], "qty": 1}, {"gift": {"amount": 5000, "code": "PROMO-GC-1"}}],
             expect_total=round(TEA * 0.9) + 5000).get_json()
    assert d["ok"] and one(shop, "SELECT balance FROM gift_cards") == 5000
    books_ok(shop)
