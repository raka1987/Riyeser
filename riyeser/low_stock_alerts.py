"""Low-stock emails (POS 2.13.0, P1; register POS-10): a daily summary to the administrators who ask for it.

Off until an administrator turns it on (Products > Low stock > "Email a daily low-stock summary"). Nothing pops up.
Once a day, the first time Riyeser is used that day (in the business's own date), the products that have *newly*
fallen to or below their reorder level are emailed through the ordinary email outbox (riyeser/mailer.py), so a
message that can't be sent stays in the outbox and is tried again (up to 5 times), and every message is in the
delivery list. A product is not emailed again while it stays low; once it is back above its level ("recovered")
it can be emailed again the next time it runs low. With more than one stock location, each location counts on its own.

Recipients: only active administrators' own email addresses (the address on their user, used for "Forgot
password?" codes too), each ticked by an administrator. No other address can be typed in, so stock figures go only
to people who may see them.

company.low_stock_email: JSON {"on": true, "to": [user ids], "last_run": "2026-12-04"}
low_stock_alerts: one row per product (and location) emailed as low; recovered_at is set when it goes back up.
"""
import json

KIND = "low_stock"


def ensure_schema(db):
    have = {r["name"] for r in db.execute("PRAGMA table_info(company)")}
    if "low_stock_email" not in have:
        db.execute("ALTER TABLE company ADD COLUMN low_stock_email TEXT")
    db.execute("""CREATE TABLE IF NOT EXISTS low_stock_alerts (
        id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id),
        location_id INTEGER REFERENCES stock_locations(id), qty REAL NOT NULL, level REAL NOT NULL,
        alerted_on TEXT NOT NULL, recovered_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    db.execute("CREATE INDEX IF NOT EXISTS low_stock_alerts_open ON low_stock_alerts(item_id, location_id)"
               " WHERE recovered_at IS NULL")


def settings(db):
    r = db.execute("SELECT low_stock_email FROM company WHERE id=1").fetchone()
    try:
        s = json.loads(r[0]) if r and r[0] else {}
    except ValueError:
        s = {}
    return dict(on=bool(s.get("on")), to=[int(x) for x in s.get("to") or [] if str(x).isdigit()],
                last_run=s.get("last_run") or "")


def _save(db, s):
    db.execute("UPDATE company SET low_stock_email=? WHERE id=1", (json.dumps(s),))


def admins(db):
    """Active administrators, with whether each has an email address."""
    return db.execute("SELECT id, username, COALESCE(NULLIF(full_name,''), username) name, email FROM users"
                      " WHERE role='admin' AND active=1 ORDER BY 3 COLLATE NOCASE").fetchall()


def recipients(db, s=None):
    s = s or settings(db)
    want = set(s["to"])
    return [a for a in admins(db) if a["id"] in want and a["email"] and "@" in a["email"]]


def save_settings(db, on, to_ids, user):
    from .db import audit
    ok = {a["id"] for a in admins(db) if a["email"] and "@" in a["email"]}
    to = sorted({int(x) for x in to_ids if str(x).isdigit() and int(x) in ok})
    if on and not to:
        raise ValueError("Tick at least one administrator to email (an administrator needs an email address on "
                         "their user first).")
    s = settings(db)
    s.update(on=bool(on), to=to)
    _save(db, s)
    audit(db, "low_stock_email", f"{'on' if on else 'off'} to {len(to)} administrator(s) by {user['username']}")


def low_now(db):
    """{(item_id, location_id or None): row} for every product at or below its reorder level now."""
    from .views.reorder import low_stock
    from .locations import several, stores
    out = {}
    if several(db):
        from .locations import default_id
        main = default_id(db)
        for loc in stores(db):
            # a product never kept at another location (no stock and no level of its own there) isn't low there
            kept = None if loc["id"] == main else {r[0] for r in db.execute(
                "SELECT item_id FROM stock_levels WHERE location_id=? UNION SELECT item_id FROM location_levels"
                " WHERE location_id=?", (loc["id"], loc["id"]))}
            for r in low_stock(db, location_id=loc["id"]):
                if kept is None or r["id"] in kept:
                    out[(r["id"], loc["id"])] = dict(r, location=loc["name"], location_id=loc["id"])
    else:
        for r in low_stock(db):
            out[(r["id"], None)] = dict(r, location="", location_id=None)
    return out


def check(db, today):
    """Mark recovered products, and return (new, still_low): what is newly low (and not emailed yet) and how many
    others are still low from before. Records the new ones as emailed-about (call it only when emailing)."""
    low = low_now(db)
    open_ = {(r["item_id"], r["location_id"]): r for r in db.execute(
        "SELECT * FROM low_stock_alerts WHERE recovered_at IS NULL")}
    for key, r in open_.items():
        if key not in low:
            db.execute("UPDATE low_stock_alerts SET recovered_at=? WHERE id=?", (today, r["id"]))
    new = [row for key, row in sorted(low.items(), key=lambda kv: (kv[1]["location"], kv[1]["sku"]))
           if key not in open_]
    return new, len(low) - len(new)


def body(db, new, still, company):
    lines = [f"Low stock at {company}", "",
             f"{len(new)} product{' has' if len(new) == 1 else 's have'} fallen to or below the reorder level since "
             f"the last summary:", ""]
    for r in new:
        where = f" at {r['location']}" if r.get("location") else ""
        sup = f" · supplier: {r['supplier_name']}" if r.get("supplier_name") else ""
        lines.append(f"  • {r['name']} ({r['sku']}){where}: {max(r['qty_on_hand'], 0):g} left, reorder level "
                     f"{r['reorder_level']:g}; suggested order {r['suggested']:g}{sup}")
    if still:
        lines += ["", f"{still} other product{' is' if still == 1 else 's are'} still low from before (not repeated "
                      f"here; see Low stock)."]
    lines += ["", "Open Riyeser and go to Low stock (in the Products or Inventory menu) to order more.",
              "You get this because an administrator ticked you under Low stock > Email a daily low-stock summary."]
    return "\n".join(lines)


def run(db, today, force=False):
    """Email what is newly low (once a day unless force). Returns the number of emails queued."""
    from . import mailer
    s = settings(db)
    if not s["on"] or (s["last_run"] == today and not force):
        return 0
    to = recipients(db, s)
    s["last_run"] = today
    _save(db, s)
    if not to or not mailer.settings(db):
        return 0      # nothing to send to (yet): the products are emailed once email is set up
    new, still = check(db, today)
    if not new:
        return 0
    company = db.execute("SELECT name FROM company WHERE id=1").fetchone()[0]
    text = body(db, new, still, company)
    subject = f"Low stock: {len(new)} product{'' if len(new) == 1 else 's'} to reorder"
    for a in to:
        mailer.queue(db, a["email"], subject, text, kind=KIND)
    for r in new:
        db.execute("INSERT INTO low_stock_alerts (item_id, location_id, qty, level, alerted_on) VALUES (?,?,?,?,?)",
                   (r["id"], r["location_id"], r["qty_on_hand"],
                    r["reorder_level"], today))
    from .db import audit
    audit(db, "low_stock_email_sent", f"{len(new)} products to {len(to)} administrator(s)")
    return len(to)


def preview(db, today):
    """(subject, text) of what would be sent now, without recording anything."""
    db.execute("SAVEPOINT low_preview")
    try:
        new, still = check(db, today)
    finally:
        db.execute("ROLLBACK TO low_preview")
        db.execute("RELEASE low_preview")
    company = db.execute("SELECT name FROM company WHERE id=1").fetchone()[0]
    if not new:
        return None, None
    return (f"Low stock: {len(new)} product{'' if len(new) == 1 else 's'} to reorder", body(db, new, still, company))


def log(db, limit=10):
    return db.execute("SELECT * FROM email_queue WHERE kind=? ORDER BY id DESC LIMIT ?", (KIND, limit)).fetchall()


def run_due(app, db):
    """From each page load (riyeser/__init__.py): at most once a day, never stopping the page."""
    if app.config.get("TESTING") and not app.config.get("LOW_STOCK_EMAIL_IN_TESTS"):
        return
    try:
        s = settings(db)
        if not s["on"]:
            return
        from .biz_time import today_iso
        today = today_iso(db)
        if s["last_run"] == today:
            return
        run(db, today)
        db.commit()
    except Exception as e:  # noqa: BLE001 - an email summary must never stop the program being used
        db.rollback()
        app.logger.warning("Low-stock email: %s", e)
