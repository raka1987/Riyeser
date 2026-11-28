"""The shared retail screens (2.12): gift cards and store credit, and the other extras every program can use.
They sit on their own pages (not the till's), so Riyeser Invoices, Accounting and Bookings open them too."""
from datetime import date

from flask import Blueprint, render_template, request, redirect, url_for, flash, jsonify, abort, g

from ..db import get_db, to_cents, audit
from ..ledger import PostingError
from . import guarded, once, opt_int
from .. import perms, retail
from .. import store_credit as SC
from .. import loyalty as LY

bp = Blueprint("retail", __name__, url_prefix="/retail")


def _need(key):
    """A switched-off extra shows nowhere: its screens say so and point at POS setup."""
    if not retail.on(get_db(), key):
        name = next(e[1] for e in retail.EXTRAS if e[0] == key)
        return render_template("retail/off.html", name=name)
    return None


# ------------------------------------------------------------ gift cards and store credit
@bp.route("/gift-cards")
def gift_cards():
    off = _need("gift_cards")
    if off:
        return off
    db = get_db()
    q = SC.clean(request.args.get("q"))
    name = (request.args.get("q") or "").strip().lower()
    show = request.args.get("show") or "live"
    out = SC.outstanding(db)
    rows = []
    for c in out["cards"]:
        st = SC.state(c)
        if show == "live" and c["balance"] <= 0:
            continue
        if show == "expired" and st != "expired":
            continue
        if name and not ((q and q in c["code"]) or name in (c["customer"] or "").lower()):
            continue
        rows.append(dict(c, state=st, state_text=SC.STATE_WORDS[st], pretty=SC.pretty(c["code"]),
                         kind_name=SC.KINDS.get(c["kind"], "Gift card")))
    return render_template("retail/gift_cards.html", rows=rows[:500], out=out, show=show, conf=SC.conf(db),
                           q=request.args.get("q") or "", can_change=perms.can("setup", perms.FULL),
                           any_cards=bool(out["cards"]), today=date.today().isoformat())


@bp.route("/gift-cards/lookup")
def gift_lookup():
    """Balance check, for the till and for paying an invoice: {ok, card} or a plain reason."""
    db = get_db()
    if not retail.on(db, "gift_cards"):
        return jsonify(ok=False, error="Gift cards are turned off in POS setup."), 400
    card = SC.find(db, request.args.get("code"))
    if not card:
        return jsonify(ok=False, error="No gift card or store credit has that code. Check it and try again."), 404
    return jsonify(ok=True, card=SC.as_json(db, card))


@bp.route("/gift-cards/<int:cid>")
def gift_card(cid):
    off = _need("gift_cards")
    if off:
        return off
    db = get_db()
    card = db.execute("SELECT * FROM gift_cards WHERE id=?", (cid,)).fetchone() or abort(404)
    txns = db.execute("SELECT t.*, d.number, COALESCE(u.full_name, u.username) who FROM gift_card_txns t"
                      " LEFT JOIN documents d ON d.id=t.document_id LEFT JOIN users u ON u.id=t.user_id"
                      " WHERE t.card_id=? ORDER BY t.id DESC", (cid,)).fetchall()
    words = dict(issue="Sold", topup="Topped up", redeem="Used to pay", refund="Refund to store credit",
                 unredeem="Payment voided: put back", unissue="Sale voided or refunded: taken off",
                 writeoff="Written off")
    return render_template("retail/gift_card.html", card=card, c=SC.as_json(db, card), txns=txns, words=words,
                           can_change=perms.can("setup", perms.FULL))


@bp.route("/gift-cards/<int:cid>/slip")
def gift_slip(cid):
    """A small slip to hand over with a store credit or gift card: its code and what is on it."""
    db = get_db()
    card = db.execute("SELECT * FROM gift_cards WHERE id=?", (cid,)).fetchone() or abort(404)
    return render_template("retail/gift_slip.html", c=SC.as_json(db, card), card=card)


@bp.route("/gift-cards/<int:cid>/change", methods=["POST"])
@guarded
@once
def gift_change(cid):
    db = get_db()
    if not perms.can("setup", perms.FULL):
        raise PostingError("Only an owner or administrator can change a gift card.")
    card = db.execute("SELECT * FROM gift_cards WHERE id=?", (cid,)).fetchone() or abort(404)
    what = request.form.get("what")
    if what == "off":
        db.execute("UPDATE gift_cards SET active=0 WHERE id=?", (cid,))
        audit(db, "gift_card_off", SC.mask(card["code"]))
        flash("Card turned off. It can't be used until it is turned on again.", "ok")
    elif what == "on":
        db.execute("UPDATE gift_cards SET active=1 WHERE id=?", (cid,))
        audit(db, "gift_card_on", SC.mask(card["code"]))
        flash("Card turned on.", "ok")
    elif what == "expiry":
        exp = (request.form.get("expires") or "").strip() or None
        if exp:
            date.fromisoformat(exp)
        db.execute("UPDATE gift_cards SET expires=? WHERE id=?", (exp, cid))
        audit(db, "gift_card_expiry", f"{SC.mask(card['code'])} {exp or 'never'}")
        flash("Expiry date saved." if exp else "This card no longer expires.", "ok")
    elif what == "writeoff":
        amt = SC.write_off(db, cid, date.today().isoformat())
        from ..countries import request_money
        flash(f"{request_money(amt)} written off: it is no longer owed and shows as other income.", "ok")
    return redirect(url_for("retail.gift_card", cid=cid))


@bp.route("/gift-cards/settings", methods=["POST"])
@guarded
@once
def gift_settings():
    db = get_db()
    if not perms.can("setup", perms.FULL):
        raise PostingError("Only an owner or administrator can change gift card settings.")
    f = request.form
    retail.save_settings(db, "gift", dict(tax="sale" if f.get("tax") == "sale" else "redeem",
                                          expiry_months=min(max(opt_int(f.get("expiry_months")) or 0, 0), 120),
                                          print_code=bool(f.get("print_code"))))
    audit(db, "gift_card_settings", f"tax at {f.get('tax')}, expiry {f.get('expiry_months') or 0} months")
    flash("Gift card settings saved. They apply to cards sold from now on.", "ok")
    return redirect(url_for("retail.gift_cards"))


@bp.route("/gift-cards/pay", methods=["POST"])
@guarded
@once
def gift_pay():
    """Pay an invoice with a gift card or store credit (Receive payments, in every program)."""
    db = get_db()
    if not retail.on(db, "gift_cards"):
        raise PostingError("Gift cards are turned off in POS setup.")
    f = request.form
    doc = db.execute("SELECT * FROM documents WHERE id=? AND side='sale'", (opt_int(f.get("document_id")) or 0,)).fetchone()
    if not doc or doc["status"] != "open" or (doc["kind"] or "invoice") != "invoice":
        raise PostingError("Choose an open invoice to pay.")
    card = SC.find(db, f.get("code"))
    if not card:
        raise PostingError("No gift card or store credit has that code. Check it and try again.")
    due = doc["total"] - doc["amount_paid"]
    amount = to_cents(f.get("amount")) if (f.get("amount") or "").strip() else min(due, card["balance"])
    if amount > due:
        raise PostingError(f"{doc['number']} only has {due / 100:.2f} left to pay.")
    _pid, card = SC.redeem(db, card["code"], amount, doc["id"], doc["contact_id"],
                           f.get("date") or date.today().isoformat())
    from ..countries import request_money
    flash(f"{request_money(amount)} of {doc['number']} paid by {SC.KINDS[card['kind']].lower()} {SC.mask(card['code'])}."
          f" {request_money(card['balance'])} is left on it.", "ok")
    return redirect(url_for("documents.pay", side="sale", contact=doc["contact_id"]))


# ------------------------------------------------------------ customers at the till, and loyalty points
@bp.route("/customers/quick", methods=["POST"])
def quick_customer():
    """Add a customer from the till (a name, and a phone number to find them by next time)."""
    db = get_db()
    d = request.get_json(silent=True) or request.form
    name = str(d.get("name") or "").strip()[:120]
    phone = str(d.get("phone") or "").strip()[:40]
    if not perms.can("sales", perms.EDIT):
        return jsonify(ok=False, error="Your user can't add customers. Ask a manager."), 403
    if len(name) < 2:
        return jsonify(ok=False, error="Type the customer's name."), 400
    digits = "".join(ch for ch in phone if ch.isdigit())
    if digits:
        for r in db.execute("SELECT id, name, phone FROM contacts WHERE kind='customer' AND active=1 AND phone IS NOT NULL"):
            if "".join(ch for ch in r["phone"] if ch.isdigit()) == digits:
                return jsonify(ok=False, error=f"{r['name']} already has that phone number. Choose them from the list."), 400
    cid = db.execute("INSERT INTO contacts (kind, name, phone, terms_days) VALUES ('customer',?,?,0)",
                     (name, phone or None)).lastrowid
    audit(db, "customer_quick_add", name)
    db.commit()
    return jsonify(ok=True, id=cid, name=name, phone=digits, code="", points=0)


@bp.route("/loyalty")
def loyalty():
    off = _need("loyalty")
    if off:
        return off
    db = get_db()
    start, end = request.args.get("from") or date.today().replace(day=1).isoformat(), \
        request.args.get("to") or date.today().isoformat()
    rep = LY.report(db, start, end)
    q = (request.args.get("q") or "").strip()
    found = None
    if q:
        digits = "".join(ch for ch in q if ch.isdigit())
        code = LY.clean_code(q)
        found = [r for r in db.execute("SELECT id, name, phone, loyalty_code, loyalty_points FROM contacts WHERE"
                                       " kind='customer' AND active=1 ORDER BY name")
                 if q.lower() in r["name"].lower() or (len(digits) >= 3 and digits in "".join(
                     ch for ch in (r["phone"] or "") if ch.isdigit())) or (code and code == LY.clean_code(r["loyalty_code"]))][:50]
    return render_template("retail/loyalty.html", rep=rep, c=rep["conf"], start=start, end=end, q=q, found=found,
                           can_change=perms.can("setup", perms.FULL), value_of=lambda p: LY.value_of(rep["conf"], p))


@bp.route("/loyalty/settings", methods=["POST"])
@guarded
@once
def loyalty_settings():
    db = get_db()
    if not perms.can("setup", perms.FULL):
        raise PostingError("Only an owner or administrator can change the loyalty rates.")
    f = request.form
    vals = dict(spend=max(to_cents(f.get("spend") or "1"), 1), points=max(opt_int(f.get("points")) or 1, 1),
                redeem_points=max(opt_int(f.get("redeem_points")) or 100, 1),
                redeem_value=max(to_cents(f.get("redeem_value") or "1"), 1),
                min_redeem=max(opt_int(f.get("min_redeem")) or 0, 0))
    retail.save_settings(db, "loyalty", vals)
    audit(db, "loyalty_settings", str(vals))
    flash("Loyalty rates saved. They apply from the next sale; points already earned are kept.", "ok")
    return redirect(url_for("retail.loyalty"))


@bp.route("/loyalty/<int:cid>")
def loyalty_member(cid):
    off = _need("loyalty")
    if off:
        return off
    db = get_db()
    who = db.execute("SELECT * FROM contacts WHERE id=? AND kind='customer'", (cid,)).fetchone() or abort(404)
    txns = db.execute("SELECT t.*, d.number, COALESCE(u.full_name, u.username) who FROM loyalty_txns t"
                      " LEFT JOIN documents d ON d.id=t.document_id LEFT JOIN users u ON u.id=t.user_id"
                      " WHERE t.contact_id=? ORDER BY t.id DESC LIMIT 300", (cid,)).fetchall()
    words = dict(earn="Earned on a sale", redeem="Used to pay", adjust="Changed by hand",
                 unearn="Taken back (refund or void)", unredeem="Put back (payment voided)")
    c = LY.conf(db)
    from .pos import self_approves
    return render_template("retail/loyalty_member.html", who=who, txns=txns, words=words, c=c,
                           worth=LY.value_of(c, who["loyalty_points"] or 0), reasons=LY.ADJUST_REASONS,
                           is_manager=self_approves())


@bp.route("/loyalty/<int:cid>/adjust", methods=["POST"])
@guarded
@once
def loyalty_adjust(cid):
    """Add or take off points by hand: a manager's approval (their own, or their PIN) and a reason, every time."""
    db = get_db()
    if not retail.on(db, "loyalty"):
        raise PostingError("Loyalty points are turned off in POS setup.")
    db.execute("SELECT 1 FROM contacts WHERE id=? AND kind='customer'", (cid,)).fetchone() or abort(404)
    f = request.form
    try:
        pts = int((f.get("points") or "").strip())
    except ValueError:
        raise PostingError("Type the points as a whole number, for example 50 or -50.")
    if f.get("direction") == "off":
        pts = -abs(pts)
    reason = (f.get("reason") or "").strip()
    if not pts or not reason:
        raise PostingError("Enter the points and choose a reason.")
    from . import pos as P
    if P.self_approves():
        appr = P.self_approval(db, "points", f"customer {cid}", pts, reason)
    else:
        if P._fails(db, g.user["id"]) >= P.MAX_FAILS:
            raise PostingError("Too many wrong tries. Wait 5 minutes, then try again.")
        try:
            who, method = P._find_approver(db, dict(P.approval_rules(db), method="pin"), f.get("manager_pin"), None)
        except PostingError as e:
            db.execute("INSERT INTO pos_auth_fails (user_id) VALUES (?)", (g.user["id"],))
            audit(db, "pos_pin_failed", f"manager approval for points asked by {g.user['username']}")
            db.commit()
            raise PostingError(f"A manager needs to approve this. {e}")
        appr = db.execute("INSERT INTO pos_approvals (action, ref, amount, reason, requested_by, approved_by, method,"
                          " used_at) VALUES ('points',?,?,?,?,?,?,datetime('now','localtime'))",
                          (f"customer {cid}", pts, reason, g.user["id"], who["id"], method)).lastrowid
    new = LY.adjust(db, cid, pts, reason, appr)
    flash(f"{abs(pts)} points {'added' if pts > 0 else 'taken off'}. The balance is now {new}.", "ok")
    return redirect(url_for("retail.loyalty_member", cid=cid))


@bp.route("/loyalty/<int:cid>/card", methods=["POST"])
@guarded
@once
def loyalty_card(cid):
    db = get_db()
    db.execute("SELECT 1 FROM contacts WHERE id=? AND kind='customer'", (cid,)).fetchone() or abort(404)
    code = LY.clean_code(request.form.get("code"))
    if code and len(code) < 4:
        raise PostingError("A loyalty card number needs at least 4 letters or numbers.")
    if code and db.execute("SELECT 1 FROM contacts WHERE id<>? AND UPPER(REPLACE(REPLACE(loyalty_code,' ',''),'-',''))=?",
                           (cid, code)).fetchone():
        raise PostingError("Another customer already has that loyalty card.")
    db.execute("UPDATE contacts SET loyalty_code=? WHERE id=?", (code or None, cid))
    flash("Loyalty card saved: scan it at the till to choose this customer." if code else "Loyalty card removed.", "ok")
    return redirect(url_for("retail.loyalty_member", cid=cid))
