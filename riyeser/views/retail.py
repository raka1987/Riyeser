"""The shared retail screens (2.12): gift cards and store credit, and the other extras every program can use.
They sit on their own pages (not the till's), so Riyeser Invoices, Accounting and Bookings open them too."""
from datetime import date

from flask import Blueprint, render_template, request, redirect, url_for, flash, jsonify, abort

from ..db import get_db, to_cents, audit
from ..ledger import PostingError
from . import guarded, once, opt_int
from .. import perms, retail
from .. import store_credit as SC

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
