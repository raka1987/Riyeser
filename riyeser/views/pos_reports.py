"""Riyeser POS reports (2.12.0): the figures a shop needs when Riyeser POS is its only program.

The Today screen and the X / Z reports cover one day or one till shift. This screen covers any dates: totals by
day, payment method, till and cashier; the tax (GST) a period's sales collected, for the BAS or tax return; every
product and category sold; and the things an owner checks (voids, refunds, discounts, "No sale" and drawers that
were over or short). Each part downloads as a CSV file for the bookkeeper, the summary can be emailed, and the
Z-report can be emailed to the owner each time a till is closed.

The figures follow the Today screen's rules, so the two always agree: a sale counts on its invoice date, a refund on
the day it was given, voided sales are left out (and listed under Voids), and money is whole cents throughout.
"""
import csv
import io
import json
import sqlite3
from datetime import date, timedelta

from flask import render_template, request, redirect, url_for, flash, abort, g, current_app, Response

from ..countries import request_money, request_money_format, request_labels
from ..db import get_db, audit
from .. import perms
from .pos import bp, METHODS, METHOD_LABELS, pos_config, _tills, approval_ctx

PRESETS = [("today", "Today"), ("yesterday", "Yesterday"), ("this_week", "This week"), ("last_week", "Last week"),
           ("this_month", "This month"), ("last_month", "Last month"), ("this_quarter", "This quarter"),
           ("last_quarter", "Last quarter"), ("this_fy", "This financial year"), ("last_fy", "Last financial year")]
CSV_KINDS = {"summary": "Summary", "days": "By day", "tax": "Tax", "methods": "By payment method", "tills": "By till",
             "cashiers": "By cashier", "products": "Products", "categories": "Categories", "sales": "Every sale",
             "exceptions": "Voids refunds discounts and no sale"}
MAX_DAYS = 3700   # about ten years: enough for any report, and it keeps a typo'd year from scanning forever
UNCATEGORISED = "No category"


# ------------------------------------------------------------ who may see them
def can_see_reports():
    """Administrators only: the business's figures are confidential. Staff have the till's own end-of-day screens
    (Today's sales, the X-read and the Z-report when they close the till)."""
    u = g.get("user")
    return bool(u) and u["role"] == "admin"


@bp.app_template_global()
def pos_can_see_reports():
    try:
        return can_see_reports()
    except Exception:
        return False


def _guard():
    if not can_see_reports():
        flash("Sales reports are for administrators.", "error")
        from .. import _pos_home   # back-office people stay in the back office (owner, 9 Dec 2026); cashiers: the till
        return redirect(url_for(_pos_home()))
    return None


# ------------------------------------------------------------ the dates
def _fy_month(db):
    r = db.execute("SELECT fy_start_month FROM company WHERE id=1").fetchone()
    return (r["fy_start_month"] if r and r["fy_start_month"] else 7)


def preset_range(key, fy_month, today):
    """(start, end) as ISO dates for a quick pick, or (None, None)."""
    from ..listing import period_range
    t = today
    if key == "today":
        return t.isoformat(), t.isoformat()
    if key == "yesterday":
        y = t - timedelta(days=1)
        return y.isoformat(), y.isoformat()
    if key == "this_week":   # Monday to Sunday
        m = t - timedelta(days=t.weekday())
        return m.isoformat(), (m + timedelta(days=6)).isoformat()
    if key == "last_week":
        m = t - timedelta(days=t.weekday() + 7)
        return m.isoformat(), (m + timedelta(days=6)).isoformat()
    if key == "last_quarter":
        start, _end = period_range("this_quarter", fy_month, t)
        return period_range("this_quarter", fy_month, date.fromisoformat(start) - timedelta(days=1))
    if key in ("this_month", "last_month", "this_quarter", "this_fy", "last_fy"):
        return period_range(key, fy_month, t)
    return None, None


def _iso(v):
    try:
        return date.fromisoformat(str(v or "").strip()).isoformat()
    except ValueError:
        return None


def chosen_period(db, args, today=None):
    """The dates asked for: a quick pick (?p=last_quarter) or ?start=&end=. This month when nothing is chosen."""
    from ..biz_time import today as biz_today
    today = today or biz_today(db)   # the business's own date (its time zone), not this computer's
    key = args.get("p") or ""
    start, end = _iso(args.get("start")), _iso(args.get("end"))
    if key and key != "custom":
        start, end = preset_range(key, _fy_month(db), today)
        if not start:
            key = ""
    if not start and not end:
        key = key if key and key != "custom" else "this_month"
        start, end = preset_range(key, _fy_month(db), today)
    start, end = start or end, end or start
    if start > end:
        start, end = end, start
    if (date.fromisoformat(end) - date.fromisoformat(start)).days > MAX_DAYS:
        start = (date.fromisoformat(end) - timedelta(days=MAX_DAYS)).isoformat()
    if not args.get("p") or args.get("p") == "custom":
        key = next((k for k, _ in PRESETS if preset_range(k, _fy_month(db), today) == (start, end)), "custom")
    return start, end, key


def period_label(start, end):
    a, b = date.fromisoformat(start), date.fromisoformat(end)
    if a == b:
        return f"{a:%A} {a.day} {a:%B %Y}"
    if a.year == b.year:
        return f"{a.day} {a:%B} to {b.day} {b:%B %Y}"
    return f"{a.day} {a:%B %Y} to {b.day} {b:%B %Y}"


# ------------------------------------------------------------ the figures
def _share(amount, part, whole):
    """A refunded quantity's share of a line, in whole cents."""
    if not whole:
        return 0
    return int(round(amount * min(part / whole, 1)))


def _scope_sql(scope, till_col, user_col):
    """An extra WHERE part (and its values) for a report narrowed to some tills and/or one cashier (the Sales report's
    filters, 8 Dec 2026). No scope: nothing at all, so the full report's queries are exactly as before."""
    if not scope:
        return "", []
    sql, args = "", []
    tills = scope.get("tills")
    if tills is not None:
        tills = sorted(int(t) for t in tills) or [-1]
        sql += f" AND {till_col} IN ({','.join('?' * len(tills))})"
        args += tills
    if scope.get("user"):
        sql += f" AND {user_col}=?"
        args.append(int(scope["user"]))
    return sql, args


def figures(db, start, end, scope=None):
    """Everything the Reports screen shows for the dates start..end (inclusive). Each range is half-open (from the
    start of the first day up to, not including, the start of the day after the last), in the business's dates.
    scope: None (everything), or dict(tills=set of till ids or None, user=user id or None) for the Sales report's
    till, branch and cashier filters; the figures are the same sums, only over fewer sales."""
    from ..biz_time import half_open
    lo, hi = half_open(start, end)
    sp, spa = _scope_sql(scope, "p.till_id", "p.user_id")
    users = {u["id"]: u["full_name"] or u["username"] for u in db.execute("SELECT id, full_name, username FROM users")}
    tills = {t["id"]: t["name"] for t in db.execute("SELECT id, name FROM pos_tills")}
    sales = db.execute(
        "SELECT p.id, p.document_id, p.till_id, p.user_id, p.method, p.voided, p.void_reason, p.created_at, p.change_given,"
        " d.date, d.number, d.total, d.tax_total, c.name cname FROM pos_sales p JOIN documents d ON d.id=p.document_id"
        " LEFT JOIN contacts c ON c.id=d.contact_id WHERE d.date >= ? AND d.date < ?" + sp + " ORDER BY d.date, p.id",
        (lo, hi, *spa)).fetchall()
    live = [s for s in sales if not s["voided"]]
    voids = [s for s in sales if s["voided"]]
    refunds = db.execute(
        "SELECT r.*, d.number, p.till_id sale_till, p.document_id FROM pos_refunds r JOIN pos_sales p ON p.id=r.sale_id"
        " JOIN documents d ON d.id=p.document_id WHERE r.created_at >= ? AND r.created_at < ?" + _scope_sql(scope, "p.till_id",
        "r.user_id")[0] + " ORDER BY r.id", (lo, hi, *_scope_sql(scope, "p.till_id", "r.user_id")[1])).fetchall()

    # returns without a receipt (POS 2.12.0) count as refunds everywhere below
    nsq, nsa = _scope_sql(scope, "till_id", "user_id")
    nr = db.execute("SELECT * FROM pos_returns WHERE created_at >= ? AND created_at < ?" + nsq + " ORDER BY id",
                    (lo, hi, *nsa)).fetchall()
    refunds = list(refunds) + [dict(r, number="No receipt", sale_till=r["till_id"], sale_id=None, document_id=None,
                                    written_off=None, exchange_sale_id=None, no_receipt=True) for r in nr]

    # ---- the lines sold (live sales only), and each refund's lines
    lines = db.execute(
        "SELECT l.*, d.date, p.id sale_id, i.name iname, i.sku,"
        " COALESCE(NULLIF(i.category,''), NULLIF(par.category,''), '') cat"
        " FROM pos_sales p JOIN documents d ON d.id=p.document_id JOIN document_lines l ON l.document_id=d.id"
        " LEFT JOIN items i ON i.id=l.item_id LEFT JOIN items par ON par.id=i.parent_id"
        " WHERE d.date >= ? AND d.date < ? AND p.voided=0" + sp + " ORDER BY l.id", (lo, hi, *spa)).fetchall()
    refund_lines = []   # (refund row, line row, qty refunded, gross refunded, tax refunded)
    for r in refunds:
        if isinstance(r, dict) and r.get("no_receipt"):
            for x in json.loads(r["lines"] or "[]"):
                it = db.execute("SELECT i.name, i.sku, COALESCE(NULLIF(i.category,''), NULLIF(par.category,''), '') cat"
                                " FROM items i LEFT JOIN items par ON par.id=i.parent_id WHERE i.id=?",
                                (x["item_id"],)).fetchone()
                line = dict(id=None, item_id=x["item_id"], description=x["name"], iname=it["name"] if it else x["name"],
                            sku=it["sku"] if it else "", cat=it["cat"] if it else "", tax_amount=x["tax"],
                            net_amount=x["net"], qty=x["qty"])
                refund_lines.append((r, line, x["qty"], x["gross"], x["tax"]))
            continue
        try:
            want = {int(k): float(v) for k, v in json.loads(r["lines"] or "{}").items()}
        except (ValueError, TypeError, AttributeError):
            want = {}
        got = []
        for lid, q in want.items():
            l = db.execute(
                "SELECT l.*, i.name iname, i.sku, COALESCE(NULLIF(i.category,''), NULLIF(par.category,''), '') cat"
                " FROM document_lines l LEFT JOIN items i ON i.id=l.item_id LEFT JOIN items par ON par.id=i.parent_id"
                " WHERE l.id=?", (lid,)).fetchone()
            if l:
                got.append([l, q, _share(l["net_amount"] + l["tax_amount"], q, l["qty"]),
                            _share(l["tax_amount"], q, l["qty"])])
        # each line's share is rounded on its own, so put any cent left over on the biggest line: the parts then add
        # up to exactly what was paid back (and the tax to exactly the tax refunded)
        if got:
            big = max(got, key=lambda x: x[2])
            big[2] += r["amount"] - sum(x[2] for x in got)
            big[3] += r["tax"] - sum(x[3] for x in got)
        refund_lines += [(r, *x) for x in got]

    # ---- totals and tax
    gross = sum(s["total"] for s in live)
    tax = sum(s["tax_total"] for s in live)
    ref_total = sum(r["amount"] for r in refunds)
    ref_tax = sum(r["tax"] for r in refunds)
    taxed_sales = sum(l["net_amount"] + l["tax_amount"] for l in lines if l["tax_amount"])
    free_sales = sum(l["net_amount"] for l in lines if not l["tax_amount"])
    taxed_refunds = sum(amt for _r, l, _q, amt, _t in refund_lines if l["tax_amount"])
    free_refunds = sum(amt for _r, l, _q, amt, _t in refund_lines if not l["tax_amount"])
    disc = [(l, int(round(l["qty"] * l["unit_price"] * l["discount_pct"] / 100.0))) for l in lines
            if l["discount_pct"]]
    totals = dict(count=len(live), gross=gross, tax=tax, refunds=len(refunds), refund_total=ref_total,
                  refund_tax=ref_tax, net=gross - ref_total, net_tax=tax - ref_tax,
                  net_ex=(gross - ref_total) - (tax - ref_tax), average=(gross // len(live)) if live else 0,
                  voids=len(voids), void_total=sum(s["total"] for s in voids),
                  discounts=sum(a for _, a in disc), discount_lines=len(disc))
    tax_fig = dict(taxed_sales=taxed_sales, free_sales=free_sales, taxed_refunds=taxed_refunds,
                   free_refunds=free_refunds, taxed_net=taxed_sales - taxed_refunds, free_net=free_sales - free_refunds,
                   collected=tax, refunded=ref_tax, net=tax - ref_tax, total_net=gross - ref_total)

    # ---- how people paid (each sale's tenders, so split payments count in both), less refunds paid back that way
    tender = {}
    for r in db.execute("SELECT d.date, t.method, COALESCE(SUM(t.amount),0) a FROM pos_tenders t JOIN pos_sales p"
                        " ON p.id=t.sale_id JOIN documents d ON d.id=p.document_id WHERE p.voided=0 AND d.date"
                        " >= ? AND d.date < ?" + sp + " GROUP BY d.date, t.method", (lo, hi, *spa)):
        tender[(r["date"], r["method"])] = r["a"]
    methods = {m: dict(key=m, name=METHODS.get(m, METHOD_LABELS.get(m, m.title())), taken=0, refunded=0)
               for m in METHODS}
    for (_d, m), a in tender.items():
        methods.setdefault(m, dict(key=m, name=METHOD_LABELS.get(m, m.title()), taken=0, refunded=0))["taken"] += a
    for r in refunds:
        methods.setdefault(r["method"], dict(key=r["method"], name=METHOD_LABELS.get(r["method"], r["method"]),
                                             taken=0, refunded=0))["refunded"] += r["amount"]
    for m in methods.values():
        m["net"] = m["taken"] - m["refunded"]

    # ---- by day
    days = {}

    def day(d):
        return days.setdefault(d, dict(date=d, count=0, gross=0, tax=0, refunds=0, refund_total=0, refund_tax=0,
                                       voids=0, cash=0, card=0, discounts=0))
    for s in live:
        x = day(s["date"])
        x["count"] += 1
        x["gross"] += s["total"]
        x["tax"] += s["tax_total"]
    for s in voids:
        day(s["date"])["voids"] += 1
    for (d, m), a in tender.items():
        if m in ("cash", "card"):
            day(d)[m] += a
    for l, a in disc:   # each day's discounts (the cashier's and the promotions'), for the Sales report's chart
        day(l["date"])["discounts"] += a
    for r in refunds:
        x = day(r["created_at"][:10])
        x["refunds"] += 1
        x["refund_total"] += r["amount"]
        x["refund_tax"] += r["tax"]
        if r["method"] in ("cash", "card"):
            x[r["method"]] -= r["amount"]
    for x in days.values():
        x["net"] = x["gross"] - x["refund_total"]
        x["net_tax"] = x["tax"] - x["refund_tax"]
        x["label"] = f"{date.fromisoformat(x['date']):%a %d %b}"
    by_day = sorted(days.values(), key=lambda x: x["date"])
    totals["cash"] = sum(x["cash"] for x in by_day)
    totals["card"] = sum(x["card"] for x in by_day)

    # ---- by till and by cashier
    till_rows, cashiers = {}, {}

    def till(tid):
        return till_rows.setdefault(tid, dict(till_id=tid, name=tills.get(tid) or "No till", count=0, gross=0,
                                              refund_total=0, voids=0, no_sales=0))

    def person(uid):
        return cashiers.setdefault(uid, dict(user_id=uid, name=users.get(uid) or "Unknown", sales=0, total=0, voids=0,
                                             refunds=0, refund_total=0, no_sales=0, discounts=0))
    for s in live:
        till(s["till_id"])["count"] += 1
        till(s["till_id"])["gross"] += s["total"]
        person(s["user_id"])["sales"] += 1
        person(s["user_id"])["total"] += s["total"]
    for s in voids:
        till(s["till_id"])["voids"] += 1
        person(s["user_id"])["voids"] += 1
    for r in refunds:
        till(r["sale_till"])["refund_total"] += r["amount"]
        person(r["user_id"])["refunds"] += 1
        person(r["user_id"])["refund_total"] += r["amount"]
    by_sale = {s["id"]: s for s in live}
    for l, a in disc:
        s = by_sale.get(l["sale_id"])
        if s:
            person(s["user_id"])["discounts"] += a
    esq, esa = _scope_sql(scope, "e.till_id", "e.user_id")
    no_sales = db.execute("SELECT e.* FROM pos_drawer_events e WHERE e.kind='no_sale' AND e.created_at"
                          " >= ? AND e.created_at < ?" + esq + " ORDER BY e.id", (lo, hi, *esa)).fetchall()
    for e in no_sales:
        till(e["till_id"])["no_sales"] += 1
        person(e["user_id"])["no_sales"] += 1
    for x in till_rows.values():
        x["net"] = x["gross"] - x["refund_total"]
    for x in cashiers.values():
        x["net"] = x["total"] - x["refund_total"]
    by_till = sorted(till_rows.values(), key=lambda x: (x["name"] == "No till", x["name"]))
    by_cashier = sorted(cashiers.values(), key=lambda x: (-x["net"], x["name"]))

    # ---- products and categories (what was sold, less what came back)
    prods = {}

    def prod(l):
        key = ("i", l["item_id"]) if l["item_id"] else ("d", (l["description"] or "").strip().lower())
        return prods.setdefault(key, dict(item_id=l["item_id"], sku=l["sku"] or "",
                                          name=l["iname"] or l["description"] or "(no description)",
                                          category=l["cat"] or UNCATEGORISED, qty=0.0, gross=0, tax=0,
                                          refund_qty=0.0, refund_total=0, discounts=0))
    for l in lines:
        p = prod(l)
        p["qty"] += l["qty"]
        p["gross"] += l["net_amount"] + l["tax_amount"]
        p["tax"] += l["tax_amount"]
    for l, a in disc:
        prod(l)["discounts"] += a
    for _r, l, q, amt, _t in refund_lines:
        p = prod(l)
        p["refund_qty"] += q
        p["refund_total"] += amt
    for p in prods.values():
        p["net_qty"] = p["qty"] - p["refund_qty"]
        p["net"] = p["gross"] - p["refund_total"]
    products = sorted(prods.values(), key=lambda x: (-x["net"], x["name"].lower()))
    cats = {}
    for p in products:
        c = cats.setdefault(p["category"], dict(name=p["category"], products=0, qty=0.0, gross=0, refund_total=0,
                                                net=0, discounts=0))
        c["products"] += 1
        for k in ("qty", "gross", "refund_total", "net", "discounts"):
            c[k] += p[k] if k != "qty" else p["net_qty"]
    total_net = sum(c["net"] for c in cats.values())
    for c in cats.values():
        c["share"] = round(c["net"] / total_net * 100, 1) if total_net > 0 else 0
    categories = sorted(cats.values(), key=lambda x: (-x["net"], x["name"].lower()))

    # ---- what an owner checks
    shifts = db.execute("SELECT s.*, t.name till_name FROM pos_shifts s JOIN pos_tills t ON t.id=s.till_id"
                        " WHERE s.status='closed' AND s.closed_at >= ? AND s.closed_at < ?" + _scope_sql(scope, "s.till_id",
                        "s.closed_by")[0] + " ORDER BY s.id", (lo, hi, *_scope_sql(scope, "s.till_id", "s.closed_by")[1])).fetchall()
    exceptions = dict(
        voids=[dict(when=s["created_at"], number=s["number"], till=tills.get(s["till_id"]) or "", who=users.get(
            s["user_id"]) or "Unknown", amount=s["total"], reason=_void_reason(db, s)) for s in voids],
        refunds=[dict(when=r["created_at"], number=r["number"], till=tills.get(r["sale_till"]) or "",
                      who=users.get(r["user_id"]) or "Unknown", amount=r["amount"],
                      method=_refund_how(db, r), reason=(r["reason"] or "") + _written_off_note(r))
                 for r in refunds],
        discounts=[dict(when=by_sale[l["sale_id"]]["created_at"], number=by_sale[l["sale_id"]]["number"],
                        who=users.get(by_sale[l["sale_id"]]["user_id"]) or "Unknown",
                        item=l["iname"] or l["description"] or "", pct=l["discount_pct"], amount=a)
                   for l, a in disc if l["sale_id"] in by_sale],
        no_sales=[dict(when=e["created_at"], till=tills.get(e["till_id"]) or "", who=users.get(e["user_id"]) or
                       "Unknown", reason=e["reason"] or "") for e in no_sales],
        drawers=[dict(when=s["closed_at"], till=s["till_name"], who=users.get(s["closed_by"]) or "Unknown",
                      expected=s["expected"] or 0, counted=s["counted"] or 0, variance=s["variance"] or 0,
                      reason=s["reason"] or "", shift_id=s["id"]) for s in shifts])
    exceptions["over_short"] = sum(x["variance"] for x in exceptions["drawers"])
    exceptions["out"] = sum(1 for x in exceptions["drawers"] if x["variance"])

    return dict(start=start, end=end, totals=totals, tax=tax_fig, methods=list(methods.values()), by_day=by_day,
                by_till=by_till, by_cashier=by_cashier, products=products, categories=categories,
                exceptions=exceptions, sales=sales, users=users, tills=tills)


def _refund_how(db, r):
    """How the money went back: Cash, Card, or an exchange (towards the receipt it paid for)."""
    if "no_receipt" in r.keys():
        return "No receipt: " + ("store credit" if r["method"] == "credit" else METHODS.get(r["method"], r["method"]))
    if "exchange_sale_id" in r.keys() and r["exchange_sale_id"]:
        n = db.execute("SELECT d.number FROM pos_sales p JOIN documents d ON d.id=p.document_id WHERE p.id=?",
                       (r["exchange_sale_id"],)).fetchone()
        return f"Exchange for {n['number']}" if n else "Exchange"
    return METHOD_LABELS.get(r["method"], r["method"])


def _written_off_note(r):
    if "no_receipt" in r.keys():
        n = sum(float(x["qty"]) for x in json.loads(r["lines"] or "[]") if x.get("faulty"))
        return f" (faulty: {n:g} not restocked)" if n else ""
    try:
        w = json.loads(r["written_off"]) if "written_off" in r.keys() and r["written_off"] else {}
    except ValueError:
        w = {}
    n = sum(float(v) for v in w.values())
    return f" (faulty: {n:g} written off, not restocked)" if n else ""


def _void_reason(db, s):
    if "void_reason" in s.keys() and s["void_reason"]:     # 2.14.1: kept on the sale
        return s["void_reason"]
    r = db.execute("SELECT reason FROM pos_approvals WHERE action='void' AND ref=? ORDER BY id DESC LIMIT 1",
                   (str(s["id"]),)).fetchone()
    return (r["reason"] if r else "") or ""


# ------------------------------------------------------------ the screen
@bp.route("/reports")
def reports():
    stop = _guard()
    if stop:
        return stop
    db = get_db()
    start, end, key = chosen_period(db, request.args)
    mode, features = pos_config(db)
    return render_template("pos/reports.html", fig=figures(db, start, end), start=start, end=end, preset=key,
                           presets=PRESETS, label=period_label(start, end), mode=mode, features=sorted(features),
                           tills=_tills(db), settings=report_settings(db), email_ready=_email_ready(db),
                           can_setup=True, csv_kinds=CSV_KINDS,
                           **approval_ctx(db))


# ------------------------------------------------------------ CSV downloads
def _money(c):
    """Cents as a plain number for a spreadsheet: 1234 -> 12.34 (no symbol, no thousands separator)."""
    dec = request_money_format().get("decimals", 2)
    dec = 2 if dec is None else int(dec)
    return f"{(c or 0) / 100:.{dec}f}"


def _qty(q):
    return f"{q:g}"


def csv_rows(kind, fig):
    """(header, rows) for one part of the report."""
    t, tl = fig["totals"], request_labels()
    tax = tl["tax"] if tl["has_tax"] else "Tax"
    if kind == "summary":
        return ["Figure", "Amount"], [
            ["From", fig["start"]], ["To", fig["end"]], ["Sales (count)", t["count"]],
            [f"Sales (inc {tax})", _money(t["gross"])], ["Refunds (count)", t["refunds"]],
            ["Refunds", _money(t["refund_total"])], [f"Net sales (inc {tax})", _money(t["net"])],
            [f"{tax} on net sales", _money(t["net_tax"])], [f"Net sales (ex {tax})", _money(t["net_ex"])],
            ["Average sale", _money(t["average"])], ["Voided sales (count)", t["voids"]],
            ["Voided sales", _money(t["void_total"])], ["Discounts given", _money(t["discounts"])],
            ["Drawer over (+) / short (-)", _money(fig["exceptions"]["over_short"])]]
    if kind == "tax":
        x = fig["tax"]
        return ["Figure", "Sales", "Refunds", "Net"], [
            [f"Sales with {tax} (inc {tax})", _money(x["taxed_sales"]), _money(x["taxed_refunds"]),
             _money(x["taxed_net"])],
            [f"Sales without {tax}", _money(x["free_sales"]), _money(x["free_refunds"]), _money(x["free_net"])],
            [f"Total sales (inc {tax})", _money(x["taxed_sales"] + x["free_sales"]),
             _money(x["taxed_refunds"] + x["free_refunds"]), _money(x["total_net"])],
            [f"{tax} collected", _money(x["collected"]), _money(x["refunded"]), _money(x["net"])]]
    if kind == "days":
        return ["Date", "Sales", f"Sales (inc {tax})", "Refunds", "Refunded", "Net", tax, "Cash", "Card", "Voids"], [
            [d["date"], d["count"], _money(d["gross"]), d["refunds"], _money(d["refund_total"]), _money(d["net"]),
             _money(d["net_tax"]), _money(d["cash"]), _money(d["card"]), d["voids"]] for d in fig["by_day"]]
    if kind == "methods":
        return ["Paid by", "Taken", "Refunded", "Net"], [
            [m["name"], _money(m["taken"]), _money(m["refunded"]), _money(m["net"])] for m in fig["methods"]]
    if kind == "tills":
        return ["Till", "Sales", "Total", "Refunded", "Net", "Voids", "No sale"], [
            [x["name"], x["count"], _money(x["gross"]), _money(x["refund_total"]), _money(x["net"]), x["voids"],
             x["no_sales"]] for x in fig["by_till"]]
    if kind == "cashiers":
        return ["Cashier", "Sales", "Total", "Refunds", "Refunded", "Net", "Voids", "No sale", "Discounts"], [
            [x["name"], x["sales"], _money(x["total"]), x["refunds"], _money(x["refund_total"]), _money(x["net"]),
             x["voids"], x["no_sales"], _money(x["discounts"])] for x in fig["by_cashier"]]
    if kind == "products":
        return ["SKU", "Product", "Category", "Sold", "Sales", "Refunded qty", "Refunded", "Net qty", "Net",
                tax, "Discounts"], [
            [p["sku"], p["name"], p["category"], _qty(p["qty"]), _money(p["gross"]), _qty(p["refund_qty"]),
             _money(p["refund_total"]), _qty(p["net_qty"]), _money(p["net"]), _money(p["tax"]), _money(p["discounts"])]
            for p in fig["products"]]
    if kind == "categories":
        return ["Category", "Products", "Net qty", "Sales", "Refunded", "Net", "Share %", "Discounts"], [
            [c["name"], c["products"], _qty(c["qty"]), _money(c["gross"]), _money(c["refund_total"]), _money(c["net"]),
             c["share"], _money(c["discounts"])] for c in fig["categories"]]
    if kind == "sales":
        return ["Date", "Time", "Receipt", "Customer", "Till", "Cashier", "Paid by", f"Total (inc {tax})", tax,
                "Voided"], [
            [s["date"], s["created_at"][11:16], s["number"], s["cname"] or "", fig["tills"].get(s["till_id"]) or "",
             fig["users"].get(s["user_id"]) or "", METHOD_LABELS.get(s["method"], s["method"]), _money(s["total"]),
             _money(s["tax_total"]), "Yes" if s["voided"] else ""] for s in fig["sales"]]
    if kind == "exceptions":
        e, rows = fig["exceptions"], []
        rows += [["Void", x["when"], x["number"], x["till"], x["who"], _money(x["amount"]), x["reason"]]
                 for x in e["voids"]]
        rows += [["Refund", x["when"], x["number"], x["till"], x["who"], _money(x["amount"]),
                  f"{x['method']}: {x['reason']}".rstrip(": ")] for x in e["refunds"]]
        rows += [["Discount", x["when"], x["number"], "", x["who"], _money(x["amount"]),
                  f"{x['item']} ({x['pct']:g}%)"] for x in e["discounts"]]
        rows += [["No sale", x["when"], "", x["till"], x["who"], "", x["reason"]] for x in e["no_sales"]]
        rows += [["Drawer " + ("over" if x["variance"] > 0 else "short"), x["when"], f"Shift {x['shift_id']}",
                  x["till"], x["who"], _money(x["variance"]), x["reason"]] for x in e["drawers"] if x["variance"]]
        return ["What", "When", "Receipt / shift", "Till", "Who", "Amount", "Details"], rows
    raise KeyError(kind)


def _safe_cell(v):
    """A spreadsheet runs a cell that starts with = + - @ as a formula: keep text (a customer's name, a reason) as
    text. Numbers we wrote ourselves (-12.34) are left alone."""
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@", "\t", "\r"):
        try:
            float(v)
            return v
        except ValueError:
            return "'" + v
    return v


@bp.route("/reports/<kind>.csv")
def reports_csv(kind):
    stop = _guard()
    if stop:
        return stop
    if kind not in CSV_KINDS:
        abort(404)
    db = get_db()
    start, end, _key = chosen_period(db, request.args)
    head, rows = csv_rows(kind, figures(db, start, end))
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(head)
    for r in rows:
        w.writerow([_safe_cell(v) for v in r])
    name = f"POS {CSV_KINDS[kind].lower()} {start} to {end}.csv" if start != end else \
        f"POS {CSV_KINDS[kind].lower()} {start}.csv"
    audit(db, "pos_report_export", f"{kind} {start} to {end}")
    db.commit()
    return Response("﻿" + out.getvalue(), mimetype="text/csv",   # the BOM: Excel reads it as UTF-8
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


# ------------------------------------------------------------ PDF
def report_pdf(db, fig, label):
    """The whole report as an A4 PDF on the business's letterhead (the same PDF code as invoices and statements)."""
    from .. import pdf as P
    company = P._company(db)
    doc = P._PDF(company, db)
    tl, m = doc.tl, P.fmt_money
    tax = tl["tax"] if tl["has_tax"] else ""
    t, x, e = fig["totals"], fig["tax"], fig["exceptions"]
    doc.set_title(f"{company['name']}: POS sales report, {label}")
    doc.add_page()
    doc.header_block("POS sales report", label, [("From", P.C.show_date(fig["start"], company)),
                                                 ("To", P.C.show_date(fig["end"], company)),
                                                 ("Printed", P.C.show_date(date.today().isoformat(), company))])
    full = doc.w - doc.l_margin - doc.r_margin   # 178 mm on A4

    def heading(text, note=""):
        if doc.get_y() > doc.h - 50:    # a heading never sits alone at the foot of a page
            doc.add_page()
        doc.ln(3)
        doc.set_font(P.FONT, "B", 11.5)
        doc.set_text_color(*P.INK)
        doc.cell(0, 7, P._t(text), new_x="LMARGIN", new_y="NEXT")
        if note:
            doc.set_font(P.FONT, "", 8.5)
            doc.set_text_color(*P.MUTED)
            doc.multi_cell(0, 4.3, P._t(note), new_x="LMARGIN", new_y="NEXT")
            doc.set_text_color(*P.INK)
        doc.ln(1)

    def table(cols, rows, widths, aligns):
        widths = [w * full / sum(widths) for w in widths]   # whatever the proportions, the table fills the page
        doc.table(cols, rows, widths, aligns)

    def minus(v):
        return f"-{m(v)}" if v else "-"

    heading("Summary")
    rows = [["Sales", str(t["count"]), m(t["gross"])], ["Refunds", str(t["refunds"]), minus(t["refund_total"])],
            [f"Net sales{' inc ' + tax if tax else ''}", "", m(t["net"])]]
    if tax:
        rows += [[f"{tax} on net sales", "", m(t["net_tax"])], [f"Net sales ex {tax}", "", m(t["net_ex"])]]
    rows += [["Average sale", "", m(t["average"])], ["Voided sales", str(t["voids"]), m(t["void_total"])],
             ["Discounts given", str(t["discount_lines"]), m(t["discounts"])],
             ["Drawers over (+) or short (-)", str(e["out"]), m(e["over_short"])]]
    table(["", "Count", "Amount"], rows, [110, 30, 38], ["L", "R", "R"])

    if tax:
        heading(tl["summary"] or f"{tax} summary", "The till's sales only: sales made in Riyeser Accounting aren't "
                f"included. For your {'BAS' if tl['bas'] else tl['word'] + ' return'}.")
        g1, a1 = (" (G1)", " (1A)") if tl["bas"] else ("", "")
        table(["", "Sales", "Refunds", "Net"], [
            [f"Sales with {tax} (inc {tax})", m(x["taxed_sales"]), minus(x["taxed_refunds"]), m(x["taxed_net"])],
            [f"Sales without {tax}", m(x["free_sales"]), minus(x["free_refunds"]), m(x["free_net"])],
            [f"Total sales{g1}", m(x["taxed_sales"] + x["free_sales"]),
             minus(x["taxed_refunds"] + x["free_refunds"]), m(x["total_net"])],
            [f"{tax} collected{a1}", m(x["collected"]), minus(x["refunded"]), m(x["net"])]],
            [70, 36, 36, 36], ["L", "R", "R", "R"])

    heading("How people paid", "Money taken, less refunds paid back the same way.")
    table(["Paid by", "Taken", "Refunded", "Net"],
          [[p["name"], m(p["taken"]), minus(p["refunded"]), m(p["net"])] for p in fig["methods"]],
          [70, 36, 36, 36], ["L", "R", "R", "R"])
    if len(fig["by_till"]) > 1:
        heading("By till")
        table(["Till", "Sales", "Net", "Voids", "No sale"],
              [[r["name"], str(r["count"]), m(r["net"]), str(r["voids"]), str(r["no_sales"])] for r in fig["by_till"]],
              [70, 24, 36, 24, 24], ["L", "R", "R", "R", "R"])

    heading("By day", "Days with sales or refunds.")
    if fig["by_day"]:
        cols = ["Day", "Sales", "Total", "Refunded", "Net"] + ([tax] if tax else []) + ["Cash", "Card"]
        rows = [[d["label"], str(d["count"]), m(d["gross"]), minus(d["refund_total"]), m(d["net"])]
                + ([m(d["net_tax"])] if tax else []) + [m(d["cash"]), m(d["card"])] for d in fig["by_day"]]
        rows.append(["Total", str(t["count"]), m(t["gross"]), minus(t["refund_total"]), m(t["net"])]
                    + ([m(t["net_tax"])] if tax else []) + [m(t["cash"]), m(t["card"])])
        table(cols, rows, [26, 14] + [22] * (len(cols) - 2), ["L"] + ["R"] * (len(cols) - 1))
    else:
        doc.notes("No sales or refunds on these dates.")

    heading("Categories", "What was sold, less what came back.")
    if fig["categories"]:
        table(["Category", "Qty", "Net", "Share"],
              [[c["name"], f"{c['qty']:g}", m(c["net"]), f"{c['share']}%"] for c in fig["categories"]],
              [86, 28, 36, 28], ["L", "R", "R", "R"])
    else:
        doc.notes("Nothing sold on these dates.")

    heading("By cashier", "Who sold what, after refunds.")
    if fig["by_cashier"]:
        table(["Cashier", "Sales", "Net", "Refunds", "Voids", "No sale", "Discounts"],
              [[c["name"], str(c["sales"]), m(c["net"]), str(c["refunds"]), str(c["voids"]), str(c["no_sales"]),
                m(c["discounts"])] for c in fig["by_cashier"]],
              [50, 18, 30, 20, 18, 20, 30], ["L", "R", "R", "R", "R", "R", "R"])
    else:
        doc.notes("No sales yet.")

    heading("Products", "Every product sold, best first.")
    if fig["products"]:
        cols = ["Product", "Category", "Sold", "Returned", "Net qty", "Net"] + ([tax] if tax else [])
        table(cols, [[p["name"] + (f" ({p['sku']})" if p["sku"] else ""), p["category"], f"{p['qty']:g}",
                      f"{p['refund_qty']:g}" if p["refund_qty"] else "-", f"{p['net_qty']:g}", m(p["net"])]
                     + ([m(p["tax"])] if tax else []) for p in fig["products"]],
              [56, 34, 16, 20, 18, 26] + ([22] if tax else []), ["L", "L", "R", "R", "R", "R", "R"])
    else:
        doc.notes("Nothing sold on these dates.")

    heading("To check", "Voids, refunds, discounts, No sale and drawers that didn't balance.")
    when = lambda v: P._t(v)[:16]
    parts = [
        ("Voided sales", ["When", "Receipt", "Who", "Reason", "Amount"],
         [[when(v["when"]), v["number"], v["who"], v["reason"], m(v["amount"])] for v in e["voids"]],
         [32, 26, 36, 54, 30]),
        ("Refunds", ["When", "From sale", "Who", "Paid back / reason", "Amount"],
         [[when(v["when"]), v["number"], v["who"], f"{v['method']}{': ' + v['reason'] if v['reason'] else ''}",
           f"-{m(v['amount'])}"] for v in e["refunds"]], [32, 26, 36, 54, 30]),
        ("Discounts", ["When", "Receipt", "Who", "Item", "Amount"],
         [[when(v["when"]), v["number"], v["who"], f"{v['item']} ({v['pct']:g}% off)", m(v["amount"])]
          for v in e["discounts"]], [32, 26, 36, 54, 30]),
        ("No sale (drawer opened without a sale)", ["When", "Till", "Who", "Reason"],
         [[when(v["when"]), v["till"], v["who"], v["reason"]] for v in e["no_sales"]], [32, 30, 40, 76]),
        ("Drawers over or short", ["Closed", "Till", "Who", "Expected", "Counted", "Over / short", "Reason"],
         [[when(v["when"]), v["till"], v["who"], m(v["expected"]), m(v["counted"]),
           ("Over " if v["variance"] > 0 else "Short ") + m(abs(v["variance"])) if v["variance"] else "-", v["reason"]]
          for v in e["drawers"] if v["variance"]], [28, 18, 28, 24, 24, 28, 28])]
    shown = False
    for title, cols, rows, widths in parts:
        if not rows:
            continue
        shown = True
        if doc.get_y() > doc.h - 50:
            doc.add_page()
        doc.set_font(P.FONT, "B", 9.5)
        doc.cell(0, 6, P._t(f"{title} ({len(rows)})"), new_x="LMARGIN", new_y="NEXT")
        table(cols, rows, widths, [("R" if c in ("Amount", "Expected", "Counted", "Over / short") else "L")
                                   for c in cols])
        doc.ln(2)
    if not shown:
        doc.notes("Nothing to check: no voids, refunds, discounts, No sale or drawers out.")
    return bytes(doc.output())


def pdf_name(start, end):
    return f"POS sales report {start}.pdf" if start == end else f"POS sales report {start} to {end}.pdf"


@bp.route("/reports/report.pdf")
def reports_pdf():
    stop = _guard()
    if stop:
        return stop
    db = get_db()
    start, end, _key = chosen_period(db, request.args)
    data = report_pdf(db, figures(db, start, end), period_label(start, end))
    audit(db, "pos_report_export", f"pdf {start} to {end}")
    db.commit()
    return Response(data, mimetype="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{pdf_name(start, end)}"'})


# ------------------------------------------------------------ email: the summary now, and the Z-report at close
def report_settings(db):
    r = db.execute("SELECT pos_report_settings FROM company WHERE id=1").fetchone()
    try:
        s = json.loads(r["pos_report_settings"]) if r and r["pos_report_settings"] else {}
    except ValueError:
        s = {}
    return dict(email_to=str(s.get("email_to") or ""), email_on_close=bool(s.get("email_on_close")))


def _email_ready(db):
    from .. import mailer
    return bool(mailer.settings(db))


@bp.route("/reports/email", methods=["POST"])
def reports_email_settings():
    """Where reports are emailed, and whether each Z-report goes there when a till is closed (administrators)."""
    stop = _guard()
    if stop:
        return stop
    db = get_db()
    to = (request.form.get("email_to") or "").strip()
    on = bool(request.form.get("email_on_close"))
    if to and ("@" not in to or " " in to):
        flash(f"\"{to}\" isn't an email address.", "error")
        return redirect(url_for("pos.reports"))
    if on and not to:
        flash("Type the email address the Z-report goes to.", "error")
        return redirect(url_for("pos.reports"))
    db.execute("UPDATE company SET pos_report_settings=? WHERE id=1",
               (json.dumps(dict(email_to=to, email_on_close=on)),))
    audit(db, "pos_report_settings", f"email to {to or '(none)'}, Z-report at close {'on' if on else 'off'}")
    db.commit()
    flash("Saved. Each Z-report is emailed when a till is closed." if on else "Saved.", "ok")
    return redirect(url_for("pos.reports"))


def summary_text(fig, label, company_name):
    """The period's summary as a plain email."""
    t, x, tl, m = fig["totals"], fig["tax"], request_labels(), request_money
    tax = tl["tax"] if tl["has_tax"] else ""
    out = [f"{company_name}: POS sales report", label, "",
           f"Sales: {t['count']}  {m(t['gross'])}",
           f"Refunds: {t['refunds']}  -{m(t['refund_total'])}",
           f"Net sales{' inc ' + tax if tax else ''}: {m(t['net'])}"]
    if tax:
        out += [f"{tax} on net sales: {m(x['net'])}", f"Net sales ex {tax}: {m(t['net_ex'])}",
                f"Sales without {tax}: {m(x['free_net'])}"]
    out += [f"Average sale: {m(t['average'])}", ""]
    out += ["How people paid:"] + [f"  {p['name']}: {m(p['net'])}" for p in fig["methods"]] + [""]
    if fig["by_cashier"]:
        out += ["By cashier:"] + [f"  {c['name']}: {c['sales']} sales, {m(c['net'])}" for c in fig["by_cashier"]]
        out.append("")
    if fig["categories"]:
        out += ["Top categories:"] + [f"  {c['name']}: {m(c['net'])}" for c in fig["categories"][:5]] + [""]
    if fig["products"]:
        out += ["Best sellers:"] + [f"  {p['name']}: {p['net_qty']:g} sold, {m(p['net'])}"
                                    for p in fig["products"][:5]] + [""]
    e = fig["exceptions"]
    out += ["To check:", f"  Voids: {t['voids']}  {m(t['void_total'])}", f"  Discounts given: {m(t['discounts'])}",
            f"  No sale (drawer opened): {len(e['no_sales'])}",
            f"  Drawers over or short: {e['out']} (total {m(e['over_short'])})"]
    return "\n".join(out)


@bp.route("/reports/send", methods=["POST"])
def reports_send():
    """Email this period's summary (with the whole report attached as a PDF) to the reports address, or one typed in."""
    stop = _guard()
    if stop:
        return stop
    db = get_db()
    start, end, key = chosen_period(db, request.form)
    to = (request.form.get("to") or "").strip() or report_settings(db)["email_to"]
    back = redirect(url_for("pos.reports", start=start, end=end, p=key))
    try:
        if not to:
            raise ValueError("Type the email address to send the report to.")
        from .email import send_or_queue
        fig = figures(db, start, end)
        label = period_label(start, end)
        msg = send_or_queue(db, to, f"POS sales report: {label}", summary_text(fig, label, g.company["name"])
                            + "\n\nThe full report is attached as a PDF.",
                            (pdf_name(start, end), report_pdf(db, fig, label)),
                            "pos_report")
        audit(db, "pos_report_email", f"{start} to {end} to {to}")
        db.commit()
        flash(msg, "ok")
    except ValueError as e:
        db.rollback()
        flash(str(e), "error")
    return back


def z_report_text(db, sh, fig, company_name):
    m, tl = request_money, request_labels()
    users = {u["id"]: u["full_name"] or u["username"] for u in db.execute("SELECT id, full_name, username FROM users")}
    v = sh["variance"] or 0
    out = [f"{company_name}: Z-report, {sh['till_name']}",
           f"Opened {sh['opened_at'][:16]} by {users.get(sh['opened_by'], 'Unknown')}",
           f"Closed {sh['closed_at'][:16]} by {users.get(sh['closed_by'], 'Unknown')}", "",
           f"Sales: {fig.get('count', 0)}  {m(fig.get('total', 0))}",
           f"  Cash {m(fig.get('cash', 0))}, card {m(fig.get('card', 0))}",
           f"Refunds: {fig.get('refunds', 0)}  cash -{m(fig.get('refund_cash', 0))}, "
           f"card -{m(fig.get('refund_card', 0))}",
           f"Voids: {fig.get('voids', 0)}  {m(fig.get('void_total', 0))}",
           f"Discounts: {m(fig.get('discounts', 0))}"]
    if tl["has_tax"]:
        out.append(f"{tl['tax']} collected: {m(fig.get('gst', 0))}")
    out += ["", f"Float: {m(fig.get('float', 0))}", f"Cash expected: {m(sh['expected'] or 0)}",
            f"Cash counted: {m(sh['counted'] or 0)}",
            "Drawer: " + ("exactly right" if not v else f"{'over' if v > 0 else 'short'} by {m(abs(v))}")
            + (f" ({sh['reason']})" if sh["reason"] else "")]
    if sh["deposit"]:
        out.append(f"Banked: {m(sh['deposit'])}")
    if fig.get("by_cashier"):
        out += ["", "By cashier:"] + [f"  {c['name']}: {c['sales']} sales, {m(c['net'])}" for c in fig["by_cashier"]]
    return "\n".join(out)


def email_z_report(db, shift_id):
    """After a till is closed: queue its Z-report for the reports address, if that is turned on. Never stops the
    close (the till is already closed and the books posted): a problem is only written to the log."""
    try:
        s = report_settings(db)
        if not s["email_on_close"] or not s["email_to"] or not _email_ready(db):
            return None
        from .. import mailer
        sh = db.execute("SELECT s.*, t.name till_name FROM pos_shifts s JOIN pos_tills t ON t.id=s.till_id"
                        " WHERE s.id=?", (shift_id,)).fetchone()
        fig = json.loads(sh["summary"]) if sh["summary"] else {}
        qid = mailer.queue(db, s["email_to"], f"Z-report: {sh['till_name']}, {sh['closed_at'][:10]}",
                           z_report_text(db, sh, fig, g.company["name"]), None, "pos_z_report", shift_id)
        db.commit()
        _send_soon(current_app._get_current_object(), g.get("db_path") or current_app.config["DATABASE"])
        return qid
    except (ValueError, sqlite3.Error, KeyError, TypeError) as e:
        current_app.logger.warning("Couldn't queue the Z-report email: %s", e)
        return None


def _send_soon(app, path):
    """Send the outbox in the background, so closing the till never waits for the email server."""
    if app.config.get("TESTING") and not app.config.get("SEND_EMAIL_IN_BACKGROUND"):
        return
    import threading

    def run():
        from .. import mailer
        con = sqlite3.connect(path, timeout=30)
        con.row_factory = sqlite3.Row
        try:
            mailer.send_pending(con)
        except (OSError, sqlite3.Error) as e:
            app.logger.warning("Sending the Z-report email failed: %s", e)
        finally:
            con.close()
    threading.Thread(target=run, daemon=True).start()


from . import pos_insights  # noqa: E402,F401  2.13.0: detailed reports and the Today screen's drill-through
from . import pos_sales_report  # noqa: E402,F401  8 Dec 2026: the back-office Sales report and the Promotions report
from . import pos_more_reports  # noqa: E402,F401  9 Dec 2026: Trends, Product performance and Stock value
