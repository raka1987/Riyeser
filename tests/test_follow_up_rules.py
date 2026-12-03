"""Suggested follow-ups on Today (riyeser/follow_rules.py): which quotes, invoices and customers to chase, and
how Done, Skip, Email and the rules page make them go away or come back."""
from datetime import date, timedelta

import pytest

from riyeser import create_app, ledger as L, follow_rules as FR
from riyeser.db import get_db, init_db, to_cents

TODAY = date.today()


def day(n):
    return (TODAY + timedelta(days=n)).isoformat()


@pytest.fixture
def app(tmp_path):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "c.db")})
    with app.app_context():
        init_db("Chase Co")
    return app


def login(app, user="admin", pw="admin"):
    c = app.test_client()
    c.post("/login", data={"username": user, "password": pw})
    return c


def add_user(app, name, preset):
    r = login(app).post("/users/save", data={"username": name, "password": "pw-staff1", "preset": preset,
                                             "full_name": name.title()})
    assert r.status_code == 302
    return login(app, name, "pw-staff1")


def one(app, sql, *args):
    with app.app_context():
        return get_db().execute(sql, args).fetchone()


def customer(db, name, email=None):
    return db.execute("INSERT INTO contacts (kind, name, email, phone) VALUES ('customer',?,?,'0400 000 000')",
                      (name, email)).lastrowid


def doc(db, cid, status, amount, **header):
    acc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM accounts")}
    tc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM tax_codes")}
    did = L.save_document(db, "sale", dict(contact_id=cid, **{k: v for k, v in header.items() if k != "valid_until"}),
                          [dict(description="Work", qty=1, unit_price=to_cents(amount), account_id=acc["4-2000"],
                                tax_code_id=tc["GST"])], status)
    if header.get("valid_until"):
        db.execute("UPDATE documents SET valid_until=? WHERE id=?", (header["valid_until"], did))
    return did


def suggest(app, day_=None):
    with app.app_context():
        return FR.suggestions(get_db(), day_)


def keys(app, day_=None):
    return [s["key"] for s in suggest(app, day_)]


@pytest.fixture
def books(app):
    """One of each: a quote 4 days old, a quote running out in 2 days, an invoice due in 2 days, invoices 8 and
    40 days overdue, a customer who last bought 200 days ago, and a quote too new to chase."""
    with app.app_context():
        db = get_db()
        a = customer(db, "Ana Roofing", "ana@example.com")
        b = customer(db, "Ben Fencing")
        x = customer(db, "Xu Builders", "xu@example.com")
        old = customer(db, "Old Mate Cafe", "om@example.com")
        r = dict(
            quote=doc(db, a, "quote", 500, date=day(-4)),
            fresh=doc(db, a, "quote", 90, date=day(-1)),
            expiring=doc(db, b, "quote", 800, date=day(-20), valid_until=day(2)),
            soon=doc(db, x, "open", 220, date=day(-12), due_date=day(2)),
            late8=doc(db, b, "open", 300, date=day(-38), due_date=day(-8)),
            late40=doc(db, x, "open", 1000, date=day(-70), due_date=day(-40)),
            lapsed=doc(db, old, "paid", 1200, date=day(-200), due_date=day(-186)),
            a=a, b=b, x=x, old=old)
        db.execute("UPDATE documents SET status='paid', amount_paid=total WHERE id=?", (r["lapsed"],))
        db.commit()
        return r


def test_each_rule_finds_its_record_most_urgent_first(app, books):
    k = keys(app)
    assert k == [f"overdue:{books['late40']}:30", f"quote_expiring:{books['expiring']}:3",
                 f"overdue:{books['late8']}:7", f"quote_chase:{books['quote']}:3",
                 f"due_soon:{books['soon']}:3", f"lapsed:{books['old']}:180"]
    assert not any(str(books["fresh"]) in s for s in k)          # a 1-day-old quote isn't chased yet
    by = {s["key"]: s for s in suggest(app)}
    worst = by[f"overdue:{books['late40']}:30"]
    assert worst["last_stage"] and worst["amount"] == to_cents(1100)   # 1000 + GST still owing
    assert not by[f"overdue:{books['late8']}:7"]["last_stage"]


def test_today_shows_them_with_words(app, books):
    page = login(app).get("/").get_data(as_text=True)
    assert "Suggested follow-ups" in page
    assert "40 days overdue. Ring them." in page
    assert "sent 4 days ago. No answer yet." in page
    assert "Last bought 6 months ago" in page and "Spent $1,320.00 over 1 invoice." in page
    # Email only where the customer has an email address (Ben Fencing has none)
    assert f"/follow-ups/email?key=quote_chase:{books['quote']}:3" in page
    assert f"email?key=overdue:{books['late8']}:7" not in page


def test_done_logs_a_note_and_a_later_stage_comes_back(app, books):
    c = login(app)
    key = f"quote_chase:{books['quote']}:3"
    c.post("/follow-ups/done", data={"key": key, "how": "rang, thinking it over"})
    n = one(app, "SELECT * FROM contact_notes WHERE contact_id=?", books["a"])
    assert n["note"] == f"Followed up quote {one(app, 'SELECT number FROM documents WHERE id=?', books['quote'])['number']}: rang, thinking it over"
    assert key not in keys(app)
    # three days on, the quote is 7 days old: the next stage shows again
    assert f"quote_chase:{books['quote']}:7" in keys(app, day(3))
    # the same key again: already dealt with, nothing more logged
    c.post("/follow-ups/done", data={"key": key})
    assert one(app, "SELECT COUNT(*) n FROM contact_notes")["n"] == 1


def test_any_note_or_a_call_back_counts_as_followed_up(app, books):
    c = login(app)
    c.post(f"/cards/view/{books['b']}/note", data={"note": "Spoke to Ben", "date": day(0)})
    k = keys(app)
    assert f"overdue:{books['late8']}:7" not in k and f"quote_expiring:{books['expiring']}:3" not in k
    # an older note (before it became due) doesn't count
    c.post(f"/cards/view/{books['x']}/note", data={"note": "Sent the invoice", "date": day(-30)})
    assert f"overdue:{books['late40']}:30" in keys(app)
    # a call-back set for the customer: it's on the Follow-ups due list already, so not suggested twice
    c.post(f"/cards/view/{books['x']}/note", data={"note": "Call Xu", "date": day(-31), "follow_up_on": day(5)})
    assert f"overdue:{books['late40']}:30" not in keys(app)


def test_skip_hides_only_that_stage(app, books):
    c = login(app)
    c.post("/follow-ups/skip", data={"key": f"overdue:{books['late8']}:7"})
    assert f"overdue:{books['late8']}:7" not in keys(app)
    assert f"overdue:{books['late8']}:14" in keys(app, day(6))
    assert one(app, "SELECT COUNT(*) n FROM contact_notes")["n"] == 0


def test_paid_accepted_and_expired_drop_off(app, books):
    with app.app_context():
        db = get_db()
        db.execute("UPDATE documents SET amount_paid=total, status='paid' WHERE id=?", (books["late40"],))
        db.execute("UPDATE documents SET quote_status='accepted' WHERE id=?", (books["quote"],))
        made = doc(db, books["a"], "quote", 70, date=day(-5))
        db.execute("UPDATE documents SET converted_to=? WHERE id=?", (books["late8"], made))
        db.commit()
    k = keys(app)
    assert not any(f":{books['late40']}:" in x or f":{books['quote']}:" in x for x in k)
    assert not any(f":{made}:" in x for x in k)    # already made into an invoice: nothing to chase
    # after its valid-until date the quote isn't chased at all
    assert not any(f":{books['expiring']}:" in x for x in keys(app, day(3)))


def test_lapsed_skips_customers_with_a_newer_quote(app, books):
    with app.app_context():
        db = get_db()
        doc(db, books["old"], "quote", 50, date=day(-150))
        db.commit()
    assert f"lapsed:{books['old']}:180" not in keys(app)


def test_email_draft_send_and_note(app, books, monkeypatch):
    from riyeser import mailer, pdf
    sent = []
    monkeypatch.setattr(mailer, "send_pending", lambda db, *a, **k: (sent.append(1) or 1, 0))
    monkeypatch.setattr(pdf, "document_pdf", lambda db, i: b"%PDF")
    monkeypatch.setattr(pdf, "document_filename", lambda db, i: ("quote.pdf", None))
    c = login(app)
    key = f"quote_chase:{books['quote']}:3"
    page = c.get(f"/follow-ups/email?key={key}").get_data(as_text=True)
    assert "Following up on quote" in page and "ana@example.com" in page and "Chase Co" in page
    # email isn't set up: nothing is noted, the suggestion stays
    r = c.post("/follow-ups/email", data={"key": key, "to": "ana@example.com", "subject": "Hi", "message": "Hello"},
               follow_redirects=True, headers={"Referer": f"/follow-ups/email?key={key}"})
    assert "set up yet" in r.get_data(as_text=True)
    assert one(app, "SELECT COUNT(*) n FROM contact_notes")["n"] == 0 and key in keys(app)
    with app.app_context():
        db = get_db()
        db.execute("UPDATE company SET smtp_host='smtp.example.com', smtp_from='office@example.com' WHERE id=1")
        db.commit()
    c.post("/follow-ups/email", data={"key": key, "to": "ana@example.com", "subject": "About your quote",
                                      "message": "Hello Ana"})
    q = one(app, "SELECT * FROM email_queue")
    assert q["to_addr"] == "ana@example.com" and q["attachment_name"] == "quote.pdf" and q["kind"] == "follow_up"
    assert "Emailed about quote" in one(app, "SELECT note FROM contact_notes")["note"]
    assert key not in keys(app) and sent


def test_rules_change_what_shows_and_need_setup_to_save(app, books):
    c = login(app)
    assert "Overdue invoices" in c.get("/follow-ups/rules").get_data(as_text=True)
    r = c.post("/follow-ups/rules", data={"quote_chase_on": "1", "quote_chase_days": "x"}, follow_redirects=True,
               headers={"Referer": "/follow-ups/rules"})
    assert "whole numbers" in r.get_data(as_text=True)
    form = {f"{k}_on": "1" for k in FR.RULES} | {f"{k}_days": ", ".join(map(str, v["days"])) for k, v in FR.RULES.items()}
    form.pop("lapsed_on")
    form["quote_chase_days"] = "5, 10"
    c.post("/follow-ups/rules", data=form)
    k = keys(app)
    assert not any(x.startswith("lapsed:") for x in k)
    assert f"quote_chase:{books['quote']}:3" not in k        # 4 days old, first stage now 5
    assert f"quote_chase:{books['quote']}:5" in keys(app, day(1))
    # sales staff see the rules but can't change them
    s = add_user(app, "sam", "sales")
    s.post("/follow-ups/rules", data={"quote_chase_on": "1", "quote_chase_days": "1"})
    with app.app_context():
        assert FR.settings(get_db())["quote_chase"]["days"] == (5, 10)


def test_parse_days():
    assert FR.parse_days("7, 3,3") == (3, 7)
    for bad in ("", "0", "1,2,3,4,5", "800", "-2"):
        with pytest.raises(ValueError):
            FR.parse_days(bad)
