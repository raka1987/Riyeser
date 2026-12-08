"""Settings, Document design: the page (riyeser/doc_design.py has the model). Administrators only.

Its routes join the branding blueprint (Setup, Business details & branding), so they're in every app and need the
same setup access, plus being an administrator: /setup/branding/design, .../design/preview, .../design/reset.
"""
import json

from flask import render_template, request, redirect, url_for, flash, g, abort

from .. import doc_design as DD
from .. import pos_print as PP
from ..db import get_db, audit
from ..countries import labels
from . import guarded
from .branding import bp

RECEIPT_SHOWS = (("logo", "Logo"), ("show_name", "Business name"), ("show_address", "Address"),
                 ("show_tax_id", "Tax number"), ("show_phone", "Phone"), ("show_email", "Email"),
                 ("show_website", "Website"))


def _admin():
    u = g.get("user")
    if not u or u["role"] != "admin":
        abort(403)


def _kind():
    k = request.values.get("kind") or "invoice"
    return k if k in DD.TAB_KINDS else "invoice"


@bp.route("/design", methods=["GET"])
def design():
    _admin()
    db = get_db()
    co = db.execute("SELECT * FROM company WHERE id=1").fetchone()
    kind = _kind()
    tl = labels(co)
    std_titles = {"invoice": tl["invoice"], "quote": "Quote", "credit": tl["credit"], "statement": "Statement",
                  "receipt": tl["invoice"]}
    from ..branding import business_brand
    brand = business_brand(db, co)
    d = DD.design(db, kind, co)
    return render_template("core/doc_design.html", kind=kind, tabs=DD.TABS, d=d, locked=DD.locks(co).get(kind, set()),
                           receipt_tax_locked="show_tax_id" in DD.locks(co)["invoice"] and bool(brand["tax_number"]),
                           std_title=std_titles[kind], brand=brand, has_tax=tl["has_tax"],
                           std_footer=(brand.get("footers") or {}).get(kind) or "", rs=PP.receipt_settings(db),
                           receipt_shows=RECEIPT_SHOWS, L=DD, is_std=DD.is_standard(d, kind))


@bp.route("/design", methods=["POST"])
@guarded
def design_save():
    _admin()
    db = get_db()
    co = db.execute("SELECT * FROM company WHERE id=1").fetchone()
    kind = _kind()
    form = request.form
    if kind == "receipt":   # what the receipt shows from the business details (the same settings as POS Hardware)
        rs = PP.receipt_settings(db)
        rs.update({k: bool(form.get(k)) for k, _ in RECEIPT_SHOWS})
        rs["footer"] = (form.get("footer") or "").replace("\r", "")[:300]
        if "show_tax_id" in DD.locks(co)["invoice"] and (co["abn"] or "").strip():
            rs["show_tax_id"] = True   # a tax invoice carries the business's tax number
        db.execute("UPDATE company SET pos_receipt_settings=? WHERE id=1", (json.dumps(rs),))
    elif form.get("accent_default"):
        form = form.copy()
        form["accent"] = ""
    DD.save(db, kind, form, co)
    audit(db, "doc_design", kind)
    db.commit()
    flash(f"Saved. {dict(DD.TABS)[kind]} now use this design.", "ok")
    return redirect(url_for("branding.design", kind=kind))


@bp.route("/design/reset", methods=["POST"])
@guarded
def design_reset():
    _admin()
    db = get_db()
    kind = _kind()
    DD.reset(db, kind)
    audit(db, "doc_design_reset", kind)
    db.commit()
    flash("Back to the standard design.", "ok")
    return redirect(url_for("branding.design", kind=kind))


@bp.route("/design/preview", methods=["GET"])
def design_preview():
    """A sample document (an Australian hardware shop) drawn with the design in the address: what the form shows
    now, before it's saved."""
    _admin()
    db = get_db()
    co = db.execute("SELECT * FROM company WHERE id=1").fetchone()
    kind = _kind()
    args = request.args
    raw = {}
    for k, std in DD.defaults(kind).items():
        if isinstance(std, bool):
            raw[k] = args.get(k) in ("1", "on", "true")
        elif k in args:
            raw[k] = args.get(k)
    if args.get("accent_default"):
        raw["accent"] = ""
    if args.get("rs"):   # the form as it is now (ticks absent = off)
        d = DD._clean(kind, raw)
        for k in DD.locks(co).get(kind, ()):
            d[k] = DD.defaults(kind)[k]
    else:                # first load: the saved design
        d = DD.design(db, kind, co)
    tl = labels(co)
    from ..branding import business_brand
    brand = business_brand(db, co)
    if kind == "receipt":
        rs = dict(PP.receipt_settings(db))
        if args.get("rs"):
            rs.update({k: args.get(k) in ("1", "on", "true") for k, _ in RECEIPT_SHOWS})
            rs["footer"] = args.get("footer", rs["footer"])
        name, head, foot = PP.receipt_brand(db, co, rs, tl)
        head = [h for h in head if h not in [x.strip() for x in DD.design(db, "receipt", co)["header"].split("\n")]]
        head += DD.lines(d["header"])
        mm = args.get("preview_mm") if args.get("preview_mm") in DD.RECEIPT_WIDTHS else "80"
        return render_template("core/doc_design_receipt.html", d=d, name=name, header=head, footer=foot,
                               title=(d["title"] or tl["invoice"]), sample=DD.SAMPLE, rs=rs, brand=brand,
                               top=DD.lines(d["top"]), end=DD.lines(d["end"]), mm=mm)
    std_titles = {"invoice": tl["invoice"], "quote": "Quote", "credit": tl["credit"], "statement": "Statement"}
    return render_template("core/doc_design_preview.html", d=d, kind=kind, b=DD.apply_brand(brand, d, kind),
                           title=d["title"] or std_titles[kind], classes=DD.html_classes(d),
                           font=DD.FONT_CSS.get(d["font"], ""), sample=DD.SAMPLE, footer_kind=kind)
