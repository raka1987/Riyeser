"""Purchases in Riyeser POS (owner, 9 Dec 2026: "Yes, add Purchases to POS").

Purchase orders, receiving all or part into stock, cancelling and closing, permissions, the Purchases report, and the
same orders seen by Riyeser Accounting (one company file).
"""
import json
import re

import pytest
from werkzeug.security import generate_password_hash

from riyeser import create_app
from riyeser.db import get_db, init_db


def _app(tmp_path, monkeypatch, edition="pos"):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    monkeypatch.setenv("APPDATA", str(tmp_path / "Roaming"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "Local"))
    monkeypatch.setenv("RIYESER_HOME", str(tmp_path / "home"))
    return create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})


@pytest.fixture
def app(tmp_path, monkeypatch):
    a = _app(tmp_path, monkeypatch)
    with a.app_context():
        init_db("Harbour Café", "demo-pass1")
        db = get_db()
        acc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM accounts")}
        gst = db.execute("SELECT id FROM tax_codes WHERE code='GST'").fetchone()[0]
        sup = db.execute("INSERT INTO contacts (kind, name, email, terms_days) VALUES"
                         " ('supplier','Acme Wholesale','orders@acme.example',30)").lastrowid
        sup2 = db.execute("INSERT INTO contacts (kind, name) VALUES ('supplier','Bolt Supplies')").lastrowid

        def item(sku, name, buy):
            return db.execute(
                "INSERT INTO items (sku, name, is_inventoried, sell_price, buy_price, income_account_id,"
                " expense_account_id, asset_account_id, sale_tax_code_id, purchase_tax_code_id, qty_on_hand)"
                " VALUES (?,?,1,1000,?,?,?,?,?,?,0)",
                (sku, name, buy, acc["4-1000"], acc["5-1000"], acc["1-1300"], gst, gst)).lastrowid
        a.config["ids"] = dict(sup=sup, sup2=sup2, beans=item("B1", "Coffee beans 1kg", 2000),
                               cups=item("C1", "Takeaway cups (50)", 800), gst=gst)
        for user, role, levels in (("stock", "stock_staff", {"stock": 3, "purchases": 2}),
                                   ("cashier", "cashier", {"sales": 2, "purchases": 0, "stock": 0})):
            db.execute("INSERT INTO users (username, password_hash, full_name, role, perms) VALUES (?,?,?,?,?)",
                       (user, generate_password_hash("staff-pass1"), user.title(), "accountant", json.dumps(levels)))
        db.commit()
    return a


def _login(app, user="admin", pw="demo-pass1"):
    c = app.test_client()
    r = c.post("/login", data={"username": user, "password": pw})
    assert r.status_code in (302, 303), r.data[:300]
    return c


def _q(app, sql, args=()):
    with app.app_context():
        return get_db().execute(sql, args).fetchone()


def _new_po(c, ids, action="ordered", lines=None, **extra):
    lines = lines or [(ids["beans"], "10", "20.00"), (ids["cups"], "5", "")]
    data = {"supplier_id": ids["sup"], "date": "2026-12-01", "expected_date": "2026-12-05", "action": action,
            "item_id": [l[0] for l in lines], "qty": [l[1] for l in lines], "cost": [l[2] for l in lines],
            "tax_code_id": ["" for _ in lines], **extra}
    r = c.post("/pos/purchases/new", data=data)
    assert r.status_code == 302, r.data[:400]
    return int(re.search(r"/pos/purchases/(\d+)$", r.headers["Location"]).group(1))


def test_menu_has_purchases_and_pages_stay_in_the_back_office(app):
    c = _login(app)
    page = c.get("/pos/purchases").get_data(as_text=True)
    assert 'data-sec="Purchases"' in page and "Purchase orders" in page
    assert "/pos/purchases/report" in c.get("/pos/reports").get_data(as_text=True)   # Reports → Purchases tab
    assert 'href="/pos/purchases/new"' in page and 'href="/cards/supplier"' in page
    assert 'class="tnav"' not in page   # the back office, never the till


def test_create_a_purchase_order_with_gst_totals(app):
    c = _login(app)
    ids = app.config["ids"]
    po = _new_po(c, ids)
    d = _q(app, "SELECT * FROM documents WHERE id=?", (po,))
    assert d["side"] == "purchase" and d["status"] == "order" and d["po_state"] is None
    assert d["expected_date"] == "2026-12-05" and d["entry_id"] is None   # an order posts nothing
    # 10 x $20.00 + 5 x $8.00 (the product's buy price when the cost is left blank) = $240.00 + GST $24.00
    assert d["subtotal"] == 24000 and d["tax_total"] == 2400 and d["total"] == 26400
    page = c.get(f"/pos/purchases/{po}").get_data(as_text=True)
    assert "Ordered" in page and "Receive stock" in page and "Coffee beans 1kg" in page
    assert _q(app, "SELECT supplier_id FROM items WHERE id=?", (ids["beans"],))[0] == ids["sup"]   # remembered


def test_a_draft_is_marked_ordered_before_receiving(app):
    c = _login(app)
    ids = app.config["ids"]
    po = _new_po(c, ids, action="draft")
    assert _q(app, "SELECT po_state FROM documents WHERE id=?", (po,))[0] == "draft"
    r = c.get(f"/pos/purchases/{po}/receive", follow_redirects=True).get_data(as_text=True)
    assert "is a draft" in r
    c.post(f"/pos/purchases/{po}/ordered")
    assert _q(app, "SELECT po_state FROM documents WHERE id=?", (po,))[0] is None


def test_receive_part_then_the_rest_brings_stock_in_with_movements(app):
    c = _login(app)
    ids = app.config["ids"]
    po = _new_po(c, ids)
    lines = {r["item_id"]: r["id"] for r in [_q(app, "SELECT id, item_id FROM document_lines WHERE document_id=? AND item_id=?",
                                                     (po, i)) for i in (ids["beans"], ids["cups"])]}
    r = c.post(f"/pos/purchases/{po}/receive", data={"date": "2026-12-03", "reference": "INV-88",
                                                      f"recv_{lines[ids['beans']]}": "6", f"recv_{lines[ids['cups']]}": "0"})
    assert r.status_code == 302
    assert _q(app, "SELECT qty_on_hand FROM items WHERE id=?", (ids["beans"],))[0] == 6
    mv = _q(app, "SELECT qty, unit_cost, source_type FROM stock_movements WHERE item_id=? ORDER BY id DESC", (ids["beans"],))
    assert mv["qty"] == 6 and mv["unit_cost"] == 2000 and mv["source_type"] == "bill"
    page = c.get("/pos/purchases?status=part").get_data(as_text=True)
    assert "Part received" in page and "6 of 15" in page
    bill = _q(app, "SELECT * FROM documents WHERE source_document_id=?", (po,))
    assert bill["status"] == "open" and bill["reference"] == "INV-88" and bill["total"] == 13200   # 6 x $20 + GST
    # the rest, at a new cost, updating the buy price
    c.post(f"/pos/purchases/{po}/receive", data={"date": "2026-12-04", f"recv_{lines[ids['beans']]}": "4",
                                                 f"price_{lines[ids['beans']]}": "21.00",
                                                 f"recv_{lines[ids['cups']]}": "5", "update_buy_price": "1"})
    assert _q(app, "SELECT qty_on_hand FROM items WHERE id=?", (ids["beans"],))[0] == 10
    assert _q(app, "SELECT qty_on_hand FROM items WHERE id=?", (ids["cups"],))[0] == 5
    assert _q(app, "SELECT buy_price FROM items WHERE id=?", (ids["beans"],))[0] == 2100
    assert _q(app, "SELECT received_at FROM documents WHERE id=?", (po,))[0]
    assert "Received" in c.get(f"/pos/purchases/{po}").get_data(as_text=True)
    # receiving more than is still to come is refused
    r = c.post(f"/pos/purchases/{po}/receive", data={f"recv_{lines[ids['beans']]}": "1"}, follow_redirects=True)
    assert "be received now" in r.get_data(as_text=True)


def test_cancel_and_close(app):
    c = _login(app)
    ids = app.config["ids"]
    po = _new_po(c, ids)
    c.post(f"/pos/purchases/{po}/cancel")
    d = _q(app, "SELECT status, po_state FROM documents WHERE id=?", (po,))
    assert d["status"] == "void" and d["po_state"] == "cancelled"
    assert _q(app, "SELECT qty_on_hand FROM items WHERE id=?", (ids["beans"],))[0] == 0
    assert "Cancelled" in c.get("/pos/purchases?status=cancelled").get_data(as_text=True)
    # part received: can't be cancelled, can be closed
    po2 = _new_po(c, ids)
    ln = _q(app, "SELECT id FROM document_lines WHERE document_id=? AND item_id=?", (po2, ids["beans"]))[0]
    c.post(f"/pos/purchases/{po2}/receive", data={f"recv_{ln}": "3"})
    r = c.post(f"/pos/purchases/{po2}/cancel", follow_redirects=True).get_data(as_text=True)
    assert "be cancelled" in r and _q(app, "SELECT status FROM documents WHERE id=?", (po2,))[0] == "order"
    c.post(f"/pos/purchases/{po2}/close")
    assert "Closed" in c.get(f"/pos/purchases/{po2}").get_data(as_text=True)


def test_permissions(app):
    ids = app.config["ids"]
    cashier = _login(app, "cashier", "staff-pass1")
    assert cashier.get("/pos/purchases").status_code in (302, 403)
    stock = _login(app, "stock", "staff-pass1")   # add & edit: order and receive, not cancel
    po = _new_po(stock, ids)
    stock.post(f"/pos/purchases/{po}/cancel")
    assert _q(app, "SELECT status FROM documents WHERE id=?", (po,))[0] == "order"
    assert "Cancel this order" not in stock.get(f"/pos/purchases/{po}").get_data(as_text=True)


def test_print_page(app):
    c = _login(app)
    po = _new_po(c, app.config["ids"])
    page = c.get(f"/pos/purchases/{po}/print?print=1").get_data(as_text=True)
    assert "PURCHASE ORDER" in page.upper() and "Coffee beans 1kg" in page


def test_pdf_and_email(app):
    pytest.importorskip("fpdf.fonts")   # the real PDF library (CI); this machine's stand-in can't make a PDF
    c = _login(app)
    ids = app.config["ids"]
    po = _new_po(c, ids, action="draft")
    pdf = c.get(f"/pos/purchases/{po}/print?pdf=1")
    assert pdf.mimetype == "application/pdf" and pdf.data[:4] == b"%PDF"
    r = c.post(f"/pos/purchases/{po}/email", data={"to": "orders@acme.example"})   # email not set up yet
    assert r.status_code == 302 and r.headers["Location"].endswith(f"/pos/purchases/{po}")
    assert _q(app, "SELECT po_state FROM documents WHERE id=?", (po,))[0] == "draft"   # nothing sent: still a draft
    with app.app_context():
        db = get_db()
        db.execute("UPDATE company SET smtp_host='smtp.example.com', smtp_from='shop@example.com' WHERE id=1")
        db.commit()
    r = c.post(f"/pos/purchases/{po}/email", data={"to": "orders@acme.example"})   # queued (no real server here)
    assert r.status_code == 302 and r.headers["Location"].endswith(f"/pos/purchases/{po}")
    assert _q(app, "SELECT po_state FROM documents WHERE id=?", (po,))[0] is None   # emailed: ordered now


def test_report_figures_and_csv(app):
    c = _login(app)
    ids = app.config["ids"]
    a = _new_po(c, ids)                                                            # $264.00, ordered
    _new_po(c, ids, lines=[(ids["cups"], "10", "8.00")], supplier_id=ids["sup2"])  # $88.00 Bolt
    x = _new_po(c, ids)
    c.post(f"/pos/purchases/{x}/cancel")                                           # left out of the totals
    ln = _q(app, "SELECT id FROM document_lines WHERE document_id=? AND item_id=?", (a, ids["beans"]))[0]
    c.post(f"/pos/purchases/{a}/receive", data={f"recv_{ln}": "10", "date": "2026-12-02"})
    with app.app_context():
        from riyeser.views.pos_purchases import report_data
        r = report_data(get_db(), "2026-12-01", "2026-12-31")
    assert r["totals"]["orders"] == 2 and r["totals"]["amount"] == 26400 + 8800 and r["totals"]["cancelled"] == 1
    assert r["totals"]["received"] == 22000   # 10 x $20 + GST
    assert {s["name"]: s["amount"] for s in r["by_supplier"]} == {"Acme Wholesale": 26400, "Bolt Supplies": 8800}
    prods = {p["name"]: (p["ordered"], p["received"]) for p in r["by_product"]}
    assert prods["Coffee beans 1kg"] == (10, 10) and prods["Takeaway cups (50)"] == (15, 0)
    page = c.get("/pos/purchases/report?from=2026-12-01&to=2026-12-31").get_data(as_text=True)
    assert "$352.00" in page and "Acme Wholesale" in page
    csv_text = c.get("/pos/purchases/report/suppliers.csv?from=2026-12-01&to=2026-12-31").get_data(as_text=True)
    assert "Acme Wholesale,1,1,264.00" in csv_text   # the cups on it are still to come and "Bolt Supplies,1,1,88.00" in csv_text


def test_low_stock_order_these_lands_on_pos_purchases(app):
    c = _login(app)
    ids = app.config["ids"]
    with app.app_context():
        get_db().execute("UPDATE items SET reorder_level=5 WHERE id=?", (ids["beans"],))
        get_db().commit()
    assert "Order these" in c.get("/inventory/low-stock").get_data(as_text=True)
    r = c.post("/inventory/low-stock/order", data={"pick": [ids["beans"]], f"qty_{ids['beans']}": "12",
                                                     f"supplier_{ids['beans']}": ids["sup"]})
    assert r.status_code == 302 and "/pos/purchases/" in r.headers["Location"]


def test_accounting_sees_the_same_purchase_orders(app, tmp_path, monkeypatch):
    c = _login(app)
    ids = app.config["ids"]
    po = _new_po(c, ids)
    num = _q(app, "SELECT number FROM documents WHERE id=?", (po,))[0]
    acct = _app(tmp_path, monkeypatch, edition="enterprise")   # Riyeser Accounting on the same company file
    ac = _login(acct)
    assert num in ac.get("/purchase/list?status=order").get_data(as_text=True)
