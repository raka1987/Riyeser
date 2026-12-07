"""Suggested follow-ups: rules that look at the company file and say who to chase today.

No typing and no internet: quotes with no answer, quotes about to run out, invoices due soon, overdue invoices
and customers who haven't bought for a while. Each suggestion has a key (rule, record, stage). It stops showing
when someone logs a note for that customer on or after the day it became due (Done, an email sent from here, or
any note on their page), when someone sets a call-back for that customer, or when someone skips it. A later
stage (7 days after 3, 14 after 7) has a new key, so it comes back.

The rules and their days are per company (Setup: Follow-up rules). Shown on the Today screen."""
from datetime import date, timedelta

RULES = {
    "quote_chase": dict(label="Quotes with no answer", days=(3, 7), unit="days after the quote date",
                        help="A quote still waiting for the customer's answer."),
    "quote_expiring": dict(label="Quotes about to run out", days=(3,), unit="days before its valid-until date",
                           help="A waiting quote whose valid-until date is close."),
    "due_soon": dict(label="Invoices due soon", days=(3,), unit="days before the due date",
                     help="An unpaid invoice that is nearly due: a friendly reminder."),
    "overdue": dict(label="Overdue invoices", days=(7, 14, 30), unit="days after the due date",
                    help="An unpaid invoice past its due date. The last stage asks you to ring them."),
    "lapsed": dict(label="Customers who haven't bought lately", days=(180, 365), unit="days after their last invoice",
                   help="A customer who used to buy and hasn't for a while: a win-back."),
}
ORDER = list(RULES)
MAX_DAYS = 730
LAPSED_SHOWN = 5   # win-backs are never urgent: at most this many at a time

# lower comes first on Today
_PRIORITY = {"overdue": (50, 20, 10), "quote_expiring": (30,), "quote_chase": (60, 40), "due_soon": (70,),
             "lapsed": (80, 85)}


def ensure_tables(db):
    ensure_template_table(db)
    db.execute("""CREATE TABLE IF NOT EXISTS follow_up_rules (
        rule TEXT PRIMARY KEY, active INTEGER NOT NULL DEFAULT 1,
        days TEXT)                                       -- comma-separated, NULL = the default days""")
    db.execute("""CREATE TABLE IF NOT EXISTS follow_up_skips (
        key TEXT PRIMARY KEY,                            -- rule:record:stage
        user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")


def parse_days(text):
    """'3, 7' -> (3, 7). Raises ValueError with words for a person."""
    out = []
    for part in str(text or "").replace(";", ",").split(","):
        part = part.strip()
        if not part:
            continue
        if not part.isdigit() or not 1 <= int(part) <= MAX_DAYS:
            raise ValueError(f"Days must be whole numbers from 1 to {MAX_DAYS}, like 3, 7.")
        out.append(int(part))
    out = sorted(set(out))
    if not out:
        raise ValueError("Give at least one number of days, like 3.")
    if len(out) > 4:
        raise ValueError("Use at most 4 stages for one rule.")
    return tuple(out)


def settings(db):
    """{rule: {"active": bool, "days": (..)}} with the defaults filled in."""
    have = {r["rule"]: r for r in db.execute("SELECT * FROM follow_up_rules")}
    out = {}
    for key, spec in RULES.items():
        r = have.get(key)
        days = spec["days"]
        if r is not None and r["days"]:
            try:
                days = parse_days(r["days"])
            except ValueError:
                pass
        out[key] = dict(active=bool(r["active"]) if r is not None else True, days=days)
    return out


def save_settings(db, form):
    """form: rule -> (active, days text). Validates everything before writing anything."""
    clean = {}
    for key in RULES:
        active, days = form.get(key, (False, ""))
        clean[key] = (1 if active else 0, ",".join(map(str, parse_days(days))))
    for key, (active, days) in clean.items():
        db.execute("INSERT INTO follow_up_rules (rule, active, days) VALUES (?,?,?)"
                   " ON CONFLICT(rule) DO UPDATE SET active=excluded.active, days=excluded.days", (key, active, days))


def _iso(d):
    return d.isoformat()


def _stage(age, days):
    """The last stage reached (index, days) for something `age` days old, or None."""
    reached = [(i, n) for i, n in enumerate(days) if age >= n]
    return reached[-1] if reached else None


def suggestions(db, day=None):
    """Who to follow up today, most urgent first. day: ISO date (default today)."""
    today = date.fromisoformat(day) if day else date.today()
    cfg = settings(db)
    found = []

    def add(rule, stage_i, stage_n, rec, trigger, **kw):
        found.append(dict(rule=rule, key=f"{rule}:{rec}:{stage_n}", stage=stage_n,
                          last_stage=stage_i == len(cfg[rule]["days"]) - 1,
                          priority=_PRIORITY[rule][min(stage_i, len(_PRIORITY[rule]) - 1)],
                          trigger=_iso(trigger), **kw))

    docs = db.execute(
        "SELECT d.*, c.name cname, c.email cemail, c.phone cphone FROM documents d JOIN contacts c ON c.id=d.contact_id"
        " WHERE d.side='sale' AND c.active=1 AND ((d.status='quote' AND d.quote_status IS NULL AND d.converted_to IS NULL)"
        " OR (d.status='open' AND d.kind='invoice' AND d.total > d.amount_paid AND d.due_date IS NOT NULL))").fetchall()
    for d in docs:
        base = dict(contact_id=d["contact_id"], cname=d["cname"], cemail=d["cemail"], cphone=d["cphone"],
                    doc_id=d["id"], number=d["number"], doc_date=d["date"])
        if d["status"] == "quote":
            if d["valid_until"] and d["valid_until"] < _iso(today):
                continue   # expired: nothing to chase (the quotes list shows it as Expired)
            if cfg["quote_expiring"]["active"] and d["valid_until"]:
                left = (date.fromisoformat(d["valid_until"]) - today).days
                lead = cfg["quote_expiring"]["days"][-1]
                if 0 <= left <= lead:
                    add("quote_expiring", 0, lead, d["id"], date.fromisoformat(d["valid_until"]) - timedelta(lead),
                        amount=d["total"], days_left=left, valid_until=d["valid_until"], **base)
                    continue
            if cfg["quote_chase"]["active"]:
                age = (today - date.fromisoformat(d["date"])).days
                st = _stage(age, cfg["quote_chase"]["days"])
                if st:
                    add("quote_chase", st[0], st[1], d["id"], date.fromisoformat(d["date"]) + timedelta(st[1]),
                        amount=d["total"], age=age, valid_until=d["valid_until"], **base)
        else:
            due = date.fromisoformat(d["due_date"])
            owing = d["total"] - d["amount_paid"]
            late = (today - due).days
            if late > 0 and cfg["overdue"]["active"]:
                st = _stage(late, cfg["overdue"]["days"])
                if st:
                    add("overdue", st[0], st[1], d["id"], due + timedelta(st[1]), amount=owing, late=late,
                        due_date=d["due_date"], **base)
            elif late <= 0 and cfg["due_soon"]["active"]:
                lead = cfg["due_soon"]["days"][-1]
                if -late <= lead:
                    add("due_soon", 0, lead, d["id"], due - timedelta(lead), amount=owing, days_left=-late,
                        due_date=d["due_date"], **base)

    if cfg["lapsed"]["active"]:
        first = cfg["lapsed"]["days"][0]
        rows = db.execute(
            "SELECT c.id, c.name, c.email, c.phone, MAX(d.date) last, COUNT(*) n, SUM(d.total) spent"
            " FROM contacts c JOIN documents d ON d.contact_id=c.id"
            " WHERE c.kind='customer' AND c.active=1 AND d.side='sale' AND d.kind='invoice'"
            " AND d.status IN ('open','paid') GROUP BY c.id HAVING MAX(d.date) <= ? AND SUM(d.total) > 0"
            " ORDER BY spent DESC", (_iso(today - timedelta(first)),)).fetchall()
        lapsed = []
        for r in rows:
            if db.execute("SELECT 1 FROM documents WHERE contact_id=? AND side='sale' AND status IN ('quote','order')"
                          " AND date > ? LIMIT 1", (r["id"], r["last"])).fetchone():
                continue   # there's a newer quote or order: they're not lapsed, they're in the pipeline
            age = (today - date.fromisoformat(r["last"])).days
            st = _stage(age, cfg["lapsed"]["days"])
            if st:
                lapsed.append((r, age, st))
        for r, age, st in lapsed:
            add("lapsed", st[0], st[1], r["id"], date.fromisoformat(r["last"]) + timedelta(st[1]),
                contact_id=r["id"], cname=r["name"], cemail=r["email"], cphone=r["phone"], doc_id=None, number=None,
                amount=r["spent"], invoices=r["n"], last=r["last"], age=age)

    if not found:
        return []
    skipped = {r["key"] for r in db.execute("SELECT key FROM follow_up_skips")}
    contacts = {s["contact_id"] for s in found}
    marks = ",".join("?" * len(contacts))
    last_note = {r["contact_id"]: r["d"] for r in db.execute(
        f"SELECT contact_id, MAX(date) d FROM contact_notes WHERE contact_id IN ({marks}) GROUP BY contact_id",
        tuple(contacts))}
    try:   # an email from them (riyeser/inbox.py) counts as being in touch too
        for r in db.execute(f"SELECT contact_id, MAX(substr(sent_at,1,10)) d FROM inbox_emails WHERE contact_id IN"
                            f" ({marks}) GROUP BY contact_id", tuple(contacts)):
            last_note[r["contact_id"]] = max(last_note.get(r["contact_id"]) or "", r["d"] or "")
    except Exception:
        pass
    call_back = {r["contact_id"] for r in db.execute(
        f"SELECT DISTINCT contact_id FROM contact_notes WHERE contact_id IN ({marks})"
        " AND follow_up_on IS NOT NULL AND done_at IS NULL", tuple(contacts))}
    out = []
    lapsed_n = 0
    for s in sorted(found, key=lambda s: (s["priority"], -(s["amount"] or 0), s["key"])):
        if s["key"] in skipped or s["contact_id"] in call_back:
            continue
        if last_note.get(s["contact_id"]) and last_note[s["contact_id"]] >= s["trigger"]:
            continue
        if s["rule"] == "lapsed":
            lapsed_n += 1
            if lapsed_n > LAPSED_SHOWN:
                continue
        out.append(s)
    return out


def find(db, key, day=None):
    for s in suggestions(db, day):
        if s["key"] == key:
            return s
    return None


def title(s):
    """Short words for the note that records it (and for the audit log)."""
    return {"quote_chase": f"quote {s['number']}", "quote_expiring": f"quote {s['number']} (about to run out)",
            "due_soon": f"invoice {s['number']} (due soon)", "overdue": f"overdue invoice {s['number']}",
            "lapsed": "win-back (hasn't bought lately)"}[s["rule"]]


def detail(s, money, show_date):
    """The line under the customer's name on Today. money, show_date: the company's formats."""
    r = s["rule"]
    if r == "quote_chase":
        return f"Quote {s['number']} for {money(s['amount'])}, sent {s['age']} days ago. No answer yet."
    if r == "quote_expiring":
        when = "today" if s["days_left"] == 0 else f"on {show_date(s['valid_until'])}"
        return f"Quote {s['number']} for {money(s['amount'])} runs out {when}."
    if r == "due_soon":
        when = "today" if s["days_left"] == 0 else f"on {show_date(s['due_date'])}"
        return f"Invoice {s['number']} for {money(s['amount'])} is due {when}."
    if r == "overdue":
        tail = " Ring them." if s["last_stage"] else ""
        return f"Invoice {s['number']}: {money(s['amount'])} still owing, {s['late']} days overdue.{tail}"
    months = max(1, s["age"] // 30)
    return (f"Last bought {months} month{'s' if months != 1 else ''} ago ({show_date(s['last'])}). "
            f"Spent {money(s['amount'])} over {s['invoices']} invoice{'s' if s['invoices'] != 1 else ''}.")


# ---------------------------------------------------------------- email wording: each company can change it
PLACEHOLDERS = [("{customer}", "the customer's name"), ("{number}", "the quote or invoice number"),
                ("{amount}", "the amount (quote total, or what's still owing)"), ("{date}", "the quote or invoice date"),
                ("{due_date}", "the invoice's due date"), ("{valid_until}", "the quote's valid-until date"),
                ("{days_late}", "how many days overdue"), ("{company}", "your business name")]
TEMPLATES = {
    "quote_chase": ("Quotes with no answer", "Following up on quote {number}",
                    "Hello {customer},\n\nI'm checking in on quote {number} for {amount}, which we sent on {date}. Do you "
                    "have any questions, or would you like to go ahead? A copy is attached.\n\nThank you,\n{company}"),
    "quote_expiring": ("Quotes about to run out", "Quote {number} is valid until {valid_until}",
                       "Hello {customer},\n\nQuote {number} for {amount} is valid until {valid_until}. If you'd like to go "
                       "ahead, just reply to this email and we'll book you in. A copy is attached.\n\nThank you,\n{company}"),
    "due_soon": ("Invoices due soon", "Invoice {number} is due on {due_date}",
                 "Hello {customer},\n\nA friendly reminder that invoice {number} for {amount} is due on {due_date}. A copy "
                 "is attached. If you've already paid, thank you.\n\nThank you,\n{company}"),
    "overdue_first": ("Overdue invoices: first reminder", "Reminder: invoice {number}",
                      "Hello {customer},\n\nOur records show invoice {number} for {amount} was due on {due_date} and is "
                      "still unpaid. If you've already paid, thank you, and please ignore this. Otherwise, a copy is "
                      "attached.\n\nThank you,\n{company}"),
    "overdue_firm": ("Overdue invoices: second reminder", "Invoice {number} is overdue",
                     "Hello {customer},\n\nInvoice {number} was due on {due_date} and {amount} is still owing. Please "
                     "arrange payment this week, or let us know if there's a problem. A copy is attached.\n\nThank you,"
                     "\n{company}"),
    "overdue_last": ("Overdue invoices: last reminder", "Overdue: invoice {number}",
                     "Hello {customer},\n\nInvoice {number} is now {days_late} days overdue, with {amount} still owing. "
                     "Please pay it now, or call us today so we can agree a date. A copy is attached.\n\nThank you,"
                     "\n{company}"),
    "lapsed": ("Customers who haven't bought lately", "It's been a while",
               "Hello {customer},\n\nIt's been a while since we last worked together, so I wanted to check in. If there's "
               "anything we can help with, just reply to this email and we'll be in touch.\n\nThank you,\n{company}"),
}


def ensure_template_table(db):
    db.execute("CREATE TABLE IF NOT EXISTS email_templates (key TEXT PRIMARY KEY, subject TEXT NOT NULL,"
               " body TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))")


def template_key(s):
    if s["rule"] != "overdue":
        return s["rule"]
    return "overdue_last" if s["last_stage"] else "overdue_firm" if s["stage"] >= 14 else "overdue_first"


def template(db, key):
    """(subject, body, changed) for one email: the company's own wording, else Riyeser's."""
    _, subject, body = TEMPLATES[key]
    try:
        r = db.execute("SELECT subject, body FROM email_templates WHERE key=?", (key,)).fetchone()
    except Exception:
        r = None
    return (r["subject"], r["body"], True) if r else (subject, body, False)


def fill(text, values):
    """Put the values in place of {customer}, {number}…; anything else in braces is left as typed."""
    for k, v in values.items():
        text = text.replace("{" + k + "}", str(v))
    return text


def draft(s, company_name, money, show_date, db=None):
    """(subject, message) for the email, which the person checks and changes before it goes."""
    values = dict(customer=s["cname"], number=s.get("number") or "", amount=money(s["amount"]),
                  date=show_date(s.get("doc_date")), due_date=show_date(s.get("due_date")),
                  valid_until=show_date(s.get("valid_until")), days_late=s.get("late") or "", company=company_name)
    key = template_key(s)
    subject, body, _ = template(db, key) if db is not None else TEMPLATES[key][1:] + (False,)
    return fill(subject, values), fill(body, values)
