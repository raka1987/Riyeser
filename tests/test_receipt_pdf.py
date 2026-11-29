"""POS 2.11.3: Save as PDF on the receipt, without the printer (the owner: Microsoft Print to PDF gave a file Riyeser PDF
said was damaged). The file is a whole PDF, in Documents\\Riyeser."""
from pathlib import Path

from tests.test_pos_pins import shop  # noqa: F401  (the fixture)
from tests.test_pos_gaps import sell


def test_save_the_receipt_as_pdf_from_the_till_and_the_receipt_screen(shop, monkeypatch, tmp_path):
    from riyeser import pdf as pdfmod
    monkeypatch.setattr(pdfmod, "docs_root", lambda: tmp_path / "Riyeser")
    c = shop["admin"]
    d = sell(c, [{"item_id": shop["tea"], "qty": 1}]).get_json()
    sid = d["sale_id"]
    assert d["pdf_url"] == f"/pos/receipt/{sid}/pdf"
    r = c.post(d["pdf_url"], json={}).get_json()                       # the till's Save as PDF
    assert r["ok"] and Path(r["path"]).exists()
    data = Path(r["path"]).read_bytes()
    assert data.startswith(b"%PDF") and b"%%EOF" in data[-1024:]
    view = c.get(f"/pos/receipt/{sid}/view").get_data(as_text=True)
    assert "Save as PDF" in view
    r2 = c.post(f"/pos/receipt/{sid}/pdf", data={"back": f"/pos/receipt/{sid}/view"})   # the receipt screen's button
    assert r2.status_code == 302 and r2.location.endswith(f"/pos/receipt/{sid}/view")
    assert "Save as PDF" in c.get("/pos/").get_data(as_text=True)
