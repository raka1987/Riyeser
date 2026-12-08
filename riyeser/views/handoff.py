"""The Bookings tab in POS and Invoices (Setup isn't needed): bookings sent here with Convert to Sale in Riyeser
Bookings (riyeser.com/link/bookings), waiting to be opened, and the drafts opened from them. See booking_handoff.py."""
from flask import Blueprint, render_template, redirect, url_for, flash, g

from .. import booking_handoff as bh
from ..db import get_db, audit, write_txn
from ..edition import is_pos_app
from . import guarded

bp = Blueprint("handoff", __name__, url_prefix="/from-bookings")


def _dest():
    return "pos" if is_pos_app() else "invoices"


def _ws():
    from .. import company_profile
    try:
        return (company_profile.read() or {}).get("workspace_id")
    except Exception:   # noqa: BLE001  no company.json: standalone
        return None


@bp.route("/")
def index():
    db = get_db()
    bh.ensure_schema(db)
    write_txn(db)
    bh.reconcile(db)        # what happened to each draft since last time goes back to Bookings
    db.commit()
    dest = _dest()
    waiting = bh.read_waiting(dest, _ws())
    mine = {h["conv_id"]: h for h in db.execute("SELECT * FROM booking_handoffs ORDER BY created_at DESC LIMIT 200")}
    items = [x for x in (waiting or {}).get("items", []) if x["id"] not in mine or mine[x["id"]]["state"] == "closed"]
    recent = list(mine.values())[:50]
    return render_template("handoff/index.html", dest=dest, dest_name=bh.DEST[dest], linked=waiting is not None,
                           at=(waiting or {}).get("at"), items=items, recent=recent, money=bh._money)


@bp.route("/<conv>/open", methods=["POST"])
@guarded
def open_draft(conv):
    db = get_db()
    dest = _dest()
    item = next((x for x in (bh.read_waiting(dest, _ws()) or {}).get("items", []) if x["id"] == conv), None)
    bh.ensure_schema(db)
    h = db.execute("SELECT * FROM booking_handoffs WHERE conv_id=?", (conv,)).fetchone()
    if not item and not h:
        raise ValueError("That booking isn't waiting here any more. Riyeser Central refreshes the list every few minutes.")
    write_txn(db)
    h = bh.open_draft(db, item, dest, g.user["id"]) if item else h
    audit(db, "booking_handoff", f"{h['booking_ref']} -> {h['draft_ref']}")
    if h["pos_order_id"]:
        flash(f"{h['draft_ref']} is ready on the till for {h['customer']}: open it from the held sales, add what to charge and take payment.", "ok")
        return redirect(url_for("pos.register", order=h["pos_order_id"]))
    flash(f"Quote {h['draft_ref']} made for {h['customer']}. Check the price, then Convert to invoice to issue it.", "ok")
    return redirect(url_for("documents.view", doc_id=h["document_id"]))


@bp.route("/<conv>/close", methods=["POST"])
@guarded
def close_draft(conv):
    db = get_db()
    write_txn(db)
    if bh.close_draft(db, conv):
        flash("Draft closed. The booking isn't billed: it shows Ready to bill again in Bookings.", "ok")
    return redirect(url_for("handoff.index"))


# ---------------------------------------------------------------- today's bookings on the till (owner, 8 Dec 2026)
# The till's From Bookings tab lists today's bookings on the till itself (templates/pos/front.html), instead of going
# to the back office. Start sale uses Bookings' own Convert to Sale (bk_local.convert: a held sale with the booking's
# service and customer) and opens it on the till; Check in is the booking's own "Checked in" status (bk_local.set_status).
# Settings → General settings → "Show today's bookings on the till" (features.till_bookings_on) turns it off.
HERE = ("arrived", "checked_in", "in_progress")


def _till_level():
    """Bookings access for the till: a person who can sell may start a booking's sale and check its customer in."""
    from .. import perms
    try:
        lv = int(perms.level("bookings"))
    except Exception:   # noqa: BLE001
        lv = 0
    return max(lv, 2 if perms.can("sales", perms.EDIT) else 0)


def _till_ok():
    from .. import features
    return is_pos_app() and features.till_bookings_on()


def today_bookings(db):
    from .. import bk_local as K
    from .. import biz_time
    K.ensure_schema(db)
    day = biz_time.today_iso(db)
    rows = db.execute(
        "SELECT b.*, s.name service, s.price_cents, s.product_ref, c.name customer FROM bk2_bookings b"
        " JOIN bk2_services s ON s.id=b.service_id LEFT JOIN contacts c ON c.id=b.contact_id"
        " WHERE b.starts >= ? AND b.starts < ? AND b.status NOT IN ('cancelled','no_show') ORDER BY b.starts, b.ref",
        (day + " 00:00", day + " 99")).fetchall()
    staff = {}
    for a in db.execute("SELECT a.booking_id, r.name FROM bk2_allocations a JOIN bk2_resources r ON r.id=a.resource_id"
                        " JOIN bk2_bookings b ON b.id=a.booking_id WHERE b.starts >= ? AND b.starts < ?"
                        " ORDER BY r.kind='staff' DESC, lower(r.name)", (day + " 00:00", day + " 99")):
        staff.setdefault(a["booking_id"], []).append(a["name"])
    conv = {c["booking_id"]: c for c in db.execute("SELECT * FROM bk2_conversions WHERE state IN ('draft','billed')")}
    out = []
    for b in rows:
        cv = conv.get(b["id"])
        t = b["starts"][11:16]
        out.append(dict(id=b["id"], ref=b["ref"], time=f"{int(t[:2])}:{t[3:5]}" if t[:2].isdigit() else t,
                        customer=b["customer"] or "Walk-in", service=b["service"] + (f" ×{b['quantity']}" if (b["quantity"] or 1) > 1 else ""),
                        staff=", ".join(staff.get(b["id"], [])), status=b["status"], here=b["status"] in HERE,
                        done=b["status"] == "done", billed=b["bill_state"] == "billed" or bool(cv and cv["state"] == "billed"),
                        billed_ref=b["billed_ref"] or (cv["financial_ref"] if cv else None),
                        order_id=cv["pos_order_id"] if cv and cv["state"] == "draft" else None))
    return day, out


@bp.route("/today.json")
def till_today():
    from flask import jsonify
    if not _till_ok():
        return jsonify(ok=False, error="Today's bookings aren't shown on the till. Turn them on in Settings."), 404
    db = get_db()
    from .. import bk_local as K
    K.ensure_schema(db)
    write_txn(db)
    K.reconcile(db)          # a sale finished on the till since: Billed
    db.commit()
    day, rows = today_bookings(db)
    return jsonify(ok=True, day=day, bookings=rows)


def _till_write(fn):
    from flask import jsonify, request
    from .. import bk_local as K
    if not _till_ok():
        return jsonify(ok=False, error="Today's bookings aren't shown on the till. Turn them on in Settings."), 404
    d = request.get_json(silent=True) or {}
    db = get_db()
    K.ensure_schema(db)
    try:
        write_txn(db)
        out = fn(db, K, str(d.get("id") or ""))
        db.commit()
        return jsonify(ok=True, **out)
    except K.BookingError as e:
        db.rollback()
        return jsonify(ok=False, error=str(e)), 403 if e.code == "forbidden" else 400


@bp.route("/till/check-in", methods=["POST"])
def till_check_in():
    def go(db, K, bid):
        b = K.set_status(db, bid, "checked_in", _till_level(), g.user["id"])
        audit(db, "booking_check_in", b["ref"])
        return dict(booking=b)
    return _till_write(go)


@bp.route("/till/start-sale", methods=["POST"])
def till_start_sale():
    def go(db, K, bid):
        b = db.execute("SELECT b.*, s.name service, s.price_cents FROM bk2_bookings b JOIN bk2_services s ON s.id=b.service_id"
                       " WHERE b.id=?", (bid,)).fetchone()
        if not b:
            K.fail("not_found", "That booking isn't there any more. Tap From Bookings to refresh the list.")
        qty = b["quantity"] or 1
        desc = b["service"] + (f" ×{qty}" if qty > 1 else "")
        c = K.convert(db, b["id"], "pos", desc, (b["price_cents"] or 0) * qty, _till_level(), g.user["id"])
        if not c.get("pos_order_id"):
            K.fail("invalid", "This booking's sale isn't on the till.")
        o = db.execute("SELECT status FROM pos_orders WHERE id=?", (c["pos_order_id"],)).fetchone()
        if not o or o["status"] not in ("open", "billing"):
            K.fail("already", "This booking's sale was already finished or closed.")
        audit(db, "booking_till_sale", f"{b['ref']} -> {c['draft_ref']}")
        return dict(order_id=c["pos_order_id"], draft_ref=c["draft_ref"])
    return _till_write(go)
