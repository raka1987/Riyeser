"""Low stock and stocktake as CSV files (owner, 9 Dec 2026: "both should be able to upload and download as required so
staff can do a physical count without having to close off pos").

Low stock:   download the list (with order quantities); upload reorder levels, "reorder up to" levels and the preferred
             supplier for many products at once.
Stocktake:   download the count sheet (on hand when counting started, and an empty Counted column); upload the counts.

Uploads are checked row by row first: a preview says what each row will do, and if any row has a problem nothing is
saved and the row is named. Products are found by SKU (or a barcode), the same as the product import.
"""
import csv
import io

LOW_HEAD = ["SKU", "Name", "Category", "On hand", "Reorder level", "Reorder up to", "On order", "Order qty",
            "Supplier"]
LOW_UPLOAD = ["SKU", "Reorder level", "Reorder up to", "Supplier"]
COUNT_HEAD = ["SKU", "Name", "Category", "Barcode", "On hand", "Counted", "Reason"]
COUNT_UPLOAD = ["SKU", "Counted", "Reason"]

TEMPLATES = {
    "reorder": ("riyeser-reorder-levels-template.csv", LOW_UPLOAD,
                [["HAM-16", "5", "20", "Adelaide Hardware Supplies"], ["TAPE-8", "10", "", ""]]),
    "count": ("riyeser-stocktake-template.csv", COUNT_UPLOAD,
              [["HAM-16", "18", ""], ["TAPE-8", "41", "Damaged"]]),
}


def _num(v):
    return ("%g" % v) if isinstance(v, (int, float)) else (v or "")


def write(head, rows):
    """CSV text with a byte order mark (Excel then reads $ and accents right), Windows line ends."""
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\r\n")
    w.writerow(head)
    for r in rows:
        w.writerow([_safe(c) for c in r])
    return "﻿" + out.getvalue()


def _safe(c):
    """A cell a spreadsheet won't run as a formula (=, +, -, @ at the start), except plain numbers."""
    s = _num(c) if not isinstance(c, str) else c
    if s and s[0] in "=+@\t\r" or (s[:1] == "-" and not _is_number(s)):
        return "'" + s
    return s


def _is_number(s):
    try:
        float(s)
        return True
    except ValueError:
        return False


def template(key):
    name, head, rows = TEMPLATES[key]
    return name, write(head, rows)


def low_rows(rows):
    return [[r["sku"], r["name"], r.get("category") or "", r["qty_on_hand"], r["reorder_level"],
             r.get("reorder_up_to") or "", r.get("on_order") or 0, r.get("suggested") or 0, r.get("sup_name") or ""]
            for r in rows]


def read(text):
    """[(row number as the spreadsheet shows it, {heading: value})] from CSV text (comma, semicolon or tab)."""
    text = (text or "").lstrip("﻿")
    if not text.strip():
        raise ValueError("The file is empty.")
    try:
        dialect = csv.Sniffer().sniff(text.splitlines()[0], delimiters=",;\t")
        dialect.doublequote = True   # "" in quotes is one " (a 1/2" bolt); the sniffer misses it
    except csv.Error:
        dialect = csv.excel
    rd = csv.reader(io.StringIO(text), dialect)
    head = [h.strip().lower() for h in next(rd, [])]
    out = []
    for n, row in enumerate(rd, start=2):
        if not any((c or "").strip() for c in row):
            continue
        out.append((n, {head[i]: (row[i] or "").strip() for i in range(min(len(head), len(row)))}))
    return head, out


def _find(db, code):
    code = (code or "").strip().lstrip("'")
    if not code:
        return None
    r = db.execute("SELECT * FROM items WHERE sku=? COLLATE NOCASE", (code,)).fetchone()
    if r:
        return r
    for r in db.execute("SELECT * FROM items WHERE barcodes LIKE ?", (f"%{code}%",)):
        if code in [b.strip() for b in (r["barcodes"] or "").replace(",", "|").split("|")]:
            return r
    return None


def _qty(v, what, n):
    v = (v or "").strip().lstrip("'")
    if v == "":
        return None
    try:
        q = float(v.replace(",", ""))
    except ValueError:
        raise ValueError(f"Row {n}: {what} must be a number (it says \"{v}\").")
    if q < 0:
        raise ValueError(f"Row {n}: {what} can't be below 0.")
    return q


def check_reorder(db, text):
    """[{item, reorder_level, reorder_up_to, supplier_id, supplier, changes}] or ValueError naming every bad row."""
    head, rows = read(text)
    if "sku" not in head:
        raise ValueError("The file needs a SKU column (download the template to see the headings).")
    sups = {r["name"].strip().lower(): r for r in db.execute(
        "SELECT id, name FROM contacts WHERE kind='supplier' AND active=1")}
    out, errors = [], []
    for n, r in rows:
        try:
            item = _find(db, r.get("sku"))
            if not item:
                raise ValueError(f"Row {n}: no product with SKU or barcode \"{r.get('sku', '')}\".")
            if not item["is_inventoried"]:
                raise ValueError(f"Row {n}: {item['sku']} doesn't count stock, so it has no reorder level.")
            lv = _qty(r.get("reorder level"), "Reorder level", n)
            up = _qty(r.get("reorder up to"), "Reorder up to", n)
            if lv is not None and up is not None and up and up < lv:
                raise ValueError(f"Row {n}: \"Reorder up to\" ({up:g}) is below the reorder level ({lv:g}).")
            sname = (r.get("supplier") or "").strip()
            sup = None
            if sname:
                sup = sups.get(sname.lower())
                if not sup:
                    raise ValueError(f"Row {n}: no supplier called \"{sname}\" (add the supplier first).")
            ch = []
            if lv is not None and lv != item["reorder_level"]:
                ch.append(f"reorder level {item['reorder_level']:g} → {lv:g}")
            if up is not None and up != (item["reorder_up_to"] or 0):
                ch.append(f"reorder up to {item['reorder_up_to'] or 0:g} → {up:g}")
            if sup and sup["id"] != item["supplier_id"]:
                ch.append(f"supplier → {sup['name']}")
            out.append(dict(n=n, item=item, reorder_level=lv, reorder_up_to=up, supplier_id=sup["id"] if sup else None,
                            supplier=sup["name"] if sup else "", changes=ch))
        except ValueError as e:
            errors.append(str(e))
    if errors:
        raise ValueError(" ".join(errors[:12]) + (f" (and {len(errors) - 12} more)" if len(errors) > 12 else ""))
    if not out:
        raise ValueError("The file has no rows to read.")
    return out


def apply_reorder(db, rows):
    n = 0
    for r in rows:
        if not r["changes"]:
            continue
        if r["reorder_level"] is not None:
            db.execute("UPDATE items SET reorder_level=? WHERE id=?", (r["reorder_level"], r["item"]["id"]))
        if r["reorder_up_to"] is not None:
            db.execute("UPDATE items SET reorder_up_to=? WHERE id=?", (r["reorder_up_to"] or None, r["item"]["id"]))
        if r["supplier_id"]:
            db.execute("UPDATE items SET supplier_id=? WHERE id=?", (r["supplier_id"], r["item"]["id"]))
        n += 1
    return n


def count_rows(items, counts=None, reasons=None):
    counts, reasons = counts or {}, reasons or {}
    return [[i["sku"], i["name"], i.get("category") or "", ((i.get("barcodes") or "").replace(",", "|").split("|")[0]),
             i["qty_on_hand"], ("%g" % counts[i["id"]]) if i["id"] in counts else "", reasons.get(i["id"]) or ""]
            for i in items]


def check_counts(db, text, allowed_ids):
    """{item_id: (counted, reason)} from a count sheet, or ValueError naming every bad row. Rows with no Counted
    are skipped (not counted yet). allowed_ids: the products on this count (its category and location)."""
    head, rows = read(text)
    if "sku" not in head or "counted" not in head:
        raise ValueError("The file needs SKU and Counted columns (download the count sheet or the template).")
    out, errors, seen = {}, [], {}
    for n, r in rows:
        try:
            if (r.get("counted") or "").strip() == "":
                continue
            item = _find(db, r.get("sku"))
            if not item:
                raise ValueError(f"Row {n}: no product with SKU or barcode \"{r.get('sku', '')}\".")
            if item["id"] not in allowed_ids:
                raise ValueError(f"Row {n}: {item['sku']} isn't on this count (another category, or it doesn't count"
                                 " stock).")
            if item["id"] in seen:
                raise ValueError(f"Row {n}: {item['sku']} is already on row {seen[item['id']]}.")
            seen[item["id"]] = n
            out[item["id"]] = (_qty(r.get("counted"), "Counted", n), (r.get("reason") or "").strip()[:120])
        except ValueError as e:
            errors.append(str(e))
    if errors:
        raise ValueError(" ".join(errors[:12]) + (f" (and {len(errors) - 12} more)" if len(errors) > 12 else ""))
    if not out:
        raise ValueError("No counts in the file: fill in the Counted column.")
    return out
