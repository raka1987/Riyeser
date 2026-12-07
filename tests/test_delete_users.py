"""Delete a user (owner, 7 Dec 2026: "still no option to delete users, just has a tick button"), and one email per user
(two users shared roslyn@… in their screenshot). Synthetic data only."""
from html import unescape

from tests.test_pos_p51_fixtures import nz, q  # noqa: F401


def _add(c, username, email=None, preset="readonly"):
    return c.post("/users/save", data={"username": username, "password": "Long-enough-pass-1", "full_name": username.title(),
                                       "email": email or "", "preset": preset})


def _id(nz, username):
    r = q(nz, "SELECT id FROM users WHERE username=?", username)
    return r[0][0] if r else None


def test_a_user_with_nothing_on_record_is_deleted(nz):
    a = nz["admin"]
    assert _add(a, "mere", "mere@example.test").status_code == 302
    uid = _id(nz, "mere")
    page = a.get(f"/users/{uid}/delete").get_data(as_text=True)
    assert "hasn't done anything in these books yet" in page and "Delete Mere" in page
    assert a.post(f"/users/{uid}/delete").status_code == 302
    assert _id(nz, "mere") is None
    assert q(nz, "SELECT action FROM audit_log WHERE action='delete_user'")
    _add(a, "kai")
    page = a.get("/users").get_data(as_text=True)
    assert f'href="/users/{_id(nz, "kai")}/delete"' in page and ">Delete user</a>" in page


def test_a_user_with_history_is_removed_and_can_come_back(nz):
    a = nz["admin"]
    _add(a, "sam", "sam@example.test")
    uid = _id(nz, "sam")
    app = nz["app"]
    with app.app_context():   # Sam did something: an audit entry of their own
        from riyeser.db import get_db
        db = get_db()
        db.execute("INSERT INTO audit_log (user_id, action, details) VALUES (?, 'login', '')", (uid,))
        db.commit()
    page = a.get(f"/users/{uid}/delete").get_data(as_text=True)
    assert "on record, so they're" in page and "removed from the list" in page and "Remove Sam" in page
    assert a.post(f"/users/{uid}/delete").status_code == 302
    row = q(nz, "SELECT username, email, active, removed_username, removed_email FROM users WHERE id=?", uid)[0]
    assert tuple(row) == (f"sam~removed{uid}", None, 0, "sam", "sam@example.test")
    users = a.get("/users").get_data(as_text=True)
    assert "Save sam~removed" not in users and "Removed users" in users
    # the username and email are free for someone new
    assert _add(a, "sam", "sam@example.test").status_code == 302
    new_id = _id(nz, "sam")
    assert new_id and new_id != uid
    # restore: back on the list (inactive), under a free name; the email is taken now, so it's left empty
    assert a.post(f"/users/{uid}/restore").status_code == 302
    back = q(nz, "SELECT username, email, active, removed_at FROM users WHERE id=?", uid)[0]
    assert tuple(back) == ("sam2", None, 0, None)


def test_never_yourself_nor_the_last_administrator(nz):
    a = nz["admin"]
    me = _id(nz, "admin")
    page = unescape(a.get(f"/users/{me}/delete").get_data(as_text=True))
    assert "You can't delete yourself" in page
    a.post(f"/users/{me}/delete")
    assert _id(nz, "admin") == me
    assert f'/users/{me}/delete' not in a.get("/users").get_data(as_text=True)   # no button on your own card


def test_one_email_per_user(nz):
    a = nz["admin"]
    assert _add(a, "roslyn", "roslyn@example.test", preset="admin").status_code == 302
    r = _add(a, "test", "Roslyn@example.test")
    assert r.status_code == 302 and _id(nz, "test") is None
    page = unescape(a.get("/users").get_data(as_text=True))
    assert "is already Roslyn's email here" in page
    # an existing pair (from before this rule) is pointed out on the page
    app = nz["app"]
    with app.app_context():
        from riyeser.db import get_db
        db = get_db()
        db.execute("INSERT INTO users (username, password_hash, full_name, role, email) VALUES ('old', 'x', 'Old', 'viewer', 'roslyn@example.test')")
        db.commit()
    page = a.get("/users").get_data(as_text=True)
    assert "share the email roslyn@example.test" in page


def test_never_the_business_owners_riyeser_account(nz, monkeypatch):
    a = nz["admin"]
    _add(a, "rose", "rose@example.test", preset="admin")
    uid = _id(nz, "rose")
    import riyeser.linked as L
    monkeypatch.setattr(L, "access_for", lambda u, people=None: {"owner": True, "allowed": True, "levels": None, "person": {}}
                        if u["username"] == "rose" else None)
    page = unescape(a.get(f"/users/{uid}/delete").get_data(as_text=True))
    assert "the business owner's Riyeser account" in page
    a.post(f"/users/{uid}/delete")
    assert _id(nz, "rose") == uid
