"""Setup → Templates: business details, how quotes and invoices look, the jobs a business does, and its emails.

PDF templates (like Zoho Invoice's): for each kind of document (invoices, quotes, credit notes) a business has one or
more templates, one of them the default; a customer can have their own (contacts.<kind>_template_id). A template
starts from a style in the gallery (standard, spreadsheet, modern, compact) and then everything can be changed:
  General      name, style, paper (A4, Letter, A5), text size, accent colour
  Header       which business details show: logo, name, tax number, address, contact details
  Details      the title ("Tax Invoice", "Estimate"...) and the labels: Date, Due, Valid until, Reference, Bill to
  Table        which columns show (item code, discount, tax on each line) and their headings; header row colours
  Totals       the labels: Subtotal, Total, Balance due; whether a part-paid invoice shows what's been paid
  Other        notes, terms & conditions, how to pay (bank details), a box for the customer to sign, the footer
               note, page numbers
Settings are kept as JSON (pdf_templates.settings) and checked by clean(), so a damaged or older row prints with
Riyeser's layout rather than failing. The PDF (riyeser/pdf.py), Print and emails use for_document().

Job templates are Riyeser Bookings' services (bk2_services, the same list the calendar uses), with what a job of that
kind usually needs: its notes or checklist, and its standard lines (labour, call-out fee, parts). Booking a job fills in
the notes; the final invoice for a job with no quote starts with these lines.

Email templates: the wording of the email that sends a quote, an invoice, a credit note, a statement and a job
confirmation, with {customer}, {number}... filled in. The follow-up reminders keep theirs (follow_rules.TEMPLATES) in
the same email_templates table, so all of a business's wording is in one place."""
import json

KINDS = {"invoice": "Invoices", "quote": "Quotes", "credit": "Credit notes"}
# the gallery: each style is a starting point; everything can be changed after (like Zoho's Standard, Spreadsheet...)
STYLES = {
    "standard": ("Standard", "Clean lines, the title in your accent colour. Riyeser's layout until now."),
    "spreadsheet": ("Spreadsheet", "Every cell boxed, like a spreadsheet: easy to read long lists of parts."),
    "modern": ("Modern", "A coloured header row on the lines table and a bold total band."),
    "compact": ("Compact", "Smaller text and tighter rows: long quotes fit on fewer pages."),
}
PAPERS = {"A4": "A4", "Letter": "US Letter", "A5": "A5"}
DISCOUNT = {"auto": "Only when a line has a discount", "always": "Always", "never": "Never"}
FONT_SIZES = (8, 8.5, 9, 9.5, 10, 10.5, 11, 12)
DEFAULT_LAYOUT = dict(
    style="standard", paper="A4", font_size=9.5, accent="",
    # header: the business (Setup → Templates → Business details)
    show_logo=True, show_name=True, show_tax=True, show_address=True, show_contact=True,
    # document details
    title="", label_date="Date", label_due="Due", label_valid="Valid until", label_ref="Reference",
    label_bill_to="Bill to",
    # the lines table
    show_sku=False, discount="auto", line_tax=True, col_sku="Code", col_description="Description", col_qty="Qty",
    col_price="Unit price", col_disc="Disc", col_tax="", col_amount="Amount", header_bg="", header_fg="",
    # totals
    label_subtotal="", label_total="Total", label_balance="Balance due", show_paid=True,
    # other details
    show_notes=True, terms="", how_to_pay=True, accept_box=False, show_footer_note=True, page_numbers=True,
)
TEXT_KEYS = ("title", "label_date", "label_due", "label_valid", "label_ref", "label_bill_to", "col_sku",
             "col_description", "col_qty", "col_price", "col_disc", "col_tax", "col_amount", "label_subtotal",
             "label_total", "label_balance")
BOOL_KEYS = ("show_logo", "show_name", "show_tax", "show_address", "show_contact", "show_sku", "line_tax",
             "show_paid", "show_notes", "how_to_pay", "accept_box", "show_footer_note", "page_numbers")
# what each style starts with
STYLE_START = {"standard": {}, "spreadsheet": dict(font_size=9), "modern": {},
               "compact": dict(font_size=8.5, show_contact=False)}


def ensure(db):
    db.execute("CREATE TABLE IF NOT EXISTS doc_templates (key TEXT PRIMARY KEY, value TEXT NOT NULL,"
               " updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))")
    db.execute("""CREATE TABLE IF NOT EXISTS pdf_templates (
        id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('invoice','quote','credit')),
        name TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}', is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    cols = {r["name"] for r in db.execute("PRAGMA table_info(contacts)")}
    for k in KINDS:   # a customer can have their own template for each kind of document (blank = the default)
        if f"{k}_template_id" not in cols:
            db.execute(f"ALTER TABLE contacts ADD COLUMN {k}_template_id INTEGER")


def clean(v):
    """A template's settings, checked: anything unknown or out of range is Riyeser's."""
    out = dict(DEFAULT_LAYOUT)
    if isinstance(v, dict):
        out.update({k: v[k] for k in v if k in DEFAULT_LAYOUT})
    if out["style"] == "classic":
        out["style"] = "standard"   # the first version's name
    if out["style"] not in STYLES:
        out["style"] = "standard"
    if out["paper"] not in PAPERS:
        out["paper"] = "A4"
    if out["discount"] not in DISCOUNT:
        out["discount"] = "auto"
    try:
        out["font_size"] = min(FONT_SIZES, key=lambda f: abs(f - float(out["font_size"])))
    except (TypeError, ValueError):
        out["font_size"] = 9.5
    for k in ("accent", "header_bg", "header_fg"):
        out[k] = colour(out[k])
    for k in TEXT_KEYS:
        out[k] = " ".join(str(out[k] or "").split())[:40]
    for k in BOOL_KEYS:
        out[k] = bool(out[k])
    out["terms"] = str(out["terms"] or "").strip()[:3000]
    return out


def colour(v):
    v = str(v or "").strip()
    if len(v) == 7 and v.startswith("#") and all(c in "0123456789abcdefABCDEF" for c in v[1:]):
        return v.lower()
    return ""


def rgb(hexv):
    return tuple(int(hexv[i:i + 2], 16) for i in (1, 3, 5))


def _first_run(db):
    """Each kind of document starts with one template, Standard, as its default (from the first version's single
    layout, when a business had already chosen one)."""
    if db.execute("SELECT 1 FROM pdf_templates LIMIT 1").fetchone():
        return
    old = {}
    r = db.execute("SELECT value FROM doc_templates WHERE key='layout'").fetchone()
    if r:
        try:
            old = json.loads(r["value"])
        except ValueError:
            old = {}
    for kind in KINDS:
        v = dict(old)
        v["title"] = old.get(f"{kind}_title", "")
        db.execute("INSERT INTO pdf_templates (kind, name, settings, is_default) VALUES (?,?,?,1)",
                   (kind, "Standard", json.dumps(clean(v))))


def templates(db, kind=None):
    ensure(db)
    _first_run(db)
    rows = db.execute("SELECT * FROM pdf_templates" + (" WHERE kind=?" if kind else "") +
                      " ORDER BY kind, is_default DESC, lower(name), id", (kind,) if kind else ()).fetchall()
    return [dict(r, s=clean(json.loads(r["settings"] or "{}"))) for r in rows]


def get(db, tid):
    ensure(db)
    r = db.execute("SELECT * FROM pdf_templates WHERE id=?", (tid,)).fetchone()
    return dict(r, s=clean(json.loads(r["settings"] or "{}"))) if r else None


def kind_of(doc):
    kind = doc["kind"] if "kind" in doc.keys() else "invoice"
    if kind in ("credit", "payment_credit"):
        return "credit"
    return "quote" if doc["status"] == "quote" else "invoice"


def for_document(db, doc):
    """The template a document prints with: the customer's own for that kind, else the kind's default."""
    try:
        ensure(db)
        _first_run(db)
        k = kind_of(doc)
        tid = None
        if doc["side"] == "sale" and doc["contact_id"]:
            c = db.execute(f"SELECT {k}_template_id t FROM contacts WHERE id=?", (doc["contact_id"],)).fetchone()
            tid = c["t"] if c else None
        r = None
        if tid:
            r = db.execute("SELECT settings FROM pdf_templates WHERE id=? AND kind=?", (tid, k)).fetchone()
        if not r:
            r = db.execute("SELECT settings FROM pdf_templates WHERE kind=? ORDER BY is_default DESC, id LIMIT 1",
                           (k,)).fetchone()
        return clean(json.loads(r["settings"])) if r else clean({})
    except Exception:  # noqa: BLE001  (a read-only or damaged row: Riyeser's layout, never a broken document)
        return clean({})


def layout(db):
    """The default invoice template (kept for callers that don't have a document)."""
    for t in templates(db, "invoice"):
        if t["is_default"]:
            return t["s"]
    return clean({})


def new_template(db, kind, style, name=None):
    ensure(db)
    _first_run(db)
    if kind not in KINDS or style not in STYLES:
        raise ValueError("Choose a kind of document and a style.")
    n = db.execute("SELECT COUNT(*) FROM pdf_templates WHERE kind=? AND name LIKE ?", (kind, STYLES[style][0] + "%")
                   ).fetchone()[0]
    name = name or (STYLES[style][0] + (f" {n + 1}" if n else ""))
    v = clean(dict(STYLE_START[style], style=style))
    return db.execute("INSERT INTO pdf_templates (kind, name, settings) VALUES (?,?,?)",
                      (kind, name[:60], json.dumps(v))).lastrowid


def save_template(db, tid, form):
    t = get(db, tid)
    if not t:
        raise ValueError("That template isn't there any more.")
    v = {k: form.get(k) for k in DEFAULT_LAYOUT if k not in BOOL_KEYS}
    v.update({k: bool(form.get(k)) for k in BOOL_KEYS})
    v = clean(v)
    name = " ".join((form.get("name") or "").split())[:60] or t["name"]
    db.execute("UPDATE pdf_templates SET name=?, settings=?, updated_at=datetime('now','localtime') WHERE id=?",
               (name, json.dumps(v), tid))
    return v


def set_default(db, tid):
    t = get(db, tid)
    if t:
        db.execute("UPDATE pdf_templates SET is_default=(id=?) WHERE kind=?", (tid, t["kind"]))


def clone(db, tid, kind=None):
    t = get(db, tid)
    if not t:
        raise ValueError("That template isn't there any more.")
    kind = kind if kind in KINDS else t["kind"]
    return db.execute("INSERT INTO pdf_templates (kind, name, settings) VALUES (?,?,?)",
                      (kind, (f"{t['name']} (copy)" if kind == t["kind"] else t["name"])[:60],
                       json.dumps(t["s"]))).lastrowid


def delete(db, tid):
    t = get(db, tid)
    if not t:
        return
    if t["is_default"]:
        raise ValueError("That's the default. Make another template the default first.")
    used = db.execute(f"SELECT COUNT(*) FROM contacts WHERE {t['kind']}_template_id=?", (tid,)).fetchone()[0]
    if used:
        raise ValueError(f"{used} customer{'s use' if used != 1 else ' uses'} this template. Choose another one on "
                         f"{'their' if used != 1 else 'the'} customer page first.")
    db.execute("DELETE FROM pdf_templates WHERE id=?", (tid,))


def title_for(lay, doc, default):
    """The template's own title for this document, else the default (Tax Invoice, Quote, Adjustment Note...)."""
    if doc["side"] != "sale" or doc["status"] == "void":
        return default
    kind = doc["kind"] if "kind" in doc.keys() else "invoice"
    if kind not in ("invoice", "credit") or (kind == "invoice" and doc["status"] not in ("open", "paid", "quote")):
        return default
    return lay.get("title") or default


def columns(lay, lines, taxn):
    """The lines table: [(key, heading, width mm, align)], widths filling the page less margins (178 mm on A4;
    A5 and Letter scale). Description takes whatever the other columns leave."""
    has_disc = any((l["discount_pct"] or 0) for l in lines)
    L = lambda k, d: lay.get(k) or d   # noqa: E731
    cols = []
    if lay.get("show_sku"):
        cols.append(("sku", L("col_sku", "Code"), 22, "L"))
    cols.append(("description", L("col_description", "Description"), 0, "L"))
    cols += [("qty", L("col_qty", "Qty"), 14, "R"), ("price", L("col_price", "Unit price"), 26, "R")]
    if lay.get("discount") == "always" or (lay.get("discount") == "auto" and has_disc):
        cols.append(("disc", L("col_disc", "Disc"), 14, "R"))
    if lay.get("line_tax", True):
        cols.append(("tax", L("col_tax", taxn), 22, "R"))
    cols.append(("amount", L("col_amount", "Amount"), 28, "R"))
    used = sum(w for _, _, w, _ in cols)
    return [(k, h, (178 - used) if k == "description" else w, a) for k, h, w, a in cols]


# ------------------------------------------------------------------ job templates (Riyeser Bookings' services)
def ensure_jobs(db):
    from . import bk_local as K
    K.ensure_schema(db)
    cols = {r["name"] for r in db.execute("PRAGMA table_info(bk2_services)")}
    if "job_notes" not in cols:
        db.execute("ALTER TABLE bk2_services ADD COLUMN job_notes TEXT")   # notes or checklist for this kind of job
    db.execute("""CREATE TABLE IF NOT EXISTS job_template_lines (
        id INTEGER PRIMARY KEY, service_id TEXT NOT NULL REFERENCES bk2_services(id) ON DELETE CASCADE,
        item_id INTEGER REFERENCES items(id), description TEXT, qty REAL NOT NULL DEFAULT 1,
        unit_price INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0)""")


def job_templates(db):
    ensure_jobs(db)
    out = []
    for s in db.execute("SELECT * FROM bk2_services ORDER BY active DESC, lower(name)").fetchall():
        lines = db.execute("SELECT l.*, i.sku, i.name iname FROM job_template_lines l LEFT JOIN items i ON i.id=l.item_id"
                           " WHERE l.service_id=? ORDER BY l.position, l.id", (s["id"],)).fetchall()
        out.append(dict(s, lines=lines))
    return out


def job_lines(db, sid):
    """A job template's standard lines, for the final invoice (prices tax inclusive, like the job's price)."""
    ensure_jobs(db)
    return [dict(item_id=l["item_id"], description=l["description"], qty=l["qty"], unit_price=l["unit_price"])
            for l in db.execute("SELECT * FROM job_template_lines WHERE service_id=? ORDER BY position, id", (sid,))]


def job_notes(db, sid):
    ensure_jobs(db)
    r = db.execute("SELECT job_notes FROM bk2_services WHERE id=?", (sid,)).fetchone()
    return (r["job_notes"] or "") if r else ""


# ------------------------------------------------------------------ email templates
EMAILS = {   # Riyeser's wording (the same as before templates): the business can change each one
    "send_quote": ("Sending a quote", "{title} {number} from {company}",
                   "Hello {customer},\n\nPlease find attached {title} {number}{valid_until_text}.\n\n"
                   "Thank you,\n{company}"),
    "send_invoice": ("Sending an invoice", "{title} {number} from {company}",
                     "Hello {customer},\n\nPlease find attached {title} {number}{due_text}.\n\nThank you,\n{company}"),
    "send_credit": ("Sending a credit note", "{title} {number} from {company}",
                    "Hello {customer},\n\nPlease find attached {title} {number}.\n\nThank you,\n{company}"),
    "send_statement": ("Sending a statement", "Statement from {company}, {start} to {end}",
                       "Hello {customer},\n\nYour statement from {company} for {start} to {end} is attached.\n\n"
                       "Thank you,\n{company}"),
    "job_confirmation": ("Job confirmation", "Your booking with {company}: {job_date}",
                         "Hello {customer},\n\nThis confirms {job} on {job_date} at {job_time}{site_text}.\n"
                         "{technician_text}\nBooking reference: {booking}.\n\nIf you need to change the time, just reply "
                         "to this email.\n\nThank you,\n{company}"),
}
PLACEHOLDERS = {
    "send_quote": ["customer", "title", "number", "amount", "valid_until", "valid_until_text", "company"],
    "send_invoice": ["customer", "title", "number", "amount", "due_date", "due_text", "company"],
    "send_credit": ["customer", "title", "number", "amount", "company"],
    "send_statement": ["customer", "start", "end", "company"],
    "job_confirmation": ["customer", "job", "job_date", "job_time", "site", "site_text", "technician",
                         "technician_text", "booking", "company"],
}
# the *_text words are a phrase, left out when there's nothing to say (no due date, no site...)
PHRASES = {"valid_until_text": ", valid until 23 Dec 2026", "due_text": " for $165.00, due 23 Dec 2026",
           "site_text": " at Denarau Island", "technician_text": "Henry Tui will be doing the job."}


def email(db, key):
    """(subject, body, changed): the business's wording, else Riyeser's."""
    from .follow_rules import ensure_template_table
    _, subject, body = EMAILS[key]
    try:
        ensure_template_table(db)
        r = db.execute("SELECT subject, body FROM email_templates WHERE key=?", (key,)).fetchone()
    except Exception:  # noqa: BLE001
        r = None
    return (r["subject"], r["body"], True) if r else (subject, body, False)


def save_email(db, key, subject, body):
    from .follow_rules import ensure_template_table
    ensure_template_table(db)
    db.execute("INSERT INTO email_templates (key, subject, body) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET"
               " subject=excluded.subject, body=excluded.body, updated_at=datetime('now','localtime')",
               (key, subject, body))


def fill(text, values):
    """{customer}, {number}... in place; the *_text helpers read naturally when a value is missing."""
    v = dict(values)
    v.setdefault("valid_until_text", f", valid until {v['valid_until']}" if v.get("valid_until") else "")
    v.setdefault("site_text", f" at {v['site']}" if v.get("site") else "")
    v.setdefault("technician_text", f"{v['technician']} will be doing the job." if v.get("technician") else "")
    v.setdefault("due_text", f" for {v['amount']}, due {v['due_date']}" if v.get("due_date") and v.get("amount") else "")
    if v.get("title"):
        v.setdefault("title_lower", str(v["title"]).lower())
    for k, val in v.items():
        text = text.replace("{" + k + "}", "" if val is None else str(val))
    return text.replace("\n\n\n", "\n\n")
