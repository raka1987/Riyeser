"""Help → Updates: this program's version and "Download the latest" (its own installer; riyeser/program_updates.py).
Installing over the top keeps every record."""
from flask import g, jsonify, render_template

from .. import __version__
from .. import program_updates as pu
from .help import bp   # under Help (/help/updates): every app's own screens already include Help

PRODUCTS = ("basic", "enterprise", "pos", "invoices", "bookings", "estimate")


def this_program():
    """(the program's name, its product) for this copy."""
    from ..edition import app_product
    from .. import db as dbmod
    p = app_product() or ((g.get("company") or {}).get("edition")) or "enterprise"
    if p not in PRODUCTS:
        p = "enterprise"
    name = {"pos": dbmod.POS_APP, "invoices": dbmod.INVOICES_APP, "bookings": dbmod.BOOKINGS_APP,
            "estimate": dbmod.ESTIMATE_APP}.get(p, dbmod.EDITIONS.get(p, {"app": "Riyeser Accounting"}))["app"]
    return name, p


def view():
    name, p = this_program()
    return pu.view_for(name, __version__, p)


def update_ready():
    """The Help menu's dot. The program doesn't check for updates by itself now, so there's no dot."""
    return False


@bp.route("/updates")
def updates():
    v = view()
    return render_template("updates/index.html", v=v, download=v["download"])


@bp.route("/updates/status.json")
def updates_status():
    return jsonify(view())
