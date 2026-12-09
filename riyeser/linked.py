""""Linked to Riyeser" (the owner: it must be obvious which business each program is linked to, which of your own
programs are linked, and who is attached). One page, the same in every Riyeser program, read from what Riyeser Central
keeps on this PC: company.json (the business and its Business ID), licence.json (each program's plan) and people.json
(the business's people, refreshed with the licence). This PC is linked by signing in with a Riyeser account in the
program (riyeser/account.py); the program then keeps its plan up to date by itself (riyeser/riyeser_session.py)."""
import json
import os
from datetime import datetime

from . import company_profile, licence

# The Riyeser programs, as installed on Windows (%LOCALAPPDATA%\Programs\<name>\<name>.exe), and their plan module.
PROGRAMS = (("Riyeser Accounting Basics", "basic", ""), ("Riyeser Accounting Plus", "plus", ""),
            ("Riyeser POS", "pos", ""), ("Riyeser Invoices", None, "Free"), ("Riyeser Bookings", "bookings", ""),
            ("Riyeser Estimate", "estimate", ""), ("Riyeser Payroll", "payroll", ""))


def people_file():
    base = os.environ.get("APPDATA") or os.path.join(os.path.expanduser("~"), ".config")
    return os.path.join(base, "Riyeser", "people.json")


def nice_day(v):
    """'2026-11-20…' -> '20 Nov 2026' (as written elsewhere in Riyeser); anything else as it is."""
    try:
        d = datetime.fromisoformat(str(v)[:10])
    except ValueError:
        return str(v or "")
    return f"{d.day} {d:%b %Y}"


def read_people(ws=None, path=None):
    """{'at': when Central last fetched it, 'people': [...]} for this business, or None."""
    try:
        with open(path or people_file(), encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        return None
    if not isinstance(d, dict) or not isinstance(d.get("people"), list) or (ws and d.get("ws") not in (None, ws)):
        return None
    clean = lambda v, n: str(v or "").strip()[:n]   # noqa: E731
    people = [dict(id=clean(p.get("id"), 40), name=clean(p.get("name"), 60), role=clean(p.get("role"), 10) or "member",
                   job=clean(p.get("job"), 40), joined=nice_day(clean(p.get("joined"), 10)), code=clean(p.get("code"), 20),
                   # None: every program the business has / each program decides (as before Central → People)
                   programs=None if p.get("programs") is None else [clean(x, 40) for x in (p.get("programs") or [])][:20],
                   levels=_levels(p.get("levels")))
              for p in d["people"][:500] if isinstance(p, dict) and clean(p.get("name"), 60)]
    return {"at": nice_day(clean(d.get("at"), 10)) if d.get("at") else "", "people": people}


def plan_text(module, now=None):
    """'Paid until 22 Mar 2027' / 'Free trial · 85 days left' / 'Not active' for one program's module."""
    s = licence.status(now=now, product=module)
    if s.get("mode") == "licensed":
        pu = str(s.get("paid_until") or "")[:10]
        try:
            d = datetime.fromisoformat(pu)
            return f"Paid until {d.day} {d:%b %Y}", "ok"
        except ValueError:
            return "Paid", "ok"
    if s.get("mode") == "trial":
        n = s.get("days_left")
        return (f"Free trial · {n} day{'' if n == 1 else 's'} left" if n is not None else "Free trial"), ""
    if s.get("mode") == "expired":
        return "Not active", "bad"
    return "", ""


def overview(app_exe, now=None):
    """Everything the page shows."""
    p = company_profile.read()
    linked = bool(p and p.get("mode") == "online" and p.get("company_code"))
    progs = []
    for name, module, note in PROGRAMS:
        exe = app_exe(name)
        if not exe:
            continue
        text, tone = ("Free", "ok") if name == "Riyeser Invoices" else (plan_text(module, now) if module else ("", ""))
        progs.append(dict(name=name, plan=text, tone=tone, note=note))
    ppl = read_people() if linked else None
    from . import riyeser_session
    return dict(profile=p, linked=linked, programs=progs, people=ppl, signed_in_as=riyeser_session.signed_in_as())


def _levels(v):
    """A person's levels from Central → People: only areas the programs know, 0 to 3; None when not set there."""
    from .perms import AREA_KEYS
    if not isinstance(v, dict):
        return None
    return {a: v[a] for a in AREA_KEYS if isinstance(v.get(a), int) and not isinstance(v.get(a), bool) and 0 <= v[a] <= 3}


# ---------------------------------------------------------------- programs follow each person's profile when linked
# Riyeser Central → People sets, for each person in the business, which programs they can open and what they can do.
# A program linked to that business follows it for every local user who is matched to a Riyeser person (Users & roles
# → "Riyeser person"). Not linked, no people.json, or a user not matched: nothing changes (the program runs on its own).
# The server's program ids (valid_programs in website/team/team-chat.sql), by this app's edition.
SERVER_PROGRAM = {"basic": "accounting-basics", "enterprise": "accounting", "pos": "pos", "invoices": "invoices",
                  "bookings": "bookings", "estimate": "estimate"}


def this_program():
    from .edition import app_product
    return SERVER_PROGRAM.get(app_product())


def linked_people():
    """people.json for the business this PC is linked to, or None (not linked: the program runs on its own).
    Read once per request."""
    from flask import g, has_app_context
    if has_app_context() and "_riyeser_people" in g:
        return g._riyeser_people
    p = company_profile.read()
    out = None
    if p and p.get("mode") == "online" and p.get("company_code"):
        ws = _workspace_id()
        d = read_people(ws=ws) if ws else None
        out = d if d and _ws_of_file() == ws else None   # only this business's people, never another's
    if has_app_context():
        g._riyeser_people = out
    return out


def person_for(user, people=None):
    """The Riyeser person this local user is matched to, while this PC is linked; else None."""
    if not user:
        return None
    pid = user["riyeser_person"] if "riyeser_person" in user.keys() else None
    if not pid:
        return None
    d = people if people is not None else linked_people()
    if not d:
        return None
    return next((x for x in d["people"] if x["id"] and x["id"] == pid), None)


def access_for(user, people=None):
    """What Central → People says for this user, or None when it says nothing (each program keeps its own).
    {'person': ..., 'allowed': can open this program, 'levels': {area: level} or None}."""
    x = person_for(user, people)
    if not x:
        return None
    if x["role"] == "owner":
        return {"person": x, "allowed": True, "levels": None, "owner": True}
    prog = this_program()
    allowed = x["programs"] is None or prog is None or prog in x["programs"]
    return {"person": x, "allowed": allowed, "levels": x["levels"], "owner": False}


def blocked_message(user):
    """Why this user can't open this program (Central → People doesn't give it to them), or ''."""
    a = access_for(user)
    if not a or a["allowed"]:
        return ""
    from .edition import app_product
    name = {"basic": "Accounting Basics", "enterprise": "Accounting Plus", "pos": "Riyeser POS", "invoices": "Riyeser Invoices",
            "bookings": "Riyeser Bookings", "estimate": "Riyeser Estimate"}.get(app_product(), "this program")
    return (f"{name} isn't ticked for {a['person']['name']} on riyeser.com/account (Management → People). "
            "Ask the business owner or an admin to tick it, then log in again.")


def _raw(path):
    try:
        with open(path, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _workspace_id():
    """The business this PC is linked to (company.json, written by Riyeser Central)."""
    return str(_raw(company_profile.profile_file()).get("workspace_id") or "").strip()


def _ws_of_file():
    return str(_raw(people_file()).get("ws") or "").strip()
