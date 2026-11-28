# Per-desk admin tasks and settings: where each one is today, and where it moves

Phase 0 of the Control centre. Read from the code, not from memory:

| Program | Read from |
|---|---|
| Riyeser Central, Riyeser Link, Riyeser Link Office, Riyeser Documents, Riyeser PDF, web portal | `integrate/desk` at 88428752 (`desktop/src`, `website/team`) |
| Accounting Basics, Accounting Plus, Invoices, Bookings, POS, Estimate | `integrate/main` at 59d4496f (`riyeser/views/*.py`, `riyeser/perms.py`) |
| Payroll | `integrate/payroll` at 9b55c00e (`server.js`, `perms.js`) |

"Phase" is the phase of `plan-v2.md` that moves it. **1** means it is in the Control centre now. "Stays" means it is
about one PC or one person and should stay there. Nothing in this table has been changed in any program except the
rows marked phase 1.

## Riyeser Central (each PC)

| Task or setting | Where today (code) | Moves to | Phase |
|---|---|---|---|
| See what needs attention on this PC | Admin → Overview (`central.js`) | Control centre → Overview (Needs you) and Monitoring | 1 |
| The business's plan; licence on this PC; Check now | Admin → PCs & licences (`central:licence`, `central:licenceRefresh`) | Applications → Your plan | 1 |
| List of PCs linked to the business | Admin → PCs & licences (read only) | Devices → PCs, with each PC's programs and versions, and Remove | 1 |
| Remove (unlink) a PC | Website only (Company → Linked PCs) | Devices → PCs → Remove | 1 |
| People and their roles (read only), Company ID | Admin → People & access | People; Settings → Organisation | 1 |
| Change a person's job role, admin, branches; remove a person | Website only (People & access) | People → Manage | 1 |
| Approve or decline a join request | Website only (Join requests) | People → Join requests | 1 |
| When updates install (outside work hours / when I approve / as soon as possible) | Admin → Updates (`central:setUpdateWhen`, saved on the PC) | Devices → Updates (this PC). One organisation rule with marked exceptions | 1 here; rule in 2 |
| Work hours for updates | Admin → Updates (`central:setWorkHours`) | Devices → Updates (this PC); organisation rule | 1; 2 |
| Updates channel (stable / early access) | Admin → Updates (`central:setChannel`) | Devices → Updates (this PC); organisation rule | 1; 2 |
| Check now, Update all, Update one program, Set a time | Admin → Updates; avatar menu → Updates | Devices → Updates; avatar menu → Updates (unchanged) | 1 |
| Back up everything, restore everything, open the folder, latest backups | Admin → Backups (`backup:*`) | Devices → Backups (this PC). Status of every PC | 1; 2 |
| Which PC brings in website orders; Sync now; Connect your website; Activity | Admin → Online connections (`onlineSync:*`) | Settings → Online connections | 1 |
| Branches, relay, office PCs (read only) | Admin → Branches & relay | Settings → Branches & relay; Communications | 1 |
| Report an issue (scrubbed preview), Get help, help requests | Admin → Get help & diagnostics | Monitoring (requests listed inside Central now) | 1 |
| Demo mode on / off | Admin → Demo mode | Settings → This PC | 1 (stays on the PC) |
| Fresh start; bring back a fresh start | Admin → Fresh start (`fresh:*`) | Settings → This PC | 1 (stays on the PC) |
| Show Getting started again; locate a program; lock now | Admin → Advanced | Settings → This PC | 1 (stays on the PC) |
| Install, repair, uninstall a program | Home screen tile menu; Add a program | Stays on the PC. Install by rule or in bulk from Applications / Devices | 2 |
| Pay for programs, add people, cancel | Website only (Billing) | Billing (owner only; only PayPal's approval opens the browser) | 1 |
| Business name, address, tax number, country | First run on each PC (`company.json`); website Company | Settings → Organisation (shown; edited in Your account / website). Every program reads it | 1 shown; 5 |
| Theme, start with Windows, notifications, anonymous usage counts, language | Settings (per person) | Stays personal to each PC | Stays |
| Link this PC, sign in / out, set up again | Your account; first run | Stays on the PC | Stays |

## Riyeser Link (chat and calls) and the web portal

| Task or setting | Where today | Moves to | Phase |
|---|---|---|---|
| People & access, Join requests, Company, Branches & extensions | Management tiles (`team.js`) | Control centre (the same tiles on Overview, plus People, Settings) | 1 |
| Ring groups: who answers each number, how it rings, fallback | Management → Ring groups | Communications → Ring groups (read); changed there | 1 read; 4 |
| Desk phones, sites and the relay, Let Riyeser help | Management → Desk phones | Communications (read); changed there | 1 read; 4 |
| Connections: API keys, booking widget, webhooks | Management → Connections | Settings → Online connections (opens Connections) | 1 |
| Two-step sign-in, password | Management → Security; Settings | Security (opens the same tool) | 1 |
| History | Management → History | Security → Audit log | 1 |
| Billing & plan, file storage | Management → Billing & plan; Riyeser home | Billing | 1 |
| Your status, theme, notifications, quiet chats | Settings (per person) | Stays personal | Stays |
| Create, rename, archive a channel; who is in a private channel | Chat (channel menu) | Stays in Riyeser Link (it is everyday work, not administration) | Stays |

## Riyeser Link Office (the office PC)

See `link-office-checklist.md` for every action and its test. In short: extensions and passwords, desk phones
(assign, replace, move, label, restart, find, several at once, by hand, templates, shared phones), Do not disturb,
relay (set up, checks, fixes, stop, move), Windows firewall and adapter and fixed address, start with Windows,
allow phones outside the office, logs, self-test, backup and restore, export and import. All of it moves to
**Communications** (and the PC itself to **Devices → Phone server**) in **phase 4**; phase 1 shows it read-only.

## Accounting Basics, Accounting Plus, Invoices (`riyeser/`)

| Task or setting | Where today (code) | Moves to | Phase |
|---|---|---|---|
| Company information: name, tax number, address, phone, email | Setup → Company (`core.py /setup/company`) | Settings → Organisation profile (one copy for every program) | 5 |
| Currency, financial year start month, registered for tax | Setup → Company | Settings → Program defaults (Accounting) | 5 |
| Invoice and bill prefixes, next numbers, default credit terms, attach a PDF automatically | Setup → Company | Settings → Program defaults (Accounting) | 5 |
| Lock date (period lock) | Setup → Company (`lock_date`) | Settings → Program defaults (Accounting); a sensitive change | 5 |
| Country profile, tax name, tax codes and their accounts and rates | Setup → Country, Setup → Tax codes | Settings → Program defaults (Accounting) | 5 |
| Jobs, budgets | Setup → Jobs, Setup → Budgets | Stay in Accounting (bookkeeping, not administration) | Stays |
| Users: user name, full name, password, active, role preset, per-area levels (Hidden / View / Add & edit / Full) | Setup → Users (`auth.py /users`, `perms.py`) | People → the person's program tab. The program's own user list is retired | 3 |
| Role presets: Owner / manager, Bookkeeper, Sales staff, Payroll officer, Read-only, Admin | `perms.py PRESETS` | Role templates in People | 3 |
| Admin password; forgotten password (by email, or the owner's code) | `auth.py /forgot*` | One Riyeser sign-in | 3 |
| Logo | Branding (`branding.py`) | Settings → Logo and colours | 5 |
| Email settings and test | Email (`email.py`) | Settings → Program defaults | 5 |
| Backups: back up now, download, open, restore | Backups (`backups.py`) | Devices → Backups (restore still at the PC) | 2 |
| Companies: add, switch, import, archive, start again | Companies (`companies.py`) | Stays in Accounting (extra company files are bookkeeping) | Stays |
| Audit trail | Setup → Audit (`/setup/audit`) | Stays in Accounting; linked from Security → Audit log | 3 |
| Online: order and booking settings, publishing items, payment account, time zone; Connect; Activity | Online (`online.py /settings`, `/connect`, `/activity`) | Settings → Online connections | 5 |

## POS (`riyeser/views/pos*.py`)

| Task or setting | Where today (code) | Moves to | Phase |
|---|---|---|---|
| Till mode (shop, café, restaurant…) and the features switched on | POS → Setup (`pos.py /setup`, `pos_mode`, `pos_features`) | Settings → Program defaults by branch (POS) | 5 |
| Tills: add, rename, remove, location, stock location | POS → Setup (`pos_tills`) | Devices → Tills and printers | 5 |
| Cashier PINs on or off; auto-lock minutes | POS → Setup (`pins`, `lock_minutes`) | Settings → Program defaults (POS) | 5 |
| Each cashier's till PIN | Users (`auth.py till_pin`, `pos_pins.py`) | People → the person's POS tab. Never shown to support | 3 |
| POS roles: Cashier, Supervisor, Stock & products, Kitchen, Manager, Read-only | `perms.py APP_PRESETS['pos']` | Role templates in People | 3 |
| Approvals: who may approve refunds, voids, No sale, discounts; discount and closing limits | POS → Approvals (`pos.py /approvals`) | People → POS privileges and limits (checked on the server) | 3 |
| Receipt printer, paper width, footer, cash drawer and how it opens, barcode scanner, customer display, kitchen printer; test print | POS → Hardware (`pos_hardware.py`, `pos_drawer.py`) | Devices → Tills and printers; receipt footer under Program defaults by branch | 5 |
| Card terminal set-up and practice mode | POS → Card payments (`pos_card.py`) | Devices → Tills and printers | 5 |
| Kitchen screen pairing | Kitchen (`kds.py /pair`) | Devices → Tills and printers | 5 |
| Tables and floor plan, promotions | POS (`pos_floor.py`, `pos_promotions.py`) | Stay in POS (day-to-day running of the shop) | Stays |
| Stock locations and transfers | Stock (`stock_locations.py`) | Stay in POS | Stays |

## Bookings and Estimate

| Task or setting | Where today (code) | Moves to | Phase |
|---|---|---|---|
| Bookings mode, opening and closing time, labour rate | Bookings → Setup (`bookings.py /setup`) | Settings → Program defaults (Bookings) | 5 |
| Services and resources (name, minutes, price, capacity) | Bookings → Setup | Stay in Bookings | Stays |
| Bookings users and roles (Owner, Bookkeeper, Bookings & sales staff, Read-only) | Users (`perms.py`) | People | 3 |
| Estimate: currency, date format, tax name, units, map provider | Estimate → Settings (`estimate.py /settings`) | Settings → Program defaults (Estimate) | 5 |
| Estimate templates and price lists | Estimate → Templates | Stay in Estimate | Stays |
| Estimate users and roles (Owner, Sales, Read-only) | Users (`perms.py`) | People | 3 |

## Payroll (`integrate/payroll`)

| Task or setting | Where today (code) | Moves to | Phase |
|---|---|---|---|
| Business details and first set-up | `POST /api/public/setup`, `PUT /api/staff/settings` | Settings → Organisation profile | 5 |
| Financial year start, pay periods a year, pay cycle start, open period | `PUT /api/staff/settings`, `PUT /api/staff/payroll/rules` | Settings → Program defaults (Payroll) | 5 |
| Normal start and finish, normal week hours, breaks, after-hours rules, new pay run hours | `PUT /api/staff/payroll/rules` | Settings → Program defaults (Payroll) | 5 |
| Tax brackets and deductions | `PUT /api/staff/payroll/rules` | Settings → Program defaults (Payroll); a sensitive change | 5 |
| Logo | `PUT /api/staff/brand/logo` | Settings → Logo and colours | 5 |
| Access: Owner, Payroll officer, Supervisor, Employee self-service, Read-only; per-area levels | `perms.js` | People → the person's Payroll tab (sensitive: second approver) | 3 |
| Time clock PINs and the manager PIN | `clock_pin`, `manager_pin` in `server.js` | People → the person's Payroll tab. Never shown to support | 3 |
| Sign-in history; audit trail | `GET /api/staff/admin/logins`, `GET /api/staff/audit` | Security → Audit log (linked) | 3 |
| Backups | `GET/POST /api/staff/backups` | Devices → Backups | 2 |
| Unlock a timesheet; leave balances; bank payment files; wage and roster imports | `server.js` | Stay in Payroll (payroll work, not administration) | Stays |

## Riyeser Documents and Riyeser PDF

| Task or setting | Where today (code) | Moves to | Phase |
|---|---|---|---|
| Who can see and change which folders (none, view, add, edit, full), by person, group or everyone | Documents → Settings → People & access (`documents/access.js`) | People → the person's Documents tab; groups from People | 3 |
| Where the library is; scan-to-folder folders | Documents → Settings (`documents/library.js`, `scanfolders.js`) | Settings → Program defaults (Documents) | 5 |
| Back up, restore | Documents (`backup:*`) | Devices → Backups | 2 |
| My details for filling forms; date format on stamps | PDF (`pdf/profile.js`) | Stays personal (it falls back to the organisation profile already) | Stays |
| Saved signatures and initials | PDF (`pdf/signatures.js`, sealed to the Windows user) | Stays personal, on that PC only | Stays |

## What this pass could not confirm

- Accounting, POS, Bookings, Estimate and Payroll were read from their route and form-field names with `git grep` /
  `git show`, not by running the programs. Field lists are complete for the routes named; a setting hidden behind a
  feature switch could have been missed.
- As Built (`services`) has its own team and access levels on its own online project; it was not read in this pass.
