"""Help → Updates in every program built from this code (Accounting Basics and Plus, POS, Invoices, Bookings, Estimate):
the version and whether Riyeser Central has an update ready, and Update now / Choose a time…, which Central does. The
program only reads Central's central.json and writes a request file (riyeser/program_updates.py); it never installs."""
import json
import os
import time

import pytest
from werkzeug.security import generate_password_hash

from riyeser import create_app, program_updates as pu
from riyeser.db import get_db, init_db
from riyeser.views import updates as upd_view

NOW = int(time.time() * 1000)
EDITIONS = {"pos": ("pos", "Riyeser POS"), "plus": ("accounting", "Riyeser Accounting Plus"),
            "basics": ("accounting-basics", "Riyeser Accounting Basics"), "invoices": ("invoices", "Riyeser Invoices"),
            "bookings": ("bookings", "Riyeser Bookings"), "estimate": ("estimate", "Riyeser Estimate")}


def central(rd, pid="pos", latest="9.9.0", **x):
    now = int(time.time() * 1000)   # written now: the suite can take longer than Central's three minutes
    s = dict(v=1, central=dict(version="1.15.0", at=now), mode="outside", inWork=False, workEnd="18:00", canApprove=False,
             demo=False, checkedAt=NOW - 60000,
             programs={pid: dict(installed="2.14.0", latest=latest, notes="Faster end of day and a clearer till count",
                                 waiting="", scheduled=None)})
    s.update(x)
    (rd / "updates").mkdir(parents=True, exist_ok=True)
    (rd / "updates" / "central.json").write_text(json.dumps(s))
    return s


def client(tmp_path, monkeypatch, edition="pos", staff=False, central_installed=True):
    monkeypatch.setenv("RIYESER_APP_EDITION", edition)
    monkeypatch.setenv("APPDATA", str(tmp_path / "Roaming"))
    monkeypatch.setenv("LOCALAPPDATA", str(tmp_path / "Local"))
    rd = tmp_path / "Roaming" / "Riyeser"
    rd.mkdir(parents=True)
    if central_installed:
        d = tmp_path / "Local" / "Programs" / "riyeser-central"
        d.mkdir(parents=True)
        (d / "Riyeser Central.exe").write_bytes(b"")
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db"), "LOCAL_RESET": True})
    with app.app_context():
        init_db("Sample Trading Co", "demo-pass1")
        db = get_db()
        db.execute("INSERT INTO users (username, password_hash, full_name, role, perms) VALUES ('priya',?,?,?,?)",
                   (generate_password_hash("staff-pass1"), "Priya", "accountant", json.dumps({"sales": 2})))
        db.commit()
    c = app.test_client()
    who = ("priya", "staff-pass1") if staff else ("admin", "demo-pass1")
    assert c.post("/login", data={"username": who[0], "password": who[1]}).status_code in (302, 303)
    return app, c, rd


def page(c):
    return c.get("/help/updates").get_data(as_text=True)


@pytest.mark.parametrize("edition", list(EDITIONS))
def test_every_program_has_help_updates_up_to_date(tmp_path, monkeypatch, edition):
    from riyeser import __version__
    pid, name = EDITIONS[edition]
    _app, c, rd = client(tmp_path, monkeypatch, edition)
    central(rd, pid, latest=__version__)
    html = page(c)
    assert f"{name} {__version__}" in html and "✓ Up to date" in html
    assert "Update now" not in html.split("<script>")[0]
    home = c.get("/help/updates").get_data(as_text=True)
    assert 'class="helpmenu"' in home and "/help/updates" in home and "updot" not in home.split("</header>")[0].split("helpmenu")[1][:120]


def test_update_ready_shows_whats_new_update_now_and_a_dot(tmp_path, monkeypatch):
    _app, c, rd = client(tmp_path, monkeypatch, "plus")
    central(rd, "accounting", latest="2.15.0")
    html = page(c)
    assert "2.15.0 is ready" in html and "What’s new:" in html and "Faster end of day" in html
    assert 'data-up="now"' in html and "Choose a time…" in html
    assert 'summary class="tlink updot"' in html            # the only signal: a small dot on the Help menu
    assert c.get("/help/updates/status.json").get_json()["dot"] is True


def test_staff_during_work_hours_choose_a_time_only(tmp_path, monkeypatch):
    _app, c, rd = client(tmp_path, monkeypatch, "invoices", staff=True)
    central(rd, "invoices", latest="2.15.0", inWork=True)
    html = page(c)
    assert "Choose a time…" in html and 'data-up="now"' not in html and "work hours" in html
    assert "Tonight, after 6:00 pm" in html


def test_only_when_i_approve_admins_update_others_are_told(tmp_path, monkeypatch):
    _app, c, rd = client(tmp_path, monkeypatch, "pos", staff=True)
    central(rd, "pos", latest="2.15.0", mode="approve")
    html = page(c)
    assert "Your administrator will update this." in html and "Choose a time…" not in html and 'data-up="now"' not in html
    r = c.post("/help/updates/ask", json={"action": "now"}).get_json()
    assert r["state"] == "refused" and "administrator" in r["message"]


def test_admin_in_approve_mode_can_update_now(tmp_path, monkeypatch):
    _app, c, rd = client(tmp_path, monkeypatch, "pos")
    central(rd, "pos", latest="2.15.0", mode="approve", inWork=True)
    assert 'data-up="now"' in page(c)


def test_an_open_till_offers_after_closing_the_till(tmp_path, monkeypatch):
    app, c, rd = client(tmp_path, monkeypatch, "pos")
    central(rd, "pos", latest="2.15.0")
    with app.app_context():
        db = get_db()
        db.execute("INSERT INTO pos_shifts (till_id, status) VALUES (1, 'open')")
        db.commit()
    html = page(c)
    assert "Before Riyeser POS updates" in html and "The till is still open" in html
    assert "Update after closing the till" in html and 'data-up="now"' not in html
    asked = []
    monkeypatch.setattr(pu, "ask", lambda *a, **k: asked.append((a, k)) or {"ok": True, "state": "scheduled", "message": "Scheduled."})
    r = c.post("/help/updates/ask", json={"action": "now"}).get_json()
    assert r["state"] == "busy" and r["later"] == "Update after closing the till" and not asked
    r = c.post("/help/updates/ask", json={"action": "after-close"}).get_json()
    assert r["state"] == "scheduled" and asked[0][0] == ("pos", "after-close")


def test_a_sale_on_the_till_holds_update_now(tmp_path, monkeypatch):
    _app, c, rd = client(tmp_path, monkeypatch, "pos")
    central(rd, "pos", latest="2.15.0")
    monkeypatch.setattr(pu, "ask", lambda *a, **k: pytest.fail("asked Central with a sale open"))
    r = c.post("/help/updates/ask", json={"action": "now", "cart": True}).get_json()
    assert r["state"] == "busy" and "sale is open" in r["message"]


def test_update_now_hands_the_job_to_central(tmp_path, monkeypatch):
    _app, c, rd = client(tmp_path, monkeypatch, "pos")
    central(rd, "pos", latest="2.15.0")
    asked = []

    def fake(pid, action, **k):
        asked.append((pid, action, k))
        return {"ok": True, "state": "closing", "message": "Closing to update to 2.15.0. It opens again by itself in about a minute."}
    monkeypatch.setattr(pu, "ask", fake)
    r = c.post("/help/updates/ask", json={"action": "now"}).get_json()
    assert r["state"] == "closing" and asked[0][:2] == ("pos", "now") and asked[0][2]["admin"] is True
    # someone on the office network can look, but not update this PC
    r2 = c.post("/help/updates/ask", json={"action": "now"}, environ_base={"REMOTE_ADDR": "192.168.1.20"})
    assert r2.status_code == 403
    assert c.post("/help/updates/ask", json={"action": "install"}).status_code == 400


def test_without_central_the_version_and_riyeser_com(tmp_path, monkeypatch):
    from riyeser import __version__
    _app, c, rd = client(tmp_path, monkeypatch, "pos", central_installed=False)
    html = page(c)
    assert f"Riyeser POS {__version__}" in html and f"Version {__version__}" in html
    assert "https://riyeser.com/download/pos.html" in html and "Get Riyeser Central" in html
    assert "https://riyeser.com/download/central.html" in html


def test_central_installed_but_closed(tmp_path, monkeypatch):
    _app, c, rd = client(tmp_path, monkeypatch, "estimate")
    central(rd, "estimate", latest="2.15.0", central=dict(version="1.15.0", at=int(time.time() * 1000) - 10 * 60000))
    html = page(c)
    assert "2.15.0 is out" in html and "Open Riyeser Central" in html and "riyeser.com" in html
    started = []
    from riyeser.views import links
    monkeypatch.setattr(links, "open_app", lambda exe, args=(): started.append(exe))
    c.post("/help/updates/central")
    assert started and started[0].endswith("Riyeser Central.exe")


def test_ask_writes_one_small_request_and_reads_centrals_answer(tmp_path):
    folder = tmp_path / "u"
    seen = {}

    def central_answers(_s):
        f = folder / "request-pos.json"
        if f.exists():
            r = json.loads(f.read_text())
            seen.update(r)
            (folder / "reply-pos.json").write_text(json.dumps({"v": 1, "id": "pos", "nonce": r["nonce"], "ok": True,
                                                               "state": "scheduled", "message": "Scheduled."}))
    r = pu.ask("pos", "at", at=NOW + 3600000, version="2.14.0", admin=False, by="Tevita", folder=str(folder),
               sleep=central_answers, timeout=1, poll=0.1)
    assert r["state"] == "scheduled"
    assert set(seen) == {"v", "id", "action", "at", "version", "admin", "by", "nonce", "ts"} and seen["by"] == "Tevita"
    none = pu.ask("pos", "now", folder=str(tmp_path / "x"), sleep=lambda s: None, timeout=0.3, poll=0.1)
    assert none["state"] == "no-answer" and "Open Riyeser Central" in none["message"]
    assert not os.path.exists(tmp_path / "x" / "request-pos.json")
    with pytest.raises(ValueError):
        pu.ask("pos", "install", folder=str(folder))


def test_view_rules_match_central():
    info = dict(id="pos", name="Riyeser POS", version="2.14.0", admin=False, central_installed=True, local=True)
    s = dict(v=1, central=dict(at=NOW), mode="outside", inWork=True, workEnd="17:30", canApprove=False, checkedAt=NOW,
             programs=dict(pos=dict(latest="2.15.0")))
    v = pu.view_for(info, s, NOW)
    assert v["now"] is False and v["schedule"] is True and v["tonight"] == "Tonight, after 5:30 pm"
    assert pu.view_for(dict(info, admin=True), s, NOW)["now"] is True
    assert pu.view_for(info, dict(s, canApprove=True), NOW)["now"] is True
    assert pu.view_for(info, dict(s, mode="asap"), NOW)["now"] is True
    assert pu.view_for(info, dict(s, demo=True), NOW)["dot"] is False
    assert pu.view_for(dict(info, local=False), dict(s, inWork=False), NOW)["now"] is False
    assert pu.view_for(info, dict(s, programs=dict(pos=dict(latest="2.15.0", scheduled=-1))), NOW)["message"] == "Scheduled: tonight, after 5:30 pm."
    assert pu.view_for(info, dict(s, central=dict(at=NOW - pu.STALE_MS - 1)), NOW)["state"] == "central-closed"
    assert pu.newer("2.10.0", "2.9.9") and not pu.newer("2.14.0", "2.14.0")
    assert upd_view is not None
