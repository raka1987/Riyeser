"""Sales (quotes, orders, invoices, receipts) and Purchases (quotes, orders, bills, payments)."""
import json
from datetime import date

from flask import Blueprint, render_template, request, redirect, url_for, flash, abort, g, Response

from ..db import get_db, to_cents, linked, audit
from ..countries import labels
from .. import pdf as pdfmod
from ..ledger import save_document, convert_document, void_document, record_payment, void_payment, add_days, \
    PostingError, credits_for, apply_credit, refund_credit, credit_available
from . import lookups, opt_int, opt_float, form_lines, guarded, once

bp = Blueprint("documents", __name__)

LABELS = {
    "sale": dict(title="Sales", contact="Customer", kind="customer", doc="Invoice", pay="Receive Payment"),
    "purchase": dict(title="Purchases", contact="Supplier", kind="supplier", doc="Bill", pay="Pay Bills"),
}


def freight_account(db):
    """Freight charged to the customer: its own box at the foot of quotes and invoices (the owner: freight changes every
    time, so it isn't a product). It is kept as a line on this account (Freight Collected), so it carries from a quote
    to its invoice and reports apart from sales. None when the chart has no such income account."""
    return db.execute("SELECT id, tax_code_id FROM accounts WHERE active=1 AND type='income' AND"
                      " (code='4-3000' OR lower(name) LIKE '%freight%') ORDER BY code='4-3000' DESC, code LIMIT 1"
                      ).fetchone()


def ensure_freight_account(db):
    """Shipping / freight on a quote or invoice (owner, 8 Dec 2026: "if we are importing there should be an option to
    add shipping or freight"): the income account it's kept on, made the first time when the chart has none."""
    fa = freight_account(db)
    if fa is not None:
        return fa
    code, n = "4-3000", 3000
    while db.execute("SELECT 1 FROM accounts WHERE code=?", (code,)).fetchone():
        n += 10
        code = f"4-{n}"
    try:
        tax = db.execute("SELECT tax_code_id FROM accounts WHERE id=?", (linked(db, "default_income"),)).fetchone()
    except ValueError:
        tax = None
    db.execute("INSERT INTO accounts (code, name, type, tax_code_id, description) VALUES (?,?,?,?,?)",
               (code, "Freight & Shipping Collected", "income", tax["tax_code_id"] if tax else None,
                "Shipping and freight charged to customers"))
    db.commit()
    return freight_account(db)


def _line_accounts(accounts, side, lines, default_account):
    """A sale's lines go to Sales and Services accounts only, as on the product form (the owner: the other accounts don't
    relate to sales; freight has its own box); an account a line already uses, or the default, stays in the list.
    Purchases keep every account."""
    if side != "sale":
        return accounts
    keep = {l["account_id"] for l in (lines or [])} | {default_account}
    sales = [a for a in accounts if a["type"] == "income" and any(w in (a["name"] or "").lower() for w in ("sale", "service"))]
    if not sales:   # accounts renamed: every income account
        sales = [a for a in accounts if a["type"] == "income"]
    ids = {a["id"] for a in sales} | keep
    return [a for a in accounts if a["id"] in ids]


def _side(side):
    if side not in LABELS:
        abort(404)
    return LABELS[side]


DOC_STATUS = {
    "open": [("overdue", "Overdue"), ("not_due", "Not yet due")],
    "all": [("open", "Open"), ("overdue", "Overdue"), ("paid", "Paid"), ("void", "Void"), ("quote", "Quote"),
            ("order", "Order")],
}
_DOC_STATUS_SQL = {
    "overdue": (" AND status='open' AND due_date < ?", True), "not_due": (" AND (due_date IS NULL OR due_date >= ?)", True),
    "open": (" AND status='open'", False), "paid": (" AND status='paid'", False), "void": (" AND status='void'", False),
    "quote": (" AND status='quote'", False), "order": (" AND status='order'", False),
}


def _doc_status_sql(v, today):
    sql, dated = _DOC_STATUS_SQL[v]
    return sql, ([today] if dated else [])


def register_spec(side, status):
    """The Sales / Purchases register as a sortable, filterable list (riyeser/listing.py)."""
    from ..listing import ListSpec, Col, Choice
    L = LABELS[side]
    due = "Valid until" if side == "sale" and status == "quote" else "Due"
    choices = [Choice("st", "Status", DOC_STATUS[status], where=_doc_status_sql)] if status in DOC_STATUS else []
    return ListSpec(f"docs:{side}:{status}", [
        Col("number", "Number", "code"), Col("date", "Date", "date"), Col("cname", L["contact"]),
        Col("reference", "Reference"), Col("due_on", due, "date"), Col("status", "Status"),
        Col("total", "Total", "num"), Col("balance", "Balance due", "num")],
        sort="date", dir="desc", date_col="date", search=("number", "cname", "reference"),
        search_hint=f"Number, {L['contact'].lower()} or reference", choices=choices, noun="documents")


@bp.route("/<side>/list")
def index(side):
    L = _side(side)
    db = get_db()
    status = request.args.get("status", "open")
    from ..edition import is_invoices_app
    if side == "sale" and is_invoices_app():
        # Riyeser Invoices (owner, 8 Dec 2026): Quotes and Invoices are two screens with only the tabs that belong
        if status == "quote":
            return redirect(url_for("inv_tools.quotes", q=request.args.get("q") or None))
        return redirect(url_for("inv_tools.invoices", tab={"paid": "paid", "void": "all", "all": "all"}.get(status, "unpaid"),
                                q=request.args.get("q") or None))
    if status not in ("open", "quote", "order", "paid", "void", "all"):
        status = "open"
    sql = ("SELECT d.*, c.name cname, (SELECT SUM(qty_received) FROM document_lines x WHERE x.document_id=d.id) recv,"
           " CASE WHEN d.status='open' THEN d.total-d.amount_paid ELSE 0 END balance,"
           " CASE WHEN d.status='quote' AND d.side='sale' THEN d.valid_until ELSE d.due_date END due_on"
           " FROM documents d JOIN contacts c ON c.id=d.contact_id WHERE d.side=?")
    p = [side]
    if status != "all":
        sql += " AND d.status=?"; p.append(status)
    if status == "order":
        sql += " AND d.received_at IS NULL"  # a purchase order that's all in (or closed) is finished: see All
    qs = request.args.get("qs", "") if side == "sale" and status == "quote" else ""
    if qs:
        from .quotes import filter_sql
        more, args = filter_sql(qs, date.today().isoformat())
        sql += more; p += args
    from ..listing import from_request
    lst = from_request(register_spec(side, status), keep=dict(status=status, qs=qs))
    rows = lst.fetch(db, sql, p, sums=("total", "balance"))
    from .quotes import FILTERS
    return render_template("documents/index.html", rows=rows, side=side, L=L, status=status, q=lst.q, lst=lst,
                           today=date.today().isoformat(), qs=qs, quote_filters=FILTERS)


@bp.route("/<side>/new", methods=["GET", "POST"])
@bp.route("/<side>/<int:doc_id>/edit", methods=["GET", "POST"])
def edit(side, doc_id=None):
    L = _side(side)
    db = get_db()
    if request.method == "POST":
        return _save(side, doc_id)
    doc = lines = None
    if doc_id:
        doc = db.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
        if doc is None:
            abort(404)   # no such document (deleted, another company file, or an old link): not an error page
        if doc["status"] not in ("quote", "order"):
            flash("Posted documents can't be edited. Void and re-enter instead.", "error")
            return redirect(url_for("documents.view", doc_id=doc_id))
        from .receiving import received_any
        if received_any(db, doc_id) or doc["received_at"]:
            flash("Goods have already been received on this order, so it can't be changed. Receive the rest, or "
                  "close it and make a new order.", "error")
            return redirect(url_for("documents.view", doc_id=doc_id))
        lines = db.execute("SELECT * FROM document_lines WHERE document_id=?", (doc_id,)).fetchall()
    fa = ensure_freight_account(db) if side == "sale" else None
    freight = None
    if fa:
        freight = dict(account_id=fa["id"], tax_code_id=fa["tax_code_id"], amount=0)
        mine = [l for l in (lines or []) if l["account_id"] == fa["id"] and not l["item_id"]]
        if mine:
            freight.update(amount=sum(round(l["qty"] * l["unit_price"]) for l in mine), tax_code_id=mine[0]["tax_code_id"])
            lines = [l for l in lines if l not in mine]
    contacts = db.execute("SELECT * FROM contacts WHERE kind=? AND active=1 ORDER BY name", (L["kind"],)).fetchall()
    col = "is_sold" if side == "sale" else "is_bought"
    items = db.execute(f"SELECT * FROM items WHERE active=1 AND {col}=1 ORDER BY sku").fetchall()
    lk = lookups(db)
    item_json = {i["id"]: dict(name=i["name"], price=(i["sell_price"] if side == "sale" else i["buy_price"]) / 100,
                               account=(i["income_account_id"] if side == "sale" else
                                        (i["asset_account_id"] if i["is_inventoried"] else i["expense_account_id"])),
                               tax=i["sale_tax_code_id"] if side == "sale" else i["purchase_tax_code_id"],
                               qty=i["qty_on_hand"], sku=i["sku"], codes=i["barcodes"] or "")
                 for i in items}
    contact_json = {c["id"]: dict(terms=c["terms_days"] if c["terms_days"] is not None
                                  else g.company["default_terms_days"],
                                  account=c["default_account_id"], tax=c["tax_code_id"]) for c in contacts}
    tax_json = {t["id"]: t["rate"] for t in lk["tax_codes"]}
    default_account = linked(db, "default_income" if side == "sale" else "default_expense")
    # S14: a typed line starts with the default account's tax code (GST), not "no tax", when registered for GST
    acct = db.execute("SELECT tax_code_id FROM accounts WHERE id=?", (default_account,)).fetchone()
    default_tax = acct["tax_code_id"] if acct and g.company.get("gst_registered", 1) else None
    kind = "credit" if (request.args.get("kind") == "credit" and not doc) else "invoice"
    job = None
    if request.args.get("booking") and not doc and side == "sale":
        from . import book_job   # Create invoice, from a job: its quote's lines (or the job), customer and site
        making_quote = request.args.get("status") == "quote"   # Make the quote, after a site visit
        job = (book_job.quote_preset if making_quote else book_job.invoice_preset)(db, request.args.get("booking"))
        if job is None:
            from .. import bk_local
            have = bk_local.document_of(db, request.args.get("booking"))
            if have:
                flash(f"That job is already on {have['number']}.", "ok")
                return redirect(url_for("documents.view", doc_id=have["id"]))
        else:
            base = dict(item_id=None, discount_pct=0, account_id=default_account, tax_code_id=default_tax, job_id=None)
            lines = [{**base, **{k: v for k, v in l.items() if v is not None}} for l in job["lines"]] or None
    copied = None
    src_id = opt_int(request.args.get("clone") or request.args.get("from"))
    if src_id and not doc and not job:
        # Zoho's Clone (a new document with the same customer and lines) and Create credit note (from an invoice)
        src = db.execute("SELECT * FROM documents WHERE id=? AND side=?", (src_id, side)).fetchone()
        if src is not None:
            lines = db.execute("SELECT * FROM document_lines WHERE document_id=? ORDER BY id", (src_id,)).fetchall()
            if fa:
                mine = [l for l in lines if l["account_id"] == fa["id"] and not l["item_id"]]
                if mine:
                    freight.update(amount=sum(round(l["qty"] * l["unit_price"]) for l in mine),
                                   tax_code_id=mine[0]["tax_code_id"])
                    lines = [l for l in lines if l not in mine]
            lines = [dict(l, qty=abs(l["qty"])) for l in lines] or None
            copied = dict(id=src["id"], number=src["number"], contact_id=src["contact_id"], notes=src["notes"],
                          date=src["date"], due_date=src["due_date"],
                          replace=bool(request.args.get("replace")) and src["status"] == "open"
                          and src["kind"] == "invoice" and not src["amount_paid"],
                          reference=src["reference"], tax_inclusive=src["tax_inclusive"],
                          credit=kind == "credit", open=src["status"] == "open" and src["kind"] == "invoice"
                          and src["total"] > src["amount_paid"])
    from .. import invoice_tools as IT
    from .. import quote_flow as QF
    qset = QF.settings(db) if side == "sale" else None
    qdet = (QF.details(db, doc_id) if doc_id else None) if side == "sale" else None
    if side == "sale" and request.args.get("callout") and not doc and not lines:
        lines = [QF.callout_line(db, default_account, default_tax)]   # New quote → Call-out fee, then parts
    if side == "sale" and not doc and job and job.get("making_quote"):
        qdet = dict(title=None, site=job.get("site"), scope=job.get("visit_notes"), deposit_pct=None)
    from ..quote_options import of as options_of
    qoptions = options_of(db, doc_id) if doc_id else []
    return render_template("documents/edit.html", copied=copied, terms=IT.TERMS, pay_modes=IT.payment_modes(db),
                           qset=qset, qdet=qdet, deposits=QF.DEPOSITS,  side=side, L=L, doc=doc, lines=lines, contacts=contacts,
                           qoptions=qoptions, freight=freight, line_accounts=_line_accounts(lk["accounts"], side, lines, default_account),
                           items=items, item_json=json.dumps(item_json), contact_json=json.dumps(contact_json),
                           tax_json=json.dumps(tax_json), default_account=default_account, default_tax=default_tax,
                           kind=kind,
                           preset_status=request.args.get("status", "open"),
                           preset_contact=(job["contact_id"] if job else copied["contact_id"] if copied
                                           else opt_int(request.args.get("contact"))),
                           preset_tax_inclusive=(copied["tax_inclusive"] if copied else None),
                           default_bank=_default_bank(db),
                           from_job=job, **lk)


@guarded
@once
def _save(side, doc_id):
    db = get_db()
    f = request.form
    kind = "credit" if f.get("kind") == "credit" else "invoice"
    header = dict(contact_id=opt_int(f.get("contact_id")), date=f["date"], due_date=f.get("due_date") or None,
                  reference=f.get("reference"), notes=f.get("notes"), tax_inclusive=bool(f.get("tax_inclusive")),
                  kind=kind)
    if not header["due_date"]:
        header["due_date"] = add_days(header["date"], g.company["default_terms_days"])
    lines = []
    for n, l in enumerate(form_lines(["item", "description", "qty", "price", "discount", "account", "tax", "job"]), 1):
        raw = (l["qty"] or "").strip()
        try:
            qty = float(raw.replace(",", "")) if raw else 1.0
        except ValueError:
            if l["item"] or l["description"].strip() or l["price"].strip():
                raise PostingError(f"Line {n}: quantity must be a number (you typed \"{raw}\").")  # S16
            qty = 1.0
        try:
            price = to_cents(l["price"])
        except ValueError:
            raise PostingError(f"Line {n}: price must be an amount (you typed \"{l['price']}\").")
        lines.append(dict(item_id=opt_int(l["item"]), description=l["description"].strip(),
                          qty=qty, unit_price=price,
                          discount_pct=opt_float(l["discount"]), account_id=opt_int(l["account"]),
                          tax_code_id=opt_int(l["tax"]), job_id=opt_int(l["job"])))
    fa = freight_account(db) if side == "sale" else None
    if fa and (f.get("freight") or "").strip():
        try:
            amount = to_cents(f.get("freight"))
        except ValueError:
            raise PostingError(f"Freight must be an amount (you typed \"{f.get('freight')}\").")
        if amount < 0:
            raise PostingError("Freight can't be below 0.")
        if amount:
            lines.append(dict(item_id=None, description="Freight", qty=1.0, unit_price=amount, discount_pct=None,
                              account_id=fa["id"], tax_code_id=opt_int(f.get("freight_tax")) or fa["tax_code_id"],
                              job_id=None))
    status = "open" if kind == "credit" else f.get("status", "open")
    if status not in ("quote", "order", "open"):
        raise ValueError("Invalid status.")
    capped_quote = False
    stock_overrides = None
    if side == "sale" and status == "open" and kind == "invoice" and _free_invoices_capped(db):
        status, capped_quote = "quote", True  # M10: the typed invoice is kept, as a quote
    if status == "open" and not f.get("amount_checked"):
        _check_big(db, side, lines, header)  # M2
    if side == "sale" and status == "open" and kind == "invoice":
        _check_free_invoices(db)
        from ..ledger import check_stock, StockShort
        try:
            check_stock(db, lines, bool(f.get("sell_anyway")))  # S40: tick "Sell anyway" to go below 0
        except StockShort as e:
            # 2.13.0: below zero only by an administrator who ticks "Sell anyway" and gives a reason (recorded)
            why = (f.get("sell_anyway_reason") or "").strip()[:120]
            if not e.shorts or g.user["role"] != "admin" or not f.get("sell_anyway") or not why:
                raise StockShort(str(e) + ("" if not e.shorts or g.user["role"] != "admin" else
                                           " To go ahead, tick Sell anyway and give a reason."),
                                 e.confirm, e.shorts) from None
            stock_overrides = e.shorts, why
    replacing = None
    if side == "sale" and kind == "invoice" and status == "open" and opt_int(f.get("replace")) and not doc_id:
        # Edit invoice (Riyeser Invoices): the old one is voided and the new one takes its number
        replacing = db.execute("SELECT * FROM documents WHERE id=? AND side='sale' AND kind='invoice'",
                               (opt_int(f.get("replace")),)).fetchone()
        if replacing is None or replacing["status"] != "open" or replacing["amount_paid"]:
            raise PostingError("That invoice can't be changed now (it's paid, part paid or void). Make a credit note "
                               "instead.")
        void_document(db, replacing["id"])
        db.execute("UPDATE documents SET number=? WHERE id=?", (f"{replacing['number']} (replaced)", replacing["id"]))
        header["number"] = replacing["number"]
    was_quote = doc_id and db.execute("SELECT status FROM documents WHERE id=?", (doc_id,)).fetchone()["status"] == "quote"
    from . import quotes
    if doc_id and status != "quote":
        quotes.check_convertible(db, doc_id)
        from .receiving import received_any
        if received_any(db, doc_id):
            raise PostingError("Goods have already been received on this order, so it can't be changed.")
    if was_quote and status != "quote":
        # S35: the quote keeps what was quoted; the order / invoice is a new document linked to it
        save_document(db, side, header, lines, "quote", doc_id)
        did = convert_document(db, doc_id, status)
        quotes.after_convert(db, doc_id, did)
    else:
        did = save_document(db, side, header, lines, status, doc_id)
        if side == "sale" and status == "quote" and doc_id:
            from ..quote_options import sync_from_document
            sync_from_document(db, did)   # a quote with options: the option on it takes the edited lines
    if side == "sale" and (status == "quote" or was_quote):
        quotes.set_valid_until(db, doc_id if was_quote else did, f.get("valid_until"), header["date"])
    if side == "sale" and status == "quote" and kind == "invoice" and "job_title" in f:
        from .. import quote_flow as QF
        QF.save_details(db, did, f)   # what the job is, the site, the scope and the deposit asked
    if replacing is not None:
        old = replacing["id"]
        from .. import invoice_tools as IT, quote_flow as QF
        IT.ensure_tables(db)
        QF.ensure_tables(db)
        db.execute("UPDATE documents SET converted_to=? WHERE converted_to=?", (did, old))
        db.execute("UPDATE quote_details SET document_id=? WHERE document_id=?", (did, old))
        db.execute("UPDATE invoice_extras SET document_id=? WHERE document_id=?", (did, old))
        db.execute("UPDATE recurring_runs SET document_id=? WHERE document_id=?", (did, old))
        try:
            db.execute("UPDATE bk2_conversions SET document_id=? WHERE document_id=?", (did, old))
        except Exception:   # noqa: BLE001 - no Bookings tables in this file
            pass
        audit(db, "invoice_replaced", f"{replacing['number']}: changed (old copy voided)")
    doc = db.execute("SELECT number, tax_total FROM documents WHERE id=?", (did,)).fetchone()
    if stock_overrides:
        from ..stock_policy import record
        record(db, stock_overrides[0], None, stock_overrides[1], "Invoice", doc["number"], g.user["id"], g.user["id"])
    if capped_quote:
        from .. import plan as P
        flash(f"{P.capped_message(_plan_product())} Your invoice is saved as quote {doc['number']}: convert it to an invoice "
              "once the licence is in.", "warn")
        return redirect(url_for("documents.view", doc_id=did))
    if f.get("booking") and side == "sale":
        from . import book_job
        ref = book_job.after_invoice_saved(db, f.get("booking"), did)
        if ref:
            flash(f"{doc['number']} is linked to booking {ref}: the calendar shows the job as invoiced.", "ok")
    flash(f"{doc['number']} saved.", "ok")
    if side == "sale" and kind == "invoice" and status == "open" and not doc["tax_total"] \
            and g.company.get("gst_registered", 1):
        tl = labels(g.company)
        flash(f"{doc['number']} has no {tl['word']} on it. If it should, void it and enter it again with the "
              f"{tl['tax']} tax code.", "warn")  # S14
    if side == "sale" and opt_int(f.get("draft_id")):
        from .. import quote_flow as QF
        QF.drop_draft(db, opt_int(f.get("draft_id")))   # saved for real: the draft has done its job
    if side == "sale" and status == "open":
        _after_save_extras(db, f, did, kind, header)
        from .. import invoice_tools as IT
        IT.keep_issued_pdf(db, did)   # the PDF as issued (handoff P0-06)
    if status == "open":
        _auto_pdf(db, did)
    if side == "sale" and f.get("then") == "send" and status in ("open", "quote"):
        # Save and send (like Zoho): email it to the customer with its PDF straight away
        try:
            flash(send_document(db, did), "ok")
        except (ValueError, OSError) as e:
            flash(f"{doc['number']} is saved, but it wasn't emailed: {e}", "warn")
    return redirect(url_for("documents.view", doc_id=did))


def _default_bank(db):
    try:
        return linked(db, "default_bank")
    except ValueError:
        return None


def _after_save_extras(db, f, did, kind, header):
    """Zoho's "I have received the payment" on a new invoice, and a credit note made from an invoice being used
    on that invoice straight away."""
    doc = db.execute("SELECT * FROM documents WHERE id=?", (did,)).fetchone()
    if kind == "credit" and opt_int(f.get("apply_to")):
        inv = db.execute("SELECT * FROM documents WHERE id=? AND contact_id=? AND status='open' AND kind='invoice'",
                         (opt_int(f.get("apply_to")), doc["contact_id"])).fetchone()
        if inv is not None:
            amount = min(credit_available(doc), inv["total"] - inv["amount_paid"])
            if amount > 0:
                apply_credit(db, did, inv["id"], amount, header["date"])
                flash(f"{doc['number']} is used on {inv['number']}: {pdfmod.fmt_money(amount)} off what's owed.", "ok")
    elif kind == "invoice" and f.get("paid_now") and doc["total"] > doc["amount_paid"]:
        bank = opt_int(f.get("paid_bank")) or _default_bank(db)
        if not bank:
            raise PostingError("Choose where the money went.")
        record_payment(db, "in", doc["contact_id"], bank, f.get("paid_date") or header["date"],
                       [(did, doc["total"] - doc["amount_paid"])], f.get("paid_reference") or None,
                       f.get("paid_mode") or None)
        flash(f"{doc['number']} is marked paid.", "ok")


@bp.route("/document/<int:doc_id>")
def view(doc_id):
    db = get_db()
    doc = db.execute("SELECT d.*, c.name cname, c.address caddress, c.abn cabn, c.email cemail FROM documents d"
                     " JOIN contacts c ON c.id=d.contact_id WHERE d.id=?", (doc_id,)).fetchone()
    if not doc:
        abort(404)
    lines = db.execute("SELECT l.*, a.code acode, t.code tcode, i.sku, j.code jcode FROM document_lines l"
                       " LEFT JOIN accounts a ON a.id=l.account_id LEFT JOIN tax_codes t ON t.id=l.tax_code_id"
                       " LEFT JOIN items i ON i.id=l.item_id LEFT JOIN jobs j ON j.id=l.job_id"
                       " WHERE l.document_id=? ORDER BY l.id", (doc_id,)).fetchall()
    pays = db.execute("SELECT p.*, a.amount alloc FROM payment_allocations a JOIN payments p ON p.id=a.payment_id"
                      " WHERE a.document_id=? ORDER BY p.date", (doc_id,)).fetchall()
    if request.args.get("pdf") == "issued":
        from .. import invoice_tools as IT
        kept = IT.issued_pdf(db, doc_id) or abort(404)
        return Response(bytes(kept["pdf"]), mimetype="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="{kept["name"]}"'})
    if request.args.get("pdf"):
        name, _ = pdfmod.document_filename(db, doc_id)
        return Response(pdfmod.document_pdf(db, doc_id), mimetype="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="{name}"'})
    tpl = "documents/print.html" if request.args.get("print") else "documents/view.html"
    from . import quotes, receiving
    from .. import perms
    from ..quote_options import of as options_of
    extra = dict(qstate=quotes.state(doc), sources=quotes.SOURCES, qoptions=options_of(db, doc_id))
    if extra["qstate"]:
        extra["bookings_on"] = quotes.uses_bookings(db) and perms.can("bookings", perms.EDIT)
        extra["job"] = db.execute("SELECT id FROM booking_jobs WHERE id=?", (doc["booking_job_id"],)).fetchone() \
            if doc["booking_job_id"] else None
    if doc["side"] == "purchase" and doc["status"] == "order":
        extra["rcv"] = receiving.receiving_status(db, doc)
    if doc["side"] == "sale" and doc["status"] == "quote":
        from .estimate import estimate_for_document
        extra["estimate"] = estimate_for_document(db, doc_id)
        if extra["estimate"]:
            from ..measure.licence import status as est_status
            st = est_status()   # only while Estimate is on this business's plan, or its trial has started here
            extra["estimate_link"] = st.get("mode") == "licensed" or (st.get("mode") == "trial" and st.get("started", True))
    if doc["source_document_id"]:
        extra["source_doc"] = db.execute("SELECT id, number FROM documents WHERE id=?",
                                         (doc["source_document_id"],)).fetchone()
    from .. import setup_templates as ST
    extra["doc_title"] = ST.title_for(ST.for_document(db, doc), doc, pdfmod.doc_title(doc, g.company)) + \
        (" (VOID)" if doc["status"] == "void" else "")
    if doc["side"] == "sale":
        from .. import invoice_tools as IT
        from .. import quote_flow as QF
        extra["ix"] = IT.extras(db, doc_id)
        extra["qdet"] = QF.details(db, doc_id)
        from ..edition import is_invoices_app
        if doc["status"] == "open" and doc["kind"] == "invoice" and extra["qdet"] and extra["qdet"].get("deposit_pct"):
            dep = QF.deposit_amount(doc, extra["qdet"])   # owner: "once invoicing starts we can then charge deposits"
            if doc["amount_paid"] < dep:
                extra["deposit_due"] = dict(pct=f"{extra['qdet']['deposit_pct']:g}", amount=dep - doc["amount_paid"])
        if doc["status"] == "quote" and is_invoices_app():
            # Riyeser Invoices: the quote's progress and the customer's answer → the invoice (riyeser/quote_flow.py)
            det = extra["qdet"] or {}
            inv = db.execute("SELECT number FROM documents WHERE id=?", (doc["converted_to"],)).fetchone() \
                if doc["converted_to"] else None
            extra["qflow"] = dict(
                stage=QF.stage(doc, extra["ix"]), history=QF.history(db, doc), job=QF.booking_of(db, doc_id),
                deposit=QF.deposit_amount(doc, det), deposit_pct=f"{det.get('deposit_pct') or 0:g}",
                invoice_number=inv["number"] if inv else None,
                waiting=(date.today() - date.fromisoformat(extra["ix"]["sent_at"][:10])).days if extra["ix"]["sent_at"] else 0,
                can_book=perms.can("bookings", perms.EDIT))
        extra["recurring"] = IT.profile_of_source(db, doc_id)
        extra["made_by"] = IT.made_by_profile(db, doc_id)
        if extra["ix"]["written_off_by"]:
            extra["wo_doc"] = db.execute("SELECT id, number FROM documents WHERE id=?",
                                         (extra["ix"]["written_off_by"],)).fetchone()
    try:   # what was emailed about it, and whether it went (handoff P0-03)
        from .. import mailer
        mailer.ensure(db)
        extra["emails"] = mailer.history(db, ("document", "reminder"), doc_id)
    except Exception:  # noqa: BLE001 - no email table yet
        extra["emails"] = []
    if doc["side"] == "sale" and doc["status"] in ("open", "paid", "void") and doc["kind"] in ("invoice", "credit"):
        from .. import invoice_tools as IT
        kept = IT.issued_pdf(db, doc_id)
        extra["issued_at"] = kept["created_at"] if kept else None
    extra["footer_kind"] = pdfmod.footer_kind(doc)   # the business's footer note for this kind of document
    return render_template(tpl, doc=doc, lines=lines, pays=pays, L=LABELS[doc["side"]], **extra)


@bp.route("/document/<int:doc_id>/convert", methods=["POST"])
@guarded
def convert(doc_id):
    db = get_db()
    to = request.form.get("to", "open")
    doc = db.execute("SELECT side FROM documents WHERE id=?", (doc_id,)).fetchone()
    if doc and doc["side"] == "sale" and to == "open":
        _check_free_invoices(db)
    from . import quotes
    from .receiving import received_any
    quotes.check_convertible(db, doc_id)
    if received_any(db, doc_id):
        raise PostingError("Part of this order has already been received. Use \"Receive goods\" for the rest.")
    choice, ask = rate_choice(db, doc_id, request.form, url_for("documents.convert", doc_id=doc_id), {"to": to})
    if ask:
        return ask   # the tax rate changed since this quote: the panel first, nothing created yet
    new = convert_document(db, doc_id, to, choice)
    quotes.after_convert(db, doc_id, new)
    audit_rate_choice(db, doc_id, new, choice)
    num = db.execute("SELECT number FROM documents WHERE id=?", (new,)).fetchone()["number"]
    flash(f"Converted: {num}." + (" The quote is kept as it was." if new != doc_id else ""), "ok")
    if to == "open":
        _auto_pdf(db, new)
    return redirect(url_for("documents.view", doc_id=new))


def rate_choice(db, quote_id, form, action, hidden):
    """(choice, None) when the quote's tax codes are unchanged or the panel was answered; (None, page) when the panel
    must be shown first ("The GST rate has changed since this quote"). riyeser/rate_change.py."""
    from .. import rate_change as RC
    q = db.execute("SELECT * FROM documents WHERE id=?", (quote_id,)).fetchone()
    if not q or q["status"] != "quote" or q["converted_to"]:
        return None, None
    p = RC.panel(db, quote_id)
    if not p:
        return None, None
    choice = RC.choice_from(form)
    if choice:
        return choice, None
    return None, render_template("documents/rate_change.html", p=p, q=q, action=action, hidden=hidden)


def audit_rate_choice(db, quote_id, new_id, choice):
    if not choice:
        return
    from ..countries import labels, request_money
    q = db.execute("SELECT number FROM documents WHERE id=?", (quote_id,)).fetchone()
    n = db.execute("SELECT number, total FROM documents WHERE id=?", (new_id,)).fetchone()
    tax = labels(g.company or {})["tax"]
    audit(db, "quote_rate_choice", f"{q['number']} -> {n['number']}: the {tax} rate changed since the quote; "
          + {"add": "used the current rate and added the extra " + tax, "same_total": "used the current rate and kept "
             "the customer's total the same", "keep": "kept the quoted rate"}[choice]
          + f" (invoice total {request_money(n['total'])}).")


def free_invoices_apply():
    """Riyeser Invoices and Accounting Basics (and Plus once its trial has ended without a licence): new invoices need
    the licence once the 90-day trial is over (pricing v4: Invoices and Basics are in the Pro Tools plan)."""
    from ..edition import is_invoices_app
    if is_invoices_app():
        return True
    c = g.get("company") or {}
    return c.get("edition") == "basic" or bool(c.get("plus_locked"))


def _free_invoices_capped(db):
    from .. import plan as P
    return free_invoices_apply() and P.plan(db, _plan_product())["locked"]


def _plan_product():
    from ..edition import is_invoices_app
    return "invoices" if is_invoices_app() else "basic"


BIG_FLOOR = 1_000_000_00  # $1,000,000


def _check_big(db, side, lines, header):
    """M2: an amount far above the business's usual ones is checked first (a slip of the keyboard)."""
    from ..ledger import calc_line
    total = sum(abs(calc_line(l["qty"], l["unit_price"], l["discount_pct"], 0, False)[0]) for l in lines)
    top = db.execute("SELECT MAX(ABS(total)) FROM documents WHERE side=? AND status IN ('open','paid')",
                     (side,)).fetchone()[0] or 0
    if total > max(top * 10, BIG_FLOOR):
        raise PostingError(f"{pdfmod.fmt_money(total)} is far more than this business's usual amounts. Check it, then "
                           "tick \"Amount checked\" and save again.")


def _check_free_invoices(db):
    from .. import plan as P
    if free_invoices_apply() and P.plan(db, _plan_product())["locked"]:
        raise PostingError(P.capped_message(_plan_product()) + " Quotes can still be saved.")


def _auto_pdf(db, doc_id):
    if g.company["auto_pdf"]:
        try:
            path = pdfmod.save_document_pdf(db, doc_id)
            flash(f"PDF saved to {path}", "ok")
        except OSError as e:
            flash(f"Saved, but the PDF could not be written to the Riyeser folder: {e}", "error")


@bp.route("/document/<int:doc_id>/save-pdf", methods=["POST"])
def save_pdf(doc_id):
    try:
        path = pdfmod.save_document_pdf(get_db(), doc_id)
        flash(f"PDF saved to {path}", "ok")
    except OSError as e:
        flash(f"Could not write the PDF: {e}", "error")
    return redirect(url_for("documents.view", doc_id=doc_id))


@bp.route("/document/<int:doc_id>/email", methods=["POST"])
@guarded
@once
def email(doc_id):
    """Email an invoice, quote or credit note with its PDF (S18)."""
    f = request.form
    flash(send_document(get_db(), doc_id, f.get("to"), f.get("subject"), f.get("message")), "ok")
    return redirect(url_for("documents.view", doc_id=doc_id))


def send_document(db, doc_id, to=None, subject=None, message=None):
    """Queue (and try to send) a document with its PDF, in the business's wording. Returns words for the person.
    Also used for recurring invoices and bulk emailing (riyeser/views/inv_tools.py)."""
    from .email import send_or_queue
    doc = db.execute("SELECT d.*, c.name cname, c.email cemail FROM documents d JOIN contacts c ON c.id=d.contact_id"
                     " WHERE d.id=?", (doc_id,)).fetchone() or abort(404)
    from .. import setup_templates as ST
    title = ST.title_for(ST.for_document(db, doc), doc, pdfmod.doc_title(doc, g.company))
    to = (to or doc["cemail"] or "").strip()
    if not to:
        raise ValueError(f"Add {doc['cname']}'s email address first (or type one in).")
    name, _ = pdfmod.document_filename(db, doc_id)
    due = doc["total"] - doc["amount_paid"]
    # the wording: Setup → Templates (Riyeser's, until the business changes it)
    key = "send_quote" if doc["status"] == "quote" else "send_credit" if doc["kind"] in ("credit", "payment_credit") \
        else "send_invoice"
    values = dict(customer=doc["cname"], title=title, number=doc["number"], company=g.company["name"],
                  amount=pdfmod.fmt_money(abs(due) if doc["status"] == "open" else abs(doc["total"])),
                  due_date=doc["due_date"] if doc["status"] == "open" and due > 0 and doc["kind"] == "invoice" else "",
                  valid_until=doc["valid_until"] if doc["status"] == "quote" else "")
    subject_t, body_t, _ = ST.email(db, key)
    body = message or ST.fill(body_t, values)
    msg = send_or_queue(db, to, subject or ST.fill(subject_t, values),
                        body, (name, pdfmod.document_pdf(db, doc_id)), "document", doc_id)
    return msg   # "Sent" is set when the mail server takes it (riyeser/mailer.py), not when it's queued


@bp.route("/document/<int:doc_id>/void", methods=["POST"])
@guarded
def void(doc_id):
    void_document(get_db(), doc_id)
    from .receiving import undo_receipt
    undo_receipt(get_db(), doc_id)  # a bill from a purchase order: those goods are "still to come" again
    flash("Document voided and reversed in the ledger.", "ok")
    return redirect(url_for("documents.view", doc_id=doc_id))


@bp.route("/document/<int:doc_id>/delete", methods=["POST"])
@guarded
def delete(doc_id):
    db = get_db()
    doc = db.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
    if doc["status"] not in ("quote", "order"):
        raise ValueError("Only quotes and orders can be deleted.")
    from .receiving import received_any
    if received_any(db, doc_id):
        raise ValueError("Goods have been received on this order, so it's kept. Close it instead if nothing more is "
                         "coming.")
    db.execute("UPDATE documents SET source_document_id=NULL WHERE source_document_id=?", (doc_id,))
    db.execute("DELETE FROM documents WHERE id=?", (doc_id,))
    flash(f"{doc['number']} deleted.", "ok")
    return redirect(url_for("documents.index", side=doc["side"], status=doc["status"]))


# ------------------------------------------------------------------ payments
@bp.route("/<side>/pay", methods=["GET", "POST"])
def pay(side):
    L = _side(side)
    db = get_db()
    if request.method == "POST":
        return _save_payment(side)
    cid = opt_int(request.args.get("contact"))
    # every active customer: a deposit or prepayment can come before any invoice (S43)
    contacts = db.execute("SELECT * FROM contacts WHERE kind=? AND active=1 ORDER BY name", (L["kind"],)).fetchall()
    docs, credits = [], []
    if cid:
        docs = db.execute("SELECT * FROM documents WHERE side=? AND contact_id=? AND status='open' AND kind='invoice'"
                          " ORDER BY due_date", (side, cid)).fetchall()
        credits = [dict(c, available=credit_available(c)) for c in credits_for(db, cid, side)]
    from .. import invoice_tools as IT
    return render_template("documents/pay.html", side=side, L=L, contacts=contacts, cid=cid, docs=docs,
                           pay_modes=IT.payment_modes(db) if side == "sale" else [],
                           credits=credits, default_bank=linked(db, "default_bank"), **lookups(db))


@guarded
@once
def _save_payment(side):
    db = get_db()
    f = request.form
    allocs = [(int(k[6:]), to_cents(v)) for k, v in f.items() if k.startswith("alloc_") and v.strip()]
    if not f.get("date_ok"):  # M17
        for d_id, _a in allocs:
            d = db.execute("SELECT number, date FROM documents WHERE id=?", (d_id,)).fetchone()
            if d and f["date"] < d["date"]:
                raise PostingError(f"{f['date']} is before the date of {d['number']} ({d['date']}). Check the date, "
                                   "or tick \"Save anyway\".")
    amount = to_cents(f["amount"]) if (f.get("amount") or "").strip() else None
    memo = " · ".join(x for x in ((f.get("paid_by") or "").strip()[:40], (f.get("memo") or "").strip()) if x) or None
    pid = record_payment(db, "in" if side == "sale" else "out", int(f["contact_id"]), int(f["bank_account_id"]),
                         f["date"], allocs, f.get("reference"), memo, amount=amount)
    extra = db.execute("SELECT number, total FROM documents WHERE payment_id=? AND kind='payment_credit'",
                       (pid,)).fetchone()
    flash("Payment recorded." + (f" {pdfmod.fmt_money(-extra['total'])} is kept as credit ({extra['number']}): use it on "
                                 f"a later {LABELS[side]['doc'].lower()} or refund it." if extra else ""), "ok")
    return redirect(url_for("documents.payments", side=side, hl=pid))


@bp.route("/credit/<int:cid>/apply", methods=["POST"])
@guarded
@once
def credit_apply(cid):
    db = get_db()
    cr = db.execute("SELECT * FROM documents WHERE id=?", (cid,)).fetchone() or abort(404)
    apply_credit(db, cid, opt_int(request.form.get("document_id")), to_cents(request.form.get("amount")),
                 request.form.get("date") or None)
    flash("Credit applied.", "ok")
    return redirect(url_for("documents.pay", side=cr["side"], contact=cr["contact_id"]))


@bp.route("/credit/<int:cid>/refund", methods=["POST"])
@guarded
@once
def credit_refund(cid):
    db = get_db()
    cr = db.execute("SELECT * FROM documents WHERE id=?", (cid,)).fetchone() or abort(404)
    f = request.form
    refund_credit(db, cid, int(f["bank_account_id"]), f.get("date") or date.today().isoformat(), to_cents(f.get("amount")),
                  f.get("reference"))
    flash("Refund recorded.", "ok")
    return redirect(url_for("documents.pay", side=cr["side"], contact=cr["contact_id"]))


@bp.route("/<side>/payments")
def payments(side):
    L = _side(side)
    db = get_db()
    from ..listing import ListSpec, Col, Choice, from_request
    banks = [(str(r["id"]), r["name"]) for r in db.execute("SELECT id, name FROM accounts WHERE is_bank=1 ORDER BY code")]
    spec = ListSpec(f"payments:{side}", [
        Col("date", "Date", "date"), Col("cname", L["contact"]), Col("bank", "Bank"), Col("reference", "Reference"),
        Col("memo", "Memo"), Col("amount", "Amount", "num")],
        sort="date", dir="desc", date_col="date", search=("cname", "reference", "memo"),
        search_hint=f"{L['contact']}, reference or memo", noun="payments", choices=[
            Choice("bank_id", "Bank account", banks, col="bank_account_id"),
            Choice("st", "Status", [("ok", "Not voided"), ("void", "Voided")],
                   where={"ok": (" AND voided=0", []), "void": (" AND voided=1", [])})])
    lst = from_request(spec)
    rows = lst.fetch(db, "SELECT p.*, c.name cname, a.name bank FROM payments p JOIN contacts c ON c.id=p.contact_id"
                         " JOIN accounts a ON a.id=p.bank_account_id WHERE p.direction=?",
                     ("in" if side == "sale" else "out",), sums=("CASE WHEN voided=0 THEN amount ELSE 0 END",))
    return render_template("documents/payments.html", rows=rows, side=side, L=L, hl=opt_int(request.args.get("hl")),
                           lst=lst, paid=lst.sums["CASE WHEN voided=0 THEN amount ELSE 0 END"])


@bp.route("/payment/<int:pid>/receipt")
def payment_receipt(pid):
    """A receipt (PDF) for a customer's payment, with the business's logo and details."""
    db = get_db()
    p = db.execute("SELECT p.*, c.name cname FROM payments p JOIN contacts c ON c.id=p.contact_id WHERE p.id=?",
                   (pid,)).fetchone()
    if not p or p["direction"] != "in":
        abort(404)
    name = pdfmod.safe_name(f"{p['date']} {p['cname']} Receipt {pdfmod.receipt_number(p)}") + ".pdf"
    return Response(pdfmod.receipt_pdf(db, pid), mimetype="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{name}"'})


@bp.route("/payment/<int:pid>/void", methods=["POST"])
@guarded
def payment_void(pid):
    db = get_db()
    p = db.execute("SELECT * FROM payments WHERE id=?", (pid,)).fetchone()
    void_payment(db, pid)
    flash("Payment voided.", "ok")
    return redirect(url_for("documents.payments", side="sale" if p["direction"] == "in" else "purchase"))


from . import quotes, receiving  # noqa: E402,F401  (their routes are on this blueprint)
