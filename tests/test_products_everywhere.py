"""POS 2.11.3 / owner's request: every app works on its own. Products (the same screens as POS and Accounting) open in
Riyeser Invoices, Bookings and Estimate too, and "+ New product" adds one from an item list without leaving it."""
import pytest

from riyeser import create_app
from riyeser.db import init_db, get_db


def _client(tmp_path):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db")})
    with app.app_context():
        init_db("Demo Cafe", "demo-pass1")
    c = app.test_client()
    assert c.post("/login", data={"username": "admin", "password": "demo-pass1"}).status_code == 302
    return app, c


def _new(c, sku="SVC1", name="Service call out", price="150.00", **extra):
    return c.post("/inventory/new", data=dict(sku=sku, name=name, sell_price=price, is_sold="1", active="1", **extra))


@pytest.mark.parametrize("edition", ["invoices", "bookings", "estimate"])
def test_products_open_in_every_app_with_the_same_screens(tmp_path, monkeypatch, edition):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    app, c = _client(tmp_path)
    page = c.get("/inventory/").get_data(as_text=True)
    assert "<h1>Products</h1>" in page and "Stocktake" not in page and "Valuation report" not in page
    assert c.get("/inventory/new").status_code == 200          # the same product form as POS and Accounting
    r = _new(c)
    assert r.status_code == 302 and "/inventory/" in r.headers["Location"]
    with app.app_context():
        iid = get_db().execute("SELECT id FROM items WHERE sku='SVC1'").fetchone()["id"]
    view = c.get(f"/inventory/{iid}")
    assert view.status_code == 200 and "Service call out" in view.get_data(as_text=True)
    menu = c.get("/inventory/").get_data(as_text=True)
    assert "New product" in menu                              # in the menu, as in POS
    # stock-only screens stay in POS and Accounting
    assert c.get("/inventory/count").status_code == 302


def test_pos_still_has_its_stock_screens(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    app, c = _client(tmp_path)
    page = c.get("/inventory/").get_data(as_text=True)
    assert "Stock Items" in page and "Stocktake" in page


def test_new_product_from_an_item_list_comes_back_to_it(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "bookings")
    app, c = _client(tmp_path)
    form = c.get("/inventory/new?picker=1").get_data(as_text=True)
    assert 'class="ed-book picker"' in form or ' picker"' in form       # no menus in the panel
    assert 'name="picker" value="1"' in form
    r = _new(c, picker="1")
    body = r.get_data(as_text=True)
    assert r.status_code == 200 and "RiyeserInApp.itemAdded" in body and '"name": "Service call out"' in body
    assert '"price": 15000' in body
    setup = c.get("/bookings/setup").get_data(as_text=True)
    assert "+ New product" in setup and "data-items" in setup and "Service call out" in setup
