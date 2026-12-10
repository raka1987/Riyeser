"""Multi-shop (step 0): this file's shop and what it is sending to Riyeser online, for administrators; the till's chip.

Shops, PCs, who can see what and each shop's settings (day end, time zone) are set in the Control centre
(Shops, People → Access) and checked by Riyeser online. This page shows them and lets an administrator pause sending,
send now, or stop this PC sending. Nothing here ever pops up at the till.
"""
from flask import Blueprint, render_template, request, redirect, url_for, flash, jsonify, current_app, g

from ..db import get_db
from .. import multishop as M, shop_sync as S
from . import admin_only

bp = Blueprint("multishop", __name__, url_prefix="/multishop")

CHANGE_WORDS = {"stock_adjust": "Stock count or adjustment", "stock_receive": "Delivery", "transfer_out": "Stock sent to another shop",
                "transfer_in": "Stock from another shop", "product": "Product or price", "staff": "Till staff"}
KIND_WORDS = {"sale": "Sale", "refund": "Refund", "return": "Return (no receipt)", "void": "Void",
              "till_close": "Till closed", "stock_snapshot": "Stock figures"}


@bp.route("/status")
def status():
    """The till's chip (polled every 30 s). Signed-in people only (the app's own sign-in check)."""
    if not g.get("user"):
        return jsonify(on=False), 401
    return jsonify(S.status(get_db()))


@bp.route("/", methods=["GET", "POST"])
@admin_only
def settings():
    db = get_db()
    if request.method == "POST":
        what = request.form.get("do")
        if what == "pause":
            M.state_put(db, "paused", "1")
            flash("Sending is paused. Sales still work and wait here until you start it again.", "ok")
        elif what == "resume":
            M.state_put(db, "paused", None)
            M.state_put(db, "next_at", None)
            flash("Sending again.", "ok")
        elif what == "send":
            M.state_put(db, "next_at", None)
            a = S.agent_for(current_app)
            if a:
                a.send_now()
            flash("Sending now. It takes a few seconds when there is internet.", "ok")
        elif what == "leave":
            M.leave(db)
            flash("This PC no longer sends to Riyeser online. Anything not sent yet stays here, safe.", "ok")
        db.commit()
        return redirect(url_for("multishop.settings"))
    recent = db.execute("SELECT seq, kind, occurred_at, business_date, acked_at, refused, tries FROM sync_outbox"
                        " ORDER BY seq DESC LIMIT 25").fetchall()
    from .. import shop_changes as SC
    return render_template("multishop/settings.html", site=M.site(db), st=S.status(db), recent=recent,
                           kinds=KIND_WORDS, paused=M.state_get(db, "paused") == "1", online=SC.recent(db),
                           change_words=CHANGE_WORDS)
