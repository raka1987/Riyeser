"""Printing lists (2.15.2): a Print button on the list screens that had none, a printed heading (the business, the
date printed and the filters chosen) that shows only on paper, and Ctrl+P in the app window (static/inapp.js)."""
import re
from pathlib import Path

from riyeser import __version__
from riyeser.db import get_db
from tests.test_pos_app import make

ROOT = Path(__file__).resolve().parent.parent
PRINT_BTN = re.compile(r'<button type="button" class="btn" data-print-page onclick="window.print\(\)">Print</button>')


def _page(c, url):
    r = c.get(url)
    assert r.status_code == 200, (url, r.status_code, r.headers.get("Location"))
    return r.get_data(as_text=True)


def _printable(page, *details):
    """One Print button, in the screen's buttons (which don't print), and the printed heading."""
    assert len(PRINT_BTN.findall(page)) == 1, "one Print button"
    at = PRINT_BTN.search(page).start()
    before = page[page.rindex('<div class="actions">', 0, at):at]
    assert "</div></div>" not in before, "the Print button is with the screen's buttons"
    head = re.search(r'<div class="print-head">(.*?)</div>\s*(?:<p class="ph-f">(.*?)</p>)?\s*</div>', page, re.S)
    assert head, "the printed heading"
    assert "Corner Shop" in head.group(1) and "Printed 20" in head.group(1)
    for d in details:
        assert d in (head.group(2) or ""), (d, head.group(2))
    return head.group(2) or ""


def _accounting(tmp_path, monkeypatch):
    return make(tmp_path, monkeypatch, None)


def test_contacts_list_prints_with_its_filters(tmp_path, monkeypatch):
    app, c, item = _accounting(tmp_path, monkeypatch)
    with app.app_context():
        get_db().execute("INSERT INTO contacts (kind, name) VALUES ('customer','Adelaide Plumbing')")
        get_db().commit()
    _printable(_page(c, "/cards/customer"), "1 customer", "Sorted by Name, A–Z")
    f = _printable(_page(c, "/cards/customer?q=Adel"), "Search: “Adel”", "1 of 1 customer")
    assert "Page" not in f
    _printable(_page(c, "/cards/supplier"))


def test_stock_lists_print(tmp_path, monkeypatch):
    app, c, item = _accounting(tmp_path, monkeypatch)
    page = _page(c, "/inventory/")
    _printable(page, "Sorted by")
    assert "Print labels" in page                                  # the labels button is still its own thing
    assert "@page{size:landscape" in page                          # costs and values: a wide table
    with app.app_context():
        db = get_db()
        db.execute("UPDATE items SET reorder_level=5, qty_on_hand=1, is_inventoried=1 WHERE id=?", (item,))
        db.commit()
    low = _page(c, "/inventory/low-stock")
    _printable(low)
    assert 'class="noprint"' in low                            # Order these stays on the screen
    assert "@media screen and (max-width:700px)" in low            # a narrow page prints as a table, not cards
    c.post("/inventory/locations", data={"name": "Back room"})
    with app.app_context():
        lid = get_db().execute("SELECT id FROM stock_locations WHERE name='Back room'").fetchone()
    if lid:
        _printable(_page(c, f"/inventory/locations/{lid[0]}"), "Stock at Back room")


def test_expense_claims_print(tmp_path, monkeypatch):
    app, c, item = _accounting(tmp_path, monkeypatch)
    assert "data-print-page" not in _page(c, "/expenses/?show=all")   # nothing to print yet
    with app.app_context():
        db = get_db()
        db.execute("INSERT INTO expense_claims (user_id, claimant, date, supplier, amount, gst) "
                   "VALUES (1, 'Sam', '2026-11-20', 'Bunnings', 2200, 200)")
        db.commit()
    page = _page(c, "/expenses/?show=all")
    _printable(page, "Showing: All")
    assert ".xc-table{display:block!important}" in page           # the table prints, not the phone cards


def test_bank_reconcile_prints_the_account_and_date(tmp_path, monkeypatch):
    app, c, item = _accounting(tmp_path, monkeypatch)
    with app.app_context():
        bank = get_db().execute("SELECT id, name FROM accounts WHERE is_bank=1 ORDER BY code").fetchone()
    page = _page(c, f"/banking/reconcile?account={bank['id']}&date=2026-11-30")
    _printable(page, "Account: ", bank["name"], "Statement date: 2026-11-30", "unreconciled transaction")
    assert '<p class="noprint"><button class="btn pri">Reconcile</button>' in page


def test_bookings_screens_print(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "bookings")
    for url in ("/bookings/week", "/bookings/list", "/bookings/jobs"):
        page = _page(c, url)
        _printable(page)
        assert "@page{size:landscape" in page, url
    # the Bookings program's own calendar and list (bk2): Print, a printed heading, and Ctrl+P from inapp.js
    page = _page(c, "/bk2/")
    assert "inapp.js" in page
    js = (ROOT / "riyeser" / "static" / "bookings2" / "app.js").read_text("utf-8")
    assert js.count("${printBtn()}") == 2 and "data-print-page" in js and 'class="print-head"' in js
    css = (ROOT / "riyeser" / "static" / "bookings2" / "app.css").read_text("utf-8")
    assert "@media print" in css and "size: landscape" in css


def test_print_stylesheet_prints_only_the_content():
    css = (ROOT / "riyeser" / "static" / "app.css").read_text("utf-8")
    assert ".print-head{display:none}" in css
    blocks = re.findall(r"@media print\{(.*?)\n\}", css, re.S)
    allp = "".join(blocks)
    for hidden in (".side", ".top", ".actions", ".filters", ".lbar", ".lpager"):
        assert hidden in allp, hidden
    assert ".print-head{display:block" in allp and "overflow:visible" in allp


def test_ctrl_p_in_the_app_window():
    """pywebview turns WebView2's browser keys off outside debug mode, so Ctrl+P is handled by the page."""
    js = (ROOT / "riyeser" / "static" / "inapp.js").read_text("utf-8")
    assert "addEventListener('keydown'" in js and "isCtrlP(e)" in js
    assert re.search(r"isCtrlP = e => \(e\.ctrlKey \|\| e\.metaKey\)", js)
    assert "e.preventDefault(); e.stopPropagation();" in js and "printPage();" in js
    # the screen's own Print wins (an invoice's Print opens its printable copy); the viewer prints what's in it
    assert "[data-print-page]" in js and "box && !box.hidden" in js and "window.print();" in js
    assert "PRINT_LABEL = /^print(\\s*\\/\\s*save pdf)?$/i" in js     # never "Print labels"
    assert "'#inappViewer, table, li'" in js                         # never a receipt's Print on a row
    assert "printPage" in js.split("window.RiyeserInApp = {")[1]
    # POS lists with a Print on every row say which Print is the page's
    for f in ("pos/sales_all.html", "pos/sales.html"):
        assert "data-print-page" in (ROOT / "riyeser" / "templates" / f).read_text("utf-8"), f


def test_help_describes_printing_lists():
    page = (ROOT / "riyeser" / "templates" / "help" / "index.html").read_text("utf-8")
    assert 'id="print-lists"' in page and "Ctrl+P" in page


def test_version_is_2_15_2():
    toml = (ROOT / "pyproject.toml").read_text("utf-8")
    assert f'version = "{__version__}"' in toml and __version__ == "2.15.2"


def test_printed_list_says_what_is_shown():
    from riyeser.listing import ListSpec, ListState, Col, Choice
    spec = ListSpec("t", [Col("date", "Date", "date"), Col("name", "Name")], sort="date", date_col="date",
                    search=("name",), noun="invoices", per_page=10,
                    choices=[Choice("st", "Status", [("open", "Open"), ("paid", "Paid")])])
    st = ListState(spec, {"q": "tap", "year": "fy2025", "period": "custom", "from": "2025-08-01", "to": "2025-08-31",
                          "st": "paid", "sort": "date", "dir": "desc", "page": "2"}, fy_month=7, today="2026-12-07")
    st.total, st.shown = 40, 25
    assert st.summary() == ["25 of 40 invoices", "Search: “tap”", "FY 2025–26", "Date: 2025-08-01 to 2025-08-31",
                            "Status: Paid", "Sorted by Date, newest first", "Page 2 of 3 (11–20)"]
    st = ListState(spec, {}, fy_month=7, today="2026-12-07")
    st.total = st.shown = 1
    assert st.summary() == ["1 invoice", "Sorted by Date, newest first"]


def test_every_changed_template_compiles(tmp_path, monkeypatch):
    """The old Day view isn't reached in any program now (Bookings opens bk2), but it still has to compile."""
    app, c, item = make(tmp_path, monkeypatch, None)
    for t in ("bookings/calendar.html", "bookings/week.html", "bookings/list.html", "bookings/jobs.html",
              "banking/reconcile.html", "contacts/index.html", "expenses/index.html", "inventory/index.html",
              "inventory/low.html", "inventory/location.html", "bk2/index.html", "_print.html"):
        app.jinja_env.get_template(t)
