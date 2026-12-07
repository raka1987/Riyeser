"""Sales at a glance on the Today screen (riyeser/sales_glance.py), and the Invoices app's left column."""
from datetime import date, timedelta

from riyeser.db import get_db
from riyeser import sales_glance as SG
from tests.test_pos_app import make


def _doc(db, cust, day, total, status="open", kind="invoice", due=None, paid=0, **more):
    cols = dict(side="sale", status=status, kind=kind, number=f"N{total}{day}", contact_id=cust, date=day,
                due_date=due, total=total, subtotal=total, amount_paid=paid, **more)
    db.execute(f"INSERT INTO documents ({','.join(cols)}) VALUES ({','.join('?' * len(cols))})", tuple(cols.values()))


def _setup(app):
    t = date.today()
    ago = lambda n: (t - timedelta(days=n)).isoformat()
    with app.app_context():
        db = get_db()
        jo = db.execute("INSERT INTO contacts (kind, name) VALUES ('customer','Jo Plumbing')").lastrowid
        ann = db.execute("INSERT INTO contacts (kind, name) VALUES ('customer','Ann Cafe')").lastrowid
        _doc(db, jo, ago(0), 100_00, due=ago(-14))                 # today, not yet due
        _doc(db, jo, ago(10), 300_00, due=ago(5))                  # 5 days overdue
        _doc(db, ann, ago(20), 50_00, status="paid", paid=50_00)   # paid
        _doc(db, ann, ago(3), -20_00, kind="credit", status="paid")  # a credit note takes sales down
        _doc(db, ann, ago(45), 200_00, due=ago(40))                # 40 days overdue, the period before
        _doc(db, jo, ago(2), 999_00, status="quote")               # a quote waiting: not a sale
        db.commit()
    return jo, ann


def test_glance_numbers(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    _setup(app)
    with app.app_context():
        db, day = get_db(), date.today().isoformat()
        G = SG.glance(db, day, "30d", lambda v: f"${v / 100:,.2f}")
        assert len(SG.glance(db, day, "12m", str)["series"]) == 12
        assert len(SG.glance(db, day, "nonsense", str)["series"]) == 30   # an unknown period: the last 30 days
    assert G["total"] == 430_00 and G["invoices"] == 3            # 100 + 300 + 50 - 20 (credit)
    assert G["before"] == 200_00 and G["change"] == 115
    assert len(G["series"]) == 30 and G["series"][-1][2] == 100_00
    owed = {b["key"]: b["s"] for b in G["owed"]}
    assert owed == {"current": 100_00, "d30": 300_00, "d60": 200_00, "d60p": 0}
    assert G["owed_total"] == 600_00 and G["overdue"] == 500_00
    assert G["quotes"]["n"] == 1 and G["quotes"]["s"] == 999_00
    assert [t["name"] for t in G["top"]] == ["Jo Plumbing", "Ann Cafe"]


def test_today_shows_sales_at_a_glance(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    _setup(app)
    page = c.get("/").get_data(as_text=True)
    assert "Sales at a glance" in page and "<svg class=\"sg-chart\"" in page
    assert "Customers owe you" in page and "31–60 days overdue" in page and "Top customers" in page
    assert "Jo Plumbing" in page and "Quotes waiting" in page
    week = c.get("/?range=7d").get_data(as_text=True)
    assert 'class="on" href="/?range=7d' in week


def test_nothing_sold_yet(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    page = c.get("/?range=12m").get_data(as_text=True)
    assert "Sales at a glance" in page and "No sales in this period yet." in page


def test_pos_today_has_no_glance(tmp_path, monkeypatch):
    app, c, item = make(tmp_path, monkeypatch, "pos")
    assert "Sales at a glance" not in c.get("/today").get_data(as_text=True)


def test_invoices_left_column_opens_in_invoices(tmp_path, monkeypatch):
    """Every link in the Invoices app's left column opens there: none sends the person to the upgrade page."""
    import re
    app, c, item = make(tmp_path, monkeypatch, "invoices")
    page = c.get("/").get_data(as_text=True)
    side = page[page.index('<aside class="side"'):page.index("</aside>")]
    for label in ("New invoice", "Home", "Customers", "Items", "Quotes", "Invoices", "Payments &amp; deposits", "Statements", "Jobs", "Workflow",
                  "Reminder rules", "Sales by customer", "Sales by item"):
        assert f">{label}<" in side, label
    for href in sorted(set(re.findall(r'href="(/[^"#]*)"', side))):
        r = c.get(href)
        loc = r.headers.get("Location", "")
        assert not loc.endswith("/setup/accounting-basics") or href == "/setup/accounting-basics", href
