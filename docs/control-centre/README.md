# Riyeser Control centre: phases 0 and 1

The owner-approved design is `plan-v2.md` (with its pictures). This folder is what phases 0 and 1 produced.
**No database change**: `website/team/team-chat.sql` is untouched; everything is wired to what exists today.

| File | What it is |
|---|---|
| `inventory.md` | Every per-desk admin task and setting in every program, where it is today and where it moves |
| `link-office-checklist.md` | Every admin action in Riyeser Link Office, each with the test that proves it (55 lines) |
| `server-functions.md` | The server functions the Control centre calls, who may call them, and what the design wants that the server can't give yet |
| `acceptance-checks.md` | The plan's ten acceptance checks: which are tested now, which are pending and where |

## What changed for people (phase 1)

- **Riyeser Central:** the locked **Admin** button is now **Control centre**. Same lock (the owner or an admin, email and
  password, then a two-step code; locks after 15 idle minutes; Lock now). It opens as a full page under the top bar,
  not a pop-up, with the menu Overview, People, Applications, Communications, Devices, Security, Monitoring, Billing,
  Settings. Escape or the Riyeser logo goes back to the programs.
- **riyeser.com/link:** Management opens in the same layout once unlocked. On a phone the menu is a bar along the bottom:
  Home, People, Link, More. It is still called Management in Riyeser Link's menus and help pages (see Decisions).
- Code: `control-centre.js` and `control-centre.css` draw it. They are the same two files in `desktop/src/renderer/`
  and `website/team/` (a test fails if they differ: copy the desktop ones over). `desktop/src/central/admin.js` is the
  lock and everything Central asks the server; `central.js` and `team.js` are the two hosts.

## Old Admin pop-up → Control centre

Tested by "nothing lost: every section of the old Admin pop-up…" in `desktop/test/control-centre.test.js`
(`OLD_ADMIN_MAP` in `control-centre.js`; old links such as `openAdmin('updates')` still land in the right place).

| Old Admin section | What it had | Now |
|---|---|---|
| Overview | Needs attention; this PC, programs installed, business, signed in, updates, last backup | **Overview** (Needs you, tiles, Applications on this PC) and **Monitoring → This PC** |
| PCs & licences | Your plan, Plan details / Licence, Check now; the PCs linked to the business (read only) | **Applications → Your plan** (Plan details, Check now); **Devices → PCs** (now with each PC's programs and versions, and Remove) |
| People & access | Company ID with Copy; a count and the names; links to the website | **People** (now managed here: job role, admin, branches, remove, join requests); Company ID in **Settings → Organisation** and **Invite staff** |
| Updates | When updates install, work hours, each program's version, Check now, channel, Update all | **Devices → Updates** (the same panel) |
| Online connections | Status, Sync now, which PC brings in website orders, Connect your website, Activity | **Settings → Online connections** (the same panel) |
| Branches & relay | Branches, relay, office PCs, Open Riyeser Link Office | **Settings → Branches & relay**; **Communications** |
| Backups | Back up everything, Restore everything, Open the folder, latest backups | **Devices → Backups** (the same panel) |
| Get help & diagnostics | Report an issue, Get help, Your help requests, Help pages | **Monitoring** (requests are now listed inside Central) |
| Demo mode | Try / Leave demo mode | **Settings → This PC** |
| Fresh start | Start fresh, Bring back a fresh start | **Settings → This PC** |
| Advanced | Central's version, show Getting started again, Locate a program, Lock now | **Settings → This PC**; Lock now is also at the foot of the menu |

On the website the ten Management tiles (People & access, Join requests, Company, Branches & extensions, Ring groups,
Desk phones, Connections, Security, History, Billing & plan) are all on the Control centre's Overview under **Tools**,
with the same ids, and open the same tools as before.

## What each screen is wired to

| Screen | Real today (from) | Marked Planned, no controls |
|---|---|---|
| Overview | People waiting to join, this PC's own problems and updates, a locked program that is installed; counts of people, programs, PCs, recorded changes; the newest 5 changes; programs on this PC (Central) or on your PCs (web) | Weekly summary email, application health, security alerts: left out |
| People | People, branches, job role, the Admin tick (owner only), remove, join requests with approve / decline | Groups, Access requests (Full view tabs); privileges, second approver (person page); two-step per person |
| Applications | The plan (`company_licence`), how many PCs have each program (each PC's own report), this PC's programs and versions (Central) | Giving a program to a person or group; installing on other PCs |
| Communications (read-only) | Office PCs and Link Office version, extensions, desk phones and whether they are online, Do not disturb, ring groups and who answers, relay on / off and sites joined | Changing anything from here; queues, numbers, voicemail, active calls, standby server; business-wide call history |
| Devices | PCs with programs and versions, Remove; this PC's Updates panel and schedule; this PC's Backups (Central). Web: versions in use per program | Organisation rules, backup status per PC, bulk actions, lock a lost PC |
| Security | Owner and admins; two-step required for them (enforced by the server); idle lock; the audit log, as it is | Two-step per person, policies, refused attempts, old and new values everywhere, export |
| Monitoring | This PC's checks (Central); Report an issue with the scrubbed preview; consent is "Ask me each time" (the only behaviour that exists); your support requests | Checks across every PC, standing consent, bulk fix |
| Billing (owner only) | Plan, subscription, receipts, bank transfer invoices; Add programs or people with the server's own quote; start when the trial ends or Buy now; Pay with PayPal; Manage in PayPal; Cancel plan. Web: the existing Add to my plan flow | Unused-seat hints |
| Settings | Organisation profile and Company ID; branches and relay; Online connections; This PC (Demo mode, Fresh start, Advanced); View (Simple / Full) | Logo and colours, program defaults pushed to every PC |

## Simple and Full

Chosen by itself: one branch (or none) and up to 5 PCs is Simple; anything bigger is Full. Simple hides the Groups
and Access requests tabs, Queues / Numbers / Voicemail, Organisation rules, Policies and the branch filter and column.
Settings → View lets the owner choose; the choice is kept on that PC or browser (there is nowhere on the server to
keep it without a database change).

## No internet (Central)

The lock can't check a password or a code without Riyeser online. So: the Control centre opens for the owner or admin
whose Riyeser account is signed in on this PC (the role Riyeser last told this PC), at "this PC only". It shows this
PC's programs, updates and backups; People, Communications, Billing and the PC list each say plainly that they need a
connection. Everything `admin.require()` guards (fresh start, restore, uninstall, update settings, demo mode, online
connections, removing the licence) stays locked until a full sign-in. Staff are refused, online or not.

## Tests

| Run | What it covers |
|---|---|
| `cd desktop && npm test` | `control-centre.test.js` (lock, staff see nothing, owner-only billing, old Admin map, no internet, Simple / Full, honesty rule, demo data, what Central sends the server, the acceptance checks), `central-launcher.test.js` (the lock, updated), `link-office-checklist.test.js` |
| `node desktop/test/ui/control-centre-ui.js` | Central's own window code in Chromium with a pretend main process: the lock, every section at 1366x768, 1280x720 and 390 wide, keyboard, no internet, admin and staff, Simple / Full. Needs Playwright, so it is not in `npm test` |
| `node website/team/test/control-centre-test.js` | The portal in the demo: the same, plus the old tools still open, People / join requests / PCs really change, Communications read-only |
| `website/team/test/README.md` | The database tests (unchanged) |

## Decisions the owner should know about

1. **Riyeser Link still says "Management".** It opens the Control centre layout, but the word is in about 75 places
   (help pages, developer pages, HQ, Link Office's own text). Renaming it everywhere is a separate, careful pass.
2. **Who has two-step sign-in on, person by person, is not shown.** The server only tells Riyeser HQ, not a business.
   Showing it needs a small database addition, so it is marked Planned. What is real: the owner and admins must use it.
3. **Call history is not shown business-wide.** Link Office keeps it on the office PC and deliberately sends no call
   details online. The Call history tab says so.
4. **No internet opens "this PC only" without a code** (see above). The alternative is not opening at all.
5. **A join request shows the person's email in Central** (as the website always has), so the right person is approved.
6. **Central's version was not changed.** That is a release decision.
7. **The web demo keeps its existing made-up business** (Sample Plumbing: You, Sam Taylor, Alex Nguyen, Jordan Lee, Ana
   Ruiz), because 27 test files depend on it. Central's demo is Sample Trading Co with Sam, Alex, Priya and Tevita.
8. **A fault found on the way:** on `integrate/desk` the Admin pop-up's Updates section could not draw (a function
   called `autoHtml` was lost in a merge, with the "When to install updates" settings). It is restored here.
9. **In Central, printing a receipt, bank transfer and refunds are still on riyeser.com/link.** Central has the plan,
   receipts list, PayPal payment, Manage in PayPal and Cancel.

## Multi-shop steps 0 and A (owner's decisions, 4 Dec 2026)

**Shops** (after Overview) and **People → Access**, in Central and on riyeser.com/link (there only for a business with
shops). View only: nothing here changes a sale or stock; approvals that change data come in later steps.

| Screen | What it shows |
|---|---|
| Shops → Today | Takings per shop and all shops together (with GST/VAT from the country, refunds, voids taken off), sales by hour, how customers paid, tills closed and balanced, and **Needs you** (a quiet PC, missing events, a till out or not closed, low stock): each line can be marked as seen. Opens on today once a shop has sold, else yesterday. A shop card opens that shop. |
| One shop only (owner, 11 Dec 2026) | A business with exactly one shop and no warehouse or head office (a café that turned on online reports from its till, POS Settings → Link to a shop) sees that shop's own page on Today, with no "All shops" card or total, and Reports grouped by product. Test: `website/team/test/shops-one-shop-test.js`. |
| Shops → Reports | The till's own grouped reports (by product, category, cashier, shop, hour) across the shops you may see, with dates, a shop filter, a total row and a CSV with the same rows. `shopReport` is `pos_insights._grouped`; `desktop/test/fixtures/multishop-report-vectors.json` (made by `tests/test_multishop.py` on `feat/multishop-pos`) proves the totals match. |
| Shops → Stock | Stock at every shop and the warehouse, low and spare marked; "Move spare stock" suggestions, display only. |
| Shops → Shops & PCs | The group (one company or separate companies, recorded only), the pricing placeholder (not wired to billing), each shop's code, time zone and day end (midnight or till close), and joining each PC to a shop as a till, the shop's office or head office. Joining this PC hands its program the shop and its own sync key (`/online/api/shop/join`). |
| Shops → Sync | Each PC: its shop, when it last sent, how many events arrived, quiet or missing. |
| People → Access | The five roles (Owner, Area manager, Shop manager, Cashier, Accounts) with switches (owners only), everyone's role, shops, per-person exceptions and programs, the safety rules, and the history (who, when, why). |

The server decides (`website/team/team-chat.sql`, "Multi-shop, steps 0 and A"): `shops_overview`, `shops_events`,
`shops_stock` give each person only their shops and costs only if allowed; `access_*`, `site_*`, `shop_group_save`
check the safety rules; tills send through `sync_push` with their own token. Tests: `desktop/test/control-centre-shops.test.js`,
`website/team/test/multishop-test.sql`, the Shops and Access pages in `desktop/test/ui/control-centre-ui.js` and
`website/team/test/control-centre-test.js`. Demo mode: made-up Suva Central, Nadi Airport, Beach Kiosk and a Warehouse,
with "See it as" to check what each person sees.

### After the owner's "go" (5 Dec 2026)

- **Area managers and others who aren't admins.** Anyone People → Access lets see takings and reports unlocks the
  Control centre (the same password and two-step code) and gets **Shops** only, at their own shops, with or without
  costs as Access says. "Manage people and access" adds People → Access (roles stay the owners'). Security, Billing,
  Devices, Settings, the rest of People, and changing shops or PCs stay with the owner and admins: the menu doesn't
  show them, `admin.js` refuses them (`act`, `require`), and Riyeser online refuses them too.
- **A PC joined from another PC collects its own key.** `site_device_join(…, this_pc)`: from this PC, its key comes
  back once for its own program; for another PC no key is made, and that PC's Riyeser Central collects one
  (`site_device_pickup`, only for the person who linked that PC, once, within 14 days, only the hash kept) and hands
  it to its program (`desktop/src/central/shop-pickup.js`). The POS's Multi-shop page says "Collected its shop and
  key by itself"; Shops & PCs and Sync say "Collecting its key" until then.
- On a phone, the Access roles and the PCs' shops are cards, so nothing scrolls sideways.
