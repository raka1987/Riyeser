"""Sign in with a Riyeser account in the program itself, without Riyeser Central (owner, 4 Dec 2026): online and
offline, linking the PC, two-step codes, several businesses, a new install, "Remember me", and never a way in for an
account that isn't in this PC's business. Against a pretend Riyeser Online on this computer."""
import base64
import html
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import pytest

from riyeser import account, create_app
from riyeser import password_reset as pr
from riyeser.db import get_db, init_db

WS, WS2 = "11111111-2222-3333-4444-555555555555", "99999999-8888-7777-6666-555555555555"
BIZ = {"id": WS, "name": "Alamode Fiji", "company_code": "RIY-H3SV-EF", "legal_name": "", "tax_number": "", "address": "",
       "phone": "", "email": "", "country": "Fiji"}
BIZ2 = {**BIZ, "id": WS2, "name": "Second Shop", "company_code": "RIY-2222-22"}
ACCOUNTS = {
    "owner@biz.test": {"pw": "ownerpass1", "id": "u-owner", "name": "Angela Devi", "member": [(BIZ, "owner")]},
    "cashier@biz.test": {"pw": "cashpass12", "id": "u-cash", "name": "Sam Cashier", "member": [(BIZ, "member")]},
    "mfa@biz.test": {"pw": "mfapass123", "id": "u-mfa", "name": "Mo Factor", "factor": "f-1", "member": [(BIZ, "admin")]},
    "two@biz.test": {"pw": "twopass123", "id": "u-two", "name": "Two Biz", "member": [(BIZ, "owner"), (BIZ2, "owner")]},
    "nobiz@biz.test": {"pw": "nobizpass1", "id": "u-none", "name": "No One", "member": []},
    "other@biz.test": {"pw": "otherpass1", "id": "u-other", "name": "Someone Else", "member": [(BIZ2, "owner")]},
}
CALLS = []
STATE = {"down": False, "two_step_off": False}


def jwt(o):
    return "h." + base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip("=") + ".s"


class FakeOnline(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def _send(self, code, o):
        body = json.dumps(o).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _who(self):
        tok = (self.headers.get("Authorization") or "").replace("Bearer ", "")
        try:
            p = tok.split(".")[1]
            return json.loads(base64.urlsafe_b64decode(p + "=" * (-len(p) % 4)))
        except (IndexError, ValueError):
            return None

    def do_GET(self):
        self._handle()

    def do_POST(self):
        self._handle()

    def _handle(self):
        n = int(self.headers.get("Content-Length") or 0)
        b = json.loads(self.rfile.read(n) or b"{}") if n else {}
        u = urlparse(self.path)
        q = parse_qs(u.query)
        if STATE["down"]:
            return self._send(503, {"message": "down"})
        CALLS.append((u.path, b))
        who = self._who()
        acct = next((a for a in ACCOUNTS.values() if who and a["id"] == who["sub"]), None)
        if u.path == "/auth/v1/token":
            a = ACCOUNTS.get(b.get("email"))
            if not a or a["pw"] != b.get("password"):
                return self._send(400, {"error": "invalid_grant", "error_description": "Invalid login credentials"})
            f = [{"id": a["factor"], "factor_type": "totp", "status": "verified"}] if a.get("factor") else []
            return self._send(200, {"access_token": jwt({"sub": a["id"], "aal": "aal1"}), "user": {"id": a["id"], "factors": f}})
        if u.path.startswith("/auth/v1/factors/") and who:
            if u.path.endswith("/challenge"):
                return self._send(200, {"id": "ch-1"})
            if b.get("code") != "246810":
                return self._send(422, {"msg": "Invalid TOTP code entered"})
            return self._send(200, {"access_token": jwt({"sub": who["sub"], "aal": "aal2"})})
        if u.path == "/rest/v1/rpc/two_step_required":   # the customers' two-step switch (owner, 7 Dec 2026)
            return self._send(200, not STATE["two_step_off"]) if STATE["two_step_off"] else self._send(404, {"message": "not found"})
        if not acct:
            return self._send(401, {"message": "JWT expired"})
        if acct.get("factor") and who.get("aal") != "aal2" and not STATE["two_step_off"]:
            return self._send(200, [])   # row rules: nothing until the two-step code
        if u.path == "/rest/v1/members" and "user_id" in q:
            return self._send(200, [{"role": r, "job_role": "", "display_name": acct["name"], "workspaces": w} for w, r in acct["member"]])
        if u.path == "/rest/v1/members" and "workspace_id" in q:
            ws = q["workspace_id"][0].replace("eq.", "", 1)
            rows = [{"user_id": a["id"], "display_name": a["name"], "role": r, "job_role": "", "joined_at": "2026-12-04",
                     "programs": None, "levels": None, "joined_with": ""} for a in ACCOUNTS.values() for w, r in a["member"] if w["id"] == ws]
            return self._send(200, rows)
        if u.path == "/rest/v1/rpc/link_device":
            return self._send(200, None)
        if u.path == "/functions/v1/licence":
            return self._send(404, {"message": "not switched on"})
        if u.path == "/rest/v1/rpc/company_licence":
            return self._send(200, {"workspace_id": b["ws"], "company_code": "RIY-H3SV-EF", "modules": {"pos": {"active": True, "status": "paid"}}})
        self._send(404, {"message": "not found"})


@pytest.fixture(scope="module")
def online_url():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), FakeOnline)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{srv.server_address[1]}"
    srv.shutdown()


@pytest.fixture(autouse=True)
def env(monkeypatch, online_url):
    monkeypatch.setenv("RIYESER_ONLINE_URL", online_url)
    monkeypatch.setenv("RIYESER_ONLINE_KEY", "test-key")
    STATE["down"] = False
    STATE["two_step_off"] = False
    CALLS.clear()


def make_app(tmp_path, create=True):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    if create:
        with app.app_context():
            init_db("Co", "admin-pass1")
            from riyeser.db import migrate
            migrate(get_db())
            get_db().commit()
    return app


def rdir(tmp_path):
    return tmp_path / "_appdata" / "Riyeser"


def users(app):
    with app.app_context():
        return {r["email"]: dict(r) for r in get_db().execute("SELECT * FROM users WHERE email IS NOT NULL")}


def confirmed(c, r):
    """An unlinked PC asks "Whose PC is this?" first (7 Dec 2026): answer yes."""
    if r.status_code == 200 and "/account/confirm" in r.get_data(as_text=True):
        return c.post("/account/confirm", data={"answer": "yes"})
    return r


def sign_in(c, email, pw, remember=False):
    return confirmed(c, c.post("/login", data={"username": email, "password": pw, **({"remember": "1"} if remember else {})}))


# ---------------------------------------------------------------- online
def test_owner_signs_in_with_email_and_this_pc_is_linked(tmp_path):
    app = make_app(tmp_path)
    c = app.test_client()
    r = sign_in(c, "owner@biz.test", "ownerpass1")
    assert r.status_code == 302 and "/login" not in r.headers["Location"]
    comp = json.loads((rdir(tmp_path) / "company.json").read_text())
    assert comp["mode"] == "online" and comp["workspace_id"] == WS and comp["name"] == "Alamode Fiji"
    assert json.loads((rdir(tmp_path) / "device.json").read_text())["id"]
    assert json.loads((rdir(tmp_path) / "licence.json").read_text())["online"]["modules"]["pos"]["status"] == "paid"
    ppl = json.loads((rdir(tmp_path) / "people.json").read_text())
    assert ppl["ws"] == WS and {p["id"] for p in ppl["people"]} >= {"u-owner", "u-cash"}
    u = users(app)["owner@biz.test"]
    assert u["riyeser_person"] == "u-owner" and u["role"] == "admin" and u["full_name"] == "Angela Devi"
    assert any(p == "/rest/v1/rpc/link_device" for p, _ in CALLS)


def test_a_staff_member_gets_their_own_user_not_admin(tmp_path):
    app = make_app(tmp_path)
    assert sign_in(app.test_client(), "owner@biz.test", "ownerpass1").status_code == 302
    assert sign_in(app.test_client(), "cashier@biz.test", "cashpass12").status_code == 302
    u = users(app)["cashier@biz.test"]
    assert u["role"] != "admin" and u["riyeser_person"] == "u-cash" and u["username"] != "admin"


def test_wrong_riyeser_password_is_refused_and_never_tried_offline(tmp_path):
    app = make_app(tmp_path)
    assert sign_in(app.test_client(), "owner@biz.test", "ownerpass1").status_code == 302
    r = sign_in(app.test_client(), "owner@biz.test", "not-it-123")
    assert r.status_code == 401 and "isn't right" in r.get_data(as_text=True).replace('&#39;', "'")


def test_an_account_outside_this_pcs_business_is_refused(tmp_path):
    app = make_app(tmp_path)
    assert sign_in(app.test_client(), "owner@biz.test", "ownerpass1").status_code == 302   # links to Alamode Fiji
    r = sign_in(app.test_client(), "other@biz.test", "otherpass1")
    assert r.status_code == 403 and "isn't in Alamode Fiji" in r.get_data(as_text=True).replace('&#39;', "'")
    assert "other@biz.test" not in users(app)
    assert json.loads((rdir(tmp_path) / "company.json").read_text())["workspace_id"] == WS   # still linked to the first


def test_no_business_yet_says_what_to_do(tmp_path):
    app = make_app(tmp_path)
    r = sign_in(app.test_client(), "nobiz@biz.test", "nobizpass1")
    assert r.status_code == 200 and "isn't in a business yet" in r.get_data(as_text=True).replace('&#39;', "'")
    assert not (rdir(tmp_path) / "company.json").exists()


def test_several_businesses_choose_one(tmp_path):
    app = make_app(tmp_path)
    c = app.test_client()
    r = sign_in(c, "two@biz.test", "twopass123")
    page = r.get_data(as_text=True).replace('&#39;', "'")
    assert "Alamode Fiji" in page and "Second Shop" in page and not (rdir(tmp_path) / "company.json").exists()
    assert c.post("/account/choose", data={"ws": "not-mine"}).status_code == 400
    r = confirmed(c, c.post("/account/choose", data={"ws": WS2}))
    assert r.status_code == 302 and json.loads((rdir(tmp_path) / "company.json").read_text())["workspace_id"] == WS2


def test_two_step_code_is_needed(tmp_path):
    app = make_app(tmp_path)
    c = app.test_client()
    r = sign_in(c, "mfa@biz.test", "mfapass123")
    assert "authenticator app" in r.get_data(as_text=True).replace('&#39;', "'") and "mfa@biz.test" not in users(app)
    assert c.post("/account/code", data={"code": "111111"}).status_code == 401
    r = confirmed(c, c.post("/account/code", data={"code": "246810"}))
    assert r.status_code == 302 and users(app)["mfa@biz.test"]["role"] == "admin"


def test_two_step_off_for_customers_no_code_asked(tmp_path):
    # owner, 7 Dec 2026: Riyeser's switch says customers' two-step sign-in is off -> the password is enough, even with an app
    STATE["two_step_off"] = True
    app = make_app(tmp_path)
    c = app.test_client()
    r = sign_in(c, "mfa@biz.test", "mfapass123")
    assert r.status_code == 302 and "/login" not in r.headers["Location"]
    assert users(app)["mfa@biz.test"]["role"] == "admin"
    assert not any(p.startswith("/auth/v1/factors/") for p, _ in CALLS), "no code challenge"


def test_two_step_owner_reset_needs_no_code_when_off():
    STATE["two_step_off"] = True
    x = pr.owner_sign_in("mfa@biz.test", "mfapass123")
    assert x["factor_id"] is None
    STATE["two_step_off"] = False
    assert pr.owner_sign_in("mfa@biz.test", "mfapass123")["factor_id"] == "f-1", "switch on (or no answer): the code again"


# ---------------------------------------------------------------- offline
def test_same_email_and_password_work_offline_after_one_online_sign_in(tmp_path):
    app = make_app(tmp_path)
    assert sign_in(app.test_client(), "owner@biz.test", "ownerpass1").status_code == 302
    STATE["down"] = True
    assert sign_in(app.test_client(), "owner@biz.test", "ownerpass1").status_code == 302
    r = sign_in(app.test_client(), "owner@biz.test", "wrongpass1")
    assert r.status_code == 503 and "can't be reached" in r.get_data(as_text=True).replace('&#39;', "'")
    with app.app_context():
        acts = [r["action"] for r in get_db().execute("SELECT action FROM audit_log ORDER BY id")]
    assert "login_offline" in acts


def test_offline_never_works_for_someone_who_has_not_signed_in_here(tmp_path):
    app = make_app(tmp_path)
    STATE["down"] = True
    assert sign_in(app.test_client(), "owner@biz.test", "ownerpass1").status_code == 503


# ---------------------------------------------------------------- a new install
def test_new_install_sign_in_then_set_up_makes_them_the_owner(tmp_path):
    app = make_app(tmp_path, create=False)
    c = app.test_client()
    page = c.get("/setup").get_data(as_text=True).replace('&#39;', "'")
    assert "Have a Riyeser account?" in page and "Create your free account" in page
    r = confirmed(c, c.post("/account/sign-in", data={"email": "owner@biz.test", "password": "ownerpass1"}))
    assert r.status_code == 302 and "/setup" in r.headers["Location"]
    page = c.get("/setup").get_data(as_text=True).replace('&#39;', "'")
    assert "Logged in as" in page and 'name="password"' not in page   # no admin password to make up
    r = c.post("/setup", data={"name": "Alamode Fiji"})
    assert r.status_code == 302 and "/login" not in r.headers["Location"]
    assert (tmp_path / "c.db").exists() and users(app)["owner@biz.test"]["role"] == "admin"
    # and later, the same email and password sign in again
    assert sign_in(app.test_client(), "owner@biz.test", "ownerpass1").status_code == 302


# ---------------------------------------------------------------- Remember me, and the session key
def test_remember_me_keeps_the_session(tmp_path):
    app = make_app(tmp_path)
    c = app.test_client()
    sign_in(c, "owner@biz.test", "ownerpass1", remember=True)
    ck = c.get_cookie(app.config.get("SESSION_COOKIE_NAME", "session"))
    assert ck is not None and ck.expires is not None
    c2 = app.test_client()
    sign_in(c2, "owner@biz.test", "ownerpass1")
    assert c2.get_cookie(app.config.get("SESSION_COOKIE_NAME", "session")).expires is None


def test_username_sign_in_still_works_with_remember_me(tmp_path):
    app = make_app(tmp_path)
    c = app.test_client()
    r = c.post("/login", data={"username": "admin", "password": "admin-pass1", "remember": "1"})
    assert r.status_code == 302 and c.get_cookie("session").expires is not None


def test_each_install_gets_its_own_session_key(tmp_path, monkeypatch):
    monkeypatch.delenv("RIYESER_SECRET", raising=False)
    a = create_app({"DATABASE": str(tmp_path / "a" / "c.db")})
    b = create_app({"DATABASE": str(tmp_path / "b" / "c.db")})
    assert a.config["SECRET_KEY"] != "dev-change-me" and len(a.config["SECRET_KEY"]) >= 32
    assert a.config["SECRET_KEY"] != b.config["SECRET_KEY"]
    again = create_app({"DATABASE": str(tmp_path / "a" / "c.db")})
    assert again.config["SECRET_KEY"] == a.config["SECRET_KEY"]   # kept: remembered sign-ins survive a restart


def test_linking_never_replaces_another_business(tmp_path):
    d = rdir(tmp_path)
    d.mkdir(parents=True)
    (d / "company.json").write_text(json.dumps({"mode": "online", "workspace_id": WS2, "name": "Second Shop"}))
    x = pr.owner_sign_in("owner@biz.test", "ownerpass1")
    x["email"] = "owner@biz.test"
    with pytest.raises(pr.ResetError) as e:
        account.link_pc(x, account.businesses(x)[0])
    assert e.value.status == 409 and json.loads((d / "company.json").read_text())["workspace_id"] == WS2


def test_device_id_is_shared_with_central(tmp_path):
    d = rdir(tmp_path)
    d.mkdir(parents=True)
    (d / "device.json").write_text(json.dumps({"id": "central-made-id"}))
    assert account.device_id() == "central-made-id"
    os.remove(d / "device.json")
    new = account.device_id()
    assert new and json.loads((d / "device.json").read_text())["id"] == new


# ---------------------------------------------------------------- an unlinked PC asks first (owner, 7 Dec 2026)
def test_an_unlinked_pc_asks_whose_it_is_before_linking(tmp_path):
    app = make_app(tmp_path)
    c = app.test_client()
    r = c.post("/login", data={"username": "owner@biz.test", "password": "ownerpass1"})
    page = r.get_data(as_text=True).replace('&#39;', "'")
    assert r.status_code == 200 and "Whose PC is this?" in page and "Alamode Fiji" in page and "owner@biz.test" in page
    assert "its administrator" in page and "customer's own Riyeser account" in page
    # nothing is linked, and nobody is added to the books, until they say yes
    assert not (rdir(tmp_path) / "company.json").exists() and "owner@biz.test" not in users(app)
    assert not any(p == "/rest/v1/rpc/link_device" for p, _ in CALLS)
    r = c.post("/account/confirm", data={"answer": "yes"})
    assert r.status_code == 302 and "/login" not in r.headers["Location"]
    assert json.loads((rdir(tmp_path) / "company.json").read_text())["workspace_id"] == WS
    assert users(app)["owner@biz.test"]["role"] == "admin"


def test_no_on_whose_pc_leaves_the_pc_unlinked(tmp_path):
    app = make_app(tmp_path)
    c = app.test_client()
    c.post("/login", data={"username": "owner@biz.test", "password": "ownerpass1"})
    r = c.post("/account/confirm", data={"answer": "no"})
    assert "Nothing was linked" in r.get_data(as_text=True)
    assert not (rdir(tmp_path) / "company.json").exists() and "owner@biz.test" not in users(app)
    assert c.post("/account/confirm", data={"answer": "yes"}).status_code == 401   # the question is gone
    assert not (rdir(tmp_path) / "company.json").exists()


def test_a_linked_pc_never_asks_again(tmp_path):
    app = make_app(tmp_path)
    assert sign_in(app.test_client(), "owner@biz.test", "ownerpass1").status_code == 302
    r = app.test_client().post("/login", data={"username": "cashier@biz.test", "password": "cashpass12"})
    assert r.status_code == 302 and "Whose PC" not in r.get_data(as_text=True)


# ---------------------------------------------------------------- one person, several programs on the same books
def test_signing_in_to_another_program_keeps_this_one_signed_in(tmp_path):
    """POS and Accounting share the company file. Signing in to Accounting with the same Riyeser account (same
    password) must not sign the person out of POS (owner, 7 Dec 2026: "go back to POS, it logs you out")."""
    pos = make_app(tmp_path)
    acc = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    till, books = pos.test_client(), acc.test_client()
    assert sign_in(till, "owner@biz.test", "ownerpass1").status_code == 302
    assert till.get("/").status_code == 200
    saved = users(pos)["owner@biz.test"]["password_hash"]
    assert sign_in(books, "owner@biz.test", "ownerpass1").status_code == 302
    assert books.get("/").status_code == 200
    assert users(pos)["owner@biz.test"]["password_hash"] == saved      # same password: the saved copy is kept
    r = till.get("/")
    assert r.status_code == 200, r.headers.get("Location")


def test_a_new_riyeser_password_still_signs_out_the_old_sessions(tmp_path):
    app = make_app(tmp_path)
    old, new = app.test_client(), app.test_client()
    assert sign_in(old, "owner@biz.test", "ownerpass1").status_code == 302
    saved = users(app)["owner@biz.test"]["password_hash"]
    ACCOUNTS["owner@biz.test"]["pw"] = "brandnew12"
    try:
        assert sign_in(new, "owner@biz.test", "brandnew12").status_code == 302
    finally:
        ACCOUNTS["owner@biz.test"]["pw"] = "ownerpass1"
    assert users(app)["owner@biz.test"]["password_hash"] != saved
    assert new.get("/").status_code == 200
    r = old.get("/")
    assert r.status_code == 302 and "/login" in r.headers["Location"]
