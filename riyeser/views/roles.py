"""Roles (owner, 9 Dec 2026) and changing your own password.

Roles: each starting point on the Users screen (Cashier, Supervisor, Stock & products, Kitchen, Manager, Read-only in
POS) shown as a table of areas and levels an administrator can change. Saving passes the change on to the people who
follow that role, except in areas changed just for them (riyeser/admin_safety.py save_role). Administrator always has
everything and is the only role that manages users; that can't be changed here.

My password: anyone signed in changes their own password with their current one. Their other sessions sign out; this
one carries on."""
from flask import flash, g, jsonify, redirect, render_template, request, session, url_for
from werkzeug.security import check_password_hash, generate_password_hash

from ..db import audit, get_db
from .. import admin_safety as A
from .. import perms
from . import admin_only, guarded, once
from .auth import bp, MIN_PASSWORD, pw_mark, _wait_left, _failed, _fails


def _offered():
    return perms.presets_for_app()


@bp.route("/users/roles")
@admin_only
def roles():
    db = get_db()
    offered = _offered()
    followers = {k: [] for k in offered}
    for u in db.execute("SELECT * FROM users WHERE role!='admin' AND active=1 ORDER BY username COLLATE NOCASE"):
        if "removed_at" in u.keys() and u["removed_at"]:
            continue
        k, custom = perms.closest_preset(u, offered)
        if k in followers:
            followers[k].append({"name": u["full_name"] or u["username"], "custom": custom})
    changed = {k for k in offered if A.stored_levels(db, k)}
    return render_template("auth/roles.html", offered=offered, areas=_areas(), level_names=perms.LEVELS,
                           followers=followers, changed=changed, standard={k: perms.PRESETS[k][1] for k in offered})


def _areas():
    """The areas this program has (POS: no payroll, banking or accounts screens), in the Users screen's order."""
    app = perms.app_key()
    skip = {"pos": {"payroll", "banking", "accounts", "expenses", "bookings"},
            "invoices": {"payroll", "banking", "stock", "transfers", "kitchen", "expenses", "bookings"}}.get(app, set())
    return [a for a in perms.AREAS if a[0] not in skip]


@bp.route("/users/roles/<key>", methods=["POST"])
@admin_only
@guarded
@once
def role_save(key):
    offered = _offered()
    if key not in offered:
        raise ValueError("That role isn't in this program.")
    db = get_db()
    name = offered[key][0]
    if request.form.get("reset"):
        n = A.reset_role(db, key)
        audit(db, "role_reset", f"{name}: back to the standard permissions; {n} user(s) updated", "role", None)
        flash(f"{name} is back to the standard permissions." + (f" {n} user(s) updated." if n else ""), "ok")
        return redirect(url_for("auth.roles") + f"#role-{key}")
    new = perms.parse_form(request.form)
    old = perms.preset_levels(key)
    diff = {a: (old.get(a), v) for a, v in new.items() if old.get(a) != v}
    if not diff:
        flash(f"{name}: nothing changed.", "ok")
        return redirect(url_for("auth.roles") + f"#role-{key}")
    n = A.save_role(db, key, {**old, **new}, g.user["id"])
    words = dict(perms.LEVELS)
    audit(db, "role_change", f"{name}: " + ", ".join(f"{a} {words.get(o, o)} → {words.get(v, v)}"
                                                      for a, (o, v) in diff.items()) + f"; {n} user(s) updated", "role", None)
    flash(f"{name} saved." + (f" {n} user(s) who follow it updated." if n else " Nobody follows it yet."), "ok")
    return redirect(url_for("auth.roles") + f"#role-{key}")


@bp.route("/account/password", methods=["GET", "POST"])
def my_password():
    if not g.user:
        return redirect(url_for("auth.login"))
    if request.method == "POST":
        db = get_db()
        f = request.form
        if not check_password_hash(g.user["password_hash"], f.get("current", "")):
            audit(db, "password_change_failed", "wrong current password")
            db.commit()
            flash("That isn't your current password.", "error")
            return render_template("auth/my_password.html", min_len=MIN_PASSWORD), 400
        pw = f.get("password", "")
        if len(pw) < MIN_PASSWORD:
            flash(f"The new password needs at least {MIN_PASSWORD} characters.", "error")
            return render_template("auth/my_password.html", min_len=MIN_PASSWORD), 400
        if pw != f.get("confirm", ""):
            flash("The two new passwords don't match. Type the same new password twice.", "error")
            return render_template("auth/my_password.html", min_len=MIN_PASSWORD), 400
        if check_password_hash(g.user["password_hash"], pw):
            flash("That's your current password. Choose a new one.", "error")
            return render_template("auth/my_password.html", min_len=MIN_PASSWORD), 400
        new_hash = generate_password_hash(pw)
        db.execute("UPDATE users SET password_hash=? WHERE id=?", (new_hash, g.user["id"]))
        audit(db, "password_changed", g.user["username"], "user", g.user["id"])
        db.commit()
        # this session carries on (other sessions with the old password sign out: riyeser/__init__.py load_user)
        from .. import companies as co
        marks = dict(session.get("pwv") or {})
        marks[session.get("co") or co.MAIN] = pw_mark(new_hash)
        session["pwv"] = marks
        flash("Password changed. Use the new one next time you sign in.", "ok")
        return redirect(url_for("auth.my_password"))
    return render_template("auth/my_password.html", min_len=MIN_PASSWORD)


@bp.route("/account/unlock", methods=["POST"])
def screen_unlock():
    """The inactivity lock (admin_safety.py): the person types their password to carry on. Nothing else changes: they
    were never signed out. Wrong passwords count towards the same wait as signing in."""
    import time
    from .. import companies as co
    if not g.user:
        return jsonify(ok=False, signed_out=True, error="Sign in again."), 401
    d = request.get_json(silent=True) or {}
    path = co.path_of(session.get("co") or co.MAIN) or co.path_of(co.MAIN)
    key, now = (path, g.user["username"].lower()), time.time()
    left = _wait_left(key, now)
    if left:
        return jsonify(ok=False, error=f"Too many wrong passwords. Try again in {left} seconds."), 429
    db = get_db()
    if check_password_hash(g.user["password_hash"], str(d.get("password") or "")):
        _fails().pop(key, None)
        audit(db, "screen_unlock", g.user["username"])
        db.commit()
        return jsonify(ok=True)
    _failed(key, now)
    audit(db, "screen_unlock_failed", g.user["username"])
    db.commit()
    return jsonify(ok=False, error="That password isn't right."), 400
