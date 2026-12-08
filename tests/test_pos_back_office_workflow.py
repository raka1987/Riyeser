"""POS back office workflow (owner, 8 Dec 2026): lists with filters, and View, Void, Adjust, Receive, Edit opening over
the list (riyeser/overlay.py); Reports as one page with tabs; the dashboard's four sections. Only Open POS opens the till."""
import re

from riyeser.db import get_db
from tests.test_pos_app import make


def cash_sale(c, item, qty=1):
    r = c.post("/pos/sale", json={"tenders": [{"method": "cash", "tendered": 100000}], "lines": [{"item_id": item, "qty": qty}]})
    assert r.status_code == 200 and r.get_json().get("ok") is not False, r.data[:300]
    return r.get_json()


def sale_ids(app):
    with app.app_context():
        return [r[0] for r in get_db().execute("SELECT id FROM pos_sales ORDER BY id")]


# ---------------------------------------------------------------- dialogs
def test_a_page_opened_in_a_dialog_has_no_sidebar_or_top_bar(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    cash_sale(c, item)
    sid = sale_ids(app)[0]
    full = c.get(f"/pos/receipt/{sid}/office").get_data(as_text=True)
    dlg = c.get(f"/pos/receipt/{sid}/office?dialog=1").get_data(as_text=True)
    assert 'class="' in dlg and " dlg" in dlg.split("<body", 1)[1].split(">", 1)[0]
    assert " dlg" not in full.split("<body", 1)[1].split(">", 1)[0]


def test_a_save_from_a_dialog_closes_it_and_a_failed_one_stays(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    cash_sale(c, item)
    sid = sale_ids(app)[0]
    # no reason: the void is refused and the error is shown in the dialog again
    r = c.post(f"/pos/sale/{sid}/void", data={"back": "office", "reason": "", "dialog": "1"},
               headers={"Referer": f"http://localhost/pos/sale/{sid}/void/office?dialog=1"})
    assert r.status_code == 302 and "dialog=1" in r.headers["Location"]
    # with a reason: voided, and the dialog tells the list to reload (back in the back office, never the till)
    r = c.post(f"/pos/sale/{sid}/void", data={"back": "office", "reason": "Duplicate sale", "dialog": "1"})
    page = r.get_data(as_text=True)
    assert r.status_code == 200 and "riyeserDialog:'done'" in page and "/pos/sales/list" in page
    with app.app_context():
        assert get_db().execute("SELECT voided FROM pos_sales WHERE id=?", (sid,)).fetchone()[0] == 1
    assert "voided" in c.get("/pos/sales/list").get_data(as_text=True)


# ---------------------------------------------------------------- Sales
def test_sales_list_filters_by_customer_status_and_today(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    cash_sale(c, item)
    page = c.get("/pos/sales/list").get_data(as_text=True)
    assert "<h1>Sales</h1>" in page
    assert 'name="cust"' in page and "All customers" in page and 'name="st"' in page
    assert '<option value="today"' in page and '<option value="this_week"' in page
    assert "View receipt" in page and "data-dialog" in page and ">Void</a>" in page
    assert len(re.findall(r'href="/pos/receipt/\d+/office"', page)) >= 1
    today = c.get("/pos/sales/list?period=today").get_data(as_text=True)
    assert "1 sale " in today or ">1</" in today or "1 of" in today
    assert "No sales match" in c.get("/pos/sales/list?period=yesterday").get_data(as_text=True)
    assert "No sales match" in c.get("/pos/sales/list?st=voided&period=").get_data(as_text=True)


def test_void_from_the_back_office_follows_the_till_rules(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    cash_sale(c, item)
    sid = sale_ids(app)[0]
    page = c.get(f"/pos/sale/{sid}/void/office").get_data(as_text=True)
    assert "Void sale" in page and 'name="reason"' in page and 'value="office"' in page
    r = c.post(f"/pos/sale/{sid}/void", data={"back": "office", "reason": "Wrong item"})
    assert r.status_code == 302 and r.headers["Location"].endswith("/pos/sales/list")
    again = c.get(f"/pos/sale/{sid}/void/office").get_data(as_text=True)
    assert "already voided" in again and 'name="reason"' not in again
    # no Void button for a voided sale
    assert f'/pos/sale/{sid}/void/office' not in c.get("/pos/sales/list").get_data(as_text=True)


# ---------------------------------------------------------------- Stock
def stocked(app, qty=3, reorder=10):
    with app.app_context():
        db = get_db()
        acc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM accounts")}
        tc = db.execute("SELECT id FROM tax_codes WHERE code='GST'").fetchone()[0]
        iid = db.execute("INSERT INTO items (sku, name, category, is_sold, is_bought, is_inventoried, sell_price, buy_price,"
                         " income_account_id, expense_account_id, asset_account_id, sale_tax_code_id, purchase_tax_code_id,"
                         " reorder_level, active) VALUES ('HSG','Filter housing','Filters',1,1,1,12900,5400,?,?,?,?,?,?,1)",
                         (acc["4-1000"], acc.get("5-1000"), acc.get("1-1300"), tc, tc, reorder)).lastrowid
        db.commit()
    return iid


def test_stock_levels_low_filter_adjust_and_history(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    iid = stocked(app)
    r = c.post(f"/inventory/{iid}/adjust", data={"qty": "3", "reason": "Received stock", "back": "stock"})
    assert r.status_code == 302 and r.headers["Location"].endswith("/inventory/stock")
    page = c.get("/inventory/stock").get_data(as_text=True)
    assert "Stock levels" in page and "Movement history" in page and "Filter housing" in page
    assert "Coffee" not in page   # not a stocked product
    assert f'/inventory/{iid}/adjust' in page and f'/inventory/{iid}/ledger' in page and "data-dialog" in page
    assert "Filter housing" in c.get("/inventory/stock?lvl=low").get_data(as_text=True)
    assert "Filter housing" not in c.get("/inventory/stock?lvl=out").get_data(as_text=True)
    form = c.get(f"/inventory/{iid}/adjust?dialog=1").get_data(as_text=True)
    assert 'name="qty"' in form and 'name="reason"' in form and 'value="stock"' in form
    moves = c.get("/inventory/stock?tab=moves").get_data(as_text=True)
    assert "Filter housing" in moves and "+3" in moves and 'name="kind"' in moves
    assert "Filter housing" not in c.get("/inventory/stock?tab=moves&kind=sale").get_data(as_text=True)
    # Order starts a purchase order with the product on it, enough to reach the reorder level
    po = c.get(f"/pos/purchases/new?item={iid}").get_data(as_text=True)
    assert re.search(rf'<option value="{iid}"[^>]*selected', po) and 'value="7"' in po


# ---------------------------------------------------------------- Purchase orders
def test_purchase_orders_status_filter_and_actions_over_the_list(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    iid = stocked(app, qty=0, reorder=4)
    with app.app_context():
        db = get_db()
        sup = db.execute("INSERT INTO contacts (kind, name) VALUES ('supplier', 'Pacific Wholesale')").lastrowid
        db.commit()
    r = c.post("/pos/purchases/new", data={"supplier_id": sup, "item_id": iid, "qty": "4", "cost": "54.00",
                                          "action": "order", "dialog": "1"})
    assert r.status_code == 200 and "riyeserDialog:'done'" in r.get_data(as_text=True)   # saved: the dialog closes
    page = c.get("/pos/purchases").get_data(as_text=True)
    assert 'name="status"' in page and 'class="tabs"' not in page and "Purchases report" not in page
    m = re.search(r'href="/pos/purchases/(\d+)" data-dialog>View', page)
    assert m and "/receive" in page and "/cancel" in page
    pid = m.group(1)
    assert "No purchase orders match." in c.get("/pos/purchases?status=received").get_data(as_text=True)
    ask = c.get(f"/pos/purchases/{pid}/cancel?dialog=1").get_data(as_text=True)
    assert "Cancel this order" in ask and "Keep it" in ask
    r = c.post(f"/pos/purchases/{pid}/cancel", data={"dialog": "1"})
    assert "riyeserDialog:'done'" in r.get_data(as_text=True)
    assert "Cancelled" in c.get("/pos/purchases?status=cancelled").get_data(as_text=True)


# ---------------------------------------------------------------- Reports
def test_reports_are_one_page_with_five_tabs_and_one_date_range(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    stocked(app)
    for url in ("/pos/reports", "/pos/reports/trends", "/pos/reports/products", "/pos/reports/stock-value",
                "/pos/purchases/report"):
        page = c.get(url + "?p=last_month").get_data(as_text=True)
        assert "<h1>Reports</h1>" in page, url
        tabs = page[page.index('class="tabs noprint np rt-tabs"'):]
        tabs = tabs[:tabs.index("</nav>")]
        assert [t for t in ("Sales", "Trends", "Products", "Inventory", "Purchases") if f">{t}</a>" in tabs] == \
            ["Sales", "Trends", "Products", "Inventory", "Purchases"], url
        assert tabs.count("p=last_month") == 5, url   # the date range goes with you to every tab
        assert 'aria-current="page"' in tabs
    inv = c.get("/pos/reports/stock-value").get_data(as_text=True)
    assert "Low stock" in inv and "Out of stock" in inv and "Stock movements" in inv
    pur = c.get("/pos/purchases/report?p=custom&start=2026-01-01&end=2026-01-31").get_data(as_text=True)
    assert "2026-01-01 to 2026-01-31" in pur


# ---------------------------------------------------------------- Dashboard
def test_dashboard_has_the_four_sections(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    stocked(app, reorder=10)
    cash_sale(c, item, qty=2)
    page = c.get("/today").get_data(as_text=True)
    for s in ("Today's performance", "Selected period", "Inventory health", "Operations"):
        assert s in page, s
    assert "$8.80" in page   # two coffees at $4, plus GST
    assert "Coffee" in page and "Purchase orders to receive" in page and "/inventory/stock?lvl=low" in page
    assert "Unpaid invoices" not in page and "Follow-ups" not in page
    for r in ("7", "month"):
        assert "Selected period" in c.get(f"/today?range={r}").get_data(as_text=True)
    assert "Selected period" in c.get("/today?range=custom&start=2026-01-01&end=2026-01-31").get_data(as_text=True)


# ---------------------------------------------------------------- only Open POS opens the till
TILL = re.compile(r'href="(/pos/(?:\?[^"]*)?|/pos/close[^"]*|/pos/sales/all[^"]*|/pos/sales(?:\?[^"]*)?|/pos/receipt/\d+/view[^"]*)"')


def test_nothing_new_in_the_back_office_opens_the_till(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    iid = stocked(app)
    cash_sale(c, item)
    sid = sale_ids(app)[0]
    pages = ["/today", "/today?range=7", "/pos/sales/list", f"/pos/receipt/{sid}/office?dialog=1",
             f"/pos/sale/{sid}/void/office?dialog=1", "/inventory/", "/inventory/stock", "/inventory/stock?tab=moves",
             f"/inventory/{iid}/adjust?dialog=1", f"/inventory/{iid}/ledger?dialog=1", "/pos/purchases",
             "/pos/purchases/new?dialog=1", "/pos/reports", "/pos/reports/trends", "/pos/reports/products",
             "/pos/reports/stock-value", "/pos/purchases/report"]
    for url in pages:
        r = c.get(url)
        assert r.status_code == 200, (url, r.status_code)
        found = [h for h in TILL.findall(r.get_data(as_text=True)) if h != "/pos/?me=1"]
        assert not found, (url, found)
