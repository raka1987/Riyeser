"""Multi-shop step 0 (riyeser/multishop.py, riyeser/shop_sync.py): the shop id in the company file, the local outbox of
append-only events with idempotency keys, the background sync agent (sends when online, keeps when offline, never
twice), the till's chip, and the 2.13.0 -> multi-shop upgrade (a backup first). Synthetic data only."""
import json
import os
import sqlite3
import uuid
from pathlib import Path

import pytest

from riyeser import create_app, multishop as M, shop_sync as S
from riyeser.db import get_db
from tests.test_pos_p51_fixtures import nz, q, sell  # noqa: F401
from tests.test_pos_p51_reports import _setup, _day

SITE = "5a5a5a5a-0000-4000-8000-000000000001"
TOKEN = "ab" * 32
DUMP = Path(__file__).parent / "data" / "pos-2.13.0-company.sql"


def join(s, **site):
    with s["app"].app_context():
        db = get_db()
        M.join(db, dict(workspace_id="11111111-1111-4111-8111-111111111111", role="till", device_id="d-1", token=TOKEN,
                        site=dict(dict(id=SITE, code="NADI", name="Nadi Airport", kind="shop", timezone="Pacific/Fiji",
                                       day_end="midnight"), **site)))
        db.commit()


def outbox(s, kind=None):
    rows = q(s, "SELECT seq, event_id, kind, site_id, business_date, payload, payload_hash, acked_at, refused FROM"
                " sync_outbox ORDER BY seq")
    return [dict(seq=r[0], event_id=r[1], kind=r[2], site_id=r[3], business_date=r[4], payload=json.loads(r[5]),
                 hash=r[6], acked=r[7], refused=r[8]) for r in rows if kind is None or r[2] == kind]


class FakeServer:
    """Riyeser online's sync_push, kept in memory: one row per event id, "already had" for a second copy."""

    def __init__(self):
        self.rows = {}
        self.calls = 0
        self.offline = False
        self.lose_reply = False

    def push(self, token, events):
        self.calls += 1
        if self.offline:
            raise S.Offline("no internet")
        assert token == TOKEN
        acked, dup = [], []
        for e in events:
            assert e["site_id"] == SITE
            if e["event_id"] in self.rows:
                dup.append(e["event_id"])
            else:
                self.rows[e["event_id"]] = e
                acked.append(e["event_id"])
        if self.lose_reply:       # the server kept them, but the answer never reached the PC
            self.lose_reply = False
            raise S.Offline("reply lost")
        return dict(acked=acked, duplicate=dup, refused=[], site=dict(id=SITE, name="Nadi Airport", day_end="till_close"))


def agent(s, server, clock=None):
    t = {"now": 1_000_000.0}
    a = S.Agent(str(s["app"].config["DATABASE"]), transport=server, clock=clock or (lambda: t["now"]))
    return a, t


# ---------------------------------------------------------------- the company file
def test_a_file_not_joined_to_a_shop_writes_nothing_and_looks_as_before(nz):
    sell(nz, [{"item_id": nz["w"], "qty": 1}])
    assert outbox(nz) == []
    with nz["app"].app_context():
        assert M.site(get_db()) is None
        assert S.status(get_db())["on"] is False
    page = nz["admin"].get("/pos/").get_data(as_text=True)
    assert 'id="syncChip"' not in page
    # every product has an id that is the same in every file (head office makes them in step B)
    uids = [r[0] for r in q(nz, "SELECT uid FROM items")]
    assert uids and all(uuid.UUID(u) for u in uids) and len(set(uids)) == len(uids)


def test_joined_every_sale_refund_and_close_is_one_event_in_the_same_transaction(nz):
    join(nz)
    assert [e["kind"] for e in outbox(nz)] == ["stock_snapshot"]          # the shop's stock when it joins
    a, b, c = _setup(nz)                                                  # 3 sales, 1 refund
    kinds = [e["kind"] for e in outbox(nz)]
    assert kinds == ["stock_snapshot", "sale", "sale", "sale", "refund"]
    ev = outbox(nz)
    assert all(e["site_id"] == SITE for e in ev)
    assert [e["seq"] for e in ev] == sorted(e["seq"] for e in ev)
    ids = [e["event_id"] for e in ev]
    assert len(set(ids)) == len(ids) and all(uuid.UUID(i).version == 7 for i in ids)
    assert ids == sorted(ids), "time-ordered ids"
    sale = ev[1]["payload"]
    assert sale["sale_id"] == a["sale_id"] and sale["total"] == 23000 and sale["tax_word"] == "GST"
    assert sale["lines"][0]["cost"] == 12000 and sale["lines"][0]["item_uid"]
    assert sale["tenders"] == {"cash": 23000}
    for e in ev:   # no secrets in an event
        assert not any(w in json.dumps(e["payload"]).lower() for w in ("pin", "password", "card_number", "token"))
    # a sale that fails leaves no event (the outbox row is in the sale's own transaction)
    n = len(outbox(nz))
    bad = nz["admin"].post("/pos/sale", json=dict(till_id=1, lines=[{"item_id": nz["w"], "qty": 1}],
                                                  tenders=[{"method": "cash", "tendered": 1}]))
    assert bad.get_json()["ok"] is False and len(outbox(nz)) == n
    # the void and the till close
    r = nz["admin"].post(f"/pos/sale/{b['sale_id']}/void", data={"reason": "Wrong item"})
    assert r.status_code in (302, 200)
    assert outbox(nz)[-1]["kind"] == "void" and outbox(nz)[-1]["payload"]["sale_id"] == b["sale_id"]
    with nz["app"].app_context():
        db = get_db()
        sh = db.execute("SELECT id FROM pos_shifts WHERE status='open'").fetchone()
    if sh:
        nz["admin"].post("/pos/close", data={"till": 1, "reason": "Synthetic count"})
        assert "till_close" in [e["kind"] for e in outbox(nz)]


def test_events_are_append_only(nz):
    join(nz)
    sell(nz, [{"item_id": nz["w"], "qty": 1}])
    with nz["app"].app_context():
        db = get_db()
        with pytest.raises(sqlite3.IntegrityError, match="never changed"):
            db.execute("UPDATE sync_outbox SET payload='{}' WHERE kind='sale'")
        db.rollback()
        with pytest.raises(sqlite3.IntegrityError, match="never deleted"):
            db.execute("DELETE FROM sync_outbox WHERE kind='sale'")
        db.rollback()
        # once Riyeser online has it, marking it sent is allowed (and only that)
        db.execute("UPDATE sync_outbox SET acked_at='2026-12-04 10:00:00' WHERE kind='sale'")
        db.commit()


def test_the_day_a_sale_counts_on_follows_the_shops_setting(nz):
    join(nz, day_end="till_close")
    with nz["app"].app_context():
        db = get_db()
        db.execute("INSERT INTO pos_shifts (id, till_id, opened_at) VALUES (900, 1, '2026-12-03 18:00:00')")
        assert M.business_date(db, "2026-12-04 01:30:00", 900) == "2026-12-03"   # till close: the evening's day
        db.execute("UPDATE company SET site_day_end='midnight'")
        assert M.business_date(db, "2026-12-04 01:30:00", 900) == "2026-12-04"   # midnight in the shop's zone
        db.rollback()


# ---------------------------------------------------------------- the sync agent
def test_the_agent_sends_in_order_and_marks_them_sent(nz):
    join(nz)
    _setup(nz)
    srv = FakeServer()
    a, t = agent(nz, srv)
    a.step()
    assert len(srv.rows) == 5 and all(e["acked"] for e in outbox(nz))
    assert [srv.rows[e["event_id"]]["seq"] for e in outbox(nz)] == [e["seq"] for e in outbox(nz)]
    with nz["app"].app_context():
        st = S.status(get_db())
        assert st["state"] == "up_to_date" and st["waiting"] == 0 and st["text"] == "Up to date"
        assert M.site(get_db())["day_end"] == "till_close", "the shop's settings come back from Riyeser online"


def test_offline_it_queues_with_a_calm_count_and_backs_off_then_catches_up(nz):
    join(nz)
    srv = FakeServer()
    srv.offline = True
    a, t = agent(nz, srv)
    a.step()                                   # the stock figures can't go
    for _ in range(3):
        assert sell(nz, [{"item_id": nz["w"], "qty": 1}])["ok"]      # the till keeps selling
    t["now"] += 31
    assert a.step() == 60                      # 30 s, then 60 s ...
    with nz["app"].app_context():
        st = S.status(get_db())
    assert st["state"] == "offline" and st["text"] == "Offline · 3 sales waiting to send" and st["sales_waiting"] == 3
    page = nz["admin"].get("/pos/").get_data(as_text=True)
    assert 'id="syncChip"' in page and "alert(" not in page.split('id="syncChip"')[1][:1500]
    assert nz["admin"].get("/multishop/status").get_json()["text"] == "Offline · 3 sales waiting to send"
    calls = srv.calls
    assert a.step() > 1 and srv.calls == calls, "waits before trying again"
    waits = []
    for _ in range(8):
        t["now"] += 10_000
        waits.append(a.step())
    assert max(waits) == 15 * 60, "never more than 15 minutes"
    srv.offline = False
    t["now"] += 10_000
    a.step()
    assert len(srv.rows) == 4 and all(e["acked"] for e in outbox(nz))
    with nz["app"].app_context():
        assert S.status(get_db())["state"] == "up_to_date"


def test_a_lost_reply_or_a_second_send_never_counts_a_sale_twice(nz):
    join(nz)
    sell(nz, [{"item_id": nz["w"], "qty": 1}])
    srv = FakeServer()
    srv.lose_reply = True
    a, t = agent(nz, srv)
    a.step()                                   # the server has them, the PC doesn't know
    assert len(srv.rows) == 2 and not any(e["acked"] for e in outbox(nz))
    t["now"] += 100
    a.step()                                   # sent again: "already had", marked sent, still one row each
    assert len(srv.rows) == 2 and all(e["acked"] for e in outbox(nz))
    assert srv.calls == 2


def test_a_refused_event_is_kept_with_the_reason(nz):
    join(nz)

    class Refusing(FakeServer):
        def push(self, token, events):
            return dict(acked=[e["event_id"] for e in events[1:]], refused=[dict(event_id=events[0]["event_id"],
                                                                                 why="This PC isn't in that shop.")])
    sell(nz, [{"item_id": nz["w"], "qty": 1}])
    a, _ = agent(nz, Refusing())
    a.step()
    ev = outbox(nz)
    assert ev[0]["refused"] == "This PC isn't in that shop." and ev[0]["acked"] is None and ev[1]["acked"]
    with nz["app"].app_context():
        assert S.status(get_db())["refused"] == 1


def test_paused_or_not_joined_sends_nothing(nz):
    srv = FakeServer()
    a, _ = agent(nz, srv)
    a.step()
    assert srv.calls == 0
    join(nz)
    nz["admin"].post("/multishop/", data={"do": "pause"})
    a.step()
    assert srv.calls == 0
    with nz["app"].app_context():
        assert S.status(get_db())["state"] == "paused"
    nz["admin"].post("/multishop/", data={"do": "resume"})
    a.step()
    assert srv.calls == 1


def test_the_agent_never_makes_a_company_file(tmp_path):
    path = tmp_path / "none-yet.db"
    assert S.Agent(str(path), transport=FakeServer()).step() == S.IDLE
    assert not path.exists(), "the program's first-run setup must still see no company file"


def test_http_transport_offline_and_refused(nz):
    import urllib.error

    def no_net(req, timeout):
        raise urllib.error.URLError("no route to host")
    with pytest.raises(S.Offline):
        S.HttpTransport("https://example.invalid", "k", opener=no_net).push(TOKEN, [])

    def refused(req, timeout):
        import io
        raise urllib.error.HTTPError(req.full_url, 400, "Bad", {}, io.BytesIO(b'{"message":"That PC was removed."}'))
    with pytest.raises(S.Refused, match="removed"):
        S.HttpTransport("https://example.invalid", "k", opener=refused).push(TOKEN, [])
    seen = {}

    class R:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return b'{"acked":["x"]}'

    def ok(req, timeout):
        seen.update(url=req.full_url, body=json.loads(req.data), key=req.headers.get("Apikey"))
        return R()
    assert S.HttpTransport("https://h.test/", "pub", opener=ok).push(TOKEN, [{"event_id": "x"}]) == {"acked": ["x"]}
    assert seen["url"] == "https://h.test/rest/v1/rpc/sync_push" and seen["body"]["token"] == TOKEN


def test_central_joins_the_pc_through_the_local_api(nz):
    from riyeser.views.online import token
    c = nz["app"].test_client()
    with nz["app"].app_context():
        h = {"X-Riyeser-Token": token(nz["app"])}
    bad = c.post("/online/api/shop/join", json={"site": {"id": "nope"}}, headers=h)
    assert bad.status_code == 400
    assert c.post("/online/api/shop/join", json={"site": {"id": SITE}}, headers={"X-Riyeser-Token": "x"}).status_code == 401
    r = c.post("/online/api/shop/join", headers=h, json=dict(workspace_id="w", token=TOKEN, role="till", device_id="d",
                                                             site=dict(id=SITE, code="NADI", name="Nadi Airport")))
    assert r.get_json()["ok"] and r.get_json()["site"]["name"] == "Nadi Airport"
    assert c.get("/online/api/shop/status", headers=h).get_json()["shop"] == "Nadi Airport"
    page = nz["admin"].get("/multishop/").get_data(as_text=True)
    assert "Nadi Airport" in page and "Stock figures" in page and "The day ends" in page
    assert "From this PC" in page
    # a PC joined from another PC: Central collects its shop and key by itself and hands them over (picked_up)
    r = c.post("/online/api/shop/join", headers=h, json=dict(workspace_id="w", token="cd" * 32, role="till", device_id="d", picked_up=True,
                                                             site=dict(id=SITE, code="NADI", name="Nadi Airport")))
    assert r.get_json()["ok"]
    assert "Collected its shop and key by itself" in nz["admin"].get("/multishop/").get_data(as_text=True)
    assert c.get("/online/api/shop/status", headers=h).get_json()["joined_how"] == "collected"
    assert c.post("/online/api/shop/leave", headers=h).get_json()["ok"]
    with nz["app"].app_context():
        assert M.site(get_db()) is None
        assert M.waiting(get_db())[0] == 2, "nothing unsent is lost when the PC stops sending (stock figures from each join)"


# ---------------------------------------------------------------- the same reports as the POS (and the vectors)
def test_reports_from_events_match_pos_insights_exactly(nz):
    join(nz)
    a, b, c = _setup(nz)
    nz["admin"].post(f"/pos/sale/{c['sale_id']}/void", data={"reason": "Synthetic"})
    day = _day(nz)
    events = [dict(kind=e["kind"], site_id=e["site_id"], site_name="Nadi Airport", payload=e["payload"])
              for e in outbox(nz) if e["kind"] in M.SALE_KINDS]
    with nz["app"].app_context():
        from riyeser import pos_insights as PI
        db = get_db()
        pairs = {"item": "by_item", "category": "by_category", "cashier": "by_cashier", "hour": "by_hour",
                 "shop": "by_location"}
        vectors = []
        for by, kind in pairs.items():
            want = PI.report(db, kind, day, day, {})
            got = M.report_from_events(events, by)
            for k in ("net_qty", "gross", "refunds", "discount", "net", "tax", "profit"):
                assert sum((r[k] or 0) for r in got) == want["total"][k], (by, k)
            assert sorted(r["count"] for r in got) == sorted(r["count"] for r in want["rows"]), by
            vectors.append(dict(by=by, total={k: want["total"][k] for k in ("net_qty", "gross", "refunds", "discount",
                                                                            "net", "tax", "profit")},
                                rows=sorted([{k: r[k] for k in ("name", "count", "net_qty", "gross", "refunds",
                                                                 "discount", "net", "tax", "profit")} for r in got],
                                            key=lambda r: str(r["name"]))))
    out = Path(__file__).parent / "data" / "multishop-report-vectors.json"
    doc = dict(note="Made by tests/test_multishop.py from a synthetic POS file: the events and pos_insights' own totals."
                    " The Control centre's shopReport (desktop/test/fixtures) must give the same.",
               events=[dict(e, payload={k: v for k, v in e["payload"].items()}) for e in events], reports=vectors)
    if os.environ.get("RIYESER_WRITE_VECTORS") == "1":   # remake the file the Control centre's tests read
        out.write_text(json.dumps(doc, indent=1, sort_keys=True) + "\n")
    # the kept file is itself right: its events give its own totals (the Control centre checks the same)
    kept = json.loads(out.read_text())
    for r in kept["reports"]:
        got = M.report_from_events(kept["events"], r["by"])
        for k, v in r["total"].items():
            assert sum((x[k] or 0) for x in got) == v, (r["by"], k)


# ---------------------------------------------------------------- the upgrade
@pytest.fixture
def file_213(tmp_path, monkeypatch):
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    monkeypatch.setenv("RIYESER_DOCS", str(tmp_path / "docs"))
    path = tmp_path / "shop.db"
    con = sqlite3.connect(path)
    con.executescript(DUMP.read_text())
    con.close()
    return path


def _rows(path, sql):
    con = sqlite3.connect(path)
    try:
        return con.execute(sql).fetchall()
    finally:
        con.close()


def test_a_213_file_upgrades_safely_with_a_backup_first(file_213, tmp_path):
    before = dict(items=_rows(file_213, "SELECT id, sku, qty_on_hand FROM items ORDER BY id"),
                  docs=_rows(file_213, "SELECT id, number, total FROM documents ORDER BY id"),
                  sales=_rows(file_213, "SELECT * FROM pos_sales ORDER BY id"))
    assert "sync_outbox" not in {r[0] for r in _rows(file_213, "SELECT name FROM sqlite_master")}
    app = create_app({"TESTING": True, "DATABASE": str(file_213)})
    app.test_client().get("/login")
    bk = sorted((tmp_path / "docs").rglob("*.db"))
    assert len(bk) == 1 and "Before multi-shop" in str(bk[0])
    assert "sync_outbox" not in {r[0] for r in _rows(bk[0], "SELECT name FROM sqlite_master")}, "the copy is the 2.13.0 file"
    names = {r[0] for r in _rows(file_213, "SELECT name FROM sqlite_master")}
    assert {"sync_outbox", "sync_inbox", "sync_state"} <= names
    assert _rows(file_213, "SELECT site_id FROM company") == [(None,)], "still single-site: nothing changes"
    assert _rows(file_213, "SELECT 1 FROM data_fixes WHERE key='multishop_0'") == [(1,)]
    assert _rows(file_213, "SELECT id, sku, qty_on_hand FROM items ORDER BY id") == before["items"]
    assert _rows(file_213, "SELECT id, number, total FROM documents ORDER BY id") == before["docs"]
    assert [r[:len(b)] for r, b in zip(_rows(file_213, "SELECT * FROM pos_sales ORDER BY id"), before["sales"])] == before["sales"]   # 2.14.1 adds void_reason, voided_at, voided_by
    assert all(r[0] for r in _rows(file_213, "SELECT uid FROM items"))
    # opened again: no second backup
    create_app({"TESTING": True, "DATABASE": str(file_213)}).test_client().get("/login")
    assert len(sorted((tmp_path / "docs").rglob("*.db"))) == 1


def test_a_failed_multishop_upgrade_puts_the_213_file_back(file_213, tmp_path, monkeypatch):
    original = _rows(file_213, "SELECT name, sql FROM sqlite_master ORDER BY name")

    def broken(db):
        db.execute("ALTER TABLE company ADD COLUMN site_id TEXT")
        raise RuntimeError("synthetic failure half way through")
    monkeypatch.setattr(M, "ensure_schema", broken)
    app = create_app({"TESTING": True, "DATABASE": str(file_213)})
    with pytest.raises(RuntimeError):
        app.test_client().get("/login")
    assert _rows(file_213, "SELECT name, sql FROM sqlite_master ORDER BY name") == original
    monkeypatch.undo()
    monkeypatch.setenv("RIYESER_DOCS", str(tmp_path / "docs"))
    monkeypatch.setenv("RIYESER_APP_EDITION", "pos")
    create_app({"TESTING": True, "DATABASE": str(file_213)}).test_client().get("/login")
    assert _rows(file_213, "SELECT 1 FROM data_fixes WHERE key='multishop_0'") == [(1,)]
