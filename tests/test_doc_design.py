"""Settings, Document design (riyeser/doc_design.py): how invoices, quotes, statements and POS receipts look.

Nothing chosen must look exactly as before; each choice must show; what a tax invoice needs can't be switched off;
Reset goes back to the standard; only administrators can change it."""
import io
import json
import re

import pytest
from werkzeug.security import generate_password_hash

from riyeser import create_app
from riyeser import doc_design as DD
from riyeser.db import get_db, init_db
from tests.test_branding import _details, _setup_docs, _upload, logo_png
from tests.test_pos_app import make, sell


@pytest.fixture
def app(tmp_path):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "t.db")})
    with app.app_context():
        init_db("Coral Coast Bakehouse")
    return app


@pytest.fixture
def client(app):
    c = app.test_client()
    c.post("/login", data={"username": "admin", "password": "admin"})
    return c


def _norm(html):
    return re.sub(r"\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?", "<ts>", html)


def _docs_html(client, ids):
    urls = (f"/document/{ids['inv']}?print=1", f"/document/{ids['quote']}?print=1",
            f"/document/{ids['credit']}?print=1", f"/document/{ids['po']}?print=1", f"/cards/statement/{ids['cust']}")
    return {u: _norm(client.get(u).get_data(as_text=True)) for u in urls}


def _save(client, kind, **form):
    return client.post("/setup/branding/design", data=dict(kind=kind, **form), follow_redirects=True)


def _stored(app):
    with app.app_context():
        return get_db().execute("SELECT doc_design FROM company WHERE id=1").fetchone()[0]


ALL_TICKS = {k: "1" for k, v in DD.DOC_DEFAULTS.items() if v is True}
STANDARD_FORM = dict(ALL_TICKS, layout="classic", accent_default="1", font="standard", logo_pos="left",
                     logo_size="medium", paper="A4", title="", footer="", label_description="Description",
                     label_qty="Qty", label_price="Unit price", label_amount="Amount")


# ---------------------------------------------------------------- the standard looks exactly as before
def test_nothing_chosen_and_the_standard_saved_look_the_same(client, app):
    _details(client)
    _upload(client, logo_png())
    ids = _setup_docs(app)
    before = _docs_html(client, ids)
    inv = before[f"/document/{ids['inv']}?print=1"]
    assert '<body><div class="doc-print">' in inv and "dd-" not in inv   # no design classes, no extra style
    assert "Tax Invoice" in inv and "Thank you for your business." in inv and "Due" in inv
    for kind in ("invoice", "statement"):
        r = _save(client, kind, **STANDARD_FORM)
        assert r.status_code == 200
    assert _stored(app) is None            # saving the standard stores nothing
    assert _docs_html(client, ids) == before
    with app.app_context():                # a damaged setting falls back to the standard
        get_db().execute("UPDATE company SET doc_design='not json' WHERE id=1")
        get_db().commit()
    assert _docs_html(client, ids) == before
    with app.app_context():
        get_db().execute("UPDATE company SET doc_design=? WHERE id=1",
                         (json.dumps({"invoice": {"layout": "fancy", "accent": "red; x"}}),))
        get_db().commit()
    assert _docs_html(client, ids) == before


def test_receipt_standard_is_unchanged(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    sid = sell(c, item).get_json()["sale_id"]
    html = _norm(c.get(f"/pos/receipt/{sid}").get_data(as_text=True))
    from riyeser import drawer
    from riyeser.views.pos_drawer import receipt_data
    with app.app_context():
        r, _ = receipt_data(get_db(), sid)
        raw = drawer.receipt_bytes(r)
    assert "Served by" in html and "rbc" in html and "rd-" not in html
    assert drawer.receipt_barcode(r["number"]) in raw
    c.post("/setup/branding/design", data=dict(kind="receipt", layout="classic", title="", header="",
                                               show_barcode="1", show_served_by="1", show_customer="1", logo="1",
                                               show_name="1", show_address="1", show_tax_id="1", show_phone="1",
                                               footer="Thank you!"))
    assert _norm(c.get(f"/pos/receipt/{sid}").get_data(as_text=True)) == html
    with app.app_context():
        r2, _ = receipt_data(get_db(), sid)
        assert r2 == r


# ---------------------------------------------------------------- each choice shows
def test_invoice_choices_show_on_invoices_quotes_and_credit_notes(client, app):
    _details(client)
    ids = _setup_docs(app)
    ticks = dict(ALL_TICKS)
    for k in ("show_website", "show_phone", "show_customer_address", "show_due_date", "show_payment",
              "show_notes", "show_discount"):
        ticks.pop(k)
    r = _save(client, "invoice", **ticks, layout="modern", accent="#0f7b4b", font="serif", logo_pos="right",
              logo_size="large", paper="Letter", label_qty="Hours", label_price="Rate",
              label_description="Work done", label_amount="Line total", footer="Bank details on the back.")
    assert "Saved." in r.get_data(as_text=True)
    inv = client.get(f"/document/{ids['inv']}?print=1").get_data(as_text=True)
    for want in ("dd-modern", "dd-font-serif", "dd-logo-right", "dd-logo-large", "--doc-accent:#0f7b4b",
                 "Hours", "Rate", "Work done", "Line total", "Bank details on the back.", "Tax Invoice",
                 "ABN 51 824 753 556"):
        assert want in inv, want
    for gone in (">coral.example<", "+679 330 0000", "2 Main St", ">Due<", "How to pay", ">Disc<",
                 "Thank you for your business."):
        assert gone not in inv, gone
    quote = client.get(f"/document/{ids['quote']}?print=1").get_data(as_text=True)
    assert "dd-modern" in quote and "Hours" in quote and ">Quote<" in quote
    credit = client.get(f"/document/{ids['credit']}?print=1").get_data(as_text=True)
    assert "dd-modern" in credit and "Adjustment Note" in credit
    po = client.get(f"/document/{ids['po']}?print=1").get_data(as_text=True)
    assert "dd-" not in po and "Description" in po   # purchase orders keep the standard design
    stmt = client.get(f"/cards/statement/{ids['cust']}").get_data(as_text=True)
    assert "dd-modern" not in stmt                    # statements have their own design


def test_a_discount_that_was_given_always_shows(client, app):
    _details(client)
    ids = _setup_docs(app)
    with app.app_context():
        get_db().execute("UPDATE document_lines SET discount_pct=10 WHERE document_id=?", (ids["inv"],))
        get_db().commit()
    ticks = dict(ALL_TICKS)
    ticks.pop("show_discount")
    _save(client, "invoice", **ticks, layout="classic")
    inv = client.get(f"/document/{ids['inv']}?print=1").get_data(as_text=True)
    assert ">Disc<" in inv and "10%" in inv


def test_statement_design(client, app):
    _details(client)
    ids = _setup_docs(app)
    ticks = dict(ALL_TICKS)
    ticks.pop("show_payment")
    _save(client, "statement", **ticks, layout="compact", title="Account summary")
    with app.app_context():
        d = DD.design(get_db(), "statement", get_db().execute("SELECT * FROM company").fetchone())
    assert d["layout"] == "compact" and d["title"] == "Account summary" and not d["show_payment"]
    with app.app_context():   # invoices didn't change
        assert DD.is_standard(DD.design(get_db(), "invoice"), "invoice")


def test_receipt_choices(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    sid = sell(c, item).get_json()["sale_id"]
    c.post("/setup/branding/design", data=dict(kind="receipt", layout="compact", header="Open 7 days\nWi-Fi: harbour",
                                               show_customer="1", logo="1", show_name="1", show_address="1",
                                               show_tax_id="1", show_phone="1", footer="See you soon"))
    html = c.get(f"/pos/receipt/{sid}").get_data(as_text=True)
    assert "rd-compact" in html and "Open 7 days" in html and "Wi-Fi: harbour" in html and "See you soon" in html
    assert "Served by" not in html and 'class="c rbc"' not in html and "TAX INVOICE" in html
    from riyeser import drawer
    from riyeser.views.pos_drawer import receipt_data
    with app.app_context():
        r, _ = receipt_data(get_db(), sid)
        raw = drawer.receipt_bytes(r)
    assert b"Served by" not in raw and drawer.receipt_barcode(r["number"]) not in raw and b"Open 7 days" in raw


# ---------------------------------------------------------------- what the law asks for stays
def test_tax_invoice_title_and_tax_number_cant_be_switched_off(client, app):
    _details(client)
    ids = _setup_docs(app)
    ticks = dict(ALL_TICKS)
    ticks.pop("show_tax_id")
    _save(client, "invoice", **ticks, title="Bill")
    inv = client.get(f"/document/{ids['inv']}?print=1").get_data(as_text=True)
    assert "Tax Invoice" in inv and "Bill<" not in inv and "ABN 51 824 753 556" in inv and "GST" in inv
    page = client.get("/setup/branding/design").get_data(as_text=True)
    assert "the ABN and GST always show: they&#39;re required." in page or "the ABN and GST always show" in page
    # a business that charges no sales tax: its own title, and the tax number can be left off
    with app.app_context():
        get_db().execute("UPDATE company SET country='US', tax_name='None', tax_id_label='EIN'")
        get_db().commit()
    _save(client, "invoice", **ticks, title="Bill")
    inv = client.get(f"/document/{ids['inv']}?print=1").get_data(as_text=True)
    assert "Bill" in inv and "EIN 51 824 753 556" not in inv
    quote = client.get(f"/document/{ids['quote']}?print=1").get_data(as_text=True)
    assert ">Quote<" in quote   # the invoice title never renames quotes


def test_receipt_title_is_locked_where_tax_is_charged(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    sid = sell(c, item).get_json()["sale_id"]
    c.post("/setup/branding/design", data=dict(kind="receipt", layout="classic", title="Docket", show_barcode="1"))
    assert "TAX INVOICE" in c.get(f"/pos/receipt/{sid}").get_data(as_text=True)


# ---------------------------------------------------------------- reset, preview, who can use it
def test_reset_to_standard(client, app):
    _details(client)
    ids = _setup_docs(app)
    before = _docs_html(client, ids)
    _save(client, "invoice", **ALL_TICKS, layout="compact", accent="#d97706")
    _save(client, "statement", **ALL_TICKS, layout="modern")
    assert _docs_html(client, ids) != before
    r = client.post("/setup/branding/design/reset", data={"kind": "invoice"}, follow_redirects=True)
    assert "Back to the standard design." in r.get_data(as_text=True)
    assert set(json.loads(_stored(app))) == {"statement"}
    client.post("/setup/branding/design/reset", data={"kind": "statement"})
    assert _stored(app) is None and _docs_html(client, ids) == before


def test_page_and_preview(client, app):
    _details(client)
    page = client.get("/setup/branding/design").get_data(as_text=True)
    for want in ("Document design", "Invoices &amp; quotes", "Statements", "Receipts", "Reset to standard", ">Save<",
                 "Classic", "Modern", "Compact", "Accent colour", "Font", "Logo", "Paper", "Phone", "Email", "Website",
                 "Customer address", "Due date", "Payment details"):
        assert want in page, want
    assert 'href="/setup/branding/design"' in page   # in the Settings menu
    for kind in ("invoice", "statement", "receipt"):
        r = client.get(f"/setup/branding/design/preview?kind={kind}")
        assert r.status_code == 200 and "Sample" in r.get_data(as_text=True)
    prev = client.get("/setup/branding/design/preview?kind=invoice&rs=1&layout=modern&accent=%230f7b4b&show_phone=1"
                      "&label_qty=Hours").get_data(as_text=True)
    assert "dd-modern" in prev and "#0f7b4b" in prev and "Hours" in prev and "coral.example" not in prev
    assert _stored(app) is None   # the preview never saves


def test_only_administrators(app):
    with app.app_context():
        db = get_db()
        db.execute("INSERT INTO users (username, password_hash, full_name, role, perms) VALUES (?,?,?,?,?)",
                   ("casey", generate_password_hash("casey-pass"), "Casey", "accountant", '{"setup": 2}'))
        db.commit()
    c = app.test_client()
    c.post("/login", data={"username": "casey", "password": "casey-pass"})
    assert c.get("/setup/branding/design").status_code in (302, 403)
    assert c.get("/setup/branding/design/preview").status_code in (302, 403)
    r = c.post("/setup/branding/design", data=dict(kind="invoice", layout="modern"))
    assert r.status_code in (302, 403)
    assert c.post("/setup/branding/design/reset", data={"kind": "invoice"}).status_code in (302, 403)
    assert _stored(app) is None
    assert 'href="/setup/branding/design"' not in c.get("/setup/branding/").get_data(as_text=True)


# ---------------------------------------------------------------- PDFs (need the real fpdf2)
def _pdf_text(data):
    from pypdf import PdfReader
    r = PdfReader(io.BytesIO(data))
    return r, " ".join("".join(p.extract_text() for p in r.pages).split())


def test_pdfs_standard_and_choices(client, app):
    pytest.importorskip("fpdf.fonts")
    _details(client)
    ids = _setup_docs(app)
    url = f"/document/{ids['inv']}?pdf=1"
    _, std = _pdf_text(client.get(url).data)
    _save(client, "invoice", **STANDARD_FORM)
    _, again = _pdf_text(client.get(url).data)
    assert again == std
    ticks = dict(ALL_TICKS)
    for k in ("show_phone", "show_payment", "show_tax_id"):
        ticks.pop(k)
    _save(client, "invoice", **ticks, layout="modern", paper="Letter", label_qty="Hours", title="Bill")
    reader, text = _pdf_text(client.get(url).data)
    assert "HOURS" in text and "+679 330 0000" not in text
    assert "Tax Invoice" in text and "ABN 51 824 753 556" in text   # locked
    assert round(float(reader.pages[0].mediabox.width)) == 612        # US Letter
    _, quote = _pdf_text(client.get(f"/document/{ids['quote']}?pdf=1").data)
    assert "Quote" in quote and "HOURS" in quote
    _save(client, "statement", **{k: v for k, v in ALL_TICKS.items() if k != "show_payment"}, title="Account summary")
    _, st = _pdf_text(client.get(f"/cards/statement/{ids['cust']}?pdf=1").data)
    assert "Account summary" in st
