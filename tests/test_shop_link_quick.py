"""Settings → Link to a shop → "Just one shop? Turn on online reports" (owner, 11 Dec 2026; riyeser/shop_link.quick_start).
A one-shop business turns on online reports from the till in one step: its shop is made online (or the one it has is
used, for a second till), this PC joins it as a till and collects its key once, then the test and first sync. Only the
server's existing doors are used (site_save, site_device_join; their rules are tested in multishop-test.sql on the
desk branch). Riyeser online is a pretend one here. Synthetic data only (Sample Trading Co; Priya)."""
import pytest

from riyeser import shop_link as L, multishop as M
from riyeser.db import get_db
from tests.test_pos_p51_fixtures import nz, sell  # noqa: F401
from tests.test_shop_link import FakeOnline

WS = "11111111-1111-4111-8111-111111111111"
DEV = "22222222-2222-4222-8222-222222222222"
SHOP = "5a5a5a5a-0000-4000-8000-000000000009"


class QuickOnline(FakeOnline):
    """FakeOnline plus the doors the one-step setup uses, answering as Riyeser online does."""

    def __init__(self):
        super().__init__()
        self.sites = []            # what `sites` holds for the business (active ones)
        self.admin = True          # site_save / site_device_join: owner or admin with two-step sign-in
        self.taken = set()         # codes held by switched-off shops

    def select(self, table, params, token=None):
        self.calls.append(("select:" + table, dict(params), token))
        if "*" in self.offline or "select" in self.offline:
            raise L.Offline("no internet")
        assert table == "sites" and params["workspace_id"] == f"eq.{WS}" and token == "priya-token"
        return [dict(s) for s in self.sites]

    def rpc(self, fn, args, token=None):
        if fn not in ("link_device", "site_save", "site_device_join") or fn in self.offline or "*" in self.offline:
            if fn == "sync_ping":
                self.calls.append((fn, dict(args), token))
                assert args["token"] == self.token
                return dict(nonce=args["nonce"], business="Sample Trading Co", since="2026-12-11T07:50:00+00:00", others=[],
                            site=dict(id=SHOP, name=self.sites[0]["name"], code=self.sites[0]["code"], kind="shop", day_end="midnight", timezone="Pacific/Auckland"))
            return super().rpc(fn, args, token)
        self.calls.append((fn, dict(args), token))
        assert token == "priya-token", "as the signed-in owner or admin"
        if fn == "link_device":
            assert args["ws"] == WS and args["device"] == DEV
            return None
        if not self.admin:
            raise L.Refused("Only an owner or an admin can add or change shops.")
        if fn == "site_save":
            assert args["site"] is None and args["kind"] == "shop" and args["day_end"] == "midnight" and len(args["why"]) >= 3
            if args["code"] in self.taken:
                raise L.Refused(f"Another shop already has the code {args['code']}.")
            self.sites.append(dict(id=SHOP, code=args["code"], name=args["name"], kind="shop", timezone=args["timezone"]))
            return SHOP
        if fn == "site_device_join":
            assert args == {"ws": WS, "device": DEV, "site": args["site"], "role": "till", "this_pc": True}
            s = next(x for x in self.sites if x["id"] == args["site"])
            self.token = "ef" * 32
            return dict(device_id=DEV, role="till", workspace_id=WS, structure="one_company", token=self.token,
                        site=dict(id=s["id"], code=s["code"], name=s["name"], kind="shop", timezone="Pacific/Auckland", day_end="midnight"))


@pytest.fixture
def one(nz, monkeypatch, tmp_path):
    monkeypatch.setenv("COMPUTERNAME", "FRONT-COUNTER")
    monkeypatch.setattr("riyeser.account.device_id", lambda: DEV)
    monkeypatch.setattr("riyeser.password_reset.linked_business", lambda: {"workspace_id": WS, "name": "Bula Café Suva"})
    on = QuickOnline()
    nz["app"].config["SHOP_LINK_ONLINE"] = on
    with nz["app"].app_context():
        uid = get_db().execute("SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1").fetchone()[0]
    L.remember(uid, "priya-token", "priya@sampletrading.example")
    nz["online"], nz["uid"] = on, uid
    yield nz
    L.forget(uid)


def html(s, url="/shop-link/"):
    return s["admin"].get(url).get_data(as_text=True)


def test_the_pos_page_offers_one_step_online_reports_above_the_codes(one):
    h = html(one)
    assert "Just one shop? Turn on online reports" in h and "Turn on online reports</button>" in h
    assert h.index("Turn on online reports") < h.index("I have an invite code"), "the simple way first"
    assert "riyeser.com/account" in h and "Selling never waits for the internet" in h


def test_a_one_shop_business_turns_on_online_reports_in_one_step(one):
    on, a = one["online"], one["admin"]
    sell(one, [{"item_id": one["w"], "qty": 1}])          # a sale before: stays on this PC
    r = a.post("/shop-link/reports-on")
    assert r.status_code == 302 and r.location.endswith("/shop-link/?step=result")
    made = next(c[1] for c in on.calls if c[0] == "site_save")
    assert made["code"] == "BULACA" and made["name"] == "Bula Café Suva" and made["timezone"] == "Pacific/Auckland"
    with one["app"].app_context():
        db = get_db()
        site = M.site(db)
        assert site["name"] == "Bula Café Suva" and site["device_role"] == "till" and M.state_get(db, "device_token") == on.token
        assert M.state_get(db, "joined_how") == "quick"
        assert not db.execute("SELECT 1 FROM sync_outbox WHERE kind='sale'").fetchall(), "earlier sales aren't sent"
    assert any(e["kind"] == "stock_snapshot" for e in on.pushed.values()), "the first sync went through the usual door"
    h = html(one, "/shop-link/?step=result")
    assert "Online reports are on ✓ · Bula Café Suva" in h and "Set up Bula Café Suva online" in h and "Sent a test message to Riyeser online" in h
    assert "Head office" not in h.split("Online reports are on", 1)[1].split("</div></div></div>", 1)[0]
    h = html(one)
    assert "Linked to Bula Café Suva (Shop)" in h and "Online reports turned on by" in h
    # new sales go up by themselves
    sell(one, [{"item_id": one["w"], "qty": 1}])
    with one["app"].app_context():
        assert get_db().execute("SELECT COUNT(*) FROM sync_outbox WHERE kind='sale'").fetchone()[0] == 1


def test_a_second_till_joins_the_shop_the_business_already_has(one):
    on = one["online"]
    on.sites = [dict(id=SHOP, code="BULA", name="Bula Café", kind="shop")]
    assert one["admin"].post("/shop-link/reports-on").status_code == 302
    assert not [c for c in on.calls if c[0] == "site_save"], "no second shop is made"
    assert next(c[1] for c in on.calls if c[0] == "site_device_join")["site"] == SHOP
    assert "Joined Bula Café as another till" in html(one, "/shop-link/?step=result")


def test_a_business_with_several_shops_or_head_office_uses_the_codes(one):
    on = one["online"]
    for sites in ([dict(id=SHOP, code="A", name="A", kind="shop"), dict(id="x", code="B", name="B", kind="shop")],
                  [dict(id="h", code="HQ", name="Head office", kind="head_office")]):
        on.sites, on.calls = sites, []
        h = one["admin"].post("/shop-link/reports-on", follow_redirects=True).get_data(as_text=True)
        assert "Your business already has more than one shop" in h and "invite code or head office’s link code" in h
        assert not [c for c in on.calls if c[0] in ("site_save", "site_device_join")]
    with one["app"].app_context():
        assert M.site(get_db()) is None


def test_a_switched_off_shop_holding_the_code_gets_another_code(one):
    one["online"].taken = {"BULACA"}
    assert one["admin"].post("/shop-link/reports-on").status_code == 302
    assert [c[1]["code"] for c in one["online"].calls if c[0] == "site_save"] == ["BULACA", "BULACA2"]


def test_friendly_messages_and_nothing_changes_when_it_doesnt_work(one):
    on, a = one["online"], one["admin"]
    on.admin = False
    h = a.post("/shop-link/reports-on", follow_redirects=True).get_data(as_text=True)
    assert "Only the owner or an admin can turn this on" in h and "owner’s or an admin’s Riyeser account" in h and 'role="alert"' in h
    on.admin, on.offline = True, {"select"}
    h = a.post("/shop-link/reports-on", follow_redirects=True).get_data(as_text=True)
    assert "Riyeser online isn&#39;t reachable right now" in h and "Selling carries on as normal" in h
    with one["app"].app_context():
        assert M.site(get_db()) is None and M.state_get(get_db(), "device_token") is None
    # signed out: asked to log in, nothing sent
    L.forget(one["uid"])
    on.offline, on.calls = set(), []
    assert 'disabled>Turn on online reports' in html(one)
    h = a.post("/shop-link/reports-on", follow_redirects=True).get_data(as_text=True)
    assert "Log in with your Riyeser account" in h and not on.calls


def test_not_linked_to_a_business_yet(one, monkeypatch):
    monkeypatch.setattr("riyeser.password_reset.linked_business", lambda: None)
    h = one["admin"].post("/shop-link/reports-on", follow_redirects=True).get_data(as_text=True)
    assert "This PC isn&#39;t linked to a Riyeser business yet" in h and not one["online"].calls


def test_shop_code():
    assert L.shop_code("Bula Café Suva") == "BULACA" and L.shop_code("7-Eleven") == "7ELEVE"
    assert L.shop_code("Ō") == "SHOP" and L.shop_code("") == "SHOP" and L.shop_code("AB") == "AB"
