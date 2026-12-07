"""Link to a shop with an invite code (owner, 7 Dec 2026: "Admin should just be able to email a code or give a code over
the phone for them to sync"). Head office makes a one-time code (PC-XXXX-XXXX) in the Control centre; on the new PC the
page takes it with no Riyeser sign-in, sends the request for that code's branch, and shows the 4-digit pairing number that
head office types to accept. Then the key is collected and the test runs as usual. Also: a person signed in to the program
with their Riyeser account isn't asked to sign in again on this page (the sign-in is renewed in memory while the program
runs). Riyeser online is a pretend one here (its rules: website/team/test/shop-invite-test.sql on the desk branch).
Synthetic data only (Sample Trading Co; Sam, Priya, Mere)."""
import hashlib
import json
import time

from riyeser import shop_link as L, multishop as M
from riyeser.db import get_db
from tests.test_pos_p51_fixtures import nz, q, sell  # noqa: F401
from tests.test_shop_link import FakeOnline as _Fake, NADI, page, shop  # noqa: F401


class FakeOnline(_Fake):
    """The pretend Riyeser online, plus the invite-code door (no sign-in: only the code and the PC's request secret)."""

    def rpc(self, fn, args, token=None):
        if fn != "link_invite_send":
            return super().rpc(fn, args, token)
        self.calls.append((fn, dict(args), token))
        assert token is None, "an invite code needs no Riyeser sign-in"
        if fn in self.offline or "*" in self.offline:
            raise L.Offline("no internet")
        if args["code"] == "PC-7K4Q-92XM":
            self.req = dict(id="r-9", status="pending", matching="5096", secret_hash=args["secret_hash"], args={**args, "site": NADI})
            return dict(status="pending", id="r-9", matching="5096", sent_at="2026-12-07T09:10:00+00:00", expires_at="2026-12-14T09:10:00+00:00",
                        business="Sample Trading Co", asked_name=args["asked_name"], site=dict(id=NADI, name="Nadi Airport", kind="shop", code="NADI"))
        if args["code"] == "PC-USED-2222":
            return dict(status="used", message="That invite code has been used, cancelled, or is more than 24 hours old. Ask head office for a new one.")
        return dict(status="invalid", message="We couldn't find that invite code. Check it with head office: it looks like PC-7K4Q-92XM.")


def _invite_shop(shop):
    on = FakeOnline()
    shop["app"].config["SHOP_LINK_ONLINE"] = on
    shop["online"] = on
    L.forget(shop["uid"])          # nobody signed in to Riyeser on this PC
    return on


def test_the_invite_code_comes_first_and_needs_no_sign_in(shop):
    _invite_shop(shop)
    code, html = page(shop)
    assert code == 200 and "I have an invite code from head office" in html and 'name="invite"' in html and "PC-XXXX-XXXX" in html
    assert "No Riyeser sign-in is needed here" in html
    assert html.index("I have an invite code") < html.index("Or call head office with its link code"), "the invite code comes first"


def test_an_invite_code_sends_the_request_shows_the_pairing_number_and_links_when_head_office_types_it(shop):
    on = _invite_shop(shop)
    a = shop["admin"]
    assert a.post("/shop-link/invite", data={"invite": "pc 7k4q 92xm"}).status_code == 302
    fn, args, token = [c for c in on.calls if c[0] == "link_invite_send"][0]
    assert token is None and args["code"] == "PC-7K4Q-92XM", "tidied to PC-XXXX-XXXX, sent with no sign-in"
    assert args["device_name"] == "FRONT-COUNTER-2" and args["program"] == "pos" and args["asked_name"]
    with shop["app"].app_context():
        secret = M.state_get(get_db(), "link_secret")
    assert hashlib.sha256(secret.encode()).hexdigest() == args["secret_hash"] and secret not in json.dumps(args), "only the secret's hash goes online"
    code, html = page(shop)
    assert "Waiting for Sample Trading Co to accept" in html and "with an invite code" in html and "Nadi Airport" in html
    assert "Pairing number" in html and 'aria-label="Matching number 5 0 9 6"' in html and "they type them in to accept this PC" in html
    with shop["app"].app_context():
        assert M.site(get_db()) is None, "the code alone links nothing"
    on.decide(True)
    assert a.get("/shop-link/poll").get_json() == {"status": "linked", "linked": True}
    with shop["app"].app_context():
        db = get_db()
        assert M.site(db)["name"] == "Nadi Airport" and M.state_get(db, "device_token") == on.token and M.state_get(db, "link_secret") is None
    assert not [c for c in on.calls if c[0] in ("link_code_lookup", "link_request_send")], "no sign-in, no link code"


def test_wrong_used_and_badly_typed_invite_codes_say_so_on_the_page(shop):
    on = _invite_shop(shop)
    a = shop["admin"]
    r = a.post("/shop-link/invite", data={"invite": "HQ-3MZT-8RWK"}, follow_redirects=True)
    assert "That isn&#39;t an invite code" in r.get_data(as_text=True) and not [c for c in on.calls if c[0] == "link_invite_send"], "not asked online"
    r = a.post("/shop-link/invite", data={"invite": "PC-AAAA-BBBB"}, follow_redirects=True)
    html = r.get_data(as_text=True)
    assert "We couldn&#39;t find that invite code" in html and 'value="PC-AAAA-BBBB"' in html, "the code stays in the box"
    r = a.post("/shop-link/invite", data={"invite": "PC-USED-2222"}, follow_redirects=True)
    assert "can&#39;t be used any more" in r.get_data(as_text=True)
    with shop["app"].app_context():
        assert M.state_get(get_db(), "link_secret") is None and L.state(get_db())["request"] is None, "nothing waiting"
    on.offline.add("link_invite_send")
    r = a.post("/shop-link/invite", data={"invite": "PC-7K4Q-92XM"}, follow_redirects=True)
    assert "Head office isn&#39;t reachable right now" in r.get_data(as_text=True)


def test_signed_in_to_the_program_with_riyeser_no_second_sign_in_the_sign_in_is_renewed(shop, monkeypatch):
    from riyeser import password_reset as pr
    uid = shop["uid"]
    asked = []

    def fake_call(path, method="GET", body=None, token=None):
        asked.append((path, body))
        return {"access_token": "renewed-token", "refresh_token": "refresh-2"}
    monkeypatch.setattr(pr, "call", fake_call)
    L.remember(uid, "priya-token", "priya@sampletrading.example", refresh="refresh-1")
    L._SIGNED[str(uid)]["until"] = time.time() - 1          # the 50 minutes ran out
    s = L.signed_in(uid)
    assert s and s["token"] == "renewed-token" and s["refresh"] == "refresh-2", "renewed with the refresh token"
    assert asked == [("/auth/v1/token?grant_type=refresh_token", {"refresh_token": "refresh-1"})]
    code, html = page(shop)
    assert "Head office’s link code" in html and 'name="email"' not in html, "no second sign-in on Link to a shop"
    # no refresh token (or past 12 hours): asked to sign in again, as before
    L.remember(uid, "priya-token", "priya@sampletrading.example")
    L._SIGNED[str(uid)]["until"] = time.time() - 1
    assert L.signed_in(uid) is None
    L.remember(uid, "priya-token", "priya@sampletrading.example", refresh="refresh-1")
    L._SIGNED[str(uid)].update(until=time.time() - 1, keep_until=time.time() - 1)
    assert L.signed_in(uid) is None


def test_tidy_invite():
    assert L.tidy_invite("pc 7k4q-92xm") == "PC-7K4Q-92XM" and L.tidy_invite("PC7K4Q92XM") == "PC-7K4Q-92XM"
    assert L.tidy_invite("HQ-3MZT-8RWK") == "" and L.tidy_invite("") == "" and L.tidy_invite("PC-7K4Q-92X") == ""
