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
from .. import modifiers as MOD
from .. import laybys as LB
from .. import barcodes as BC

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
    return render_template("retail/gift_slip.html", c=SC.as_json(db, card), card=card, barcode_svg=BC.svg)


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


# ------------------------------------------------------------ priced options (modifiers) on products
def _can_edit_products():
    return perms.can("stock", perms.EDIT) or perms.can("setup", perms.FULL)


def _products(db):
    """Products that can have options: everything sold that isn't itself a variant (a variant uses its product's)."""
    return db.execute("SELECT id, sku, name, category FROM items WHERE active=1 AND parent_id IS NULL AND"
                      " (is_sold=1 OR has_variants=1) ORDER BY COALESCE(category,'~'), name").fetchall()


@bp.route("/options")
def options():
    off = _need("modifiers")
    if off:
        return off
    db = get_db()
    start = request.args.get("from") or date.today().replace(day=1).isoformat()
    end = request.args.get("to") or date.today().isoformat()
    groups = MOD.groups(db, active_only=False)
    used = {r["group_id"]: r["n"] for r in db.execute("SELECT group_id, COUNT(*) n FROM item_option_groups x JOIN items i"
                                                      " ON i.id=x.item_id WHERE i.active=1 GROUP BY group_id")}
    item = None
    if opt_int(request.args.get("item")):
        item = db.execute("SELECT * FROM items WHERE id=?", (opt_int(request.args.get("item")),)).fetchone()
        if item and item["parent_id"]:
            item = db.execute("SELECT * FROM items WHERE id=?", (item["parent_id"],)).fetchone()
    mine = {r["group_id"] for r in db.execute("SELECT group_id FROM item_option_groups WHERE item_id=?",
                                              (item["id"],))} if item else set()
    return render_template("retail/options.html", groups=groups, used=used, sold=MOD.sold(db, start, end),
                           start=start, end=end, can_change=_can_edit_products(), item=item, mine=mine)


@bp.route("/options/group", methods=["GET", "POST"])
@bp.route("/options/group/<int:gid>", methods=["GET", "POST"])
def option_group(gid=None):
    off = _need("modifiers")
    if off:
        return off
    db = get_db()
    g = db.execute("SELECT * FROM option_groups WHERE id=?", (gid,)).fetchone() if gid else None
    if gid and not g:
        abort(404)
    if request.method == "POST":
        return _save_group(gid)
    choices = db.execute("SELECT * FROM option_choices WHERE group_id=? AND active=1 ORDER BY sort, id",
                         (gid,)).fetchall() if gid else []
    on_items = {r["item_id"] for r in db.execute("SELECT item_id FROM item_option_groups WHERE group_id=?", (gid,))} \
        if gid else ({opt_int(request.args.get("item"))} if request.args.get("item") else set())
    stock_items = db.execute("SELECT id, sku, name FROM items WHERE active=1 AND is_inventoried=1 AND has_variants=0"
                             " ORDER BY name").fetchall()
    return render_template("retail/option_group.html", g=g, choices=choices, products=_products(db),
                           on_items=on_items, stock_items=stock_items, can_change=_can_edit_products())


@guarded
@once
def _save_group(gid):
    db = get_db()
    if not _can_edit_products():
        raise PostingError("Your user can't change products. Ask a manager.")
    f = request.form
    if f.get("what") == "remove" and gid:
        db.execute("UPDATE option_groups SET active=0 WHERE id=?", (gid,))
        db.execute("DELETE FROM item_option_groups WHERE group_id=?", (gid,))
        audit(db, "option_group_removed", str(gid))
        flash("Option group removed. Past sales keep what was chosen.", "ok")
        return redirect(url_for("retail.options"))
    name = (f.get("name") or "").strip()[:60]
    if not name:
        raise PostingError("Give the group a name, for example Size or Extras.")
    many = f.get("max_pick") or "1"
    max_pick = 0 if many == "any" else min(max(opt_int(many) or 1, 1), 20)
    required = 1 if f.get("required") else 0
    rows = []
    for n in range(len(f.getlist("choice_name"))):
        cname = f.getlist("choice_name")[n].strip()[:60]
        if not cname:
            continue
        price = to_cents(f.getlist("choice_price")[n] or "0")
        if price < 0:
            raise PostingError(f"{cname}: an option can add to the price, not take off it.")
        sid = opt_int(f.getlist("choice_stock")[n])
        try:
            sq = float(f.getlist("choice_qty")[n] or 1)
        except ValueError:
            raise PostingError(f"{cname}: how many it uses from stock must be a number.")
        if sq <= 0:
            raise PostingError(f"{cname}: how many it uses from stock must be more than 0.")
        rows.append((opt_int(f.getlist("choice_id")[n]), cname, price, sid, sq))
    if not rows:
        raise PostingError("Add at least one choice, for example Large.")
    if len({r[1].lower() for r in rows}) != len(rows):
        raise PostingError("Two choices have the same name.")
    if max_pick and required and max_pick > len(rows):
        max_pick = len(rows)
    if gid:
        db.execute("UPDATE option_groups SET name=?, required=?, min_pick=?, max_pick=?, active=1 WHERE id=?",
                   (name, required, required, max_pick, gid))
    else:
        gid = db.execute("INSERT INTO option_groups (name, required, min_pick, max_pick, sort) VALUES (?,?,?,?,"
                         "(SELECT COALESCE(MAX(sort),0)+1 FROM option_groups))",
                         (name, required, required, max_pick)).lastrowid
    keep = set()
    for n, (cid, cname, price, sid, sq) in enumerate(rows):
        if cid and db.execute("SELECT 1 FROM option_choices WHERE id=? AND group_id=?", (cid, gid)).fetchone():
            db.execute("UPDATE option_choices SET name=?, price=?, stock_item_id=?, stock_qty=?, sort=?, active=1"
                       " WHERE id=?", (cname, price, sid, sq, n, cid))
        else:
            cid = db.execute("INSERT INTO option_choices (group_id, name, price, stock_item_id, stock_qty, sort)"
                             " VALUES (?,?,?,?,?,?)", (gid, cname, price, sid, sq, n)).lastrowid
        keep.add(cid)
    # a choice taken off the list is kept (switched off) so past sales still say what it was
    for r in db.execute("SELECT id FROM option_choices WHERE group_id=? AND active=1", (gid,)).fetchall():
        if r["id"] not in keep:
            db.execute("UPDATE option_choices SET active=0 WHERE id=?", (r["id"],))
    ok = {p["id"] for p in _products(db)}
    want = {int(x) for x in f.getlist("item") if x.isdigit() and int(x) in ok}
    db.execute("DELETE FROM item_option_groups WHERE group_id=?", (gid,))
    for iid in want:
        db.execute("INSERT INTO item_option_groups (item_id, group_id) VALUES (?,?)", (iid, gid))
    audit(db, "option_group_saved", f"{name}: {len(rows)} choices on {len(want)} products")
    flash(f"{name} saved: {len(rows)} choice{'' if len(rows) == 1 else 's'} on {len(want)} product"
          f"{'' if len(want) == 1 else 's'}." + ("" if want else " Tick the products that use it."), "ok")
    return redirect(url_for("retail.options"))


@bp.route("/options/item/<int:iid>", methods=["POST"])
@guarded
@once
def option_item(iid):
    """Which groups one product uses (from the product's own page)."""
    db = get_db()
    if not _can_edit_products():
        raise PostingError("Your user can't change products. Ask a manager.")
    db.execute("SELECT 1 FROM items WHERE id=?", (iid,)).fetchone() or abort(404)
    ok = {r["id"] for r in db.execute("SELECT id FROM option_groups WHERE active=1")}
    want = [int(x) for x in request.form.getlist("group") if x.isdigit() and int(x) in ok]
    db.execute("DELETE FROM item_option_groups WHERE item_id=?", (iid,))
    for n, gid in enumerate(want):
        db.execute("INSERT INTO item_option_groups (item_id, group_id, sort) VALUES (?,?,?)", (iid, gid, n))
    flash("Options saved for this product.", "ok")
    return redirect(url_for("retail.options", item=iid))


# ------------------------------------------------------------ a manager's say-so on a back-office form
def manager_ok(db, action, ref, amount, reason, pin):
    """Managers approve their own (it is still logged); anyone else needs a manager's PIN typed on the form.
    Returns the approval's id (kept in the override log)."""
    from . import pos as P
    if P.self_approves():
        return P.self_approval(db, action, ref, amount, reason)
    if P._fails(db, g.user["id"]) >= P.MAX_FAILS:
        raise PostingError("Too many wrong tries. Wait 5 minutes, then try again.")
    try:
        who, method = P._find_approver(db, dict(P.approval_rules(db), method="pin"), pin, None)
    except PostingError as e:
        db.execute("INSERT INTO pos_auth_fails (user_id) VALUES (?)", (g.user["id"],))
        audit(db, "pos_pin_failed", f"manager approval for {action} asked by {g.user['username']}")
        db.commit()
        raise PostingError(f"A manager needs to approve this. {e}")
    return db.execute("INSERT INTO pos_approvals (action, ref, amount, reason, requested_by, approved_by, method,"
                      " used_at) VALUES (?,?,?,?,?,?,?,datetime('now','localtime'))",
                      (action, str(ref), amount, reason, g.user["id"], who["id"], method)).lastrowid


def _till_now(db, till_id=None):
    """The till (and its open shift) a back-office payment goes through: the one chosen, else the first open one."""
    from . import pos as P
    tills = P._tills(db)
    t = next((x for x in tills if x["id"] == opt_int(till_id)), None) \
        or next((x for x in tills if P.open_shift(db, x["id"])), None) or (tills[0] if tills else None)
    sh = P.open_shift(db, t["id"]) if t else None
    return (t["id"] if t else None), (sh["id"] if sh else None)


# ------------------------------------------------------------ laybys
@bp.route("/laybys")
def laybys():
    off = _need("layby")
    if off:
        return off
    db = get_db()
    show = request.args.get("show") or "open"
    s = LB.summary(db)
    rows = s["open"] if show == "open" else db.execute(
        "SELECT l.*, c.name customer, c.phone FROM laybys l JOIN contacts c ON c.id=l.contact_id WHERE l.status=?"
        " ORDER BY l.id DESC LIMIT 300", (show if show in ("completed", "cancelled") else "open",)).fetchall()
    return render_template("retail/laybys.html", s=s, rows=rows, show=show, c=LB.conf(db),
                           can_change=perms.can("setup", perms.FULL))


@bp.route("/laybys/settings", methods=["POST"])
@guarded
@once
def layby_settings():
    db = get_db()
    if not perms.can("setup", perms.FULL):
        raise PostingError("Only an owner or administrator can change the layby rules.")
    f = request.form
    retail.save_settings(db, "layby", dict(min_deposit_pct=min(max(opt_int(f.get("min_deposit_pct")) or 0, 0), 100),
                                           weeks=min(max(opt_int(f.get("weeks")) or 8, 1), 104),
                                           cancel_fee_pct=min(max(opt_int(f.get("cancel_fee_pct")) or 0, 0), 100),
                                           cancel_fee_min=max(to_cents(f.get("cancel_fee_min") or "0"), 0)))
    flash("Layby rules saved. They apply to new laybys and to cancellations from now on.", "ok")
    return redirect(url_for("retail.laybys"))


def _layby(db, lid):
    lb = db.execute("SELECT l.*, c.name customer, c.phone, c.email FROM laybys l JOIN contacts c ON c.id=l.contact_id"
                    " WHERE l.id=?", (lid,)).fetchone()
    return lb or abort(404)


@bp.route("/laybys/<int:lid>")
def layby(lid):
    off = _need("layby")
    if off:
        return off
    db = get_db()
    lb = _layby(db, lid)
    pays = db.execute("SELECT p.*, COALESCE(u.full_name, u.username) who FROM layby_payments p LEFT JOIN users u ON"
                      " u.id=p.user_id WHERE p.layby_id=? ORDER BY p.id", (lid,)).fetchall()
    from . import pos as P
    c = LB.conf(db)
    sale = db.execute("SELECT d.number FROM documents d WHERE d.id=?", (lb["document_id"],)).fetchone() \
        if lb["document_id"] else None
    return render_template("retail/layby.html", lb=lb, lines=LB.lines_of(lb), pays=pays, bal=LB.balance(lb), c=c,
                           fee=LB.cancel_fee(c, lb), is_manager=P.self_approves(), tills=P._tills(db), sale=sale,
                           credit_on=retail.on(db, "gift_cards"), line_total=LB.line_total,
                           words=dict(deposit="Deposit", payment="Payment", refund="Paid back", fee="Fee kept",
                                      applied="Used on the sale"),
                           methods=dict(LB.PAY_METHODS, credit="Store credit", fee="", deposit=""))


@bp.route("/laybys/<int:lid>/slip")
def layby_slip(lid):
    db = get_db()
    lb = _layby(db, lid)
    return render_template("retail/layby_slip.html", lb=lb, lines=LB.lines_of(lb), bal=LB.balance(lb),
                           line_total=LB.line_total)


@bp.route("/laybys/<int:lid>/pay", methods=["POST"])
@guarded
@once
def layby_pay(lid):
    db = get_db()
    if not retail.on(db, "layby"):
        raise PostingError("Laybys are turned off in POS setup.")
    f = request.form
    till, shift = _till_now(db, f.get("till_id"))
    lb = LB.pay(db, lid, to_cents(f.get("amount") or "0"), f.get("method"), g.user["id"], till, shift)
    from ..countries import request_money
    flash(f"Payment taken. {request_money(LB.balance(lb))} is left to pay on {lb['number']}.", "ok")
    return redirect(url_for("retail.layby", lid=lid))


@bp.route("/laybys/<int:lid>/complete", methods=["POST"])
@guarded
@once
def layby_complete(lid):
    """Pay the rest and hand the goods over: the sale is made now, paid by the deposits held and today's payment."""
    from . import pos as P
    from ..ledger import save_document, check_stock
    db = get_db()
    if not retail.on(db, "layby"):
        raise PostingError("Laybys are turned off in POS setup.")
    f = request.form
    lb = db.execute("SELECT * FROM laybys WHERE id=?", (lid,)).fetchone() or abort(404)
    if lb["status"] != "open":
        raise PostingError("That layby isn't open.")
    if P.plan(db)["locked"]:
        from ..plan import capped_message
        raise PostingError(capped_message("pos"))
    lines = LB.lines_of(lb)
    till, shift = _till_now(db, f.get("till_id"))
    check_stock(db, lines + MOD.stock_wanted(lines), bool(f.get("sell_anyway")), location_id=lb["location_id"])
    today = date.today().isoformat()
    doc_id = save_document(db, "sale", dict(contact_id=lb["contact_id"], date=today, due_date=today,
                                            tax_inclusive=True, reference=f"POS Layby {lb['number']}",
                                            notes=lb["note"], location_id=lb["location_id"]), lines, "open")
    P.after_sale_lines(db, doc_id, lines, lb["contact_id"])
    doc = db.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
    left = doc["total"] - lb["paid"]
    if left < 0:
        raise PostingError("More has been paid than the layby's total. Cancel it and refund instead.")
    method = f.get("method") if f.get("method") in LB.PAY_METHODS else "cash"
    tendered = max(to_cents(f.get("tendered") or "0"), left) if method == "cash" else left
    rest = [] if not left else P._tenders_from({"tenders": [dict(method="cash", tendered=tendered)] if method == "cash"
                                                else [dict(method="card", amount=left)]}, left, "none")
    tenders = ([dict(method="deposit", amount=lb["paid"], tendered=lb["paid"], change=0, txn_id=None)]
               if lb["paid"] else []) + rest
    change = next((t["change"] for t in rest if t["method"] == "cash"), 0)
    sid = db.execute("INSERT INTO pos_sales (document_id, method, tendered, change_given, user_id, till_id, shift_id)"
                     " VALUES (?,?,?,?,?,?,?)", (doc_id, method if rest else "deposit", sum(t["tendered"] for t in tenders),
                                                 change, g.user["id"], till, shift)).lastrowid
    first = P.record_tenders(db, sid, doc_id, lb["contact_id"], tenders, today, doc["number"], None)
    db.execute("UPDATE pos_sales SET payment_id=? WHERE id=?", (first, sid))
    P.earn_points(db, doc_id, lb["contact_id"], doc["total"], lines, tenders)
    LB.mark_completed(db, lid, sid, doc_id)
    audit(db, "layby_completed", f"{lb['number']} -> sale #{sid}")
    from ..countries import request_money
    flash(f"{lb['number']} is paid in full and handed over: receipt {doc['number']}."
          + (f" Give {request_money(change)} change." if change else ""), "ok")
    return redirect(url_for("retail.layby", lid=lid))


@bp.route("/laybys/<int:lid>/cancel", methods=["POST"])
@guarded
@once
def layby_cancel(lid):
    db = get_db()
    if not retail.on(db, "layby"):
        raise PostingError("Laybys are turned off in POS setup.")
    f = request.form
    lb = db.execute("SELECT * FROM laybys WHERE id=?", (lid,)).fetchone() or abort(404)
    reason = (f.get("reason") or "").strip()[:120] or "Customer changed mind"
    fee = to_cents(f.get("fee") or "0")
    appr = manager_ok(db, "refund", f"layby {lid}", lb["paid"] - fee, reason, f.get("manager_pin"))
    till, shift = _till_now(db, f.get("till_id"))
    refund, card = LB.cancel(db, lid, fee, f.get("refund_method") or "cash", g.user["id"], reason, till, shift)
    db.execute("UPDATE pos_approvals SET ref=? WHERE id=?", (f"layby {lb['number']}", appr))
    from ..countries import request_money
    how = {"cash": "in cash", "card": "to the card", "credit": "as store credit"}.get(f.get("refund_method"), "")
    flash(f"{lb['number']} cancelled." + (f" Pay back {request_money(refund)} {how}." if refund else " Nothing to pay back.")
          + (f" Store credit code: {SC.pretty(card['code'])}." if card else ""), "ok")
    return redirect(url_for("retail.layby", lid=lid))


# ------------------------------------------------------------ account customers (charge a sale to their account)
@bp.route("/accounts")
def accounts():
    off = _need("account_sales")
    if off:
        return off
    db = get_db()
    q = (request.args.get("q") or "").strip().lower()
    rows = []
    for r in db.execute("SELECT id, name, phone, account_customer FROM contacts WHERE kind='customer' AND active=1"
                        " AND name<>'Walk-in Customer' ORDER BY account_customer DESC, name"):
        if r["account_customer"] or (q and q in r["name"].lower()):
            rows.append(dict(LB.account_info(db, r["id"]), phone=r["phone"]))
    return render_template("retail/accounts.html", rows=rows[:300], q=request.args.get("q") or "",
                           can_change=perms.can("sales", perms.FULL) or perms.can("setup", perms.FULL),
                           total=sum(r["owing"] for r in rows if r["ok"]))


@bp.route("/accounts/<int:cid>", methods=["POST"])
@guarded
@once
def account_save(cid):
    db = get_db()
    if not (perms.can("sales", perms.FULL) or perms.can("setup", perms.FULL)):
        raise PostingError("Only a manager can change who may charge to their account.")
    db.execute("SELECT 1 FROM contacts WHERE id=? AND kind='customer'", (cid,)).fetchone() or abort(404)
    f = request.form
    limit = to_cents(f.get("credit_limit") or "0")
    terms = opt_int(f.get("terms_days"))
    if limit < 0 or (terms is not None and not 0 <= terms <= 365):
        raise PostingError("Check the credit limit and the days to pay.")
    db.execute("UPDATE contacts SET account_customer=?, credit_limit=?, terms_days=? WHERE id=?",
               (1 if f.get("account_customer") else 0, limit or None, 30 if terms is None else terms, cid))
    name = db.execute("SELECT name FROM contacts WHERE id=?", (cid,)).fetchone()["name"]
    audit(db, "account_customer", f"{name}: {'on' if f.get('account_customer') else 'off'}, limit {limit / 100:.2f}")
    flash(f"{name} can now charge sales to their account." if f.get("account_customer") else
          f"{name} can no longer charge to their account. What they owe is unchanged.", "ok")
    return redirect(url_for("retail.accounts"))


@bp.route("/accounts/<int:cid>/pay", methods=["POST"])
@guarded
@once
def account_pay(cid):
    """An account customer pays at the till (cash or card): the oldest invoices are paid first."""
    db = get_db()
    if not retail.on(db, "account_sales"):
        raise PostingError("Charging to account is turned off in POS setup.")
    db.execute("SELECT 1 FROM contacts WHERE id=? AND kind='customer'", (cid,)).fetchone() or abort(404)
    f = request.form
    till, shift = _till_now(db, f.get("till_id"))
    _pid, paid = LB.take_account_payment(db, cid, to_cents(f.get("amount") or "0"), f.get("method"), g.user["id"],
                                         till, shift)
    from ..countries import request_money
    flash("Payment taken: " + ", ".join(f"{request_money(a)} off {n}" for n, a in paid) + ".", "ok")
    return redirect(url_for("retail.accounts"))


# ------------------------------------------------------------ barcode and shelf labels
# Label stock: sheets (mm: the label, the page's top / left margin, the gap between columns) and receipt-printer rolls
LABEL_SIZES = {
    "a4-65": dict(name="A4 sheet · 65 labels (38.1 × 21.2 mm)", page="A4", pw=210, ph=297, cols=5, rows=13, w=38.1, h=21.2, top=10.7, left=4.7, gx=2.5, gy=0),
    "a4-24": dict(name="A4 sheet · 24 labels (63.5 × 33.9 mm)", page="A4", pw=210, ph=297, cols=3, rows=8, w=63.5, h=33.9, top=12.9, left=7.2, gx=2.5, gy=0),
    "a4-21": dict(name="A4 sheet · 21 labels (63.5 × 38.1 mm)", page="A4", pw=210, ph=297, cols=3, rows=7, w=63.5, h=38.1, top=15.1, left=7.2, gx=2.5, gy=0),
    "a4-14": dict(name="A4 sheet · 14 labels (99.1 × 38.1 mm)", page="A4", pw=210, ph=297, cols=2, rows=7, w=99.1, h=38.1, top=15.1, left=4.7, gx=2.5, gy=0),
    "letter-30": dict(name="US Letter sheet · 30 labels (2⅝ × 1 in)", page="letter", pw=215.9, ph=279.4, cols=3, rows=10, w=66.7, h=25.4, top=12.7, left=4.8, gx=3.2, gy=0),
    "letter-10": dict(name="US Letter sheet · 10 labels (4 × 2 in)", page="letter", pw=215.9, ph=279.4, cols=2, rows=5, w=101.6, h=50.8, top=12.7, left=4.0, gx=4.8, gy=0),
    "roll-58": dict(name="Receipt printer · 58 mm paper", roll=58, w=48, h=30),
    "roll-80": dict(name="Receipt printer · 80 mm paper", roll=80, w=72, h=34),
}
LABEL_SHOWS = (("name", "Product name"), ("price", "Price"), ("barcode", "Barcode"), ("sku", "Product code"))


def _label_items(db, q="", cat=""):
    from .pos import _price_inc
    rows = db.execute("SELECT i.*, t.rate, p.name pname, p.category pcat FROM items i LEFT JOIN tax_codes t ON"
                      " t.id=i.sale_tax_code_id LEFT JOIN items p ON p.id=i.parent_id WHERE i.active=1 AND i.is_sold=1"
                      " AND i.has_variants=0 ORDER BY COALESCE(i.category, p.category, '~'), i.name").fetchall()
    out = []
    for r in rows:
        category = r["category"] or r["pcat"] or ""
        codes = [b.strip() for b in (r["barcodes"] or "").split(",") if b.strip()]
        if cat and category != cat:
            continue
        if q and q not in (r["name"] + " " + r["sku"] + " " + " ".join(codes)).lower():
            continue
        out.append(dict(id=r["id"], name=r["name"], sku=r["sku"], category=category, price=_price_inc(r, r["rate"]),
                        barcode=codes[0] if codes else "", code=codes[0] if codes else r["sku"],
                        stock=r["qty_on_hand"] if r["is_inventoried"] else None))
    return out


@bp.route("/labels")
def labels():
    off = _need("labels")
    if off:
        return off
    db = get_db()
    q, cat = (request.args.get("q") or "").strip().lower(), request.args.get("cat") or ""
    every = _label_items(db)
    items = [i for i in every if (not cat or i["category"] == cat) and
             (not q or q in (i["name"] + " " + i["sku"] + " " + i["barcode"]).lower())]
    pre = {int(x) for x in (request.args.get("items") or "").split(",") if x.isdigit()}
    return render_template("retail/labels.html", items=items[:400], more=max(len(items) - 400, 0), q=request.args.get("q") or "",
                           cat=cat, cats=sorted({i["category"] for i in every if i["category"]}), sizes=LABEL_SIZES,
                           shows=LABEL_SHOWS, without=sum(1 for i in every if not i["barcode"]), any_items=bool(every),
                           pre=pre, can_change=_can_edit_products())


@bp.route("/labels/sheet")
def labels_sheet():
    """The labels themselves, laid out for the chosen sheet or roll. ?print=1 prints as soon as it opens."""
    off = _need("labels")
    if off:
        return off
    db = get_db()
    size = LABEL_SIZES.get(request.args.get("size")) or LABEL_SIZES["a4-24"]
    show = {k for k, _n in LABEL_SHOWS if k in (request.args.get("show") or "name,price,barcode").split(",")}
    by_id = {i["id"]: i for i in _label_items(db)}
    labels_ = []
    for part in (request.args.get("items") or "").split(","):
        iid, _x, n = part.partition("x")
        if iid.isdigit() and int(iid) in by_id:
            n = min(max(int(n) if n.isdigit() else 1, 0), 500)
            labels_ += [by_id[int(iid)]] * n
    labels_ = labels_[:2000]
    skip = 0 if size.get("roll") else min(max(opt_int(request.args.get("skip")) or 0, 0),
                                          size["cols"] * size["rows"] - 1)
    cells = [None] * skip + labels_
    per = 1 if size.get("roll") else size["cols"] * size["rows"]
    pages = [cells[n:n + per] for n in range(0, len(cells), per)] or [[]]
    return render_template("retail/labels_sheet.html", size=size, pages=pages, show=show, count=len(labels_),
                           auto=bool(request.args.get("print")), barcode_svg=BC.svg, kind=lambda c: BC.modules(c)[0])


@bp.route("/labels/barcodes", methods=["POST"])
@guarded
@once
def labels_barcodes():
    """Give an in-store barcode (EAN-13 in the 20... range) to every product that has none."""
    db = get_db()
    if not _can_edit_products():
        raise PostingError("Your user can't change products. Ask a manager.")
    taken = set()
    for r in db.execute("SELECT barcodes FROM items WHERE barcodes IS NOT NULL"):
        taken.update(b.strip() for b in r["barcodes"].split(",") if b.strip())
    n = 0
    for r in db.execute("SELECT id FROM items WHERE active=1 AND is_sold=1 AND has_variants=0 AND"
                        " (barcodes IS NULL OR TRIM(barcodes)='')").fetchall():
        code = BC.new_ean13(r["id"], taken)
        taken.add(code)
        db.execute("UPDATE items SET barcodes=? WHERE id=?", (code, r["id"]))
        n += 1
    audit(db, "barcodes_made", f"{n} products")
    flash(f"{n} product{' now has' if n == 1 else 's now have'} a barcode. Print their labels and the till will scan them."
          if n else "Every product already has a barcode.", "ok")
    return redirect(url_for("retail.labels"))
