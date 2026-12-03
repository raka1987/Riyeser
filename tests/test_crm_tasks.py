"""Tasks: next steps assigned to people, one-tap logging (Called, Left a message, Visited, Emailed), the My tasks
page, next steps on deals, and who a follow-up is for on Today."""
from tests.test_crm_pipeline import app, login, add_user, one, new_lead, day   # noqa: F401 (app is a fixture)


def customer(app, name="Tasi Plumbing"):
    with app.app_context():
        from riyeser.db import get_db
        db = get_db()
        cid = db.execute("INSERT INTO contacts (kind, name, phone) VALUES ('customer',?,'777 0000')", (name,)).lastrowid
        db.commit()
        return cid


def test_one_tap_logging_needs_no_typing(app):
    c = login(app)
    cid = customer(app)
    c.post(f"/cards/view/{cid}/note", data={"kind": "call", "note": "", "date": day(0)})
    c.post(f"/cards/view/{cid}/note", data={"kind": "visit", "note": "Measured the bathroom", "date": day(0)})
    notes = one(app, "SELECT group_concat(note, '|') n FROM contact_notes")["n"].split("|")
    assert notes == ["Called.", "Visited: Measured the bathroom"]
    assert one(app, "SELECT kind FROM contact_notes WHERE note='Called.'")["kind"] == "call"
    # a bad kind is just a plain note, and a plain empty note is still refused
    c.post(f"/cards/view/{cid}/note", data={"kind": "hack", "note": "", "date": day(0)})
    assert one(app, "SELECT COUNT(*) n FROM contact_notes")["n"] == 2


def test_next_step_assigned_shows_on_their_tasks(app):
    a = login(app)
    s = add_user(app, "sam", "sales")
    sam = one(app, "SELECT id FROM users WHERE username='sam'")["id"]
    cid = customer(app)
    a.post(f"/cards/view/{cid}/note", data={"kind": "message", "date": day(0), "follow_up_on": day(-1),
                                            "assigned_to": str(sam)})
    a.post(f"/cards/view/{cid}/note", data={"note": "Send the price list", "date": day(0), "follow_up_on": day(3)})
    n = one(app, "SELECT * FROM contact_notes WHERE kind='message'")
    assert n["assigned_to"] == sam and n["user_id"] == 1
    mine = s.get("/crm/tasks").get_data(as_text=True)
    assert "Left a message." in mine and "was due" in mine and "Send the price list" not in mine
    admin = a.get("/crm/tasks").get_data(as_text=True)
    assert "Send the price list" in admin and "Left a message." not in admin
    everyone = a.get("/crm/tasks?who=all").get_data(as_text=True)
    assert "Send the price list" in everyone and "for Sam" in everyone
    # Today says who it's for when it isn't you
    assert "for Sam" in a.get("/").get_data(as_text=True)
    # Done from the task list goes back to it
    r = s.post(f"/cards/view/{cid}/note/{n['id']}/done", data={"back": "/crm/tasks?who=me"})
    assert r.headers["Location"].endswith("/crm/tasks?who=me")
    assert one(app, "SELECT done_at FROM contact_notes WHERE id=?", n["id"])["done_at"]
    # a back address to another site is ignored
    r = s.post(f"/cards/view/{cid}/note/{n['id']}/done", data={"back": "//evil.example.com"})
    assert "evil" not in r.headers["Location"]


def test_a_deal_next_step_shows_on_the_board(app):
    c = login(app)
    new_lead(c, new_name="Lua")
    did = one(app, "SELECT id, contact_id FROM deals")
    r = c.post(f"/cards/view/{did['contact_id']}/note", data={
        "kind": "visit", "note": "quote by Friday", "date": day(0), "follow_up_on": day(2), "deal_id": str(did["id"]),
        "back": f"/crm/deal/{did['id']}"})
    assert r.headers["Location"].endswith(f"/crm/deal/{did['id']}")
    assert one(app, "SELECT deal_id FROM contact_notes WHERE kind='visit'")["deal_id"] == did["id"]
    board = c.get("/crm/pipeline").get_data(as_text=True)
    assert f"Next: {day(2)} · Visited: quote by Friday" in board
    assert "Next step now:" in c.get(f"/crm/deal/{did['id']}").get_data(as_text=True)
    # a deal of another customer can't be borrowed
    other = customer(app, "Someone Else")
    c.post(f"/cards/view/{other}/note", data={"note": "x", "date": day(0), "deal_id": str(did["id"])})
    assert one(app, "SELECT deal_id FROM contact_notes WHERE note='x'")["deal_id"] is None
