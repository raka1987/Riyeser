""""Linked to Riyeser" (the owner: it must be obvious which business each program is linked to, which of your own
programs are linked, and who is attached). One page, the same in every Riyeser program, read from what Riyeser Central
keeps on this PC: company.json (the business and its Business ID), licence.json (each program's plan) and people.json
(the business's people, refreshed with the licence). Linking and changing business is done in Riyeser Central."""
import json
import os
from datetime import datetime

from . import company_profile, licence

# The Riyeser programs, as installed on Windows (%LOCALAPPDATA%\Programs\<name>\<name>.exe), and their plan module.
PROGRAMS = (("Riyeser Central", None, "Runs the plan, updates and linking for every program"),
            ("Riyeser Accounting Basics", "basic", ""), ("Riyeser Accounting Plus", "plus", ""),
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
    people = [dict(name=clean(p.get("name"), 60), role=clean(p.get("role"), 10) or "member", job=clean(p.get("job"), 40),
                   joined=nice_day(clean(p.get("joined"), 10)), code=clean(p.get("code"), 20),
                   programs=[clean(x, 40) for x in (p.get("programs") or [])][:20])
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
    return dict(profile=p, linked=linked, programs=progs, people=ppl,
                central=bool(app_exe("Riyeser Central")))
