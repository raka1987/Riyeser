"""Sign in with a Riyeser account inside the program itself (owner, 4 Dec 2026: "even without Riyeser Central, users can
register and sign in", individually, online and offline).

Online, with the Riyeser email and password (and the two-step code when the account has one), against Riyeser Online
(Supabase Auth, by REST, the way password_reset.py and Riyeser Central do it):
  1. The account's businesses (its rows in members). This PC already linked to a business: the account must be in that
     one. Not linked yet: one business links this PC to it; several: the person chooses; none: they create their
     business on riyeser.com first (sign-up there), then sign in here.
  2. Linking writes what Riyeser Central writes, in the same places and formats, so Central (if it's installed later)
     and every other Riyeser program agree: %APPDATA%\\Riyeser\\company.json (the business), device.json (this PC's id,
     only when there isn't one), licence.json "online" (the plan, signed by Riyeser's "licence" function for this
     business and this PC) and people.json (the business's people and their access, Central → People).
  3. The person's own user in this company file: the one matched to their Riyeser person (riyeser_person), else the one
     with their email, else a new one (owner and admins: admin; anyone else: the program's starting preset, and
     the business's people settings online decide their access from then on, perms._from_central). A hash of the password they just used
     is kept on it, so the same email and password also work offline.

Offline (Riyeser can't be reached): the same email and password are checked against that saved hash, only for a user
matched to a Riyeser person. A wrong password online is never retried offline.

Owner, 9 Dec 2026: "We are not connecting Riyeser Central anymore. All apps run independently for now." Signing in
here also starts this program's 30-day free trial for the business online, once (activate), and keeps the sign-in on
this PC (riyeser_session.py) so the program refreshes its plan by itself.
"""
import json
import logging
import os
import re
import secrets
import urllib.parse
import uuid
from datetime import datetime, timezone

from werkzeug.security import check_password_hash

from . import password_reset as pr

log = logging.getLogger(__name__)

SIGNUP_URL = "https://riyeser.com/account/?signup"
RESET_URL = "https://riyeser.com/account/"   # its sign-in screen has "Forgot password?"
NO_BUSINESS = ("Your Riyeser account isn't in a business yet. Finish setting it up on riyeser.com (or ask your "
               "employer to invite you), then log in here.")
AREAS = ("sales", "purchases", "banking", "stock", "bookings", "kitchen", "payroll", "expenses", "accounts", "setup")


def riyeser_dir():
    base = os.environ.get("APPDATA") or os.path.join(os.path.expanduser("~"), ".config")
    return os.path.join(base, "Riyeser")


def _read(name):
    try:
        with open(os.path.join(riyeser_dir(), name), encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _write(name, data):
    d = riyeser_dir()
    os.makedirs(d, exist_ok=True)
    f = os.path.join(d, name)
    with open(f + ".tmp", "w", encoding="utf-8") as out:
        json.dump(data, out, indent=1)
    os.replace(f + ".tmp", f)


def _clean(v, n=300):
    return "" if v is None else str(v).strip()[:n]


def looks_like_email(s):
    return pr.is_email(s)


# ---------------------------------------------------------------- Riyeser Online
def businesses(x):
    """The account's businesses: [{workspace_id, name, company_code, role, display_name, job_role, country, ...}]."""
    q = urllib.parse.urlencode({"select": "role,job_role,display_name,workspaces(id,name,company_code,legal_name,"
                                          "tax_number,address,phone,email,country)", "user_id": "eq." + x["uid"]})
    rows = pr.call(f"/rest/v1/members?{q}", token=x["token"])
    out = []
    for r in rows if isinstance(rows, list) else []:
        w = r.get("workspaces") if isinstance(r, dict) else None
        if isinstance(w, dict) and w.get("id"):
            out.append({"workspace_id": str(w["id"]), "name": _clean(w.get("name")), "company_code": _clean(w.get("company_code"), 40),
                        "legal_name": _clean(w.get("legal_name")), "tax_number": _clean(w.get("tax_number"), 60),
                        "address": _clean(w.get("address")), "phone": _clean(w.get("phone"), 60), "email": _clean(w.get("email")),
                        "country": _clean(w.get("country"), 60), "role": _clean(r.get("role"), 20),
                        "display_name": _clean(r.get("display_name"), 60), "job_role": _clean(r.get("job_role"), 40)})
    return out


def linked():
    """The business this PC is linked to (company.json, online), or None."""
    return pr.linked_business()


def device_id():
    """This PC's id (device.json, shared with Riyeser Central). Made here only when there isn't one yet."""
    d = _read("device.json")
    if d.get("id"):
        return str(d["id"])
    new = str(uuid.uuid4())
    _write("device.json", {"id": new, "note": "This PC in Riyeser online. Written by a Riyeser program (every Riyeser program on this PC uses the same one)."})
    return new


def _rpc(x, name, args):
    return pr.call(f"/rest/v1/rpc/{name}", "POST", args, token=x["token"])


def link_pc(x, b, device_name="This PC", app_version=""):
    """Link this PC to business b (as Riyeser Central does): company.json, the device, the plan and the people."""
    cur = _read("company.json")
    if cur.get("mode") == "online" and cur.get("workspace_id") and str(cur["workspace_id"]) != b["workspace_id"]:
        raise pr.ResetError(409, f"This PC is linked to {cur.get('name') or 'another business'}. Log in with a Riyeser "
                                 "account in that business.")
    out = dict(cur)
    out.update({"mode": "online", "workspace_id": b["workspace_id"], "company_code": b["company_code"], "name": b["name"] or "My business",
                "legal_name": b["legal_name"], "tax_number": b["tax_number"], "address": b["address"], "phone": b["phone"],
                "email": b["email"], "country": b["country"], "your_name": b["display_name"], "email_signed_in": x.get("email", ""),
                "linked_at": cur.get("linked_at") or datetime.now(timezone.utc).isoformat()})
    _write("company.json", out)
    dev = device_id()
    try:
        _rpc(x, "link_device", {"ws": b["workspace_id"], "device": dev, "device_name": device_name[:60],
                                "platform": "win32" if os.name == "nt" else os.name, "app_version": app_version[:40]})
    except pr.ResetError:
        pass   # the plan below still decides; the next sign-in (or refresh) links the device again
    activate(x, b["workspace_id"])
    refresh(x, b["workspace_id"])
    return out


def product_module():
    """This program's product online, for its free trial: the licence module, 'invoices' for Riyeser Invoices (free,
    so it has no licence module: the sign-up is only recorded), or None (run from source with no edition)."""
    from . import licence
    from .edition import is_invoices_app
    if is_invoices_app():
        return "invoices"
    return licence.module_for_app()


def activate(x, ws):
    """Start this program's 30-day free trial for the business online, once ever (Riyeser's activate_product; after
    that it only answers how the plan stands). Owner, 9 Dec 2026: each program is activated on its own by signing in
    with the Riyeser account. Never fails a sign-in: anything wrong is logged and the plan is refreshed as usual."""
    mod = product_module()
    if not mod or not ws:
        return None
    try:
        return _rpc(x, "activate_product", {"ws": ws, "mod": mod})
    except Exception as e:  # noqa: BLE001 - an older database, offline, refused: carry on to refresh()
        log.warning("Couldn't start the %s trial online just now (%s)", mod, getattr(e, "status", type(e).__name__))
        return None


def refresh(x, ws):
    """The plan (licence.json "online", signed for this business and PC) and the people (people.json). Never throws."""
    now = datetime.now(timezone.utc).isoformat()
    try:
        try:   # signed for this business and PC; until that's switched on, the plan comes unsigned (as in Central)
            s = pr.call("/functions/v1/licence", "POST", {"ws": ws, "device": device_id()}, token=x["token"])
        except pr.ResetError:
            s = None
        signed = s if isinstance(s, dict) and isinstance(s.get("sig"), str) and isinstance(s.get("licence"), dict) \
            and str(s.get("workspace_id")) == ws else None
        data = signed["licence"] if signed else _rpc(x, "company_licence", {"ws": ws})
        if isinstance(data, dict) and data.get("modules"):
            lic = _read("licence.json")
            prev = (lic.get("online") or {}).get("signed") if isinstance(lic.get("online"), dict) else None
            keep = signed or (prev if isinstance(prev, dict) and str(prev.get("workspace_id")) == ws else None)
            lic["online"] = {**data, "checkedAt": now, **({"signed": keep} if keep else {})}
            _write("licence.json", lic)
    except pr.ResetError:
        pass
    try:
        q = lambda cols: pr.call("/rest/v1/members?" + urllib.parse.urlencode(  # noqa: E731
            {"select": cols, "workspace_id": "eq." + ws, "order": "display_name"}), token=x["token"])
        try:
            rows = q("user_id,display_name,role,job_role,joined_at,programs,levels,joined_with")
        except pr.ResetError:
            rows = q("user_id,display_name,role,job_role,joined_at")
        if isinstance(rows, list):
            def levels(lv):
                if not isinstance(lv, dict):
                    return None
                return {a: lv[a] for a in AREAS if isinstance(lv.get(a), int) and 0 <= lv[a] <= 3}
            people = []
            for m in rows[:500]:
                p = {"id": _clean(m.get("user_id"), 40), "name": _clean(m.get("display_name"), 60),
                     "role": m.get("role") if m.get("role") in ("owner", "admin") else "member",
                     "job": _clean(m.get("job_role"), 40), "joined": _clean(m.get("joined_at"), 40)}
                if "programs" in m:
                    p.update({"programs": [_clean(v, 30) for v in m["programs"]][:12] if isinstance(m.get("programs"), list) else None,
                              "levels": levels(m.get("levels")), "code": _clean(m.get("joined_with"), 20)})
                people.append(p)
            _write("people.json", {"ws": ws, "at": now, "people": people})
    except pr.ResetError:
        pass


# ---------------------------------------------------------------- the person's own user in this company file
def ensure_columns(db):
    pr.ensure_table(db)   # users.email
    cols = {r["name"] for r in db.execute("PRAGMA table_info(users)")}
    if "riyeser_person" not in cols:
        db.execute("ALTER TABLE users ADD COLUMN riyeser_person TEXT")


def _free_username(db, email):
    base = re.sub(r"[^a-z0-9._-]", "", email.split("@")[0].lower())[:24] or "user"
    name, n = base, 2
    while db.execute("SELECT 1 FROM users WHERE lower(username)=?", (name,)).fetchone():
        name, n = f"{base}{n}", n + 1
    return name


def own_user(db, x, b, pw_hash, default_perms=None):
    """This person's user here, made or brought up to date, with the password they just used saved (hashed) for
    offline sign-in. Returns the users row."""
    ensure_columns(db)
    email = x.get("email", "").strip().lower()
    u = db.execute("SELECT * FROM users WHERE riyeser_person=?", (x["uid"],)).fetchone()
    if not u:
        u = db.execute("SELECT * FROM users WHERE riyeser_person IS NULL AND lower(trim(COALESCE(email,'')))=?", (email,)).fetchone()
    pw = pw_hash
    if u and x.get("pw_same"):   # the same password as saved here: keep it, so other programs stay signed in
        from .views.auth import pw_mark
        if pw_mark(u["password_hash"]) in x["pw_same"]:
            pw = u["password_hash"]
    if u:
        db.execute("UPDATE users SET riyeser_person=?, email=?, password_hash=?, full_name=COALESCE(NULLIF(full_name,''), ?),"
                   " active=1 WHERE id=?", (x["uid"], email, pw, b["display_name"] or None, u["id"]))
        uid = u["id"]
    else:
        boss = b["role"] in ("owner", "admin")
        cur = db.execute("INSERT INTO users (username, password_hash, full_name, role, email, riyeser_person, perms)"
                         " VALUES (?,?,?,?,?,?,?)", (_free_username(db, email), pw, b["display_name"] or email,
                                                     "admin" if boss else "accountant", email, x["uid"],
                                                     None if boss else (json.dumps(default_perms) if default_perms else None)))
        uid = cur.lastrowid
    return db.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()


def offline_user(db, email, password):
    """Offline: the user matched to a Riyeser person with this email, when the saved password matches. Else None."""
    ensure_columns(db)
    rows = db.execute("SELECT * FROM users WHERE active=1 AND riyeser_person IS NOT NULL AND lower(trim(COALESCE(email,'')))=?",
                      ((email or "").strip().lower(),)).fetchall()
    return next((u for u in rows if check_password_hash(u["password_hash"], password or "")), None)


# ---------------------------------------------------------------- this install's own session key
def secret_key(instance_path):
    """A random key made once for this install (instance/secret.key), so sign-ins (and "Remember me") can't be forged
    with a key anyone could know. RIYESER_SECRET, when set, still wins."""
    if os.environ.get("RIYESER_SECRET"):
        return os.environ["RIYESER_SECRET"]
    f = os.path.join(instance_path, "secret.key")
    try:
        with open(f, encoding="utf-8") as h:
            k = h.read().strip()
        if len(k) >= 32:
            return k
    except OSError:
        pass
    k = secrets.token_hex(32)
    try:
        os.makedirs(instance_path, exist_ok=True)
        with open(f + ".tmp", "w", encoding="utf-8") as h:
            h.write(k)
        os.replace(f + ".tmp", f)
    except OSError:
        pass   # read-only folder: this run's key only (sign in again next time)
    return k


