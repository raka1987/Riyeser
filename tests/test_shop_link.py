"""Settings → Link to a shop (owner approved the mock-ups, 6 Dec 2026; riyeser/shop_link.py): call head office's code,
say which branch, the matching number while head office decides (quiet polling, no pop-ups), the key collected once,
the two-way test and first sync, the linked page, unlink with an administrator's PIN and a reason, and the friendly
messages. Riyeser online is a pretend one here (its rules are tested in website/team/test/shop-linking-test.sql on
the desk branch). Synthetic data only (Sample Trading Co; Sam, Alex, Priya)."""
import hashlib
import json

import pytest

from riyeser import shop_link as L, shop_sync as S, multishop as M
from riyeser.db import get_db
from tests.test_pos_p51_fixtures import nz, q, sell  # noqa: F401

WS = "11111111-1111-4111-8111-111111111111"
HQ, NADI, WH = ("5a5a5a5a-0000-4000-8000-00000000000%d" % i for i in (1, 2, 3))
SITES = [dict(id=NADI, name="Nadi Airport", kind="shop", code="NADI", pcs=2), dict(id=WH, name="Warehouse", kind="warehouse", code="WH", pcs=1),
         dict(id=HQ, name="Head office", kind="head_office", code="HQ", pcs=1)]


class FakeOnline:
    """Riyeser online's link functions as the real ones answer (shop-linking-test.sql proves those)."""

    def __init__(self):
        self.calls = []
        self.offline = set()
        self.req = None
        self.token = None
        self.pushed = {}
        self.password = None
        self.transport = self

    def rpc(self, fn, args, token=None):
        self.calls.append((fn, dict(args), token))
        if fn in self.offline or "*" in self.offline:
            raise L.Offline("no internet")
        if fn == "link_code_lookup":
            assert token == "priya-token", "lookups are made as the signed-in person"
            k = "".join(c for c in args["code"].upper() if c.isalnum())
            if k == "HQ3MZT8RWK":
                return dict(status="ok", workspace_id=WS, business="Sample Trading Co", answered_at="2026-12-06T10:41:00+00:00", online=True,
                            password=bool(self.password), my_name="Priya Nair", site=dict(id=HQ, name="Head office", kind="head_office", code="HQ"), sites=SITES)
            if k == "NADI7K4Q92XM":
                return dict(status="ok", workspace_id=WS, business="Sample Trading Co", online=True, password=False, my_name="Priya Nair",
                            site=dict(id=NADI, name="Nadi Airport", kind="shop", code="NADI"), sites=SITES)
            if k == "HQ2WQF8LKT":
                return dict(status="retired", message="replaced")
            if k == "HQ5TJW3CNA":
                return dict(status="other_business", message="not yours", tries_left=8)
            return dict(status="invalid", message="wrong", tries_left=9)
        if fn == "link_request_send":
            if self.password and args["password"] != self.password:
                return dict(status="wrong_password", message="wrong")
            self.req = dict(id="r-1", status="pending", matching="4827", secret_hash=args["secret_hash"], args=args)
            return dict(status="pending", id="r-1", matching="4827", sent_at="2026-12-06T10:42:00+00:00", expires_at="2026-12-13T10:42:00+00:00",
                        business="Sample Trading Co", asked_name="Priya Nair", site=next(dict(id=s["id"], name=s["name"], kind=s["kind"], code=s["code"]) for s in SITES if s["id"] == args["site"]))
        if fn in ("link_request_poll", "link_request_cancel", "link_request_pickup"):
            assert token is None, "the PC's own doors use its request secret, not a sign-in"
            r = self.req
            if not r or args["request"] != r["id"] or hashlib.sha256(args["secret"].encode()).hexdigest() != r["secret_hash"]:
                return None
            if fn == "link_request_cancel":
                r["status"] = "cancelled"
            if fn == "link_request_pickup":
                if r["status"] != "accepted" or r.get("picked"):
                    return None
                r["picked"] = True
                self.token = "cd" * 32
                site = next(s for s in SITES if s["id"] == r["args"]["site"])
                return dict(device_id=r["args"]["device"], role="till", workspace_id=WS, structure="one_company", token=self.token, picked_up=True,
                            accepted_by="Sam Carter", accepted_at="2026-12-06T10:46:00+00:00", asked_name="Priya Nair", business="Sample Trading Co",
                            site=dict(id=site["id"], code=site["code"], name=site["name"], kind=site["kind"], timezone="Australia/Adelaide", day_end="till_close"))
            return dict(id=r["id"], status=r["status"], matching=r["matching"], decided_name=r.get("by"), reason=r.get("reason"), picked_up=bool(r.get("picked")), online=True)
        if fn == "sync_ping":
            assert args["token"] == self.token
            return dict(nonce=args["nonce"], business="Sample Trading Co", since="2026-12-06T10:46:00+00:00", asked_name="Priya Nair", accepted_name="Sam Carter",
                        others=["NADI-OFFICE", "NADI-TILL-1"], site=dict(id=NADI, name="Nadi Airport", code="NADI", kind="shop", day_end="till_close", timezone="Australia/Adelaide"))
        if fn == "sync_unlink":
            assert args["token"] == self.token and len(args["why"]) >= 3
            self.token = None
            return dict(ok=True, site="Nadi Airport")
        raise AssertionError(fn)

    # the usual door for the first sync (shop_sync's transport)
    def push(self, token, events):
        if "sync_push" in self.offline:
            raise S.Offline("no internet")
        assert token == self.token
        for e in events:
            self.pushed[e["event_id"]] = e
        return dict(acked=[e["event_id"] for e in events], duplicate=[], refused=[], site=None)

    def decide(self, accept=True, reason=None):
        self.req.update(status="accepted" if accept else "declined", by="Sam Carter", reason=reason)


@pytest.fixture
def shop(nz, monkeypatch, tmp_path):
    monkeypatch.setenv("COMPUTERNAME", "FRONT-COUNTER-2")
    on = FakeOnline()
    nz["app"].config["SHOP_LINK_ONLINE"] = on
    with nz["app"].app_context():
        uid = get_db().execute("SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1").fetchone()[0]
    L.remember(uid, "priya-token", "priya@sampletrading.example")
    nz["online"], nz["uid"] = on, uid
    yield nz
    L.forget(uid)


def page(s, url="/shop-link/"):
    r = s["admin"].get(url)
    return r.status_code, r.get_data(as_text=True)


def test_the_page_is_for_administrators_in_every_program_and_sits_under_linked_to_riyeser(shop):
    code, html = page(shop)
    assert code == 200 and "Link to a shop" in html and "Call head office" in html and "Head office’s link code" in html
    assert 'href="/shop-link/"' in html.split("Linked to Riyeser", 1)[1][:400], "in the Settings menu, after Linked to Riyeser"
    for t in ("Call head office", "Say which branch", "Head office accepts", "Linked and tested"):
        assert t in html


def test_a_pc_must_be_signed_in_with_a_riyeser_account_to_call(shop):
    L.forget(shop["uid"])
    code, html = page(shop)
    assert "sign in with <b>your Riyeser account</b>" in html and 'name="email"' in html
    r = shop["admin"].post("/shop-link/call", data={"code": "HQ-3MZT-8RWK"}, follow_redirects=True)
    assert r.status_code == 200 and "Sign in with your Riyeser account" in r.get_data(as_text=True)
    assert not [c for c in shop["online"].calls if c[0] == "link_code_lookup"], "nothing is asked without a sign-in"


def test_friendly_messages_on_the_page_never_a_pop_up(shop):
    on = shop["online"]
    cases = [("HQ-2222-2222", 400, "Wrong number: we couldn&#39;t find that code", "You can try 9 more times this hour."),
             ("hq-2wqf-8lkt", 400, "That code has been replaced", "Head office made a new code"),
             ("HQ5TJW3CNA", 400, "That code belongs to a different business", "Check you have the right code"),
             ("abc", 400, "Wrong number", "Type the whole code")]
    for code, status, title, words in cases:
        r = shop["admin"].post("/shop-link/call", data={"code": code})
        assert r.status_code == 302 and r.location.endswith("/shop-link/"), "back to the page (the menu stays on Link to a shop)"
        html = shop["admin"].get(r.location).get_data(as_text=True)
        assert title in html and words in html and 'role="alert"' in html, code
        assert "alert(" not in html and "confirm(" not in html
    on.offline = {"link_code_lookup"}
    r = shop["admin"].post("/shop-link/call", data={"code": "HQ-3MZT-8RWK"}, follow_redirects=True)
    assert r.status_code == 200 and "Head office isn&#39;t reachable right now" in r.get_data(as_text=True) and "Selling carries on as normal" in r.get_data(as_text=True)


def test_the_whole_call_accept_pickup_test_and_linked_page(shop):
    on, a = shop["online"], shop["admin"]
    # 1. call head office: small letters, no dashes
    assert a.post("/shop-link/call", data={"code": "hq3mzt8rwk"}).status_code == 302
    code, html = page(shop)
    assert "Sample Trading Co · Head office" in html and "Online ✓" in html and "Answered just now · 2 branches: Nadi Airport and the Warehouse" in html
    assert "Next: say which branch" in html
    # 2. say which branch: the branches head office offers, what this PC is, who asks
    code, html = page(shop, "/shop-link/?step=branch")
    assert "Say which branch this PC is for" in html and "Nadi Airport" in html and "Shop · 2 PCs" in html and "Warehouse · 1 PC" in html
    assert "A shop (branch)" in html and "The warehouse" in html and "Asked by Priya (POS administrator)" in html
    assert 'name="password"' not in html, "the link password box only shows when head office turned it on"
    r = a.post("/shop-link/send", data={"site": NADI, "kind": "warehouse"}, follow_redirects=True)
    assert r.status_code == 200 and "Say which branch this PC is for" in r.get_data(as_text=True) and "Nadi Airport is a shop" in r.get_data(as_text=True)
    assert a.post("/shop-link/send", data={"site": NADI, "kind": "shop"}).status_code == 302
    sent = on.req["args"]
    assert sent["device_name"] == "FRONT-COUNTER-2" and sent["program"] == "pos" and sent["pc_kind"] == "shop" and sent["code"] == "HQ-3MZT-8RWK"
    with shop["app"].app_context():
        secret = M.state_get(get_db(), "link_secret")
    assert hashlib.sha256(secret.encode()).hexdigest() == sent["secret_hash"] and secret not in json.dumps(sent), "only the secret's hash goes online"
    # 3. waiting: the matching number, Cancel request, quiet checks
    code, html = page(shop)
    assert "Waiting for Sample Trading Co to accept" in html and "FRONT-COUNTER-2 as a shop at Nadi Airport" in html
    assert 'aria-label="Matching number 4 8 2 7"' in html and "Cancel request" in html and "checks quietly every few seconds" in html
    assert shop["admin"].get("/shop-link/poll").get_json() == {"status": "pending", "linked": False}
    with shop["app"].app_context():
        assert M.site(get_db()) is None, "a code alone links nothing"
    # head office accepts: the next quiet check collects the key once, joins, and runs the test and first sync
    on.decide(True)
    assert shop["admin"].get("/shop-link/poll").get_json() == {"status": "linked", "linked": True}
    with shop["app"].app_context():
        db = get_db()
        site = M.site(db)
        assert site["name"] == "Nadi Airport" and site["device_role"] == "till" and M.state_get(db, "device_token") == on.token
        assert M.state_get(db, "link_secret") is None and M.state_get(db, "joined_how") == "code"
    assert len([c for c in on.calls if c[0] == "link_request_pickup"]) == 1
    assert any(e["kind"] == "stock_snapshot" for e in on.pushed.values()), "the first sync went through the usual door"
    code, html = page(shop, "/shop-link/?step=result")
    assert "Linked and tested ✓ · Nadi Airport (Shop)" in html and "Accepted by Sam Carter" in html and "FRONT-COUNTER-2 is now one of Sample Trading Co’s PCs" in html
    assert "Sent a test message to head office" in html and "Head office answered" in html and "First sync" in html and "Stock figures for" in html
    # the linked page: since, the branch's other PCs, who asked and who accepted
    code, html = page(shop)
    assert "Linked to Nadi Airport (Shop) · since 6 Dec" in html and "this PC: FRONT-COUNTER-2" in html and "sending normally" in html
    assert "NADI-OFFICE · NADI-TILL-1" in html and "Asked by Priya, accepted by Sam Carter" in html and "When the till is closed" in html
    assert "A change in either place shows in both" in html and "Unlink…" in html
    # and the Multi-shop page shows the same branch
    ms = shop["admin"].get("/multishop/").get_data(as_text=True)
    assert "Nadi Airport (NADI)" in ms and "Linked by code, accepted by head office" in ms
    # new sales start going up by themselves
    sell(shop, [{"item_id": shop["w"], "qty": 1}])
    with shop["app"].app_context():
        assert any(r[0] == "sale" for r in get_db().execute("SELECT kind FROM sync_outbox WHERE acked_at IS NULL"))


def _linked(shop):
    a, on = shop["admin"], shop["online"]
    a.post("/shop-link/call", data={"code": "NADI-7K4Q-92XM"})
    a.post("/shop-link/send", data={"site": NADI, "kind": "shop"})
    on.decide(True)
    a.get("/shop-link/poll")


def test_declined_with_the_reason_and_nothing_changes(shop):
    a, on = shop["admin"], shop["online"]
    a.post("/shop-link/call", data={"code": "HQ-3MZT-8RWK"})
    a.post("/shop-link/send", data={"site": WH, "kind": "warehouse"})
    on.decide(False, "We don’t know this PC")
    assert a.get("/shop-link/poll").get_json()["status"] == "declined"
    code, html = page(shop)
    assert "Head office declined" in html and "Sam Carter said: “We don’t know this PC.” Nothing changed on this PC." in html and "Start again" in html
    with shop["app"].app_context():
        assert M.site(get_db()) is None
    a.post("/shop-link/again")
    assert "Head office’s link code" in page(shop)[1]


def test_cancel_request(shop):
    a, on = shop["admin"], shop["online"]
    a.post("/shop-link/call", data={"code": "HQ-3MZT-8RWK"})
    a.post("/shop-link/send", data={"site": NADI, "kind": "shop"})
    a.post("/shop-link/cancel")
    assert on.req["status"] == "cancelled" and "Head office’s link code" in page(shop)[1]


def test_the_optional_link_password(shop):
    a, on = shop["admin"], shop["online"]
    on.password = "kava-and-cassava"
    a.post("/shop-link/call", data={"code": "HQ-3MZT-8RWK"})
    html = page(shop, "/shop-link/?step=branch")[1]
    assert 'name="password"' in html and "Also ask for a link password" in html
    r = a.post("/shop-link/send", data={"site": NADI, "kind": "shop", "password": "nope"}, follow_redirects=True)
    assert r.status_code == 200 and "That link password isn&#39;t right" in r.get_data(as_text=True)
    assert a.post("/shop-link/send", data={"site": NADI, "kind": "shop", "password": "kava-and-cassava"}).status_code == 302


def test_when_the_test_doesnt_get_through_a_plain_reason_and_try_again(shop):
    on = shop["online"]
    on.offline = {"sync_ping"}
    _linked(shop)
    code, html = page(shop, "/shop-link/?step=result")
    assert "Accepted, but the test didn’t get through" in html and "the internet on this PC seems to be off" in html
    assert "No internet connection on this PC" in html and "Waits for the test" in html and "Check the network cable or Wi-Fi, then try again." in html and "Try again" in html
    on.offline = set()
    shop["admin"].post("/shop-link/test")
    assert "Linked and tested ✓" in page(shop, "/shop-link/?step=result")[1]


def test_unlink_needs_an_administrators_pin_and_a_reason(shop):
    from riyeser import pos_pins
    on = shop["online"]
    _linked(shop)
    with shop["app"].app_context():
        db = get_db()
        pos_pins.set_pin(db, shop["uid"], "4826")
        db.commit()
    html = page(shop)[1]
    assert "Unlink this PC from Nadi Airport?" in html and "Moving this PC to another branch" in html and "Administrator’s PIN" in html
    r = shop["admin"].post("/shop-link/unlink", data={"why": "Moving this PC to another branch", "pin": "0000"}, follow_redirects=True)
    assert r.status_code == 200 and "slUnlink" in r.get_data(as_text=True) and "That PIN isn&#39;t an administrator&#39;s" in r.get_data(as_text=True) and on.token
    r = shop["admin"].post("/shop-link/unlink", data={"why": "other", "other": "", "pin": "4826"}, follow_redirects=True)
    assert "Say why" in r.get_data(as_text=True) and on.token, "a reason is needed"
    r = shop["admin"].post("/shop-link/unlink", data={"why": "Moving this PC to another branch", "pin": "4826"})
    assert r.status_code == 302 and on.token is None, "removed from its branch online"
    unlinked = [c for c in on.calls if c[0] == "sync_unlink"][-1][1]
    assert unlinked["why"] == "Moving this PC to another branch" and unlinked["who"]
    with shop["app"].app_context():
        db = get_db()
        assert M.site(db) is None and M.state_get(db, "device_token") is None
        assert db.execute("SELECT COUNT(*) FROM audit_log WHERE action='shop_unlink'").fetchone()[0] == 1


def test_unlink_offline_keeps_the_pc_linked_and_says_so(shop):
    from riyeser import pos_pins
    _linked(shop)
    with shop["app"].app_context():
        db = get_db()
        pos_pins.set_pin(db, shop["uid"], "4826")
        db.commit()
    shop["online"].offline = {"sync_unlink", "sync_ping"}
    r = shop["admin"].post("/shop-link/unlink", data={"why": "The PC is being replaced", "pin": "4826"}, follow_redirects=True)
    assert "still linked" in r.get_data(as_text=True)
    with shop["app"].app_context():
        assert M.site(get_db()) is not None


def test_staff_never_see_it(shop):
    from werkzeug.security import generate_password_hash
    with shop["app"].app_context():
        db = get_db()
        db.execute("INSERT INTO users (username, password_hash, full_name, role) VALUES ('mele', ?, 'Mele Tupou', 'viewer')", (generate_password_hash("pw-mele-1"),))
        db.commit()
    c = shop["app"].test_client()
    c.post("/login", data={"username": "mele", "password": "pw-mele-1"})
    assert c.get("/shop-link/").status_code in (302, 403)
    assert c.post("/shop-link/call", data={"code": "HQ-3MZT-8RWK"}).status_code in (302, 403)


def test_tidy_code_and_words():
    assert L.tidy_code("nadi7k4q92xm") == "NADI-7K4Q-92XM" and L.tidy_code("hq-3mzt-8rwk") == "HQ-3MZT-8RWK"
    assert L.and_words(["Suva Central", "Nadi Airport", "the Warehouse"]) == "Suva Central, Nadi Airport and the Warehouse"
    assert L.program_name("accounting") == "Accounting Plus"


def test_version_2_15_0_and_its_help(shop):
    import re
    from pathlib import Path
    import riyeser
    assert re.fullmatch(r"2\.(1[5-9]|[2-9]\d)\.\d+", riyeser.__version__)
    root = Path(riyeser.__file__).parent.parent
    assert re.search(r'^version = "(.+)"', (root / "pyproject.toml").read_text(), re.M).group(1) == riyeser.__version__
    html = shop["admin"].get("/help/").get_data(as_text=True)
    assert 'id="pos-link-shop"' in html and "Link to a shop (2.15.0)" in html and "4-digit matching number" in html
    acc = (root / "riyeser" / "templates" / "help" / "index.html").read_text()
    assert 'id="link-shop"' in acc and "Setup → Link to a shop" in acc


def test_central_linked_this_pc_the_program_runs_the_test(shop, monkeypatch):
    """Riyeser Central can link the PC by code too (Settings → This PC): it hands the key over as before
    (/online/api/shop/join) and asks the program, which holds the key, for the test (/online/api/shop/test)."""
    from riyeser.views.online import token
    on = shop["online"]
    monkeypatch.setattr(L, "Online", lambda *a, **k: on)
    c = shop["app"].test_client()
    with shop["app"].app_context():
        h = {"X-Riyeser-Token": token(shop["app"])}
    assert c.post("/online/api/shop/test", headers=h).status_code == 409, "not linked yet"
    on.token = "ef" * 32
    r = c.post("/online/api/shop/join", headers=h, json=dict(workspace_id=WS, token=on.token, role="till", device_id="d", picked_up=True,
                                                             site=dict(id=NADI, code="NADI", name="Nadi Airport", kind="shop")))
    assert r.get_json()["ok"]
    t = c.post("/online/api/shop/test", headers=h).get_json()
    assert t["ok"] and t["result"]["ping"]["ok"] and t["result"]["sync"]["ok"] and t["site"]["name"] == "Nadi Airport"
    assert c.post("/online/api/shop/test", headers={"X-Riyeser-Token": "x"}).status_code == 401


def test_taken_out_in_the_control_centre_the_pc_says_so_and_can_start_again(shop):
    on = shop["online"]
    _linked(shop)
    real = on.rpc

    def gone(fn, args, token=None):
        if fn == "sync_ping":
            raise L.Refused("This PC isn't joined to a shop any more. Join it again in the Control centre (Shops → Shops & PCs).")
        return real(fn, args, token)
    on.rpc = gone
    html = page(shop)[1]
    assert "Head office took this PC out of Nadi Airport" in html and "Start again" in html
    shop["admin"].post("/shop-link/again")
    with shop["app"].app_context():
        assert M.site(get_db()) is None
    assert "Head office’s link code" in page(shop)[1]
