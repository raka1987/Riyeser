"""Inventory: stock items, item maintenance, stock adjustments, movements."""
import base64
import binascii

from flask import Blueprint, render_template, request, redirect, url_for, flash, abort, g

from ..db import get_db, to_cents, audit, linked
from ..biz_time import today_iso as _today
from .. import perms
from ..ledger import stock_adjust
from . import lookups, opt_int, opt_float, guarded, once

bp = Blueprint("inventory", __name__, url_prefix="/inventory")


def items_spec(categories):
    from ..listing import ListSpec, Col, Choice
    return ListSpec("items", [
        Col("sku", "SKU", "code"), Col("name", "Name"), Col("category", "Category"), Col("type", "Type"),
        Col("qty_on_hand", "On hand", "num", sql="CASE WHEN is_inventoried THEN qty_on_hand END"),
        Col("avg_cost", "Avg cost", "num", sql="CASE WHEN is_inventoried THEN avg_cost END"),
        Col("sell_price", "Sell price", "num"), Col("value", "Value", "num")],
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
    lst = from_request(items_spec(cats))
    rows = lst.fetch(db, "SELECT *, CASE WHEN is_inventoried THEN 'Stock' ELSE 'Non-stock' END type,"
                         " CASE WHEN is_inventoried THEN qty_on_hand*avg_cost END value FROM items", sums=("value",))
    return render_template("inventory/index.html", rows=rows, q=lst.q, value=lst.sums["value"], lst=lst)


@bp.route("/new", methods=["GET", "POST"])
@bp.route("/<int:iid>/edit", methods=["GET", "POST"])
def edit(iid=None):
    db = get_db()
    if request.method == "POST":
        return _save(iid)
    item = db.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone() if iid else None
    defaults = dict(income=linked(db, "default_income"), cogs=linked(db, "cogs"), asset=linked(db, "inventory"))
    cats = [r[0] for r in db.execute("SELECT DISTINCT category FROM items WHERE category IS NOT NULL ORDER BY 1")]
    has_photo = bool(iid and db.execute("SELECT 1 FROM item_photos WHERE item_id=?", (iid,)).fetchone())
    suppliers = db.execute("SELECT id, name FROM contacts WHERE kind='supplier' AND active=1 ORDER BY name").fetchall()
    vflags = None
    if item and item["has_variants"]:
        from .variants import _flags
        vflags = _flags(item)
    prefill = None if item else (request.args.get("barcode") or "").strip()[:64] or None  # "add a product" from a scan
    lk = lookups(db)
    return render_template("inventory/edit.html", item=item, defaults=defaults, categories=cats, has_photo=has_photo,
                           suppliers=suppliers, vflags=vflags, prefill_barcode=prefill, **lk,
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
    f = request.form
    if not f.get("sku", "").strip() or not f.get("name", "").strip():
        raise ValueError("SKU and name are required.")
    inv = 1 if f.get("is_inventoried") else 0
    vals = (f["sku"].strip(), f["name"].strip(), f.get("description"), 1 if f.get("is_sold") else 0,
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
                             f"\"I inventory this item\".")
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
    db.execute("UPDATE items SET category=?, pos_favourite=?, barcodes=? WHERE id=?",
               ((f.get("category") or "").strip() or None, 1 if f.get("pos_favourite") else 0, codes or None, iid))
    _save_negative(db, iid, f)
    up_to = opt_float(f.get("reorder_up_to"))
    if up_to is not None and up_to < 0:
        raise ValueError("\"Reorder up to\" can't be below 0.")
    db.execute("UPDATE items SET reorder_up_to=?, supplier_id=? WHERE id=?",
               (up_to or None, opt_int(f.get("supplier_id")), iid))
    from .variants import propagate
    propagate(db, iid)  # a product with variants: they follow its category, accounts, tax and name
    _save_photo(db, iid, f)
    audit(db, "save_item", vals[0])
    if f.get("picker"):   # "+ New product" from an item list: hand the new product back to that list
        return render_template("inventory/picked.html", item=db.execute(
            "SELECT id, sku, name, sell_price, sale_tax_code_id, income_account_id, is_sold, active FROM items WHERE id=?", (iid,)).fetchone())
    flash(f"Item {vals[0]} saved.", "ok")
    return redirect(url_for("inventory.view", iid=iid))


PHOTO_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_PHOTO = 1_500_000  # bytes, after the browser has shrunk it


def _save_negative(db, iid, f):
    """Selling below zero (2.13.0, riyeser/stock_policy.py): only an administrator changes it. Before the business
    setting is chosen (an upgraded file), the 2.12.0 tick box "Never sell more than is in stock" works as before."""
    from ..stock_policy import mode
    if mode(db) is None:
        if "block_oversell_shown" in f or "block_oversell" in f:
            never = 1 if f.get("block_oversell") else 0
            db.execute("UPDATE items SET block_oversell=?, allow_negative=CASE WHEN ?=1 THEN 0 WHEN allow_negative=0"
                       " THEN NULL ELSE allow_negative END WHERE id=?", (never, never, iid))
        return
    if g.user["role"] != "admin" or "allow_negative" not in f:
        return
    v = {"": None, "1": 1, "0": 0}.get(f.get("allow_negative"), None)
    old = db.execute("SELECT allow_negative FROM items WHERE id=?", (iid,)).fetchone()[0]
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
    return render_template("inventory/view.html", item=item, moves=moves, sales=sales, **lookups(db))


@bp.route("/<int:iid>/adjust", methods=["POST"])
@guarded
def adjust(iid):
    f = request.form
    qty = opt_float(f.get("qty"))
    if not qty:
        raise ValueError("Enter a quantity change (e.g. -2 or 5).")
    cost = to_cents(f["unit_cost"]) if f.get("unit_cost") else None
    stock_adjust(get_db(), iid, f["date"], qty, cost, f.get("memo") or "Inventory adjustment",
                 account_id=opt_int(f.get("account_id")))
    flash("Stock adjusted.", "ok")
    return redirect(url_for("inventory.view", iid=iid))


@bp.route("/count", methods=["GET", "POST"])
def count():
    """Stocktake: a count at one location (with more than one, chosen at the top). Opening the page starts the count:
    what's there now is remembered, so sales during the count still count (riyeser/stocktake.py)."""
    db = get_db()
    from .. import locations as LOC, stocktake as ST
    locs = LOC.stores(db) if LOC.several(db) else []
    loc = LOC.store_id(db, opt_int(request.values.get("loc"))) if locs else None
    items = db.execute("SELECT * FROM items WHERE is_inventoried=1 AND active=1 ORDER BY sku").fetchall()
    if request.method == "POST":
        return _save_count(items, loc)
    st = ST.start(db, loc, g.user)
    db.commit()
    items = [dict(i, qty_on_hand=ST.expected(db, st, i["id"])) for i in items]
    return render_template("inventory/count.html", items=items, locations=locs, loc=loc, st=st, reasons=ST.REASONS,
                           can_approve=perms.can("stock", perms.FULL),
                           waiting=db.execute("SELECT COUNT(*) FROM stocktakes WHERE status='submitted'").fetchone()[0],
                           loc_name=LOC.name_of(db, loc) if loc else None, **lookups(db))


@guarded
@once
def _save_count(items, loc=None):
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
    ST.submit(db, st["id"], counts, g.user, scope=f.get("scope") or "partial", day=f.get("date") or _today(db),
              reasons=reasons)
    if perms.can("stock", perms.FULL):
        n = ST.approve(db, st["id"], g.user)
        flash(f"Stocktake posted: {n} adjustments." if n else "Stocktake done: every count matched.", "ok")
        return redirect(url_for("inventory.index"))
    flash("Stocktake sent for approval. The stock changes once someone with Full access to Stock approves it.", "ok")
    return redirect(url_for("inventory.stocktake_view", sid=st["id"]))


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
