"""The kitchen screen remembers the station picked on it (Bar). When that station is switched off or set to print
dockets only, the screen shows every order again: it used to say "All caught up" while orders were waiting."""
from tests.test_pos_p51_fixtures import nz, q  # noqa: F401
from tests.test_pos_p51_mode import to


def _stations(c, **kw):
    r = c.post("/pos/kitchen", data={"amber": "8", "red": "15", **kw})
    assert r.status_code == 302


def _restaurant(nz):
    """Kitchen (1) and Bar (2) both show on the screen, and one order is waiting in the kitchen."""
    a = nz["admin"]
    to(a, "restaurant", feature_restaurant=["tables", "kitchen"])
    _stations(a, name_1="Kitchen", output_1="screen", new_name="Bar", new_output="screen")
    kitchen, bar = [r[0] for r in q(nz, "SELECT id FROM pos_stations ORDER BY sort, id")]
    r = a.post("/pos/order", json={"order_type": "takeaway", "lines": [{"item_id": nz["w"], "qty": 1}], "kitchen": True})
    assert r.get_json()["ok"]
    return a, kitchen, bar


def test_a_station_on_the_screen_still_shows_only_its_own_orders(nz):
    a, kitchen, bar = _restaurant(nz)
    d = a.get(f"/kds/tickets.json?station={bar}").get_json()
    assert d["tickets"] == [] and d["station"] == bar
    d = a.get(f"/kds/tickets.json?station={kitchen}").get_json()
    assert len(d["tickets"]) == 1 and d["station"] == kitchen
    assert a.get("/kds/tickets.json").get_json()["station"] is None


def test_a_screen_left_on_a_station_that_is_gone_shows_every_order(nz):
    a, kitchen, bar = _restaurant(nz)
    both = {"name_1": "Kitchen", "output_1": "screen", f"name_{bar}": "Bar"}
    for off in ({f"output_{bar}": "screen"},                               # Bar switched off
                {f"output_{bar}": "print", f"active_{bar}": "1"}):         # Bar only prints dockets now
        _stations(a, **both, **off)
        d = a.get(f"/kds/tickets.json?station={bar}").get_json()
        assert len(d["tickets"]) == 1 and d["station"] is None
    # and Recall on that screen brings back what it shows
    assert a.post("/kds/bump", json={"ticket_id": d["tickets"][0]["id"]}).get_json()["ok"]
    assert a.get(f"/kds/tickets.json?station={bar}").get_json()["recall"]
    assert a.post("/kds/recall", json={"station": str(bar)}).get_json()["ok"]
