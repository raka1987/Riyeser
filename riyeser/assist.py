"""AI writing help: a better follow-up email, and a short summary of a customer before you call them.

Off until someone with Setup access switches it on for the company. It needs the internet and this PC's signed
Riyeser licence (Riyeser Central keeps it in licence.json); the request goes to Riyeser's "assist" service
(supabase/functions/assist), which asks Claude and keeps only a count of requests, never what was sent. The API key is
never on this PC. Everything works without it: the follow-up emails keep their own wording.

What is sent (said on the settings page too): the customer's name, the details of the quote or invoice the email is
about, and recent history with them (notes, quotes, invoices, payments, bookings, deals), cut short."""
import json
import urllib.error
import urllib.request

from . import licence

PATH = "/functions/v1/assist"
TIMEOUT = 25
TONES = [("friendly", "Friendlier"), ("firm", "Firmer"), ("short", "Shorter")]


class AssistError(Exception):
    pass


def ensure_tables(db):
    if "ai_on" not in {r["name"] for r in db.execute("PRAGMA table_info(company)")}:
        db.execute("ALTER TABLE company ADD COLUMN ai_on INTEGER NOT NULL DEFAULT 0")   # off until Setup switches it on
    db.execute("""CREATE TABLE IF NOT EXISTS ai_summaries (
        contact_id INTEGER PRIMARY KEY REFERENCES contacts(id), text TEXT NOT NULL, user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")


def signed_envelope():
    """The PC's signed licence (what proves it's a Riyeser customer), or None."""
    try:
        with open(licence.licence_file(), encoding="utf-8") as f:
            lic = json.load(f)
    except (OSError, ValueError):
        return None
    online = lic.get("online") if isinstance(lic, dict) else None
    s = online.get("signed") if isinstance(online, dict) else None
    return s if isinstance(s, dict) and s.get("sig") else None


def status(db):
    on = bool(db.execute("SELECT ai_on FROM company WHERE id=1").fetchone()["ai_on"])
    ready = signed_envelope() is not None
    why = None if ready else ("This PC isn't linked to your Riyeser account yet: sign in with your Riyeser account in this program. "
                              "It's needed so Riyeser knows the request is from a customer.")
    return dict(on=on, ready=ready, usable=on and ready, why=why)


def _post(body):
    """POST to Riyeser online; returns the JSON answer. Raises AssistError with words for a person."""
    from .password_reset import ONLINE
    req = urllib.request.Request(ONLINE["url"] + PATH, data=json.dumps(body).encode(), method="POST",
                                 headers={"apikey": ONLINE["key"], "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT) as r:
            return json.loads(r.read().decode("utf-8", "replace") or "null")
    except urllib.error.HTTPError as e:
        try:
            msg = (json.loads(e.read().decode("utf-8", "replace") or "null") or {}).get("error")
        except (ValueError, AttributeError):
            msg = None
        raise AssistError(msg or "AI writing help didn't answer. Try again, or send it as it is.")
    except (OSError, ValueError):
        raise AssistError("AI writing help needs the internet. Check the connection, or send it as it is.")


transport = _post   # tests swap this


def ask(db, task, data):
    st = status(db)
    if not st["on"]:
        raise AssistError("AI writing help is off. Someone with Setup access can switch it on in Follow-up rules.")
    if not st["ready"]:
        raise AssistError(st["why"])
    out = transport({"licence": signed_envelope(), "task": task, "input": data})
    text = (out or {}).get("text") if isinstance(out, dict) else None
    if not text or not isinstance(text, str):
        raise AssistError("AI writing help didn't answer. Try again, or send it as it is.")
    return text.strip()


def split_draft(text):
    """'Subject: …\\n\\nbody' -> (subject or None, body)."""
    head, sep, rest = text.partition("\n\n")
    if sep and head.lower().startswith("subject:"):
        return head[8:].strip() or None, rest.strip()
    return None, text.strip()


def _clip(s, n):
    s = " ".join(str(s or "").split())
    return s if len(s) <= n else s[: n - 1] + "…"


def history(db, contact_id, limit=12):
    """Recent history with a customer as short lines, newest first: notes, quotes, invoices, payments."""
    rows = []
    for n in db.execute("SELECT date, note FROM contact_notes WHERE contact_id=? ORDER BY date DESC, id DESC LIMIT ?",
                        (contact_id, limit)):
        rows.append((n["date"], f"Note: {_clip(n['note'], 300)}"))
    for d in db.execute("SELECT date, number, status, kind, total, amount_paid, quote_status, converted_to FROM documents"
                        " WHERE contact_id=? AND side='sale' AND status<>'void' ORDER BY date DESC, id DESC LIMIT ?",
                        (contact_id, limit)):
        if d["status"] == "quote":
            st = "accepted" if d["quote_status"] == "accepted" or d["converted_to"] else d["quote_status"] or "waiting"
            what = f"Quote {d['number']}, {d['total'] / 100:.2f}, {st}"
        else:
            owing = d["total"] - d["amount_paid"]
            what = (f"{'Credit note' if d['kind'] == 'credit' else 'Invoice'} {d['number']}, {d['total'] / 100:.2f}, "
                    + ("paid" if owing <= 0 else f"{owing / 100:.2f} still owing"))
        rows.append((d["date"], what))
    for p in db.execute("SELECT date, amount FROM payments WHERE contact_id=? AND voided=0 AND direction='in'"
                        " ORDER BY date DESC LIMIT ?", (contact_id, limit)):
        rows.append((p["date"], f"Payment received, {p['amount'] / 100:.2f}"))
    try:
        for d in db.execute("SELECT title, stage, created_at FROM deals WHERE contact_id=? ORDER BY created_at DESC"
                            " LIMIT 5", (contact_id,)):
            rows.append((d["created_at"][:10], f"Deal \"{_clip(d['title'], 80)}\": {d['stage']}"))
    except Exception:
        pass
    rows.sort(key=lambda r: r[0], reverse=True)
    return "\n".join(f"{d}: {w}" for d, w in rows[: limit * 2])


def draft(db, s, subject, message, tone, why):
    """A better version of a follow-up email: (subject, message)."""
    text = ask(db, "draft", {"customer": s["cname"], "why": why, "subject": subject, "message": message,
                             "tone": tone if tone in dict(TONES) else "friendly",
                             "history": history(db, s["contact_id"], 6)})
    new_subject, body = split_draft(text)
    return (new_subject or subject)[:200], body


def summary(db, c, figures):
    text = ask(db, "summary", {"customer": c["name"], "figures": figures, "history": history(db, c["id"], 20)})
    db.execute("INSERT INTO ai_summaries (contact_id, text, user_id) VALUES (?,?,NULL) ON CONFLICT(contact_id) DO UPDATE"
               " SET text=excluded.text, created_at=datetime('now','localtime')", (c["id"], text[:3000]))
    return text
