"""Barcodes for products and printable barcode labels (POS 2.13.0, P1; register POS-05).

Ported from POS 2.12.0 (6/10) on the feat/pos-212 branch, which never reached main; here it is on the Products
(inventory) pages so Retail, Restaurant and Accounting all have it.

/inventory/labels             choose products and how many labels each, the label paper and what goes on a label
/inventory/labels/sheet       the labels laid out for the chosen sheet or receipt-printer roll (?print=1 prints)
/inventory/labels/barcodes    give every product without a barcode an in-store one (EAN-13 in the 20... range)
/inventory/<id>/barcode       give one product an in-store barcode (from its page)

Who: anyone who can see Products (Stock: View) can print labels; making barcodes changes products (Stock: Add & edit).
"""
from flask import render_template, request, redirect, url_for, flash, abort

from ..db import get_db, audit
from ..ledger import PostingError
from .. import barcodes as BC
from .. import perms
from . import guarded, once, opt_int
from .inventory import bp

# Label stock: sheets (mm: the label, the page's top / left margin, the gap between columns) and receipt-printer rolls
LABEL_SIZES = {
    "a4-65": dict(name="A4 sheet · 65 labels (38.1 × 21.2 mm)", page="A4", pw=210, ph=297, cols=5, rows=13, w=38.1, h=21.2, top=10.7, left=4.7, gx=2.5, gy=0),
    "a4-24": dict(name="A4 sheet · 24 labels (63.5 × 33.9 mm)", page="A4", pw=210, ph=297, cols=3, rows=8, w=63.5, h=33.9, top=12.9, left=7.2, gx=2.5, gy=0),
    "a4-21": dict(name="A4 sheet · 21 labels (63.5 × 38.1 mm)", page="A4", pw=210, ph=297, cols=3, rows=7, w=63.5, h=38.1, top=15.1, left=7.2, gx=2.5, gy=0),
    "a4-14": dict(name="A4 sheet · 14 labels (99.1 × 38.1 mm)", page="A4", pw=210, ph=297, cols=2, rows=7, w=99.1, h=38.1, top=15.1, left=4.7, gx=2.5, gy=0),
    "letter-30": dict(name="US Letter sheet · 30 labels (2⅝ × 1 in)", page="letter", pw=215.9, ph=279.4, cols=3, rows=10, w=66.7, h=25.4, top=12.7, left=4.8, gx=3.2, gy=0),
    "letter-10": dict(name="US Letter sheet · 10 labels (4 × 2 in)", page="letter", pw=215.9, ph=279.4, cols=2, rows=5, w=101.6, h=50.8, top=12.7, left=4.0, gx=4.8, gy=0),
    "roll-58": dict(name="Receipt printer · 58 mm paper", roll=58, w=48, h=30),
    "roll-80": dict(name="Receipt printer · 80 mm paper", roll=80, w=72, h=34),
    # label machines (Dymo, Brother, Zebra and other thermal label printers): one label a page, the page the label's size
    "m-54x25": dict(name="Label machine · 54 × 25 mm (Dymo 11352)", machine=True, w=54, h=25),
    "m-57x32": dict(name="Label machine · 57 × 32 mm (Dymo 11354)", machine=True, w=57, h=32),
    "m-89x28": dict(name="Label machine · 89 × 28 mm (Dymo 99010)", machine=True, w=89, h=28),
    "m-62x29": dict(name="Label machine · 62 × 29 mm (Brother DK-11209)", machine=True, w=62, h=29),
    "m-40x30": dict(name="Label machine · 40 × 30 mm (thermal)", machine=True, w=40, h=30),
    "m-50x25": dict(name="Label machine · 50 × 25 mm (thermal)", machine=True, w=50, h=25),
    "m-58x40": dict(name="Label machine · 58 × 40 mm (thermal)", machine=True, w=58, h=40),
    "m-100x50": dict(name="Label machine · 100 × 50 mm (thermal)", machine=True, w=100, h=50),
}
LABEL_STYLES = (("centred", "Centred"), ("tag", "Price tag (big price)"), ("shelf", "Shelf edge (name and price side by side)"),
                ("band", "Bold band (name on a black band)"), ("plain", "Barcode only"))
LABEL_SHOWS = (("name", "Product name"), ("price", "Price"), ("barcode", "Barcode"), ("sku", "Product code"),
               ("business", "Your business name"), ("text", "A line of your own"))


def _can_change():
    return perms.can("stock", perms.EDIT)


def label_items(db):
    """Every active product sold that can carry a label (not a product with variants: its variants do)."""
    from .pos import _price_inc
    rows = db.execute("SELECT i.*, t.rate, p.category pcat FROM items i LEFT JOIN tax_codes t ON"
                      " t.id=i.sale_tax_code_id LEFT JOIN items p ON p.id=i.parent_id WHERE i.active=1 AND i.is_sold=1"
                      " AND COALESCE(i.has_variants,0)=0 ORDER BY COALESCE(i.category, p.category, '~'), i.name").fetchall()
    out = []
    for r in rows:
        codes = [b.strip() for b in (r["barcodes"] or "").split(",") if b.strip()]
        out.append(dict(id=r["id"], name=r["name"], sku=r["sku"], category=r["category"] or r["pcat"] or "",
                        price=_price_inc(r, r["rate"]), barcode=codes[0] if codes else "",
                        code=codes[0] if codes else r["sku"],
                        stock=r["qty_on_hand"] if r["is_inventoried"] else None))
    return out


def taken_codes(db):
    taken = set()
    for r in db.execute("SELECT barcodes FROM items WHERE barcodes IS NOT NULL"):
        taken.update(b.strip() for b in r["barcodes"].split(",") if b.strip())
    return taken


@bp.route("/labels")
def labels():
    db = get_db()
    q, cat = (request.args.get("q") or "").strip().lower(), request.args.get("cat") or ""
    every = label_items(db)
    items = [i for i in every if (not cat or i["category"] == cat) and
             (not q or q in (i["name"] + " " + i["sku"] + " " + i["barcode"]).lower())]
    pre = {int(x) for x in (request.args.get("items") or "").split(",") if x.isdigit()}
    return render_template("inventory/labels.html", items=items[:400], more=max(len(items) - 400, 0),
                           q=request.args.get("q") or "", cat=cat,
                           cats=sorted({i["category"] for i in every if i["category"]}, key=str.casefold),
                           sizes=LABEL_SIZES, shows=LABEL_SHOWS, kinds=BC.KINDS, styles=LABEL_STYLES, without=sum(1 for i in every if not i["barcode"]),
                           any_items=bool(every), pre=pre, can_change=_can_change())


@bp.route("/labels/sheet")
def labels_sheet():
    """The labels themselves, laid out for the chosen sheet or roll. ?print=1 prints as soon as it opens."""
    db = get_db()
    size = LABEL_SIZES.get(request.args.get("size")) or LABEL_SIZES["a4-24"]
    show = {k for k, _n in LABEL_SHOWS if k in (request.args.get("show") or "name,price,barcode").split(",")}
    by_id = {i["id"]: i for i in label_items(db)}
    chosen = []
    for part in (request.args.get("items") or "").split(","):
        iid, _x, n = part.partition("x")
        if iid.isdigit() and int(iid) in by_id:
            n = min(max(int(n) if n.isdigit() else 1, 0), 500)
            chosen += [by_id[int(iid)]] * n
    chosen = chosen[:2000]
    skip = 0 if size.get("roll") or size.get("machine") else min(max(opt_int(request.args.get("skip")) or 0, 0),
                                          size["cols"] * size["rows"] - 1)
    cells = [None] * skip + chosen
    per = 1 if size.get("roll") or size.get("machine") else size["cols"] * size["rows"]
    pages = [cells[n:n + per] for n in range(0, len(cells), per)] or [[]]
    from flask import g
    text = (request.args.get("text") or "").strip()[:40]
    if not text:
        show.discard("text")
    return render_template("inventory/labels_sheet.html", size=size, pages=pages, show=show, count=len(chosen),
                           text=text, business=(g.company["name"] if g.get("company") else ""),
                           kind=request.args.get("bc") if request.args.get("bc") in dict(BC.KINDS) else "auto",
                           style=request.args.get("style") if request.args.get("style") in dict(LABEL_STYLES) else "centred",
                           border=request.args.get("border") == "1",
                           auto=bool(request.args.get("print")), barcode_svg=BC.svg)


@bp.route("/labels/barcodes", methods=["POST"])
@guarded
@once
def labels_barcodes():
    """Give an in-store barcode (EAN-13 in the 20... range) to every product that has none."""
    db = get_db()
    if not _can_change():
        raise PostingError("Your user can't change products. Ask a manager.")
    taken, n = taken_codes(db), 0
    for r in db.execute("SELECT id FROM items WHERE active=1 AND is_sold=1 AND COALESCE(has_variants,0)=0 AND"
                        " (barcodes IS NULL OR TRIM(barcodes)='')").fetchall():
        code = BC.new_ean13(r["id"], taken)
        taken.add(code)
        db.execute("UPDATE items SET barcodes=? WHERE id=?", (code, r["id"]))
        n += 1
    audit(db, "barcodes_made", f"{n} products")
    flash(f"{n} product{' now has' if n == 1 else 's now have'} a barcode. Print their labels and the till will scan "
          f"them." if n else "Every product already has a barcode.", "ok")
    return redirect(url_for("inventory.labels"))


@bp.route("/<int:iid>/barcode", methods=["POST"])
@guarded
@once
def make_barcode(iid):
    """One product's own in-store barcode (from its page). A product that already has one keeps it."""
    db = get_db()
    if not _can_change():
        raise PostingError("Your user can't change products. Ask a manager.")
    it = db.execute("SELECT * FROM items WHERE id=?", (iid,)).fetchone() or abort(404)
    if (it["barcodes"] or "").strip():
        flash(f"{it['name']} already has a barcode.", "ok")
    else:
        code = BC.new_ean13(iid, taken_codes(db))
        db.execute("UPDATE items SET barcodes=? WHERE id=?", (code, iid))
        audit(db, "barcodes_made", f"{it['sku']}: {code}")
        flash(f"{it['name']} now has the barcode {code}.", "ok")
    return redirect(url_for("inventory.edit", iid=iid))


@bp.route("/barcode/new")
def new_code():
    """A free in-store barcode for the product form's Generate button (not saved until the product is)."""
    from flask import jsonify
    db = get_db()
    taken = taken_codes(db) | {c.strip() for c in (request.args.get("also") or "").split(",") if c.strip()}
    iid = request.args.get("iid", type=int)
    seed = iid or (db.execute("SELECT COALESCE(MAX(id), 0) FROM items").fetchone()[0] + 1)
    code = BC.new_ean13(seed, taken)
    return jsonify(code=code, svg=BC.svg(code, height=40))


@bp.route("/barcode/preview")
def code_preview():
    """The barcode a code makes (the product form's preview)."""
    from flask import jsonify
    codes = [c.strip() for c in (request.args.get("codes") or "").split(",") if c.strip()][:6]
    return jsonify(codes=[dict(code=c, svg=BC.svg(c, height=40)) for c in codes])
