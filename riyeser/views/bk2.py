"""Riyeser Bookings on this PC: the new Bookings screens (static/bookings2: app.js, the same file as the online
Riyeser Bookings, and local.js) and their data (riyeser/bk_local.py), kept in this company file. See bk_local.py."""
import csv
import hashlib
import io
import os
import re
from datetime import date

from flask import Blueprint, Response, render_template, request, jsonify, g, url_for, current_app

from .. import bk_local as K
from .. import perms
from ..db import get_db, write_txn

bp = Blueprint("bk2", __name__, url_prefix="/bk2")


def level():
    """0-3, from the person's Bookings access (Users & roles, or their Riyeser Central profile when linked)."""
    if not g.get("user"):
        return 0
    try:
        return max(0, min(3, int(perms.level("bookings"))))
    except Exception:  # noqa: BLE001
        return 0


def _stamp():
    h = hashlib.sha256()
    for f in ("app.js", "app.css", "local.js"):
        try:
            with open(os.path.join(current_app.static_folder, "bookings2", f), "rb") as fh:
                h.update(fh.read())
        except OSError:
            pass
    return h.hexdigest()[:8]


@bp.route("/")
def index():
    db = get_db()
    K.ensure_schema(db)
    db.commit()
    u = g.user
    co = g.get("company") or {}
    links = [dict(href=url_for("contacts.index", kind="customer"), label="Customers (all programs)")]
    if perms.can("setup"):
        links.append(dict(href=url_for("branding.index"), label="Business details"))
    if u and u["role"] == "admin":
        links.append(dict(href=url_for("auth.users"), label="Users & roles"))
    links += [dict(href=url_for("backups.index"), label="Backups"), dict(href=url_for("core.linked"), label="Linked to Riyeser"),
              dict(href=url_for("help.index"), label="Help")]
    v = _stamp()
    cfg = dict(api=url_for("bk2.index").rstrip("/") + "/api", app=url_for("static", filename="bookings2/app.js") + "?v=" + v,
               level=level(), user_id=u["id"] if u else None, user_name=(u["full_name"] or u["username"]) if u else "",
               role="admin" if u and u["role"] == "admin" else "", business=(co.get("name") if hasattr(co, "get") else None) or "Your business",
               currency=K.company_currency(db), symbol=_symbol(db),
               settings_url=url_for("core.country") if perms.can("setup") else "", timezone=K.setting(db, "timezone"), links=links)
    return render_template("bk2/index.html", cfg=cfg, v=v, plan=plan_notice(db))


def _symbol(db):
    try:
        from ..countries import money_format
        co = db.execute("SELECT * FROM company WHERE id=1").fetchone()
        return money_format(dict(co) if co else {}).get("symbol") or "$"
    except Exception:  # noqa: BLE001
        return "$"


def _err(e, status=400):
    return jsonify(error=dict(message=str(e), code=getattr(e, "code", "invalid"))), status


def _read(fn):
    db = get_db()
    K.ensure_schema(db)
    try:
        write_txn(db)          # reading also notes what POS / Invoices finished (reconcile)
        out = fn(db)
        db.commit()
        return jsonify(out)
    except K.BookingError as e:
        db.rollback()
        return _err(e, 403 if e.code == "forbidden" else 400)


def _write(fn):
    db = get_db()
    K.ensure_schema(db)
    try:
        write_txn(db)          # one writer at a time: two tills can't take the same time
        out = fn(db, request.get_json(silent=True) or {})
        db.commit()
        return jsonify(out if out is not None else {"ok": True})
    except K.BookingError as e:
        db.rollback()
        return _err(e, 403 if e.code == "forbidden" else 400)
    except (ValueError, TypeError) as e:
        db.rollback()
        return _err(K.BookingError("invalid", str(e) or "Check the details and try again."))


uid = lambda: g.user["id"] if g.get("user") else None   # noqa: E731


@bp.route("/api/state")
def api_state():
    return _read(lambda db: K.state(db, level(), uid()))


@bp.route("/api/free")
def api_free():
    a = request.args
    return _read(lambda db: K.availability(db, a.get("svc"), (a.get("d") or "")[:10], a.get("staff") or None, level=level()))


@bp.route("/api/explain")
def api_explain():
    a = request.args
    return _read(lambda db: K.explain(db, a.get("svc"), a.get("at"), a.get("staff") or None))


@bp.route("/api/conversions")
def api_conversions():
    return _read(lambda db: K.conversions_of(db, request.args.get("id")) if level() >= 2 else [])


def plan_notice(db):
    """The free trial or plan line for the top of the screens, and whether new bookings are paused (riyeser/plan.py)."""
    from .. import plan as P
    from ..edition import is_bookings_app
    if not is_bookings_app():
        return None
    p = P.plan(db, "bookings")
    if p["licensed"]:
        return None
    if p["locked"]:
        return dict(locked=True, text=P.capped_message("bookings"))
    return dict(locked=False, text=f"Free trial · {p['left']} days left" + (f". Then {P.PRICES['bookings']}: add it from your Riyeser home page." if p["warn"] else ""))


@bp.route("/api/book", methods=["POST"])
def api_book():
    def go(db, d):
        n = plan_notice(db)
        if n and n["locked"]:
            raise K.BookingError("plan", n["text"])
        return K.book(db, d, level(), uid())
    return _write(go)


@bp.route("/api/move", methods=["POST"])
def api_move():
    return _write(lambda db, d: K.reschedule(db, d.get("id"), d.get("version"), d, level()))


@bp.route("/api/cancel", methods=["POST"])
def api_cancel():
    return _write(lambda db, d: K.cancel(db, d.get("id"), d.get("version"), d.get("reason"), d.get("late_fee"), level()))


@bp.route("/api/status", methods=["POST"])
def api_status():
    return _write(lambda db, d: K.set_status(db, d.get("id"), d.get("status"), level(), uid()))


@bp.route("/api/service", methods=["POST"])
def api_service():
    return _write(lambda db, d: K.service_save(db, d, level()))


@bp.route("/api/resource", methods=["POST"])
def api_resource():
    return _write(lambda db, d: K.resource_save(db, d, level()))


@bp.route("/api/customer", methods=["POST"])
def api_customer():
    def go(db, d):
        if level() < 2:
            raise K.BookingError("forbidden", "Your access to Bookings is View only. Ask the owner.")
        return K.customer_save(db, d)
    return _write(go)


@bp.route("/api/customer-check")
def api_customer_check():
    return _read(lambda db: K.customer_check(db, request.args.get("id"), level()))


@bp.route("/api/customer-delete", methods=["POST"])
def api_customer_delete():
    def go(db, d):
        out = K.customer_delete(db, d.get("id"), level())
        from ..db import audit
        who = (g.user["username"] if g.get("user") else "?")
        audit(db, "customer_deleted" if out["done"] == "deleted" else "customer_cleared",
              f"Bookings: customer #{out['id']} {'deleted' if out['done'] == 'deleted' else 'contact details cleared and hidden'} by {who}")
        return out
    return _write(go)


PHONE = re.compile(r"^\+?[0-9 ()\-]{3,40}$")


def _csv(rows, name):
    buf = io.StringIO()
    w = csv.writer(buf)
    for r in rows:   # a cell starting with = + - @ would run as a formula in Excel: written as text
        w.writerow([("'" + v) if isinstance(v, str) and v[:1] in ("=", "+", "-", "@") and not PHONE.match(v) else v for v in r])
    return Response("\ufeff" + buf.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{name}-{date.today().isoformat()}.csv"',
                             "Cache-Control": "no-store"})


@bp.route("/api/export/<what>.csv")
def api_export(what):
    if level() < 3:
        return _err(K.BookingError("forbidden", "Only Full access can export."), 403)
    if what not in ("customers", "bookings"):
        return _err(K.BookingError("not_found", "Nothing to export."), 404)
    db = get_db()
    K.ensure_schema(db)
    rows = K.customers_csv_rows(db) if what == "customers" else K.bookings_csv_rows(db)
    from ..db import audit
    audit(db, "export", f"Bookings: {what} exported ({len(rows) - 1} rows) by {g.user['username'] if g.get('user') else '?'}")
    db.commit()
    return _csv(rows, what)


@bp.route("/api/leave", methods=["POST"])
def api_leave():
    return _write(lambda db, d: K.leave_add(db, d.get("resource"), d.get("starts"), d.get("ends"), d.get("note"), level(), uid()))


@bp.route("/api/settings", methods=["POST"])
def api_settings():
    def go(db, d):
        if level() < 3:
            raise K.BookingError("forbidden", "Only Full access can change Bookings settings.")
        if "timezone" in d:
            K.set_setting(db, "timezone", str(d["timezone"] or "")[:60])
    return _write(go)


@bp.route("/api/convert", methods=["POST"])
def api_convert():
    def go(db, d):
        c = d.get("amount_cents")
        return K.convert(db, d.get("id"), d.get("destination"), d.get("description"), int(c) if c is not None else None, level(), uid())
    return _write(go)


@bp.route("/api/conversion-close", methods=["POST"])
def api_conversion_close():
    return _write(lambda db, d: K.conversion_close(db, d.get("id"), level()))
