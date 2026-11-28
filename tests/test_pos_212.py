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
