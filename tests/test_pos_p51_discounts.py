"""POS Phase 5.1 (b): discount limits and approval. Limits for everyone, a role, a person and a location (% and an
optional amount; the strictest wins); the cashier's own discounts added up per line and for the whole sale (6% then
6% = 11.64%); promotions under their own rules; over the limit: a reason and a manager's PIN, checked when the sale is
completed, for that one cart, till and cashier, used once, rate-limited, the PIN never stored or logged, and an audit
record. Synthetic data only (the NZ company from the fixtures: GST 15%)."""
import pytest

from tests.test_pos_p51_fixtures import nz, q, books_ok  # noqa: F401  (nz is the fixture)

PAY = [{"method": "cash", "tendered": 100000}]


def staff(s, name, preset, pin=None):
    data = {"username": name, "password": "pw-synthetic1", "preset": preset, "full_name": name.title()}
    if pin:
        data["till_pin"] = pin
    s["admin"].post("/users/save", data=data)
    c = s["app"].test_client()
    c.post("/login", data={"username": name, "password": "pw-synthetic1"})
    if pin:
        c.post("/pos/cashier/unlock", json={"pin": pin, "till_id": 1})
    return c, q(s, "SELECT id FROM users WHERE username=?", name)[0][0]


@pytest.fixture
def shop(nz):
    nz["cass"], nz["cass_id"] = staff(nz, "cass", "cashier", "1111")
    nz["sam"], nz["sam_id"] = staff(nz, "sam", "supervisor", "9999")
    nz["admin"].post("/pos/approvals", data={"what": "pin", "user_id": 1, "pin": "4242"})   # the owner's PIN
    return nz


def cart(s, qty=1, line=6, basket=6, till=1):
    return dict(lines=[{"item_id": s["w"], "qty": qty, "discount_pct": line}], basket_discount_pct=basket, till_id=till)


def sell(c, body, **kw):
    return c.post("/pos/sale", json=dict(body, tenders=PAY, **kw))


def approve(c, body, need, pin="9999", reason="Price match"):
    return c.post("/pos/approve", json={"action": "discount", "ref": need["ref"], "amount": need["amount"],
                                        "reason": reason, "pin": pin, "till_id": body["till_id"],
                                        "cart": body}).get_json()


def test_two_6pct_discounts_are_11_64pct_and_need_approval_then_the_approval_completes_it(shop):
    c, body = shop["cass"], cart(shop)
    r = sell(c, body)
    d = r.get_json()
    assert r.status_code == 400 and not d["ok"] and "manager" in d["error"]
    need = d["approval"]
    assert need["what"] == "Discount of 11.64%" and need["amount"] == 11500 - 10161 and "10% limit" in need["detail"]
    assert q(shop, "SELECT COUNT(*) FROM pos_sales")[0][0] == 0          # nothing was sold
    a = approve(c, body, need)
    assert a["ok"] and a["approver"] == "Sam", a
    d = sell(c, body, approval_id=a["approval_id"]).get_json()
    assert d["ok"] and d["total"] == 10161, d
    line = q(shop, "SELECT manual_pct, net_amount + tax_amount FROM document_lines WHERE document_id="
                   "(SELECT document_id FROM pos_sales WHERE id=?)", d["sale_id"])[0]
    assert round(line[0], 2) == 11.64 and line[1] == 10161
    rec = q(shop, "SELECT action, amount, reason, requested_by, approved_by, method, policy, round(pct, 2),"
                  " original_total, final_total, till_id, used_at IS NOT NULL, cart_hash FROM pos_approvals")[0]
    assert tuple(rec)[:12] == ("discount", 1339, "Price match", shop["cass_id"], shop["sam_id"], "PIN", "Everyone",
                               11.64, 11500, 10161, 1, 1)
    assert rec["cart_hash"]
    log = " ".join(r[0] for r in q(shop, "SELECT details FROM audit_log WHERE action='pos_approval'"))
    assert "11.64%" in log and "cass" in log and "Sam" in log and "Price match" in log
    books_ok(shop)


def test_an_approval_is_used_once_and_any_change_needs_a_new_one(shop):
    c, body = shop["cass"], cart(shop)
    need = sell(c, body).get_json()["approval"]
    a = approve(c, body, need)
    # a different quantity, another till, another % or another cashier: refused with this approval
    shop["admin"].post("/pos/setup", data={"mode": "retail", "features_for": "retail", "feature_retail": ["discount"],
                                           "till_name_1": "Till 1", "new_till": "Till 2"})
    assert q(shop, "SELECT COUNT(*) FROM pos_tills WHERE active=1")[0][0] == 2
    for changed in (cart(shop, qty=2), cart(shop, till=2), cart(shop, basket=7)):
        r = sell(c, changed, approval_id=a["approval_id"]).get_json()
        assert not r["ok"] and r.get("approval"), changed
    other, _ = staff(shop, "jo", "cashier", "2222")
    assert not sell(other, body, approval_id=a["approval_id"]).get_json()["ok"]
    assert sell(c, body, approval_id=a["approval_id"]).get_json()["ok"]        # the cart it was made for
    again = sell(c, body, approval_id=a["approval_id"]).get_json()              # used up
    assert not again["ok"] and again.get("approval")
    assert q(shop, "SELECT COUNT(*) FROM pos_sales")[0][0] == 1


def test_the_till_cannot_get_an_approval_for_a_different_cart_than_it_sends(shop):
    c, body = shop["cass"], cart(shop)
    need = sell(c, body).get_json()["approval"]
    big = cart(shop, qty=5, line=30, basket=30)
    r = c.post("/pos/approve", json={"action": "discount", "ref": need["ref"], "reason": "Price match", "pin": "9999",
                                     "till_id": 1, "cart": big}).get_json()
    assert not r["ok"] and "changed" in r["error"]
    # an approval made the old way (no cart) never pays for a discount over the limit
    old = c.post("/pos/approve", json={"action": "discount", "amount": 99, "reason": "Price match", "pin": "9999",
                                       "till_id": 1}).get_json()
    assert old["ok"]
    assert not sell(c, body, approval_id=old["approval_id"]).get_json()["ok"]


def test_role_person_and_location_limits_the_strictest_wins_and_an_amount_limit(shop):
    a = shop["admin"]
    a.post("/pos/approvals", data={"what": "rules", "method": "either", "discount": "1", "discount_limit": "20",
                                   "close": "1", "close_limit": "2.00"})
    c = shop["cass"]
    assert sell(c, cart(shop, line=15, basket=0)).get_json()["ok"]                 # everyone: 20%
    a.post("/pos/approvals", data={"what": "policy_add", "scope": "role", "role": "cashier", "max_pct": "12"})
    a.post("/pos/approvals", data={"what": "policy_add", "scope": "user", "user_id": shop["cass_id"], "max_pct": "8"})
    r = sell(c, cart(shop, line=9, basket=0)).get_json()
    assert not r["ok"] and "8% limit" in r["approval"]["detail"] and "Person: Cass" in r["approval"]["detail"]
    a.post("/inventory/locations", data={"new_name": "Wharf St"})
    loc = q(shop, "SELECT id FROM stock_locations WHERE name='Wharf St'")[0][0]
    a.post("/pos/approvals", data={"what": "policy_add", "scope": "location", "location_id": loc, "max_pct": "5"})
    a.post("/inventory/transfers/new", data={"from_id": 1, "to_id": loc, "line_item": shop["w"], "line_qty": 10,
                                             "then": "send"})                   # stock to sell at Wharf St
    tl = q(shop, "SELECT l.id, t.id FROM stock_transfer_lines l JOIN stock_transfers t ON t.id=l.transfer_id")[0]
    a.post(f"/inventory/transfers/{tl[1]}/receive", data={f"recv_{tl[0]}": 10})
    assert sell(c, cart(shop, line=7, basket=0)).get_json()["ok"]                  # the till is at Main, not Wharf St
    a.post("/pos/setup", data={"mode": "retail", "features_for": "retail", "feature_retail": ["discount"],
                               "till_name_1": "Till 1", "till_stock_1": str(loc)})
    r = sell(c, cart(shop, line=7, basket=0)).get_json()
    assert not r["ok"] and "5% limit" in r["approval"]["detail"]
    # an amount limit: $5 off at most, whatever the %
    pid = q(shop, "SELECT id FROM pos_discount_policies WHERE scope='location'")[0][0]
    a.post("/pos/approvals", data={"what": "policy_off", "id": pid})
    a.post("/pos/approvals", data={"what": "policy_add", "scope": "role", "role": "cashier", "max_pct": "50",
                                   "max_amount": "5.00"})
    assert sell(c, cart(shop, line=4, basket=0)).get_json()["ok"]                   # $4.60 off
    r = sell(c, cart(shop, qty=2, line=4, basket=0)).get_json()                     # $9.20 off
    assert not r["ok"] and "5.00 limit" in r["approval"]["detail"]
    audit = [x[0] for x in q(shop, "SELECT details FROM audit_log WHERE action='pos_discount_policy'")]
    assert len(audit) == 5


def test_a_manager_with_a_limit_needs_someone_whose_limit_covers_it(shop):
    sam = shop["sam"]
    assert sell(sam, cart(shop, line=30, basket=0)).get_json()["ok"]               # managers: no limit by default
    assert q(shop, "SELECT method, policy FROM pos_approvals")[0][0] == "self"     # still in the override log
    shop["admin"].post("/pos/approvals", data={"what": "policy_add", "scope": "role", "role": "supervisor",
                                               "max_pct": "20"})
    body = cart(shop, line=25, basket=0)
    need = sell(sam, body).get_json()["approval"]
    assert need and need["need_pin"]
    own = approve(sam, body, need, pin="9999")                                     # their own PIN: not enough
    assert not own["ok"] and "limit" in own["error"]
    ok = approve(sam, body, need, pin="4242")                                      # the owner (administrator)
    assert ok["ok"] and ok["approver"] == "Administrator"
    assert sell(sam, body, approval_id=ok["approval_id"]).get_json()["ok"]
    # a cashier's 25% can't be approved by the limited supervisor either
    c = shop["cass"]
    body = cart(shop, line=25, basket=0)
    need = sell(c, body).get_json()["approval"]
    assert not approve(c, body, need, pin="9999")["ok"]


def test_promotions_follow_their_own_rules_and_a_basket_discount_stacks_on_top(shop):
    shop["admin"].post("/pos/promotions", data={"what": "save", "name": "Gadget week", "kind": "percent",
                                                "value": "40", "scope": "category", "category": "Gadgets",
                                                "active": "1"})
    c = shop["cass"]
    d = sell(c, cart(shop, line=0, basket=0)).get_json()                            # 40% by promotion: no approval
    assert d["ok"] and d["total"] == 6900
    d = sell(c, cart(shop, line=0, basket=6)).get_json()                            # + 6% basket: 6% is the cashier's
    assert d["ok"] and d["total"] == 6900 - 414
    r = sell(c, cart(shop, line=0, basket=11)).get_json()                           # 11% of the cashier's own
    assert not r["ok"] and r["approval"]["what"] == "Discount of 11%"
    books_ok(shop)


def test_wrong_pins_are_limited_and_the_pin_is_never_stored_or_logged(shop):
    c, body = shop["cass"], cart(shop)
    need = sell(c, body).get_json()["approval"]
    errs = [approve(c, body, need, pin=p)["error"] for p in ("1234", "5678", "8765")]
    assert "2 tries left" in errs[0] and "Wait 5 minutes" in errs[2]
    blocked = approve(c, body, need, pin="9999")                                   # even the right PIN, for now
    assert not blocked["ok"] and "Too many wrong tries" in blocked["error"]
    dump = " ".join(str(tuple(r)) for t in ("audit_log", "pos_approvals", "pos_auth_fails")
                    for r in q(shop, f"SELECT * FROM {t}"))
    for pin in ("1234", "5678", "8765", "9999"):
        assert pin not in dump


def test_refund_and_void_rules_are_unchanged(shop):
    c = shop["cass"]
    d = c.post("/pos/sale", json=dict(cart(shop, line=0, basket=0), tenders=PAY)).get_json()
    assert d["ok"]
    r = c.post(f"/pos/sale/{d['sale_id']}/void", data={"reason": "x"})
    assert q(shop, "SELECT voided FROM pos_sales WHERE id=?", d["sale_id"])[0][0] == 0   # a cashier needs a manager
    a = c.post("/pos/approve", json={"action": "void", "ref": d["sale_id"], "reason": "Wrong item", "pin": "9999",
                                     "till_id": 1}).get_json()
    c.post(f"/pos/sale/{d['sale_id']}/void", data={"approval_id": a["approval_id"]})
    assert q(shop, "SELECT voided FROM pos_sales WHERE id=?", d["sale_id"])[0][0] == 1
    assert r.status_code in (200, 302)
    books_ok(shop)
