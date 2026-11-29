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
from ..db import get_db, linked, round_cents, audit, to_cents, write_txn
from ..ledger import tax_word
from ..ledger import save_document, record_payment, void_payment, void_document, post_entry, stock_in, tax_code, \
    PostingError
from . import guarded, opt_int
from .. import perms
from ..terminals import store as T
from ..terminals import ENTRY_MODES

bp = Blueprint("pos", __name__, url_prefix="/pos")

METHODS = {"cash": "Cash", "card": "Card / EFTPOS"}
# Other ways to pay (2.12, each one an extra on POS setup): no money comes into the drawer or the card machine
OTHER_TENDERS = {"gift": "Gift card / store credit", "points": "Loyalty points", "account": "On account",
                 "deposit": "Layby deposits", "exchange": "Returned items"}
METHOD_LABELS = {**METHODS, **OTHER_TENDERS, "split": "Split payment", "online": "Paid online", "bill": "Split bill",
                 "credit": "Store credit"}
WALK_IN = "Walk-in Customer"


def walk_in_customer(db):
    row = db.execute("SELECT id FROM contacts WHERE kind='customer' AND name=?", (WALK_IN,)).fetchone()
    if row:
        return row["id"]
    return db.execute("INSERT INTO contacts (kind, name, terms_days) VALUES ('customer', ?, 0)", (WALK_IN,)).lastrowid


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
APPROVAL_DEFAULTS = {"method": "either", "discount": True, "discount_limit": 10, "close": True, "close_limit": 200}
METHOD_NAMES = {"pin": "PIN only", "either": "Card or PIN", "both": "Card + PIN"}
REASONS = {
    "void": ["Wrong item", "Customer changed mind", "Duplicate sale", "Price error", "Training / test sale", "Other"],
    "refund": ["Faulty item", "Customer changed mind", "Wrong item", "Price error", "Other"],
    "discount": ["Damaged item", "Staff discount", "Price match", "Loyal customer", "Other"],
    "close": ["Gave wrong change", "Paid out from the till", "Counting error", "Unknown"],
    "points": ["Goodwill", "Correction", "Promotion", "Joined with points", "Other"],
}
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


def _find_approver(db, rules, pin, card):
    """Who is approving, from what they typed or scanned. Raises with a plain message if it doesn't match."""
    people = approvers(db)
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
        rules = approval_rules(db)
        if self_approves():
            who, method = g.user, "self"
        else:
            try:
                who, method = _find_approver(db, rules, d.get("pin"), d.get("card"))
            except PostingError as e:
                db.execute("INSERT INTO pos_auth_fails (user_id) VALUES (?)", (g.user["id"],))
                audit(db, "pos_pin_failed", f"manager approval for {action} asked by {g.user['username']}")
                db.commit()
                left = MAX_FAILS - _fails(db, g.user["id"])
                raise PostingError(f"{e} {left} tr{'y' if left == 1 else 'ies'} left." if left > 0 else
                                   f"{e} Too many wrong tries. Wait 5 minutes.")
        aid = db.execute("INSERT INTO pos_approvals (action, ref, amount, reason, requested_by, approved_by, method,"
                         " till_id) VALUES (?,?,?,?,?,?,?,?)",
                         (action, str(d.get("ref") or ""), int(d.get("amount") or 0), reason, g.user["id"], who["id"],
                          method, opt_int(d.get("till_id")))).lastrowid
        audit(db, "pos_approval", f"{action} {d.get('ref') or ''} by {who['full_name'] or who['username']} ({method}): {reason}")
        db.commit()
    except (PostingError, ValueError, TypeError) as e:
        db.rollback()
        return jsonify(ok=False, error=str(e)), 400
    return jsonify(ok=True, approval_id=aid, approver=who["full_name"] or who["username"], method=method)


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
        return redirect(url_for("pos.approvals"))
    from ..listing import ListSpec, Col, Choice, from_request
    lst = from_request(ListSpec("pos:approvals", [
        Col("created_at", "When", "date"), Col("action", "What"), Col("amount", "Amount", "num"),
        Col("asker", "Asked by"), Col("approver", "Approved by"), Col("method", "How"), Col("reason", "Reason")],
        sort="created_at", dir="desc", date_col="created_at", per_page=60, search=("reason", "asker", "approver"),
        search_hint="Reason or person", noun="approvals", choices=[
            Choice("action", "What", [("void", "Void sale"), ("refund", "Refund"), ("discount", "Discount"),
                                      ("close", "Close till"), ("points", "Loyalty points")])]))
    log = lst.fetch(db, "SELECT a.*, COALESCE(r.full_name, r.username) asker, COALESCE(m.full_name, m.username) approver"
                        " FROM pos_approvals a LEFT JOIN users r ON r.id=a.requested_by LEFT JOIN users m ON"
                        " m.id=a.approved_by")
    return render_template("pos/approvals.html", rules=approval_rules(db), methods=METHOD_NAMES,
                           people=approvers(db), log=log, can_change=can_change, lst=lst)


def _save_approvals(db, f):
    if f.get("what") == "rules":
        rules = approval_rules(db)
        rules.update(method=f.get("method") if f.get("method") in METHOD_NAMES else "either",
                     discount=bool(f.get("discount")), close=bool(f.get("close")),
                     discount_limit=min(max(int(float(f.get("discount_limit") or 10)), 0), 100),
                     close_limit=max(to_cents(f.get("close_limit") or "2"), 0))
        db.execute("UPDATE company SET pos_approval_rules=? WHERE id=1", (json.dumps(rules),))
        audit(db, "pos_approval_rules", json.dumps(rules))
        return "Manager approval settings saved."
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


def _tender_sums(db, where, args, others=False):
    """Cash and card taken by live (not voided) sales, from each sale's tenders (split payments count in both).
    With others: also {method: amount} for the other ways to pay (gift cards, points, on account...)."""
    rows = db.execute("SELECT t.method, COALESCE(SUM(t.amount),0) a FROM pos_tenders t JOIN pos_sales p ON"
                      f" p.id=t.sale_id WHERE p.voided=0 AND {where} GROUP BY t.method", args).fetchall()
    sums = {r["method"]: r["a"] for r in rows}
    if others:
        return sums.get("cash", 0), sums.get("card", 0), {m: a for m, a in sums.items() if m in OTHER_TENDERS and a}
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
    cash, card, other = _tender_sums(db, "p.shift_id=?", (sh["id"],), others=True)
    ref_cash = sum(r["amount"] - (r["exchange_amount"] or 0) for r in refunds if r["method"] == "cash")
    ref_card = sum(r["amount"] - (r["exchange_amount"] or 0) for r in refunds if r["method"] == "card")
    disc = db.execute("SELECT COALESCE(SUM(ROUND(l.qty*l.unit_price*l.discount_pct/100.0)),0) FROM pos_sales p"
                      " JOIN document_lines l ON l.document_id=p.document_id WHERE p.shift_id=? AND p.voided=0",
                      (sh["id"],)).fetchone()[0]
    term = terminal_totals(db, "p.shift_id=?", (sh["id"],), "r.shift_id=?", (sh["id"],))
    extras = term["tips"] + term["cashout"] + term["surcharge"]
    from .. import laybys as LB
    layby = LB.shift_money(db, sh["id"])           # deposits and payments taken, refunds paid back
    moves = LB.till_moves(db, sh["id"])            # account customers paying their account; cash paid in and out
    acct_paid = sum(r["amount"] for r in moves["rows"] if r["kind"] == "account_payment")
    return dict(by_cashier=cashier_totals(db, shift=sh), other=[[METHOD_LABELS[m], a] for m, a in sorted(other.items())],
                ref_other=[[METHOD_LABELS.get(m, m), a] for m, a in sorted(_sum_by(
                    [(r["method"], r["amount"] - (r["exchange_amount"] or 0)) for r in refunds
                     if r["method"] not in METHODS and r["method"] != "exchange"]
                    + [("exchange", r["exchange_amount"]) for r in refunds if r["exchange_amount"]]).items())],
                count=len(live), total=cash + card + sum(other.values()), cash=cash, card=card, gst=sum(r["tax_total"] for r in live)
                - sum(r["tax"] for r in refunds), voids=len(voids), void_total=sum(r["total"] for r in voids),
                refunds=len(refunds), refund_cash=ref_cash, refund_card=ref_card, discounts=int(disc),
                float=sh["float_amount"], layby=layby, account_paid=acct_paid, moves_cash=moves["cash"],
                expected=sh["float_amount"] + cash - ref_cash - term["cashout"] + layby["cash"] + moves["cash"],
                card_net=card - ref_card + layby["card"] + moves["card"], terminal=term, card_extras=extras,
                card_machine=card - ref_card + extras + layby["card"] + moves["card"])


def _sum_by(pairs):
    out = {}
    for k, v in pairs:
        out[k] = out.get(k, 0) + v
    return out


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
    db.execute("INSERT INTO pos_shifts (till_id, opened_by, float_amount) VALUES (?,?,?)", (till, g.user["id"], amt))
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
        flash("Till closed. The Z-report is ready to print.", "ok")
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
    today = date.today().isoformat()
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
               " WHERE id=?", (g.user["id"], _now(), json.dumps(counts), counted, fig["expected"], variance,
                               to_cents(settle) if settle else None, reason or None, approval_id,
                               deposit if bank else 0, bank, json.dumps(fig), sh["id"]))
    audit(db, "pos_till_close", f"{till}: counted {counted / 100:.2f}, expected {fig['expected'] / 100:.2f}")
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
    cats = sorted({r["category"] for r in rows if r["category"]})
    tiles = tile_labels([r for r in rows if not r["parent_id"]])
    color = {c: PALETTE[i % len(PALETTE)] for i, c in enumerate(cats)}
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
                 fav=bool(r["pos_favourite"]), photo=bool(r["has_photo"] or (par and par["has_photo"])),
                 stock=r["qty_on_hand"] if r["is_inventoried"] else None, parent=r["parent_id"],
                 pcat=r["category"] or (par["category"] if par else None))   # for promotions on a category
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
    return out, cats


@bp.route("/")
def register():
    db = get_db()
    items, cats = _items(db)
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
    return render_template("pos/front.html", items_json=json.dumps(items), cats=cats, customers=customers, low_count=low,
                           till_locs=till_locs, drawers=drawers, multi_loc=several(db),
                           locations={l["id"]: l["name"] for l in stores(db)},
                           walk_in=WALK_IN, methods=METHODS, mode=mode, features=sorted(features),
                           tills=tills, shifts=shifts, floats=floats, card_payments=card_ctx(db),
                           scanner=PP.scanner_settings(db), can_add_products=perms.can("stock", perms.EDIT),
                           promos=pos_promos.active_promotions(db), floor=floor(db) if mode == "restaurant" else [],
                           can_setup=perms.can("setup", perms.FULL), extras=till_extras(db, mode),
                           **approval_ctx(db))


def till_extras(db, mode):
    """What the till needs to know about the 2.12 extras that are switched on."""
    from .. import retail
    sw = retail.switches(db)
    allowed = {e[0] for e in retail.extras_for(mode)}
    on = sorted(k for k, v in sw.items() if v and k in allowed)
    out = dict(on=on, urls=dict(gift_lookup=url_for("retail.gift_lookup")))
    if "gift_cards" in on:
        from .. import store_credit as SC
        from ..countries import tax_code_id
        c = SC.conf(db)
        rate = 0
        if c["tax"] == "sale":
            tc = db.execute("SELECT rate FROM tax_codes WHERE id=?", (tax_code_id(db, "standard"),)).fetchone()
            gst_on = db.execute("SELECT gst_registered FROM company WHERE id=1").fetchone()[0]
            rate = (tc["rate"] or 0) if tc and gst_on else 0
        out["gift"] = dict(rate=rate, print_code=c["print_code"])
    if "loyalty" in on:
        from .. import loyalty as LY
        out["loyalty"] = dict(conf=LY.conf(db), customers=LY.till_customers(db))
        out["urls"]["quick_customer"] = url_for("retail.quick_customer")
    if "modifiers" in on:
        from .. import modifiers as MOD
        out["options"] = dict(groups={g["id"]: g for g in MOD.groups(db)}, items=MOD.item_groups(db))
    from .. import laybys as LB
    if "layby" in on:
        out["layby"] = LB.conf(db)
        out["urls"].update(layby=url_for("pos.layby_new"), laybys=url_for("retail.laybys"))
    if "exchanges" in on:
        out["urls"].update(exchange_find=url_for("pos.exchange_find"), sale_lines=url_for("pos.sale_lines", sid=0))
    if "account_sales" in on:
        out["accounts"] = {r["id"]: LB.account_info(db, r["id"]) for r in db.execute(
            "SELECT id FROM contacts WHERE kind='customer' AND active=1 AND account_customer=1")}
    return out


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
        mode = f.get("mode") if f.get("mode") in MODES else "retail"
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
        if f.get("extras_shown"):
            from .. import retail
            retail.save_switches(db, {k for k in f.getlist("extra") if k in retail.EXTRA_KEYS})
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
    from .. import pos_pins, retail
    return render_template("pos/setup.html", modes=MODES, mode=mode, on=on, on_by=on_by, tills=_tills(db),
                           extras=retail.EXTRAS, extra_on=retail.switches(db), extra_links=dict(
                               (k, (ep, label)) for k, ep, label in retail.setup_links(db)),
                           table_count=db.execute("SELECT COUNT(*) FROM pos_tables WHERE active=1").fetchone()[0],
                           promo_count=db.execute("SELECT COUNT(*) FROM pos_promotions WHERE active=1").fetchone()[0],
                           can_change=perms.can("setup", perms.FULL), stock_locations=stores(db),
                           pins=pos_pins.settings(db), lock_choices=pos_pins.LOCK_CHOICES,
                           pin_people=len(pos_pins.cashiers(db)), pins_live=pos_pins.active(db))


@bp.route("/mode", methods=["POST"])
def set_mode():
    db = get_db()
    mode = request.form.get("mode")
    if mode in MODES and perms.can("setup", perms.FULL):
        db.execute("UPDATE company SET pos_mode=? WHERE id=1", (mode,))
        db.commit()
    return redirect(url_for("pos.register"))


# ------------------------------------------------------------ held orders (parked sales, tables, takeaway)
def _clean_lines(raw):
    out = []
    for l in raw or []:
        out.append(dict(item_id=int(l["item_id"]), qty=float(l.get("qty") or 1),
                        discount_pct=min(max(float(l.get("discount_pct") or 0), 0), 100),
                        note=str(l.get("note") or "")[:120], uid=str(l.get("uid") or "")[:24] or None))
        if l.get("mods"):
            out[-1]["mods"] = sorted({int(x) for x in l["mods"]})
        if out[-1]["qty"] <= 0:
            raise ValueError("Quantities must be more than 0.")
    return out


def _order_json(db, o):
    from .pos_kitchen import lines_of, label
    lines = lines_of(o)
    names = {r["id"]: r for r in db.execute("SELECT i.id, i.name, i.sell_price, i.parent_id, i.category, t.rate"
                                            " FROM items i LEFT JOIN tax_codes t ON t.id=i.sale_tax_code_id")}
    opt = {r["id"]: r for r in db.execute("SELECT id, name, price FROM option_choices")} \
        if any(l.get("mods") for l in lines) else {}
    for l in lines:
        it = names.get(l["item_id"])
        l["name"] = it["name"] if it else "?"
        l["price"] = _price_inc(it, it["rate"]) if it else 0
        if l.get("mods"):    # priced options: part of the line's own price, named under the item
            picked = [opt[m] for m in l["mods"] if m in opt]
            l["price"] += sum(c["price"] or 0 for c in picked)
            l["opts"] = ", ".join(c["name"] for c in picked)
    from .. import pos_promos
    cart = []
    for l in lines:   # the table's total with the promotions running now (a variant uses its product's category)
        it = names.get(l["item_id"])
        par = names.get(it["parent_id"]) if it and it["parent_id"] else None
        cart.append(dict(item_id=l["item_id"], parent_id=it["parent_id"] if it else None,
                         category=(it["category"] or (par["category"] if par else None)) if it else None,
                         qty=l["qty"], price=l["price"], manual_pct=l["discount_pct"]))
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
        if m in OTHER_TENDERS and m not in ("deposit", "exchange"):   # (those two are only added by the server)
            amt = int(t.get("amount") or 0)
            if amt <= 0:
                raise PostingError(f"A {OTHER_TENDERS[m].lower()} payment must be more than {request_money(0)}.")
            cards.append(dict(method=m, amount=amt, txn_id=None, tendered=amt, change=0,
                              code=str(t.get("code") or "")[:40], points=t.get("points")))
        elif m == "card":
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
        raise PostingError("The card payments are more than the sale total." if all(c["method"] == "card" for c in cards)
                           else "Those payments are more than the sale total.")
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


def _sale_reply(db, sid, low=None, repeat=False, drawer=None, exchange=None):
    s = _sale(db, sid)
    tenders = db.execute("SELECT * FROM pos_tenders WHERE sale_id=? ORDER BY id", (sid,)).fetchall()
    txns = [T.get(db, t["terminal_txn_id"]) for t in tenders if t["terminal_txn_id"]]
    cashout = sum(x["cashout"] or 0 for x in txns)
    cash_in = any(t["method"] == "cash" for t in tenders)
    others = [dict(label=METHOD_LABELS[t["method"]], amount=t["amount"]) for t in tenders if t["method"] in OTHER_TENDERS]
    return jsonify(ok=True, sale_id=sid, total=s["total"], change=s["change_given"], low_stock=low or [],
                   repeat=repeat, cashout=cashout, method=s["method"],
                   drawer=bool(cash_in or cashout or (exchange and exchange["back"] and exchange["method"] == "cash")),
                   exchange=_exchange_json(db, exchange), others=others, paid_by="Paid by " + METHOD_LABELS.get(s["method"], "").lower()
                   if s["method"] in OTHER_TENDERS else "Paid" if others else None,
                   notes=[dict(text=t, amount=a) for t, a in receipt_notes(db, s)],
                   customer=dict(db.execute("SELECT c.id, c.loyalty_points points FROM contacts c JOIN documents d"
                                            " ON d.contact_id=c.id WHERE d.id=?", (s["document_id"],)).fetchone()),
                   drawer_opened=bool(drawer and drawer["opened"]), drawer_error=drawer["error"] if drawer else None,
                   cards=[dict(scheme=x["card_scheme"], last4=x["card_last4"], auth=x["auth_code"],
                               amount=x["amount"], total=x["approved_amount"], tip=x["tip"]) for x in txns],
                   receipt_url=url_for("pos.receipt", sid=sid), view_url=url_for("pos.receipt_view", sid=sid, new=1))


def _has_options(db, item):
    return db.execute("SELECT 1 FROM item_option_groups WHERE item_id IN (?,?) LIMIT 1",
                      (item["id"], item["parent_id"] or -1)).fetchone() is not None


def build_sale_lines(db, raw):
    """The lines of a till sale (or a table's bill) from what the till sent, at today's prices."""
    lines = []
    for l in raw or []:
        if isinstance(l, dict) and l.get("gift"):   # selling or topping up a gift card (no item: money owed)
            from .. import retail, store_credit as SC
            if not retail.on(db, "gift_cards"):
                raise PostingError("Gift cards are turned off in POS setup.")
            try:
                lines.append(SC.sale_line(db, l["gift"]))
            except SC.CardError as e:
                raise PostingError(str(e))
            continue
        item = db.execute("SELECT i.*, t.rate FROM items i LEFT JOIN tax_codes t ON t.id=i.sale_tax_code_id"
                          " WHERE i.id=? AND i.active=1 AND i.is_sold=1", (int(l["item_id"]),)).fetchone()
        qty = float(l.get("qty") or 0)
        if not item or qty <= 0:
            raise PostingError("The sale has an invalid item or quantity.")
        disc = min(max(float(l.get("discount_pct") or 0), 0), 100)
        note = str(l.get("note") or "").strip()[:120]
        mods = []
        if l.get("mods") or _has_options(db, item):
            from .. import retail, modifiers as MOD
            if retail.on(db, "modifiers"):
                try:
                    mods = MOD.resolve(db, item, l.get("mods"))
                except MOD.OptionError as e:
                    raise PostingError(str(e))
        extra = "; ".join(x for x in (", ".join(m["name"] for m in mods), note) if x)
        lines.append(dict(item_id=item["id"], qty=qty,
                          unit_price=_price_inc(item, item["rate"]) + sum(m["price"] for m in mods),
                          discount_pct=disc, tax_code_id=item["sale_tax_code_id"],
                          description=f"{item['name']} ({extra})" if extra else item["name"]))
        if mods:
            lines[-1]["options"] = mods
    if not lines:
        raise PostingError("Add at least one item.")
    return lines


def after_sale_lines(db, doc_id, lines, customer_id=None):
    """What a sale's lines do besides the invoice: gift cards are made or topped up."""
    if any(l.get("gift") for l in lines):
        from .. import store_credit as SC
        try:
            SC.after_sale(db, doc_id, lines, customer_id)
        except SC.CardError as e:
            raise PostingError(str(e))
    if any(l.get("options") for l in lines):
        from .. import modifiers as MOD
        MOD.after_sale(db, doc_id, lines)     # what was chosen, and the stock of choices tied to a stock item


def earn_points(db, doc_id, cid, total, lines, tenders):
    """Loyalty: the customer on the sale earns points on what they paid for goods (not on gift cards bought, and
    not on the part paid with points)."""
    from .. import retail
    if not retail.on(db, "loyalty") or cid == walk_in_customer(db):
        return 0
    from .. import loyalty as LY
    spent = total - sum(l["unit_price"] for l in lines if l.get("gift")) \
        - sum(t["amount"] for t in tenders if t["method"] == "points")
    return LY.earn(db, cid, doc_id, spent)


def promo_time(at):
    """When the till worked out the sale's promotions (it sends the minute payment started), so a happy hour that
    ends while the customer is paying still counts. Only a time within the last 15 minutes is believed."""
    try:
        t = datetime.strptime(str(at), "%Y-%m-%d %H:%M")
    except (ValueError, TypeError):
        return None
    return t if timedelta(minutes=-2) <= datetime.now() - t <= timedelta(minutes=15) else None


def discount_approval(db, lines, data):
    """A discount above the limit needs a manager (owners and managers approve their own)."""
    rules = approval_rules(db)
    top = max(l["discount_pct"] for l in lines)
    if rules["discount"] and top > rules["discount_limit"]:
        if self_approves():
            return self_approval(db, "discount", "sale", round(top), "Discount at the till")
        return use_approval(db, data.get("approval_id"), "discount", min_amount=round(top))["id"]
    return None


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


def _other_tender(db, t, doc_id, cid, today):
    """A way of paying that isn't cash or a card payment: each posts in its own way (the shared retail layer)."""
    from .. import retail
    if t["method"] == "gift":
        from .. import store_credit as SC
        if not retail.on(db, "gift_cards"):
            raise PostingError("Gift cards are turned off in POS setup.")
        try:
            t["payment_id"], card = SC.redeem(db, t.get("code"), t["amount"], doc_id, cid, today, reference="POS")
        except SC.CardError as e:
            raise PostingError(str(e))
        t["ref"] = str(card["id"])
    elif t["method"] == "points":
        from .. import loyalty as LY
        if not retail.on(db, "loyalty"):
            raise PostingError("Loyalty points are turned off in POS setup.")
        if cid == walk_in_customer(db):
            raise PostingError("Choose the customer first: points are kept on their customer card.")
        try:
            t["payment_id"], used = LY.redeem(db, cid, t["amount"], doc_id, today, reference="POS")
        except LY.LoyaltyError as e:
            raise PostingError(str(e))
        t["ref"] = str(used)
    elif t["method"] == "account":
        from .. import laybys as LB
        if not retail.on(db, "account_sales"):
            raise PostingError("Charging to account is turned off in POS setup.")
        try:
            t["ref"] = LB.charge(db, cid, t["amount"], doc_id)     # nothing is paid: the invoice stays open
        except LB.LaybyError as e:
            raise PostingError(str(e))
    elif t["method"] == "exchange":     # the returned items' value pays for the new ones (Exchange Clearing clears)
        acct = exchange_account(db)
        t["payment_id"] = record_payment(db, "in", cid, acct, today, [(doc_id, t["amount"])], reference="POS",
                                         memo="Exchange: returned items",
                                         debits=[dict(account_id=acct, debit=t["amount"], memo="Returned items")])
    elif t["method"] == "deposit":
        from .. import laybys as LB
        acct = LB.deposits_account(db)       # the layby's deposits pay the invoice (the liability comes down)
        t["payment_id"] = record_payment(db, "in", cid, acct, today, [(doc_id, t["amount"])], reference="POS",
                                         memo="Layby deposits used",
                                         debits=[dict(account_id=acct, debit=t["amount"], memo="Layby deposits")])


def record_tenders(db, sid, doc_id, cid, tenders, today, number, checkout, part_id=None):
    """Record each way the customer paid against the sale's invoice, with the card machine's extras."""
    for t in tenders:
        if t["method"] in OTHER_TENDERS:
            _other_tender(db, t, doc_id, cid, today)
        elif t["amount"]:
            t["payment_id"] = record_payment(db, "in", cid, linked(db, "pos_" + t["method"]), today,
                                             [(doc_id, t["amount"])], reference="POS",
                                             memo=f"POS {METHODS[t['method']]}")
        db.execute("INSERT INTO pos_tenders (sale_id, method, amount, tendered, change_given, payment_id,"
                   " terminal_txn_id, part_id, ref) VALUES (?,?,?,?,?,?,?,?,?)",
                   (sid, t["method"], t["amount"], t["tendered"], t["change"], t.get("payment_id"), t["txn_id"],
                    part_id, t.get("ref")))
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
        till = valid_till(db, data.get("till_id"))
        # an exchange: some lines are items coming back from an earlier sale ({ret: {sale_id, line_id, qty}})
        raw = [l for l in (data.get("lines") or []) if isinstance(l, dict)]
        rets = [l["ret"] for l in raw if l.get("ret")]
        raw = [l for l in raw if not l.get("ret")]
        ex, ret_sale, ret_data = None, None, None
        if rets:
            from .. import retail
            if not retail.on(db, "exchanges"):
                raise PostingError("Exchanges are turned off in POS setup.")
            if len({int(r["sale_id"]) for r in rets}) != 1:
                raise PostingError("Return items from one receipt at a time.")
            ret_sale = int(rets[0]["sale_id"])
            ret_data = dict(lines={str(int(r["line_id"])): float(r.get("qty") or 0) for r in rets},
                            method=data.get("refund_method") or "cash", till_id=till,
                            approval_id=data.get("return_approval_id"), reason=data.get("return_reason"))
            if not raw:      # nothing new is being bought: it is a plain refund
                out = refund_core(db, ret_sale, ret_data)
                db.commit()
                return _refund_reply(db, out, refund_only=True)
        lines = build_sale_lines(db, raw)
        from ..locations import till_location
        loc = till_location(db, till)  # the stock comes off the till's location
        from ..ledger import check_stock, StockShort
        try:
            from .. import modifiers as MOD
            check_stock(db, lines + MOD.stock_wanted(lines), bool(data.get("sell_anyway")), location_id=loc)  # S25
        except StockShort as e:
            return jsonify(ok=False, error=str(e), confirm_stock=e.confirm,
                           confirm_key="sell_anyway" if e.confirm else None), 409
        big = max(l["qty"] for l in lines)
        if big > BIG_QTY and not data.get("confirm_big"):
            return jsonify(ok=False, error=f"{big:g} of one item is a lot. Is that right?", confirm_key="confirm_big"), 409
        disc_approval = discount_approval(db, lines, data)
        from .. import pos_promos
        promo_used = pos_promos.apply(db, lines, data.get("promo_codes") or (), promo_time(data.get("promo_at")))
        cid = opt_int(data.get("customer_id")) or walk_in_customer(db)
        today = date.today().isoformat()
        doc_id = save_document(db, "sale", dict(contact_id=cid, date=today, due_date=today, tax_inclusive=True,
                                                reference=sale_reference(data), notes=(data.get("note") or "")[:200],
                                                location_id=loc),
                               lines, "open")
        pos_promos.remember(db, doc_id, promo_used)
        after_sale_lines(db, doc_id, lines, opt_int(data.get("customer_id")))
        total = db.execute("SELECT total FROM documents WHERE id=?", (doc_id,)).fetchone()["total"]
        if rets:             # what comes back goes towards this sale; anything over is paid back
            ex = refund_core(db, ret_sale, ret_data, exchange_cap=total)
        to_pay = total - (ex["swap"] if ex else 0)
        expect = data.get("expect_total")
        if expect is not None and int(expect) != total - (ex["total"] if ex else 0):
            # a promotion started or ended (or a price changed) since the till worked out its total
            db.rollback()
            return jsonify(ok=False, reprice=True, total=total,
                           error=f"A price or promotion has just changed: the total is now {request_money(total)}."
                                 " Check it with the customer, then take payment again."), 409
        tenders = [] if to_pay == 0 else _tenders_from(data, to_pay, T.provider_for(db, till))
        if ex and ex["swap"]:
            tenders.insert(0, dict(method="exchange", amount=ex["swap"], tendered=ex["swap"], change=0, txn_id=None))
        cash_t = next((t for t in tenders if t["method"] == "cash"), None)
        if cash_t and cash_t["change"] and any(l.get("gift") for l in lines) and \
                any(t["method"] == "gift" for t in tenders):
            raise PostingError("A gift card can't be bought with another gift card and change given.")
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
        number = db.execute("SELECT number FROM documents WHERE id=?", (doc_id,)).fetchone()[0]
        first_pid = record_tenders(db, sid, doc_id, cid, tenders, today, number, checkout)
        db.execute("UPDATE pos_sales SET payment_id=? WHERE id=?", (first_pid, sid))
        earn_points(db, doc_id, cid, total, lines, tenders)
        if disc_approval:
            db.execute("UPDATE pos_approvals SET ref=? WHERE id=?", (f"sale {sid}", disc_approval))
        if ex:
            db.execute("UPDATE pos_refunds SET exchange_sale_id=? WHERE id=?", (sid, ex["rid"]))
        oid = opt_int(data.get("order_id"))
        if oid:
            db.execute("UPDATE pos_orders SET status='paid', sale_id=?, updated_at=datetime('now','localtime')"
                       " WHERE id=? AND status='open'", (sid, oid))
        audit(db, "pos_sale", f"#{sid} {method}")
        db.commit()
    except sqlite3.IntegrityError:  # another request finished this same sale a moment ago
        db.rollback()
        done = db.execute("SELECT id FROM pos_sales WHERE checkout_ref=?", (checkout,)).fetchone() if checkout else None
        if done:
            return _sale_reply(db, done["id"], repeat=True)
        return jsonify(ok=False, error="Could not complete the sale."), 400
    except (PostingError, ValueError, KeyError, TypeError) as e:
        db.rollback()
        return jsonify(ok=False, error=str(e) or "Could not complete the sale."), 400
    drawer = None
    if cash_t or any(t["txn_id"] and (T.get(db, t["txn_id"])["cashout"] or 0) for t in tenders) \
            or (ex and ex["back"] and ex["method"] == "cash"):
        from .pos_drawer import open_drawer
        drawer = open_drawer(db, till, "sale", sid)  # once: a repeat of this sale returned above
    from .reorder import low_after_sale
    low = low_after_sale(db, [l["item_id"] for l in lines if l.get("item_id")], loc) if _sees_low_stock() else []
    return _sale_reply(db, sid, low, drawer=drawer, exchange=ex)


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
                           entry_modes=ENTRY_MODES, part=part, parts=parts, pr=pr, notes=receipt_notes(db, s), **ctx)


def receipt_notes(db, s):
    """Extra lines under a receipt's payments: [(text, cents or None)] (gift card codes and balances...)."""
    from .. import store_credit as SC, loyalty as LY
    return exchange_notes(db, s) + SC.receipt_notes(db, s["document_id"]) + LY.receipt_notes(db, s["document_id"])


def exchange_notes(db, s):
    """What was returned on an exchange, for the new sale's receipt."""
    out = []
    for r in db.execute("SELECT r.*, d.number FROM pos_refunds r JOIN pos_sales p ON p.id=r.sale_id JOIN documents d"
                        " ON d.id=p.document_id WHERE r.exchange_sale_id=? ORDER BY r.id", (s["id"],)).fetchall():
        lines = {l["id"]: l for l in db.execute("SELECT l.* FROM document_lines l JOIN pos_sales p ON"
                                                " p.document_id=l.document_id WHERE p.id=?", (r["sale_id"],))}
        for lid, qty in json.loads(r["lines"]).items():
            l = lines.get(int(lid))
            if l:
                out.append((f"Returned ({r['number']}): {qty:g} x {l['description']}", None))
        out.append(("Returned items", r["amount"]))
        if r["amount"] > (r["exchange_amount"] or 0):
            out.append((f"Paid back ({METHOD_LABELS.get(r['method'], r['method']).lower()})",
                        r["amount"] - (r["exchange_amount"] or 0)))
    return out


def _receipt_till(db, s):
    """The till a receipt prints on: the one this screen is using (?till=), else the one the sale was made on."""
    t = db.execute("SELECT * FROM pos_tills WHERE id=? AND active=1",
                   (opt_int(request.values.get("till")) or s["till_id"] or 0,)).fetchone()
    return t or (_tills(db) or [None])[0]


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
    refunds = db.execute("SELECT r.*, d.number FROM pos_refunds r JOIN pos_sales p ON p.id=r.sale_id"
                         " JOIN documents d ON d.id=p.document_id WHERE substr(r.created_at,1,10)=?"
                         " ORDER BY r.id DESC", (day,)).fetchall()
    refunded = {}
    for r in db.execute("SELECT sale_id, SUM(amount) a FROM pos_refunds GROUP BY sale_id"):
        refunded[r["sale_id"]] = r["a"]
    cash, card = _tender_sums(db, "p.document_id IN (SELECT id FROM documents WHERE date=?)", (day,))
    by_method = {m: {"cash": cash, "card": card}[m] - sum(r["amount"] - (r["exchange_amount"] or 0) for r in refunds
                                                          if r["method"] == m) for m in METHODS}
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
    day = request.args.get("date") or date.today().isoformat()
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
    db = get_db()
    from ..listing import ListSpec, Col, Choice, from_request
    tills = _tills(db)
    choices = [Choice("method", "Paid by", list(METHOD_LABELS.items())),
               Choice("st", "Status", [("sold", "Sold"), ("refunded", "Part or all refunded"), ("voided", "Voided")],
                      where={"sold": (" AND voided=0 AND refunded=0", []), "refunded": (" AND refunded>0", []),
                             "voided": (" AND voided=1", [])})]
    if len(tills) > 1:
        choices.append(Choice("till", "Till", [(str(t["id"]), t["name"]) for t in tills], col="till_id"))
    lst = from_request(ListSpec("pos:sales", [
        Col("created_at", "When", "date"), Col("number", "Receipt", "code"), Col("cname", "Customer"),
        Col("till_name", "Till"), Col("method", "Paid by"), Col("total", "Total", "num"),
        Col("refunded", "Refunded", "num")],
        sort="created_at", dir="desc", date_col="date", search=("number", "cname"), search_hint="Receipt or customer",
        choices=choices, noun="sales"))
    rows = lst.fetch(db, "SELECT p.id, p.document_id, p.method, p.voided, p.created_at, p.till_id, d.number, d.date,"
                         " d.total, d.tax_total, c.name cname, t.name till_name,"
                         " COALESCE((SELECT SUM(amount) FROM pos_refunds f WHERE f.sale_id=p.id), 0) refunded"
                         " FROM pos_sales p JOIN documents d ON d.id=p.document_id JOIN contacts c ON c.id=d.contact_id"
                         " LEFT JOIN pos_tills t ON t.id=p.till_id",
                     sums=("CASE WHEN voided=0 THEN total - refunded ELSE 0 END",))
    return render_template("pos/sales_all.html", rows=rows, lst=lst, labels=METHOD_LABELS, tills=tills,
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
    if db.execute("SELECT 1 FROM pos_refunds WHERE exchange_sale_id=?", (sid,)).fetchone():
        raise PostingError("This sale was part of an exchange, so it can't be voided. Refund its items instead.")
    reason = (request.form.get("reason") or "").strip()[:120]
    if self_approves():
        self_approval(db, "void", sid, s["total"], reason or "Voided by manager")
    else:
        reason = use_approval(db, request.form.get("approval_id"), "void", sid)["reason"]
    if db.execute("SELECT 1 FROM pos_terminal_txns WHERE sale_id=? AND kind='payment' AND status='approved'",
                  (sid,)).fetchone():
        raise PostingError("This sale was paid on the card machine. Use Refund, so the money goes back to the card.")
    pids = [r["payment_id"] for r in db.execute("SELECT payment_id FROM pos_tenders WHERE sale_id=? AND"
                                                " payment_id IS NOT NULL", (sid,))]
    from .. import store_credit as SC
    try:
        SC.undo_sale(db, s["document_id"])     # gift cards sold on this sale: only while they are unused
    except SC.CardError as e:
        raise PostingError(str(e))
    from .. import loyalty as LY
    LY.undo_sale(db, s["document_id"])         # the points the sale earned come back off
    for pid in pids or ([s["payment_id"]] if s["payment_id"] else []):  # a free sale (M28) has no payment
        void_payment(db, pid)                  # (a gift card payment goes back on the card; points go back)
    void_document(db, s["document_id"])
    db.execute("UPDATE pos_sales SET voided=1 WHERE id=?", (sid,))
    audit(db, "pos_void", f"#{sid}: {reason}")
    flash(f"Sale {s['number']} voided: stock returned and the takings reversed.", "ok")
    return redirect(url_for("pos.sales", date=s["date"]))


def _refundable(db, s):
    """Each line of a sale with how many can still be refunded."""
    done = {}
    for r in db.execute("SELECT lines FROM pos_refunds WHERE sale_id=?", (s["id"],)):
        for lid, q in json.loads(r["lines"]).items():
            done[int(lid)] = done.get(int(lid), 0) + q
    out = []
    for l in db.execute("SELECT * FROM document_lines WHERE document_id=? ORDER BY id", (s["document_id"],)):
        left = l["qty"] - done.get(l["id"], 0)
        out.append(dict(id=l["id"], description=l["description"], qty=l["qty"], left=left, item_id=l["item_id"],
                        each=round((l["net_amount"] + l["tax_amount"]) / l["qty"]) if l["qty"] else 0,
                        rate=round(100.0 * l["tax_amount"] / l["net_amount"], 4) if l["net_amount"] else 0))
    return out


@bp.route("/sale/<int:sid>/lines")
def sale_lines(sid):
    db = get_db()
    s = _sale(db, sid)
    card = db.execute("SELECT * FROM pos_terminal_txns WHERE sale_id=? AND kind='payment' AND status='approved'"
                      " ORDER BY id LIMIT 1", (sid,)).fetchone()
    owing = db.execute("SELECT total-amount_paid o, status FROM documents WHERE id=?", (s["document_id"],)).fetchone()
    return jsonify(number=s["number"], method=s["method"] if s["method"] in METHODS else "credit" if s["method"] == "gift"
                   else "account" if s["method"] == "account" else "card",
                   on_account=owing["o"] if owing["status"] == "open" and db.execute(
                       "SELECT 1 FROM pos_tenders WHERE sale_id=? AND method='account'", (sid,)).fetchone() else 0,
                   voided=bool(s["voided"]), lines=_refundable(db, s),
                   card=dict(txn_id=card["id"], scheme=card["card_scheme"], last4=card["card_last4"],
                             provider=card["provider"]) if card else None)


def exchange_account(db):
    """Exchange Clearing: what the returned items are worth, on its way to the new sale. It is back at zero as
    soon as the exchange is saved."""
    from .. import retail
    return retail.special_account(db, "exchange_clearing", "2-1700", "Exchange Clearing", "liability")


def refund_core(db, sid, d, exchange_cap=None):
    """Post a refund of some or all items of a sale: income, tax and stock are reversed and the money goes back
    by d["method"]. With exchange_cap (an exchange: the new sale's total), up to that much goes towards the new
    sale instead and only the rest is paid back. Returns dict(rid, total, swap, back, method, till, sale,
    credit_card), or dict(preview=True, amount, method)."""
    write_txn(db)  # Refund pressed twice at once: the second waits, then sees what is left to refund
    s = _sale(db, sid)
    if s["voided"]:
        raise PostingError("This sale was voided, so there is nothing to refund.")
    from .. import retail, store_credit as SC
    method = d.get("method") if d.get("method") in METHODS else s["method"] if s["method"] in METHODS else "card"
    if d.get("method") == "credit":
        if not retail.on(db, "gift_cards"):
            raise PostingError("Store credit is turned off in POS setup.")
        method = "credit"
    if d.get("method") == "account":       # the sale was charged to their account: take it off what they owe
        method = "account"
    want = {int(k): float(v) for k, v in (d.get("lines") or {}).items() if float(v or 0) > 0}
    if not want:
        raise PostingError("Choose what to refund.")
    lines = {l["id"]: l for l in db.execute("SELECT * FROM document_lines WHERE document_id=?",
                                            (s["document_id"],))}
    left = {l["id"]: l["left"] for l in _refundable(db, s)}
    jl, total, tax, stock, gifts = [], 0, 0, [], []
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
            stock.append((l, q))
        elif SC.line_sold(db, lid):     # a gift card: the money comes back off the card
            gifts.append((lid, net + t))
    if d.get("preview"):  # what the card machine must refund, before anything is approved or posted
        return dict(preview=True, amount=total, method=method)
    # an exchange: up to the new sale's total goes towards it (through Exchange Clearing), the rest is paid back
    swap = min(total, exchange_cap) if exchange_cap is not None else 0
    back = total - swap
    if exchange_cap is not None and not back:
        method = "exchange"
    till = opt_int(d.get("till_id"))
    txn_id = opt_int(d.get("terminal_txn_id"))
    if method == "card" and not txn_id and T.provider_for(db, till) != "none":
        raise PostingError("Card refunds on this till go back through the card machine." if exchange_cap is None else
                           "Card refunds on this till go back through the card machine: pay the difference back in "
                           "cash or as store credit, or use Refund on the Sales screen.")
    if txn_id and swap:
        raise PostingError("An exchange can't use a card machine refund.")
    if txn_id:
        x = T.get(db, txn_id)
        if not x or x["kind"] != "refund" or x["status"] != "approved" or x["refund_id"] or x["amount"] != total:
            raise PostingError("The card machine hasn't approved this refund (or it is already recorded).")
    reason = str(d.get("reason") or "").strip()[:120]
    if self_approves():
        appr = self_approval(db, "refund", sid, total, reason or ("Exchange by manager" if exchange_cap is not None
                                                                 else "Refund by manager"))
    else:
        a = use_approval(db, d.get("approval_id"), "refund", sid)
        appr, reason = a["id"], a["reason"]
    today = date.today().isoformat()
    if method == "account":
        owed = db.execute("SELECT total-amount_paid o, status FROM documents WHERE id=?", (s["document_id"],)).fetchone()
        if owed["status"] != "open" or back > owed["o"]:
            raise PostingError(f"Only {request_money(max(owed['o'], 0) if owed['status'] == 'open' else 0)} of this "
                               "sale is still owing on the account. Refund the rest another way.")
        db.execute("UPDATE documents SET amount_paid=amount_paid+?, status=CASE WHEN amount_paid+?>=total THEN"
                   " 'paid' ELSE 'open' END WHERE id=?", (back, back, s["document_id"]))
    if swap:
        jl.append(dict(account_id=exchange_account(db), credit=swap, memo=f"Exchange: returned on {s['number']}"))
    if back:
        jl.append(dict(account_id=linked(db, "receivables") if method == "account" else SC.account(db)
                       if method == "credit" else linked(db, "pos_cash" if method == "cash" else "pos_card"),
                       credit=back, memo=f"Refund {s['number']}" + (" to store credit" if method == "credit" else
                                                                    " off their account" if method == "account" else "")))
    cust_id = db.execute("SELECT contact_id FROM documents WHERE id=?", (s["document_id"],)).fetchone()[0]
    eid = post_entry(db, today, f"POS refund {s['number']}", "pos_refund", jl, reference=s["number"],
                     contact_id=cust_id)
    credit_card = None
    try:
        for lid, amt in gifts:
            SC.refund_line(db, lid, amt)
        if method == "credit" and back:
            credit_card = SC.give_credit(db, None if cust_id == walk_in_customer(db) else cust_id, back,
                                         f"Refund {s['number']}", eid)
    except SC.CardError as e:
        raise PostingError(str(e))
    from .. import loyalty as LY
    LY.on_refund(db, s["document_id"], total)     # the points this amount earned come back off
    for l, q in stock:
        item = db.execute("SELECT * FROM items WHERE id=?", (l["item_id"],)).fetchone()
        if not item["is_inventoried"]:
            continue
        mv = db.execute("SELECT unit_cost FROM stock_movements WHERE source_type='invoice' AND source_id=? AND"
                        " item_id=? ORDER BY id LIMIT 1", (s["document_id"], item["id"])).fetchone()
        cost = mv["unit_cost"] if mv else item["avg_cost"]
        stock_in(db, item["id"], q, cost, today, "pos_refund", eid, f"Refund {s['number']}",
                 location_id=db.execute("SELECT location_id FROM documents WHERE id=?",
                                        (s["document_id"],)).fetchone()[0])  # back where it was sold
        amt = round_cents(cost * q)
        if amt:
            for acct, dr, cr in ((item["asset_account_id"] or linked(db, "inventory"), amt, 0),
                                 (item["expense_account_id"] or linked(db, "cogs"), 0, amt)):
                db.execute("INSERT INTO journal_lines (entry_id, account_id, debit, credit, memo) VALUES"
                           " (?,?,?,?,?)", (eid, acct, dr, cr, f"Refund stock {item['sku']}"))
    from .. import modifiers as MOD
    for l, q in stock:      # options tied to a stock item: that stock comes back too
        if l["options"]:
            MOD.refund_stock(db, l, q, eid, today, db.execute("SELECT location_id FROM documents WHERE id=?",
                                                              (s["document_id"],)).fetchone()[0],
                             f"Refund {s['number']}")
    shift = open_shift(db, till) if till else None
    rid = db.execute("INSERT INTO pos_refunds (sale_id, entry_id, method, amount, tax, lines, reason, user_id,"
                     " approval_id, shift_id, exchange_amount) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                     (sid, eid, method, total, tax, json.dumps({str(k): v for k, v in want.items()}), reason,
                      g.user["id"], appr, shift["id"] if shift else None, swap)).lastrowid
    if txn_id:
        try:
            T.claim_for_refund(db, txn_id, rid, sid, total)
        except T.TerminalError as e:
            raise PostingError(str(e))
    audit(db, "pos_refund", f"{s['number']} {total / 100:.2f} {method}: {reason}")
    return dict(rid=rid, total=total, swap=swap, back=back, method=method, till=till, sale=s, credit_card=credit_card,
                tax=tax)


@bp.route("/sale/<int:sid>/refund", methods=["POST"])
def refund(sid):
    """Refund some or all items of a sale: income, GST and stock are reversed, money goes back out."""
    db = get_db()
    d = request.get_json(silent=True) or {}
    try:
        out = refund_core(db, sid, d)
        if out.get("preview"):
            return jsonify(ok=True, amount=out["amount"], method=out["method"])
        db.commit()
    except (PostingError, ValueError, TypeError) as e:
        db.rollback()
        return jsonify(ok=False, error=str(e)), 400
    return _refund_reply(db, out)


def _exchange_json(db, ex):
    """An exchange's return side, for the till's Sale complete screen."""
    if not ex:
        return None
    from .. import store_credit as SC
    card = ex["credit_card"]
    return dict(returned=ex["total"], towards=ex["swap"], back=ex["back"], method=ex["method"],
                store_credit=SC.as_json(db, card) | {"slip_url": url_for("retail.gift_slip", cid=card["id"])}
                if card else None)


def _refund_reply(db, out, refund_only=False):
    from .. import store_credit as SC
    drawer = None
    if out["method"] == "cash" and out["back"]:  # the money comes out of the drawer
        from .pos_drawer import open_drawer
        drawer = open_drawer(db, out["till"] or out["sale"]["till_id"], "refund", out["rid"])
    card = out["credit_card"]
    return jsonify(ok=True, refund_id=out["rid"], amount=out["total"], paid_back=out["back"], method=out["method"],
                   refund_only=refund_only, number=out["sale"]["number"],
                   drawer_opened=bool(drawer and drawer["opened"]), drawer_error=drawer["error"] if drawer else None,
                   store_credit=SC.as_json(db, card) | {"slip_url": url_for("retail.gift_slip", cid=card["id"])}
                   if card else None)


@bp.route("/price", methods=["POST"])
def price_cart():
    """What the sale on the till comes to with the promotions running now. The till works out simple promotions
    itself; with a Buy X get Y or a bundle running it asks here, so those rules live in one place."""
    from .. import pos_promos
    db = get_db()
    d = request.get_json(silent=True) or {}
    try:
        lines = build_sale_lines(db, [l for l in (d.get("lines") or []) if isinstance(l, dict)
                                      and not l.get("gift") and not l.get("ret")])
    except (PostingError, ValueError, KeyError, TypeError) as e:
        return jsonify(ok=False, error=str(e)), 400
    priced, whole = pos_promos.price(pos_promos.active_promotions(db), pos_promos.cart_of(db, lines),
                                     promo_time(d.get("promo_at")), d.get("promo_codes") or ())
    return jsonify(ok=True, whole=dict(name=whole["name"], saved=whole["saved"]) if whole else None,
                   lines=[dict(total=x["total"], own=x["total"] + x["sale_share"],
                               promo=dict(name=x["promo"]["name"], saved=x["promo"]["saved"]) if x["promo"] else None)
                          for x in priced])


@bp.route("/exchange/find")
def exchange_find():
    """Recent sales for the exchange pop-up: by receipt number (typed or scanned), else the latest."""
    db = get_db()
    q = "".join(ch for ch in (request.args.get("q") or "").upper() if ch.isalnum())
    rows = db.execute("SELECT p.id, p.created_at, d.number, d.total, c.name cname FROM pos_sales p JOIN documents d"
                      " ON d.id=p.document_id JOIN contacts c ON c.id=d.contact_id WHERE p.voided=0"
                      + (" AND REPLACE(UPPER(d.number),'-','') LIKE ?" if q else "")
                      + " ORDER BY p.id DESC LIMIT 12", (f"%{q}%",) if q else ()).fetchall()
    return jsonify(sales=[dict(id=r["id"], number=r["number"], at=r["created_at"][:16], total=r["total"],
                               customer="" if r["cname"] == WALK_IN else r["cname"]) for r in rows])


@bp.route("/layby", methods=["POST"])
def layby_new():
    """Put the sale on the till on layby: the items at today's prices (promotions included), with a deposit."""
    from .. import retail, laybys as LB, pos_promos
    from ..locations import till_location
    from ..ledger import check_stock, StockShort
    db = get_db()
    d = request.get_json(silent=True) or {}
    try:
        if not retail.on(db, "layby"):
            raise PostingError("Laybys are turned off in POS setup.")
        write_txn(db)
        lines = build_sale_lines(db, d.get("lines"))
        till = valid_till(db, d.get("till_id"))
        loc = till_location(db, till)
        try:
            from .. import modifiers as MOD
            check_stock(db, lines + MOD.stock_wanted(lines), bool(d.get("sell_anyway")), location_id=loc)
        except StockShort as e:
            return jsonify(ok=False, error=str(e), confirm_key="sell_anyway" if e.confirm else None), 409
        discount_approval(db, lines, d)
        pos_promos.apply(db, lines, d.get("promo_codes") or (), promo_time(d.get("promo_at")))
        shift = open_shift(db, till) if till else None
        lid = LB.create(db, opt_int(d.get("customer_id")), lines, int(d.get("deposit") or 0),
                        d.get("method") if d.get("method") in LB.PAY_METHODS else "cash", (d.get("due") or "").strip()
                        or None, g.user["id"], till, shift["id"] if shift else None, loc, d.get("note"),
                        allow_small=self_approves())
        oid = opt_int(d.get("order_id"))
        if oid:    # a held sale that became a layby is no longer held
            db.execute("UPDATE pos_orders SET status='cancelled', updated_at=datetime('now','localtime') WHERE id=?"
                       " AND status='open'", (oid,))
        db.commit()
    except (PostingError, ValueError, KeyError, TypeError) as e:
        db.rollback()
        return jsonify(ok=False, error=str(e) or "Could not save the layby."), 400
    lb = db.execute("SELECT * FROM laybys WHERE id=?", (lid,)).fetchone()
    drawer = None
    if lb["paid"] and d.get("method") != "card":
        from .pos_drawer import open_drawer
        drawer = open_drawer(db, till, "sale", f"layby {lid}")
    return jsonify(ok=True, id=lid, number=lb["number"], total=lb["total"], paid=lb["paid"], due=lb["due_date"],
                   balance=lb["total"] - lb["paid"], slip_url=url_for("retail.layby_slip", lid=lid),
                   view_url=url_for("retail.layby", lid=lid), drawer_error=drawer["error"] if drawer else None)


from . import pos_card  # noqa: E402,F401  card terminal routes (riyeser/views/pos_card.py)
from . import pos_drawer  # noqa: E402,F401  the cash drawer and ESC/POS receipts (riyeser/views/pos_drawer.py)
from . import pos_kitchen  # noqa: E402,F401  kitchen stations, dockets per send (riyeser/views/pos_kitchen.py)
from . import pos_tables  # noqa: E402,F401  move, merge and split tables (riyeser/views/pos_tables.py)
from . import pos_hardware  # noqa: E402,F401  printers, drawer, scanner: the Hardware page (pos_hardware.py)
from . import pos_cashier  # noqa: E402,F401  who's selling: Till PINs, switch cashier, auto-lock (pos_cashier.py)
from . import pos_floor  # noqa: E402,F401  tables and areas for restaurants (pos_floor.py)
from . import pos_promotions  # noqa: E402,F401  the Promotions screen (pos_promotions.py; rules in riyeser/pos_promos.py)
