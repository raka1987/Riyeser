"""Settings → General settings (owner, 8 Dec 2026): Start again (moved here from Companies, which is now only for the
business's details) and Security. Start again's actions themselves stay in views/companies.py, unchanged: they come
back here."""
from flask import Blueprint, render_template, request, redirect, url_for, flash, g

from .. import companies as co
from .companies import _is_admin_here
from .. import perms
from ..db import get_db, audit

bp = Blueprint("settings", __name__, url_prefix="/settings")


def _admin():
    try:
        return _is_admin_here()
    except Exception:   # noqa: BLE001  no companies folder (tests): the signed-in user's own role
        return bool(g.user) and g.user["role"] == "admin"


@bp.route("/general", methods=["GET", "POST"])
def general():
    if request.method == "POST":
        if not perms.can("setup", perms.EDIT):
            flash("Your user can't change settings. Ask an administrator.", "error")
            return redirect(url_for("settings.general"))
        if request.form.get("what") == "idle_lock":
            # Inactivity lock (owner, 9 Dec 2026; riyeser/admin_safety.py): off unless chosen. Administrators only.
            from .. import admin_safety as A
            if not _admin():
                flash("Only an administrator can change the inactivity lock.", "error")
                return redirect(url_for("settings.general") + "#security")
            try:
                m = int(request.form.get("idle_lock_minutes") or 0)
            except ValueError:
                m = 0
            m = m if m in A.IDLE_CHOICES else 0
            db = get_db()
            db.execute("UPDATE company SET idle_lock_minutes=? WHERE id=1", (m,))
            audit(db, "settings_idle_lock", f"{m} minutes" if m else "off")
            db.commit()
            flash(f"Saved. The screen locks after {m} minutes without use." if m else "Saved. The inactivity lock is off.", "ok")
            return redirect(url_for("settings.general") + "#security")
        return redirect(url_for("settings.general"))
    copies = []
    if _admin():
        from .. import archive as ar
        try:
            copies = list(reversed(ar.entries(co.data_folder())))[:8]
        except Exception:   # noqa: BLE001  no data folder yet (tests, a brand-new install): no copies to show
            copies = []
    try:
        here_name = (co._details(co.path_of(co.current_id())) or {}).get("name", "")
    except Exception:   # noqa: BLE001
        here_name = ""
    here_name = here_name or ((g.get("company") or {}).get("name") if hasattr(g.get("company") or {}, "get") else "") or ""
    return render_template("settings/general.html", is_admin=_admin(), copies=copies, here_name=here_name,
                           can_change=perms.can("setup", perms.EDIT), idle_choices=_idle_choices())


def _idle_choices():
    from ..admin_safety import IDLE_CHOICES
    return [(m, f"After {m} minutes" if m else "Off") for m in IDLE_CHOICES]
