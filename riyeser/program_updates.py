"""Help → Updates in Riyeser Accounting Basics, Accounting Plus, POS, Invoices, Bookings and Estimate.

The program never installs anything itself: Riyeser Central keeps one updater for the whole PC (its automatic updates,
the Update now? box and Admin → Updates). The program reads what Central knows and asks Central to update it, through a
small folder next to company.json and licence.json (%APPDATA%\\Riyeser\\updates; ~/.config/Riyeser/updates elsewhere):

  central.json            written by Central: { v, central: {version, at}, mode, inWork, workEnd, canApprove, demo,
                          checkedAt, programs: { <id>: {installed, latest, notes, waiting, scheduled} } }. `at` is
                          refreshed every minute while Central runs; older than STALE_MS means it isn't running.
  request-<id>.json       written here: { v, id, action: now | at | after-close, at, version, admin, by, nonce, ts }
  reply-<id>.json         Central's answer: { v, id, nonce, ok, state, message }

The same files and rules as Riyeser Central's own (desktop/src/central/program-updates.js on module/desk-assistant):
"Only when I approve" means only an owner or admin may update; during work hours Update now needs an owner or admin;
"As soon as possible" lets anyone. Central checks them again whatever this program says. Without Central (not installed,
or not running) the page shows this program's version and the riyeser.com download page.
"""
import json
import os
import secrets
import time
from datetime import datetime

V = 1
STALE_MS = 3 * 60 * 1000
SITE = "https://riyeser.com"
# This app's edition -> Central's program id (desktop/src/central/updates.js PRODUCTS)
CENTRAL_ID = {"basic": "accounting-basics", "enterprise": "accounting", "pos": "pos", "invoices": "invoices",
              "bookings": "bookings", "estimate": "estimate"}
ACTIONS = ("now", "at", "after-close")


def now_ms():
    return int(time.time() * 1000)


def updates_dir():
    base = os.environ.get("APPDATA") or os.path.join(os.path.expanduser("~"), ".config")
    return os.path.join(base, "Riyeser", "updates")


def newer(a, b):
    """'1.10.0' > '1.9.2'"""
    def parts(v):
        out = []
        for x in str(v or "0").split("."):
            try:
                out.append(int("".join(c for c in x if c.isdigit()) or 0))
            except ValueError:
                out.append(0)
        return out
    pa, pb = parts(a), parts(b)
    n = max(len(pa), len(pb))
    pa += [0] * (n - len(pa))
    pb += [0] * (n - len(pb))
    return pa > pb


def _read_json(path):
    try:
        if os.path.getsize(path) > 256 * 1024:
            return None
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return None


def read_status(folder=None):
    """central.json, or None."""
    s = _read_json(os.path.join(folder or updates_dir(), "central.json"))
    return s if isinstance(s, dict) and s.get("v") == V else None


def central_exe():
    """Riyeser Central's program file on this PC, or None."""
    base = os.environ.get("LOCALAPPDATA")
    if not base:
        return None
    for d in ("riyeser-central", "Riyeser Central"):
        f = os.path.join(base, "Programs", d, "Riyeser Central.exe")
        if os.path.exists(f):
            return f
    return None


def clock(hhmm):
    """'18:00' -> '6:00 pm'"""
    try:
        h, m = str(hhmm).split(":")
        h = int(h)
        return f"{h % 12 or 12}:{m[:2]} {'am' if h < 12 else 'pm'}"
    except (ValueError, AttributeError):
        return ""


def when(ms, now=None):
    """'today, 7:30 pm' / 'tomorrow, 9:00 am' / 'Fri 12 Dec, 9:00 am' (this PC's time)."""
    d = datetime.fromtimestamp(ms / 1000)
    n = datetime.fromtimestamp((now or now_ms()) / 1000)
    t = clock(f"{d.hour}:{d.minute:02d}")
    if d.date() == n.date():
        return f"today, {t}"
    if (d.date() - n.date()).days == 1:
        return f"tomorrow, {t}"
    return f"{d:%a} {d.day} {d:%b}, {t}"


def view_for(info, status, now=None):
    """What Help → Updates shows. info: {id, name, version, admin, central_installed, local, download};
    status: central.json or None."""
    now = now or now_ms()
    pid, name, version = info["id"], info["name"], info["version"]
    v = dict(id=pid, name=name, version=version, title=f"{name} {version}", notes="", latest=None, now=False,
             schedule=False, admin_only=False, message="", tone="info", scheduled=None, dot=False, tonight="",
             download=info.get("download") or f"{SITE}/downloads.html", central_download=f"{SITE}/download/central.html")
    at = 0
    try:
        at = int(((status or {}).get("central") or {}).get("at") or 0)
    except (TypeError, ValueError):
        at = 0
    fresh = bool(status) and at and now - at < STALE_MS
    known = ((status or {}).get("programs") or {}).get(pid) if status else None
    known = known if isinstance(known, dict) else None
    if not fresh:
        latest = known.get("latest") if known and newer(known.get("latest"), version) else None
        installed = bool(info.get("central_installed"))
        v.update(state="central-closed" if installed else "no-central", central="closed" if installed else "missing",
                 latest=latest, line=f"{latest} is out" if latest else f"Version {version}",
                 notes=(known.get("notes") or "") if latest else "",
                 message="Riyeser Central installs updates. Open it to check for updates and install them." if installed
                 else "Riyeser Central installs updates for every Riyeser program. Without it, download the newest "
                      "version from riyeser.com.")
        return v
    tonight = f"Tonight, after {clock(status.get('workEnd') or '18:00') or '6:00 pm'}"
    v.update(central="running", tonight=tonight)
    if not known or not known.get("latest") or not newer(known.get("latest"), version):
        checked = bool(status.get("checkedAt"))
        v.update(state="up-to-date" if checked else "checking", line="Up to date" if checked else "Not checked yet",
                 message="" if checked else "Riyeser Central checks for updates a minute after it starts.")
        return v
    v.update(state="ready", latest=known["latest"], line=f"{known['latest']} is ready", notes=str(known.get("notes") or "")[:160],
             dot=True)
    sch = known.get("scheduled")
    if sch:
        v["scheduled"] = sch
        v["message"] = f"Scheduled: {tonight.lower()}." if sch == -1 else f"Scheduled: {when(int(sch), now)}."
    if status.get("demo"):
        v.update(message="Demo mode never installs updates.", dot=False)
        return v
    if info.get("local") is False:
        v["message"] = "Updates install on the PC this program runs on. Open Help → Updates there."
        return v
    admin = bool(info.get("admin")) or bool(status.get("canApprove"))
    if status.get("mode") == "approve" and not admin:
        v.update(admin_only=True, message="Your administrator will update this.")
        return v
    v["schedule"] = True
    v["now"] = admin or status.get("mode") == "asap" or not status.get("inWork")
    if not v["now"] and not v["scheduled"]:
        v["message"] = "It’s work hours, so an owner or admin approves updates now. Choose a time after work instead."
    return v


def ask(pid, action, at=0, version="", admin=False, by="", folder=None, timeout=15.0, poll=0.3, sleep=time.sleep,
        now=now_ms):
    """Ask Central (request-<id>.json) and wait for its answer (reply-<id>.json): {ok, state, message, ...}."""
    if action not in ACTIONS:
        raise ValueError("Unknown choice.")
    folder = folder or updates_dir()
    os.makedirs(folder, exist_ok=True)
    nonce = secrets.token_urlsafe(9)
    body = dict(v=V, id=pid, action=action, at=int(at or 0), version=str(version or "")[:20], admin=bool(admin),
                by=str(by or "")[:60], nonce=nonce, ts=now())
    f = os.path.join(folder, f"request-{pid}.json")
    tmp = f + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(body, fh)
    os.replace(tmp, f)
    reply = os.path.join(folder, f"reply-{pid}.json")
    waited = 0.0
    while waited < timeout:
        sleep(poll)
        waited += poll
        r = _read_json(reply)
        if isinstance(r, dict) and r.get("nonce") == nonce:
            r["message"] = str(r.get("message") or "")
            return r
    try:
        os.remove(f)
    except OSError:
        pass
    return dict(ok=False, state="no-answer", message="Riyeser Central didn’t answer. Open Riyeser Central and try again.")


def open_work(db, product):
    """Work that's still open in the company file and would be cut short by closing the program: (warning, later
    label) or (None, None). POS: an open bill or tab, or a till shift still open (Central waits for it too)."""
    if product != "pos":
        return None, None

    def one(sql):
        try:
            return db.execute(sql).fetchone()[0] or 0
        except Exception:   # an older company file without the table
            return 0
    bills = one("SELECT COUNT(*) FROM pos_bills WHERE status = 'open'")
    shifts = one("SELECT COUNT(*) FROM pos_shifts WHERE status = 'open'")
    kept = one("SELECT COUNT(*) FROM pos_tills WHERE kept_sale IS NOT NULL AND kept_sale != ''")
    if kept:
        return ("A sale is open on the till. Finish or park it and close the till first: updating closes Riyeser POS "
                "for about a minute.", "Update after closing the till")
    if bills:
        return (f"{'A bill is' if bills == 1 else f'{bills} bills are'} still open on the till. Finish or park "
                f"{'it' if bills == 1 else 'them'} and close the till first.", "Update after closing the till")
    if shifts:
        return ("The till is still open. Riyeser POS updates once the till is closed, so nothing is cut short.",
                "Update after closing the till")
    return None, None
