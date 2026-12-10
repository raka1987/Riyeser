"""Stock and products from online (owner, 11 Dec 2026; riyeser/shop_changes.py): the till does what the owner or an
admin changed in the Control centre: a stock count or adjustment, a delivery (a supplier bill), stock moving out and
in, and product changes (or a new product). Each change is done whole or not at all, once only (a second copy is
answered from the record here), with the reason in the audit log; then fresh stock figures go online. The sync agent
collects them, does them and answers, and sends an answer again if it was lost. Riyeser online is a pretend one here
(its rules are tested in website/team/test/stock-online-test.sql on the desk branch). Synthetic data only."""
import json

import pytest

from riyeser import shop_changes as SC, shop_sync as S, multishop as M
from riyeser.db import get_db
from tests.test_pos_p51_fixtures import nz, q  # noqa: F401
from tests.test_multishop import join, TOKEN


def ch(i, kind, payload, why="Counted the shelf", who="Alex"):
    return dict(id=i, kind=kind, payload=payload, why=why, made_by=who, made_at="2026-12-11T08:00:00+00:00")


def run(s, *changes):
    with s["app"].app_context():
        return SC.apply_all(get_db(), list(changes))


def on_hand(s, sku="W100"):
    return q(s, "SELECT qty_on_hand FROM items WHERE sku=?", sku)[0][0]


@pytest.fixture
def shop(nz):
    join(nz)
    return nz


def test_a_count_sets_the_stock_and_a_minus_takes_away(shop):
    assert on_hand(shop) == 120
    r = run(shop, ch(1, "stock_adjust", {"lines": [{"sku": "W100", "qty": 117, "mode": "set"}]}))
    assert r == [dict(id=1, ok=True, result="Widget 120 → 117")] and on_hand(shop) == 117
    r = run(shop, ch(2, "stock_adjust", {"lines": [{"sku": "w100", "qty": -2, "mode": "add"}]}, why="Two broken"))
    assert r[0]["ok"] and on_hand(shop) == 115
    log = q(shop, "SELECT details FROM audit_log WHERE action='online_change' ORDER BY id")
    assert "Done #1 stock_adjust" in log[0][0] and len(log) == 2
    memo = q(shop, "SELECT memo FROM stock_movements ORDER BY id DESC LIMIT 1")[0][0]
    assert "online, by Alex: Two broken" in memo, "the reason is on the stock movement"


def test_taking_away_never_goes_below_zero_and_nothing_half_done(shop):
    r = run(shop, ch(3, "stock_adjust", {"lines": [{"sku": "W100", "qty": 5, "mode": "set"}, {"sku": "W100", "qty": -9, "mode": "add"}]}))
    assert r[0]["ok"] is False and "Widget" in r[0]["result"]
    assert on_hand(shop) == 120, "the first line was undone too"
    r = run(shop, ch(4, "stock_adjust", {"lines": [{"sku": "NOPE", "qty": 1}]}))
    assert r[0] == dict(id=4, ok=False, result="No product NOPE at this shop.")


def test_each_change_is_done_once(shop):
    a = run(shop, ch(5, "stock_adjust", {"lines": [{"sku": "W100", "qty": -1, "mode": "add"}]}))
    b = run(shop, ch(5, "stock_adjust", {"lines": [{"sku": "W100", "qty": -1, "mode": "add"}]}))
    assert a == b and on_hand(shop) == 119, "a second copy is answered from the record"


def test_a_delivery_makes_a_supplier_bill(shop):
    r = run(shop, ch(6, "stock_receive", {"supplier": "Pacific Wholesale", "reference": "INV-881",
                                          "lines": [{"sku": "W100", "qty": 24, "cost": 6500}]}, why="Delivery came in"))
    assert r[0]["ok"] and "from Pacific Wholesale: 24 Widget" in r[0]["result"]
    assert on_hand(shop) == 144
    bill = q(shop, "SELECT d.reference, d.status, c.name, d.notes FROM documents d JOIN contacts c ON c.id=d.contact_id"
                   " WHERE d.side='purchase' ORDER BY d.id DESC LIMIT 1")[0]
    assert bill[0] == "INV-881" and bill[2] == "Pacific Wholesale" and "Delivery came in" in bill[3]
    run(shop, ch(7, "stock_receive", {"supplier": "pacific wholesale", "lines": [{"sku": "W100", "qty": 1}]}))
    assert q(shop, "SELECT COUNT(*) FROM contacts WHERE name LIKE 'Pacific Wholesale' COLLATE NOCASE")[0][0] == 1, "the same supplier"


def test_moving_stock_out_and_in(shop):
    r = run(shop, ch(8, "transfer_out", {"other_name": "Suva Central", "lines": [{"sku": "W100", "qty": 20}]}))
    assert r[0] == dict(id=8, ok=True, result="Sent to Suva Central: 20 Widget") and on_hand(shop) == 100
    r = run(shop, ch(9, "transfer_out", {"other_name": "Suva Central", "lines": [{"sku": "W100", "qty": 500}]}))
    assert not r[0]["ok"] and on_hand(shop) == 100, "never below zero"
    r = run(shop, ch(10, "transfer_in", {"other_name": "Suva Central", "lines": [{"sku": "W100", "qty": 3, "cost": 6000}]}))
    assert r[0]["ok"] and on_hand(shop) == 103


def test_product_changes_and_a_new_product(shop):
    r = run(shop, ch(11, "product", {"sku": "W100", "price": 10500, "name": "Widget Pro", "category": "Tools", "reorder": 10}))
    assert r[0]["ok"] and "price 105.00" in r[0]["result"]
    it = q(shop, "SELECT name, sell_price, category, reorder_level, active FROM items WHERE sku='W100'")[0]
    assert tuple(it) == ("Widget Pro", 10500, "Tools", 10, 1)
    run(shop, ch(12, "product", {"sku": "W100", "active": False}))
    assert q(shop, "SELECT active FROM items WHERE sku='W100'")[0][0] == 0
    r = run(shop, ch(13, "product", {"sku": "CB330", "new": True, "name": "Island Cold Brew", "price": 450, "category": "Drinks"}))
    assert r[0] == dict(id=13, ok=True, result="Added Island Cold Brew (CB330)")
    new = q(shop, "SELECT sell_price, is_inventoried, uid IS NOT NULL, sale_tax_code_id IS NOT NULL FROM items WHERE sku='CB330'")[0]
    assert tuple(new) == (450, 1, 1, 1)
    r = run(shop, ch(14, "product", {"sku": "GHOST", "price": 100}))
    assert r[0] == dict(id=14, ok=False, result="No product with SKU GHOST here.")


def test_fresh_stock_figures_with_prices_go_online_after_changes(shop):
    before = len(q(shop, "SELECT 1 FROM sync_outbox WHERE kind='stock_snapshot'"))
    run(shop, ch(15, "stock_adjust", {"lines": [{"sku": "W100", "qty": 50}]}))
    snaps = q(shop, "SELECT payload FROM sync_outbox WHERE kind='stock_snapshot' ORDER BY seq")
    assert len(snaps) == before + 1
    w = next(i for i in json.loads(snaps[-1][0])["items"] if i["sku"] == "W100")
    assert w["qty"] == 50 and w["price"] == 10000


class Online:
    """sync_push / sync_pull / sync_pull_ack, as Riyeser online answers them."""

    def __init__(self, changes):
        self.changes, self.acks, self.lose = list(changes), [], False

    def push(self, token, events):
        assert token == TOKEN
        return dict(acked=[e["event_id"] for e in events], duplicate=[], refused=[], site=None)

    def pull(self, token):
        assert token == TOKEN
        out, self.changes = self.changes, []
        return dict(changes=out)

    def ack(self, token, results):
        if self.lose:
            raise S.Offline("the answer was lost")
        self.acks.append(results)
        return dict(taken=len(results))


def test_the_sync_agent_collects_does_and_answers_and_resends_a_lost_answer(shop):
    on = Online([ch(21, "stock_adjust", {"lines": [{"sku": "W100", "qty": 110}]}), ch(22, "product", {"sku": "W100", "price": 9900})])
    on.lose = True
    agent = S.Agent(shop["app"].config["DATABASE"], on, applier=S.applier_for(shop["app"]))
    agent.step()
    assert on_hand(shop) == 110 and q(shop, "SELECT sell_price FROM items WHERE sku='W100'")[0][0] == 9900
    assert not on.acks
    on.lose = False
    agent.step()
    assert [r["id"] for r in on.acks[0]] == [21, 22] and all(r["ok"] for r in on.acks[0]), "the lost answers go again"
    agent.step()
    assert len(on.acks) == 1, "answered once"
    assert on_hand(shop) == 110, "nothing done twice"


def test_no_applier_or_an_older_server_changes_nothing(shop):
    class Old:
        def push(self, token, events):
            return dict(acked=[e["event_id"] for e in events], duplicate=[], refused=[], site=None)
    S.Agent(shop["app"].config["DATABASE"], Old(), applier=S.applier_for(shop["app"])).step()
    S.Agent(shop["app"].config["DATABASE"], Online([ch(31, "stock_adjust", {"lines": [{"sku": "W100", "qty": 1}]})])).step()
    assert on_hand(shop) == 120


def test_the_multishop_page_lists_the_changes_made_online(shop):
    run(shop, ch(41, "stock_adjust", {"lines": [{"sku": "W100", "qty": 100}]}, why="Counted the back room"),
        ch(42, "product", {"sku": "GHOST", "price": 1}))
    html = shop["admin"].get("/multishop/").get_data(as_text=True)
    assert "Changes made online" in html and "Counted the back room" in html and "Widget 120 → 100" in html
    assert "Not done" in html and "No product with SKU GHOST here." in html


# ---------------------------------------------------------------- till staff online (owner, 11 Dec 2026)
def test_staff_list_has_no_pins_or_passwords(shop):
    with shop["app"].app_context():
        db = get_db()
        db.execute("UPDATE users SET full_name='Sam Carter' WHERE username='admin'")
        rows = SC.staff_list(db)
    me = next(r for r in rows if r["key"] == "admin")
    assert me["admin"] is True and me["job"] is None and me["name"] == "Sam Carter"
    assert set(me) == {"key", "name", "job", "admin", "active", "has_pin"}


def test_a_person_is_added_online_and_a_manager_sets_their_pin_here(shop):
    r = run(shop, ch(51, "staff", {"new": True, "name": "Losana Waqa", "job": "cashier"}, why="New starter"))
    assert r[0]["ok"] and "Settings → Users" in r[0]["result"] and "losana.waqa" in r[0]["result"]
    u = q(shop, "SELECT role, active, pos_pin_hash, perms FROM users WHERE username='losana.waqa'")[0]
    assert u[0] == "accountant" and u[1] == 1 and u[2] is None, "no PIN until a manager sets one"
    with shop["app"].app_context():
        assert next(x for x in SC.staff_list(get_db()) if x["key"] == "losana.waqa")["job"] == "cashier"
    run(shop, ch(52, "staff", {"new": True, "name": "Losana Waqa", "job": "cashier"}))
    assert q(shop, "SELECT COUNT(*) FROM users WHERE username LIKE 'losana.waqa%'")[0][0] == 2, "a second Losana gets her own name"


def test_a_job_change_and_switching_off_removes_the_pin(shop):
    run(shop, ch(53, "staff", {"new": True, "name": "Ana Kioa", "job": "cashier"}))
    q(shop, "UPDATE users SET pos_pin_hash='x' WHERE username='ana.kioa'")
    r = run(shop, ch(54, "staff", {"key": "ana.kioa", "job": "supervisor"}, why="Promoted"))
    assert r[0]["ok"] and "Supervisor" in r[0]["result"]
    with shop["app"].app_context():
        assert next(x for x in SC.staff_list(get_db()) if x["key"] == "ana.kioa")["job"] == "supervisor"
    r = run(shop, ch(55, "staff", {"key": "ana.kioa", "active": False}, why="Left"))
    assert r[0]["ok"] and tuple(q(shop, "SELECT active, pos_pin_hash FROM users WHERE username='ana.kioa'")[0]) == (0, None)


def test_never_an_administrator_and_never_an_unknown_person(shop):
    r = run(shop, ch(56, "staff", {"key": "admin", "active": False}))
    assert r[0] == dict(id=56, ok=False, result="Administrators are managed at the shop's PC.")
    assert q(shop, "SELECT active FROM users WHERE username='admin'")[0][0] == 1
    r = run(shop, ch(57, "staff", {"key": "ghost", "job": "cashier"}))
    assert not r[0]["ok"]


class StaffOnline(Online):
    def __init__(self, changes):
        super().__init__(changes)
        self.lists = []

    def staff(self, token, staff):
        assert token == TOKEN
        self.lists.append(staff)


def test_the_agent_sends_the_staff_list_when_it_changes(shop):
    on = StaffOnline([])
    agent = S.Agent(shop["app"].config["DATABASE"], on, applier=S.applier_for(shop["app"]))
    agent.step()
    agent.step()
    assert len(on.lists) == 1 and any(x["key"] == "admin" for x in on.lists[0]), "sent once, not every round"
    on.changes = [ch(61, "staff", {"new": True, "name": "Sera Vula", "job": "cashier"})]
    agent.step()
    assert len(on.lists) == 2 and any(x["key"] == "sera.vula" and not x["has_pin"] for x in on.lists[1]), "straight after a staff change"
    assert "pos_pin_hash" not in json.dumps(on.lists) and "password" not in json.dumps(on.lists)
