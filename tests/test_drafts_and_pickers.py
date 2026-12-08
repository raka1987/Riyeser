"""Owner, 8 Dec 2026: Save as draft on new invoices and quotes; type to find a product on a line; generate a barcode
on the product form."""
from riyeser.db import get_db
from tests.test_book_job import _setup, _count
from tests.test_pos_app import make


def _line(app):
    with app.app_context():
        from riyeser.db import linked
        return linked(get_db(), "default_income")


def test_save_as_draft_then_open_and_save_for_real(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    form = c.get("/sale/new").get_data(as_text=True)
    assert "Save as draft" in form and 'name="draft_id"' in form
    data = {"contact_id": cust, "date": "2026-12-08", "status": "open", "line_item": item,
            "line_description": "Callout", "line_qty": "2", "line_price": "50", "line_discount": "",
            "line_account": _line(app), "line_tax": "", "line_job": ""}
    r = c.post("/invoices/drafts/save", data=data)
    assert "tab=drafts" in r.headers["Location"]
    assert _count(app, "SELECT COUNT(*) FROM documents WHERE side='sale'") == 0      # nothing numbered or posted
    page = c.get("/invoices/list?tab=drafts").get_data(as_text=True)
    assert "Invoice draft" in page and "Callout" in page and "$100.00" in page
    did = _count(app, "SELECT id FROM doc_drafts")
    r = c.get(f"/invoices/drafts/{did}")
    assert r.headers["Location"].endswith(f"/sale/new?draft={did}")
    edit = c.get(f"/sale/new?draft={did}").get_data(as_text=True)
    assert 'id="form-refill"' in edit and "Callout" in edit
    c.post("/sale/new", data=dict(data, draft_id=str(did)))
    assert _count(app, "SELECT COUNT(*) FROM doc_drafts") == 0
    assert _count(app, "SELECT COUNT(*) FROM documents WHERE side='sale' AND status='open'") == 1


def test_quote_drafts_sit_under_quotes(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    c.post("/invoices/drafts/save", data={"contact_id": cust, "status": "quote", "job_title": "Hot water unit",
                                          "line_description": "Unit", "line_qty": "1", "line_price": "900",
                                          "line_discount": ""})
    page = c.get("/invoices/quotes?tab=drafts").get_data(as_text=True)
    assert "Quote draft" in page and "Hot water unit" in page and "Drafts · 1" in page
    did = _count(app, "SELECT id FROM doc_drafts")
    assert "status=quote" in c.get(f"/invoices/drafts/{did}").headers["Location"]
    c.post(f"/invoices/drafts/{did}/delete")
    assert _count(app, "SELECT COUNT(*) FROM doc_drafts") == 0


def test_lines_search_products_by_name_code_or_barcode(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    _setup(app)
    with app.app_context():
        db = get_db()
        db.execute("UPDATE items SET barcodes='9300601000001' WHERE id=?", (item,))
        db.commit()
    form = c.get("/sale/new").get_data(as_text=True)
    assert '"codes": "9300601000001"' in form and '"sku":' in form
    assert 'data-items="sku name"' in form
    js = open("riyeser/static/app.js").read()
    assert "Type a name, code or barcode" in js and 'setAttribute("list", "items-dl")' in js


def test_product_form_sections_and_barcode_maker(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    page = c.get(f"/inventory/{item}/edit?full=1").get_data(as_text=True)
    for h in ("The basics", "Price and tax", "Barcode", "How you use it", "Photo for the POS"):
        assert h in page, h
    assert 'id="bcMake"' in page and "Generate a barcode" in page
    r = c.get("/inventory/barcode/new").get_json()
    assert len(r["code"]) == 13 and r["code"].startswith("20") and "<svg" in r["svg"]
    assert c.get(f"/inventory/barcode/preview?codes={r['code']}").get_json()["codes"][0]["code"] == r["code"]


def test_simple_product_form_goods_or_service(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    page = c.get("/inventory/new").get_data(as_text=True)
    assert "Goods" in page and "Service" in page and "Sales information" in page and "Income account" not in page
    assert "Show all fields" in page
    full = c.get("/inventory/new?full=1").get_data(as_text=True)
    assert "Income account" in full or "Price and tax" in full
    r = c.post("/inventory/new", data={"simple": "1", "name": "Site labour", "goods_service": "service",
                                       "sell_price": "85", "description": "Per hour"})
    assert r.status_code == 302
    with app.app_context():
        db = get_db()
        it = db.execute("SELECT * FROM items WHERE name='Site labour'").fetchone()
        assert it["sku"].startswith("ITEM-") and it["sell_price"] == 8500 and it["item_type"] == "service"
        assert it["is_sold"] == 1 and it["income_account_id"] and it["is_inventoried"] == 0
        db.execute("UPDATE items SET buy_price=4000, reorder_level=5 WHERE id=?", (it["id"],))
        db.commit()
    c.post(f"/inventory/{it['id']}/edit", data={"simple": "1", "name": "Site labour (hour)", "goods_service": "service",
                                                 "sell_price": "90", "sku": it["sku"]})
    with app.app_context():
        it2 = get_db().execute("SELECT * FROM items WHERE id=?", (it["id"],)).fetchone()
    assert it2["name"] == "Site labour (hour)" and it2["sell_price"] == 9000
    assert it2["buy_price"] == 4000 and it2["reorder_level"] == 5 and it2["income_account_id"] == it["income_account_id"]


def test_simplified_view_and_save_and_send(tmp_path, monkeypatch):
    from riyeser import mailer
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    form = c.get("/sale/new").get_data(as_text=True)
    assert 'id="simple-toggle"' in form and 'class="full-only" id="ref-box"' in form
    assert 'name="then" value="send">Save and send' in form and "Save as draft" in form
    monkeypatch.setattr(mailer, "settings", lambda db: None)          # no email set up: saved, with a warning
    r = c.post("/sale/new", data={"contact_id": cust, "date": "2026-12-08", "status": "open", "line_item": item,
                                  "line_description": "Callout", "line_qty": "1", "line_price": "50",
                                  "line_discount": "", "line_account": _line(app), "line_tax": "", "line_job": "",
                                  "then": "send"}, follow_redirects=True)
    page = r.get_data(as_text=True)
    assert "saved, but it wasn" in page
    assert _count(app, "SELECT COUNT(*) FROM documents WHERE side='sale' AND status='open'") == 1
