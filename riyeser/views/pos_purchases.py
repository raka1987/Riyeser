"""Purchases in Riyeser POS (owner, 9 Dec 2026: "Yes, add Purchases to POS").

Purchase orders to suppliers, receiving them into stock (all at once or in parts), cancelling, printing and emailing
them, and a Purchases report, in POS's back office. They are the same purchase orders Riyeser Accounting has
(documents side='purchase', status='order'), in the same company file: one system, seen from both programs.

  * an order is saved as a Draft (not sent yet) or straight as Ordered; documents.po_state = 'draft' marks a draft;
  * receiving uses riyeser/views/receiving.py: each delivery makes a bill for what arrived (stock comes in at that
    cost, and the average cost follows) linked back to the order; the order tracks what is still to come;
  * an order with nothing received can be cancelled: it is voided (nothing was ever posted) and po_state='cancelled';
    one with part received is closed instead ("the rest isn't coming"), as in Accounting;
  * statuses: Draft, Ordered, Part received, Received, Closed (part received), Cancelled.
Permissions: the Purchases area (perms.py): view to look, add & edit to order and receive, full to cancel.
"""
import csv
import io
from datetime import date, timedelta

from flask import render_template, request, redirect, url_for, flash, g, abort, Response

from ..db import get_db, audit, to_cents
from ..ledger import save_document, void_document, PostingError
from .. import perms
from . import guarded, opt_int, opt_float
from .pos import bp
from . import receiving as RCV

STATUSES = (("draft", "Draft"), ("ordered", "Ordered"), ("part", "Part received"), ("received", "Received"),
            ("closed", "Closed"), ("cancelled", "Cancelled"))
STATUS_LABEL = dict(STATUSES)
BADGE = {"draft": "", "ordered": "order", "part": "open", "received": "paid", "closed": "", "cancelled": "void"}   # grey, blue, amber, green, grey, red

# One SQL expression for an order's status, used by the list, its filter and the report (so they always agree).
STATE_SQL = ("CASE WHEN d.status='void' THEN 'cancelled' WHEN d.po_state='draft' THEN 'draft'"
             " WHEN d.received_at IS NOT NULL AND (SELECT COALESCE(SUM(MAX(l.qty-l.qty_received,0)),0)"
             " FROM document_lines l WHERE l.document_id=d.id) > 1e-9 THEN 'closed'"
             " WHEN d.received_at IS NOT NULL THEN 'received'"
             " WHEN EXISTS (SELECT 1 FROM document_lines l WHERE l.document_id=d.id AND l.qty_received > 0) THEN 'part'"
             " ELSE 'ordered' END")
# Purchase orders: open ones, and voided ones that were cancelled here (a voided bill is not an order).
PO_WHERE = "d.side='purchase' AND (d.status='order' OR (d.status='void' AND d.po_state='cancelled'))"


def _can(level):
    return perms.can("purchases", level)


def _po(db, doc_id):
    d = db.execute("SELECT d.*, c.name cname, c.email cemail, c.terms_days, " + STATE_SQL + " state FROM documents d"
                   " JOIN contacts c ON c.id=d.contact_id WHERE d.id=? AND " + PO_WHERE, (doc_id,)).fetchone()
    return d or abort(404)


def _suppliers(db):
    return db.execute("SELECT id, name FROM contacts WHERE kind='supplier' AND COALESCE(active,1)=1 ORDER BY name"
                      ).fetchall()


def _products(db):
    return db.execute("SELECT id, sku, name, buy_price, purchase_tax_code_id, qty_on_hand, is_inventoried, supplier_id"
                      " FROM items WHERE active=1 AND is_bought=1 ORDER BY name").fetchall()


def _tax_codes(db):
    return db.execute("SELECT id, code, name, rate FROM tax_codes WHERE COALESCE(active,1)=1 ORDER BY code").fetchall()


# ------------------------------------------------------------------ the list
@bp.route("/purchases")
def purchases():
    db = get_db()
    st = request.args.get("status") or "open"
    sup = opt_int(request.args.get("supplier"))
    q = (request.args.get("q") or "").strip()
    since, until = request.args.get("from") or "", request.args.get("to") or ""
    where, args = [PO_WHERE], []
    if st == "open":
        where.append(f"({STATE_SQL}) IN ('draft','ordered','part')")
    elif st in STATUS_LABEL:
        where.append(f"({STATE_SQL})=?")
        args.append(st)
    if sup:
        where.append("d.contact_id=?")
        args.append(sup)
    if q:
        where.append("(d.number LIKE ? OR c.name LIKE ? OR COALESCE(d.reference,'') LIKE ?)")
        args += [f"%{q}%"] * 3
    if since:
        where.append("d.date>=?")
        args.append(since)
    if until:
        where.append("d.date<=?")
        args.append(until)
    rows = db.execute("SELECT d.id, d.number, d.date, d.expected_date, d.total, d.reference, c.name cname, "
                      + STATE_SQL + " state, (SELECT COALESCE(SUM(qty),0) FROM document_lines l WHERE l.document_id=d.id)"
                      " ordered, (SELECT COALESCE(SUM(MIN(qty_received,qty)),0) FROM document_lines l"
                      " WHERE l.document_id=d.id) received FROM documents d JOIN contacts c ON c.id=d.contact_id"
                      " WHERE " + " AND ".join(where) + " ORDER BY d.date DESC, d.id DESC LIMIT 500", args).fetchall()
    counts = dict(db.execute(f"SELECT {STATE_SQL} s, COUNT(*) FROM documents d WHERE {PO_WHERE} GROUP BY s").fetchall())
    today = date.today().isoformat()
    keep = {k: v for k, v in (("supplier", sup), ("q", q), ("from", since), ("to", until)) if v}   # kept by the tabs
    return render_template("pos/purchases.html", rows=rows, st=st, sup=sup, q=q, since=since, until=until, keep=keep,
                           suppliers=_suppliers(db), counts=counts, statuses=STATUSES, label=STATUS_LABEL,
                           badge=BADGE, today=today, can_edit=_can(perms.EDIT), can_cancel=_can(perms.FULL))


# ------------------------------------------------------------------ new / edit
@bp.route("/purchases/new", methods=["GET", "POST"])
@bp.route("/purchases/<int:doc_id>/edit", methods=["GET", "POST"])
def purchase_edit(doc_id=None):
    db = get_db()
    if request.method == "POST":
        return _save(doc_id)
    po, lines = None, []
    if doc_id:
        po = _po(db, doc_id)
        if po["state"] not in ("draft", "ordered"):
            flash(f"{po['number']} can't be changed now: " + ("it's cancelled." if po["state"] == "cancelled" else
                  "goods have been received on it."), "error")
            return redirect(url_for("pos.purchase_view", doc_id=doc_id))
        lines = db.execute("SELECT * FROM document_lines WHERE document_id=? ORDER BY id", (doc_id,)).fetchall()
    pre_sup = opt_int(request.args.get("supplier"))
    pre_item = opt_int(request.args.get("item")) if not doc_id else None   # Stock → Order: this product on line 1
    if pre_item:
        it = db.execute("SELECT * FROM items WHERE id=?", (pre_item,)).fetchone()
        if it:
            want = max((it["reorder_level"] or 0) - (it["qty_on_hand"] or 0), 0) or 1
            lines = [dict(item_id=it["id"], qty=want, unit_price=it["buy_price"], tax_code_id=it["purchase_tax_code_id"])]
            pre_sup = pre_sup or it["supplier_id"]
    return render_template("pos/purchase_edit.html", po=po, lines=lines, suppliers=_suppliers(db),
                           products=_products(db), tax_codes=_tax_codes(db), pre_sup=pre_sup,
                           today=date.today().isoformat())


@guarded
def _save(doc_id):
    db = get_db()
    if not _can(perms.EDIT):
        raise PostingError("Your user can't make purchase orders. Ask an administrator.")
    f = request.form
    sup = opt_int(f.get("supplier_id"))
    if not sup or not db.execute("SELECT 1 FROM contacts WHERE id=? AND kind='supplier'", (sup,)).fetchone():
        raise PostingError("Choose the supplier.")
    if doc_id:
        po = _po(db, doc_id)
        if po["state"] not in ("draft", "ordered"):
            raise PostingError(f"{po['number']} can't be changed now.")
    lines = []
    items, qtys, costs, taxes = f.getlist("item_id"), f.getlist("qty"), f.getlist("cost"), f.getlist("tax_code_id")
    for n, iid in enumerate(items):
        iid = opt_int(iid)
        qty = opt_float(qtys[n] if n < len(qtys) else "")
        cost_txt = (costs[n] if n < len(costs) else "").strip()
        if not iid and not qty and not cost_txt:
            continue   # an empty row
        item = db.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone() if iid else None
        if not item:
            raise PostingError(f"Line {n + 1}: choose a product.")
        if not qty or qty <= 0:
            raise PostingError(f"{item['name']}: type how many to order (more than 0).")
        try:
            cost = to_cents(cost_txt) if cost_txt else item["buy_price"]
        except (ValueError, TypeError):
            raise PostingError(f"{item['name']}: \"{cost_txt}\" isn't an amount.")
        if cost < 0:
            raise PostingError(f"{item['name']}: the unit cost can't be below 0.")
        tax = opt_int(taxes[n] if n < len(taxes) else "") or item["purchase_tax_code_id"]
        lines.append(dict(item_id=item["id"], description=item["name"], qty=qty, unit_price=cost, tax_code_id=tax))
    if not lines:
        raise PostingError("Add at least one product to the order.")
    on = f.get("date") or date.today().isoformat()
    c = db.execute("SELECT terms_days FROM contacts WHERE id=?", (sup,)).fetchone()
    terms = c["terms_days"] if c["terms_days"] is not None else ((g.get("company") or {}).get("default_terms_days") or 30)
    header = dict(contact_id=sup, date=on, due_date=(date.fromisoformat(on) + timedelta(days=terms)).isoformat(),
                  reference=(f.get("reference") or "").strip() or None, notes=(f.get("notes") or "").strip() or None,
                  tax_inclusive=bool(f.get("tax_inclusive")), number=(f.get("number") or "").strip() or None)
    if doc_id:
        header.pop("number")   # the number stays as it was
    did = save_document(db, "purchase", header, lines, "order", doc_id=doc_id)
    draft = f.get("action") == "draft"
    db.execute("UPDATE documents SET po_state=?, expected_date=? WHERE id=?",
               ("draft" if draft else None, f.get("expected_date") or None, did))
    for l in lines:   # the supplier is remembered on products that don't have one yet (as Low stock → Order does)
        db.execute("UPDATE items SET supplier_id=? WHERE id=? AND supplier_id IS NULL", (sup, l["item_id"]))
    num = db.execute("SELECT number FROM documents WHERE id=?", (did,)).fetchone()[0]
    audit(db, "po_save", f"{num} {'draft' if draft else 'ordered'}, {len(lines)} line(s)")
    flash(f"Purchase order {num} saved" + (" as a draft." if draft else ". Print or email it to the supplier."), "ok")
    return redirect(url_for("pos.purchase_view", doc_id=did))


# ------------------------------------------------------------------ one order
@bp.route("/purchases/<int:doc_id>")
def purchase_view(doc_id):
    db = get_db()
    po = _po(db, doc_id)
    lines = RCV.po_lines(db, doc_id)
    bills = db.execute("SELECT id, number, date, total, status, reference FROM documents WHERE source_document_id=?"
                       " ORDER BY id", (doc_id,)).fetchall()
    return render_template("pos/purchase_view.html", po=po, lines=lines, bills=bills, label=STATUS_LABEL, badge=BADGE,
                           can_edit=_can(perms.EDIT), can_cancel=_can(perms.FULL))


@bp.route("/purchases/<int:doc_id>/ordered", methods=["POST"])
@guarded
def purchase_mark_ordered(doc_id):
    db = get_db()
    po = _po(db, doc_id)
    if po["state"] != "draft":
        raise PostingError(f"{po['number']} isn't a draft.")
    db.execute("UPDATE documents SET po_state=NULL WHERE id=?", (doc_id,))
    audit(db, "po_ordered", po["number"])
    flash(f"{po['number']} is marked as ordered.", "ok")
    return redirect(url_for("pos.purchase_view", doc_id=doc_id))


@bp.route("/purchases/<int:doc_id>/cancel", methods=["GET", "POST"])
def purchase_cancel(doc_id):
    """GET: the "Cancel this order?" page that opens over the list (POS back office, 8 Dec 2026)."""
    if request.method == "POST":
        return _cancel(doc_id)
    po = _po(get_db(), doc_id)
    return render_template("pos/purchase_cancel.html", po=po, can_cancel=_can(perms.FULL), label=STATUS_LABEL)


@guarded
def _cancel(doc_id):
    db = get_db()
    if not _can(perms.FULL):
        raise PostingError("Your user can't cancel purchase orders. Ask an administrator.")
    po = _po(db, doc_id)
    if po["state"] not in ("draft", "ordered"):
        raise PostingError(f"Goods have been received on {po['number']}, so it can't be cancelled. "
                           "Close it instead if nothing more is coming." if po["state"] in ("part",)
                           else f"{po['number']} can't be cancelled now.")
    void_document(db, doc_id)   # an order was never posted: this only marks it void (Accounting shows it as Void)
    db.execute("UPDATE documents SET po_state='cancelled' WHERE id=?", (doc_id,))
    audit(db, "po_cancel", po["number"])
    flash(f"{po['number']} is cancelled. Nothing came into stock.", "ok")
    return redirect(url_for("pos.purchase_view", doc_id=doc_id))


@bp.route("/purchases/<int:doc_id>/close", methods=["POST"])
@guarded
def purchase_close(doc_id):
    db = get_db()
    po = _po(db, doc_id)
    if po["state"] != "part":
        raise PostingError("Only an order with part of it received can be closed.")
    db.execute("UPDATE documents SET received_at=datetime('now','localtime') WHERE id=?", (doc_id,))
    audit(db, "close_po", po["number"])
    flash(f"{po['number']} is closed: nothing more is expected on it.", "ok")
    return redirect(url_for("pos.purchase_view", doc_id=doc_id))


@bp.route("/purchases/<int:doc_id>/receive", methods=["GET", "POST"])
def purchase_receive(doc_id):
    db = get_db()
    po = _po(db, doc_id)
    if request.method == "POST":
        return _receive(doc_id)
    if po["state"] not in ("ordered", "part"):
        flash({"draft": f"{po['number']} is a draft: mark it as ordered first.",
               "cancelled": f"{po['number']} is cancelled."}.get(po["state"], f"{po['number']} is already finished."),
              "error")
        return redirect(url_for("pos.purchase_view", doc_id=doc_id))
    return render_template("pos/purchase_receive.html", po=po, lines=RCV.po_lines(db, doc_id),
                           today=date.today().isoformat())


@guarded
def _receive(doc_id):
    db = get_db()
    if not _can(perms.EDIT):
        raise PostingError("Your user can't receive goods. Ask an administrator.")
    po = _po(db, doc_id)
    if po["state"] not in ("ordered", "part"):
        raise PostingError(f"{po['number']} can't be received now.")
    f = request.form
    qtys, prices = {}, {}
    for k, v in f.items():
        if k.startswith("recv_") and v.strip():
            try:
                qtys[int(k[5:])] = float(v.replace(",", ""))
            except ValueError:
                raise PostingError(f"\"{v}\" isn't a quantity.")
        elif k.startswith("price_") and v.strip():
            try:
                prices[int(k[6:])] = to_cents(v)
            except (ValueError, TypeError):
                raise PostingError(f"\"{v}\" isn't an amount.")
    bill = RCV.receive(db, doc_id, qtys, f.get("date") or None, f.get("reference"), prices)
    if f.get("update_buy_price"):   # the products' buy price follows what the supplier charged on this delivery
        for l in db.execute("SELECT item_id, unit_price FROM document_lines WHERE document_id=? AND item_id IS NOT NULL",
                            (bill,)).fetchall():
            db.execute("UPDATE items SET buy_price=? WHERE id=?", (l["unit_price"], l["item_id"]))
    n = db.execute("SELECT number FROM documents WHERE id=?", (bill,)).fetchone()[0]
    after = _po(db, doc_id)
    left = sum(l["left"] for l in RCV.po_lines(db, doc_id))
    flash(f"Received: the stock is in, and bill {n} records what you owe {po['cname']}. "
          + (f"{po['number']} is fully received." if after["state"] == "received" else
             f"{left:g} still to come on {po['number']}."), "ok")
    return redirect(url_for("pos.purchase_view", doc_id=doc_id))


# ------------------------------------------------------------------ print, PDF, email
@bp.route("/purchases/<int:doc_id>/print")
def purchase_print(doc_id):
    """The purchase order printed or as a PDF: the same page and PDF as Riyeser Accounting's (documents.view)."""
    _po(get_db(), doc_id)
    from .documents import view as doc_view
    return doc_view(doc_id)   # ?print=1 (the printable page) or ?pdf=1 (the PDF), passed straight through


@bp.route("/purchases/<int:doc_id>/email", methods=["POST"])
@guarded
def purchase_email(doc_id):
    from .email import send_or_queue
    from .. import pdf as pdfmod
    db = get_db()
    po = _po(db, doc_id)
    if po["state"] == "cancelled":
        raise PostingError(f"{po['number']} is cancelled.")
    to = (request.form.get("to") or po["cemail"] or "").strip()
    if not to:
        raise PostingError(f"Add {po['cname']}'s email address first (Purchases → Suppliers), or type one in.")
    name, _ = pdfmod.document_filename(db, doc_id)
    body = (f"Hello {po['cname']},\n\nPlease find attached purchase order {po['number']}"
            + (f", needed by {po['expected_date']}" if po["expected_date"] else "")
            + f".\n\nThank you,\n{g.company['name']}")
    try:
        msg = send_or_queue(db, to, f"Purchase order {po['number']} from {g.company['name']}", body,
                            (name, pdfmod.document_pdf(db, doc_id)), "document", doc_id)
    except ValueError as e:   # email isn't set up yet: say so on the order, and it stays as it was
        flash(str(e), "error")
        return redirect(url_for("pos.purchase_view", doc_id=doc_id))
    if po["state"] == "draft":   # sent to the supplier: it's ordered now
        db.execute("UPDATE documents SET po_state=NULL WHERE id=?", (doc_id,))
    audit(db, "po_email", f"{po['number']} to {to}")
    flash(msg, "ok")
    return redirect(url_for("pos.purchase_view", doc_id=doc_id))


# ------------------------------------------------------------------ the Purchases report
def report_data(db, since, until):
    """Purchase orders dated since..until: totals by status, by supplier, by product and by month (cents)."""
    base = f"FROM documents d JOIN contacts c ON c.id=d.contact_id WHERE {PO_WHERE} AND d.date BETWEEN ? AND ?"
    args = (since, until)
    by_status = {s: dict(count=0, amount=0) for s, _ in STATUSES}
    for r in db.execute(f"SELECT {STATE_SQL} s, COUNT(*) n, COALESCE(SUM(d.total),0) amt {base} GROUP BY s", args):
        by_status[r["s"]] = dict(count=r["n"], amount=r["amt"])
    live = f"AND ({STATE_SQL}) != 'cancelled'"
    totals = dict(orders=sum(v["count"] for k, v in by_status.items() if k != "cancelled"),
                  amount=sum(v["amount"] for k, v in by_status.items() if k != "cancelled"),
                  cancelled=by_status["cancelled"]["count"])
    received_value = db.execute(
        "SELECT COALESCE(SUM(b.total),0) FROM documents b JOIN documents d ON d.id=b.source_document_id"
        f" JOIN contacts c ON c.id=d.contact_id WHERE b.status!='void' AND {PO_WHERE} AND d.date BETWEEN ? AND ?",
        args).fetchone()[0]
    totals["received"] = received_value
    by_supplier = db.execute(
        f"SELECT c.id, c.name, COUNT(*) orders, COALESCE(SUM(d.total),0) amount, "
        f"SUM(CASE WHEN ({STATE_SQL}) IN ('draft','ordered','part') THEN 1 ELSE 0 END) open_orders {base} {live}"
        " GROUP BY c.id ORDER BY amount DESC", args).fetchall()
    by_product = db.execute(
        "SELECT i.id, i.sku, i.name, SUM(l.qty) ordered, SUM(MIN(l.qty_received, l.qty)) received,"
        " COALESCE(SUM(l.net_amount + l.tax_amount),0) amount FROM document_lines l JOIN documents d ON d.id=l.document_id"
        f" JOIN contacts c ON c.id=d.contact_id JOIN items i ON i.id=l.item_id WHERE {PO_WHERE}"
        f" AND d.date BETWEEN ? AND ? {live} GROUP BY i.id ORDER BY amount DESC", args).fetchall()
    by_month = db.execute(
        f"SELECT substr(d.date,1,7) month, COUNT(*) orders, COALESCE(SUM(d.total),0) amount {base} {live}"
        " GROUP BY month ORDER BY month", args).fetchall()
    return dict(by_status=by_status, totals=totals, by_supplier=by_supplier, by_product=by_product, by_month=by_month)


def _period(with_key=False):
    """The report's dates: ?from=&to= (its CSV links), else Reports' shared range (?p= or ?start=&end=, This month)."""
    a = request.args
    if a.get("from") or a.get("to"):
        today = date.today()
        since = a.get("from") or (today - timedelta(days=89)).isoformat()
        until = a.get("to") or today.isoformat()
        if since > until:
            since, until = until, since
        key = "custom"
    else:
        from .pos_reports import chosen_period
        from .pos_more_reports import _default
        since, until, key = chosen_period(get_db(), _default(a))
    return (since, until, key) if with_key else (since, until)


@bp.route("/purchases/report")
def purchase_report():
    db = get_db()
    since, until, key = _period(with_key=True)
    from .pos_reports import PRESETS
    return render_template("pos/purchases_report.html", r=report_data(db, since, until), since=since, until=until,
                           statuses=STATUSES, badge=BADGE, preset=key, presets=PRESETS)


@bp.route("/purchases/report/<kind>.csv")
def purchase_report_csv(kind):
    db = get_db()
    since, until = _period()
    r = report_data(db, since, until)
    out = io.StringIO()
    w = csv.writer(out)
    money = lambda c: f"{(c or 0) / 100:.2f}"   # noqa: E731
    if kind == "suppliers":
        w.writerow(["Supplier", "Orders", "Open orders", "Amount"])
        for x in r["by_supplier"]:
            w.writerow([x["name"], x["orders"], x["open_orders"], money(x["amount"])])
    elif kind == "products":
        w.writerow(["SKU", "Product", "Ordered", "Received", "Amount"])
        for x in r["by_product"]:
            w.writerow([x["sku"], x["name"], f"{x['ordered']:g}", f"{x['received']:g}", money(x["amount"])])
    elif kind == "months":
        w.writerow(["Month", "Orders", "Amount"])
        for x in r["by_month"]:
            w.writerow([x["month"], x["orders"], money(x["amount"])])
    elif kind == "orders":
        w.writerow(["Number", "Date", "Supplier", "Status", "Expected", "Total"])
        for x in db.execute(f"SELECT d.number, d.date, c.name, {STATE_SQL} s, d.expected_date, d.total FROM documents d"
                            f" JOIN contacts c ON c.id=d.contact_id WHERE {PO_WHERE} AND d.date BETWEEN ? AND ?"
                            " ORDER BY d.date, d.id", (since, until)):
            w.writerow([x["number"], x["date"], x["name"], STATUS_LABEL[x["s"]], x["expected_date"] or "", money(x["total"])])
    else:
        abort(404)
    return Response("﻿" + out.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="Purchases {kind} {since} to {until}.csv"'})
