"""POS 2.13.0, the owner's decision (4 Dec 2026): the till runs only in its set business type. Changing Retail <->
Restaurant is for an administrator in POS setup, with a reason, a plain summary of what changes, open tables closed
first, and a record. No mixed mode. In Retail the restaurant pages are refused by the server; history is kept.
Synthetic data only."""
import json

from tests.test_pos_p51_fixtures import nz, q  # noqa: F401
from tests.test_pos_p51_discounts import staff

WHY = "Synthetic test: we now run table service"


def mode(s):
    return q(s, "SELECT pos_mode FROM company")[0][0]


def to(c, m, why=WHY, **kw):
    return c.post("/pos/setup", data={"mode": m, "mode_changed": "1", "mode_reason": why, "features_for": m, **kw})


def test_the_till_cant_switch_and_only_an_admin_with_a_reason_can(nz):
    a = nz["admin"]
    a.post("/pos/mode", data={"mode": "restaurant"})                     # the old switch on the till
    assert mode(nz) == "retail"
    mgr, _ = staff(nz, "mia", "manager")                                # Setup: Full, not an administrator
    to(mgr, "restaurant")
    assert mode(nz) == "retail"
    to(a, "restaurant", why="  ")                                       # no reason
    assert mode(nz) == "retail"
    page = a.get("/pos/setup").get_data(as_text=True)
    assert "Why are you changing this?" in page and "will be switched on" in page
    to(a, "restaurant", feature_restaurant=["tables", "kitchen"])
    assert mode(nz) == "restaurant"
    rec = q(nz, "SELECT from_mode, to_mode, reason, summary, user_id FROM pos_mode_changes")
    assert [tuple(r[:3]) + (r[4],) for r in rec] == [("retail", "restaurant", WHY, 1)]
    assert "Tables (dine-in)" in rec[0][3] and "switched on" in rec[0][3]
    assert q(nz, "SELECT COUNT(*) FROM audit_log WHERE action='pos_mode_change'")[0][0] == 1
    # saving setup without changing the type needs no reason
    a.post("/pos/setup", data={"mode": "restaurant", "features_for": "restaurant", "feature_restaurant": ["tables"]})
    assert q(nz, "SELECT COUNT(*) FROM pos_mode_changes")[0][0] == 1


def test_open_tables_are_closed_first_and_retail_refuses_restaurant_pages(nz):
    a = nz["admin"]
    to(a, "restaurant", feature_restaurant=["tables", "kitchen"])
    a.post("/pos/tables", data={"new_area": "Inside", "new_area_tables": "1-3"})
    r = a.post("/pos/order", json={"order_type": "dine_in", "table_no": "1", "lines": [{"item_id": nz["w"], "qty": 1}]})
    oid = r.get_json()["id"]
    to(a, "retail", why="Synthetic test: no more table service")
    assert mode(nz) == "restaurant"                                     # a table is still open
    assert "1 table is still open" in a.get("/pos/setup").get_data(as_text=True)
    a.post(f"/pos/order/{oid}/cancel", json={})
    to(a, "retail", why="Synthetic test: no more table service")
    assert mode(nz) == "retail"
    rec = q(nz, "SELECT summary FROM pos_mode_changes ORDER BY id DESC")[0][0]
    assert "will be switched off" in rec
    # the server refuses the restaurant pages and actions in Retail
    assert a.post(f"/pos/order/{oid}/move", json={"table_no": "2"}).status_code == 403
    assert a.post(f"/pos/order/{oid}/split", json={"mode": "even", "guests": 2}).status_code == 403
    assert a.post("/pos/order", json={"order_type": "dine_in", "table_no": "2",
                                      "lines": [{"item_id": nz["w"], "qty": 1}]}).status_code == 403
    assert a.post("/pos/order", json={"lines": [{"item_id": nz["w"], "qty": 1}], "kitchen": True}).status_code == 403
    assert a.get("/pos/tables").status_code == 302
    assert a.get("/kds/").status_code == 302 and a.get("/kds/tickets.json").status_code == 403   # 2.14.1: quietly to the till
    assert a.get("/pos/ready.json").get_json() == {"ok": True, "ready": []}
    # a held retail sale still works, and the old order is kept
    assert a.post("/pos/order", json={"lines": [{"item_id": nz["w"], "qty": 1}]}).status_code == 200
    assert q(nz, "SELECT COUNT(*) FROM pos_orders WHERE id=?", oid)[0][0] == 1


def test_no_mixed_mode(nz):
    a = nz["admin"]
    a.post("/pos/setup", data={"mode": "retail", "features_for": "retail", "feature_retail": ["scan", "tables",
                                                                                              "kitchen"]})
    saved = json.loads(q(nz, "SELECT pos_features FROM company")[0][0])
    assert saved["retail"] == ["scan"] and mode(nz) == "retail"
