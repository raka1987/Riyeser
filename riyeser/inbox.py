"""Incoming email: read the business's mailbox (IMAP), read-only, and put each email from a customer (or supplier) on
their page. Emails from someone not in Riyeser wait in the Inbox, where one click makes them a new lead.

Read-only: the mailbox is opened with EXAMINE and messages are fetched with BODY.PEEK, so nothing is marked as read,
moved or deleted. Only new mail is read (by UID; the first check goes back 30 days). The text kept is the first part
of the plain-text body, and attachments are listed by name only. Everything stays in the company file on this PC.
Settings are on Setup, Email (an administrator); the password usually is an app password for Gmail or Microsoft 365."""
import email
import email.policy
import imaplib
import re
import socket
from datetime import date, datetime, timedelta
from email.utils import getaddresses, parseaddr, parsedate_to_datetime

FIELDS = ("imap_host", "imap_port", "imap_user", "imap_password", "imap_security", "imap_folder")
FIRST_DAYS = 30        # the first check reads this far back
MAX_FETCH = 200        # emails read in one check
KEEP_CHARS = 4000      # of each email's text
TIMEOUT = 20
EVERY_MINUTES = 5      # opening the Inbox checks again when the last check is older than this


def ensure_tables(db):
    cols = {r["name"] for r in db.execute("PRAGMA table_info(company)")}
    for col, ddl in [(f, "TEXT") for f in FIELDS] + [("imap_uidvalidity", "TEXT"), ("imap_last_uid", "INTEGER"),
                                                     ("imap_checked_at", "TEXT"), ("imap_error", "TEXT")]:
        if col not in cols:
            db.execute(f"ALTER TABLE company ADD COLUMN {col} {ddl}")
    db.execute("""CREATE TABLE IF NOT EXISTS inbox_emails (
        id INTEGER PRIMARY KEY, message_id TEXT UNIQUE, uid INTEGER,
        from_addr TEXT NOT NULL, from_name TEXT, to_addrs TEXT, subject TEXT, sent_at TEXT NOT NULL,   -- local time
        body TEXT, attachments TEXT,                     -- text cut short; attachment names, comma-separated
        contact_id INTEGER REFERENCES contacts(id),      -- who it's from, if we know them
        dismissed_at TEXT,                               -- an unknown sender's email someone cleared from the Inbox
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    db.execute("CREATE INDEX IF NOT EXISTS inbox_emails_contact ON inbox_emails(contact_id)")


def settings(db):
    c = db.execute("SELECT * FROM company WHERE id=1").fetchone()
    if not c["imap_host"]:
        return None
    user = c["imap_user"] or c["smtp_user"]
    pw = c["imap_password"] or c["smtp_password"]
    if not user or not pw:
        return None
    return dict(host=c["imap_host"], port=int(c["imap_port"] or (143 if c["imap_security"] in ("starttls", "none")
                                                                  else 993)),
                user=user, password=pw, security=c["imap_security"] or "ssl", folder=c["imap_folder"] or "INBOX")


def _connect(s):
    if s["security"] == "ssl":
        m = imaplib.IMAP4_SSL(s["host"], s["port"], timeout=TIMEOUT)
    else:
        m = imaplib.IMAP4(s["host"], s["port"], timeout=TIMEOUT)
        if s["security"] == "starttls":
            m.starttls()
    m.login(s["user"], s["password"])
    return m


connect = _connect   # tests swap this


def _text(msg):
    """The plain text of an email (or its HTML, stripped), and the names of its attachments."""
    names, text, html = [], None, None
    for part in msg.walk():
        if part.is_multipart():
            continue
        disp = (part.get_content_disposition() or "").lower()
        if disp == "attachment" or part.get_filename():
            names.append(str(part.get_filename() or "attachment")[:120])
            continue
        ctype = part.get_content_type()
        try:
            content = part.get_content()
        except (LookupError, ValueError, AssertionError):
            continue
        if ctype == "text/plain" and text is None:
            text = content
        elif ctype == "text/html" and html is None:
            html = content
    if text is None and html:
        text = re.sub(r"(?is)<(script|style).*?</\1>", " ", html)
        text = re.sub(r"(?s)<br\s*/?>|</p>|</div>", "\n", text)
        text = re.sub(r"(?s)<[^>]+>", " ", text)
        import html as _h
        text = _h.unescape(text)
    text = re.sub(r"[ \t\r\f\v]+", " ", text or "")
    text = re.sub(r"\n\s*\n+", "\n\n", text).strip()
    return text[:KEEP_CHARS], names[:20]


def _contact_for(db, addr):
    r = db.execute("SELECT id FROM contacts WHERE active=1 AND email IS NOT NULL AND lower(trim(email))=? ORDER BY"
                   " kind='customer' DESC, id LIMIT 1", (addr,)).fetchone()
    return r["id"] if r else None


def _local(dt):
    try:
        return dt.astimezone().strftime("%Y-%m-%d %H:%M:%S")
    except (ValueError, OverflowError, AttributeError):
        return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def check(db, now=None):
    """Read new mail. Returns (new emails kept, from people we know). Raises ValueError with words for a person."""
    s = settings(db)
    if not s:
        raise ValueError("Incoming email isn't set up: add it under Setup, Email.")
    c = db.execute("SELECT imap_uidvalidity, imap_last_uid FROM company WHERE id=1").fetchone()
    own = {a.lower() for a in (s["user"], db.execute("SELECT smtp_from FROM company WHERE id=1").fetchone()[0]) if a}
    kept = known = 0
    try:
        m = connect(s)
        try:
            typ, _ = m.select(f'"{s["folder"]}"', readonly=True)   # EXAMINE: nothing is changed in the mailbox
            if typ != "OK":
                raise ValueError(f"The folder \"{s['folder']}\" wasn't found in the mailbox.")
            validity = (m.untagged_responses.get("UIDVALIDITY") or [b""])[0]
            validity = validity.decode() if isinstance(validity, bytes) else str(validity)
            last = c["imap_last_uid"] if c["imap_uidvalidity"] == validity else None
            if last:
                typ, data = m.uid("SEARCH", None, f"UID {int(last) + 1}:*")
            else:
                since = ((now or date.today()) - timedelta(days=FIRST_DAYS)).strftime("%d-%b-%Y")
                typ, data = m.uid("SEARCH", None, f"SINCE {since}")
            uids = sorted({int(u) for u in (data[0] or b"").split()} if typ == "OK" and data else set())
            uids = [u for u in uids if not last or u > int(last)][:MAX_FETCH]
            top = last or 0
            for uid in uids:
                typ, parts = m.uid("FETCH", str(uid), "(BODY.PEEK[])")   # PEEK: stays unread
                raw = next((p[1] for p in parts or [] if isinstance(p, tuple) and len(p) > 1), None)
                top = max(top, uid)
                if typ != "OK" or not raw:
                    continue
                msg = email.message_from_bytes(raw, policy=email.policy.default)
                name, addr = parseaddr(str(msg.get("From", "")))
                addr = addr.strip().lower()
                if not addr or addr in own:
                    continue   # our own sent copies, or no sender
                mid = str(msg.get("Message-ID", "")).strip()[:300] or f"uid:{validity}:{uid}"
                if db.execute("SELECT 1 FROM inbox_emails WHERE message_id=?", (mid,)).fetchone():
                    continue
                try:
                    when = _local(parsedate_to_datetime(str(msg.get("Date"))))
                except (TypeError, ValueError, IndexError):
                    when = _local(datetime.now().astimezone())
                text, files = _text(msg)
                to = ", ".join(a for _, a in getaddresses([str(msg.get("To", ""))]) if a)[:500]
                cid = _contact_for(db, addr)
                db.execute("INSERT INTO inbox_emails (message_id, uid, from_addr, from_name, to_addrs, subject, sent_at,"
                           " body, attachments, contact_id) VALUES (?,?,?,?,?,?,?,?,?,?)",
                           (mid, uid, addr, (name or "")[:200] or None, to, str(msg.get("Subject", ""))[:300],
                            when, text, ", ".join(files) or None, cid))
                kept += 1
                known += 1 if cid else 0
            db.execute("UPDATE company SET imap_uidvalidity=?, imap_last_uid=?, imap_checked_at=?, imap_error=NULL"
                       " WHERE id=1", (validity, top or last, datetime.now().strftime("%Y-%m-%d %H:%M:%S")))
        finally:
            try:
                m.logout()
            except Exception:
                pass
    except imaplib.IMAP4.error as e:
        _failed(db, "The mailbox refused the sign-in. Check the username and password (Gmail and Microsoft 365 "
                    "usually need an app password).", e)
    except (OSError, socket.timeout) as e:
        _failed(db, "Couldn't reach the mail server. Check the server name, port and the internet connection.", e)
    return kept, known


def _failed(db, message, e):
    db.execute("UPDATE company SET imap_checked_at=?, imap_error=? WHERE id=1",
               (datetime.now().strftime("%Y-%m-%d %H:%M:%S"), message))
    db.commit()
    raise ValueError(message)


def due(db, now=None):
    c = db.execute("SELECT imap_checked_at FROM company WHERE id=1").fetchone()
    if not settings(db):
        return False
    if not c["imap_checked_at"]:
        return True
    return (now or datetime.now()) - datetime.fromisoformat(c["imap_checked_at"]) > timedelta(minutes=EVERY_MINUTES)


def match_new_contact(db, contact_id):
    """A customer's email address was added or changed: their earlier emails find them."""
    c = db.execute("SELECT email FROM contacts WHERE id=?", (contact_id,)).fetchone()
    if c and c["email"]:
        db.execute("UPDATE inbox_emails SET contact_id=? WHERE contact_id IS NULL AND from_addr=?",
                   (contact_id, c["email"].strip().lower()))
