"""Suggested follow-ups (riyeser/follow_rules.py): log one as done, skip it, email the customer about it, and the
company's rules. Shown on the Today screen."""
from datetime import date

from flask import Blueprint, render_template, request, redirect, url_for, flash, abort, g

from .. import follow_rules as FR
from .. import countries as C
from ..db import get_db, audit
from . import guarded

bp = Blueprint("follow_ups", __name__, url_prefix="/follow-ups")


def _money(cents):
    return C.request_money(cents)


def _date(v):
    return C.show_date(v, g.company)


def with_words(items):
    """Each suggestion with its line for the Today screen."""
    return [dict(s, detail=FR.detail(s, _money, _date)) for s in items]


def _back():
    return redirect(url_for("core.dashboard"))


def _get(db, key):
    s = FR.find(db, key, g.get("today"))
    if not s:
        flash("That follow-up has already been dealt with.", "ok")
    return s


def _log(db, s, note):
    db.execute("INSERT INTO contact_notes (contact_id, date, note, user_id) VALUES (?,?,?,?)",
               (s["contact_id"], g.get("today") or date.today().isoformat(), note,
                g.user["id"] if g.get("user") else None))


@bp.route("/done", methods=["POST"])
@guarded
def done():
    db = get_db()
    s = _get(db, request.form.get("key") or "")
    if s:
        how = (request.form.get("how") or "").strip()[:200]
        _log(db, s, f"Followed up {FR.title(s)}" + (f": {how}" if how else "."))
        audit(db, "follow_up_done", f"{s['cname']}: {FR.title(s)}")
        flash(f"Logged on {s['cname']}'s page.", "ok")
    return _back()


@bp.route("/skip", methods=["POST"])
@guarded
def skip():
    db = get_db()
    s = _get(db, request.form.get("key") or "")
    if s:
        db.execute("INSERT OR IGNORE INTO follow_up_skips (key, user_id) VALUES (?,?)",
                   (s["key"], g.user["id"] if g.get("user") else None))
        audit(db, "follow_up_skip", f"{s['cname']}: {FR.title(s)}")
        flash("Skipped. It comes back only if it reaches its next stage.", "ok")
    return _back()


@bp.route("/email", methods=["GET", "POST"])
@guarded
def email():
    db = get_db()
    key = request.values.get("key") or ""
    s = _get(db, key)
    if not s:
        return _back()
    if request.method == "GET":
        subject, message = FR.draft(s, g.company["name"], _money, _date, db)
        return _email_page(db, s, s["cemail"] or "", subject, message)
    from .email import send_or_queue
    to = (request.form.get("to") or "").strip()
    subject = (request.form.get("subject") or "").strip()[:200]
    message = (request.form.get("message") or "").strip()
    if not to or "@" not in to:
        raise ValueError("Type the customer's email address.")
    if not subject or not message:
        raise ValueError("The email needs a subject and a message.")
    attachment = None
    if s["doc_id"]:
        from .. import pdf as pdfmod
        name, _ = pdfmod.document_filename(db, s["doc_id"])
        attachment = (name, pdfmod.document_pdf(db, s["doc_id"]))
    # logged first: if the email can't be queued (email not set up), the note is rolled back with it
    _log(db, s, f"Emailed about {FR.title(s)}: {subject}")
    audit(db, "follow_up_email", f"{s['cname']}: {subject}")
    msg = send_or_queue(db, to, subject, message, attachment, "follow_up", s["doc_id"] or s["contact_id"])
    flash(msg, "ok")
    return _back()


@bp.route("/rules", methods=["GET", "POST"])
@guarded
def rules():
    db = get_db()
    if request.method == "POST":
        f = request.form
        FR.save_settings(db, {k: (f.get(f"{k}_on") == "1", f.get(f"{k}_days") or "") for k in FR.RULES})
        audit(db, "follow_up_rules", "changed")
        flash("Follow-up rules saved.", "ok")
        return redirect(url_for("follow_ups.rules"))
    cfg = FR.settings(db)
    return render_template("follow_ups/rules.html", rules=[dict(FR.RULES[k], key=k, **cfg[k]) for k in FR.ORDER])


@bp.route("/templates", methods=["GET", "POST"])
@guarded
def templates():
    """The wording of each follow-up email, with {customer}, {number}… filled in when it's used."""
    db = get_db()
    if request.method == "POST":
        key = request.form.get("key") or ""
        if key not in FR.TEMPLATES:
            abort(404)
        if request.form.get("reset") == "1":
            db.execute("DELETE FROM email_templates WHERE key=?", (key,))
            flash("Back to Riyeser's wording.", "ok")
        else:
            subject = " ".join((request.form.get("subject") or "").split())[:200]
            body = (request.form.get("body") or "").strip()[:5000]
            if not subject or not body:
                raise ValueError("An email needs a subject and a message.")
            db.execute("INSERT INTO email_templates (key, subject, body) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET"
                       " subject=excluded.subject, body=excluded.body, updated_at=datetime('now','localtime')",
                       (key, subject, body))
            flash("Saved. Follow-up emails use it from now on.", "ok")
        audit(db, "email_template", key)
        return redirect(url_for("follow_ups.templates") + f"#t-{key}")
    rows = []
    for key, (label, _, _) in FR.TEMPLATES.items():
        subject, body, changed = FR.template(db, key)
        rows.append(dict(key=key, label=label, subject=subject, body=body, changed=changed))
    return render_template("follow_ups/templates.html", rows=rows, placeholders=FR.PLACEHOLDERS)


def _email_page(db, s, to, subject, message, ai_used=False):
    from .. import assist
    return render_template("follow_ups/email.html", s=dict(s, detail=FR.detail(s, _money, _date)), to=to,
                           subject=subject, message=message, ai=assist.status(db), tones=assist.TONES, ai_used=ai_used)


@bp.route("/email/ai", methods=["POST"])
@guarded
def email_ai():
    """The email on the page, rewritten by AI writing help (nothing is sent: the person checks it first)."""
    from .. import assist
    db = get_db()
    s = _get(db, request.form.get("key") or "")
    if not s:
        return _back()
    f = request.form
    to, subject, message = (f.get("to") or "").strip(), (f.get("subject") or "").strip(), (f.get("message") or "").strip()
    try:
        subject, message = assist.draft(db, s, subject, message, f.get("tone"), FR.detail(s, _money, _date))
    except assist.AssistError as e:
        flash(str(e), "error")
        return _email_page(db, s, to, subject, message)
    audit(db, "ai_draft", f"{s['cname']}: {FR.title(s)}")
    return _email_page(db, s, to, subject, message, ai_used=True)


@bp.route("/ai", methods=["GET", "POST"])
@guarded
def ai():
    """Switch AI writing help on or off for this company, and say what it sends."""
    from .. import assist
    db = get_db()
    if request.method == "POST":
        on = request.form.get("on") == "1"
        db.execute("UPDATE company SET ai_on=? WHERE id=1", (1 if on else 0,))
        audit(db, "ai_writing_help", "on" if on else "off")
        flash("AI writing help is on." if on else "AI writing help is off.", "ok")
        return redirect(url_for("follow_ups.ai"))
    return render_template("follow_ups/ai.html", st=assist.status(db))
