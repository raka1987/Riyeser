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
