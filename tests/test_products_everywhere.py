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
    assert "Products" in page and "Stocktake" in page and "/inventory/stock" in page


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


def _options(page, name):
    import re
    sel = re.search(r'<select name="%s".*?</select>' % name, page, re.S).group(0)
    return re.findall(r'<option value="(\d+)"', sel)


def test_each_account_box_lists_only_the_accounts_that_fit(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    app, c = _client(tmp_path)
    with app.app_context():
        db = get_db()
        kind = {str(r["id"]): (r["type"], r["is_bank"]) for r in db.execute("SELECT id, type, is_bank FROM accounts")}
    page = c.get("/inventory/new").get_data(as_text=True)
    inc, cost, asset = (_options(page, n) for n in ("income_account_id", "expense_account_id", "asset_account_id"))
    with app.app_context():
        nm = {str(r["id"]): r["name"] for r in get_db().execute("SELECT id, name FROM accounts")}
    assert inc and all(kind[i][0] == "income" and ("Sales" in nm[i] or "Service" in nm[i]) for i in inc)   # not freight or interest
    assert cost and all(kind[i][0] in ("cost_of_sales", "expense", "other_expense") for i in cost)
    assert asset and all(kind[i][0] == "asset" and not kind[i][1] for i in asset)
    with app.app_context():
        names = {str(r["id"]): r["name"] for r in get_db().execute("SELECT id, name FROM accounts")}
    assert all("Inventor" in names[i] or "Stock" in names[i] for i in asset)   # no debtors, vehicles or equipment
    # a product already using another kind of account keeps it in its list
    with app.app_context():
        db = get_db()
        odd = db.execute("SELECT id FROM accounts WHERE type='liability' ORDER BY id LIMIT 1").fetchone()["id"]
    _new(c, sku="DEP", name="Deposit")
    with app.app_context():
        db = get_db()
        iid = db.execute("SELECT id FROM items WHERE sku='DEP'").fetchone()["id"]
        db.execute("UPDATE items SET income_account_id=? WHERE id=?", (odd, iid)); db.commit()
    assert str(odd) in _options(c.get(f"/inventory/{iid}/edit").get_data(as_text=True), "income_account_id")
