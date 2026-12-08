"""Invoices, the Zoho way (riyeser/invoice_tools.py): recurring invoices, automatic payment reminders, Mark as sent,
expected payment date, write off, clone, credit note from an invoice, bulk actions and export. All of it works in
Riyeser Invoices on its own (no Accounting screens)."""
import csv
import io
import zipfile
from datetime import date

from flask import Blueprint, render_template, request, redirect, url_for, flash, abort, g, Response

from .. import invoice_tools as IT
from .. import follow_rules as FR
from .. import countries as C
from .. import pdf as pdfmod
from ..db import get_db, audit
from . import guarded, once, opt_int

bp = Blueprint("inv_tools", __name__, url_prefix="/invoices")


def _money(cents):
    return C.request_money(cents)


def _date(v):
    return C.show_date(v, g.company)


def _emailer(db, doc_id):
    from .documents import send_document
    send_document(db, doc_id)


def autorun(app):
    """Called before each page: makes recurring invoices and sends automatic reminders that have fallen due, at
    most every few minutes, while someone with Sales access is using the program."""
    from .. import perms
    if request.method != "GET" or not g.get("user") or not g.get("company") or request.endpoint in (None, "static"):
        return
    if (request.endpoint or "").startswith(("pos.", "kds.", "online_api.", "auth.", "estimate.", "bk2.")):
        return
    try:
        if not perms.can("sales", perms.EDIT):
            return
    except Exception:   # noqa: BLE001
        return
    db = get_db()
    try:
        out = IT.run_due(db, g.company, _money, _date, _emailer, path=g.get("db_path") or app.config["DATABASE"])
        db.commit()
    except Exception as e:   # noqa: BLE001 - never stops a page from opening
        db.rollback()
        app.logger.warning("Recurring invoices / reminders didn't run: %s", e)
        return
    if out and out[0]:
        good = [m for m in out[0] if m[1]]
        if good:
            flash(f"{len(good)} recurring invoice{'s' if len(good) != 1 else ''} made: see Recurring invoices.", "ok")


def _doc(db, doc_id, invoice=True):
    d = db.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
    if d is None or d["side"] != "sale" or (invoice and d["kind"] != "invoice"):
        abort(404)
    return d


# ------------------------------------------------------------------ recurring
@bp.route("/recurring")
def recurring():
    db = get_db()
    return render_template("inv_tools/recurring.html", rows=IT.profiles(db), every=IT.EVERY_WORDS,
                           today=date.today().isoformat())


@bp.route("/recurring/new", methods=["GET", "POST"])
@bp.route("/recurring/<int:pid>/edit", methods=["GET", "POST"])
def recurring_edit(pid=None):
    db = get_db()
    if request.method == "POST":
        return _recurring_save(pid)
    p = IT.profile(db, pid) if pid else None
    if pid and p is None:
        abort(404)
    src_id = p["source_id"] if p else opt_int(request.args.get("from"))
    src = db.execute("SELECT d.*, c.name cname FROM documents d JOIN contacts c ON c.id=d.contact_id WHERE d.id=?",
                     (src_id,)).fetchone() if src_id else None
    invoices = [] if src else db.execute(
        "SELECT d.id, d.number, d.date, d.total, c.name cname FROM documents d JOIN contacts c ON c.id=d.contact_id"
        " WHERE d.side='sale' AND d.kind='invoice' AND d.status IN ('open','paid') ORDER BY d.date DESC, d.id DESC"
        " LIMIT 200").fetchall()
    start = p["start_date"] if p else (IT.step(date.today(), "month").isoformat() if src else date.today().isoformat())
    return render_template("inv_tools/recurring_edit.html", p=p, src=src, invoices=invoices, every=IT.EVERY,
                           start=start)


@guarded
@once
def _recurring_save(pid):
    db = get_db()
    pid = IT.save_profile(db, request.form, pid, g.user["id"] if g.get("user") else None)
    p = IT.profile(db, pid)
    audit(db, "recurring_invoice", f"{p['name']}: {IT.EVERY_WORDS[p['every']]} from {p['start_date']}")
    made = IT.run_recurring(db, emailer=_emailer)   # the first one today, if it starts today (or before)
    n = len([m for m in made if m[1]])
    flash(f"Recurring invoice \"{p['name']}\" saved." + (f" {n} invoice{'s' if n != 1 else ''} made now." if n else
          f" The next invoice is made on {_date(p['next_date'])}." if p["next_date"] else ""), "ok")
    return redirect(url_for("inv_tools.recurring_view", pid=pid))


@bp.route("/recurring/<int:pid>")
def recurring_view(pid):
    db = get_db()
    p = IT.profile(db, pid) or abort(404)
    lines = db.execute("SELECT * FROM document_lines WHERE document_id=? ORDER BY id", (p["source_id"],)).fetchall()
    return render_template("inv_tools/recurring_view.html", p=p, runs=IT.runs(db, pid), lines=lines,
                           every=IT.EVERY_WORDS)


@bp.route("/recurring/<int:pid>/active", methods=["POST"])
@guarded
def recurring_active(pid):
    db = get_db()
    p = IT.profile(db, pid) or abort(404)
    on = request.form.get("on") == "1"
    if on and not p["next_date"]:
        raise ValueError("This one has finished (its end date has passed). Edit it to give a new end date.")
    IT.set_active(db, pid, on)
    audit(db, "recurring_invoice", f"{p['name']}: {'resumed' if on else 'paused'}")
    flash(f"\"{p['name']}\" {'resumed' if on else 'paused: no invoices are made until you resume it'}.", "ok")
    return redirect(url_for("inv_tools.recurring_view", pid=pid))


@bp.route("/recurring/<int:pid>/delete", methods=["POST"])
@guarded
def recurring_delete(pid):
    db = get_db()
    p = IT.profile(db, pid) or abort(404)
    IT.delete_profile(db, pid)
    audit(db, "recurring_invoice", f"{p['name']}: deleted")
    flash(f"\"{p['name']}\" deleted. The invoices it made are kept.", "ok")
    return redirect(url_for("inv_tools.recurring"))


@bp.route("/recurring/run", methods=["POST"])
@guarded
def recurring_run():
    db = get_db()
    made = IT.run_recurring(db, emailer=_emailer)
    sent = IT.send_reminders(db, g.company, _money, _date)
    good = [m for m in made if m[1]]
    bad = [m for m in made if not m[1]]
    flash(f"{len(good)} invoice{'s' if len(good) != 1 else ''} made"
          + (f", {sent} reminder{'s' if sent != 1 else ''} queued" if sent else "") + "."
          + (" Not made: " + "; ".join(f"{n} ({why})" for n, _d, why in bad) if bad else ""), "ok" if not bad else "warn")
    if sent:
        from .. import mailer
        db.commit()
        mailer.send_pending(db)
    return redirect(url_for("inv_tools.recurring"))


# ------------------------------------------------------------------ automatic reminders
@bp.route("/reminders", methods=["GET", "POST"])
@guarded
def reminders():
    db = get_db()
    FR.ensure_tables(db)
    if request.method == "POST":
        IT.set_auto_remind(db, [k for k in IT.REMIND_RULES if request.form.get(k) == "1"])
        audit(db, "auto_reminders", ",".join(k for k, v in IT.auto_remind(db).items() if v) or "off")
        flash("Automatic reminders saved.", "ok")
        return redirect(url_for("inv_tools.reminders"))
    from .. import mailer
    cfg = FR.settings(db)
    rules = [dict(FR.RULES[k], key=k, **cfg[k]) for k in IT.REMIND_RULES]
    pending = IT.reminders_due(db)
    sent = db.execute("SELECT r.*, d.number, c.name cname FROM reminder_log r LEFT JOIN documents d ON d.id=r.document_id"
                      " LEFT JOIN contacts c ON c.id=d.contact_id ORDER BY r.sent_at DESC LIMIT 25").fetchall()
    return render_template("inv_tools/reminders.html", rules=rules, auto=IT.auto_remind(db), pending=pending,
                           sent=sent, email_on=bool(mailer.settings(db)))


@bp.route("/payment-modes", methods=["GET", "POST"])
@guarded
def payment_modes():
    db = get_db()
    if request.method == "POST":
        modes = IT.set_payment_modes(db, request.form.get("modes"))
        audit(db, "payment_modes", ", ".join(modes))
        flash("Payment modes saved.", "ok")
        return redirect(url_for("inv_tools.payment_modes"))
    return render_template("inv_tools/payment_modes.html", modes=IT.payment_modes(db))


# ------------------------------------------------------------------ one invoice
@bp.route("/document/<int:doc_id>/sent", methods=["POST"])
@guarded
def mark_sent(doc_id):
    db = get_db()
    d = _doc(db, doc_id, invoice=False)
    IT.mark_sent(db, doc_id)
    flash(f"{d['number']} is marked as sent.", "ok")
    return redirect(url_for("documents.view", doc_id=doc_id))


@bp.route("/document/<int:doc_id>/expected", methods=["POST"])
@guarded
def expected(doc_id):
    db = get_db()
    d = _doc(db, doc_id)
    day = (request.form.get("expected_pay_date") or "").strip() or None
    if day:
        try:
            date.fromisoformat(day)
        except ValueError:
            raise ValueError("That isn't a date.")
    IT.set_extra(db, doc_id, expected_pay_date=day,
                 expected_note=(request.form.get("expected_note") or "").strip()[:200] or None)
    flash(f"Expected payment date for {d['number']}: {_date(day)}." if day else "Expected payment date cleared.", "ok")
    return redirect(url_for("documents.view", doc_id=doc_id))


@bp.route("/document/<int:doc_id>/reminders", methods=["POST"])
@guarded
def reminders_toggle(doc_id):
    db = get_db()
    d = _doc(db, doc_id)
    off = request.form.get("off") == "1"
    IT.set_extra(db, doc_id, reminders_off=1 if off else 0)
    flash(f"Automatic reminders stopped for {d['number']}." if off else f"Automatic reminders on for {d['number']}.", "ok")
    return redirect(url_for("documents.view", doc_id=doc_id))


@bp.route("/document/<int:doc_id>/write-off", methods=["POST"])
@guarded
@once
def write_off(doc_id):
    db = get_db()
    d = _doc(db, doc_id)
    day = request.form.get("date") or date.today().isoformat()
    owing = d["total"] - d["amount_paid"]
    cid = IT.write_off(db, doc_id, day, (request.form.get("reason") or "").strip()[:120])
    cn = db.execute("SELECT number FROM documents WHERE id=?", (cid,)).fetchone()
    audit(db, "write_off", f"{d['number']}: {pdfmod.fmt_money(owing)} ({cn['number']})")
    flash(f"{pdfmod.fmt_money(owing)} written off {d['number']} with credit note {cn['number']} (Bad Debts).", "ok")
    return redirect(url_for("documents.view", doc_id=doc_id))


@bp.route("/document/<int:doc_id>/clone")
def clone(doc_id):
    d = _doc(get_db(), doc_id, invoice=False)
    if d["kind"] != "invoice":
        abort(404)
    st = d["status"] if d["status"] in ("quote", "order") else "open"
    return redirect(url_for("documents.edit", side="sale", clone=doc_id, status=st))


@bp.route("/document/<int:doc_id>/credit-note")
def credit_note(doc_id):
    _doc(get_db(), doc_id)
    return redirect(url_for("documents.edit", side="sale", kind="credit", **{"from": doc_id}))


# ------------------------------------------------------------------ the invoice list: bulk actions and export
@bp.route("/bulk", methods=["POST"])
@guarded
def bulk():
    db = get_db()
    ids = [int(x) for x in request.form.getlist("ids") if x.isdigit()]
    action = request.form.get("action")
    back = request.form.get("back") or url_for("documents.index", side="sale")
    if not ids:
        raise ValueError("Tick the invoices first.")
    docs = [d for d in (db.execute("SELECT d.*, c.email cemail FROM documents d JOIN contacts c ON c.id=d.contact_id"
                                   " WHERE d.id=? AND d.side='sale'", (i,)).fetchone() for i in ids) if d]
    if action == "pdf":
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
            for d in docs:
                name, _ = pdfmod.document_filename(db, d["id"])
                z.writestr(name, pdfmod.document_pdf(db, d["id"]))
        return Response(buf.getvalue(), mimetype="application/zip",
                        headers={"Content-Disposition": f'attachment; filename="Invoices-{date.today().isoformat()}.zip"'})
    if action == "sent":
        for d in docs:
            IT.mark_sent(db, d["id"])
        flash(f"{len(docs)} marked as sent.", "ok")
    elif action == "email":
        from .documents import send_document
        done, skipped = 0, []
        for d in docs:
            if not d["cemail"] or d["status"] == "void":
                skipped.append(d["number"])
                continue
            send_document(db, d["id"])
            done += 1
        flash(f"{done} emailed." + (f" Not emailed (no email address, or void): {', '.join(skipped)}." if skipped else ""),
              "ok" if not skipped else "warn")
    elif action in ("remind_off", "remind_on"):
        for d in docs:
            if d["kind"] == "invoice":
                IT.set_extra(db, d["id"], reminders_off=1 if action == "remind_off" else 0)
        flash(f"Automatic reminders {'stopped' if action == 'remind_off' else 'on'} for {len(docs)} invoice"
              f"{'s' if len(docs) != 1 else ''}.", "ok")
    else:
        raise ValueError("Choose what to do with the ticked invoices.")
    return redirect(back)


@bp.route("/export.csv")
def export():
    db = get_db()
    tab = request.args.get("tab")
    if tab in dict(QF.INV_TABS):
        return _export_tab(db, tab, (request.args.get("q") or "").strip()[:80])
    status = request.args.get("status", "all")
    sql = ("SELECT d.number, d.date, d.due_date, c.name customer, d.reference, d.status, d.kind, d.subtotal, d.tax_total,"
           " d.total, d.amount_paid, x.sent_at, x.expected_pay_date FROM documents d JOIN contacts c ON c.id=d.contact_id"
           " LEFT JOIN invoice_extras x ON x.document_id=d.id WHERE d.side='sale'")
    IT.ensure_tables(db)
    p = []
    if status in ("open", "quote", "order", "paid", "void"):
        sql += " AND d.status=?"
        p.append(status)
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["Number", "Date", "Due date", "Customer", "Reference", "Status", "Kind", "Subtotal", "Tax", "Total",
                "Paid", "Balance due", "Sent", "Expected payment"])
    for r in db.execute(sql + " ORDER BY d.date, d.id", p):
        w.writerow([r["number"], r["date"], r["due_date"] or "", r["customer"], r["reference"] or "", r["status"],
                    r["kind"], f"{r['subtotal'] / 100:.2f}", f"{r['tax_total'] / 100:.2f}", f"{r['total'] / 100:.2f}",
                    f"{r['amount_paid'] / 100:.2f}",
                    f"{(r['total'] - r['amount_paid']) / 100:.2f}" if r["status"] == "open" else "0.00",
                    r["sent_at"] or "", r["expected_pay_date"] or ""])
    return Response("﻿" + out.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="Invoices-{status}-{date.today().isoformat()}.csv"'})


# ------------------------------------------------------------------ Quotes (riyeser/quote_flow.py)
from .. import quote_flow as QF   # noqa: E402


@bp.route("/quotes")
def quotes():
    db = get_db()
    tab = request.args.get("tab", "waiting")
    if tab not in dict(QF.TABS):
        tab = "waiting"
    data = QF.quotes_page(db, tab, (request.args.get("q") or "").strip()[:80])
    db.commit()
    return render_template("inv_tools/quotes.html", **data, today=date.today().isoformat())


@bp.route("/quotes/new")
def quote_new():
    from .. import perms
    db = get_db()
    return render_template("inv_tools/quote_new.html", s=QF.settings(db),
                           can_visit=perms.can("bookings", perms.EDIT) and "jobs" in __import__("flask").current_app.blueprints)


@bp.route("/quotes/settings", methods=["GET", "POST"])
@guarded
def quote_settings():
    db = get_db()
    if request.method == "POST":
        QF.save_settings(db, request.form)
        audit(db, "quote_settings", "changed")
        flash("Quote settings saved.", "ok")
        return redirect(url_for("inv_tools.quote_settings"))
    items = db.execute("SELECT id, sku, name, sell_price FROM items WHERE active=1 AND is_sold=1 ORDER BY sku").fetchall()
    return render_template("inv_tools/quote_settings.html", s=QF.settings(db), items=items, deposits=QF.DEPOSITS)


def _quote(db, doc_id):
    d = db.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
    if d is None or d["side"] != "sale" or d["status"] != "quote":
        abort(404)
    return d


@bp.route("/quotes/<int:doc_id>/approve", methods=["POST"])
@guarded
@once
def quote_approve(doc_id):
    from . import quotes as Q
    db = get_db()
    d = _quote(db, doc_id)
    f = request.form
    if d["converted_to"]:
        raise ValueError(f"{d['number']} is already invoiced.")
    if d["quote_status"] != "accepted":
        Q.mark_accepted(db, doc_id, f.get("accepted_name"), f.get("source") or "in_person", note=f.get("note"),
                        option=f.get("option"))
    po = (f.get("po") or "").strip()[:60]
    if po:
        db.execute("UPDATE documents SET reference=? WHERE id=?", (po, doc_id))
    nxt = f.get("next") or "save"
    if nxt == "invoice":
        from .documents import convert
        return convert(doc_id)   # the same as Convert to invoice (a changed tax rate asks first)
    flash(f"{d['number']} is approved." + ("" if nxt != "save" else " Make the invoice when you're ready."), "ok")
    if nxt == "job":
        return redirect(url_for("jobs.new", doc=doc_id))
    if nxt == "deposit":
        d = db.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
        amt = QF.deposit_amount(d, QF.details(db, doc_id)) or d["total"]
        return redirect(url_for("documents.pay", side="sale", contact=d["contact_id"],
                                memo=f"Deposit for quote {d['number']}", amount=f"{amt / 100:.2f}"))
    return redirect(url_for("documents.view", doc_id=doc_id))


@bp.route("/quotes/<int:doc_id>/changes", methods=["POST"])
@guarded
def quote_changes(doc_id):
    db = get_db()
    d = _quote(db, doc_id)
    note = (request.form.get("note") or "").strip()[:300]
    db.execute("INSERT INTO contact_notes (contact_id, date, note, user_id) VALUES (?,?,?,?)",
               (d["contact_id"], date.today().isoformat(), f"Customer wants changes to quote {d['number']}"
                + (f": {note}" if note else ""), g.user["id"] if g.get("user") else None))
    if d["quote_status"]:
        db.execute("UPDATE documents SET quote_status=NULL, quote_status_at=NULL WHERE id=?", (doc_id,))
    flash(f"Noted. Change {d['number']}, then email it again.", "ok")
    return redirect(url_for("documents.edit", side="sale", doc_id=doc_id))


@bp.route("/quotes/<int:doc_id>/decline", methods=["POST"])
@guarded
def quote_decline(doc_id):
    from . import quotes as Q
    db = get_db()
    d = _quote(db, doc_id)
    Q.mark_declined(db, doc_id, request.form.get("note"))
    flash(f"{d['number']} is marked as declined.", "ok")
    return redirect(url_for("inv_tools.quotes"))


@bp.route("/quotes/<int:doc_id>/chase", methods=["POST"])
@guarded
def quote_chase(doc_id):
    from .documents import send_document
    db = get_db()
    d = db.execute("SELECT d.*, c.name cname FROM documents d JOIN contacts c ON c.id=d.contact_id WHERE d.id=?",
                   (doc_id,)).fetchone()
    if d is None or d["side"] != "sale" or d["status"] != "quote":
        abort(404)
    s = dict(rule="quote_chase", cname=d["cname"], number=d["number"], amount=d["total"], doc_date=d["date"],
             valid_until=d["valid_until"], stage=7)
    subject, message = FR.draft(s, g.company["name"], _money, _date, db)
    msg = send_document(db, doc_id, subject=subject, message=message)
    db.execute("INSERT INTO contact_notes (contact_id, date, note, user_id) VALUES (?,?,?,?)",
               (d["contact_id"], date.today().isoformat(), f"Followed up quote {d['number']} by email",
                g.user["id"] if g.get("user") else None))
    flash(msg, "ok")
    return redirect(request.form.get("back") or url_for("inv_tools.quotes"))


@bp.route("/document/<int:doc_id>/remind", methods=["POST"])
@guarded
def remind(doc_id):
    from .documents import send_document
    db = get_db()
    d = db.execute("SELECT d.*, c.name cname FROM documents d JOIN contacts c ON c.id=d.contact_id WHERE d.id=?",
                   (doc_id,)).fetchone()
    if d is None or d["side"] != "sale" or d["kind"] != "invoice" or d["status"] != "open":
        abort(404)
    late = (date.today() - date.fromisoformat(d["due_date"][:10])).days if d["due_date"] else 0
    s = dict(rule="overdue" if late > 0 else "due_soon", cname=d["cname"], number=d["number"],
             amount=d["total"] - d["amount_paid"], doc_date=d["date"], due_date=d["due_date"], late=max(late, 0),
             stage=max(late, 1), last_stage=False)
    subject, message = FR.draft(s, g.company["name"], _money, _date, db)
    msg = send_document(db, doc_id, subject=subject, message=message)
    db.execute("INSERT INTO contact_notes (contact_id, date, note, user_id) VALUES (?,?,?,?)",
               (d["contact_id"], date.today().isoformat(), f"Payment reminder emailed for invoice {d['number']}",
                g.user["id"] if g.get("user") else None))
    flash(msg, "ok")
    return redirect(request.form.get("back") or url_for("inv_tools.invoices"))


# ------------------------------------------------------------------ Invoices screen (Riyeser Invoices)
@bp.route("/list")
def invoices():
    db = get_db()
    tab = request.args.get("tab", "unpaid")
    if tab not in dict(QF.INV_TABS):
        tab = "unpaid"
    data = QF.invoices_page(db, tab, (request.args.get("q") or "").strip()[:80], _money)
    db.commit()
    return render_template("inv_tools/invoices.html", **data, today=date.today().isoformat())


@bp.route("/email/<int:qid>/retry", methods=["POST"])
@guarded
@once
def email_retry(qid):
    """Send a failed email again (from the document's Emails list)."""
    from .. import mailer
    db = get_db()
    r = db.execute("SELECT * FROM email_queue WHERE id=?", (qid,)).fetchone() or abort(404)
    if r["status"] == "sent":
        raise ValueError("That email has already gone.")
    db.execute("UPDATE email_queue SET status='queued', attempts=0, error=NULL WHERE id=?", (qid,))
    db.commit()
    sent, _failed = mailer.send_pending(db)
    r = db.execute("SELECT status, error FROM email_queue WHERE id=?", (qid,)).fetchone()
    if r and r["status"] == "sent":
        flash("Emailed.", "ok")
    else:
        flash(f"Still not sent: {(r['error'] if r else None) or 'the mail server did not take it'}. Check Setup, Email.",
              "warn")
    return redirect(request.form.get("back") or request.referrer or url_for("inv_tools.invoices"))


def _export_tab(db, tab, q):
    """The CSV of exactly the rows the Invoices screen shows on that tab with that search (handoff P0-04)."""
    rows = QF.invoices_page(db, tab, q, _money)["rows"]
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["Number", "Date", "Due date", "Days late", "Customer", "Job", "Customer PO", "Status", "Kind", "Total",
                "Paid", "Balance due", "Sent"])
    for r in rows:
        bal = r["total"] - r["amount_paid"] if r["status"] == "open" else 0
        w.writerow([r["number"], r["date"], r["due_date"] or "", r["late"] if bal > 0 and r["late"] > 0 else "",
                    r["cname"], r["title"] or "", r["reference"] or "", r["status"], r["kind"], f"{r['total'] / 100:.2f}",
                    f"{r['amount_paid'] / 100:.2f}", f"{bal / 100:.2f}", r["sent_at"] or ""])
    return Response("\ufeff" + out.getvalue(), mimetype="text/csv", headers={
        "Content-Disposition": f'attachment; filename="Invoices-{tab}-{date.today().isoformat()}.csv"'})


# ------------------------------------------------------------------ drafts
@bp.route("/drafts/save", methods=["POST"])
@guarded
def draft_save():
    db = get_db()
    did, kind = QF.save_draft(db, request.form, g.user["id"] if g.get("user") else None)
    flash(f"Draft saved. It has no number yet and isn't in your accounts: find it under {'Quotes' if kind == 'quote' else 'Invoices'} → Drafts.", "ok")
    return redirect(url_for("inv_tools.quotes", tab="drafts") if kind == "quote" else url_for("inv_tools.invoices", tab="drafts"))


@bp.route("/drafts/<int:did>")
def draft_open(did):
    import json
    import secrets
    from flask import session
    db = get_db()
    d = QF.draft(db, did) or abort(404)
    args = dict(side="sale", draft=did)
    if d["kind"] == "quote":
        args["status"] = "quote"
    elif d["kind"] == "credit":
        args["kind"] = "credit"
    target = url_for("documents.edit", **args)
    key = secrets.token_hex(12)
    db.execute("CREATE TABLE IF NOT EXISTS form_refill (key TEXT PRIMARY KEY, path TEXT NOT NULL, data TEXT NOT NULL,"
               " created_at TEXT NOT NULL DEFAULT (datetime('now')))")
    db.execute("INSERT INTO form_refill (key, path, data) VALUES (?,?,?)",
               (key, target.split("?")[0], json.dumps({"fields": json.loads(d["data"]), "files": []})))
    db.commit()
    session["_refill"] = key
    return redirect(target)


@bp.route("/drafts/<int:did>/delete", methods=["POST"])
@guarded
def draft_delete(did):
    db = get_db()
    QF.draft(db, did) or abort(404)
    QF.drop_draft(db, did)
    flash("Draft deleted.", "ok")
    return redirect(request.form.get("back") or url_for("inv_tools.invoices", tab="drafts"))
