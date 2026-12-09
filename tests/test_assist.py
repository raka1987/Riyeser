"""AI writing help (riyeser/assist.py): off by default, needs the PC's signed licence, rewrites a follow-up email for
the person to check, sums up a customer, and falls back to the business's own wording when anything goes wrong."""
import json

import pytest

from riyeser import assist
from riyeser.db import get_db
from tests.test_crm_pipeline import app, login, add_user, one, quote, day   # noqa: F401 (app is a fixture)

ENVELOPE = {"licence": {"workspace_id": "w"}, "issued_at": "x", "expires_at": "y", "workspace_id": "w",
            "device_id": None, "sig": "abc"}


@pytest.fixture
def online(tmp_path, monkeypatch):
    """A licence.json with a signed licence, and a pretend Riyeser online that records what it was sent."""
    lic = tmp_path / "licence.json"
    lic.write_text(json.dumps({"online": {"signed": ENVELOPE}}))
    monkeypatch.setattr(assist.licence, "licence_file", lambda: str(lic))
    sent = []

    def fake(body):
        sent.append(body)
        if body["task"] == "draft":
            return {"text": "Subject: Your roof quote\n\nHi Ana, just checking in on your quote.", "used": 1, "cap": 1000}
        return {"text": "- Buys roofing work\n- Owes $110.00", "used": 2, "cap": 1000}
    monkeypatch.setattr(assist, "transport", fake)
    return sent


def setup(app):
    with app.app_context():
        db = get_db()
        cid = db.execute("INSERT INTO contacts (kind, name, email) VALUES ('customer','Ana Roofing','ana@example.com')"
                         ).lastrowid
        db.execute("INSERT INTO contact_notes (contact_id, date, note) VALUES (?,?,?)", (cid, day(-2), "Called, busy"))
        db.commit()
    qid = quote(app, cid, 500, d=-4)
    return cid, f"quote_chase:{qid}:3"


def switch_on(app):
    with app.app_context():
        db = get_db()
        db.execute("UPDATE company SET ai_on=1 WHERE id=1")
        db.commit()


def test_off_by_default_and_only_setup_can_switch_it_on(app, online):
    cid, key = setup(app)
    c = login(app)
    page = c.get(f"/follow-ups/email?key={key}").get_data(as_text=True)
    assert "Rewrite with AI" not in page and "Switch on AI writing help" in page
    s = add_user(app, "sam", "sales")
    s.post("/follow-ups/ai", data={"on": "1"})
    assert one(app, "SELECT ai_on FROM company")["ai_on"] == 0
    assert "What is sent" in c.get("/follow-ups/ai").get_data(as_text=True)
    c.post("/follow-ups/ai", data={"on": "1"})
    assert one(app, "SELECT ai_on FROM company")["ai_on"] == 1
    assert "Rewrite with AI" in c.get(f"/follow-ups/email?key={key}").get_data(as_text=True)


def test_rewrite_fills_the_form_and_sends_nothing(app, online):
    cid, key = setup(app)
    switch_on(app)
    c = login(app)
    page = c.post("/follow-ups/email/ai", data={"key": key, "to": "ana@example.com", "subject": "Following up",
                                                "message": "Hello Ana", "tone": "short"}).get_data(as_text=True)
    assert 'value="Your roof quote"' in page and "Hi Ana, just checking in on your quote." in page
    assert "Read it through" in page
    body = online[0]
    assert body["licence"] == ENVELOPE and body["task"] == "draft" and body["input"]["tone"] == "short"
    assert "Called, busy" in body["input"]["history"] and "Quote" in body["input"]["history"]
    assert "No answer yet" in body["input"]["why"]
    with app.app_context():   # nothing was emailed or noted
        db = get_db()
        assert db.execute("SELECT COUNT(*) FROM contact_notes").fetchone()[0] == 1


def test_errors_keep_the_email_as_it_was(app, online, monkeypatch):
    cid, key = setup(app)
    switch_on(app)

    def down(body):
        raise assist.AssistError("AI writing help needs the internet. Check the connection, or send it as it is.")
    monkeypatch.setattr(assist, "transport", down)
    page = login(app).post("/follow-ups/email/ai", data={"key": key, "to": "ana@example.com", "subject": "Mine",
                                                         "message": "My words"}).get_data(as_text=True)
    assert "needs the internet" in page and 'value="Mine"' in page and "My words" in page


def test_no_signed_licence_no_request(app, online, monkeypatch, tmp_path):
    cid, key = setup(app)
    switch_on(app)
    monkeypatch.setattr(assist.licence, "licence_file", lambda: str(tmp_path / "none.json"))
    page = login(app).get(f"/follow-ups/email?key={key}").get_data(as_text=True)
    assert "Rewrite with AI" not in page and "sign in with your Riyeser account" in page
    with app.app_context():
        with pytest.raises(assist.AssistError):
            assist.ask(get_db(), "draft", {})
    assert online == []


def test_customer_summary_is_kept_on_their_page(app, online):
    cid, _ = setup(app)
    switch_on(app)
    c = login(app)
    assert "Sum up with AI" in c.get(f"/cards/view/{cid}").get_data(as_text=True)
    c.post(f"/cards/view/{cid}/summary")
    page = c.get(f"/cards/view/{cid}").get_data(as_text=True)
    assert "- Buys roofing work" in page and "Written by AI writing help" in page and "Sum up again" in page
    sent = online[-1]
    assert sent["task"] == "summary" and "owes" in sent["input"]["figures"] and sent["input"]["customer"] == "Ana Roofing"


def test_split_draft():
    assert assist.split_draft("Subject: A\n\nB\nC") == ("A", "B\nC")
    assert assist.split_draft("Just words") == (None, "Just words")
