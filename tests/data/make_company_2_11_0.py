"""Makes tests/data/company_2_11_0.sql: a company file exactly as the released Riyeser POS 2.11.0 wrote it
(code at commit e11770c3), with synthetic data: products, a customer, till sales, a refund, a held sale and an
open till. Run with that release's code on the path; the 2.12 tests upgrade it."""
import os, sys, sqlite3, tempfile
src, out = sys.argv[1], sys.argv[2]
sys.path.insert(0, src)
d = tempfile.mkdtemp(prefix="riyeser-2110-")
os.environ.update(RIYESER_APP_EDITION="pos", APPDATA=d, RIYESER_HOME=os.path.join(d, "home"),
                  RIYESER_DEMO_FILE=os.path.join(d, "no.json"), HOME=d, USERPROFILE=d)
import riyeser
assert riyeser.__version__ == "2.11.0", riyeser.__version__
from riyeser import create_app
from riyeser.db import get_db, init_db
from riyeser import ledger as L
path = os.path.join(d, "shop.db")
app = create_app({"TESTING": True, "DATABASE": path, "SECRET_KEY": "fixture"})
with app.app_context():
    init_db("Synthetic Corner Store")
    db = get_db()
    acc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM accounts")}
    tc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM tax_codes")}
    sup = db.execute("INSERT INTO contacts (kind, name) VALUES ('supplier','Synthetic Wholesale')").lastrowid
    db.execute("INSERT INTO contacts (kind, name, email, phone, terms_days) VALUES ('customer','Sample Customer',"
               "'sample.customer@example.com','0400 000 001',14)")
    for sku, name, cat, sell, cost, qty, bc in (("TEA", "Tea", "Drinks", 302, 117, 50, "9300000000017"),
                                                ("MUG", "Mug", "Homewares", 1364, 500, 20, None),
                                                ("BAG", "Tote Bag", "Homewares", 909, 300, 0, None)):
        iid = db.execute("INSERT INTO items (sku, name, is_inventoried, is_sold, is_bought, income_account_id,"
                         " expense_account_id, asset_account_id, sell_price, buy_price, sale_tax_code_id,"
                         " purchase_tax_code_id, active, category, barcodes) VALUES (?,?,?,1,1,?,?,?,?,?,?,?,1,?,?)",
                         (sku, name, 1 if qty else 0, acc["4-1000"], acc["5-1000"], acc["1-1300"], sell, cost,
                          tc["GST"], tc["GST"], cat, bc)).lastrowid
        if qty:
            L.save_document(db, "purchase", dict(contact_id=sup, date="2026-11-01"),
                            [dict(item_id=iid, qty=qty, unit_price=cost, tax_code_id=tc["GST"])], "open")
    db.commit()
c = app.test_client()
c.post("/login", data={"username": "admin", "password": "admin"})
assert c.post("/pos/shift/open", json={"till_id": 1, "float": "200.00"}).get_json()["ok"]
r = c.post("/pos/sale", json={"tenders": [{"method": "cash", "tendered": 5000}], "till_id": 1,
                              "lines": [{"item_id": 1, "qty": 2}, {"item_id": 2, "qty": 1}], "checkout_ref": "fx-1"}).get_json()
assert r["ok"], r
r2 = c.post("/pos/sale", json={"tenders": [{"method": "card", "amount": 1000}], "till_id": 1,
                               "lines": [{"item_id": 3, "qty": 1}], "checkout_ref": "fx-2"}).get_json()
assert r2["ok"], r2
with app.app_context():
    lid = get_db().execute("SELECT l.id FROM document_lines l JOIN pos_sales p ON p.document_id=l.document_id"
                           " WHERE p.id=? ORDER BY l.id LIMIT 1", (r["sale_id"],)).fetchone()[0]
rf = c.post(f"/pos/sale/{r['sale_id']}/refund", json={"lines": {str(lid): 1}, "method": "cash", "till_id": 1,
                                                      "reason": "Faulty item"}).get_json()
assert rf["ok"], rf
h = c.post("/pos/order", json={"order_type": "retail", "lines": [{"item_id": 2, "qty": 1}]}).get_json()
assert h["ok"], h
con = sqlite3.connect(path)
with open(out, "w", encoding="utf-8") as f:
    f.write("-- Riyeser POS 2.11.0 company file (commit e11770c3), synthetic data. Made by make_company_2_11_0.py.\n")
    for line in con.iterdump():
        f.write(line + "\n")
print("wrote", out, os.path.getsize(out))
