"""Invoices, the Zoho way (riyeser/invoice_tools.py, riyeser/views/inv_tools.py): recurring invoices, automatic
reminders, Mark as sent, expected payment date, write off, clone, credit note from an invoice, paid on the spot,
bulk actions and CSV export. All in Riyeser Invoices on its own."""
from datetime import date, timedelta

from riyeser import invoice_tools as IT
from riyeser.db import get_db
from tests.test_book_job import _invoice, _setup, _count
from tests.test_pos_app import make

TODAY = date.today().isoformat()


def _doc(app, did):
    with app.app_context():
        return dict(get_db().execute("SELECT * FROM documents WHERE id=?", (did,)).fetchone())


def test_step_keeps_month_ends():
    assert IT.step("2026-01-31", "month", 31).isoformat() == "2026-02-28"
    assert IT.step("2026-02-28", "month", 31).isoformat() == "2026-03-31"
    assert IT.step("2026-12-08", "week").isoformat() == "2026-12-15"
    assert IT.step("2026-12-08", "year").isoformat() == "2027-12-08"
    assert IT.due_from_terms("2026-12-08", "eom") == "2026-12-31"
    assert IT.due_from_terms("2026-12-08", "eonm") == "2027-01-31"
    assert IT.due_from_terms("2026-12-08", "net30") == "2027-01-07"


def test_recurring_invoice_makes_the_missed_ones_and_stops_at_the_end(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    src = _invoice(c, cust, item)
    assert "Make recurring" in c.get(f"/document/{src}").get_data(as_text=True)
    start = (date.today() - timedelta(21)).isoformat()
    end = (date.today() + timedelta(40)).isoformat()
    r = c.post("/invoices/recurring/new", data={"source_id": src, "every": "week", "start_date": start,
                                                 "end_date": end, "name": "Weekly pool clean"})
    assert r.status_code == 302
    made = _count(app, "SELECT COUNT(*) FROM recurring_runs WHERE document_id IS NOT NULL")
    assert made == 4                                   # 21, 14, 7 days ago and today
    assert _count(app, "SELECT COUNT(*) FROM documents WHERE side='sale' AND kind='invoice' AND status='open'") == 5
    page = c.get("/invoices/recurring").get_data(as_text=True)
    assert "Weekly pool clean" in page and "Every week" in page
    # nothing twice
    c.post("/invoices/recurring/run")
    assert _count(app, "SELECT COUNT(*) FROM recurring_runs") == 4
    with app.app_context():
        db = get_db()
        IT.run_recurring(db, today=(date.today() + timedelta(60)).isoformat())
        db.commit()
        p = db.execute("SELECT * FROM recurring_profiles").fetchone()
        assert p["next_date"] is None and p["active"] == 0     # past its end date: finished
    assert _count(app, "SELECT COUNT(*) FROM recurring_runs") == 9    # weekly up to the end date (day 35)


def test_pause_and_resume_skips_the_paused_weeks(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    src = _invoice(c, cust, item)
    c.post("/invoices/recurring/new", data={"source_id": src, "every": "month",
                                             "start_date": (date.today() + timedelta(3)).isoformat()})
    pid = _count(app, "SELECT id FROM recurring_profiles")
    c.post(f"/invoices/recurring/{pid}/active", data={"on": "0"})
    assert _count(app, "SELECT active FROM recurring_profiles") == 0
    with app.app_context():
        db = get_db()
        assert IT.run_recurring(db, today=(date.today() + timedelta(70)).isoformat()) == []
    c.post(f"/invoices/recurring/{pid}/active", data={"on": "1"})
    assert _count(app, "SELECT active FROM recurring_profiles") == 1


def test_write_off_clone_credit_note_sent_and_expected(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    inv = _invoice(c, cust, item)
    total = _doc(app, inv)["total"]
    # Mark as sent, expected payment date
    c.post(f"/invoices/document/{inv}/sent")
    c.post(f"/invoices/document/{inv}/expected", data={"expected_pay_date": "2026-12-20", "expected_note": "Promised"})
    page = c.get(f"/document/{inv}").get_data(as_text=True)
    assert "Sent " in page and 'value="2026-12-20"' in page
    # Clone: same customer and lines, a new number
    r = c.get(f"/invoices/document/{inv}/clone", follow_redirects=True).get_data(as_text=True)
    assert "A copy of" in r and "Callout" in r
    # Credit note from the invoice: used on it straight away
    r = c.get(f"/invoices/document/{inv}/credit-note", follow_redirects=True).get_data(as_text=True)
    assert "Credit note for" in r and 'name="apply_to"' in r
    acct = _count(app, "SELECT account_id FROM document_lines WHERE document_id=?", inv)
    c.post("/sale/new", data={"kind": "credit", "apply_to": inv, "contact_id": cust, "date": TODAY,
                              "line_item": "", "line_description": "Refund part", "line_qty": "1", "line_price": "50",
                              "line_discount": "", "line_account": acct, "line_tax": "", "line_job": ""})
    assert _doc(app, inv)["amount_paid"] == 5000
    # Write off the rest: a Bad Debts credit note, the invoice is closed
    r = c.post(f"/invoices/document/{inv}/write-off", data={"date": TODAY}, follow_redirects=True)
    assert "written off" in r.get_data(as_text=True)
    d = _doc(app, inv)
    assert d["status"] == "paid" and d["amount_paid"] == total
    assert _count(app, "SELECT COUNT(*) FROM accounts WHERE name='Bad Debts'") == 1


def test_paid_on_the_spot_and_terms(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    page = c.get("/sale/new").get_data(as_text=True)
    assert "I have received the payment" in page and "Net 30" in page and "Due end of next month" in page
    with app.app_context():
        bank = get_db().execute("SELECT account_id FROM linked_accounts WHERE key='default_bank'").fetchone()[0]
    r = c.post("/sale/new", data={"contact_id": cust, "date": TODAY, "status": "open", "line_item": item,
                                  "line_description": "Cash sale", "line_qty": "1", "line_price": "40",
                                  "line_discount": "", "line_account": "", "line_tax": "", "line_job": "",
                                  "paid_now": "1", "paid_bank": bank, "paid_mode": "Cash", "paid_date": TODAY})
    did = int(r.headers["Location"].rstrip("/").split("/")[-1])
    assert _doc(app, did)["status"] == "paid"
    assert _count(app, "SELECT COUNT(*) FROM payments WHERE memo='Cash'") == 1


def test_bulk_and_export(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    a, b = _invoice(c, cust, item), _invoice(c, cust, item)
    page = c.get("/sale/list", follow_redirects=True).get_data(as_text=True)
    assert 'id="bulk-form"' in page and "Export to CSV" in page
    c.post("/invoices/bulk", data={"ids": [a, b], "action": "sent"})
    assert _count(app, "SELECT COUNT(*) FROM invoice_extras WHERE sent_at IS NOT NULL") == 2
    c.post("/invoices/bulk", data={"ids": [a], "action": "remind_off"})
    assert _count(app, "SELECT reminders_off FROM invoice_extras WHERE document_id=?", a) == 1
    r = c.get("/invoices/export.csv?status=open")
    text = r.get_data(as_text=True)
    assert r.mimetype == "text/csv" and "Pacific Resorts" in text and text.count("\n") == 3


def test_automatic_reminders_go_once_per_stage(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    inv = _invoice(c, cust, item)
    with app.app_context():
        db = get_db()
        db.execute("UPDATE contacts SET email='ap@resort.example' WHERE id=?", (cust,))
        db.execute("UPDATE documents SET due_date=? WHERE id=?", ((date.today() - timedelta(8)).isoformat(), inv))
        db.commit()
    assert "Automatic payment reminders" in c.get("/invoices/reminders").get_data(as_text=True)
    c.post("/invoices/reminders", data={"overdue": "1"})
    with app.app_context():
        db = get_db()
        assert IT.auto_remind(db) == {"due_soon": False, "overdue": True}
        due = IT.reminders_due(db)
        assert [s["number"] for s, _k in due] == [_doc(app, inv)["number"]]
        IT.set_extra(db, inv, reminders_off=1)
        assert IT.reminders_due(db) == []
        IT.set_extra(db, inv, reminders_off=0)
        db.execute("INSERT INTO reminder_log (key, document_id) VALUES (?,?)", ("auto:" + due[0][0]["key"], inv))
        assert IT.reminders_due(db) == []          # that stage has gone: not again


def test_payment_modes_and_autorun(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    c.post("/invoices/payment-modes", data={"modes": "Cash\nM-PAiSA\ncash\n"})
    assert "M-PAiSA" in c.get("/sale/new").get_data(as_text=True)
    assert 'name="paid_by"' in c.get(f"/sale/pay?contact={cust}").get_data(as_text=True)
    src = _invoice(c, cust, item)
    with app.app_context():
        db = get_db()
        IT.ensure_tables(db)
        db.execute("INSERT INTO recurring_profiles (name, contact_id, source_id, every, start_date, next_date)"
                   " VALUES ('Monthly', ?, ?, 'month', ?, ?)", (cust, src, TODAY, TODAY))
        db.commit()
    app.config["AUTORUN"] = True
    IT._last_run.clear()
    c.get("/")
    assert _count(app, "SELECT COUNT(*) FROM recurring_runs WHERE document_id IS NOT NULL") == 1
