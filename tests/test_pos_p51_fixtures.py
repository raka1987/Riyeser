"""Riyeser POS Phase 5.1: the handoff's calculation fixtures, run through the real till, transfer and stocktake routes
in a synthetic New Zealand company (GST 15%, from the country presets in riyeser/countries.json; no tax rule is made up
here). Each test compares what the program produced with what the handoff expects; docs/pos-phase-5-1/fixtures-before.md
records what 2.12.0 produced before Phase 5.1. Synthetic data only."""
from datetime import date

import pytest

from riyeser import create_app, countries as C
from riyeser.db import get_db, init_db, linked
from riyeser import ledger as L
from riyeser.views import pos_reports as R


def biz_today(db):
    try:
        from riyeser.biz_time import today_iso
    except ImportError:          # 2.12.0: the computer's date
        return TODAY
    return today_iso(db)
from tests.test_qa_apps import books_consistent, ids

TODAY = date.today().isoformat()


@pytest.fixture
def nz(tmp_path, monkeypatch):
    """A synthetic NZ shop: GST 15% (the country preset), prices typed ex tax, a Widget at $100 ex GST that cost $60."""
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "nz.db")})
    with app.app_context():
        init_db("Synthetic Kiwi Retail Ltd", tax_codes=C.seed_codes("NZ"), tax_name="GST")
        db = get_db()
        db.execute("UPDATE company SET country='NZ', timezone='Pacific/Auckland', currency='NZD' WHERE id=1")
        acc, tc = ids(db)
        assert db.execute("SELECT rate FROM tax_codes WHERE id=?", (tc["GST"],)).fetchone()[0] == 15
        sup = db.execute("INSERT INTO contacts (kind, name) VALUES ('supplier','Synthetic Supplier NZ')").lastrowid
        w = db.execute("INSERT INTO items (sku, name, is_inventoried, is_sold, is_bought, income_account_id,"
                       " expense_account_id, asset_account_id, sell_price, buy_price, sale_tax_code_id, category,"
                       " active) VALUES ('W100','Widget',1,1,1,?,?,?,10000,6000,?,'Gadgets',1)",
                       (acc["4-1000"], acc["5-1000"], acc["1-1300"], tc["GST"])).lastrowid
        L.save_document(db, "purchase", dict(contact_id=sup, date=TODAY),
                        [dict(item_id=w, qty=120, unit_price=6000, tax_code_id=tc["ZER"])], "open")
        db.commit()
    admin = app.test_client()
    admin.post("/login", data={"username": "admin", "password": "admin"})
    return dict(app=app, admin=admin, w=w)


def q(s, sql, *a):
    with s["app"].app_context():
        db = get_db()
        r = db.execute(sql, a).fetchall()
        db.commit()
        return r


def ledger(s):
    """Income (ex tax), GST collected and cost of sales, from the books."""
    with s["app"].app_context():
        db = get_db()
        bal = L.balances(db)
        acc, _ = ids(db)
        return dict(net=-bal.get(acc["4-1000"], 0), tax=-bal.get(linked(db, "gst_collected"), 0),
                    cogs=bal.get(acc["5-1000"], 0))


def books_ok(s):
    with s["app"].app_context():
        db = get_db()
        assert books_consistent(db, biz_today(db)) == []


def figures(s):
    with s["app"].test_request_context():
        from flask import g
        db = get_db()
        g.company = db.execute("SELECT * FROM company WHERE id=1").fetchone()
        day = biz_today(db)                    # the business's date (NZ), which may not be this computer's
        return R.figures(db, day, day)


def sell(s, lines, tenders=None, **kw):
    return s["admin"].post("/pos/sale", json=dict(tenders=tenders or [{"method": "cash", "tendered": 100000}],
                                                  till_id=1, lines=lines, **kw)).get_json()


# ------------------------------------------------------------ F1, F2: discount, tax, cost, profit; then a return
def test_f1_two_at_100_ex_10pct_discount_15pct_tax(nz):
    r = sell(nz, [{"item_id": nz["w"], "qty": 2, "discount_pct": 10}])
    assert r["ok"], r
    d = q(nz, "SELECT subtotal, tax_total, total FROM documents d JOIN pos_sales p ON p.document_id=d.id")[0]
    got = dict(net=d[0], tax=d[1], payable=d[2], **{k: v for k, v in ledger(nz).items() if k == "cogs"})
    got["profit"] = got["net"] - got["cogs"]
    assert got == dict(net=18000, tax=2700, payable=20700, cogs=12000, profit=6000)
    books_ok(nz)


def test_f2_return_one_identical_unit(nz):
    r = sell(nz, [{"item_id": nz["w"], "qty": 2, "discount_pct": 10}])
    line = q(nz, "SELECT id FROM document_lines WHERE document_id=(SELECT document_id FROM pos_sales WHERE id=?)",
             r["sale_id"])[0][0]
    rf = nz["admin"].post(f"/pos/sale/{r['sale_id']}/refund", json={"lines": {str(line): 1}, "method": "cash",
                                                                    "reason": "Changed mind", "till_id": 1}).get_json()
    assert rf["ok"], rf
    got = ledger(nz)
    got["profit"] = got["net"] - got["cogs"]
    f = figures(nz)["totals"]
    got["report_net_ex"] = f["net_ex"]
    assert got == dict(net=9000, tax=1350, cogs=6000, profit=3000, report_net_ex=9000)
    books_ok(nz)


# ------------------------------------------------------------ F3: a tax-inclusive price
def test_f3_tax_inclusive_115_at_15pct(nz):
    assert L.split_inclusive(11500, 15) == (10000, 1500)
    r = sell(nz, [{"item_id": nz["w"], "qty": 1}])
    d = q(nz, "SELECT subtotal, tax_total, total FROM documents d JOIN pos_sales p ON p.document_id=d.id"
              " WHERE p.id=?", r["sale_id"])[0]
    assert (d[0], d[1], d[2]) == (10000, 1500, 11500)


# ------------------------------------------------------------ F4: split tender is one sale
def test_f4_split_207_is_one_sale(nz):
    r = sell(nz, [{"item_id": nz["w"], "qty": 2, "discount_pct": 10}],
             tenders=[{"method": "card", "amount": 10700}, {"method": "cash", "tendered": 10000}])
    assert r["ok"], r
    f = figures(nz)
    got = dict(sales=f["totals"]["count"], collected=sum(m["taken"] for m in f["methods"]),
               tenders=q(nz, "SELECT COUNT(*) FROM pos_tenders")[0][0], gross=f["totals"]["gross"])
    assert got == dict(sales=1, collected=20700, tenders=2, gross=20700)
    books_ok(nz)


# ------------------------------------------------------------ F5: two 6% discounts against a 10% limit
def test_f5_two_sequential_6pct_need_approval_at_10pct_limit(nz):
    """A cashier (no approval rights) puts 6% on the line and 6% on the whole basket: 11.64% in all, so the server
    must refuse it without a manager's approval."""
    c = nz["app"].test_client()
    nz["admin"].post("/users/save", data={"username": "cass", "password": "pw-synthetic1", "preset": "cashier",
                                          "full_name": "Cass Cashier"})
    c.post("/login", data={"username": "cass", "password": "pw-synthetic1"})
    r = c.post("/pos/sale", json=dict(tenders=[{"method": "cash", "tendered": 100000}], till_id=1,
                                      lines=[{"item_id": nz["w"], "qty": 1, "discount_pct": 6}],
                                      basket_discount_pct=6)).get_json()
    total = q(nz, "SELECT COALESCE(MAX(d.total),0) FROM documents d JOIN pos_sales p ON p.document_id=d.id")[0][0]
    got = dict(refused=not r.get("ok"), sold_total=total)
    assert got == dict(refused=True, sold_total=0), r


# ------------------------------------------------------------ F6: transfer 40, receive 38
def _locations(s):
    s["admin"].post("/inventory/locations", data={"new_name": "Branch"})
    with s["app"].app_context():
        db = get_db()
        main = db.execute("SELECT id FROM stock_locations WHERE is_default=1").fetchone()[0]
        br = db.execute("SELECT id FROM stock_locations WHERE name='Branch'").fetchone()[0]
    return main, br


def _levels(s, main, br):
    from riyeser import locations as LOC
    with s["app"].app_context():
        db = get_db()
        return dict(source=LOC.qty_at(db, s["w"], main), transit=LOC.qty_at(db, s["w"], LOC.transit_id(db)),
                    dest=LOC.qty_at(db, s["w"], br),
                    total=db.execute("SELECT qty_on_hand FROM items WHERE id=?", (s["w"],)).fetchone()[0])


def _transfer(s, src, dst, qty):
    r = s["admin"].post("/inventory/transfers/new", data={"from_id": src, "to_id": dst, "line_item": s["w"],
                                                          "line_qty": qty, "then": "send"})
    assert r.status_code == 302, r.get_data(as_text=True)[:500]
    return q(s, "SELECT MAX(id) FROM stock_transfers")[0][0]


def _line(s, tid):
    return q(s, "SELECT id FROM stock_transfer_lines WHERE transfer_id=?", tid)[0][0]


def test_f6_transfer_40_receive_38(nz):
    main, br = _locations(nz)
    t0 = _transfer(nz, main, br, 20)                 # the destination starts with 20
    nz["admin"].post(f"/inventory/transfers/{t0}/receive", data={f"recv_{_line(nz, t0)}": 20})
    assert _levels(nz, main, br) == dict(source=100, transit=0, dest=20, total=120)
    tid = _transfer(nz, main, br, 40)
    assert _levels(nz, main, br) == dict(source=60, transit=40, dest=20, total=120)
    nz["admin"].post(f"/inventory/transfers/{tid}/receive", data={f"recv_{_line(nz, tid)}": 38})
    got = _levels(nz, main, br)
    got["status"] = q(nz, "SELECT status FROM stock_transfers WHERE id=?", tid)[0][0]
    assert got == dict(source=60, transit=2, dest=58, total=120, status="partial")
    books_ok(nz)


# ------------------------------------------------------------ F7: stocktake with a sale after the count started
@pytest.mark.xfail(strict=True, reason='2.12.0: the count is compared with stock at Save time (fixed in Phase 5.1 d)')
def test_f7_stocktake_120_count_118_then_sale_3(nz):
    c = nz["admin"]
    page = c.get("/inventory/count").get_data(as_text=True)      # the count starts: 120 expected
    import re
    st = re.search(r'name="stocktake_id" value="(\d+)"', page)
    r = sell(nz, [{"item_id": nz["w"], "qty": 3}])               # a sale after the count started
    assert r["ok"], r
    data = {f"count_{nz['w']}": "118", "date": TODAY}
    if st:
        data["stocktake_id"] = st.group(1)
    c.post("/inventory/count", data=data)
    qty = q(nz, "SELECT qty_on_hand FROM items WHERE id=?", nz["w"])[0][0]
    adj = q(nz, "SELECT COALESCE(SUM(qty),0) FROM stock_movements WHERE item_id=? AND source_type='stock_adj'",
            nz["w"])[0][0]
    assert dict(adjusted=qty, variance=adj) == dict(adjusted=115, variance=-2)
    books_ok(nz)
