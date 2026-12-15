"""Customers and suppliers in bulk: import them from a spreadsheet (CSV), find the ones entered twice, and merge two
into one. Merging moves everything (quotes, invoices, payments, bookings, notes, deals, website links…) to the one
kept; the other stays, inactive, named "(merged)", so old reports and the audit log still read sensibly."""
import csv
import io
import re

FIELDS = [("name", "Name"), ("contact_person", "Contact person"), ("email", "Email"), ("phone", "Phone"),
          ("address", "Address"), ("abn", "Tax number"), ("notes", "Notes"), ("source", "Lead source"),
          ("tags", "Tags")]
# the headings people's spreadsheets use, lower case, for each field
HEADINGS = {
    "name": ("name", "customer", "customer name", "company", "company name", "business", "business name",
             "supplier", "supplier name", "full name", "display name"),
    "contact_person": ("contact", "contact person", "contact name", "attention"),
    "email": ("email", "e-mail", "email address"),
    "phone": ("phone", "phone number", "mobile", "mobile number", "telephone", "tel", "cell"),
    "address": ("address", "street", "street address", "postal address", "billing address"),
    "abn": ("abn", "tax number", "tax id", "tin", "gst number", "vat number", "tax_id"),
    "notes": ("notes", "note", "comments"),
    "source": ("source", "lead source", "how they found us", "referral source"),
    "tags": ("tags", "tag", "groups", "group", "labels"),
}
MAX_ROWS = 5000
MAX_BYTES = 2_000_000


def _norm_name(s):
    s = re.sub(r"[^a-z0-9 ]", " ", (s or "").lower())
    s = re.sub(r"\b(ltd|limited|pty|inc|co|company|the)\b", " ", s)
    return " ".join(s.split())


def _norm_phone(s):
    d = re.sub(r"\D", "", s or "")
    return d[-7:] if len(d) >= 7 else None


def _norm_email(s):
    s = (s or "").strip().lower()
    return s if "@" in s else None


def match(db, kind, name=None, email=None, phone=None, skip=None):
    """An existing contact of this kind that is the same person: same email, same phone, or same name."""
    e, p, n = _norm_email(email), _norm_phone(phone), _norm_name(name)
    for r in db.execute("SELECT id, name, email, phone FROM contacts WHERE kind=? AND active=1", (kind,)):
        if r["id"] == skip:
            continue
        if (e and _norm_email(r["email"]) == e) or (p and _norm_phone(r["phone"]) == p) or \
                (n and _norm_name(r["name"]) == n):
            return r["id"]
    return None


# ---------------------------------------------------------------- import
def parse(text, kind, db):
    """The rows of a CSV, each with the fields found and what importing will do: new, update (fills blanks on the
    matching contact), or skip (with why). Raises ValueError for a file that can't be read."""
    if len(text.encode("utf-8", "ignore")) > MAX_BYTES:
        raise ValueError("That file is too big. Split it into files under 2 MB.")
    text = text.lstrip("﻿")
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
        dialect.doublequote = True   # "" in quotes is one " (a 1/2" bolt); the sniffer misses it
    except csv.Error:
        dialect = csv.excel
    reader = csv.reader(io.StringIO(text), dialect)
    rows = [r for r in reader if any(c.strip() for c in r)]
    if not rows:
        raise ValueError("That file is empty.")
    head = [h.strip().lower() for h in rows[0]]
    cols = {}
    for field, names in HEADINGS.items():
        for i, h in enumerate(head):
            if h in names and field not in cols:
                cols[field] = i
    if "name" not in cols:
        raise ValueError("The first row needs the column headings, and one of them must be Name "
                         "(or Customer, Company, Business name).")
    if len(rows) - 1 > MAX_ROWS:
        raise ValueError(f"At most {MAX_ROWS} rows at a time. Split the file.")
    out, seen = [], set()
    for n, r in enumerate(rows[1:], start=2):
        vals = {f: (r[i].strip() if i < len(r) else "") for f, i in cols.items()}
        vals = {f: v[:400] if f in ("notes", "address", "tags") else v[:200] for f, v in vals.items()}
        row = dict(line=n, **vals)
        key = [k for k in (("n", _norm_name(vals.get("name"))), ("e", _norm_email(vals.get("email"))),
                           ("p", _norm_phone(vals.get("phone")))) if k[1]]
        if not vals.get("name"):
            row.update(action="skip", why="no name")
        elif vals.get("email") and not _norm_email(vals["email"]):
            row.update(action="skip", why="email address doesn't look right")
        elif any(k in seen for k in key):
            row.update(action="skip", why="the same as a row above")
        else:
            seen.update(key)
            same = match(db, kind, vals.get("name"), vals.get("email"), vals.get("phone"))
            row.update(action="update" if same else "new", contact_id=same)
        out.append(row)
    return out, [f for f, _ in FIELDS if f in cols]


def import_rows(db, rows, kind):
    """Adds the new ones; for a match, fills only fields that are blank on the existing contact (never overwrites).
    Returns (added, updated)."""
    from .crm import clean_tags
    added = updated = 0
    for r in rows:
        if r["action"] == "new":
            cid = db.execute("INSERT INTO contacts (kind, name, contact_person, email, phone, address, abn, notes)"
                             " VALUES (?,?,?,?,?,?,?,?)",
                             (kind, r["name"], r.get("contact_person") or None, r.get("email") or None,
                              r.get("phone") or None, r.get("address") or None, r.get("abn") or None,
                              r.get("notes") or None)).lastrowid
            if kind == "customer":
                db.execute("UPDATE contacts SET source=?, tags=? WHERE id=?",
                           (r.get("source") or None, clean_tags(r.get("tags")), cid))
            added += 1
        elif r["action"] == "update":
            c = db.execute("SELECT * FROM contacts WHERE id=?", (r["contact_id"],)).fetchone()
            if not c:
                continue
            changes = {f: r[f] for f in ("contact_person", "email", "phone", "address", "abn", "notes")
                       + (("source",) if kind == "customer" else ()) if r.get(f) and not c[f]}
            if kind == "customer" and r.get("tags"):
                tags = clean_tags(", ".join(x for x in (c["tags"], r["tags"]) if x))
                if tags != c["tags"]:
                    changes["tags"] = tags
            if changes:
                db.execute(f"UPDATE contacts SET {', '.join(f + '=?' for f in changes)} WHERE id=?",
                           (*changes.values(), c["id"]))
                updated += 1
    return added, updated


# ---------------------------------------------------------------- duplicates and merging
def duplicates(db, kind):
    """Pairs that look like the same customer (supplier), with why, most records first."""
    rows = db.execute("SELECT c.*, (SELECT COUNT(*) FROM documents d WHERE d.contact_id=c.id) docs"
                      " FROM contacts c WHERE kind=? AND active=1 ORDER BY id", (kind,)).fetchall()
    groups = {}
    for r in rows:
        for how, key in (("same email", _norm_email(r["email"])), ("same phone", _norm_phone(r["phone"])),
                         ("same name", _norm_name(r["name"]))):
            if key:
                groups.setdefault((how, key), []).append(r)
    pairs, done = [], set()
    for (how, _), g in groups.items():
        for i in range(len(g)):
            for j in range(i + 1, len(g)):
                a, b = sorted((g[i], g[j]), key=lambda x: (-x["docs"], x["id"]))   # keep the busier one
                if (a["id"], b["id"]) not in done:
                    done.add((a["id"], b["id"]))
                    pairs.append(dict(keep=a, drop=b, why=how))
    return pairs[:200]


def _refs(db):
    """(table, column) for every column that points at a contact, found from the company file itself, so tables
    added later are covered too."""
    out = []
    for (t,) in db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"):
        if t == "contacts":
            continue
        cols = {f["from"] for f in db.execute(f"PRAGMA foreign_key_list(\"{t}\")") if f["table"] == "contacts"}
        cols |= {c["name"] for c in db.execute(f"PRAGMA table_info(\"{t}\")") if c["name"] == "contact_id"}
        out += [(t, c) for c in sorted(cols)]
    return out


def merge(db, keep_id, drop_id, user_id=None):
    """Everything of drop moves to keep; blanks on keep are filled from drop; drop becomes inactive."""
    if keep_id == drop_id:
        raise ValueError("Pick two different contacts.")
    keep = db.execute("SELECT * FROM contacts WHERE id=?", (keep_id,)).fetchone()
    drop = db.execute("SELECT * FROM contacts WHERE id=?", (drop_id,)).fetchone()
    if not keep or not drop:
        raise ValueError("One of them isn't there any more.")
    if keep["kind"] != drop["kind"]:
        raise ValueError("A customer and a supplier can't be merged.")
    try:   # a summary is worked out again when asked: the kept one's stays, the other's goes
        db.execute("DELETE FROM ai_summaries WHERE contact_id=?", (drop_id,))
    except Exception:
        pass
    moved = 0
    for t, col in _refs(db):
        moved += db.execute(f"UPDATE \"{t}\" SET \"{col}\"=? WHERE \"{col}\"=?", (keep_id, drop_id)).rowcount
    fill = {f: drop[f] for f in ("contact_person", "email", "phone", "address", "abn", "terms_days", "credit_limit",
                                 "default_account_id", "tax_code_id", "source", "owner_id")
            if f in drop.keys() and drop[f] not in (None, "") and keep[f] in (None, "")}
    if drop["notes"]:
        fill["notes"] = "\n".join(x for x in (keep["notes"], drop["notes"]) if x)
    if "tags" in drop.keys() and drop["tags"]:
        from .crm import clean_tags
        fill["tags"] = clean_tags(", ".join(x for x in (keep["tags"], drop["tags"]) if x))
    if fill:
        db.execute(f"UPDATE contacts SET {', '.join(f + '=?' for f in fill)} WHERE id=?", (*fill.values(), keep_id))
    db.execute("UPDATE contacts SET active=0, name=?, email=NULL, phone=NULL WHERE id=?",
               (f"{drop['name']} (merged)"[:200], drop_id))
    from datetime import date
    db.execute("INSERT INTO contact_notes (contact_id, date, note, user_id) VALUES (?,?,?,?)",
               (keep_id, date.today().isoformat(), f"Merged in \"{drop['name']}\" ({moved} records moved here).",
                user_id))
    return moved
