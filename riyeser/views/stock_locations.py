"""Stock locations, transfers between them, and the stocktake at one location.

A transfer goes Draft -> (Approved) -> Dispatched (the stock leaves the sending location and is "in transit") ->
Part received / Received -> Reconciled -> Closed; riyeser/transfers.py has the rules. Transfers only move stock: the
total on hand and its value don't change, so nothing is posted to the books, except a write-off or an approved extra
at reconciliation (a stock adjustment).
"""

from flask import render_template, request, redirect, url_for, flash, abort, g

from ..biz_time import today_iso as _biz_today
from ..db import get_db, audit, write_txn
from ..ledger import PostingError
from .. import locations as LOC
from .. import perms
from .. import transfers as TR
from . import guarded, once, opt_int, opt_float
from .inventory import bp

STATUS = TR.STATUS


def _stock_items(db):
    return db.execute("SELECT id, sku, name FROM items WHERE is_inventoried=1 AND active=1 ORDER BY sku").fetchall()


# ------------------------------------------------------------ locations
@bp.route("/locations", methods=["GET", "POST"])
def locations():
    db = get_db()
    if request.method == "POST":
        return _save_locations()
    rows = []
    for l in LOC.stores(db, active_only=False):
        lv = LOC.levels(db, l["id"])
        val = db.execute("SELECT id, avg_cost FROM items WHERE is_inventoried=1").fetchall()
        rows.append(dict(l, units=sum(max(v, 0) for v in lv.values()),
                         value=round(sum(lv.get(i["id"], 0) * i["avg_cost"] for i in val)),
                         tills=[t["name"] for t in db.execute("SELECT name FROM pos_tills WHERE active=1 AND"
                                                               " location_id=?", (l["id"],))]))
    transit = LOC.levels(db, LOC.transit_id(db))
    return render_template("inventory/locations.html", rows=rows, in_transit=sum(v for v in transit.values() if v > 0),
                           open_transfers=db.execute("SELECT COUNT(*) FROM stock_transfers WHERE status IN"
                                                     " ('dispatched','partial','received')").fetchone()[0])


@guarded
@once
def _save_locations():
    db = get_db()
    f = request.form
    for l in LOC.stores(db, active_only=False):
        name = (f.get(f"name_{l['id']}") or "").strip()[:60]
        if not name:
            continue
        active = 1 if l["is_default"] or f.get(f"active_{l['id']}") else 0
        if not active and l["active"]:
            if any(abs(v) > 1e-9 for v in LOC.levels(db, l["id"]).values()):
                raise PostingError(f"{l['name']} still has stock. Transfer it to another location (or stocktake it "
                                   "to 0) before switching it off.")
            if db.execute("SELECT 1 FROM pos_tills WHERE active=1 AND location_id=?", (l["id"],)).fetchone():
                raise PostingError(f"A till still belongs to {l['name']}. Move the till to another location first "
                                   "(POS setup).")
        db.execute("UPDATE stock_locations SET name=?, active=?, address=? WHERE id=?",
                   (name, active, (f.get(f"address_{l['id']}") or "").strip()[:120] or None, l["id"]))
    new = (f.get("new_name") or "").strip()[:60]
    if new:
        if db.execute("SELECT 1 FROM stock_locations WHERE name=? COLLATE NOCASE", (new,)).fetchone():
            raise PostingError(f"There's already a location called {new}.")
        db.execute("INSERT INTO stock_locations (name, address) VALUES (?,?)",
                   (new, (f.get("new_address") or "").strip()[:120] or None))
        audit(db, "location_add", new)
    audit(db, "locations_save", "")
    flash("Locations saved.", "ok")
    return redirect(url_for("inventory.locations"))


@bp.route("/locations/<int:lid>", methods=["GET", "POST"])
def location_view(lid):
    db = get_db()
    loc = db.execute("SELECT * FROM stock_locations WHERE id=? AND kind='store'", (lid,)).fetchone()
    if not loc:
        abort(404)
    if request.method == "POST":
        return _save_location_levels(lid)
    lv = LOC.levels(db, lid)
    own = LOC.location_reorder(db, lid)
    items = [dict(i, here=lv.get(i["id"], 0), own_level=own.get(i["id"], (None, None))[0],
                  own_up_to=own.get(i["id"], (None, None))[1])
             for i in db.execute("SELECT * FROM items WHERE is_inventoried=1 AND active=1 ORDER BY sku")]
    return render_template("inventory/location.html", loc=loc, items=items)


@guarded
@once
def _save_location_levels(lid):
    db = get_db()
    f = request.form
    from ..product_admin import sees_admin_fields
    if not sees_admin_fields():
        raise PostingError("Only an administrator can change reorder levels.")
    n = 0
    for i in db.execute("SELECT id FROM items WHERE is_inventoried=1 AND active=1").fetchall():
        lv, up = f.get(f"level_{i['id']}", "").strip(), f.get(f"upto_{i['id']}", "").strip()
        if lv == "" and up == "":
            db.execute("DELETE FROM location_levels WHERE item_id=? AND location_id=?", (i["id"], lid))
            continue
        lvf, upf = opt_float(lv, None), opt_float(up, None)
        if (lvf is not None and lvf < 0) or (upf is not None and upf < 0):
            raise PostingError("Reorder levels can't be below 0.")
        db.execute("INSERT INTO location_levels (item_id, location_id, reorder_level, reorder_up_to) VALUES"
                   " (?,?,?,?) ON CONFLICT(item_id, location_id) DO UPDATE SET reorder_level=excluded.reorder_level,"
                   " reorder_up_to=excluded.reorder_up_to", (i["id"], lid, lvf, upf))
        n += 1
    audit(db, "location_levels", f"location {lid}: {n} items")
    flash("Reorder levels for this location saved.", "ok")
    return redirect(url_for("inventory.location_view", lid=lid))


# ------------------------------------------------------------ transfers (the steps are in riyeser/transfers.py)
def _transfer(db, tid):
    t = TR.get(db, tid)
    if not t:
        abort(404)
    return t


def _lines(db, tid):
    return TR.lines(db, tid)


def _can(level):
    return perms.can("transfers", level)


@bp.route("/transfers", methods=["GET", "POST"])
def transfers():
    db = get_db()
    if request.method == "POST":       # the approval setting (Stock transfers: Full)
        if not _can(perms.FULL):
            abort(403)
        on = 1 if request.form.get("transfer_approval") == "1" else 0
        db.execute("UPDATE company SET transfer_approval=? WHERE id=1", (on,))
        audit(db, "transfer_setting", f"approval before dispatch {'on' if on else 'off'}")
        db.commit()
        flash("Transfers now need approving before they're sent." if on else
              "Transfers no longer need approving before they're sent.", "ok")
        return redirect(url_for("inventory.transfers"))
    st = request.args.get("st") or ""
    q = ("SELECT t.*, f.name from_name, o.name to_name, (SELECT COUNT(*) FROM stock_transfer_lines l WHERE"
         " l.transfer_id=t.id) n, (SELECT COALESCE(SUM(COALESCE(qty_sent, qty)),0) FROM stock_transfer_lines l WHERE"
         " l.transfer_id=t.id) units FROM stock_transfers t JOIN stock_locations f ON f.id=t.from_id JOIN"
         " stock_locations o ON o.id=t.to_id")
    args = []
    if st == "open":
        q += f" WHERE t.status IN ({','.join('?' * len(TR.OPEN))})"
        args += list(TR.OPEN)
    elif st in TR.STATUS:
        q += " WHERE t.status=?"
        args.append(st)
    rows = db.execute(q + " ORDER BY t.id DESC LIMIT 200", args).fetchall()
    return render_template("inventory/transfers.html", rows=rows, status=TR.STATUS, badge=TR.BADGE, st=st,
                           several=LOC.several(db), can_make=_can(perms.EDIT), can_full=_can(perms.FULL),
                           approval=TR.needs_approval(db))


@bp.route("/transfers/new", methods=["GET", "POST"])
@bp.route("/transfers/<int:tid>/edit", methods=["GET", "POST"])
def transfer_edit(tid=None):
    db = get_db()
    t = _transfer(db, tid) if tid else None
    if t and t["status"] != "draft":
        flash("Only a draft transfer can be changed.", "error")
        return redirect(url_for("inventory.transfer_view", tid=tid))
    if request.method == "POST":
        return _save_transfer(tid)
    stores = LOC.stores(db)
    levels = {l["id"]: LOC.levels(db, l["id"]) for l in stores}
    return render_template("inventory/transfer_edit.html", t=t, lines=_lines(db, tid) if tid else [],
                           stores=stores, items=_stock_items(db), levels=levels, approval=TR.needs_approval(db))


def _token():
    return (request.form.get("_once") or "").strip()[:64] or None


@guarded
@once
def _save_transfer(tid):
    db = get_db()
    write_txn(db)
    f = request.form
    was = tid
    src, dst = opt_int(f.get("from_id")), opt_int(f.get("to_id"))
    ids = {l["id"] for l in LOC.stores(db)}
    if src not in ids or dst not in ids:
        raise PostingError("Choose where the stock comes from and where it goes.")
    if src == dst:
        raise PostingError("The two locations must be different.")
    lines = []
    for iid, q in zip(f.getlist("line_item"), f.getlist("line_qty")):
        iid, qty = opt_int(iid), opt_float(q)
        if not iid and not qty:
            continue
        it = db.execute("SELECT sku FROM items WHERE id=? AND is_inventoried=1", (iid,)).fetchone() if iid else None
        if not it:
            raise PostingError("Choose a stock item on each line.")
        if qty is None or qty <= 0:
            raise PostingError(f"Type how many {it['sku']} to send.")
        lines.append((iid, qty))
    if not lines:
        raise PostingError("Add at least one item to transfer.")
    note = (f.get("note") or "").strip()[:200] or None
    if tid:
        if not db.execute("UPDATE stock_transfers SET from_id=?, to_id=?, note=? WHERE id=? AND status='draft'",
                          (src, dst, note, tid)).rowcount:
            raise PostingError("Only a draft transfer can be changed.")
        db.execute("DELETE FROM stock_transfer_lines WHERE transfer_id=?", (tid,))
    else:
        n = (db.execute("SELECT COALESCE(MAX(id),0) FROM stock_transfers").fetchone()[0] or 0) + 1
        number = f"TR{n:05d}"
        while db.execute("SELECT 1 FROM stock_transfers WHERE number=?", (number,)).fetchone():
            n += 1
            number = f"TR{n:05d}"
        tid = db.execute("INSERT INTO stock_transfers (number, from_id, to_id, note, created_by) VALUES (?,?,?,?,?)",
                         (number, src, dst, note, g.user["id"])).lastrowid
        from ..biz_time import restamp
        restamp(db, "stock_transfers", tid)   # made on the business's day (the transfer report counts it there)
    for iid, qty in lines:
        db.execute("INSERT INTO stock_transfer_lines (transfer_id, item_id, qty) VALUES (?,?,?)", (tid, iid, qty))
    t = _transfer(db, tid)
    TR._event(db, tid, "edited" if was else "created", g.user, None,
              lines=len(lines))
    if f.get("then") == "send" and not TR.needs_approval(db):
        TR.dispatch(db, tid, g.user, token=_token(), today=_biz_today(db))
        flash(f"Transfer {t['number']} dispatched. The stock is in transit until {t['to_name']} receives it.", "ok")
    elif f.get("then") == "send":
        flash(f"Transfer {t['number']} saved. It needs approving before it is sent.", "ok")
    else:
        flash(f"Transfer {t['number']} saved as a draft.", "ok")
    return redirect(url_for("inventory.transfer_view", tid=tid))


@bp.route("/transfers/<int:tid>")
def transfer_view(tid):
    db = get_db()
    t = _transfer(db, tid)
    users = {u["id"]: u["full_name"] or u["username"] for u in db.execute("SELECT id, full_name, username FROM users")}
    return render_template("inventory/transfer.html", t=t, lines=_lines(db, tid), status=TR.STATUS, badge=TR.BADGE,
                           users=users, can_edit=_can(perms.EDIT), can_full=_can(perms.FULL),
                           approval=TR.needs_approval(db), history=TR.history(db, tid), events=TR.EVENT_NAMES,
                           reasons=TR.REASONS)


def _done(tid, msg):
    flash(msg, "ok")
    return redirect(url_for("inventory.transfer_view", tid=tid))


@bp.route("/transfers/<int:tid>/approve", methods=["POST"])
@guarded
@once
def transfer_approve(tid):
    t = TR.approve(get_db(), tid, g.user, _token())
    return _done(tid, f"Transfer {t['number']} approved. It can be sent now.")


@bp.route("/transfers/<int:tid>/send", methods=["POST"])
@guarded
@once
def transfer_send(tid):
    db = get_db()
    f = request.form
    sent = {l["id"]: f.get(f"sent_{l['id']}") for l in _lines(db, tid) if f.get(f"sent_{l['id']}") is not None}
    t = TR.dispatch(db, tid, g.user, sent=sent or None, token=_token(), today=_biz_today(db))
    return _done(tid, f"Transfer {t['number']} dispatched. The stock is in transit until {t['to_name']} receives it.")


@bp.route("/transfers/<int:tid>/receive", methods=["POST"])
@guarded
@once
def transfer_receive(tid):
    """Receive some or all of what was sent, and report anything damaged or extra. What's left stays in transit."""
    db = get_db()
    f = request.form
    got = {l["id"]: dict(good=f.get(f"recv_{l['id']}"), damaged=f.get(f"dmg_{l['id']}"),
                         extra=f.get(f"extra_{l['id']}"), reason=f.get(f"reason_{l['id']}"))
           for l in _lines(db, tid)}
    t = TR.receive(db, tid, g.user, got, token=_token(), today=_biz_today(db))
    return _done(tid, f"Received at {t['to_name']}." + (" The rest is still in transit." if t["status"] == "partial"
                                                        else " Reconcile it to finish."))


@bp.route("/transfers/<int:tid>/reconcile", methods=["POST"])
@guarded
@once
def transfer_reconcile(tid):
    """Settle what's still in transit (send back, write off, or arrived after all) and any extra items."""
    db = get_db()
    f = request.form
    plan = {l["id"]: dict(action=f.get(f"act_{l['id']}"), excess=f.get(f"excess_{l['id']}"),
                          reason=f.get(f"why_{l['id']}")) for l in _lines(db, tid)}
    t = TR.reconcile(db, tid, g.user, plan, token=_token(), today=_biz_today(db))
    return _done(tid, f"Transfer {t['number']} reconciled. Close it when you're done.")


@bp.route("/transfers/<int:tid>/return", methods=["POST"])
@guarded
@once
def transfer_return(tid):
    """(2.12.0's "Close: send what didn't arrive back") Reconcile with everything still in transit sent back."""
    db = get_db()
    plan = {l["id"]: dict(action="return", excess="reject") for l in _lines(db, tid)}
    t = TR.reconcile(db, tid, g.user, plan, token=_token(), today=_biz_today(db))
    return _done(tid, f"Transfer {t['number']} reconciled. What didn't arrive is back at {t['from_name']}.")


@bp.route("/transfers/<int:tid>/close", methods=["POST"])
@guarded
@once
def transfer_close(tid):
    t = TR.close(get_db(), tid, g.user, _token())
    return _done(tid, f"Transfer {t['number']} closed.")


@bp.route("/transfers/<int:tid>/cancel", methods=["POST"])
@guarded
@once
def transfer_cancel(tid):
    t = TR.cancel(get_db(), tid, g.user, _token())
    flash(f"Transfer {t['number']} cancelled.", "ok")
    return redirect(url_for("inventory.transfers"))


@bp.route("/transfers/<int:tid>/docket")
def transfer_docket(tid):
    """A printable transfer docket (A4 or 80 mm), to go with the stock."""
    db = get_db()
    t = _transfer(db, tid)
    users = {u["id"]: u["full_name"] or u["username"] for u in db.execute("SELECT id, full_name, username FROM users")}
    return render_template("inventory/transfer_docket.html", t=t, lines=_lines(db, tid), status=TR.STATUS, users=users)
