"""Incoming email (riyeser/inbox.py): read-only IMAP, emails on the right customer's page, unknown senders made into
leads, replies counting as being in touch, and plain messages when the mailbox can't be reached."""
from email.message import EmailMessage

import pytest

from riyeser import inbox, follow_rules as FR
from riyeser.db import get_db
from tests.test_crm_pipeline import app, login, add_user, one, quote, day   # noqa: F401 (app is a fixture)


def mail(frm, subject, body, msgid, date="Thu, 03 Dec 2026 09:15:00 +1200", attach=None, html=False):
    m = EmailMessage()
    m["From"], m["To"], m["Subject"], m["Message-ID"], m["Date"] = frm, "office@pipe.co", subject, msgid, date
    if html:
        m.set_content("<p>Hi <b>there</b></p><script>alert(1)</script><p>Second</p>", subtype="html")
    else:
        m.set_content(body)
    if attach:
        m.add_attachment(b"%PDF", maintype="application", subtype="pdf", filename=attach)
    return bytes(m)


class FakeIMAP:
    """A mailbox: UIDVALIDITY 7 and some messages. Records every command, so the test can check nothing changes."""
    def __init__(self, messages, validity=b"7"):
        self.messages, self.validity, self.calls = messages, validity, []
        self.untagged_responses = {}

    def select(self, folder, readonly=False):
        self.calls.append(("select", folder, readonly))
        self.untagged_responses["UIDVALIDITY"] = [self.validity]
        return "OK", [b"3"]

    def uid(self, cmd, *args):
        self.calls.append(("uid", cmd) + args)
        if cmd == "SEARCH":
            crit = args[-1]
            if crit.startswith("UID "):
                lo = int(crit[4:].split(":")[0])
                return "OK", [b" ".join(str(u).encode() for u in self.messages if u >= lo) or b""]
            return "OK", [b" ".join(str(u).encode() for u in self.messages)]
        if cmd == "FETCH":
            assert args[1] == "(BODY.PEEK[])"
            return "OK", [(b"x", self.messages[int(args[0])]), b")"]
        raise AssertionError(cmd)

    def logout(self):
        self.calls.append(("logout",))


@pytest.fixture
def mailbox(app, monkeypatch):
    with app.app_context():
        db = get_db()
        db.execute("UPDATE company SET smtp_user='office@pipe.co', smtp_password='pw', smtp_from='office@pipe.co',"
                   " imap_host='imap.example.com' WHERE id=1")
        ana = db.execute("INSERT INTO contacts (kind, name, email) VALUES ('customer','Ana Roofing','Ana@Example.com')"
                         ).lastrowid
        db.commit()
    box = FakeIMAP({
        11: mail("Ana <ana@example.com>", "Re: Quote Q00001", "Yes please go ahead.\n\n> old quoted text", "<a1@x>",
                 attach="plan.pdf"),
        12: mail("New Person <new@person.com>", "Fence quote please", "", "<b1@x>", html=True),
        13: mail("Office <office@pipe.co>", "Our own copy", "sent by us", "<c1@x>"),
    })
    monkeypatch.setattr(inbox, "connect", lambda s: box)
    return box, ana


def test_reads_new_mail_without_changing_the_mailbox(app, mailbox):
    box, ana = mailbox
    with app.app_context():
        db = get_db()
        assert inbox.check(db) == (2, 1)
        db.commit()
        assert inbox.check(db) == (0, 0)          # only newer UIDs the second time
    assert ("select", '"INBOX"', True) in box.calls                       # EXAMINE: read-only
    assert not any(c[1] in ("STORE", "COPY", "MOVE", "EXPUNGE") for c in box.calls if c[0] == "uid")
    assert ("uid", "SEARCH", None, "UID 14:*") in box.calls
    a = one(app, "SELECT * FROM inbox_emails WHERE from_addr='ana@example.com'")
    assert a["contact_id"] == ana and a["attachments"] == "plan.pdf" and "Yes please go ahead." in a["body"]
    n = one(app, "SELECT * FROM inbox_emails WHERE from_addr='new@person.com'")
    assert n["contact_id"] is None and "Hi there" in n["body"] and "alert" not in n["body"]
    assert one(app, "SELECT COUNT(*) n FROM inbox_emails WHERE from_addr='office@pipe.co'")["n"] == 0


def test_a_new_mailbox_or_folder_reads_again_by_message_id(app, mailbox):
    box, _ = mailbox
    with app.app_context():
        db = get_db()
        inbox.check(db)
        box.validity = b"8"                           # the server renumbered: read the last 30 days again
        assert inbox.check(db) == (0, 0)              # nothing kept twice


def test_emails_show_on_the_customer_and_unknown_ones_become_leads(app, mailbox):
    box, ana = mailbox
    c = login(app)
    page = c.get("/crm/inbox").get_data(as_text=True)    # opening the Inbox checks
    assert "Fence quote please" in page and "Ana Roofing" in page
    assert "Email from Ana: Re: Quote Q00001" in c.get(f"/cards/view/{ana}").get_data(as_text=True)
    eid = one(app, "SELECT id FROM inbox_emails WHERE from_addr='new@person.com'")["id"]
    r = c.post(f"/crm/inbox/{eid}/lead")
    cust = one(app, "SELECT * FROM contacts WHERE email='new@person.com'")
    assert cust["name"] == "New Person" and cust["source"] == "Email"
    d = one(app, "SELECT * FROM deals")
    assert d["title"] == "Fence quote please" and d["contact_id"] == cust["id"] and r.status_code == 302
    assert one(app, "SELECT contact_id FROM inbox_emails WHERE id=?", eid)["contact_id"] == cust["id"]


def test_a_reply_counts_as_being_in_touch(app, mailbox):
    box, ana = mailbox
    qid = quote(app, ana, 500, d=-6)
    with app.app_context():
        db = get_db()
        keys = [s["key"] for s in FR.suggestions(db)]
        assert f"quote_chase:{qid}:3" in keys
        db.execute("INSERT INTO inbox_emails (message_id, from_addr, subject, sent_at, contact_id) VALUES"
                   " ('<r@x>','ana@example.com','Re: quote',?,?)", (day(0) + " 08:00:00", ana))
        db.commit()
        assert f"quote_chase:{qid}:3" not in [s["key"] for s in FR.suggestions(db)]


def test_adding_an_email_address_finds_earlier_emails(app, mailbox):
    box, _ = mailbox
    c = login(app)
    c.get("/crm/inbox")
    c.post("/cards/customer/new", data={"name": "Newbie", "email": "NEW@person.com", "active": "1"})
    cid = one(app, "SELECT id FROM contacts WHERE name='Newbie'")["id"]
    assert one(app, "SELECT contact_id FROM inbox_emails WHERE from_addr='new@person.com'")["contact_id"] == cid


def test_settings_are_admin_only_and_errors_are_plain(app, monkeypatch):
    c = login(app)
    s = add_user(app, "sam", "sales")
    s.post("/setup/email/incoming", data={"imap_host": "evil.example.com"})
    assert one(app, "SELECT imap_host FROM company")["imap_host"] is None

    def refuse(st):
        raise inbox.imaplib.IMAP4.error("AUTHENTICATIONFAILED")
    monkeypatch.setattr(inbox, "connect", refuse)
    r = c.post("/setup/email/incoming", data={"imap_host": "imap.example.com", "imap_user": "a@b.c",
                                              "imap_password": "x", "check": "1"}, follow_redirects=True,
               headers={"Referer": "/setup/email/"})
    assert "app password" in r.get_data(as_text=True)
    assert one(app, "SELECT imap_host FROM company")["imap_host"] == "imap.example.com"   # saved, then the check failed
    assert "app password" in one(app, "SELECT imap_error FROM company")["imap_error"]
    c.post("/setup/email/incoming", data={"off": "1"})
    assert one(app, "SELECT imap_host FROM company")["imap_host"] is None
