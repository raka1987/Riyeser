"""The release blockers in the developer handoff (Riyeser Invoices 2.16.0, 8 Dec 2026): P0-01 to P0-06."""
import json
import shutil
import subprocess
from datetime import date, timedelta

import pytest

from riyeser.db import get_db, to_cents
from riyeser.ledger import calc_line
from tests.test_book_job import _setup, _count, _invoice
from tests.test_pos_app import make

TODAY = date.today().isoformat()


@pytest.mark.skipif(not shutil.which("node"), reason="needs node")
def test_p0_01_screen_totals_use_the_same_rounding_as_saving():
    js = open("riyeser/static/app.js").read()
    src = js[js.index("  const rc = x =>"):js.index("};", js.index("  const toCents")) + 2]
    cases = [("1.02", "1.25", "0", 0, False), ("1.02", "1.25", "0", 15, True), ("0.5", "0.05", "0", 0, False),
             ("3", "0.335", "10", 9, False), ("2.333", "12.345", "12.5", 15, True), ("1", "-1.255", "0", 0, False)]
    exp = [list(calc_line(float(q), to_cents(p), float(d), r, i)) for q, p, d, r, i in cases]
    prog = src + """
const cases = JSON.parse(process.argv[1]); const out = [];
for (const [q, p, d, rate, incl] of cases) { const g = rc(+q * toCents(p) * (1 - +d / 100));
  if (!rate) out.push([g, 0]); else if (incl) { const t = rc(g * rate / (100 + rate)); out.push([g - t, t]); }
  else out.push([g, rc(g * rate / 100)]); }
console.log(JSON.stringify(out));"""
    got = json.loads(subprocess.run(["node", "-e", prog, json.dumps(cases)], capture_output=True, text=True,
                                    check=True).stdout)
    assert got == exp
    assert got[0] == [128, 0]          # 1.25 × 1.02 is 1.28 on screen, saved and printed


def test_p0_02_refill_makes_every_submitted_row():
    js = open("riyeser/static/app.js").read()
    assert "make as many rows as were sent" in js and "body.appendChild(tpl.content.cloneNode(true))" in js


def test_p0_03_sent_only_when_the_mail_server_takes_it(tmp_path, monkeypatch):
    from riyeser import mailer
    from riyeser import invoice_tools as IT
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    inv = _invoice(c, cust, item)
    monkeypatch.setattr(mailer, "settings", lambda db: {"smtp_host": "x", "smtp_from": "a@b.c", "company": "Co"})
    monkeypatch.setattr(mailer, "send_pending", lambda db, *a, **k: (0, 1))      # the server didn't take it
    r = c.post(f"/document/{inv}/email", data={"to": "ap@resort.example", "_once": "t1"}, follow_redirects=True)
    assert "Queued" in r.get_data(as_text=True)
    with app.app_context():
        assert IT.extras(get_db(), inv)["sent_at"] is None
    c.post(f"/document/{inv}/email", data={"to": "ap@resort.example", "_once": "t1"})         # a double click
    assert _count(app, "SELECT COUNT(*) FROM email_queue WHERE ref_id=?", inv) == 1
    page = c.get(f"/document/{inv}").get_data(as_text=True)
    assert "waiting to send to ap@resort.example" in page and "Retry" in page
    with app.app_context():
        db = get_db()
        mailer._mark_document_sent(db, inv)
        assert IT.extras(db, inv)["sent_at"]


def test_p0_04_export_has_exactly_the_tab_rows(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    late, today_, future = _invoice(c, cust, item), _invoice(c, cust, item), _invoice(c, cust, item)
    with app.app_context():
        db = get_db()
        db.execute("UPDATE documents SET due_date=? WHERE id=?", ((date.today() - timedelta(3)).isoformat(), late))
        db.execute("UPDATE documents SET due_date=? WHERE id=?", (TODAY, today_))
        db.execute("UPDATE documents SET due_date=? WHERE id=?", ((date.today() + timedelta(9)).isoformat(), future))
        db.commit()
    nums = {i: _count(app, "SELECT number FROM documents WHERE id=?", i) for i in (late, today_, future)}
    over = c.get("/invoices/export.csv?tab=overdue").get_data(as_text=True)
    assert nums[late] in over and nums[today_] not in over and nums[future] not in over
    unpaid = c.get("/invoices/export.csv?tab=unpaid").get_data(as_text=True)
    assert all(n in unpaid for n in nums.values())
    page = c.get("/invoices/list?tab=overdue").get_data(as_text=True)
    assert "export.csv?tab=overdue" in page


def test_p0_05_record_payment_targets_that_invoice(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    a, b = _invoice(c, cust, item), _invoice(c, cust, item)
    page = c.get(f"/document/{b}").get_data(as_text=True)
    assert f"doc={b}" in page
    pay = c.get(f"/sale/pay?contact={cust}&doc={b}").get_data(as_text=True)
    bal = _count(app, "SELECT total - amount_paid FROM documents WHERE id=?", b)
    assert f'id="alloc_{b}" class="right" aria-label' in pay and f'value="{bal / 100:.2f}"' in pay
    assert f'id="alloc_{a}" class="right" aria-label="Amount applied to' in pay and "Kept as credit" in pay


def test_p0_06_the_issued_pdf_is_kept(tmp_path, monkeypatch):
    from riyeser import invoice_tools as IT
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    inv = _invoice(c, cust, item)
    with app.app_context():
        db = get_db()
        assert IT.issued_pdf(db, inv) is not None
        db.execute("UPDATE issued_pdfs SET pdf=? WHERE document_id=?", (b"%PDF-as-issued", inv))
        db.execute("UPDATE contacts SET name='Renamed Ltd' WHERE id=?", (cust,))
        db.commit()
        assert IT.keep_issued_pdf(db, inv) is False        # the first one stays
    assert c.get(f"/document/{inv}?pdf=issued").data == b"%PDF-as-issued"
    page = c.get(f"/document/{inv}").get_data(as_text=True)
    assert "Issued PDF" in page and "PDF with today's balance" in page
