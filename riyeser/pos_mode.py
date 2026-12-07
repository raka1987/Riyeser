"""The till's business type is locked (POS 2.13.0; the owner's decision of 4 December 2026).

The till runs only in the type it is set to (Retail or Restaurant; there is no mixed mode), and nobody can switch it
from the till. An administrator changes it in POS setup, and only with
  * a reason ("Why are you changing this?"),
  * a plain summary of what changes, shown first (e.g. "Tables, kitchen dockets and takeaway orders will be switched
    off"),
  * every open table paid or cancelled first (moving to Retail), and
  * a record: who, from what to what, the reason and the time (pos_mode_changes and the audit trail).
In Retail the program refuses the restaurant pages and actions (tables, moving and splitting bills, kitchen dockets,
the kitchen screen), not only hides them. Old restaurant sales, orders and their history are kept.

2.14.1 (the owner, 5 Dec 2026): the till never mentions the other business type. In Retail the restaurant buttons
simply aren't there; opening a restaurant page directly goes quietly to the till (the back office's Tables and
Kitchen & screens settings go to POS setup instead), with no banner. Actions are still refused (403), with a neutral
message that doesn't name the other type.
"""
from .db import audit

RESTAURANT_ONLY = {"pos.move_order", "pos.merge_order", "pos.move_items", "pos.split_bill", "pos.pay_part",
                   "pos.undo_split", "pos.tables_setup", "pos.docket", "pos.kitchen_setup", "pos.order_collected"}
REFUSED = "That isn't part of this till."
# back-office settings pages: a direct visit in Retail goes to POS setup (where the business type is), not the till
SETUP_PAGES = {"pos.tables_setup", "pos.kitchen_setup"}


def ensure_schema(db):
    db.execute("""CREATE TABLE IF NOT EXISTS pos_mode_changes (
        id INTEGER PRIMARY KEY, from_mode TEXT NOT NULL, to_mode TEXT NOT NULL, reason TEXT NOT NULL,
        summary TEXT, user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")


def current(db):
    r = db.execute("SELECT pos_mode FROM company WHERE id=1").fetchone()
    return r[0] if r and r[0] in ("retail", "restaurant") else "retail"


def open_tables(db):
    """Open dine-in orders and bills that must be paid or cancelled before the till becomes Retail."""
    return db.execute("SELECT COUNT(*) FROM pos_orders WHERE order_type='dine_in' AND status IN ('open','billing')"
                      ).fetchone()[0]


def _names(modes, mode, keys):
    names = dict((k, n) for k, n, _ in modes[mode]["features"])
    return [names[k] for k in sorted(keys, key=list(names).index) if k in names]


def _join(xs):
    xs = list(xs)
    return xs[0] if len(xs) == 1 else ", ".join(xs[:-1]) + " and " + xs[-1]


def summary(modes, old, new, old_on, new_on):
    """What changes, in plain words."""
    if old == new:
        return ""
    off = [n for n in _names(modes, old, old_on) if n not in _names(modes, new, new_on)]
    on = [n for n in _names(modes, new, new_on) if n not in _names(modes, old, old_on)]
    out = [f"The till becomes {modes[new]['name']}."]
    if off:
        out.append(f"{_join(off)} will be switched off.")
    if on:
        out.append(f"{_join(on)} will be switched on.")
    if new == "retail":
        out.append("The kitchen screen and table pages will be refused. Past restaurant sales and orders are kept.")
    return " ".join(out)


def check_change(db, user, old, new, reason):
    """None when the change may go ahead, else why not (a plain sentence)."""
    if old == new:
        return None
    if user["role"] != "admin":
        return "Only an administrator can change the business type."
    if not (reason or "").strip():
        return "Say why you're changing the business type (Why are you changing this?)."
    if new == "retail":
        n = open_tables(db)
        if n:
            return (f"{n} table{' is' if n == 1 else 's are'} still open. Pay or cancel {'it' if n == 1 else 'them'}"
                    f" at the till first, then change the business type.")
    return None


def record(db, user, old, new, reason, text):
    db.execute("INSERT INTO pos_mode_changes (from_mode, to_mode, reason, summary, user_id) VALUES (?,?,?,?,?)",
               (old, new, reason.strip()[:300], text, user["id"]))
    audit(db, "pos_mode_change", f"{old} -> {new} by {user['username']}: {reason.strip()[:300]}")


def history(db):
    return db.execute("SELECT m.*, COALESCE(u.full_name, u.username) who FROM pos_mode_changes m LEFT JOIN users u ON"
                      " u.id=m.user_id ORDER BY m.id DESC LIMIT 20").fetchall()


def refuse_request(db, endpoint, json_body=None):
    """Why this request is refused in Retail (None when it is allowed)."""
    if current(db) != "retail":
        return None
    if endpoint in RESTAURANT_ONLY or (endpoint or "").startswith("kds.") and endpoint not in ("kds.pair", "kds.unpair"):
        return REFUSED
    if endpoint == "pos.save_order" and isinstance(json_body, dict) and (
            json_body.get("order_type") == "dine_in" or json_body.get("kitchen") or json_body.get("table_no")):
        return REFUSED
    return None
