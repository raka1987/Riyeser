"""Loyalty points, kept on the shared customer record (contacts.loyalty_points), so every program sees them.

  * Earning: so many points for each amount spent (POS setup decides, e.g. 1 point per 1.00). Gift cards bought and
    whatever was paid with points earn nothing. A refund takes back what the refunded amount earned.
  * Redeeming: points pay part (or all) of a sale, at the value set (e.g. 100 points = 1.00). In the books it is a
    payment of the invoice from "Loyalty Rewards" (an expense: what the programme costs), so the sale and its tax
    stay as they were.
  * Adjusting points by hand needs a manager and a reason, and is kept in the override log.

Points are whole numbers. A customer's points only change through _move(), which keeps every change.
"""
import math

from .db import audit, write_txn
from . import retail

DEFAULTS = dict(spend=100, points=1, redeem_points=100, redeem_value=100, min_redeem=100)
ADJUST_REASONS = ["Goodwill", "Correction", "Promotion", "Joined with points", "Other"]


class LoyaltyError(ValueError):
    pass


def conf(db):
    c = retail.settings(db, "loyalty", DEFAULTS)
    for k, low in (("spend", 1), ("points", 1), ("redeem_points", 1), ("redeem_value", 1), ("min_redeem", 0)):
        try:
            c[k] = max(int(c[k]), low)
        except (TypeError, ValueError):
            c[k] = DEFAULTS[k]
    return c


def account(db):
    return retail.special_account(db, "loyalty_rewards", "6-2300", "Loyalty Rewards", "expense")


def earned_for(c, cents):
    """Points for spending this much: whole steps only (9.99 at 1 point per 1.00 earns 9)."""
    return (max(int(cents), 0) // c["spend"]) * c["points"]


def value_of(c, points):
    """What these points are worth, in cents."""
    return (max(int(points), 0) * c["redeem_value"]) // c["redeem_points"]


def points_for(c, cents):
    """How many points it takes to pay this much (rounded up, so the business never gives more than the value)."""
    return math.ceil(max(int(cents), 0) * c["redeem_points"] / c["redeem_value"])


def clean_code(code):
    return "".join(ch for ch in str(code or "").upper() if ch.isalnum())[:32]


def _move(db, contact_id, kind, points, **refs):
    write_txn(db)
    row = db.execute("SELECT loyalty_points, name FROM contacts WHERE id=?", (contact_id,)).fetchone()
    if not row:
        raise LoyaltyError("That customer isn't on file.")
    new = (row["loyalty_points"] or 0) + points
    if new < 0:
        if kind in ("unearn",):       # a refund never leaves a customer owing points
            points, new = -(row["loyalty_points"] or 0), 0
        else:
            raise LoyaltyError(f"{row['name']} only has {row['loyalty_points'] or 0} points.")
    if not points:
        return new
    db.execute("UPDATE contacts SET loyalty_points=? WHERE id=?", (new, contact_id))
    from flask import g
    user = g.get("user") if g else None
    db.execute("INSERT INTO loyalty_txns (contact_id, kind, points, balance_after, document_id, payment_id, amount,"
               " approval_id, user_id, note) VALUES (?,?,?,?,?,?,?,?,?,?)",
               (contact_id, kind, points, new, refs.get("document_id"), refs.get("payment_id"), refs.get("amount"),
                refs.get("approval_id"), user["id"] if user else None, refs.get("note")))
    return new


def member(db, contact_id, walk_in_id=None):
    """The customer as the till needs them, or None for no customer / the walk-in customer."""
    if not contact_id or contact_id == walk_in_id:
        return None
    return db.execute("SELECT * FROM contacts WHERE id=? AND kind='customer'", (contact_id,)).fetchone()


# ------------------------------------------------------------ at a sale
def redeem(db, contact_id, amount, doc_id, on, reference="Loyalty points"):
    """Pay amount (cents) of an invoice with the customer's points. Returns (payment id, points used)."""
    from .ledger import record_payment, PostingError
    c = conf(db)
    who = db.execute("SELECT * FROM contacts WHERE id=?", (contact_id,)).fetchone()
    if not who:
        raise LoyaltyError("Choose the customer first: points are kept on their customer card.")
    if amount <= 0:
        raise LoyaltyError("Enter how much to pay with points.")
    need = points_for(c, amount)
    have = who["loyalty_points"] or 0
    if need > have:
        raise LoyaltyError(f"{who['name']} has {have} points: that isn't enough for this amount.")
    if have < c["min_redeem"]:
        raise LoyaltyError(f"Points can be used from {c['min_redeem']} points. {who['name']} has {have}.")
    acct = account(db)
    try:
        pid = record_payment(db, "in", contact_id, acct, on, [(doc_id, amount)], reference=reference,
                             memo=f"Paid with {need} loyalty points",
                             debits=[dict(account_id=acct, debit=amount, memo=f"{need} points; {who['name']}")])
    except PostingError as e:
        raise LoyaltyError(str(e))
    _move(db, contact_id, "redeem", -need, document_id=doc_id, payment_id=pid, amount=amount)
    audit(db, "loyalty_redeem", f"{who['name']} {need} points")
    return pid, need


def earn(db, contact_id, doc_id, cents):
    """Points for a sale of cents (already less gift cards bought and anything paid with points)."""
    pts = earned_for(conf(db), cents)
    if pts > 0:
        _move(db, contact_id, "earn", pts, document_id=doc_id, amount=cents)
    return pts


def undo_payment(db, payment_id):
    """A payment made with points was voided: the points go back."""
    for t in db.execute("SELECT * FROM loyalty_txns WHERE payment_id=? AND kind='redeem'", (payment_id,)).fetchall():
        if db.execute("SELECT 1 FROM loyalty_txns WHERE payment_id=? AND kind='unredeem'", (payment_id,)).fetchone():
            continue
        _move(db, t["contact_id"], "unredeem", -t["points"], payment_id=payment_id, document_id=t["document_id"],
              note="Payment voided")


def undo_sale(db, doc_id):
    """The sale was voided: the points it earned come back off."""
    for t in db.execute("SELECT * FROM loyalty_txns WHERE document_id=? AND kind='earn'", (doc_id,)).fetchall():
        done = db.execute("SELECT COALESCE(SUM(points),0) FROM loyalty_txns WHERE document_id=? AND kind='unearn'",
                          (doc_id,)).fetchone()[0]
        left = t["points"] + done
        if left > 0:
            _move(db, t["contact_id"], "unearn", -left, document_id=doc_id, note="Sale voided")


def on_refund(db, doc_id, cents):
    """Part of a sale was refunded: the points that amount earned come back off (never below zero)."""
    t = db.execute("SELECT * FROM loyalty_txns WHERE document_id=? AND kind='earn' ORDER BY id LIMIT 1",
                   (doc_id,)).fetchone()
    if not t:
        return 0
    done = -db.execute("SELECT COALESCE(SUM(points),0) FROM loyalty_txns WHERE document_id=? AND kind='unearn'",
                       (doc_id,)).fetchone()[0]
    back = min(earned_for(conf(db), cents), t["points"] - done)
    if back > 0:
        _move(db, t["contact_id"], "unearn", -back, document_id=doc_id, amount=cents, note="Refund")
    return back


def adjust(db, contact_id, points, reason, approval_id=None):
    if not points:
        raise LoyaltyError("Enter how many points to add or take off.")
    if not (reason or "").strip():
        raise LoyaltyError("Choose a reason.")
    new = _move(db, contact_id, "adjust", int(points), approval_id=approval_id, note=reason.strip()[:120])
    name = db.execute("SELECT name FROM contacts WHERE id=?", (contact_id,)).fetchone()["name"]
    audit(db, "loyalty_adjust", f"{name} {int(points):+d} points: {reason}")
    return new


# ------------------------------------------------------------ the till, receipts and the report
def till_customers(db):
    """What the till needs to find a customer by phone or loyalty card and show their points."""
    return [dict(id=r["id"], phone="".join(ch for ch in (r["phone"] or "") if ch.isdigit()),
                 code=clean_code(r["loyalty_code"]), points=r["loyalty_points"] or 0)
            for r in db.execute("SELECT id, phone, loyalty_code, loyalty_points FROM contacts WHERE kind='customer'"
                                " AND active=1 ORDER BY name")]


def receipt_notes(db, doc_id):
    rows = db.execute("SELECT * FROM loyalty_txns WHERE document_id=? ORDER BY id", (doc_id,)).fetchall()
    if not rows:
        return []
    out = []
    used = -sum(r["points"] for r in rows if r["kind"] in ("redeem", "unredeem"))
    earned = sum(r["points"] for r in rows if r["kind"] in ("earn", "unearn"))
    if used > 0:
        out.append((f"Points used: {used}", None))
    if earned > 0:
        out.append((f"Points earned: {earned}", None))
    bal = db.execute("SELECT loyalty_points FROM contacts WHERE id=?", (rows[0]["contact_id"],)).fetchone()
    out.append((f"Points balance: {bal[0] or 0}", None))
    return out


def report(db, start=None, end=None):
    """Members with points, what the points are worth, and what was earned and used in a period."""
    c = conf(db)
    members = db.execute("SELECT c.id, c.name, c.phone, c.loyalty_code, c.loyalty_points, (SELECT MAX(created_at)"
                         " FROM loyalty_txns t WHERE t.contact_id=c.id) last_at FROM contacts c WHERE"
                         " c.kind='customer' AND (c.loyalty_points>0 OR EXISTS (SELECT 1 FROM loyalty_txns t WHERE"
                         " t.contact_id=c.id)) ORDER BY c.loyalty_points DESC, c.name").fetchall()
    where, args = "", []
    if start:
        where += " AND substr(created_at,1,10)>=?"
        args.append(start)
    if end:
        where += " AND substr(created_at,1,10)<=?"
        args.append(end)
    sums = {r["kind"]: (r["p"], r["a"] or 0) for r in db.execute(
        "SELECT kind, SUM(points) p, SUM(amount) a FROM loyalty_txns WHERE 1=1" + where + " GROUP BY kind", args)}
    outstanding = sum(m["loyalty_points"] or 0 for m in members)
    earned = sums.get("earn", (0, 0))[0] + sums.get("unearn", (0, 0))[0]
    used = -(sums.get("redeem", (0, 0))[0] + sums.get("unredeem", (0, 0))[0])
    return dict(members=members, outstanding=outstanding, value=value_of(c, outstanding), earned=earned, used=used,
                used_value=sums.get("redeem", (0, 0))[1], adjusted=sums.get("adjust", (0, 0))[0], conf=c)
