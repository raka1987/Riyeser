"""The pipeline board and deals (riyeser/crm.py)."""
from flask import Blueprint, render_template, request, redirect, url_for, flash, abort, g

from .. import crm
from ..db import get_db, audit, to_cents
from . import guarded, opt_int

bp = Blueprint("crm", __name__, url_prefix="/crm")


def _safe(back):
    """Back to a page of this app only."""
    back = back or ""
    return back if back.startswith("/") and not back.startswith("//") and "\\" not in back else url_for("crm.pipeline")


def _uid():
    return g.user["id"] if g.get("user") else None


@bp.route("/pipeline")
def pipeline():
    db = get_db()
    who = request.args.get("owner", "all")
    owner = _uid() if who == "me" else opt_int(who) if who != "all" else None
    cols = crm.board(db, owner)
    db.commit()   # what sync worked out from the quotes is kept
    open_cols = [c for c in cols if c["key"] in crm.OPEN]
    return render_template("crm/pipeline.html", cols=cols, who=who, people=crm.users(db),
                           stages_open=[s for s in crm.STAGES if s[0] in crm.OPEN],
                           open_total=sum(c["total"] for c in open_cols),
                           open_n=sum(len(c["deals"]) for c in open_cols),
                           stalled=sum(c["stalled"] for c in open_cols))


def _form_values(db, f):
    value = f.get("value", "").strip()
    expected = (f.get("expected_on") or "").strip() or None
    if expected:
        from datetime import date
        try:
            date.fromisoformat(expected)
        except ValueError:
            raise ValueError("Enter the decision date like 2026-12-31.")
    owner = opt_int(f.get("owner_id"))
    if owner and not db.execute("SELECT 1 FROM users WHERE id=? AND active=1", (owner,)).fetchone():
        owner = None
    source = " ".join((f.get("source") or "").split())[:60] or None
    return dict(value=to_cents(value) if value else None, expected_on=expected, owner_id=owner, source=source)


def _contact_for(db, f):
    """The deal's customer: one picked, or a new one from the name, phone and email typed in."""
    cid = opt_int(f.get("contact_id"))
    if cid:
        c = db.execute("SELECT id FROM contacts WHERE id=? AND kind='customer'", (cid,)).fetchone()
        if not c:
            raise ValueError("Pick the customer again.")
        return cid, False
    name = " ".join((f.get("new_name") or "").split())[:200]
    if not name:
        raise ValueError("Pick a customer, or type the new customer's name.")
    email = (f.get("new_email") or "").strip()[:200] or None
    phone = (f.get("new_phone") or "").strip()[:60] or None
    same = db.execute("SELECT id FROM contacts WHERE kind='customer' AND active=1 AND (lower(name)=lower(?)"
                      " OR (? IS NOT NULL AND lower(email)=lower(?)) OR (? IS NOT NULL AND phone=?)) LIMIT 1",
                      (name, email, email, phone, phone)).fetchone()
    if same:
        return same["id"], False   # already a customer: no duplicate
    cid = db.execute("INSERT INTO contacts (kind, name, email, phone, owner_id) VALUES ('customer',?,?,?,?)",
                     (name, email, phone, opt_int(f.get("owner_id")))).lastrowid
    from .. import inbox
    inbox.match_new_contact(db, cid)
    return cid, True


@bp.route("/reports")
def reports():
    """Win rate, lead source to cash, response time, sales cycle, the forecast and activity, for a date range."""
    from datetime import date, timedelta
    db = get_db()
    today = date.today()
    start = request.args.get("start") or (today - timedelta(days=90)).isoformat()
    end = request.args.get("end") or today.isoformat()
    try:
        date.fromisoformat(start), date.fromisoformat(end)
    except ValueError:
        flash("Enter dates like 2026-12-31.", "error")
        start, end = (today - timedelta(days=90)).isoformat(), today.isoformat()
    data = crm.reports(db, start, end, today)
    db.commit()   # what sync worked out from the quotes is kept
    return render_template("crm/reports.html", start=start, end=end, stage_names=crm.STAGE_NAMES, **data)


@bp.route("/tasks")
def tasks():
    """Next steps (call-backs) still to do: mine by default, overdue first."""
    from datetime import date, timedelta
    from .today import visible_kinds
    db = get_db()
    who = request.args.get("who", "me")
    today = g.get("today") or date.today().isoformat()
    kinds = visible_kinds() or ["none"]
    where = [f"c.kind IN ({','.join('?' * len(kinds))})", "n.follow_up_on IS NOT NULL", "n.done_at IS NULL"]
    args = list(kinds)
    if who == "me":
        where.append("(n.assigned_to=? OR (n.assigned_to IS NULL AND n.user_id=?))")
        args += [_uid(), _uid()]
    elif who != "all" and opt_int(who):
        where.append("n.assigned_to=?")
        args.append(opt_int(who))
    rows = db.execute(
        "SELECT n.*, c.name cname, c.phone cphone, c.kind ckind, a.full_name afull, a.username aname, d.title dtitle"
        " FROM contact_notes n JOIN contacts c ON c.id=n.contact_id LEFT JOIN users a ON a.id=n.assigned_to"
        " LEFT JOIN deals d ON d.id=n.deal_id WHERE " + " AND ".join(where) + " ORDER BY n.follow_up_on, n.id",
        args).fetchall()
    soon = (date.fromisoformat(today) + timedelta(days=14)).isoformat()
    groups = [("Overdue", [r for r in rows if r["follow_up_on"] < today]),
              ("Today", [r for r in rows if r["follow_up_on"] == today]),
              ("Next two weeks", [r for r in rows if today < r["follow_up_on"] <= soon]),
              ("Later", [r for r in rows if r["follow_up_on"] > soon])]
    return render_template("crm/tasks.html", groups=groups, who=who, people=crm.users(db), today=today,
                           total=len(rows))


@bp.route("/deal/new", methods=["GET", "POST"])
@guarded
def new():
    db = get_db()
    if request.method == "POST":
        f = request.form
        cid, made = _contact_for(db, f)
        v = _form_values(db, f)
        did = crm.create(db, cid, f.get("title"), f.get("stage") or "new", user_id=_uid(), **v)
        first = (f.get("note") or "").strip()[:2000]
        if first:
            db.execute("INSERT INTO contact_notes (contact_id, date, note, user_id) VALUES (?, date('now','localtime'),"
                       " ?, ?)", (cid, first, _uid()))
        audit(db, "deal_new", f"{f.get('title')} ({'new customer' if made else 'customer ' + str(cid)})")
        flash("Deal added." + (" The customer is new, so they've been added to Customers too." if made else ""), "ok")
        return redirect(_safe(request.form.get("back")))
    c = None
    if request.args.get("contact"):
        c = db.execute("SELECT * FROM contacts WHERE id=? AND kind='customer'", (opt_int(request.args["contact"]),)
                       ).fetchone()
    customers = db.execute("SELECT id, name FROM contacts WHERE kind='customer' AND active=1 ORDER BY name").fetchall()
    return render_template("crm/deal.html", d=None, c=c, customers=customers, people=crm.users(db),
                           stages=crm.STAGES, sources=crm.SOURCES, back=request.args.get("back"))


@bp.route("/deal/<int:did>", methods=["GET", "POST"])
@guarded
def edit(did):
    db = get_db()
    d = crm.get(db, did) or abort(404)
    if request.method == "POST":
        f = request.form
        v = _form_values(db, f)
        title = " ".join((f.get("title") or "").split())[:200]
        if not title:
            raise ValueError("Give the deal a short name.")
        db.execute("UPDATE deals SET title=?, value=?, source=?, owner_id=?, expected_on=? WHERE id=?",
                   (title, v["value"], v["source"], v["owner_id"], v["expected_on"], did))
        stage = f.get("stage") or d["stage"]
        if stage != d["stage"]:
            crm.move(db, did, stage, f.get("lost_reason"), _uid())
        audit(db, "deal_edit", title)
        flash("Deal saved.", "ok")
        return redirect(url_for("crm.pipeline"))
    return render_template("crm/deal.html", d=d, c=None, customers=[], people=crm.users(db), stages=crm.STAGES,
                           sources=crm.SOURCES, back=None, log_kinds=crm.LOG_KINDS)


@bp.route("/deal/<int:did>/move", methods=["POST"])
@guarded
def move(did):
    db = get_db()
    d = crm.move(db, did, request.form.get("stage") or "", request.form.get("lost_reason"), _uid())
    audit(db, "deal_move", f"{d['title']} to {crm.STAGE_NAMES[d['stage']]}")
    flash(f"\"{d['title']}\" is now {crm.STAGE_NAMES[d['stage']]}.", "ok")
    return redirect(_safe(request.form.get("back")))


# ---------------------------------------------------------------- incoming email (riyeser/inbox.py)
@bp.route("/inbox")
def inbox():
    from .. import inbox as IB
    db = get_db()
    st = IB.settings(db)
    if st and (request.args.get("check") or IB.due(db)):
        try:
            kept, known = IB.check(db)
            db.commit()
            if request.args.get("check"):
                flash(f"{kept} new email{'' if kept == 1 else 's'}" + (f", {known} from people you know." if kept else ".")
                      , "ok")
        except ValueError as e:
            flash(str(e), "error")
    c = db.execute("SELECT imap_checked_at, imap_error FROM company WHERE id=1").fetchone()
    known = db.execute("SELECT e.*, c.name cname, c.kind ckind FROM inbox_emails e JOIN contacts c ON c.id=e.contact_id"
                       " ORDER BY e.sent_at DESC LIMIT 60").fetchall()
    unknown = db.execute("SELECT * FROM inbox_emails WHERE contact_id IS NULL AND dismissed_at IS NULL"
                         " ORDER BY sent_at DESC LIMIT 60").fetchall()
    return render_template("crm/inbox.html", set_up=bool(st), checked=c["imap_checked_at"], error=c["imap_error"],
                           known=known, unknown=unknown)


@bp.route("/inbox/<int:eid>/lead", methods=["POST"])
@guarded
def inbox_lead(eid):
    """An email from someone not in Riyeser: they become a customer, with a new lead from the email."""
    from .. import inbox as IB
    db = get_db()
    e = db.execute("SELECT * FROM inbox_emails WHERE id=? AND contact_id IS NULL", (eid,)).fetchone()
    if not e:
        raise ValueError("That email is already with a customer.")
    cid = db.execute("SELECT id FROM contacts WHERE kind='customer' AND lower(email)=?", (e["from_addr"],)).fetchone()
    if cid:
        cid = cid["id"]
    else:
        cid = db.execute("INSERT INTO contacts (kind, name, email, source, owner_id) VALUES ('customer',?,?,'Email',?)",
                         ((e["from_name"] or e["from_addr"])[:200], e["from_addr"], _uid())).lastrowid
    IB.match_new_contact(db, cid)
    title = (e["subject"] or "Email enquiry").strip()[:120]
    if title.lower().startswith(("re:", "fw:", "fwd:")):
        title = title.split(":", 1)[1].strip() or "Email enquiry"
    did = crm.create(db, cid, title, source="Email", owner_id=_uid(), user_id=_uid())
    audit(db, "lead_from_email", f"{e['from_addr']}: {title}")
    flash("They're now a customer, with a new lead on the Pipeline.", "ok")
    return redirect(url_for("crm.edit", did=did))


@bp.route("/inbox/<int:eid>/clear", methods=["POST"])
@guarded
def inbox_clear(eid):
    get_db().execute("UPDATE inbox_emails SET dismissed_at=datetime('now','localtime') WHERE id=? AND contact_id IS NULL",
                     (eid,))
    return redirect(url_for("crm.inbox"))
