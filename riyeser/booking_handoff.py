"""Convert to Sale from Riyeser Bookings (the web calendar at riyeser.com/account/bookings), on this PC.

Staff press Convert to Sale on a booking and choose POS or Invoices. Riyeser Central fetches what's waiting for this
business and keeps it in %APPDATA%\\Riyeser\\bookings-handoff.json. The Bookings tab in POS and Invoices lists it; Open
makes a real draft here:
  * POS: a parked sale (held order) with the customer chosen and the service's product when its POS code matches one;
    the agreed amount is on the order's note. The cashier adds products and takes payment as usual (POS applies the tax,
    discounts and stock).
  * Invoices: a quote with the customer and one line (the description, at the agreed amount; no amount: priced at 0 for
    you to fill in). Converting the quote to an invoice issues it.
Each step is reported back through Central (a file in bookings-handoff-out\\ that Central sends and removes):
  draft (the parked sale's or quote's number) -> billed (the finished sale's or issued invoice's own number) -> paid /
  part paid, or closed (the draft was cancelled or deleted: not billed), or voided (the sale or invoice was voided here).
Bookings never marks anything billed on its own, and nothing here makes a second sale for the same booking.
Standalone (not linked) or nothing waiting: the tab says so and nothing else changes."""
import json
import os
import re
import time
import uuid
from datetime import date, timedelta

DEST = {"pos": "POS", "invoices": "Invoices"}


def base_dir():
    return os.path.join(os.environ.get("APPDATA") or os.path.join(os.path.expanduser("~"), ".config"), "Riyeser")


def handoff_file():
    return os.path.join(base_dir(), "bookings-handoff.json")


def out_dir():
    return os.path.join(base_dir(), "bookings-handoff-out")


def _clean(v, n):
    return re.sub(r"[\x00-\x1f]", " ", str(v if v is not None else "")).strip()[:n]


def _uuid(v):
    v = str(v or "")
    return v if re.fullmatch(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", v) else None


def read_waiting(dest, ws=None, path=None):
    """{'at', 'items': [...]} for POS or Invoices from what Central fetched, or None (not linked / never fetched)."""
    try:
        with open(path or handoff_file(), encoding="utf-8") as f:
            d = json.load(f)
    except (OSError, ValueError):
        return None
    if not isinstance(d, dict) or (ws and d.get("ws") not in (None, ws)):
        return None
    out = []
    for x in (d.get(dest) or [])[:200]:
        if not isinstance(x, dict) or not _uuid(x.get("id")):
            continue
        c = x.get("customer") if isinstance(x.get("customer"), dict) else {}
        amt = x.get("amount_cents")
        out.append(dict(id=x["id"], state=_clean(x.get("state"), 12), description=_clean(x.get("description"), 200),
                        amount_cents=int(amt) if isinstance(amt, int) and 0 <= amt <= 10 ** 11 else None,
                        currency=_clean(x.get("currency"), 3) or "USD", draft_ref=_clean(x.get("draft_ref"), 60),
                        booking_ref=_clean(x.get("booking_ref"), 20), local_start=_clean(x.get("local_start"), 16),
                        service=_clean(x.get("service"), 80), product_ref=_clean(x.get("product_ref"), 64),
                        customer=dict(name=_clean(c.get("name"), 120), company=_clean(c.get("company"), 120),
                                      email=_clean(c.get("email"), 200), phone=_clean(c.get("phone"), 40),
                                      address=_clean(c.get("address"), 300))))
    return {"at": _clean(d.get("at"), 30), "items": out}


def report(conv_id, what, ref=None, pay=None):
    """Queue an answer for Central to send (kept until it's sent; sending it twice is harmless)."""
    if not _uuid(conv_id) or what not in ("draft", "billed", "closed", "voided", "payment"):
        raise ValueError("bad report")
    os.makedirs(out_dir(), exist_ok=True)
    body = {"id": conv_id, "what": what, "ref": _clean(ref, 60) or None, "pay": pay if pay in ("unpaid", "part_paid", "paid", "refunded") else None,
            "at": time.strftime("%Y-%m-%dT%H:%M:%S")}
    name = f"{int(time.time() * 1000)}-{conv_id[:8]}-{what}-{uuid.uuid4().hex[:6]}.json"
    tmp = os.path.join(out_dir(), name + ".tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(body, f)
    os.replace(tmp, os.path.join(out_dir(), name))
    return name


def ensure_schema(db):
    db.execute("""CREATE TABLE IF NOT EXISTS booking_handoffs (
        conv_id TEXT PRIMARY KEY, dest TEXT NOT NULL, booking_ref TEXT, customer TEXT, description TEXT,
        amount_cents INTEGER, currency TEXT, pos_order_id INTEGER, document_id INTEGER, draft_ref TEXT,
        state TEXT NOT NULL DEFAULT 'draft', billed_ref TEXT, payment TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), updated_at TEXT)""")


def _contact(db, c):
    """The customer as a contact here: the same email (or the same name) is the same customer; otherwise a new one."""
    name = c.get("company") or c.get("name") or "Booking customer"
    row = None
    if c.get("email"):
        row = db.execute("SELECT id FROM contacts WHERE kind='customer' AND lower(email)=lower(?) AND active=1 ORDER BY id LIMIT 1",
                         (c["email"],)).fetchone()
    if not row:
        row = db.execute("SELECT id FROM contacts WHERE kind='customer' AND lower(name)=lower(?) AND active=1 ORDER BY id LIMIT 1",
                         (name,)).fetchone()
    if row:
        return row["id"]
    person = c.get("name") if c.get("company") and c.get("name") and c["name"] != c["company"] else None
    return db.execute("INSERT INTO contacts (kind, name, contact_person, email, phone, address) VALUES ('customer',?,?,?,?,?)",
                      (name, person, c.get("email") or None, c.get("phone") or None, c.get("address") or None)).lastrowid


def _money(cents, cur):
    return "not priced" if cents is None else f"{'US$' if cur == 'USD' else cur + ' $'}{cents / 100:,.2f}"


def open_draft(db, item, dest, user_id=None):
    """Open (or reopen) the draft for one waiting conversion. Returns the handoff row. Pressing it twice: the same draft."""
    ensure_schema(db)
    h = db.execute("SELECT * FROM booking_handoffs WHERE conv_id=?", (item["id"],)).fetchone()
    if h and h["state"] in ("draft", "billed"):
        return h
    if dest not in DEST:
        raise ValueError("POS or Invoices")
    cid = _contact(db, item["customer"])
    note = f"{item['booking_ref']}: {item['description']} · agreed {_money(item['amount_cents'], item['currency'])}"
    if dest == "pos":
        lines = []
        if item.get("product_ref"):
            it = db.execute("SELECT id FROM items WHERE sku=? AND active=1 AND is_sold=1", (item["product_ref"],)).fetchone()
            if it:
                lines.append(dict(item_id=it["id"], qty=1.0, discount_pct=0, note=item["description"][:120], uid=uuid.uuid4().hex[:12]))
        oid = db.execute("INSERT INTO pos_orders (order_type, customer_id, lines, note, user_id) VALUES ('retail',?,?,?,?)",
                         (cid, json.dumps(lines), note[:200], user_id)).lastrowid
        ref = f"Parked sale {oid}"
        vals = dict(pos_order_id=oid, document_id=None)
    else:
        from .ledger import save_document
        from .views.bookings import _gst, _income_account
        today = date.today()
        terms = 14
        line = dict(description=item["description"], qty=1, unit_price=item["amount_cents"] or 0, discount_pct=0,
                    tax_code_id=_gst(db), account_id=_income_account(db))
        doc_id = save_document(db, "sale", dict(contact_id=cid, date=today.isoformat(), due_date=(today + timedelta(days=terms)).isoformat(),
                                                reference=f"Booking {item['booking_ref']}", notes=note, tax_inclusive=True), [line], "quote")
        ref = db.execute("SELECT number FROM documents WHERE id=?", (doc_id,)).fetchone()["number"]
        vals = dict(pos_order_id=None, document_id=doc_id)
    db.execute("INSERT OR REPLACE INTO booking_handoffs (conv_id, dest, booking_ref, customer, description, amount_cents, currency,"
               " pos_order_id, document_id, draft_ref, state, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?, 'draft', datetime('now','localtime'))",
               (item["id"], dest, item["booking_ref"], item["customer"].get("company") or item["customer"].get("name"), item["description"],
                item["amount_cents"], item["currency"], vals["pos_order_id"], vals["document_id"], ref))
    report(item["id"], "draft", ref)
    return db.execute("SELECT * FROM booking_handoffs WHERE conv_id=?", (item["id"],)).fetchone()


def _pay_of(doc):
    if doc["status"] == "paid" or (doc["total"] and doc["amount_paid"] >= doc["total"]):
        return "paid"
    return "part_paid" if doc["amount_paid"] else "unpaid"


def reconcile(db):
    """Report what happened to each draft since last time: finished (billed, with the sale's or invoice's own number),
    paid, closed without billing, or voided. Safe to run any time; each change is reported once."""
    ensure_schema(db)
    changed = 0
    for h in db.execute("SELECT * FROM booking_handoffs WHERE state IN ('draft','billed')").fetchall():
        new, ref, pay = h["state"], h["billed_ref"], h["payment"]
        if h["dest"] == "pos":
            o = db.execute("SELECT * FROM pos_orders WHERE id=?", (h["pos_order_id"],)).fetchone()
            if not o or o["status"] == "cancelled":
                new = "closed" if h["state"] == "draft" else h["state"]
            elif o["status"] == "paid" and o["sale_id"]:
                s = db.execute("SELECT s.voided, d.number FROM pos_sales s JOIN documents d ON d.id=s.document_id WHERE s.id=?", (o["sale_id"],)).fetchone()
                if s:
                    new, ref, pay = ("voided", s["number"], "refunded") if s["voided"] else ("billed", s["number"], "paid")
        else:
            q = db.execute("SELECT * FROM documents WHERE id=?", (h["document_id"],)).fetchone()
            inv = db.execute("SELECT * FROM documents WHERE id=?", (q["converted_to"],)).fetchone() if q and q["converted_to"] else None
            if q and not inv and q["status"] in ("open", "paid") or (q and not inv and q["status"] == "void" and h["state"] == "billed"):
                inv = q    # converted in place: the quote became the invoice
            if inv:
                new, ref = ("voided", inv["number"]) if inv["status"] == "void" else ("billed", inv["number"])
                pay = None if inv["status"] == "void" else _pay_of(inv)
            elif not q or q["status"] == "void":
                new = "closed" if h["state"] == "draft" else h["state"]
        if (new, ref, pay) == (h["state"], h["billed_ref"], h["payment"]):
            continue
        if new == "billed" and h["state"] == "draft":
            report(h["conv_id"], "billed", ref, pay)
        elif new == "billed" and pay != h["payment"]:
            report(h["conv_id"], "payment", ref, pay)
        elif new in ("closed", "voided"):
            if new == "voided" and h["state"] == "draft":   # finished and voided before anyone looked: billed, then voided
                report(h["conv_id"], "billed", ref)
            report(h["conv_id"], new, ref, pay)
        db.execute("UPDATE booking_handoffs SET state=?, billed_ref=?, payment=?, updated_at=datetime('now','localtime') WHERE conv_id=?",
                   (new, ref, pay, h["conv_id"]))
        changed += 1
    return changed


def close_draft(db, conv_id):
    """Close a draft from the Bookings tab: the parked sale is cancelled / the quote voided; reported as closed."""
    ensure_schema(db)
    h = db.execute("SELECT * FROM booking_handoffs WHERE conv_id=? AND state='draft'", (conv_id,)).fetchone()
    if not h:
        return False
    if h["pos_order_id"]:
        db.execute("UPDATE pos_orders SET status='cancelled', updated_at=datetime('now','localtime') WHERE id=? AND status='open'", (h["pos_order_id"],))
    if h["document_id"] and db.execute("SELECT 1 FROM documents WHERE id=? AND status='quote' AND converted_to IS NULL", (h["document_id"],)).fetchone():
        db.execute("UPDATE documents SET source_document_id=NULL WHERE source_document_id=?", (h["document_id"],))
        db.execute("DELETE FROM documents WHERE id=?", (h["document_id"],))   # as Delete on a quote does
    return reconcile(db) >= 0
