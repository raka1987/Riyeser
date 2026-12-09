"""The programs run on their own, without Riyeser Central (owner, 9 Dec 2026): signing in with a Riyeser account starts
that program's 30-day trial for the business online (once), the sign-in is kept on this PC so the program refreshes its
plan by itself, and nothing a customer reads sends them to Riyeser Central. No test here touches the network."""
import json
import os
import pathlib
import stat

import pytest

from riyeser import account, create_app, riyeser_session
from riyeser import password_reset as pr
from riyeser.db import get_db, init_db

WS = "11111111-2222-3333-4444-555555555555"
BIZ = {"workspace_id": WS, "name": "Alamode Fiji", "company_code": "RIY-H3SV-EF", "legal_name": "", "tax_number": "",
       "address": "", "phone": "", "email": "", "country": "Fiji", "role": "owner", "display_name": "Angela Devi",
       "job_role": ""}


class FakeOnline:
    """Stands in for password_reset.call (Riyeser Online)."""

    def __init__(self, activate_fails=False, refresh_refused=False):
        self.calls = []
        self.activate_fails = activate_fails
        self.refresh_refused = refresh_refused
        self.n = 0

    def __call__(self, path, method="GET", body=None, token=None):
        self.calls.append((path.split("?")[0], body, token))
        if path.startswith("/auth/v1/token?grant_type=password"):
            return {"access_token": "acc-1", "refresh_token": "ref-1", "user": {"id": "u-owner", "factors": []}}
        if path.startswith("/auth/v1/token?grant_type=refresh_token"):
            if self.refresh_refused:
                e = pr.ResetError(401, "That email or password isn't right.")
                e.upstream = 400
                raise e
            self.n += 1
            return {"access_token": f"acc-r{self.n}", "refresh_token": f"ref-r{self.n}",
                    "user": {"id": "u-owner", "email": "owner@biz.test"}}
        if path == "/rest/v1/rpc/two_step_required":
            return False
        if path.startswith("/rest/v1/members") and "user_id=eq." in path:
            return [{"role": "owner", "job_role": "", "display_name": "Angela Devi",
                     "workspaces": {"id": WS, "name": "Alamode Fiji", "company_code": "RIY-H3SV-EF", "country": "Fiji"}}]
        if path.startswith("/rest/v1/members"):
            return [{"user_id": "u-owner", "display_name": "Angela Devi", "role": "owner", "job_role": "", "joined_at": "2026-12-09"}]
        if path == "/rest/v1/rpc/link_device":
            return None
        if path == "/rest/v1/rpc/activate_product":
            if self.activate_fails:
                raise pr.ResetError(503, "Can't reach Riyeser.")
            return {"module": body["mod"], "started": True, "state": {"status": "trial", "active": True, "days_left": 30}}
        if path == "/functions/v1/licence":
            raise pr.ResetError(503, "not switched on")
        if path == "/rest/v1/rpc/company_licence":
            return {"workspace_id": body["ws"], "company_code": "RIY-H3SV-EF",
                    "modules": {"pos": {"active": True, "status": "trial", "trial_ends": "2027-01-08"}}}
        raise pr.ResetError(503, "unexpected " + path)

    def activations(self):
        return [b for p, b, _t in self.calls if p == "/rest/v1/rpc/activate_product"]


def rdir(tmp_path):
    return tmp_path / "_appdata" / "Riyeser"


def make_app(tmp_path):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    with app.app_context():
        init_db("Co", "admin-pass1")
        from riyeser.db import migrate
        migrate(get_db())
        get_db().commit()
    return app


def sign_in(c):
    r = c.post("/login", data={"username": "owner@biz.test", "password": "ownerpass1"})
    if r.status_code == 200 and "/account/confirm" in r.get_data(as_text=True):
        r = c.post("/account/confirm", data={"answer": "yes"})
    return r


@pytest.fixture(autouse=True)
def _reset_refresh_clock():
    riyeser_session._state.update(last=0.0, running=False)
    yield
    riyeser_session._state.update(last=0.0, running=False)


# ---------------------------------------------------------------- activation at sign-in
@pytest.mark.parametrize("edition,module", [("pos", "pos"), ("estimate", "estimate"), ("bookings", "bookings"),
                                            ("basics", "basic"), ("plus", "plus"), ("invoices", "invoices")])
def test_signing_in_starts_this_programs_trial_online(tmp_path, monkeypatch, edition, module):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    fake = FakeOnline()
    monkeypatch.setattr(pr, "call", fake)
    c = make_app(tmp_path).test_client()
    r = sign_in(c)
    assert r.status_code == 302 and "/login" not in r.headers["Location"]
    assert fake.activations() == [{"ws": WS, "mod": module}]
    paths = [p for p, _b, _t in fake.calls]
    assert paths.index("/rest/v1/rpc/activate_product") < paths.index("/rest/v1/rpc/company_licence")   # then refresh()
    lic = json.loads((rdir(tmp_path) / "licence.json").read_text())
    assert lic["online"]["modules"]["pos"]["status"] == "trial"


def test_a_linked_pc_activates_on_each_sign_in_too(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    fake = FakeOnline()
    monkeypatch.setattr(pr, "call", fake)
    app = make_app(tmp_path)
    assert sign_in(app.test_client()).status_code == 302
    assert sign_in(app.test_client()).status_code == 302   # now linked: the account.refresh path
    assert fake.activations() == [{"ws": WS, "mod": "pos"}] * 2


def test_sign_in_still_works_when_activation_fails(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    fake = FakeOnline(activate_fails=True)
    monkeypatch.setattr(pr, "call", fake)
    r = sign_in(make_app(tmp_path).test_client())
    assert r.status_code == 302 and "/login" not in r.headers["Location"]
    assert json.loads((rdir(tmp_path) / "licence.json").read_text())["online"]["modules"]["pos"]
    assert json.loads((rdir(tmp_path) / "company.json").read_text())["workspace_id"] == WS


def test_no_edition_no_activation(monkeypatch):
    monkeypatch.delenv("RIYESER_APP_EDITION", raising=False)
    fake = FakeOnline()
    monkeypatch.setattr(pr, "call", fake)
    assert account.activate({"token": "t"}, WS) is None and not fake.calls


# ---------------------------------------------------------------- the sign-in kept on this PC
def test_sign_in_keeps_the_session_and_never_in_plain_sight(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    monkeypatch.setattr(pr, "call", FakeOnline())
    assert sign_in(make_app(tmp_path).test_client()).status_code == 302
    s = riyeser_session.load()
    assert s["refresh"] == "ref-1" and s["ws"] == WS
    f = rdir(tmp_path) / "session.json"
    if os.name != "nt":
        assert stat.S_IMODE(f.stat().st_mode) == 0o600
    assert "acc-1" not in f.read_text()   # the access token is never kept


def test_session_store_round_trip_and_clear(tmp_path):
    assert riyeser_session.load() is None
    assert riyeser_session.save("ref-x", WS, "owner@biz.test")
    assert riyeser_session.load()["refresh"] == "ref-x" and riyeser_session.signed_in_as() == "owner@biz.test"
    riyeser_session.clear()
    assert riyeser_session.load() is None and not (rdir(tmp_path) / "session.json").exists()
    riyeser_session.clear()   # twice is fine


def test_refresh_rotates_the_token_and_saves_the_plan(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "estimate")
    fake = FakeOnline()
    monkeypatch.setattr(pr, "call", fake)
    riyeser_session.save("ref-0", WS, "owner@biz.test")
    assert riyeser_session.refresh_now() == "ok"
    assert riyeser_session.load()["refresh"] == "ref-r1"
    assert ("/auth/v1/token", {"refresh_token": "ref-0"}, None) in fake.calls
    assert fake.activations() == [{"ws": WS, "mod": "estimate"}]
    tokens = {t for p, _b, t in fake.calls if p == "/rest/v1/rpc/company_licence"}
    assert tokens == {"acc-r1"}
    assert json.loads((rdir(tmp_path) / "licence.json").read_text())["online"]["modules"]["pos"]


def test_a_refused_refresh_token_is_deleted_and_the_plan_stays(tmp_path, monkeypatch):
    monkeypatch.setattr(pr, "call", FakeOnline(refresh_refused=True))
    rdir(tmp_path).mkdir(parents=True)
    plan = {"online": {"modules": {"pos": {"status": "paid"}}, "checkedAt": "2026-12-01T00:00:00+00:00"}}
    (rdir(tmp_path) / "licence.json").write_text(json.dumps(plan))
    riyeser_session.save("ref-old", WS)
    assert riyeser_session.refresh_now() == "refused"
    assert riyeser_session.load() is None
    assert json.loads((rdir(tmp_path) / "licence.json").read_text()) == plan


def test_offline_keeps_the_session_for_later(tmp_path, monkeypatch):
    def down(*a, **k):
        raise pr.ResetError(503, "Can't reach Riyeser.")
    monkeypatch.setattr(pr, "call", down)
    riyeser_session.save("ref-0", WS)
    assert riyeser_session.refresh_now() == "offline" and riyeser_session.load()["refresh"] == "ref-0"


def test_background_refresh_runs_at_most_every_12_hours(tmp_path, monkeypatch):
    ran = []
    from riyeser import account as acct
    monkeypatch.setattr(acct, "refresh", lambda x, ws: ran.append((x["token"], ws)))
    monkeypatch.setattr(pr, "call", FakeOnline())
    riyeser_session.save("ref-0", WS)
    riyeser_session._state["last"] = 0.0    # as when the program starts
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "PLAN_REFRESH": True, "PLAN_REFRESH_INLINE": True})
    with app.app_context():
        init_db("Co", "admin-pass1")
    c = app.test_client()
    c.get("/login")
    assert ran == [("acc-r1", WS)]
    c.get("/login")
    assert len(ran) == 1                    # not again within 12 hours
    riyeser_session._state["last"] -= riyeser_session.EVERY
    c.get("/login")
    assert len(ran) == 2


def test_signing_out_of_riyeser_on_this_pc_deletes_it(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    monkeypatch.setattr(pr, "call", FakeOnline())
    c = make_app(tmp_path).test_client()
    assert sign_in(c).status_code == 302
    page = c.get("/setup/linked").get_data(as_text=True)
    assert "Signed in to Riyeser as" in page and "Sign out of Riyeser on this PC" in page
    c.post("/setup/linked", data={"action": "sign-out"})
    assert riyeser_session.load() is None
    assert "Sign in with your Riyeser account" in c.get("/setup/linked").get_data(as_text=True)


# ---------------------------------------------------------------- nothing sends customers to Central
def test_no_template_mentions_riyeser_central():
    root = pathlib.Path(__file__).resolve().parent.parent / "riyeser" / "templates"
    hits = [str(f.relative_to(root)) for f in root.rglob("*.html") if "riyeser central" in f.read_text(encoding="utf-8").lower()]
    assert hits == []


def test_customer_messages_do_not_mention_central():
    from riyeser import licence, signed_licence
    assert "Central" not in licence.STALE_MESSAGE
    assert not [m for m in signed_licence.MESSAGES.values() if "Central" in m]
    assert "Central" not in pr.NOT_LINKED
    from riyeser.linked import PROGRAMS
    assert "Riyeser Central" not in [p[0] for p in PROGRAMS]
