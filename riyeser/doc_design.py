"""Settings, Document design: how invoices, quotes, credit notes, statements and POS receipts look.

One JSON in company.doc_design: {"invoice": {...}, "quote": {...}, "credit": {...}, "statement": {...},
"receipt": {...}}. Anything not set is the standard design, which is exactly how documents looked before this page
(owner, 8 Dec 2026: "an option to edit the theme/template for receipts or invoices depending on business
requirements"). Nothing here touches amounts: layouts, words and what shows.

What the law asks a tax invoice to carry can't be switched off: where the business charges a sales tax (GST, VAT...)
an invoice, credit note and receipt keep their standard title ("Tax Invoice", "Adjustment Note") and the business's
tax number (riyeser/countries.py labels()). The tax amounts are always shown (there's no option to hide them).
"""
import json
import re

# The page's tabs. Invoices, quotes and credit notes share one design (the "invoice" one), so they match; each keeps
# its own standard title. Statements and POS receipts have their own.
TABS = (("invoice", "Invoices & quotes"), ("statement", "Statements"), ("receipt", "Receipts"))
DOC_KINDS = TABS[:2]
TAB_KINDS = tuple(k for k, _ in TABS)
KINDS = ("invoice", "quote", "credit", "statement", "receipt")
SHARED = {"quote": "invoice", "credit": "invoice"}   # drawn with the invoices' design

LAYOUTS = {"classic": "Classic", "modern": "Modern", "compact": "Compact"}
RECEIPT_LAYOUTS = {"classic": "Classic", "compact": "Compact", "bold": "Big total"}
FONTS = {"standard": "Standard (Segoe UI / Inter)", "serif": "Serif (traditional)", "rounded": "Rounded (friendly)"}
LOGO_POS = {"left": "Top left", "right": "Top right", "none": "Don't show the logo"}
LOGO_SIZE = {"small": "Small", "medium": "Medium", "large": "Large"}
PAPERS = {"A4": "A4", "Letter": "US Letter"}
# Logo boxes in mm (w, h) on PDFs; medium is the size documents have always used
LOGO_MM = {"small": (40, 14), "medium": (64, 22), "large": (84, 30)}

DOC_DEFAULTS = {
    "layout": "classic", "accent": "", "font": "standard", "logo_pos": "left", "logo_size": "medium",
    "paper": "A4", "title": "", "footer": "", "header": "", "end": "",
    "show_tax_id": True, "show_address": True, "show_phone": True, "show_email": True, "show_website": True,
    "show_customer_address": True, "show_due_date": True, "show_payment": True, "show_notes": True,
    "show_discount": True,
    "label_description": "Description", "label_qty": "Qty", "label_price": "Unit price", "label_amount": "Amount",
}
# Receipt areas, top to bottom: "top" (Header, above the business's details), "header" (Under your details), the
# footer (POS receipt settings, shared with Hardware) and "end" (End of receipt: small print after the barcode).
RECEIPT_DEFAULTS = {"layout": "classic", "title": "", "header": "", "top": "", "end": "", "show_barcode": True,
                    "show_served_by": True, "show_customer": True}
RECEIPT_WIDTHS = {"80": "80 mm", "58": "58 mm"}   # the preview only: each till's printer width is set in Hardware
SHOWS = (("show_tax_id", "Tax number"), ("show_address", "Business address"), ("show_phone", "Phone"),
         ("show_email", "Email"), ("show_website", "Website"), ("show_customer_address", "Customer's address"),
         ("show_due_date", "Due date"), ("show_payment", "How to pay"), ("show_notes", "Notes"),
         ("show_discount", "Discount column"))
LABELS = (("label_description", "Description"), ("label_qty", "Qty (e.g. Hours)"),
          ("label_price", "Unit price (e.g. Rate)"), ("label_amount", "Amount"))
FONT_CSS = {"standard": "", "serif": 'Georgia,"Times New Roman",serif',
            "rounded": '"Segoe UI Rounded","Arial Rounded MT Bold","Nunito",system-ui,sans-serif'}


def defaults(kind):
    return dict(RECEIPT_DEFAULTS if kind == "receipt" else DOC_DEFAULTS)


def ensure_schema(db):
    cols = {r[1] for r in db.execute("PRAGMA table_info(company)")}
    if "doc_design" not in cols:
        db.execute("ALTER TABLE company ADD COLUMN doc_design TEXT")


def _stored(db):
    try:
        raw = db.execute("SELECT doc_design FROM company WHERE id=1").fetchone()
    except Exception:  # noqa: BLE001 - a company file from before this page: nothing set, the standard design
        return {}
    try:
        v = json.loads(raw[0]) if raw and raw[0] else {}
    except (ValueError, TypeError):
        v = {}
    return v if isinstance(v, dict) else {}


def _colour(v):
    v = (v or "").strip()
    return v.lower() if re.fullmatch(r"#[0-9a-fA-F]{6}", v) else ""


def _clean(kind, raw):
    """Only known keys, with known values; anything else falls back to the standard."""
    d = defaults(kind)
    raw = raw if isinstance(raw, dict) else {}
    for k, std in d.items():
        if k not in raw:
            continue
        v = raw[k]
        if isinstance(std, bool):
            d[k] = bool(v)
        elif k == "layout":
            d[k] = v if v in (RECEIPT_LAYOUTS if kind == "receipt" else LAYOUTS) else std
        elif k == "font":
            d[k] = v if v in FONTS else std
        elif k == "logo_pos":
            d[k] = v if v in LOGO_POS else std
        elif k == "logo_size":
            d[k] = v if v in LOGO_SIZE else std
        elif k == "paper":
            d[k] = v if v in PAPERS else std
        elif k == "accent":
            d[k] = _colour(v)
        elif k.startswith("label_"):
            d[k] = (str(v).strip()[:24] or std)
        elif k in ("footer", "header", "top", "end"):
            d[k] = str(v).replace("\r", "").strip()[:500]
        elif k == "title":
            d[k] = str(v).strip()[:40]
    return d


def locks(company):
    """What the law asks for, by kind: {kind: set of locked keys}. Where the business charges a sales tax its
    invoices, credit notes and receipts are tax invoices: their title and the business's tax number stay."""
    from .countries import labels
    if company is None or not labels(company)["has_tax"]:
        return {k: set() for k in KINDS}
    return {"invoice": {"title", "show_tax_id"}, "credit": {"title", "show_tax_id"}, "receipt": {"title"},
            "quote": set(), "statement": set()}


def design(db, kind, company=None):
    """The design for this kind of document: the standard one with the business's choices on top, then what the law
    asks for put back (a locked choice is never taken from storage)."""
    d = _clean(kind, _stored(db).get(SHARED.get(kind, kind)))
    if kind in SHARED:
        d["title"] = ""   # quotes and credit notes keep their own titles
    for k in locks(company).get(kind, ()):
        d[k] = defaults(kind)[k]
    return d


def lines(text, n=4):
    """A text area's lines as printed: blank lines dropped, at most n (receipts stay short)."""
    return [x.strip() for x in str(text or "").replace("\r", "").split("\n") if x.strip()][:n]


def all_designs(db, company=None):
    return {k: design(db, k, company) for k in KINDS}


def is_standard(d, kind):
    return d == defaults(kind)


def save(db, kind, form, company=None):
    """Save one kind's design from a form (ticks absent = off). Locked choices are kept as the standard."""
    if kind not in TAB_KINDS:
        raise ValueError("Choose a document type.")
    ensure_schema(db)
    raw = {}
    for k, std in defaults(kind).items():
        if isinstance(std, bool):
            raw[k] = form.get(k) in ("1", "on", "true", True)
        elif k in form:
            raw[k] = form.get(k)
    d = _clean(kind, raw)
    for k in locks(company).get(kind, ()):
        d[k] = defaults(kind)[k]
    allv = _stored(db)
    if d == defaults(kind):
        allv.pop(kind, None)
    else:
        allv[kind] = {k: v for k, v in d.items() if v != defaults(kind)[k]}
    db.execute("UPDATE company SET doc_design=? WHERE id=1", (json.dumps(allv) if allv else None,))
    return d


def reset(db, kind):
    if kind not in TAB_KINDS:
        raise ValueError("Choose a document type.")
    ensure_schema(db)
    allv = _stored(db)
    allv.pop(kind, None)
    db.execute("UPDATE company SET doc_design=? WHERE id=1", (json.dumps(allv) if allv else None,))


def apply_brand(brand, d, kind=None):
    """business_brand() as this design shows it: hidden lines taken out, the accent colour changed, no logo, and this
    design's own footer text for kind (the standard design: the brand unchanged)."""
    if d is None or d == DOC_DEFAULTS:
        return brand
    b = dict(brand)
    if not d["show_tax_id"]:
        b["tax_line"] = ""
    if not d["show_address"]:
        b["address_lines"] = []
    keep = {"phone": d["show_phone"], "email": d["show_email"], "website": d["show_website"]}
    b["contact_lines"] = [x for x in (b.get(k) for k in ("phone", "email", "website") if keep[k]) if x]
    if d["accent"]:
        b["accent"] = d["accent"]
        b["accent_rgb"] = tuple(int(d["accent"][i:i + 2], 16) for i in (1, 3, 5))
    if d["logo_pos"] == "none":
        b = dict(b, has_logo=False, logo_uri=None)
    if d["footer"] and kind:
        b["footers"] = dict(b.get("footers") or {}, **{kind: d["footer"]})
    return b


def footer_for(brand, d, kind):
    """The business's footer note for this kind, or this design's own footer text."""
    if d and d.get("footer"):
        return d["footer"]
    return (brand.get("footers") or {}).get(kind) or ""


def html_classes(d):
    """CSS classes for the HTML document (empty for the standard design, so it looks as before)."""
    if not d:
        return ""
    out = []
    if d.get("layout", "classic") != "classic":
        out.append(f"dd-{d['layout']}")
    if d.get("font", "standard") != "standard":
        out.append(f"dd-font-{d['font']}")
    if d.get("logo_pos") == "right":
        out.append("dd-logo-right")
    if d.get("logo_size", "medium") != "medium":
        out.append(f"dd-logo-{d['logo_size']}")
    return " ".join(out)


# The preview's sample (Australian): the business's own details on top, with these made-up customer and lines
SAMPLE = {
    "customer": "Glenelg Rowing Club", "caddress": "1 Holdfast Promenade\nGlenelg SA 5045",
    "number": "INV00026", "date": "8 Dec 2026", "due": "22 Dec 2026", "reference": "Club breakfast",
    "lines": [("Catering platter", 2, 9000, 0), ("Coffee for 20", 1, 9000, 0)],
    "notes": "Delivered 7:30am, Saturday 12 Dec.",
}
