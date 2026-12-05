import re
from datetime import date

import pytest

from riyeser import create_app
from riyeser.db import get_db, init_db, linked, to_cents
from riyeser import ledger as L
from riyeser.views.reports import gst_figures


@pytest.fixture
def app(tmp_path):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "t.db")})
    with app.app_context():
        init_db("Test Co")
    return app


@pytest.fixture
def client(app):
    c = app.test_client()
    c.post("/login", data={"username": "admin", "password": "admin"})
    return c


def ids(db):
    acc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM accounts")}
    tc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM tax_codes")}
    return acc, tc


def trial_balance_ok(db):
    r = db.execute("SELECT SUM(debit) d, SUM(credit) c FROM journal_lines").fetchone()
    return (r["d"] or 0) == (r["c"] or 0)


def test_money_parsing():
    assert to_cents("1,234.565") == 123457
    assert to_cents("$10") == 1000
    assert to_cents("") == 0
    with pytest.raises(ValueError):
        to_cents("abc")


def test_unbalanced_journal_rejected(app):
    with app.app_context():
        db = get_db()
        acc, _ = ids(db)
        with pytest.raises(L.PostingError):
            L.general_journal(db, "2026-08-01", "bad", [dict(account_id=acc["1-1110"], debit=100),
                                                        dict(account_id=acc["3-1000"], credit=99)])


def test_lock_date(app):
    with app.app_context():
        db = get_db()
        acc, _ = ids(db)
        db.execute("UPDATE company SET lock_date='2026-06-30'")
        with pytest.raises(L.PostingError):
            L.general_journal(db, "2026-06-30", "x", [dict(account_id=acc["1-1110"], debit=100),
                                                      dict(account_id=acc["3-1000"], credit=100)])


def test_invoice_with_inventory_payment_and_void(app):
    with app.app_context():
        db = get_db()
        acc, tc = ids(db)
        cust = db.execute("INSERT INTO contacts (kind, name) VALUES ('customer','C')").lastrowid
        sup = db.execute("INSERT INTO contacts (kind, name) VALUES ('supplier','S')").lastrowid
        item = db.execute("INSERT INTO items (sku, name, is_inventoried, income_account_id, expense_account_id,"
                          " asset_account_id, sell_price) VALUES ('W','Widget',1,?,?,?,2000)",
                          (acc["4-1000"], acc["5-1000"], acc["1-1300"])).lastrowid
        # buy 10 @ $8 then 10 @ $12 -> avg $10
        for price in (800, 1200):
            L.save_document(db, "purchase", dict(contact_id=sup, date="2026-08-01"),
                            [dict(item_id=item, qty=10, unit_price=price, tax_code_id=tc["GST"])], "open")
        it = db.execute("SELECT * FROM items WHERE id=?", (item,)).fetchone()
        assert it["qty_on_hand"] == 20 and abs(it["avg_cost"] - 1000) < 1e-9
        inv = L.save_document(db, "sale", dict(contact_id=cust, date="2026-08-05"),
                              [dict(item_id=item, qty=5, unit_price=2000, tax_code_id=tc["GST"])], "open")
        doc = db.execute("SELECT * FROM documents WHERE id=?", (inv,)).fetchone()
        assert (doc["subtotal"], doc["tax_total"], doc["total"]) == (10000, 1000, 11000)
        b = L.balances(db)
        assert b[acc["1-1200"]] == 11000            # receivable
        assert b[acc["5-1000"]] == 5000             # COGS 5 x $10
        assert b[acc["1-1300"]] == 20000 - 5000     # inventory
        assert b[acc["2-1310"]] == -1000            # GST collected
        assert trial_balance_ok(db)
        # partial then full payment
        L.record_payment(db, "in", cust, acc["1-1110"], "2026-08-10", [(inv, 5000)])
        assert db.execute("SELECT status FROM documents WHERE id=?", (inv,)).fetchone()["status"] == "open"
        with pytest.raises(L.PostingError):
            L.record_payment(db, "in", cust, acc["1-1110"], "2026-08-11", [(inv, 7000)])  # overpay
        pid = L.record_payment(db, "in", cust, acc["1-1110"], "2026-08-11", [(inv, 6000)])
        assert db.execute("SELECT status FROM documents WHERE id=?", (inv,)).fetchone()["status"] == "paid"
        assert L.balances(db)[acc["1-1200"]] == 0
        # cannot void a paid invoice until payment voided
        with pytest.raises(L.PostingError):
            L.void_document(db, inv)
        L.void_payment(db, pid)
        L.void_payment(db, db.execute("SELECT id FROM payments WHERE id<>? AND voided=0", (pid,)).fetchone()["id"])
        L.void_document(db, inv)
        b = L.balances(db)
        assert b.get(acc["5-1000"], 0) == 0 and b[acc["1-1300"]] == 20000
        assert db.execute("SELECT qty_on_hand FROM items WHERE id=?", (item,)).fetchone()["qty_on_hand"] == 20
        assert trial_balance_ok(db)


def test_tax_inclusive_and_spend_money_and_bas(app):
    with app.app_context():
        db = get_db()
        acc, tc = ids(db)
        cust = db.execute("INSERT INTO contacts (kind, name) VALUES ('customer','C')").lastrowid
        L.save_document(db, "sale", dict(contact_id=cust, date="2026-08-05", tax_inclusive=True),
                        [dict(description="Service", qty=1, unit_price=11000, account_id=acc["4-2000"],
                              tax_code_id=tc["GST"])], "open")
        L.bank_transaction(db, "spend", acc["1-1110"], "2026-08-06",
                           [dict(account_id=acc["6-1600"], amount=2200, tax_code_id=tc["GST"]),
                            dict(account_id=acc["6-1100"], amount=500, tax_code_id=tc["FRE"])], payee="x")
        L.bank_transaction(db, "spend", acc["1-1110"], "2026-08-07",
                           [dict(account_id=acc["1-2100"], amount=3300, tax_code_id=tc["CAP"])], payee="pc")
        f = gst_figures(db, "2026-07-01", "2026-09-30")
        assert f["G1"] == 11000 and f["A1"] == 1000
        assert f["B1"] == 200 + 300
        assert f["G10"] == 3300
        assert f["G11"] == 2200 + 500
        assert trial_balance_ok(db)


def test_payroll_and_reversal(app):
    from riyeser.payroll_calc import compute_pay
    emp = dict(pay_basis="salary", annual_salary=to_cents(78000), std_hours=38, hourly_rate=0,
               tax_free_threshold=1, super_rate=12.0)
    p = compute_pay(emp, "fortnightly")
    assert p["gross"] == 300000
    assert p["super"] == 36000
    assert p["net"] == p["gross"] - p["tax"] and p["tax"] % 100 == 0
    # 2024-25 rates: 78k -> 4288 + 0.3*33000 = 14188 + medicare 1560 = 15748 /26 = 605.69 -> $606
    assert p["tax"] == 60600


def test_balance_sheet_balances_after_demo(tmp_path):
    from riyeser.demo import seed_demo
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "d.db")})
    with app.app_context():
        init_db("Demo")
        seed_demo(get_db())
        assert trial_balance_ok(get_db())
    c = app.test_client()
    c.post("/login", data={"username": "admin", "password": "admin"})
    html = c.get("/reports/balance_sheet").get_data(as_text=True)
    assert "OUT OF BALANCE" not in html
    html = c.get("/reports/trial_balance").get_data(as_text=True)
    assert "OUT OF BALANCE" not in html


def test_web_flow_invoice_and_receive_payment(client, app):
    with app.app_context():
        db = get_db()
        acc, tc = ids(db)
    r = client.post("/cards/customer/new", data={"name": "Web Cust", "terms_days": "14", "active": "1"})
    assert r.status_code == 302
    cid = int(re.search(r"/cards/view/(\d+)", r.location).group(1))
    r = client.post("/sale/new", data={
        "contact_id": cid, "date": "2026-09-01", "status": "open",
        "line_item": ["", ""], "line_description": ["Consulting", ""], "line_qty": ["2", ""],
        "line_price": ["150", ""], "line_discount": ["", ""], "line_account": [acc["4-2000"], ""],
        "line_tax": [tc["GST"], ""], "line_job": ["", ""]})
    assert r.status_code == 302 and "/document/" in r.location
    doc_id = int(r.location.rsplit("/", 1)[1])
    page = client.get(f"/document/{doc_id}").get_data(as_text=True)
    assert "$330.00" in page
    r = client.post("/sale/pay", data={"contact_id": cid, "bank_account_id": acc["1-1110"], "date": "2026-09-05",
                                       f"alloc_{doc_id}": "330.00"})
    assert r.status_code == 302
    with app.app_context():
        assert get_db().execute("SELECT status FROM documents WHERE id=?", (doc_id,)).fetchone()["status"] == "paid"


def test_viewer_is_read_only(client, app):
    client.post("/users/save", data={"username": "v", "password": "pw-staff1", "role": "viewer"})
    c2 = app.test_client()
    c2.post("/login", data={"username": "v", "password": "pw-staff1"})
    assert c2.get("/").status_code == 200
    c2.post("/cards/customer/new", data={"name": "Nope", "active": "1"})
    with app.app_context():
        assert get_db().execute("SELECT COUNT(*) n FROM contacts WHERE name='Nope'").fetchone()["n"] == 0


def test_reconcile(client, app):
    with app.app_context():
        db = get_db()
        acc, _ = ids(db)
        L.general_journal(db, "2026-08-01", "cap", [dict(account_id=acc["1-1110"], debit=10000),
                                                    dict(account_id=acc["3-1000"], credit=10000)])
        db.commit()
        line = db.execute("SELECT id FROM journal_lines WHERE account_id=?", (acc["1-1110"],)).fetchone()["id"]
    r = client.post("/banking/reconcile", data={"account_id": acc["1-1110"], "statement_date": "2026-08-31",
                                                "statement_balance": "99.00", "line": [line]})
    with app.app_context():
        assert get_db().execute("SELECT COUNT(*) n FROM reconciliations").fetchone()["n"] == 0
    client.post("/banking/reconcile", data={"account_id": acc["1-1110"], "statement_date": "2026-08-31",
                                            "statement_balance": "100.00", "line": [line]})
    with app.app_context():
        assert get_db().execute("SELECT reconciliation_id FROM journal_lines WHERE id=?",
                                (line,)).fetchone()["reconciliation_id"]


def test_forgot_password_never_resets_without_proof(tmp_path):
    for local in (False, True):
        app = create_app({"TESTING": True, "DATABASE": str(tmp_path / f"f{local}.db"), "LOCAL_RESET": local})
        with app.app_context():
            init_db("Co", "oldpw-123")
        c = app.test_client()
        page = c.get("/forgot").get_data(as_text=True)
        assert "<select" not in page and 'name="username"' not in page
        # the old form (pick a user, type a password) does nothing any more
        c.post("/forgot", data={"username": "admin", "password": "newpw-123", "confirm": "newpw-123"})
        assert c.post("/login", data={"username": "admin", "password": "newpw-123"}).status_code == 200
        assert c.post("/login", data={"username": "admin", "password": "oldpw-123"}).status_code == 302


def test_cli_reset_password_is_gone(tmp_path):
    from riyeser.cli import main
    db = str(tmp_path / "c.db")
    main(["--db", db, "init", "--password", "orig-pass1"])
    with pytest.raises(SystemExit) as e:
        main(["--db", db, "reset-password", "admin", "--password", "fresh-pass"])
    assert "Forgot password?" in str(e.value)
    app = create_app({"TESTING": True, "DATABASE": db})
    assert app.test_client().post("/login", data={"username": "admin", "password": "fresh-pass"}).status_code == 200


def test_basic_edition_menus_and_guard(tmp_path):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "b.db")})
    with app.app_context():
        init_db("Shop", "pw-staff1", "basic")
    c = app.test_client()
    c.post("/login", data={"username": "admin", "password": "pw-staff1"})
    home = c.get("/").get_data(as_text=True)
    assert "Accounting Basics" in home and "Stock items" in home and "Run payroll" not in home
    # enterprise-only screens redirect to the dashboard
    for url in ("/payroll/", "/journal/new", "/banking/reconcile", "/setup/budgets"):
        r = c.get(url)
        assert r.status_code == 302 and r.location.endswith("/"), url
    assert c.get("/reports/inventory_valuation").status_code == 200
    assert c.get("/reports/trial_balance").status_code == 404
    reports = c.get("/reports/").get_data(as_text=True)
    assert "Inventory Valuation" in reports and "Payroll Activity" not in reports
    # invoicing still works in Basic
    assert c.get("/sale/new").status_code == 200
    # upgrade keeps data and unlocks everything
    with app.app_context():
        db = get_db()
        f = {k: v for k, v in dict(db.execute("SELECT * FROM company").fetchone()).items() if v is not None}
    f.update(edition="enterprise", gst_registered="1")
    c.post("/setup/company", data=f)
    assert c.get("/payroll/").status_code == 200


def test_migrates_old_company_file(tmp_path):
    import sqlite3
    path = tmp_path / "old.db"
    app = create_app({"TESTING": True, "DATABASE": str(path)})
    with app.app_context():
        init_db("Old Co", "pw-staff1")
    con = sqlite3.connect(path)  # simulate a file made before editions and POS existed
    con.executescript("ALTER TABLE company DROP COLUMN edition; DROP TABLE pos_sales;"
                      " DELETE FROM linked_accounts WHERE key LIKE 'pos_%';")
    con.commit(); con.close()
    app2 = create_app({"TESTING": True, "DATABASE": str(path)})
    c = app2.test_client()
    c.post("/login", data={"username": "admin", "password": "pw-staff1"})
    assert c.get("/").status_code == 200
    con = sqlite3.connect(path)
    assert con.execute("SELECT edition FROM company").fetchone()[0] == "enterprise"
    assert con.execute("SELECT COUNT(*) FROM linked_accounts WHERE key LIKE 'pos_%'").fetchone()[0] == 2


def _pos_setup(app):
    with app.app_context():
        db = get_db()
        acc, tc = ids(db)
        item = db.execute("INSERT INTO items (sku, name, is_inventoried, income_account_id, expense_account_id,"
                          " asset_account_id, sell_price, sale_tax_code_id) VALUES ('CUP','Coffee cup',1,?,?,?,1000,?)",
                          (acc["4-1000"], acc["5-1000"], acc["1-1300"], tc["GST"])).lastrowid
        L.stock_adjust(db, item, "2026-01-01", 10, 400, "Opening")
        db.commit()
        return item, acc


def test_pos_cash_sale_receipt_and_void(client, app):
    item, acc = _pos_setup(app)
    assert "Coffee cup" in client.get("/pos/").get_data(as_text=True)
    # $10 ex GST -> $11 inc GST; 2 cups = $22, pay $50 cash
    r = client.post("/pos/sale", json={"method": "cash", "tendered": "50", "lines": [{"item_id": item, "qty": 2}]})
    d = r.get_json()
    assert d["ok"] and d["total"] == 2200 and d["change"] == 2800
    assert "TAX INVOICE" in client.get(d["receipt_url"]).get_data(as_text=True)
    with app.app_context():
        db = get_db()
        b = L.balances(db)
        assert b[linked(db, "pos_cash")] == 2200          # takings in the cash drawer
        assert b[acc["4-1000"]] == -2000 and b[acc["2-1310"]] == -200
        assert b[acc["5-1000"]] == 800                     # COGS 2 x $4
        assert db.execute("SELECT qty_on_hand FROM items WHERE id=?", (item,)).fetchone()[0] == 8
        assert db.execute("SELECT status FROM documents").fetchone()[0] == "paid"
        assert trial_balance_ok(db)
    summary = client.get("/pos/sales").get_data(as_text=True)
    assert "$22.00" in summary
    client.post(f"/pos/sale/{d['sale_id']}/void", data={"reason": "Wrong item"})
    with app.app_context():
        db = get_db()
        assert db.execute("SELECT qty_on_hand FROM items WHERE id=?", (item,)).fetchone()[0] == 10
        assert L.balances(db).get(linked(db, "pos_cash"), 0) == 0
        assert trial_balance_ok(db)


def test_pos_rejects_bad_sales(client, app):
    item, _ = _pos_setup(app)
    r = client.post("/pos/sale", json={"method": "cash", "tendered": "5", "lines": [{"item_id": item, "qty": 1}]})
    assert r.status_code == 400 and "less than" in r.get_json()["error"]
    r = client.post("/pos/sale", json={"method": "card", "lines": []})
    assert r.status_code == 400
    r = client.post("/pos/sale", json={"method": "card", "lines": [{"item_id": item, "qty": 1, "discount_pct": 10}]})
    assert r.get_json()["total"] == 990
    with app.app_context():
        assert get_db().execute("SELECT COUNT(*) FROM pos_sales").fetchone()[0] == 1


def test_pdfs_download_and_riyeser_folder(client, app, tmp_path, monkeypatch):
    from pypdf import PdfReader
    import io
    monkeypatch.setenv("RIYESER_DOCS", str(tmp_path / "Riyeser"))
    with app.app_context():
        db = get_db()
        acc, tc = ids(db)
        cid = db.execute("INSERT INTO contacts (kind, name, address) VALUES ('customer','Café Ōra & Co','1 Main St')").lastrowid
        doc = L.save_document(db, "sale", dict(contact_id=cid, date="2026-09-01", notes="Thanks – see you soon"),
                              [dict(description="Consulting — day rate", qty=2, unit_price=15000,
                                    account_id=acc["4-2000"], tax_code_id=tc["GST"])], "open")
        db.execute("UPDATE company SET auto_pdf=1")
        db.commit()
    r = client.get(f"/document/{doc}?pdf=1")
    assert r.status_code == 200 and r.mimetype == "application/pdf"
    text = PdfReader(io.BytesIO(r.data)).pages[0].extract_text()
    assert "Tax Invoice" in text and "INV00001" in text and "$330.00" in text
    client.post(f"/document/{doc}/save-pdf")
    saved = list((tmp_path / "Riyeser" / "Accounting" / "Invoices" / "2026").glob("*.pdf"))
    assert len(saved) == 1 and "INV00001" in saved[0].name
    assert client.get(f"/cards/statement/{cid}?pdf=1").mimetype == "application/pdf"
    # auto-save when a new invoice is posted from the screen
    client.post("/sale/new", data={"contact_id": cid, "date": "2026-09-02", "status": "open",
                                   "line_item": [""], "line_description": ["Widget"], "line_qty": ["1"],
                                   "line_price": ["10"], "line_discount": [""], "line_account": [acc["4-2000"]],
                                   "line_tax": [tc["GST"]], "line_job": [""]})
    assert len(list((tmp_path / "Riyeser" / "Accounting" / "Invoices" / "2026").glob("*.pdf"))) == 2


def test_import_payroll_payrun(client, app, tmp_path, monkeypatch):
    import json as _json
    monkeypatch.setenv("RIYESER_DOCS", str(tmp_path / "Riyeser"))
    inbox = tmp_path / "Riyeser" / "Inbox" / "Payroll"
    inbox.mkdir(parents=True)
    run = {"format": "riyeser.payrun.v1", "source": "Riyeser Payroll", "payrun_id": "W46", "pay_date": "2026-11-14",
           "employees": [{"name": "Iliesa", "gross": 650, "tax_withheld": 48, "employer_contribution": 65,
                          "other_deductions": 52, "net": 550},
                         {"name": "Ben", "gross": 500, "tax_withheld": 20, "employer_contribution": 50}]}
    (inbox / "2026-11-14 W46.json").write_text(_json.dumps(run))
    (inbox / "broken.json").write_text("{nope")
    page = client.get("/links/payroll").get_data(as_text=True)
    assert "W46" in page and "not valid JSON" in page and "$1,150.00" in page
    with app.app_context():
        db = get_db()
        acc, _ = ids(db)
    client.post("/links/payroll", data={"bank_account_id": acc["1-1110"], "name": "2026-11-14 W46.json"})
    with app.app_context():
        db = get_db()
        b = L.balances(db)
        assert b[linked(db, "wages")] == 115000
        assert b[linked(db, "super_expense")] == 11500
        assert b[acc["1-1110"]] == -(55000 + 48000)
        assert b[linked(db, "payg_payable")] == -(4800 + 2000)
        # the employee's own deductions go to their own payable (S30)
        ded = db.execute("SELECT id FROM accounts WHERE code='2-1430'").fetchone()[0]
        assert b[ded] == -5200
        assert trial_balance_ok(db)
    assert (inbox / "Imported" / "2026-11-14 W46.json").exists()
    # the same pay run cannot be imported twice
    (inbox / "again.json").write_text(_json.dumps(run))
    client.post("/links/payroll", data={"bank_account_id": acc["1-1110"], "name": "again.json"})
    with app.app_context():
        assert get_db().execute("SELECT COUNT(*) FROM imported_payruns").fetchone()[0] == 1


def test_pos_restaurant_tables_kitchen_and_pay(client, app):
    item, acc = _pos_setup(app)
    client.post("/pos/setup", data={"mode": "restaurant", "mode_changed": "1", "mode_reason": "Synthetic test"})
    page = client.get("/pos/").get_data(as_text=True)
    assert "Send to kitchen" in page and "Dine-in" in page
    # dine-in needs a table
    r = client.post("/pos/order", json={"order_type": "dine_in", "lines": [{"item_id": item, "qty": 1}]})
    assert r.status_code == 400
    r = client.post("/pos/order", json={"order_type": "dine_in", "table_no": "7", "kitchen": True,
                                        "lines": [{"item_id": item, "qty": 2, "note": "no sugar"}]}).get_json()
    assert r["ok"]
    docket = client.get(r["docket_url"]).get_data(as_text=True)
    assert "TABLE 7" in docket and "no sugar" in docket
    open_orders = client.get("/pos/orders").get_json()
    assert len(open_orders) == 1 and open_orders[0]["total"] == 2200
    # add to the table's order, then pay the bill
    client.post("/pos/order", json={"id": r["id"], "order_type": "dine_in", "table_no": "7",
                                    "lines": [{"item_id": item, "qty": 3, "note": "no sugar"}]})
    d = client.post("/pos/sale", json={"order_id": r["id"], "order_type": "dine_in", "table_no": "7", "method": "card",
                                       "lines": [{"item_id": item, "qty": 3, "note": "no sugar"}]}).get_json()
    assert d["ok"] and d["total"] == 3300
    assert client.get("/pos/orders").get_json() == []
    with app.app_context():
        db = get_db()
        doc = db.execute("SELECT * FROM documents ORDER BY id DESC").fetchone()
        assert doc["reference"] == "POS Table 7"
        assert "no sugar" in db.execute("SELECT description FROM document_lines WHERE document_id=?",
                                        (doc["id"],)).fetchone()[0]


def test_pos_retail_park_and_cancel(client, app):
    item, _ = _pos_setup(app)
    page = client.get("/pos/").get_data(as_text=True)
    assert "Hold" in page and "Held sales" in page and "Coffee cup" in page
    r = client.post("/pos/order", json={"order_type": "retail", "lines": [{"item_id": item, "qty": 1}]}).get_json()
    assert len(client.get("/pos/orders").get_json()) == 1
    client.post(f"/pos/order/{r['id']}/cancel")
    assert client.get("/pos/orders").get_json() == []


def test_help_diagnostics_and_error_logging(client, app):
    assert "Riyeser POS" in client.get("/help/").get_data(as_text=True)
    dash = client.get("/").get_data(as_text=True)
    assert "/help/#start" in dash
    assert "/help/#pos" in client.get("/pos/sales").get_data(as_text=True)
    r = client.get("/help/diagnostics?download=1")
    d = r.get_json()
    assert d["checks"]["books_balance"] is True and d["edition"] == "enterprise" and d["version"]


def test_unexpected_error_is_logged_for_support(tmp_path):
    app = create_app({"DATABASE": str(tmp_path / "e.db")})
    with app.app_context():
        init_db("Co")

    @app.route("/boom")
    def boom():
        raise RuntimeError("kaboom")
    c = app.test_client()
    c.post("/login", data={"username": "admin", "password": "admin"})
    r = c.get("/boom")
    assert r.status_code == 500 and "something went wrong" in r.get_data(as_text=True)
    errs = c.get("/help/diagnostics?download=1").get_json()["recent_errors"]
    assert errs and "kaboom" in errs[0]["details"]


def test_licence_status_from_central_file(tmp_path):
    import json
    from datetime import datetime, timedelta, timezone
    from riyeser.licence import status
    f = tmp_path / "licence.json"
    now = datetime(2026, 5, 1, tzinfo=timezone.utc)
    assert status(now, str(f))["mode"] == "unknown"  # no Riyeser Central yet: show nothing
    f.write_text(json.dumps({"trialStart": (now - timedelta(days=80)).isoformat()}))
    assert status(now, str(f)) == {"mode": "trial", "days_left": 10, "buy_url": "https://riyeser.com/pricing.html"}
    f.write_text(json.dumps({"trialStart": (now - timedelta(days=95)).isoformat()}))
    assert status(now, str(f))["mode"] == "expired"
    f.write_text(json.dumps({"trialStart": (now - timedelta(days=95)).isoformat(), "key": "K",
                             "licence": {"status": "active", "plan": "Riyeser · 5 users", "checkedAt": (now - timedelta(days=3)).isoformat()}}))
    assert status(now, str(f)) == {"mode": "licensed", "plan": "Riyeser · 5 users", "extra_companies": 0}


def test_desktop_start_page_for_central_quick_access():
    from riyeser.desktop import start_path
    assert start_path("pos") == "/pos/"
    assert start_path("Invoice") == "/sale/new"
    assert start_path(None) == "" and start_path("../etc") == ""


def test_pos_setup_retail_never_shows_restaurant_features(client, app):
    _pos_setup(app)
    page = client.get("/pos/").get_data(as_text=True)
    restaurant_bits = ('id="kitchen"', 'id="otype"', 'id="tableBtn"', 'data-open="tables"')
    assert not any(b in page for b in restaurant_bits) and 'id="hold"' in page
    # a retail setup can't switch on restaurant-only features, even if the form asks for them
    client.post("/pos/setup", data={"mode": "retail", "feature": ["scan", "tables", "kitchen"]})
    with app.app_context():
        from riyeser.views.pos import pos_config
        assert pos_config(get_db()) == ("retail", {"scan"})
    page = client.get("/pos/").get_data(as_text=True)
    assert not any(b in page for b in restaurant_bits) and 'id="hold"' not in page  # Hold was switched off
    # switching type starts from that type's sensible defaults
    client.post("/pos/setup", data={"mode": "restaurant", "mode_changed": "1", "mode_reason": "Synthetic test"})
    with app.app_context():
        mode, on = __import__("riyeser.views.pos", fromlist=["pos_config"]).pos_config(get_db())
        assert mode == "restaurant" and {"tables", "kitchen", "takeaway"} <= on
    page = client.get("/pos/").get_data(as_text=True)
    assert all(b in page for b in restaurant_bits)


def test_pos_setup_needs_full_setup_access(app):
    _pos_setup(app)
    a = app.test_client()
    a.post("/login", data={"username": "admin", "password": "admin"})
    a.post("/users/save", data={"username": "sam", "password": "pw-staff1", "preset": "sales"})
    a.post("/users/save", data={"username": "bob", "password": "pw-staff1", "preset": "bookkeeper"})
    s = app.test_client()
    s.post("/login", data={"username": "sam", "password": "pw-staff1"})
    assert s.get("/pos/").status_code == 200
    assert s.get("/pos/setup").status_code in (302, 403)  # sales staff can't even open it
    s.post("/pos/setup", data={"mode": "restaurant", "mode_changed": "1", "mode_reason": "Synthetic test"})
    b = app.test_client()
    b.post("/login", data={"username": "bob", "password": "pw-staff1"})
    assert b.get("/pos/setup").status_code == 200  # a bookkeeper can look...
    b.post("/pos/setup", data={"mode": "restaurant", "mode_changed": "1", "mode_reason": "Synthetic test"})  # ...but not change it
    with app.app_context():
        assert get_db().execute("SELECT pos_mode FROM company").fetchone()[0] == "retail"


def test_pos_tills_photos_favourites_and_today(client, app):
    import base64
    item, acc = _pos_setup(app)
    with app.app_context():
        gst = ids(get_db())[1]["GST"]
    full = {"sku": "CUP", "name": "Coffee cup", "is_sold": "1", "active": "1", "is_inventoried": "1", "sell_price": "10",
            "income_account_id": acc["4-1000"], "expense_account_id": acc["5-1000"], "asset_account_id": acc["1-1300"],
            "sale_tax_code_id": gst}
    client.post("/pos/setup", data={"mode": "retail", "feature": ["scan"], "till_name_1": "Front till",
                                    "new_till": "Gift shelf", "new_till_loc": "Back wall"})
    with app.app_context():
        tills = get_db().execute("SELECT id, name FROM pos_tills WHERE active=1 ORDER BY id").fetchall()
        assert [t["name"] for t in tills] == ["Front till", "Gift shelf"]
        till2 = tills[1]["id"]
    # photo + favourite from the product form (the browser sends a shrunk JPEG as a data URL)
    jpeg = b"\xff\xd8\xff\xe0" + b"0" * 200
    url = "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()
    client.post(f"/inventory/{item}/edit", data={**full, "pos_favourite": "1", "photo_data": url})
    r = client.get(f"/pos/photo/{item}")
    assert r.status_code == 200 and r.data == jpeg and r.mimetype == "image/jpeg"
    page = client.get("/pos/").get_data(as_text=True)
    assert '"fav": true' in page and '"photo": true' in page and "Gift shelf" in page
    bad = client.post(f"/inventory/{item}/edit", data={**full, "photo_data": "data:text/html;base64,PGI+"},
                      follow_redirects=True)
    assert "JPG, PNG or WebP" in bad.get_data(as_text=True)
    # a sale remembers its till and shows on the Today screen
    d = client.post("/pos/sale", json={"method": "card", "till_id": till2, "lines": [{"item_id": item, "qty": 2}]}).get_json()
    assert d["ok"]
    with app.app_context():
        assert get_db().execute("SELECT till_id FROM pos_sales WHERE id=?", (d["sale_id"],)).fetchone()[0] == till2
    today = client.get("/pos/sales").get_data(as_text=True)
    assert "Best sellers" in today and "Coffee cup" in today and "Gift shelf" in today and "$22.00" in today
    client.post(f"/inventory/{item}/edit", data={**full, "photo_remove": "1"})
    assert client.get(f"/pos/photo/{item}").status_code == 404


# ---------------------------------------------------------------- POS phases 3 & 4: approvals, refunds, till close
def _staff(app, name="sam", preset="sales"):
    a = app.test_client()
    a.post("/login", data={"username": "admin", "password": "admin"})
    a.post("/users/save", data={"username": name, "password": "pw-staff1", "preset": preset})
    s = app.test_client()
    s.post("/login", data={"username": name, "password": "pw-staff1"})
    return s


def _set_pin(client, pin="2468", uid=1):
    return client.post("/pos/approvals", data={"what": "pin", "user_id": uid, "pin": pin}, follow_redirects=True)


def test_pos_staff_void_needs_manager_pin(client, app):
    item, _ = _pos_setup(app)
    assert "PIN saved" in _set_pin(client).get_data(as_text=True)
    sid = client.post("/pos/sale", json={"method": "card", "lines": [{"item_id": item, "qty": 1}]}).get_json()["sale_id"]
    sam = _staff(app)
    # no approval: refused, nothing changes
    sam.post(f"/pos/sale/{sid}/void")
    with app.app_context():
        assert get_db().execute("SELECT voided FROM pos_sales WHERE id=?", (sid,)).fetchone()[0] == 0
    # wrong PIN counts down; the right PIN gives a one-time approval
    r = sam.post("/pos/approve", json={"action": "void", "ref": sid, "reason": "Wrong item", "pin": "1111"})
    assert r.status_code == 400 and "Wrong PIN" in r.get_json()["error"] and "2 tries left" in r.get_json()["error"]
    assert sam.post("/pos/approve", json={"action": "void", "ref": sid, "pin": "2468"}).status_code == 400  # needs a reason
    a = sam.post("/pos/approve", json={"action": "void", "ref": sid, "reason": "Wrong item", "pin": "2468"}).get_json()
    assert a["ok"] and a["method"] == "PIN" and a["approver"] == "Administrator"
    # an approval for another sale doesn't work
    sid2 = client.post("/pos/sale", json={"method": "card", "lines": [{"item_id": item, "qty": 1}]}).get_json()["sale_id"]
    sam.post(f"/pos/sale/{sid2}/void", data={"approval_id": a["approval_id"]})
    sam.post(f"/pos/sale/{sid}/void", data={"approval_id": a["approval_id"]})
    sam.post(f"/pos/sale/{sid}/void", data={"approval_id": a["approval_id"]})  # can't be used twice
    with app.app_context():
        db = get_db()
        assert db.execute("SELECT voided FROM pos_sales WHERE id=?", (sid,)).fetchone()[0] == 1
        assert db.execute("SELECT voided FROM pos_sales WHERE id=?", (sid2,)).fetchone()[0] == 0
        row = db.execute("SELECT * FROM pos_approvals WHERE id=?", (a["approval_id"],)).fetchone()
        assert row["used_at"] and row["reason"] == "Wrong item"
        assert trial_balance_ok(db)
    log = client.get("/pos/approvals").get_data(as_text=True)
    assert "Wrong item" in log and "Override log" in log
    # too many wrong tries locks approvals for a while
    for _ in range(2):
        sam.post("/pos/approve", json={"action": "void", "ref": sid2, "reason": "Other: synthetic test", "pin": "0000"})
    r = sam.post("/pos/approve", json={"action": "void", "ref": sid2, "reason": "Other: synthetic test", "pin": "2468"})
    assert r.status_code == 400 and "Too many wrong tries" in r.get_json()["error"]
    # staff can't open the approvals settings
    assert sam.get("/pos/approvals").status_code in (302, 403)


def test_pos_manager_card_and_pin_rules(client, app):
    item, _ = _pos_setup(app)
    _set_pin(client, "13579")
    r = client.post("/pos/approvals", data={"what": "card", "user_id": 1, "card": "MGR-0042"}, follow_redirects=True)
    assert "Manager card registered" in r.get_data(as_text=True)
    sam = _staff(app)
    sid = client.post("/pos/sale", json={"method": "cash", "tendered": "11", "lines": [{"item_id": item, "qty": 1}]}).get_json()["sale_id"]
    ok = sam.post("/pos/approve", json={"action": "void", "ref": sid, "reason": "Other: synthetic test", "card": "MGR-0042"}).get_json()
    assert ok["ok"] and ok["method"] == "card"
    assert sam.post("/pos/approve", json={"action": "void", "ref": sid, "reason": "Other: synthetic test", "card": "NOPE"}).status_code == 400
    # Card + PIN: the card alone is no longer enough
    client.post("/pos/approvals", data={"what": "rules", "method": "both", "discount": "1", "discount_limit": "10",
                                       "close": "1", "close_limit": "2"})
    r = sam.post("/pos/approve", json={"action": "void", "ref": sid, "reason": "Other: synthetic test", "card": "MGR-0042"})
    assert r.status_code == 400 and "PIN" in r.get_json()["error"]
    both = sam.post("/pos/approve", json={"action": "void", "ref": sid, "reason": "Other: synthetic test", "card": "MGR-0042",
                                         "pin": "13579"}).get_json()
    assert both["ok"] and both["method"] == "card + PIN"
    # a lost card is disabled at once
    client.post("/pos/approvals", data={"what": "card_off", "user_id": 1})
    client.post("/pos/approvals", data={"what": "rules", "method": "either", "discount": "1", "discount_limit": "10",
                                       "close": "1", "close_limit": "2"})
    assert sam.post("/pos/approve", json={"action": "void", "ref": sid, "reason": "Other: synthetic test", "card": "MGR-0042"}).status_code == 400
    # PINs must be 4-6 numbers and different from other managers'
    assert "4 to 6 numbers" in _set_pin(client, "12").get_data(as_text=True)


def test_pos_refund_reverses_income_gst_and_stock(client, app):
    item, acc = _pos_setup(app)
    d = client.post("/pos/sale", json={"method": "cash", "tendered": "22", "lines": [{"item_id": item, "qty": 2}]}).get_json()
    sid = d["sale_id"]
    lines = client.get(f"/pos/sale/{sid}/lines").get_json()["lines"]
    assert lines[0]["left"] == 2 and lines[0]["each"] == 1100
    lid = lines[0]["id"]
    r = client.post(f"/pos/sale/{sid}/refund", json={"reason": "Faulty item", "lines": {lid: 1}, "method": "cash", "reason": "Faulty item"}).get_json()
    assert r["ok"] and r["amount"] == 1100
    assert client.post(f"/pos/sale/{sid}/refund", json={"reason": "Faulty item", "lines": {lid: 5}, "method": "cash"}).status_code == 400
    # a part-refunded sale can't then be voided
    client.post(f"/pos/sale/{sid}/void", data={"reason": "x"})
    with app.app_context():
        db = get_db()
        assert db.execute("SELECT voided FROM pos_sales WHERE id=?", (sid,)).fetchone()[0] == 0
        assert db.execute("SELECT qty_on_hand FROM items WHERE id=?", (item,)).fetchone()[0] == 9  # 10 - 2 + 1
        today = date.today().isoformat()
        f = gst_figures(db, today, today)
        assert f["A1"] == 100 and f["G1"] == 1100  # one $11 cup left sold: $1 GST
        b = L.balances(db)
        assert b[linked(db, "pos_cash")] == 1100
        assert trial_balance_ok(db)
    today_page = client.get("/pos/sales").get_data(as_text=True)
    assert "Refunds" in today_page and "Faulty item" in today_page and "$11.00" in today_page
    # staff need a manager for a refund
    sam = _staff(app)
    assert sam.post(f"/pos/sale/{sid}/refund", json={"reason": "Faulty item", "lines": {lid: 1}, "method": "cash"}).status_code == 400


def test_pos_discount_over_limit_needs_manager(client, app):
    item, _ = _pos_setup(app)
    _set_pin(client, "2468")
    sam = _staff(app)
    sale = {"method": "card", "till_id": 1, "lines": [{"item_id": item, "qty": 1, "discount_pct": 15}]}
    need = sam.post("/pos/sale", json=sale)
    assert need.status_code == 400
    need = need.get_json()["approval"]
    # 2.13.0: an approval is for one exact cart; one made the old way (no cart) never pays for it
    small = sam.post("/pos/approve", json={"action": "discount", "amount": 12, "reason": "Damaged item", "pin": "2468"}).get_json()
    assert sam.post("/pos/sale", json={**sale, "approval_id": small["approval_id"]}).status_code == 400
    a = sam.post("/pos/approve", json={"action": "discount", "ref": need["ref"], "amount": need["amount"],
                                       "reason": "Damaged item", "pin": "2468", "till_id": 1, "cart": sale}).get_json()
    assert sam.post("/pos/sale", json={**sale, "approval_id": a["approval_id"]}).get_json()["ok"]
    # up to the limit needs nobody; the owner approves their own
    assert sam.post("/pos/sale", json={"method": "card", "lines": [{"item_id": item, "qty": 1, "discount_pct": 10}]}).get_json()["ok"]
    assert client.post("/pos/sale", json=sale).get_json()["ok"]


def test_pos_open_and_close_till(client, app):
    item, acc = _pos_setup(app)
    page = client.get("/pos/").get_data(as_text=True)
    assert 'id="pOpen"' in page
    assert client.post("/pos/shift/open", json={"till_id": 1, "float": "200"}).get_json()["ok"]
    client.post("/pos/sale", json={"method": "cash", "tendered": "50", "till_id": 1, "lines": [{"item_id": item, "qty": 2}]})
    client.post("/pos/sale", json={"method": "card", "till_id": 1, "lines": [{"item_id": item, "qty": 1}]})
    close = client.get("/pos/close?till=1").get_data(as_text=True)
    assert "Should be in the drawer" in close and "$222.00" in close
    assert "X-READ" in client.get("/pos/shift/1").get_data(as_text=True)
    # counted exactly right: $200 float + $22 cash; the $22 goes to the bank
    r = client.post("/pos/close", data={"till": 1, "n10000": 2, "n2000": 1, "n200": 1, "bank_it": "1",
                                        "bank_id": acc["1-1110"], "card_settlement": "11.00"}, follow_redirects=True)
    z = r.get_data(as_text=True)
    assert "Z-REPORT" in z and "$22.00" in z
    with app.app_context():
        db = get_db()
        sh = db.execute("SELECT * FROM pos_shifts WHERE id=1").fetchone()
        assert sh["status"] == "closed" and sh["variance"] == 0 and sh["deposit"] == 2200
        b = L.balances(db)
        assert b.get(linked(db, "pos_cash"), 0) == 0  # undeposited cash all banked
        assert trial_balance_ok(db)
    # next shift: $5 short. Staff need a reason and a manager.
    client.post("/pos/shift/open", json={"till_id": 1, "float": "200"})
    client.post("/pos/sale", json={"method": "cash", "tendered": "11", "till_id": 1, "lines": [{"item_id": item, "qty": 1}]})
    _set_pin(client, "2468")
    sam = _staff(app)
    form = {"till": 1, "n10000": 2, "n500": 1, "n100": 1}  # $206, expected $211
    sam.post("/pos/close", data=form)  # no reason
    sam.post("/pos/close", data={**form, "reason": "Gave wrong change"})  # no manager
    with app.app_context():
        assert get_db().execute("SELECT status FROM pos_shifts WHERE id=2").fetchone()[0] == "open"
    a = sam.post("/pos/approve", json={"action": "close", "ref": 2, "amount": -500, "reason": "Gave wrong change",
                                       "pin": "2468"}).get_json()
    sam.post("/pos/close", data={**form, "reason": "Gave wrong change", "approval_id": a["approval_id"]})
    with app.app_context():
        db = get_db()
        sh = db.execute("SELECT * FROM pos_shifts WHERE id=2").fetchone()
        assert sh["status"] == "closed" and sh["variance"] == -500 and sh["approval_id"] == a["approval_id"]
        assert L.balances(db)[linked(db, "cash_over_short")] == 500  # $5 expense
        assert trial_balance_ok(db)


def test_prices_are_in_us_dollars(client):
    # One price list (riyeser/db.py PRICE_USD), in US dollars a month per business; no old "+$20" add-on wording.
    from riyeser.db import PRICE_USD, PRICES, EDITIONS
    assert PRICE_USD["basic"] == 25 and PRICE_USD["plus"] == 39 and PRICE_USD["pos"] == 29 and PRICES["basic"] == "US$25"
    assert EDITIONS["enterprise"]["price"] == "US$39 a month"
    help_page = client.get("/help/").get_data(as_text=True)
    assert "US$25 a month per business" in help_page and "US$39 a month" in help_page and "+$20" not in help_page
    up = client.get("/editions").get_data(as_text=True)
    assert "US$25 a month per business" in up and "US$39 a month per business" in up and "+$20" not in up
