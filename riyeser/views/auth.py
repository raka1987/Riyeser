import json
import os

from flask import Blueprint, render_template, request, redirect, url_for, session, flash, current_app, g
from werkzeug.security import check_password_hash, generate_password_hash

from ..db import close_db, get_db, init_db, audit
from . import admin_only, guarded, once
from .. import perms

bp = Blueprint("auth", __name__)


@bp.route("/setup", methods=["GET", "POST"])
def setup_company():
    """First run: create the company file. Step 1 (optional) picks the country; step 2 shows what it fills in, every
    value editable, with the company name and admin password. Nothing is created until "Confirm these settings and
    create company file". Without a country the file starts with Riyeser's Australian settings, as always."""
    from .. import countries as C
    if os.path.exists(current_app.config["DATABASE"]):
        return redirect(url_for("auth.login"))
    if request.method == "POST":
        f = request.form
        name = f.get("name", "").strip() or "My Company Pty Ltd"
        pw = f.get("password") or ""
        acct = _setup_account()
        if acct:
            import secrets
            pw = secrets.token_urlsafe(24)   # 'admin' gets a random password: the owner signs in with their Riyeser account
        cc = (f.get("country") or "").strip().upper()
        back = url_for("auth.setup_company", country=cc) if cc else url_for("auth.setup_company")
        if len(pw) < MIN_PASSWORD:
            flash(f"Choose an admin password of at least {MIN_PASSWORD} characters.", "error")
            return redirect(back)
        demo = f.get("start") == "demo" or f.get("demo")
        codes = None
        if cc:
            try:
                C.settings_from_form(f)       # checked before anything is created
                codes = C.wanted_codes(f)
            except ValueError as e:
                flash(str(e), "error")
                return redirect(back)
        if cc and not demo:
            seed = [(t["code"], t["name"], float(t["rate"]), t["kind"]) for t in codes]
            if f.get("no_tax") == "1":
                seed = []
            init_db(name, pw, f.get("edition"), tax_codes=seed,
                    tax_name="None" if f.get("no_tax") == "1" else (f.get("tax_name") or "").strip()[:20] or None)
        else:
            init_db(name, pw, f.get("edition"))   # the demo's practice data uses Riyeser's sample (Australian) codes
        from .. import company_profile
        prof = company_profile.read()
        if prof and f.get("use_profile", "1") == "1":
            company_profile.apply_to_new_file(get_db(), prof)
        if demo:
            from ..demo import seed_demo
            seed_demo(get_db())
        if cc:
            C.confirm(get_db(), f, "admin")   # who confirmed it and when; codes not there yet are added
        from .. import archive
        archive.copy_head_into(current_app.config["DATABASE"], os.path.dirname(os.path.abspath(current_app.config["DATABASE"])))
        if acct:
            return _account_finish(acct)
        flash("Company file created. Sign in as 'admin'.", "ok")
        return redirect(url_for("auth.login"))
    from .. import company_profile
    prof = company_profile.read()
    cc = (request.args.get("country") or "").strip().upper()
    r = C.review(None, cc) if cc else None
    from .. import account
    return render_template("auth/setup.html", profile=prof, r=r, C=C, countries=C.countries(), OTHER=C.OTHER,
                           current=C.guess_country(prof.get("country")) if prof else None, acct=_setup_account(),
                           signup_url=account.SIGNUP_URL)


def _setup_account():
    """A Riyeser sign-in waiting for its company file to be set up (stage 'setup'), or None."""
    from .. import password_reset as pr
    try:
        x = _acct_tickets().get(session.get("acct_ticket"))
    except pr.ResetError:
        return None
    return x if x.get("stage") == "setup" else None


MIN_PASSWORD = 8          # S37
FREE_TRIES = 5            # wrong passwords in a row before sign-in waits
FIRST_WAIT = 30           # seconds after the 5th; doubles each time after, up to 15 minutes


def check_password_rules(pw):
    if len(pw or "") < MIN_PASSWORD:
        raise ValueError(f"Choose a password of at least {MIN_PASSWORD} characters.")


def _fails():
    return current_app.config.setdefault("_login_fails", {})


def _wait_left(key, now):
    n, until = _fails().get(key, (0, 0))
    return max(0, int(until - now + 0.999)) if n >= FREE_TRIES else 0


def _failed(key, now):
    n, _until = _fails().get(key, (0, 0))
    n += 1
    wait = min(FIRST_WAIT * 2 ** (n - FREE_TRIES), 900) if n >= FREE_TRIES else 0
    _fails()[key] = (n, now + wait)


@bp.route("/login", methods=["GET", "POST"])
def login():
    from .. import companies as co
    choices = co.all_companies()
    if request.method == "POST":
        cid = request.form.get("company") or co.MAIN
        path = co.path_of(cid) if any(c["id"] == cid for c in choices) else None
        if not path:
            cid, path = co.MAIN, co.path_of(co.MAIN)
        import time
        uname = request.form.get("username", "").strip()
        from .. import account
        if account.looks_like_email(uname):
            return _account_sign_in(uname, request.form.get("password", ""), request.form.get("remember") == "1", cid, path)
        key, now = (path, uname.lower()), time.time()
        left = _wait_left(key, now)
        if left:
            flash(f"Too many wrong passwords for {uname}. Try again in {left} seconds.", "error")
            return _login_page(choices), 429
        with co.using(path):
            db = get_db()
            u = db.execute("SELECT * FROM users WHERE username=? AND active=1", (uname,)).fetchone()
            ok = bool(u and check_password_hash(u["password_hash"], request.form.get("password", "")))
            if ok:
                audit(db, "login", u["username"], "user", u["id"], user_id=u["id"])
            else:
                audit(db, "login_failed", uname[:60])
            db.commit()
        if ok:
            _fails().pop(key, None)
        else:
            _failed(key, now)
        if ok:
            from ..linked import blocked_message
            no = blocked_message(u)   # linked, and Central → People doesn't give them this program
            if no:
                flash(no, "error")
                return _login_page(choices), 403
        if ok:
            return _start_session(cid, u, request.form.get("remember") == "1")
        flash("Invalid username or password.", "error")
    return _login_page(choices)


def _start_session(cid, u, remember=False):
    """Signed in: the session for this user (and the same password in the other companies). "Remember me on this PC"
    keeps it for 30 days (a random key for this install signs it: account.secret_key); otherwise until the program closes."""
    from .. import companies as co
    session.clear()
    session.permanent = bool(remember)
    access = co.access_after_login(u["username"], u["password_hash"])
    access[cid] = u["id"]
    session["access"] = access
    session["co"] = cid
    session["uid"] = u["id"]
    session["pwv"] = {c: pw_mark(u["password_hash"]) for c in access}  # the same password in each of them
    g.user = u
    nxt = request.args.get("next") or ""
    return redirect(nxt if nxt.startswith("/") and not nxt.startswith("//") else url_for("core.dashboard"))


def _login_page(choices):
    """The sign-in screen: Riyeser POS has its own (Cashier Login with a Till PIN, or Admin Login)."""
    from ..edition import is_pos_app
    if not is_pos_app():
        return render_template("auth/login.html", choices=choices, pin_login=False)
    from .. import companies as co
    tills = []
    try:
        with co.using(co.path_of(co.MAIN)):
            tills = [(t["id"], t["name"]) for t in get_db().execute("SELECT id, name FROM pos_tills WHERE active=1"
                                                                     " ORDER BY id")]
    except Exception:
        pass
    return render_template("auth/login_pos.html", choices=choices, pin_login=_offer_pin_login(), tills=tills)


def _offer_pin_login():
    from .. import companies as co
    return bool(_pin_login_people(co.path_of(co.MAIN)))


def _pin_login_people(path):
    """Cashiers who may sign in to Riyeser POS with their Till PIN (POS 2.12.0): only in Riyeser POS, only on this
    computer (the till PC itself: the desktop server only listens on 127.0.0.1), and only while Till PINs are in use.
    A PIN sign-in opens the till only, never the back office."""
    from ..edition import is_pos_app
    from .. import companies as co, pos_pins as P
    if not is_pos_app() or request.remote_addr not in ("127.0.0.1", "::1") or not path:
        return []
    try:
        with co.using(path):
            db = get_db()
            return P.cashiers(db) if P.settings(db)["pins"] != "off" else []
    except Exception:
        return []


@bp.route("/login/pin", methods=["POST"])
def login_pin():
    """A cashier signs in to the till with their Till PIN (PINs are unique, so the PIN alone says who it is)."""
    import time
    from .. import companies as co, pos_pins as P
    choices = co.all_companies()
    cid = request.form.get("company") or co.MAIN
    path = co.path_of(cid) if any(c["id"] == cid for c in choices) else None
    if not path:
        cid, path = co.MAIN, co.path_of(co.MAIN)
    key, now = (path, "#till-pin"), time.time()
    left = _wait_left(key, now)
    if left:
        flash(f"Too many wrong PINs. Try again in {left} seconds.", "error")
        return redirect(url_for("auth.login"))
    pin = "".join(ch for ch in str(request.form.get("pin") or "") if ch.isdigit())
    people = _pin_login_people(path)
    who = next((u for u in people if P.matches(u, pin)), None) if len(pin) >= 4 else None
    with co.using(path):
        db = get_db()
        audit(db, "login_pin" if who else "login_pin_failed", who["username"] if who else "",
              user_id=who["id"] if who else None)
        db.commit()
    if not who:
        _failed(key, now)
        flash("That PIN isn't right. Try again, or sign in with your username and password.", "error")
        return redirect(url_for("auth.login"))
    _fails().pop(key, None)
    from ..linked import blocked_message
    no = blocked_message(who)
    if no:
        flash(no, "error")
        return redirect(url_for("auth.login"))
    session.clear()
    session["access"] = {cid: who["id"]}
    session["co"] = cid
    session["uid"] = who["id"]
    session["pwv"] = {cid: pw_mark(who["password_hash"])}
    session["pin_only"] = True                                       # the till only (riyeser/__init__.py)
    session["till_cashier"] = {cid: {"uid": who["id"], "at": now}}  # and the till is open for them straight away
    return redirect(url_for("pos.register"))


def _local_reset_allowed():
    """"Forgot password?" is only offered in the desktop app, from this computer itself (the desktop server only
    listens on 127.0.0.1). Even there it needs proof: an emailed code or the business owner's Riyeser account."""
    return bool(current_app.config.get("LOCAL_RESET")) and request.remote_addr in ("127.0.0.1", "::1")


def pw_mark(password_hash):
    """A short fingerprint of the stored password, kept in the session: a new password signs out the old sessions."""
    import hashlib
    return hashlib.sha256((password_hash or "").encode()).hexdigest()[:20]


# Limits per address on every "Forgot password?" step: (requests, seconds).
FORGOT_LIMITS = {"fresh": (5, 3600), "email": (10, 3600), "email_reset": (20, 900), "owner": (10, 900), "owner_code": (20, 900),
                 "owner_reset": (20, 900)}


class _Refused(Exception):
    def __init__(self, status, message):
        super().__init__(message)
        self.status, self.message = status, message


def _rate_limit(step):
    import time
    limit, window = FORGOT_LIMITS[step]
    hits = current_app.config.setdefault("_forgot_hits", {})
    key, now = (step, request.remote_addr), time.time()
    hits[key] = [t for t in hits.get(key, []) if now - t < window] + [now]
    if len(hits[key]) > limit:
        raise _Refused(429, "Too many tries. Wait a few minutes, then try again.")


def _recent_fails(key, window=600):
    """Wrong tries for this key in the last 10 minutes (a list: append to count one more)."""
    import time
    fails = current_app.config.setdefault("_reset_fails", {})
    now = time.time()
    fails[key] = [t for t in fails.get(key, []) if now - t < window]
    return fails[key]


def _forgot_company():
    """The company the person picked (like the sign-in screen), as (id, path)."""
    from .. import companies as co
    cid = request.form.get("company") or co.MAIN
    path = co.path_of(cid) if any(c["id"] == cid for c in co.all_companies()) else None
    return (cid, path) if path else (co.MAIN, co.path_of(co.MAIN))


def _email_ready_anywhere():
    from .. import companies as co
    from .. import mailer
    for c in co.all_companies():
        with co.using(c["path"]):
            if mailer.settings(get_db()):
                return True
    return False


def _forgot_page(step, status=200, **kw):
    from .. import companies as co
    from .. import password_reset as pr
    kw.setdefault("business", pr.linked_business())
    return render_template("auth/forgot.html", step=step, allowed=_local_reset_allowed(), choices=co.all_companies(),
                           fresh_ok=_fresh_start_allowed(),
                           email_ready=_email_ready_anywhere() if step == "start" else None,
                           not_linked=pr.NOT_LINKED, **kw), status


def _new_password():
    pw = request.form.get("password", "")
    if len(pw) < MIN_PASSWORD:
        raise _Refused(400, f"The new password needs at least {MIN_PASSWORD} characters.")
    if pw != request.form.get("confirm", ""):
        raise _Refused(400, "The two passwords don't match. Type the same new password twice.")
    return pw


def _set_password(path, u, pw, action, details):
    """The same for both ways: the new password, codes cancelled, wrong-password counter cleared, an audit entry.
    The person's other sessions end by themselves: they carry the old password's fingerprint (see load_user)."""
    from .. import companies as co
    from .. import password_reset as pr
    with co.using(path):
        db = get_db()
        db.execute("UPDATE users SET password_hash=? WHERE id=?", (generate_password_hash(pw), u["id"]))
        pr.cancel_codes(db, u["id"])
        db.execute("INSERT INTO audit_log (user_id, action, details) VALUES (NULL,?,?)", (action, details))
        db.commit()
    for key in [k for k in _fails() if k[0] == path and k[1] == u["username"].lower()]:
        _fails().pop(key, None)


def _forgot_guard(step):
    if not _local_reset_allowed():
        return redirect(url_for("auth.forgot"))
    _rate_limit(step)
    return None


def _refused_page(step, e, **kw):
    flash(e.message, "error")
    return _forgot_page(step, e.status, **kw)


@bp.route("/forgot")
def forgot():
    return _forgot_page("start")


def _fresh_start_allowed():
    """A new install whose admin password was forgotten: only the main company file exists and it holds no records."""
    from .. import companies as co
    from .. import password_reset as pr
    if not _local_reset_allowed():
        return False
    cs = co.all_companies(include_archived=True)
    return len(cs) == 1 and cs[0]["id"] == co.MAIN and pr.unused_company_file(cs[0]["path"])


@bp.route("/forgot/start-fresh", methods=["POST"])
def forgot_start_fresh():
    """Put the unused company file aside (renamed, never deleted) and go to the set-up screen to make a new one."""
    from datetime import datetime
    from .. import companies as co
    stop = _forgot_guard("fresh")
    if stop:
        return stop
    if not _fresh_start_allowed() or request.form.get("confirm") != "yes":
        flash("This company file already has records in it, so it can't be set up again from here. "
              "Use one of the ways below.", "error")
        return redirect(url_for("auth.forgot"))
    path = co.path_of(co.MAIN)
    close_db()
    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    base, ext = os.path.splitext(path)
    for extra in ("", "-wal", "-shm"):
        if os.path.exists(path + extra):
            os.replace(path + extra, f"{base}-unused-{stamp}{ext}{extra}")
    session.clear()
    flash("The unused company file was put aside. Set up your company and choose a new admin password.", "ok")
    return redirect(url_for("auth.setup_company"))


def _deliver(settings, to_addr, subject, body):
    """Send the code straight away, in the background (so the answer takes the same time whoever was typed). Not
    through the outbox: a reset code shouldn't sit in the company file for anyone to read."""
    import threading

    def run():
        from email.message import EmailMessage
        from email.utils import formataddr, make_msgid
        from .. import mailer
        try:
            server = mailer._connect(settings)
            try:
                m = EmailMessage()
                m["From"] = formataddr((settings["company"], settings["smtp_from"]))
                m["To"], m["Subject"] = to_addr, subject
                m["Message-ID"] = make_msgid(domain=settings["smtp_from"].split("@")[-1])
                m.set_content(body)
                server.send_message(m)
            finally:
                server.quit()
        except Exception:  # noqa: BLE001 - nothing to tell the person: the answer is the same either way
            pass
    threading.Thread(target=run, daemon=True).start()


# ---------------------------------------------------------------- 1. an emailed code
@bp.route("/forgot/email", methods=["POST"])
def forgot_email():
    from .. import companies as co
    from .. import mailer
    from .. import password_reset as pr
    try:
        stop = _forgot_guard("email")
        if stop:
            return stop
        cid, path = _forgot_company()
        who = request.form.get("who", "").strip()[:200]
        if not who:
            raise _Refused(400, "Type your username or email address.")
        with co.using(path):
            db = get_db()
            settings = mailer.settings(db)
            if not settings:
                raise _Refused(400, "Email isn't set up for this company, so a code can't be sent. If you're the "
                                    "business owner, use your Riyeser account instead, or ask your administrator.")
            for u in pr.matching(db, who):
                if not pr.is_email(u["email"]):
                    continue
                code = pr.new_code(db, u["id"])
                if not code:
                    continue  # the same answer: nobody learns about the limit or the person
                db.commit()
                _deliver(settings, u["email"].strip(), f"Your {settings['company'] or 'Riyeser'} password reset code: {code}",
                         f"Hello {u['full_name'] or u['username']},\n\nSomeone asked to reset the Riyeser password for "
                         f"the login {u['username']}.\n\nYour code: {code}\n\nType this code on the sign-in screen "
                         f"(Forgot password?). It works once, for {pr.CODE_MINUTES} minutes.\n\nIf you didn't ask for "
                         "this, you can ignore this email: your password hasn't changed.\n")
    except _Refused as e:
        return _refused_page("start", e)
    flash(pr.SENT, "ok")
    return _forgot_page("code", who=who, company_id=cid)


@bp.route("/forgot/email/reset", methods=["POST"])
def forgot_email_reset():
    import time
    from .. import companies as co
    from .. import password_reset as pr
    cid, path = _forgot_company()
    who = request.form.get("who", "").strip()[:200]
    try:
        stop = _forgot_guard("email_reset")
        if stop:
            return stop
        code = "".join(request.form.get("code", "").split())
        if not who:
            raise _Refused(400, "Type your username or email address.")
        if not (len(code) == 6 and code.isdigit()):
            raise _Refused(400, "Type the 6-digit code from the email.")
        pw = _new_password()
        tries = _recent_fails(("code", path, who.lower()))  # per username / email typed, whether or not it exists
        if len(tries) >= pr.CODE_TRIES:
            raise _Refused(429, "Too many wrong codes. Wait 10 minutes, then ask for a new code.")
        with co.using(path):
            db = get_db()
            for u in pr.matching(db, who):
                if pr.use_code(db, u["id"], code):
                    db.commit()
                    _set_password(path, u, pw, "password_reset",
                                  f"{u['username']} reset their own password with a code emailed to them")
                    flash(f"Your password has been changed. Sign in as {u['username']} with the new password.", "ok")
                    return redirect(url_for("auth.login"))
            db.commit()
        tries.append(time.time())
        raise _Refused(400, pr.WRONG_CODE)
    except _Refused as e:
        return _refused_page("code", e, who=who, company_id=cid)


# ---------------------------------------------------------------- 2. the business owner's Riyeser account
def _tickets():
    from .. import password_reset as pr
    return current_app.config.setdefault("_owner_tickets", pr.Tickets())


def _business():
    from .. import password_reset as pr
    biz = pr.linked_business()
    if not biz:
        raise _Refused(409, pr.NOT_LINKED)
    return biz


def _users_to_choose():
    from .. import companies as co
    out = []
    for c in co.all_companies():
        with co.using(c["path"]):
            rows = get_db().execute("SELECT id, username, full_name, role FROM users WHERE active=1"
                                    " ORDER BY role='admin' DESC, username").fetchall()
        out.append({"id": c["id"], "name": c["name"], "users": rows})
    return out


def _owner_ok(x, biz):
    from .. import password_reset as pr
    pr.confirm_owner(x, biz)
    x["stage"] = "owner"
    import time
    x["at"] = time.time()
    return _forgot_page("owner_pick", business=biz, companies=_users_to_choose())


def _as_refused(e):
    return _Refused(e.status, e.message)


@bp.route("/forgot/owner", methods=["POST"])
def forgot_owner():
    import time
    from .. import password_reset as pr
    try:
        stop = _forgot_guard("owner")
        if stop:
            return stop
        biz = _business()  # before anything is sent to Riyeser
        email, password = request.form.get("email", "").strip()[:200], request.form.get("password", "")
        if not pr.is_email(email) or not password:
            raise _Refused(400, "Type the email and password of your Riyeser account (the ones you use on riyeser.com).")
        fails = _recent_fails(("owner", email.lower()))
        if len(fails) >= 5:
            raise _Refused(429, "Too many tries for that account. Wait 10 minutes, then try again.")
        try:
            r = pr.owner_sign_in(email, password)
        except pr.ResetError as e:
            if e.status == 401:
                fails.append(time.time())
            raise _as_refused(e)
        x = {"stage": "code" if r["factor_id"] else "signed-in", "email": email, **r}
        t = _tickets().new(**x)
        session["forgot_ticket"] = t
        if r["factor_id"]:
            return _forgot_page("owner_code", business=biz)
        try:
            return _owner_ok(_tickets().get(t), biz)
        except pr.ResetError as e:
            _tickets().drop(t)
            raise _as_refused(e)
    except _Refused as e:
        return _refused_page("start", e)


@bp.route("/forgot/owner/code", methods=["POST"])
def forgot_owner_code():
    from .. import password_reset as pr
    try:
        stop = _forgot_guard("owner_code")
        if stop:
            return stop
        t = session.get("forgot_ticket")
        try:
            x = _tickets().get(t)
        except pr.ResetError as e:
            raise _Refused(e.status, e.message)
        biz = _business()
        if x["stage"] != "code":
            raise _Refused(400, "Start again: sign in with your Riyeser account.")
        code = "".join(request.form.get("code", "").split())
        if not (len(code) == 6 and code.isdigit()):
            return _refused_page("owner_code", _Refused(400, "Type the 6-digit code from your authenticator app."),
                                 business=biz)
        x["tries"] += 1
        if x["tries"] > pr.CODE_TRIES:
            _tickets().drop(t)
            raise _Refused(429, "Too many wrong codes. Start again in a few minutes.")
        try:
            x["token"] = pr.owner_two_step(x, code)
        except pr.ResetError as e:
            return _refused_page("owner_code", _as_refused(e), business=biz)
        x["stage"] = "signed-in"
        try:
            return _owner_ok(x, biz)
        except pr.ResetError as e:
            _tickets().drop(t)
            raise _as_refused(e)
    except _Refused as e:
        return _refused_page("start", e)


@bp.route("/forgot/owner/reset", methods=["POST"])
def forgot_owner_reset():
    from .. import companies as co
    from .. import password_reset as pr
    try:
        stop = _forgot_guard("owner_reset")
        if stop:
            return stop
        t = session.get("forgot_ticket")
        try:
            x = _tickets().get(t)
        except pr.ResetError as e:
            raise _Refused(e.status, e.message)
        if x["stage"] == "code":
            raise _Refused(403, "Type the two-step code from your authenticator app first.")
        if x["stage"] != "owner":
            raise _Refused(403, "Start again: sign in with your Riyeser account.")
        cid, _, uid = (request.form.get("user") or "").partition(":")
        path = co.path_of(cid) if any(c["id"] == cid for c in co.all_companies()) else None
        u = None
        if path and uid.isdigit():
            with co.using(path):
                u = get_db().execute("SELECT * FROM users WHERE id=? AND active=1", (int(uid),)).fetchone()
        try:
            if not u:
                raise _Refused(400, "Choose the user whose password you're resetting.")
            pw = _new_password()
        except _Refused as e:
            return _refused_page("owner_pick", e, business=pr.linked_business(), companies=_users_to_choose())
        _tickets().drop(t)  # good once
        session.pop("forgot_ticket", None)
        _set_password(path, u, pw, "password_reset",
                      f"{u['username']}: new password set by the business owner, signed in to Riyeser as {x['email']}")
        flash(f"The password for {u['username']} has been changed. Sign in with it now.", "ok")
        return redirect(url_for("auth.login"))
    except _Refused as e:
        return _refused_page("start", e)


@bp.route("/logout", methods=["GET", "POST"])
def logout():
    session.clear()
    if current_app.config.get("DEMO_MODE"):
        session["demo_signed_out"] = True  # demo mode signs you in on its own; not straight after signing out
    return redirect(url_for("auth.login"))


@bp.route("/users")
@admin_only
def users():
    from .. import companies as co
    from ..listing import ListSpec, Col, Choice, from_request
    lst = from_request(ListSpec("users", [
        Col("username", "User name"), Col("full_name", "Full name"), Col("role", "Type"), Col("email", "Email")],
        sort="username", per_page=None, search=("username", "full_name", "email"), search_hint="Name or email",
        noun="users", choices=[
            Choice("role", "Type", [("admin", "Administrator"), ("accountant", "Staff"), ("viewer", "Read-only")]),
            Choice("st", "Status", [("1", "Active"), ("0", "Inactive")], col="active")]))
    from .. import user_removal
    user_removal.ensure_columns(get_db())
    rows = lst.apply([dict(r) for r in get_db().execute("SELECT * FROM users WHERE removed_at IS NULL ORDER BY username")])
    removed = [dict(r) for r in get_db().execute("SELECT * FROM users WHERE removed_at IS NOT NULL ORDER BY removed_at DESC")]
    here = co.current_id()
    others = []  # other companies where you're an administrator: you can give people access there too
    for c in co.all_companies():
        if c["id"] == here:
            continue
        me = co.user_row(c["path"], g.user["username"])
        if me and me["role"] == "admin":
            others.append({**c, "has": {r["username"] for r in _users_in(c["path"])}})
    offered = perms.presets_for_app()
    app = perms.app_key()
    from .. import linked
    people = linked.linked_people()   # linked to a business: each user can be matched to a Riyeser person
    for r in rows:
        r["preset"], r["customised"] = perms.closest_preset(r, offered)
        r["central"] = linked.access_for(r, people) if people else None
    emails = {}
    for r in rows:   # two users with one email can't both sign in or reset by it: say so on the page
        if r.get("email"):
            emails.setdefault(r["email"].strip().lower(), []).append(r["username"])
    return render_template("auth/users.html", users=rows, others=others, lst=lst, removed=removed,
                           show_removed=bool(request.args.get("removed")),
                           shared_emails={e: n for e, n in emails.items() if len(n) > 1}, areas=perms.AREAS, level_names=perms.LEVELS,
                           presets=offered, presets_json=json.dumps({k: v for k, (_, v, _) in offered.items()}),
                           preset_names_json=json.dumps({**{k: n for k, (n, _, _) in offered.items()}, "admin": "Administrator"}),
                           hints_json=json.dumps({**{k: h for k, (_, _, h) in offered.items()}, "admin": perms.HINTS["admin"]}),
                           default_preset=perms.DEFAULT_PRESET.get(app, "readonly"),
                           till_pins=app in ("pos", None), levels=perms.levels_for,
                           riyeser_people=(people or {}).get("people") if people else None)


@bp.route("/users/save", methods=["POST"])
@admin_only
@guarded
@once
def save_user():
    db = get_db()
    f = request.form
    uid = f.get("id")
    _email_free(db, _email_field(f), uid)
    if uid:
        role = f.get("role")
        if role not in ("admin", "accountant", "viewer"):
            raise ValueError("Invalid user type.")
        active = 1 if f.get("active") else 0
        # Never lock everyone out: keep at least one active administrator.
        if role != "admin" or not active:
            others = db.execute("SELECT COUNT(*) n FROM users WHERE role='admin' AND active=1 AND id<>?", (uid,)).fetchone()["n"]
            if not others:
                raise ValueError("Keep at least one active administrator, or nobody could manage users.")
        levels = perms.parse_form(f)
        was = db.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
        from ..linked import access_for
        c = access_for(was) if was else None
        if c and (c["owner"] or not c["allowed"] or c["levels"] is not None):
            levels = json.loads(was["perms"]) if was["perms"] else None   # set in Central → People: what's here stays as it was
        db.execute("UPDATE users SET full_name=?, role=?, active=?, perms=?, email=? WHERE id=?",
                   (f.get("full_name"), role, active, None if role == "admin" or levels is None else json.dumps(levels),
                    _email_field(f), uid))
        _save_riyeser_person(db, uid, f)
        _save_till_pin(db, uid, f, active)
        if f.get("password"):
            check_password_rules(f["password"])
            new_hash = generate_password_hash(f["password"])
            db.execute("UPDATE users SET password_hash=? WHERE id=?", (new_hash, uid))
            if str(uid) == str(g.user["id"]):
                from .. import companies as co
                session["pwv"] = {**(session.get("pwv") or {}), co.current_id(): pw_mark(new_hash)}  # you stay signed in
        name = db.execute("SELECT username FROM users WHERE id=?", (uid,)).fetchone()["username"]
        audit(db, "save_user", f"{name}: {role}" + ("" if role == "admin" or not levels else " " + ", ".join(f"{a}={v}" for a, v in levels.items())))
    else:
        if not f.get("username", "").strip() or not f.get("password"):
            raise ValueError("Username and password are required.")
        check_password_rules(f["password"])
        if db.execute("SELECT 1 FROM users WHERE username=? COLLATE NOCASE", (f["username"].strip(),)).fetchone():
            raise ValueError(f"That username is taken: {f['username'].strip()}. Choose another, or edit that user.")
        preset = f.get("preset") or ("role:" + f["role"] if f.get("role") else "readonly")
        if preset.startswith("role:") and preset[5:] in ("admin", "accountant", "viewer"):
            role, levels = preset[5:], None  # older forms / scripts: a plain role
        elif preset == "admin":
            role, levels = "admin", None
        elif preset in perms.PRESETS:
            role, levels = "accountant", perms.preset_levels(preset)
            changed = {a: v for a, v in perms.parse_form(f).items() if levels.get(a) != v}
            if changed:   # ticked or unticked on the Add a user form, before adding: "Cashier (customised)"
                levels.update(changed)
                preset += " (customised: " + ", ".join(f"{a}={v}" for a, v in changed.items()) + ")"
        else:
            raise ValueError("Choose what the new user can access.")
        if (f.get("till_pin") or "").strip():
            from .. import pos_pins
            pos_pins.check_format(f["till_pin"])
            if pos_pins.taken(db, f["till_pin"].strip()):
                raise ValueError(pos_pins.TAKEN)
        new_id = db.execute("INSERT INTO users (username, password_hash, full_name, role, perms, email) VALUES (?,?,?,?,?,?)",
                            (f["username"].strip(), generate_password_hash(f["password"]), f.get("full_name"), role,
                             json.dumps(levels) if levels else None, _email_field(f))).lastrowid
        _save_till_pin(db, new_id, f, 1)
        _save_riyeser_person(db, new_id, f)
        audit(db, "add_user", f"{f['username'].strip()}: {preset}")
    _copy_to_other_companies(db, f)
    flash("User saved.", "ok")
    return redirect(url_for("auth.users"))


def _save_riyeser_person(db, uid, f):
    """Users & roles → "Riyeser person" (only shown while linked): who this user is in Central → People. Only someone
    in this business's people.json; empty unmatches (the program decides again)."""
    if "riyeser_person" not in f:
        return
    from .. import linked
    pid = (f.get("riyeser_person") or "").strip()
    d = linked.linked_people()
    if pid and not (d and any(x["id"] == pid for x in d["people"])):
        raise ValueError("Choose a person from your business (riyeser.com/link → Management → People).")
    if pid and db.execute("SELECT 1 FROM users WHERE riyeser_person=? AND id<>?", (pid, uid)).fetchone():
        raise ValueError("That Riyeser person is already matched to another user here.")
    old = db.execute("SELECT username, riyeser_person FROM users WHERE id=?", (uid,)).fetchone()
    if (old["riyeser_person"] or "") != pid:
        db.execute("UPDATE users SET riyeser_person=? WHERE id=?", (pid or None, uid))
        who = next((x["name"] for x in (d or {"people": []})["people"] if x["id"] == pid), "")
        audit(db, "riyeser_person", f"{old['username']}: {('matched to ' + who) if pid else 'no longer matched'}")


def _save_till_pin(db, uid, f, active):
    """Till PIN (POS): set or reset it, or remove it. Stored hashed only; the page only ever says "PIN set"."""
    from .. import pos_pins
    name = db.execute("SELECT username FROM users WHERE id=?", (uid,)).fetchone()["username"]
    if not active:   # someone who can't sign in can't use the till either; a new PIN is set when they come back
        if db.execute("SELECT pos_pin_hash FROM users WHERE id=?", (uid,)).fetchone()[0]:
            db.execute("UPDATE users SET pos_pin_hash=NULL WHERE id=?", (uid,))
            audit(db, "pos_pin_removed", f"{name} (made inactive)")
        return
    if f.get("till_pin_remove"):
        db.execute("UPDATE users SET pos_pin_hash=NULL WHERE id=?", (uid,))
        audit(db, "pos_pin_removed", name)
        return
    pin = (f.get("till_pin") or "").strip()
    if pin:
        pos_pins.set_pin(db, uid, pin)
        audit(db, "pos_pin_set", name)


def _email_free(db, email, uid=None):
    """Owner, 7 Dec 2026 (two users on one Riyeser email): an email belongs to one user here, because signing in
    with a Riyeser email and "Forgot password?" both find the user by it."""
    if not email:
        return
    other = db.execute("SELECT username, full_name FROM users WHERE lower(trim(email))=lower(?) AND id IS NOT ?"
                       + (" AND removed_at IS NULL" if "removed_at" in {r["name"] for r in db.execute("PRAGMA table_info(users)")} else ""),
                       (email.strip(), int(uid) if uid else None)).fetchone()
    if other:
        raise ValueError(f"{email} is already {other['full_name'] or other['username']}'s email here. Each user needs their own "
                         "email (it's how they sign in and reset their password). Use another, leave it empty, or delete the other user.")


@bp.route("/users/<int:uid>/delete", methods=["GET", "POST"])
@admin_only
def delete_user(uid):
    from .. import user_removal
    db = get_db()
    user_removal.ensure_columns(db)
    u = db.execute("SELECT * FROM users WHERE id=? AND removed_at IS NULL", (uid,)).fetchone()
    if not u:
        flash("That user isn't on the list any more.", "error")
        return redirect(url_for("auth.users"))
    if request.method == "POST":
        try:
            kind = user_removal.delete(db, u, g.user)
            db.commit()
        except ValueError as e:
            db.rollback()
            flash(str(e), "error")
            return redirect(url_for("auth.delete_user", uid=uid))
        name = u["full_name"] or u["username"]
        flash(f"{name} deleted." if kind == "delete" else f"{name} removed. They can't sign in, and their past work keeps their name.", "ok")
        return redirect(url_for("auth.users"))
    kind, h = user_removal.plan(db, u)
    from ..linked import access_for
    try:
        c = access_for(u)
    except Exception:  # noqa: BLE001
        c = None
    return render_template("auth/delete_user.html", u=u, kind=kind, history=h, why_not=user_removal.why_not(db, u, g.user),
                           linked_person=bool(c))


@bp.route("/users/<int:uid>/restore", methods=["POST"])
@admin_only
@guarded
def restore_user(uid):
    from .. import user_removal
    name = user_removal.restore(get_db(), uid)
    flash(f"{name} is back on the list. Tick Active and save to let them sign in again.", "ok")
    return redirect(url_for("auth.users"))


def _email_field(f):
    """The person's own email address, for "Forgot password?" codes (blank is fine)."""
    from ..password_reset import is_email
    e = (f.get("email") or "").strip()
    if e and not is_email(e):
        raise ValueError(f"\"{e}\" isn't an email address.")
    return e or None


def _users_in(path):
    import sqlite3
    try:
        con = sqlite3.connect(f"file:{path}?mode=ro", uri=True)
        con.row_factory = sqlite3.Row
        try:
            return con.execute("SELECT username FROM users WHERE active=1").fetchall()
        finally:
            con.close()
    except sqlite3.Error:
        return []


def _copy_to_other_companies(db, f):
    """Give this person the same sign-in and access in the other companies ticked (where you're an administrator)."""
    from .. import companies as co
    wanted = f.getlist("also")
    if not wanted:
        return
    username = (f.get("username") or "").strip()
    if not username and f.get("id"):
        username = db.execute("SELECT username FROM users WHERE id=?", (f["id"],)).fetchone()["username"]
    src = db.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
    db.commit()
    done = []
    for cid in wanted:
        path = co.path_of(cid)
        me = co.user_row(path, g.user["username"]) if path else None
        if not me or me["role"] != "admin" or cid == co.current_id():
            continue
        with co.using(path):
            other = get_db()
            row = other.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone()
            if row:
                other.execute("UPDATE users SET password_hash=?, full_name=?, role=?, perms=?, active=1 WHERE id=?",
                              (src["password_hash"], src["full_name"], src["role"], src["perms"], row["id"]))
            else:
                other.execute("INSERT INTO users (username, password_hash, full_name, role, perms) VALUES (?,?,?,?,?)",
                              (username, src["password_hash"], src["full_name"], src["role"], src["perms"]))
            audit(other, "save_user", f"{username}: copied from another company by {g.user['username']}")
            other.commit()
        done.append(cid)
    if done:
        flash(f"{username} can now also open {len(done)} other compan{'y' if len(done) == 1 else 'ies'} with the same sign-in and access.", "ok")


# ---------------------------------------------------------------- sign in with a Riyeser account (riyeser/account.py)
# Owner, 4 Dec 2026: people sign in with their own Riyeser email and password, online and offline, without Riyeser
# Central. Steps that need to remember something (the two-step code, choosing a business, setting up a new company file)
# keep it in server-side tickets, never in the browser.

def _acct_tickets():
    from .. import password_reset as pr
    return current_app.config.setdefault("_account_tickets", pr.Tickets())


def _acct_page(step, status=200, **kw):
    from .. import account
    return render_template("auth/account.html", step=step, signup_url=account.SIGNUP_URL, reset_url=account.RESET_URL,
                           **kw), status


def _local_request():
    return request.remote_addr in ("127.0.0.1", "::1")


def _account_sign_in(email, password, remember, cid=None, path=None):
    """Email and password typed on a sign-in screen (or the set-up screen). Online first; offline from the saved copy."""
    import time
    from .. import account
    from .. import companies as co
    from .. import password_reset as pr
    from werkzeug.security import generate_password_hash
    email = email.strip()[:200]
    key, now = (path or "account", email.lower()), time.time()
    left = _wait_left(key, now)
    if left:
        flash(f"Too many wrong passwords for {email}. Try again in {left} seconds.", "error")
        return _back_to_sign_in(429)
    if not password:
        flash("Type your Riyeser password.", "error")
        return _back_to_sign_in(400)
    try:
        r = pr.owner_sign_in(email, password)
    except pr.ResetError as e:
        if e.status == 401:
            _failed(key, now)
            flash("That email or password isn't right. Forgot your Riyeser password? Reset it on riyeser.com/link "
                  "(Forgot password? there).", "error")
            return _back_to_sign_in(401)
        if e.status in (503,) and path and os.path.exists(path):    # can't reach Riyeser: the copy saved on this PC
            with co.using(path):
                db = get_db()
                u = account.offline_user(db, email, password)
                audit(db, "login_offline" if u else "login_failed", (u["username"] if u else email)[:60], user_id=u["id"] if u else None)
                db.commit()
            if u:
                _fails().pop(key, None)
                no = _blocked(u)
                if no:
                    flash(no, "error")
                    return _back_to_sign_in(403)
                return _start_session(cid or co.MAIN, u, remember)
            _failed(key, now)
            flash("Riyeser can't be reached to check that, and this PC hasn't saved a sign-in for that email yet "
                  "(or the password doesn't match it). Connect to the internet once, or sign in with your username.", "error")
            return _back_to_sign_in(503)
        flash(e.message, "error")
        return _back_to_sign_in(e.status)
    _fails().pop(key, None)
    x = {"stage": "code" if r["factor_id"] else "signed-in", "email": email, "pw_hash": generate_password_hash(password),
         "pw_same": _same_password_marks(path, cid, email, r.get("uid"), password), "remember": bool(remember), "cid": cid, **r}
    t = _acct_tickets().new(**x)
    session["acct_ticket"] = t
    if r["factor_id"]:
        return _acct_page("code", email=email)
    return _account_continue(_acct_tickets().get(t))


def _same_password_marks(path, cid, email, person, password):
    """pw_mark of this person's saved password here when it already matches the one just typed. own_user then keeps it
    as it is: a fresh hash would change the mark and sign them out of every other program on these books (POS and
    Accounting share them). Only fingerprints are kept, never the password."""
    from .. import companies as co
    from werkzeug.security import check_password_hash
    path = path or co.path_of(cid or co.MAIN) or co.path_of(co.MAIN)
    if not path or not os.path.exists(path):
        return []
    try:
        with co.using(path):
            rows = get_db().execute("SELECT password_hash FROM users WHERE riyeser_person=?"
                                    " OR lower(trim(COALESCE(email,'')))=?", (person, (email or "").strip().lower())).fetchall()
    except Exception:  # noqa: BLE001 - an older file without these columns: a new hash, as before
        return []
    return [pw_mark(r["password_hash"]) for r in rows if r["password_hash"] and check_password_hash(r["password_hash"], password)]


def _back_to_sign_in(status):
    from .. import companies as co
    if not os.path.exists(current_app.config["DATABASE"]):
        return redirect(url_for("auth.setup_company"))
    return _login_page(co.all_companies()), status


def _blocked(u):
    from ..linked import blocked_message
    return blocked_message(u)


def _account_continue(x, ws=None):
    """Signed in to Riyeser (and past the two-step code): the business, linking this PC, then the person's own user."""
    from .. import account
    from .. import password_reset as pr
    try:
        biz = account.businesses(x)
    except pr.ResetError as e:
        flash(e.message, "error")
        return _back_to_sign_in(e.status)
    lk = account.linked()
    if lk:
        b = next((b for b in biz if b["workspace_id"] == lk["workspace_id"]), None)
        if not b:
            flash(f"That Riyeser account isn't in {lk['name'] or 'the business this PC is linked to'}. Ask the owner to "
                  "invite you (Link Chat → Management → People), then sign in again.", "error")
            return _back_to_sign_in(403)
    else:
        if not _local_request():
            flash("Link this PC to your business from the PC itself (open the program there and sign in).", "error")
            return _back_to_sign_in(403)
        if ws:
            b = next((b for b in biz if b["workspace_id"] == ws), None)
        elif len(biz) == 1:
            b = biz[0]
        elif not biz:
            return _acct_page("none", email=x["email"])
        else:
            x["stage"] = "choose"
            x["choices"] = [b["workspace_id"] for b in biz]
            return _acct_page("choose", email=x["email"], businesses=biz)
        if not b:
            flash("Choose one of your businesses.", "error")
            return _acct_page("choose", 400, email=x["email"], businesses=biz)
        if not x.get("pc_ok"):
            # Owner, 7 Dec 2026: the first account to sign in claims this PC and its books, so someone setting it up
            # for a customer with their own account linked the customer's PC to their own business. Ask first;
            # nothing is linked or written until they say yes (/account/confirm).
            x["stage"] = "confirm"
            x["confirm_ws"] = b["workspace_id"]
            return _acct_page("confirm", email=x["email"], business=b)
    try:
        if lk:
            account.activate(x, b["workspace_id"])   # this program's free trial, once (never fails the sign-in)
            account.refresh(x, b["workspace_id"])
        else:
            import platform
            from .. import __version__ as ver
            account.link_pc(x, b, device_name=platform.node() or "This PC", app_version=str(ver))
    except pr.ResetError as e:
        flash(e.message, "error")
        return _back_to_sign_in(e.status)
    from .. import riyeser_session   # stay signed in on this PC: the program refreshes its plan by itself
    riyeser_session.save(x.get("refresh"), b["workspace_id"], x.get("email", ""))
    x["business"] = b
    if not os.path.exists(current_app.config["DATABASE"]):
        x["stage"] = "setup"            # a new install: set up the company file, with this person as its owner
        flash(f"Signed in as {x['email']} for {b['name'] or 'your business'}. Now set up the company file.", "ok")
        return redirect(url_for("auth.setup_company"))
    return _account_finish(x)


def _account_finish(x):
    """This person's own user in the company file, then signed in."""
    from .. import account
    from .. import companies as co
    from .. import perms
    cid = x.get("cid") or co.MAIN
    path = co.path_of(cid) or co.path_of(co.MAIN)
    with co.using(path):
        db = get_db()
        preset = perms.DEFAULT_PRESET.get(_app_key())
        default = perms.preset_levels(preset) if preset in perms.PRESETS else None
        u = account.own_user(db, x, x["business"], x["pw_hash"], default_perms=default)
        audit(db, "login_riyeser", u["username"], user_id=u["id"])
        db.commit()
    from .. import shop_link   # Settings → Link to a shop asks as this person (memory only, for a while)
    shop_link.remember(u["id"], x.get("token"), x.get("email", ""), (x.get("business") or {}).get("display_name", ""),
                       refresh=None if x.get("factor_id") else x.get("refresh"))
    _acct_tickets().drop(session.pop("acct_ticket", None))
    no = _blocked(u)
    if no:
        flash(no, "error")
        return _back_to_sign_in(403)
    return _start_session(cid, u, x.get("remember"))


def _app_key():
    try:
        from ..edition import app_product
        return "pos" if app_product() == "pos" else None
    except Exception:  # noqa: BLE001
        return None


def _acct_ticket():
    from .. import password_reset as pr
    try:
        return _acct_tickets().get(session.get("acct_ticket"))
    except pr.ResetError as e:
        flash(e.message, "error")
        return None


@bp.route("/account/sign-in", methods=["POST"])
def account_sign_in():
    """The "Sign in with your Riyeser account" form (sign-in and set-up screens)."""
    from .. import account
    from .. import companies as co
    email = request.form.get("email", "").strip()
    if not account.looks_like_email(email):
        flash("Type the email address of your Riyeser account.", "error")
        return _back_to_sign_in(400)
    path = current_app.config["DATABASE"] if os.path.exists(current_app.config["DATABASE"]) else None
    return _account_sign_in(email, request.form.get("password", ""), request.form.get("remember") == "1", co.MAIN, path)


@bp.route("/account/code", methods=["POST"])
def account_code():
    from .. import password_reset as pr
    x = _acct_ticket()
    if not x or x["stage"] != "code":
        return _back_to_sign_in(401)
    code = "".join(request.form.get("code", "").split())
    if not (len(code) == 6 and code.isdigit()):
        flash("Type the 6-digit code from your authenticator app.", "error")
        return _acct_page("code", 400, email=x["email"])
    x["tries"] += 1
    if x["tries"] > pr.CODE_TRIES:
        _acct_tickets().drop(session.pop("acct_ticket", None))
        flash("Too many wrong codes. Start again in a few minutes.", "error")
        return _back_to_sign_in(429)
    try:
        x["token"] = pr.owner_two_step(x, code)
    except pr.ResetError as e:
        flash(e.message, "error")
        return _acct_page("code", e.status, email=x["email"])
    x["stage"] = "signed-in"
    return _account_continue(x)


@bp.route("/account/choose", methods=["POST"])
def account_choose():
    x = _acct_ticket()
    if not x or x["stage"] != "choose":
        return _back_to_sign_in(401)
    ws = request.form.get("ws", "")
    if ws not in x.get("choices", []):
        flash("Choose one of your businesses.", "error")
        return _back_to_sign_in(400)
    x["stage"] = "signed-in"
    return _account_continue(x, ws=ws)


@bp.route("/account/handoff")
def account_handoff():
    """Opened from Riyeser Central by the person signed in there (riyeser/handoff.py): their own user here is signed in,
    without typing their password again. Only on this PC, once, within 60 seconds, for this business and this program.
    Anything not right: the usual sign-in screen, as if Central had just opened the program."""
    from .. import account, handoff
    from .. import companies as co
    nxt = request.args.get("next") or ""
    safe = nxt.startswith("/") and not nxt.startswith("//")
    if getattr(g, "user", None) is not None:   # already signed in here: carry on, never sign them out
        fallback = redirect(nxt if safe else "/")
    else:
        fallback = redirect(url_for("auth.login", next=nxt) if safe else url_for("auth.login"))
    if not _local_request() or not os.path.exists(current_app.config["DATABASE"]):
        return fallback
    x = handoff.claim(request.args.get("t") or "")
    lk = account.linked()
    if not x or not lk or lk["workspace_id"] != x["workspace_id"]:
        return fallback
    with co.using(co.path_of(co.MAIN)):
        db = get_db()
        account.ensure_columns(db)
        u = db.execute("SELECT * FROM users WHERE riyeser_person=? AND active=1", (x["user_id"],)).fetchone()
        if not u or _blocked(u):
            return fallback
        g.user = u
        audit(db, "login_riyeser_central", u["username"], user_id=u["id"])
        db.commit()
    return _start_session(co.MAIN, u)


@bp.route("/account/confirm", methods=["POST"])
def account_confirm():
    """An unlinked PC: "Yes, link this PC to <business>", or "No, sign in with a different account" (nothing linked)."""
    x = _acct_ticket()
    if not x or x["stage"] != "confirm":
        return _back_to_sign_in(401)
    if request.form.get("answer") != "yes":
        _acct_tickets().drop(session.pop("acct_ticket", None))
        flash("Nothing was linked. Sign in with the Riyeser account of the business this PC is for.", "ok")
        return _back_to_sign_in(200)
    x["pc_ok"] = True
    x["stage"] = "signed-in"
    return _account_continue(x, ws=x["confirm_ws"])


from . import roles  # noqa: E402,F401  Roles (permission table per role) and My password (riyeser/views/roles.py)
