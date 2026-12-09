# Riyeser: shared rules for every chat and every contributor

Read this first. The owner runs several Claude chats on Riyeser at once; this file keeps them on the same page.
If a decision here changes, update this file **in the same pull request**.

## Before you start
- Start from the newest `module/desk-assistant` (the branch the website is published from; `main` is older): fetch it
  fresh, and branch from it. Other chats merge into it during the day.
- Never change the live site, the live Supabase project or billing without the owner's OK, and try database changes on
  a copy (or with PayPal in practice mode) first. Work goes in as a pull request for the owner to merge.
- Check open pull requests before starting on prices, billing or the pricing page, so two chats don't change the same
  thing.

## The new website: one product at a time (owner, 9 Dec 2026)
- The old site was removed ("remove all programs from the site so we can rebuild it"); the new one starts with **Riyeser
  Invoices** (US$10 a month, 3 users) and grows "as we go". **POS** is on it too (owner, 8 Dec 2026): **US$15 a month
  per terminal, unlimited cashiers** (`per: 'terminal'`, `who` in products.mjs). More products will follow.
- **The free trial is 30 days everywhere, no card, "no questions asked"** (owner, 8–9 Dec 2026; it was 90): the website
  (`TRIAL` in build.mjs), sign-up and billing (`trial_days()` in team-chat.sql: every trial length comes from it), Riyeser
  Central (`TRIAL_DAYS` in desktop/src/core/licence.js and signed-licence.js) and the Windows programs (`TRIAL_DAYS` in
  riyeser/licence.py and signed_licence.py on `main`). **Trials already running were cut too** ("cut to 30 now"):
  `trial_30_days_once()` ended every running plan trial 60 days earlier, once; a PC's own trial counts 30 days from its start.
- **Sold worldwide** (owner, 9 Dec 2026): the website speaks to businesses anywhere (GST, VAT or sales tax, any currency),
  not only Australia; Australian details (BAS, ABN) are examples, not the pitch. Prices are in US dollars everywhere.
- **Layout (owner, 9 Dec 2026: "make better for both products")**: every available product gets the same treatment, in
  its own colour (`accent` in products.mjs: Invoices blue, POS green). Home: split hero with both apps, a spotlight per
  product (`kicker`, `highlights`), "Why Riyeser", side-by-side pricing, questions. Product pages: hero, section menu
  (Tour, Features, Pricing, Questions) and "Also from Riyeser" for the other products. No bundles: each has its own price.
- **One list drives the site**: `website/content/products.mjs` (id, name, status `available`/`soon`, price, users, app,
  download, screenshots, features). The menu, the home page's product grid, `products/<id>.html`, `pricing.html` and the
  sitemap are built from it by `website/build.mjs`. Add a product there; launch it by setting `status: 'available'`.
- Styles: `website/assets/site-new.css`. Screenshots: `website/assets/inv/` (Invoices 2.1.2 with a sample Adelaide
  business, taken from the local program).
  POS screenshots: `website/assets/pos/` (the POS back office redesign, 1600×1000, from the local program).
- Also built: Terms, and the behind-the-scenes pages customers rely on: `/book/` (+ 404.html), `/widget/book.js`,
  `/status/`, `/sign/`, `versions.json` and an empty `assets/catalogue.json`. `/link/`, `/team/`, `/hq/` and
  `/invoices/` (Invoices online) come from build-combined.mjs.
- Every old page is listed in `website/old-addresses.json`: a product's old pages forward to its new page, the rest to
  the home page. `help.mjs`, `content/features.mjs` etc. are material for the rebuild; rules below that talk about
  website pages describe the old site.

## No apps and no Link Chat for customers while Riyeser is rebuilt (owner, 9 Dec 2026)
- "Remove apps, we're going to start fresh, all new." Customers' accounts, businesses, people, trials and records stay
  in the database untouched (no database change); only what's shown and installed changed. The code stays behind switches:
  - **riyeser.com/link** (`website/team/team.js`): `APPS_ON` off = no plans, Riyeser Central download, applications,
    Apps or Billing on the home, and sign-up says "Create your Riyeser account" (no trial). `CHAT_ON` off = Riyeser
    Link Chat is closed: signing in (and ?chat, or any chat view) opens the account home (welcome, "New Riyeser apps are
    on the way", Account, Help). Settings, Sign-in and security and Management still open.
  - **Control centre** (`control-centre.js`, the same file in website/team and desktop/src/renderer): `APPS_ON` off hides
    Applications, Billing and Shops, and the Overview's Applications tile and panel.
  - **Riyeser HQ**: `APPS_ON` off hides Products & Pricing, Downloads and the Products workspace (an old link says
    "Turned off while Riyeser is rebuilt"). Customers, licences, payments and every other page stay.
  - **Riyeser Central** (`desktop/src/central/switches.js` `APPS_ON`): offers no programs (programs already on a PC are
    still shown, to open, update or remove); the first run installs nothing and goes straight to the business's details.
    Installed copies of Central only change with a new Central release.
- Tests: `website/team/test/apps-off-test.js` and `desktop/test/apps-off.test.js` check what customers see now. Tests of
  the old screens switch them back on: `globalThis.__RIYESER_APPS_ON` (desktop control-centre tests) or
  `team/test/apps-on.js` (Playwright, like calls-on.js). Older website UI tests that open chat need `appsOn(browser)`.
- Bring them back: set `APPS_ON` / `CHAT_ON` to true in each place.

## No Riyeser Central: each program runs on its own (owner, 9 Dec 2026)
- "We are not connecting Riyeser Central anymore. All apps run independently for now." Nothing a customer reads in a
  program, email or riyeser.com/link sends them to Central. Each program is downloaded from its product page and keeps
  itself up to date from Help → Updates (its own installer from raka1987/riyeser-downloads, "latest").
- **Activation is per product** ("make sure they can still register online to activate licence per product"): a business
  registers on riyeser.com (or from a program's sign-in); signing in inside a program with the Riyeser account calls
  `activate_product(ws, module)` (team-chat.sql), which starts THAT product's 30-day trial for the business, **once ever**
  (`product_trials`; any member may start it, nothing is charged). A product already on trial, paid or cancelled is left
  as it is. The program then refreshes its signed licence itself (`riyeser/account.py` on `main`, with a stored Riyeser
  session) instead of waiting for Central.
- riyeser.com/link's home lists **Your products** (`my_products`): Invoices and POS always (`riyeser_products_listed()`),
  others once the business has them, each with its trial or paid state. Paying per product comes when payments open.
- Riyeser Invoices has a module (`invoices`) online now, to record its trial; the Invoices program itself isn't locked by it yet.
- Tests: `website/team/test/product-activation-test.sql`, the Your products check in `apps-off-test.js`.
- The sections below about Riyeser Central (Updates inside each program, Central installing programs) describe how it
  worked before; don't build on them.

## The customer portal: riyeser.com/link after signing in (owner, 9 Dec 2026)
- "Customer portal … clean, customers like the interface" (owner approved the mock-up). The signed-in home is a portal
  (`drawPortal` in website/team/team.js, styles `.ptl` in team.css): a side menu and seven tabs, the address's `#part`:
  **My Apps** (the home page: each product from `my_products` with Open, the Windows download and its trial or paid
  state; "Needs you"), **Team** (admins: add a member by email with the apps they may use, `person_invite_email`; switch
  Invoices/POS per person, `set_person_access` on `members.programs`; remove; join requests; invitations waiting),
  **Billing** (owner: `my_billing` payments and bank invoices, search and filter, receipt, invoice, CSV, Query = a
  billing help request), **Refunds** (owner: ONE tab, not a button on each payment (owner, 9 Dec 2026): choose the paid
  payment in dispute, why, and what happened → `request_refund`; their refund requests and where each stands), **Access codes** (admins: Business ID,
  one-person join codes, `person_invite_create`), **Support** (help requests, `open_ticket`), **Account** (business
  details, security, password, my details).
- Apps and their colours/downloads: `PT_APPS` (keep in step with website/content/products.mjs); people get apps from
  `PT_PROGS`. Admin actions go through `mg()` (no code while two-step is off for customers).
- `PORTAL_ON` false brings back the older home; tests of that older home set `window.__RIYESER_OLD_HOME` (apps-on.js does).
  `?demo&billing` gives the demo sample payments. Tests: `website/team/test/portal-test.js`, `apps-off-test.js`.

## Prices (pricing v4, 1 Dec 2026): two plans
| Plan | Founding price* | After | Programs |
|---|---|---|---|
| **Pro Tools** | US$15 a month | US$29 | Invoices, Accounting Basics, PDF Plus, Documents, Estimate, As Built, and the 10 Pro Tools Windows programs (below) |
| **Business Suite** | US$25 a month | US$49 | Accounting Plus, Bookings, Riyeser Link Chat, Payroll, POS |

\* The first 500 businesses that pay, for their first 12 months.
- Any program of a plan brings the whole plan. Each plan includes **5 users**; **US$5 a month** each extra user, per plan.
- POS: **2 registers** included, **US$15** each extra; unlimited cashiers; multi-branch coming soon.
- **One free trial per plan** (owner, 3 Dec 2026): every program in a plan shares the plan's 30 days, from when the business
  starts that plan's trial (or joined, for businesses made from Riyeser Central), so a business can try them all at once.
  Riyeser Estimate is no exception any more: only businesses that existed before the change keep its old "days from first
  use" (`estimate_first_use_business` in team-chat.sql). Don't add a trial that starts on its own for one program.
- Extra companies in Accounting: US$10 a month each. Yearly = 10 months for 12. Every paid program: free for 30 days,
  no card. Free forever: Riyeser Central and the Free Tools. **No bundles.**
- The US$1 **payment test** (`payment_test`) is for Riyeser's HQ Owner only, to try real payments; it switches nothing on.
- **No legacy PayPal subscribers** (owner, 1 Dec 2026): every PayPal subscription so far was a test, so there is nothing to
  migrate. HQ → Invoices & payments → *PayPal subscriptions* lists any that could still charge; practice ones are cleared
  there (Owner), live test ones are cancelled by the business owner under Billing (which cancels at PayPal too).
- When nothing is charged yet, nothing is deleted when a trial or subscription ends: records stay viewable, new work
  needs a licence.

### Users (seats), owner's rules 2 Dec 2026 (Phase 5), updated 9 Dec 2026
- **Users per product now** (owner, 9 Dec 2026: "please update users", as the website sells them): **Riyeser Invoices
  includes 3 users** per business (`riyeser_invoices_users()`; counted as the 'invoices' "plan" in `check_seats` once
  Invoices is on trial or paid; more only from `company_plans.users->invoices`, set after a payment) and **POS has
  unlimited cashiers**: people who only use POS take no user (`program_plan('pos')` is null). The owner still counts, one
  Bookkeeper is still free, waiting invitations still hold a user, nobody already in is removed. The full message says to
  remove someone or cancel an invitation under Team, or contact Riyeser. The old plan rules below stay for the old programs.
- 5 users included **per plan**; the **owner counts**; **one accountant** (job role Bookkeeper, not the owner) is free;
  someone using programs from both plans takes one user in each. A plan that's off (no program on trial or paid) isn't counted.
- Enforced in the database (`check_seats`, trigger `members_seat_check`) for every way in, with the business row locked.
  Waiting invitations and join codes hold a user for 7 days. Extra users only count once a payment is confirmed
  (`company_plans`). Nobody already in a business is removed or blocked by the count.
- Email invitations (`person_invite_email`, `accept_invite`): only the invited, confirmed email; the link works once;
  its secret is stored only as a SHA-256 and wiped from sent emails. Tests: `seats-invites-test.sql`, `seats-race-test.sh`.
- **Joining with a code always needs approval** (owner, 5 Dec 2026): a branch code, the Company ID, the invite code and a
  one-person join code (JOIN-…) all make a join request that an owner or admin approves, whatever `require_approval`
  says; `join_team` adds nobody. A join code's request is approved with what the code says, and declining it cancels
  the code. Limits: 10 wrong codes an hour, 20 requests an hour and 10 businesses a day per account; 20 requests an hour
  per code; 50 waiting per business. Only email invitations let someone straight in. Tests: `join-approval-test.sql`
  (test setups add people with `test_join`, which exists only in `test/supabase-stub.sql`).

### Sign-up and trials (customer experience brief, owner's choices 2 Dec 2026)
- **Start your free trial** (`/link/?signup`) is generic: full name, email, password, country and the terms. **No plan at
  sign-up**: once signed in, the owner chooses what to try. Business details, people and two-factor authentication come later.
- The account's business is made by `provision_signup()` once the email is confirmed: exactly once (refresh, two tabs or a
  retry find the same one), with a provisional name the owner renames, and both plans `available` (not on, nothing
  counted). Each plan's 30-day trial starts when the owner presses **Start free trial** (`start_plan_trial`, once per plan).
- Businesses from before were cut to 30 days too (9 Dec 2026, see above). Welcome email at set-up; reminders 14 and 3 days before a trial
  ends (`trial_reminder_sweep`, daily HQ job). Tests: `signup-provision-test.sql`, `signup-test.js`, `setup-test.js`.

### Where prices live (change them all together, then run the tests)
`website/prices.mjs` (the source for the website) · `riyeser_price()`, `riyeser_plan_of()`, `riyeser_plan_mods()`,
`riyeser_plan()` in `website/team/team-chat.sql` · `website/team/team.js` · `website/hq/hq.js` ·
`desktop/src/core/prices.js`. `website/team/test/pay-test.js` checks they agree.

## Two-step sign-in is OFF for customers (owner, 7 Dec 2026)
- "Kill all two-step sign-in for now on all products; we can revisit this after." One switch: `hq_settings`
  `'two_step.customers'` = `'off'` (the default). No customer is asked for, or needs, a two-step code anywhere: Link Chat,
  Management and the Control centre (web and Central), billing cancel, refund requests, owner level, the sign-in rules,
  and the Windows programs' Riyeser sign-in. Authenticators, backup codes and trusted devices are kept, not deleted.
- Riyeser HQ is unchanged: staff still need a real app code (`mfa_strict_hq()`, used by `hq_role`, `hq_need`,
  `hq_perms`, `hq_me` and the HQ session check). Don't use `mfa_strict()` for anything HQ: it follows the switch.
- The apps ask `two_step_required()` before showing a code screen (team.js `S.tsOff`, desktop core/online.js
  `twoStepOff`, central/admin.js); no answer (an older database) means the old rules.
- Turn it back on: `update hq_settings set value = 'on' where key = 'two_step.customers';` Everything below then applies
  exactly as before. Tests: `two-step-off-test.sql`, `team/test/two-step-off-ui-test.js`, `desktop/test/two-step-off.test.js`;
  the older two-step tests switch it on at their start.

## Two-step sign-in: easier options (owner, 5 Dec 2026), when the switch above is 'on'
- Owners and admins need two-step sign-in for management unless the owner chooses **Optional** (Management → Security →
  Sign-in rules: owners only, a fresh app code, a reason, the audit log). Trusted PC/browser for 30 days with the
  business's code window (every time / **8 hours** default / 1 day / 7 days), 10 backup codes, and "Email me a code".
- The server decides (team-chat.sql "Easier two-step"): `mfa_ok()` = a real app code (aal2) **or** a server-side unlock
  of that sign-in (`two_step_grants`: trusted device, backup or emailed code). `mfa_strict()` (a real app code) stays
  required for Riyeser HQ, billing cancel, refunds, giving owner level and the sign-in rules: don't loosen these.
- Emailed codes go through the `two-step-email` Edge Function (branch `feat/easier-two-step-email-function` → `main`),
  hidden until `hq_settings 'two_step.email' = 'on'`. Set-up and safety notes: `docs/security/easier-two-step.md`.

## Shop linking by code (owner approved the mock-ups, 6 Dec 2026)
- Every shop, the warehouse and head office has a link code (`NADI-7K4Q-92XM`: the shop's short name, then 8
  characters without 0/O/1/I). A new PC rings head office's code from **Settings → Link to a shop** (POS; Setup in
  Accounting and the other programs, `riyeser/shop_link.py` on `main`), says which branch and what it is, and waits;
  an owner, an admin or someone allowed to manage people accepts it in the Control centre (Needs you, Shops → Requests)
  after checking the 4-digit matching number. **A code alone never links a PC.** With a link code, the sender must be
  signed in with a Riyeser account in that business (a person already signed in to the program with their Riyeser
  account isn't asked again); another business's code never says whose it is.
- **Invite codes (owner, 7 Dec 2026)**: "Admin should just be able to email a code or give a code over the phone." Head
  office (Control centre → Shops & PCs → **Invite a PC**) or Riyeser HQ (permission `shops.link_help`, the Owner role at
  first) makes a one-time code for one branch (`PC-7K4Q-92XM`): single use, 24 hours, can be cancelled, emailed or read
  out, kept only as a SHA-256 (also on the master list, kind `shop_invite`). The new PC types it with **no Riyeser
  sign-in** (`link_invite_send`), which sends the request for that branch. It is still only a request: head office
  **types the 4 digits the PC shows** to accept (pairing; the list doesn't show an invite request's number), and only
  then can the PC collect its key. Wrong invite codes: 10 an hour per PC, 300 an hour for everyone; a wrong code never
  names a business. Tests: `website/team/test/shop-invite-test.sql`.
- **One master list of codes** (`issued_codes` in team-chat.sql): every code Riyeser issues goes on it under one global
  unique key, new codes come from `code_new` (it picks again on a clash), rows are never deleted and a retired code is
  never given out again. Keys and secrets are on it only as SHA-256 fingerprints. Add any new kind of code there too.
- The PC's request secret and its sync key are kept only as hashes online; the key is collected once
  (`link_request_pickup`). The matching number is always on; the link password is optional, off by default, bcrypt only.
- Limits as for joining: 10 wrong codes and 60 calls an hour, 20 requests an hour per account and per code, 50
  waiting per business. Everything goes in `access_audit`. Tests: `website/team/test/shop-linking-test.sql`.

## The 10 Pro Tools Windows programs
Assets, Desk, Sign, Inspect, Vault, Reports, Fleet, Compliance, Automate, Draw. Separate Windows programs in the
private repo **raka1987/riyeser-pro-tools** (Python, their own installers), all approved (1 Dec 2026).
- Part of the Pro Tools plan: licence modules `pro_assets` … `pro_draw` (`pro_tool_modules()` in team-chat.sql).
  Each links to the business's Riyeser account and reads the signed licence; users come from `seats.users.pro`.
- They don't need Riyeser Central or any other program, keep data on the customer's PC, update themselves (Settings →
  Updates, owner asked first; releases are `pro-tools-…` in raka1987/riyeser-downloads, never marked latest), and
  Inspect, Fleet and Assets can be used on phones over the office Wi-Fi (off until the owner turns it on).
- Sign's online signing and Vault's share links need the separate hosted service (secure.riyeser.com), not set up yet.
- On the website they're **Coming soon** pages (`products/<id>.html`, text in `website/content/protools.mjs`) until
  their installers are published.

## Riyeser Link Chat: chat only for now (owner, 3 Dec 2026)
- Riyeser Link is now called **Riyeser Link Chat** ("Link Chat" on the website) everywhere: website, the app, Central,
  HQ, the database's names on invoices and emails (team-chat.sql), and the Windows app's name, shortcuts and Installed
  apps entry. Its icon is a chat bubble (`link` in website/icons.mjs, also used for the Windows app). Internal ids, module
  `calls`, the `/link/` address, installer files (RiyeserLink-Setup.exe, RiyeserTeam-Setup.exe), the install folder
  (riyeser-team), program file (Riyeser Team.exe) and data folder (%APPDATA%\Riyeser Team) keep their old names, so
  installed copies update in place. Central still recognises the old names (updates.js `also`).
- **Riyeser Link Office is off while it's redesigned**: not on the website (its old pages forward to Link Chat), not offered
  in Riyeser Central or its first run (`LINK_OFFICE_ON` in desktop/src/central/switches.js), and Communications is hidden in the Control centre (`COMMS_ON`).
- **Calls are off too**: no Calls, Call button, My phone, extensions, ring groups or desk phones in Link Chat (`CALLS_ON` in
  website/team/team.js). The code stays: set those switches to true when the redesign ships. Tests of the calls code set
  `globalThis.__RIYESER_CALLS_ON = true` (team/test/calls-on.js); `team/test/chat-only-test.js` checks what customers see.

## Countries: Australia first, not Fiji-first (owner, 3 Dec 2026)
- Riyeser is for **Australia, New Zealand, Fiji and other countries**. **Australia is the main country.** Don't write
  Fiji-only wording, defaults or examples (PAYE/FNPF, FJD, Suva) unless the text is specifically about Fiji.
- Payroll (2.8.0+): new installs ask the country, with Australia pre-selected. The demo business is in Adelaide and pays in
  AUD. Labels (PAYG/super, PAYE/KiwiSaver, PAYE/FNPF), presets and the tax year come from `funds.js`; tax comes from
  `taxcalc.js` (ATO and IRD formulas). Other countries enter their own brackets. Rates are pre-filled starting points that
  the business must check.
- Examples, demos and screenshots use Australian dollars and Australian places by default.
- Payslips and printed/emailed reports have one clean design: `public/payslip.js` (screen, print, email, PDF) and
  `reportHead` in mailer.js. Change them there, not per screen.
- When Payroll 2.7+/2.8 is released, update the website's Fiji-only Payroll copy (build.mjs, content/features.mjs, the
  hero) and the riyeser-programs skill ("Built for Fiji").

## Help Centre, user manuals and "Help me fix a problem" (3 Dec 2026)
- One source: `website/help.mjs` (one guide per program). The Help Centre pages, the printable manuals (`manuals/<id>.html`)
  and the PDF manuals (`manuals/riyeser-<id>-manual.pdf`, made by build-combined.mjs with Chrome or Edge) all come from it,
  so when a program changes, update its guide in help.mjs in the same pull request.
- `website/content/troubleshoot.mjs` is the guided troubleshooter at `/help/fix.html`: common problems with steps. Keep its
  steps in line with help.mjs; when you change a button name or a screen it mentions, change it there too.
- Plans come with the Riyeser account (sign in, Control centre → Applications → Plan details); licence keys are the older way.

## PDF and PDF Plus (owner, 3 Dec 2026)
- The paid Windows PDF program (fill in, sign, edit, combine, redact, convert) is now **Riyeser PDF Plus** ("PDF Plus" on
  the website) on the website, in HQ, Link Chat, the database's names on emails (team-chat.sql), Central, the Control
  centre and the PDF window itself. Internal ids, the module `pdf`, `programs/pdf.html`, RiyeserPDF-Setup.exe, the install
  folder, `Riyeser PDF.exe`, `app.setName`, the File Explorer right-click menu ("Riyeser PDF ▸"), "Open with" and the
  "Riyeser PDF inbox" folder keep their old names, so installed copies update in place. Renaming those needs an installer change.
- **Riyeser PDF** ("PDF" on the website) is a free browser tool: a PDF viewer at `/tools/pdf/` (open, zoom, rotate, find,
  copy text, print, save a copy; nothing uploaded). Its catalogue id is `pdf-viewer` because `pdf` is PDF Plus.

## Free Tools
- Each Free Tool is installable on its own. **Installed ("downloaded"), it opens in the same program window as the paid
  programs**: white menu with the wordmark, the tool's icon over "Free · Riyeser Free Tools", a coloured top edge
  (`color` in tools/assets/js/tools-registry.js), the top bar with "Free forever" and Help (`mountAppFrame` in shell.js,
  `.app-frame` in tools.css). In a browser tab it keeps the website look; add `?app` to a tool's address to preview the window.
- Documents they make (Templates' PDF and Word, Notes' print) use the programs' document layout: the business top left,
  the title in the accent colour top right with the date, a rule under both, grey-capital table headings, a ruled footer
  with "Page X of Y" (pdf.js `head`, docx.js `head`, template-engine.js `brandHeader`).
- After changing a tool, run `node website/tools/build-sw.mjs` (its offline file list and version), then
  `website/test-free-tools.js` and `website/test-free-tools-use.js` (uses every tool and checks every download).
- Forms and Transfer stay "In development": they need a hosted server (responses and files), which needs the owner's OK.

## Naming
Display names have no "Riyeser" or "r." prefix on the website (Assets, not r.Assets). Program windows say
"Riyeser Assets". Every program uses the Riyeser logo with the blue swoosh and the same look as Bookings, POS and
Invoices.

## Updates inside each program (Help → Updates)
- Every program (Accounting family, POS, Invoices, Bookings, Estimate, Payroll, Documents, PDF Plus, As Built, Link Chat,
  Link Office) has Help → Updates. **Riyeser Central is the only installer**: a program reads `%APPDATA%\Riyeser\updates\central.json`
  (written by Central every minute) and asks with `request-<id>.json`; Central answers in `reply-<id>.json` and uses its own
  Update / scheduling (`desktop/src/central/program-updates.js`). Don't add an installer to a program.
- Same rules as Central's settings: "Only when I approve" = admins only; work hours = admins for Update now; POS waits
  for the till to close. No pop-ups: only a small dot on the Help (or account) menu.
- Copies of the client live in riyeser/program_updates.py (main) and Payroll's desktop/updates/: keep them in step.
