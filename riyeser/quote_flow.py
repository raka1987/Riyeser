"""Quotes in Riyeser Invoices, the owner's way (8 Dec 2026): "go from making a quote for a customer, detailing the
required information, or have a site visit to quote first, or quote based on a call-out fee then add products. Once
the customer is happy with the quote we convert it to an invoice, so it never shows in quotes again."

A quote carries what the job is (a title the customer sees), the site, the scope of work and the deposit asked to
start (the business's standard, Setup: Quote settings, or changed on the quote). The customer's PO number is asked
when they say yes, not before. Approved quotes stay under Quotes until they are invoiced (a job booked or a deposit
taken first keeps them there); invoiced ones leave the list.

Also the numbers and charts at the top of the Quotes and Invoices screens."""
from datetime import date, timedelta

from . import invoice_tools as IT

DEPOSITS = (0, 10, 20, 25, 30, 40, 50, 100)
TABS = [("drafts", "Drafts"), ("waiting", "Waiting"), ("approved", "Approved"), ("visits", "Site visits"), ("expired", "Expired"),
        ("declined", "Declined")]
INV_TABS = [("drafts", "Drafts"), ("unpaid", "Unpaid"), ("overdue", "Overdue"), ("paid", "Paid"), ("all", "All")]

_OPEN = "d.side='sale' AND d.status='quote' AND d.converted_to IS NULL"


def ensure_tables(db):
    IT.ensure_tables(db)
    db.execute("""CREATE TABLE IF NOT EXISTS quote_details (
        document_id INTEGER PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
        title TEXT, site TEXT, scope TEXT, deposit_pct REAL, from_quote INTEGER)""")


# ------------------------------------------------------------------ settings
def settings(db):
    ensure_tables(db)
    def num(key, default):
        v = IT.setting(db, key)
        try:
            return float(v) if v not in (None, "") else default
        except ValueError:
            return default
    return dict(deposit_pct=num("quote_deposit_pct", 0), valid_days=int(num("quote_valid_days", 30)),
                callout_item=int(num("callout_item", 0)) or None, callout_price=int(num("callout_price", 0)),
                callout_text=IT.setting(db, "callout_text") or "Call-out fee",
                terms=IT.setting(db, "quote_terms") or "")


def save_settings(db, f):
    from .db import to_cents
    dep = (f.get("deposit_pct") or "0").strip().rstrip("%")
    try:
        dep = float(dep)
    except ValueError:
        raise ValueError("The deposit is a percentage, like 25.")
    if not 0 <= dep <= 100:
        raise ValueError("The deposit is a percentage from 0 to 100.")
    days = (f.get("valid_days") or "30").strip()
    if not days.isdigit() or not 1 <= int(days) <= 365:
        raise ValueError("Quotes are valid for 1 to 365 days.")
    try:
        price = to_cents(f.get("callout_price") or "0")
    except ValueError:
        raise ValueError("The call-out fee is an amount, like 120.")
    IT.set_setting(db, "quote_deposit_pct", f"{dep:g}")
    IT.set_setting(db, "quote_valid_days", days)
    IT.set_setting(db, "callout_item", str(int(f.get("callout_item") or 0) or ""))
    IT.set_setting(db, "callout_price", str(max(price, 0)))
    IT.set_setting(db, "callout_text", (f.get("callout_text") or "").strip()[:120] or "Call-out fee")
    IT.set_setting(db, "quote_terms", (f.get("quote_terms") or "").strip()[:2000])


# ------------------------------------------------------------------ one quote
def details(db, doc_id):
    ensure_tables(db)
    r = db.execute("SELECT * FROM quote_details WHERE document_id=?", (doc_id,)).fetchone()
    return dict(r) if r else None


def save_details(db, doc_id, f, default_deposit=None):
    """From the quote form: job title, site, scope, deposit asked (a percentage; '' = none)."""
    ensure_tables(db)
    dep = (f.get("deposit_pct") or "").strip().rstrip("%")
    try:
        dep = float(dep) if dep else 0.0
    except ValueError:
        raise ValueError("The deposit is a percentage, like 25.")
    if not 0 <= dep <= 100:
        raise ValueError("The deposit is a percentage from 0 to 100.")
    vals = ((f.get("job_title") or "").strip()[:150] or None, (f.get("site") or "").strip()[:300] or None,
            (f.get("scope") or "").strip()[:4000] or None, dep or None)
    db.execute("INSERT INTO quote_details (document_id, title, site, scope, deposit_pct) VALUES (?,?,?,?,?)"
               " ON CONFLICT(document_id) DO UPDATE SET title=excluded.title, site=excluded.site, scope=excluded.scope,"
               " deposit_pct=excluded.deposit_pct", (doc_id, *vals))


def copy_details(db, quote_id, new_id):
    """The invoice made from a quote keeps what the job was (its title and site print on it)."""
    d = details(db, quote_id)
    if d:
        db.execute("INSERT OR REPLACE INTO quote_details (document_id, title, site, scope, deposit_pct, from_quote)"
                   " VALUES (?,?,?,?,?,?)", (new_id, d["title"], d["site"], d["scope"], d["deposit_pct"], quote_id))


def deposit_amount(doc, det):
    pct = (det or {}).get("deposit_pct") or 0
    return int(round(doc["total"] * pct / 100)) if pct else 0


def callout_line(db, default_account, default_tax):
    """The first line of a call-out quote: the call-out item (Setup: Quote settings), else the fee typed there."""
    s = settings(db)
    it = db.execute("SELECT * FROM items WHERE id=? AND active=1", (s["callout_item"],)).fetchone() \
        if s["callout_item"] else None
    if it is not None:
        return dict(item_id=it["id"], description=it["name"], qty=1, unit_price=it["sell_price"], discount_pct=0,
                    account_id=it["income_account_id"] or default_account,
                    tax_code_id=it["sale_tax_code_id"] or default_tax, job_id=None)
    return dict(item_id=None, description=s["callout_text"], qty=1, unit_price=s["callout_price"], discount_pct=0,
                account_id=default_account, tax_code_id=default_tax, job_id=None)


def booking_of(db, doc_id):
    """The Bookings job on this quote (booked after it was approved, or the site visit it came from)."""
    try:
        r = db.execute("SELECT b.id, b.ref, b.starts, b.status, s.name sname FROM bk2_conversions c"
                       " JOIN bk2_bookings b ON b.id=c.booking_id JOIN bk2_services s ON s.id=b.service_id"
                       " WHERE c.document_id=? AND c.state IN ('draft','billed') ORDER BY b.starts DESC LIMIT 1",
                       (doc_id,)).fetchone()
    except Exception:   # noqa: BLE001 - no Bookings tables in this company file yet
        return None
    return r


def stage(doc, ix):
    """Where a quote is: 'draft' (not sent), 'sent', 'approved', 'declined', 'expired' or 'invoiced'."""
    if doc["converted_to"]:
        return "invoiced"
    if doc["quote_status"] == "accepted":
        return "approved"
    if doc["quote_status"] == "declined":
        return "declined"
    if doc["valid_until"] and doc["valid_until"] < date.today().isoformat():
        return "expired"
    return "sent" if ix.get("sent_at") else "draft"


def history(db, doc):
    """What happened to a quote, newest first: [(when, words)]."""
    out = [((doc["created_at"] or doc["date"])[:16], "Quote made")]
    ix = IT.extras(db, doc["id"])
    if ix["sent_at"]:
        out.append((ix["sent_at"][:16], "Sent to the customer"))
    for r in db.execute("SELECT date, note FROM contact_notes WHERE contact_id=? AND note LIKE ? ORDER BY id",
                        (doc["contact_id"], f"%{doc['number']}%")):
        out.append((r["date"], r["note"]))
    if doc["quote_status"] == "accepted":
        out.append(((doc["quote_status_at"] or "")[:16], "Customer approved" +
                    (f" ({doc['accepted_name']})" if doc["accepted_name"] else "")))
    elif doc["quote_status"] == "declined":
        out.append(((doc["quote_status_at"] or "")[:16], "Customer said no" +
                    (f": {doc['quote_status_note']}" if doc["quote_status_note"] else "")))
    if doc["converted_to"]:
        inv = db.execute("SELECT number, created_at FROM documents WHERE id=?", (doc["converted_to"],)).fetchone()
        if inv:
            out.append(((inv["created_at"] or "")[:16], f"Invoiced: {inv['number']}"))
    return sorted(out, key=lambda x: x[0] or "", reverse=True)


# ------------------------------------------------------------------ the Quotes screen
def _months(today, n=6):
    out = []
    y, m = today.year, today.month
    for back in range(n - 1, -1, -1):
        mm, yy = m - back, y
        while mm <= 0:
            mm += 12
            yy -= 1
        start = date(yy, mm, 1)
        end = (date(yy + (mm == 12), mm % 12 + 1, 1) - timedelta(1))
        out.append((start, end))
    return out


def _pct(values):
    top = max(values + [1])
    return [round(v * 100 / top, 1) for v in values]


def visits(db):
    """Site visits to quote that don't have a quote yet."""
    try:
        from .views.book_job import QUOTE_VISIT
        rows = db.execute(
            "SELECT b.id, b.ref, b.starts, b.status, b.site_address, c.name cname, c.id cid FROM bk2_bookings b"
            " JOIN bk2_services s ON s.id=b.service_id LEFT JOIN contacts c ON c.id=b.contact_id"
            " WHERE lower(s.name)=? AND b.status NOT IN ('cancelled','no_show')"
            " AND NOT EXISTS (SELECT 1 FROM bk2_conversions x WHERE x.booking_id=b.id AND x.state IN ('draft','billed')"
            " AND x.document_id IS NOT NULL) ORDER BY b.starts", (QUOTE_VISIT.lower(),)).fetchall()
    except Exception:   # noqa: BLE001 - no Bookings tables yet
        return []
    return rows


def quotes_page(db, tab, q, today=None):
    ensure_tables(db)
    today = today or date.today()
    t = today.isoformat()
    week = (today + timedelta(7)).isoformat()
    sent_join = "LEFT JOIN invoice_extras x ON x.document_id=d.id"
    waiting_sql = f"{_OPEN} AND d.quote_status IS NULL AND (d.valid_until IS NULL OR d.valid_until >= ?)"
    w = db.execute(f"SELECT COUNT(*) n, COALESCE(SUM(d.total),0) s,"
                   f" COUNT(CASE WHEN x.sent_at IS NOT NULL AND d.date <= ? THEN 1 END) old,"
                   f" COUNT(CASE WHEN x.sent_at IS NULL THEN 1 END) unsent,"
                   f" COALESCE(SUM(CASE WHEN x.sent_at IS NULL THEN d.total END),0) unsent_s"
                   f" FROM documents d {sent_join} WHERE {waiting_sql}",
                   ((today - timedelta(7)).isoformat(), t)).fetchone()
    a = db.execute(f"SELECT COUNT(*) n, COALESCE(SUM(d.total),0) s FROM documents d WHERE {_OPEN}"
                   " AND d.quote_status='accepted'").fetchone()
    soon = db.execute(f"SELECT COUNT(*) n, COALESCE(SUM(d.total),0) s FROM documents d WHERE {waiting_sql}"
                      " AND d.valid_until <= ?", (t, week)).fetchone()
    exp = db.execute(f"SELECT COUNT(*) n, COALESCE(SUM(d.total),0) s FROM documents d WHERE {_OPEN}"
                     " AND d.quote_status IS NULL AND d.valid_until < ?", (t,)).fetchone()
    dec = db.execute(f"SELECT COUNT(*) n FROM documents d WHERE {_OPEN} AND d.quote_status='declined'").fetchone()
    since = (today - timedelta(90)).isoformat()
    r90 = db.execute("SELECT COUNT(*) n, COUNT(CASE WHEN quote_status='accepted' OR converted_to IS NOT NULL THEN 1 END) won"
                     " FROM documents WHERE side='sale' AND status='quote' AND date >= ?", (since,)).fetchone()
    vis = visits(db)

    pipeline = [dict(key="visits", label="Site visit booked", n=len(vis), s=None),
                dict(key="waiting", label="Not sent yet", n=w["unsent"], s=w["unsent_s"]),
                dict(key="waiting", label="Sent, waiting", n=w["n"] - w["unsent"], s=w["s"] - w["unsent_s"]),
                dict(key="approved", label="Approved", n=a["n"], s=a["s"]),
                dict(key="expired", label="Expired", n=exp["n"], s=exp["s"])]
    widths = _pct([p["s"] or 0 for p in pipeline])
    for p, wd in zip(pipeline, widths):
        p["pct"] = wd if p["s"] else (min(12, 3 * p["n"]) if p["n"] else 0)

    months = []
    for s, e in _months(today):
        quoted = db.execute("SELECT COALESCE(SUM(total),0) FROM documents WHERE side='sale' AND status='quote'"
                            " AND date BETWEEN ? AND ?", (s.isoformat(), e.isoformat())).fetchone()[0]
        won = db.execute("SELECT COALESCE(SUM(total),0) FROM documents WHERE side='sale' AND status='quote'"
                         " AND (quote_status='accepted' OR converted_to IS NOT NULL)"
                         " AND substr(COALESCE(quote_status_at, date),1,10) BETWEEN ? AND ?",
                         (s.isoformat(), e.isoformat())).fetchone()[0]
        months.append(dict(label=f"{s:%b}", tip=f"{s:%B %Y}", quoted=quoted, won=won))
    pq = _pct([m["quoted"] for m in months] + [m["won"] for m in months])
    for i, m in enumerate(months):
        m["qh"], m["wh"] = pq[i], pq[i + len(months)]

    qdrafts = drafts(db, ("quote",))
    counts = dict(waiting=w["n"], approved=a["n"], visits=len(vis), expired=exp["n"], declined=dec["n"],
                  drafts=len(qdrafts))
    rows = []
    if tab not in ("visits", "drafts"):
        where = {"waiting": (waiting_sql, [t]),
                 "approved": (f"{_OPEN} AND d.quote_status='accepted'", []),
                 "expired": (f"{_OPEN} AND d.quote_status IS NULL AND d.valid_until < ?", [t]),
                 "declined": (f"{_OPEN} AND d.quote_status='declined'", [])}[tab]
        sql = (f"SELECT d.*, c.name cname, c.email cemail, x.sent_at, qd.title, qd.site FROM documents d"
               f" JOIN contacts c ON c.id=d.contact_id {sent_join} LEFT JOIN quote_details qd ON qd.document_id=d.id"
               f" WHERE {where[0]}")
        p = list(where[1])
        if q:
            sql += " AND (d.number LIKE ? OR c.name LIKE ? OR qd.title LIKE ? OR qd.site LIKE ?)"
            p += [f"%{q}%"] * 4
        sql += " ORDER BY " + ("d.valid_until, d.date" if tab == "waiting" else "COALESCE(d.quote_status_at, d.date) DESC")
        for r in db.execute(sql + " LIMIT 300", p):
            r = dict(r)
            r["age"] = (today - date.fromisoformat(r["date"][:10])).days
            r["left"] = (date.fromisoformat(r["valid_until"][:10]) - today).days if r["valid_until"] else None
            r["job"] = booking_of(db, r["id"]) if tab == "approved" else None
            rows.append(r)
    return dict(stats=dict(waiting=w, approved=a, soon=soon, expired=exp, rate=(round(r90["won"] * 100 / r90["n"])
                                                                               if r90["n"] else None), r90=r90),
                pipeline=pipeline, months=months, counts=counts, rows=rows, visits=vis if tab == "visits" else [],
                drafts=qdrafts,
                tab=tab, q=q, tabs=TABS)


# ------------------------------------------------------------------ the Invoices screen
def invoices_page(db, tab, q, money, today=None):
    from . import sales_glance as SG
    IT.ensure_tables(db)
    ensure_tables(db)
    today = today or date.today()
    t = today.isoformat()
    g = SG.glance(db, t, "30d", money)
    month0 = today.replace(day=1).isoformat()
    paid_m = db.execute("SELECT COALESCE(SUM(amount),0) s, COUNT(*) n FROM payments WHERE direction='in' AND voided=0"
                        " AND date >= ?", (month0,)).fetchone()
    owing = db.execute("SELECT COUNT(*) n FROM documents WHERE side='sale' AND status='open' AND kind='invoice'"
                       " AND total > amount_paid").fetchone()["n"]
    od = db.execute("SELECT COUNT(*) n, MIN(due_date) oldest FROM documents WHERE side='sale' AND status='open'"
                    " AND kind='invoice' AND total > amount_paid AND due_date < ?", (t,)).fetchone()
    days = [r["d"] for r in db.execute(
        "SELECT julianday(MAX(p.date)) - julianday(d.date) d FROM documents d JOIN payment_allocations a"
        " ON a.document_id=d.id JOIN payments p ON p.id=a.payment_id AND p.voided=0"
        " WHERE d.side='sale' AND d.kind='invoice' AND d.status='paid' AND d.date >= ? GROUP BY d.id",
        ((today - timedelta(180)).isoformat(),)) if r["d"] is not None]
    avg = round(sum(days) / len(days)) if days else None

    months = []
    for s, e in _months(today):
        inv = SG._sales(db, s.isoformat(), e.isoformat())["s"]
        got = SG._money_in(db, s.isoformat(), e.isoformat())["s"]
        months.append(dict(label=f"{s:%b}", tip=f"{s:%B %Y}", invoiced=inv, paid=got))
    pc = _pct([max(m["invoiced"], 0) for m in months] + [m["paid"] for m in months])
    for i, m in enumerate(months):
        m["ih"], m["ph"] = pc[i], pc[i + len(months)]

    idrafts = drafts(db, ("invoice", "credit"))
    where = {"drafts": "0",
             "unpaid": "d.status='open' AND d.kind='invoice' AND d.total > d.amount_paid",
             "overdue": "d.status='open' AND d.kind='invoice' AND d.total > d.amount_paid AND d.due_date < :t",
             "paid": "d.status='paid' AND d.kind='invoice'",
             "all": "d.status IN ('open','paid','void')"}[tab]
    sql = (f"SELECT d.*, c.name cname, c.email cemail, qd.title, q.number quote_number, x.sent_at, x.reminders_off"
           f" FROM documents d JOIN contacts c ON c.id=d.contact_id LEFT JOIN quote_details qd ON qd.document_id=d.id"
           f" LEFT JOIN documents q ON q.converted_to=d.id LEFT JOIN invoice_extras x ON x.document_id=d.id"
           f" WHERE d.side='sale' AND {where}")
    p = dict(t=t)
    if q:
        sql += " AND (d.number LIKE :q OR c.name LIKE :q OR d.reference LIKE :q OR qd.title LIKE :q)"
        p["q"] = f"%{q}%"
    sql += " ORDER BY " + ("d.due_date, d.date" if tab in ("unpaid", "overdue") else "d.date DESC, d.id DESC")
    rows = []
    for r in db.execute(sql + " LIMIT 500", p):
        r = dict(r)
        r["late"] = (today - date.fromisoformat(r["due_date"][:10])).days if r["due_date"] else 0
        rows.append(r)
    counts = dict(unpaid=owing, overdue=od["n"], drafts=len(idrafts))
    return dict(stats=dict(owed=g["owed_total"], owing=owing, overdue=g["overdue"], overdue_n=od["n"],
                           oldest=(today - date.fromisoformat(od["oldest"][:10])).days if od["oldest"] else None,
                           paid=paid_m["s"], paid_n=paid_m["n"], avg=avg),
                owed=g["owed"], owed_total=g["owed_total"], months=months, rows=rows, counts=counts, tab=tab, q=q,
                tabs=INV_TABS, drafts=idrafts)


# ------------------------------------------------------------------ drafts (owner, 8 Dec 2026: "there isn't save as a draft")
# A draft is what was typed on a new invoice, quote or credit note, kept as it was typed: no number, nothing posted,
# nothing in the reports. Opening it puts it back in the form (the same way a form comes back after an error), and
# saving it for real removes the draft.
def _drafts_table(db):
    db.execute("""CREATE TABLE IF NOT EXISTS doc_drafts (
        id INTEGER PRIMARY KEY, side TEXT NOT NULL DEFAULT 'sale', kind TEXT NOT NULL, data TEXT NOT NULL,
        contact_id INTEGER, summary TEXT, total INTEGER NOT NULL DEFAULT 0, user_id INTEGER,
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")


def draft_kind(form):
    if (form.get("kind") or "invoice") == "credit":
        return "credit"
    return "quote" if form.get("status") == "quote" else "invoice"


def save_draft(db, form, user_id=None):
    import json
    from .db import to_cents
    _drafts_table(db)
    data = {k: form.getlist(k) for k in form if k not in ("_once",) and "password" not in k}
    kind = draft_kind(form)
    total = 0
    for q, p, d in zip(form.getlist("line_qty"), form.getlist("line_price"), form.getlist("line_discount")):
        try:
            total += round(float(q or 0) * to_cents(p or 0) * (1 - float(d or 0) / 100))
        except ValueError:
            pass
    descs = [x.strip() for x in form.getlist("line_description") if x.strip()]
    title = (form.get("job_title") or "").strip()
    summary = (title or (descs[0] if descs else "")) + (f" and {len(descs) - 1} more" if len(descs) > 1 and not title else "")
    contact = int(form.get("contact_id")) if (form.get("contact_id") or "").isdigit() else None
    did = int(form.get("draft_id")) if (form.get("draft_id") or "").isdigit() else None
    if did and db.execute("SELECT 1 FROM doc_drafts WHERE id=?", (did,)).fetchone():
        db.execute("UPDATE doc_drafts SET kind=?, data=?, contact_id=?, summary=?, total=?, user_id=?,"
                   " updated_at=datetime('now','localtime') WHERE id=?",
                   (kind, json.dumps(data), contact, summary[:200], total, user_id, did))
    else:
        did = db.execute("INSERT INTO doc_drafts (kind, data, contact_id, summary, total, user_id) VALUES (?,?,?,?,?,?)",
                         (kind, json.dumps(data), contact, summary[:200], total, user_id)).lastrowid
        data["draft_id"] = [str(did)]
        db.execute("UPDATE doc_drafts SET data=? WHERE id=?", (json.dumps(data), did))
    return did, kind


def drafts(db, kinds):
    _drafts_table(db)
    marks = ",".join("?" * len(kinds))
    return db.execute(f"SELECT d.*, c.name cname FROM doc_drafts d LEFT JOIN contacts c ON c.id=d.contact_id"
                      f" WHERE d.kind IN ({marks}) ORDER BY d.updated_at DESC", kinds).fetchall()


def draft(db, did):
    _drafts_table(db)
    return db.execute("SELECT * FROM doc_drafts WHERE id=?", (did,)).fetchone()


def drop_draft(db, did):
    _drafts_table(db)
    db.execute("DELETE FROM doc_drafts WHERE id=?", (did,))
