"""Importing customers from a CSV, finding customers entered twice, and merging them (riyeser/contact_tools.py)."""
import io

from riyeser import contact_tools as T
from riyeser.db import get_db
from tests.test_crm_pipeline import app, login, add_user, one, new_lead, quote, day   # noqa: F401 (app is a fixture)

CSV = ("Customer Name,E-mail,Mobile,Tags,Lead source\n"
       "Ana Roofing,ana@example.com,021 555 1234,\"VIP, Roofing\",Referral\n"
       "Ben Fencing,,,,\n"
       ",nobody@example.com,,,\n"
       "Cal Cafe,not-an-email,,,\n"
       "ana roofing,,,,\n"
       "Existing Co,new@example.com,777 0000,Commercial,\n")


def existing(app):
    with app.app_context():
        db = get_db()
        cid = db.execute("INSERT INTO contacts (kind, name, phone, tags) VALUES ('customer','Existing Co','777 0000',"
                         "'Strata')").lastrowid
        db.commit()
        return cid


def upload(c, text, **extra):
    return c.post("/cards/customer/import", data={"file": (io.BytesIO(text.encode("cp1252")), "list.csv"), **extra},
                  content_type="multipart/form-data")


def test_import_checks_first_then_adds_and_fills_blanks(app):
    cid = existing(app)
    c = login(app)
    page = upload(c, CSV).get_data(as_text=True)
    assert "<b>2</b> new, <b>1</b> already here" in page and "<b>3</b> skipped" in page
    assert "no name" in page and "look right" in page and "the same as a row above" in page
    assert one(app, "SELECT COUNT(*) n FROM contacts")["n"] == 1          # nothing saved yet
    r = c.post("/cards/customer/import", data={"confirm": "1", "csv_text": CSV})
    assert r.status_code == 302
    ana = one(app, "SELECT * FROM contacts WHERE name='Ana Roofing'")
    assert ana["email"] == "ana@example.com" and ana["tags"] == "VIP, Roofing" and ana["source"] == "Referral"
    ex = one(app, "SELECT * FROM contacts WHERE id=?", cid)
    assert ex["email"] == "new@example.com" and ex["phone"] == "777 0000" and ex["tags"] == "Strata, Commercial"
    assert one(app, "SELECT COUNT(*) n FROM contacts")["n"] == 3


def test_import_needs_a_name_column_and_sales_access(app):
    c = login(app)
    upload(c, "Email\nx@example.com\n")
    assert one(app, "SELECT COUNT(*) n FROM contacts")["n"] == 0
    with app.app_context():
        try:
            T.parse("Email\nx@example.com\n", "customer", get_db())
            raise AssertionError("should refuse")
        except ValueError as e:
            assert "must be Name" in str(e)
    r = add_user(app, "rita", "readonly")
    r.post("/cards/customer/import", data={"confirm": "1", "csv_text": CSV})
    assert one(app, "SELECT COUNT(*) n FROM contacts")["n"] == 0


def test_duplicates_and_merge_move_everything(app):
    c = login(app)
    with app.app_context():
        db = get_db()
        a = db.execute("INSERT INTO contacts (kind, name, email, tags) VALUES ('customer','Tasi Plumbing Ltd',"
                       "'tasi@example.com','VIP')").lastrowid
        b = db.execute("INSERT INTO contacts (kind, name, phone, source, tags) VALUES ('customer','Tasi Plumbing',"
                       "'777 1111','Google','Commercial')").lastrowid
        db.execute("INSERT INTO contacts (kind, name) VALUES ('supplier','Tasi Plumbing')")
        db.commit()
    quote(app, b, 100)
    quote(app, b, 200, status="open")
    c.post(f"/cards/view/{b}/note", data={"note": "Rang", "date": day(0)})
    new_lead(c, contact_id=str(b), title="Hot water")
    page = c.get("/cards/customer/duplicates").get_data(as_text=True)
    assert "same name" in page and "Tasi Plumbing" in page
    with app.app_context():
        pairs = T.duplicates(get_db(), "customer")
    assert len(pairs) == 1 and pairs[0]["keep"]["id"] == b      # the one with the documents is kept
    c.post("/cards/customer/merge", data={"keep": str(b), "drop": str(a), "swap": "1"})   # keep a instead
    assert one(app, "SELECT COUNT(*) n FROM documents WHERE contact_id=?", a)["n"] == 2
    assert one(app, "SELECT contact_id FROM deals")["contact_id"] == a
    kept = one(app, "SELECT * FROM contacts WHERE id=?", a)
    assert kept["phone"] == "777 1111" and kept["source"] == "Google" and kept["tags"] == "VIP, Commercial"
    gone = one(app, "SELECT * FROM contacts WHERE id=?", b)
    assert gone["active"] == 0 and gone["name"] == "Tasi Plumbing (merged)"
    assert "Merged in" in one(app, "SELECT note FROM contact_notes WHERE contact_id=? ORDER BY id DESC", a)["note"]
    assert "Rang" in one(app, "SELECT group_concat(note) n FROM contact_notes WHERE contact_id=?", a)["n"]
    with app.app_context():
        assert not T.duplicates(get_db(), "customer")


def test_merge_needs_full_access_and_the_same_kind(app):
    with app.app_context():
        db = get_db()
        a = db.execute("INSERT INTO contacts (kind, name) VALUES ('customer','A')").lastrowid
        b = db.execute("INSERT INTO contacts (kind, name) VALUES ('customer','A')").lastrowid
        s = db.execute("INSERT INTO contacts (kind, name) VALUES ('supplier','A')").lastrowid
        db.commit()
    sales = add_user(app, "sam", "sales")
    sales.post("/cards/customer/merge", data={"keep": str(a), "drop": str(b)})
    assert one(app, "SELECT active FROM contacts WHERE id=?", b)["active"] == 1
    c = login(app)
    c.post("/cards/customer/merge", data={"keep": str(a), "drop": str(s)})
    assert one(app, "SELECT active FROM contacts WHERE id=?", s)["active"] == 1
