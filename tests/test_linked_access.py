"""Programs follow each person's profile in Riyeser Central → People, when linked (step 2 of people, codes and access).
A local user matched to a Riyeser person ("Riyeser person" on Users & roles) gets the programs and levels set there;
a program not ticked for them can't be signed in to. Not linked, or not matched: nothing changes (standalone)."""
import json

import pytest
from werkzeug.security import generate_password_hash

from riyeser import create_app, perms
from riyeser.db import get_db, init_db

FULL_SALES = {"sales": 3, "stock": 1}


def _setup(tmp_path, monkeypatch, edition="pos", linked=True, people=None):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    monkeypatch.setenv("APPDATA", str(tmp_path / "Roaming"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "Local"))
    rd = tmp_path / "Roaming" / "Riyeser"
    rd.mkdir(parents=True)
    (rd / "company.json").write_text(json.dumps({"name": "Demo Cafe", "mode": "online" if linked else "local", "workspace_id": "w1",
                                                 "company_code": "RIY-DEMO-01" if linked else ""}))
    (rd / "people.json").write_text(json.dumps({"ws": "w1", "at": "2026-11-29T01:00:00Z", "people": people if people is not None else [
        {"id": "p-owner", "name": "Demo Owner", "role": "owner", "job": "manager"},
        {"id": "p-sam", "name": "Sam Cashier", "role": "member", "job": "sales", "programs": ["pos", "invoices"], "levels": FULL_SALES, "code": "JOIN-4K7P-AB2C"},
        {"id": "p-lee", "name": "Lee Books", "role": "member", "job": "bookkeeper", "programs": ["accounting"], "levels": {"accounts": 3}},
        {"id": "p-kim", "name": "Kim New", "role": "member", "job": "staff", "programs": None, "levels": None}]}))
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    with app.app_context():
        init_db("Demo Cafe", "demo-pass1")
        db = get_db()
        for u, person in (("sam", "p-sam"), ("lee", "p-lee"), ("kim", "p-kim"), ("solo", None)):
            db.execute("INSERT INTO users (username, password_hash, full_name, role, perms, riyeser_person) VALUES (?,?,?,?,?,?)",
                       (u, generate_password_hash("staff-pass1"), u.title(), "accountant", json.dumps({"sales": 2, "payroll": 3}), person))
        db.commit()
    return app


def _levels(app, username):
    from flask import g
    with app.test_request_context():
        u = get_db().execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
        g.user = u
        return perms.levels_for(u)


def test_a_matched_person_gets_the_levels_set_in_central(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    L = _levels(app, "sam")
    assert L["sales"] == 3 and L["stock"] == 1 and L["payroll"] == 0, "Central's levels; areas not set there are Hidden"


def test_levels_not_set_in_central_leave_the_program_deciding(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    assert _levels(app, "kim")["sales"] == 2 and _levels(app, "kim")["payroll"] == 3


def test_not_matched_or_not_linked_changes_nothing(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    assert _levels(app, "solo")["payroll"] == 3
    app2 = _setup(tmp_path / "b", monkeypatch, linked=False)
    assert _levels(app2, "sam")["payroll"] == 3 and _levels(app2, "sam")["sales"] == 2, "standalone: as it always was"


def test_another_business_people_file_is_ignored(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    rd = tmp_path / "Roaming" / "Riyeser"
    d = json.loads((rd / "people.json").read_text()); d["ws"] = "someone-else"; (rd / "people.json").write_text(json.dumps(d))
    assert _levels(app, "sam")["payroll"] == 3


def test_a_program_not_ticked_for_them_cant_be_signed_in_to(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch, edition="pos")
    c = app.test_client()
    r = c.post("/login", data={"username": "lee", "password": "staff-pass1"})
    assert r.status_code == 403
    assert "Riyeser POS isn&#39;t ticked for Lee Books on riyeser.com/account (Management → People)" in r.get_data(as_text=True)
    assert all(v == 0 for v in _levels(app, "lee").values())
    assert c.post("/login", data={"username": "sam", "password": "staff-pass1"}).status_code == 302


def test_a_damaged_people_file_never_locks_anyone_out(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    (tmp_path / "Roaming" / "Riyeser" / "people.json").write_text("{not json")
    assert _levels(app, "sam")["payroll"] == 3
    (tmp_path / "Roaming" / "Riyeser" / "people.json").write_text(json.dumps({"ws": "w1", "people": [
        {"id": "p-sam", "name": "Sam", "programs": "pos", "levels": {"sales": "9", "hack": 3, "stock": True}}]}))
    L = _levels(app, "sam")
    assert L["sales"] == 0 and L["stock"] == 0, "only real levels count; nothing raised to more than was set"


def _admin(app):
    c = app.test_client()
    assert c.post("/login", data={"username": "admin", "password": "demo-pass1"}).status_code == 302
    return c


def test_users_page_matches_users_to_riyeser_people_and_says_where_access_is_set(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    c = _admin(app)
    page = c.get("/users").get_data(as_text=True)
    assert "Linked to your business in Riyeser." in page and "Open riyeser.com/account" in page
    assert 'name="riyeser_person"' in page and "Sam Cashier" in page
    assert "Set on riyeser.com/account (Management → People)</b> for Sam Cashier (joined with code JOIN-4K7P-AB2C)" in page
    assert "It isn’t ticked for Lee Books" in page
    assert "hasn’t set their access yet" in page   # Kim


def test_users_page_standalone_has_no_riyeser_person(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch, linked=False)
    page = _admin(app).get("/users").get_data(as_text=True)
    assert 'name="riyeser_person"' not in page and "Linked to your business" not in page


def test_matching_saves_only_people_of_this_business_once_each_and_keeps_local_access(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    c = _admin(app)
    with app.app_context():
        solo = get_db().execute("SELECT id FROM users WHERE username='solo'").fetchone()["id"]
    form = {"id": solo, "role": "accountant", "active": "1", "full_name": "Solo", "perm_sales": "2", "perm_payroll": "3"}
    r = c.post("/users/save", data={**form, "riyeser_person": "p-nobody"}, follow_redirects=True)
    assert "Choose a person from your business" in r.get_data(as_text=True)
    r = c.post("/users/save", data={**form, "riyeser_person": "p-sam"}, follow_redirects=True)
    assert "already matched to another user" in r.get_data(as_text=True)
    c.post("/users/save", data={**form, "riyeser_person": "p-owner"})
    with app.app_context():
        row = get_db().execute("SELECT riyeser_person, perms FROM users WHERE id=?", (solo,)).fetchone()
        assert row["riyeser_person"] == "p-owner"
        assert json.loads(row["perms"])["payroll"] == 3
        assert get_db().execute("SELECT 1 FROM audit_log WHERE action='riyeser_person' AND details LIKE '%matched to Demo Owner%'").fetchone()
    assert all(v == 3 for v in _levels(app, "solo").values()), "the business owner: everything"
    # saving someone whose access Central sets keeps what was here (the grid is read-only)
    with app.app_context():
        sam = get_db().execute("SELECT id FROM users WHERE username='sam'").fetchone()["id"]
    c.post("/users/save", data={"id": sam, "role": "accountant", "active": "1", "full_name": "Sam", "riyeser_person": "p-sam"})
    with app.app_context():
        assert json.loads(get_db().execute("SELECT perms FROM users WHERE id=?", (sam,)).fetchone()["perms"]) == {"sales": 2, "payroll": 3}
    c.post("/users/save", data={**form, "riyeser_person": ""})
    with app.app_context():
        assert get_db().execute("SELECT riyeser_person FROM users WHERE id=?", (solo,)).fetchone()[0] is None
