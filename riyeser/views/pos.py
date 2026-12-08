"""Riyeser POS: a basic point of sale.

Each sale becomes an ordinary tax invoice (prices include GST) that is paid at once,
so stock, the cash drawer / bank, GST and every report stay in step automatically.
"""
import json
import sqlite3
from datetime import date, datetime, timedelta

from werkzeug.security import check_password_hash, generate_password_hash

from flask import Blueprint, render_template, request, redirect, url_for, flash, jsonify, abort, g, current_app

from ..countries import request_money
from ..biz_time import today_iso as _biz_today, stamp as _biz_stamp
from ..db import get_db, linked, round_cents, audit, to_cents, write_txn
from ..ledger import tax_word
from ..ledger import save_document, record_payment, void_payment, void_document, post_entry, stock_in, tax_code, \
    PostingError
from . import guarded, opt_int
from .. import perms
from ..terminals import store as T
from ..terminals import ENTRY_MODES

bp = Blueprint("pos", __name__, url_prefix="/pos")


@bp.before_request
def _mode_lock():
    """2.13.0: in Retail the restaurant pages and actions are refused by the program, not only hidden (pos_mode.py)."""
    from ..pos_mode import refuse_request
    why = refuse_request(get_db(), request.endpoint,
                         request.get_json(silent=True) if request.method == "POST" and request.is_json else None)
    if why:
        if request.is_json or request.method == "POST" and request.accept_mimetypes.best == "application/json":
            return jsonify(ok=False, error=why), 403
        # 2.14.1: quietly, no banner: the back office's settings pages go to POS setup, the rest to the till
        from ..pos_mode import SETUP_PAGES
        return redirect(url_for("pos.setup" if request.endpoint in SETUP_PAGES else "pos.register"))

METHODS = {"cash": "Cash", "card": "Card / EFTPOS"}
METHOD_LABELS = {**METHODS, "split": "Split payment", "online": "Paid online", "bill": "Split bill",
                 "credit": "Store credit"}
REFUND_METHODS = {**METHODS, "credit": "Store credit"}   # a refund can also be paid back as store credit
WALK_IN = "Walk-in Customer"


def walk_in_customer(db):
    row = db.execute("SELECT id FROM contacts WHERE kind='customer' AND name=?", (WALK_IN,)).fetchone()
    if row:
        return row["id"]
    return db.execute("INSERT INTO contacts (kind, name, terms_days) VALUES ('customer', ?, 0)", (WALK_IN,)).lastrowid


@bp.app_template_filter("initials")
def initials(name):
    """'Alex (owner)' -> 'A', 'Priya Tevita' -> 'PT': letters only, anything in brackets left out."""
    import re
    words = [re.sub(r"[^\w]|[\d_]", "", w) for w in re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", str(name or "")).split()]
    words = [w for w in words if w]
    if not words:
        return "?"
    return (words[0][:1] + (words[-1][:1] if len(words) > 1 else "")).upper()


def _price_inc(item, rate):
    return round_cents(item["sell_price"] * (1 + (rate or 0) / 100.0))


PALETTE = ["#0e7c72", "#2563eb", "#c2410c", "#7c3aed", "#b45309", "#be185d", "#15803d", "#0369a1", "#9f1239",
           "#4d7c0f"]

# What each kind of business can switch on. Retail never sees tables or the kitchen, so it can't be set up wrong.
MODES = {
    "retail": dict(name="Retail", blurb="Shops: clothing, hardware, gifts, homewares. No tables or kitchen.", features=[
        ("scan", "Barcode scanning", "Scan a barcode to add the item straight to the sale"),
        ("stock", "Show stock on tiles", "“Only 2 left” and sold-out labels"),
        ("sku", "Show product codes", "The SKU under each product"),
        ("hold", "Hold sales", "Put a sale aside and come back to it"),
        ("customer", "Choose a customer", "Pick a customer card for the sale"),
        ("discount", "Discounts", "Give a % discount on an item"),
        ("notes", "Item notes", "A short note on an item, e.g. size or colour"),
    ]),
    "restaurant": dict(name="Restaurant", blurb="Cafes, restaurants, takeaway: tables and kitchen dockets.", features=[
        ("tables", "Tables (dine-in)", "Seat customers at a table and run their bill"),
        ("kitchen", "Send to kitchen", "Print a docket for the kitchen"),
        ("takeaway", "Takeaway orders", "Orders that are taken away"),
        ("notes", "Item options & notes", "e.g. oat milk, no onions, extra hot"),
        ("customer", "Choose a customer", "Pick a customer card for the order"),
        ("discount", "Discounts", "Give a % discount on an item"),
        ("stock", "Show stock on tiles", "“Only 2 left” and sold-out labels"),
    ]),
}
DEFAULT_ON = {"retail": {"scan", "stock", "sku", "hold", "customer", "discount", "notes"},
              "restaurant": {"tables", "kitchen", "takeaway", "notes", "customer", "discount"}}


def pos_config(db):
    """The business type and the switches that are on, limited to what that type allows."""
    c = db.execute("SELECT pos_mode, pos_features FROM company WHERE id=1").fetchone()
    mode = c["pos_mode"] if c["pos_mode"] in MODES else "retail"
    allowed = {k for k, _, _ in MODES[mode]["features"]}
    try:
        saved = json.loads(c["pos_features"]) if c["pos_features"] else None
    except ValueError:
        saved = None
    on = set(saved.get(mode, [])) if isinstance(saved, dict) and mode in saved else DEFAULT_ON[mode]
    return mode, on & allowed


# ------------------------------------------------------------ 90-day free trial, then a licence (see riyeser/plan.py)
def plan(db):
    from .. import plan as P
    return P.plan(db, "pos")


@bp.app_template_global()
def pos_free_plan():
    """For the till's banner: trial days left, or a licence (None outside a company)."""
    try:
        return plan(get_db())
    except Exception:
        return None


@bp.app_template_global()
def receipt_barcode(number):
    """The receipt number as a Code 128 barcode for the printed receipt: scanned at the till to refund or exchange."""
    from markupsafe import Markup
    from .. import barcode128
    try:
        return Markup(barcode128.svg(number, height=44, module=1.5))
    except ValueError:
        return Markup("")


@bp.app_template_global()
def pos_is_restaurant():
    """For the menus: Tables only shows for a restaurant."""
    try:
        return pos_config(get_db())[0] == "restaurant"
    except Exception:
        return False


def _tills(db):
    return db.execute("SELECT * FROM pos_tills WHERE active=1 ORDER BY id").fetchall()


def card_ctx(db):
    """What the till screens need for card payments: each till's terminal, and attempts left unfinished."""
    from ..terminals import PROVIDERS, NONE_INFO
    tills = {}
    for t in _tills(db):
        key = T.provider_for(db, t["id"])
        info = PROVIDERS[key].describe() if key in PROVIDERS else NONE_INFO
        tills[t["id"]] = dict(provider=key, name=info["name"], cashier_confirms=info["cashier_confirms"])
    cur = db.execute("SELECT currency FROM company WHERE id=1").fetchone()[0] or "AUD"
    return dict(tills=tills, currency=cur, unresolved=[T.as_json(r) | {"till_name": r["till_name"]}
                                                        for r in T.unresolved(db)])


# ------------------------------------------------------------ manager approvals (PIN or manager card)
APPROVAL_DEFAULTS = {"method": "either", "discount": True, "discount_limit": 10, "discount_amount": None, "close": True,
                     "close_limit": 200}
METHOD_NAMES = {"pin": "PIN only", "either": "Card or PIN", "both": "Card + PIN"}
REASONS = {
    "void": ["Customer changed mind", "Wrong item", "Price error", "Training/test", "Duplicate sale", "Other"],
    "refund": ["Faulty item", "Customer changed mind", "Wrong item", "Price error", "Other"],
    "return": ["No receipt", "Gift return", "Faulty item", "Customer changed mind", "Other"],
    "discount": ["Damaged item", "Staff discount", "Price match", "Loyal customer", "Other"],
    "close": ["Gave wrong change", "Paid out from the till", "Counting error", "Unknown"],
    "stock": ["Stock is on the shelf, not yet received", "Count is wrong", "Customer order, stock arriving", "Other"],
}
# 2.14.1 (the owner): voids, refunds and returns always need a reason, also for someone who approves their own.
# "Other" needs a few words: the reason is then "Other: <the words>".
NEED_REASON = ("void", "refund", "return")


def clean_reason(raw, what="this"):
    """The reason as it is recorded, or a PostingError in plain words."""
    r = " ".join(str(raw or "").split())[:120]
    if not r:
        raise PostingError(f"Choose a reason for {what}.")
    if r.lower().rstrip(":") == "other" or (r.lower().startswith("other:") and len(r[6:].strip()) < 3):
        raise PostingError("Say what the other reason is, in a few words.")
    return r


APPROVAL_TTL = timedelta(minutes=10)
MAX_FAILS = 3


def approval_rules(db):
    raw = db.execute("SELECT pos_approval_rules FROM company WHERE id=1").fetchone()[0]
    rules = dict(APPROVAL_DEFAULTS)
    try:
        rules.update(json.loads(raw) if raw else {})
    except ValueError:
        pass
    if rules["method"] not in METHOD_NAMES:
        rules["method"] = "either"
    return rules


def approvers(db):
    """People who can approve: anyone with Full access to Sales (the same people who may void)."""
    return [u for u in db.execute("SELECT * FROM users WHERE active=1 ORDER BY full_name, username")
            if perms.level("sales", u) >= perms.FULL]


def self_approves(user=None):
    return perms.level("sales", user) >= perms.FULL


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _fails(db, uid):
    since = (datetime.now() - timedelta(minutes=5)).strftime("%Y-%m-%d %H:%M:%S")
    return db.execute("SELECT COUNT(*) FROM pos_auth_fails WHERE user_id=? AND at>=?", (uid, since)).fetchone()[0]


def _find_approver(db, rules, pin, card, only=None, wrong="That person's own discount limit doesn't cover this. Ask another manager."):
    """Who is approving, from what they typed or scanned. Raises with a plain message if it doesn't match.
    only: a further test the approver must pass (a discount: their own limit must cover it)."""
    people = approvers(db)
    if only is not None:
        allowed = [u for u in people if only(u)]
        typed = (pin or "").strip()
        if typed and any(u["pos_pin_hash"] and check_password_hash(u["pos_pin_hash"], typed) for u in people
                         if u not in allowed) and not any(u["pos_pin_hash"] and
                                                          check_password_hash(u["pos_pin_hash"], typed) for u in allowed):
            raise PostingError(wrong)
        people = allowed
    pin, card = (pin or "").strip(), (card or "").strip()
    who = None
    if card and rules["method"] in ("either", "both"):
        who = next((u for u in people if u["pos_card_hash"] and check_password_hash(u["pos_card_hash"], card)), None)
        if not who:
            raise PostingError("That card isn't a manager card (or it has been disabled).")
        if rules["method"] == "both":
            if not pin or not (who["pos_pin_hash"] and check_password_hash(who["pos_pin_hash"], pin)):
                raise PostingError("Wrong PIN for that card.")
        return who, "card + PIN" if rules["method"] == "both" else "card"
    if rules["method"] == "both":
        raise PostingError("Scan the manager card, then type the PIN.")
    if not pin:
        raise PostingError("Type the manager PIN" + (" or scan a manager card." if rules["method"] == "either" else "."))
    who = next((u for u in people if u["pos_pin_hash"] and check_password_hash(u["pos_pin_hash"], pin)), None)
    if not who:
        raise PostingError("Wrong PIN.")
    return who, "PIN"


def use_approval(db, approval_id, action, ref=None, min_amount=None):
    """Spend a one-time approval made for this exact action, by this user, in the last few minutes."""
    a = db.execute("SELECT * FROM pos_approvals WHERE id=?", (opt_int(approval_id) or 0,)).fetchone()
    fresh = a and datetime.strptime(a["created_at"], "%Y-%m-%d %H:%M:%S") >= datetime.now() - APPROVAL_TTL
    if not a or a["used_at"] or not fresh or a["action"] != action or a["requested_by"] != g.user["id"] \
            or (ref is not None and a["ref"] != str(ref)) or (min_amount is not None and a["amount"] < min_amount):
        raise PostingError("This needs a manager's approval. Please ask a manager.")
    db.execute("UPDATE pos_approvals SET used_at=? WHERE id=?", (_now(), a["id"]))
    return a


def self_approval(db, action, ref, amount, reason):
    """An owner/manager doing it themselves: still recorded in the override log."""
    return db.execute("INSERT INTO pos_approvals (action, ref, amount, reason, requested_by, approved_by, method,"
                      " used_at) VALUES (?,?,?,?,?,?,'self',?)", (action, str(ref), amount, reason, g.user["id"],
                                                                  g.user["id"], _now())).lastrowid


@bp.route("/approve", methods=["POST"])
def approve():
    """Check a manager PIN / card for one action. Returns a one-time approval the action then uses."""
    db = get_db()
    d = request.get_json(silent=True) or {}
    action = d.get("action")
    try:
        if action not in REASONS:
            raise PostingError("Unknown action.")
        reason = str(d.get("reason") or "").strip()[:120]
        if not reason:
            raise PostingError("Choose a reason.")
        if _fails(db, g.user["id"]) >= MAX_FAILS:
            raise PostingError("Too many wrong tries. Wait 5 minutes, then try again.")
        if action in NEED_REASON:
            reason = clean_reason(reason)
        rules = approval_rules(db)
        cart = None
        if action == "stock":
            return _approve_stock(db, d, reason, rules)
        if action == "discount" and isinstance(d.get("cart"), dict):
            cart = cart_discount(db, d["cart"])     # the exact cart, worked out here (never the till's own figures)
            if cart["hash"] != str(d.get("ref") or ""):
                raise PostingError("The sale has changed since it was checked. Take payment again.")
        if self_approves() and (cart is None or _covers(db, g.user, cart)):
            who, method = g.user, "self"
        else:
            try:
                who, method = _find_approver(db, rules, d.get("pin"), d.get("card"),
                                             only=(lambda u: _covers(db, u, cart)) if cart else None)
            except PostingError as e:
                db.execute("INSERT INTO pos_auth_fails (user_id) VALUES (?)", (g.user["id"],))
                audit(db, "pos_pin_failed", f"manager approval for {action} asked by {g.user['username']}")
                db.commit()
                left = MAX_FAILS - _fails(db, g.user["id"])
                raise PostingError(f"{e} {left} tr{'y' if left == 1 else 'ies'} left." if left > 0 else
                                   f"{e} Too many wrong tries. Wait 5 minutes.")
        if cart:   # bound to this cart revision, its amount, the till and the cashier (pos_discounts.py)
            ev = cart["ev"]
            aid = db.execute("INSERT INTO pos_approvals (action, ref, amount, reason, requested_by, approved_by, method,"
                             " till_id, cart_hash, policy, pct, original_total, final_total, location_id)"
                             " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                             (action, "cart", ev["cents"], reason, g.user["id"], who["id"], method, cart["till"],
                              cart["hash"], cart["limit"]["label"], max(ev["line_pct"], ev["basket_pct"]),
                              ev["original"], ev["final"], cart["loc"])).lastrowid
            audit(db, "pos_approval", f"discount {max(ev['line_pct'], ev['basket_pct']):.2f}% ({ev['cents'] / 100:.2f}"
                                      f" off, {cart['limit']['label']}) asked by {g.user['username']}, approved by"
                                      f" {who['full_name'] or who['username']} ({method}): {reason}")
        else:
            aid = db.execute("INSERT INTO pos_approvals (action, ref, amount, reason, requested_by, approved_by, method,"
                             " till_id) VALUES (?,?,?,?,?,?,?,?)",
                             (action, str(d.get("ref") or ""), int(d.get("amount") or 0), reason, g.user["id"],
                              who["id"], method, opt_int(d.get("till_id")))).lastrowid
            audit(db, "pos_approval", f"{action} {d.get('ref') or ''} by {who['full_name'] or who['username']} ({method}): {reason}")
        db.commit()
    except (PostingError, ValueError, TypeError) as e:
        db.rollback()
        return jsonify(ok=False, error=str(e)), 400
    return jsonify(ok=True, approval_id=aid, approver=who["full_name"] or who["username"], method=method)


def stock_shorts_for(db, raw, user=None):
    """(shorts, loc, till, ref) for a cart as the till sends it: the products an administrator must approve selling
    below zero (riyeser/stock_policy.py)."""
    from .. import stock_policy as SP
    from ..locations import till_location
    user = user or g.user
    m = SP.mode(db)
    lines = build_sale_lines(db, raw.get("lines"))
    till = valid_till(db, raw.get("till_id"))
    loc = till_location(db, till)
    shorts = [x for x in SP.short_lines(db, lines, loc) if not SP.allowed(x["item"], m)]
    return shorts, loc, till, SP.fingerprint(shorts, loc, till, user["id"])


def _approve_stock(db, d, reason, rules):
    """An administrator's PIN (or card) lets this one cart sell below zero. Always typed, even by an administrator at
    the till, and recorded."""
    cart = d.get("cart") if isinstance(d.get("cart"), dict) else None
    if not cart:
        raise PostingError("Take payment again.")
    shorts, loc, till, ref = stock_shorts_for(db, cart)
    if not shorts:
        raise PostingError("There is enough stock now. Take payment again.")
    if ref != str(d.get("ref") or ""):
        raise PostingError("The sale has changed since it was checked. Take payment again.")
    try:
        who, method = _find_approver(db, rules, d.get("pin"), d.get("card"), only=lambda u: u["role"] == "admin",
                                     wrong="Only an administrator can let stock go below zero.")
    except PostingError as e:
        db.execute("INSERT INTO pos_auth_fails (user_id) VALUES (?)", (g.user["id"],))
        audit(db, "pos_pin_failed", f"administrator approval for stock asked by {g.user['username']}")
        db.commit()
        left = MAX_FAILS - _fails(db, g.user["id"])
        raise PostingError(f"{e} {left} tr{'y' if left == 1 else 'ies'} left." if left > 0 else
                           f"{e} Too many wrong tries. Wait 5 minutes.")
    aid = db.execute("INSERT INTO pos_approvals (action, ref, amount, reason, requested_by, approved_by, method,"
                     " till_id, cart_hash, location_id) VALUES ('stock','cart',?,?,?,?,?,?,?,?)",
                     (int(sum(x["want"] - max(x["have"], 0) for x in shorts) * 1000), reason, g.user["id"],
                      who["id"], method, till, ref, loc)).lastrowid
    audit(db, "pos_approval", f"stock below zero asked by {g.user['username']}, approved by"
                              f" {who['full_name'] or who['username']} ({method}): {reason}")
    db.commit()
    return jsonify(ok=True, approval_id=aid, approver=who["full_name"] or who["username"], method=method)


def stock_override(db, e, data, loc, till, source="Till sale"):
    """The sale is short of stock that may not go below zero (e: StockShort with shorts). With a matching administrator
    approval (one use, this cart, this till, this cashier, 10 minutes) the sale goes ahead and each product is recorded
    in the override log; otherwise ApprovalNeeded tells the till to ask an administrator. Returns the approval id."""
    from .. import stock_policy as SP
    ref = SP.fingerprint(e.shorts, loc, till, g.user["id"])
    a = db.execute("SELECT * FROM pos_approvals WHERE id=?", (opt_int(data.get("stock_approval_id")) or 0,)).fetchone()
    fresh = a and datetime.strptime(a["created_at"], "%Y-%m-%d %H:%M:%S") >= datetime.now() - APPROVAL_TTL
    ok = a and not a["used_at"] and fresh and a["action"] == "stock" and a["requested_by"] == g.user["id"] \
        and a["cart_hash"] == ref and a["till_id"] == till
    approver = ok and db.execute("SELECT role FROM users WHERE id=?", (a["approved_by"],)).fetchone()
    if not ok or not approver or approver["role"] != "admin":
        raise ApprovalNeeded(str(e), dict(action="stock", ref=ref, key="stock_approval_id", amount=0,
                                          what="Sell below zero", title="An administrator must approve", who="administrator",
                                          detail=str(e), need_pin=True, verb="Approve sale",
                                          sub="An administrator types their PIN to let this one sale go below zero."))
    db.execute("UPDATE pos_approvals SET used_at=? WHERE id=?", (_now(), a["id"]))
    SP.record(db, e.shorts, loc, a["reason"], source, None, g.user["id"], a["approved_by"], a["id"])
    return a["id"]


@bp.route("/approvals", methods=["GET", "POST"])
def approvals():
    """Admin page: how managers approve, what needs approval, PINs and manager cards, and the override log."""
    db = get_db()
    can_change = perms.can("setup", perms.FULL)
    if request.method == "POST":
        if not can_change:
            flash("Only an owner or administrator can change manager approvals.", "error")
            return redirect(url_for("pos.approvals"))
        f = request.form
        try:
            msg = _save_approvals(db, f)
            db.commit()
            flash(msg, "ok")
        except (PostingError, ValueError) as e:
            db.rollback()
            flash(str(e), "error")
            from . import keep_form
            keep_form(db)
        return redirect(url_for("pos.approvals"))
    from ..listing import ListSpec, Col, Choice, from_request
    lst = from_request(ListSpec("pos:approvals", [
        Col("created_at", "When", "date"), Col("action", "What"), Col("amount", "Amount", "num"),
        Col("asker", "Asked by"), Col("approver", "Approved by"), Col("method", "How"), Col("reason", "Reason")],
        sort="created_at", dir="desc", date_col="created_at", per_page=60, search=("reason", "asker", "approver"),
        search_hint="Reason or person", noun="approvals", choices=[
            Choice("action", "What", [("void", "Void sale"), ("refund", "Refund"), ("discount", "Discount"),
                                      ("close", "Close till")])]))
    log = lst.fetch(db, "SELECT a.*, COALESCE(r.full_name, r.username) asker, COALESCE(m.full_name, m.username) approver"
                        " FROM pos_approvals a LEFT JOIN users r ON r.id=a.requested_by LEFT JOIN users m ON"
                        " m.id=a.approved_by")
    from .. import pos_discounts as PD
    from ..locations import stores
    return render_template("pos/approvals.html", rules=approval_rules(db), methods=METHOD_NAMES,
                           people=approvers(db), log=log, can_change=can_change, lst=lst,
                           policies=[dict(p, label=PD.policy_label(p)) for p in PD.policies(db)],
                           role_names=PD.ROLE_NAMES, scopes=PD.SCOPES, stock_locations=stores(db),
                           everyone=db.execute("SELECT id, COALESCE(full_name, username) name FROM users WHERE active=1"
                                               " ORDER BY name").fetchall())


def _save_approvals(db, f):
    if f.get("what") == "rules":
        rules = approval_rules(db)
        amt = (f.get("discount_amount") or "").strip()
        rules.update(method=f.get("method") if f.get("method") in METHOD_NAMES else "either",
                     discount=bool(f.get("discount")), close=bool(f.get("close")),
                     discount_limit=min(max(float(f.get("discount_limit") or 10), 0), 100),
                     discount_amount=max(to_cents(amt), 0) if amt else None,
                     close_limit=max(to_cents(f.get("close_limit") or "2"), 0))
        db.execute("UPDATE company SET pos_approval_rules=? WHERE id=1", (json.dumps(rules),))
        audit(db, "pos_approval_rules", json.dumps(rules))
        return "Manager approval settings saved."
    if f.get("what") in ("policy_add", "policy_off"):
        return _save_policy(db, f)
    uid = opt_int(f.get("user_id"))
    person = next((u for u in approvers(db) if u["id"] == uid), None)
    if not person:
        raise PostingError("Only people with Full access to Sales can be managers.")
    name = person["full_name"] or person["username"]
    others = [u for u in approvers(db) if u["id"] != uid]
    if f.get("what") == "pin":
        from .. import pos_pins   # the same Till PIN the person signs in to the till with: unique among active users
        try:
            pos_pins.set_pin(db, uid, f.get("pin"))
        except pos_pins.PinError as e:
            raise PostingError(str(e))
        audit(db, "pos_pin_set", name)
        return f"PIN saved for {name}."
    if f.get("what") == "card":
        code = (f.get("card") or "").strip()
        if len(code) < 4:
            raise PostingError("Scan the card into the box (or type the number printed on it).")
        if any(u["pos_card_hash"] and check_password_hash(u["pos_card_hash"], code) for u in others):
            raise PostingError("That card already belongs to another manager.")
        db.execute("UPDATE users SET pos_card_hash=?, pos_card_last4=? WHERE id=?",
                   (generate_password_hash(code), code[-4:], uid))
        audit(db, "pos_card_set", name)
        return f"Manager card registered for {name}."
    if f.get("what") == "card_off":
        db.execute("UPDATE users SET pos_card_hash=NULL, pos_card_last4=NULL WHERE id=?", (uid,))
        audit(db, "pos_card_disabled", name)
        return f"{name}'s manager card is disabled. It won't work any more."
    if f.get("what") == "pin_off":
        db.execute("UPDATE users SET pos_pin_hash=NULL WHERE id=?", (uid,))
        audit(db, "pos_pin_removed", name)
        return f"{name}'s PIN is removed."
    raise PostingError("Nothing to save.")


def _save_policy(db, f):
    """Add or switch off a discount limit for a role, a person or a location (riyeser/pos_discounts.py)."""
    from .. import pos_discounts as PD
    if f.get("what") == "policy_off":
        p = db.execute("SELECT * FROM pos_discount_policies WHERE id=? AND active=1", (opt_int(f.get("id")),)).fetchone()
        if not p:
            raise PostingError("That limit is no longer there.")
        db.execute("UPDATE pos_discount_policies SET active=0 WHERE id=?", (p["id"],))
        audit(db, "pos_discount_policy", f"removed #{p['id']}")
        return "Limit removed."
    scope = f.get("scope")
    if scope not in PD.SCOPES:
        raise PostingError("Choose who the limit is for.")
    role = f.get("role") if scope == "role" else None
    uid = opt_int(f.get("user_id")) if scope == "user" else None
    loc = opt_int(f.get("location_id")) if scope == "location" else None
    if scope == "role" and role not in PD.ROLE_NAMES:
        raise PostingError("Choose a role.")
    if scope == "user" and not db.execute("SELECT 1 FROM users WHERE id=? AND active=1", (uid,)).fetchone():
        raise PostingError("Choose a person.")
    if scope == "location" and not db.execute("SELECT 1 FROM stock_locations WHERE id=? AND kind='store'",
                                              (loc,)).fetchone():
        raise PostingError("Choose a location.")
    try:
        pct = float((f.get("max_pct") or "").strip().replace("%", ""))
    except ValueError:
        raise PostingError("Type the most % off allowed, from 0 to 100.")
    if not 0 <= pct <= 100:
        raise PostingError("Type the most % off allowed, from 0 to 100.")
    amt = (f.get("max_amount") or "").strip()
    amount = to_cents(amt) if amt else None
    if amount is not None and amount < 0:
        raise PostingError("The amount can't be below 0.")
    pid = db.execute("INSERT INTO pos_discount_policies (scope, role, user_id, location_id, max_pct, max_amount,"
                     " created_by) VALUES (?,?,?,?,?,?,?)", (scope, role, uid, loc, pct, amount, g.user["id"])).lastrowid
    audit(db, "pos_discount_policy", f"added #{pid}: {scope} {role or uid or loc} {pct:g}%"
                                     + (f" / {amount / 100:.2f}" if amount is not None else ""))
    return "Limit saved. The strictest limit that applies to a person is the one used."


def approval_ctx(db):
    """What the till screens need to show the approval popup."""
    rules = approval_rules(db)
    return dict(rules=rules, reasons=REASONS, self_ok=self_approves(),
                has_card=any(u["pos_card_hash"] for u in approvers(db)))


# ------------------------------------------------------------ opening and closing the till (shifts)
DENOMS = [10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5]


def open_shift(db, till_id):
    return db.execute("SELECT * FROM pos_shifts WHERE till_id=? AND status='open' ORDER BY id DESC LIMIT 1",
                      (till_id,)).fetchone()


def _tender_sums(db, where, args):
    """Cash and card taken by live (not voided) sales, from each sale's tenders (split payments count in both)."""
    rows = db.execute("SELECT t.method, COALESCE(SUM(t.amount),0) a FROM pos_tenders t JOIN pos_sales p ON"
                      f" p.id=t.sale_id WHERE p.voided=0 AND {where} GROUP BY t.method", args).fetchall()
    sums = {r["method"]: r["a"] for r in rows}
    return sums.get("cash", 0), sums.get("card", 0)


def terminal_totals(db, where, args, refund_where, refund_args):
    """Approved card terminal transactions on live sales (and approved terminal refunds), by card scheme."""
    pays = db.execute("SELECT x.* FROM pos_terminal_txns x JOIN pos_sales p ON p.id=x.sale_id WHERE x.kind='payment'"
                      f" AND x.status='approved' AND p.voided=0 AND {where}", args).fetchall()
    refs = db.execute("SELECT x.* FROM pos_terminal_txns x JOIN pos_refunds r ON r.id=x.refund_id WHERE"
                      f" x.kind='refund' AND x.status='approved' AND {refund_where}", refund_args).fetchall()
    return T.card_totals(pays, refs)


def cashier_totals(db, day=None, shift=None):
    """Sales by cashier (POS 2.11.1) for a day (the Today screen) or one till shift (the close-till / Z report):
    each person's sales, voids, refunds and "No sale" openings. Voided sales don't count towards sales."""
    if shift is not None:
        sw, sa = "p.shift_id=?", (shift["id"],)
        rw, ra = "r.shift_id=?", (shift["id"],)
        nw, na = "e.till_id=? AND e.created_at>=? AND (? IS NULL OR e.created_at<=?)", \
            (shift["till_id"], shift["opened_at"], shift["closed_at"], shift["closed_at"])
    else:
        sw, sa = "d.date=?", (day,)
        rw, ra = "substr(r.created_at,1,10)=?", (day,)
        nw, na = "substr(e.created_at,1,10)=?", (day,)
    out = {}

    def row(uid):
        return out.setdefault(uid, dict(user_id=uid, name="", sales=0, total=0, voids=0, refunds=0, refund_total=0,
                                        no_sales=0))
    for r in db.execute("SELECT p.user_id, p.voided, d.total FROM pos_sales p JOIN documents d ON d.id=p.document_id"
                        f" WHERE {sw}", sa):
        x = row(r["user_id"])
        if r["voided"]:
            x["voids"] += 1
        else:
            x["sales"] += 1
            x["total"] += r["total"]
    for r in db.execute(f"SELECT r.user_id, r.amount FROM pos_refunds r WHERE {rw}", ra):
        x = row(r["user_id"])
        x["refunds"] += 1
        x["refund_total"] += r["amount"]
    if shift is not None:
        xw, xa = "r.shift_id=?", (shift["id"],)
    else:
        xw, xa = "substr(r.created_at,1,10)=?", (day,)
    for r in db.execute(f"SELECT r.user_id, r.amount FROM pos_returns r WHERE {xw}", xa):   # without a receipt
        x = row(r["user_id"])
        x["refunds"] += 1
        x["refund_total"] += r["amount"]
    for r in db.execute(f"SELECT e.user_id FROM pos_drawer_events e WHERE e.kind='no_sale' AND {nw}", na):
        row(r["user_id"])["no_sales"] += 1
    names = {u["id"]: u["full_name"] or u["username"] for u in db.execute("SELECT id, full_name, username FROM users")}
    for x in out.values():
        x["name"] = names.get(x["user_id"], "Unknown")
        x["net"] = x["total"] - x["refund_total"]
    return sorted(out.values(), key=lambda x: (-x["net"], x["name"]))


def shift_figures(db, sh):
    """Everything the X / Z report needs for one shift."""
    sales = db.execute("SELECT p.*, d.total, d.tax_total FROM pos_sales p JOIN documents d ON d.id=p.document_id"
                       " WHERE p.shift_id=?", (sh["id"],)).fetchall()
    live = [r for r in sales if not r["voided"]]
    voids = [r for r in sales if r["voided"]]
    refunds = db.execute("SELECT * FROM pos_refunds WHERE shift_id=?", (sh["id"],)).fetchall()
    refunds += db.execute("SELECT * FROM pos_returns WHERE shift_id=?", (sh["id"],)).fetchall()   # no receipt
    cash, card = _tender_sums(db, "p.shift_id=?", (sh["id"],))
    ref_cash = sum(r["amount"] for r in refunds if r["method"] == "cash")
    ref_card = sum(r["amount"] for r in refunds if r["method"] == "card")
    disc = db.execute("SELECT COALESCE(SUM(ROUND(l.qty*l.unit_price*l.discount_pct/100.0)),0) FROM pos_sales p"
                      " JOIN document_lines l ON l.document_id=p.document_id WHERE p.shift_id=? AND p.voided=0",
                      (sh["id"],)).fetchone()[0]
    term = terminal_totals(db, "p.shift_id=?", (sh["id"],), "r.shift_id=?", (sh["id"],))
    extras = term["tips"] + term["cashout"] + term["surcharge"]
    return dict(by_cashier=cashier_totals(db, shift=sh),
                count=len(live), total=cash + card, cash=cash, card=card, gst=sum(r["tax_total"] for r in live)
                - sum(r["tax"] for r in refunds), voids=len(voids), void_total=sum(r["total"] for r in voids),
                refunds=len(refunds), refund_cash=ref_cash, refund_card=ref_card, discounts=int(disc),
                float=sh["float_amount"], expected=sh["float_amount"] + cash - ref_cash - term["cashout"],
                card_net=card - ref_card, terminal=term, card_extras=extras,
                card_machine=card - ref_card + extras)


@bp.route("/shift/open", methods=["POST"])
def shift_open():
    db = get_db()
    d = request.get_json(silent=True) or request.form
    till = opt_int(d.get("till_id"))
    if not till or not db.execute("SELECT 1 FROM pos_tills WHERE id=? AND active=1", (till,)).fetchone():
        return jsonify(ok=False, error="Choose a till."), 400
    if open_shift(db, till):
        return jsonify(ok=True)
    amt = to_cents(d.get("float") or "0")
    if amt < 0:
        return jsonify(ok=False, error="The float can't be negative."), 400
    shid = db.execute("INSERT INTO pos_shifts (till_id, opened_by, float_amount) VALUES (?,?,?)",
                      (till, g.user["id"], amt)).lastrowid
    from ..biz_time import restamp
    restamp(db, "pos_shifts", shid, "opened_at")
    name = db.execute("SELECT name FROM pos_tills WHERE id=?", (till,)).fetchone()[0]
    audit(db, "pos_till_open", f"{name} float {amt / 100:.2f}")
    db.commit()
    return jsonify(ok=True)


def _last_float(db, till):
    r = db.execute("SELECT float_amount FROM pos_shifts WHERE till_id=? ORDER BY id DESC LIMIT 1", (till,)).fetchone()
    return r[0] if r else 20000


@bp.route("/close", methods=["GET", "POST"])
def close_till():
    db = get_db()
    tills = _tills(db)
    till = opt_int(request.values.get("till")) or (tills[0]["id"] if tills else None)
    sh = open_shift(db, till) if till else None
    if request.method == "POST":
        if not sh:
            flash("That till isn't open.", "error")
            return redirect(url_for("pos.close_till", till=till))
        try:
            sid = _close(db, sh, request.form)
            db.commit()
        except (PostingError, ValueError) as e:
            db.rollback()
            flash(str(e), "error")
            return redirect(url_for("pos.close_till", till=till))
        from .pos_reports import email_z_report
        emailed = email_z_report(db, sid)
        flash("Till closed. The Z-report is ready to print" + (". It is being emailed to you too." if emailed else "."), "ok")
        return redirect(url_for("pos.shift_report", shid=sid, done=1))
    mode, features = pos_config(db)
    history = db.execute("SELECT s.*, t.name till_name, u.full_name, u.username FROM pos_shifts s JOIN pos_tills t"
                         " ON t.id=s.till_id LEFT JOIN users u ON u.id=s.closed_by WHERE s.status='closed'"
                         " ORDER BY s.id DESC LIMIT 10").fetchall()
    banks = db.execute("SELECT id, code, name FROM accounts WHERE is_bank=1 AND active=1 AND id<>? ORDER BY code",
                       (linked(db, "pos_cash"),)).fetchall()
    return render_template("pos/close.html", mode=mode, features=sorted(features), tills=tills, till=till,
                           shift=sh, fig=shift_figures(db, sh) if sh else None, denoms=DENOMS, history=history,
                           banks=banks, default_bank=linked(db, "default_bank"), active="close",
                           opener=db.execute("SELECT full_name, username FROM users WHERE id=?",
                                             (sh["opened_by"],)).fetchone() if sh else None,
                           not_yours=own_till_rule(db, sh), by_cashier=cashier_totals(db, shift=sh) if sh else [],
                           **approval_ctx(db))


def own_till_rule(db, sh):
    """With Till PINs in use, a cashier closes the till they opened; a supervisor (Full on Sales) closes any till."""
    from .. import pos_pins
    if sh and g.get("cashier") is not None and not self_approves() and sh["opened_by"] != g.user["id"]:
        who = db.execute("SELECT full_name, username FROM users WHERE id=?", (sh["opened_by"],)).fetchone()
        return (f"{pos_pins.name_of(who) or 'Someone else'} opened this till. They (or a supervisor) can close it.")
    return None


def _close(db, sh, f):
    why = own_till_rule(db, sh)
    if why:
        raise PostingError(why)
    counts = {}
    for d in DENOMS:
        n = f.get(f"n{d}") or "0"
        if not n.isdigit():
            raise PostingError("Counts must be whole numbers.")
        counts[d] = int(n)
    counted = sum(d * n for d, n in counts.items())
    fig = shift_figures(db, sh)
    variance = counted - fig["expected"]
    rules = approval_rules(db)
    reason = (f.get("reason") or "").strip()[:120]
    approval_id = None
    if abs(variance) > rules["close_limit"]:
        if not reason:
            raise PostingError(f"The drawer is out by {abs(variance) / 100:.2f}. Choose a reason.")
        if rules["close"]:
            if self_approves():
                approval_id = self_approval(db, "close", sh["id"], variance, reason)
            else:
                approval_id = use_approval(db, f.get("approval_id"), "close", sh["id"])["id"]
    today = _biz_today(db)
    till = db.execute("SELECT name FROM pos_tills WHERE id=?", (sh["till_id"],)).fetchone()["name"]
    cash_acct = linked(db, "pos_cash")
    if variance:
        post_entry(db, today, f"{till} close: drawer {'over' if variance > 0 else 'short'}", "pos_close",
                   [dict(account_id=cash_acct, debit=variance), dict(account_id=linked(db, "cash_over_short"),
                                                                     credit=variance)], source_id=sh["id"])
    deposit = counted - sh["float_amount"]
    bank = opt_int(f.get("bank_id"))
    if f.get("bank_it") and deposit > 0:
        if not bank or bank == cash_acct:
            raise PostingError("Choose the bank account the cash goes to.")
        post_entry(db, today, f"{till} takings banked", "pos_close",
                   [dict(account_id=bank, debit=deposit), dict(account_id=cash_acct, credit=deposit)],
                   source_id=sh["id"])
    else:
        bank = None
    settle = (f.get("card_settlement") or "").strip()
    fig.update(counted=counted, variance=variance)
    db.execute("UPDATE pos_shifts SET status='closed', closed_by=?, closed_at=?, counts=?, counted=?, expected=?,"
               " variance=?, card_settlement=?, reason=?, approval_id=?, deposit=?, deposit_account_id=?, summary=?"
               " WHERE id=?", (g.user["id"], _biz_stamp(db), json.dumps(counts), counted, fig["expected"], variance,
                               to_cents(settle) if settle else None, reason or None, approval_id,
                               deposit if bank else 0, bank, json.dumps(fig), sh["id"]))
    audit(db, "pos_till_close", f"{till}: counted {counted / 100:.2f}, expected {fig['expected'] / 100:.2f}")
    from .. import multishop
    multishop.on_till_close(db, sh["id"])   # multi-shop: "tills closed and balanced", and fresh stock figures
    multishop.stock_snapshot(db)
    return sh["id"]


@bp.route("/shift/<int:shid>")
def shift_report(shid):
    """X-read (till still open) or Z-report (closed), on 80mm paper."""
    db = get_db()
    sh = db.execute("SELECT s.*, t.name till_name FROM pos_shifts s JOIN pos_tills t ON t.id=s.till_id WHERE s.id=?",
                    (shid,)).fetchone()
    if not sh:
        abort(404)
    fig = json.loads(sh["summary"]) if sh["summary"] else shift_figures(db, sh)
    users = {u["id"]: u["full_name"] or u["username"] for u in db.execute("SELECT id, full_name, username FROM users")}
    appr = db.execute("SELECT * FROM pos_approvals WHERE id=?", (sh["approval_id"],)).fetchone() \
        if sh["approval_id"] else None
    bank = db.execute("SELECT name FROM accounts WHERE id=?", (sh["deposit_account_id"],)).fetchone() \
        if sh["deposit_account_id"] else None
    if "by_cashier" not in fig:   # a till closed before 2.11.1
        fig["by_cashier"] = cashier_totals(db, shift=sh)
    from .. import pos_print as PP
    till = db.execute("SELECT * FROM pos_tills WHERE id=?", (sh["till_id"],)).fetchone()
    return render_template("pos/shift.html", sh=sh, fig=fig, users=users, appr=appr, bank=bank,
                           lc=PP.css_vars(PP.layout_of(till)),
                           counts=sorted(((int(k), v) for k, v in json.loads(sh["counts"]).items()), reverse=True)
                           if sh["counts"] else [], now=_now())


def tile_labels(rows):
    """M5: the letters on tiles without a photo are different for every item: initials, else the item code."""
    def initials(n):
        return "".join(w[0] for w in n.split() if w[:1].isalnum())[:2].upper() or n[:2].upper()
    count = {}
    for r in rows:
        count[initials(r["name"])] = count.get(initials(r["name"]), 0) + 1
    out, used = {}, set()
    for r in rows:
        t = initials(r["name"])
        if count[t] > 1:
            t = (r["sku"] or t)[:5].upper()
        base, n = t, 2
        while t in used:
            t, n = f"{base[:4]}{n}", n + 1
        used.add(t)
        out[r["id"]] = t
    return out


BIG_QTY = 1000          # M28: more than this of one item, or
BIG_CHANGE = 1000_00    # more than $1,000 change, is checked first


def _items(db):
    """Everything the till can sell. A product with variants is one tile (kind 'product', with its options); each
    variant (its own SKU, barcode, price and stock) is in the list too, so scanning its barcode adds it directly.
    With more than one location, stock is given per location (the till shows its own location's)."""
    from ..locations import several, levels, stores
    rows = db.execute("SELECT i.*, t.rate, (SELECT 1 FROM item_photos p WHERE p.item_id=i.id) has_photo"
                      " FROM items i LEFT JOIN tax_codes t ON t.id=i.sale_tax_code_id"
                      " WHERE i.active=1 AND (i.is_sold=1 OR i.has_variants=1)"
                      " ORDER BY COALESCE(i.category,'~'), i.name").fetchall()
    parents = {r["id"]: r for r in rows if r["has_variants"]}
    rows = [r for r in rows if r["has_variants"] or not r["parent_id"] or r["parent_id"] in parents]
    # Categories in the order, colours and sub-categories set on Products → Categories (7 Dec 2026); with none set,
    # tabs are A to Z with the automatic colours and tiles A to Z, as before.
    from ..categories import all_categories
    meta = {c["name"].lower(): c for c in all_categories(db)}
    rank = {k: i for i, k in enumerate(meta)}
    used = {r["category"] for r in rows if r["category"]}
    top_of = {c: (meta[c.lower()]["parent"] if c.lower() in meta and meta[c.lower()]["parent"] else c) for c in used}
    srt = (lambda r: r["pos_sort"]) if rows and "pos_sort" in rows[0].keys() else (lambda r: None)
    rows.sort(key=lambda r: (rank.get((r["category"] or "~").lower(), len(rank)), r["category"] is None,
                             srt(r) is None, srt(r) or 0, r["name"] or ""))   # names as before (SQL order)
    cats = sorted({top_of[c] for c in used}, key=lambda c: (rank.get(c.lower(), len(rank)), c.lower()))
    subs = {t: [c for c in sorted(used, key=lambda c: (rank.get(c.lower(), len(rank)), c.lower()))
                if top_of[c] == t and c != t] for t in cats}
    tiles = tile_labels([r for r in rows if not r["parent_id"]])
    color = {c: PALETTE[i % len(PALETTE)] for i, c in enumerate(cats)}
    for c in cats:   # a colour chosen for the category wins
        color[c] = (meta.get(c.lower()) or {}).get("color") or color[c]
    for c in used - set(cats):   # a sub-category without its own colour has its main category's
        color[c] = (meta.get(c.lower()) or {}).get("color") or color.get(top_of[c], "#475467")
    per_loc = {l["id"]: levels(db, l["id"]) for l in stores(db)} if several(db) else None
    out, kids = [], {}
    for r in rows:
        if r["parent_id"]:
            kids.setdefault(r["parent_id"], []).append(r)
    for r in rows:
        if r["has_variants"] and not kids.get(r["id"]):
            continue  # a product whose variants are all inactive
        par = parents.get(r["parent_id"]) if r["parent_id"] else None
        d = dict(id=r["id"], sku=r["sku"], name=r["name"], price=_price_inc(r, r["rate"]), rate=r["rate"] or 0,
                 tile=tiles.get(r["id"]) or (tiles.get(par["id"]) if par else ""),
                 barcodes=[b.strip().lower() for b in (r["barcodes"] or "").split(",") if b.strip()],
                 cat=r["category"] or "Other", color=color.get(r["category"], "#475467"),
                 top=top_of.get(r["category"]) or r["category"] or "Other",
                 tcolor=color.get(top_of.get(r["category"]), color.get(r["category"], "#475467")),
                 fav=bool(r["pos_favourite"]), photo=bool(r["has_photo"] or (par and par["has_photo"])),
                 stock=r["qty_on_hand"] if r["is_inventoried"] else None, parent=r["parent_id"],
                 pcat=r["category"] or (par["category"] if par else None))   # for promotions on a category
        d["ptop"] = top_of.get(d["pcat"]) if d["pcat"] else None   # a promotion on its main category counts too
        if per_loc and r["is_inventoried"]:
            d["stocks"] = {str(l): round(v.get(r["id"], 0), 6) for l, v in per_loc.items()}
        if r["parent_id"]:
            try:
                d["vals"] = json.loads(r["variant_values"] or "[]")
            except ValueError:
                d["vals"] = []
        if r["has_variants"]:
            from .variants import options_of
            opts = options_of(r)
            ks = kids[r["id"]]
            prices = [_price_inc(k, k["rate"]) for k in ks]
            d.update(kind="product", options=opts, kids=[k["id"] for k in ks], price=min(prices),
                     price_to=max(prices), stock=None)
        out.append(d)
    return out, cats, {t: v for t, v in subs.items() if v}


@bp.route("/")
def register():
    db = get_db()
    items, cats, subs = _items(db)
    mode, features = pos_config(db)
    customers = db.execute("SELECT id, name FROM contacts WHERE kind='customer' AND active=1 ORDER BY name").fetchall()
    tills = _tills(db)
    shifts = {t["id"]: bool(open_shift(db, t["id"])) for t in tills}
    floats = {t["id"]: _last_float(db, t["id"]) for t in tills}
    low = 0
    if _sees_low_stock():
        low = db.execute("SELECT COUNT(*) FROM items WHERE is_inventoried=1 AND active=1 AND is_sold=1"
                         " AND qty_on_hand<=reorder_level").fetchone()[0]
    from ..locations import several, stores
    till_locs = {t["id"]: t["location_id"] for t in tills}
    from .pos_drawer import receipt_printer_of, drawer_opens_on
    from .. import pos_print as PP
    from .. import pos_promos
    from .pos_floor import floor
    drawers = {t["id"]: dict(mode=t["drawer_mode"], raw=bool(receipt_printer_of(t)), after=t["print_after"] or "ask",
                             nosale=drawer_opens_on(t, "no_sale")) for t in tills}
    kept = {}   # sales kept when the program was closed (kept_sale below), back on their tills now
    for t in tills:
        raw = db.execute("SELECT kept_sale FROM pos_tills WHERE id=?", (t["id"],)).fetchone()
        if raw and raw[0]:
            try:
                kept[t["id"]] = json.loads(raw[0])
            except ValueError:
                pass
    if kept:
        db.execute(f"UPDATE pos_tills SET kept_sale=NULL WHERE id IN ({','.join('?' * len(kept))})", list(kept))
        db.commit()
    return render_template("pos/front.html", items_json=json.dumps(items), cats=cats, subs=subs, customers=customers, low_count=low,
                           kept=kept,
                           till_locs=till_locs, drawers=drawers, multi_loc=several(db),
                           locations={l["id"]: l["name"] for l in stores(db)},
                           walk_in=WALK_IN, methods=METHODS, mode=mode, features=sorted(features),
                           tills=tills, shifts=shifts, floats=floats, card_payments=card_ctx(db),
                           scanner=PP.scanner_settings(db), can_add_products=perms.can("stock", perms.EDIT),
                           promos=pos_promos.active_promotions(db), floor=floor(db) if mode == "restaurant" else [],
                           can_setup=perms.can("setup", perms.FULL), till_bookings=_till_bookings(), **approval_ctx(db))


def _till_bookings():
    """Today's bookings on the till's From Bookings tab (Settings → General settings; views/handoff.py)."""
    from .. import features
    from ..edition import is_pos_app
    return is_pos_app() and perms.can("sales") and features.till_bookings_on()


@bp.route("/kept-sale", methods=["POST"])
def kept_sale():
    """The app window is closing with a sale on the till (riyeser/desktop.py, inapp.js "Close Riyeser POS? The current
    sale is kept."): keep it on its till, for the next time the till opens (register())."""
    d = request.get_json(silent=True) or {}
    till = d.get("till")
    till = int(till) if isinstance(till, (int, str)) and str(till).isdigit() else None
    sale = d.get("sale")
    db = get_db()
    if not till or not db.execute("SELECT 1 FROM pos_tills WHERE id=?", (till,)).fetchone():
        return jsonify(ok=False, error="No such till."), 404
    if not isinstance(sale, dict) or not isinstance(sale.get("cart"), list) or not sale["cart"]:
        db.execute("UPDATE pos_tills SET kept_sale=NULL WHERE id=?", (till,))
        db.commit()
        return jsonify(ok=True, kept=False)
    raw = json.dumps(sale)
    if len(raw) > 200_000:
        return jsonify(ok=False, error="That sale is too big to keep."), 413
    db.execute("UPDATE pos_tills SET kept_sale=? WHERE id=?", (raw, till))
    db.commit()
    return jsonify(ok=True, kept=True)


@bp.route("/photo/<int:iid>")
def photo(iid):
    db = get_db()
    row = db.execute("SELECT mime, data FROM item_photos WHERE item_id=?", (iid,)).fetchone() or db.execute(
        "SELECT p.mime, p.data FROM item_photos p JOIN items i ON i.parent_id=p.item_id WHERE i.id=?", (iid,)).fetchone()
    if not row:
        abort(404)
    return current_app.response_class(row["data"], mimetype=row["mime"],
                                      headers={"Cache-Control": "private, max-age=300"})


@bp.route("/setup", methods=["GET", "POST"])
def setup():
    db = get_db()
    if request.method == "POST":
        if not perms.can("setup", perms.FULL):
            flash("Only an owner or administrator can change how the till is set up.", "error")
            return redirect(url_for("pos.setup"))
        f = request.form
        from .. import pos_mode as PM
        old_mode = PM.current(db)
        mode = f.get("mode") if f.get("mode") in MODES else old_mode
        why = PM.check_change(db, g.user, old_mode, mode, f.get("mode_reason"))
        if why:     # 2.13.0: only an administrator, with a reason, open tables closed first (nothing is saved)
            flash(why, "error")
            from . import keep_form
            keep_form(db)   # what they changed on the page comes back with the message
            return redirect(url_for("pos.setup"))
        allowed = {k for k, _, _ in MODES[mode]["features"]}
        try:
            saved = json.loads(db.execute("SELECT pos_features FROM company WHERE id=1").fetchone()[0] or "{}")
            saved = saved if isinstance(saved, dict) else {}
        except ValueError:
            saved = {}
        if f.get("features_for") in MODES:
            # the page shows each business type's own switches; the ones on screen when Save was pressed count
            if f.get("features_for") == mode:
                on = {k for k in f.getlist(f"feature_{mode}") if k in allowed}
            else:
                on = (set(saved[mode]) & allowed) if isinstance(saved.get(mode), list) else DEFAULT_ON[mode]
        elif f.get("mode_changed") == "1":
            on = DEFAULT_ON[mode]  # (older form) a new business type starts from its sensible defaults
        else:
            on = {k for k in f.getlist("feature") if k in allowed}
        if mode != old_mode:
            _, old_on = pos_config(db)
            PM.record(db, g.user, old_mode, mode, f.get("mode_reason"), PM.summary(MODES, old_mode, mode, old_on, on))
        saved[mode] = sorted(on)
        db.execute("UPDATE company SET pos_mode=?, pos_features=? WHERE id=1", (mode, json.dumps(saved)))
        from ..locations import stores, default_id
        locs = {l["id"] for l in stores(db)}
        pick = lambda v: int(v) if v and v.isdigit() and int(v) in locs else default_id(db)
        for t in _tills(db):
            name = (f.get(f"till_name_{t['id']}") or "").strip()[:40]
            if f.get(f"till_remove_{t['id']}") and len(_tills(db)) > 1:
                db.execute("UPDATE pos_tills SET active=0 WHERE id=?", (t["id"],))
            elif name:
                db.execute("UPDATE pos_tills SET name=?, location=?, location_id=? WHERE id=?",
                           (name, (f.get(f"till_loc_{t['id']}") or "").strip()[:60] or None,
                            pick(f.get(f"till_stock_{t['id']}")) if f.get(f"till_stock_{t['id']}") is not None
                            else t["location_id"], t["id"]))
        if (f.get("new_till") or "").strip():
            db.execute("INSERT INTO pos_tills (name, location, location_id) VALUES (?,?,?)",
                       (f["new_till"].strip()[:40], (f.get("new_till_loc") or "").strip()[:60] or None,
                        pick(f.get("new_till_stock"))))
        new_till = None
        if (f.get("new_till") or "").strip():
            new_till = db.execute("SELECT MAX(id) FROM pos_tills").fetchone()[0]
        if f.get("pins") is not None or f.get("lock_minutes") is not None:
            from .. import pos_pins
            ps = pos_pins.save_settings(db, f.get("pins"), f.get("lock_minutes"))
            audit(db, "pos_cashier_settings", json.dumps(ps))
        audit(db, "pos_setup", f"{mode}: {', '.join(sorted(on)) or 'no extras'}")
        db.commit()
        if new_till:   # a new till: walk through its printer, drawer and scanner (each step can be skipped)
            flash("Till added. Set up its printer, cash drawer and scanner, or skip any step.", "ok")
            return redirect(url_for("pos.hardware_start", till=new_till))
        if f.get("mode_changed") != "1":
            flash(f"POS setup saved: {MODES[mode]['name']}.", "ok")
        elif f.get("features_for") == mode:
            flash(f"Switched to {MODES[mode]['name']}. The till now shows the features you chose.", "ok")
        else:
            flash(f"Switched to {MODES[mode]['name']}. Sensible features are on; adjust them below.", "ok")
        if mode == "restaurant" and "tables" in on and f.get("mode_changed") == "1" \
                and not db.execute("SELECT 1 FROM pos_tables WHERE active=1").fetchone():
            flash("Next: add your tables and areas.", "ok")
            return redirect(url_for("pos.tables_setup"))
        return redirect(url_for("pos.setup"))
    mode, on = pos_config(db)
    try:
        saved = json.loads(db.execute("SELECT pos_features FROM company WHERE id=1").fetchone()[0] or "{}")
    except ValueError:
        saved = {}
    on_by = {m: (on if m == mode else
                 (set(saved[m]) if isinstance(saved, dict) and isinstance(saved.get(m), list) else DEFAULT_ON[m])
                 & {k for k, _, _ in MODES[m]["features"]}) for m in MODES}
    from ..locations import stores
    from .. import pos_pins, stock_policy as SP, pos_mode as PM
    return render_template("pos/setup.html", modes=MODES, mode=mode, on=on, on_by=on_by, tills=_tills(db),
                           table_count=db.execute("SELECT COUNT(*) FROM pos_tables WHERE active=1").fetchone()[0],
                           promo_count=db.execute("SELECT COUNT(*) FROM pos_promotions WHERE active=1").fetchone()[0],
                           can_change=perms.can("setup", perms.FULL), stock_locations=stores(db),
                           pins=pos_pins.settings(db), lock_choices=pos_pins.LOCK_CHOICES,
                           pin_people=len(pos_pins.cashiers(db)), pins_live=pos_pins.active(db),
                           neg_mode=SP.mode(db), neg_modes=SP.MODES, is_admin=g.user["role"] == "admin",
                           mode_history=PM.history(db), open_tables=PM.open_tables(db),
                           summaries={m: PM.summary(MODES, mode, m, on, on_by[m]) for m in MODES})


@bp.route("/setup/negative-stock", methods=["POST"])
def negative_stock():
    """Stock below zero: Block or Allow, for the whole business (administrators only; riyeser/stock_policy.py)."""
    from .. import stock_policy as SP
    db = get_db()
    if g.user["role"] != "admin":
        flash("Only an administrator can change this.", "error")
        return redirect(url_for("pos.setup"))
    try:
        SP.set_mode(db, request.form.get("negative_stock"), g.user)
    except ValueError as e:
        flash(str(e), "error")
        return redirect(url_for("pos.setup") + "#negStock")
    db.commit()
    flash("Saved: " + ("stock can't go below zero without an administrator." if SP.mode(db) == "block"
                       else "products can be sold below zero unless the product says Never."), "ok")
    return redirect(url_for("pos.setup") + "#negStock")


@bp.route("/mode", methods=["POST"])
def set_mode():
    """2.13.0: the till can't switch its own business type (the owner's decision). It is changed in POS setup."""
    flash("The till runs in the business type it is set to. An administrator can change it in POS setup.", "error")
    return redirect(url_for("pos.setup"))


# ------------------------------------------------------------ held orders (parked sales, tables, takeaway)
def _clean_lines(raw):
    out = []
    for l in raw or []:
        out.append(dict(item_id=int(l["item_id"]), qty=float(l.get("qty") or 1),
                        discount_pct=min(max(float(l.get("discount_pct") or 0), 0), 100),
                        note=str(l.get("note") or "")[:120], uid=str(l.get("uid") or "")[:24] or None))
        if out[-1]["qty"] <= 0:
            raise ValueError("Quantities must be more than 0.")
    return out


def _order_json(db, o):
    from .pos_kitchen import lines_of, label
    lines = lines_of(o)
    names = {r["id"]: r for r in db.execute("SELECT i.id, i.name, i.sell_price, i.parent_id, i.category, t.rate"
                                            " FROM items i LEFT JOIN tax_codes t ON t.id=i.sale_tax_code_id")}
    for l in lines:
        it = names.get(l["item_id"])
        l["name"] = it["name"] if it else "?"
        l["price"] = _price_inc(it, it["rate"]) if it else 0
    from .. import pos_promos
    cart = []
    for l in lines:   # the table's total with the promotions running now (a variant uses its product's category)
        it = names.get(l["item_id"])
        par = names.get(it["parent_id"]) if it and it["parent_id"] else None
        cart.append(dict(item_id=l["item_id"], parent_id=it["parent_id"] if it else None,
                         category=(it["category"] or (par["category"] if par else None)) if it else None,
                         qty=l["qty"], price=l["price"], manual_pct=l["discount_pct"]))
    from ..categories import parent_of   # a promotion on a main category covers its sub-categories too
    for c in cart:
        c["category_parent"] = parent_of(db, c["category"]) if c["category"] else None
    total = sum(x["total"] for x in pos_promos.price(pos_promos.active_promotions(db), cart)[0])
    bill = None
    if o["status"] == "billing":
        from .pos_tables import bill_json
        b = db.execute("SELECT * FROM pos_bills WHERE order_id=? AND status='open' ORDER BY id DESC LIMIT 1",
                       (o["id"],)).fetchone()
        bill = bill_json(db, b) if b else None
    return dict(id=o["id"], order_type=o["order_type"], table_no=o["table_no"], customer_id=o["customer_id"],
                note=o["note"], lines=lines, total=total, kitchen_sent_at=o["kitchen_sent_at"],
                created_at=o["created_at"], updated_at=o["updated_at"], status=o["status"], label=label(o), bill=bill)


@bp.route("/orders")
def orders():
    db = get_db()
    rows = db.execute("SELECT * FROM pos_orders WHERE status IN ('open','billing') ORDER BY id").fetchall()
    return jsonify([_order_json(db, o) for o in rows])


@bp.route("/order", methods=["POST"])
def save_order():
    """Save (hold) an order, and with kitchen: true send what's new on it to the kitchen."""
    from .pos_kitchen import reconcile, void_on_screen, send_to_kitchen, lines_of, event
    db = get_db()
    d = request.get_json(silent=True) or {}
    try:
        write_txn(db)
        lines = _clean_lines(d.get("lines"))
        if not lines:
            raise ValueError("Add at least one item.")
        otype = d.get("order_type") if d.get("order_type") in ("retail", "dine_in", "takeaway") else "retail"
        table = (str(d.get("table_no") or "").strip()[:10]) or None
        if otype == "dine_in" and not table:
            raise ValueError("Choose a table for a dine-in order.")
        oid = opt_int(d.get("id"))
        voids = []
        if oid:
            o = db.execute("SELECT * FROM pos_orders WHERE id=? AND status='open'", (oid,)).fetchone()
            if not o:
                raise ValueError("That order is no longer open (it may be being paid as a split bill).")
            lines, voids = reconcile(lines_of(o), lines)
        else:
            lines, _ = reconcile([], lines)
        if otype == "dine_in" and db.execute("SELECT 1 FROM pos_orders WHERE status IN ('open','billing') AND"
                                             " order_type='dine_in' AND table_no=? AND id IS NOT ?",
                                             (table, oid)).fetchone():
            raise ValueError(f"Table {table} already has an open order. Open it, or merge the tables.")
        vals = (otype, table, opt_int(d.get("customer_id")), json.dumps(lines), (d.get("note") or "")[:200])
        if oid:
            db.execute("UPDATE pos_orders SET order_type=?, table_no=?, customer_id=?, lines=?, note=?,"
                       " updated_at=datetime('now','localtime') WHERE id=?", vals + (oid,))
        else:
            oid = db.execute("INSERT INTO pos_orders (order_type, table_no, customer_id, lines, note, user_id)"
                             " VALUES (?,?,?,?,?,?)", vals + (g.user["id"],)).lastrowid
        if voids:
            void_on_screen(db, voids)
            event(db, oid, "void", dict(lines=[dict(uid=u, qty=q) for u, q in voids]))
        send_no, printing = None, []
        if d.get("kitchen"):
            o = db.execute("SELECT * FROM pos_orders WHERE id=?", (oid,)).fetchone()
            lines, send_no, printing = send_to_kitchen(db, o, lines)
            if send_no:
                db.execute("UPDATE pos_orders SET lines=?, kitchen_sent_at=datetime('now','localtime') WHERE id=?",
                           (json.dumps(lines), oid))
        db.commit()
    except (ValueError, KeyError, TypeError) as e:
        db.rollback()
        return jsonify(ok=False, error=str(e)), 400
    o = db.execute("SELECT * FROM pos_orders WHERE id=?", (oid,)).fetchone()
    from .pos_kitchen import print_dockets
    left, printed, errors = print_dockets(db, o, send_no, printing) if printing else ([], [], [])
    return jsonify(ok=True, id=oid, order=_order_json(db, o), sent=bool(send_no), nothing_new=bool(d.get("kitchen"))
                   and not send_no, printed=printed, docket_error=" ".join(errors) or None,
                   docket_url=url_for("pos.docket", oid=oid, send=send_no, only=",".join(map(str, left)))
                   if left else None)


@bp.route("/order/<int:oid>/cancel", methods=["POST"])
def cancel_order(oid):
    from .pos_kitchen import lines_of, void_on_screen, event
    db = get_db()
    o = db.execute("SELECT * FROM pos_orders WHERE id=? AND status='open'", (oid,)).fetchone()
    if o:
        db.execute("UPDATE pos_orders SET status='cancelled', updated_at=datetime('now','localtime') WHERE id=?", (oid,))
        sent = [(l["uid"], l["qty"]) for l in lines_of(o) if l.get("sent")]
        if sent:
            void_on_screen(db, sent)
        event(db, oid, "cancel", dict(sent_voided=len(sent)))
    db.commit()
    return jsonify(ok=True)


def _tenders_from(data, total, provider):
    """How the customer paid: [{method, amount, tendered, change, txn_id}], checked against the total.
    The old single-method form ({method, tendered}) is still understood."""
    raw = data.get("tenders")
    if raw is None:
        method = data.get("method")
        if method not in METHODS:
            raise PostingError("Choose how the customer paid.")
        raw = [dict(method="cash", tendered=round_cents(float(data.get("tendered") or 0) * 100))] \
            if method == "cash" else [dict(method="card", amount=total, txn_id=data.get("terminal_txn_id"))]
    if not isinstance(raw, list):
        raise PostingError("Choose how the customer paid.")
    cards, cash = [], None
    for t in raw:
        m = (t or {}).get("method")
        if m == "card":
            amt = int(t.get("amount") or 0)
            if amt <= 0:
                raise PostingError(f"A card payment must be more than {request_money(0)}.")
            txn = opt_int(t.get("txn_id"))
            if provider != "none" and not txn:
                raise PostingError("Card payments on this till go through the card machine. Tap Card to start one.")
            cards.append(dict(method="card", amount=amt, txn_id=txn, tendered=amt, change=0))
        elif m == "cash":
            if cash:
                raise PostingError("Enter the cash as one amount.")
            cash = dict(method="cash", tendered=int(t.get("tendered") or 0), txn_id=None)
        else:
            raise PostingError("Choose how the customer paid.")
    card_total = sum(c["amount"] for c in cards)
    if card_total > total:
        raise PostingError("The card payments are more than the sale total.")
    left = total - card_total
    if cash:
        if cash["tendered"] < left:
            raise PostingError("Cash tendered is less than the total." if not cards else
                               f"Cash tendered is less than the {request_money(left)} still to pay.")
        cash.update(amount=left, change=cash["tendered"] - left)
        if left == 0 and cash["tendered"] == 0:
            cash = None
    elif left:
        raise PostingError(f"{left / 100:,.2f} is still to pay.")
    out = cards + ([cash] if cash else [])
    if total and not out:
        raise PostingError("Choose how the customer paid.")
    return out


def _extras_account(db, key, code, name, kind, tax):
    """Accounts only some businesses need (card tips, card surcharges): made the first time they're used."""
    row = db.execute("SELECT account_id FROM linked_accounts WHERE key=?", (key,)).fetchone()
    if row:
        return row[0]
    acct = db.execute("SELECT id FROM accounts WHERE code=?", (code,)).fetchone()
    if acct:
        aid = acct["id"]
    else:
        tc = db.execute("SELECT id FROM tax_codes WHERE code=?", (tax,)).fetchone()
        if not tc:
            from ..countries import tax_code_id   # a file whose codes aren't GST / N-T (VAT, ZER...)
            tc = {"id": tax_code_id(db, "standard" if tax == "GST" else "none")}
        aid = db.execute("INSERT INTO accounts (code, name, type, is_bank, tax_code_id) VALUES (?,?,?,0,?)",
                         (code, name, kind, tc["id"] if tc else None)).lastrowid
    db.execute("INSERT INTO linked_accounts (key, account_id) VALUES (?,?)", (key, aid))
    return aid


def _post_card_extras(db, txn, today, number, contact_id):
    """Tip, cash out and surcharge added on the card machine: more comes into the card account than the sale."""
    tip, cashout, sur = txn["tip"] or 0, txn["cashout"] or 0, txn["surcharge"] or 0
    if not (tip or cashout or sur):
        return None
    lines = [dict(account_id=linked(db, "pos_card"), debit=tip + cashout + sur, memo=f"Card extras {number}")]
    if cashout:
        lines.append(dict(account_id=linked(db, "pos_cash"), credit=cashout, memo="Cash out from the drawer"))
    if tip:
        lines.append(dict(account_id=_extras_account(db, "pos_tips", "2-1600", "Tips Payable", "liability", "N-T"),
                          credit=tip, memo="Card tip (owed to staff)"))
    if sur:
        income = _extras_account(db, "pos_surcharge", "4-4000", "Card Surcharges", "income", "GST")
        tc = db.execute("SELECT * FROM tax_codes WHERE id=(SELECT tax_code_id FROM accounts WHERE id=?)",
                        (income,)).fetchone()
        gst_on = db.execute("SELECT gst_registered FROM company WHERE id=1").fetchone()[0]
        rate = (tc["rate"] or 0) if tc and gst_on else 0
        gst = round(sur * rate / (100 + rate)) if rate else 0
        lines.append(dict(account_id=income, credit=sur - gst, tax_code_id=tc["id"] if tc else None,
                          memo="Card surcharge"))
        if gst:
            lines.append(dict(account_id=tc["collected_account_id"] or linked(db, "gst_collected"), credit=gst,
                              memo=f"{tax_word(db)} on card surcharge"))
    return post_entry(db, today, f"POS card extras {number}", "pos_card_extra", lines, source_id=txn["id"],
                      reference=number, contact_id=contact_id)


def _sale_reply(db, sid, low=None, repeat=False, drawer=None):
    s = _sale(db, sid)
    tenders = db.execute("SELECT * FROM pos_tenders WHERE sale_id=? ORDER BY id", (sid,)).fetchall()
    txns = [T.get(db, t["terminal_txn_id"]) for t in tenders if t["terminal_txn_id"]]
    cashout = sum(x["cashout"] or 0 for x in txns)
    cash_in = any(t["method"] == "cash" for t in tenders)
    return jsonify(ok=True, sale_id=sid, total=s["total"], change=s["change_given"], low_stock=low or [],
                   repeat=repeat, cashout=cashout, drawer=bool(cash_in or cashout), method=s["method"],
                   drawer_opened=bool(drawer and drawer["opened"]), drawer_error=drawer["error"] if drawer else None,
                   cards=[dict(scheme=x["card_scheme"], last4=x["card_last4"], auth=x["auth_code"],
                               amount=x["amount"], total=x["approved_amount"], tip=x["tip"]) for x in txns],
                   receipt_url=url_for("pos.receipt", sid=sid), view_url=url_for("pos.receipt_view", sid=sid, new=1),
                   pdf_url=url_for("pos.receipt_save_pdf", sid=sid))


def build_sale_lines(db, raw):
    """The lines of a till sale (or a table's bill) from what the till sent, at today's prices."""
    lines = []
    for l in raw or []:
        item = db.execute("SELECT i.*, t.rate FROM items i LEFT JOIN tax_codes t ON t.id=i.sale_tax_code_id"
                          " WHERE i.id=? AND i.active=1 AND i.is_sold=1", (int(l["item_id"]),)).fetchone()
        qty = float(l.get("qty") or 0)
        if not item or qty <= 0:
            raise PostingError("The sale has an invalid item or quantity.")
        disc = min(max(float(l.get("discount_pct") or 0), 0), 100)
        note = str(l.get("note") or "").strip()[:120]
        lines.append(dict(item_id=item["id"], qty=qty, unit_price=_price_inc(item, item["rate"]),
                          discount_pct=disc, manual_pct=disc, tax_code_id=item["sale_tax_code_id"],
                          description=f"{item['name']} ({note})" if note else item["name"]))
    if not lines:
        raise PostingError("Add at least one item.")
    return lines


def promo_time(at):
    """When the till worked out the sale's promotions (it sends the minute payment started), so a happy hour that
    ends while the customer is paying still counts. Only a time within the last 15 minutes is believed."""
    try:
        t = datetime.strptime(str(at), "%Y-%m-%d %H:%M")
    except (ValueError, TypeError):
        return None
    return t if timedelta(minutes=-2) <= datetime.now() - t <= timedelta(minutes=15) else None


class ApprovalNeeded(PostingError):
    """The sale needs a manager's approval first: info tells the till what to ask for (riyeser/pos_discounts.py)."""
    def __init__(self, msg, info):
        super().__init__(msg)
        self.info = info


def _covers(db, user, cart):
    from .. import pos_discounts as PD
    return PD.can_approve(db, user, cart["ev"], cart["loc"])


def cart_discount(db, raw, user=None):
    """The cashier's own discount on a cart as the till sends it ({lines, basket_discount_pct, promo_codes, promo_at,
    till_id}): the priced lines, what it comes to, the limit that applies and the cart's fingerprint."""
    from .. import pos_discounts as PD, pos_promos
    from ..locations import till_location
    user = user or g.user
    lines = build_sale_lines(db, raw.get("lines"))
    till = valid_till(db, raw.get("till_id"))
    loc = till_location(db, till)
    used = pos_promos.apply(db, lines, raw.get("promo_codes") or (), promo_time(raw.get("promo_at")))
    basket = PD.clean_pct(raw.get("basket_discount_pct"))
    PD.apply_basket(lines, basket)
    ev = PD.evaluate(lines)
    limit = PD.strictest(PD.limits_for(db, user, loc))
    return dict(lines=lines, ev=ev, limit=limit, promo_used=used, why=PD.over(ev, limit) if ev["cents"] else None, till=till, loc=loc,
                hash=PD.fingerprint(raw.get("lines"), basket, raw.get("promo_codes"), till, user["id"], ev))


def discount_approval(db, cart, data):
    """The cashier's own discounts (each line and the whole sale, added up properly) against the strictest limit that
    applies to them. Over it, the sale needs an approval made for this exact cart, till and cashier, used once.
    Returns the approval's id (or None)."""
    ev = cart["ev"]
    rules = approval_rules(db)
    if not cart["why"]:
        top = max(ev["line_pct"], ev["basket_pct"])
        if ev["cents"] and rules["discount"] and top > rules["discount_limit"] and self_approves():
            # a manager's own big discount: no approval needed, but it is still in the override log
            aid = self_approval(db, "discount", "sale", ev["cents"], str(data.get("discount_reason") or "")[:120]
                                or "Discount at the till")
            db.execute("UPDATE pos_approvals SET cart_hash=?, policy=?, pct=?, original_total=?, final_total=?,"
                       " till_id=?, location_id=? WHERE id=?", (cart["hash"], cart["limit"]["label"], top,
                                                                ev["original"], ev["final"], cart["till"],
                                                                cart["loc"], aid))
            return aid
        return None
    a = db.execute("SELECT * FROM pos_approvals WHERE id=?", (opt_int(data.get("approval_id")) or 0,)).fetchone()
    fresh = a and datetime.strptime(a["created_at"], "%Y-%m-%d %H:%M:%S") >= datetime.now() - APPROVAL_TTL
    if not a or a["used_at"] or not fresh or a["action"] != "discount" or a["requested_by"] != g.user["id"] \
            or a["cart_hash"] != cart["hash"] or a["till_id"] != cart["till"] or a["amount"] != ev["cents"]:
        top = max(ev["line_pct"], ev["basket_pct"])
        raise ApprovalNeeded(
            "This discount needs a manager's approval. Please ask a manager.",
            dict(action="discount", ref=cart["hash"], amount=ev["cents"], what=f"Discount of {top:.2f}%".replace(".00%", "%"),
                 detail=cart["why"][0].upper() + cart["why"][1:], need_pin=True))
    db.execute("UPDATE pos_approvals SET used_at=? WHERE id=?", (_now(), a["id"]))
    return a["id"]


def valid_till(db, till):
    till = opt_int(till)
    if till and not db.execute("SELECT 1 FROM pos_tills WHERE id=? AND active=1", (till,)).fetchone():
        return None
    return till


def sale_reference(data):
    if data.get("order_type") == "dine_in" and data.get("table_no"):
        return f"POS Table {str(data['table_no'])[:10]}"
    if data.get("order_type") == "takeaway":
        return "POS Takeaway"
    return "POS"


def check_card_txns(db, tenders):
    """Each card payment must be approved, for this amount, and not used before."""
    for t in tenders:
        if t["txn_id"]:
            x = T.get(db, t["txn_id"])
            if not x or x["status"] != "approved" or x["kind"] != "payment" or x["sale_id"] \
                    or x["resolution"] == "refunded":
                raise PostingError("That card payment wasn't approved, or it's already on another sale.")
            if x["amount"] != t["amount"]:
                raise PostingError("The card amount doesn't match what the card machine approved.")


def record_tenders(db, sid, doc_id, cid, tenders, today, number, checkout, part_id=None):
    """Record each way the customer paid against the sale's invoice, with the card machine's extras."""
    for t in tenders:
        if t["amount"]:
            # store credit is received like cash (the invoice is paid), then moved off what the shop owes
            t["payment_id"] = record_payment(db, "in", cid, linked(db, "pos_cash" if t["method"] == "credit" else
                                                                   "pos_" + t["method"]), today,
                                             [(doc_id, t["amount"])], reference="POS",
                                             memo=f"POS {METHOD_LABELS[t['method']]}")
            if t["method"] == "credit":
                from .pos_credit import spend_credit
                spend_credit(db, sid, t, today, number)
        db.execute("INSERT INTO pos_tenders (sale_id, method, amount, tendered, change_given, payment_id,"
                   " terminal_txn_id, part_id, voucher_id) VALUES (?,?,?,?,?,?,?,?,?)",
                   (sid, t["method"], t["amount"], t["tendered"], t["change"], t.get("payment_id"), t["txn_id"],
                    part_id, t["voucher"]["id"] if t.get("voucher") else None))
        if t["txn_id"]:
            try:
                x = T.claim_for_sale(db, t["txn_id"], sid, checkout)
            except T.TerminalError as e:
                raise PostingError(str(e))
            eid = _post_card_extras(db, x, today, number, cid)
            if eid:
                db.execute("UPDATE pos_terminal_txns SET extras_entry_id=? WHERE id=?", (eid, x["id"]))
    return next((t.get("payment_id") for t in tenders if t.get("payment_id")), None)


@bp.route("/sale", methods=["POST"])
def sale():
    db = get_db()
    data = request.get_json(silent=True) or {}
    if plan(db)["locked"]:
        from ..plan import capped_message
        return jsonify(ok=False, error=capped_message("pos")), 402
    checkout = str(data.get("checkout_ref") or "").strip()[:64] or None
    if checkout:  # the same sale sent again (double tap, lost reply): never finalise twice (nor open the drawer)
        done = db.execute("SELECT id FROM pos_sales WHERE checkout_ref=?", (checkout,)).fetchone()
        if done:
            return _sale_reply(db, done["id"], repeat=True)
    try:
        if data.get("tenders") is None and data.get("method") not in METHODS:
            raise PostingError("Choose how the customer paid.")
        lines = build_sale_lines(db, data.get("lines"))
        till = valid_till(db, data.get("till_id"))
        from ..locations import till_location
        loc = till_location(db, till)  # the stock comes off the till's location
        from ..ledger import check_stock, StockShort
        stock_ok = None
        try:
            check_stock(db, lines, bool(data.get("sell_anyway")), location_id=loc)  # S25
        except StockShort as e:
            if not e.shorts:          # not reached since 2.13.0 (every file blocks or allows; no "Sell anyway?")
                return jsonify(ok=False, error=str(e), confirm_stock=e.confirm,
                               confirm_key="sell_anyway" if e.confirm else None), 409
            stock_ok = stock_override(db, e, data, loc, till)   # 2.13.0: only an administrator, for this sale
        big = max(l["qty"] for l in lines)
        if big > BIG_QTY and not data.get("confirm_big"):
            return jsonify(ok=False, error=f"{big:g} of one item is a lot. Is that right?", confirm_key="confirm_big"), 409
        from .. import pos_promos
        cart = cart_discount(db, dict(data, till_id=till))
        lines = cart["lines"]          # priced: promotions, then the basket %, each line's own discount kept
        promo_used = cart["promo_used"]
        disc_approval = discount_approval(db, cart, data)
        cid = opt_int(data.get("customer_id")) or walk_in_customer(db)
        today = _biz_today(db)
        doc_id = save_document(db, "sale", dict(contact_id=cid, date=today, due_date=today, tax_inclusive=True,
                                                reference=sale_reference(data), notes=(data.get("note") or "")[:200],
                                                location_id=loc),
                               lines, "open")
        pos_promos.remember(db, doc_id, promo_used)
        total = db.execute("SELECT total FROM documents WHERE id=?", (doc_id,)).fetchone()["total"]
        expect = data.get("expect_total")
        if expect is not None and int(expect) != total:
            # a promotion started or ended (or a price changed) since the till worked out its total
            db.rollback()
            return jsonify(ok=False, reprice=True, total=total,
                           error=f"A price or promotion has just changed: the total is now {request_money(total)}."
                                 " Check it with the customer, then take payment again."), 409
        exchanged = None
        if data.get("exchange"):
            # An exchange (POS 2.12.0): the items coming back are refunded into the drawer and that money pays
            # towards this sale. The customer pays any difference (cash or card), or gets it back as change.
            exchanged, credit = _exchange_return(db, data, total, till)
            raw = [dict(t) for t in (data.get("tenders") or []) if isinstance(t, dict)]
            cash = next((t for t in raw if t.get("method") == "cash"), None)
            if cash:
                cash["tendered"] = int(cash.get("tendered") or 0) + credit
            else:
                raw.append(dict(method="cash", tendered=credit))
            data = dict(data, tenders=raw)
        credits = []
        if any(isinstance(t, dict) and t.get("method") == "credit" for t in (data.get("tenders") or [])):
            if exchanged:
                raise PostingError("Finish the exchange first, then use the store credit on a sale of its own.")
            from .pos_credit import credit_tenders   # store credit pays first; cash or card pays the rest
            credits, others = credit_tenders(db, data.get("tenders"), total)
            data = dict(data, tenders=others)
        rest = total - sum(c["amount"] for c in credits)
        tenders = [] if total == 0 else credits + (_tenders_from(data, rest, T.provider_for(db, till)) if rest else [])
        cash_t = next((t for t in tenders if t["method"] == "cash"), None)
        if cash_t and cash_t["change"] > BIG_CHANGE and not data.get("confirm_big"):
            db.rollback()
            return jsonify(ok=False, error=f"Change of {request_money(cash_t['change'])}? Check the cash tendered.",
                           confirm_key="confirm_big"), 409
        check_card_txns(db, tenders)
        if total == 0:  # M28: a free item (staff meal, giveaway) with a reason; nothing to pay
            why = str(data.get("reason") or "").strip()[:120]
            if not why:
                db.rollback()
                return jsonify(ok=False, error=f"A {request_money(0)} sale needs a reason (for example staff meal or giveaway).",
                               reason_key="reason"), 409
            db.execute("UPDATE documents SET status='paid', notes=TRIM(COALESCE(notes,'') || ' Free: ' || ?) WHERE id=?",
                       (why, doc_id))
        methods_used = {t["method"] for t in tenders}
        method = (methods_used.pop() if len(methods_used) == 1 else "split") if tenders else \
            (data.get("method") if data.get("method") in METHODS else "cash")
        tendered = sum(t["tendered"] for t in tenders) if tenders else 0
        change = cash_t["change"] if cash_t else 0
        shift = open_shift(db, till) if till else None
        sid = db.execute("INSERT INTO pos_sales (document_id, method, tendered, change_given, user_id,"
                         " till_id, shift_id, checkout_ref) VALUES (?,?,?,?,?,?,?,?)",
                         (doc_id, method, tendered, change, g.user["id"], till,
                          shift["id"] if shift else None, checkout)).lastrowid
        from ..biz_time import restamp
        restamp(db, "pos_sales", sid)   # its time in business time (the hourly chart, the day it counts on)
        number = db.execute("SELECT number FROM documents WHERE id=?", (doc_id,)).fetchone()[0]
        if exchanged:
            db.execute("UPDATE pos_sales SET exchanged_from=? WHERE id=?", (exchanged["sale_id"], sid))
            db.execute("UPDATE pos_refunds SET exchange_sale_id=? WHERE id=?", (sid, exchanged["refund_id"]))
            db.execute("UPDATE documents SET notes=TRIM(COALESCE(notes,'') || ' Exchange for ' || ?) WHERE id=?",
                       (exchanged["number"], doc_id))
        first_pid = record_tenders(db, sid, doc_id, cid, tenders, today, number, checkout)
        db.execute("UPDATE pos_sales SET payment_id=? WHERE id=?", (first_pid, sid))
        if disc_approval:
            db.execute("UPDATE pos_approvals SET ref=? WHERE id=?", (f"sale {sid}", disc_approval))
        if stock_ok:
            db.execute("UPDATE pos_approvals SET ref=? WHERE id=?", (f"sale {sid}", stock_ok))
            db.execute("UPDATE stock_overrides SET ref=? WHERE approval_id=?", (number, stock_ok))
        oid = opt_int(data.get("order_id"))
        if oid:
            db.execute("UPDATE pos_orders SET status='paid', sale_id=?, updated_at=datetime('now','localtime')"
                       " WHERE id=? AND status='open'", (sid, oid))
        audit(db, "pos_sale", f"#{sid} {number} {method} {total / 100:.2f}", "sale", sid)
        from .. import multishop
        multishop.on_sale(db, sid)   # multi-shop: its event, in this same transaction (nothing when not a shop file)
        db.commit()
    except sqlite3.IntegrityError:  # another request finished this same sale a moment ago
        db.rollback()
        done = db.execute("SELECT id FROM pos_sales WHERE checkout_ref=?", (checkout,)).fetchone() if checkout else None
        if done:
            return _sale_reply(db, done["id"], repeat=True)
        return jsonify(ok=False, error="Could not complete the sale."), 400
    except ApprovalNeeded as e:
        db.rollback()
        return jsonify(ok=False, error=str(e), approval=e.info), 400
    except (PostingError, ValueError, KeyError, TypeError) as e:
        db.rollback()
        return jsonify(ok=False, error=str(e) or "Could not complete the sale."), 400
    drawer = None
    if cash_t or any(t["txn_id"] and (T.get(db, t["txn_id"])["cashout"] or 0) for t in tenders):
        from .pos_drawer import open_drawer
        drawer = open_drawer(db, till, "sale", sid)  # once: a repeat of this sale returned above
    from .reorder import low_after_sale
    low = low_after_sale(db, [l["item_id"] for l in lines], loc) if _sees_low_stock() else []  # a warning only
    return _sale_reply(db, sid, low, drawer=drawer)


def _exchange_return(db, data, total, till):
    """The return half of an exchange, inside the sale's transaction. Returns ({sale_id, refund_id, number}, credit)."""
    x = data.get("exchange") or {}
    if not isinstance(x, dict):
        raise PostingError("Choose what the customer is bringing back.")
    if data.get("order_id") or data.get("bill_id"):
        raise PostingError("An exchange is a sale of its own: finish or clear this order first.")
    if total <= 0:
        raise PostingError("Add what the customer is taking instead, or give a refund.")
    old = db.execute("SELECT p.*, d.number, d.total, d.tax_total, d.subtotal, d.date, d.notes FROM pos_sales p"
                     " JOIN documents d ON d.id=p.document_id WHERE p.id=?", (opt_int(x.get("sale_id")),)).fetchone()
    if not old:
        raise PostingError("That receipt wasn't found.")
    r = refund_lines(db, old, x, "cash", till, exchange=True)
    return dict(sale_id=old["id"], refund_id=r["refund_id"], number=old["number"]), r["amount"]


def _sees_low_stock():
    """Managers (who can approve at the till) and people who look after stock see the low-stock warnings."""
    return self_approves() or perms.can("stock", perms.EDIT)


def _sale(db, sid):
    s = db.execute("SELECT p.*, d.number, d.total, d.tax_total, d.subtotal, d.date, d.notes, c.name cname,"
                   " u.full_name, u.username FROM pos_sales p JOIN documents d ON d.id=p.document_id"
                   " JOIN contacts c ON c.id=d.contact_id LEFT JOIN users u ON u.id=p.user_id WHERE p.id=?",
                   (sid,)).fetchone()
    if not s:
        abort(404)
    return s


@bp.route("/receipt/<int:sid>")
def receipt(sid):
    db = get_db()
    s = _sale(db, sid)
    lines = db.execute("SELECT * FROM document_lines WHERE document_id=? ORDER BY id", (s["document_id"],)).fetchall()
    tenders = db.execute("SELECT t.*, x.card_scheme, x.card_last4, x.entry_mode, x.auth_code, x.terminal_ref,"
                         " x.reference txn_ref, x.approved_amount, x.tip, x.cashout, x.surcharge, x.receipt_lines,"
                         " x.provider FROM pos_tenders t LEFT JOIN pos_terminal_txns x ON x.id=t.terminal_txn_id"
                         " WHERE t.sale_id=? ORDER BY t.id", (sid,)).fetchall()
    tenders = [dict(t, receipt=json.loads(t["receipt_lines"]) if t["receipt_lines"] else []) for t in tenders]
    part, parts = None, []
    bill = db.execute("SELECT * FROM pos_bills WHERE sale_id=? ORDER BY id DESC LIMIT 1", (sid,)).fetchone()
    if bill:  # a split bill: one guest's receipt (?part=) shows their part and how they paid it
        parts = db.execute("SELECT * FROM pos_bill_parts WHERE bill_id=? ORDER BY n", (bill["id"],)).fetchall()
        part = next((p for p in parts if p["id"] == opt_int(request.args.get("part"))), None)
        if part:
            tenders = [t for t in tenders if t["part_id"] == part["id"]]
    from .pos_hardware import receipt_ctx
    from .. import pos_promos
    pr = pos_promos.on_document(db, s["document_id"])
    ctx = receipt_ctx(db, s["till_id"], preview=bool(request.args.get("view")))
    return render_template("pos/receipt.html", s=s, lines=lines, methods=METHOD_LABELS, tenders=tenders,
                           entry_modes=ENTRY_MODES, part=part, parts=parts, pr=pr, **ctx)


def _receipt_till(db, s):
    """The till a receipt prints on: the one this screen is using (?till=), else the one the sale was made on."""
    t = db.execute("SELECT * FROM pos_tills WHERE id=? AND active=1",
                   (opt_int(request.values.get("till")) or s["till_id"] or 0,)).fetchone()
    return t or (_tills(db) or [None])[0]


@bp.route("/receipt/<int:sid>/pdf", methods=["POST"])
def receipt_save_pdf(sid):
    """Save as PDF (the owner: printing to "Microsoft Print to PDF" gave a file Riyeser PDF couldn't open): the same PDF
    the emailed receipt has, written straight into Documents\\Riyeser, no printer involved."""
    db = get_db()
    s = _sale(db, sid)
    from .. import pdf as pdfmod
    try:
        path = str(pdfmod.save_document_pdf(db, s["document_id"]))
        ok, msg = True, f"Saved as PDF: {path}"
    except OSError as e:
        path, ok, msg = None, False, f"The PDF couldn't be saved: {e}"
    if request.is_json:
        return jsonify(ok=ok, path=path, error=None if ok else msg)
    flash(msg, "ok" if ok else "error")
    return redirect(request.form.get("back") or url_for("pos.receipt_view", sid=sid))


@bp.route("/receipt/<int:sid>/view")
def receipt_view(sid):
    """A past sale's receipt on the screen, inside the app: look at it, print it again, or email it."""
    db = get_db()
    s = _sale(db, sid)
    from .. import mailer
    from .pos_drawer import receipt_printer_of
    mode, features = pos_config(db)
    t = _receipt_till(db, s)
    cust = db.execute("SELECT c.email FROM contacts c JOIN documents d ON d.contact_id=c.id WHERE d.id=?",
                      (s["document_id"],)).fetchone()
    refunded = db.execute("SELECT COALESCE(SUM(amount),0) FROM pos_refunds WHERE sale_id=?", (sid,)).fetchone()[0]
    part = opt_int(request.args.get("part"))
    return render_template("pos/receipt_view.html", s=s, mode=mode, features=sorted(features), tills=_tills(db),
                           card_payments=card_ctx(db), **approval_ctx(db),
                           active="sales", till=t, printer=receipt_printer_of(t), part=part,
                           email_ready=bool(mailer.settings(db)), cust_email=(cust["email"] if cust else "") or "",
                           refunded=refunded, labels=METHOD_LABELS, can_setup=perms.can("setup", perms.FULL),
                           just_sold=bool(request.args.get("new")), back=request.args.get("back") or "")


@bp.route("/receipt/<int:sid>/email", methods=["POST"])
def receipt_email(sid):
    """Email a sale's receipt (the tax invoice as a PDF, with the receipt in the message) from the till."""
    db = get_db()
    s = _sale(db, sid)
    d = request.get_json(silent=True) or request.form
    to = str(d.get("to") or "").strip()
    try:
        if not to:
            raise ValueError("Type the customer's email address.")
        from .email import send_or_queue
        from .. import pdf as pdfmod
        from .pos_drawer import receipt_data
        data, _cash = receipt_data(db, sid)
        fm = data["money_fmt"]
        from ..drawer import money
        body = [f"Thank you for shopping with {g.company['name']}.", "", f"Receipt {s['number']} · {s['date']}", ""]
        body += [f"{qty:g} x {desc}  {money(amt, fm)}" for qty, desc, amt in data["lines"]]
        body += [f"  {name}  -{money(amt, fm)}" for name, amt in data["promos"]]
        body += ["", f"Total  {money(data['total'], fm)}"]
        if data["tax"]:
            body.append(f"Includes {data['tax_name']}  {money(data['tax'], fm)}")
        body += [f"{label}  {money(amt, fm)}" for label, amt in data["tenders"]]
        body += ["", "Your tax invoice is attached as a PDF." if data["tax"] else "Your invoice is attached as a PDF."]
        msg = send_or_queue(db, to, f"Your receipt {s['number']} from {g.company['name']}", "\n".join(body),
                            (f"Receipt {s['number']}.pdf", pdfmod.document_pdf(db, s["document_id"])), "receipt",
                            s["document_id"])
        audit(db, "pos_receipt_email", f"{s['number']} to {to}")
        db.commit()
    except (ValueError, PostingError) as e:
        db.rollback()
        return jsonify(ok=False, error=str(e)), 400
    return jsonify(ok=True, message=msg)


def day_summary(db, day):
    rows = db.execute("SELECT p.*, d.number, d.total, d.tax_total, c.name cname, t.name till_name FROM pos_sales p"
                      " JOIN documents d ON d.id=p.document_id JOIN contacts c ON c.id=d.contact_id"
                      " LEFT JOIN pos_tills t ON t.id=p.till_id WHERE d.date=? ORDER BY p.id DESC", (day,)).fetchall()
    live = [r for r in rows if not r["voided"]]
    refunds = db.execute("SELECT r.id, r.method, r.amount, r.tax, r.reason, r.created_at, r.sale_id, d.number"
                         " FROM pos_refunds r JOIN pos_sales p ON p.id=r.sale_id"
                         " JOIN documents d ON d.id=p.document_id WHERE substr(r.created_at,1,10)=?"
                         " UNION ALL SELECT r.id, r.method, r.amount, r.tax, r.reason, r.created_at, NULL, 'No receipt'"
                         " FROM pos_returns r WHERE substr(r.created_at,1,10)=? ORDER BY created_at DESC",
                         (day, day)).fetchall()
    refunded = {}
    for r in db.execute("SELECT sale_id, SUM(amount) a FROM pos_refunds GROUP BY sale_id"):
        refunded[r["sale_id"]] = r["a"]
    cash, card = _tender_sums(db, "p.document_id IN (SELECT id FROM documents WHERE date=?)", (day,))
    by_method = {m: {"cash": cash, "card": card}[m] - sum(r["amount"] for r in refunds if r["method"] == m)
                 for m in METHODS}
    return dict(rows=rows, count=len(live), total=sum(r["total"] for r in live) - sum(r["amount"] for r in refunds),
                gst=sum(r["tax_total"] for r in live) - sum(r["tax"] for r in refunds), by_method=by_method,
                cash_out=sum(r["change_given"] for r in live), refunds=refunds,
                refunded=refunded)


def day_extras(db, day):
    """Sales by hour and best sellers for the Today screen (voided sales left out)."""
    hours = {}
    for r in db.execute("SELECT substr(p.created_at, 12, 2) h, SUM(d.total) t FROM pos_sales p"
                        " JOIN documents d ON d.id=p.document_id WHERE d.date=? AND p.voided=0 GROUP BY h", (day,)):
        hours[int(r["h"])] = r["t"]
    best = db.execute("SELECT i.id, i.name, i.category, SUM(l.qty) qty, SUM(l.net_amount + l.tax_amount) amt,"
                      " (SELECT 1 FROM item_photos ph WHERE ph.item_id=i.id) photo"
                      " FROM pos_sales p JOIN documents d ON d.id=p.document_id"
                      " JOIN document_lines l ON l.document_id=d.id JOIN items i ON i.id=l.item_id"
                      " WHERE d.date=? AND p.voided=0 GROUP BY i.id ORDER BY amt DESC LIMIT 5", (day,)).fetchall()
    open_orders = db.execute("SELECT COUNT(*) FROM pos_orders WHERE status='open'").fetchone()[0]
    return dict(hours=hours, best=best, open_orders=open_orders)


@bp.route("/sales")
def sales():
    db = get_db()
    day = request.args.get("date") or _biz_today(db)
    mode, features = pos_config(db)
    try:
        d = date.fromisoformat(day)
        day_label = f"{d:%A} {d.day} {d:%B %Y}"
    except ValueError:
        abort(404)
    return render_template("pos/sales.html", day=day, day_label=day_label, methods=METHODS, labels=METHOD_LABELS,
                           mode=mode, card_payments=card_ctx(db),
                           features=sorted(features),
                           tills=_tills(db), by_cashier=cashier_totals(db, day=day),
                           **day_summary(db, day), **day_extras(db, day), **approval_ctx(db))


@bp.route("/sales/all")
def sales_history():
    """Every POS sale, across days: sort by date, receipt, customer, total; filter by year, period, how paid."""
    return render_template("pos/sales_all.html", **_sales_list(get_db()))


@bp.route("/sales/list")
def sales_office():
    """All sales in the back office (owner, 9 Dec 2026: "i want to review reports in backend. i should only go to pos if
    i select open pos"): the same list, filters and totals as the till's All sales, in the back office's layout."""
    return render_template("pos/sales_office.html", **_sales_list(get_db()))


@bp.route("/receipt/<int:sid>/office")
def receipt_office(sid):
    """One sale's receipt in the back office: the printed receipt, Print, and back to All sales."""
    db = get_db()
    s = _sale(db, sid)
    refunded = db.execute("SELECT COALESCE(SUM(amount),0) FROM pos_refunds WHERE sale_id=?", (sid,)).fetchone()[0]
    return render_template("pos/receipt_office.html", s=s, refunded=refunded, void_why=office_void_blocked(db, s))


def office_void_blocked(db, s, refunded=None):
    """Why this sale can't be voided from the back office, or None. The same rules as the till's Void (void(), above):
    a reason every time; only someone who approves their own (owner, manager) voids here; staff ask a manager."""
    if s["voided"]:
        return "This sale is already voided."
    if refunded if refunded is not None else \
            db.execute("SELECT 1 FROM pos_refunds WHERE sale_id=?", (s["id"],)).fetchone():
        return "Part of this sale was refunded, so it can't be voided. Refund the rest on the till."
    if db.execute("SELECT 1 FROM pos_terminal_txns WHERE sale_id=? AND kind='payment' AND status='approved'",
                  (s["id"],)).fetchone():
        return "This sale was paid on the card machine. Use Refund on the till, so the money goes back to the card."
    if not self_approves():
        return "Ask a manager to void this sale."
    return None


@bp.route("/sale/<int:sid>/void/office")
def void_office(sid):
    """Void a sale from the back office's Sales list (POS back office, 8 Dec 2026): opens over the list."""
    db = get_db()
    s = _sale(db, sid)
    return render_template("pos/void_office.html", s=s, why=office_void_blocked(db, s), reasons=REASONS["void"])


def _sales_list(db):
    from ..listing import ListSpec, Col, Choice, from_request
    tills = _tills(db)
    choices = [Choice("method", "Paid by", list(METHOD_LABELS.items())),
               Choice("cust", "Customer", [(str(r["id"]), r["name"]) for r in db.execute(
                   "SELECT DISTINCT c.id, c.name FROM pos_sales p JOIN documents d ON d.id=p.document_id"
                   " JOIN contacts c ON c.id=d.contact_id ORDER BY c.name LIMIT 500")], col="contact_id",
                      all_label="All customers"),
               Choice("st", "Status", [("sold", "Paid"), ("refunded", "Part or all refunded"), ("voided", "Voided")],
                      where={"sold": (" AND voided=0 AND refunded=0", []), "refunded": (" AND refunded>0", []),
                             "voided": (" AND voided=1", [])})]
    if len(tills) > 1:
        choices.append(Choice("till", "Till", [(str(t["id"]), t["name"]) for t in tills], col="till_id"))
    lst = from_request(ListSpec("pos:sales", [
        Col("created_at", "When", "date"), Col("number", "Receipt", "code"), Col("cname", "Customer"),
        Col("till_name", "Till"), Col("method", "Paid by"), Col("total", "Total", "num"),
        Col("refunded", "Refunded", "num")],
        sort="created_at", dir="desc", date_col="date", search=("number", "cname"), search_hint="Receipt or customer",
        choices=choices, noun="sales", short_periods=True))
    rows = lst.fetch(db, "SELECT p.id, p.document_id, p.method, p.voided, p.void_reason, p.created_at, p.till_id, d.number, d.date, d.contact_id,"
                         " d.total, d.tax_total, c.name cname, t.name till_name,"
                         " COALESCE((SELECT SUM(amount) FROM pos_refunds f WHERE f.sale_id=p.id), 0) refunded"
                         " FROM pos_sales p JOIN documents d ON d.id=p.document_id JOIN contacts c ON c.id=d.contact_id"
                         " LEFT JOIN pos_tills t ON t.id=p.till_id",
                     sums=("CASE WHEN voided=0 THEN total - refunded ELSE 0 END",))
    return dict(rows=rows, lst=lst, labels=METHOD_LABELS, tills=tills, card_payments=card_ctx(db), **approval_ctx(db),
                net=lst.sums["CASE WHEN voided=0 THEN total - refunded ELSE 0 END"])


@bp.route("/sale/<int:sid>/void", methods=["POST"])
@guarded
def void(sid):
    """Void a whole sale. Staff need a manager's approval; owners and managers approve their own."""
    db = get_db()
    s = _sale(db, sid)
    if s["voided"]:
        raise PostingError("This sale is already voided.")
    if db.execute("SELECT 1 FROM pos_refunds WHERE sale_id=?", (sid,)).fetchone():
        raise PostingError("Part of this sale was refunded, so it can't be voided. Refund the rest instead.")
    if self_approves():   # 2.14.1: a reason every time, also for a manager voiding their own
        reason = clean_reason(request.form.get("reason"), "voiding the sale")
        self_approval(db, "void", sid, s["total"], reason)
    else:
        reason = use_approval(db, request.form.get("approval_id"), "void", sid)["reason"]
    if db.execute("SELECT 1 FROM pos_terminal_txns WHERE sale_id=? AND kind='payment' AND status='approved'",
                  (sid,)).fetchone():
        raise PostingError("This sale was paid on the card machine. Use Refund, so the money goes back to the card.")
    pids = [r["payment_id"] for r in db.execute("SELECT payment_id FROM pos_tenders WHERE sale_id=? AND"
                                                " payment_id IS NOT NULL", (sid,))]
    for pid in pids or ([s["payment_id"]] if s["payment_id"] else []):  # a free sale (M28) has no payment
        void_payment(db, pid)
    void_document(db, s["document_id"])
    db.execute("UPDATE pos_sales SET voided=1, void_reason=?, voided_at=?, voided_by=? WHERE id=?",
               (reason, _now(), g.user["id"], sid))
    audit(db, "pos_void", f"#{sid} {s['number']} by {g.user['username']}: {reason}", "sale", sid)
    from .. import multishop
    multishop.on_void(db, sid)
    flash(f"Sale {s['number']} voided: stock returned and the takings reversed.", "ok")
    if request.form.get("back") == "office":   # voided in the back office: stay there (only Open POS opens the till)
        return redirect(url_for("pos.sales_office"))
    return redirect(url_for("pos.sales", date=s["date"]))


def _refundable(db, s):
    """Each line of a sale with how many can still be refunded."""
    done = {}
    for r in db.execute("SELECT lines FROM pos_refunds WHERE sale_id=?", (s["id"],)):
        for lid, q in json.loads(r["lines"]).items():
            done[int(lid)] = done.get(int(lid), 0) + q
    out = []
    for l in db.execute("SELECT l.*, COALESCE(i.is_inventoried, 0) stocked FROM document_lines l LEFT JOIN items i"
                        " ON i.id=l.item_id WHERE l.document_id=? ORDER BY l.id", (s["document_id"],)):
        left = l["qty"] - done.get(l["id"], 0)
        out.append(dict(id=l["id"], description=l["description"], qty=l["qty"], left=left, stocked=bool(l["stocked"]),
                        each=round((l["net_amount"] + l["tax_amount"]) / l["qty"]) if l["qty"] else 0))
    return out


@bp.route("/sale/<int:sid>/lines")
def sale_lines(sid):
    db = get_db()
    s = _sale(db, sid)
    card = db.execute("SELECT * FROM pos_terminal_txns WHERE sale_id=? AND kind='payment' AND status='approved'"
                      " ORDER BY id LIMIT 1", (sid,)).fetchone()
    return jsonify(number=s["number"], method=s["method"] if s["method"] in METHODS else "card",
                   voided=bool(s["voided"]), lines=_refundable(db, s),
                   card=dict(txn_id=card["id"], scheme=card["card_scheme"], last4=card["card_last4"],
                             provider=card["provider"]) if card else None)


@bp.route("/sale/<int:sid>/refund", methods=["POST"])
def refund(sid):
    """Refund some or all items of a sale: income, GST and stock are reversed, money goes back out."""
    db = get_db()
    d = request.get_json(silent=True) or {}
    till = opt_int(d.get("till_id"))
    ref = str(d.get("refund_ref") or "").strip()[:64] or None
    try:
        write_txn(db)  # Refund pressed twice at once: the second waits, then sees what is left to refund
        if ref and not d.get("preview"):
            # the same refund sent again (double tap, lost reply): never recorded twice (9 Dec 2026)
            done = db.execute("SELECT * FROM pos_refunds WHERE refund_ref=? AND sale_id=?", (ref, sid)).fetchone()
            if done:
                db.rollback()
                return jsonify(ok=True, refund_id=done["id"], amount=done["amount"], drawer_opened=False,
                               drawer_error=None, written_off=json.loads(done["written_off"] or "{}"), voucher=None,
                               voucher_url=None, repeat=True)
        s = _sale(db, sid)
        method = d.get("method") if d.get("method") in REFUND_METHODS else \
            s["method"] if s["method"] in METHODS else "card"
        r = refund_lines(db, s, d, method, till)
        if r.get("preview"):  # what the card machine must refund, before anything is approved or posted
            return jsonify(ok=True, amount=r["amount"], method=method)
        db.commit()
    except (PostingError, ValueError, TypeError) as e:
        db.rollback()
        return jsonify(ok=False, error=str(e)), 400
    drawer = None
    if method == "cash":  # the money comes out of the drawer
        from .pos_drawer import open_drawer
        drawer = open_drawer(db, till or s["till_id"], "refund", r["refund_id"])
    v = r.get("voucher")
    return jsonify(ok=True, refund_id=r["refund_id"], amount=r["amount"], drawer_opened=bool(drawer and drawer["opened"]),
                   drawer_error=drawer["error"] if drawer else None, written_off=r["written_off"], voucher=v,
                   voucher_url=url_for("pos.credit_slip", vid=v["id"]) if v else None)


def _want(raw):
    try:
        return {int(k): float(v) for k, v in (raw or {}).items() if float(v or 0) > 0}
    except (TypeError, ValueError, AttributeError):
        raise PostingError("Choose what to refund.")


def refund_lines(db, s, d, method, till, exchange=False):
    """The refund itself (inside the caller's transaction): d = {lines: {line_id: qty}, restock: {line_id: false},
    approval_id, reason, terminal_txn_id, preview}. A line with restock false is faulty: it doesn't go back into stock
    and its cost is written off (Inventory adjustments) instead of coming back off cost of sales.
    exchange=True: part of an exchange (pos.sale): the money stays in the drawer as the new sale's payment.
    Returns {refund_id, amount, tax, written_off} or {preview: True, amount}."""
    sid = s["id"]
    if s["voided"]:
        raise PostingError("This sale was voided, so there is nothing to refund.")
    want = _want(d.get("lines"))
    if not want:
        raise PostingError("Choose what to refund.")
    keep_out = {int(k) for k, v in (d.get("restock") or {}).items() if v is False or str(v).lower() in ("0", "false")}
    lines = {l["id"]: l for l in db.execute("SELECT * FROM document_lines WHERE document_id=?", (s["document_id"],))}
    left = {l["id"]: l["left"] for l in _refundable(db, s)}
    jl, total, tax, stock = [], 0, 0, []
    for lid, q in want.items():
        l = lines.get(lid)
        if not l or q > left.get(lid, 0) + 1e-9:
            raise PostingError("You can't refund more than was sold.")
        # what is refunded so far (by quantity) and with this refund, each rounded the same way: the parts
        # always add up to the line, so refunding a line one at a time returns its income and GST to the cent
        done = l["qty"] - left[lid]
        share = lambda amt, n: round_cents(amt * min(n / l["qty"], 1))
        net = share(l["net_amount"], done + q) - share(l["net_amount"], done)
        t = share(l["tax_amount"], done + q) - share(l["tax_amount"], done)
        jl.append(dict(account_id=l["account_id"], debit=net, tax_code_id=l["tax_code_id"],
                       memo=f"Refund {l['description']}"))
        if t:
            tc = tax_code(db, l["tax_code_id"])
            jl.append(dict(account_id=(tc["collected_account_id"] if tc else None) or linked(db, "gst_collected"),
                           debit=t, memo=f"{tax_word(db)} refund"))
        total, tax = total + net + t, tax + t
        if l["item_id"]:
            stock.append((l, q, lid in keep_out))
    if d.get("preview"):
        return dict(preview=True, amount=total)
    txn_id = opt_int(d.get("terminal_txn_id"))
    if method == "credit" and (txn_id or exchange):
        raise PostingError("Store credit can't go through the card machine.")
    if method == "card" and not txn_id and not exchange and T.provider_for(db, till) != "none":
        raise PostingError("Card refunds on this till go back through the card machine.")
    if txn_id:
        x = T.get(db, txn_id)
        if not x or x["kind"] != "refund" or x["status"] != "approved" or x["refund_id"] or x["amount"] != total:
            raise PostingError("The card machine hasn't approved this refund (or it is already recorded).")
    reason = str(d.get("reason") or "").strip()[:120]
    if self_approves():   # 2.14.1: a refund needs a reason too (an exchange is its own reason)
        reason = clean_reason(reason or ("Exchange" if exchange else ""), "the refund")
        appr = self_approval(db, "refund", sid, total, reason)
    else:
        a = use_approval(db, d.get("approval_id"), "refund", sid)
        appr, reason = a["id"], a["reason"]
    today = _biz_today(db)
    if method == "credit":
        from .pos_credit import credit_account
        pay_to = credit_account(db)
    else:
        pay_to = linked(db, "pos_cash" if method == "cash" else "pos_card")
    jl.append(dict(account_id=pay_to, credit=total,
                   memo=f"{'Exchange' if exchange else 'Refund'} {s['number']}" + (" (store credit)" if method == "credit"
                                                                                   else "")))
    eid = post_entry(db, today, f"POS {'exchange' if exchange else 'refund'} {s['number']}", "pos_refund", jl,
                     reference=s["number"],
                     contact_id=db.execute("SELECT contact_id FROM documents WHERE id=?",
                                           (s["document_id"],)).fetchone()[0])
    written_off = {}
    for l, q, faulty in stock:
        item = db.execute("SELECT * FROM items WHERE id=?", (l["item_id"],)).fetchone()
        if not item["is_inventoried"]:
            continue
        mv = db.execute("SELECT unit_cost FROM stock_movements WHERE source_type='invoice' AND source_id=? AND"
                        " item_id=? ORDER BY id LIMIT 1", (s["document_id"], item["id"])).fetchone()
        # the cost the line was sold at (kept on the line from 2.13.0; its stock movement before that)
        cost = l["unit_cost"] if l["unit_cost"] is not None else mv["unit_cost"] if mv else item["avg_cost"]
        amt = round_cents(cost * q)
        if faulty:
            # faulty: it never goes back on the shelf. Its cost moves from cost of sales to stock written off.
            written_off[str(l["id"])] = q
            if amt:
                for acct, dr, cr in ((linked(db, "stock_adjust"), amt, 0),
                                     (item["expense_account_id"] or linked(db, "cogs"), 0, amt)):
                    db.execute("INSERT INTO journal_lines (entry_id, account_id, debit, credit, memo) VALUES"
                               " (?,?,?,?,?)", (eid, acct, dr, cr, f"Faulty return written off {item['sku']}"))
            continue
        stock_in(db, item["id"], q, cost, today, "pos_refund", eid, f"Refund {s['number']}",
                 location_id=db.execute("SELECT location_id FROM documents WHERE id=?",
                                        (s["document_id"],)).fetchone()[0])  # back where it was sold
        if amt:
            for acct, dr, cr in ((item["asset_account_id"] or linked(db, "inventory"), amt, 0),
                                 (item["expense_account_id"] or linked(db, "cogs"), 0, amt)):
                db.execute("INSERT INTO journal_lines (entry_id, account_id, debit, credit, memo) VALUES"
                           " (?,?,?,?,?)", (eid, acct, dr, cr, f"Refund stock {item['sku']}"))
    shift = open_shift(db, till) if till else None
    ref = None if exchange else (str(d.get("refund_ref") or "").strip()[:64] or None)   # safe refunds (9 Dec 2026)
    rid = db.execute("INSERT INTO pos_refunds (sale_id, entry_id, method, amount, tax, lines, reason, user_id,"
                     " approval_id, shift_id, written_off, refund_ref) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                     (sid, eid, method, total, tax, json.dumps({str(k): v for k, v in want.items()}), reason,
                      g.user["id"], appr, shift["id"] if shift else None,
                      json.dumps(written_off) if written_off else None, ref)).lastrowid
    from ..biz_time import restamp
    restamp(db, "pos_refunds", rid)
    if txn_id:
        try:
            T.claim_for_refund(db, txn_id, rid, sid, total)
        except T.TerminalError as e:
            raise PostingError(str(e))
    voucher = None
    if method == "credit":
        from .pos_credit import issue_voucher
        voucher = issue_voucher(db, total, refund_id=rid, note=f"Refund from {s['number']}")
    audit(db, "pos_exchange_return" if exchange else "pos_refund",
          f"{s['number']} {total / 100:.2f} {method}: {reason}" + (f" (faulty, not restocked: {len(written_off)})"
                                                                     if written_off else ""), "refund", rid)
    from .. import multishop
    multishop.on_refund(db, rid, "refund")
    return dict(refund_id=rid, amount=total, tax=tax, written_off=written_off, voucher=voucher)


@bp.route("/sale/find")
def find_sale():
    """A receipt typed or scanned at the till (its number, as printed under the barcode) -> the sale."""
    db = get_db()
    q = "".join(str(request.args.get("q") or "").split()).upper()
    if not q:
        return jsonify(ok=False, error="Type or scan the receipt number."), 400
    r = db.execute("SELECT p.id, p.voided, d.number, d.date, d.total FROM pos_sales p JOIN documents d"
                   " ON d.id=p.document_id WHERE UPPER(d.number)=? ORDER BY p.id DESC LIMIT 1", (q,)).fetchone()
    if not r:
        return jsonify(ok=False, error=f"No sale has the receipt number {q}."), 404
    if r["voided"]:
        return jsonify(ok=False, error=f"Receipt {r['number']} was voided, so there's nothing to refund."), 400
    return jsonify(ok=True, sale_id=r["id"], number=r["number"], date=r["date"], total=r["total"])


from . import pos_card  # noqa: E402,F401  card terminal routes (riyeser/views/pos_card.py)
from . import pos_drawer  # noqa: E402,F401  the cash drawer and ESC/POS receipts (riyeser/views/pos_drawer.py)
from . import pos_kitchen  # noqa: E402,F401  kitchen stations, dockets per send (riyeser/views/pos_kitchen.py)
from . import pos_tables  # noqa: E402,F401  move, merge and split tables (riyeser/views/pos_tables.py)
from . import pos_hardware  # noqa: E402,F401  printers, drawer, scanner: the Hardware page (pos_hardware.py)
from . import pos_cashier  # noqa: E402,F401  who's selling: Till PINs, switch cashier, auto-lock (pos_cashier.py)
from . import pos_floor  # noqa: E402,F401  tables and areas for restaurants (pos_floor.py)
from . import pos_promotions  # noqa: E402,F401  the Promotions screen (pos_promotions.py; rules in riyeser/pos_promos.py)
from . import pos_reports  # noqa: E402,F401  Reports: any dates, tax, products, CSV and email (pos_reports.py)
from . import pos_admin  # noqa: E402,F401  the audit log in the back office (pos_admin.py; riyeser/admin_safety.py)
from . import pos_credit  # noqa: E402,F401  store credit and returns without a receipt (pos_credit.py)
from . import pos_purchases  # noqa: E402,F401  Purchases: purchase orders, receiving and the report (pos_purchases.py)
