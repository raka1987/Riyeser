"""POS 2.13.0 (Phase 5.1, P1; register POS-10): the daily low-stock email. Off until an administrator turns it on;
only administrators (at their own address) can receive it; each product is emailed once until it recovers; it goes
through the ordinary outbox (retried, logged). Synthetic data only; no email leaves the test (SMTP is a fake)."""
from riyeser.db import get_db
from riyeser import low_stock_alerts as LSA
from tests.test_pos_p51_fixtures import nz, q, sell, TODAY  # noqa: F401
from tests.test_pos_p51_discounts import staff


def _email_on(s, monkeypatch):
    with s["app"].app_context():
        db = get_db()
        db.execute("UPDATE company SET smtp_host='smtp.example.invalid', smtp_from='shop@example.invalid' WHERE id=1")
        db.execute("UPDATE users SET email='sam.admin@example.invalid' WHERE username='admin'")
        db.execute("UPDATE items SET reorder_level=118 WHERE id=?", (s["w"],))
        db.commit()
    sent = []

    class FakeSMTP:
        def __init__(self, *a, **k):
            pass

        def starttls(self, **k):
            pass

        def login(self, *a):
            pass

        def send_message(self, m):
            sent.append(m)

        def quit(self):
            pass
    monkeypatch.setattr("smtplib.SMTP", FakeSMTP)
    return sent


def _run(s, day=TODAY, force=False):
    with s["app"].app_context():
        db = get_db()
        n = LSA.run(db, day, force=force)
        db.commit()
        return n


def test_off_by_default_and_only_administrators_can_turn_it_on(nz, monkeypatch):
    _email_on(nz, monkeypatch)
    assert _run(nz) == 0 and q(nz, "SELECT COUNT(*) FROM email_queue")[0][0] == 0      # off: nothing
    page = nz["admin"].get("/inventory/low-stock").get_data(as_text=True)
    assert "Email a daily low-stock summary" in page and "sam.admin@example.invalid" in page
    p, _ = staff(nz, "priya", "stock_staff")
    assert "Email a daily low-stock summary" not in p.get("/inventory/low-stock").get_data(as_text=True)
    p.post("/inventory/low-stock/email", data={"on": "1", "to": "1"})
    assert q(nz, "SELECT low_stock_email FROM company")[0][0] is None
    # on, but nobody ticked: refused
    r = nz["admin"].post("/inventory/low-stock/email", data={"on": "1"}, follow_redirects=True)
    assert "Tick at least one administrator" in r.get_data(as_text=True)
    # a non-administrator can't be a recipient, even by sending their id
    pid = q(nz, "SELECT id FROM users WHERE username='priya'")[0][0]
    q(nz, "UPDATE users SET email='priya@example.invalid' WHERE id=?", pid)
    nz["admin"].post("/inventory/low-stock/email", data={"on": "1", "to": ["1", str(pid)]})
    with nz["app"].app_context():
        assert LSA.settings(get_db())["to"] == [1]


def test_newly_low_products_are_emailed_once_until_they_recover(nz, monkeypatch):
    sent = _email_on(nz, monkeypatch)
    nz["admin"].post("/inventory/low-stock/email", data={"on": "1", "to": "1"})
    assert _run(nz) == 0                                            # 120 on hand, level 118: not low
    assert sell(nz, [{"item_id": nz["w"], "qty": 3}])["ok"]         # 117: low now
    assert _run(nz) == 0                                            # already checked today
    assert _run(nz, "2099-01-01") == 1
    row = q(nz, "SELECT to_addr, subject, body, kind, status FROM email_queue")[0]
    assert row[0] == "sam.admin@example.invalid" and row[1] == "Low stock: 1 product to reorder" and row[3] == "low_stock"
    assert "Widget (W100): 117 left, reorder level 118" in row[2]
    # the next day it is still low: not repeated
    assert _run(nz, "2099-01-02") == 0
    # restocked above the level: recovered; low again later: emailed again
    with nz["app"].app_context():
        from riyeser.ledger import stock_adjust
        db = get_db()
        stock_adjust(db, nz["w"], TODAY, 5, 6000)
        db.commit()
    assert _run(nz, "2099-01-03") == 0
    assert q(nz, "SELECT recovered_at FROM low_stock_alerts")[0][0] == "2099-01-03"
    r = sell(nz, [{"item_id": nz["w"], "qty": 10}], tenders=[{"method": "cash", "tendered": 200000}])
    assert r["ok"], r
    assert _run(nz, "2099-01-04") == 1
    assert q(nz, "SELECT COUNT(*) FROM email_queue WHERE kind='low_stock'")[0][0] == 2
    # it goes through the outbox (sent, logged), and the Low stock page lists it
    with nz["app"].app_context():
        from riyeser import mailer
        db = get_db()
        assert mailer.send_pending(db) == (2, 0)
    assert len(sent) == 2 and sent[0]["Subject"].startswith("Low stock")
    page = nz["admin"].get("/inventory/low-stock").get_data(as_text=True)
    assert "Low stock: 1 product to reorder" in page and "<td>Sent " in page, page[page.find("lowEmail"):][:3000]


def test_preview_and_send_now(nz, monkeypatch):
    _email_on(nz, monkeypatch)
    nz["admin"].post("/inventory/low-stock/email", data={"on": "1", "to": "1"})
    assert sell(nz, [{"item_id": nz["w"], "qty": 3}])["ok"]
    page = nz["admin"].get("/inventory/low-stock/email/preview").get_data(as_text=True)
    assert "Low stock: 1 product to reorder" in page and "117 left" in page and "Nothing has been sent" in page
    assert q(nz, "SELECT COUNT(*) FROM low_stock_alerts")[0][0] == 0 and q(nz, "SELECT COUNT(*) FROM email_queue")[0][0] == 0
    r = nz["admin"].post("/inventory/low-stock/email/send", follow_redirects=True)
    assert "Low-stock summary sent to 1 administrator" in r.get_data(as_text=True)
    r = nz["admin"].post("/inventory/low-stock/email/send", follow_redirects=True)
    assert "Nothing new is low" in r.get_data(as_text=True)


def test_runs_from_a_page_load_once_a_day_and_never_stops_the_page(nz, monkeypatch):
    _email_on(nz, monkeypatch)
    nz["admin"].post("/inventory/low-stock/email", data={"on": "1", "to": "1"})
    assert sell(nz, [{"item_id": nz["w"], "qty": 3}])["ok"]
    nz["app"].config["LOW_STOCK_EMAIL_IN_TESTS"] = True
    assert nz["admin"].get("/pos/sales").status_code == 200
    assert q(nz, "SELECT COUNT(*) FROM email_queue WHERE kind='low_stock'")[0][0] == 1
    assert nz["admin"].get("/pos/sales").status_code == 200
    assert q(nz, "SELECT COUNT(*) FROM email_queue WHERE kind='low_stock'")[0][0] == 1
    # a broken setting never stops the page
    q(nz, "UPDATE company SET low_stock_email='{\"on\": true, \"to\": [1], \"last_run\": \"2000-01-01\"}'")
    monkeypatch.setattr(LSA, "low_now", lambda db: 1 / 0)
    assert nz["admin"].get("/pos/sales").status_code == 200
