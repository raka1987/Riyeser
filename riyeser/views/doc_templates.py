"""Setup → Templates (riyeser/setup_templates.py): one page, four tabs.
  Business details  logo, name, tax number, address, contact and bank details, footers (the Business details &
                    branding form, riyeser/views/branding.py, on every document)
  Layouts  how quotes, invoices and credit notes look (PDF, Print, emailed copies)
  Jobs     job templates: the kinds of job, with duration, price, notes or checklist and standard lines
  Emails   the wording of the emails that send quotes, invoices, credit notes, statements and job confirmations
Needs Setup access (Edit or Full) to change; anyone who can see Setup can look."""
from flask import Blueprint, abort, flash, g, redirect, render_template, request, url_for

from .. import perms
from .. import setup_templates as ST
from ..db import audit, get_db
from . import guarded

bp = Blueprint("doc_templates", __name__, url_prefix="/setup/templates")
TABS = {"business": "Business details", "layouts": "PDF templates", "jobs": "Job templates",
        "emails": "Email templates"}


def _can_change():
    return perms.can("setup", perms.EDIT)


def _cents(v):
    from ..db import to_cents
    try:
        return to_cents(v or "0")
    except ValueError:
        raise ValueError(f"\"{v}\" isn't an amount.")


@bp.route("/")
def index():
    db = get_db()
    tab = request.args.get("tab", "business")
    if tab not in TABS:
        tab = "business"
    ctx = dict(tab=tab, tabs=TABS, can_change=_can_change())
    if tab == "business":   # logo, name, tax number, address, contact details, bank details, footers
        from .branding import form_context
        ctx.update(form_context(db), back=url_for("doc_templates.index", tab="business"))
    elif tab == "layouts":   # like Zoho's PDF templates: per kind of document, a default, a gallery to start from
        kind = request.args.get("kind", "invoice")
        kind = kind if kind in ST.KINDS else "invoice"
        tpls = ST.templates(db, kind)
        db.commit()
        uses = {r["t"]: r["n"] for r in db.execute(
            f"SELECT {kind}_template_id t, COUNT(*) n FROM contacts WHERE {kind}_template_id IS NOT NULL GROUP BY 1")}
        ctx.update(kind=kind, kinds=ST.KINDS, tpls=tpls, styles=ST.STYLES, uses=uses,
                   gallery=request.args.get("new") == "1")
    elif tab == "jobs":
        ctx.update(jobs=ST.job_templates(db), items=db.execute(
            "SELECT id, sku, name, sell_price FROM items WHERE active=1 AND is_sold=1 ORDER BY sku").fetchall(),
            edit=request.args.get("edit"))
        db.commit()
    else:
        rows = []
        for key, (label, _, _) in ST.EMAILS.items():
            subject, body, changed = ST.email(db, key)
            rows.append(dict(key=key, label=label, subject=subject, body=body, changed=changed,
                             placeholders=ST.PLACEHOLDERS[key]))
        ctx.update(phrases=ST.PHRASES)
        ctx.update(rows=rows)
    return render_template("doc_templates/index.html", **ctx)


def _doc_sample(db, kind):
    """The newest real document of this kind, to see a template on (or None)."""
    q = {"invoice": "kind='invoice' AND status IN ('open','paid')", "quote": "kind='invoice' AND status='quote'",
         "credit": "kind='credit'"}[kind]
    return db.execute(f"SELECT id FROM documents WHERE side='sale' AND {q} ORDER BY id DESC LIMIT 1").fetchone()


@bp.route("/pdf/new", methods=["POST"])
@guarded
def new_pdf():
    """+ New: start a template from a style in the gallery, then edit it."""
    if not _can_change():
        abort(403)
    db = get_db()
    tid = ST.new_template(db, request.form.get("kind"), request.form.get("style"))
    audit(db, "pdf_template_new", str(tid))
    return redirect(url_for("doc_templates.edit_pdf", tid=tid))


@bp.route("/pdf/<int:tid>", methods=["GET", "POST"])
def edit_pdf(tid):
    """Edit a template: General, Header, Details, Table, Totals and Other details, with a preview beside it."""
    db = get_db()
    t = ST.get(db, tid) or abort(404)
    if request.method == "POST":
        if not _can_change():
            abort(403)
        return _save_pdf(tid)
    sample = _doc_sample(db, t["kind"])
    return render_template("doc_templates/edit_pdf.html", t=t, s=t["s"], styles=ST.STYLES, papers=ST.PAPERS,
                           discount=ST.DISCOUNT, font_sizes=ST.FONT_SIZES, kinds=ST.KINDS, sample=sample,
                           can_change=_can_change(), section=request.args.get("section", "general"))


@guarded
def _save_pdf(tid):
    db = get_db()
    ST.save_template(db, tid, request.form)
    audit(db, "pdf_template", str(tid))
    flash("Template saved. Documents use it from now on, including ones already made.", "ok")
    return redirect(url_for("doc_templates.edit_pdf", tid=tid, section=request.form.get("section") or "general"))


@bp.route("/pdf/<int:tid>/action", methods=["POST"])
@guarded
def pdf_action(tid):
    """Set as default, Clone (into this or another kind), Delete."""
    if not _can_change():
        abort(403)
    db = get_db()
    t = ST.get(db, tid) or abort(404)
    act = request.form.get("do")
    if act == "default":
        ST.set_default(db, tid)
        flash(f"{t['name']} is the default for {ST.KINDS[t['kind']].lower()} now.", "ok")
    elif act == "clone":
        new = ST.clone(db, tid, request.form.get("to"))
        flash("Copied. Change it here.", "ok")
        return redirect(url_for("doc_templates.edit_pdf", tid=new))
    elif act == "delete":
        ST.delete(db, tid)
        flash(f"{t['name']} deleted.", "ok")
    audit(db, f"pdf_template_{act}", str(tid))
    return redirect(url_for("doc_templates.index", tab="layouts", kind=t["kind"]))


@bp.route("/job", methods=["POST"])
@guarded
def save_job():
    """Add or change a job template (a Riyeser Bookings service) and its standard lines."""
    if not _can_change():
        abort(403)
    db = get_db()
    ST.ensure_jobs(db)
    f = request.form
    sid = (f.get("id") or "").strip()
    if f.get("archive") and sid:
        db.execute("UPDATE bk2_services SET active=1-active WHERE id=?", (sid,))
        flash("Saved.", "ok")
        return redirect(url_for("doc_templates.index", tab="jobs"))
    name = " ".join((f.get("name") or "").split())[:80]
    if not name:
        raise ValueError("Give the job template a name, e.g. Plumbing callout.")
    try:
        minutes = int(f.get("minutes") or 60)
    except ValueError:
        raise ValueError("Duration: a number of minutes.")
    if not 15 <= minutes <= 24 * 60:
        raise ValueError("Duration: from 15 minutes to a day.")
    price = _cents(f.get("price"))
    desc = (f.get("description") or "").strip()[:300] or None
    notes = (f.get("job_notes") or "").strip()[:2000] or None
    if sid:
        if not db.execute("SELECT 1 FROM bk2_services WHERE id=?", (sid,)).fetchone():
            abort(404)
        db.execute("UPDATE bk2_services SET name=?, minutes=?, price_cents=?, description=?, job_notes=?,"
                   " at_customer=? WHERE id=?", (name, minutes, price, desc, notes, 1 if f.get("at_customer") else 0, sid))
    else:
        if db.execute("SELECT 1 FROM bk2_services WHERE lower(name)=lower(?)", (name,)).fetchone():
            raise ValueError(f"There's already a job template called {name}. Open it to change it.")
        sid = __import__("uuid").uuid4().hex
        db.execute("INSERT INTO bk2_services (id, name, minutes, price_cents, description, job_notes, at_customer, online)"
                   " VALUES (?,?,?,?,?,?,?,0)", (sid, name, minutes, price, desc, notes, 1 if f.get("at_customer") else 0))
    db.execute("DELETE FROM job_template_lines WHERE service_id=?", (sid,))
    descs, qtys, prices, items = (f.getlist(k) for k in ("line_description", "line_qty", "line_price", "line_item"))
    pos = 0
    for d, q, p, it in zip(descs, qtys, prices, items):
        d, it = (d or "").strip()[:200], int(it) if (it or "").isdigit() else None
        if not d and not it:
            continue
        try:
            qty = float((q or "1").replace(",", ""))
        except ValueError:
            raise ValueError(f"\"{q}\" isn't a quantity.")
        if it and not d:
            r = db.execute("SELECT name FROM items WHERE id=?", (it,)).fetchone()
            d = r["name"] if r else ""
        pos += 1
        db.execute("INSERT INTO job_template_lines (service_id, item_id, description, qty, unit_price, position)"
                   " VALUES (?,?,?,?,?,?)", (sid, it, d, qty, _cents(p), pos))
    audit(db, "job_template", name)
    flash(f"{name} saved. Booking this job fills in its notes, and its invoice starts with its lines.", "ok")
    return redirect(url_for("doc_templates.index", tab="jobs") + f"#job-{sid}")


@bp.route("/email", methods=["POST"])
@guarded
def save_email():
    if not _can_change():
        abort(403)
    db = get_db()
    key = request.form.get("key") or ""
    if key not in ST.EMAILS:
        abort(404)
    if request.form.get("reset") == "1":
        db.execute("DELETE FROM email_templates WHERE key=?", (key,))
        flash("Back to Riyeser's wording.", "ok")
    else:
        subject = " ".join((request.form.get("subject") or "").split())[:200]
        body = (request.form.get("body") or "").strip()[:5000]
        if not subject or not body:
            raise ValueError("An email needs a subject and a message.")
        ST.save_email(db, key, subject, body)
        flash(f"Saved. {ST.EMAILS[key][0]} uses this wording from now on.", "ok")
    audit(db, "email_template", key)
    return redirect(url_for("doc_templates.index", tab="emails") + f"#t-{key}")
