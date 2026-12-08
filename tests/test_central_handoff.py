"""Opening a program from Riyeser Central signs in the person signed in to Central (owner, 7 Dec 2026: "when they click
POS it asks them to sign in again"). One use, 60 seconds, this PC only, the same business, an active user already
matched to that person, a program ticked for them; never a password, never a new user. Anything else: the sign-in screen."""
import hashlib
import json
import time

from werkzeug.security import generate_password_hash

from riyeser import create_app, handoff
from riyeser.db import get_db, init_db
from riyeser.desktop import first_path

WS = "w1"
LOCAL = {"REMOTE_ADDR": "127.0.0.1"}


def _setup(tmp_path, monkeypatch, edition="pos"):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    monkeypatch.setenv("APPDATA", str(tmp_path / "Roaming"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "Local"))
    rd = tmp_path / "Roaming" / "Riyeser"
    rd.mkdir(parents=True)
    (rd / "company.json").write_text(json.dumps({"name": "Demo Cafe", "mode": "online", "workspace_id": WS, "company_code": "RIY-DEMO-01"}))
    (rd / "people.json").write_text(json.dumps({"ws": WS, "at": "2026-12-07T01:00:00Z", "people": [
        {"id": "p-sam", "name": "Sam Cashier", "role": "member", "job": "sales", "programs": ["pos", "invoices"], "levels": {"sales": 3}},
        {"id": "p-lee", "name": "Lee Books", "role": "member", "job": "bookkeeper", "programs": ["accounting"], "levels": {"accounts": 3}},
        {"id": "p-gone", "name": "Gone Away", "role": "member", "job": "sales", "programs": ["pos"], "levels": {"sales": 3}}]}))
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    with app.app_context():
        init_db("Demo Cafe", "demo-pass1")
        db = get_db()
        for u, person, active in (("sam", "p-sam", 1), ("lee", "p-lee", 1), ("gone", "p-gone", 0)):
            db.execute("INSERT INTO users (username, password_hash, full_name, role, perms, riyeser_person, active) VALUES (?,?,?,?,?,?,?)",
                       (u, generate_password_hash("staff-pass1"), u.title(), "accountant", json.dumps({"sales": 2}), person, active))
        db.commit()
    return app


def _give(tmp_path, token="tok-" + "a" * 60, person="p-sam", ws=WS, program="pos", expires_in=60):
    """What Riyeser Central writes (desktop/src/central/handoff.js)."""
    d = tmp_path / "Roaming" / "Riyeser" / "handoff"
    d.mkdir(parents=True, exist_ok=True)
    (d / f"{program}.json").write_text(json.dumps({"v": 1, "program": program, "token_sha256": hashlib.sha256(token.encode()).hexdigest(),
                                                   "user_id": person, "email": f"{person}@cafe.test", "workspace_id": ws,
                                                   "expires_at": time.time() + expires_in}))
    return token


def _hashes(app):
    with app.app_context():
        return {r["username"]: r["password_hash"] for r in get_db().execute("SELECT username, password_hash FROM users")}


def _signed_in(c):
    r = c.get("/", environ_base=LOCAL)
    return r.status_code == 200 or (r.status_code == 302 and "/login" not in r.headers["Location"])


def test_opened_from_central_signs_in_that_person(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    before = _hashes(app)
    c = app.test_client()
    r = c.get("/account/handoff", query_string={"t": _give(tmp_path), "next": "/pos/"}, environ_base=LOCAL)
    assert r.status_code == 302 and r.headers["Location"].endswith("/pos/")
    with c.session_transaction() as s:
        uid = s.get("uid")
    with app.app_context():
        db = get_db()
        assert db.execute("SELECT username FROM users WHERE id=?", (uid,)).fetchone()["username"] == "sam"
        assert db.execute("SELECT action, details FROM audit_log ORDER BY id DESC LIMIT 1").fetchone()["action"] == "login_riyeser_central"
    assert _signed_in(c)
    assert _hashes(app) == before, "no password is set or changed"
    assert not (tmp_path / "Roaming" / "Riyeser" / "handoff" / "pos.json").exists(), "the file is gone after use"


def test_it_works_once(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    t = _give(tmp_path)
    assert app.test_client().get("/account/handoff", query_string={"t": t}, environ_base=LOCAL).status_code == 302
    c = app.test_client()
    r = c.get("/account/handoff", query_string={"t": t}, environ_base=LOCAL)
    assert "/login" in r.headers["Location"] and not _signed_in(c)


def test_refused_quietly_to_the_sign_in_screen(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    cases = [
        ("expired", dict(expires_in=-1), {}),
        ("too far ahead to be Central's", dict(expires_in=3600), {}),
        ("another business", dict(ws="someone-else"), {}),
        ("not a user here", dict(person="p-nobody"), {}),
        ("user no longer active", dict(person="p-gone"), {}),
        ("program not ticked for them", dict(person="p-lee"), {}),
        ("another program's hand-off", dict(program="invoices"), {}),
        ("not from this PC", dict(), {"REMOTE_ADDR": "192.168.1.20"}),
    ]
    for why, give, env in cases:
        t = _give(tmp_path, **give)
        c = app.test_client()
        r = c.get("/account/handoff", query_string={"t": t, "next": "/pos/"}, environ_base=env or LOCAL)
        assert r.status_code == 302 and "/login" in r.headers["Location"], why
        assert not _signed_in(c), why
        for f in (tmp_path / "Roaming" / "Riyeser" / "handoff").glob("*.json"):
            f.unlink()


def test_a_wrong_token_is_refused_and_uses_up_the_hand_off(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    t = _give(tmp_path)
    c = app.test_client()
    r = c.get("/account/handoff", query_string={"t": "tok-" + "b" * 60}, environ_base=LOCAL)
    assert "/login" in r.headers["Location"] and not _signed_in(c)
    r = c.get("/account/handoff", query_string={"t": t}, environ_base=LOCAL)
    assert "/login" in r.headers["Location"], "one try only, right or wrong"


def test_not_linked_to_a_business_never_signs_in(tmp_path, monkeypatch):
    app = _setup(tmp_path, monkeypatch)
    (tmp_path / "Roaming" / "Riyeser" / "company.json").write_text(json.dumps({"name": "Demo Cafe", "mode": "local"}))
    c = app.test_client()
    r = c.get("/account/handoff", query_string={"t": _give(tmp_path)}, environ_base=LOCAL)
    assert "/login" in r.headers["Location"] and not _signed_in(c)


def test_the_token_is_taken_out_of_the_environment_and_opens_the_window_there():
    env = {"RIYESER_HANDOFF": "abc123", "PATH": "x"}
    assert handoff.take_token(env) == "abc123" and "RIYESER_HANDOFF" not in env
    assert handoff.take_token(env) == ""
    assert first_path("pos", "abc123") == "/account/handoff?t=abc123&next=%2Fpos%2F"
    assert first_path("", "abc123") == "/account/handoff?t=abc123"
    assert first_path("pos", "") == "/pos/" and first_path(None, "") == ""


def test_someone_already_signed_in_is_never_signed_out_by_a_hand_off_that_fails(tmp_path, monkeypatch):
    """The packaged-program check visits every screen while signed in, /account/handoff included: a missing or wrong
    hand-off must leave a signed-in person signed in (it used to send them to the sign-in screen)."""
    app = _setup(tmp_path, monkeypatch)
    c = app.test_client()
    assert c.get("/account/handoff", query_string={"t": _give(tmp_path), "next": "/pos/"}, environ_base=LOCAL).status_code == 302
    assert _signed_in(c)
    for args in ({}, {"t": "wrong", "next": "/pos/"}, {"next": "//evil.test/"}):
        r = c.get("/account/handoff", query_string=args, environ_base=LOCAL)
        assert r.status_code == 302 and "/login" not in r.headers["Location"] and "evil" not in r.headers["Location"]
        assert _signed_in(c)
