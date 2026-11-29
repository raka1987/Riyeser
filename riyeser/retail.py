"""The shared retail layer (2.12): what Riyeser POS, Invoices, Accounting and Bookings all use from one company
file. Gift cards and store credit, loyalty points, priced options, laybys and account sales live here (not in the
POS-only tables), so a balance or an item is the same in every program.

Only adds tables and columns, so a 2.11 company file opens as before and a backup made before the upgrade restores.

The switches ("extras") are on POS setup: each feature can be turned off, and then it shows nowhere.
"""
import json

# key, name, what it does, the business types it is for (None = both), on unless switched off
EXTRAS = [
    ("gift_cards", "Gift cards and store credit", "Sell and top up gift cards, pay with them, refund to store credit",
     None, True),
    ("loyalty", "Loyalty points", "Customers earn points as they spend and pay with them later. Off until you "
     "choose the rates", None, False),
    ("modifiers", "Priced options", "Sizes and extras on a product (Large +1.00, extra shot +0.50), chosen at the "
     "till", None, True),
    ("layby", "Laybys and deposits", "Put items aside with a deposit, take payments, then complete or cancel",
     None, True),
    ("account_sales", "Charge to account", "An account customer's sale becomes an invoice they pay later", None,
     True),
    ("exchanges", "Exchanges in one step", "Return items and sell new ones in one sale: the customer pays or gets "
     "back the difference", None, True),
    ("labels", "Barcode and shelf labels", "Print labels with name, price and barcode; make barcodes for products "
     "that have none", None, True),
    ("deals", "Buy X get Y and bundles", "Promotions such as buy 2 get 1 free, or three items together for one "
     "price", None, True),
]
EXTRA_KEYS = {e[0] for e in EXTRAS}


def _cols(db, table):
    return {r["name"] for r in db.execute(f"PRAGMA table_info({table})")}


def _add(db, table, cols):
    have = _cols(db, table)
    for col, ddl in cols:
        if col not in have:
            db.execute(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}")


def ensure_schema(db):
    _add(db, "company", (("pos_extras", "TEXT"),))        # JSON: {"on": {key: bool}, "<feature>": {its settings}}
    _add(db, "pos_tenders", (("ref", "TEXT"),))           # gift card: its id; points: how many
    # ---- gift cards and store credit: one balance per code, every change kept
    db.execute("""CREATE TABLE IF NOT EXISTS gift_cards (
        id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, kind TEXT NOT NULL DEFAULT 'gift',   -- gift, credit
        contact_id INTEGER REFERENCES contacts(id), balance INTEGER NOT NULL DEFAULT 0,
        tax_rate REAL NOT NULL DEFAULT 0,          -- tax already charged when the card was sold ("tax at sale")
        tax_code_id INTEGER REFERENCES tax_codes(id), expires TEXT, active INTEGER NOT NULL DEFAULT 1, note TEXT,
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    db.execute("""CREATE TABLE IF NOT EXISTS gift_card_txns (
        id INTEGER PRIMARY KEY, card_id INTEGER NOT NULL REFERENCES gift_cards(id),
        kind TEXT NOT NULL,                        -- issue, topup, redeem, refund, unredeem, unissue, writeoff
        amount INTEGER NOT NULL,                   -- + adds to the card, - takes off
        balance_after INTEGER NOT NULL, document_id INTEGER REFERENCES documents(id),
        line_id INTEGER REFERENCES document_lines(id), payment_id INTEGER REFERENCES payments(id),
        entry_id INTEGER REFERENCES journal_entries(id), user_id INTEGER REFERENCES users(id), note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    db.execute("CREATE INDEX IF NOT EXISTS gift_card_txns_card ON gift_card_txns(card_id)")
    # ---- loyalty: points on the shared customer record, every change kept
    _add(db, "contacts", (("loyalty_points", "INTEGER NOT NULL DEFAULT 0"),
                          ("loyalty_code", "TEXT")))          # a loyalty card's number, to scan at the till
    db.execute("""CREATE TABLE IF NOT EXISTS loyalty_txns (
        id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL REFERENCES contacts(id),
        kind TEXT NOT NULL,                        -- earn, redeem, adjust, unearn, unredeem
        points INTEGER NOT NULL, balance_after INTEGER NOT NULL, document_id INTEGER REFERENCES documents(id),
        payment_id INTEGER REFERENCES payments(id), amount INTEGER,       -- cents spent (earn) or paid (redeem)
        approval_id INTEGER REFERENCES pos_approvals(id), user_id INTEGER REFERENCES users(id), note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    db.execute("CREATE INDEX IF NOT EXISTS loyalty_txns_contact ON loyalty_txns(contact_id)")
    # ---- priced options (modifiers): groups of choices, used by any number of products
    db.execute("""CREATE TABLE IF NOT EXISTS option_groups (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, required INTEGER NOT NULL DEFAULT 0,
        min_pick INTEGER NOT NULL DEFAULT 0, max_pick INTEGER NOT NULL DEFAULT 1,     -- max 0 = any number
        sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)""")
    db.execute("""CREATE TABLE IF NOT EXISTS option_choices (
        id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL REFERENCES option_groups(id), name TEXT NOT NULL,
        price INTEGER NOT NULL DEFAULT 0,          -- cents added to the item's price, as the customer pays it
        stock_item_id INTEGER REFERENCES items(id), stock_qty REAL NOT NULL DEFAULT 1,
        sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1)""")
    db.execute("""CREATE TABLE IF NOT EXISTS item_option_groups (
        item_id INTEGER NOT NULL REFERENCES items(id), group_id INTEGER NOT NULL REFERENCES option_groups(id),
        sort INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (item_id, group_id))""")
    _add(db, "document_lines", (("options", "TEXT"),))     # JSON: what was chosen on this line
    # ---- laybys (items put aside with a deposit) and sales charged to a customer's account
    db.execute("""CREATE TABLE IF NOT EXISTS laybys (
        id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, contact_id INTEGER NOT NULL REFERENCES contacts(id),
        status TEXT NOT NULL DEFAULT 'open',       -- open, completed, cancelled
        lines TEXT NOT NULL,                       -- JSON: the priced lines, fixed when the layby was made
        total INTEGER NOT NULL, paid INTEGER NOT NULL DEFAULT 0, due_date TEXT, note TEXT,
        location_id INTEGER REFERENCES stock_locations(id), till_id INTEGER REFERENCES pos_tills(id),
        sale_id INTEGER REFERENCES pos_sales(id), document_id INTEGER REFERENCES documents(id),
        cancel_fee INTEGER NOT NULL DEFAULT 0, user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), closed_at TEXT)""")
    db.execute("""CREATE TABLE IF NOT EXISTS layby_payments (
        id INTEGER PRIMARY KEY, layby_id INTEGER NOT NULL REFERENCES laybys(id),
        kind TEXT NOT NULL,                        -- deposit, payment, refund, fee, applied (to the final sale)
        method TEXT NOT NULL, amount INTEGER NOT NULL, entry_id INTEGER REFERENCES journal_entries(id),
        till_id INTEGER REFERENCES pos_tills(id), shift_id INTEGER REFERENCES pos_shifts(id),
        user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")
    _add(db, "contacts", (("account_customer", "INTEGER NOT NULL DEFAULT 0"),))   # may charge sales to their account
    # ---- promotions: buy X get Y, and bundles (riyeser/pos_promos.py)
    _add(db, "pos_promotions", (("buy_qty", "INTEGER"), ("get_qty", "INTEGER"),
                                ("get_scope", "TEXT"),            # same (as what is bought), item, category
                                ("get_item_id", "INTEGER REFERENCES items(id)"), ("get_category", "TEXT"),
                                ("bundle_items", "TEXT")))        # JSON [{"item_id": 3, "qty": 1}, ...]
    # ---- exchanges: a return and a new sale in one step
    _add(db, "pos_refunds", (("exchange_amount", "INTEGER NOT NULL DEFAULT 0"),      # went to a new sale, not paid back
                             ("exchange_sale_id", "INTEGER REFERENCES pos_sales(id)")))
    # ---- money through a till that isn't a sale: an account customer paying their account, cash paid in or out
    db.execute("""CREATE TABLE IF NOT EXISTS pos_till_moves (
        id INTEGER PRIMARY KEY, till_id INTEGER REFERENCES pos_tills(id), shift_id INTEGER REFERENCES pos_shifts(id),
        kind TEXT NOT NULL,                        -- account_payment, paid_in, paid_out
        method TEXT NOT NULL DEFAULT 'cash', amount INTEGER NOT NULL,     -- + into the till, - out of it
        reason TEXT, account_id INTEGER REFERENCES accounts(id), entry_id INTEGER REFERENCES journal_entries(id),
        payment_id INTEGER REFERENCES payments(id), contact_id INTEGER REFERENCES contacts(id),
        user_id INTEGER REFERENCES users(id), approval_id INTEGER REFERENCES pos_approvals(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')))""")


# ------------------------------------------------------------ the switches and each feature's settings
def _raw(db):
    try:
        v = json.loads(db.execute("SELECT pos_extras FROM company WHERE id=1").fetchone()[0] or "{}")
    except (ValueError, TypeError):
        v = {}
    return v if isinstance(v, dict) else {}


def switches(db):
    """{key: on?} for every extra."""
    saved = _raw(db).get("on")
    saved = saved if isinstance(saved, dict) else {}
    return {k: bool(saved.get(k, default)) for k, _n, _h, _m, default in EXTRAS}


def on(db, key):
    try:
        return switches(db).get(key, False)
    except Exception:
        return False


def settings(db, feature, defaults):
    """One feature's own settings, over its defaults."""
    out = dict(defaults)
    saved = _raw(db).get(feature)
    if isinstance(saved, dict):
        out.update({k: v for k, v in saved.items() if k in defaults})
    return out


def save_switches(db, turned_on):
    raw = _raw(db)
    raw["on"] = {k: (k in turned_on) for k in EXTRA_KEYS}
    db.execute("UPDATE company SET pos_extras=? WHERE id=1", (json.dumps(raw),))


def save_settings(db, feature, values):
    raw = _raw(db)
    cur = raw.get(feature) if isinstance(raw.get(feature), dict) else {}
    cur.update(values)
    raw[feature] = cur
    db.execute("UPDATE company SET pos_extras=? WHERE id=1", (json.dumps(raw),))


def extras_for(mode):
    return [e for e in EXTRAS if e[3] is None or mode in e[3]]


# ------------------------------------------------------------ accounts only some businesses need
def special_account(db, key, code, name, kind, taxed=False):
    """The account a feature posts to (gift card liability, loyalty discounts...), made the first time it is used.
    An account the business already has under that code is only reused when it is the same kind; otherwise the next
    free code is taken, so nobody's own account is posted to by surprise."""
    row = db.execute("SELECT account_id FROM linked_accounts WHERE key=?", (key,)).fetchone()
    if row:
        return row[0]
    acct = db.execute("SELECT id, type, name FROM accounts WHERE code=?", (code,)).fetchone()
    if acct and (acct["type"] != kind or acct["name"] != name):
        head, n = code.split("-")[0], int(code.split("-")[1])
        while db.execute("SELECT 1 FROM accounts WHERE code=?", (f"{head}-{n}",)).fetchone():
            n += 1
        code, acct = f"{head}-{n}", None
    if acct:
        aid = acct["id"]
    else:
        from .countries import tax_code_id
        tc = db.execute("SELECT id FROM tax_codes WHERE code=?", ("GST" if taxed else "N-T",)).fetchone()
        tid = tc["id"] if tc else tax_code_id(db, "standard" if taxed else "none")
        aid = db.execute("INSERT INTO accounts (code, name, type, is_bank, tax_code_id) VALUES (?,?,?,0,?)",
                         (code, name, kind, tid)).lastrowid
    db.execute("INSERT INTO linked_accounts (key, account_id) VALUES (?,?)", (key, aid))
    return aid


# key of the extra, the screen that manages it, its name in the menus
SCREENS = [
    ("gift_cards", "retail.gift_cards", "Gift cards & store credit"),
    ("loyalty", "retail.loyalty", "Loyalty points"),
    ("modifiers", "retail.options", "Product options"),
    ("layby", "retail.laybys", "Laybys"),
    ("account_sales", "retail.accounts", "Account customers"),
    ("labels", "retail.labels", "Print labels"),
]


def setup_links(db):
    return list(SCREENS)


def links(db, mode=None):
    """The screens of the extras that are on: [(endpoint, label)], for the menus."""
    sw = switches(db)
    allowed = {e[0] for e in (extras_for(mode) if mode else EXTRAS)}
    return [(ep, label) for key, ep, label in SCREENS if sw.get(key) and key in allowed]
