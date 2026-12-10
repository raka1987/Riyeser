"""Settings → Link to a shop (POS) / Setup → Link to a shop (Accounting and the other programs): riyeser/shop_link.py.

Administrators only. Four steps on one page: Call head office, Say which branch, Head office accepts (the matching
number; the page checks quietly every few seconds), Linked and tested. Then: Linked to <branch> since <date>, with
Unlink (an administrator's PIN and a reason). Every message is on the page; nothing pops up.
"""
from flask import Blueprint, render_template, request, redirect, url_for, flash, jsonify, current_app, g, session

from ..db import get_db
from .. import shop_link as L, shop_sync as S, multishop as M
from . import admin_only

bp = Blueprint("shop_link", __name__, url_prefix="/shop-link")


def _online():
    return current_app.config.get("SHOP_LINK_ONLINE") or L.Online()


def _me():
    return L.signed_in(g.user["id"]) if g.get("user") else None


def _my_business():
    from ..password_reset import linked_business
    b = linked_business()
    return (b or {}).get("name") or ""


@bp.route("/", methods=["GET"])
@admin_only
def index():
    db = get_db()
    st = L.state(db)
    if st["request"] and st["request"].get("status") in ("pending", "accepted"):
        st["request"] = L.check(db, _online(), current_app.config["DATABASE"])
        db.commit()
        if (st["request"] or {}).get("status") == "linked":   # accepted just now: the test's result first
            return redirect(url_for("shop_link.index", step="result"))
        st = L.state(db)
    step = request.args.get("step", "")
    info = None
    if st["linked"] and step != "result":
        info = L.refresh_info(db, _online())
        db.commit()
    req = st["request"] or {}
    if st["linked"]:
        view = "result" if step == "result" and st["result"] else "linked"
    elif req.get("status") == "pending":
        view = "waiting"
    elif req.get("status") in ("declined", "expired", "cancelled", "gone"):
        view = "answered"
    elif st["call"] and step == "branch":
        view = "branch"
    else:
        view = "call"
    sync = S.status(db)
    left = session.pop("shop_link_said", None) or {}
    extra = left.get("kw") or {}
    if left.get("view") in ("call", "branch") and view in ("call", "branch"):
        view = left["view"]
    return render_template("shop_link/index.html", view=view, st=st, req=req, info=info or st["info"] or {}, sync=sync,
                           me=_me(), program=L.program_name(), pc=L.pc_name(), kinds=L.KIND_WORDS, pc_words=L.PC_WORDS,
                           unlink_why=L.UNLINK_WHY, error=left.get("error"), typed=extra.pop("typed", request.args.get("code", "")),
                           my_business=_my_business(), is_pos=L.program_key() == "pos", sl=L, **extra)


def _page(view, error=None, status=200, **kw):
    """A message for the page, shown after going back to it (the menu and the address stay on Link to a shop)."""
    session["shop_link_said"] = {"view": view, "error": error, "kw": kw}
    return redirect(url_for("shop_link.index", step="branch" if view == "branch" else None))


@bp.route("/sign-in", methods=["POST"])
@admin_only
def sign_in():
    """The Riyeser account that asks (the request records who asked). Kept in memory only, for a while."""
    from .. import password_reset as pr
    email = request.form.get("email", "").strip()[:200]
    pw = request.form.get("password", "")
    code = "".join(request.form.get("code", "").split())
    try:
        x = pr.owner_sign_in(email, pw)
        if x.get("factor_id"):
            if not (len(code) == 6 and code.isdigit()):
                return _page("call", dict(kind="signin", title="Type the code from your authenticator app",
                                          message="Your Riyeser account uses two-step log-in: type the 6-digit code too."), 400, need_code=True, email=email)
            x["token"] = pr.owner_two_step(x, code)
    except pr.ResetError as e:
        return _page("call", dict(kind="signin", title="Couldn't log in", message=e.message), 401, email=email)
    L.remember(g.user["id"], x["token"], email)
    return redirect(url_for("shop_link.index"))


@bp.route("/invite", methods=["POST"])
@admin_only
def invite():
    """An invite code from head office (owner, 7 Dec 2026): no Riyeser sign-in needed; head office types the PC's number."""
    db = get_db()
    code = request.form.get("invite", "")
    r = L.invite(db, _online(), code, (g.user["full_name"] or g.user["username"]) if g.get("user") else "")
    db.commit()
    if not r.get("ok"):
        return _page("call", r, 503 if r["kind"] == "offline" else 400, invite_typed=code, invite_error=True)
    return redirect(url_for("shop_link.index"))


@bp.route("/reports-on", methods=["POST"])
@admin_only
def reports_on():
    """One shop, no head office (owner, 11 Dec 2026): turn on online reports in one step (riyeser/shop_link.quick_start)."""
    db = get_db()
    me = _me()
    if not me:
        return _page("call", dict(kind="signin", title=L.FRIENDLY["signin"], message="Log in with the owner’s or an admin’s Riyeser account below, then press Turn on again."),
                     401, quick_error=True)
    r = L.quick_start(db, _online(), me["token"], (g.user["full_name"] or g.user["username"]) if g.get("user") else "",
                      current_app.config["DATABASE"])
    db.commit()
    if not r.get("ok"):
        return _page("call", r, 503 if r["kind"] == "offline" else 400, quick_error=True)
    return redirect(url_for("shop_link.index", step="result"))


@bp.route("/call", methods=["POST"])
@admin_only
def call():
    db = get_db()
    me = _me()
    code = request.form.get("code", "")
    if not me:
        return _page("call", dict(kind="signin", title=L.FRIENDLY["signin"], message="The request says who asked, so log in with your Riyeser account first."), 401, typed=code)
    a = L.call(db, _online(), me["token"], code, _my_business())
    db.commit()
    if not a.get("ok"):
        return _page("call", a, 400 if a["kind"] != "offline" else 503, typed=code)
    return redirect(url_for("shop_link.index"))


@bp.route("/send", methods=["POST"])
@admin_only
def send():
    db = get_db()
    me = _me()
    if not me:
        return _page("branch", dict(kind="signin", title=L.FRIENDLY["signin"], message="Your Riyeser log-in has run out. Log in again, then send the request."), 401)
    r = L.send(db, _online(), me["token"], request.form.get("site", ""), request.form.get("kind", ""),
               request.form.get("password", ""), request.form.get("branch_code", "").strip())
    db.commit()
    if not r.get("ok"):
        return _page("branch", r, 503 if r["kind"] == "offline" else 400, picked=request.form.get("site", ""), picked_kind=request.form.get("kind", ""))
    return redirect(url_for("shop_link.index"))


@bp.route("/poll")
@admin_only
def poll():
    """The page's quiet check (every 5 s while waiting): only says whether anything changed."""
    db = get_db()
    r = L.check(db, _online(), current_app.config["DATABASE"])
    db.commit()
    return jsonify(status=(r or {}).get("status") or "none", linked=bool(M.site(db)))


@bp.route("/cancel", methods=["POST"])
@admin_only
def cancel():
    db = get_db()
    L.cancel(db, _online())
    db.commit()
    flash("Request cancelled. Nothing changed on this PC.", "ok")
    return redirect(url_for("shop_link.index"))


@bp.route("/again", methods=["POST"])
@admin_only
def again():
    db = get_db()
    if M.site(db) and (L.state(db)["info"] or {}).get("removed"):   # head office took this PC out: stop here too
        M.leave(db)
        M.state_put(db, "link_info", None)
    L.start_again(db)
    db.commit()
    return redirect(url_for("shop_link.index"))


@bp.route("/test", methods=["POST"])
@admin_only
def test():
    """Try again: the test message and the first sync."""
    db = get_db()
    if M.site(db):
        L.test(db, _online(), current_app.config["DATABASE"])
        db.commit()
    return redirect(url_for("shop_link.index", step="result"))


@bp.route("/unlink", methods=["POST"])
@admin_only
def unlink():
    db = get_db()
    why = request.form.get("why", "")
    if why == "other":
        why = request.form.get("other", "").strip()
    pin = request.form.get("pin", "")
    who = L.check_admin_pin(db, pin, g.user)
    if not who:
        from ..db import audit
        audit(db, "shop_unlink_refused", "Unlink refused: the administrator's PIN wasn't right")
        db.commit()
        return _page("linked", dict(kind="pin", title="That PIN isn't an administrator's", message="Type an administrator's Till PIN (or, with no PIN, your password). Nothing changed."), 403, unlink_open=True)
    r = L.unlink(db, _online(), why, who["full_name"] or who["username"])
    db.commit()
    if not r["ok"]:
        return _page("linked", dict(kind="refused", title="Still linked", message=r["message"]), 400, unlink_open=True)
    flash(f"Unlinked from {r['site'] or 'its branch'}. Anything not sent yet stays safe on this PC.", "ok")
    return redirect(url_for("shop_link.index"))
