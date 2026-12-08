"""Settings, Document design: the areas of a receipt and of a page (owner, 8 Dec 2026: "having the option to change
certain areas like header footer end of page", and the thermal receipt's logo, address, tax number, email...).

Receipts: Header (top of receipt), Under your details, Footer, End of receipt; Phone, Email and Website each on their
own tick. Invoices, quotes and statements: Header (top of the page) and End of page. Every way a receipt or document
comes out shows them: the receipt page, the thermal printer (ESC/POS), the test print, the HTML document and the PDF.
"""
import io
import json

import pytest

from riyeser import doc_design as DD
from riyeser import drawer
from riyeser import pos_print as PP
from riyeser.db import get_db
from tests.test_branding import _details, _setup_docs
from tests.test_doc_design import ALL_TICKS, _save, app, client  # noqa: F401 - the fixtures
from tests.test_pos_app import make, sell

RECEIPT_FORM = dict(kind="receipt", layout="classic", title="", show_barcode="1", show_served_by="1",
                    show_customer="1", logo="1", show_name="1", show_address="1", show_tax_id="1", show_phone="1",
                    show_email="1", show_website="1", footer="Thank you!")


def _brand(app, **kw):
    with app.app_context():
        db = get_db()
        cols = {r[1] for r in db.execute("PRAGMA table_info(company)")}
        sets = {k: v for k, v in kw.items() if k in cols}
        db.execute("UPDATE company SET " + ", ".join(f"{k}=?" for k in sets) + " WHERE id=1", tuple(sets.values()))
        db.commit()


def _receipt(app, c, sid):
    from riyeser.views.pos_drawer import receipt_data
    html = c.get(f"/pos/receipt/{sid}").get_data(as_text=True)
    with app.app_context():
        r, _ = receipt_data(get_db(), sid)
    return html, r, drawer.receipt_bytes(r)


# ---------------------------------------------------------------- receipts
def test_receipt_areas_on_the_page_and_the_thermal_printer(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    sid = sell(c, item).get_json()["sale_id"]
    c.post("/setup/branding/design", data=dict(RECEIPT_FORM, top="Welcome to Harbour Cafe", header="Open 7 days",
                                               footer="See you soon", end="Returns within 14 days.\nKeep this receipt."))
    html, r, raw = _receipt(app, c, sid)
    # the receipt page, top to bottom
    order = [html.index(x) for x in ("Welcome to Harbour Cafe", "Open 7 days", "See you soon", 'class="c rbc"',
                                     "Returns within 14 days.", "Keep this receipt.")]
    assert order == sorted(order)
    # the thermal printer: the same areas in the same order, the end in the small font after the barcode
    pos = [raw.index(x) for x in (b"Welcome to Harbour Cafe", b"Open 7 days", b"See you soon")]
    assert pos == sorted(pos)
    bar = raw.index(drawer.receipt_barcode(r["number"]))
    assert raw.index(b"Returns within 14 days.") > bar and raw.index(b"\x1bM\x01") > bar
    assert raw.index(b"Welcome to Harbour Cafe") < raw.index(b"\x1bE\x01")   # above the business's name
    # a printer job with the till's layout keeps them
    job = PP.receipt_job(r, 58)
    assert b"Welcome to Harbour Cafe" in job and b"Keep this receipt." in job


def test_receipt_test_print_and_hardware_preview_show_the_areas(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    c.post("/setup/branding/design", data=dict(RECEIPT_FORM, top="Hello there", end="Terms apply"))
    with app.app_context():
        db = get_db()
        co = db.execute("SELECT * FROM company WHERE id=1").fetchone()
        from riyeser.countries import labels
        s = PP.sample_receipt(co, PP.receipt_settings(db), labels(co), db)
    assert s["top"] == ["Hello there"] and s["end"] == ["Terms apply"]
    raw = drawer.receipt_bytes(s)
    assert b"Hello there" in raw and b"Terms apply" in raw
    with app.app_context():
        till = get_db().execute("SELECT id FROM pos_tills ORDER BY id LIMIT 1").fetchone()
    page = c.get(f"/pos/hardware/preview?till={till[0]}").get_data(as_text=True)
    assert "Hello there" in page and "Terms apply" in page


def test_receipt_with_no_areas_prints_as_before(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    sid = sell(c, item).get_json()["sale_id"]
    _html, r, raw = _receipt(app, c, sid)
    assert "top" not in r and "end" not in r
    assert raw.startswith(drawer.INIT + drawer.CENTRE + drawer.BOLD_ON + drawer.DOUBLE)
    assert b"\x1bM\x01" not in raw


def test_phone_email_and_website_have_their_own_ticks(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    sid = sell(c, item).get_json()["sale_id"]
    _brand(app, phone="08 8294 1234", email="hello@harbour.example", website="harbour.example")
    form = dict(RECEIPT_FORM)
    form.pop("show_email")
    c.post("/setup/branding/design", data=form)
    html, _r, raw = _receipt(app, c, sid)
    assert "08 8294 1234" in html and "harbour.example" in html and "hello@harbour.example" not in html
    assert b"08 8294 1234" in raw and b"hello@harbour.example" not in raw
    page = c.get("/setup/branding/design?kind=receipt").get_data(as_text=True)
    for name in ("show_phone", "show_email", "show_website"):
        assert f'name="{name}"' in page


def test_a_receipt_saved_before_the_split_keeps_its_contacts(tmp_path, monkeypatch):
    """The old single "Phone" tick showed (or hid) the phone, email and website together."""
    app, c, item = make(tmp_path, monkeypatch, "pos")
    with app.app_context():
        db = get_db()
        for on in (False, True):
            db.execute("UPDATE company SET pos_receipt_settings=? WHERE id=1",
                       (json.dumps({"logo": True, "show_phone": on, "footer": "Hi"}),))
            rs = PP.receipt_settings(db)
            assert rs["show_email"] is on and rs["show_website"] is on
        db.execute("UPDATE company SET pos_receipt_settings=? WHERE id=1",
                   (json.dumps({"show_phone": False, "show_email": False, "show_website": False}),))
        db.commit()
    # Hardware's older form (no Email / Website ticks) still means all three
    r = c.post("/pos/hardware/save", data=dict(what="layout", show_phone="1", footer="x"))
    assert r.status_code in (200, 302)
    with app.app_context():
        rs = PP.receipt_settings(get_db())
    assert rs["footer"] == "x" and rs["show_email"] and rs["show_website"]
    # the new form: each its own
    c.post("/pos/hardware/save", data=dict(what="layout", show_phone="1", show_website="1", contacts_split="1"))
    with app.app_context():
        rs = PP.receipt_settings(get_db())
    assert rs["show_phone"] and not rs["show_email"] and rs["show_website"]


def test_receipt_preview_width_and_areas(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    q = "kind=receipt&rs=1&layout=classic&top=Top+line&end=Small+print&show_barcode=1&logo=1&show_name=1"
    p80 = c.get(f"/setup/branding/design/preview?{q}").get_data(as_text=True)
    p58 = c.get(f"/setup/branding/design/preview?{q}&preview_mm=58").get_data(as_text=True)
    assert "Top line" in p80 and "Small print" in p80 and " w58" not in p80 and " w58" in p58
    assert p80.index("Top line") < p80.index("<h1>") and p80.index("Small print") > p80.index('class="bars"')
    page = c.get("/setup/branding/design?kind=receipt").get_data(as_text=True)
    for text in ("Header", "Under your details", "End of receipt", "Preview paper", "58 mm", "Hardware"):
        assert text in page
    # the preview width isn't saved
    c.post("/setup/branding/design", data=dict(RECEIPT_FORM, preview_mm="58"))
    with app.app_context():
        assert "preview_mm" not in (get_db().execute("SELECT doc_design FROM company").fetchone()[0] or "")


# ---------------------------------------------------------------- invoices, quotes and statements
def test_header_and_end_of_page_on_documents(client, app):
    _details(client)
    ids = _setup_docs(app)
    _save(client, "invoice", **ALL_TICKS, header="Licensed builder 123456", end="Goods remain ours until paid.")
    inv = client.get(f"/document/{ids['inv']}?print=1").get_data(as_text=True)
    assert inv.index("Licensed builder 123456") < inv.index("brand-head")
    assert inv.index("Goods remain ours until paid.") > inv.index("totals")
    quote = client.get(f"/document/{ids['quote']}?print=1").get_data(as_text=True)
    assert "Licensed builder 123456" in quote and "Goods remain ours until paid." in quote   # shared design
    po = client.get(f"/document/{ids['po']}?print=1").get_data(as_text=True)
    assert "Licensed builder 123456" not in po                                               # purchases: standard
    st = client.get(f"/cards/statement/{ids['cust']}").get_data(as_text=True)
    assert "Licensed builder" not in st
    _save(client, "statement", **ALL_TICKS, header="Statement header", end="Statement terms")
    st = client.get(f"/cards/statement/{ids['cust']}").get_data(as_text=True)
    assert st.index("Statement header") < st.index("brand-head") and "Statement terms" in st
    prev = client.get("/setup/branding/design/preview?kind=invoice&rs=1&layout=classic&header=H1&end=E1"
                      "&show_payment=1").get_data(as_text=True)
    assert prev.index("H1") < prev.index("brand-head") and "E1" in prev
    page = client.get("/setup/branding/design").get_data(as_text=True)
    assert "End of page" in page and "Header &amp; footer" in page


class _FakePage:
    """Just enough of a PDF page for _PDF.doc_end: an A4 page 297 mm high and a cursor."""
    def __init__(self, y, design):
        self.design, self.h, self.w, self.l_margin, self.r_margin = design, 297, 210, 16, 16
        self.y, self.pages, self.texts = y, 1, []

    def get_y(self): return self.y
    def set_y(self, y): self.y = y
    def ln(self, h=0): self.y += h
    def add_page(self): self.pages += 1; self.y = 16
    def set_font(self, *a, **k): pass
    def set_draw_color(self, *a): pass
    def set_text_color(self, *a): pass
    def line(self, *a): pass

    def multi_cell(self, w, h, text, dry_run=False, output=None, **k):
        if dry_run:
            return text.split("\n")
        self.texts.append((self.pages, self.y, text))
        self.y += h * len(text.split("\n"))


def test_pdf_end_of_page_sits_at_the_bottom_of_the_last_page():
    from riyeser.pdf import _PDF
    p = _FakePage(120, dict(DD.DOC_DEFAULTS, end="Terms one\nTerms two"))
    _PDF.doc_end(p)
    (page, y, text), = p.texts
    assert page == 1 and y > 250 and "Terms two" in text            # bottom of the same page
    full = _FakePage(268, dict(DD.DOC_DEFAULTS, end="Terms"))
    _PDF.doc_end(full)
    assert full.texts[0][0] == 2                                     # no room: on a new last page
    none = _FakePage(120, dict(DD.DOC_DEFAULTS))
    _PDF.doc_end(none)
    assert none.texts == []
    std = _FakePage(120, None)
    _PDF.doc_end(std)
    assert std.texts == []


def _pdf_text(data):
    from pypdf import PdfReader
    r = PdfReader(io.BytesIO(data))
    return " ".join("".join(p.extract_text() for p in r.pages).split())


def test_pdf_header_and_end_of_page(client, app):
    pytest.importorskip("fpdf.fonts")
    _details(client)
    ids = _setup_docs(app)
    _save(client, "invoice", **ALL_TICKS, header="Licensed builder 123456", end="Goods remain ours until paid.")
    text = _pdf_text(client.get(f"/document/{ids['inv']}?pdf=1").data)
    assert text.index("Licensed builder 123456") < text.index("Tax Invoice")
    assert "Goods remain ours until paid." in text
    _save(client, "statement", **ALL_TICKS, header="Statement header", end="Statement terms")
    st = _pdf_text(client.get(f"/cards/statement/{ids['cust']}?pdf=1").data)
    assert "Statement header" in st and "Statement terms" in st
