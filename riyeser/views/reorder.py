"""Low stock and reordering.

An item is low when what's on hand is at or below its reorder level (the same rule as the dashboard and the
Items to Reorder report). The list suggests how many to order: back up to the item's "reorder up to" level when it
has one, otherwise twice the reorder level, less what's already on order. "Order these" makes one purchase order per
supplier (the ordinary purchase order, so it prints, saves as a PDF and emails like any other).
"""
import math
from datetime import date, timedelta

from flask import render_template, request, redirect, url_for, flash, g, Response

from ..db import get_db, audit
from ..ledger import save_document, PostingError
from .. import perms
from . import guarded, opt_float, opt_int
from .inventory import bp


def on_order(db):
    """{item_id: quantity still to come on open purchase orders}."""
    return {r[0]: r[1] for r in db.execute(
        "SELECT l.item_id, SUM(MAX(l.qty - l.qty_received, 0)) FROM document_lines l"
        " JOIN documents d ON d.id=l.document_id WHERE d.side='purchase' AND d.status='order'"
        " AND d.received_at IS NULL AND l.item_id IS NOT NULL GROUP BY l.item_id")}


def last_supplier(db, item_id):
    """The supplier this item was last ordered or bought from (when it has no preferred supplier)."""
    r = db.execute("SELECT d.contact_id FROM document_lines l JOIN documents d ON d.id=l.document_id"
                   " JOIN contacts c ON c.id=d.contact_id WHERE l.item_id=? AND d.side='purchase'"
                   " AND d.status IN ('order','open','paid') AND c.active=1 ORDER BY d.date DESC, d.id DESC LIMIT 1",
                   (item_id,)).fetchone()
    return r[0] if r else None


def target_level(item):
    """How many we'd like on hand after the order arrives."""
    if item["reorder_up_to"]:
        return item["reorder_up_to"]
    return max((item["reorder_level"] or 0) * 2, (item["reorder_level"] or 0) + 1)


def suggested_qty(item, coming=0):
    return max(math.ceil(target_level(item) - item["qty_on_hand"] - (coming or 0) - 1e-9), 0)


def low_stock(db, limit=None, location_id=None, at_most=None, cats=None, ids=None):
    """Stocked items at or below their reorder level, with what's on order, a suggested order and a supplier.
    With a location: what's at that location, against that location's own levels where it has them (else the
    item's). Purchase orders arrive at the default location, so "on order" only counts there.
    Owner, 9 Dec 2026 ("set a value and pick items or category and it brings up a report"): at_most compares with
    that number instead of each product's reorder level; cats (lower-case category names, sub-categories already
    added) and ids (chosen products) narrow the list."""
    from ..locations import levels, location_reorder, default_id
    coming = on_order(db)
    if at_most is not None or cats or ids:
        rows = _low_custom(db, location_id, at_most, cats, ids)
        rows = rows[:int(limit)] if limit else rows
        if location_id and location_id != default_id(db):
            coming = {}
    elif location_id:
        here, own = levels(db, location_id), location_reorder(db, location_id)
        if location_id != default_id(db):
            coming = {}
        rows = []
        for i in db.execute("SELECT i.*, c.name supplier_name FROM items i LEFT JOIN contacts c ON"
                            " c.id=i.supplier_id WHERE i.is_inventoried=1 AND i.active=1 ORDER BY i.sku").fetchall():
            lv, up = own.get(i["id"], (None, None))
            d = dict(i, qty_on_hand=here.get(i["id"], 0), reorder_level=i["reorder_level"] if lv is None else lv,
                     reorder_up_to=i["reorder_up_to"] if lv is None and up is None else up)
            if d["qty_on_hand"] <= d["reorder_level"]:
                rows.append(d)
        rows = rows[:int(limit)] if limit else rows
    else:
        rows = db.execute("SELECT i.*, c.name supplier_name FROM items i LEFT JOIN contacts c ON c.id=i.supplier_id"
                          " WHERE i.is_inventoried=1 AND i.active=1 AND i.qty_on_hand<=i.reorder_level"
                          " ORDER BY i.sku" + (f" LIMIT {int(limit)}" if limit else "")).fetchall()
    out = []
    for i in rows:
        sup = i["supplier_id"] or last_supplier(db, i["id"])
        target = target_level(i)
        if at_most is not None:   # "at or below 5": order back above it (at least twice the number, as for levels)
            target = max(target, at_most * 2, at_most + 1)
        got = coming.get(i["id"], 0)
        out.append(dict(i, on_order=got, suggested=max(math.ceil(target - i["qty_on_hand"] - (got or 0) - 1e-9), 0),
                        target=target, order_supplier=sup, preferred=bool(i["supplier_id"])))
    return out


def _low_custom(db, location_id, at_most, cats, ids):
    from ..locations import levels, location_reorder
    here = levels(db, location_id) if location_id else None
    own = location_reorder(db, location_id) if location_id else {}
    out = []
    for i in db.execute("SELECT i.*, c.name supplier_name FROM items i LEFT JOIN contacts c ON c.id=i.supplier_id"
                        " WHERE i.is_inventoried=1 AND i.active=1 ORDER BY i.sku").fetchall():
        if cats and (i["category"] or "").strip().lower() not in cats and not (ids and i["id"] in ids):
            continue
        if ids and not cats and i["id"] not in ids:
            continue
        lv, up = own.get(i["id"], (None, None))
        d = dict(i, qty_on_hand=here.get(i["id"], 0) if here is not None else i["qty_on_hand"],
                 reorder_level=i["reorder_level"] if lv is None else lv,
                 reorder_up_to=i["reorder_up_to"] if lv is None and up is None else up)
        if d["qty_on_hand"] <= (at_most if at_most is not None else d["reorder_level"]):
            out.append(d)
    return out


def low_after_sale(db, item_ids, location_id=None):
    """The items in a sale that are now at or below their reorder level: 'Coffee beans (2 left)'. With more than
    one location, it's the till's location that counts (with that location's own level when it has one)."""
    from ..locations import several, qty_at, location_reorder
    at = location_id if location_id and several(db) else None
    own = location_reorder(db, at) if at else {}
    out = []
    for iid in dict.fromkeys(item_ids):
        i = db.execute("SELECT name, qty_on_hand, reorder_level FROM items WHERE id=? AND is_inventoried=1",
                       (iid,)).fetchone()
        if not i:
            continue
        have = qty_at(db, iid, at) if at else i["qty_on_hand"]
        level = own[iid][0] if iid in own and own[iid][0] is not None else i["reorder_level"]
        if have <= level:
            out.append(f"{i['name']} ({max(have, 0):g} left)")
    return out


def _can_order():
    """Purchase orders from the low stock list: whoever can add purchases; in Riyeser POS (owner, 9 Dec 2026: "with
    those items we should be able to open to view and order") whoever can change stock."""
    from ..edition import is_pos_app
    if is_pos_app():
        return perms.can("stock", perms.EDIT) or perms.can("purchases", perms.EDIT)
    return perms.can("purchases", perms.EDIT)


def report_filters(db, args):
    """The low stock report's choices: (at_most or None, {lower-case categories incl. sub-categories}, {ids}, shown)."""
    from .. import categories as CAT
    at_most = None
    if args.get("mode") == "value":
        try:
            at_most = max(float(str(args.get("upto", "")).replace(",", "")), 0)
        except ValueError:
            at_most = None
    picked = [c for c in args.getlist("c") if c.strip()]
    cats = set()
    for c in picked:
        cats |= CAT.descendants(db, c)
    ids = {i for i in (opt_int(v) for v in args.getlist("i")) if i}
    return at_most, cats, ids, dict(mode="value" if at_most is not None else "level", upto=at_most, cats=picked,
                                     ids=ids)


@bp.route("/low-stock")
def low():
    db = get_db()
    from ..locations import several, stores, store_id
    from .. import categories as CAT, stock_csv as SC
    if request.args.get("template"):
        name, text = SC.template("reorder")
        return Response(text, mimetype="text/csv", headers={"Content-Disposition": f"attachment; filename={name}"})
    locs = stores(db) if several(db) else []
    loc = store_id(db, opt_int(request.args.get("loc"))) if locs and request.args.get("loc") else None
    at_most, cats, ids, chosen = report_filters(db, request.args)
    rows = low_stock(db, location_id=loc, at_most=at_most, cats=cats, ids=ids)
    suppliers = db.execute("SELECT id, name FROM contacts WHERE kind='supplier' AND active=1 ORDER BY name").fetchall()
    names = {s["id"]: s["name"] for s in suppliers}
    for r in rows:
        r["sup_name"] = names.get(r["order_supplier"]) or r["supplier_name"] or ""
    from ..listing import ListSpec, Col, Choice, from_request
    cats = sorted({r["category"] for r in rows if r.get("category")}, key=str.casefold)
    lst = from_request(ListSpec("low_stock", [
        Col("sku", "Item", "code"), Col("name", "Name"), Col("qty_on_hand", "On hand", "num"),
        Col("reorder_level", "Reorder level", "num"), Col("on_order", "On order", "num"),
        Col("suggested", "Order qty", "num"), Col("sup_name", "Supplier")],
        sort="sku", search=("sku", "name", "category", "sup_name"), search_hint="Item, category or supplier",
        per_page=None, noun="items", choices=[
            Choice("cat", "Category", [(c, c) for c in cats], col="category"),
            Choice("sup", "Supplier", [(str(s["id"]), s["name"]) for s in suppliers] + [("-", "(No supplier)")],
                   test=lambda r, v, t: (not r["order_supplier"]) if v == "-" else str(r["order_supplier"]) == v)]))
    rows = lst.apply(rows)
    if request.args.get("format") == "csv":
        return Response(SC.write(SC.LOW_HEAD, SC.low_rows(rows)), mimetype="text/csv",
                        headers={"Content-Disposition": "attachment; filename=low-stock.csv"})
    from .. import low_stock_alerts as LSA, mailer
    admin = g.user["role"] == "admin"
    products = db.execute("SELECT id, sku, name, category FROM items WHERE is_inventoried=1 AND active=1"
                          " ORDER BY name COLLATE NOCASE").fetchall()
    if request.args.get("format") == "print":
        return render_template("inventory/low_print.html", rows=rows, chosen=chosen, loc_name=next(
            (l["name"] for l in locs if l["id"] == loc), None))
    return render_template("inventory/low.html", rows=rows, suppliers=suppliers, can_order=_can_order(), lst=lst,
                           locations=locs, loc=loc, admin=admin, chosen=chosen, cat_groups=CAT.groups(db),
                           products=products,
                           alert=dict(s=LSA.settings(db), admins=LSA.admins(db), log=LSA.log(db),
                                      email_ready=bool(mailer.settings(db))) if admin else None)


# ------------------------------------------------------------ low-stock emails (riyeser/low_stock_alerts.py)
def _admin_only():
    if g.user["role"] != "admin":
        flash("Only an administrator can change low-stock emails.", "error")
        return redirect(url_for("inventory.low"))
    return None


@bp.route("/low-stock/email", methods=["POST"])
@guarded
def low_email_settings():
    stop = _admin_only()
    if stop:
        return stop
    from .. import low_stock_alerts as LSA
    db = get_db()
    on = bool(request.form.get("on"))
    LSA.save_settings(db, on, request.form.getlist("to"), g.user)
    flash("Saved. A summary of newly low stock is emailed once a day." if on else "Saved. Low-stock emails are off.",
          "ok")
    return redirect(url_for("inventory.low") + "#lowEmail")


@bp.route("/low-stock/email/preview")
def low_email_preview():
    """The email as it would go now (nothing is recorded or sent)."""
    stop = _admin_only()
    if stop:
        return stop
    from .. import low_stock_alerts as LSA
    from ..biz_time import today_iso
    db = get_db()
    subject, text = LSA.preview(db, today_iso(db))
    return render_template("inventory/low_email.html", subject=subject, text=text, s=LSA.settings(db),
                           to=LSA.recipients(db))


@bp.route("/low-stock/email/send", methods=["POST"])
@guarded
def low_email_send():
    """Send today's summary now (only what hasn't been emailed yet)."""
    stop = _admin_only()
    if stop:
        return stop
    from .. import low_stock_alerts as LSA, mailer
    from ..biz_time import today_iso
    db = get_db()
    if not LSA.settings(db)["on"]:
        raise PostingError("Turn on low-stock emails first.")
    if not mailer.settings(db):
        raise PostingError("Email isn't set up yet: add your email server in Setup, Email.")
    n = LSA.run(db, today_iso(db), force=True)
    db.commit()
    if n:
        sent, _failed = mailer.send_pending(db)
        flash(f"Low-stock summary {'sent' if sent else 'queued (see Setup, Email outbox)'} to {n} "
              f"administrator{'' if n == 1 else 's'}.", "ok")
    else:
        flash("Nothing new is low since the last email, so nothing was sent.", "ok")
    return redirect(url_for("inventory.low") + "#lowEmail")


@bp.route("/low-stock/order", methods=["GET", "POST"])
def order():
    """Make purchase orders for the ticked items, one per supplier."""
    if request.method == "GET":  # after a refused order (the form's page is the list)
        return redirect(url_for("inventory.low"))
    return _order()


@guarded
def _order():
    db = get_db()
    if not _can_order():
        raise PostingError("Your user can't make purchase orders. Ask an administrator.")
    f = request.form
    by_supplier = {}
    for iid in [opt_int(v) for v in f.getlist("pick")]:
        item = db.execute("SELECT * FROM items WHERE id=? AND is_inventoried=1", (iid,)).fetchone() if iid else None
        if not item:
            continue
        qty = opt_float(f.get(f"qty_{iid}"))
        if not qty or qty <= 0:
            raise PostingError(f"Type how many {item['name']} to order (or untick it).")
        sup = opt_int(f.get(f"supplier_{iid}"))
        if not sup or not db.execute("SELECT 1 FROM contacts WHERE id=? AND kind='supplier'", (sup,)).fetchone():
            raise PostingError(f"Choose a supplier for {item['name']}.")
        if not item["supplier_id"]:  # remembered as the preferred supplier for next time
            db.execute("UPDATE items SET supplier_id=? WHERE id=?", (sup, iid))
        by_supplier.setdefault(sup, []).append(dict(item_id=iid, description=item["name"], qty=qty,
                                                    unit_price=item["buy_price"],
                                                    tax_code_id=item["purchase_tax_code_id"]))
    if not by_supplier:
        raise PostingError("Tick at least one item to order.")
    today = date.today()
    made = []
    for sup, lines in by_supplier.items():
        c = db.execute("SELECT name, terms_days FROM contacts WHERE id=?", (sup,)).fetchone()
        terms = c["terms_days"] if c["terms_days"] is not None else (g.company.get("default_terms_days") or 30)
        did = save_document(db, "purchase", dict(contact_id=sup, date=today.isoformat(),
                                                 due_date=(today + timedelta(days=terms)).isoformat()),
                            lines, "order")
        made.append((did, db.execute("SELECT number FROM documents WHERE id=?", (did,)).fetchone()[0], c["name"]))
    audit(db, "reorder", ", ".join(n for _, n, _ in made))
    from ..edition import is_pos_app
    if is_pos_app():   # POS has no purchase screens of its own here: a printable order for each supplier, in POS
        flash(("Purchase order " if len(made) == 1 else f"{len(made)} purchase orders: ")
              + ", ".join(f"{n} ({s})" for _, n, s in made) + " made. Print or save them for the supplier.", "ok")
        return redirect(url_for("inventory.order_sheet", ids=",".join(str(d) for d, _, _ in made)))
    if len(made) == 1:
        flash(f"Purchase order {made[0][1]} made for {made[0][2]}. Check it, then email or print it to the supplier.",
              "ok")
        return redirect(url_for("documents.view", doc_id=made[0][0]))
    flash(f"{len(made)} purchase orders made: " + ", ".join(f"{n} ({s})" for _, n, s in made)
          + ". Open each one to email or print it to the supplier.", "ok")
    return redirect(url_for("documents.index", side="purchase", status="order"))


@bp.route("/low-stock/orders")
def order_sheet():
    """The purchase orders just made from the low stock list, ready to print (Riyeser POS)."""
    db = get_db()
    ids = [i for i in (opt_int(x) for x in (request.args.get("ids") or "").split(",")) if i][:50]
    docs = []
    for did in ids:
        d = db.execute("SELECT d.*, c.name supplier, c.email, c.phone FROM documents d JOIN contacts c ON"
                       " c.id=d.contact_id WHERE d.id=? AND d.side='purchase'", (did,)).fetchone()
        if d:
            lines = db.execute("SELECT l.*, i.sku FROM document_lines l LEFT JOIN items i ON i.id=l.item_id"
                               " WHERE l.document_id=? ORDER BY l.id", (did,)).fetchall()
            docs.append((d, lines))
    return render_template("inventory/order_sheet.html", docs=docs)


@bp.route("/low-stock/upload", methods=["GET", "POST"])
def low_upload():
    """Reorder levels, "reorder up to" and the preferred supplier for many products from a CSV: preview, then save."""
    from .. import stock_csv as SC
    db = get_db()
    if not perms.can("stock", perms.EDIT):
        flash("Your user can't change stock settings. Ask an administrator.", "error")
        return redirect(url_for("inventory.low"))
    rows, error, text = None, None, ""
    if request.method == "POST":
        f = request.files.get("file")
        text = request.form.get("text") or (f.read().decode("utf-8-sig", "replace") if f and f.filename else "")
        try:
            rows = SC.check_reorder(db, text)
        except ValueError as e:
            error = str(e)
        if rows is not None and request.form.get("confirm"):
            n = SC.apply_reorder(db, rows)
            audit(db, "reorder_levels_import", f"{n} products")
            db.commit()
            flash(f"Reorder levels saved for {n} product{'' if n == 1 else 's'}." if n else
                  "Nothing to change: every row already matches.", "ok")
            return redirect(url_for("inventory.low"))
    return render_template("inventory/low_upload.html", rows=rows, error=error, text=text)
