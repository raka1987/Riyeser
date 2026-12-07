"""POS branches, step 1: head office's products go out to the branches (riyeser/branches.py, the local API and
Setup → Branches). Two company files: head office's and a branch's."""
import pytest

from riyeser import create_app
from riyeser import branches as BR
from riyeser import ledger as L
from riyeser.db import get_db, init_db
from riyeser.views.online import token


def make(tmp_path, name):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / f"{name}.db")})
    with app.app_context():
        init_db(name)
    return app


def acc(db):
    a = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM accounts")}
    return a["4-1000"], a["5-1000"], a["1-1300"], db.execute("SELECT id FROM tax_codes WHERE code='GST'").fetchone()[0]


@pytest.fixture
def head(tmp_path):
    app = make(tmp_path, "Head Office")
    with app.app_context():
        db = get_db()
        inc, cogs, inv, gst = acc(db)
        db.execute("INSERT INTO items (sku, name, is_inventoried, sell_price, buy_price, income_account_id, expense_account_id,"
                   " asset_account_id, sale_tax_code_id, category, barcodes) VALUES ('COF-L','Flat white',1,600,150,?,?,?,?,'Coffee','9400001,9400002')",
                   (inc, cogs, inv, gst))
        db.execute("INSERT INTO items (sku, name, is_inventoried, is_bought, sell_price, income_account_id, sale_tax_code_id)"
                   " VALUES ('FEE','Service fee',0,0,100,?,?)", (inc, gst))
        db.execute("INSERT INTO items (sku, name, is_sold, sell_price, income_account_id) VALUES ('BEANS-BULK','Bulk beans',0,0,?)", (inc,))
        tee = db.execute("INSERT INTO items (sku, name, is_inventoried, sell_price, income_account_id, expense_account_id, asset_account_id,"
                         " sale_tax_code_id, has_variants, variant_options) VALUES ('TEE','T-shirt',1,2500,?,?,?,?,1,'[{\"name\": \"Size\", \"values\": [\"S\", \"M\"]}]')",
                         (inc, cogs, inv, gst)).lastrowid
        db.execute("INSERT INTO items (sku, name, is_inventoried, sell_price, income_account_id, expense_account_id, asset_account_id,"
                   " sale_tax_code_id, parent_id, variant_values) VALUES ('TEE-S','T-shirt S',1,2500,?,?,?,?,?,'[\"S\"]')", (inc, cogs, inv, gst, tee))
        BR.set_role(db, "head")
        db.commit()
    return app


@pytest.fixture
def branch(tmp_path):
    app = make(tmp_path, "Lautoka")
    with app.app_context():
        db = get_db()
        inc, cogs, inv, gst = acc(db)
        # the branch already sells flat whites (same SKU, its own price) and has stock of them; and a product of its own
        cid = db.execute("INSERT INTO items (sku, name, is_inventoried, sell_price, buy_price, income_account_id, expense_account_id,"
                         " asset_account_id, sale_tax_code_id) VALUES ('COF-L','Flat wht',1,550,140,?,?,?,?)", (inc, cogs, inv, gst)).lastrowid
        L.stock_adjust(db, cid, "2026-12-01", 40, 140, "Opening")
        db.execute("INSERT INTO items (sku, name, sell_price, income_account_id, barcodes) VALUES ('LOCAL','Local cake',450,?,'9400002')", (inc,))
        BR.set_role(db, "branch", "Lautoka")
        db.commit()
    return app


def api(app, method, path, body=None):
    with app.app_context():
        h = {"X-Riyeser-Token": token(app)}
    return getattr(app.test_client(), method)(f"/online/api/{path}", json=body, headers=h)


def test_head_office_sends_every_product_sold_with_its_details(head):
    r = api(head, "get", "branch")
    assert r.status_code == 200
    d = r.get_json()
    assert d["role"] == "head"
    by = {p["sku"]: p for p in d["products"]}
    assert set(by) == {"COF-L", "FEE", "TEE", "TEE-S"}, "products not sold (bulk beans) stay at head office"
    cof = by["COF-L"]
    assert cof["price"] == 6.0 and cof["tax_code"] == "GST" and cof["category"] == "Coffee" and cof["barcodes"] == "9400001,9400002"
    assert cof["kind"] == "stock" and by["FEE"]["kind"] == "service"
    assert "buy_price" not in cof and "cost" not in str(cof), "cost prices never leave head office"
    assert by["TEE"]["extra"]["has_variants"] and by["TEE-S"]["extra"]["parent_key"] == by["TEE"]["key"]


def test_a_branch_brings_its_products_up_to_date_and_keeps_its_own_stock(head, branch):
    items = api(head, "get", "branch").get_json()["products"]
    items.sort(key=lambda p: p["sku"], reverse=True)   # variants before their parent: still fine
    r = api(branch, "post", "branch/apply", {"items": items, "cursor": {"since": "2026-12-05T01:00:00Z", "key": "i5"}})
    assert r.status_code == 200, r.get_json()
    n = r.get_json()
    assert (n["added"], n["updated"]) == (3, 1), n
    with branch.app_context():
        db = get_db()
        cof = db.execute("SELECT * FROM items WHERE sku='COF-L'").fetchone()
        assert cof["name"] == "Flat white" and cof["sell_price"] == 600 and cof["head_key"]
        assert cof["qty_on_hand"] == 40 and cof["buy_price"] == 140, "stock and cost stay the branch's own"
        assert cof["barcodes"] == "9400001", "a barcode the branch already uses on its own product isn't taken from it"
        assert db.execute("SELECT barcodes FROM items WHERE sku='LOCAL'").fetchone()[0] == "9400002"
        assert db.execute("SELECT COUNT(*) FROM items WHERE sku='COF-L'").fetchone()[0] == 1, "matched by SKU, not doubled"
        tee = db.execute("SELECT * FROM items WHERE sku='TEE'").fetchone()
        tee_s = db.execute("SELECT * FROM items WHERE sku='TEE-S'").fetchone()
        assert tee["has_variants"] == 1 and tee_s["parent_id"] == tee["id"]
        assert db.execute("SELECT is_inventoried FROM items WHERE sku='FEE'").fetchone()[0] == 0
        assert BR.state(db)["cursor"] == {"since": "2026-12-05T01:00:00Z", "key": "i5"}
        assert db.execute("SELECT 1 FROM items WHERE sku='LOCAL' AND active=1").fetchone(), "the branch's own products are left alone"

    # the same again: nothing changes
    n = api(branch, "post", "branch/apply", {"items": items}).get_json()
    assert (n["added"], n["updated"], n["stopped"]) == (0, 0, 0) and n["unchanged"] == 4

    # head office changes a price and stops selling the fee
    with head.app_context():
        db = get_db()
        db.execute("UPDATE items SET sell_price=650 WHERE sku='COF-L'")
        db.execute("UPDATE items SET active=0 WHERE sku='FEE'")
        db.commit()
    items = api(head, "get", "branch").get_json()["products"]
    n = api(branch, "post", "branch/apply", {"items": items}).get_json()
    assert (n["updated"], n["stopped"]) == (1, 1), n
    with branch.app_context():
        db = get_db()
        assert db.execute("SELECT sell_price FROM items WHERE sku='COF-L'").fetchone()[0] == 650
        assert db.execute("SELECT active FROM items WHERE sku='FEE'").fetchone()[0] == 0


def test_only_a_branch_takes_products_and_bad_rows_are_skipped(head, branch):
    r = api(head, "post", "branch/apply", {"items": []})
    assert r.status_code == 409 and "isn't set up as a branch" in r.get_json()["message"]
    n = api(branch, "post", "branch/apply", {"items": [{"key": "i9", "name": ""}, {"key": "i8", "name": "X", "price": "abc"}]}).get_json()
    assert len(n["skipped"]) == 2 and n["added"] == 0
    assert api(branch, "post", "branch/apply", {"items": "nope"}).status_code == 400


def test_setup_branches_page(tmp_path):
    app = make(tmp_path, "Shop")
    c = app.test_client()
    c.post("/login", data={"username": "admin", "password": "admin"})
    r = c.get("/online/branches")
    assert r.status_code == 200 and b"Head office" in r.data and b"US$15 a month" in r.data
    r = c.post("/online/branches", data={"role": "branch", "branch_name": "Nadi"}, follow_redirects=True)
    assert r.status_code == 200
    with app.app_context():
        st = BR.state(get_db())
        assert st["role"] == "branch" and st["branch_name"] == "Nadi"
    assert c.post("/online/branches", data={"role": "boss"}, follow_redirects=True).status_code == 200
    with app.app_context():
        assert BR.state(get_db())["role"] == "branch", "an unknown choice changes nothing"
