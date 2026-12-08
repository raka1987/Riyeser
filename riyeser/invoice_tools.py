"""Invoices, the way Zoho Invoice does them (owner, 8 Dec 2026: "go through Zoho ... compare what's missing and add").

Recurring invoices: a profile copies an invoice every week / fortnight / month / quarter / half-year / year, from a
start date to an end date (or forever), and can email each one. Automatic payment reminders: the "Invoices due soon"
and "Overdue invoices" follow-up rules (Setup: Follow-up rules) can send their email on their own, once per stage,
unless reminders are stopped on that invoice. Expected payment date, Mark as sent, Write off, payment terms.

Nothing here needs the internet: run_due() is called from the program itself (at most every few minutes, when
someone is using it) and makes whatever has fallen due since it last ran, so a PC that was off catches up."""
import calendar
import time
from datetime import date, timedelta

EVERY = [("week", "Every week"), ("2weeks", "Every 2 weeks"), ("month", "Every month"), ("2months", "Every 2 months"),
         ("3months", "Every 3 months"), ("6months", "Every 6 months"), ("year", "Every year")]
EVERY_WORDS = dict(EVERY)
TERMS = [("receipt", "Due on receipt", 0), ("net7", "Net 7", 7), ("net15", "Net 15", 15), ("net30", "Net 30", 30),
         ("net45", "Net 45", 45), ("net60", "Net 60", 60), ("eom", "Due end of the month", None),
         ("eonm", "Due end of next month", None), ("custom", "Custom", None)]
REMIND_RULES = ("due_soon", "overdue")
CATCH_UP = 36          # at most this many invoices made for one profile in one go (a PC off for a long time)
EVERY_SECONDS = 600    # run_due from a page at most this often


def ensure_tables(db):
    db.execute("""CREATE TABLE IF NOT EXISTS recurring_profiles (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, contact_id INTEGER NOT NULL REFERENCES contacts(id),
        source_id INTEGER NOT NULL REFERENCES documents(id),   -- the invoice whose lines each new one copies
        every TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT, next_date TEXT,
        terms_days INTEGER,                                    -- NULL = the customer's terms
        auto_email INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
        created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    db.execute("""CREATE TABLE IF NOT EXISTS recurring_runs (
        profile_id INTEGER NOT NULL REFERENCES recurring_profiles(id) ON DELETE CASCADE, run_date TEXT NOT NULL,
        document_id INTEGER REFERENCES documents(id), note TEXT,
        PRIMARY KEY (profile_id, run_date))""")
    db.execute("""CREATE TABLE IF NOT EXISTS invoice_extras (
        document_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
        sent_at TEXT, expected_pay_date TEXT, expected_note TEXT, reminders_off INTEGER NOT NULL DEFAULT 0,
        written_off_by INTEGER REFERENCES documents(id))""")
    db.execute("""CREATE TABLE IF NOT EXISTS reminder_log (
        key TEXT PRIMARY KEY, document_id INTEGER, sent_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    db.execute("""CREATE TABLE IF NOT EXISTS invoice_settings (key TEXT PRIMARY KEY, value TEXT)""")


# ------------------------------------------------------------------ dates
def _add_months(d, n):
    m = d.month - 1 + n
    y, m = d.year + m // 12, m % 12 + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def step(d, every, anchor_day=None):
    """The next date after d. anchor_day keeps the 31st on the last day of shorter months, and back to the 31st."""
    if isinstance(d, str):
        d = date.fromisoformat(d)
    if every == "week":
        return d + timedelta(7)
    if every == "2weeks":
        return d + timedelta(14)
    months = {"month": 1, "2months": 2, "3months": 3, "6months": 6, "year": 12}.get(every)
    if not months:
        raise ValueError("Choose how often.")
    out = _add_months(d, months)
    if anchor_day:
        out = out.replace(day=min(anchor_day, calendar.monthrange(out.year, out.month)[1]))
    return out


def due_from_terms(day, key, custom_days=None):
    """The due date for an invoice dated `day` (ISO) on these terms."""
    d = date.fromisoformat(day)
    if key == "eom":
        return d.replace(day=calendar.monthrange(d.year, d.month)[1]).isoformat()
    if key == "eonm":
        n = _add_months(d.replace(day=1), 1)
        return n.replace(day=calendar.monthrange(n.year, n.month)[1]).isoformat()
    days = dict((k, n) for k, _w, n in TERMS).get(key)
    if days is None:
        days = int(custom_days or 0)
    return (d + timedelta(days)).isoformat()


# ------------------------------------------------------------------ settings
def setting(db, key, default=None):
    ensure_tables(db)
    r = db.execute("SELECT value FROM invoice_settings WHERE key=?", (key,)).fetchone()
    return r["value"] if r else default


def set_setting(db, key, value):
    ensure_tables(db)
    db.execute("INSERT INTO invoice_settings (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
               (key, value))


def auto_remind(db):
    """{'due_soon': bool, 'overdue': bool}: which reminders go by email on their own."""
    on = set((setting(db, "auto_remind", "") or "").split(","))
    return {k: k in on for k in REMIND_RULES}


def set_auto_remind(db, rules):
    set_setting(db, "auto_remind", ",".join(k for k in REMIND_RULES if k in rules))


PAYMENT_MODES = ["Bank transfer", "Cash", "Card", "Cheque", "M-PAiSA", "Other"]


def payment_modes(db):
    """How customers pay (Setup: Payment modes), in the business's order."""
    raw = setting(db, "payment_modes")
    out = [m.strip() for m in (raw or "").split("\n") if m.strip()] if raw is not None else []
    return out or list(PAYMENT_MODES)


def set_payment_modes(db, text):
    modes = []
    for m in str(text or "").replace("\r", "").split("\n"):
        m = m.strip()[:40]
        if m and m.lower() not in [x.lower() for x in modes]:
            modes.append(m)
    if not modes:
        raise ValueError("Keep at least one way of paying, like Cash.")
    if len(modes) > 20:
        raise ValueError("Use at most 20 payment modes.")
    set_setting(db, "payment_modes", "\n".join(modes))
    return modes


# ------------------------------------------------------------------ per-invoice extras
def extras(db, doc_id):
    ensure_tables(db)
    r = db.execute("SELECT * FROM invoice_extras WHERE document_id=?", (doc_id,)).fetchone()
    return dict(r) if r else dict(document_id=doc_id, sent_at=None, expected_pay_date=None, expected_note=None,
                                  reminders_off=0, written_off_by=None)


def set_extra(db, doc_id, **kw):
    ensure_tables(db)
    db.execute("INSERT OR IGNORE INTO invoice_extras (document_id) VALUES (?)", (doc_id,))
    for k, v in kw.items():
        if k not in ("sent_at", "expected_pay_date", "expected_note", "reminders_off", "written_off_by"):
            raise ValueError(k)
        db.execute(f"UPDATE invoice_extras SET {k}=? WHERE document_id=?", (v, doc_id))


def mark_sent(db, doc_id, when=None):
    """First time only: when it was sent is kept."""
    ensure_tables(db)
    db.execute("INSERT OR IGNORE INTO invoice_extras (document_id) VALUES (?)", (doc_id,))
    db.execute("UPDATE invoice_extras SET sent_at=COALESCE(sent_at, ?) WHERE document_id=?",
               (when or time.strftime("%Y-%m-%d %H:%M"), doc_id))


# ------------------------------------------------------------------ recurring
def profiles(db):
    ensure_tables(db)
    return db.execute(
        "SELECT p.*, c.name cname, d.number source_number, d.total amount,"
        " (SELECT COUNT(*) FROM recurring_runs r WHERE r.profile_id=p.id AND r.document_id IS NOT NULL) made"
        " FROM recurring_profiles p JOIN contacts c ON c.id=p.contact_id JOIN documents d ON d.id=p.source_id"
        " ORDER BY p.active DESC, p.next_date, p.name").fetchall()


def profile(db, pid):
    ensure_tables(db)
    return db.execute("SELECT p.*, c.name cname, c.email cemail, d.number source_number, d.total amount"
                      " FROM recurring_profiles p JOIN contacts c ON c.id=p.contact_id JOIN documents d ON d.id=p.source_id"
                      " WHERE p.id=?", (pid,)).fetchone()


def profile_of_source(db, doc_id):
    ensure_tables(db)
    return db.execute("SELECT * FROM recurring_profiles WHERE source_id=? ORDER BY id DESC LIMIT 1", (doc_id,)).fetchone()


def made_by_profile(db, doc_id):
    ensure_tables(db)
    return db.execute("SELECT p.id, p.name FROM recurring_runs r JOIN recurring_profiles p ON p.id=r.profile_id"
                      " WHERE r.document_id=?", (doc_id,)).fetchone()


def runs(db, pid):
    ensure_tables(db)
    return db.execute("SELECT r.*, d.number, d.total, d.status, d.amount_paid FROM recurring_runs r"
                      " LEFT JOIN documents d ON d.id=r.document_id WHERE r.profile_id=? ORDER BY r.run_date DESC",
                      (pid,)).fetchall()


def save_profile(db, form, pid=None, user_id=None):
    """form: name, source_id, every, start_date, end_date, terms_days, auto_email. Returns the id."""
    ensure_tables(db)
    src = db.execute("SELECT * FROM documents WHERE id=?", (int(form.get("source_id") or 0),)).fetchone()
    if not src or src["side"] != "sale" or src["kind"] != "invoice" or src["status"] not in ("open", "paid"):
        raise ValueError("A recurring invoice copies a saved invoice: open the invoice and press Make recurring.")
    every = form.get("every")
    if every not in EVERY_WORDS:
        raise ValueError("Choose how often.")
    start = (form.get("start_date") or "").strip()
    try:
        date.fromisoformat(start)
    except ValueError:
        raise ValueError("Give the date of the first invoice.")
    end = (form.get("end_date") or "").strip() or None
    if end:
        try:
            date.fromisoformat(end)
        except ValueError:
            raise ValueError("The end date isn't a date.")
        if end < start:
            raise ValueError("The end date is before the first invoice.")
    name = (form.get("name") or "").strip()[:80] or f"{src['number']} {EVERY_WORDS[every].lower()}"
    terms = (form.get("terms_days") or "").strip()
    if terms and (not terms.isdigit() or int(terms) > 365):
        raise ValueError("Payment terms are a number of days from 0 to 365, or empty for the customer's terms.")
    terms = int(terms) if terms else None
    auto = 1 if form.get("auto_email") else 0
    if pid:
        old = profile(db, pid)
        nxt = old["next_date"]
        if start != old["start_date"] and not db.execute("SELECT 1 FROM recurring_runs WHERE profile_id=?", (pid,)).fetchone():
            nxt = start   # nothing made yet: a new first date moves the next one
        db.execute("UPDATE recurring_profiles SET name=?, every=?, start_date=?, end_date=?, next_date=?, terms_days=?,"
                   " auto_email=? WHERE id=?", (name, every, start, end, nxt, terms, auto, pid))
        return pid
    cur = db.execute("INSERT INTO recurring_profiles (name, contact_id, source_id, every, start_date, end_date, next_date,"
                     " terms_days, auto_email, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)",
                     (name, src["contact_id"], src["id"], every, start, end, start, terms, auto, user_id))
    return cur.lastrowid


def set_active(db, pid, on):
    ensure_tables(db)
    p = profile(db, pid)
    nxt = p["next_date"]
    if on and nxt and nxt < date.today().isoformat():
        # resumed after a pause: carry on from today, don't make the invoices of the paused months
        d = date.fromisoformat(nxt)
        anchor = date.fromisoformat(p["start_date"]).day
        while d.isoformat() < date.today().isoformat():
            d = step(d, p["every"], anchor)
        nxt = d.isoformat()
    db.execute("UPDATE recurring_profiles SET active=?, next_date=? WHERE id=?", (1 if on else 0, nxt, pid))


def delete_profile(db, pid):
    ensure_tables(db)
    db.execute("DELETE FROM recurring_runs WHERE profile_id=?", (pid,))
    db.execute("DELETE FROM recurring_profiles WHERE id=?", (pid,))


def _copy_lines(db, doc_id):
    return [dict(item_id=l["item_id"], description=l["description"], qty=l["qty"], unit_price=l["unit_price"],
                 discount_pct=l["discount_pct"], account_id=l["account_id"], tax_code_id=l["tax_code_id"],
                 job_id=l["job_id"])
            for l in db.execute("SELECT * FROM document_lines WHERE document_id=? ORDER BY id", (doc_id,))]


def _terms(db, p):
    if p["terms_days"] is not None:
        return p["terms_days"]
    c = db.execute("SELECT terms_days FROM contacts WHERE id=?", (p["contact_id"],)).fetchone()
    if c and c["terms_days"] is not None:
        return c["terms_days"]
    co = db.execute("SELECT default_terms_days FROM company WHERE id=1").fetchone()
    return co["default_terms_days"] if co and co["default_terms_days"] is not None else 14


def make_one(db, p, run_date):
    """Make the invoice of profile p for run_date. Returns the new document id."""
    from .ledger import save_document
    src = db.execute("SELECT * FROM documents WHERE id=?", (p["source_id"],)).fetchone()
    header = dict(contact_id=p["contact_id"], date=run_date,
                  due_date=(date.fromisoformat(run_date) + timedelta(_terms(db, p))).isoformat(),
                  reference=src["reference"], notes=src["notes"], tax_inclusive=bool(src["tax_inclusive"]),
                  kind="invoice")
    did = save_document(db, "sale", header, _copy_lines(db, src["id"]), "open")
    db.execute("INSERT INTO recurring_runs (profile_id, run_date, document_id) VALUES (?,?,?)", (p["id"], run_date, did))
    keep_issued_pdf(db, did)
    return did


def run_recurring(db, today=None, emailer=None):
    """Make every recurring invoice that has fallen due. Returns [(profile name, document id or None, note)].
    emailer(db, doc_id): sends one (when the profile says to); its errors are noted, the invoice is kept."""
    ensure_tables(db)
    today = today or date.today().isoformat()
    made = []
    for p in db.execute("SELECT * FROM recurring_profiles WHERE active=1 AND next_date IS NOT NULL AND next_date<=?",
                        (today,)).fetchall():
        anchor = date.fromisoformat(p["start_date"]).day
        nxt, n = p["next_date"], 0
        while nxt and nxt <= today and n < CATCH_UP:
            if p["end_date"] and nxt > p["end_date"]:
                nxt = None
                break
            n += 1
            if db.execute("SELECT 1 FROM recurring_runs WHERE profile_id=? AND run_date=?", (p["id"], nxt)).fetchone():
                nxt = step(nxt, p["every"], anchor).isoformat()
                continue
            from .ledger import PostingError
            try:
                db.execute("SAVEPOINT rec")
                did = make_one(db, p, nxt)
                db.execute("RELEASE rec")
            except (PostingError, ValueError) as e:
                db.execute("ROLLBACK TO rec")
                db.execute("RELEASE rec")
                db.execute("INSERT OR IGNORE INTO recurring_runs (profile_id, run_date, note) VALUES (?,?,?)",
                           (p["id"], nxt, f"Not made: {e}"[:200]))
                made.append((p["name"], None, str(e)))
                nxt = step(nxt, p["every"], anchor).isoformat()
                continue
            note = ""
            if p["auto_email"] and emailer:
                try:
                    emailer(db, did)   # Sent is set when the mail server takes it (riyeser/mailer.py)
                    note = "emailed"
                except Exception as e:   # noqa: BLE001 - the invoice is kept; the reason goes on the run
                    note = f"not emailed: {e}"[:200]
                    db.execute("UPDATE recurring_runs SET note=? WHERE profile_id=? AND run_date=?", (note, p["id"], nxt))
            made.append((p["name"], did, note))
            nxt = step(nxt, p["every"], anchor).isoformat()
        if nxt and p["end_date"] and nxt > p["end_date"]:
            nxt = None
        db.execute("UPDATE recurring_profiles SET next_date=?, active=? WHERE id=?",
                   (nxt, 1 if nxt else 0, p["id"]))
    return made


# ------------------------------------------------------------------ automatic reminders
def reminders_due(db, today=None):
    """The follow-up suggestions that would be emailed on their own now: [(suggestion, key)]."""
    from . import follow_rules as FR
    ensure_tables(db)
    FR.ensure_tables(db)
    auto = auto_remind(db)
    if not any(auto.values()):
        return []
    out = []
    for s in FR.suggestions(db, today):
        if s["rule"] not in REMIND_RULES or not auto[s["rule"]] or not s.get("doc_id") or not s.get("cemail"):
            continue
        if extras(db, s["doc_id"])["reminders_off"]:
            continue
        key = "auto:" + s["key"]
        if db.execute("SELECT 1 FROM reminder_log WHERE key=?", (key,)).fetchone():
            continue
        out.append((s, key))
    return out


def send_reminders(db, company, money, show_date, today=None):
    """Queue the automatic reminder emails (with the invoice PDF). Returns how many were queued."""
    from . import follow_rules as FR, mailer
    from . import pdf as pdfmod
    if not mailer.settings(db):
        return 0
    n = 0
    for s, key in reminders_due(db, today):
        subject, message = FR.draft(s, company["name"], money, show_date, db)
        try:
            name, _ = pdfmod.document_filename(db, s["doc_id"])
            attachment = (name, pdfmod.document_pdf(db, s["doc_id"]))
        except Exception:   # noqa: BLE001 - the reminder still goes, without the PDF
            attachment = None
        mailer.queue(db, s["cemail"], subject, message, attachment, "reminder", s["doc_id"])
        db.execute("INSERT INTO reminder_log (key, document_id) VALUES (?,?)", (key, s["doc_id"]))
        db.execute("INSERT INTO contact_notes (contact_id, date, note, user_id) VALUES (?,?,?,NULL)",
                   (s["contact_id"], today or date.today().isoformat(),
                    f"Automatic reminder emailed about {FR.title(s)}: {subject}"))
        n += 1
    return n


# ------------------------------------------------------------------ write off
def bad_debts_account(db):
    """The Bad Debts expense account, made the first time it's needed."""
    r = db.execute("SELECT id FROM accounts WHERE type='expense' AND lower(name) LIKE 'bad debt%' ORDER BY active DESC, id"
                   " LIMIT 1").fetchone()
    if r:
        return r["id"]
    code = "6-2300"
    n = 2300
    while db.execute("SELECT 1 FROM accounts WHERE code=?", (code,)).fetchone():
        n += 10
        code = f"6-{n}"
    cur = db.execute("INSERT INTO accounts (code, name, type, description) VALUES (?,?,?,?)",
                     (code, "Bad Debts", "expense", "Invoices written off as never to be paid"))
    return cur.lastrowid


def write_off(db, doc_id, day, reason=""):
    """Write off what's still owed on an invoice: a credit note to Bad Debts, used on the invoice. Returns its id.
    The tax on the unpaid part comes back off (the credit note carries the invoice's tax code)."""
    from .ledger import save_document, apply_credit, write_txn, PostingError
    write_txn(db)
    doc = db.execute("SELECT * FROM documents WHERE id=?", (doc_id,)).fetchone()
    if not doc or doc["side"] != "sale" or doc["kind"] != "invoice" or doc["status"] != "open":
        raise PostingError("Only an unpaid invoice can be written off.")
    owing = doc["total"] - doc["amount_paid"]
    if owing <= 0:
        raise PostingError("Nothing is owed on this invoice.")
    t = db.execute("SELECT tax_code_id, SUM(net_amount+tax_amount) amt FROM document_lines WHERE document_id=?"
                   " GROUP BY tax_code_id ORDER BY amt DESC LIMIT 1", (doc_id,)).fetchone()
    line = dict(item_id=None, description=f"Written off: {doc['number']}" + (f" ({reason})" if reason else ""),
                qty=1.0, unit_price=owing, discount_pct=None, account_id=bad_debts_account(db),
                tax_code_id=t["tax_code_id"] if t else None, job_id=None)
    header = dict(contact_id=doc["contact_id"], date=day, due_date=day, reference=doc["number"],
                  notes=f"Write-off of {doc['number']}." + (f" {reason}" if reason else ""), tax_inclusive=True,
                  kind="credit")
    cid = save_document(db, "sale", header, [line], "open")
    apply_credit(db, cid, doc_id, owing, day)
    set_extra(db, doc_id, written_off_by=cid, reminders_off=1)
    return cid


# ------------------------------------------------------------------ run from the program
_last_run = {}


def run_due(db, company, money, show_date, emailer=None, path="", force=False):
    """Recurring invoices and automatic reminders, at most every EVERY_SECONDS per company file."""
    now = time.monotonic()
    if not force and now - _last_run.get(path, -1e9) < EVERY_SECONDS:
        return None
    _last_run[path] = now
    made = run_recurring(db, emailer=emailer)
    sent = send_reminders(db, company, money, show_date)
    return made, sent


# ------------------------------------------------------------------ the issued PDF (handoff P0-06)
def _pdf_table(db):
    db.execute("""CREATE TABLE IF NOT EXISTS issued_pdfs (
        document_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
        name TEXT NOT NULL, pdf BLOB NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")


def keep_issued_pdf(db, doc_id):
    """Keep the PDF exactly as the invoice was issued, so a later change to the customer, the template or the
    business details can't change it. The first one is kept; a later call does nothing."""
    from . import pdf as pdfmod
    _pdf_table(db)
    if db.execute("SELECT 1 FROM issued_pdfs WHERE document_id=?", (doc_id,)).fetchone():
        return False
    try:
        name, _ = pdfmod.document_filename(db, doc_id)
        data = pdfmod.document_pdf(db, doc_id)
    except Exception:   # noqa: BLE001 - the invoice is saved whatever happens to its PDF
        return False
    db.execute("INSERT INTO issued_pdfs (document_id, name, pdf) VALUES (?,?,?)", (doc_id, name, data))
    return True


def issued_pdf(db, doc_id):
    _pdf_table(db)
    return db.execute("SELECT name, pdf, created_at FROM issued_pdfs WHERE document_id=?", (doc_id,)).fetchone()
