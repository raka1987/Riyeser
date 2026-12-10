"""Keeps this PC signed in to Riyeser, so the program keeps its plan up to date by itself (owner, 9 Dec 2026: the
programs run on their own, without Riyeser Central).

After a Riyeser sign-in in the program, the sign-in's refresh token and the business are kept in
%APPDATA%\\Riyeser\\session.json: on Windows sealed with Windows' own data protection for this Windows user (DPAPI,
CryptProtectData), elsewhere readable by this user only (0600). At most every 12 hours the program swaps it for a fresh
sign-in (Riyeser Online, grant_type=refresh_token), keeps the new refresh token, makes sure this program's free trial is
recorded online for the business (account.activate) and saves the plan again (account.refresh). A refresh token Riyeser
refuses deletes the stored sign-in and leaves the plan as it is (the 30 days offline still apply): the next Riyeser
sign-in starts it again. Signing out of Riyeser on this PC deletes it too. Tokens are never logged.
"""
import base64
import json
import logging
import os
import threading
import time

from . import password_reset as pr

FILE = "session.json"
EVERY = 12 * 3600          # seconds between refreshes
_ENTROPY = b"Riyeser session v1"
_state = {"last": 0.0, "running": False}
_lock = threading.Lock()
log = logging.getLogger(__name__)


def path():
    from .account import riyeser_dir
    return os.path.join(riyeser_dir(), FILE)


# ---------------------------------------------------------------- Windows data protection (DPAPI)
def _blob(data):
    import ctypes
    from ctypes import wintypes

    class BLOB(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]
    buf = ctypes.create_string_buffer(data, len(data))
    return BLOB, BLOB(len(data), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char))), buf


def _dpapi(data, protect):
    import ctypes
    BLOB, src, _keep = _blob(data)
    _e, ent, _keep2 = _blob(_ENTROPY)
    out = BLOB()
    crypt = ctypes.windll.crypt32
    fn = crypt.CryptProtectData if protect else crypt.CryptUnprotectData
    # the same arguments for both: data in, description, entropy, reserved, prompt, CRYPTPROTECT_UI_FORBIDDEN, data out
    if not fn(ctypes.byref(src), None, ctypes.byref(ent), None, None, 0x1, ctypes.byref(out)):
        raise OSError("Windows couldn't protect the Riyeser log-in")
    try:
        return ctypes.string_at(out.pbData, out.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(out.pbData)


def _seal(raw):
    if os.name == "nt":
        return {"v": 1, "dpapi": base64.b64encode(_dpapi(raw, True)).decode()}
    return {"v": 1, "plain": json.loads(raw.decode())}


def _open(d):
    if not isinstance(d, dict):
        return None
    if d.get("dpapi"):
        if os.name != "nt":
            return None
        return json.loads(_dpapi(base64.b64decode(d["dpapi"]), False).decode())
    return d.get("plain") if isinstance(d.get("plain"), dict) else None


# ---------------------------------------------------------------- the stored sign-in
def save(refresh_token, ws, email=""):
    """Keep this sign-in (after a Riyeser sign-in in the program, and after each refresh)."""
    if not refresh_token or not ws:
        return False
    raw = json.dumps({"refresh": str(refresh_token), "ws": str(ws), "email": str(email or "")[:200],
                      "at": int(time.time())}).encode()
    try:
        body = json.dumps(_seal(raw)).encode()
        f = path()
        os.makedirs(os.path.dirname(f), exist_ok=True)
        tmp = f + ".tmp"
        fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, "wb") as out:
            out.write(body)
        if os.name != "nt":
            os.chmod(tmp, 0o600)
        os.replace(tmp, f)
    except (OSError, ValueError):
        log.warning("Couldn't keep the Riyeser log-in on this PC")
        return False
    _state["last"] = time.time()   # just signed in and checked: the next refresh is in 12 hours
    return True


def load():
    """{'refresh', 'ws', 'email', 'at'} or None."""
    try:
        with open(path(), "rb") as f:
            d = _open(json.loads(f.read().decode() or "null"))
    except (OSError, ValueError):
        return None
    if isinstance(d, dict) and d.get("refresh") and d.get("ws"):
        return d
    return None


def clear():
    """Sign this PC out of Riyeser (the plan already saved stays)."""
    try:
        os.remove(path())
    except OSError:
        pass


def signed_in_as():
    d = load()
    return (d.get("email") or "") if d else ""


# ---------------------------------------------------------------- refreshing
def refresh_now():
    """One refresh. Returns 'ok', 'none' (no stored sign-in), 'refused' (deleted) or 'offline' (try later)."""
    from . import account
    s = load()
    if not s:
        return "none"
    try:
        r = pr.call("/auth/v1/token?grant_type=refresh_token", "POST", {"refresh_token": s["refresh"]})
    except pr.ResetError as e:
        if e.status == 401 or getattr(e, "upstream", None) in (400, 401, 403):
            clear()
            log.info("Riyeser refused the saved log-in; it was removed. Log in with your Riyeser account again.")
            return "refused"
        return "offline"
    if not isinstance(r, dict) or not r.get("access_token"):
        return "offline"
    user = r.get("user") if isinstance(r.get("user"), dict) else {}
    lk = account.linked()
    if lk and lk["workspace_id"] != s["ws"]:   # this PC now belongs to another business: this sign-in is not for it
        clear()
        return "refused"
    save(r.get("refresh_token") or s["refresh"], s["ws"], user.get("email") or s.get("email"))
    x = {"token": r["access_token"], "uid": str(user.get("id") or ""), "email": user.get("email") or s.get("email") or ""}
    account.activate(x, s["ws"])
    account.refresh(x, s["ws"])
    from . import pc_report
    pc_report.report(x, s["ws"])   # HQ's "PCs & programs": this program runs on this PC (never throws)
    return "ok"


def due(now=None):
    return (now or time.time()) - _state["last"] >= EVERY


def maybe_refresh(now=None, background=True):
    """At most once every 12 hours (and once when the program starts), in the background. Never throws."""
    now = now or time.time()
    with _lock:
        if _state["running"] or not due(now):
            return False
        _state["last"] = now
        _state["running"] = True

    def run():
        try:
            refresh_now()
        except Exception:  # noqa: BLE001 - never break the program over a plan refresh
            log.warning("Couldn't refresh the Riyeser plan just now")
        finally:
            _state["running"] = False
    if background:
        threading.Thread(target=run, name="riyeser-plan-refresh", daemon=True).start()
    else:
        run()
    return True
