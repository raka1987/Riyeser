# Riyeser: shared rules for every chat and every contributor

Read this first. The owner runs several Claude chats on Riyeser at once; this file keeps them on the same page.
If a decision here changes, update this file **in the same pull request**.

## Before you start
- Start from the newest `module/desk-assistant` (the branch the website is published from; `main` is older): fetch it
  fresh, and branch from it. Other chats merge into it during the day.
- Never change the live site, the live Supabase project or billing without the owner's OK, and try database changes on
  a copy (or with PayPal in practice mode) first. Work goes in as a pull request for the owner to merge.
- **Hand over pull requests that merge cleanly** (owner, 7 Dec 2026). Just before you open a pull request, and again
  whenever you come back to one that's still open, merge the newest base branch into yours (`git fetch origin` then
  `git merge origin/<base>`, never a rebase or force-push), fix any clashes keeping both sides' work, re-run the tests
  for the files involved and push. Its `mergeable_state` must not be `dirty`. When a version number clashes, take the
  next one after the base's (the base's may already be released). A stack of pull requests (each based on the one
  before) is merged top first, so each lands in the one below it.
- Check open pull requests before starting on prices, billing or the pricing page, so two chats don't change the same
  thing.

## Only Invoices and POS: every other program is deleted (owner, 9 Dec 2026)
- "Delete all other apps besides Invoices and POS as I am going to rebuild each one", "even in the back end", and
  installed copies should stop working. Accounting Basics and Plus, Bookings, Payroll, Link Chat's chat and calls, Link
  Office, PDF Plus, Documents, Estimate, As Built, the 10 Pro Tools, Riyeser Central and the Free Tools are gone from the
  code (git history keeps it), the website and Riyeser HQ's lists. Each comes back only as a rebuilt product.
- **Their licences are off** (team-chat.sql "Only Invoices and POS"): `module_state` says a retired module has ended
  (`retired: true`), so an installed copy stops at its next licence check; `activate_product` refuses it and
  riyeser.com/link doesn't list it. Nothing is deleted from the database: payments, people and the old `company_modules`
  rows stay. The live list is `riyeser_live_products()` (Invoices and POS), or hq_settings `'programs.live'` if set.
  Tests of the retired programs' rules put them back on that list at their start (`programs.live`); the new rules are
  checked by `website/team/test/retired-programs-test.sql`.
- Kept: the website (Invoices, POS), Invoices online (/invoices/), sign-in and the customer portal (/link/), Riyeser HQ,
  the status page, and on `main` the Invoices and POS editions of the Windows program. Don't build on the sections below
  that describe the old programs or the old plans.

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
- Also built: Terms, a plain 404.html, `/status/`, `versions.json` and an empty `assets/catalogue.json`. `/link/`, `/team/`, `/hq/` and
  `/invoices/` (Invoices online) come from build-combined.mjs.
- Every old page is listed in `website/old-addresses.json`: a product's old pages forward to its new page, the rest to
  the home page. Rules below that talk about website pages describe the old site.
- **Clean-up (9 Dec 2026, "delete all the old code")**: the old site's sources (`help.mjs`, `developers.mjs`, the feature
  register `content/features.mjs`, `content/guides.mjs`, `content/troubleshoot.mjs`), the old account home, unused
  assets (icons, tiles and tab icons of the deleted programs, `assets/legacy`, old screenshots) and their tests were
  deleted; git history keeps them. `content/versions.mjs` keeps the release and program versions `versions.json` still
  shows. Kept assets: `assets/icons/invoices.svg` and `pos.svg`, HQ's tab icons, `assets/logo-wordmark.png` (emails),
  the site icons and the product screenshots. The Control centre shows programs as coloured letters (`chip`).
  Pricing, billing and licence code was left as it was, even where nothing calls it now.

## No apps for customers while Riyeser is rebuilt; Link Chat's chat is deleted (owner, 9 Dec 2026)
- "Remove apps, we're going to start fresh, all new." Customers' accounts, businesses, people, trials and records stay
  in the database untouched. Switches: `APPS_ON` in `control-centre.js` (Applications, Billing and Shops) and Riyeser
  HQ (Products & Pricing, Downloads); nothing sets `__RIYESER_APPS_ON` on the live site. **Shops is the exception** (owner, 11 Dec
  2026, "make them visible if online"): it shows once the business has a shop online (`shopsOn` in control-centre.js),
  so a POS business that turned on online reports from its till sees its takings. Test: `team/test/shops-visible-test.js`. team.js's switch went with the
  older home it controlled (deleted 9 Dec 2026).
- **Riyeser Link Chat's chat and calls were deleted from riyeser.com/link** (owner: "keep sign-in and portal, delete
  chat"): channels, messages, files, presence, calls, desk phones (Link Office), ring groups, extensions, the booking page
  and website connections are gone from team.js and control-centre.js (git history keeps them). What's left: signing in
  and up, the customer portal, and the account's pages (Settings, Sign-in and security, My devices, Management with the
  Control centre) in a simple frame (`render`/`setNav` in team.js; a page that no longer exists goes to the portal).
  The chat tables stay in the database; with `calls` retired, the database refuses new chat messages.
- Tests: `team/test/apps-off-test.js`, `portal-test.js`.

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
- The portal is the only home: the older home (`drawHome`, `cxHomeHtml`, `cxFreshHtml`) and its switches (`PORTAL_ON`,
  `__RIYESER_OLD_HOME`) were deleted (9 Dec 2026). `?demo&billing` gives the demo sample payments. Tests: `website/team/test/portal-test.js`, `apps-off-test.js`.

## riyeser.com/account, "Log in", and one log-in for every app (owner, 9 Dec 2026)
- **The account page is riyeser.com/account** ("Yes change to /account"): build-combined.mjs serves website/team at
  `/account/`; full copies stay at `/link/` and `/team/` and forward straight to `/account/` with the query and `#part`.
  Everything customers read or click says riyeser.com/account (website, account page, Riyeser HQ, emails in
  team-chat.sql, and the programs on `main`). **Emails come back through `/link/`** (`AUTH_RETURN` in team.js, hq.js),
  the address Riyeser online's sign-in already allows; it forwards to /account/ with the log-in tokens. Add
  https://riyeser.com/account/ to Supabase's allowed redirect addresses before pointing emails at it directly.
- **"Log in" / "Log out"**, not "Sign in" / "Sign out", in everything customers read ("Sign in change to login").
  Code names (signIn, routes, ids) keep their old names.
- **One log-in** ("once logged in it goes to My Apps, from there we choose the application to start but we shouldn't need
  to log in again"): the account page (supabase-js, key `riyeser.team.session`) and Invoices online (/invoices/,
  `localStore` in riyeser-invoices/web/cloud/backend.mjs) keep ONE Riyeser session, refreshed under the same lock
  (`lock:riyeser.team.session`). Log in on either and the other is logged in; log out of either and both are. My Apps'
  **Open** passes `?ws=<business>` so Invoices opens that business straight away.
- The session is kept only until the browser closes (sessionStorage), unless **Keep me logged in on this device for 30
  days** is ticked (`riyeser.remember`). Sessions older versions kept for good are forgotten. Tests:
  `team/test/invoices-online-signin-test.js` (one log-in), `signin-test.js` (kept for the browser session),
  riyeser-invoices `tests/cloud-signin-store.test.mjs`.
- Tests that fake Riyeser online route `**/{link,account}/config.js*` (or `{team,account}`): a test that only fakes the
  old address reaches the real one, since the old address forwards.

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

## Stock and products from online (owner, 11 Dec 2026)
- "This also allows admin to control stock and inventory from backend ... only if they are admin, and we keep a record
  somewhere when changes or entries are done." Control centre → Shops → **Stock**: Adjust stock (set to a count, or add /
  take away), Record a delivery (the shop's PC makes the supplier bill), Move stock (between shops), Add a product and
  Change (name, price, category, reorder level, off sale). **Owner or admin only** (`is_admin`), a reason every time.
- **The record**: `shop_changes` (team-chat.sql "Stock and products from online"): who, when, why, and what each PC did;
  never edited or deleted (a trigger refuses it); also in `access_audit`. Shops → **Changes** shows it; a change no PC has
  started can be cancelled (with a reason).
- **Online-to-till**: the till collects its shop's changes with its own sync key (`sync_pull`) and answers (`sync_pull_ack`):
  a shop's change is done once by one of its PCs; a move "in" waits for its "out"; product changes go to every PC
  joined when they were made. **The online change wins** (owner). On `main`: `riyeser/shop_changes.py` (done whole or not
  at all, once per company file), `shop_sync.Agent._pull`; the PC's Multi-shop page lists them.
- Tests: `website/team/test/stock-online-test.sql`, `shops-stock-online-test.js`; on `main` `tests/test_shop_changes.py`.
- **Till staff online** (owner, 11 Dec 2026, "manage staff"): Shops → **Till staff** lists each shop's till staff as its PC
  sends them (`sync_staff`: name, job, PIN set or not, on or off; never a PIN or password) into `till_staff`, read with
  `shop_staff`. The owner or an admin adds a person or changes a job or switches someone off: a `'staff'` change in the
  same record. **PINs are set at the till by a manager, never online** (owner); administrators are managed at the PC.
  Tests: the staff part of `stock-online-test.sql`, `shops-till-staff-test.js`; on `main` `tests/test_shop_changes.py`.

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
- When Payroll 2.7+/2.8 is released, update the website's Fiji-only Payroll copy (build.mjs, the hero) and the riyeser-programs skill ("Built for Fiji").

## Naming
Display names have no "Riyeser" or "r." prefix on the website (Assets, not r.Assets). Program windows say
"Riyeser Assets". Every program uses the Riyeser logo with the blue swoosh and the same look as Bookings, POS and
Invoices.

