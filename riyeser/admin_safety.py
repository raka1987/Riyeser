"""Administration and safety (owner, 9 Dec 2026): the audit log's extra detail, roles with an editable permission table,
refunds that can't be recorded twice, and an optional lock after a few minutes without use.

* Audit log: every entry also keeps what it was about (entity and its id), the computer's address and the program or
  browser it came from. Entries can't be changed or deleted (the table refuses it), so the log is a true record.
* Roles: each starting point on the Users screen (Cashier, Supervisor, Manager ...) has a permission table an
  administrator can change. People who follow a role get the change, except in the areas changed just for them.
* Inactivity lock: off unless turned on in Settings → General settings. When on, after 5, 10, 15 or 30 minutes without
  use the screen is covered by a lock that asks for the person's password (or till PIN). The page underneath stays as
  it was, so nothing typed is lost, and the person stays signed in.
"""
import json

from flask import g, has_request_context, request

IDLE_CHOICES = (0, 5, 10, 15, 30)   # minutes; 0 = off (the default)


def ensure_schema(db):
    from .db import _add_columns
    _add_columns(db, "audit_log", (("entity_type", "TEXT"), ("entity_id", "INTEGER"),
                                   ("ip", "TEXT"), ("device", "TEXT")))
    # append-only: an entry once written is never changed or removed
    db.execute("CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log"
               " BEGIN SELECT RAISE(ABORT, 'The audit log can''t be changed.'); END")
    db.execute("CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log"
               " BEGIN SELECT RAISE(ABORT, 'The audit log can''t be changed.'); END")
    db.execute("""CREATE TABLE IF NOT EXISTS role_levels (
        key TEXT PRIMARY KEY,            -- a starting point in riyeser/perms.py PRESETS (cashier, manager ...)
        levels TEXT NOT NULL,            -- {area: level}
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_by INTEGER REFERENCES users(id))""")
    _add_columns(db, "pos_refunds", (("refund_ref", "TEXT"),))
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS pos_refunds_ref ON pos_refunds(refund_ref) WHERE refund_ref IS NOT NULL")
    _add_columns(db, "company", (("idle_lock_minutes", "INTEGER NOT NULL DEFAULT 0"),))


# ---------------------------------------------------------------- audit log
def where_from():
    """(address, device) of the request being served, or (None, None) outside a request."""
    if not has_request_context():
        return None, None
    ip = (request.headers.get("X-Forwarded-For") or request.remote_addr or "").split(",")[0].strip()[:45] or None
    ua = (request.headers.get("User-Agent") or "")[:255] or None
    return ip, ua


def write(db, action, details="", entity=None, entity_id=None, user_id=None):
    """One audit entry. user_id: who did it (default: the signed-in person; None when nobody is signed in)."""
    if user_id is None:
        u = g.get("user") if has_request_context() else None
        user_id = u["id"] if u else None
    ip, ua = where_from()
    db.execute("INSERT INTO audit_log (user_id, action, details, entity_type, entity_id, ip, device)"
               " VALUES (?,?,?,?,?,?,?)", (user_id, action, details, entity, entity_id, ip, ua))


# What each action means, in plain words, for the POS audit log. Anything not listed shows its own name.
LABELS = {
    "login": "Logged in", "login_failed": "Log-in failed", "login_pin": "Logged in with till PIN",
    "login_offline": "Logged in (offline)", "login_pin_failed": "Wrong till PIN at log-in", "login_riyeser": "Logged in with Riyeser", "login_riyeser_central": "Logged in from another Riyeser program",
    "pos_pin_failed": "Wrong till PIN", "screen_unlock": "Unlocked the screen",
    "screen_unlock_failed": "Wrong password on the lock screen", "password_changed": "Changed own password",
    "password_change_failed": "Password change refused (wrong current password)",
    "pos_sale": "Sale", "pos_void": "Sale voided", "pos_refund": "Refund", "pos_exchange_return": "Exchange",
    "pos_return_no_receipt": "Return without receipt", "pos_store_credit_issued": "Store credit issued",
    "pos_price_override": "Price changed at the till", "pos_approval": "Manager approval",
    "pos_till_open": "Till opened", "pos_till_close": "Till closed",
    "stock_adjust": "Stock adjusted", "online_change": "Change from online", "stocktake_start": "Stocktake started", "stocktake_submit": "Stocktake counts sent",
    "stocktake_approve": "Stocktake approved", "stocktake_cancel": "Stocktake cancelled",
    "stock_negative_item": "Sell below zero changed",
    "add_user": "User added", "save_user": "User changed", "delete_user": "User deleted", "remove_user": "User removed",
    "restore_user": "User restored", "pos_pin_set": "Till PIN set", "pos_pin_removed": "Till PIN removed",
    "role_change": "Role permissions changed", "role_reset": "Role set back to standard",
    "settings_features": "General settings changed", "settings_idle_lock": "Inactivity lock changed",
    "pos_setup": "POS setup changed", "pos_cashier_settings": "Cashier settings changed",
    "pos_discount_policy": "Discount rules changed", "pos_approval_rules": "Approval rules changed",
    "save_item": "Product saved", "error": "Program error",
}
GROUPS = {   # the Action filter: a few plain groups, like the reference's
    "Log-in": ("login", "login_failed", "login_pin_failed", "login_pin", "login_offline", "login_riyeser", "login_riyeser_central",
                "pos_pin_failed", "password_changed", "password_change_failed", "screen_unlock", "screen_unlock_failed"),
    "Sales": ("pos_sale", "pos_void", "pos_refund", "pos_exchange_return", "pos_return_no_receipt",
              "pos_store_credit_issued", "pos_price_override", "pos_approval", "pos_till_open", "pos_till_close"),
    "Stock": ("stock_adjust", "stocktake_start", "stocktake_submit", "stocktake_approve", "stocktake_cancel",
              "stock_negative_item", "save_item"),
    "Users & roles": ("add_user", "save_user", "delete_user", "remove_user", "restore_user", "role_change", "role_reset",
                      "pos_pin_set", "pos_pin_removed"),
    "Settings": ("settings_features", "settings_idle_lock", "pos_setup", "pos_cashier_settings", "pos_discount_policy",
                 "pos_approval_rules", "pos_card_set", "pos_card_disabled"),
}


def label(action):
    return LABELS.get(action) or (action or "").replace("_", " ").capitalize()


# ---------------------------------------------------------------- roles
def stored_levels(db, key):
    r = db.execute("SELECT levels FROM role_levels WHERE key=?", (key,)).fetchone()
    if not r:
        return None
    try:
        v = json.loads(r["levels"])
        return v if isinstance(v, dict) else None
    except (TypeError, ValueError):
        return None


def save_role(db, key, new_levels, user_id=None):
    """Save a role's permission table and pass the change on to the people who follow it.

    Someone follows a role when the Users screen shows it as theirs ("Cashier" or "Cashier (customised)"). For each of
    them, an area changes only where their level is still the role's old level: an area given or taken just for them
    (a per-person override) stays as it is. Administrators always keep Full. Returns the number of people updated."""
    from . import perms
    old = perms.preset_levels(key)
    new = {a: int(new_levels.get(a, old.get(a, perms.HIDDEN))) for a in perms.AREA_KEYS}
    offered = perms.presets_for_app()
    followers = []
    for u in db.execute("SELECT * FROM users WHERE role!='admin' AND removed_at IS NULL"
                        if _has_col(db, "users", "removed_at") else "SELECT * FROM users WHERE role!='admin'"):
        k, _custom = perms.closest_preset(u, offered)
        if k == key:
            followers.append(u)
    db.execute("INSERT INTO role_levels (key, levels, updated_by) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET"
               " levels=excluded.levels, updated_at=datetime('now'), updated_by=excluded.updated_by",
               (key, json.dumps(new), user_id))
    changed = 0
    for u in followers:
        have = perms.levels_for_stored(u)
        mine = dict(have)
        for a in perms.AREA_KEYS:
            if have.get(a) == old.get(a, perms.HIDDEN):
                mine[a] = new[a]
        if mine != have:
            db.execute("UPDATE users SET perms=? WHERE id=?", (json.dumps(mine), u["id"]))
            changed += 1
    return changed


def reset_role(db, key):
    """Back to the standard levels (riyeser/perms.py), passed on to followers the same way."""
    from . import perms
    std = dict(perms.PRESETS[key][1])
    n = save_role(db, key, std)
    db.execute("DELETE FROM role_levels WHERE key=?", (key,))
    return n


def _has_col(db, table, col):
    return col in {r["name"] for r in db.execute(f"PRAGMA table_info({table})")}


# ---------------------------------------------------------------- inactivity lock
def idle_minutes(company):
    try:
        m = int((company or {}).get("idle_lock_minutes") or 0)
    except (TypeError, ValueError, AttributeError):
        m = 0
    return m if m in IDLE_CHOICES else 0


def device_name(ua):
    """'Riyeser program', 'Chrome', 'Edge', 'Safari' ... from a User-Agent, for the audit log's Device column."""
    u = ua or ""
    if not u:
        return ""
    for key, name in (("pywebview", "Riyeser program"), ("WebView2", "Riyeser program"), ("Edg/", "Edge"),
                      ("OPR/", "Opera"), ("Firefox/", "Firefox"), ("Chrome/", "Chrome"), ("Safari/", "Safari"),
                      ("python-requests", "Riyeser"), ("Werkzeug", "Test"), ("node", "Riyeser")):
        if key in u:
            return name
    return u[:40]


def idle_lock_minutes():
    """For the templates: the inactivity lock's minutes for this company (0 = off)."""
    try:
        return idle_minutes(g.get("company"))
    except Exception:  # noqa: BLE001
        return 0
