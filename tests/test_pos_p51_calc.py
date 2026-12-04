"""POS Phase 5.1 (a): sums. Each sale line keeps its unit cost, tax rate and the cashier's own discount; refunds
reverse at the cost the line was sold at; sales and reports use the business's time zone and half-open date ranges;
a split payment is one sale. Synthetic data only (the NZ company from the fixtures: GST 15% from the country preset)."""
from datetime import datetime, timedelta

from riyeser.db import get_db
from riyeser import ledger as L, biz_time
from tests.test_pos_p51_fixtures import nz, q, sell, ledger, books_ok, figures  # noqa: F401  (nz is the fixture)
from tests.test_qa_apps import ids


def test_sale_line_keeps_unit_cost_tax_rate_price_and_manual_discount(nz):
    r = sell(nz, [{"item_id": nz["w"], "qty": 2, "discount_pct": 10}])
    assert r["ok"], r
    line = q(nz, "SELECT unit_price, unit_cost, tax_rate, manual_pct, discount_pct FROM document_lines"
                 " WHERE document_id=(SELECT document_id FROM pos_sales WHERE id=?)", r["sale_id"])[0]
    assert tuple(line) == (11500, 6000, 15, 10, 10)
    # the tax rate and the item's cost change later: the sold line keeps what it was sold at
    with nz["app"].app_context():
        db = get_db()
        acc, tc = ids(db)
        db.execute("UPDATE tax_codes SET rate=12.5 WHERE id=?", (tc["GST"],))
        db.execute("UPDATE items SET avg_cost=9000 WHERE id=?", (nz["w"],))
        db.commit()
    line2 = q(nz, "SELECT unit_cost, tax_rate, tax_amount FROM document_lines WHERE document_id="
                  "(SELECT document_id FROM pos_sales WHERE id=?)", r["sale_id"])[0]
    assert tuple(line2) == (6000, 15, 2700)


def test_refund_reverses_cost_at_the_cost_it_was_sold_at(nz):
    r = sell(nz, [{"item_id": nz["w"], "qty": 2, "discount_pct": 10}])
    line = q(nz, "SELECT id FROM document_lines WHERE document_id=(SELECT document_id FROM pos_sales WHERE id=?)",
             r["sale_id"])[0][0]
    with nz["app"].app_context():          # more come in at a different cost before the return
        db = get_db()
        acc, tc = ids(db)
        sup = db.execute("SELECT id FROM contacts WHERE kind='supplier'").fetchone()[0]
        L.save_document(db, "purchase", dict(contact_id=sup, date=biz_time.today_iso(db)),
                        [dict(item_id=nz["w"], qty=118, unit_price=9000, tax_code_id=tc["ZER"])], "open")
        db.commit()
    rf = nz["admin"].post(f"/pos/sale/{r['sale_id']}/refund", json={"lines": {str(line): 1}, "method": "cash",
                                                                    "reason": "Changed mind", "till_id": 1}).get_json()
    assert rf["ok"], rf
    assert ledger(nz)["cogs"] == 6000          # 12000 sold less 6000 back: the cost it was sold at
    books_ok(nz)


def test_promotion_is_not_counted_as_the_cashiers_discount(nz):
    nz["admin"].post("/pos/promotions", data={"what": "save", "name": "Gadget week", "kind": "percent", "value": "20",
                                              "scope": "category", "category": "Gadgets", "active": "1"})
    assert q(nz, "SELECT COUNT(*) FROM pos_promotions")[0][0] == 1
    r = sell(nz, [{"item_id": nz["w"], "qty": 1, "discount_pct": 5}])
    assert r["ok"], r
    line = q(nz, "SELECT discount_pct, manual_pct FROM document_lines WHERE document_id="
                 "(SELECT document_id FROM pos_sales WHERE id=?)", r["sale_id"])[0]
    assert tuple(line) == (20, 0)


def test_sales_and_today_use_the_business_time_zone(nz):
    from zoneinfo import ZoneInfo
    for zone in ("Pacific/Kiritimati", "Pacific/Pago_Pago"):     # UTC+14 and UTC-11: one of them is on another date
        q(nz, "UPDATE company SET timezone=?", zone)
        r = sell(nz, [{"item_id": nz["w"], "qty": 1}])
        got = q(nz, "SELECT d.date FROM documents d JOIN pos_sales p ON p.document_id=d.id WHERE p.id=?",
                r["sale_id"])[0][0]
        assert got == datetime.now(ZoneInfo(zone)).date().isoformat(), zone
    q(nz, "UPDATE company SET timezone=NULL")             # no time zone: this computer's clock, as before
    with nz["app"].app_context():
        assert biz_time.today_iso(get_db()) == datetime.now().date().isoformat()


def test_report_ranges_are_half_open(nz):
    """A refund at 23:59:59 counts on its day; one at 00:00:00 the next morning counts on the next day, never both."""
    r = sell(nz, [{"item_id": nz["w"], "qty": 2}])
    lines = q(nz, "SELECT id FROM document_lines WHERE document_id=(SELECT document_id FROM pos_sales WHERE id=?)",
              r["sale_id"])
    c = nz["admin"]
    for _ in range(2):
        assert c.post(f"/pos/sale/{r['sale_id']}/refund", json={"lines": {str(lines[0][0]): 1}, "method": "cash",
                                                                "reason": "x", "till_id": 1}).get_json()["ok"]
    with nz["app"].app_context():
        day = biz_time.today(get_db())
    nxt = (day + timedelta(days=1)).isoformat()
    ids_ = [x[0] for x in q(nz, "SELECT id FROM pos_refunds ORDER BY id")]
    q(nz, "UPDATE pos_refunds SET created_at=? WHERE id=?", f"{day.isoformat()} 23:59:59", ids_[0])
    q(nz, "UPDATE pos_refunds SET created_at=? WHERE id=?", f"{nxt} 00:00:00", ids_[1])
    from riyeser.views import pos_reports as R
    with nz["app"].test_request_context():
        from flask import g
        db = get_db()
        g.company = db.execute("SELECT * FROM company WHERE id=1").fetchone()
        a = R.figures(db, day.isoformat(), day.isoformat())["totals"]["refunds"]
        b = R.figures(db, nxt, nxt)["totals"]["refunds"]
    assert (a, b) == (1, 1)
    assert biz_time.half_open("2026-12-31", "2026-12-31") == ("2026-12-31", "2027-01-01")


def test_split_payment_is_one_sale_on_the_today_screen_and_in_reports(nz):
    r = sell(nz, [{"item_id": nz["w"], "qty": 2, "discount_pct": 10}],
             tenders=[{"method": "card", "amount": 10700}, {"method": "cash", "tendered": 10000}])
    assert r["ok"], r
    from riyeser.views.pos import day_summary
    with nz["app"].test_request_context():
        db = get_db()
        d = day_summary(db, biz_time.today_iso(db))
    assert (d["count"], d["total"], d["by_method"]["cash"], d["by_method"]["card"]) == (1, 20700, 10000, 10700)
    f = figures(nz)
    by_day = f["by_day"][0]
    assert (by_day["count"], by_day["cash"] + by_day["card"]) == (1, 20700)
    books_ok(nz)
