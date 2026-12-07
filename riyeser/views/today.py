"""The Today screen (the home screen) and what each Riyeser app has, for it and the customer page."""
from datetime import date, timedelta

from flask import g

from .. import perms


def features():
    """What this app has. One code base makes five apps (riyeser/edition.py); run from source, everything is here."""
    from ..edition import app_product
    p = app_product()
    return {
        "product": p,
        "purchases": p not in ("invoices", "bookings", "pos"),
        "stock": p not in ("invoices", "bookings"),
        "bookings_here": p in (None, "bookings"),   # Accounting, Invoices and POS open Riyeser Bookings separately
        "expenses": p in (None, "basic", "enterprise"),
        "overview": p in (None, "basic", "enterprise"),
    }


def _has_bookings(db):
    try:
        return db.execute("SELECT 1 FROM bookings LIMIT 1").fetchone() is not None
    except Exception:
        return False


def show_bookings(db, f=None):
    """Bookings show where the app has them, or where the company file has some (made in Riyeser Bookings)."""
    f = f or features()
    return perms.can("bookings") and (f["bookings_here"] or _has_bookings(db))


def visible_kinds():
    return [k for k, area in (("customer", "sales"), ("supplier", "purchases")) if perms.can(area)]


def follow_ups_due(db, day, limit=20):
    kinds = visible_kinds()
    if not kinds:
        return []
    return db.execute(
        "SELECT n.*, c.name cname, c.kind ckind, c.phone cphone, u.full_name ufull, u.username uname,"
        " a.full_name afull, a.username aname FROM contact_notes n JOIN contacts c ON c.id=n.contact_id"
        " LEFT JOIN users u ON u.id=n.user_id LEFT JOIN users a ON a.id=n.assigned_to"
        f" WHERE n.follow_up_on IS NOT NULL AND n.follow_up_on<=? AND n.done_at IS NULL"
        f" AND c.kind IN ({','.join('?' * len(kinds))}) ORDER BY n.follow_up_on, n.id LIMIT ?",
        (day, *kinds, limit)).fetchall()


def _jobs_today(db, day):
    from .. import bk_local as K
    from .book_job import STATUS_WORDS, _hm
    try:
        K.ensure_schema(db)
        rows = db.execute("SELECT b.*, s.name sname, c.name cname FROM bk2_bookings b LEFT JOIN bk2_services s"
                          " ON s.id=b.service_id LEFT JOIN contacts c ON c.id=b.contact_id WHERE substr(b.starts,1,10)=?"
                          " AND b.status NOT IN ('cancelled','no_show') ORDER BY b.starts", (day,)).fetchall()
    except Exception:  # noqa: BLE001
        return []
    out = []
    for b in rows:
        st = K._t(b["starts"])
        out.append(dict(id=b["id"], time=_hm(st.hour * 60 + st.minute), cname=b["cname"] or "", sname=b["sname"] or "Job",
                        who=K.who_of(db, b["id"]) or "Unassigned", status=STATUS_WORDS.get(b["status"], b["status"]),
                        raw=b["status"]))
    return out


def today_data(db):
    day = g.get("today") or date.today().isoformat()
    d = date.fromisoformat(day)
    monday = (d - timedelta(days=d.weekday())).isoformat()
    f = features()
    out = {"today": day, "monday": monday, "f": f, "label": f"{d:%A} {d.day} {d:%B %Y}"}
    if perms.can("sales"):
        out["sales"] = db.execute(
            "SELECT COALESCE(SUM(total),0) s, COUNT(CASE WHEN kind='invoice' THEN 1 END) n FROM documents"
            " WHERE side='sale' AND status IN ('open','paid') AND kind IN ('invoice','credit') AND date=?",
            (day,)).fetchone()
        out["money_in"] = db.execute(
            "SELECT COALESCE(SUM(amount),0) s, COUNT(*) n FROM payments WHERE direction='in' AND voided=0"
            " AND date BETWEEN ? AND ?", (monday, day)).fetchone()
        out["unpaid"] = db.execute(
            "SELECT d.*, c.name cname, (d.due_date IS NOT NULL AND d.due_date < ?) overdue FROM documents d"
            " JOIN contacts c ON c.id=d.contact_id WHERE d.side='sale' AND d.status='open' AND d.kind='invoice'"
            " ORDER BY overdue DESC, d.due_date, d.id LIMIT 8", (day,)).fetchall()
        out["owed"] = db.execute(
            "SELECT COALESCE(SUM(total-amount_paid),0) s, COUNT(*) n,"
            " COALESCE(SUM(CASE WHEN due_date < ? THEN total-amount_paid END),0) over_s,"
            " COUNT(CASE WHEN due_date < ? THEN 1 END) over_n"
            " FROM documents WHERE side='sale' AND status='open' AND kind='invoice'", (day, day)).fetchone()
    if perms.can("sales") and f["product"] != "pos":   # the till has its own sales screens
        from flask import request
        from .. import sales_glance
        from .. import countries as C
        out["glance"] = sales_glance.glance(db, day, request.args.get("range", sales_glance.DEFAULT_RANGE),
                                            C.request_money)
    if perms.can("bookings") and f["product"] not in ("pos", "estimate"):
        from .book_job import licences_due   # staff licences running out (Setup › Team)
        due = licences_due(db)
        if due:
            out["licences"] = due
    if f["purchases"] and perms.can("purchases"):
        week = (d + timedelta(days=7)).isoformat()
        out["bills"] = db.execute(
            "SELECT d.*, c.name cname, (d.due_date IS NOT NULL AND d.due_date < ?) overdue FROM documents d"
            " JOIN contacts c ON c.id=d.contact_id WHERE d.side='purchase' AND d.status='open' AND d.kind='invoice'"
            " AND (d.due_date IS NULL OR d.due_date <= ?) ORDER BY overdue DESC, d.due_date, d.id LIMIT 8",
            (day, week)).fetchall()
        out["owe"] = db.execute(
            "SELECT COALESCE(SUM(total-amount_paid),0) s, COUNT(*) n FROM documents WHERE side='purchase'"
            " AND status='open' AND kind='invoice' AND (due_date IS NULL OR due_date <= ?)", (week,)).fetchone()
    if f["stock"] and perms.can("stock") and db.execute(
            "SELECT 1 FROM items WHERE is_inventoried=1 AND active=1 LIMIT 1").fetchone():
        out["low_stock"] = db.execute(
            "SELECT * FROM items WHERE is_inventoried=1 AND active=1 AND qty_on_hand<=reorder_level"
            " ORDER BY qty_on_hand - reorder_level, sku LIMIT 8").fetchall()
    if f["product"] not in ("pos", "bookings", "estimate") and perms.can("bookings"):
        out["jobs_today"] = _jobs_today(db, day)   # Jobs: this company file's own calendar, no other program needed
    if show_bookings(db, f) and f["product"] != "invoices":   # Invoices has Jobs instead
        from .bookings import day_bookings
        out["bookings"] = [b for b in day_bookings(db, d) if b["status"] not in ("cancelled",)]
    if visible_kinds():
        out["follow_ups"] = follow_ups_due(db, day)
    if perms.can("sales") and f["product"] != "pos":   # the till has no quotes or invoices of its own to chase
        from .. import follow_rules
        from .follow_ups import with_words
        out["suggested"] = with_words(follow_rules.suggestions(db, day))[:12]
    if perms.can("sales") or perms.can("bookings"):
        from .. import online
        try:
            out["online_new"] = online.new_for_today(db)
        except Exception:
            out["online_new"] = []
        if not out["online_new"]:
            out.pop("online_new")
    if f["expenses"] and perms.can("expenses", perms.FULL):
        out["claims"] = db.execute("SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM expense_claims"
                                   " WHERE status='waiting'").fetchone()
    return out
