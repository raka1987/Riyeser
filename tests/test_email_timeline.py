"""Follow-up email wording each company can change, and emails and files on the customer's timeline."""
from riyeser import follow_rules as FR
from riyeser.db import get_db
from tests.test_crm_pipeline import app, login, add_user, one, quote, day   # noqa: F401 (app is a fixture)


def customer(app, name="Ana Roofing", email="ana@example.com"):
    with app.app_context():
        db = get_db()
        cid = db.execute("INSERT INTO contacts (kind, name, email) VALUES ('customer',?,?)", (name, email)).lastrowid
        db.commit()
        return cid


def test_templates_change_the_draft_and_reset(app):
    cid = customer(app)
    qid = quote(app, cid, 500, d=-4)
    c = login(app)
    key = f"quote_chase:{qid}:3"
    assert "Following up on quote" in c.get(f"/follow-ups/email?key={key}").get_data(as_text=True)
    c.post("/follow-ups/templates", data={"key": "quote_chase", "subject": "Quote {number} for {customer}",
                                          "body": "Hi {customer}, still keen on {amount}? {unknown} - {company}"})
    page = c.get(f"/follow-ups/email?key={key}").get_data(as_text=True)
    number = one(app, "SELECT number FROM documents WHERE id=?", qid)["number"]
    assert f"Quote {number} for Ana Roofing" in page and "still keen on $550.00? {unknown} - Pipe Co" in page
    assert "(your wording)" in c.get("/follow-ups/templates").get_data(as_text=True)
    c.post("/follow-ups/templates", data={"key": "quote_chase", "reset": "1"})
    assert "Following up on quote" in c.get(f"/follow-ups/email?key={key}").get_data(as_text=True)
    # sales staff can read the wording but not change it
    s = add_user(app, "sam", "sales")
    s.post("/follow-ups/templates", data={"key": "quote_chase", "subject": "x", "body": "y"})
    assert one(app, "SELECT COUNT(*) n FROM email_templates")["n"] == 0


def test_each_overdue_stage_has_its_own_wording():
    s = dict(rule="overdue", last_stage=False, stage=7)
    assert FR.template_key(s) == "overdue_first"
    assert FR.template_key(dict(s, stage=14)) == "overdue_firm"
    assert FR.template_key(dict(s, stage=30, last_stage=True)) == "overdue_last"
    assert FR.fill("{a} {b} {a}", {"a": 1}) == "1 {b} 1"


def test_emails_and_files_show_on_the_timeline(app, tmp_path, monkeypatch):
    cid = customer(app)
    other = customer(app, "Ana Roofing Supplies", "x@example.com")
    qid = quote(app, cid, 100)
    from riyeser import mailer
    with app.app_context():
        db = get_db()
        mailer.ensure_table(db) if hasattr(mailer, "ensure_table") else None
        mailer.queue(db, "ana@example.com", "About your roof", "Hi")
        mailer.queue(db, "someone@else.com", "Your quote", "Hi", None, "document", qid)
        mailer.queue(db, "someone@else.com", "Not hers", "Hi")
        db.commit()
    docs = tmp_path / "docs"
    (docs / "Accounting" / "Quotes" / "2026").mkdir(parents=True)
    (docs / "Accounting" / "Quotes" / "2026" / "2026-12-01 Ana Roofing Quote Q00001.pdf").write_bytes(b"%PDF-1")
    (docs / "2026-12-01 Ana Roofing Supplies Bill B1.pdf").write_bytes(b"%PDF-2")
    (docs / "secret.txt").write_text("no")
    monkeypatch.setenv("RIYESER_DOCS", str(docs))
    c = login(app)
    page = c.get(f"/cards/view/{cid}").get_data(as_text=True)
    assert "Email: About your roof" in page and "Email: Your quote" in page and "Not hers" not in page
    assert "2026-12-01 Ana Roofing Quote Q00001.pdf" in page and "Supplies Bill" not in page
    assert "Emails · 2" in page and "Files · 1" in page
    r = c.get(f"/cards/view/{cid}/file?rel=Accounting/Quotes/2026/2026-12-01 Ana Roofing Quote Q00001.pdf")
    assert r.status_code == 200 and r.data == b"%PDF-1"
    # only that customer's files, only under the folder
    assert c.get(f"/cards/view/{cid}/file?rel=secret.txt").status_code == 404
    assert c.get(f"/cards/view/{cid}/file?rel=../../etc/passwd").status_code == 404
    assert c.get(f"/cards/view/{other}/file?rel=Accounting/Quotes/2026/2026-12-01 Ana Roofing Quote Q00001.pdf"
                 ).status_code == 404
