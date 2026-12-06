"""Sales reports (riyeser/crm.py reports): win rate, lead source to cash, response time, sales cycle, the forecast
and activity."""
from riyeser import crm
from riyeser.db import get_db
from tests.test_crm_pipeline import app, login, one, new_lead, quote, day   # noqa: F401 (app is a fixture)


def deal_ids(app):
    with app.app_context():
        return [r["id"] for r in get_db().execute("SELECT id FROM deals ORDER BY id")]


def sql(app, q, *a):
    with app.app_context():
        db = get_db()
        db.execute(q, a)
        db.commit()


def test_reports_add_up(app):
    c = login(app)
    new_lead(c, new_name="Ana", title="Roof", source="Website")
    new_lead(c, new_name="Ben", title="Deck", source="Website")
    new_lead(c, new_name="Cal", title="Fence", source="Referral", value="2,000", expected_on=day(40))
    ana, ben, cal = deal_ids(app)
    sql(app, "UPDATE deals SET created_at=datetime('now','localtime','-5 days') WHERE id=?", ana)
    # Ana: answered within the hour, quoted, quote invoiced and half paid: won
    aid = one(app, "SELECT contact_id FROM deals WHERE id=?", ana)["contact_id"]
    c.post(f"/cards/view/{aid}/note", data={"kind": "call", "date": day(0)})
    sql(app, "UPDATE contact_notes SET created_at=datetime('now','localtime','-5 days','+30 minutes') WHERE kind='call'")
    q = quote(app, aid, 1000)
    inv = quote(app, aid, 1000, status="open")
    sql(app, "UPDATE documents SET amount_paid=55000 WHERE id=?", inv)
    sql(app, "UPDATE documents SET converted_to=? WHERE id=?", inv, q)
    # Ben: lost
    c.post(f"/crm/deal/{ben}/move", data={"stage": "lost", "lost_reason": "too dear."})
    page = c.get("/crm/reports").get_data(as_text=True)
    with app.app_context():
        r = crm.reports(get_db(), day(-90), day(0))
    assert r["wins"] == dict(n=2, won=1, lost=1, rate=50, won_value=110000)
    web = next(x for x in r["cash"] if x["name"] == "Website")
    assert web == dict(name="Website", leads=2, won=1, rate=50, invoiced=110000, paid=55000)
    assert r["reasons"] == [("Too dear", 1)]
    assert r["response"]["leads"] == 3 and r["response"]["hour"] == 33        # only Ana's was answered in time
    assert r["cycle"] == 5
    # forecast: Cal's fence (2,000 at New, 10%) in its month
    month = day(40)[:7]
    fc = {m["month"]: m for m in r["forecast"]}
    assert fc[month]["total"] == 200000 and fc[month]["likely"] == 20000 and not r["own_odds"]
    assert r["activity"][0]["calls"] == 1
    assert "Lead source to cash" in page and "50%" in page and "Too dear" in page and "Forecast" in page


def test_own_odds_after_ten_closed(app):
    c = login(app)
    for i in range(10):
        new_lead(c, new_name=f"P{i}", title=f"Job {i}")
    for n, did in enumerate(deal_ids(app)):
        sql(app, "UPDATE deals SET stage=?, closed_at=datetime('now','localtime') WHERE id=?",
            "won" if n < 3 else "lost", did)
    with app.app_context():
        p, own = crm.odds(get_db())
    assert own and p["new"] == 0.3


def test_bad_dates_fall_back(app):
    c = login(app)
    r = c.get("/crm/reports?start=nope&end=x", follow_redirects=True)
    assert r.status_code == 200 and "Enter dates like" in r.get_data(as_text=True)
