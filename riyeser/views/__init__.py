"""Shared view helpers."""
import json
import re
import secrets
from functools import wraps
from urllib.parse import urlparse

from flask import flash, redirect, request, g, abort, session

from ..db import get_db, to_cents, write_txn
from ..ledger import PostingError


def lookups(db=None):
    db = db or get_db()
    return dict(
        accounts=db.execute("SELECT * FROM accounts WHERE active=1 ORDER BY code").fetchall(),
        bank_accounts=db.execute("SELECT * FROM accounts WHERE active=1 AND is_bank=1 ORDER BY code").fetchall(),
        tax_codes=db.execute("SELECT * FROM tax_codes ORDER BY code").fetchall(),
        jobs=db.execute("SELECT * FROM jobs WHERE active=1 ORDER BY code").fetchall(),
    )


def opt_int(v):
    try:
        return int(v) if v not in (None, "") else None
    except ValueError:
        return None


def opt_float(v, default=0.0):
    try:
        return float(str(v).replace(",", "")) if v not in (None, "") else default
    except ValueError:
        return default


def form_lines(fields):
    """Zip parallel request.form lists ('line_<field>') into a list of dicts."""
    cols = {f: request.form.getlist(f"line_{f}") for f in fields}
    n = max((len(v) for v in cols.values()), default=0)
    return [{f: (cols[f][i] if i < len(cols[f]) else "") for f in fields} for i in range(n)]


def guarded(fn):
    """Wrap a POST handler: commit on success, rollback + flash on PostingError/ValueError."""
    @wraps(fn)
    def wrapper(*a, **kw):
        db = get_db()
        try:
            resp = fn(*a, **kw)
            db.commit()
            return resp
        except (PostingError, ValueError) as e:
            db.rollback()
            flash(str(e), "error")
            keep_form(db)
            return redirect(request.referrer or request.path)
    return wrapper


# ---------------------------------------------------------------- a form that failed keeps what was typed
# Owner, 7 Dec 2026: "when a prompt pops up with an error it deletes everything you just typed". A save that fails is
# sent back to its page (guarded, above), which used to show the form empty again. Now what was sent is kept for that
# page's next view (form_refill, one row, an hour at most) and riyeser/static/app.js puts it back into the form.
# Never kept: passwords, PINs, secrets and tokens (they're typed again). A chosen file can't be put back.
NEVER_KEEP = re.compile(r"password|secret|token|csrf|^_once$|(^|_)pin($|_)", re.I)


def keep_form(db):
    try:
        if request.method != "POST":
            return
        fields = {k: request.form.getlist(k) for k in request.form if not NEVER_KEEP.search(k)}
        files = sorted({k for k, v in request.files.items(multi=True) if getattr(v, "filename", "")})
        if not fields and not files:
            return
        path = urlparse(request.referrer).path if request.referrer else request.path
        key = secrets.token_hex(12)
        db.execute("CREATE TABLE IF NOT EXISTS form_refill (key TEXT PRIMARY KEY, path TEXT NOT NULL, data TEXT NOT NULL,"
                   " created_at TEXT NOT NULL DEFAULT (datetime('now')))")
        db.execute("DELETE FROM form_refill WHERE created_at < datetime('now', '-1 hour')")
        db.execute("INSERT INTO form_refill (key, path, data) VALUES (?,?,?)",
                   (key, path, json.dumps({"fields": fields, "files": files})))
        db.commit()
        session["_refill"] = key
    except Exception:  # noqa: BLE001  (never let this hide the real error message)
        pass


def refill_data():
    """For base.html: what a failed save sent, once, on the page it came from (else None)."""
    key = session.get("_refill")
    if not key or request.method != "GET":
        return None
    session.pop("_refill", None)
    try:
        db = get_db()
        row = db.execute("SELECT path, data FROM form_refill WHERE key=?", (key,)).fetchone()
        db.execute("DELETE FROM form_refill WHERE key=?", (key,))
        db.commit()
    except Exception:  # noqa: BLE001
        return None
    if not row or row["path"] != request.path:
        return None
    return json.loads(row["data"])


def once(fn):
    """A form sent twice (a double click on Save, a refresh, a lost reply sent again) is saved once. Every POST form
    carries a one-off "_once" token (riyeser/static/app.js adds it); the first save keeps the token with where it
    went, and the same token again just goes there. Put it under @guarded: a save that fails is rolled back, token
    and all, so the corrected form can be sent again."""
    @wraps(fn)
    def wrapper(*a, **kw):
        token = (request.form.get("_once") or "").strip()[:64]
        if not token:
            return fn(*a, **kw)
        db = get_db()
        write_txn(db)  # a second copy arriving at the same moment waits here, then finds the first one's token
        db.execute("CREATE TABLE IF NOT EXISTS form_submits (token TEXT PRIMARY KEY, location TEXT,"
                   " created_at TEXT NOT NULL DEFAULT (datetime('now')))")
        done = db.execute("SELECT location FROM form_submits WHERE token=?", (token,)).fetchone()
        if done:
            flash("That was already saved (the form was sent twice), so it wasn't saved again.", "ok")
            return redirect(done["location"] or request.referrer or request.path)
        db.execute("DELETE FROM form_submits WHERE created_at < datetime('now', '-7 days')")
        db.execute("INSERT INTO form_submits (token) VALUES (?)", (token,))
        resp = fn(*a, **kw)
        loc = getattr(resp, "location", None)
        if loc:
            db.execute("UPDATE form_submits SET location=? WHERE token=?", (loc, token))
        return resp
    return wrapper


def admin_only(fn):
    @wraps(fn)
    def wrapper(*a, **kw):
        if not g.user or g.user["role"] != "admin":
            abort(403)
        return fn(*a, **kw)
    return wrapper


__all__ = ["lookups", "opt_int", "opt_float", "form_lines", "guarded", "once", "admin_only", "to_cents"]
