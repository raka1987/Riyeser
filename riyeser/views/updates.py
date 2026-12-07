"""Help → Updates: this program's version, whether Riyeser Central has an update ready for it, and Update now / Choose a
time…, which Central does (riyeser/program_updates.py). Only from the PC the program runs on: someone using it over the
office network sees the state but updates from that PC."""
from flask import g, jsonify, render_template, request

from .. import __version__
from .. import program_updates as pu
from ..db import get_db
from .help import bp   # under Help (/help/updates): every app's own screens already include Help


def this_program():
    """(Central's id, the program's name, the riyeser.com download page) for this copy."""
    from ..edition import app_product, download_url
    from .. import db as dbmod
    p = app_product() or ((g.get("company") or {}).get("edition")) or "enterprise"
    if p not in pu.CENTRAL_ID:
        p = "enterprise"
    name = {"pos": dbmod.POS_APP, "invoices": dbmod.INVOICES_APP, "bookings": dbmod.BOOKINGS_APP,
            "estimate": dbmod.ESTIMATE_APP}.get(p, dbmod.EDITIONS.get(p, {"app": "Riyeser Accounting"}))["app"]
    return pu.CENTRAL_ID[p], name, download_url(p), p


def _local():
    return request.remote_addr in ("127.0.0.1", "::1")


def _admin():
    return bool(g.get("user")) and g.user["role"] == "admin"


def view():
    pid, name, download, _p = this_program()
    info = dict(id=pid, name=name, version=__version__, admin=_admin(), central_installed=bool(pu.central_exe()),
                local=_local(), download=download)
    return pu.view_for(info, pu.read_status())


def update_ready():
    """The Help menu's dot: an update is ready for this program (read from central.json, never asks anything)."""
    try:
        return bool(g.get("user")) and view()["dot"]
    except Exception:   # the menu never breaks over this
        return False


@bp.route("/updates")
def updates():
    _pid, _name, _dl, product = this_program()
    warn, later = pu.open_work(get_db(), product)
    v = view()
    return render_template("updates/index.html", v=v, download=v["download"], open_warning=warn, later_label=later or "",
                           is_pos=product == "pos")


@bp.route("/updates/status.json")
def updates_status():
    return jsonify(view())


@bp.route("/updates/ask", methods=["POST"])
def updates_ask():
    # a page in a browser elsewhere never asks: only this PC's own window (same origin, from this PC)
    if not _local() or (request.headers.get("Sec-Fetch-Site") not in (None, "same-origin", "none")):
        return jsonify(ok=False, state="refused", message="Updates install on the PC this program runs on."), 403
    data = request.get_json(silent=True) or {}
    action = data.get("action")
    if action not in pu.ACTIONS:
        return jsonify(ok=False, state="refused", message="Unknown choice."), 400
    v = view()
    if v["state"] != "ready":
        return jsonify(ok=False, state=v["state"], message=v["message"] or "There’s no update to install.", view=v)
    if v["admin_only"]:
        return jsonify(ok=False, state="refused", message=v["message"], view=v)
    pid, _name, _dl, product = this_program()
    if action == "now":
        warn, later = pu.open_work(get_db(), product)
        if warn or data.get("cart"):
            return jsonify(ok=False, state="busy", message=warn or "A sale is open on the till. Finish or park it first.",
                           later=later or "Update after closing the till", view=v)
    try:
        at = int(data.get("at") or 0)
    except (TypeError, ValueError):
        at = 0
    user = g.get("user")
    r = pu.ask(pid, action, at=at, version=__version__, admin=_admin(),
               by=(user["full_name"] or user["username"]) if user else "")
    r["view"] = view()
    return jsonify(r)


@bp.route("/updates/central", methods=["POST"])
def updates_open_central():
    """Open Riyeser Central on this PC (it then checks for updates); without it, its riyeser.com page."""
    from flask import redirect, url_for
    from .links import open_app
    exe = pu.central_exe() if _local() else None
    if exe:
        open_app(exe)
        return redirect(url_for("help.updates"))
    return redirect(pu.SITE + "/download/central.html")
