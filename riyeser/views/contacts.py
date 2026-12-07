"""Contacts: customers and suppliers."""
from datetime import date
from flask import Blueprint, render_template, request, redirect, url_for, flash, abort, g

from ..db import get_db, audit, to_cents
from . import lookups, opt_int, guarded

bp = Blueprint("contacts", __name__, url_prefix="/cards")


def contacts_spec(kind):
    from ..listing import ListSpec, Col, Choice
    return ListSpec(f"contacts:{kind}", [
        Col("name", "Name"), Col("contact_person", "Contact"), Col("email", "Email"), Col("phone", "Phone"),
        Col("terms_days", "Terms", "num"), Col("balance", "Balance owing", "num")],
        sort="name", search=("name", "contact_person", "email", "phone", "abn", "address", "tags"),
        search_hint="Name, email, phone, address or tag", noun=f"{kind}s", lead="active DESC", tiebreak="name, id", choices=[
            Choice("st", "Status", [("active", "Active"), ("inactive", "Inactive")],
                   where={"active": (" AND active=1", []), "inactive": (" AND active=0", [])}),
            Choice("owing", "Balance", [("owing", "Owes money" if kind == "customer" else "We owe them"),
                                        ("none", "Nothing owing")],
                   where={"owing": (" AND balance<>0", []), "none": (" AND balance=0", [])})])


@bp.route("/<kind>")
def index(kind):
    if kind not in ("customer", "supplier"):
        abort(404)
    db = get_db()
    side = "sale" if kind == "customer" else "purchase"
    from ..listing import from_request
    lst = from_request(contacts_spec(kind))
    rows = lst.fetch(db,
        "SELECT c.*, COALESCE((SELECT SUM(total-amount_paid) FROM documents d WHERE d.contact_id=c.id"
        " AND d.side=? AND d.status='open'),0) balance FROM contacts c WHERE c.kind=?", (side, kind), sums=("balance",))
    return render_template("contacts/index.html", rows=rows, kind=kind, q=lst.q, lst=lst)


@bp.route("/<kind>/new", methods=["GET", "POST"])
@bp.route("/<kind>/<int:cid>/edit", methods=["GET", "POST"])
def edit(kind, cid=None):
    if kind not in ("customer", "supplier"):
        abort(404)
    db = get_db()
    if request.method == "POST":
        return _save(kind, cid)
    from .. import setup_templates as ST
    tpls = ST.templates(db) if kind == "customer" else []   # a customer's own PDF templates (Setup → Templates)
    db.commit()
    c = db.execute("SELECT * FROM contacts WHERE id=?", (cid,)).fetchone() if cid else None
    from .. import crm
    return render_template("contacts/edit.html", c=c, kind=kind, people=crm.users(db), sources=crm.SOURCES,
                           pdf_templates=tpls, pdf_kinds=ST.KINDS, **lookups(db))


@guarded
def _save(kind, cid):
    db = get_db()
    f = request.form
    if not f.get("name", "").strip():
        raise ValueError("Name is required.")
    vals = (f["name"].strip(), f.get("abn"), f.get("contact_person"), f.get("email"), f.get("phone"),
            f.get("address"), opt_int(f.get("terms_days")), to_cents(f.get("credit_limit")) or None,
            opt_int(f.get("default_account_id")), opt_int(f.get("tax_code_id")), f.get("notes"),
            1 if f.get("active") else 0)
    if cid:
        db.execute("UPDATE contacts SET name=?, abn=?, contact_person=?, email=?, phone=?, address=?, terms_days=?,"
                   " credit_limit=?, default_account_id=?, tax_code_id=?, notes=?, active=? WHERE id=?",
                   vals + (cid,))
    else:
        cid = db.execute("INSERT INTO contacts (name, abn, contact_person, email, phone, address, terms_days,"
                         " credit_limit, default_account_id, tax_code_id, notes, active, kind)"
                         " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", vals + (kind,)).lastrowid
    if kind == "customer":   # how they found you, who looks after them, and tags (riyeser/crm.py)
        from .. import crm
        owner = opt_int(f.get("owner_id"))
        if owner and not db.execute("SELECT 1 FROM users WHERE id=?", (owner,)).fetchone():
            owner = None
        db.execute("UPDATE contacts SET source=?, owner_id=?, tags=? WHERE id=?",
                   (" ".join((f.get("source") or "").split())[:60] or None, owner, crm.clean_tags(f.get("tags")), cid))
        from .. import setup_templates as ST
        ST.ensure(db)
        for k in ST.KINDS:   # their own template for each kind of document; blank = the default
            if f"{k}_template_id" in f:
                tid = opt_int(f.get(f"{k}_template_id"))
                if tid and not db.execute("SELECT 1 FROM pdf_templates WHERE id=? AND kind=?", (tid, k)).fetchone():
                    tid = None
                db.execute(f"UPDATE contacts SET {k}_template_id=? WHERE id=?", (tid, cid))
    from .. import inbox
    inbox.match_new_contact(db, cid)
    audit(db, f"save_{kind}", vals[0])
    flash(f"{vals[0]} saved.", "ok")
    return redirect(url_for("contacts.view", cid=cid))


@bp.route("/view/<int:cid>")
def view(cid):
    """The customer's (supplier's) page: totals, one timeline of everything with them, notes and follow-ups."""
    from .timeline import contact_page
    db = get_db()
    c = db.execute("SELECT * FROM contacts WHERE id=?", (cid,)).fetchone()
    if not c:
        abort(404)
    return render_template("contacts/view.html", c=c, **contact_page(db, c, request.args.get("show", "all")))


@bp.route("/view/<int:cid>/note", methods=["POST"])
@guarded
def note_add(cid):
    from datetime import date
    db = get_db()
    c = db.execute("SELECT * FROM contacts WHERE id=?", (cid,)).fetchone() or abort(404)
    f = request.form
    from .. import crm
    text = (f.get("note") or "").strip()
    follow = (f.get("follow_up_on") or "").strip() or None
    kind = f.get("kind") if f.get("kind") in dict(crm.LOG_KINDS) else None   # one-tap: Called, Visited…
    if kind:
        text = dict(crm.LOG_KINDS)[kind] + (f": {text}" if text else ".")
    if not text:
        raise ValueError("Write the note first (for example: Rang about the overdue invoice, will pay Friday).")
    me = g.user["id"] if g.get("user") else None
    assigned = opt_int(f.get("assigned_to")) or me if follow else None
    if assigned and not db.execute("SELECT 1 FROM users WHERE id=? AND active=1", (assigned,)).fetchone():
        assigned = me
    deal = opt_int(f.get("deal_id"))
    if deal and not db.execute("SELECT 1 FROM deals WHERE id=? AND contact_id=?", (deal, cid)).fetchone():
        deal = None
    when = (f.get("date") or "").strip() or date.today().isoformat()
    for v in (when, follow):
        if v:
            try:
                date.fromisoformat(v)
            except ValueError:
                raise ValueError("Enter dates like 2026-11-30.")
    db.execute("INSERT INTO contact_notes (contact_id, date, note, follow_up_on, user_id, assigned_to, kind, deal_id)"
               " VALUES (?,?,?,?,?,?,?,?)", (cid, when, text, follow, me, assigned, kind, deal))
    audit(db, "contact_note", f"{c['name']}" + (f" follow up {follow}" if follow else ""))
    flash("Note added." + (f" It will show on the Today screen on {follow}." if follow else ""), "ok")
    back = f.get("back") or ""
    if back.startswith("/") and not back.startswith("//") and "\\" not in back:
        return redirect(back)
    return redirect(url_for("contacts.view", cid=cid) + "#notes")


def _note(db, cid, nid):
    n = db.execute("SELECT * FROM contact_notes WHERE id=? AND contact_id=?", (nid, cid)).fetchone()
    if not n:
        abort(404)
    return n


@bp.route("/view/<int:cid>/note/<int:nid>/done", methods=["POST"])
@guarded
def note_done(cid, nid):
    db = get_db()
    n = _note(db, cid, nid)
    if n["done_at"]:
        db.execute("UPDATE contact_notes SET done_at=NULL, done_by=NULL WHERE id=?", (nid,))
        flash("Follow-up opened again.", "ok")
    else:
        db.execute("UPDATE contact_notes SET done_at=datetime('now','localtime'), done_by=? WHERE id=?",
                   (g.user["id"] if g.get("user") else None, nid))
        flash("Follow-up done.", "ok")
    back = request.form.get("back") or ""
    if back == "today":
        return redirect(url_for("core.dashboard"))
    if back.startswith("/") and not back.startswith("//") and "\\" not in back:
        return redirect(back)
    return redirect(url_for("contacts.view", cid=cid) + "#notes")


@bp.route("/view/<int:cid>/note/<int:nid>/delete", methods=["POST"])
@guarded
def note_delete(cid, nid):
    from .. import perms
    db = get_db()
    c = db.execute("SELECT kind FROM contacts WHERE id=?", (cid,)).fetchone()
    n = _note(db, cid, nid)
    area = "sales" if c["kind"] == "customer" else "purchases"
    if n["user_id"] != g.user["id"] and not perms.can(area, perms.FULL):
        raise ValueError("Only the person who wrote this note, or someone with Full access, can delete it.")
    db.execute("DELETE FROM contact_notes WHERE id=?", (nid,))
    audit(db, "contact_note_delete", f"note {nid}")
    flash("Note deleted.", "ok")
    return redirect(url_for("contacts.view", cid=cid) + "#notes")


def _period():
    from datetime import date
    end = request.args.get("end") or date.today().isoformat()
    start = request.args.get("start") or date.fromisoformat(end).replace(day=1).isoformat()
    return start, end


def _disposition(name):
    """?view=1: shown in the app's own viewer (Print, Save a copy: owner, 8 Dec 2026, "Print all (PDF) not working
    correctly"); else a download. The name always ends .pdf, so a saved copy opens as a PDF."""
    from urllib.parse import quote
    how = "inline" if request.args.get("view") else "attachment"
    ascii_name = "".join(ch if 32 <= ord(ch) < 127 and ch not in '"\\' else "_" for ch in name)
    return f"{how}; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(name)}"


@bp.route("/statement/<int:cid>")
def statement(cid):
    """An activity statement for a period (S44), for customers and suppliers."""
    from ..statements import statement as build, payment_details
    db = get_db()
    c = db.execute("SELECT * FROM contacts WHERE id=?", (cid,)).fetchone()
    if not c:
        abort(404)
    start, end = _period()
    if request.args.get("pdf"):
        from flask import Response
        from .. import pdf as pdfmod
        name = pdfmod.safe_name(f"Statement {c['name']} {end}") + ".pdf"
        return Response(pdfmod.statement_pdf(db, cid, start, end), mimetype="application/pdf",
                        headers={"Content-Disposition": _disposition(name)})
    return render_template("contacts/statement.html", st=build(db, cid, start, end), c=c,
                           how_to_pay=payment_details(db.execute("SELECT * FROM company WHERE id=1").fetchone()))


def _statement_email(db, c, start, end):
    from .. import pdf as pdfmod
    from .email import send_or_queue
    from .. import setup_templates as ST
    co = db.execute("SELECT name FROM company WHERE id=1").fetchone()["name"]
    subject, body, _ = ST.email(db, "send_statement")   # Setup → Templates
    values = dict(customer=c["name"], company=co, start=start or "", end=end or "")
    return send_or_queue(db, c["email"], ST.fill(subject, values), ST.fill(body, values),
                         (pdfmod.safe_name(f"Statement {c['name']} {end}") + ".pdf",
                          pdfmod.statement_pdf(db, c["id"], start, end)), "statement", c["id"])


@bp.route("/statement/<int:cid>/email", methods=["POST"])
@guarded
def email_statement(cid):
    db = get_db()
    c = db.execute("SELECT * FROM contacts WHERE id=?", (cid,)).fetchone() or abort(404)
    if not c["email"]:
        raise ValueError(f"Add {c['name']}'s email address first.")
    start, end = request.form.get("start"), request.form.get("end")
    flash(_statement_email(db, c, start, end), "ok")
    return redirect(url_for("contacts.statement", cid=cid, start=start, end=end))


@bp.route("/statements/email", methods=["POST"])
@guarded
def email_statements():
    from ..statements import with_balance
    db = get_db()
    start, end = request.form.get("start"), request.form.get("end")
    people = [c for c in with_balance(db, "customer")]
    done = [c["name"] for c in people if c["email"] and _statement_email(db, c, start, end)]
    missing = [c["name"] for c in people if not c["email"]]
    flash(f"Statements emailed or queued for {len(done)} customers." +
          (f" No email address for: {', '.join(missing)}." if missing else ""), "ok")
    return redirect(url_for("contacts.statements_all", start=start, end=end))


@bp.route("/statements")
def statements_all():
    """Every customer with a balance: one PDF to print, or email them all (S44)."""
    from ..statements import with_balance
    db = get_db()
    start, end = _period()
    people = with_balance(db, "customer")
    if request.args.get("pdf"):
        from flask import Response
        from .. import pdf as pdfmod
        doc = pdfmod._PDF(pdfmod._company(db), db)
        for c in people:
            pdfmod.statement_pdf(db, c["id"], start, end, pdf=doc)
        if not people:
            doc.add_page()
            doc.notes("No customer has a balance.")
        return Response(bytes(doc.output()), mimetype="application/pdf",
                        headers={"Content-Disposition": _disposition(f"Statements-{end or date.today().isoformat()}.pdf")})
    from .. import mailer
    return render_template("contacts/statements.html", people=people, start=start, end=end,
                           can_email=bool(mailer.settings(db)))


# ---------------------------------------------------------------- import, duplicates, merge (riyeser/contact_tools.py)
@bp.route("/<kind>/import", methods=["GET", "POST"])
@guarded
def import_csv(kind):
    """Step 1: pick a CSV, see what will happen to each row. Step 2: import (the checked file is sent again)."""
    from .. import contact_tools as T
    if kind not in ("customer", "supplier"):
        abort(404)
    db = get_db()
    if request.method == "GET":
        return render_template("contacts/import.html", kind=kind, rows=None, fields=T.FIELDS)
    f = request.files.get("file")
    text = request.form.get("csv_text") or ""
    if f and f.filename:
        raw = f.read(T.MAX_BYTES + 1)
        for enc in ("utf-8-sig", "cp1252", "latin-1"):
            try:
                text = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
    if not text.strip():
        raise ValueError("Pick a CSV file first (in Excel: File, Save As, CSV).")
    rows, found = T.parse(text, kind, db)
    if request.form.get("confirm") == "1":
        added, updated = T.import_rows(db, rows, kind)
        skipped = sum(1 for r in rows if r["action"] == "skip")
        audit(db, f"import_{kind}s", f"{added} added, {updated} updated, {skipped} skipped")
        flash(f"Imported: {added} added, {updated} filled in on existing {kind}s"
              + (f", {skipped} skipped." if skipped else "."), "ok")
        return redirect(url_for("contacts.index", kind=kind))
    return render_template("contacts/import.html", kind=kind, rows=rows, found=found, fields=T.FIELDS, csv_text=text,
                           counts={a: sum(1 for r in rows if r["action"] == a) for a in ("new", "update", "skip")})


@bp.route("/<kind>/duplicates")
def duplicates(kind):
    from .. import contact_tools as T
    if kind not in ("customer", "supplier"):
        abort(404)
    return render_template("contacts/duplicates.html", kind=kind, pairs=T.duplicates(get_db(), kind))


@bp.route("/<kind>/merge", methods=["POST"])
@guarded
def merge(kind):
    from .. import contact_tools as T
    db = get_db()
    keep, drop = opt_int(request.form.get("keep")), opt_int(request.form.get("drop"))
    if request.form.get("swap") == "1":
        keep, drop = drop, keep
    for x in (keep, drop):
        r = db.execute("SELECT kind FROM contacts WHERE id=?", (x,)).fetchone()
        if not r or r["kind"] != kind:
            raise ValueError("Pick the two again.")
    names = {r["id"]: r["name"] for r in db.execute("SELECT id, name FROM contacts WHERE id IN (?,?)", (keep, drop))}
    moved = T.merge(db, keep, drop, g.user["id"] if g.get("user") else None)
    audit(db, f"merge_{kind}s", f"{names[drop]} into {names[keep]} ({moved} records)")
    flash(f"Merged {names[drop]} into {names[keep]}: {moved} records moved.", "ok")
    return redirect(url_for("contacts.duplicates", kind=kind))


@bp.route("/view/<int:cid>/file")
def file(cid):
    """A file from Documents\\Riyeser shown on the customer's page: only one under that folder whose name has the
    customer's name in it."""
    import os
    from flask import send_file
    from ..pdf import docs_root
    db = get_db()
    c = db.execute("SELECT * FROM contacts WHERE id=?", (cid,)).fetchone() or abort(404)
    root = os.path.realpath(docs_root())
    path = os.path.realpath(os.path.join(root, request.args.get("rel") or ""))
    if not path.startswith(root + os.sep) or not os.path.isfile(path):
        abort(404)
    from .timeline import owns_file
    if not owns_file(db, c, os.path.basename(path)):
        abort(404)
    return send_file(path, as_attachment=not path.lower().endswith(".pdf"), download_name=os.path.basename(path))


@bp.route("/view/<int:cid>/summary", methods=["POST"])
@guarded
def summary(cid):
    """A short AI summary of the customer (riyeser/assist.py), kept on their page until it's done again."""
    from .. import assist, countries as C
    from .timeline import contact_page
    db = get_db()
    c = db.execute("SELECT * FROM contacts WHERE id=? AND kind='customer'", (cid,)).fetchone() or abort(404)
    p = contact_page(db, c)
    figures = (f"owes {C.request_money(p['balance'])} now ({C.request_money(p['overdue'])} overdue); paid "
               f"{C.request_money(p['paid_year'])} this financial year; last contact {p['last'] or 'never'}")
    try:
        assist.summary(db, c, figures)
    except assist.AssistError as e:
        raise ValueError(str(e))
    audit(db, "ai_summary", c["name"])
    flash("Summary written. Check it before you rely on it.", "ok")
    return redirect(url_for("contacts.view", cid=cid) + "#summary")
