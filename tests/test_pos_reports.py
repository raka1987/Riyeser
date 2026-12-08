"""Riyeser POS 2.12.0 reports: any dates (quick picks for weeks, months, quarters and the financial year), the tax
summary for the BAS, by day / payment / till / cashier, every product and category, what an owner checks (voids,
refunds, discounts, No sale, drawers out), CSV downloads and email (the summary now, the Z-report at close).
Synthetic data only. Every test that moves money ends with the books check."""
import csv
import pytest
import io
import json
from datetime import date, timedelta

from riyeser.db import get_db
from riyeser.views import pos_reports as R
from riyeser.views.pos import day_summary
from tests.test_pos_pins import shop, books_ok, add_user, unlock  # noqa: F401  (the fixture)
from tests.test_pos_gaps import sell, second_item

TODAY = date.today()
YDAY = (TODAY - timedelta(days=1)).isoformat()
TEA = 332          # the fixture's Tea: 3.02 + 10% GST = 3.32


def run(s, sql, *a):
    with s["app"].app_context():
        db = get_db()
        out = db.execute(sql, a).fetchall()
        db.commit()
        return out


def fig(s, start, end):
    with s["app"].test_request_context():
        from flask import g
        with s["app"].app_context():
            db = get_db()
            g.company = db.execute("SELECT * FROM company WHERE id=1").fetchone()
            return R.figures(db, start, end)


def gst_free_item(s, name="Bread", price=450, category="Bakery"):
    iid = second_item(s, name, price, category)
    run(s, "UPDATE items SET sale_tax_code_id=(SELECT id FROM tax_codes WHERE code='FRE') WHERE id=?", iid)
    return iid


def move_to_yesterday(s, sale_id):
    run(s, "UPDATE documents SET date=? WHERE id=(SELECT document_id FROM pos_sales WHERE id=?)", YDAY, sale_id)
    run(s, "UPDATE pos_sales SET created_at=? || substr(created_at, 11) WHERE id=?", YDAY, sale_id)


def a_week_of_trade(s):
    """Yesterday: 2 teas (cash). Today: a tea + 2 bread (card), a tea at 50% off (cash), a voided tea, one tea of
    the first sale refunded today, a No sale, and the till closed 1.00 short."""
    c = s["admin"]
    c.post("/pos/hardware/save", data={"what": "drawer", "till_id": 1, "drawer_mode": "printer",
                                       "drawer_printer": "Receipt printer (test)", "no_sale": "1"})
    c.post("/pos/shift/open", json={"till_id": 1, "float": "100"})
    bread = gst_free_item(s)
    a = sell(c, [{"item_id": s["tea"], "qty": 2}]).get_json()
    move_to_yesterday(s, a["sale_id"])
    b = c.post("/pos/sale", json={"tenders": [{"method": "card", "amount": TEA + 900}], "till_id": 1,
                                  "lines": [{"item_id": s["tea"], "qty": 1}, {"item_id": bread, "qty": 2}]}).get_json()
    assert b["ok"], b
    d = sell(c, [{"item_id": s["tea"], "qty": 1, "discount_pct": 50}]).get_json()
    v = sell(c, [{"item_id": s["tea"], "qty": 1}]).get_json()
    assert c.post(f"/pos/sale/{v['sale_id']}/void", data={"reason": "Rang up twice"}).status_code in (200, 302)
    line = run(s, "SELECT l.id FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id"
                  " WHERE p.id=?", a["sale_id"])[0][0]
    r = c.post(f"/pos/sale/{a['sale_id']}/refund", json={"lines": {str(line): 1}, "method": "cash",
                                                          "reason": "Cold", "till_id": 1}).get_json()
    assert r["ok"], r
    assert c.post("/pos/drawer/open", json={"till_id": 1, "reason": "Give change"}).get_json()["ok"]
    return dict(a=a, b=b, d=d, v=v, bread=bread, refund=r)


# ------------------------------------------------------------ the figures
def test_totals_tax_products_and_exceptions_add_up_and_the_books_balance(shop):
    s = shop
    w = a_week_of_trade(s)
    f = fig(s, YDAY, TODAY.isoformat())
    t, x = f["totals"], f["tax"]
    half = w["d"]["total"]
    assert half == 166
    assert t["count"] == 3 and t["voids"] == 1 and t["void_total"] == TEA
    assert t["gross"] == 2 * TEA + (TEA + 900) + half
    assert t["refunds"] == 1 and t["refund_total"] == TEA and w["refund"]["amount"] == TEA
    assert t["net"] == t["gross"] - TEA
    # tax: bread is GST-free; the refund was a GST tea
    assert x["free_sales"] == 900 and x["free_refunds"] == 0 and x["free_net"] == 900
    assert x["taxed_sales"] == t["gross"] - 900 and x["taxed_refunds"] == TEA
    assert x["net"] == t["net_tax"] and x["total_net"] == t["net"]
    assert x["taxed_net"] + x["free_net"] == t["net"]
    assert t["net_ex"] == t["net"] - t["net_tax"]
    # tax agrees with what was posted on the sales and refunds
    posted = run(s, "SELECT COALESCE(SUM(d.tax_total),0) FROM pos_sales p JOIN documents d ON d.id=p.document_id"
                    " WHERE p.voided=0")[0][0] - run(s, "SELECT SUM(tax) FROM pos_refunds")[0][0]
    assert x["net"] == posted
    # products and categories
    p = {r["name"]: r for r in f["products"]}
    assert p["Tea"]["qty"] == 4 and p["Tea"]["refund_qty"] == 1 and p["Tea"]["net_qty"] == 3
    assert p["Bread"]["qty"] == 2 and p["Bread"]["net"] == 900 and p["Bread"]["category"] == "Bakery"
    assert sum(r["net"] for r in f["products"]) == t["net"]
    assert {c["name"] for c in f["categories"]} == {"Drinks", "Bakery"}
    assert sum(c["net"] for c in f["categories"]) == t["net"]
    assert p["Tea"]["discounts"] == t["discounts"] > 0
    # by day: yesterday's sale, and today's refund of it, each on its own day
    days = {d["date"]: d for d in f["by_day"]}
    assert days[YDAY]["count"] == 1 and days[YDAY]["refund_total"] == 0
    assert days[TODAY.isoformat()]["refund_total"] == TEA and days[TODAY.isoformat()]["voids"] == 1
    assert sum(d["net"] for d in f["by_day"]) == t["net"]
    # payment methods: the cash refund comes off cash
    m = {r["key"]: r for r in f["methods"]}
    assert m["card"]["net"] == TEA + 900 and m["cash"]["refunded"] == TEA
    assert m["cash"]["net"] + m["card"]["net"] == t["net"] == t["cash"] + t["card"]
    # what to check
    e = f["exceptions"]
    assert [v["reason"] for v in e["voids"]] == ["Rang up twice"]
    assert e["refunds"][0]["reason"] == "Cold" and len(e["discounts"]) == 1
    assert [(n["reason"], n["till"]) for n in e["no_sales"]] == [("Give change", "Till 1")]
    assert f["by_cashier"][0]["no_sales"] == 1 and f["by_till"][0]["voids"] == 1
    books_ok(s)


def test_one_day_matches_the_today_screen(shop):
    s = shop
    a_week_of_trade(s)
    day = TODAY.isoformat()
    f = fig(s, day, day)
    with s["app"].test_request_context():
        db = get_db()
        today = day_summary(db, day)
    assert f["totals"]["net"] == today["total"] and f["totals"]["net_tax"] == today["gst"]
    assert f["totals"]["count"] == today["count"]
    assert {m["key"]: m["net"] for m in f["methods"]} == today["by_method"]


def test_drawer_out_at_close_is_listed_and_the_z_report_links_back(shop):
    s = shop
    c = s["admin"]
    c.post("/pos/shift/open", json={"till_id": 1, "float": "0"})
    sell(c, [{"item_id": s["tea"], "qty": 1}], tendered=TEA)
    r = c.post("/pos/close", data={"till": 1, "n200": 1, "n100": 1, "n10": 3, "reason": "Miscounted change"},
               follow_redirects=True)
    assert r.status_code == 200
    f = fig(s, TODAY.isoformat(), TODAY.isoformat())
    dr = f["exceptions"]["drawers"]
    assert len(dr) == 1 and dr[0]["variance"] == -2 and dr[0]["reason"] == "Miscounted change"
    assert f["exceptions"]["out"] == 1 and f["exceptions"]["over_short"] == -2
    page = s["admin"].get("/pos/reports?p=today").get_data(as_text=True)
    assert f"/pos/shift/{dr[0]['shift_id']}" in page and "Short" in page
    books_ok(s)


# ------------------------------------------------------------ the dates
def test_quick_picks_follow_the_financial_year():
    jul = 7
    t = date(2026, 11, 30)   # a Monday
    assert R.preset_range("today", jul, t) == ("2026-11-30", "2026-11-30")
    assert R.preset_range("yesterday", jul, t) == ("2026-11-29", "2026-11-29")
    assert R.preset_range("this_week", jul, t) == ("2026-11-30", "2026-12-06")
    assert R.preset_range("last_week", jul, t) == ("2026-11-23", "2026-11-29")
    assert R.preset_range("this_month", jul, t) == ("2026-11-01", "2026-11-30")
    assert R.preset_range("last_month", jul, t) == ("2026-10-01", "2026-10-31")
    assert R.preset_range("this_quarter", jul, t) == ("2026-10-01", "2026-12-31")   # the BAS quarter
    assert R.preset_range("last_quarter", jul, t) == ("2026-07-01", "2026-09-30")
    assert R.preset_range("last_quarter", jul, date(2026, 2, 3)) == ("2025-10-01", "2025-12-31")
    assert R.preset_range("this_fy", jul, t) == ("2026-07-01", "2027-06-30")
    assert R.preset_range("last_fy", jul, t) == ("2025-07-01", "2026-06-30")
    assert R.preset_range("this_fy", 1, t) == ("2026-01-01", "2026-12-31")
    assert R.preset_range("nonsense", jul, t) == (None, None)


def test_dates_from_the_address_are_checked(shop):
    with shop["app"].app_context():
        db = get_db()
        t = date(2026, 11, 30)
        assert R.chosen_period(db, {}, t) == ("2026-11-01", "2026-11-30", "this_month")
        assert R.chosen_period(db, {"p": "last_quarter"}, t) == ("2026-07-01", "2026-09-30", "last_quarter")
        assert R.chosen_period(db, {"start": "2026-11-20", "end": "2026-11-02"}, t)[:2] == ("2026-11-02", "2026-11-20")
        assert R.chosen_period(db, {"p": "custom", "start": "2026-11-29", "end": "2026-11-29"}, t)[2] == "yesterday"
        assert R.chosen_period(db, {"start": "rubbish", "end": "2026-11-05"}, t)[:2] == ("2026-11-05", "2026-11-05")
        s, e, _ = R.chosen_period(db, {"start": "1900-01-01", "end": "2026-11-30"}, t)
        assert (date.fromisoformat(e) - date.fromisoformat(s)).days == R.MAX_DAYS


# ------------------------------------------------------------ the screen, who sees it, and the standalone app
def test_reports_are_in_the_back_office_for_administrators_only(shop):
    s = shop
    a_week_of_trade(s)
    page = s["admin"].get("/pos/reports?p=this_month").get_data(as_text=True)
    for words in ("Sales reports", "GST summary", "By day", "Products", "Categories", "By cashier", "To check",
                  "Rang up twice", "Bread", "Bakery", "(1A)", "(G1)"):
        assert words in page, words
    assert 'class="side"' in page                                  # the back office, not the till screen
    assert 'href="/pos/reports"' in s["admin"].get("/inventory/").get_data(as_text=True)   # in its menu
    assert "/pos/reports" not in s["admin"].get("/pos/").get_data(as_text=True)           # not on the till
    assert "/pos/reports" not in s["admin"].get("/pos/sales").get_data(as_text=True)
    # staff: a cashier, a supervisor and even a manager (everything but users) are kept out, and see no link
    add_user(s, "casey", "cashier", full="Casey Cashier")
    add_user(s, "sam", "supervisor", full="Sam Supervisor")
    add_user(s, "mo", "manager", full="Mo Manager")
    for name in ("casey", "sam", "mo"):
        k = s["app"].test_client()
        k.post("/login", data={"username": name, "password": "pw-synthetic1"})
        for url in ("/pos/reports", "/pos/reports/products.csv", "/pos/reports/report.pdf"):
            r = k.get(url)
            # kept out: cashiers and supervisors (on the till) go back to it, a manager stays in the back office (owner, 9 Dec 2026:
            # only Open POS goes to the till)
            assert r.status_code == 302 and r.headers["Location"].endswith("/today" if name == "mo" else "/pos/"), \
                (name, url, r.headers["Location"])
        assert k.post("/pos/reports/send", data={"to": "me@example.com"}).status_code == 302
        k.post("/pos/reports/email", data={"email_to": "me@example.com", "email_on_close": "1"})
        assert "/pos/reports" not in k.get("/inventory/", follow_redirects=True).get_data(as_text=True), name
        assert "/pos/reports" not in k.get("/pos/sales").get_data(as_text=True), name
    with s["app"].app_context():
        assert R.report_settings(get_db())["email_to"] == ""


def test_an_empty_shop_shows_the_screen_without_errors(shop):
    for p in [k for k, _ in R.PRESETS] + ["custom"]:
        r = shop["admin"].get(f"/pos/reports?p={p}")
        assert r.status_code == 200, p
    for kind in R.CSV_KINDS:
        assert shop["admin"].get(f"/pos/reports/{kind}.csv").status_code == 200, kind
    assert shop["admin"].get("/pos/reports/nothing.csv").status_code == 404


# ------------------------------------------------------------ CSV
def read_csv(r):
    assert r.status_code == 200 and r.mimetype == "text/csv"
    assert "attachment" in r.headers["Content-Disposition"]
    return list(csv.reader(io.StringIO(r.get_data(as_text=True).lstrip("﻿"))))


def test_csv_downloads_match_the_screen(shop):
    s = shop
    a_week_of_trade(s)
    q = f"start={YDAY}&end={TODAY.isoformat()}"
    f = fig(s, YDAY, TODAY.isoformat())
    prods = read_csv(s["admin"].get(f"/pos/reports/products.csv?{q}"))
    assert prods[0][:3] == ["SKU", "Product", "Category"]
    tea = next(r for r in prods if r[1] == "Tea")
    assert tea[3] == "4" and tea[5] == "1" and tea[7] == "3"
    total = sum(round(float(r[8]) * 100) for r in prods[1:])
    assert total == f["totals"]["net"]
    days = read_csv(s["admin"].get(f"/pos/reports/days.csv?{q}"))
    assert [r[0] for r in days[1:]] == [YDAY, TODAY.isoformat()]
    tax = read_csv(s["admin"].get(f"/pos/reports/tax.csv?{q}"))
    assert tax[-1][0] == "GST collected" and round(float(tax[-1][3]) * 100) == f["tax"]["net"]
    summ = dict(r for r in read_csv(s["admin"].get(f"/pos/reports/summary.csv?{q}"))[1:])
    assert round(float(summ["Net sales (inc GST)"]) * 100) == f["totals"]["net"]
    ex = read_csv(s["admin"].get(f"/pos/reports/exceptions.csv?{q}"))
    assert {r[0] for r in ex[1:]} >= {"Void", "Refund", "Discount", "No sale"}
    sales = read_csv(s["admin"].get(f"/pos/reports/sales.csv?{q}"))
    assert len(sales) == 1 + 4 and sum(1 for r in sales[1:] if r[-1] == "Yes") == 1
    for kind in ("methods", "tills", "cashiers", "categories"):
        assert len(read_csv(s["admin"].get(f"/pos/reports/{kind}.csv?{q}"))) > 1, kind


def test_csv_never_lets_a_spreadsheet_run_text_as_a_formula(shop):
    s = shop
    c = s["admin"]
    cid = run(s, "INSERT INTO contacts (kind, name) VALUES ('customer', '=HYPERLINK(\"http://x\")') RETURNING id")[0][0]
    sell(c, [{"item_id": s["tea"], "qty": 1}], customer_id=cid)
    run(s, "UPDATE documents SET contact_id=? WHERE id=(SELECT MAX(document_id) FROM pos_sales)", cid)
    rows = read_csv(c.get("/pos/reports/sales.csv?p=today"))
    assert rows[1][3] == "'=HYPERLINK(\"http://x\")"
    assert R._safe_cell("-12.34") == "-12.34" and R._safe_cell("@me") == "'@me" and R._safe_cell(5) == 5


# ------------------------------------------------------------ email
def email_on(s, monkeypatch):
    run(s, "UPDATE company SET smtp_host='smtp.example.com', smtp_from='shop@example.com' WHERE id=1")
    sent = []
    from riyeser import mailer

    def fake_send(db, limit=50, now=None):
        rows = db.execute("SELECT * FROM email_queue WHERE status='queued'").fetchall()
        sent.extend(rows)
        db.execute("UPDATE email_queue SET status='sent' WHERE status='queued'")
        db.commit()
        return len(rows), 0
    monkeypatch.setattr(mailer, "send_pending", fake_send)
    return sent


def test_email_this_report_with_the_pdf_attached(shop, monkeypatch):
    s = shop
    a_week_of_trade(s)
    page = s["admin"].get("/pos/reports").get_data(as_text=True)
    assert "Email isn’t set up yet" in page
    sent = email_on(s, monkeypatch)
    r = s["admin"].post("/pos/reports/send", data={"to": "owner@example.com", "p": "this_month"},
                        follow_redirects=True)
    assert "Emailed to owner@example.com" in r.get_data(as_text=True)
    m = sent[-1]
    assert m["subject"].startswith("POS sales report") and "Net sales inc GST" in m["body"]
    assert "Best sellers" in m["body"] and "Voids: 1" in m["body"]
    assert m["attachment_name"] == f"POS sales report {TODAY.replace(day=1)} to {R.preset_range('this_month', 7, TODAY)[1]}.pdf"
    assert "The full report is attached as a PDF." in m["body"]
    r = s["admin"].post("/pos/reports/send", data={"to": "", "p": "today"}, follow_redirects=True)
    assert "Type the email address" in r.get_data(as_text=True)


def test_z_report_is_emailed_when_a_till_closes_only_when_turned_on(shop, monkeypatch):
    s = shop
    c = s["admin"]
    # turned on without an address: refused
    r = c.post("/pos/reports/email", data={"email_on_close": "1"}, follow_redirects=True)
    assert "Type the email address the Z-report goes to" in r.get_data(as_text=True)
    assert "an email address" in c.post("/pos/reports/email", data={"email_to": "nope"},
                                              follow_redirects=True).get_data(as_text=True)
    c.post("/pos/reports/email", data={"email_to": "owner@example.com", "email_on_close": "1"})
    # on, but email isn't set up: the till still closes, nothing is queued
    c.post("/pos/shift/open", json={"till_id": 1, "float": "0"})
    sell(c, [{"item_id": s["tea"], "qty": 1}], tendered=TEA)
    r = c.post("/pos/close", data={"till": 1, "n200": 1, "n100": 1, "n20": 1, "n10": 1, "n2": 0})
    assert "/pos/shift/" in r.headers["Location"]                        # closed: on to the Z-report
    assert "Till closed. The Z-report is ready to print." in c.get("/pos/sales").get_data(as_text=True)
    assert run(s, "SELECT COUNT(*) FROM email_queue")[0][0] == 0
    # with email set up: queued for the owner, with the figures
    email_on(s, monkeypatch)
    c.post("/pos/shift/open", json={"till_id": 1, "float": "0"})
    sell(c, [{"item_id": s["tea"], "qty": 2}], tendered=2 * TEA)
    r = c.post("/pos/close", data={"till": 1, "n500": 1, "n100": 1, "n50": 1, "n10": 1, "n2": 0,
                                   "reason": "Miscounted change"})
    assert "/pos/shift/" in r.headers["Location"]
    assert "being emailed" in c.get("/pos/sales").get_data(as_text=True)
    m = run(s, "SELECT * FROM email_queue WHERE kind='pos_z_report'")
    assert len(m) == 1 and m[0]["to_addr"] == "owner@example.com" and m[0]["subject"].startswith("Z-report: Till 1")
    assert "Sales: 1" in m[0]["body"] and "Cash counted" in m[0]["body"] and "GST collected" in m[0]["body"]
    # turned off: no more emails
    c.post("/pos/reports/email", data={"email_to": "owner@example.com"})
    c.post("/pos/shift/open", json={"till_id": 1, "float": "0"})
    c.post("/pos/close", data={"till": 1})
    assert run(s, "SELECT COUNT(*) FROM email_queue WHERE kind='pos_z_report'")[0][0] == 1
    books_ok(s)


# ------------------------------------------------------------ PDF
def pdf_text(data):
    from pypdf import PdfReader
    assert data[:5] == b"%PDF-"
    text = "\n".join(p.extract_text() for p in PdfReader(io.BytesIO(data)).pages)
    return " ".join(text.split())     # a table cell wraps long words onto the next line: compare the words only


def test_the_whole_report_downloads_as_a_pdf(shop):
    s = shop
    a_week_of_trade(s)
    c = s["admin"]
    c.post("/pos/close", data={"till": 1, "n200": 1, "reason": "Miscounted change"})     # a drawer well short
    r = c.get(f"/pos/reports/report.pdf?start={YDAY}&end={TODAY.isoformat()}")
    assert r.status_code == 200 and r.mimetype == "application/pdf"
    assert r.headers["Content-Disposition"] == \
        f'attachment; filename="POS sales report {YDAY} to {TODAY.isoformat()}.pdf"'
    text = pdf_text(r.get_data())
    for words in ("POS sales report", "Synthetic Surf Shop", "GST summary", "(G1)", "(1A)", "How people paid",
                  "By day", "Categories", "Bakery", "By cashier", "Products", "Bread", "Voided sales (1)",
                  "Rang up twice", "Refunds (1)", "Discounts (1)", "Give change", "Drawers over or short (1)",
                  "Miscounted change"):
        assert words in text, words
    assert 'href="/pos/reports/report.pdf' in c.get("/pos/reports").get_data(as_text=True)
    # nothing on those dates: still a PDF, saying so
    empty = pdf_text(c.get("/pos/reports/report.pdf?p=last_fy").get_data())
    assert "Nothing to check" in empty and "No sales or refunds on these dates." in empty
    # a business with no sales tax: no tax summary
    run(s, "UPDATE company SET country='NZ', tax_name='None' WHERE id=1")
    assert "GST summary" not in pdf_text(c.get("/pos/reports/report.pdf?p=today").get_data())


def test_with_cashier_pins_the_admin_signs_in_to_the_back_office_and_reports_never_ask_for_a_pin(shop):
    """The owner's report: once cashiers had Till PINs, signing in as admin went straight to "Who's selling?"."""
    from tests.test_pos_pins import till_pc
    s = shop
    c = s["admin"]
    assert "/pos/" not in c.get("/").headers["Location"]               # the admin starts in the back office...
    till_pc(s)                                                          # ...with cashier Till PINs too
    home = c.get("/")
    assert home.status_code == 302 and "/pos/" not in home.headers["Location"]   # the admin starts in the back office
    assert "Open POS" in c.get(home.headers["Location"], follow_redirects=True).get_data(as_text=True)
    for url in ("/pos/reports", "/pos/reports/summary.csv", "/pos/credits"):
        assert c.get(url).status_code == 200, url                       # back office: no PIN asked for
    till = c.get("/pos/").get_data(as_text=True)
    assert "Enter your PIN to start selling" in till and ">Back office</a>" in till      # the locked till has a way back
    # a cashier signed in on their own PC still starts on the till
    k = s["app"].test_client()
    k.post("/login", data={"username": "maria", "password": "pw-synthetic1"})
    assert k.get("/").headers["Location"].endswith("/pos/")


def test_the_desktop_pos_app_opens_on_its_home_screen_not_straight_on_the_till(monkeypatch):
    """The installed program used to open on /pos/, so signing in as admin went to the till's PIN screen."""
    from riyeser import desktop
    import riyeser.edition as E
    seen = {}

    def stop(self, a=None, namespace=None):
        seen["args"] = list(a or [])
        raise SystemExit
    monkeypatch.setattr(E, "is_pos_app", lambda: True)
    monkeypatch.setattr(desktop.argparse.ArgumentParser, "parse_known_args", stop)
    with pytest.raises(SystemExit):
        desktop.main([])
    assert not any(a.startswith("--page") for a in seen["args"])
    assert desktop.start_path("pos") == "/pos/"                       # Riyeser Central's quick access still works
