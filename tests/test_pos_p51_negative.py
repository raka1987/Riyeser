"""POS 2.13.0, the owner's decision (4 Dec 2026): stock can't go below zero unless the product (or the business
default) allows it, or an administrator overrides that one sale with their PIN and a reason (recorded). Enforced by the
server. Every company file blocks, new or upgraded from 2.12.0 (the owner: "update all"; no "Sell anyway?" any more).
Synthetic data only."""
import pytest

from riyeser.db import get_db
from riyeser import ledger as L
from tests.test_pos_p51_fixtures import nz, q, books_ok, TODAY  # noqa: F401
from tests.test_pos_p51_discounts import shop, staff, PAY  # noqa: F401
from tests.test_qa_apps import ids


@pytest.fixture
def two(shop):
    """A Gizmo with 2 in stock at Main."""
    with shop["app"].app_context():
        db = get_db()
        acc, tc = ids(db)
        gz = db.execute("INSERT INTO items (sku, name, is_inventoried, is_sold, is_bought, income_account_id,"
                        " expense_account_id, asset_account_id, sell_price, buy_price, sale_tax_code_id, active)"
                        " VALUES ('G1','Gizmo',1,1,1,?,?,?,1000,400,?,1)",
                        (acc["4-1000"], acc["5-1000"], acc["1-1300"], tc["GST"])).lastrowid
        sup = db.execute("SELECT id FROM contacts WHERE kind='supplier'").fetchone()[0]
        L.save_document(db, "purchase", dict(contact_id=sup, date=TODAY),
                        [dict(item_id=gz, qty=2, unit_price=400, tax_code_id=tc["ZER"])], "open")
        db.commit()
    shop["g"] = gz
    return shop


def body(s, qty=3):
    return dict(lines=[{"item_id": s["g"], "qty": qty}], till_id=1, tenders=PAY)


def on_hand(s):
    return q(s, "SELECT qty_on_hand FROM items WHERE id=?", s["g"])[0][0]


def test_a_new_file_blocks_by_default(two):
    assert q(two, "SELECT pos_negative_stock FROM company")[0][0] == "block"
    r = two["cass"].post("/pos/sale", json=body(two))
    d = r.get_json()
    assert r.status_code == 400 and not d["ok"]
    assert d["error"].startswith("Only 2 in stock at Main — ask an admin to override")
    assert d["approval"]["action"] == "stock" and d["approval"]["key"] == "stock_approval_id"
    assert d["approval"]["need_pin"]
    assert d["approval"]["who"] == "administrator"          # the till says "Administrator PIN", not "Manager PIN"
    assert "sell_anyway" not in (d.get("confirm_key") or "")
    # "sell anyway" from the till does nothing now
    assert not two["cass"].post("/pos/sale", json=dict(body(two), sell_anyway=True)).get_json()["ok"]
    assert on_hand(two) == 2


def test_only_an_administrator_overrides_one_sale_and_it_is_recorded(two):
    c = two["cass"]
    need = c.post("/pos/sale", json=body(two)).get_json()["approval"]
    cart = dict(lines=body(two)["lines"], till_id=1)
    # a manager (Sales: Full, not an administrator) can't
    r = c.post("/pos/approve", json={"action": "stock", "ref": need["ref"], "reason": "Count is wrong", "pin": "9999",
                                     "till_id": 1, "cart": cart}).get_json()
    assert not r["ok"] and "administrator" in r["error"]
    # no reason, no approval
    r = c.post("/pos/approve", json={"action": "stock", "ref": need["ref"], "pin": "4242", "till_id": 1,
                                     "cart": cart}).get_json()
    assert not r["ok"]
    a = c.post("/pos/approve", json={"action": "stock", "ref": need["ref"], "reason": "Count is wrong", "pin": "4242",
                                     "till_id": 1, "cart": cart}).get_json()
    assert a["ok"], a
    # an approval for 3 doesn't cover 4
    assert not c.post("/pos/sale", json=dict(body(two, 4), stock_approval_id=a["approval_id"])).get_json()["ok"]
    d = c.post("/pos/sale", json=dict(body(two), stock_approval_id=a["approval_id"])).get_json()
    assert d["ok"], d
    assert on_hand(two) == -1
    ov = q(two, "SELECT o.qty, o.on_hand, o.reason, o.source, o.ref, ru.username, au.username FROM stock_overrides o"
                " JOIN users ru ON ru.id=o.requested_by JOIN users au ON au.id=o.approved_by")
    num = q(two, "SELECT number FROM documents d JOIN pos_sales p ON p.document_id=d.id WHERE p.id=?", d["sale_id"])[0][0]
    assert [tuple(r) for r in ov] == [(3, 2, "Count is wrong", "Till sale", num, "cass", "admin")]
    assert q(two, "SELECT COUNT(*) FROM audit_log WHERE action='stock_override'")[0][0] == 1
    # used once
    assert not c.post("/pos/sale", json=dict(body(two, 1), stock_approval_id=a["approval_id"])).get_json()["ok"]
    # the PIN is never stored or logged
    assert not q(two, "SELECT COUNT(*) FROM audit_log WHERE details LIKE '%4242%'")[0][0]
    books_ok(two)


def test_product_and_business_settings(two):
    a = two["admin"]
    # the product allows it: sold without asking
    with two["app"].app_context():
        db = get_db()
        db.execute("UPDATE items SET allow_negative=1 WHERE id=?", (two["g"],))
        db.commit()
    assert two["cass"].post("/pos/sale", json=body(two)).get_json()["ok"]
    assert on_hand(two) == -1
    # business setting Allow, product Never: refused
    assert a.post("/pos/setup/negative-stock", data={"negative_stock": "allow"}).status_code == 302
    with two["app"].app_context():
        db = get_db()
        db.execute("UPDATE items SET allow_negative=0 WHERE id=?", (two["w"],))
        db.commit()
    r = two["cass"].post("/pos/sale", json=dict(lines=[{"item_id": two["w"], "qty": 500}], till_id=1,
                                                tenders=[{"method": "cash", "tendered": 9999999}],
                                                confirm_big=True)).get_json()
    assert not r["ok"] and "Only 120 in stock at Main" in r["error"]


def test_only_an_administrator_changes_the_settings(two):
    c = two["sam"]
    c.post("/pos/setup/negative-stock", data={"negative_stock": "allow"})
    assert q(two, "SELECT pos_negative_stock FROM company")[0][0] == "block"
    # a non-administrator saving the product can't change it
    with two["app"].app_context():
        from riyeser.views.inventory import _save_negative
        from flask import g
        db = get_db()
        with two["app"].test_request_context():
            g.user = db.execute("SELECT * FROM users WHERE username='sam'").fetchone()
            _save_negative(db, two["g"], {"allow_negative": "1"})
            g.user = db.execute("SELECT * FROM users WHERE username='admin'").fetchone()
        db.commit()
    assert q(two, "SELECT allow_negative FROM items WHERE id=?", two["g"])[0][0] is None
    two["admin"].post("/pos/setup/negative-stock", data={"negative_stock": "allow"})
    assert q(two, "SELECT pos_negative_stock FROM company")[0][0] == "allow"
    assert q(two, "SELECT COUNT(*) FROM audit_log WHERE action='stock_negative_setting'")[0][0] == 1


def test_an_upgraded_file_blocks_like_a_new_one_and_asks_nothing(two):
    """The owner (4 Dec 2026): no current users, so every file blocks by default; no notice to choose."""
    from riyeser import stock_policy as SP
    with two["app"].app_context():
        db = get_db()
        db.execute("UPDATE company SET pos_negative_stock=NULL")      # as a 2.12.0 file is before the upgrade runs
        assert SP.mode(db) == "block"                                 # treated as Block straight away
        db.commit()
    r = two["cass"].post("/pos/sale", json=body(two)).get_json()
    assert not r["ok"] and r["approval"]["action"] == "stock" and r.get("confirm_key") != "sell_anyway"
    assert not two["cass"].post("/pos/sale", json=dict(body(two), sell_anyway=True)).get_json()["ok"]
    page = two["admin"].get("/pos/setup").get_data(as_text=True)
    assert "New in 2.13.0" not in page and "Sell anyway" not in page and "Blocked (the standard setting)" in page
    with two["app"].app_context():
        db = get_db()
        SP.ensure_schema(db)                                          # opening the file sets it for good
        db.commit()
    assert q(two, "SELECT pos_negative_stock FROM company")[0][0] == "block"
    # the product page offers the 2.13.0 choice only (no "Never sell more than is in stock" box any more)
    page = two["admin"].get(f"/inventory/{two['g']}/edit").get_data(as_text=True)
    assert 'name="allow_negative"' in page and "block_oversell" not in page
    # an administrator's choice of Allow is kept when the file is opened again
    two["admin"].post("/pos/setup/negative-stock", data={"negative_stock": "allow"})
    with two["app"].app_context():
        db = get_db()
        SP.ensure_schema(db)
        db.commit()
    assert q(two, "SELECT pos_negative_stock FROM company")[0][0] == "allow"
    assert on_hand(two) == 2


def test_adjustments_cant_go_below_zero(two):
    from riyeser.ledger import stock_adjust, PostingError
    with two["app"].app_context():
        db = get_db()
        with pytest.raises(PostingError, match="can't go below zero"):
            stock_adjust(db, two["g"], TODAY, -3)
        db.rollback()
        stock_adjust(db, two["g"], TODAY, -2)       # down to zero is fine
        db.commit()
    assert on_hand(two) == 0


def test_back_office_invoice_needs_an_admin_and_a_reason(two, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "accounting")      # invoices are in Riyeser Accounting (same file)
    with two["app"].app_context():
        db = get_db()
        acc, tc = ids(db)
        cust = db.execute("INSERT INTO contacts (kind, name) VALUES ('customer','Synthetic Customer')").lastrowid
        db.commit()
    form = {"contact_id": cust, "date": TODAY, "status": "open", "line_item": two["g"], "line_description": "Gizmo",
            "line_qty": "3", "line_price": "10.00", "line_discount": "", "line_tax": "", "line_account": "",
            "line_job": "", "amount_checked": "1"}
    staff_c, _ = staff(two, "ivy", "manager")
    r = staff_c.post("/sale/new", data=dict(form, sell_anyway="1", sell_anyway_reason="x"))
    assert on_hand(two) == 2, r.status_code
    two["admin"].post("/sale/new", data=dict(form, sell_anyway="1"))   # no reason
    assert on_hand(two) == 2
    two["admin"].post("/sale/new", data=dict(form, sell_anyway="1", sell_anyway_reason="Customer order"))
    assert on_hand(two) == -1
    assert q(two, "SELECT source, reason FROM stock_overrides")[0][:] == ("Invoice", "Customer order")


def test_the_till_names_who_approves_and_initials_leave_out_brackets(two):
    from riyeser.views.pos import initials
    assert [initials(n) for n in ("Alex (owner)", "Priya Tevita", "sam", "", "Dr. Sam [temp] 2")] == \
        ["A", "PT", "S", "?", "DS"]
    with two["app"].app_context():
        db = get_db()
        db.execute("UPDATE users SET full_name='Alex (owner)' WHERE username='admin'")
        db.commit()
    page = two["admin"].get("/pos/").get_data(as_text=True)
    assert 'id="apPinLbl"' in page and "o.who==='administrator'" in page
    assert ">A</span>" in page and "A(" not in page
