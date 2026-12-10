"""Link to a shop (owner approved the mock-ups, 6 Dec 2026): this PC asks to join the business's shops, like a phone call.

  1. Call head office: type head office's link code (HQ-3MZT-8RWK; capitals or small letters, with or without the
     dashes). Riyeser online answers with the business, whether head office is online and the branches it has, but
     only to someone signed in with a Riyeser account in that business (another business's code says nothing about whose).
  2. Say which branch: one of head office's branches (or that branch's own code) and what this PC is (a shop, the
     warehouse or head office), and the link password if head office turned it on. Send request.
  3. Head office accepts: the PC shows a 4-digit matching number and checks quietly every few seconds (no pop-ups; the
     till keeps selling). An owner, an admin or someone allowed to manage people sees the same number in the Control
     centre and accepts (or declines, with a reason the PC is told).
  4. Linked and tested: the PC collects its own sync key once (only its hash is kept online), then a test message goes
     there and back (sync_ping) and the first sync goes through the usual door (riyeser/shop_sync.py).

The request has a secret of this PC's own (sync_state "link_secret", only its SHA-256 goes online): with it, and only
with it, this PC sees the answer, cancels and collects its key, so polling needs no Riyeser sign-in. Sending the
request does: the server records who asked. A code alone never links a PC. Nothing here ever pops up: every message is
on the page (friendly words for a wrong code, a replaced code, another business's code, head office not reachable, a
declined or an expired request).

The transport is separate (Online talks to Riyeser online's REST API; tests use a pretend one).
"""
import json
import hashlib
import os
import platform
import secrets
import time
import urllib.error
import urllib.parse
import urllib.request

from . import multishop as M

KINDS = ("shop", "warehouse", "head_office")
KIND_WORDS = {"shop": "Shop", "warehouse": "Warehouse", "head_office": "Head office"}
PC_WORDS = {"shop": "A shop (branch)", "warehouse": "The warehouse", "head_office": "Head office"}
UNLINK_WHY = ("Moving this PC to another branch", "The PC is being replaced", "Linked by mistake")
TOKEN_MINUTES = 50          # a Riyeser sign-in kept in memory for this (never on disk)
KEEP_HOURS = 12             # with its refresh token, renewed while the program runs (owner, 7 Dec 2026: an admin signed in
                            # with their Riyeser account isn't asked to sign in again on Link to a shop)


class Offline(Exception):
    """No internet, or Riyeser online didn't answer."""


class Refused(Exception):
    """Riyeser online answered no, with its reason (in plain words)."""


class Online:
    """POST /rest/v1/rpc/<fn> with a person's sign-in (or the publishable key alone, for the PC's own doors)."""

    def __init__(self, url=None, key=None, timeout=15, opener=None):
        if not url:
            from .password_reset import online
            c = online()
            url, key = c["url"], c["key"]
        self.url = url.rstrip("/")
        self.key = key
        self.timeout = timeout
        self.opener = opener or urllib.request.urlopen

    def rpc(self, fn, args, token=None):
        body = json.dumps(args).encode("utf-8")
        req = urllib.request.Request(f"{self.url}/rest/v1/rpc/{fn}", data=body, method="POST", headers={
            "apikey": self.key, "Authorization": f"Bearer {token or self.key}", "Content-Type": "application/json"})
        return self._send(req)

    def select(self, table, params, token=None):
        """GET /rest/v1/<table>?<params> as the signed-in person (the table's row rules decide what comes back)."""
        req = urllib.request.Request(f"{self.url}/rest/v1/{table}?{urllib.parse.urlencode(params)}", method="GET", headers={
            "apikey": self.key, "Authorization": f"Bearer {token or self.key}", "Accept": "application/json"})
        return self._send(req) or []

    def _send(self, req):
        try:
            with self.opener(req, timeout=self.timeout) as r:
                text = r.read().decode("utf-8")
                return json.loads(text) if text else None
        except urllib.error.HTTPError as e:
            try:
                msg = json.loads(e.read().decode("utf-8") or "{}").get("message") or ""
            except Exception:  # noqa: BLE001
                msg = ""
            if e.code >= 500 or e.code in (404, 408, 429):
                raise Offline(msg or f"Riyeser online answered {e.code}")
            if e.code in (401, 403) and not msg:
                msg = "Your Riyeser log-in has run out. Log in again."
            raise Refused(msg or f"Riyeser online refused it ({e.code})")
        except (urllib.error.URLError, OSError, TimeoutError) as e:
            raise Offline(str(getattr(e, "reason", e)))


# ---------------------------------------------------------------- the Riyeser sign-in this page uses (memory only)
_SIGNED = {}


def remember(user_id, token, email="", name="", refresh=None):
    """A Riyeser sign-in for this PC's user (from the program's own sign-in or this page), kept in memory only. With
    its refresh token it is renewed when it runs out, for up to KEEP_HOURS, while the program runs."""
    if user_id is not None and token:
        now = time.time()
        _SIGNED[str(user_id)] = {"token": token, "email": email or "", "name": name or "", "until": now + TOKEN_MINUTES * 60,
                                 "refresh": refresh or None, "keep_until": now + KEEP_HOURS * 3600}


def _renew(s):
    """A new access token from the refresh token (Riyeser online's /auth/v1/token). True when it worked."""
    if not s.get("refresh") or s.get("keep_until", 0) <= time.time():
        return False
    try:
        from .password_reset import call
        r = call("/auth/v1/token?grant_type=refresh_token", "POST", {"refresh_token": s["refresh"]})
    except Exception:  # noqa: BLE001  (offline, or the sign-in was ended online: ask again)
        return False
    if not isinstance(r, dict) or not r.get("access_token"):
        return False
    s.update(token=r["access_token"], refresh=r.get("refresh_token") or s["refresh"], until=time.time() + TOKEN_MINUTES * 60)
    return True


def signed_in(user_id):
    s = _SIGNED.get(str(user_id))
    if s and (s["until"] > time.time() or _renew(s)):
        return s
    _SIGNED.pop(str(user_id), None)
    return None


def forget(user_id):
    _SIGNED.pop(str(user_id), None)


# ---------------------------------------------------------------- small pieces
def program_key():
    """What Riyeser online calls the program asking (link_requests.program)."""
    try:
        from .edition import app_product
        p = app_product()
    except Exception:  # noqa: BLE001
        p = None
    return {"pos": "pos", "enterprise": "accounting", "basic": "accounting-basics",
            "invoices": "invoices"}.get(p, "accounting")


def program_name(key=None):
    return {"pos": "Riyeser POS", "accounting": "Accounting Plus", "accounting-basics": "Accounting Basics",
            "invoices": "Riyeser Invoices", "bookings": "Riyeser Bookings", "estimate": "Riyeser Estimate",
            "central": "Riyeser Central"}.get(key or program_key(), "Riyeser")


def pc_name():
    """This PC's name, as Windows shows it (FRONT-COUNTER-2)."""
    return (os.environ.get("COMPUTERNAME") or platform.node() or "This PC").strip()[:60] or "This PC"


def tidy_code(c):
    """'nadi 7k4q-92xm' -> 'NADI-7K4Q-92XM' for showing (Riyeser online compares letters and numbers only)."""
    raw = "".join(ch for ch in str(c or "").upper() if ch.isalnum())
    if len(raw) > 8 and "-" not in str(c or ""):
        return f"{raw[:-8]}-{raw[-8:-4]}-{raw[-4:]}"
    return str(c or "").strip().upper()[:40]


def _get(db, key):
    v = M.state_get(db, key)
    try:
        return json.loads(v) if v else None
    except ValueError:
        return None


def _put(db, key, value):
    M.state_put(db, key, None if value is None else json.dumps(value))


def state(db):
    """What the page shows: {'call', 'request', 'result', 'linked', 'info'} (each None when not there)."""
    return {"call": _get(db, "link_call"), "request": _get(db, "link_request"), "result": _get(db, "link_result"),
            "linked": M.site(db), "info": _get(db, "link_info")}


def start_again(db):
    for k in ("link_call", "link_request", "link_result"):
        M.state_put(db, k, None)
    M.state_put(db, "link_secret", None)


# ---------------------------------------------------------------- 1. call head office
FRIENDLY = {
    "invalid": "Wrong number: we couldn't find that code",
    "retired": "That code has been replaced",
    "other_business": "That code belongs to a different business",
    "not_link": "That isn't a link code",
    "site_off": "That branch is switched off",
    "limit": "Too many tries for now",
    "offline": "Head office isn't reachable right now",
    "signin": "Log in with your Riyeser account",
}


def call(db, online, token, code, my_business=""):
    """Ring a link code. Returns {'ok': True, ...answer} or {'ok': False, 'kind', 'title', 'message'}."""
    code = tidy_code(code)
    if len("".join(ch for ch in code if ch.isalnum())) < 6:
        return dict(ok=False, kind="invalid", title=FRIENDLY["invalid"], message="Type the whole code, like HQ-3MZT-8RWK.")
    try:
        a = online.rpc("link_code_lookup", {"code": code}, token=token) or {}
    except Offline:
        return dict(ok=False, kind="offline", title=FRIENDLY["offline"],
                    message="This PC can't reach Riyeser online. Check the internet and try again. Selling carries on as normal.")
    except Refused as e:
        return dict(ok=False, kind="signin", title=FRIENDLY["signin"], message=str(e))
    st = a.get("status")
    if st == "ok":
        a.update(ok=True, code=code)
        _put(db, "link_call", {k: a.get(k) for k in ("code", "workspace_id", "business", "answered_at", "online", "password", "my_name", "site", "sites")})
        return a
    msg = a.get("message") or ""
    if st == "invalid" and a.get("tries_left") is not None:
        msg = f"Check it with the person who gave it to you. You can try {a['tries_left']} more time{'' if a['tries_left'] == 1 else 's'} this hour."
    if st == "other_business":
        msg = (f"Head office answered as another business, not {my_business}. " if my_business else "Head office answered as another business. ") \
            + "Check you have the right code before you send a request."
    if st == "retired":
        msg = "Head office made a new code, so this one no longer works. Ask the owner for the new one: it's on that shop's card in the Control centre (Shops & PCs)."
    return dict(ok=False, kind=st or "invalid", title=FRIENDLY.get(st, FRIENDLY["invalid"]), message=msg)


# ---------------------------------------------------------------- 2. say which branch, send the request
def send(db, online, token, site_id, pc_kind, password="", branch_code=""):
    """Send the request for this PC. Returns {'ok': True, request} or {'ok': False, 'kind', 'title', 'message'}."""
    c = _get(db, "link_call")
    if not c:
        return dict(ok=False, kind="invalid", title="Call head office first", message="Type head office's link code on the first step.")
    sites = {s["id"]: s for s in c.get("sites") or []}
    if branch_code:   # the branch's own code: it must answer for the same business
        b = call(db, online, token, branch_code)
        if not b.get("ok"):
            return b
        if b.get("workspace_id") != c.get("workspace_id"):
            return dict(ok=False, kind="other_business", title=FRIENDLY["other_business"], message="That branch code isn't head office's business.")
        site_id = b["site"]["id"]
        _put(db, "link_call", {**c, "branch_code": b["code"]})
        c = _get(db, "link_call")
    if pc_kind not in KINDS:
        return dict(ok=False, kind="choose", title="Choose what this PC is", message="A shop, the warehouse or head office.")
    if pc_kind == "head_office" and site_id not in sites:
        site_id = next((s["id"] for s in sites.values() if s["kind"] == "head_office"), None)
    s = sites.get(site_id)
    if not s:
        return dict(ok=False, kind="choose", title="Say which branch", message="Pick one of the branches head office offers, or type the branch's own code.")
    if s["kind"] != pc_kind:
        return dict(ok=False, kind="choose", title="That doesn't match",
                    message=f"{s['name']} is {'head office' if s['kind'] == 'head_office' else 'the warehouse' if s['kind'] == 'warehouse' else 'a shop'}. Choose that, or pick another branch.")
    secret = secrets.token_hex(32)
    from .account import device_id
    try:
        r = online.rpc("link_request_send", {"code": c.get("branch_code") or c["code"], "site": s["id"], "pc_kind": pc_kind, "device": device_id(),
                                             "device_name": pc_name(), "program": program_key(), "password": password or None,
                                             "secret_hash": hashlib.sha256(secret.encode()).hexdigest()}, token=token) or {}
    except Offline:
        return dict(ok=False, kind="offline", title=FRIENDLY["offline"], message="This PC can't reach Riyeser online. Check the internet and try again. Selling carries on as normal.")
    except Refused as e:
        return dict(ok=False, kind="refused", title="Head office didn't take the request", message=str(e))
    if r.get("status") == "wrong_password":
        return dict(ok=False, kind="password", title="That link password isn't right", message="Head office gives it to you by phone. Check it with them and try again.")
    if r.get("status") != "pending":
        return dict(ok=False, kind="refused", title="Head office didn't take the request", message=r.get("message") or "Try again in a minute.")
    M.state_put(db, "link_secret", secret)
    _put(db, "link_request", {"id": r["id"], "matching": r["matching"], "sent_at": r["sent_at"], "expires_at": r.get("expires_at"),
                              "business": r.get("business"), "asked_name": r.get("asked_name"), "site": r.get("site"), "pc_kind": pc_kind,
                              "device_name": pc_name(), "status": "pending"})
    _put(db, "link_result", None)
    from .db import audit
    audit(db, "shop_link_ask", f"Asked {r.get('business') or 'head office'} to link this PC to {s['name']}")
    return dict(ok=True, request=_get(db, "link_request"))


# ---------------------------------------------------------------- or: an invite code from head office (owner, 7 Dec 2026)
INVITE_FRIENDLY = {
    "invalid": "We couldn't find that invite code",
    "used": "That invite code can't be used any more",
    "site_off": "That branch is switched off",
    "limit": "Too many tries for now",
}


def tidy_invite(c):
    """'pc 7k4q92xm' -> 'PC-7K4Q-92XM', or '' when it isn't an invite code's shape."""
    raw = "".join(ch for ch in str(c or "").upper() if ch.isalnum())
    return f"PC-{raw[2:6]}-{raw[6:]}" if len(raw) == 10 and raw.startswith("PC") else ""


def invite(db, online, code, asked_name=""):
    """Send the request with head office's one-time invite code: no Riyeser sign-in, the branch comes with the code.
    Returns {'ok': True, request} or {'ok': False, 'kind', 'title', 'message'}."""
    shown = tidy_invite(code)
    if not shown:
        return dict(ok=False, kind="invalid", title="That isn't an invite code",
                    message="Invite codes look like PC-7K4Q-92XM. Head office makes them in the Control centre (Shops & PCs → Invite a PC).")
    secret = secrets.token_hex(32)
    from .account import device_id
    try:
        r = online.rpc("link_invite_send", {"code": shown, "device": device_id(), "device_name": pc_name(), "program": program_key(),
                                            "secret_hash": hashlib.sha256(secret.encode()).hexdigest(), "asked_name": (asked_name or "")[:60]}) or {}
    except Offline:
        return dict(ok=False, kind="offline", title=FRIENDLY["offline"], message="This PC can't reach Riyeser online. Check the internet and try again. Selling carries on as normal.")
    except Refused as e:
        return dict(ok=False, kind="refused", title="Head office didn't take the request", message=str(e))
    st = r.get("status")
    if st != "pending":
        return dict(ok=False, kind="invalid" if st in ("invalid", "used") else (st or "refused"), title=INVITE_FRIENDLY.get(st, "Head office didn't take the request"),
                    message=r.get("message") or "Check the code with head office and try again.")
    s = r.get("site") or {}
    M.state_put(db, "link_secret", secret)
    _put(db, "link_call", None)
    _put(db, "link_request", {"id": r["id"], "matching": r["matching"], "sent_at": r["sent_at"], "expires_at": r.get("expires_at"),
                              "business": r.get("business"), "asked_name": r.get("asked_name"), "site": s, "pc_kind": s.get("kind"),
                              "device_name": pc_name(), "status": "pending", "by_invite": True})
    _put(db, "link_result", None)
    from .db import audit
    audit(db, "shop_link_ask", f"Used an invite code to ask {r.get('business') or 'head office'} to link this PC to {s.get('name') or 'its branch'}")
    return dict(ok=True, request=_get(db, "link_request"))


# ---------------------------------------------------------------- or: online reports for a business with one shop (owner, 11 Dec 2026)
# A café or shop with no head office shouldn't need link codes to see its takings online. An owner or admin, signed in
# with their Riyeser account on the till, presses one button: the business's shop is made online (or the one it already
# has is used, for a second till), this PC is joined to it as a till and collects its own key once, then the usual test
# and first sync. Only the server's existing doors are used (site_save, site_device_join: owner or admin with two-step
# sign-in, checked there). A business that already has several shops, a warehouse or head office uses the codes above,
# so head office still says which branch a PC is.
QUICK_FRIENDLY = {
    "not_linked": "This PC isn't linked to a Riyeser business yet",
    "several": "Your business already has more than one shop",
    "not_allowed": "Only the owner or an admin can turn this on",
    "offline": "Riyeser online isn't reachable right now",
    "refused": "Riyeser online didn't turn it on",
}


def shop_code(name):
    """'Bula Café Suva' -> 'BULACA': the shop's short code online (2 to 8 capitals or digits)."""
    raw = "".join(ch for ch in str(name or "").upper() if ch.isascii() and ch.isalnum())
    return raw[:6] if len(raw) >= 2 else "SHOP"


def _tz(db):
    """The company's time zone when Riyeser online will take it (site_save's rule), else None (the PC's clock)."""
    import re
    try:
        from .biz_time import default_timezone
        z = default_timezone(db)
    except Exception:  # noqa: BLE001
        return None
    return z if isinstance(z, str) and len(z) <= 60 and re.fullmatch(r"[A-Za-z_]+(/[A-Za-z_+-]+)*", z) else None


def quick_start(db, online, token, who="", path=None, business=None, transport=None):
    """Turn on online reports for a one-shop business from this PC. Returns {'ok': True, 'made': bool, 'site'} or
    {'ok': False, 'kind', 'title', 'message'}. Nothing changes on this PC unless the server joined it."""
    if business is None:
        from .password_reset import linked_business
        business = linked_business()
    if not business or not business.get("workspace_id"):
        return dict(ok=False, kind="not_linked", title=QUICK_FRIENDLY["not_linked"],
                    message="Log in to this program with your Riyeser account first (it links the PC to your business), then try again.")
    ws, name = business["workspace_id"], (business.get("name") or "").strip()
    from .account import device_id
    dev = device_id()
    why = f"Online reports turned on from {program_name()} on {pc_name()}"
    made = False
    try:
        # this PC is one of the business's PCs (the program's sign-in does this too; again here is harmless)
        online.rpc("link_device", {"ws": ws, "device": dev, "device_name": pc_name(), "platform": "win32" if os.name == "nt" else os.name,
                                   "app_version": ""}, token=token)
        sites = online.select("sites", {"select": "id,code,name,kind", "workspace_id": f"eq.{ws}", "active": "is.true"}, token=token)
        shops = [s for s in sites if s.get("kind") == "shop"]
        if len(sites) > 1 or (sites and not shops):
            return dict(ok=False, kind="several", title=QUICK_FRIENDLY["several"],
                        message="So head office says which branch this PC belongs to, use an invite code or head office’s link code below.")
        if shops:
            site_id = shops[0]["id"]       # a second till at the same shop
        else:
            code, site_id = shop_code(name), None
            for n in range(6):             # a switched-off shop may still hold the code
                try:
                    site_id = online.rpc("site_save", {"ws": ws, "site": None, "code": code if n == 0 else f"{code[:7]}{n + 1}",
                                                       "name": (name or "My shop")[:60], "kind": "shop", "timezone": _tz(db),
                                                       "day_end": "midnight", "company_name": None, "why": why}, token=token)
                    break
                except Refused as e:
                    if "already has the code" not in str(e):
                        raise
            if not site_id:
                return dict(ok=False, kind="refused", title=QUICK_FRIENDLY["refused"], message="Couldn’t find a free shop code. Add the shop in the Control centre (Shops → Shops & PCs).")
            made = True
        d = online.rpc("site_device_join", {"ws": ws, "device": dev, "site": site_id, "role": "till", "this_pc": True}, token=token) or {}
    except Offline:
        return dict(ok=False, kind="offline", title=QUICK_FRIENDLY["offline"],
                    message="This PC can't reach Riyeser online. Check the internet and try again. Selling carries on as normal.")
    except Refused as e:
        msg = str(e)
        if msg.startswith("Only an owner or an admin") or "log-in has run out" in msg:
            return dict(ok=False, kind="not_allowed", title=QUICK_FRIENDLY["not_allowed"],
                        message="Log in with the owner’s or an admin’s Riyeser account, then try again.")
        return dict(ok=False, kind="refused", title=QUICK_FRIENDLY["refused"], message=msg)
    if not d.get("token"):
        return dict(ok=False, kind="refused", title=QUICK_FRIENDLY["refused"], message="Riyeser online didn’t send this PC its key. Try again in a minute.")
    M.join(db, d)
    M.state_put(db, "joined_how", "quick")
    for k in ("link_call", "link_request", "link_secret"):
        M.state_put(db, k, None)
    from datetime import datetime, timezone
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    _put(db, "link_info", {"business": name, "accepted_name": who or None, "accepted_at": now, "since": now, "quick": True, "made": made})
    from .db import audit
    site = (d.get("site") or {}).get("name") or name
    audit(db, "shop_quick_start", f"Turned on online reports: {'made' if made else 'joined'} {site} online, this PC as a till")
    db.commit()
    test(db, online, path, transport)
    return dict(ok=True, made=made, site=site)


# ---------------------------------------------------------------- 3. waiting: the quiet check, cancel
def check(db, online, path=None):
    """The quiet check while waiting. Accepted: collect the key, join, test. Returns the request as it is now."""
    r = _get(db, "link_request")
    secret = M.state_get(db, "link_secret")
    if not r or not secret or r.get("status") not in ("pending", "accepted"):
        return r
    try:
        a = online.rpc("link_request_poll", {"request": r["id"], "secret": secret})
    except (Offline, Refused) as e:
        r["last_problem"] = str(e)[:200]
        _put(db, "link_request", r)
        return r
    if not a:
        r.update(status="gone")
        _put(db, "link_request", r)
        return r
    r.update(status=a.get("status"), decided_name=a.get("decided_name"), decided_at=a.get("decided_at"), reason=a.get("reason"),
             online=a.get("online"), last_problem=None)
    _put(db, "link_request", r)
    if a.get("status") == "accepted" and not a.get("picked_up"):
        try:
            d = online.rpc("link_request_pickup", {"request": r["id"], "secret": secret})
        except (Offline, Refused) as e:
            r["last_problem"] = str(e)[:200]
            _put(db, "link_request", r)
            return r
        if d and d.get("token"):
            M.join(db, {**d, "picked_up": True})
            M.state_put(db, "joined_how", "code")
            M.state_put(db, "link_secret", None)
            from .db import audit
            audit(db, "shop_link_accepted", f"{d.get('accepted_by') or 'Head office'} accepted this PC for {(d.get('site') or {}).get('name') or 'its branch'}")
            _put(db, "link_info", {"business": d.get("business"), "asked_name": d.get("asked_name"), "accepted_name": d.get("accepted_by"),
                                   "accepted_at": d.get("accepted_at"), "since": d.get("accepted_at")})
            r.update(status="linked")
            _put(db, "link_request", r)
            db.commit()
            test(db, online, path)
    return _get(db, "link_request")


def cancel(db, online):
    r = _get(db, "link_request")
    secret = M.state_get(db, "link_secret")
    if r and secret and r.get("status") == "pending":
        try:
            online.rpc("link_request_cancel", {"request": r["id"], "secret": secret})
        except (Offline, Refused):
            pass   # it expires by itself in 7 days; nothing is linked without someone accepting it
    start_again(db)
    from .db import audit
    audit(db, "shop_link_cancel", "Cancelled this PC's request to link")


# ---------------------------------------------------------------- 4. the two-way test, the linked page, unlink
def test(db, online, path=None, transport=None):
    """A test message there and back, then the first sync. Saved in sync_state "link_result" for the page."""
    token = M.state_get(db, "device_token")
    out = {"at": time.strftime("%Y-%m-%d %H:%M:%S"), "ping": None, "sync": None, "ok": False}
    nonce = secrets.token_hex(6)
    t0 = time.time()
    try:
        p = online.rpc("sync_ping", {"token": token, "nonce": nonce}) or {}
        ok = p.get("nonce") == nonce
        out["ping"] = {"ok": ok, "seconds": max(0.1, round(time.time() - t0, 1)), "why": "" if ok else "The reply didn't match what this PC sent."}
        if ok:
            info = _get(db, "link_info") or {}
            info.update(business=p.get("business") or info.get("business"), others=p.get("others") or [], since=p.get("since") or info.get("since"),
                        asked_name=p.get("asked_name") or info.get("asked_name"), accepted_name=p.get("accepted_name") or info.get("accepted_name"))
            _put(db, "link_info", info)
            M.apply_site(db, p.get("site"))
    except Offline as e:
        out["ping"] = {"ok": False, "offline": True, "why": "No internet connection on this PC", "detail": str(e)[:200]}
    except Refused as e:
        out["ping"] = {"ok": False, "why": str(e)[:200]}
    if out["ping"] and out["ping"]["ok"]:
        out["sync"] = first_sync(db, path, transport or getattr(online, "transport", None))
        out["ok"] = bool(out["sync"] and out["sync"]["ok"])
    _put(db, "link_result", out)
    db.commit()
    return out


def first_sync(db, path=None, transport=None):
    """Everything waiting goes now, through the usual door (shop_sync.Agent): what was sent, in words."""
    from . import shop_sync as S
    db.commit()
    if not path:
        return {"ok": True, "sent": 0, "products": 0, "sales": 0}
    before = {r[0] for r in db.execute("SELECT event_id FROM sync_outbox WHERE acked_at IS NOT NULL")}
    try:
        agent = S.Agent(path, transport or S.default_transport(db))
        for _ in range(5):
            agent.step()
            if not M.unsent(db, 1):
                break
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "why": str(e)[:200]}
    st = S.status(db)
    rows = db.execute("SELECT event_id, kind, payload FROM sync_outbox WHERE acked_at IS NOT NULL").fetchall()
    new = [r for r in rows if r[0] not in before]
    products = 0
    for r in new:
        if r[1] == "stock_snapshot":
            try:
                products = max(products, len(json.loads(r[2]).get("items") or []))
            except ValueError:
                pass
    sales = sum(1 for r in new if r[1] == "sale")
    if st["state"] in ("offline", "problem") and st["waiting"]:
        return {"ok": False, "why": st["problem"] or "Riyeser online didn't take them yet.", "offline": st["state"] == "offline"}
    return {"ok": True, "sent": len(new), "products": products, "sales": sales}


def refresh_info(db, online):
    """The linked page's details (the branch's other PCs, who linked it, since when), from Riyeser online when it
    answers; the last copy otherwise."""
    token = M.state_get(db, "device_token")
    if not token or not M.site(db):
        return _get(db, "link_info")
    try:
        p = online.rpc("sync_ping", {"token": token, "nonce": "page"}) or {}
        info = _get(db, "link_info") or {}
        info.update(business=p.get("business") or info.get("business"), others=p.get("others") or [], since=p.get("since") or info.get("since"),
                    asked_name=p.get("asked_name") or info.get("asked_name"), accepted_name=p.get("accepted_name") or info.get("accepted_name"), checked=True)
        _put(db, "link_info", info)
        M.apply_site(db, p.get("site"))
        db.commit()
    except Refused as e:
        info = _get(db, "link_info") or {}
        # taken out of its branch in the Control centre (or unlinked from another place): say so, keep what's unsent
        info.update(problem=str(e)[:200], removed="any more" in str(e) or "isn't linked" in str(e))
        _put(db, "link_info", info)
        db.commit()
    except Offline:
        pass
    return _get(db, "link_info")


def unlink(db, online, why, who):
    """Unlink this PC (an administrator's PIN and a reason were checked by the page). Online first: the PC leaves its
    branch on Riyeser online at once; anything not sent yet stays here, safe."""
    why = (why or "").strip()
    if len(why) < 3:
        return dict(ok=False, message="Say why, in a few words. It goes in the history.")
    token = M.state_get(db, "device_token")
    if token:
        try:
            online.rpc("sync_unlink", {"token": token, "why": why[:200], "who": (who or "")[:60]})
        except Offline:
            return dict(ok=False, message="Riyeser online can't be reached, so this PC is still linked. Try again when the internet is back.")
        except Refused as e:
            return dict(ok=False, message=str(e))
    site = M.site(db) or {}
    M.leave(db)
    for k in ("link_call", "link_request", "link_result", "link_info"):
        M.state_put(db, k, None)
    from .db import audit
    audit(db, "shop_unlink", f"Unlinked from {site.get('name') or 'its branch'} by {who or 'an administrator'}: {why[:200]}")
    return dict(ok=True, site=site.get("name") or "")


def check_admin_pin(db, pin, user=None):
    """An administrator's Till PIN (any active administrator); an administrator with no PIN types their password."""
    from werkzeug.security import check_password_hash
    pin = (pin or "").strip()
    if not pin:
        return None
    cols = {r[1] for r in db.execute("PRAGMA table_info(users)")}
    if "pos_pin_hash" in cols:
        for u in db.execute("SELECT * FROM users WHERE active=1 AND role='admin' AND pos_pin_hash IS NOT NULL"):
            if check_password_hash(u["pos_pin_hash"], pin):
                return u
    if user is not None and user["role"] == "admin":
        u = db.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        if u and u["password_hash"] and check_password_hash(u["password_hash"], pin):
            return u
    return None


# ---------------------------------------------------------------- words for the page
def local(iso):
    """An ISO time from Riyeser online, in this PC's own time zone (None when it can't be read)."""
    from datetime import datetime
    try:
        d = datetime.fromisoformat(str(iso).replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None
    return d.astimezone() if d.tzinfo else d


def day_words(iso):
    d = local(iso)
    return f"{d.day} {d:%b}" if d else ""


def time_words(iso, h24=True):
    d = local(iso)
    if not d:
        return ""
    return f"{d:%H:%M}" if h24 else f"{(d.hour % 12) or 12}:{d:%M} {'am' if d.hour < 12 else 'pm'}"


def ago_words(stamp, now=None):
    """'1 minute ago' from shop_sync's UTC stamps ('2026-12-06 10:45:00')."""
    from datetime import datetime, timezone
    try:
        d = datetime.strptime(str(stamp)[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return ""
    m = int(((now or datetime.now(timezone.utc)) - d).total_seconds() // 60)
    if m < 1:
        return "just now"
    if m < 60:
        return f"{m} minute{'' if m == 1 else 's'} ago"
    h = m // 60
    return f"{h} hour{'' if h == 1 else 's'} ago" if h < 24 else f"{h // 24} day{'' if h // 24 == 1 else 's'} ago"


def and_words(names):
    names = [n for n in names if n]
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1] if names else ""
