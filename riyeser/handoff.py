"""Signed in from Riyeser Central (owner, 7 Dec 2026: "when they click POS it asks them to sign in again").

When Riyeser Central opens one of these programs for the person signed in to it, it writes a one-time hand-off file,
%APPDATA%\\Riyeser\\handoff\\<program>.json, holding only a SHA-256 of a random token, the person's Riyeser id and email,
the business and an expiry 60 seconds away, and gives the token itself to the program it starts (RIYESER_HANDOFF in that
one process's environment). The program opens its window on /account/handoff with the token, which signs in that
person's own user here, the same as typing their Riyeser email and password would. Never a password, never a new user.

The file is removed the first time anyone tries it (one use). Anything not right (no file, expired, another token,
another program, another business, no active user for that person, a program not ticked for them) just shows the usual
sign-in screen.
"""
import hashlib
import hmac
import json
import os
import time

from . import account

ENV = "RIYESER_HANDOFF"
MAX_AGE = 120   # seconds: Central writes 60; anything set further ahead than this isn't Central's
# app_product() -> Riyeser Central's id for the program (the hand-off file's name)
PROGRAM_IDS = {"basic": "accounting-basics", "enterprise": "accounting", "pos": "pos", "invoices": "invoices",
               "bookings": "bookings", "estimate": "estimate"}


def program_id():
    try:
        from .edition import app_product
        return PROGRAM_IDS.get(app_product() or "")
    except Exception:  # noqa: BLE001
        return None


def handoff_file(pid):
    return os.path.join(account.riyeser_dir(), "handoff", f"{pid}.json")


def take_token(environ=None):
    """The token Central started this program with, taken out of the environment so nothing this program starts gets it."""
    env = os.environ if environ is None else environ
    return str(env.pop(ENV, "") or "").strip()


def claim(token, pid=None, now=None):
    """{'user_id', 'email', 'workspace_id'} when `token` is this program's hand-off from Central, else None.
    The file is removed first, whatever the answer: it works once."""
    pid = pid or program_id()
    if not pid or not token or len(token) > 200:
        return None
    f = handoff_file(pid)
    try:
        with open(f, encoding="utf-8") as h:
            d = json.load(h)
    except (OSError, ValueError):
        return None
    finally:
        try:
            os.remove(f)
        except OSError:
            pass
    if not isinstance(d, dict):
        return None
    now = time.time() if now is None else now
    try:
        expires = float(d.get("expires_at"))
    except (TypeError, ValueError):
        return None
    if not now < expires <= now + MAX_AGE:
        return None
    want = str(d.get("token_sha256") or "")
    got = hashlib.sha256(token.encode("utf-8")).hexdigest()
    if not want or not hmac.compare_digest(want, got) or d.get("program") != pid:
        return None
    x = {k: str(d.get(k) or "").strip() for k in ("user_id", "email", "workspace_id")}
    return x if x["user_id"] and x["workspace_id"] else None
