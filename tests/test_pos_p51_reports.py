"""POS 2.13.0 (Phase 5.1, P1): the Today screen's drill-through and the detailed reports (riyeser/pos_insights.py).
Each figure on the Today screen links to the rows behind it, and their total is the figure exactly; every report's
total agrees with the Sales reports page; filters narrow the rows; the CSV has the same rows and total; staff see only
one day's rows behind the Today screen. Synthetic data only (the NZ company from the fixtures: GST 15%)."""
import csv
import io
import re

from riyeser.db import get_db
from tests.test_pos_p51_fixtures import nz, q, figures, sell, TODAY, biz_today, _locations, _transfer, _line  # noqa: F401
from tests.test_pos_p51_discounts import staff


def _day(s):
    with s["app"].app_context():
        return biz_today(get_db())


def _total(page, key="amount"):
    m = re.search(r'data-key="%s" data-cents="(-?\d+)"' % key, page)
    return int(m.group(1)) if m else None


def _csv(resp):
    return list(csv.reader(io.StringIO(resp.get_data(as_text=True).lstrip("﻿"))))


def _setup(s):
    """Three sales (cash, card, split) by two people, one refund."""
    s["cass"], s["cass_id"] = staff(s, "cass", "cashier", "1111")
    w = s["w"]
    a = sell(s, [{"item_id": w, "qty": 2}])                                                     # 23000 cash
    assert a["ok"], a
    b = sell(s, [{"item_id": w, "qty": 1, "discount_pct": 5}], tenders=[{"method": "card", "amount": 10925}])
    assert b["ok"], b
    c = s["cass"].post("/pos/sale", json=dict(till_id=1, lines=[{"item_id": w, "qty": 1}],
                                              tenders=[{"method": "card", "amount": 5000},
                                                       {"method": "cash", "tendered": 10000}])).get_json()
    assert c["ok"], c
    line = q(s, "SELECT id FROM document_lines WHERE document_id=(SELECT document_id FROM pos_sales WHERE id=?)",
             a["sale_id"])[0][0]
    rf = s["admin"].post(f"/pos/sale/{a['sale_id']}/refund", json={"lines": {str(line): 1}, "method": "cash",
                                                                   "reason": "Changed mind", "till_id": 1}).get_json()
    assert rf["ok"], rf
    return a, b, c


def test_each_today_figure_links_to_rows_that_add_up_to_it(nz):
    _setup(nz)
    day, c = _day(nz), nz["admin"]
    page = c.get(f"/pos/sales?date={day}").get_data(as_text=True)
    assert page.count("data-drill") >= 6 and "/pos/insights/sales?" in page and "/pos/insights/items?" in page
    with nz["app"].test_request_context():
        from riyeser.views.pos import day_summary, day_extras
        db = get_db()
        s, x = day_summary(db, day), day_extras(db, day)
    # takings (after refunds) and the count
    p = c.get(f"/pos/insights/sales?start={day}&end={day}").get_data(as_text=True)
    assert _total(p) == s["total"] == 23000 + 10925 + 11500 - 11500
    assert f"{s['count']} sales" in p and "Refund of" in p
    assert _total(p, "tax") == s["gst"]
    # cash and card
    for m in ("cash", "card"):
        p = c.get(f"/pos/insights/sales?start={day}&end={day}&method={m}").get_data(as_text=True)
        assert _total(p) == s["by_method"][m], m
    # each hour bar
    for h, v in x["hours"].items():
        p = c.get(f"/pos/insights/sales?start={day}&end={day}&hour={h}").get_data(as_text=True)
        assert _total(p) == v and "Refund of" not in p
    # a best seller
    b = x["best"][0]
    p = c.get(f"/pos/insights/items?start={day}&end={day}&item={b['id']}").get_data(as_text=True)
    assert _total(p) == b["amt"] and "Widget" in p
    # a cashier row on the Today screen
    p = c.get(f"/pos/insights/sales?start={day}&end={day}&user={nz['cass_id']}").get_data(as_text=True)
    assert _total(p) == 11500 and "Cass" in p and "1 sale" in p


def test_reports_agree_with_the_sales_reports_page_and_filters_narrow_them(nz):
    _setup(nz)
    day, c = _day(nz), nz["admin"]
    net = figures(nz)["totals"]["net"]
    for kind in ("by_item", "by_category", "by_cashier", "by_location", "by_hour"):
        p = c.get(f"/pos/insights/{kind}?start={day}&end={day}").get_data(as_text=True)
        assert _total(p, "net") == net, kind
        assert "Gross profit" in p
    # gross profit: net ex GST less cost (60.00 each): 3 widgets kept, sold for 23000/2 + 10925 + 11500 inc GST
    with nz["app"].app_context():
        from riyeser import pos_insights as PI
        rep = PI.report(get_db(), "by_item", day, day, {})
    r = rep["rows"][0]
    assert r["net_qty"] == 3 and r["net"] == net and r["profit"] == r["net_ex"] - 3 * 6000
    # a cashier filter
    p = c.get(f"/pos/insights/by_item?start={day}&end={day}&user={nz['cass_id']}").get_data(as_text=True)
    assert _total(p, "net") == 11500 and "Cashier: Cass" in p
    # a category that sold nothing
    p = c.get(f"/pos/insights/by_item?start={day}&end={day}&cat=Hats").get_data(as_text=True)
    assert "Nothing for these dates and filters" in p
    # clicking a row opens the items behind it
    p = c.get(f"/pos/insights/by_category?start={day}&end={day}").get_data(as_text=True)
    assert "/pos/insights/items?" in p and "cat=Gadgets" in p


def test_csv_has_the_same_rows_filters_and_total(nz):
    _setup(nz)
    day, c = _day(nz), nz["admin"]
    r = c.get(f"/pos/insights/sales.csv?start={day}&end={day}&method=card")
    assert r.status_code == 200 and r.mimetype == "text/csv" and "card" in r.headers["Content-Disposition"]
    rows = _csv(r)
    assert rows[0][:2] == ["When", "Receipt"] and len(rows) == 1 + 2 + 1         # header, 2 card sales, total
    assert rows[-1][0] == "2 sales" and rows[-1][rows[0].index("Amount")] == "159.25"
    rows = _csv(c.get(f"/pos/insights/by_category.csv?start={day}&end={day}"))
    assert rows[1][0] == "Gadgets" and rows[-1][0] == "Total"
    assert q(nz, "SELECT COUNT(*) FROM audit_log WHERE action='pos_report_export'")[0][0] == 2


def test_discounts_keep_the_cashiers_own_apart_from_promotions(nz):
    with nz["app"].app_context():
        db = get_db()
        db.execute("INSERT INTO pos_promotions (name, kind, value, scope, item_id) VALUES ('Synthetic Spring',"
                   " 'percent', 10, 'item', ?)", (nz["w"],))
        db.commit()
    r = sell(nz, [{"item_id": nz["w"], "qty": 1}])                       # the promotion: 10% of 115.00
    assert r["ok"], r
    q(nz, "UPDATE pos_promotions SET active=0")
    r = sell(nz, [{"item_id": nz["w"], "qty": 1, "discount_pct": 5}])     # the cashier's own 5%
    assert r["ok"], r
    day = _day(nz)
    with nz["app"].app_context():
        from riyeser import pos_insights as PI
        rep = PI.report(get_db(), "discounts", day, day, {})
    a, b = rep["rows"]
    assert (a["promo"], a["manual"], a["promo_names"]) == (1150, 0, "Synthetic Spring")
    assert (b["promo"], b["manual"], b["promo_names"]) == (0, 575, "")
    assert rep["total"]["discount"] == 1725 == figures(nz)["totals"]["discounts"]
    assert "Cashier&#39;s discount" in nz["admin"].get(f"/pos/insights/discounts?start={day}&end={day}").get_data(as_text=True)


def test_stock_reports_movements_transfers_stocktake_and_overrides(nz):
    c, day = nz["admin"], _day(nz)
    main, br = _locations(nz)
    tid = _transfer(nz, main, br, 10)
    c.post(f"/inventory/transfers/{tid}/receive", data={f"recv_{_line(nz, tid)}": 8})
    p = c.get(f"/pos/insights/transfers?start={day}&end={day}").get_data(as_text=True)
    assert "Main → Branch" in p and "Part received" in p and _total(p, "amount") is None
    with nz["app"].app_context():
        from riyeser import pos_insights as PI
        db = get_db()
        t = PI.report(db, "transfers", day, day, {})["rows"][0]
        assert (t["asked"], t["sent"], t["received"], t["short"]) == (10, 10, 8, 2)
        m = PI.report(db, "movements", day, day, {"loc": br})
        assert m["total"]["qty_in"] == 8
    # stocktake: 120 expected at Main... after the transfer 110 at Main; count 108
    page = c.get("/inventory/count").get_data(as_text=True)
    st = re.search(r'name="stocktake_id" value="(\d+)"', page)
    data = {f"count_{nz['w']}": "108", "date": TODAY}
    if st:
        data["stocktake_id"] = st.group(1)
    c.post("/inventory/count", data=data)
    with nz["app"].app_context():
        from riyeser import pos_insights as PI
        rows = PI.report(get_db(), "stocktakes", day, day, {})["rows"]
    if rows:          # approved in the same step (an administrator)
        assert rows[0]["variance"] == -2 and rows[0]["value"] == -12000
    # an override
    with nz["app"].app_context():
        db = get_db()
        from riyeser.biz_time import stamp   # stamped as the program stamps it: on the business's clock
        db.execute("INSERT INTO stock_overrides (item_id, location_id, qty, on_hand, reason, source, ref, requested_by,"
                   " approved_by, created_at) VALUES (?,?,3,1,'Count is wrong','Till sale','S-1',1,1,?)", (nz["w"], main, stamp(db)))
        db.commit()
    p = c.get(f"/pos/insights/overrides?start={day}&end={day}").get_data(as_text=True)
    assert "Count is wrong" in p and "1 override" in p


def test_staff_see_one_days_rows_only_and_no_other_reports(nz):
    _setup(nz)
    day, cass = _day(nz), nz["cass"]
    assert cass.get(f"/pos/insights/sales?start={day}&end={day}").status_code == 200
    assert cass.get(f"/pos/insights/items?start={day}&end={day}").status_code == 200
    r = cass.get(f"/pos/insights/sales?start=2026-01-01&end={day}")
    assert r.status_code == 302
    for kind in ("by_item", "discounts", "approvals", "movements", "overrides"):
        assert cass.get(f"/pos/insights/{kind}?start={day}&end={day}").status_code == 302, kind
    assert cass.get(f"/pos/insights/by_item.csv?start={day}&end={day}").status_code in (302, 403)
    assert nz["admin"].get("/pos/insights/nope").status_code == 404
    page = nz["admin"].get("/pos/reports").get_data(as_text=True)
    assert 'id="moreReports"' in page and "/pos/insights/by_item" in page


def test_back_office_sidebar_is_grouped_and_follows_permissions(nz):
    page = nz["admin"].get("/pos/reports").get_data(as_text=True)
    side = page.split('<aside class="side"', 1)[1].split("</aside>", 1)[0]
    secs = re.findall(r'data-sec="([^"]+)"', side)
    assert secs == ["Sales", "Products", "Inventory", "Purchases", "Staff", "Settings"], secs   # Reports is one link (8 Dec 2026)
    assert 'href="/pos/reports"' in side
    for link in ("/inventory/labels", "/pos/sales/list", "/users"):
        assert link in side, link
    assert "/pos/insights/by_item" in page   # on Reports → Break it down
    cass, _ = staff(nz, "tevita", "cashier")
    side = cass.get("/help/").get_data(as_text=True).split('<aside class="side"', 1)[1].split("</aside>", 1)[0]
    assert re.findall(r'data-sec="([^"]+)"', side) == ["Sales", "Settings"]
    assert "/pos/insights" not in side and "/inventory/" not in side and "/users" not in side


def test_help_explains_the_p1_screens_in_the_pos_menus_words(nz):
    page = nz["admin"].get("/help/").get_data(as_text=True)
    for anchor in ('id="pos-menu"', 'id="pos-drill"', 'id="pos-reports"', 'id="pos-admin-fields"', 'id="labels"',
                   'id="low-stock-email"'):
        assert anchor in page, anchor
    assert "Settings › Hardware" in page and "Inventory › Stocktake" in page and "Sell anyway" not in page
