"""Leads and the pipeline (riyeser/crm.py): deals, stages, quotes moving them along, owner, source and tags on
customers, deals on the customer page, and website enquiries arriving as leads."""
from datetime import date, timedelta

import pytest

from riyeser import create_app, ledger as L, crm
from riyeser.db import get_db, init_db, to_cents


def day(n):
    return (date.today() + timedelta(days=n)).isoformat()


@pytest.fixture
def app(tmp_path):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db")})
    with app.app_context():
        init_db("Pipe Co")
    return app


def login(app, user="admin", pw="admin"):
    c = app.test_client()
    c.post("/login", data={"username": user, "password": pw})
    return c


def add_user(app, name, preset):
    assert login(app).post("/users/save", data={"username": name, "password": "pw-staff1", "preset": preset,
                                                 "full_name": name.title()}).status_code == 302
    return login(app, name, "pw-staff1")


def one(app, sql, *args):
    with app.app_context():
        return get_db().execute(sql, args).fetchone()


def quote(app, cid, amount=500, status="quote", d=0):
    with app.app_context():
        db = get_db()
        acc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM accounts")}
        tc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM tax_codes")}
        qid = L.save_document(db, "sale", dict(contact_id=cid, date=day(d)),
                              [dict(description="Work", qty=1, unit_price=to_cents(amount), account_id=acc["4-2000"],
                                    tax_code_id=tc["GST"])], status)
        db.commit()
        return qid


def new_lead(c, **form):
    data = {"title": "Roof repair", "stage": "new", "source": "Referral"} | form
    return c.post("/crm/deal/new", data=data)


def test_new_lead_with_a_new_customer_lands_on_the_board(app):
    c = login(app)
    r = new_lead(c, new_name="Mele Tui", new_phone="777 1234", new_email="mele@example.com", value="1,200",
                 note="Leak over the garage.")
    assert r.status_code == 302
    cust = one(app, "SELECT * FROM contacts WHERE name='Mele Tui'")
    assert cust["kind"] == "customer" and cust["source"] == "Referral"
    d = one(app, "SELECT * FROM deals")
    assert d["contact_id"] == cust["id"] and d["value"] == 120000 and d["stage"] == "new"
    assert one(app, "SELECT note FROM contact_notes")["note"] == "Leak over the garage."
    page = c.get("/crm/pipeline").get_data(as_text=True)
    assert "Roof repair" in page and "Mele Tui" in page and "$1,200.00" in page and "<b>1</b> open deal worth" in page
    # the same person again is not a duplicate customer
    new_lead(c, new_name="mele tui", title="Gutters")
    assert one(app, "SELECT COUNT(*) n FROM contacts WHERE kind='customer'")["n"] == 1
    assert one(app, "SELECT COUNT(*) n FROM deals")["n"] == 2


def test_moving_stages_logs_a_note_and_lost_needs_a_reason(app):
    c = login(app)
    new_lead(c, new_name="Ana")
    did = one(app, "SELECT id FROM deals")["id"]
    c.post(f"/crm/deal/{did}/move", data={"stage": "contacted"})
    assert one(app, "SELECT stage FROM deals")["stage"] == "contacted"
    assert "moved to Contacted" in one(app, "SELECT note FROM contact_notes ORDER BY id DESC")["note"]
    r = c.post(f"/crm/deal/{did}", data={"title": "Roof repair", "stage": "lost"}, follow_redirects=True,
               headers={"Referer": f"/crm/deal/{did}"})
    assert "Say why it was lost" in r.get_data(as_text=True)
    assert one(app, "SELECT stage FROM deals")["stage"] == "contacted"
    c.post(f"/crm/deal/{did}", data={"title": "Roof repair", "stage": "lost", "lost_reason": "Cheaper quote"})
    d = one(app, "SELECT * FROM deals")
    assert d["stage"] == "lost" and d["lost_reason"] == "Cheaper quote" and d["closed_at"]


def test_quotes_move_their_deal(app):
    c = login(app)
    new_lead(c, new_name="Ben")
    cid = one(app, "SELECT id FROM contacts WHERE name='Ben'")["id"]
    did = one(app, "SELECT id FROM deals")["id"]
    old = quote(app, cid, 90, d=-3)              # made before the deal: not this deal's quote
    qid = quote(app, cid, 800)
    page = c.get("/crm/pipeline").get_data(as_text=True)
    d = one(app, "SELECT * FROM deals")
    assert d["quote_id"] == qid and d["stage"] == "quoted" and old != qid
    assert "$880.00" in page                      # no value typed: the quote's total (with GST)
    with app.app_context():
        db = get_db()
        db.execute("UPDATE documents SET quote_status='declined', quote_status_note='Too dear' WHERE id=?", (qid,))
        db.commit()
    c.get("/crm/pipeline")
    d = one(app, "SELECT * FROM deals")
    assert d["stage"] == "lost" and d["lost_reason"] == "Too dear"
    # a second deal, its quote made into an invoice: won
    new_lead(c, contact_id=cid, title="Deck")
    q2 = quote(app, cid, 300)
    with app.app_context():
        db = get_db()
        db.execute("UPDATE documents SET converted_to=? WHERE id=?", (old, q2))
        db.commit()
    c.get(f"/cards/view/{cid}")
    assert one(app, "SELECT stage FROM deals WHERE title='Deck'")["stage"] == "won"


def test_stalled_and_owner_filter(app):
    c = login(app)
    s = add_user(app, "sam", "sales")
    sam = one(app, "SELECT id FROM users WHERE username='sam'")["id"]
    new_lead(c, new_name="Old Lead", owner_id=str(sam))
    new_lead(c, new_name="Fresh Lead", title="Fence")
    with app.app_context():
        db = get_db()
        db.execute("UPDATE deals SET stage_at=datetime('now','localtime','-10 days'), created_at=datetime('now','localtime','-10 days')"
                   " WHERE title='Roof repair'")
        db.execute("UPDATE contact_notes SET created_at=datetime('now','localtime','-10 days')")
        db.commit()
    page = c.get("/crm/pipeline").get_data(as_text=True)
    assert "Stalled: nothing logged for 10 days" in page and "<b>1</b> stalled" in page
    mine = s.get("/crm/pipeline?owner=me").get_data(as_text=True)
    assert "Roof repair" in mine and "Fence" not in mine


def test_customer_form_saves_source_owner_and_tags_and_page_shows_deals(app):
    c = login(app)
    c.post("/cards/customer/new", data={"name": "Coral Cafe", "source": "Google", "tags": "VIP, vip , Strata",
                                        "owner_id": "1", "active": "1"})
    cust = one(app, "SELECT * FROM contacts WHERE name='Coral Cafe'")
    assert cust["source"] == "Google" and cust["tags"] == "VIP, Strata" and cust["owner_id"] == 1
    assert "Coral Cafe" in c.get("/cards/customer?q=strata").get_data(as_text=True)   # search finds tags
    new_lead(c, contact_id=str(cust["id"]), title="Coffee machine install")
    page = c.get(f"/cards/view/{cust['id']}").get_data(as_text=True)
    assert "Coffee machine install" in page and "Found you through Google" in page and "Tags: VIP, Strata" in page


def test_sales_staff_can_use_it_read_only_cant(app):
    s = add_user(app, "sam", "sales")
    assert new_lead(s, new_name="Via Sam").status_code == 302
    assert one(app, "SELECT COUNT(*) n FROM deals")["n"] == 1
    r = add_user(app, "rita", "readonly")
    assert r.get("/crm/pipeline").status_code == 200
    new_lead(r, new_name="Nope")
    assert one(app, "SELECT COUNT(*) n FROM deals")["n"] == 1


def test_clean_tags():
    assert crm.clean_tags(" a, B ,b,, c ") == "a, B, c"
    assert crm.clean_tags("") is None
