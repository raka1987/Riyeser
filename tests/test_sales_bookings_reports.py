import pytest
"""The back-office Sales report ("Today's sales"), the Promotions report and the Bookings report (owner, 8 Dec 2026:
"Today's sales opens POS again, not showing in backend. A detailed quick report should be able to click and download";
"give me a detail report with graphs and/or calendar ... customizable"; "how are promotions monitored in reports").

Every figure on the Sales report must be the same as the Reports screen, the Today screen and the Z-report."""
import csv
import io
import json
import re
from datetime import date, timedelta

from riyeser.db import get_db
from riyeser.views import pos_reports as R
from riyeser.views import pos_sales_report as SR
from riyeser.views import bookings_report as BR
from riyeser.views.pos import day_summary
from tests.test_pos_pins import shop, add_user, books_ok  # noqa: F401  (the fixture)
from tests.test_pos_gaps import sell, promo, second_item
from tests.test_pos_reports import a_week_of_trade, run, YDAY

TODAY = date.today().isoformat()


def ctx(s):
    """An app and request context with the company loaded (what the screens have)."""
    from flask import g
    rc = s["app"].test_request_context()
    rc.push()
    g.company = get_db().execute("SELECT * FROM company WHERE id=1").fetchone()
    return rc


def read_csv(r):
    return list(csv.reader(io.StringIO(r.get_data(as_text=True).lstrip("﻿"))))


# ------------------------------------------------------------ the Sales report
def test_todays_sales_opens_in_the_back_office_with_the_same_figures_as_the_z_report(shop):
    s, c = shop, shop["admin"]
    a_week_of_trade(s)
    # the menu's "Today's sales" and the Today screen's card open the report, not the till
    menu = c.get("/pos/reports").get_data(as_text=True)
    assert re.search(r'href="/pos/sales-report"[^>]*>Today&#39;s sales<|href="/pos/sales-report"[^>]*>Today\'s sales<', menu)
    r = c.get("/pos/sales-report")
    html = r.get_data(as_text=True)
    assert r.status_code == 200 and "<h1>Today's sales</h1>" in html.replace("&#39;", "'")
    rc = ctx(s)
    try:
        db = get_db()
        dash = SR.dashboard(db, TODAY, TODAY)
        z = day_summary(db, TODAY)
        f = R.figures(db, TODAY, TODAY)
    finally:
        rc.pop()
    t = dash["totals"]
    assert t == f["totals"]                                         # the same sums as the Reports screen
    assert t["net"] == z["total"] and t["count"] == z["count"] and t["net_tax"] == z["gst"]   # and the Z-report
    assert {m["key"]: m["cents"] for m in dash["pay"]} == {k: v for k, v in z["by_method"].items() if v}
    k = {x["key"]: x for x in dash["kpis"]}
    assert k["net"]["cents"] == t["net"] and k["count"]["value"] == t["count"] and k["average"]["cents"] == t["average"]
    # by hour adds up to the day's sales (before refunds), and today's line stops at now
    assert sum(p["cur"] or 0 for p in dash["trend"]["points"]) == t["gross"]
    assert dash["last14"][-1]["net"] == t["net"] and dash["last14"][-2]["date"] == YDAY


def test_the_chart_figures_are_on_the_page_and_every_chart_has_a_table(shop):
    s, c = shop, shop["admin"]
    a_week_of_trade(s)
    html = c.get("/pos/sales-report").get_data(as_text=True)
    data = json.loads(re.search(r'<script type="application/json" id="srData">(.*?)</script>', html, re.S).group(1))
    assert len(data["last14"]) == 14 and data["last14"][-1]["date"] == TODAY
    assert set(data["spark"]) == {"net", "count", "discounts", "average"} and len(data["spark"]["net"]) == 14
    assert data["trend"]["kind"] == "hour" and data["trend"]["prev_name"].startswith("Last ")
    assert html.count("Show as a table") >= 4                       # by hour, 14 days, busiest times, categories
    for part in ("Payment mix", "Last 14 days", "Busiest times", "Sales by category", "Top products"):
        assert part in html, part
    # no customer or staff names in the chart data
    assert "Admin" not in json.dumps(data)


def test_quick_dates_and_a_week_compare_with_the_week_before(shop):
    s, c = shop, shop["admin"]
    a_week_of_trade(s)
    for p in ("yesterday", "this_week", "this_month"):
        assert c.get(f"/pos/sales-report?p={p}").status_code == 200, p
    html = c.get(f"/pos/sales-report?p=custom&start={YDAY}&end={TODAY}").get_data(as_text=True)
    assert "Sales by day" in html
    # one day against the same weekday last week; a week against last week; a month against last month
    assert SR.compare_range("2026-12-08", "2026-12-08", "2026-12-08")[:2] == ("2026-12-01", "2026-12-01")
    assert SR.compare_range("2026-12-07", "2026-12-13", "2026-12-09") == ("2026-11-30", "2026-12-02", "last week")
    assert SR.compare_range("2026-12-01", "2026-12-31", "2026-12-08") == ("2026-11-01", "2026-11-08", "last month")
    assert SR.compare_range("2026-12-01", "2026-12-10", "2026-12-20")[2] == "the 10 days before"


def test_the_till_and_staff_filters_narrow_the_same_sums(shop):
    s, c = shop, shop["admin"]
    a_week_of_trade(s)
    cashier = add_user(s, "sam", preset="cashier", pin="4821")[0]
    rc = ctx(s)
    try:
        db = get_db()
        whole = R.figures(db, TODAY, TODAY)
        assert R.figures(db, TODAY, TODAY, None)["totals"] == whole["totals"]           # no filter: unchanged
        mine = R.figures(db, TODAY, TODAY, dict(tills={1}, user=None))
        assert mine["totals"]["net"] == whole["totals"]["net"]                          # every sale was on till 1
        none = R.figures(db, TODAY, TODAY, dict(tills={99}, user=None))
        assert none["totals"]["count"] == 0 and none["totals"]["net"] == 0
        nobody = R.figures(db, TODAY, TODAY, dict(tills=None, user=cashier or 9999))
        assert nobody["totals"]["count"] == 0
    finally:
        rc.pop()
    html = c.get("/pos/sales-report?till=99").get_data(as_text=True)
    assert "Nothing sold yet today" in html


def test_downloads_csv_and_pdf(shop):
    s, c = shop, shop["admin"]
    a_week_of_trade(s)
    r = c.get(f"/pos/sales-report/summary.csv?start={TODAY}&end={TODAY}")
    assert r.status_code == 200 and r.mimetype == "text/csv" and "attachment" in r.headers["Content-Disposition"]
    rows = read_csv(r)
    assert rows and len(rows) > 1
    assert c.get(f"/pos/sales-report/products.csv?start={TODAY}&end={TODAY}").status_code == 200
    assert c.get(f"/pos/sales-report/nonsense.csv?start={TODAY}&end={TODAY}").status_code == 404
    p = c.get(f"/pos/sales-report/report.pdf?start={TODAY}&end={TODAY}")
    assert p.status_code == 200 and p.mimetype == "application/pdf"


def test_customise_is_remembered_for_each_person(shop):
    s, c = shop, shop["admin"]
    a_week_of_trade(s)
    r = c.post("/pos/sales-report", data={"s_hours": "1", "s_products": "1", "back": "/pos/sales-report"})
    assert r.status_code == 302 and r.headers["Location"].endswith("/pos/sales-report")
    html = c.get("/pos/sales-report").get_data(as_text=True)
    assert 'id="secTrend"' in html and 'id="secProducts"' in html
    assert 'id="secHeat"' not in html and 'id="secDays"' not in html and 'id="secPay"' not in html
    # an address elsewhere is never followed
    assert c.post("/pos/sales-report", data={"s_hours": "1", "back": "//evil.example"}).headers["Location"].endswith(
        "/pos/sales-report")


def test_staff_who_arent_administrators_keep_the_tills_own_screen(shop):
    s = shop
    add_user(s, "kim", preset="cashier", pin="7314")
    k = s["app"].test_client()
    k.post("/login", data={"username": "kim", "password": "pw-synthetic1"})
    r = k.get("/pos/sales-report")
    assert r.status_code == 302 and "/sales-report" not in r.headers["Location"]
    assert k.get("/pos/reports/promotions").status_code == 302
    assert k.get(f"/pos/sales-report/summary.csv?start={TODAY}&end={TODAY}").status_code == 302


# ------------------------------------------------------------ promotions
def test_the_promotions_report_matches_what_the_till_recorded(shop):
    s, c = shop, shop["admin"]
    promo(c, name="Winter sale", value="10")
    a = sell(c, [{"item_id": s["tea"], "qty": 3}], expect_total=896).get_json()
    b = sell(c, [{"item_id": s["tea"], "qty": 1}]).get_json()
    assert a["ok"] and b["ok"]
    saved = run(s, "SELECT COALESCE(SUM(amount),0), COUNT(DISTINCT document_id) FROM pos_sale_promos")[0]
    rc = ctx(s)
    try:
        p = SR.promotions(get_db(), TODAY, TODAY)
        f = R.figures(get_db(), TODAY, TODAY)
    finally:
        rc.pop()
    assert p["total"] == saved[0] and p["sales"] == saved[1] == 2
    row = p["rows"][0]
    assert row["name"] == "Winter sale" and row["sales"] == 2 and row["qty"] == 4
    assert row["discount"] == saved[0] and row["value"] == a["total"] + b["total"]
    assert p["total"] <= f["totals"]["discounts"]                   # part of the discounts on the Reports screen
    html = c.get("/pos/reports/promotions?p=today").get_data(as_text=True)
    assert "How promotions are doing" in html and "Winter sale" in html
    rows = read_csv(c.get(f"/pos/sales-report/promotions.csv?start={TODAY}&end={TODAY}"))
    assert rows[0][0] == "Promotion" and rows[1][0] == "Winter sale" and rows[1][1] == "2"
    # and on Today's sales
    assert "Promotions today" in c.get("/pos/sales-report").get_data(as_text=True)
    # in the Reports menu
    assert 'href="/pos/reports/promotions"' in c.get("/pos/reports").get_data(as_text=True)
    books_ok(s)


def test_a_voided_sale_takes_its_promotion_off_the_report(shop):
    s, c = shop, shop["admin"]
    promo(c, name="Winter sale", value="10")
    a = sell(c, [{"item_id": s["tea"], "qty": 3}]).get_json()
    assert c.post(f"/pos/sale/{a['sale_id']}/void", data={"reason": "Rang up twice"}).status_code in (200, 302)
    rc = ctx(s)
    try:
        assert SR.promotions(get_db(), TODAY, TODAY)["rows"] == []
    finally:
        rc.pop()


# ------------------------------------------------------------ the Bookings report
def salon(s):
    """Ana and Ben; a cut and a colour; today: 3 bookings (one a no-show), yesterday or tomorrow: 1 cancelled."""
    with s["app"].app_context():
        db = get_db()
        db.execute("UPDATE company SET bookings_mode='appointments' WHERE id=1")
        ana = db.execute("INSERT INTO booking_resources (name, kind, active) VALUES ('Ana','staff',1)").lastrowid
        ben = db.execute("INSERT INTO booking_resources (name, kind, active) VALUES ('Ben','staff',1)").lastrowid
        cut = db.execute("INSERT INTO booking_services (name, minutes, price, active) VALUES ('Cut',60,6500,1)").lastrowid
        col = db.execute("INSERT INTO booking_services (name, minutes, price, active) VALUES ('Colour',120,12000,1)").lastrowid
        mia = db.execute("INSERT INTO contacts (kind, name) VALUES ('customer','Mia Synthetic')").lastrowid
        d = date.today()
        other = d + timedelta(days=1) if d.weekday() < 6 else d - timedelta(days=1)   # the same week

        def book(day, hm, who, what, status="booked", mins=None):
            return db.execute("INSERT INTO bookings (contact_id, resource_id, service_id, starts_at, minutes, status, title)"
                              " VALUES (?,?,?,?,?,?, '')", (mia, who, what, f"{day.isoformat()}T{hm}:00",
                                                           mins or (60 if what == cut else 120), status)).lastrowid
        ids = [book(d, "09:30", ana, cut, "done"), book(d, "10:00", ana, col), book(d, "11:00", ben, cut, "no_show"),
               book(other, "14:00", ben, col, "cancelled")]
        db.commit()
    return dict(ana=ana, ben=ben, cut=cut, col=col, ids=ids, other=other)


@pytest.mark.usefixtures("bookings_in_other_programs")
@pytest.mark.usefixtures("bookings_in_other_programs")   # Bookings left POS on 9 Dec 2026
def test_the_bookings_report_opens_in_pos_with_its_calendar_and_figures(shop):
    s, c = shop, shop["admin"]
    salon(s)
    r = c.get("/bookings/report")
    html = r.get_data(as_text=True)
    assert r.status_code == 200, r.headers.get("Location")         # in POS, not sent to Riyeser Bookings
    assert "Bookings report" in html and "by staff" in html and "coloured by service" in html
    assert ">Ana<" in html and ">Ben<" in html and "Mia Synthetic · Cut" in html
    assert "Bookings this week" in html
    for v in ("week", "month", "list"):
        assert c.get(f"/bookings/report?view={v}").status_code == 200, v
    assert "Every booking" in c.get("/bookings/report?view=list").get_data(as_text=True)
    # in POS's Reports menu
    assert 'href="/bookings/report"' in c.get("/pos/reports").get_data(as_text=True)
    # the other bookings screens still open Riyeser Bookings
    assert c.get("/bookings/").status_code == 302
    rc = ctx(s)
    try:
        db = get_db()
        ch, rows = BR.chosen(db, {})
        assert ch["view"] == "day" and ch["colour"] == "service" and len(rows) == 3
        span, week = BR.summary_rows(db, ch, rows)
        sm = BR.summary(db, week, *BR.period("week", ch["d"]), True)
    finally:
        rc.pop()
    assert span == "week" and sm["total"] == 4 and sm["live"] == 2 and sm["no_show"] == 1 and sm["cancelled"] == 1
    assert sm["done"] == 1 and sm["minutes"] == 180
    assert {r["name"]: r["count"] for r in sm["by_staff"]} == {"Ana": 2, "Ben": 0}


@pytest.mark.usefixtures("bookings_in_other_programs")   # Bookings left POS on 9 Dec 2026
def test_bookings_report_filters_downloads_and_customise(shop):
    s, c = shop, shop["admin"]
    x = salon(s)
    html = c.get(f"/bookings/report?staff={x['ben']}").get_data(as_text=True)
    assert "Mia Synthetic · Cut" in html and 'class="hd">Ana<' not in html and 'class="hd">Ben<' in html
    rows = read_csv(c.get("/bookings/report.csv?view=week"))
    assert rows[0][:4] == ["Date", "Start", "End", "Minutes"] and len(rows) == 5
    assert {r[7] for r in rows[1:]} >= {"Done", "Booked", "Cancelled"}
    c.post("/bookings/report", data={"s_calendar": "1", "back": "/bookings/report"})
    html = c.get("/bookings/report").get_data(as_text=True)
    assert 'id="bkCal"' in html and 'id="bk_by_service"' not in html and 'id="bkTotal"' not in html
    p = c.get("/bookings/report.pdf?view=week")
    assert p.status_code == 200 and p.mimetype == "application/pdf"


def test_overlapping_bookings_sit_side_by_side():
    items = [dict(top=0, height=60), dict(top=30, height=60), dict(top=100, height=30), dict(top=200, height=10)]
    out = BR.lanes(items)
    first, second, third, fourth = sorted(out, key=lambda it: it["top"])
    assert (first["left"], first["width"]) == (0, 50) and (second["left"], second["width"]) == (50, 50)
    assert third["width"] == 100 and fourth["width"] == 100
