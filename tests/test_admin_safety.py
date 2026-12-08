"""Administration and safety in Riyeser POS (owner, 9 Dec 2026): the audit log (with who, what, about what, from where;
can't be changed), Roles (a permission table per role, passed on to people who follow it, their own changes kept),
safe checkout and refunds (sent twice, recorded once), the inactivity lock (off by default) and My password."""
import json
import sqlite3

import pytest

from riyeser import create_app, perms
from riyeser import admin_safety as A
from riyeser.db import get_db, init_db
from riyeser import ledger as L
from tests.test_pos_complete import shop, TODAY   # noqa: F401  (a POS company with Tea and a Tee, signed in as admin)


def _db(s):
    return get_db()


def _add_user(s, username, preset, pw="staff-pass1", extra=None):
    f = {"username": username, "full_name": username.title(), "password": pw, "preset": preset}
    f.update(extra or {})
    r = s["c"].post("/users/save", data=f)
    assert r.status_code in (302, 303), r.data[:300]
    with s["app"].app_context():
        return dict(get_db().execute("SELECT * FROM users WHERE username=?", (username,)).fetchone())


# ---------------------------------------------------------------- audit log
def test_audit_log_records_who_what_where_and_cant_be_changed(shop):
    s, c = shop, shop["c"]
    c.get("/logout")
    c.post("/login", data={"username": "admin", "password": "wrong"}, headers={"User-Agent": "Mozilla/5.0 Chrome/131"})
    c.post("/login", data={"username": "admin", "password": "admin"}, headers={"User-Agent": "Mozilla/5.0 Chrome/131"})
    r = c.post("/pos/sale", json={"method": "card", "lines": [{"item_id": s["tea"], "qty": 1}], "checkout_ref": "a-1"},
               headers={"User-Agent": "pywebview WebView2"}).get_json()
    assert r["ok"]
    with s["app"].app_context():
        db = get_db()
        rows = {x["action"]: x for x in db.execute("SELECT * FROM audit_log")}
        assert {"login_failed", "login", "pos_sale"} <= set(rows)
        sale = rows["pos_sale"]
        assert sale["entity_type"] == "sale" and sale["entity_id"] == r["sale_id"] and sale["ip"] == "127.0.0.1"
        assert "WebView2" in sale["device"]
        with pytest.raises(sqlite3.DatabaseError, match="can't be changed"):
            db.execute("UPDATE audit_log SET details='x' WHERE id=?", (sale["id"],))
        with pytest.raises(sqlite3.DatabaseError, match="can't be changed"):
            db.execute("DELETE FROM audit_log")
        db.rollback()
    page = c.get("/pos/audit").get_data(as_text=True)
    assert "<h1>Audit log</h1>" in page and "Sign-in failed" in page and "Riyeser program" in page
    assert 'class="tnav"' not in page   # back office, never the till
    # filters: a kind of action, and a person
    only = c.get("/pos/audit?kind=Sign-in").get_data(as_text=True)
    assert "Sign-in failed" in only and ">Sale<" not in only
    csv = c.get("/pos/audit.csv?kind=Sales").get_data(as_text=True)
    assert csv.startswith("﻿When,Who,User name,Action") and "Sale" in csv and "Sign-in failed" not in csv
    # the menu: Staff → Audit log
    assert 'href="/pos/audit"' in c.get("/pos/reports").get_data(as_text=True)


def test_audit_log_is_for_setup_access_only(shop):
    s, c = shop, shop["c"]
    _add_user(s, "casey", "cashier")
    c2 = s["app"].test_client()
    c2.post("/login", data={"username": "casey", "password": "staff-pass1"})
    assert c2.get("/pos/audit").status_code in (302, 403)
    assert c2.get("/pos/audit.csv").status_code in (302, 403)


def test_csv_cells_never_run_as_formulas(shop):
    s, c = shop, shop["c"]
    with s["app"].app_context():
        db = get_db()
        A.write(db, "save_item", "=HYPERLINK(\"x\")", user_id=1)
        db.commit()
    assert "'=HYPERLINK" in c.get("/pos/audit.csv").get_data(as_text=True)


# ---------------------------------------------------------------- roles
def test_roles_page_changes_a_role_and_its_followers_keep_their_own_changes(shop):
    s, c = shop, shop["c"]
    casey = _add_user(s, "casey", "cashier")
    # Sam is a cashier who was also given View on Stock just for them
    sam = _add_user(s, "sam", "cashier", extra={"perm_stock": "1"})
    page = c.get("/users/roles").get_data(as_text=True)
    assert "<h1>Roles</h1>" in page and "Cashier" in page and "Casey" in page and "(some areas just for them)" in page
    form = {f"perm_{a}": str(v) for a, v in perms.preset_levels("cashier").items()}
    form.update(perm_stock="2", perm_kitchen="2")   # cashiers may now add products and use the kitchen screen
    r = c.post("/users/roles/cashier", data=form)
    assert r.status_code in (302, 303)
    with s["app"].app_context():
        db = get_db()
        lv = lambda u: perms.levels_for_stored(db.execute("SELECT * FROM users WHERE id=?", (u["id"],)).fetchone())
        assert lv(casey)["stock"] == 2 and lv(casey)["kitchen"] == 2
        assert lv(sam)["stock"] == 1 and lv(sam)["kitchen"] == 2   # Sam's own Stock level is kept
        assert perms.preset_levels("cashier")["stock"] == 2         # new cashiers get it too
        assert "role_change" in {x["action"] for x in db.execute("SELECT action FROM audit_log")}
    dana = _add_user(s, "dana", "cashier")
    assert dana and json.loads(dana["perms"])["stock"] == 2
    # back to standard
    c.post("/users/roles/cashier", data={"reset": "1"})
    with s["app"].app_context():
        db = get_db()
        assert perms.preset_levels("cashier")["stock"] == perms.PRESETS["cashier"][1]["stock"]
        assert perms.levels_for_stored(db.execute("SELECT * FROM users WHERE username='casey'").fetchone())["stock"] == \
            perms.PRESETS["cashier"][1]["stock"]


def test_only_administrators_change_roles(shop):
    s = shop
    _add_user(s, "mia", "manager")
    c2 = s["app"].test_client()
    c2.post("/login", data={"username": "mia", "password": "staff-pass1"})
    r = c2.get("/users/roles", follow_redirects=True)
    assert "<h1>Roles</h1>" not in r.get_data(as_text=True)
    c2.post("/users/roles/cashier", data={"perm_sales": "3"})
    with s["app"].app_context():
        assert A.stored_levels(get_db(), "cashier") is None   # nothing saved
    assert "Administrator" in s["c"].get("/users/roles").get_data(as_text=True)


# ---------------------------------------------------------------- safe checkout and refunds
def test_a_sale_sent_twice_is_one_sale_and_one_stock_deduction(shop):
    s, c = shop, shop["c"]
    body = {"tenders": [{"method": "cash", "tendered": 1000}], "lines": [{"item_id": s["tea"], "qty": 2}],
            "checkout_ref": "tap-1"}
    r1 = c.post("/pos/sale", json=body).get_json()
    r2 = c.post("/pos/sale", json=body).get_json()
    assert r1["ok"] and r2["ok"] and r1["sale_id"] == r2["sale_id"]
    with s["app"].app_context():
        db = get_db()
        assert db.execute("SELECT COUNT(*) FROM pos_sales WHERE checkout_ref='tap-1'").fetchone()[0] == 1
        assert db.execute("SELECT qty_on_hand FROM items WHERE id=?", (s["tea"],)).fetchone()[0] == 18


def test_a_refund_sent_twice_is_recorded_once(shop):
    s, c = shop, shop["c"]
    r = c.post("/pos/sale", json={"method": "card", "lines": [{"item_id": s["tea"], "qty": 3}], "checkout_ref": "rf"}).get_json()
    with s["app"].app_context():
        lid = get_db().execute("SELECT id FROM document_lines WHERE document_id=(SELECT document_id FROM pos_sales"
                               " WHERE id=?)", (r["sale_id"],)).fetchone()[0]
    body = {"reason": "Changed mind", "lines": {str(lid): 1}, "method": "card", "refund_ref": "rf-once"}
    a = c.post(f"/pos/sale/{r['sale_id']}/refund", json=body).get_json()
    b = c.post(f"/pos/sale/{r['sale_id']}/refund", json=body).get_json()
    assert a["ok"] and b["ok"] and a["refund_id"] == b["refund_id"] and b.get("repeat")
    with s["app"].app_context():
        db = get_db()
        assert db.execute("SELECT COUNT(*) FROM pos_refunds WHERE sale_id=?", (r["sale_id"],)).fetchone()[0] == 1
        assert db.execute("SELECT qty_on_hand FROM items WHERE id=?", (s["tea"],)).fetchone()[0] == 18
    # a new refund (its own reference) still works
    c2 = c.post(f"/pos/sale/{r['sale_id']}/refund", json=dict(body, refund_ref="rf-two")).get_json()
    assert c2["ok"] and c2["refund_id"] != a["refund_id"]


# ---------------------------------------------------------------- inactivity lock
def test_inactivity_lock_is_off_until_chosen_and_unlock_keeps_you_signed_in(shop):
    s, c = shop, shop["c"]
    page = c.get("/settings/general").get_data(as_text=True)
    assert "Lock the screen when nobody" in page and "idlelock.js" not in page
    c.post("/settings/general", data={"what": "idle_lock", "idle_lock_minutes": "10"})
    page = c.get("/pos/reports").get_data(as_text=True)
    assert 'idlelock.js' in page and 'data-minutes="10"' in page
    assert c.post("/account/unlock", json={"password": "nope"}).status_code == 400
    assert c.post("/account/unlock", json={"password": "admin"}).get_json()["ok"]
    assert c.get("/pos/reports").status_code == 200   # still signed in
    c.post("/settings/general", data={"what": "idle_lock", "idle_lock_minutes": "7"})   # not a choice: off
    assert "idlelock.js" not in c.get("/pos/reports").get_data(as_text=True)


def test_only_an_administrator_sets_the_lock(shop):
    s = shop
    _add_user(s, "mia", "manager")
    c2 = s["app"].test_client()
    c2.post("/login", data={"username": "mia", "password": "staff-pass1"})
    c2.post("/settings/general", data={"what": "idle_lock", "idle_lock_minutes": "5"})
    with s["app"].app_context():
        assert get_db().execute("SELECT idle_lock_minutes FROM company").fetchone()[0] == 0


# ---------------------------------------------------------------- my password
def test_change_my_password_keeps_this_session_and_signs_out_others(shop):
    s = shop
    _add_user(s, "casey", "cashier")
    me, other = s["app"].test_client(), s["app"].test_client()
    for x in (me, other):
        x.post("/login", data={"username": "casey", "password": "staff-pass1"})
    assert "My password" in me.get("/account/password").get_data(as_text=True)
    assert me.post("/account/password", data={"current": "bad", "password": "new-pass-22", "confirm": "new-pass-22"}).status_code == 400
    assert me.post("/account/password", data={"current": "staff-pass1", "password": "short", "confirm": "short"}).status_code == 400
    assert me.post("/account/password", data={"current": "staff-pass1", "password": "new-pass-22", "confirm": "other-22"}).status_code == 400
    r = me.post("/account/password", data={"current": "staff-pass1", "password": "new-pass-22", "confirm": "new-pass-22"})
    assert r.status_code in (302, 303)
    assert me.get("/account/password").status_code == 200            # this session carries on
    assert other.get("/account/password").status_code in (302, 303)   # the other one signs in again
    fresh = s["app"].test_client()
    assert fresh.post("/login", data={"username": "casey", "password": "new-pass-22"}).status_code in (302, 303)
    with s["app"].app_context():
        assert "password_changed" in {x["action"] for x in get_db().execute("SELECT action FROM audit_log")}
