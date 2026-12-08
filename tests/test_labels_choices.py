"""Print labels (owner, 8 Dec 2026): tick what to print, choose what goes on each label, the barcode type, label
machine sizes and a design."""
from riyeser import barcodes as BC
from tests.test_book_job import _setup
from tests.test_pos_app import make


def test_code39_is_well_formed():
    for ch, p in BC.CODE39.items():
        assert len(p) == 9 and p.count("w") == 3, ch
    kind, bits = BC.modules("ab-12", "code39")       # lower case is printed as capitals
    assert kind == "code39" and bits.startswith("1000101110111010")   # the * start character
    assert BC.modules("ab_12", "code39")[0] == "code128"   # a character Code 39 can't hold: Code 128 instead
    assert BC.modules("ABC", "ean13")[0] == "code128"


def test_labels_page_and_sheet_options(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    _setup(app)
    page = c.get("/inventory/labels").get_data(as_text=True)
    assert "What to print on each label" in page and 'class="lbt"' in page and 'id="ltall"' in page
    assert "Barcode type" in page and "Label machine · 54 × 25 mm" in page and "Price tag" in page
    assert "Your business name" in page and "A line of your own" in page
    s = c.get(f"/inventory/labels/sheet?items={item}x3&size=m-54x25&bc=code39&style=tag&border=1"
              "&show=name,price,barcode,business,text&text=SALE").get_data(as_text=True)
    assert s.count('class="lb"') == 3 and s.count('class="pg"') == 3          # one label a page on a label machine
    assert "@page{size:54mm 25mm" in s and 'data-st="tag"' in s and "SALE" in s and "border:.3mm" in s
