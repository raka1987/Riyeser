"""Leads and the pipeline: a deal is one piece of work a customer might buy, from the first enquiry to won or lost.

Stages: New lead, Contacted, Site visit / measured, Quoted, then Won or Lost. A deal follows its quote by itself
(sync): a quote made for the customer after the deal started is linked to it and moves it to Quoted; accepting the
quote (or making it into an invoice) wins it; declining it loses it, with the reason given. Customers also get an
owner, a lead source and tags. Website enquiries arrive as new leads (riyeser/online.py)."""
from datetime import date, datetime

STAGES = [("new", "New lead"), ("contacted", "Contacted"), ("visit", "Site visit / measured"), ("quoted", "Quoted"),
          ("won", "Won"), ("lost", "Lost")]
STAGE_NAMES = dict(STAGES)
OPEN = ("new", "contacted", "visit", "quoted")
LOG_KINDS = [("call", "Called"), ("message", "Left a message"), ("visit", "Visited"), ("email", "Emailed")]
SOURCES = ("Website", "Phone call", "Walk-in", "Referral", "Repeat customer", "Facebook", "Google", "Other")
STALLED_DAYS = 7   # an open deal with nothing logged for this long shows as stalled


def ensure_tables(db):
    db.execute("""CREATE TABLE IF NOT EXISTS deals (
        id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL REFERENCES contacts(id),
        title TEXT NOT NULL, value INTEGER,                      -- cents; NULL = use the linked quote's total
        stage TEXT NOT NULL DEFAULT 'new', source TEXT, owner_id INTEGER REFERENCES users(id),
        expected_on TEXT,                                        -- when they expect to decide
        quote_id INTEGER REFERENCES documents(id), lost_reason TEXT,
        stage_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),   -- when it reached this stage
        closed_at TEXT, created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    db.execute("CREATE INDEX IF NOT EXISTS deals_contact ON deals(contact_id)")
    db.execute("CREATE INDEX IF NOT EXISTS deals_stage ON deals(stage)")
    notes = {r["name"] for r in db.execute("PRAGMA table_info(contact_notes)")}
    for col, ddl in (("assigned_to", "INTEGER REFERENCES users(id)"),   # whose task the call-back is
                     ("kind", "TEXT"),                                  # NULL/note, call, message, visit, email
                     ("deal_id", "INTEGER REFERENCES deals(id)")):      # the deal it's about, if any
        if col not in notes:
            db.execute(f"ALTER TABLE contact_notes ADD COLUMN {col} {ddl}")
    have = {r["name"] for r in db.execute("PRAGMA table_info(contacts)")}
    for col, ddl in (("owner_id", "INTEGER REFERENCES users(id)"),   # who looks after this customer
                     ("source", "TEXT"),                              # how they found you
                     ("tags", "TEXT")):                               # comma-separated, e.g. "Commercial, VIP"
        if col not in have:
            db.execute(f"ALTER TABLE contacts ADD COLUMN {col} {ddl}")


def clean_tags(text):
    out, seen = [], set()
    for t in str(text or "").split(","):
        t = " ".join(t.split())[:40]
        if t and t.lower() not in seen:
            seen.add(t.lower())
            out.append(t)
    return ", ".join(out[:20]) or None


def _now():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def _note(db, contact_id, text, user_id=None):
    db.execute("INSERT INTO contact_notes (contact_id, date, note, user_id) VALUES (?,?,?,?)",
               (contact_id, date.today().isoformat(), text, user_id))


def create(db, contact_id, title, stage="new", value=None, source=None, owner_id=None, expected_on=None,
           user_id=None, quote_id=None):
    title = " ".join(str(title or "").split())[:200]
    if not title:
        raise ValueError("Give the deal a short name, like \"Roof repair\" or \"New deck\".")
    if stage not in STAGE_NAMES:
        raise ValueError("Pick a stage.")
    closed = _now() if stage in ("won", "lost") else None
    did = db.execute("INSERT INTO deals (contact_id, title, value, stage, source, owner_id, expected_on, quote_id,"
                     " closed_at, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)",
                     (contact_id, title, value, stage, source, owner_id, expected_on, quote_id, closed,
                      user_id)).lastrowid
    if source:
        db.execute("UPDATE contacts SET source=? WHERE id=? AND (source IS NULL OR source='')", (source, contact_id))
    return did


def move(db, deal_id, stage, lost_reason=None, user_id=None, log=True):
    d = db.execute("SELECT * FROM deals WHERE id=?", (deal_id,)).fetchone()
    if not d:
        raise ValueError("That deal isn't there any more.")
    if stage not in STAGE_NAMES:
        raise ValueError("Pick a stage.")
    if stage == d["stage"]:
        return d
    reason = (lost_reason or "").strip()[:300] or None
    if stage == "lost" and not reason and log:
        raise ValueError("Say why it was lost (for example: went with a cheaper quote). It helps the win-rate report.")
    db.execute("UPDATE deals SET stage=?, stage_at=?, closed_at=?, lost_reason=? WHERE id=?",
               (stage, _now(), _now() if stage in ("won", "lost") else None, reason if stage == "lost" else None,
                deal_id))
    if log:
        _note(db, d["contact_id"], f"Deal \"{d['title']}\" moved to {STAGE_NAMES[stage]}"
              + (f": {reason}" if stage == "lost" and reason else "."), user_id)
    return db.execute("SELECT * FROM deals WHERE id=?", (deal_id,)).fetchone()


def sync(db):
    """Deals follow their quotes. Safe to run any time; changes only what the quotes say."""
    for d in db.execute("SELECT * FROM deals WHERE stage IN ('new','contacted','visit') AND quote_id IS NULL"
                        " ORDER BY created_at, id").fetchall():
        q = db.execute("SELECT id FROM documents WHERE side='sale' AND status='quote' AND contact_id=? AND date>=?"
                       " AND id NOT IN (SELECT quote_id FROM deals WHERE quote_id IS NOT NULL) ORDER BY date, id LIMIT 1",
                       (d["contact_id"], d["created_at"][:10])).fetchone()
        if q:
            db.execute("UPDATE deals SET quote_id=? WHERE id=?", (q["id"], d["id"]))
    rows = db.execute("SELECT d.id, d.stage, q.quote_status, q.quote_status_note, q.converted_to FROM deals d"
                      " JOIN documents q ON q.id=d.quote_id WHERE d.stage IN ('new','contacted','visit','quoted')"
                      ).fetchall()
    for r in rows:
        if r["converted_to"] or r["quote_status"] == "accepted":
            move(db, r["id"], "won", log=False)
        elif r["quote_status"] == "declined":
            move(db, r["id"], "lost", r["quote_status_note"] or "Quote declined", log=False)
        elif r["stage"] != "quoted":
            move(db, r["id"], "quoted", log=False)


def worth(d):
    """The deal's value in cents: its own, else its quote's total."""
    return d["value"] if d["value"] is not None else (d["qtotal"] or 0)


DEAL_SQL = ("SELECT d.*, c.name cname, c.phone cphone, c.email cemail, q.number qnumber, q.total qtotal,"
            " u.full_name ufull, u.username uname,"
            " (SELECT MAX(n.created_at) FROM contact_notes n WHERE n.contact_id=d.contact_id) last_note,"
            " (SELECT n.follow_up_on || ' · ' || n.note FROM contact_notes n WHERE n.deal_id=d.id"
            "  AND n.follow_up_on IS NOT NULL AND n.done_at IS NULL ORDER BY n.follow_up_on LIMIT 1) next_step"
            " FROM deals d JOIN contacts c ON c.id=d.contact_id LEFT JOIN documents q ON q.id=d.quote_id"
            " LEFT JOIN users u ON u.id=d.owner_id")


def _decorate(d, today):
    d = dict(d)
    d["worth"] = worth(d)
    since = max(x for x in (d["stage_at"], d["last_note"] or "", d["created_at"]))
    d["quiet_days"] = (today - date.fromisoformat(since[:10])).days
    d["stalled"] = d["stage"] in OPEN and d["quiet_days"] >= STALLED_DAYS
    d["stage_days"] = (today - date.fromisoformat(d["stage_at"][:10])).days
    d["late"] = bool(d["stage"] in OPEN and d["expected_on"] and d["expected_on"] < today.isoformat())
    return d


def board(db, owner_id=None, closed_days=30, today=None):
    """{stage: [deal, ...]} for the board, plus totals. Won and lost show for the last closed_days only."""
    today = today or date.today()
    sync(db)
    where, args = [], []
    if owner_id:
        where.append("d.owner_id=?")
        args.append(owner_id)
    where.append("(d.stage IN ('new','contacted','visit','quoted') OR d.closed_at >= date(?, ?))")
    args += [today.isoformat(), f"-{closed_days} days"]
    rows = db.execute(DEAL_SQL + " WHERE " + " AND ".join(where) + " ORDER BY d.stage_at DESC, d.id DESC",
                      args).fetchall()
    cols = {k: [] for k, _ in STAGES}
    for r in rows:
        cols[r["stage"]].append(_decorate(r, today))
    return [dict(key=k, name=n, deals=cols[k], total=sum(x["worth"] for x in cols[k]),
                 stalled=sum(1 for x in cols[k] if x["stalled"])) for k, n in STAGES]


def for_contact(db, contact_id, today=None):
    sync(db)
    today = today or date.today()
    return [_decorate(r, today) for r in db.execute(
        DEAL_SQL + " WHERE d.contact_id=? ORDER BY d.closed_at IS NOT NULL, d.created_at DESC", (contact_id,))]


def get(db, deal_id):
    r = db.execute(DEAL_SQL + " WHERE d.id=?", (deal_id,)).fetchone()
    return _decorate(r, date.today()) if r else None


def users(db):
    return db.execute("SELECT id, username, full_name FROM users WHERE active=1 ORDER BY COALESCE(full_name, username)"
                      ).fetchall()
