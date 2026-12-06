"""A customer's (or supplier's) page as one timeline: quotes, orders, invoices, credit notes, payments, bookings and
notes, newest first, with what they owe now, what they paid this year and when you were last in touch."""
from datetime import date

from flask import g, url_for

from .. import perms
from ..ledger import fy_start
from .today import features, show_bookings

SHOW = [("all", "Everything"), ("docs", "Quotes & invoices"), ("pay", "Payments"), ("bk", "Bookings"),
        ("notes", "Notes"), ("em", "Emails"), ("files", "Files")]
MAX_SCAN = 5000   # files looked at in Documents\\Riyeser for one page


def emails_for(db, c, doc_ids):
    """Emails sent (or waiting) to this customer: to their address, or about one of their documents."""
    try:
        marks = ",".join("?" * len(doc_ids)) or "NULL"
        return db.execute(
            "SELECT id, to_addr, subject, status, kind, created_at, sent_at, attachment_name FROM email_queue"
            f" WHERE (? <> '' AND lower(to_addr)=lower(?)) OR (kind='document' AND ref_id IN ({marks}))"
            " ORDER BY id DESC LIMIT 200", ((c["email"] or "").strip(), (c["email"] or "").strip(), *doc_ids)).fetchall()
    except Exception:
        return []   # email has never been set up on this company file


def owns_file(db, c, filename):
    """Is this file (named "<date> <customer> <type> <number>") this customer's? Their name is in it, and no longer
    name of another customer that starts the same way ("Ana Roofing" vs "Ana Roofing Supplies") is."""
    import os
    from ..pdf import safe_name
    stem = f" {os.path.splitext(filename)[0].lower()} "
    if f" {safe_name(c['name']).lower()} " not in stem:
        return False
    for r in db.execute("SELECT name FROM contacts WHERE id<>? AND length(name)>length(?) AND lower(name) LIKE ?",
                        (c["id"], c["name"], c["name"].lower().replace("%", "").replace("_", "") + "%")):
        if f" {safe_name(r['name']).lower()} " in stem:
            return False
    return True


def files_for(db, c):
    """PDFs and other files in Documents\\Riyeser whose name has this customer's name in it (how Riyeser names what it
    saves: "<date> <customer> <type> <number>.pdf"), newest first."""
    import os
    from ..pdf import docs_root, safe_name
    root = docs_root()
    name = f" {safe_name(c['name']).lower()} "
    out, seen = [], 0
    if not root.is_dir() or len(name.strip()) < 2:
        return out
    for here, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if not d.startswith(".")][:200]
        if here[len(str(root)):].count(os.sep) > 4:
            dirs[:] = []
        for f in files:
            seen += 1
            if name in f" {os.path.splitext(f)[0].lower()} " and owns_file(db, c, f):
                p = os.path.join(here, f)
                try:
                    st = os.stat(p)
                except OSError:
                    continue
                out.append(dict(name=f, rel=os.path.relpath(p, root).replace(os.sep, "/"), size=st.st_size,
                                when=st.st_mtime))
        if seen > MAX_SCAN:
            break
    out.sort(key=lambda x: -x["when"])
    return out[:100]


def _doc_item(d, sale, link):
    if d["kind"] == "credit":
        what, dot, short = ("Credit note" if sale else "Supplier credit"), "crd", "CN"
    elif d["kind"] == "payment_credit":
        what, dot, short = "Credit from a payment", "crd", "CR"
    elif d["status"] == "quote":
        what, dot, short = "Quote", "quo", "Q"
    elif d["status"] == "order":
        what, dot, short = ("Order" if sale else "Purchase order"), "quo", "O"
    else:
        what, dot, short = ("Invoice" if sale else "Bill"), "inv", "INV" if sale else "BILL"
    return dict(date=d["date"], sort=f"{d['date']} {d['created_at'] or ''}", group="docs", dot=dot, short=short,
                title=f"{what} {d['number']}", amount=abs(d["total"]), doc=d, link=link)


def contact_page(db, c, show="all"):
    sale = c["kind"] == "customer"
    side = "sale" if sale else "purchase"
    f = features()
    today = g.get("today") or date.today().isoformat()
    # Riyeser POS has no invoice screens: its sales show here without a link
    doc_link = f["product"] != "pos"
    items = []
    docs = db.execute("SELECT * FROM documents WHERE contact_id=? AND side=? ORDER BY date DESC, id DESC",
                      (c["id"], side)).fetchall()
    for d in docs:
        items.append(_doc_item(d, sale, url_for("documents.view", doc_id=d["id"]) if doc_link else None))
    pays = db.execute("SELECT p.*, a.name bank FROM payments p JOIN accounts a ON a.id=p.bank_account_id"
                      " WHERE p.contact_id=? ORDER BY p.date DESC, p.id DESC", (c["id"],)).fetchall()
    paid_for = {}
    for a in db.execute("SELECT a.payment_id, d.number FROM payment_allocations a JOIN documents d ON d.id=a.document_id"
                        " JOIN payments p ON p.id=a.payment_id WHERE p.contact_id=?", (c["id"],)):
        paid_for.setdefault(a["payment_id"], []).append(a["number"])
    for p in pays:
        items.append(dict(date=p["date"], sort=f"{p['date']} ~{p['id']:09d}", group="pay", dot="pay", short="$",
                          title=("Payment received" if p["direction"] == "in" else "Payment made"),
                          amount=p["amount"], pay=p, paid_for=paid_for.get(p["id"], []), link=None))
    bks = []
    if sale and show_bookings(db, f):
        from .bookings import customer_bookings
        bks = customer_bookings(db, c["id"])
        for b in bks:
            items.append(dict(date=b["starts_at"][:10], sort=b["starts_at"].replace("T", " "), group="bk", dot="bk",
                              short="BK", title=b["service"] or b["title"] or "Booking", booking=b, amount=None,
                              link=url_for("core.bookings_app") if not f["bookings_here"] else
                              url_for("bookings.edit", bid=b["id"])))
    notes = db.execute("SELECT n.*, u.full_name ufull, u.username uname, d.full_name dfull, d.username dname,"
                       " a.full_name afull, a.username aname"
                       " FROM contact_notes n LEFT JOIN users u ON u.id=n.user_id LEFT JOIN users d ON d.id=n.done_by"
                       " LEFT JOIN users a ON a.id=n.assigned_to"
                       " WHERE n.contact_id=? ORDER BY n.date DESC, n.id DESC", (c["id"],)).fetchall()
    for n in notes:
        items.append(dict(date=n["date"], sort=f"{n['date']} {n['created_at']}", group="notes", dot="note", short="N",
                          title="Note", note=n, amount=None, link=None))
    from datetime import datetime
    for e in emails_for(db, c, [d["id"] for d in docs]):
        when = (e["sent_at"] or e["created_at"] or "")[:19]
        items.append(dict(date=when[:10], sort=when.replace("T", " "), group="em", dot="em", short="@",
                          title=e["subject"], email=e, amount=None, link=None))
    try:
        received = db.execute("SELECT * FROM inbox_emails WHERE contact_id=? ORDER BY sent_at DESC LIMIT 200",
                              (c["id"],)).fetchall()
    except Exception:
        received = []
    for e in received:
        items.append(dict(date=e["sent_at"][:10], sort=e["sent_at"], group="em", dot="em", short="@",
                          title=e["subject"] or "(no subject)", inbound=e, amount=None, link=None))
    for fl in files_for(db, c):
        when = datetime.fromtimestamp(fl["when"]).strftime("%Y-%m-%d %H:%M:%S")
        items.append(dict(date=when[:10], sort=when, group="files", dot="file", short="F", title=fl["name"], file=fl,
                          amount=None, link=url_for("contacts.file", cid=c["id"], rel=fl["rel"])))
    counts = {k: sum(1 for i in items if k == "all" or i["group"] == k) for k, _ in SHOW}
    if show not in counts:
        show = "all"
    shown = sorted((i for i in items if show == "all" or i["group"] == show), key=lambda i: i["sort"], reverse=True)

    # totals
    owed = sum(d["total"] - d["amount_paid"] for d in docs if d["status"] == "open")
    year_from = fy_start(db, today)
    paid_year = sum(p["amount"] for p in pays if not p["voided"] and p["date"] >= year_from and
                    p["direction"] == ("in" if sale else "out"))
    overdue = sum(d["total"] - d["amount_paid"] for d in docs if d["status"] == "open" and d["kind"] == "invoice"
                  and d["due_date"] and d["due_date"] < today)
    touch = [n["date"] for n in notes] + [p["date"] for p in pays if not p["voided"]] + \
        [d["date"] for d in docs if d["status"] != "void"] + \
        [b["starts_at"][:10] for b in bks if b["starts_at"][:10] <= today and b["status"] not in ("cancelled",)] + \
        [e["sent_at"][:10] for e in received]
    touch = [t for t in touch if t <= today]
    last = max(touch) if touch else None
    last_ago = (date.fromisoformat(today) - date.fromisoformat(last)).days if last else None
    follow = [n for n in notes if n["follow_up_on"] and not n["done_at"]]
    follow.sort(key=lambda n: n["follow_up_on"])
    area = "sales" if sale else "purchases"
    from .. import crm   # leads and deals
    deals, owner = [], None
    if sale and f["product"] != "pos":
        deals = crm.for_contact(db, c["id"])
        db.commit()   # what sync worked out from the quotes is kept
        if c["owner_id"]:
            owner = db.execute("SELECT full_name, username FROM users WHERE id=?", (c["owner_id"],)).fetchone()
    from .. import assist
    ai, summary = assist.status(db), None
    if sale and f["product"] != "pos":
        summary = db.execute("SELECT * FROM ai_summaries WHERE contact_id=?", (c["id"],)).fetchone()
    return dict(ai=ai, ai_summary=summary, deals=deals, owner=owner, people=crm.users(db), log_kinds=crm.LOG_KINDS, stage_names=dict(crm.STAGES),
                items=shown, counts=counts, show=show, shows=[s for s in SHOW if (s[0] != "bk" or bks) and (s[0] not in ("em", "files") or counts[s[0]])],
                balance=owed, overdue=overdue, paid_year=paid_year, year_from=year_from, last=last,
                last_ago=last_ago, follow=follow, today=today, doc_link=doc_link,
                can_note=perms.can(area, perms.EDIT), can_full=perms.can(area, perms.FULL),
                pos_here=f["product"] == "pos", purchases_here=f["purchases"])

