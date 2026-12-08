"""Inventory: stock items, item maintenance, stock adjustments, movements."""
import base64
import binascii

from flask import Blueprint, render_template, request, redirect, url_for, flash, abort, g, Response

from ..db import get_db, to_cents, audit, linked
from ..biz_time import today_iso as _today
from .. import perms
from ..ledger import stock_adjust
from . import lookups, opt_int, opt_float, guarded, once

bp = Blueprint("inventory", __name__, url_prefix="/inventory")


@bp.app_template_global()
def sees_admin_fields():
    """Cost, supplier, reorder levels and accounts on product pages: administrators only (riyeser/product_admin.py)."""
    from ..product_admin import sees_admin_fields as _sees
    try:
        return _sees()
    except Exception:  # noqa: BLE001
        return False


def items_spec(categories, admin=True):
    from ..listing import ListSpec, Col, Choice
    cols = [Col("sku", "SKU", "code"), Col("name", "Name"), Col("category", "Category"), Col("type", "Type"),
            Col("qty_on_hand", "On hand", "num", sql="CASE WHEN is_inventoried THEN qty_on_hand END")]
    if admin:   # 2.13.0: what a product cost is for administrators only (riyeser/product_admin.py)
        cols.append(Col("avg_cost", "Avg cost", "num", sql="CASE WHEN is_inventoried THEN avg_cost END"))
    cols.append(Col("sell_price", "Sell price", "num"))
    if admin:
        cols.append(Col("value", "Value", "num"))
    return ListSpec("items", cols,
        sort="sku", search=("sku", "name", "category", "barcodes", "description"), search_hint="SKU, name, category or barcode",
        lead="active DESC", tiebreak="sku", noun="items", choices=[
            Choice("cat", "Category", [(c, c) for c in categories] + [("-", "(No category)")],
                   where=lambda v, t: (" AND COALESCE(category,'')=''", []) if v == "-" else (" AND category=?", [v])),
            Choice("type", "Type", [("Stock", "Stock"), ("Non-stock", "Non-stock")]),
            Choice("st", "Status", [("active", "Active"), ("inactive", "Inactive"), ("reorder", "At or below reorder level")],
                   where={"active": (" AND active=1", []), "inactive": (" AND active=0", []),
                          "reorder": (" AND is_inventoried=1 AND qty_on_hand<=reorder_level", [])})])


@bp.route("/")
def index():
    db = get_db()
    from ..listing import from_request
    cats = [r[0] for r in db.execute("SELECT DISTINCT category FROM items WHERE COALESCE(category,'')<>''"
                                     " ORDER BY category COLLATE NOCASE")]
    from ..product_admin import sees_admin_fields as admin
    lst = from_request(items_spec(cats, admin()))
    rows = lst.fetch(db, "SELECT *, CASE WHEN is_inventoried THEN 'Stock' ELSE 'Non-stock' END type,"
                         " CASE WHEN is_inventoried THEN qty_on_hand*avg_cost END value FROM items",
                     sums=("value",) if admin() else ())
    return render_template("inventory/index.html", rows=rows, q=lst.q, value=lst.sums.get("value") if admin() else None,
                           lst=lst, admin=admin())


@bp.route("/new", methods=["GET", "POST"])
@bp.route("/<int:iid>/edit", methods=["GET", "POST"])
def edit(iid=None):
    db = get_db()
    if request.method == "POST":
        return _save(iid)
    item = db.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone() if iid else None
    defaults = dict(income=linked(db, "default_income"), cogs=linked(db, "cogs"), asset=linked(db, "inventory"))
    from ..categories import names as _cat_names, groups as _cat_groups
    cats = _cat_names(db)
    has_photo = bool(iid and db.execute("SELECT 1 FROM item_photos WHERE item_id=?", (iid,)).fetchone())
    suppliers = db.execute("SELECT id, name FROM contacts WHERE kind='supplier' AND active=1 ORDER BY name").fetchall()
    vflags = None
    if item and item["has_variants"]:
        from .variants import _flags
        vflags = _flags(item)
    prefill = None if item else (request.args.get("barcode") or "").strip()[:64] or None  # "add a product" from a scan
    lk = lookups(db)
    from ..product_admin import ITEM_TYPES
    from ..stock_policy import mode as _neg_mode
    return render_template("inventory/edit.html", item=item, defaults=defaults, categories=cats, category_groups=_cat_groups(db),
                           has_photo=has_photo, neg_mode=_neg_mode(db), start_counting=bool(request.args.get("count")),
                           suppliers=suppliers, vflags=vflags, prefill_barcode=prefill, item_types=ITEM_TYPES, **lk,
                           **_account_choices(lk["accounts"], item, defaults))


# Each account box on the product form lists only the accounts that fit it (the owner: "a lot of items don't relate to
# sales"). An account the product already uses, or the default, always stays in its list, so nothing changes by itself.
# The inventory asset box lists stock accounts (asset accounts named Inventory or Stock), not debtors or equipment.
ACCOUNT_KINDS = {"income": ("income",),   # what the business sells: sales and services (not interest or other income)
                 "cost": ("cost_of_sales", "expense", "other_expense"),
                 "asset": ("asset",)}


def _account_choices(accounts, item, defaults):
    def pick(kind, keep):
        keep = {k for k in keep if k}
        def fits(a):
            if a["type"] not in ACCOUNT_KINDS[kind]:
                return False
            if kind == "asset":   # stock accounts only: not banks, debtors, vehicles or equipment
                return not a["is_bank"] and any(w in (a["name"] or "").lower() for w in ("inventor", "stock"))
            if kind == "income":  # what's sold: Sales and Services accounts (not freight collected or interest)
                return any(w in (a["name"] or "").lower() for w in ("sale", "service"))
            return True
        out = [a for a in accounts if a["id"] in keep or fits(a)]
        if kind == "income" and not any(a["id"] not in keep for a in out):   # accounts renamed: every income account
            out = [a for a in accounts if a["id"] in keep or a["type"] in ACCOUNT_KINDS[kind]]
        return out
    it = item or {}
    return dict(income_accounts=pick("income", (it["income_account_id"] if item else None, defaults["income"])),
                cost_accounts=pick("cost", (it["expense_account_id"] if item else None, defaults["cogs"])),
                asset_accounts=pick("asset", (it["asset_account_id"] if item else None, defaults["asset"])))


@guarded
def _save(iid):
    db = get_db()
    iid = save_item(db, request.form, iid)
    f = request.form
    if f.get("picker"):   # "+ New product" from an item list: hand the new product back to that list
        return render_template("inventory/picked.html", item=db.execute(
            "SELECT id, sku, name, sell_price, sale_tax_code_id, income_account_id, is_sold, active FROM items WHERE id=?", (iid,)).fetchone())
    flash(f"Item {db.execute('SELECT sku FROM items WHERE id=?', (iid,)).fetchone()['sku']} saved.", "ok")
    return redirect(url_for("inventory.view", iid=iid))


def save_item(db, f, iid=None, check_barcodes=True, known_categories=None):
    """Save the product form's fields (f: the form, or a dict with the same names) and return the product's id.
    The product form and "Import products" (riyeser/product_import.py) both save through here, so an import does
    exactly what typing the same values into the form does. check_barcodes=False: the caller already checked them.
    known_categories: {lower-case name: name} the caller keeps for many saves in a row (an import), instead of
    reading every category for each product."""
    if not f.get("sku", "").strip() or not f.get("name", "").strip():
        raise ValueError("SKU and name are required.")
    from ..product_admin import sees_admin_fields, ADMIN_COLUMNS
    if not sees_admin_fields():
        # 2.13.0: cost, supplier, reorder levels and accounts are for administrators only. Whatever is sent for them
        # is ignored: an existing product keeps its own, a new one starts from the business's defaults.
        old = db.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone() if iid else None
        f = f.copy()
        for k in ADMIN_COLUMNS + ("opening_qty", "opening_cost"):
            f.pop(k, None)
        if old:
            for k in ADMIN_COLUMNS:
                v = old[k]
                f[k] = "" if v is None else (f"{v / 100:.2f}" if k == "buy_price" else (f"{v:g}" if isinstance(v, float) else str(v)))
        else:
            f["income_account_id"] = str(linked(db, "default_income") or "")
            f["expense_account_id"] = str(linked(db, "cogs") or "")
            f["asset_account_id"] = str(linked(db, "inventory") or "")
            f["reorder_level"], f["buy_price"] = "0", "0"
    inv = 1 if f.get("is_inventoried") else 0
    if not iid and not inv and opt_float(f.get("opening_qty")):
        # owner, 7 Dec 2026: an opening quantity means the shop counts it, so counting turns on by itself (it used to
        # be saved as a non-stock product and the quantity dropped, then an error asked them to tick the box)
        inv = 1
    vals =(f["sku"].strip(), f["name"].strip(), f.get("description"), 1 if f.get("is_sold") else 0,
            1 if f.get("is_bought") else 0, inv, to_cents(f.get("sell_price")), to_cents(f.get("buy_price")),
            opt_int(f.get("income_account_id")), opt_int(f.get("expense_account_id")),
            opt_int(f.get("asset_account_id")) if inv else None, opt_int(f.get("sale_tax_code_id")),
            opt_int(f.get("purchase_tax_code_id")), opt_float(f.get("reorder_level")), 1 if f.get("active") else 0)
    other = db.execute("SELECT name FROM items WHERE sku=? COLLATE NOCASE AND id IS NOT ?", (vals[0], iid)).fetchone()
    if other:
        raise ValueError(f"SKU {vals[0]} is already used by {other['name']}.")  # M23
    if iid:
        old = db.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone()
        if old and old["is_inventoried"] and not inv and abs(old["qty_on_hand"]) > 1e-9:
            # S54: the stock value would vanish while the Inventory account keeps it
            raise ValueError(f"{old['sku']} has {old['qty_on_hand']:g} on hand. Stocktake it to 0 first, then untick "
                             f"\"Count this item's stock\".")
        db.execute("UPDATE items SET sku=?, name=?, description=?, is_sold=?, is_bought=?, is_inventoried=?,"
                   " sell_price=?, buy_price=?, income_account_id=?, expense_account_id=?, asset_account_id=?,"
                   " sale_tax_code_id=?, purchase_tax_code_id=?, reorder_level=?, active=? WHERE id=?", vals + (iid,))
    else:
        iid = db.execute("INSERT INTO items (sku, name, description, is_sold, is_bought, is_inventoried, sell_price,"
                         " buy_price, income_account_id, expense_account_id, asset_account_id, sale_tax_code_id,"
                         " purchase_tax_code_id, reorder_level, active) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                         vals).lastrowid
        oq = opt_float(f.get("opening_qty"))
        if inv and oq:
            stock_adjust(db, iid, f.get("opening_date") or __import__("datetime").date.today().isoformat(), oq,
                         to_cents(f.get("opening_cost") or f.get("buy_price")), "Opening stock",
                         account_id=linked(db, "historical_balancing"))
    codes = ",".join(dict.fromkeys(c.strip() for c in (f.get("barcodes") or "").replace("\n", ",").split(",") if c.strip()))
    from .variants import _barcode_owner
    for c in (codes.split(",") if codes and check_barcodes else []):      # 2.13.0 (POS-05): a barcode belongs to one product only
        other = _barcode_owner(db, c, iid or 0)
        if other:
            raise ValueError(f"Barcode {c} is already on {other}. Each barcode must belong to one product.")
    cat = " ".join((f.get("category") or "").split()) or None
    if cat:
        from ..categories import _existing, remember
        if known_categories is not None:
            cat = known_categories.setdefault(cat.lower(), cat[:40])
        else:
            same = _existing(db, cat)
            cat = same["name"] if same else cat[:40]   # "coffee" joins the existing "Coffee" instead of making a second tab
        remember(db, cat)
    db.execute("UPDATE items SET category=?, pos_favourite=?, barcodes=? WHERE id=?",
               (cat, 1 if f.get("pos_favourite") else 0, codes or None, iid))
    _save_negative(db, iid, f)
    up_to = opt_float(f.get("reorder_up_to"))
    if up_to is not None and up_to < 0:
        raise ValueError("\"Reorder up to\" can't be below 0.")
    item_type = (f.get("item_type") or "").strip()
    from ..product_admin import ITEM_TYPES
    db.execute("UPDATE items SET reorder_up_to=?, supplier_id=?, supplier_code=?, item_type=? WHERE id=?",
               (up_to or None, opt_int(f.get("supplier_id")), (f.get("supplier_code") or "").strip()[:40] or None,
                item_type if item_type in ITEM_TYPES and item_type else None, iid))
    from .variants import propagate
    propagate(db, iid)  # a product with variants: they follow its category, accounts, tax and name
    _save_photo(db, iid, f)
    audit(db, "save_item", vals[0])
    return iid


PHOTO_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_PHOTO = 1_500_000  # bytes, after the browser has shrunk it


def _save_negative(db, iid, f):
    """Selling below zero (2.13.0, riyeser/stock_policy.py): only an administrator changes it."""
    if g.user["role"] != "admin" or "allow_negative_shown" not in f:
        return
    # owner, 7 Dec 2026: a plain yes/no. It's stored as before: NULL follows the business setting, 1/0 overrides it.
    # A product that already says the same as the tick keeps what it has; otherwise the same as the business setting
    # is saved as "follow the business", and only a difference is saved as an override.
    from ..stock_policy import mode
    want = bool(f.get("allow_negative"))
    old = db.execute("SELECT allow_negative FROM items WHERE id=?", (iid,)).fetchone()[0]
    if old is not None and bool(old) == want:
        v = old
    else:
        v = None if want == (mode(db) == "allow") else (1 if want else 0)
    db.execute("UPDATE items SET allow_negative=?, block_oversell=? WHERE id=?", (v, 1 if v == 0 else 0, iid))
    if old != v:
        audit(db, "stock_negative_item", f"item {iid}: {old} -> {v}")


def _save_photo(db, iid, f):
    """Store the POS photo sent as a data URL (the form shrinks it first)."""
    if f.get("photo_remove"):
        db.execute("DELETE FROM item_photos WHERE item_id=?", (iid,))
    raw = f.get("photo_data") or ""
    if not raw:
        return
    try:
        head, b64 = raw.split(",", 1)
        mime = head[5:].split(";", 1)[0]
        data = base64.b64decode(b64, validate=True)
    except (ValueError, binascii.Error):
        raise ValueError("That photo couldn't be read. Try a JPG or PNG.")
    if mime not in PHOTO_TYPES or not data:
        raise ValueError("Photos must be JPG, PNG or WebP.")
    if len(data) > MAX_PHOTO:
        raise ValueError("That photo is too large. Try a smaller one.")
    db.execute("INSERT OR REPLACE INTO item_photos (item_id, mime, data, updated_at)"
               " VALUES (?,?,?,datetime('now','localtime'))", (iid, mime, data))


@bp.route("/categories", methods=["GET", "POST"])
def categories():
    """Product categories (the till's tabs): add, rename, and remove (moving its products to another one)."""
    db = get_db()
    from .. import categories as cats
    if request.method == "POST":
        return _save_category()
    return render_template("inventory/categories.html", rows=cats.all_categories(db), colours=cats.COLOURS)


@guarded
def _save_category():
    db = get_db()
    from .. import categories as cats
    f, act = request.form, request.form.get("action")
    if act == "add":
        n = cats.add(db, f.get("name"))
        if (f.get("parent") or "").strip():   # added straight under a main category
            cats.set_parent(db, n, f.get("parent"))
        audit(db, "category_add", n + (f" (under {f.get('parent')})" if f.get("parent") else ""))
        flash(f"Category {n} added. Choose it on a product to put that product on the tab.", "ok")
    elif act == "rename":
        n = cats.rename(db, f.get("old"), f.get("name"))
        audit(db, "category_rename", f"{f.get('old')} -> {n}")
        flash(f"Renamed to {n}. Its products and the till's tab use the new name.", "ok")
    elif act == "move":   # one place up or down on the till (the buttons; drag and drop sends "order")
        cats.move(db, f.get("old"), -1 if f.get("dir") == "up" else 1)
        audit(db, "category_order", f"{f.get('old')} {f.get('dir')}")
    elif act == "order":
        cats.set_order(db, [n for n in (f.get("order") or "").split("\n") if n.strip()])
        audit(db, "category_order", (f.get("order") or "").replace("\n", ", ")[:200])
    elif act == "color":
        cats.set_color(db, f.get("old"), f.get("color"))
        audit(db, "category_color", f"{f.get('old')} {f.get('color') or 'automatic'}")
        flash(f"{f.get('old')}'s colour on the till is saved.", "ok")
    elif act == "parent":
        p = cats.set_parent(db, f.get("old"), f.get("parent"))
        audit(db, "category_parent", f"{f.get('old')} -> {p or 'main'}")
        flash(f"{f.get('old')} is now under {p}." if p else f"{f.get('old')} is now a main category.", "ok")
    elif act == "remove":
        moved, to = cats.remove(db, f.get("old"), f.get("move_to") or None, f.get("children_to") or None)
        audit(db, "category_remove", f"{f.get('old')} -> {to or '-'} ({moved} products)")
        flash(f"Category {f.get('old')} removed." + (f" {moved} product{'s' if moved != 1 else ''} moved to {to}." if moved else ""), "ok")
    else:
        abort(400)
    return redirect(url_for("inventory.categories"))


@bp.route("/categories/sort", methods=["GET", "POST"])
def categories_sort():
    """The order of one category's products on the till: drag them (or Up/Down), A to Z, or Reset (by name)."""
    db = get_db()
    from .. import categories as cats
    name = request.values.get("c", "")
    c = next((x for x in cats.all_categories(db) if x["name"].lower() == name.strip().lower()), None)
    if not c:
        abort(404)
    if request.method == "POST":
        return _save_item_order(c["name"])
    return render_template("inventory/categories_sort.html", cat=c, rows=cats.items_in(db, c["name"]))


@guarded
def _save_item_order(name):
    db = get_db()
    from .. import categories as cats
    if request.form.get("action") == "reset":
        cats.reset_item_order(db, name)
        audit(db, "category_items_order", f"{name} reset")
        flash(f"{name}'s products are back in A to Z order on the till.", "ok")
    else:
        cats.set_item_order(db, name, (request.form.get("ids") or "").split(","))
        audit(db, "category_items_order", name)
        flash(f"The order of {name}'s products on the till is saved.", "ok")
    return redirect(url_for("inventory.categories_sort", c=name))


@bp.route("/<int:iid>")
def view(iid):
    db = get_db()
    item = db.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone()
    if not item:
        abort(404)
    moves = db.execute("SELECT * FROM stock_movements WHERE item_id=? ORDER BY date DESC, id DESC", (iid,)).fetchall()
    sales = db.execute("SELECT COALESCE(SUM(l.qty),0) q, COALESCE(SUM(l.net_amount),0) v FROM document_lines l"
                       " JOIN documents d ON d.id=l.document_id WHERE l.item_id=? AND d.side='sale'"
                       " AND d.status IN ('open','paid')", (iid,)).fetchone()
    from ..stock_ledger import ADJUST_REASONS, KINDS, kind_of
    moves = [dict(m, kind_name=KINDS[kind_of(m)]) for m in moves[:20]]
    return render_template("inventory/view.html", item=item, moves=moves, sales=sales, reasons=ADJUST_REASONS,
                           **lookups(db))


@bp.route("/<int:iid>/ledger")
def ledger(iid):
    """The product's stock ledger: every movement with its kind, signed quantity, reference, who and the running
    balance, filtered by dates, kind and location; as CSV too; and whether it adds up to the on hand figure."""
    db = get_db()
    from .. import stock_ledger as SL, stock_csv as SC
    from ..locations import several, stores
    item = db.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone() or abort(404)
    a = request.args
    kind = a.get("kind") if a.get("kind") in SL.KINDS else None
    locs = stores(db) if several(db) else []
    loc = opt_int(a.get("loc")) if locs else None
    rows, summary = SL.ledger(db, iid, a.get("start") or None, a.get("end") or None, kind, loc)
    if a.get("format") == "csv":
        return Response(SC.write(["Date", "Kind", "Qty", "Balance", "Reference", "Details", "Who", "Location"],
                                 [[r["date"], r["kind_name"], r["qty"], r["balance"], r["reference"], r["memo"],
                                   r["who"], r["location"]] for r in rows]), mimetype="text/csv",
                        headers={"Content-Disposition": f"attachment; filename=stock-ledger-{item['sku']}.csv"})
    return render_template("inventory/ledger.html", item=item, rows=rows, s=summary, kinds=SL.KINDS, kind=kind,
                           locations=locs, loc=loc, start=a.get("start") or "", end=a.get("end") or "")


@bp.route("/<int:iid>/adjust", methods=["GET", "POST"])
def adjust(iid):
    """Adjust stock (POS back office, 8 Dec 2026: Stock → Adjust opens over the list). GET shows the form."""
    if request.method == "POST":
        return _adjust(iid)
    db = get_db()
    item = db.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone() or abort(404)
    from ..stock_ledger import ADJUST_REASONS
    return render_template("inventory/adjust.html", item=item, reasons=ADJUST_REASONS, **lookups(db))


@guarded
def _adjust(iid):
    f = request.form
    qty = opt_float(f.get("qty"))
    if not qty:
        raise ValueError("Enter a quantity change (e.g. -2 or 5).")
    from ..product_admin import sees_admin_fields
    from ..stock_ledger import ADJUST_REASONS
    cost = to_cents(f["unit_cost"]) if f.get("unit_cost") and sees_admin_fields() else None   # else at average cost
    why = f.get("reason") if f.get("reason") in ADJUST_REASONS else None   # 9 Dec 2026: a reason, as the ledger shows it
    memo = (f.get("memo") or "").strip()
    memo = f"{why}: {memo}" if why and memo else (why or memo or "Inventory adjustment")
    stock_adjust(get_db(), iid, f.get("date") or _today(get_db()), qty, cost, memo, account_id=opt_int(f.get("account_id")))
    flash("Stock adjusted.", "ok")
    if f.get("back") == "stock":
        return redirect(url_for("inventory.stock"))
    return redirect(url_for("inventory.view", iid=iid))


# ---------------------------------------------------------------- Stock (POS back office, 8 Dec 2026)
# From the reference POS: one stock list with two tabs, Stock levels and Movement history. Riyeser keeps its low stock
# filter, per-product history and Order. Products (the catalogue) stays on inventory.index.
def stock_spec(categories, admin=True):
    from ..listing import ListSpec, Col, Choice
    cols = [Col("sku", "SKU", "code"), Col("name", "Name"), Col("category", "Category"),
            Col("qty_on_hand", "On hand", "num"), Col("reorder_level", "Reorder at", "num")]
    if admin:
        cols += [Col("avg_cost", "Avg cost", "num"), Col("value", "Value", "num")]
    return ListSpec("stock", cols, sort="name", search=("sku", "name", "category", "barcodes"),
        search_hint="SKU, name or barcode", tiebreak="sku", noun="stocked items", choices=[
            Choice("cat", "Category", [(c, c) for c in categories] + [("-", "(No category)")],
                   where=lambda v, t: (" AND COALESCE(category,'')=''", []) if v == "-" else (" AND category=?", [v])),
            Choice("lvl", "Stock", [("low", "Low stock"), ("out", "Out of stock"), ("in", "In stock")],
                   where={"low": (" AND reorder_level>0 AND qty_on_hand<=reorder_level", []),
                          "out": (" AND qty_on_hand<=0", []), "in": (" AND qty_on_hand>0", [])})])


@bp.route("/stock")
def stock():
    db = get_db()
    from ..listing import from_request
    from ..product_admin import sees_admin_fields as admin
    tab = "moves" if request.args.get("tab") == "moves" else "levels"
    counts = db.execute("SELECT COUNT(*) n, SUM(reorder_level>0 AND qty_on_hand<=reorder_level) low,"
                        " SUM(qty_on_hand<=0) out_, SUM(qty_on_hand*avg_cost) value FROM items"
                        " WHERE is_inventoried=1 AND active=1").fetchone()
    ctx = dict(tab=tab, counts=counts, admin=admin())
    if tab == "levels":
        cats = [r[0] for r in db.execute("SELECT DISTINCT category FROM items WHERE is_inventoried=1 AND active=1"
                                         " AND COALESCE(category,'')<>'' ORDER BY category COLLATE NOCASE")]
        lst = from_request(stock_spec(cats, admin()))
        rows = lst.fetch(db, "SELECT *, qty_on_hand*avg_cost value FROM items WHERE is_inventoried=1 AND active=1")
        ctx.update(lst=lst, rows=rows)
    else:
        ctx.update(_movements(db))
    return render_template("inventory/stock.html", **ctx)


def _movements(db, limit=300):
    """Every product's stock movements, newest first, by kind, dates and search (the reference POS's Movement history)."""
    from .. import stock_ledger as SL
    a = request.args
    kind = a.get("kind") if a.get("kind") in SL.KINDS else ""
    q, start, end = (a.get("q") or "").strip(), a.get("from") or "", a.get("to") or ""
    sql, args = ("SELECT m.*, i.name, i.sku FROM stock_movements m JOIN items i ON i.id=m.item_id WHERE 1=1", [])
    if start:
        sql += " AND m.date>=?"; args.append(start)
    if end:
        sql += " AND m.date<=?"; args.append(end)
    if q:
        sql += " AND (i.name LIKE ? OR i.sku LIKE ? OR COALESCE(m.memo,'') LIKE ?)"; args += [f"%{q}%"] * 3
    who = SL._who(db)
    out = []
    for m in db.execute(sql + " ORDER BY m.date DESC, m.id DESC LIMIT 3000", args):
        k = SL.kind_of(m)
        if kind and k != kind:
            continue
        out.append(dict(date=m["date"], name=m["name"], sku=m["sku"], item_id=m["item_id"], kind=k,
                        kind_name=SL.KINDS[k], qty=m["qty"], memo=m["memo"] or "", who=who(m)))
        if len(out) >= limit:
            break
    return dict(moves=out, kinds=SL.KINDS, kind=kind, q=q, start=start, end=end, limit=limit)


@bp.route("/count", methods=["GET", "POST"])
def count():
    """Stocktake: a count at one location (with more than one, chosen at the top). Opening the page starts the count:
    what's there now is remembered, so sales during the count still count (riyeser/stocktake.py).
    Owner, 9 Dec 2026: count by category (with its sub-categories), keep the counts as a draft, download the count
    sheet as CSV or print it, and upload the counts, "so staff can do a physical count without having to close off
    pos"."""
    db = get_db()
    from .. import locations as LOC, stocktake as ST, stock_csv as SC, categories as CAT
    if request.args.get("template"):
        name, text = SC.template("count")
        return Response("" + text, mimetype="text/csv", headers={"Content-Disposition": f"attachment; filename={name}"})
    locs = LOC.stores(db) if LOC.several(db) else []
    loc = LOC.store_id(db, opt_int(request.values.get("loc"))) if locs else None
    picked = [c for c in request.values.getlist("c") if c.strip()]
    items = _count_items(db, picked)
    if request.method == "POST":
        return _save_count(items, loc, picked)
    st = ST.start(db, loc, g.user)
    db.commit()
    items = [dict(i, qty_on_hand=ST.expected(db, st, i["id"])) for i in items]
    saved = ST.drafted(db, st["id"])
    counts = {k: v[0] for k, v in saved.items()}
    reasons = {k: v[1] for k, v in saved.items() if v[1] and v[1] != "Count difference"}
    fmt = request.args.get("format")
    if fmt == "csv":
        return Response(SC.write(SC.COUNT_HEAD, SC.count_rows(items, counts, reasons)), mimetype="text/csv",
                        headers={"Content-Disposition": f"attachment; filename=stocktake-{st['id']}.csv"})
    if fmt == "print":
        return render_template("inventory/count_print.html", items=items, st=st, picked=picked, counts=counts,
                               blank=request.args.get("blank") == "1",
                               loc_name=LOC.name_of(db, loc) if loc else None)
    return render_template("inventory/count.html", items=items, locations=locs, loc=loc, st=st, reasons=ST.REASONS,
                           can_approve=perms.can("stock", perms.FULL), picked=picked, cat_groups=CAT.groups(db),
                           counts=counts, saved_reasons=reasons,
                           waiting=db.execute("SELECT COUNT(*) FROM stocktakes WHERE status='submitted'").fetchone()[0],
                           loc_name=LOC.name_of(db, loc) if loc else None, **lookups(db))


def _count_items(db, picked):
    """The products on this count: every stocked product, or those in the chosen categories (and sub-categories)."""
    from .. import categories as CAT
    items = db.execute("SELECT * FROM items WHERE is_inventoried=1 AND active=1 ORDER BY sku").fetchall()
    if not picked:
        return items
    cats = set()
    for c in picked:
        cats |= CAT.descendants(db, c)
    return [i for i in items if (i["category"] or "").strip().lower() in cats]


def _count_url(loc, picked, **kw):
    return url_for("inventory.count", loc=loc or None, c=picked or None, **kw)


@guarded
@once
def _save_count(items, loc=None, picked=()):
    db = get_db()
    from .. import locations as LOC, stocktake as ST
    f = request.form
    sid = opt_int(f.get("stocktake_id"))
    st = ST.get(db, sid) if sid else None
    if st and st["status"] != "counting":
        raise ValueError("This count has already been sent. Open Stocktake again to start a new one.")
    if st and st["location_id"] != LOC.resolve(db, loc):
        raise ValueError("This count was started at another location. Open Stocktake again.")
    if not st:
        st = ST.start(db, loc, g.user)      # (no count started on screen: it starts now)
    counts, reasons = {}, {}
    for it in items:
        v = f.get(f"count_{it['id']}", "").strip()
        if v == "":
            continue
        try:
            counted = float(v)
        except ValueError:
            raise ValueError(f"Count for {it['sku']} must be a number.")  # M14
        if counted < 0:
            raise ValueError(f"{it['sku']}: a count can't be below 0.")  # F13
        counts[it["id"]] = counted
        reasons[it["id"]] = f.get(f"reason_{it['id']}")
    if f.get("draft"):
        n = ST.save_draft(db, st["id"], counts, reasons)
        flash(f"Saved: {n} count{'' if n == 1 else 's'} so far. Come back to Stocktake to carry on; nothing in stock"
              " changes until you finish." if n else "Nothing typed yet, so nothing was saved.", "ok")
        return redirect(_count_url(loc, list(picked)))
    for iid, (c, why) in {k: v for k, v in ST.drafted(db, st["id"]).items() if k not in counts}.items():
        counts[iid], reasons[iid] = c, why     # counts saved earlier (or uploaded) and not typed over
    ST.submit(db, st["id"], counts, g.user, scope=f.get("scope") or "partial", day=f.get("date") or _today(db),
              reasons=reasons, required_ids=[i["id"] for i in items] if picked else None)
    if perms.can("stock", perms.FULL):
        n = ST.approve(db, st["id"], g.user)
        flash(f"Stocktake posted: {n} adjustments." if n else "Stocktake done: every count matched.", "ok")
        return redirect(url_for("inventory.index"))
    flash("Stocktake sent for approval. The stock changes once someone with Full access to Stock approves it.", "ok")
    return redirect(url_for("inventory.stocktake_view", sid=st["id"]))


@bp.route("/count/upload", methods=["POST"])
@guarded
def count_upload():
    """Counts from a CSV (the count sheet filled in, or the template): checked row by row; if any row has a problem
    nothing is saved and the rows are named. Good counts go into the open count as a draft to check and finish."""
    db = get_db()
    from .. import locations as LOC, stocktake as ST, stock_csv as SC
    locs = LOC.stores(db) if LOC.several(db) else []
    loc = LOC.store_id(db, opt_int(request.form.get("loc"))) if locs else None
    picked = [c for c in request.form.getlist("c") if c.strip()]
    items = _count_items(db, picked)
    f = request.files.get("file")
    text = f.read().decode("utf-8-sig", "replace") if f and f.filename else ""
    try:
        got = SC.check_counts(db, text, {i["id"] for i in items})
    except ValueError as e:
        flash(f"Nothing was loaded. {e}", "error")
        return redirect(_count_url(loc, picked))
    st = ST.start(db, loc, g.user)
    n = ST.save_draft(db, st["id"], {k: v[0] for k, v in got.items()}, {k: v[1] for k, v in got.items()})
    flash(f"{n} count{'' if n == 1 else 's'} loaded from the file. Check them below, then finish the stocktake.", "ok")
    return redirect(_count_url(loc, picked))


@bp.route("/stocktakes")
def stocktakes():
    db = get_db()
    from .. import stocktake as ST
    rows = db.execute("SELECT s.*, l.name location, (SELECT COUNT(*) FROM stocktake_lines x WHERE x.stocktake_id=s.id)"
                      " n, (SELECT COALESCE(SUM(variance),0) FROM stocktake_lines x WHERE x.stocktake_id=s.id) var,"
                      " COALESCE(u.full_name, u.username) who FROM stocktakes s LEFT JOIN stock_locations l ON"
                      " l.id=s.location_id LEFT JOIN users u ON u.id=s.started_by WHERE s.status<>'counting' OR"
                      " EXISTS (SELECT 1 FROM stocktake_lines x WHERE x.stocktake_id=s.id) ORDER BY s.id DESC LIMIT 200"
                      ).fetchall()
    return render_template("inventory/stocktakes.html", rows=rows, status=ST.STATUS)


@bp.route("/stocktakes/<int:sid>")
def stocktake_view(sid):
    db = get_db()
    from .. import stocktake as ST
    st = ST.get(db, sid) or abort(404)
    users = {u["id"]: u["full_name"] or u["username"] for u in db.execute("SELECT id, full_name, username FROM users")}
    ls = [dict(l, now_there=None) for l in ST.lines(db, sid)]
    if st["status"] == "submitted":
        from .. import locations as LOC
        for l in ls:
            l["moved_since"] = ST.moved_since(db, st, l["item_id"])
            l["now_there"] = LOC.qty_at(db, l["item_id"], st["location_id"])
    return render_template("inventory/stocktake.html", st=st, lines=ls, status=ST.STATUS, users=users,
                           can_approve=perms.can("stock", perms.FULL))


@bp.route("/stocktakes/<int:sid>/approve", methods=["POST"])
@guarded
@once
def stocktake_approve(sid):
    from .. import stocktake as ST
    n = ST.approve(get_db(), sid, g.user)
    flash(f"Stocktake approved: {n} adjustments posted." if n else "Stocktake approved: every count matched.", "ok")
    return redirect(url_for("inventory.stocktake_view", sid=sid))


@bp.route("/stocktakes/<int:sid>/cancel", methods=["POST"])
@guarded
@once
def stocktake_cancel(sid):
    from .. import stocktake as ST
    ST.cancel(get_db(), sid, g.user)
    flash("Stocktake cancelled. Nothing changed.", "ok")
    return redirect(url_for("inventory.stocktakes"))


from . import reorder  # noqa: E402,F401  (low stock and reordering: its routes are on this blueprint)
from . import stock_locations  # noqa: E402,F401  (locations, transfers)
from . import variants  # noqa: E402,F401  (product variants: options, combinations, CSV)
from . import labels  # noqa: E402,F401  (2.13.0: barcodes for products and printable labels)


# ------------------------------------------------------------ Import and export products (CSV)
# Owner, 7 Dec 2026 (from the Aronium comparison): a new shop shouldn't have to type every product. Products ->
# Import products: upload or paste a CSV, match the columns, check the preview, import (riyeser/product_import.py).
# Administrators only: an import sets costs, accounts and opening stock, which are administrators' fields.
def _import_allowed():
    from ..product_admin import sees_admin_fields as admin
    if not admin():
        abort(403, "Only an administrator can import or export products.")


@bp.route("/import", methods=["GET", "POST"])
def import_products():
    _import_allowed()
    if request.method == "POST":
        return _import_upload()
    if request.args.get("template"):
        from .. import csv_templates
        return csv_templates.response("products")
    from .. import product_import as pi
    return render_template("inventory/import.html", fields=pi.FIELDS)


@guarded
def _import_upload():
    from .. import product_import as pi
    db = get_db()
    up = request.files.get("file")
    if up and up.filename:
        text, name = pi.read_text(up.read()), up.filename
    else:
        text, name = pi.read_text(request.form.get("paste") or ""), ""
    if not text.strip():
        raise ValueError("Choose a CSV file, or paste the rows into the box.")
    pi.parse(text)          # check it reads before going on
    key = pi.save_draft(db, text, name)
    return redirect(url_for("inventory.import_review", key=key))


@bp.route("/import/<key>", methods=["GET", "POST"])
def import_review(key):
    _import_allowed()
    from .. import product_import as pi
    from ..edition import app_product
    db = get_db()
    text, filename = pi.load_draft(db, key)
    if text is None:
        flash("That import is finished, or it's more than a day old. Start it again.", "ok")
        return redirect(url_for("inventory.import_products"))
    rows = pi.parse(text)
    ncols = max(len(r) for r in rows)
    f = request.form
    if request.method == "POST":
        has_header = bool(f.get("has_header"))
        existing = "skip" if f.get("existing") == "skip" else "update"
        mapping = pi.mapping_from_form(f, ncols)
    else:
        has_header, existing = True, "update"
        mapping = pi.auto_match(rows[0])
    error, plan, problems, notes, done = None, [], {}, [], None
    try:
        plan, problems, notes = pi.check(db, rows, mapping, has_header, existing, product_key=app_product())
    except ValueError as e:
        error = str(e)
    if request.method == "POST" and f.get("action") == "import" and not error:
        try:
            done = pi.run(db, plan, problems)
            pi.drop_draft(db, key)
            db.commit()
        except pi.ImportProblem as e:
            db.rollback()
            problems, error = e.rows, str(e)
        except ValueError as e:
            db.rollback()
            error = f"Nothing was imported: {e}"
        if done:
            return render_template("inventory/import_done.html", done=done, notes=notes)
    heads = rows[0] if has_header else [f"Column {i + 1}" for i in range(ncols)]
    sample = rows[1:21] if has_header else rows[:20]
    counts = {a: sum(1 for p in plan if p["action"] == a) for a in ("create", "update", "skip")}
    return render_template("inventory/import_review.html", key=key, filename=filename, heads=heads, ncols=ncols,
                           sample=sample, mapping=mapping, fields=pi.FIELDS, has_header=has_header, existing=existing,
                           plan={p["row"]: p for p in plan}, problems=problems, notes=notes, error=error,
                           counts=counts, first_row=2 if has_header else 1, total=len(plan))


@bp.route("/export.csv")
def export_products():
    _import_allowed()
    from flask import Response
    from .. import product_import as pi
    db = get_db()
    audit(db, "export_products", "")
    db.commit()
    return Response("﻿" + pi.export_csv(db), mimetype="text/csv",
                    headers={"Content-Disposition": f"attachment; filename=products-{_today(db)}.csv"})
