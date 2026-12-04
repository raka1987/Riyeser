BEGIN TRANSACTION;
CREATE TABLE accounts (
    id INTEGER PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('asset','liability','equity','income',
                                       'cost_of_sales','expense','other_income','other_expense')),
    is_bank INTEGER NOT NULL DEFAULT 0,
    tax_code_id INTEGER REFERENCES tax_codes(id),
    description TEXT,
    active INTEGER NOT NULL DEFAULT 1
);
INSERT INTO "accounts" VALUES(1,'1-1110','Business Cheque Account','asset',1,6,NULL,1);
INSERT INTO "accounts" VALUES(2,'1-1120','Business Savings Account','asset',1,6,NULL,1);
INSERT INTO "accounts" VALUES(3,'1-1190','Undeposited Funds','asset',1,6,NULL,1);
INSERT INTO "accounts" VALUES(4,'1-1200','Trade Debtors','asset',0,6,NULL,1);
INSERT INTO "accounts" VALUES(5,'1-1300','Inventory','asset',0,6,NULL,1);
INSERT INTO "accounts" VALUES(6,'1-1400','Prepayments','asset',0,6,NULL,1);
INSERT INTO "accounts" VALUES(7,'1-2100','Office Equipment at Cost','asset',0,2,NULL,1);
INSERT INTO "accounts" VALUES(8,'1-2110','Office Equipment Accum Dep','asset',0,6,NULL,1);
INSERT INTO "accounts" VALUES(9,'1-2200','Motor Vehicles at Cost','asset',0,2,NULL,1);
INSERT INTO "accounts" VALUES(10,'1-2210','Motor Vehicles Accum Dep','asset',0,6,NULL,1);
INSERT INTO "accounts" VALUES(11,'2-1100','Business Credit Card','liability',1,6,NULL,1);
INSERT INTO "accounts" VALUES(12,'2-1200','Trade Creditors','liability',0,6,NULL,1);
INSERT INTO "accounts" VALUES(13,'2-1310','GST Collected','liability',0,6,NULL,1);
INSERT INTO "accounts" VALUES(14,'2-1330','GST Paid','liability',0,6,NULL,1);
INSERT INTO "accounts" VALUES(15,'2-1410','PAYG Withholding Payable','liability',0,6,NULL,1);
INSERT INTO "accounts" VALUES(16,'2-1420','Superannuation Payable','liability',0,6,NULL,1);
INSERT INTO "accounts" VALUES(17,'2-1500','Customer Deposits','liability',0,6,NULL,1);
INSERT INTO "accounts" VALUES(18,'2-2100','Business Loan','liability',0,6,NULL,1);
INSERT INTO "accounts" VALUES(19,'3-1000','Owner''s Capital','equity',0,6,NULL,1);
INSERT INTO "accounts" VALUES(20,'3-2000','Owner''s Drawings','equity',0,6,NULL,1);
INSERT INTO "accounts" VALUES(21,'3-8000','Retained Earnings','equity',0,6,NULL,1);
INSERT INTO "accounts" VALUES(22,'3-9000','Current Year Earnings','equity',0,6,NULL,1);
INSERT INTO "accounts" VALUES(23,'3-9999','Historical Balancing','equity',0,6,NULL,1);
INSERT INTO "accounts" VALUES(24,'4-1000','Sales - Products','income',0,1,NULL,1);
INSERT INTO "accounts" VALUES(25,'4-2000','Sales - Services','income',0,1,NULL,1);
INSERT INTO "accounts" VALUES(26,'4-3000','Freight Collected','income',0,1,NULL,1);
INSERT INTO "accounts" VALUES(27,'5-1000','Cost of Goods Sold','cost_of_sales',0,1,NULL,1);
INSERT INTO "accounts" VALUES(28,'5-1100','Freight Inwards','cost_of_sales',0,1,NULL,1);
INSERT INTO "accounts" VALUES(29,'5-1200','Inventory Adjustments','cost_of_sales',0,6,NULL,1);
INSERT INTO "accounts" VALUES(30,'5-1300','Subcontractors','cost_of_sales',0,1,NULL,1);
INSERT INTO "accounts" VALUES(31,'6-1000','Advertising & Marketing','expense',0,1,NULL,1);
INSERT INTO "accounts" VALUES(32,'6-1100','Bank Fees','expense',0,3,NULL,1);
INSERT INTO "accounts" VALUES(33,'6-1200','Depreciation','expense',0,6,NULL,1);
INSERT INTO "accounts" VALUES(34,'6-1300','Electricity & Gas','expense',0,1,NULL,1);
INSERT INTO "accounts" VALUES(35,'6-1400','Insurance','expense',0,1,NULL,1);
INSERT INTO "accounts" VALUES(36,'6-1500','Office Supplies','expense',0,1,NULL,1);
INSERT INTO "accounts" VALUES(37,'6-1600','Rent','expense',0,1,NULL,1);
INSERT INTO "accounts" VALUES(38,'6-1700','Telephone & Internet','expense',0,1,NULL,1);
INSERT INTO "accounts" VALUES(39,'6-1800','Motor Vehicle Expenses','expense',0,1,NULL,1);
INSERT INTO "accounts" VALUES(40,'6-1900','Repairs & Maintenance','expense',0,1,NULL,1);
INSERT INTO "accounts" VALUES(41,'6-2000','Accounting & Legal','expense',0,1,NULL,1);
INSERT INTO "accounts" VALUES(42,'6-2100','Software Subscriptions','expense',0,1,NULL,1);
INSERT INTO "accounts" VALUES(43,'6-2200','Travel','expense',0,1,NULL,1);
INSERT INTO "accounts" VALUES(44,'6-5000','Wages & Salaries','expense',0,6,NULL,1);
INSERT INTO "accounts" VALUES(45,'6-5100','Superannuation Expense','expense',0,6,NULL,1);
INSERT INTO "accounts" VALUES(46,'8-1000','Interest Income','other_income',0,5,NULL,1);
INSERT INTO "accounts" VALUES(47,'9-1000','Interest Expense','other_expense',0,5,NULL,1);
INSERT INTO "accounts" VALUES(48,'6-1950','Cash Over/Short','expense',0,6,NULL,1);
CREATE TABLE archive_meta (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY,
    at TEXT NOT NULL DEFAULT (datetime('now')),
    user_id INTEGER REFERENCES users(id),
    action TEXT NOT NULL,
    details TEXT
);
INSERT INTO "audit_log" VALUES(1,'2026-12-04 04:31:33',NULL,'purchase_open','document 1');
INSERT INTO "audit_log" VALUES(2,'2026-12-04 04:31:33',NULL,'purchase_open','document 2');
INSERT INTO "audit_log" VALUES(3,'2026-12-04 04:31:33',NULL,'login','admin');
INSERT INTO "audit_log" VALUES(4,'2026-12-04 04:31:33',1,'location_add','Branch');
INSERT INTO "audit_log" VALUES(5,'2026-12-04 04:31:33',1,'locations_save','');
INSERT INTO "audit_log" VALUES(6,'2026-12-04 04:31:33',1,'transfer_created','TR00001 Main -> Branch: {"lines": 1}');
INSERT INTO "audit_log" VALUES(7,'2026-12-04 04:31:33',1,'transfer_dispatched','TR00001 Main -> Branch: {"lines": {"A1": 5.0}}');
INSERT INTO "audit_log" VALUES(8,'2026-12-04 04:31:33',1,'transfer_created','TR00002 Main -> Branch: {"lines": 1}');
INSERT INTO "audit_log" VALUES(9,'2026-12-04 04:31:33',1,'sale_open','document 3');
INSERT INTO "audit_log" VALUES(10,'2026-12-04 04:31:33',1,'payment_in','$20.90 Walk-in Customer');
INSERT INTO "audit_log" VALUES(11,'2026-12-04 04:31:33',1,'pos_sale','#1 cash');
INSERT INTO "audit_log" VALUES(12,'2026-12-04 04:31:33',1,'pos_refund','INV00001 10.45 cash: Synthetic');
CREATE TABLE bank_feed_lines (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    date TEXT NOT NULL,
    description TEXT,
    amount INTEGER NOT NULL,          -- +ve deposit, -ve withdrawal
    entry_id INTEGER REFERENCES journal_entries(id),
    imported_at TEXT NOT NULL DEFAULT (datetime('now'))
, line_id INTEGER REFERENCES journal_lines(id), check_note TEXT);
CREATE TABLE bank_import_maps (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id), mapping TEXT NOT NULL, date_order TEXT);
CREATE TABLE booking_checks (
        id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id),
        job_id INTEGER REFERENCES booking_jobs(id), pos INTEGER NOT NULL DEFAULT 0, item TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0, done_at TEXT, user_id INTEGER REFERENCES users(id));
CREATE TABLE booking_jobs (
        id INTEGER PRIMARY KEY, contact_id INTEGER REFERENCES contacts(id), service_id INTEGER REFERENCES booking_services(id),
        title TEXT, address TEXT, phone TEXT, notes TEXT,
        billing TEXT NOT NULL DEFAULT 'fixed',  -- fixed: the agreed price; time: hours at the labour rate plus parts
        price INTEGER,                          -- agreed price in cents inc GST; empty = the job type's price
        status TEXT NOT NULL DEFAULT 'requested',  -- requested, scheduled, in_progress, needs_visit, on_hold, completed, cancelled
        next_action TEXT,                       -- why it needs another visit
        document_id INTEGER REFERENCES documents(id), created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE booking_materials (
        id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES booking_jobs(id), booking_id INTEGER REFERENCES bookings(id),
        item_id INTEGER REFERENCES items(id), description TEXT, qty REAL NOT NULL DEFAULT 1,
        unit_price INTEGER NOT NULL DEFAULT 0, user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE booking_photos (
        id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES booking_jobs(id),
        booking_id INTEGER REFERENCES bookings(id), kind TEXT NOT NULL DEFAULT 'before', caption TEXT,
        mime TEXT NOT NULL, data BLOB NOT NULL, thumb BLOB, width INTEGER, height INTEGER,
        user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE booking_resources (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'staff',  -- staff, table, room, vehicle
        capacity INTEGER, colour TEXT, active INTEGER NOT NULL DEFAULT 1, labour_rate INTEGER);
CREATE TABLE booking_services (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, minutes INTEGER NOT NULL DEFAULT 60, price INTEGER NOT NULL DEFAULT 0,
        item_id INTEGER REFERENCES items(id), active INTEGER NOT NULL DEFAULT 1, description TEXT, checklist TEXT, labour_rate INTEGER);
CREATE TABLE booking_signoffs (
        id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES booking_jobs(id),
        booking_id INTEGER NOT NULL REFERENCES bookings(id), name TEXT NOT NULL, signed_at TEXT NOT NULL,
        image BLOB NOT NULL, user_id INTEGER REFERENCES users(id),
        status TEXT NOT NULL DEFAULT 'signed',   -- signed, unlocked (a manager reopened the sheet)
        unlocked_at TEXT, unlocked_by INTEGER REFERENCES users(id), unlock_reason TEXT);
CREATE TABLE booking_time (
        id INTEGER PRIMARY KEY, job_id INTEGER NOT NULL REFERENCES booking_jobs(id), booking_id INTEGER REFERENCES bookings(id),
        user_id INTEGER REFERENCES users(id), minutes INTEGER NOT NULL, note TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), site INTEGER NOT NULL DEFAULT 0);
CREATE TABLE bookings (
        id INTEGER PRIMARY KEY, mode TEXT NOT NULL DEFAULT 'jobs', contact_id INTEGER REFERENCES contacts(id),
        resource_id INTEGER REFERENCES booking_resources(id), service_id INTEGER REFERENCES booking_services(id),
        starts_at TEXT NOT NULL, minutes INTEGER NOT NULL DEFAULT 60, title TEXT, address TEXT, party INTEGER,
        phone TEXT, notes TEXT, status TEXT NOT NULL DEFAULT 'booked',  -- booked, confirmed, started, done, cancelled, no_show
        document_id INTEGER REFERENCES documents(id), created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), price INTEGER, job_id INTEGER REFERENCES booking_jobs(id), outcome TEXT, outcome_note TEXT, arrived_at TEXT, left_at TEXT, site_notes TEXT);
CREATE TABLE brand_logo (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        image BLOB NOT NULL,          -- the logo: a trimmed PNG (or JPEG photo), or a cleaned SVG
        mime TEXT NOT NULL,           -- image/png, image/jpeg, image/svg+xml
        mono BLOB,                    -- black and white PNG for receipt printers (NULL for SVG: printed greyscale)
        width INTEGER NOT NULL, height INTEGER NOT NULL,   -- px (SVG: its viewBox), so it's never stretched
        source TEXT,                  -- 'upload' or 'central'
        sha TEXT,                     -- of the picture it was made from (to tell whether Central's logo changed)
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE budgets (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    month TEXT NOT NULL,          -- YYYY-MM
    amount INTEGER NOT NULL,
    UNIQUE(account_id, month)
);
CREATE TABLE company (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    name TEXT NOT NULL,
    abn TEXT,
    address TEXT,
    phone TEXT,
    email TEXT,
    fy_start_month INTEGER NOT NULL DEFAULT 7,   -- July (Australian FY)
    lock_date TEXT,                              -- no postings on/before this date
    gst_registered INTEGER NOT NULL DEFAULT 1,
    invoice_prefix TEXT NOT NULL DEFAULT 'INV',
    bill_prefix TEXT NOT NULL DEFAULT 'BILL',
    next_invoice_no INTEGER NOT NULL DEFAULT 1,
    next_bill_no INTEGER NOT NULL DEFAULT 1,
    default_terms_days INTEGER NOT NULL DEFAULT 30
, edition TEXT NOT NULL DEFAULT 'enterprise', pos_mode TEXT NOT NULL DEFAULT 'retail', auto_pdf INTEGER NOT NULL DEFAULT 0, pos_features TEXT, pos_approval_rules TEXT, bookings_mode TEXT NOT NULL DEFAULT 'jobs', bookings_hours TEXT NOT NULL DEFAULT '07:00-18:00', bookings_labour_rate INTEGER NOT NULL DEFAULT 0, is_demo INTEGER NOT NULL DEFAULT 0, bank_name TEXT, bank_account_name TEXT, bank_bsb TEXT, bank_account_no TEXT, payment_instructions TEXT, currency TEXT NOT NULL DEFAULT 'AUD', smtp_host TEXT, smtp_port TEXT, smtp_user TEXT, smtp_password TEXT, smtp_from TEXT, smtp_security TEXT, measure_units TEXT, tax_name TEXT NOT NULL DEFAULT 'GST', date_format TEXT NOT NULL DEFAULT 'iso', map_provider TEXT NOT NULL DEFAULT 'esri', country TEXT, tax_id_label TEXT, tax_report_name TEXT, tax_report_layout TEXT, tax_office TEXT, timezone TEXT, prices_include_tax INTEGER NOT NULL DEFAULT 0, currency_format TEXT, country_confirmed_by TEXT, country_confirmed_at TEXT, bank_swift TEXT, bank_iban TEXT, kds_settings TEXT, pos_drawer_reasons TEXT, pos_cashier_settings TEXT, pos_receipt_settings TEXT, pos_scanner_settings TEXT, pos_report_settings TEXT, pos_negative_stock TEXT, low_stock_email TEXT, transfer_approval INTEGER NOT NULL DEFAULT 0, legal_name TEXT, website TEXT, accent_colour TEXT, brand_footers TEXT, logo_removed INTEGER NOT NULL DEFAULT 0, hide_powered INTEGER NOT NULL DEFAULT 0);
INSERT INTO "company" VALUES(1,'Synthetic Upgrade Test Shop',NULL,NULL,NULL,NULL,7,NULL,1,'INV','BILL',2,3,30,'enterprise','retail',0,NULL,NULL,'jobs','07:00-18:00',0,0,NULL,NULL,NULL,NULL,NULL,'AUD',NULL,NULL,NULL,NULL,NULL,NULL,NULL,'GST','iso','esri',NULL,NULL,NULL,NULL,NULL,NULL,0,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'block',NULL,0,NULL,NULL,NULL,NULL,0,0);
CREATE TABLE contact_notes (
        id INTEGER PRIMARY KEY, contact_id INTEGER NOT NULL REFERENCES contacts(id), date TEXT NOT NULL,
        note TEXT NOT NULL, follow_up_on TEXT,          -- "call back on": shows on the Today screen from this date
        done_at TEXT, done_by INTEGER REFERENCES users(id), user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE contacts (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('customer','supplier')),
    name TEXT NOT NULL,
    abn TEXT,
    contact_person TEXT,
    email TEXT,
    phone TEXT,
    address TEXT,
    terms_days INTEGER,
    credit_limit INTEGER,
    default_account_id INTEGER REFERENCES accounts(id),
    tax_code_id INTEGER REFERENCES tax_codes(id),
    notes TEXT,
    active INTEGER NOT NULL DEFAULT 1
);
INSERT INTO "contacts" VALUES(1,'supplier','Synthetic Supplier',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,1);
INSERT INTO "contacts" VALUES(2,'customer','Walk-in Customer',NULL,NULL,NULL,NULL,NULL,0,NULL,NULL,NULL,NULL,1);
CREATE TABLE credit_uses (
        id INTEGER PRIMARY KEY, credit_id INTEGER NOT NULL REFERENCES documents(id),
        document_id INTEGER REFERENCES documents(id), refund_entry_id INTEGER REFERENCES journal_entries(id),
        amount INTEGER NOT NULL, date TEXT NOT NULL, voided INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE data_fixes (key TEXT PRIMARY KEY, done_at TEXT);
INSERT INTO "data_fixes" VALUES('bill_prefix','2026-12-04 04:31:33');
INSERT INTO "data_fixes" VALUES('job_parts_inc_gst','2026-12-04 04:31:33');
INSERT INTO "data_fixes" VALUES('pos_2_13_0','2026-12-04 04:31:33');
CREATE TABLE document_lines (
    id INTEGER PRIMARY KEY,
    document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    item_id INTEGER REFERENCES items(id),
    description TEXT,
    qty REAL NOT NULL DEFAULT 1,
    unit_price INTEGER NOT NULL DEFAULT 0,
    discount_pct REAL NOT NULL DEFAULT 0,
    account_id INTEGER REFERENCES accounts(id),
    tax_code_id INTEGER REFERENCES tax_codes(id),
    job_id INTEGER REFERENCES jobs(id),
    net_amount INTEGER NOT NULL DEFAULT 0,
    tax_amount INTEGER NOT NULL DEFAULT 0
, qty_received REAL NOT NULL DEFAULT 0, measure_line INTEGER, unit_cost REAL, tax_rate REAL, manual_pct REAL);
INSERT INTO "document_lines" VALUES(1,1,1,'Alpha Mug',30.0,400,0.0,5,1,NULL,12000,1200,0.0,NULL,NULL,10.0,NULL);
INSERT INTO "document_lines" VALUES(2,2,2,'Beta Bowl',30.0,400,0.0,5,1,NULL,12000,1200,0.0,NULL,NULL,10.0,NULL);
INSERT INTO "document_lines" VALUES(3,3,1,'Alpha Mug',2.0,1100,5.0,24,1,NULL,1900,190,0.0,NULL,400.0,10.0,5.0);
CREATE TABLE document_options (
        document_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        n INTEGER NOT NULL,           -- 1, 2, 3
        name TEXT NOT NULL,
        recommended INTEGER NOT NULL DEFAULT 0,
        lines TEXT NOT NULL,          -- JSON: the option's document lines (as save_document takes them)
        subtotal INTEGER NOT NULL DEFAULT 0, tax_total INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (document_id, n));
CREATE TABLE documents (
    id INTEGER PRIMARY KEY,
    side TEXT NOT NULL CHECK (side IN ('sale','purchase')),
    status TEXT NOT NULL CHECK (status IN ('quote','order','open','paid','void')),
    number TEXT NOT NULL,
    contact_id INTEGER NOT NULL REFERENCES contacts(id),
    date TEXT NOT NULL,
    due_date TEXT,
    reference TEXT,           -- customer PO / supplier invoice number
    notes TEXT,
    tax_inclusive INTEGER NOT NULL DEFAULT 0,
    subtotal INTEGER NOT NULL DEFAULT 0,
    tax_total INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    amount_paid INTEGER NOT NULL DEFAULT 0,
    entry_id INTEGER REFERENCES journal_entries(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
, kind TEXT NOT NULL DEFAULT 'invoice', converted_to INTEGER REFERENCES documents(id), payment_id INTEGER REFERENCES payments(id), valid_until TEXT, quote_status TEXT, quote_status_at TEXT, quote_status_by TEXT, accepted_name TEXT, accepted_source TEXT, quote_status_note TEXT, booking_job_id INTEGER REFERENCES booking_jobs(id), source_document_id INTEGER REFERENCES documents(id), received_at TEXT, chosen_option INTEGER, location_id INTEGER REFERENCES stock_locations(id));
INSERT INTO "documents" VALUES(1,'purchase','open','BILL00001',1,'2026-12-04',NULL,NULL,NULL,0,12000,1200,13200,0,1,'2026-12-04 04:31:33','invoice',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "documents" VALUES(2,'purchase','open','BILL00002',1,'2026-12-04',NULL,NULL,NULL,0,12000,1200,13200,0,2,'2026-12-04 04:31:33','invoice',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "documents" VALUES(3,'sale','paid','INV00001',2,'2026-12-04','2026-12-04','POS','',1,1900,190,2090,2090,3,'2026-12-04 04:31:33','invoice',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,1);
CREATE TABLE email_queue (
        id INTEGER PRIMARY KEY, to_addr TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
        attachment_name TEXT, attachment BLOB, kind TEXT, ref_id INTEGER,
        status TEXT NOT NULL DEFAULT 'queued',   -- queued, sent, failed
        attempts INTEGER NOT NULL DEFAULT 0, error TEXT, send_after TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), sent_at TEXT);
CREATE TABLE employees (
    id INTEGER PRIMARY KEY,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    email TEXT,
    tfn TEXT,
    start_date TEXT,
    pay_basis TEXT NOT NULL CHECK (pay_basis IN ('hourly','salary')),
    hourly_rate INTEGER NOT NULL DEFAULT 0,
    annual_salary INTEGER NOT NULL DEFAULT 0,
    std_hours REAL NOT NULL DEFAULT 38,
    pay_frequency TEXT NOT NULL DEFAULT 'weekly' CHECK (pay_frequency IN ('weekly','fortnightly','monthly')),
    tax_free_threshold INTEGER NOT NULL DEFAULT 1,
    super_rate REAL NOT NULL DEFAULT 12.0,
    super_fund TEXT,
    bank_bsb TEXT,
    bank_account TEXT,
    leave_hours REAL NOT NULL DEFAULT 0,
    job_id INTEGER REFERENCES jobs(id),
    active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE expense_claims (
        id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id),   -- who entered it
        claimant TEXT NOT NULL,                         -- who is paid back (the staff member)
        date TEXT NOT NULL, supplier TEXT, amount INTEGER NOT NULL,      -- cents, including GST
        gst INTEGER NOT NULL DEFAULT 0, account_id INTEGER REFERENCES accounts(id), note TEXT,
        status TEXT NOT NULL DEFAULT 'waiting',         -- waiting, approved, declined, paid
        reason TEXT, decided_by INTEGER REFERENCES users(id), decided_at TEXT,
        pay_how TEXT,                                   -- bill (owed to the staff member) or bank (paid already)
        contact_id INTEGER REFERENCES contacts(id), document_id INTEGER REFERENCES documents(id),
        entry_id INTEGER REFERENCES journal_entries(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE expense_receipts (
        claim_id INTEGER PRIMARY KEY REFERENCES expense_claims(id), filename TEXT, mime TEXT NOT NULL,
        data BLOB NOT NULL);
CREATE TABLE imported_payruns (
        id INTEGER PRIMARY KEY, source TEXT NOT NULL, payrun_id TEXT NOT NULL, pay_date TEXT,
        employees INTEGER, gross INTEGER, entry_id INTEGER REFERENCES journal_entries(id),
        file_name TEXT, imported_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), roster TEXT,
        UNIQUE(source, payrun_id));
CREATE TABLE item_photos (
        item_id INTEGER PRIMARY KEY REFERENCES items(id), mime TEXT NOT NULL, data BLOB NOT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE items (
    id INTEGER PRIMARY KEY,
    sku TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    description TEXT,
    is_sold INTEGER NOT NULL DEFAULT 1,
    is_bought INTEGER NOT NULL DEFAULT 1,
    is_inventoried INTEGER NOT NULL DEFAULT 0,
    sell_price INTEGER NOT NULL DEFAULT 0,
    buy_price INTEGER NOT NULL DEFAULT 0,
    income_account_id INTEGER REFERENCES accounts(id),
    expense_account_id INTEGER REFERENCES accounts(id),  -- COGS when inventoried
    asset_account_id INTEGER REFERENCES accounts(id),
    sale_tax_code_id INTEGER REFERENCES tax_codes(id),
    purchase_tax_code_id INTEGER REFERENCES tax_codes(id),
    qty_on_hand REAL NOT NULL DEFAULT 0,
    avg_cost REAL NOT NULL DEFAULT 0,            -- cents per unit
    reorder_level REAL NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1
, category TEXT, barcodes TEXT, block_oversell INTEGER NOT NULL DEFAULT 0, pos_favourite INTEGER NOT NULL DEFAULT 0, reorder_up_to REAL, supplier_id INTEGER REFERENCES contacts(id), parent_id INTEGER REFERENCES items(id), has_variants INTEGER NOT NULL DEFAULT 0, variant_options TEXT, variant_values TEXT, allow_negative INTEGER, item_type TEXT, supplier_code TEXT);
INSERT INTO "items" VALUES(1,'A1','Alpha Mug',NULL,1,1,1,1000,400,24,27,5,1,NULL,29.0,400.0,0.0,1,'Kitchen',NULL,0,0,NULL,NULL,NULL,0,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "items" VALUES(2,'B1','Beta Bowl',NULL,1,1,1,1000,400,24,27,5,1,NULL,30.0,400.0,0.0,1,'Kitchen',NULL,1,0,NULL,NULL,NULL,0,NULL,NULL,NULL,NULL,NULL);
CREATE TABLE jobs (
    id INTEGER PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    contact_id INTEGER REFERENCES contacts(id),
    active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE journal_entries (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,
    memo TEXT,
    reference TEXT,
    source_type TEXT NOT NULL,   -- journal, invoice, bill, receipt, payment, spend, receive, transfer, payrun, stock_adj, reversal
    source_id INTEGER,
    contact_id INTEGER REFERENCES contacts(id),
    reverses_id INTEGER REFERENCES journal_entries(id),
    voided INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO "journal_entries" VALUES(1,'2026-12-04','Purchase; Synthetic Supplier','BILL00001','bill',1,1,NULL,0,NULL,'2026-12-04 04:31:33');
INSERT INTO "journal_entries" VALUES(2,'2026-12-04','Purchase; Synthetic Supplier','BILL00002','bill',2,1,NULL,0,NULL,'2026-12-04 04:31:33');
INSERT INTO "journal_entries" VALUES(3,'2026-12-04','Sale; Walk-in Customer','INV00001','invoice',3,2,NULL,0,1,'2026-12-04 04:31:33');
INSERT INTO "journal_entries" VALUES(4,'2026-12-04','POS Cash','POS','receipt',1,2,NULL,0,1,'2026-12-04 04:31:33');
INSERT INTO "journal_entries" VALUES(5,'2026-12-04','POS refund INV00001','INV00001','pos_refund',NULL,2,NULL,0,1,'2026-12-04 04:31:33');
CREATE TABLE journal_lines (
    id INTEGER PRIMARY KEY,
    entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    debit INTEGER NOT NULL DEFAULT 0,
    credit INTEGER NOT NULL DEFAULT 0,
    tax_code_id INTEGER REFERENCES tax_codes(id),
    job_id INTEGER REFERENCES jobs(id),
    memo TEXT,
    reconciliation_id INTEGER REFERENCES reconciliations(id)
);
INSERT INTO "journal_lines" VALUES(1,1,5,12000,0,1,NULL,'Alpha Mug',NULL);
INSERT INTO "journal_lines" VALUES(2,1,14,1200,0,NULL,NULL,'GST',NULL);
INSERT INTO "journal_lines" VALUES(3,1,12,0,13200,NULL,NULL,'BILL00001',NULL);
INSERT INTO "journal_lines" VALUES(4,2,5,12000,0,1,NULL,'Beta Bowl',NULL);
INSERT INTO "journal_lines" VALUES(5,2,14,1200,0,NULL,NULL,'GST',NULL);
INSERT INTO "journal_lines" VALUES(6,2,12,0,13200,NULL,NULL,'BILL00002',NULL);
INSERT INTO "journal_lines" VALUES(7,3,24,0,1900,1,NULL,'Alpha Mug',NULL);
INSERT INTO "journal_lines" VALUES(8,3,13,0,190,NULL,NULL,'GST',NULL);
INSERT INTO "journal_lines" VALUES(9,3,4,2090,0,NULL,NULL,'INV00001',NULL);
INSERT INTO "journal_lines" VALUES(10,3,27,800,0,NULL,NULL,'COGS A1',NULL);
INSERT INTO "journal_lines" VALUES(11,3,5,0,800,NULL,NULL,'COGS A1',NULL);
INSERT INTO "journal_lines" VALUES(12,4,3,2090,0,NULL,NULL,NULL,NULL);
INSERT INTO "journal_lines" VALUES(13,4,4,0,2090,NULL,NULL,NULL,NULL);
INSERT INTO "journal_lines" VALUES(14,5,24,950,0,1,NULL,'Refund Alpha Mug',NULL);
INSERT INTO "journal_lines" VALUES(15,5,13,95,0,NULL,NULL,'GST refund',NULL);
INSERT INTO "journal_lines" VALUES(16,5,3,0,1045,NULL,NULL,'Refund INV00001',NULL);
INSERT INTO "journal_lines" VALUES(17,5,5,400,0,NULL,NULL,'Refund stock A1',NULL);
INSERT INTO "journal_lines" VALUES(18,5,27,0,400,NULL,NULL,'Refund stock A1',NULL);
CREATE TABLE kds_devices (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, station_id INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), last_seen TEXT, revoked_at TEXT);
CREATE TABLE kds_items (
        id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES kds_tickets(id), line_uid TEXT NOT NULL,
        name TEXT NOT NULL, qty REAL NOT NULL, note TEXT, status TEXT NOT NULL DEFAULT 'new',  -- new, voided
        voided_qty REAL NOT NULL DEFAULT 0, moved_from TEXT, bumped_at TEXT);
CREATE TABLE kds_tickets (
        id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES pos_orders(id),
        station_id INTEGER NOT NULL REFERENCES pos_stations(id), send_no INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), bumped_at TEXT, recalled_at TEXT);
CREATE TABLE linked_accounts (
    key TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id)
);
INSERT INTO "linked_accounts" VALUES('receivables',4);
INSERT INTO "linked_accounts" VALUES('payables',12);
INSERT INTO "linked_accounts" VALUES('inventory',5);
INSERT INTO "linked_accounts" VALUES('cogs',27);
INSERT INTO "linked_accounts" VALUES('stock_adjust',29);
INSERT INTO "linked_accounts" VALUES('gst_collected',13);
INSERT INTO "linked_accounts" VALUES('gst_paid',14);
INSERT INTO "linked_accounts" VALUES('wages',44);
INSERT INTO "linked_accounts" VALUES('super_expense',45);
INSERT INTO "linked_accounts" VALUES('payg_payable',15);
INSERT INTO "linked_accounts" VALUES('super_payable',16);
INSERT INTO "linked_accounts" VALUES('retained_earnings',21);
INSERT INTO "linked_accounts" VALUES('current_earnings',22);
INSERT INTO "linked_accounts" VALUES('historical_balancing',23);
INSERT INTO "linked_accounts" VALUES('default_bank',1);
INSERT INTO "linked_accounts" VALUES('default_income',24);
INSERT INTO "linked_accounts" VALUES('default_expense',36);
INSERT INTO "linked_accounts" VALUES('cash_over_short',48);
INSERT INTO "linked_accounts" VALUES('pos_cash',3);
INSERT INTO "linked_accounts" VALUES('pos_card',1);
CREATE TABLE location_levels (
        item_id INTEGER NOT NULL REFERENCES items(id), location_id INTEGER NOT NULL REFERENCES stock_locations(id),
        reorder_level REAL, reorder_up_to REAL, PRIMARY KEY (item_id, location_id));
CREATE TABLE low_stock_alerts (
        id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id),
        location_id INTEGER REFERENCES stock_locations(id), qty REAL NOT NULL, level REAL NOT NULL,
        alerted_on TEXT NOT NULL, recovered_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE measure_template_lines (
        id INTEGER PRIMARY KEY,
        template_id INTEGER NOT NULL REFERENCES measure_templates(id) ON DELETE CASCADE,
        sort INTEGER NOT NULL DEFAULT 0,
        section TEXT NOT NULL DEFAULT 'Labour',     -- Labour, Materials, Other
        description TEXT NOT NULL,
        basis TEXT NOT NULL,                        -- a quantity (geometry.QUANTITIES) or 'fixed'
        unit TEXT NOT NULL DEFAULT 'each',          -- the unit the rate is per (before factor and packs)
        factor REAL NOT NULL DEFAULT 1,
        waste_pct REAL NOT NULL DEFAULT 0,
        pack_size REAL NOT NULL DEFAULT 0,
        unit_label TEXT,
        group_filter TEXT,
        rate INTEGER,                               -- cents per unit (or per pack); NULL = the stock item's price
        cost INTEGER,                               -- what it costs the business per unit (for profit; never printed)
        min_charge INTEGER NOT NULL DEFAULT 0,
        item_id INTEGER REFERENCES items(id));
CREATE TABLE measure_templates (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        trade TEXT,
        notes TEXT,
        units TEXT NOT NULL DEFAULT 'metric',
        min_charge INTEGER NOT NULL DEFAULT 0,      -- cents: the quote is topped up to this
        shipped INTEGER NOT NULL DEFAULT 0,         -- one of Riyeser's starting templates (still editable)
        active INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE number_series (
        key TEXT PRIMARY KEY, prefix TEXT NOT NULL, next_no INTEGER NOT NULL DEFAULT 1);
INSERT INTO "number_series" VALUES('quote_sale','Q',1);
INSERT INTO "number_series" VALUES('quote_purchase','PQ',1);
INSERT INTO "number_series" VALUES('credit_sale','CN',1);
INSERT INTO "number_series" VALUES('credit_purchase','SC',1);
INSERT INTO "number_series" VALUES('payment_credit_sale','CR',1);
INSERT INTO "number_series" VALUES('payment_credit_purchase','SCR',1);
INSERT INTO "number_series" VALUES('order_purchase','PO',1);
CREATE TABLE online_customer_refs (
        external_id TEXT PRIMARY KEY, contact_id INTEGER NOT NULL REFERENCES contacts(id),
        marketing_consent INTEGER, tags TEXT,
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE online_inbox (
        id TEXT PRIMARY KEY,                       -- the post box's id (api_inbox.id)
        kind TEXT NOT NULL, test INTEGER NOT NULL DEFAULT 0, source TEXT, key_name TEXT,
        received_at TEXT,                          -- when the website sent it (UTC)
        payload TEXT NOT NULL,                     -- what was sent, as JSON (untrusted: always shown escaped)
        status TEXT NOT NULL,                      -- done, rejected, failed (a problem on this PC; tried again)
        state TEXT, reference TEXT, message TEXT,  -- what the website sees
        reason TEXT,                               -- for the business only
        record_type TEXT, record_id INTEGER,       -- booking, document, pos_sale, contact, payment, note
        contact_id INTEGER, customer_name TEXT, attempts INTEGER NOT NULL DEFAULT 0,
        seen_at TEXT,
        filed_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), order_request INTEGER NOT NULL DEFAULT 0, converted_type TEXT, converted_id INTEGER);
CREATE TABLE online_outbox (
        id INTEGER PRIMARY KEY, event TEXT NOT NULL, event_id TEXT, data TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), sent_at TEXT, error TEXT,
        tries INTEGER NOT NULL DEFAULT 0, test INTEGER NOT NULL DEFAULT 0);
CREATE TABLE online_settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE online_trail (
        id INTEGER PRIMARY KEY, at TEXT NOT NULL,       -- when (UTC, ISO)
        type TEXT NOT NULL,                             -- run, item, publish, test, problem, setup
        status TEXT NOT NULL,                           -- ok, done, rejected, retry, waiting, error, info
        source TEXT, what TEXT NOT NULL, detail TEXT, ref TEXT, pc TEXT, n INTEGER NOT NULL DEFAULT 1,
        uid TEXT UNIQUE);
CREATE TABLE password_reset_codes (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL,
        code_hash TEXT NOT NULL, created_at REAL NOT NULL, expires_at REAL NOT NULL, used_at REAL,
        tries INTEGER NOT NULL DEFAULT 0);
CREATE TABLE payment_allocations (
    id INTEGER PRIMARY KEY,
    payment_id INTEGER NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
    document_id INTEGER NOT NULL REFERENCES documents(id),
    amount INTEGER NOT NULL
);
INSERT INTO "payment_allocations" VALUES(1,1,3,2090);
CREATE TABLE payments (
    id INTEGER PRIMARY KEY,
    direction TEXT NOT NULL CHECK (direction IN ('in','out')),
    contact_id INTEGER NOT NULL REFERENCES contacts(id),
    bank_account_id INTEGER NOT NULL REFERENCES accounts(id),
    date TEXT NOT NULL,
    amount INTEGER NOT NULL,
    reference TEXT,
    memo TEXT,
    voided INTEGER NOT NULL DEFAULT 0,
    entry_id INTEGER REFERENCES journal_entries(id)
);
INSERT INTO "payments" VALUES(1,'in',2,3,'2026-12-04',2090,'POS','POS Cash',0,4);
CREATE TABLE payroll_import_accounts (
        role TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id));
CREATE TABLE payruns (
    id INTEGER PRIMARY KEY,
    pay_date TEXT NOT NULL,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    frequency TEXT NOT NULL,
    bank_account_id INTEGER NOT NULL REFERENCES accounts(id),
    entry_id INTEGER REFERENCES journal_entries(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
, kind TEXT NOT NULL DEFAULT 'regular');
CREATE TABLE payslips (
    id INTEGER PRIMARY KEY,
    payrun_id INTEGER NOT NULL REFERENCES payruns(id) ON DELETE CASCADE,
    employee_id INTEGER NOT NULL REFERENCES employees(id),
    hours REAL NOT NULL DEFAULT 0,
    gross INTEGER NOT NULL,
    tax INTEGER NOT NULL,
    super INTEGER NOT NULL,
    net INTEGER NOT NULL,
    leave_accrued REAL NOT NULL DEFAULT 0
);
CREATE TABLE pos_approvals (
        id INTEGER PRIMARY KEY, action TEXT NOT NULL, ref TEXT, amount INTEGER NOT NULL DEFAULT 0, reason TEXT,
        requested_by INTEGER REFERENCES users(id), approved_by INTEGER REFERENCES users(id), method TEXT NOT NULL,
        till_id INTEGER REFERENCES pos_tills(id), used_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), cart_hash TEXT, policy TEXT, pct REAL, original_total INTEGER, final_total INTEGER, location_id INTEGER);
INSERT INTO "pos_approvals" VALUES(1,'refund','1',1045,'Synthetic',1,1,'self',NULL,'2026-12-04 04:31:33','2026-12-04 04:31:33',NULL,NULL,NULL,NULL,NULL,NULL);
CREATE TABLE pos_areas (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0);
CREATE TABLE pos_auth_fails (
        id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id),
        at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_bill_parts (
        id INTEGER PRIMARY KEY, bill_id INTEGER NOT NULL REFERENCES pos_bills(id), n INTEGER NOT NULL,
        label TEXT, amount INTEGER NOT NULL, lines TEXT, method TEXT, checkout_ref TEXT UNIQUE,
        tendered INTEGER NOT NULL DEFAULT 0, change_given INTEGER NOT NULL DEFAULT 0, paid_at TEXT,
        paid_by INTEGER REFERENCES users(id));
CREATE TABLE pos_bills (
        id INTEGER PRIMARY KEY, order_id INTEGER REFERENCES pos_orders(id), sale_id INTEGER REFERENCES pos_sales(id),
        mode TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',     -- open, paid, cancelled
        created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_cashier_events (
        id INTEGER PRIMARY KEY, kind TEXT NOT NULL,      -- unlock, lock, auto_lock, open_till
        user_id INTEGER REFERENCES users(id), signed_in_id INTEGER REFERENCES users(id), till_id INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_discount_policies (
        id INTEGER PRIMARY KEY, scope TEXT NOT NULL,                  -- role, user, location
        role TEXT, user_id INTEGER REFERENCES users(id), location_id INTEGER REFERENCES stock_locations(id),
        max_pct REAL NOT NULL, max_amount INTEGER,                     -- amount: cents, NULL = no amount limit
        active INTEGER NOT NULL DEFAULT 1, created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_drawer_events (
        id INTEGER PRIMARY KEY, till_id INTEGER REFERENCES pos_tills(id), kind TEXT NOT NULL,  -- sale, part, refund, no_sale, test, receipt
        ref TEXT, reason TEXT, user_id INTEGER REFERENCES users(id), approval_id INTEGER REFERENCES pos_approvals(id),
        ok INTEGER NOT NULL DEFAULT 0, error TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_mode_changes (
        id INTEGER PRIMARY KEY, from_mode TEXT NOT NULL, to_mode TEXT NOT NULL, reason TEXT NOT NULL,
        summary TEXT, user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_order_events (
        id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES pos_orders(id), kind TEXT NOT NULL,
        details TEXT, user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_orders (
        id INTEGER PRIMARY KEY,
        order_type TEXT NOT NULL DEFAULT 'retail',   -- retail (parked sale), dine_in, takeaway
        table_no TEXT, customer_id INTEGER REFERENCES contacts(id), lines TEXT NOT NULL, note TEXT,
        status TEXT NOT NULL DEFAULT 'open',          -- open, paid, cancelled
        sale_id INTEGER REFERENCES pos_sales(id), user_id INTEGER REFERENCES users(id),
        kitchen_sent_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), ready_ack TEXT);
INSERT INTO "pos_orders" VALUES(1,'retail',NULL,NULL,'[{"item_id": 2, "qty": 1.0, "discount_pct": 0.0, "note": "", "uid": "52c09d294c28", "sent": null}]','','open',NULL,1,NULL,'2026-12-04 04:31:33','2026-12-04 04:31:33',NULL);
CREATE TABLE pos_pin_fails (
        id INTEGER PRIMARY KEY, device TEXT, target_id INTEGER REFERENCES users(id), till_id INTEGER, why TEXT,
        at_epoch REAL NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_promotions (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'percent',   -- percent, amount
        value REAL NOT NULL DEFAULT 0,                    -- percent: 0 to 100; amount: cents
        scope TEXT NOT NULL DEFAULT 'sale',               -- sale (everything), category, item
        category TEXT, item_id INTEGER REFERENCES items(id),
        start_date TEXT, end_date TEXT, days TEXT,        -- days: JSON [0..6], Monday = 0; NULL = every day
        time_from TEXT, time_to TEXT, code TEXT,          -- code: only when the cashier types it at the till
        active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_refunds (
        id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES pos_sales(id),
        entry_id INTEGER REFERENCES journal_entries(id), method TEXT NOT NULL, amount INTEGER NOT NULL,
        tax INTEGER NOT NULL DEFAULT 0, lines TEXT NOT NULL, reason TEXT, user_id INTEGER REFERENCES users(id),
        approval_id INTEGER REFERENCES pos_approvals(id), shift_id INTEGER REFERENCES pos_shifts(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), written_off TEXT, exchange_sale_id INTEGER REFERENCES pos_sales(id));
INSERT INTO "pos_refunds" VALUES(1,1,5,'cash',1045,95,'{"3": 1.0}','Synthetic',1,1,NULL,'2026-12-04 04:31:33',NULL,NULL);
CREATE TABLE pos_returns (
        id INTEGER PRIMARY KEY, entry_id INTEGER REFERENCES journal_entries(id), method TEXT NOT NULL,
        amount INTEGER NOT NULL, tax INTEGER NOT NULL DEFAULT 0, lines TEXT NOT NULL, reason TEXT,
        user_id INTEGER REFERENCES users(id), approval_id INTEGER REFERENCES pos_approvals(id),
        till_id INTEGER REFERENCES pos_tills(id), shift_id INTEGER REFERENCES pos_shifts(id),
        voucher_id INTEGER REFERENCES pos_vouchers(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_sale_promos (
        id INTEGER PRIMARY KEY, document_id INTEGER NOT NULL REFERENCES documents(id),
        line_id INTEGER REFERENCES document_lines(id),    -- the line it came off
        promo_id INTEGER REFERENCES pos_promotions(id), name TEXT NOT NULL, amount INTEGER NOT NULL,
        whole INTEGER NOT NULL DEFAULT 0);
CREATE TABLE pos_sales (
        id INTEGER PRIMARY KEY,
        document_id INTEGER NOT NULL REFERENCES documents(id),
        payment_id INTEGER REFERENCES payments(id),
        method TEXT NOT NULL,
        tendered INTEGER NOT NULL DEFAULT 0,
        change_given INTEGER NOT NULL DEFAULT 0,
        user_id INTEGER REFERENCES users(id),
        voided INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), till_id INTEGER REFERENCES pos_tills(id), shift_id INTEGER REFERENCES pos_shifts(id), checkout_ref TEXT, exchanged_from INTEGER REFERENCES pos_sales(id));
INSERT INTO "pos_sales" VALUES(1,3,1,'cash',5000,2910,1,0,'2026-12-04 04:31:33',1,NULL,NULL,NULL);
CREATE TABLE pos_shifts (
        id INTEGER PRIMARY KEY, till_id INTEGER NOT NULL REFERENCES pos_tills(id), status TEXT NOT NULL DEFAULT 'open',
        opened_by INTEGER REFERENCES users(id), opened_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        float_amount INTEGER NOT NULL DEFAULT 0, closed_by INTEGER REFERENCES users(id), closed_at TEXT,
        counts TEXT, counted INTEGER, expected INTEGER, variance INTEGER, card_settlement INTEGER,
        reason TEXT, approval_id INTEGER REFERENCES pos_approvals(id), deposit INTEGER,
        deposit_account_id INTEGER REFERENCES accounts(id), summary TEXT);
CREATE TABLE pos_station_categories (
        category TEXT PRIMARY KEY, station_id INTEGER NOT NULL REFERENCES pos_stations(id));
CREATE TABLE pos_stations (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, output TEXT NOT NULL DEFAULT 'print',  -- print, screen, both
        sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, printer TEXT, paper_mm INTEGER NOT NULL DEFAULT 80, print_layout TEXT);
INSERT INTO "pos_stations" VALUES(1,'Kitchen','print',0,1,NULL,80,NULL);
CREATE TABLE pos_tables (
        id INTEGER PRIMARY KEY, area_id INTEGER REFERENCES pos_areas(id), name TEXT NOT NULL,   -- pos_orders.table_no
        seats INTEGER NOT NULL DEFAULT 4, sort INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE pos_tenders (
        id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES pos_sales(id), method TEXT NOT NULL,
        amount INTEGER NOT NULL,                       -- what this tender paid of the sale
        tendered INTEGER NOT NULL DEFAULT 0, change_given INTEGER NOT NULL DEFAULT 0,
        payment_id INTEGER REFERENCES payments(id), terminal_txn_id INTEGER REFERENCES pos_terminal_txns(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), part_id INTEGER REFERENCES pos_bill_parts(id), voucher_id INTEGER REFERENCES pos_vouchers(id));
INSERT INTO "pos_tenders" VALUES(1,1,'cash',2090,5000,2910,1,NULL,'2026-12-04 04:31:33',NULL,NULL);
CREATE TABLE pos_terminal_events (
        id INTEGER PRIMARY KEY, txn_id INTEGER NOT NULL REFERENCES pos_terminal_txns(id), status TEXT NOT NULL,
        note TEXT, user_id INTEGER REFERENCES users(id), at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_terminal_settings (
        till_id INTEGER PRIMARY KEY REFERENCES pos_tills(id), provider TEXT NOT NULL DEFAULT 'none', config TEXT,
        updated_by INTEGER REFERENCES users(id), updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_terminal_txns (
        id INTEGER PRIMARY KEY, till_id INTEGER REFERENCES pos_tills(id), provider TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'payment',          -- payment, refund, test
        status TEXT NOT NULL DEFAULT 'pending',        -- pending, approved, declined, cancelled, timeout, error
        amount INTEGER NOT NULL, currency TEXT NOT NULL, reference TEXT, checkout_ref TEXT,
        sale_id INTEGER REFERENCES pos_sales(id),      -- payment: the sale it paid; refund: the sale refunded
        refund_id INTEGER REFERENCES pos_refunds(id),  -- refund: the refund it paid back
        original_txn_id INTEGER REFERENCES pos_terminal_txns(id),
        payload TEXT,                                  -- the cart / refund lines, so a crash can be finished later
        provider_txn_id TEXT, provider_state TEXT,
        approved_amount INTEGER, tip INTEGER NOT NULL DEFAULT 0, cashout INTEGER NOT NULL DEFAULT 0,
        surcharge INTEGER NOT NULL DEFAULT 0, card_scheme TEXT, card_last4 TEXT, entry_mode TEXT, auth_code TEXT,
        terminal_ref TEXT, receipt_lines TEXT, message TEXT,
        resolution TEXT, extras_entry_id INTEGER REFERENCES journal_entries(id),
        user_id INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), updated_at TEXT, finished_at TEXT);
CREATE TABLE pos_tills (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, location TEXT, active INTEGER NOT NULL DEFAULT 1, location_id INTEGER REFERENCES stock_locations(id), drawer_mode TEXT NOT NULL DEFAULT 'none', drawer_printer TEXT, raw_receipts INTEGER NOT NULL DEFAULT 0, receipt_printer TEXT, paper_mm INTEGER NOT NULL DEFAULT 80, print_after TEXT NOT NULL DEFAULT 'ask', receipt_copies INTEGER NOT NULL DEFAULT 1, drawer_on TEXT, hw_setup_at TEXT, print_layout TEXT, kept_sale TEXT);
INSERT INTO "pos_tills" VALUES(1,'Till 1','Front counter',1,1,'none',NULL,0,NULL,80,'ask',1,NULL,NULL,NULL,NULL);
CREATE TABLE pos_voucher_uses (
        id INTEGER PRIMARY KEY, voucher_id INTEGER NOT NULL REFERENCES pos_vouchers(id),
        sale_id INTEGER REFERENCES pos_sales(id), amount INTEGER NOT NULL, entry_id INTEGER,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE pos_vouchers (
        id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, amount INTEGER NOT NULL, balance INTEGER NOT NULL,
        refund_id INTEGER REFERENCES pos_refunds(id), return_id INTEGER, contact_id INTEGER REFERENCES contacts(id),
        note TEXT, created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE reconciliations (
    id INTEGER PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id),
    statement_date TEXT NOT NULL,
    statement_balance INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE stock_levels (
        item_id INTEGER NOT NULL REFERENCES items(id), location_id INTEGER NOT NULL REFERENCES stock_locations(id),
        qty REAL NOT NULL DEFAULT 0, PRIMARY KEY (item_id, location_id));
INSERT INTO "stock_levels" VALUES(1,2,5.0);
CREATE TABLE stock_locations (
        id INTEGER PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'store',  -- store, transit
        is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, address TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
INSERT INTO "stock_locations" VALUES(1,'Main','store',1,1,NULL,'2026-12-04 04:31:33');
INSERT INTO "stock_locations" VALUES(2,'In transit','transit',0,1,NULL,'2026-12-04 04:31:33');
INSERT INTO "stock_locations" VALUES(3,'Branch','store',0,1,NULL,'2026-12-04 04:31:33');
CREATE TABLE stock_movements (
    id INTEGER PRIMARY KEY,
    item_id INTEGER NOT NULL REFERENCES items(id),
    date TEXT NOT NULL,
    qty REAL NOT NULL,
    unit_cost REAL NOT NULL,
    source_type TEXT NOT NULL,
    source_id INTEGER,
    memo TEXT
, location_id INTEGER REFERENCES stock_locations(id));
INSERT INTO "stock_movements" VALUES(1,1,'2026-12-04',30.0,400.0,'bill',1,'BILL00001',1);
INSERT INTO "stock_movements" VALUES(2,2,'2026-12-04',30.0,400.0,'bill',2,'BILL00002',1);
INSERT INTO "stock_movements" VALUES(3,1,'2026-12-04',-5.0,400.0,'transfer_out',1,'Transfer TR00001 to Branch',1);
INSERT INTO "stock_movements" VALUES(4,1,'2026-12-04',5.0,400.0,'transfer_transit',1,'Transfer TR00001 to Branch',2);
INSERT INTO "stock_movements" VALUES(5,1,'2026-12-04',-2.0,400.0,'invoice',3,'INV00001',1);
INSERT INTO "stock_movements" VALUES(6,1,'2026-12-04',1.0,400.0,'pos_refund',5,'Refund INV00001',1);
CREATE TABLE stock_overrides (
        id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id),
        location_id INTEGER REFERENCES stock_locations(id), qty REAL NOT NULL, on_hand REAL NOT NULL,
        reason TEXT NOT NULL, source TEXT NOT NULL, ref TEXT,
        requested_by INTEGER REFERENCES users(id), approved_by INTEGER NOT NULL REFERENCES users(id),
        approval_id INTEGER REFERENCES pos_approvals(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE stock_transfer_events (
        id INTEGER PRIMARY KEY, transfer_id INTEGER NOT NULL REFERENCES stock_transfers(id), action TEXT NOT NULL,
        details TEXT, user_id INTEGER REFERENCES users(id), token TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
INSERT INTO "stock_transfer_events" VALUES(1,1,'created','{"lines": 1}',1,NULL,'2026-12-04 04:31:33');
INSERT INTO "stock_transfer_events" VALUES(2,1,'dispatched','{"lines": {"A1": 5.0}}',1,NULL,'2026-12-04 04:31:33');
INSERT INTO "stock_transfer_events" VALUES(3,2,'created','{"lines": 1}',1,NULL,'2026-12-04 04:31:33');
CREATE TABLE stock_transfer_lines (
        id INTEGER PRIMARY KEY, transfer_id INTEGER NOT NULL REFERENCES stock_transfers(id),
        item_id INTEGER NOT NULL REFERENCES items(id), qty REAL NOT NULL,
        qty_received REAL NOT NULL DEFAULT 0, qty_returned REAL NOT NULL DEFAULT 0, qty_sent REAL, qty_damaged REAL NOT NULL DEFAULT 0, qty_excess REAL NOT NULL DEFAULT 0, qty_excess_ok REAL NOT NULL DEFAULT 0, qty_written_off REAL NOT NULL DEFAULT 0, reason TEXT);
INSERT INTO "stock_transfer_lines" VALUES(1,1,1,5.0,0.0,0.0,5.0,0.0,0.0,0.0,0.0,NULL);
INSERT INTO "stock_transfer_lines" VALUES(2,2,2,2.0,0.0,0.0,NULL,0.0,0.0,0.0,0.0,NULL);
CREATE TABLE stock_transfers (
        id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE,
        from_id INTEGER NOT NULL REFERENCES stock_locations(id), to_id INTEGER NOT NULL REFERENCES stock_locations(id),
        status TEXT NOT NULL DEFAULT 'draft',      -- draft, sent, partial, received, cancelled
        note TEXT, created_by INTEGER REFERENCES users(id), sent_by INTEGER REFERENCES users(id), sent_at TEXT,
        received_by INTEGER REFERENCES users(id), received_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), approved_by INTEGER REFERENCES users(id), approved_at TEXT, reconciled_by INTEGER REFERENCES users(id), reconciled_at TEXT, closed_by INTEGER REFERENCES users(id), closed_at TEXT, cancelled_by INTEGER REFERENCES users(id), cancelled_at TEXT);
INSERT INTO "stock_transfers" VALUES(1,'TR00001',1,3,'dispatched',NULL,1,1,'2026-12-04 04:31:33',NULL,NULL,'2026-12-04 04:31:33',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
INSERT INTO "stock_transfers" VALUES(2,'TR00002',1,3,'draft',NULL,1,NULL,NULL,NULL,NULL,'2026-12-04 04:31:33',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL);
CREATE TABLE stocktake_lines (
        id INTEGER PRIMARY KEY, stocktake_id INTEGER NOT NULL REFERENCES stocktakes(id),
        item_id INTEGER NOT NULL REFERENCES items(id),
        expected REAL NOT NULL,          -- there when counting started
        counted REAL NOT NULL,
        variance REAL NOT NULL,          -- counted - expected
        moved_since REAL,                -- sold, received or moved there during the count (at approval)
        reason TEXT, entry_id INTEGER REFERENCES journal_entries(id),
        UNIQUE (stocktake_id, item_id));
CREATE TABLE stocktakes (
        id INTEGER PRIMARY KEY, location_id INTEGER REFERENCES stock_locations(id),
        scope TEXT NOT NULL DEFAULT 'partial',                  -- full: every item must be counted; partial: some
        status TEXT NOT NULL DEFAULT 'counting',                -- counting, submitted, approved, cancelled
        snapshot_move_id INTEGER NOT NULL DEFAULT 0,            -- stock_movements up to here were in the count
        date TEXT, note TEXT,
        started_by INTEGER REFERENCES users(id), started_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        submitted_by INTEGER REFERENCES users(id), submitted_at TEXT,
        approved_by INTEGER REFERENCES users(id), approved_at TEXT);
CREATE TABLE takeoff_items (
        id INTEGER PRIMARY KEY,
        takeoff_id INTEGER NOT NULL REFERENCES takeoffs(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,           -- room, rect, circle, triangle, area, length, count, volume, hours, shape, line,
                                      -- markers, roof, fence (riyeser/measure/geometry.py)
        source TEXT NOT NULL DEFAULT 'manual',   -- manual, plan, map, laser, scan (later: ar)
        label TEXT,
        grp TEXT,                     -- group: colours a set of measurements and lets template lines pick them
        color TEXT,
        data TEXT NOT NULL,           -- JSON, all lengths in metres
        plan_id INTEGER REFERENCES takeoff_plans(id) ON DELETE CASCADE,
        page INTEGER,
        verified INTEGER NOT NULL DEFAULT 0,     -- checked on site (map and plan figures are estimates until then)
        sort INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE takeoff_photos (
        id INTEGER PRIMARY KEY,
        takeoff_id INTEGER NOT NULL REFERENCES takeoffs(id) ON DELETE CASCADE,
        name TEXT,                    -- the file's name
        mime TEXT NOT NULL,           -- image/jpeg or image/png
        size INTEGER NOT NULL DEFAULT 0,
        width INTEGER, height INTEGER,
        data BLOB NOT NULL,           -- the photo (big ones shrunk to 2400 px on the long side); never drawn on
        markup TEXT,                  -- JSON: the arrows, circles, boxes, lines and labels drawn on it (photos.py)
        flat BLOB,                    -- JPEG of the photo with its markup, for the quote PDF (NULL: no markup)
        caption TEXT,
        on_pdf INTEGER NOT NULL DEFAULT 1,       -- put it on the quote PDF
        sort INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE takeoff_plan_pages (
        plan_id INTEGER NOT NULL REFERENCES takeoff_plans(id) ON DELETE CASCADE,
        page INTEGER NOT NULL,
        scale REAL,                   -- metres per drawing unit (PDF points at 100%, or image pixels)
        scale_note TEXT,              -- how it was set: "1:100" or "line of 3.6 m"
        width REAL, height REAL,      -- the page's size in drawing units
        snapshot BLOB,                -- PNG of the page with the drawn lines (the business's own plan), for the PDF
        PRIMARY KEY (plan_id, page));
CREATE TABLE takeoff_plans (
        id INTEGER PRIMARY KEY,
        takeoff_id INTEGER NOT NULL REFERENCES takeoffs(id) ON DELETE CASCADE,
        name TEXT, mime TEXT NOT NULL, data BLOB NOT NULL, pages INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE takeoff_scans (
        id INTEGER PRIMARY KEY,
        takeoff_id INTEGER NOT NULL REFERENCES takeoffs(id) ON DELETE CASCADE,
        name TEXT,                    -- the file's name
        format TEXT,                  -- what it was read as: RoomPlan USDZ, GLB mesh, DXF floor plan ...
        quality TEXT,                 -- rooms (full rooms), plan, list, mesh (estimated from a 3D mesh)
        size INTEGER NOT NULL DEFAULT 0,
        data BLOB NOT NULL,           -- the file itself, kept with the estimate (up to 100 MB)
        preview BLOB,                 -- float32 triangles (Y up, metres) for the 3D view's "show the scan" layer
        result TEXT,                  -- JSON: the rooms read from it (before editing) and notes
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')));
CREATE TABLE takeoffs (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        contact_id INTEGER REFERENCES contacts(id),
        address TEXT,
        document_id INTEGER REFERENCES documents(id),      -- the quote it made (kept up to date when re-measured)
        booking_job_id INTEGER REFERENCES booking_jobs(id),
        units TEXT,                                        -- metric / imperial; NULL = the company's setting
        templates TEXT,                                    -- JSON list of measure_templates ids applied
        summary_on_pdf INTEGER NOT NULL DEFAULT 1,         -- add a measurements page to the quote PDF
        map_view TEXT,                                     -- JSON {lat, lng, zoom}: where the map was left
        notes TEXT,
        method TEXT,                                       -- how it's measured: manual, plan, map (step 2)
        adjust TEXT,                                       -- JSON quick changes on step 5: markup_pct, per-line rate/waste
        sent_at TEXT,                                      -- the quote was emailed or marked as sent
        created_by INTEGER REFERENCES users(id),
        created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
        quoted_at TEXT, options TEXT);
CREATE TABLE tax_codes (
    id INTEGER PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    rate REAL NOT NULL DEFAULT 0,
    kind TEXT NOT NULL CHECK (kind IN ('gst','gst_free','export','input_taxed','capital','not_reportable')),
    collected_account_id INTEGER REFERENCES accounts(id),
    paid_account_id INTEGER REFERENCES accounts(id),
    active INTEGER NOT NULL DEFAULT 1,  -- 0 = no longer offered (what it was used on keeps it)
    replaced_by INTEGER REFERENCES tax_codes(id)   -- the code that took over (a rate change, riyeser/rate_change.py)
);
INSERT INTO "tax_codes" VALUES(1,'GST','Goods & Services Tax',10.0,'gst',13,14,1,NULL);
INSERT INTO "tax_codes" VALUES(2,'CAP','Capital Acquisitions',10.0,'capital',13,14,1,NULL);
INSERT INTO "tax_codes" VALUES(3,'FRE','GST Free',0.0,'gst_free',NULL,NULL,1,NULL);
INSERT INTO "tax_codes" VALUES(4,'EXP','Exports',0.0,'export',NULL,NULL,1,NULL);
INSERT INTO "tax_codes" VALUES(5,'INP','Input Taxed',0.0,'input_taxed',NULL,NULL,1,NULL);
INSERT INTO "tax_codes" VALUES(6,'N-T','Not Reportable',0.0,'not_reportable',NULL,NULL,1,NULL);
CREATE TABLE user_prefs (user_id INTEGER NOT NULL, key TEXT NOT NULL, value TEXT, PRIMARY KEY (user_id, key));
CREATE TABLE users (
    id INTEGER PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT,
    role TEXT NOT NULL CHECK (role IN ('admin','accountant','viewer')),
    perms TEXT,                  -- per-area levels as JSON (riyeser/perms.py); empty = follow the role
    active INTEGER NOT NULL DEFAULT 1,
    email TEXT                   -- their own address, for "Forgot password?" codes
, pos_pin_hash TEXT, pos_card_hash TEXT, pos_card_last4 TEXT, riyeser_person TEXT);
INSERT INTO "users" VALUES(1,'admin','scrypt:32768:8:1$zUnbG973GFSqiGbm$cd0db7eee84d56df01cc8ff0018fcae2189272bdb46f303fd2f23fc1a48bd1ba07c64966ec11457df1e3954f2d946c0f88a2bac2b9e13343f5b7d59371a72045','Administrator','admin',NULL,1,NULL,NULL,NULL,NULL,NULL);
CREATE INDEX idx_lines_account ON journal_lines(account_id);
CREATE INDEX idx_lines_entry ON journal_lines(entry_id);
CREATE INDEX idx_entries_date ON journal_entries(date);
CREATE INDEX bookings_starts ON bookings(starts_at);
CREATE INDEX bookings_job ON bookings(job_id);
CREATE INDEX booking_photos_job ON booking_photos(job_id);
CREATE INDEX booking_checks_visit ON booking_checks(booking_id);
CREATE UNIQUE INDEX documents_side_number ON documents(side, number);
CREATE INDEX contact_notes_contact ON contact_notes(contact_id);
CREATE INDEX pos_terminal_txns_till ON pos_terminal_txns(till_id, status);
CREATE INDEX pos_terminal_txns_sale ON pos_terminal_txns(sale_id);
CREATE INDEX pos_tenders_sale ON pos_tenders(sale_id);
CREATE UNIQUE INDEX pos_sales_checkout ON pos_sales(checkout_ref) WHERE checkout_ref IS NOT NULL;
CREATE INDEX online_inbox_filed ON online_inbox(filed_at);
CREATE INDEX online_inbox_record ON online_inbox(record_type, record_id);
CREATE INDEX online_trail_at ON online_trail(at);
CREATE INDEX takeoff_items_takeoff ON takeoff_items(takeoff_id);
CREATE INDEX takeoff_scans_takeoff ON takeoff_scans(takeoff_id);
CREATE INDEX takeoff_photos_takeoff ON takeoff_photos(takeoff_id);
CREATE INDEX items_parent ON items(parent_id);
CREATE INDEX kds_tickets_open ON kds_tickets(station_id, bumped_at);
CREATE INDEX pos_sale_promos_doc ON pos_sale_promos(document_id);
CREATE INDEX low_stock_alerts_open ON low_stock_alerts(item_id, location_id) WHERE recovered_at IS NULL;
CREATE UNIQUE INDEX stock_transfer_events_token ON stock_transfer_events(token) WHERE token IS NOT NULL;
CREATE TRIGGER stocktake_locked BEFORE UPDATE ON stocktakes
        WHEN OLD.status IN ('approved', 'cancelled')
        BEGIN SELECT RAISE(ABORT, 'An approved stocktake can''t be changed.'); END;
CREATE TRIGGER stocktake_no_delete BEFORE DELETE ON stocktakes
        WHEN OLD.status = 'approved'
        BEGIN SELECT RAISE(ABORT, 'An approved stocktake can''t be deleted.'); END;
CREATE TRIGGER stocktake_lines_locked BEFORE UPDATE ON stocktake_lines
        WHEN (SELECT status FROM stocktakes WHERE id=OLD.stocktake_id) = 'approved'
        BEGIN SELECT RAISE(ABORT, 'An approved stocktake can''t be changed.'); END;
CREATE TRIGGER stocktake_lines_no_delete BEFORE DELETE ON stocktake_lines
        WHEN (SELECT status FROM stocktakes WHERE id=OLD.stocktake_id) = 'approved'
        BEGIN SELECT RAISE(ABORT, 'An approved stocktake can''t be changed.'); END;
CREATE TRIGGER stocktake_lines_no_insert BEFORE INSERT ON stocktake_lines
        WHEN (SELECT status FROM stocktakes WHERE id=NEW.stocktake_id) IN ('approved', 'cancelled')
        BEGIN SELECT RAISE(ABORT, 'An approved stocktake can''t be changed.'); END;
COMMIT;
