"""POS in several shops (branches), step 1: head office's products go out to every branch.

Owner, 3-5 Dec 2026: tills in several shops linked back to one set of books, without a server of the business's own;
each branch is US$15 a month, like an extra till. Every shop keeps its own company file on its own PC and works
offline; Riyeser Online passes the changes between them (Riyeser Central on each PC does the passing, as it does for
website orders: desktop/src/central/branch-sync.js).

    This PC is   ""        not using branches (the default: nothing here changes anything)
                 "head"    head office: its products are published for the branches
                 "branch"  a branch: products come from head office

Step 1 (this module): products. Head office's sold products (name, price before tax, codes, barcodes, category, tax
code, kind and variants) are published; each branch brings its own products up to date from them. Matched by head
office's id for the product (items.head_key), the first time by the same SKU, so a branch that already had products
isn't doubled up. Stock is never touched: what's on the shelf stays each branch's own, and so do cost prices,
accounts and reorder levels. A product head office stops selling is made inactive at the branches (never deleted:
its past sales keep it). A branch's own products that head office doesn't have are left alone.
Later steps: branch sales back to head office's books (2), head office screens for branch stock and sales (3),
live till status (4).
"""
import json

from .db import audit, linked, write_txn

ROLES = {"": "Not using branches", "head": "Head office", "branch": "A branch"}
KINDS = ("stock", "service", "non_stock")


def ensure_schema(db):
    if "head_key" not in {r["name"] for r in db.execute("PRAGMA table_info(items)")}:
        db.execute("ALTER TABLE items ADD COLUMN head_key TEXT")   # a branch: head office's id for this product
    db.execute("CREATE UNIQUE INDEX IF NOT EXISTS items_head_key ON items(head_key) WHERE head_key IS NOT NULL")
    db.execute("CREATE TABLE IF NOT EXISTS pos_branch_state (key TEXT PRIMARY KEY, value TEXT)")


def _get(db, key, default=None):
    r = db.execute("SELECT value FROM pos_branch_state WHERE key=?", (key,)).fetchone()
    if not r:
        return default
    try:
        return json.loads(r["value"])
    except ValueError:
        return default


def _set(db, key, value):
    db.execute("INSERT INTO pos_branch_state (key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
               (key, json.dumps(value)))


def role(db):
    r = _get(db, "role", "")
    return r if r in ROLES else ""


def set_role(db, value, branch_name=""):
    if value not in ROLES:
        raise ValueError("Choose head office, a branch, or not using branches.")
    _set(db, "role", value)
    _set(db, "branch_name", (branch_name or "").strip()[:60])
    audit(db, "Branches", f"This PC's POS is now: {ROLES[value]}" + (f" ({branch_name.strip()[:60]})" if value == "branch" and branch_name.strip() else ""))


def state(db):
    """What the Branches page and Central need: role, branch name, the last publish or update."""
    return dict(role=role(db), role_label=ROLES[role(db)], branch_name=_get(db, "branch_name", "") or "",
                last=_get(db, "last", None), cursor=_get(db, "cursor", None))


def _kind(it):
    if not it["is_inventoried"]:
        return "non_stock" if it["is_bought"] else "service"
    return "stock"


# ---------------------------------------------------------------- head office: what goes out
def products(db):
    """Head office: every product sold at the till (also inactive ones, so the branches stop selling them too)."""
    codes = {r["id"]: (r["code"], r["rate"]) for r in db.execute("SELECT id, code, rate FROM tax_codes")}
    rows = db.execute("SELECT * FROM items WHERE is_sold=1 ORDER BY id").fetchall()
    keys = {r["id"]: f"i{r['id']}" for r in rows}
    cols = rows[0].keys() if rows else []
    out = []
    for it in rows:
        code, rate = codes.get(it["sale_tax_code_id"], (None, None))
        extra = {}
        if "parent_id" in cols and it["parent_id"]:
            extra["parent_key"] = keys.get(it["parent_id"]) or f"i{it['parent_id']}"
            if it["variant_values"]:
                extra["values"] = _json(it["variant_values"])
        if "has_variants" in cols and it["has_variants"]:
            extra["has_variants"] = True
            if it["variant_options"]:
                extra["options"] = _json(it["variant_options"])
        out.append(dict(key=keys[it["id"]], sku=(it["sku"] or "")[:64], barcodes=(it["barcodes"] or "")[:600] or None,
                        name=(it["name"] or "")[:200], category=((it["category"] or "")[:80] or None) if "category" in cols else None,
                        price=(it["sell_price"] or 0) / 100, tax_code=code, tax_rate=rate, kind=_kind(it),
                        extra=extra or None, active=bool(it["active"])))
    return out


def _json(v):
    try:
        return json.loads(v)
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------- a branch: bringing its products up to date
def apply(db, items, cursor=None):
    """A branch: head office's changed products, in order. Returns {added, updated, stopped, unchanged, skipped}.

    One transaction; the cursor (where Central got to) is saved with it, so a crash never applies half and never
    skips anything. Parents before variants, whatever order they came in."""
    if role(db) != "branch":
        raise PermissionError("This PC's POS isn't set up as a branch (Setup → Branches).")
    write_txn(db)
    tax_by_code = {r["code"].lower(): r["id"] for r in db.execute("SELECT id, code FROM tax_codes WHERE active=1")}
    tax_by_rate = {}
    for r in db.execute("SELECT id, rate FROM tax_codes WHERE active=1 AND kind IN ('gst','gst_free') ORDER BY id"):
        tax_by_rate.setdefault(round(r["rate"] or 0, 3), r["id"])
    acct = dict(income=linked(db, "default_income"), cogs=linked(db, "cogs"), inventory=linked(db, "inventory"))
    has_cat = "category" in {r["name"] for r in db.execute("PRAGMA table_info(items)")}
    n = dict(added=0, updated=0, stopped=0, unchanged=0, skipped=[])
    items = sorted([i for i in items or [] if isinstance(i, dict)], key=lambda i: bool((i.get("extra") or {}).get("parent_key")))
    for it in items:
        key = str(it.get("key") or "")[:80]
        name = str(it.get("name") or "").strip()[:200]
        sku = str(it.get("sku") or "").strip()[:64] or key
        if not key or not name:
            n["skipped"].append(dict(key=key, why="no id or name"))
            continue
        try:
            price = int(round(float(it.get("price") or 0) * 100))
        except (TypeError, ValueError):
            n["skipped"].append(dict(key=key, sku=sku, why="the price isn't a number"))
            continue
        tax = tax_by_code.get(str(it.get("tax_code") or "").lower())
        if tax is None and it.get("tax_rate") is not None:
            try:
                tax = tax_by_rate.get(round(float(it["tax_rate"]), 3))
            except (TypeError, ValueError):
                tax = None
        extra = it.get("extra") if isinstance(it.get("extra"), dict) else {}
        parent = None
        if extra.get("parent_key"):
            p = db.execute("SELECT id FROM items WHERE head_key=?", (str(extra["parent_key"]),)).fetchone()
            parent = p["id"] if p else None
        active = 1 if it.get("active", True) else 0
        codes = _own_barcodes(db, it.get("barcodes"), key)
        cur = db.execute("SELECT * FROM items WHERE head_key=?", (key,)).fetchone()
        if not cur:   # the first time: the branch's own product with the same SKU (not already from head office)
            cur = db.execute("SELECT * FROM items WHERE sku=? COLLATE NOCASE AND head_key IS NULL", (sku,)).fetchone()
        if cur:
            # the SKU head office uses, unless another of the branch's products has it
            clash = db.execute("SELECT 1 FROM items WHERE sku=? COLLATE NOCASE AND id<>?", (sku, cur["id"])).fetchone()
            new = dict(sku=cur["sku"] if clash else sku, name=name, sell_price=price, sale_tax_code_id=tax if tax is not None else cur["sale_tax_code_id"],
                       active=active, barcodes=codes, head_key=key)
            if has_cat:
                new["category"] = (str(it.get("category") or "").strip()[:80] or None)
            if parent is not None:
                new["parent_id"] = parent
            if extra.get("values") is not None:
                new["variant_values"] = json.dumps(extra["values"])
            if extra.get("has_variants"):
                new["has_variants"] = 1
                if extra.get("options") is not None:
                    new["variant_options"] = json.dumps(extra["options"])
            changed = {k: v for k, v in new.items() if k in cur.keys() and cur[k] != v}
            if changed:
                db.execute(f"UPDATE items SET {', '.join(k + '=?' for k in changed)} WHERE id=?", (*changed.values(), cur["id"]))
                if "active" in changed and not active:
                    n["stopped"] += 1
                else:
                    n["updated"] += 1
            else:
                n["unchanged"] += 1
            continue
        if not active:
            n["unchanged"] += 1   # head office stopped selling something this branch never had
            continue
        if db.execute("SELECT 1 FROM items WHERE sku=? COLLATE NOCASE", (sku,)).fetchone():
            sku = f"{sku[:56]}-{key[-6:]}"
        kind = it.get("kind") if it.get("kind") in KINDS else "stock"
        inv = 1 if kind == "stock" else 0
        iid = db.execute("INSERT INTO items (sku, name, is_sold, is_bought, is_inventoried, sell_price, buy_price,"
                         " income_account_id, expense_account_id, asset_account_id, sale_tax_code_id, active, head_key)"
                         " VALUES (?,?,1,?,?,?,0,?,?,?,?,1,?)",
                         (sku, name, 0 if kind == "service" else 1, inv, price, acct["income"], acct["cogs"],
                          acct["inventory"] if inv else None, tax, key)).lastrowid
        sets = dict(barcodes=codes)
        if has_cat:
            sets["category"] = str(it.get("category") or "").strip()[:80] or None
        if parent is not None:
            sets["parent_id"] = parent
            if extra.get("values") is not None:
                sets["variant_values"] = json.dumps(extra["values"])
        if extra.get("has_variants"):
            sets["has_variants"] = 1
            if extra.get("options") is not None:
                sets["variant_options"] = json.dumps(extra["options"])
        db.execute(f"UPDATE items SET {', '.join(k + '=?' for k in sets)} WHERE id=?", (*sets.values(), iid))
        n["added"] += 1
    if cursor is not None:
        _set(db, "cursor", cursor)
    from datetime import datetime
    _set(db, "last", dict(at=datetime.now().isoformat(timespec="seconds"), added=n["added"], updated=n["updated"],
                          stopped=n["stopped"], skipped=len(n["skipped"])))
    if n["added"] or n["updated"] or n["stopped"]:
        audit(db, "Branches", f"Products from head office: {n['added']} added, {n['updated']} changed, {n['stopped']} stopped")
    db.commit()
    return n


def _own_barcodes(db, codes, key):
    """Head office's barcodes, less any that already belong to another of this branch's products (a barcode belongs
    to one product only, POS-05)."""
    out = []
    for c in dict.fromkeys(x.strip() for x in str(codes or "").split(",") if x.strip()):
        clash = False
        for r in db.execute("SELECT head_key, barcodes FROM items WHERE barcodes IS NOT NULL AND (head_key IS NULL OR head_key<>?)", (key,)):
            if c.lower() in [b.strip().lower() for b in r["barcodes"].split(",")]:
                clash = True
                break
        if not clash:
            out.append(c[:64])
    return ",".join(out)[:600] or None


def published(db, result):
    """Head office: what the last publish did (Central reports it)."""
    from datetime import datetime
    _set(db, "last", dict(at=datetime.now().isoformat(timespec="seconds"), **{k: result.get(k) for k in ("products", "changed", "stopped")},
                          skipped=len(result.get("skipped") or [])))
    db.commit()
