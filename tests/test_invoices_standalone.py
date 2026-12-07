"""Riyeser Invoices runs on its own (owner, 8 Dec 2026: "print label opens accounting... I want this to be an
independent software"): no link, button or clickable row on any Invoices screen leads to the "That's part of Riyeser
Accounting Basics" page, and accounting words (Journal, Deposit to an account) don't appear."""
from datetime import date
from html.parser import HTMLParser

from riyeser.db import get_db
from tests import route_smoke as R
from tests.test_book_job import _book, _invoice, _setup
from tests.test_pos_app import make

ACCOUNTING = ("/banking", "/accounts", "/cards/receive", "/cards/spend", "/cards/supplier", "/journal", "/payroll",
              "/pos/", "/kds", "/expenses", "/multishop", "/overview", "/links/")


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.found = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        for key in ("href", "data-href"):
            v = a.get(key) or ""
            if v.startswith("/") and not v.startswith("//"):
                self.found.append(v.split("#")[0])
        if tag == "form" and (a.get("method") or "get").lower() == "get" and (a.get("action") or "").startswith("/"):
            self.found.append(a["action"])


def test_no_invoices_screen_links_to_accounting(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    doc = _invoice(c, cust, item)
    _book(c, cust, doc)
    c.post(f"/document/{doc}/pay", data={"amount": "50", "date": date.today().isoformat()})
    start = ["/"] + [u for u in R.urls(app) if not u.startswith(ACCOUNTING)]
    seen, todo, per, src, bad = set(), list(start), {}, {}, []
    while todo:
        u = todo.pop()
        if u in seen or any(x in u for x in ("/logout", "pdf=1", "download", "/export", ".csv", "/backup")):
            continue
        base = u.split("?")[0]
        per[base] = per.get(base, 0) + 1
        if per[base] > 3:          # the calendar's next week, list pages...: a few of each is enough
            continue
        seen.add(u)
        r = c.get(u)
        if "/setup/accounting-basics" in r.headers.get("Location", ""):
            if u in src:
                bad.append(f"{u} (linked from {src[u]})")
            continue
        if r.status_code == 200 and "text/html" in (r.content_type or ""):
            p = Links()
            p.feed(r.get_data(as_text=True))
            for t in p.found:
                if t not in seen:
                    src.setdefault(t, u)
                    todo.append(t)
    assert len(seen) > 150
    assert not bad, "Links on Invoices screens that open the Accounting Basics page:\n" + "\n".join(sorted(bad))


def test_labels_tax_codes_and_receipts_open_in_invoices(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    for u in ("/inventory/labels", "/setup/tax-codes"):
        r = c.get(u)
        assert r.status_code == 200, u
    assert "Print labels" in c.get("/inventory/").get_data(as_text=True)


def test_payments_ask_a_plain_question_and_show_no_journal(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    doc = _invoice(c, cust, item)
    form = c.get(f"/sale/pay?contact={cust}").get_data(as_text=True)
    assert "Has this money gone into the bank?" in form and "Deposit to" not in form
    with app.app_context():
        und = get_db().execute("SELECT id FROM accounts WHERE code='1-1190'").fetchone()[0]
    c.post("/sale/pay", data={"contact_id": cust, "bank_account_id": und, "date": date.today().isoformat(),
                              f"alloc_{doc}": "10", "amount": ""})
    with app.app_context():
        p = get_db().execute("SELECT * FROM payments ORDER BY id DESC LIMIT 1").fetchone()
    assert p["bank_account_id"] == und and p["amount"] == 1000          # cash still to bank
    assert ">Journal<" not in c.get("/sale/payments").get_data(as_text=True)
    assert "Journal #" not in c.get(f"/document/{doc}").get_data(as_text=True)
    lines = c.get("/sale/new").get_data(as_text=True)
    assert "simple-lines" in lines                                       # no Account or Job columns


def test_statements_open_in_the_viewer_as_a_pdf(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    cust = _setup(app)
    _invoice(c, cust, item)
    page = c.get("/cards/statements").get_data(as_text=True)
    assert 'data-inapp href="?pdf=1&view=1' in page
    r = c.get("/cards/statements?pdf=1&view=1")
    assert r.mimetype == "application/pdf" and r.headers["Content-Disposition"].startswith("inline;")
    assert 'filename="Statements-' in r.headers["Content-Disposition"] and ".pdf" in r.headers["Content-Disposition"]
    one = c.get(f"/cards/statement/{cust}?pdf=1")
    assert one.headers["Content-Disposition"].startswith("attachment;") and '.pdf"' in one.headers["Content-Disposition"]
