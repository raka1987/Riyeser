"""Import products from a CSV file, and export them in the same layout (owner, 7 Dec 2026, from the Aronium comparison).

Products -> Import products: upload a .csv (or paste it), match each column to a field (matched for you by its heading,
Aronium's headings included), check the preview, choose what happens to SKUs that already exist (update or skip),
then import. Every row is saved through the product form's own save (views/inventory.save_item), so an import does
exactly what typing the same values into the form does: the same checks, the same opening stock posting, the same
money handling. It's all or nothing: one problem and nothing is imported, and the problems are listed by row.

Export products writes the same columns, so a file can be exported, changed in Excel and imported again.
"""
import csv
import io
import json
import re
import secrets

MAX_ROWS = 20000
MAX_BYTES = 8_000_000

# field -> (label, headings that match it automatically). Lower-case, spaces and punctuation ignored when matching.
FIELDS = {
    "sku": ("SKU", ("sku", "code", "itemcode", "productcode", "itemnumber", "item", "plu", "id")),
    "name": ("Name", ("name", "productname", "itemname", "title")),
    "category": ("Category", ("category", "group", "productgroup", "department", "categoryname", "groupname")),
    "barcodes": ("Barcodes", ("barcode", "barcodes", "ean", "upc", "gtin")),
    "sell_price": ("Selling price (before tax)", ("price", "sellprice", "sellingprice", "saleprice", "retailprice",
                                                  "priceextax", "sellpriceextax", "sellingpriceextax", "unitprice")),
    "buy_price": ("Buying price / cost (before tax)", ("cost", "buyprice", "buyingprice", "costprice", "purchaseprice",
                                                       "unitcost")),
    "tax": ("Tax (code or rate)", ("tax", "taxrate", "taxcode", "taxes", "gst", "vat", "salestax")),
    "opening_qty": ("Opening quantity (new products)", ("quantity", "qty", "stock", "onhand", "stockonhand", "openingqty",
                                                        "openingquantity", "openingstock", "instock")),
    "reorder_level": ("Reorder level", ("reorderlevel", "reorder", "minstock", "minimumstock", "lowstock",
                                        "lowstockwarning", "reorderpoint")),
    "description": ("Description", ("description", "details", "notes", "longdescription")),
    "active": ("Active (yes/no)", ("active", "enabled", "status", "isenabled", "isactive")),
    "is_sold": ("I sell it (yes/no)", ("sold", "issold", "sell", "forsale", "isservice")),
    "is_bought": ("I buy it (yes/no)", ("bought", "isbought", "buy", "purchased")),
    "is_inventoried": ("Count its stock (yes/no)", ("countstock", "trackstock", "inventoried", "isinventoried", "stocktracked",
                                                    "trackquantity", "track")),
}
# Recognised but not imported: Riyeser keeps no unit or markup on a product.
IGNORED = {"unit": "Riyeser doesn't keep a unit of measure for products, so this column is left out.",
           "unitofmeasure": "Riyeser doesn't keep a unit of measure for products, so this column is left out.",
           "measurementunit": "Riyeser doesn't keep a unit of measure for products, so this column is left out.",
           "markup": "Riyeser works from the selling price, so the markup column is left out.",
           "margin": "Riyeser works from the selling price, so the margin column is left out."}
EXPORT_COLS = ["sku", "name", "category", "barcodes", "sell_price", "buy_price", "tax", "opening_qty", "reorder_level",
               "description", "active", "is_sold", "is_bought", "is_inventoried"]
EXPORT_HEAD = {"sku": "SKU", "name": "Name", "category": "Category", "barcodes": "Barcodes", "sell_price": "Price ex tax",
               "buy_price": "Cost ex tax", "tax": "Tax", "opening_qty": "On hand", "reorder_level": "Reorder level",
               "description": "Description", "active": "Active", "is_sold": "Sold", "is_bought": "Bought",
               "is_inventoried": "Count stock"}
YES = {"1", "yes", "y", "true", "t", "x", "on", "active", "enabled"}
NO = {"0", "no", "n", "false", "f", "off", "inactive", "disabled", ""}


class ImportProblem(ValueError):
    """Problems found in the file: rows {row number: [plain-English problems]}."""
    def __init__(self, rows, message=None):
        self.rows = rows
        n = len(rows)
        super().__init__(message or f"Nothing was imported: {n} row{'s' if n != 1 else ''} need{'s' if n == 1 else ''} fixing.")


def _col(row, name):
    return row[name] if name in row.keys() else None


def _key(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


# ---------------------------------------------------------------- reading the file
def read_text(raw):
    """The file's text (bytes from an upload, or pasted text). Excel's "CSV UTF-8" and plain Windows CSVs both work."""
    if isinstance(raw, bytes):
        if len(raw) > MAX_BYTES:
            raise ValueError("That file is too big (over 8 MB). Split it into smaller files.")
        for enc in ("utf-8-sig", "cp1252"):
            try:
                return raw.decode(enc)
            except UnicodeDecodeError:
                continue
        raise ValueError("That file couldn't be read. In Excel, use Save As > CSV UTF-8.")
    if len(raw or "") > MAX_BYTES:
        raise ValueError("That's too much to paste (over 8 MB). Upload the file in parts.")
    return raw or ""


def parse(text):
    """Rows of the file as lists of strings (comma, semicolon or tab separated, found by looking at it)."""
    text = (text or "").lstrip("﻿")
    if not text.strip():
        raise ValueError("The file is empty.")
    sample = text[:20000]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
        delim = dialect.delimiter
    except csv.Error:
        delim = ","
    rows = [r for r in csv.reader(io.StringIO(text), delimiter=delim) if any((c or "").strip() for c in r)]
    if len(rows) > MAX_ROWS + 1:
        raise ValueError(f"That file has {len(rows) - 1:,} rows. Import up to {MAX_ROWS:,} products at a time.")
    return rows


def auto_match(headings):
    """{column index: field} from the headings ("ignore" for recognised columns Riyeser doesn't keep)."""
    out, used = {}, set()
    for i, h in enumerate(headings):
        k = _key(h)
        for field, (_label, names) in FIELDS.items():
            if field not in used and k in names:
                out[i] = field
                used.add(field)
                break
        else:
            if k in IGNORED:
                out[i] = "ignore"
    return out


# ---------------------------------------------------------------- checking every row
def _yes(v, what):
    s = (v or "").strip().lower()
    if s in YES:
        return True
    if s in NO:
        return False
    raise ValueError(f"{what} should be yes or no, not \"{v.strip()}\"")


def _money(v, what):
    s = (v or "").replace(",", "").replace("$", "").strip()
    if not s:
        return None
    try:
        x = float(s)
    except ValueError:
        raise ValueError(f"{what} \"{v.strip()}\" isn't a number")
    if x < 0:
        raise ValueError(f"{what} can't be below 0")
    return s


def _number(v, what, allow_negative=False):
    s = (v or "").replace(",", "").strip()
    if not s:
        return None
    try:
        x = float(s)
    except ValueError:
        raise ValueError(f"{what} \"{v.strip()}\" isn't a number")
    if x < 0 and not allow_negative:
        raise ValueError(f"{what} can't be below 0")
    return x


class Context:
    """What checking a file needs from the company file, read once (fast for 20,000 rows)."""
    def __init__(self, db):
        self.items = {r["sku"].lower(): r for r in db.execute("SELECT * FROM items")}
        self.barcodes = {}
        for r in db.execute("SELECT id, sku, barcodes FROM items WHERE barcodes IS NOT NULL"):
            for b in r["barcodes"].split(","):
                if b.strip():
                    self.barcodes[b.strip().lower()] = (r["id"], r["sku"])
        self.taxes = db.execute("SELECT id, code, name, rate, kind, active FROM tax_codes ORDER BY active DESC, id").fetchall()
        from .countries import tax_code_id
        self.standard = tax_code_id(db, "standard")
        self.free = tax_code_id(db, "free")

    def tax(self, v):
        """A tax code id from its code ("GST"), its name, or its rate ("10", "10%", "0.1", "0"). None if empty."""
        s = (v or "").strip()
        if not s:
            return None
        low = s.lower()
        for t in self.taxes:
            if low in ((t["code"] or "").lower(), (t["name"] or "").lower()):
                return t["id"]
        m = re.fullmatch(r"(\d+(?:\.\d+)?)\s*%?", s)
        if m:
            rate = float(m.group(1))
            if not s.endswith("%") and 0 < rate < 1:
                rate *= 100                     # 0.1 means 10%
            same = [t for t in self.taxes if abs((t["rate"] or 0) - rate) < 0.001]
            if same:
                prefer = self.standard if rate > 0 else self.free
                for t in same:
                    if t["id"] == prefer:
                        return t["id"]
                kinds = ("gst", "gst_free", "export", "input_taxed")
                same.sort(key=lambda t: (kinds.index(t["kind"]) if t["kind"] in kinds else 9, not t["active"], t["id"]))
                return same[0]["id"]
            codes = ", ".join(f"{t['code']} ({t['rate']:g}%)" for t in self.taxes if t["active"])
            raise ValueError(f"there's no tax code at {rate:g}%. This file's tax codes are {codes}")
        raise ValueError(f"tax \"{s}\" isn't a tax code or a rate (like GST or 10%)")


def check(db, rows, mapping, has_header=True, existing="update", ctx=None, product_key=None):
    """Every data row checked and turned into the product form's fields.

    Returns (plan, problems, notes): plan = [{"row": n, "sku", "action": "create"|"update"|"skip", "form": {...}, "iid"}],
    problems = {row number: [problem, ...]}, notes = file-wide notes for the person (columns left out, etc.)."""
    ctx = ctx or Context(db)
    fields = {f: i for i, f in mapping.items() if f in FIELDS}
    notes = []
    if "sku" not in fields:
        raise ValueError("Choose which column holds the SKU (the product code). Every product needs one.")
    data = rows[1:] if has_header else rows
    if has_header:
        for i, h in enumerate(rows[0] if rows else []):
            if mapping.get(i) in (None, "ignore") and _key(h) in IGNORED:
                note = IGNORED[_key(h)]
                if note not in notes:
                    notes.append(f"\"{h.strip()}\": {note}")
    plan, problems = [], {}
    seen_sku, seen_bc = {}, {}
    sub_note = False
    first = 2 if has_header else 1
    for n, raw in enumerate(data, first):
        get = lambda f: (raw[fields[f]] if f in fields and fields[f] < len(raw) else "").strip()   # noqa: E731
        errs = []
        sku = get("sku")
        if not sku:
            errs.append("the SKU is empty")
        elif len(sku) > 40:
            errs.append("the SKU is longer than 40 characters")
        elif sku.lower() in seen_sku:
            errs.append(f"SKU {sku} is also on row {seen_sku[sku.lower()]}")
        else:
            seen_sku[sku.lower()] = n
        old = ctx.items.get(sku.lower()) if sku else None
        if old is not None and _col(old, "parent_id"):
            errs.append(f"{sku} is a variant of another product: change variants with Import variants")
        elif old is not None and _col(old, "has_variants"):
            errs.append(f"{sku} has variants: change those on its Variants page or with Import variants")
        action = "create" if old is None else ("update" if existing == "update" else "skip")
        if action == "skip" and not errs:
            plan.append(dict(row=n, sku=sku, action="skip", form=None, iid=old["id"], name=old["name"]))
            continue
        form = {} if old is None else item_form(db, old)
        name = get("name")
        if name:
            form["name"] = name[:80]
        elif old is None:
            errs.append("the name is empty")
        form["sku"] = sku
        try:
            if "category" in fields:
                cat = get("category")
                if "/" in cat or "\\" in cat or ">" in cat:
                    parts = [p.strip() for p in re.split(r"[/\\>]", cat) if p.strip()]
                    cat = parts[-1] if parts else ""
                    sub_note = True
                form["category"] = cat[:40]
            if "barcodes" in fields:
                codes = [c.strip() for c in re.split(r"[|;,]", get("barcodes")) if c.strip()]
                for c in codes:
                    if len(c) > 64:
                        raise ValueError(f"barcode {c[:20]}… is longer than 64 characters")
                    owner = ctx.barcodes.get(c.lower())
                    if owner and (old is None or owner[0] != old["id"]):
                        raise ValueError(f"barcode {c} is already on {owner[1]}")
                    if c.lower() in seen_bc and seen_bc[c.lower()] != n:
                        raise ValueError(f"barcode {c} is also on row {seen_bc[c.lower()]}")
                    seen_bc[c.lower()] = n
                form["barcodes"] = ",".join(dict.fromkeys(codes))
            for f, what in (("sell_price", "the selling price"), ("buy_price", "the cost")):
                if f in fields:
                    v = _money(get(f), what)
                    if v is not None:
                        form[f] = v
                    elif old is None:
                        form[f] = "0"
            if "tax" in fields and get("tax"):
                t = ctx.tax(get("tax"))
                form["sale_tax_code_id"] = str(t)
                form["purchase_tax_code_id"] = str(t)
            if "reorder_level" in fields:
                v = _number(get("reorder_level"), "the reorder level")
                if v is not None:
                    form["reorder_level"] = f"{v:g}"
            if "description" in fields:
                form["description"] = get("description")[:500]
            for f, what in (("active", "Active"), ("is_sold", "I sell it"), ("is_bought", "I buy it"),
                            ("is_inventoried", "Count its stock")):
                if f in fields and get(f) != "":
                    form[f] = "1" if _yes(get(f), what) else ""
            qty = _number(get("opening_qty"), "the quantity", allow_negative=True) if "opening_qty" in fields else None
            if old is None:
                if qty is not None and qty < 0:
                    raise ValueError("the opening quantity can't be below 0")
                if qty:
                    form["opening_qty"] = f"{qty:g}"
                    form["is_inventoried"] = "1"     # a quantity means it's counted (the product form does the same)
                    if float(form.get("buy_price") or 0) <= 0:
                        raise ValueError("an opening quantity needs a cost, so the stock has a value: fill in the cost")
                elif "is_inventoried" not in form:   # no column: the product form's default (POS counts stock)
                    form["is_inventoried"] = "1" if product_key == "pos" else ""
        except ValueError as e:
            errs.append(str(e))
        if old is None:
            form.setdefault("is_sold", "1")
            form.setdefault("is_bought", "1")
            form.setdefault("active", "1")
            form.setdefault("is_inventoried", "")
            from .db import linked
            form.setdefault("income_account_id", str(linked(db, "default_income") or ""))
            form.setdefault("expense_account_id", str(linked(db, "cogs") or ""))
            form.setdefault("asset_account_id", str(linked(db, "inventory") or ""))
            form.setdefault("sale_tax_code_id", str(ctx.standard or ""))
            form.setdefault("purchase_tax_code_id", str(ctx.standard or ""))
            form.setdefault("reorder_level", "0")
        if errs:
            problems[n] = errs
        plan.append(dict(row=n, sku=sku, action=action, form=form, iid=old["id"] if old is not None else None,
                         name=form.get("name") or (old["name"] if old is not None else "")))
    if sub_note:
        notes.append("Riyeser doesn't have sub-categories yet, so a category like \"Drinks/Hot drinks\" is saved as "
                     "\"Hot drinks\".")
    if old_stock_note(plan, fields):
        notes.append("The quantity is only used for new products, as their opening stock. Products already here keep "
                     "their stock: change it with Adjust stock or a stocktake.")
    if not data:
        raise ValueError("There are no products in the file, only the headings.")
    return plan, problems, notes


def old_stock_note(plan, fields):
    return "opening_qty" in fields and any(p["action"] == "update" for p in plan)


def item_form(db, item):
    """An existing product as the product form would send it, so an import only changes the columns it has."""
    def money(c):
        return f"{(c or 0) / 100:.2f}"
    def num(v):
        return "" if v is None else f"{v:g}"
    keys = item.keys()
    get = lambda k: item[k] if k in keys else None   # noqa: E731
    return {"sku": item["sku"], "name": item["name"], "description": item["description"] or "",
            "is_sold": "1" if item["is_sold"] else "", "is_bought": "1" if item["is_bought"] else "",
            "is_inventoried": "1" if item["is_inventoried"] else "", "sell_price": money(item["sell_price"]),
            "buy_price": money(item["buy_price"]),
            "income_account_id": str(item["income_account_id"] or ""), "expense_account_id": str(item["expense_account_id"] or ""),
            "asset_account_id": str(item["asset_account_id"] or ""), "sale_tax_code_id": str(item["sale_tax_code_id"] or ""),
            "purchase_tax_code_id": str(item["purchase_tax_code_id"] or ""), "reorder_level": num(item["reorder_level"]),
            "active": "1" if item["active"] else "", "category": get("category") or "",
            "pos_favourite": "1" if get("pos_favourite") else "", "barcodes": get("barcodes") or "",
            "reorder_up_to": num(get("reorder_up_to")), "supplier_id": str(get("supplier_id") or ""),
            "supplier_code": get("supplier_code") or "", "item_type": get("item_type") or ""}


# ---------------------------------------------------------------- importing
def run(db, plan, problems):
    """Save every planned row in one transaction (the caller commits; any problem rolls it all back).
    Returns {"created": [...], "updated": [...], "skipped": [...]} of (row, sku, name)."""
    if problems:
        raise ImportProblem(problems)
    from .db import write_txn, audit
    from .views.inventory import save_item
    write_txn(db)
    from .categories import names
    known = {n.lower(): n for n in names(db)}     # read once: "coffee" still joins an existing "Coffee"
    out = {"created": [], "updated": [], "skipped": []}
    fails = {}
    for p in plan:
        if p["action"] == "skip":
            out["skipped"].append((p["row"], p["sku"], p["name"]))
            continue
        try:
            save_item(db, p["form"], p["iid"], check_barcodes=False, known_categories=known)
        except ValueError as e:              # PostingError is a ValueError too
            fails[p["row"]] = [str(e)]
            continue
        out["created" if p["action"] == "create" else "updated"].append((p["row"], p["sku"], p["name"]))
    if fails:
        raise ImportProblem(fails)
    audit(db, "import_products", f"{len(out['created'])} new, {len(out['updated'])} updated, {len(out['skipped'])} skipped")
    return out


# ---------------------------------------------------------------- the file waiting between the steps
def _table(db):
    db.execute("CREATE TABLE IF NOT EXISTS product_import_drafts (key TEXT PRIMARY KEY, text TEXT NOT NULL,"
               " filename TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')))")


def save_draft(db, text, filename=""):
    _table(db)
    db.execute("DELETE FROM product_import_drafts WHERE created_at < datetime('now', '-1 day')")
    key = secrets.token_hex(12)
    db.execute("INSERT INTO product_import_drafts (key, text, filename) VALUES (?,?,?)", (key, text, filename[:120]))
    return key


def load_draft(db, key):
    _table(db)
    r = db.execute("SELECT text, filename FROM product_import_drafts WHERE key=?", (key or "",)).fetchone()
    return (r["text"], r["filename"] or "") if r else (None, None)


def drop_draft(db, key):
    _table(db)
    db.execute("DELETE FROM product_import_drafts WHERE key=?", (key,))


# ---------------------------------------------------------------- export (the same columns, so it imports again)
def export_csv(db):
    taxes = {t["id"]: t["code"] for t in db.execute("SELECT id, code FROM tax_codes")}
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow([EXPORT_HEAD[c] for c in EXPORT_COLS])
    yn = lambda v: "yes" if v else "no"   # noqa: E731
    for i in db.execute("SELECT * FROM items ORDER BY sku COLLATE NOCASE"):
        keys = i.keys()
        if _col(i, "parent_id") or _col(i, "has_variants"):
            continue                          # variants have their own CSV (Import variants)
        w.writerow([i["sku"], i["name"], (i["category"] if "category" in keys else "") or "",
                    "|".join(b.strip() for b in ((i["barcodes"] if "barcodes" in keys else "") or "").split(",") if b.strip()),
                    f"{i['sell_price'] / 100:.2f}", f"{i['buy_price'] / 100:.2f}",
                    taxes.get(i["sale_tax_code_id"], ""), f"{i['qty_on_hand']:g}" if i["is_inventoried"] else "",
                    f"{i['reorder_level']:g}", i["description"] or "", yn(i["active"]), yn(i["is_sold"]),
                    yn(i["is_bought"]), yn(i["is_inventoried"])])
    return out.getvalue()


def mapping_from_form(form, ncols):
    """The column choices sent by the matching step: {index: field}."""
    out = {}
    for i in range(ncols):
        v = (form.get(f"col{i}") or "").strip()
        if v in FIELDS or v == "ignore":
            out[i] = v
    return out


def dumps(mapping):
    return json.dumps({str(k): v for k, v in mapping.items()})
