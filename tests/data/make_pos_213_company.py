"""Make tests/data/pos-2.13.0-company.sql (a SQL dump of the file) with POS 2.13.0 (origin/main 5723e535), before multi-shop step 0. Synthetic data only."""
import os, sys, tempfile, sqlite3
wt = sys.argv[1]; dest = sys.argv[2]
d = tempfile.mkdtemp()
os.environ.update(RIYESER_APP_EDITION="pos", APPDATA=d, RIYESER_HOME=d + "/h", RIYESER_DEMO_FILE=d + "/no.json", HOME=d)
sys.path.insert(0, wt)
from datetime import date
from riyeser import create_app, __version__
from riyeser.db import get_db, init_db
from riyeser import ledger as L
assert __version__ == "2.13.0", __version__
path = os.path.join(d, "co.db")
app = create_app({"TESTING": True, "DATABASE": path})
T = date.today().isoformat()
with app.app_context():
    init_db("Synthetic Upgrade Test Shop")
    db = get_db()
    acc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM accounts")}
    tc = {r["code"]: r["id"] for r in db.execute("SELECT id, code FROM tax_codes")}
    sup = db.execute("INSERT INTO contacts (kind, name) VALUES ('supplier','Synthetic Supplier')").lastrowid
    ids = []
    for sku, name, blk in (("A1", "Alpha Mug", 0), ("B1", "Beta Bowl", 1)):
        i = db.execute("INSERT INTO items (sku, name, is_inventoried, is_sold, is_bought, income_account_id, expense_account_id,"
                       " asset_account_id, sell_price, buy_price, sale_tax_code_id, category, active, block_oversell)"
                       " VALUES (?,?,1,1,1,?,?,?,1000,400,?,'Kitchen',1,?)", (sku, name, acc["4-1000"], acc["5-1000"], acc["1-1300"], tc["GST"], blk)).lastrowid
        L.save_document(db, "purchase", dict(contact_id=sup, date=T), [dict(item_id=i, qty=30, unit_price=400, tax_code_id=tc["GST"])], "open")
        ids.append(i)
    db.commit()
c = app.test_client(); c.post("/login", data={"username": "admin", "password": "admin"})
c.post("/inventory/locations", data={"new_name": "Branch"})
c.post("/inventory/transfers/new", data={"from_id": 1, "to_id": 3, "line_item": ids[0], "line_qty": 5, "then": "send"})
c.post("/inventory/transfers/new", data={"from_id": 1, "to_id": 3, "line_item": ids[1], "line_qty": 2})
r = c.post("/pos/sale", json={"tenders": [{"method": "cash", "tendered": 5000}], "till_id": 1, "lines": [{"item_id": ids[0], "qty": 2, "discount_pct": 5}]}).get_json()
assert r["ok"], r
with app.app_context():
    db = get_db()
    line = db.execute("SELECT id FROM document_lines WHERE document_id=(SELECT document_id FROM pos_sales WHERE id=?)", (r["sale_id"],)).fetchone()[0]
c.post(f"/pos/sale/{r['sale_id']}/refund", json={"lines": {str(line): 1}, "method": "cash", "reason": "Synthetic", "till_id": 1})
c.post("/pos/order", json={"order_type": "retail", "lines": [{"item_id": ids[1], "qty": 1}]})   # a held sale
with app.app_context():
    get_db().execute("VACUUM")
con = sqlite3.connect(path); con.execute("PRAGMA journal_mode=DELETE"); con.close()
con = sqlite3.connect(path); open(dest, "w").write("\n".join(con.iterdump()) + "\n"); con.close()
print("ok", os.path.getsize(dest))
