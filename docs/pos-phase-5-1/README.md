# Riyeser POS Phase 5.1: where things stand

Written for the owner, 4 December 2026. Branch `feat/pos-phase-5-1` (from POS 2.12.0, main `5a42fc48`).
Nothing here has been released or deployed. All testing used made-up (synthetic) data.

The detailed, line-by-line map is in `register.csv` (one row per requirement: files, what the program does today,
the gap and the result). The maths checks are in `fixtures-before.md` and `fixtures-after.md`.

## What already exists (2.12.0)

* **Selling.** Every till sale is an ordinary tax invoice in the shared Accounting company file, paid at once, so
  stock, GST, cost of sales and the bank/cash accounts move together. Split payments, store credit, refunds,
  exchanges, voids, the Z-report and the cash drawer all exist.
* **Manager approvals.** One discount limit for the whole business (10% unless changed). A cashier going over it
  needs a manager's PIN or card and a reason. Wrong PINs are limited (3 tries in 5 minutes) and PINs are stored
  scrambled (hashed), never shown or logged.
* **Stock locations and transfers.** "Main" plus any other locations (shops, a warehouse, a van) inside the one
  company file, and an "In transit" place for stock on the way. Transfers go Draft, Sent, Part received, Received,
  with a printable docket.
* **Stocktake.** A count per location that posts the differences.
* **Retail / Restaurant.** A switch in POS setup that hides tables and the kitchen in Retail.
* **Promotions.** Percentage or amount off a product, a category or the whole sale, with dates, days, times and codes.

## Answers to the handoff's open questions (checked in the code and by running it)

1. **Do remote branches synchronise?** No. Each PC runs its own copy of the program on 127.0.0.1 and opens its own
   company file. Locations are places *inside* one company file, not separate branches with their own computers.
   The only network service is the kitchen screen on the local network. A second shop on another PC would have its
   own separate books today. So in this release "branch" means "stock location".
2. **Is negative stock warning-only today?** Yes, mostly: the till asks "Sell anyway?" and goes below zero if the
   cashier says yes, unless the product has "Never sell more than is in stock" ticked. *Owner decision (4 Dec 2026):
   block by default* — see "Decisions" below.
3. **How are discounts and approvals checked?** One % per line (no whole-sale discount), compared with the business
   limit using the single biggest line %. Not cumulative. The approval is a one-time ticket for "a discount of at
   least N%" for that cashier, valid 10 minutes, but it is **not tied to the cart**: in a test, an approval given
   for one cart was used on a different, bigger cart.
4. **Money type and rounding?** Amounts are stored as whole cents (integers). Line maths is done in decimals and
   rounded half-up to the cent. Tax uses the company's own tax codes (the country settings).
5. **Is there a business timezone?** The company file has one (Setup > Country and tax), but the till and the
   reports used the computer's clock. Phase 5.1 makes them use the business's timezone.
6. **Do transfers have dispatch/receipt states and an in-transit quantity?** Yes: Sent moves stock into "In transit";
   receiving moves it to the destination, in parts if needed. Missing: the real quantity sent, damaged/missing/extra
   items, reconciling and closing, an approval step, and a separate permission.

## What P0 changes (this branch, all built and tested)

Your three decisions of 4 December 2026 (negative stock, transfers for administrators only, the mode lock) are built
in as described below and recorded in `register.csv` (POS-09, POS-11, POS-14, POS-19).

* **(a) Sums.** Sales use the business's own date (its timezone). Each sale line now keeps its unit cost, tax rate and
  the cashier's own discount, as well as its price and promotion. Reports use exact "from midnight to midnight"
  ranges. A split payment stays one sale.
* **(b) Discount approval.** Limits can be set for everyone, for a role (Cashier, Supervisor...), for one person and
  for one location; each a % and, if you like, a dollar amount. The strictest one that applies wins. A whole-sale
  discount is added at the till, and the program adds discounts up properly (6% then 6% = 11.64%, which needs approval
  at a 10% limit). Approval needs a reason and a manager's PIN (or card), is checked by the program when the sale is
  finished (not only on screen), is good for that one cart only (any change to the cart, the till or the cashier and
  it must be approved again), and is recorded: who asked, who approved, the rule, the price before and after, the
  reason and the time. Promotions keep their own rules. Refunds and voids are unchanged.
* **Negative stock (owner decision).** A sale that would take an item below zero at that location is refused, with a
  clear message ("Only 2 in stock at Main — ask an admin to override"), unless the product (or the business default)
  allows selling below zero, or an administrator approves that one sale with their PIN and a reason (recorded: who
  asked, which administrator, product, quantity, what was in stock, reason, time). Only administrators can change the
  product setting ("Selling below zero": business setting / allow / never) and the business setting (POS setup >
  Stock below zero). Stock adjustments can't go below zero either. **Every company file blocks, new or upgraded**
  (your decision: no current users, so "update all"). There is no "Sell anyway?" any more and nothing to choose
  after upgrading; an administrator can still choose Allow in POS setup, or allow one product.
* **(c) Transfers.** Draft → Approved (only if you switch approval on) → Dispatched → Part received / Received →
  Reconciled → Closed. The sender enters what was really sent; the receiver enters what arrived, plus anything
  damaged, missing or extra, with a reason. Short items stay "in transit" until reconciled (sent back or written off);
  extra items need an explicit approved adjustment. Pressing a button twice never moves stock twice. Every step is
  in the transfer's history. The docket still prints. **Only administrators can work with transfers** (owner decision);
  it is a permission on the Users screen ("Stock transfers": View for everyone else; Add & edit = make, send and
  receive; Full = also approve, reconcile, close and cancel), so you can give it to a manager later without any
  programming.
* **(d) Stocktake.** A count remembers what was expected when counting started. Sales during the count are allowed
  for: expected 120, counted 118, 3 sold meanwhile → stock becomes 115 and the difference is −2. Each difference can
  have a reason. Someone with full Stock access approves it before the stock changes, and the posted count can't be
  edited afterwards.
* **(e) Mode lock (owner decision).** The till runs only in the mode it was set to. Changing Retail ↔ Restaurant is
  for administrators in Setup, needs a reason, shows what will change, needs open tables to be closed first, and is
  recorded. In Retail, the table, kitchen and kitchen-screen pages are refused by the program, not just hidden. Old
  restaurant sales and history stay.
* **(f) Upgrading.** Opening a 2.12.0 company file in 2.13.0 first takes a backup copy, then upgrades everything in one
  go (all or nothing). "Main" is never duplicated. Restoring that backup puts the file back as it was (tested).

Version: Accounting family 2.13.0.

## What P1 adds (this branch, all built and tested)

* **Click a dashboard figure to see what's behind it.** On the Today screen, the takings, the number of sales, the
  GST, the cash, each bar of "Sales by hour", each best seller, Card and Cash, and each cashier's name are now links.
  Each opens a list of the sales (or the items sold) behind that figure, with receipts you can open, and the list's
  total is exactly the figure you clicked. Staff who can see the Today screen can do this for one day; only
  administrators can look at other dates.
* **New reports, with filters and CSV.** Under Reports (administrators only): sales by product, by category, by
  cashier, by location (branch) and by hour, each with quantities, refunds, discounts, net sales, GST and gross
  profit (from what each item cost when it was sold); discounts, with the cashier's own discount kept apart from
  promotions; approvals (who asked, who approved, what and why); stock movements; transfers (asked, sent, received,
  damaged, short); stocktake differences; and sales that an administrator let go below zero. Every report has the
  same filters (dates, location, till, cashier, category) and a **Download CSV** button that uses the same filters
  and gives the same total. Click a row to see the items behind it.
* **A tidier back office.** The Riyeser POS menu is now grouped as Sales, Products, Inventory, Reports, Staff and
  Settings. People only see the groups their access allows.
* **Product fields for administrators only.** Cost (buying price, average cost, stock value), item type, preferred
  supplier and the supplier's code, reorder levels and the accounts a product posts to are seen and changed by
  administrators only. Other staff who look after products don't see them at all, and if they save a product the
  program keeps the administrator's values.
* **Barcodes and labels.** "Make a barcode" on a product, or "Make barcodes" for every product without one, gives it
  a 13-digit in-store barcode (starting 20, the range kept for a shop's own numbers, never one already used). "Barcode
  labels" prints the name, price and barcode on common A4 and US Letter label sheets or on the receipt printer. A
  barcode can only belong to one product. Made on the PC: no internet needed.
* **Low-stock emails.** At the bottom of Inventory › Low stock an administrator can turn on "Email a daily low-stock
  summary" and tick which administrators get it. Once a day it emails the products that have newly run low; a
  product isn't repeated until it has been restocked and runs low again. It uses the program's normal email outbox
  (so a failed email is tried again and is listed under "Sent"). Nothing pops up.

## Decisions you need to make

1. ~~Upgraded company files and negative stock~~: **decided 4 Dec 2026, "update all".** Every file blocks by default.
2. **Back-office invoices below zero.** On the Accounting invoice screen an administrator ticking "Sell anyway" counts
   as the administrator override (recorded). Staff can't. Is that right?
3. **Online orders** (already paid on the website) are still recorded even if they take stock below zero, so a paid
   order is never lost. Is that right?
4. **Transfers approval step.** Off by default (Draft goes straight to Dispatched). Switch it on at the top of the
   Stock transfers page ("Approve transfers before they're sent") if you want approval first.
5. **Who approves stocktakes.** Anyone with Stock: Full (administrators always). Someone with Full access approves
   their own count in the same step. Should a different person have to approve?
6. **Managers' discount limit.** People who can approve (Sales: Full) have no limit unless you set one for their role
   or for them. Should managers have a limit too?
7. **Product admin-only fields** are now built (P1). "Stock & products" staff can still add products and change
   prices; only administrators set costs, suppliers and reorder levels. Is that the split you want?
8. **Low-stock emails** go to administrators only, once a day (no "straight away" option). Is that enough?

Already decided and left as they are (4 Dec 2026): paid online orders are still recorded even if stock goes below
zero; the same person may approve their own stocktake; managers have no discount limit unless you set one; the
transfer approval step is off by default.

## Tests

* `pytest --ignore=tests/browser`: everything passes. 4 Bookings tests already failed on `main` before this work (and
  in main's own build), because Bookings now opens the new bookings screen (`/bk2`); they are marked "expected to
  fail" in a separate commit so the desktop build can run, and should be updated by whoever owns Bookings. New tests:
  `test_pos_p51_*.py` (fixtures, calc, discounts, negative stock, transfers, stocktake, mode, upgrade).
* POS browser tests (`tests/browser/pos_*.e2e.js`): all pass. Two had gone stale on `main` (the "From Bookings" menu
  item, and a timing wait in returns) and were fixed; the Retail/Restaurant switch test now types a reason.

## P1 tests

* New: `test_pos_p51_reports.py` (each Today figure equals the rows behind it; reports agree with Sales reports;
  filters; CSV; the discount split; stock reports; who may see what; the menu), `test_pos_p51_products.py`
  (admin-only fields, location levels, barcodes, labels, encoding checked against ReportLab) and
  `test_pos_p51_low_stock_email.py`.
* Changed for "update all": `test_pos_p51_negative.py`, `test_pos_p51_upgrade.py`, `test_more_fixes.py` (S25, S40),
  `test_pos_complete.py`.

## Limitations (known, small)

* "Branch" is a stock location in one company file. Branches on separate PCs don't share data (needs a design first).
* Supplier credit notes (returning stock to a supplier) and variants copied from a product don't yet apply the
  "below zero" rule or copy the product's "Selling below zero" setting.
* A transfer's "extra" items are added at the item's average cost.
* The approval and stocktake times shown are the computer's clock; sale dates and reports use the business time zone.
* The low-stock email goes out the first time Riyeser is used each day (it is a desktop program, so nothing runs
  while every PC is switched off), and only once email is set up under Setup › Email.
* Gross profit is only shown for sales made in 2.13.0 or later (older sale lines didn't keep their cost).
* The new reports print from the page and download as CSV; only the Sales reports page has a PDF.

## Next steps (not built in this run)

| Step | What | Rough size |
|------|------|------------|
| P1 (done) | Drill-through, reports with filters and CSV, sidebar, admin-only fields, barcodes and labels, low-stock emails | built in this branch |
| P1 (left) | PDF of the new reports (printing works), supplier and promotion filters, stock valuation and dead-stock reports, "straight away" low-stock emails, reserved/available quantities | 3–5 days |
| P2 | Purchasing extras, reservations (available vs on hand), multi-PC branch sync (needs a design decision first) | to be scoped after your approval |
