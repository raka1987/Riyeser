# Riyeser Accounting

*A Riyeser module.*

Double-entry business accounting for Australian small and medium businesses. It runs in your browser and keeps everything in one local company file (SQLite). Riyeser is an original product, written from scratch.

## Install

You need **Python 3.10 or newer**.

| Platform | Command |
|---|---|
| macOS / Linux | `./install.sh` |
| Windows (PowerShell) | `powershell -ExecutionPolicy Bypass -File install.ps1` (also adds a desktop shortcut) |
| Any (pip) | `pip install .` (or `pip install riyeser-accounting-1.0.0-py3-none-any.whl`) |

Then run:

```bash
riyeser                                    # opens http://127.0.0.1:8080
riyeser init --name "Acme Pty Ltd" --demo  # optional: create a company file with sample data
riyeser serve --host 0.0.0.0 --port 8080   # multi-user on your office network
riyeser backup                             # safe hot backup of the company file
```

By default the company file is `~/.riyeser/company.db`. You can change this with `--data-dir`, `--db` or the `RIYESER_HOME` environment variable. The first time you run it with no company file, a setup screen opens in the browser. On a new company file you sign in as **admin** with the password you chose (`admin` if you created it with `riyeser init`).

To build a distributable wheel for your own install packages, run `pip wheel . -w dist --no-deps`.

## Desktop apps

Riyeser also runs as a normal desktop app in its own window, with no Python needed. It keeps the company file in `~/.riyeser`.

* **Windows installers:** `RiyeserInvoices-Setup-<version>.exe` and `RiyeserPOS-Setup-<version>.exe` install it for your Windows user (no admin needed), with a
  desktop icon, a Start menu entry under *Riyeser* and an *Installed apps* listing. It opens in its own window and
  everything stays on your PC. Uninstalling keeps your company file (`%USERPROFILE%\.riyeser`).
* **Download:** GitHub Actions ("Build desktop app", `.github/workflows/desktop.yml`) builds `Riyeser Invoices.exe` and
  `Riyeser POS.exe` with their installers. Get them from the workflow run's **Artifacts**.
* **Build it yourself:** run `pip install ".[desktop]" pyinstaller`, then `python packaging/build_desktop.py --edition invoices` (or `pos`). The app lands in `dist/`.
* **Run from source:** run `pip install ".[desktop]"`, then `riyeser-desktop`.

The builds are unsigned. Windows SmartScreen will warn ("More info → Run anyway").

## Forgot your password?

* **Ask an administrator:** they can set a new password under **Setup → Users & Roles**.
* **Desktop app:** click **Forgot password?** on the sign-in screen (only in the desktop app, on the computer that holds the company file). It needs proof, the same two ways as Riyeser Payroll:
  * **Email me a code** (when email is set up and the person's email address is saved under Users & Roles): a 6-digit code, good once for 15 minutes, at most 3 an hour, 5 wrong tries cancel it.
  * **I'm the business owner:** the owner signs in with their Riyeser account (and two-step code, if they have one). The PC must be linked to their business (signed in to Riyeser in the program), and they must be its owner. Then they choose the user and set the new password.
* There is no reset without proof, and no command-line reset. Every reset is in the audit log, and the person's other sessions are signed out.

## Two apps: Riyeser Invoices and Riyeser POS

This code base ships as **two separate Windows apps**. Each has its own installer, name, icon and colours:

| | **Riyeser Invoices** | **Riyeser POS** |
|---|---|---|
| Price | Free for 30 days, then a Riyeser licence | Free for 30 days, then a Riyeser licence |
| Has | Invoices, quotes, customers, payments and the Today screen | The till: retail or restaurant, receipts, tables and kitchen dockets, manager approvals, refunds, close till, plus a back office with products, stock, customers and reports |
| Installer | `RiyeserInvoices-Setup.exe` | `RiyeserPOS-Setup.exe` |

* **Same books.** Both open the same company files in `~/.riyeser`, which no installer or uninstaller touches.
* **Riyeser account.** Each app signs in to riyeser.com by itself (`riyeser/account.py`, `riyeser/riyeser_session.py`):
  signing in links the PC to the business, starts the app's free trial once and keeps its plan up to date.
* **Trial and licence:** the rule lives in one place, `riyeser/plan.py` (the licence file is `riyeser/licence.py`). When
  the trial ends without a licence nothing is deleted or hidden; only the paid actions stop. Prices are on riyeser.com.
* In the POS back office, only **Open POS** opens the till.

Build one: `python packaging/build_desktop.py --edition invoices` (or `pos`). Run from source with no edition baked in,
the program shows the full Accounting screens (Basics or Plus, chosen under **Setup → Company**); the test suite runs
this way. Set `RIYESER_APP_EDITION=invoices|pos` to try either app. The edition logic is in `riyeser/edition.py`.

## Features

**Accounts**
* Chart of accounts numbered by type (1- Assets … 9- Other Expenses), with opening balances.
* General journal checks that each entry balances.
* Search Transactions, plus a register and drill-down for every account.
* Reversing entries. Posted entries are never deleted, so the audit trail stays intact.
* Period lock date.
* Linked (control) accounts.

**Banking**
* Money Out / Money In with split allocations. GST can be inclusive or exclusive.
* Transfer Money.
* Bank reconciliation with a live out-of-balance display and undo.
* Bank statement CSV import. Each line can be allocated in one click or split.

**Sales**
* Quote → Order → Invoice conversion.
* Tax-inclusive and tax-exclusive pricing, line discounts and job tagging.
* Printable / PDF invoices.
* Receive Payments, applied across several invoices.
* Customer statements, credit limits and terms.

**Purchases**
* Quotes, purchase orders and bills, plus Pay Bills.
* Supplier contacts.

**Inventory**
* Stock items with moving average cost.
* Automatic COGS on invoices.
* Stock adjustments and stocktake.
* Reorder alerts and a valuation report.

**Payroll**
* Hourly and salaried employees on weekly, fortnightly or monthly pay.
* PAYG withholding (approximate), 12% superannuation guarantee and annual leave accrual.
* Pay runs post to the ledger automatically.
* Payslips with year-to-date figures, and reversal of a pay run.

**GST / BAS**
* Tax codes: GST, CAP, FRE, EXP, INP and N-T.
* BAS summary covering G1, G2, G3, G10, G11, 1A, 1B, W1 and W2.
* GST detail by tax code.

**Reports.** All reports can be filtered, printed, drilled into and exported to CSV:
* Profit & Loss, compared with the same period last year and filterable by job
* Balance Sheet
* Trial Balance
* General Ledger detail
* Budget vs Actual
* Cash movement
* Aged Receivables and Aged Payables
* Sales by customer and sales by item (with gross profit)
* Purchases by supplier
* Inventory valuation and items to reorder
* Payroll summary
* Job P&L

**Business setup and control**
* Company details and preferences.
* Jobs (job costing).
* Monthly budgets.
* Users with three roles: Admin, Accountant and read-only Viewer.
* Full audit trail.
* Dashboard showing KPIs, cash, overdue invoices, bills due and low stock.

## How it works

Every business transaction (invoice, bill, payment, pay run, stock adjustment…) becomes a balanced journal entry through `riyeser/ledger.py`. All reports read only from the general ledger, so the trial balance and balance sheet always reconcile. Money is stored as integer cents.

```
riyeser/
  ledger.py        posting engine and business transactions
  payroll_calc.py  PAYG / super / leave calculations
  schema.sql       database schema
  views/           web screens (accounts, banking, sales/purchases, inventory, payroll, reports)
  templates/       HTML
  cli.py           the `riyeser` command
tests/             pytest suite (run: pytest)
```

## Limitations (v1)

* PAYG withholding uses the 2024-25 resident tax rates plus a 2% Medicare levy on annualised earnings. It is **not** the ATO's official Schedule 1 formula. STP lodgement, leave types other than annual leave, and salary sacrifice are not implemented.
* There is no multi-currency support, no direct bank feeds (statements are imported from CSV), no email sending, no recurring transactions, no cash-basis GST and no year-end rollover. Retained earnings are calculated automatically instead.
* Each company file holds one company. For multi-company use, run one `--db` per company.
* Have an accountant review your setup before relying on it for statutory reporting.
