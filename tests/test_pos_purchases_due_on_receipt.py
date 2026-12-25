"""POS purchases when the business's default credit terms are 0 days (due on receipt).

Setup > Company keeps 0, and Invoices dates its invoices on the day, but POS purchase orders, Order these (low stock)
and the bill made when goods are received treated 0 as "not set" and made them due 30 days later.
"""
from riyeser.db import get_db

from tests.test_pos_purchases import _login, _new_po, _q, app  # noqa: F401  (app is the fixture)


def _due_on_receipt(app):
    with app.app_context():
        get_db().execute("UPDATE company SET default_terms_days=0 WHERE id=1")
        get_db().commit()


def test_purchase_order_and_its_bill_are_due_on_the_day(app):
    _due_on_receipt(app)
    c = _login(app)
    ids = app.config["ids"]
    po = _new_po(c, ids, supplier_id=ids["sup2"])   # Bolt Supplies has no terms of its own
    assert _q(app, "SELECT due_date FROM documents WHERE id=?", (po,))[0] == "2026-12-01"
    line = _q(app, "SELECT id FROM document_lines WHERE document_id=? AND item_id=?", (po, ids["beans"]))[0]
    r = c.post(f"/pos/purchases/{po}/receive", data={"date": "2026-12-03", f"recv_{line}": "10"})
    assert r.status_code == 302
    assert _q(app, "SELECT due_date FROM documents WHERE source_document_id=?", (po,))[0] == "2026-12-03"


def test_order_these_is_due_on_the_day(app):
    _due_on_receipt(app)
    c = _login(app)
    ids = app.config["ids"]
    with app.app_context():
        get_db().execute("UPDATE items SET reorder_level=5 WHERE id=?", (ids["beans"],))
        get_db().commit()
    r = c.post("/inventory/low-stock/order", data={"pick": [ids["beans"]], f"qty_{ids['beans']}": "12",
                                                     f"supplier_{ids['beans']}": ids["sup2"]})
    assert r.status_code == 302
    d = _q(app, "SELECT date, due_date FROM documents WHERE side='purchase' ORDER BY id DESC")
    assert d["due_date"] == d["date"]


def test_a_supplier_with_its_own_terms_keeps_them(app):
    _due_on_receipt(app)
    c = _login(app)
    ids = app.config["ids"]
    po = _new_po(c, ids)   # Acme Wholesale: 30 days
    assert _q(app, "SELECT due_date FROM documents WHERE id=?", (po,))[0] == "2026-12-31"
