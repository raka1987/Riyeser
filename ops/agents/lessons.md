# Riyeser agents: lessons

Every problem an agent fixed: what it was, why it happened, the fix, and what to check first next time. Newest last.

## 2026-12-03 Link Chat: a link holding an invoice number broke
- Problem: a message with a link like https://…/pay?ref=INV-1047 showed a broken link going to the wrong address.
- Cause: `fmt()` in website/team/team.js made the `<a>` tag first, then wrapped INV-/Q-/PO- numbers in chip spans, inside the link too.
- Fix: split the message at links; chips and @names are marked only in the text between links. Test: team/test/message-links-test.js.
- Next time: when text is turned into HTML in several replace() steps, check that a later step can't rewrite HTML an earlier one made.

## 2026-12-04 Bookings: a time later today refused as "already passed" on a PC in another time zone
- Problem: signed in on a PC whose clock was hours ahead of the business's time zone, booking a time later today said "That time has already passed", and the red "now" line on the calendar was at the PC's time.
- Cause: website/team/bookings/app.js took "today" once at start-up, before live.js had loaded the location's time zone, and "now" from the PC's clock (getHours), while bookings are placed in the location's zone.
- Fix: `here()` gives the business's day and minute (LIVE.tz); TODAY/HOME are refreshed after each load. Test: team/test/bookings-timezone-test.js (Etc/GMT zones, PC 5 hours ahead).
- Next time: in Bookings, any `new Date()`, getHours() or "today" must go through the business's time zone, and check whether it runs before BK_LIVE.load() has filled it in.

## 2026-12-05 Bookings: month view skipped February (and got stuck going back)
- Problem: on the Team schedule's Month view, from 31 January "›" showed March; from 31 March "‹" stayed in March.
- Cause: website/team/bookings/app.js moved a month with `setMonth()` on the selected day; 31 Feb rolls over to 3 March.
- Fix: `addMonths()` keeps the day but caps it at the target month's last day. Test: team/test/bookings-month-nav-test.js (demo, no server).
- Next time: any `setMonth()`/`setFullYear()` on a real date: check the 29th–31st and 29 Feb.

## 2026-12-06 Central: invoices due yesterday not "overdue" until late morning in Australia
- Problem: Riyeser Central's home screen showed an invoice due yesterday as not overdue (and left it out of the overdue total) until 10:30 am in Adelaide, while Accounting already said overdue.
- Cause: desktop/src/central/sources.js `pendingPayments` took "today" from `new Date().toISOString().slice(0, 10)`, the UTC date; Accounting uses the PC's date (`date.today()`).
- Fix: `localDay()` builds YYYY-MM-DD from the PC's clock. Test: desktop/test/central-overdue-date.test.js (TZ=Australia/Adelaide, 8:30 am).
- Next time: grep for `toISOString().slice(0, 10)` used as "today": it's a day behind in Australia/NZ every morning. (Billing in team.js and HQ have more; not touched.)

## 2026-12-07 Central: monthly pay run on the 31st showed the next one in the wrong month
- Problem: Riyeser Central's "next pay run" for a monthly payroll paid 31 Jan said 3 March (31 Oct said 1 Dec), and a month-end pay on 30 Nov said 30 Dec instead of 31 Dec.
- Cause: desktop/src/central/sources.js `nextPayRun` used `setUTCMonth(+1)` on the pay date, which rolls 31 Feb over to 3 March; the old test even expected 1 Dec.
- Fix: the next month's same day, capped at its last day; a month-end pay day stays at month-end. Test: desktop/test/central-next-pay-month.test.js.
- Next time: grep all of desktop/ and website/ for `setMonth`/`setUTCMonth` (third time this pattern bit), and read existing test expectations critically: they can lock a bug in.

## 2026-12-09 Booking page: a fully booked day next week said "Closed"
- Problem: on riyeser.com/book/<business>, after "Later dates →", an open day with no free times was labelled "Closed" instead of "Full".
- Cause: website/book/book.js `hoursFor()` only matched exact dates, but the server (`bk_public_page`) sends opening hours for the next 7 days only.
- Fix: a day past that list uses its weekday's hours (the hours are weekly). Test: team/test/booking-page-test.js (day 8 fully booked: Full; day 13: Closed).
- Next time: when the screen looks something up by date, check how many days the server actually sends and what happens past the end of that list.

## 2026-12-11 Windows build (main): 59 tests failed because the run went past midnight
- Problem: Build desktop app after #216 failed (Trade Debtors 0, inventory account != stock value, chart ends a day early), so no installers were built.
- Cause: test files on `main` set `TODAY = date.today()` when they load; pytest started 23:59 UTC, so after midnight the program dated sales a day later than the tests checked the books.
- Fix: `move_today_on()` in main's tests/conftest.py moves a yesterday TODAY (and YDAY) on to today before each test. PR #218 (to main). Test: tests/test_tests_past_midnight.py.
- Next time: when CI fails across many unrelated tests, compare the run's start time with midnight UTC before reading code; re-create it by faking date.today() only while tests load.

## 2026-12-18 Support chat: "Confirm fixed" and the rating never showed if Support resolved while the customer was typing
- Problem: on riyeser.com/account, a live help chat marked resolved while the customer had unsent text in the box never showed Confirm fixed / "How did we do?", even after they emptied the box.
- Cause: website/team/support-chat.js `tick()` put off reopening the request while something was being written, but still saved `status = 'done'`, so later checks no longer saw the change.
- Fix: while it waits, it doesn't save the new status, so each check asks again and the request reopens once the box is empty. Test: team/test/support-chat-test.js ("resolved while I type").
- Next time: when code delays acting on a change ("not now, the user is busy"), check the "already seen it" state isn't updated, or the delayed action is lost.

## 2026-12-27 Customer portal: My Apps counted people an app was switched off for
- Problem: on riyeser.com/account, My Apps' "People using it" counted everyone for Invoices and POS, even someone the owner had switched an app off for, until the Team tab had been opened.
- Cause: website/team/team.js `drawPortal()` loaded who has which app (`ptLoadTeam`) only on the Team tab; `ptHas()` reads "not loaded" as "every app".
- Fix: owners and admins load it on My Apps too, then the page redraws. Test: team/test/portal-test.js ("People using it … on a fresh load").
- Next time: when a helper treats missing data as "everything allowed", check every screen that uses it loads the data first.

## 2026-12-28 Customer portal: a trial's last day said "0 days left"
- Problem: on riyeser.com/account, My Apps said "Free trial: 0 days left", "0 days left" and "free trial ends in 0 days" on a trial's last day, as if it had ended; the day before, the Status tile said "1 days left".
- Cause: website/team/team.js printed `days_left` as a plain count, but `module_state` gives 0 on the last day, while the trial still works (`trial_ends >= current_date`).
- Fix: `ptLeft()` says "1 day left" / "Last day today", the trial line says "today is the last day", and Needs you says "ends today" (as HQ already did). Test: team/test/portal-test.js ("a trial's last day says today").
- Next time: when a screen shows a server's "days left", check what the server sends on the last day (0 or 1) and how 0 and 1 read.

## 2026-12-29 Log in on a phone: "Forgot password?" and the other text buttons were too small to tap
- Problem: on riyeser.com/account at phone width, "Forgot password?", "Have a join code from a business?", "Log in" (on Create account) and "Contact Riyeser support" were 17 px tall; website/test-site-audit.js failed account/index.html.
- Cause: website/team/team.css `.linkbtn` has `padding: 0`, so a text button is only as tall as its line of text.
- Fix: `.alt .linkbtn { min-height: 24px; }` (WCAG 2.2 target size). Test: team/test/login-tap-targets-test.js (320 and 390 px).
- Next time: run `node website/test-site-audit.js` first: it is the site's own release gate and names failing pages directly.

## 2026-12-30 POS page: a shared link showed the Invoices screenshot
- Problem: sharing riyeser.com/products/pos.html (Facebook, WhatsApp, LinkedIn, Messages) showed the Invoices dashboard as its preview picture.
- Cause: website/build.mjs `shell()` wrote one fixed og:image (`assets/inv/dashboard.webp`) on every page, from when Invoices was the only product.
- Fix: `shell()` takes `image`; each product page passes its first screenshot (`shots[0]`). Test: team/test/share-preview-test.js.
- Next time: when a second product is added to a one-product site, grep build.mjs for the first product's files (`inv/`) hard-coded in shared parts.

## 2026-12-31 Pricing page: the price cards' headings sat under nothing
- Problem: riyeser.com/pricing.html went from its H1 "Simple pricing" straight to H3 "Invoices" / "POS", so a screen reader's list of headings showed the products under no section; team/test/a11y-test.js flagged it.
- Cause: website/build.mjs `planCard()` uses H3 because the product pages put it under an H2 "Pricing"; the pricing page put the same cards right under the H1.
- Fix: a heading only screen readers see (`<h2 class="vh">Products and prices</h2>`, `.vh` in site-new.css); the page looks the same (screenshots identical). Test: team/test/heading-order-test.js.
- Next time: when a shared card or block has its own heading, check every page that uses it has the level above it; run a11y-test.js and read past its failures for the old, deleted pages.

## 2027-01-01 POS Today screen: "0 sales today" right after a sale (main, PR #246)
- Problem: the POS back office's Today screen showed $0.00 / "0 sales today" after a sale when the business's time zone (Setup > Country and tax) was on a different date from the PC's clock.
- Cause: riyeser/views/today.py `today_data()` used `g.get("today") or date.today()` (the PC's date); the till dates sales with `biz_time.today_iso(db)`. `g.today` is read in several views but never set.
- Fix: Today uses `biz_time.today_iso(db)`. Test: tests/test_today_business_clock.py (TZ=UTC, a zone on another date). Other readers (core overview, crm, timeline, follow_ups) left: riyeser/__init__.py is held by an open PR.
- Next time: grep `date.today()` in any screen that shows POS figures: it must match `biz_time`. This sandbox has no `fpdf`; put a stub `fpdf` package on PYTHONPATH (scratchpad, not committed) to run the app's tests.
