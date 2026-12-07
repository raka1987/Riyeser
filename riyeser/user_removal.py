"""Delete a user (Setup → Users & Roles). Owner, 7 Dec 2026: "still no option to delete users, just has a tick button".

Someone who never did anything here (no sales, shifts, invoices, bookings, audit entries... any row that points at
them) is deleted. Someone with history is *removed*: they can't sign in, they're off the list (Show removed users
brings them back), and their username and email are freed for someone new, while their past work keeps their name.
Never: yourself, the last active administrator, or the business owner's Riyeser account."""
from .db import audit

# Rows that only exist for the user themselves (settings, sign-in attempts, reset codes): they don't count as
# history and go with the user.
DISPOSABLE = ("user_prefs", "password_reset_codes", "pos_auth_fails", "pos_pin_fails", "follow_up_skips")


def ensure_columns(db):
    cols = {r["name"] for r in db.execute("PRAGMA table_info(users)")}
    for c in ("removed_at", "removed_username", "removed_email", "removed_riyeser_person"):
        if c not in cols:
            db.execute(f"ALTER TABLE users ADD COLUMN {c} TEXT")


def history(db, uid):
    """{table: rows} of everything recorded against this user (any table whose column points at users)."""
    out = {}
    for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"):
        if t in DISPOSABLE or t == "users":
            continue
        for fk in db.execute(f'PRAGMA foreign_key_list("{t}")').fetchall():
            if fk["table"] != "users":
                continue
            n = db.execute(f'SELECT COUNT(*) FROM "{t}" WHERE "{fk["from"]}"=?', (uid,)).fetchone()[0]
            if n:
                out[t] = out.get(t, 0) + n
    return out


def why_not(db, user, me):
    """Why this user can't be deleted, in plain words, or ''."""
    if str(user["id"]) == str(me["id"]):
        return "You can't delete yourself. Ask another administrator."
    if user["role"] == "admin" and user["active"]:
        others = db.execute("SELECT COUNT(*) FROM users WHERE role='admin' AND active=1 AND id<>?", (user["id"],)).fetchone()[0]
        if not others:
            return "This is the last active administrator. Make someone else an administrator first."
    try:
        from .linked import access_for
        c = access_for(user)
    except Exception:  # noqa: BLE001
        c = None
    if c and c.get("owner"):
        return "This is the business owner's Riyeser account. It can't be deleted here."
    return ""


def plan(db, user):
    """What deleting would do: ('delete', {}) or ('remove', {table: rows})."""
    h = history(db, user["id"])
    return ("remove", h) if h else ("delete", h)


def delete(db, user, me):
    ensure_columns(db)
    no = why_not(db, user, me)
    if no:
        raise ValueError(no)
    kind, h = plan(db, user)
    name = user["full_name"] or user["username"]
    if kind == "delete":
        for t in DISPOSABLE:
            if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (t,)).fetchone():
                col = "target_id" if t == "pos_pin_fails" else "user_id"
                if col in {r["name"] for r in db.execute(f'PRAGMA table_info("{t}")')}:
                    db.execute(f'DELETE FROM "{t}" WHERE "{col}"=?', (user["id"],))
        db.execute("DELETE FROM users WHERE id=?", (user["id"],))
        audit(db, "delete_user", f"{user['username']} ({name}): nothing on record, deleted")
        return kind
    # history: keep the row (its name shows on past work) but take it out of use and free its username and email
    db.execute("UPDATE users SET active=0, pos_pin_hash=NULL, removed_at=datetime('now'), removed_username=username,"
               " removed_email=email, removed_riyeser_person=riyeser_person, riyeser_person=NULL, email=NULL,"
               " username=? WHERE id=?", (f"{user['username']}~removed{user['id']}", user["id"]))
    audit(db, "remove_user", f"{user['username']} ({name}): has history, removed from the list; can't sign in")
    return kind


def restore(db, uid):
    ensure_columns(db)
    u = db.execute("SELECT * FROM users WHERE id=? AND removed_at IS NOT NULL", (uid,)).fetchone()
    if not u:
        raise ValueError("That user isn't removed.")
    base = u["removed_username"] or u["username"]
    name, n = base, 2
    while db.execute("SELECT 1 FROM users WHERE username=? COLLATE NOCASE AND id<>?", (name, uid)).fetchone():
        name, n = f"{base}{n}", n + 1
    email = u["removed_email"]
    if email and db.execute("SELECT 1 FROM users WHERE lower(email)=lower(?) AND id<>?", (email, uid)).fetchone():
        email = None   # someone else has it now
    rp = u["removed_riyeser_person"]
    if rp and db.execute("SELECT 1 FROM users WHERE riyeser_person=? AND id<>?", (rp, uid)).fetchone():
        rp = None
    db.execute("UPDATE users SET username=?, email=?, riyeser_person=?, removed_at=NULL, removed_username=NULL,"
               " removed_email=NULL, removed_riyeser_person=NULL WHERE id=?", (name, email, rp, uid))
    audit(db, "restore_user", f"{name}: back on the list (inactive until ticked Active)")
    return name
