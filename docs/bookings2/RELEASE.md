# Riyeser Bookings – release fixes (BK-01 … BK-13)

Developer handover "Final fixes & release plan" v1.0, 30 November 2026. Work is on branches **feat/bookings-release**
(Central repo: website, database, Central) and **feat/bookings-handoff** (riyeser repo: POS and Invoices). Nothing is
live: the database update, website publish and program releases wait for the owner's OK.

## Status by issue

| ID | Pri | What was done | Main files / functions | Tests |
|---|---|---|---|---|
| BK-01 | P0 | Booking page settings saved on the server (address, Live / Unpublished / Draft from real state, instant or request, cancel cut-off, request expiry, notice, days ahead, currency, show prices / staff / contact). Publishing refused unless an online service and someone with hours exist and the plan is active. Unpublished pages take no bookings. | team-chat.sql `bk_page_get`, `bk_page_save`, `bk_info`; app.js `BK.fillPage`, `BK.savePage` | release-test.sql §BK-01; e2e "published", "settings survive a reload", "unpublished" |
| BK-02 | P0 | riyeser.com/book/<address> runs on the same engine as the office (`bk_pick`): dynamic days and times, atomic booking, "that time has just gone", contact checks named per field, business name alone, address for call-outs, idempotent retries, rate limits per address and per contact. Only first names and the business's public details are shown. A business still on the PC program falls back to the old API. | `bk_public_page`, `bk_public_slots`, `bk_public_book`; website/book/book.js (engine adapter), build.mjs | release-test.sql §BK-02; release-race-test.sh (two customers, one time); e2e public page; booking-page-test.js |
| BK-03 | P1 | Copy link (clipboard with fallback), Open, a real scannable QR of the saved address (and Download QR). | app.js; vendor/qrcode-1.4.4.js | e2e "QR encodes exactly that address", "Copy link copies the real address" |
| BK-04 | P0 | Instant or request mode enforced on the server. A request holds its time until confirmed or until its hours run out (never past the start), then it's released and the customer told. Customer's own link (48-hex code, stored hashed, expires 30 days after) shows and cancels only that booking; online cancel only before the cut-off. | `bk_expire_requests`, `bk_request_settled` trigger, `bk_public_manage`, `bk_public_cancel`; book.js manage view | release-test.sql §BK-04; e2e "their link", "cancelled online", "a made-up link finds nothing" |
| BK-05 | P1 | One email per change (request received, booked, confirmed, changed, cancelled, released) queued in `email_outbox` with a de-duplication key; Add to calendar link with the right time zone; the booking page shows "waiting to send / sent / not sent" from the outbox. **Limitation: no email provider is connected yet, so nothing is sent.** The customer page also offers a downloadable .ics. | `bk_customer_email` trigger, `bk_emails_of`; app.js | release-test.sql §BK-05; e2e "emails: shown as waiting" and .ics check |
| BK-06 | P0 | Convert to Sale on each booking: description, optional amount (blank stays unpriced, 0 is explicit), POS or Invoices. POS / Invoices on the PC open a real draft (held sale / quote) with the customer. | `bk_convert`, `bk_conversions_waiting`, `bk_conversion_cancel`; app.js `BK.fillBilling`; Central `syncBookingHandoff`; riyeser `booking_handoff.py`, views/handoff.py | release-test.sql §BK-06/07; e2e Convert to Sale; desktop test/bookings-handoff.test.js; riyeser tests/test_booking_handoff.py |
| BK-07 | P0 | Billed only when the receiving program reports its own number (format-checked, non-blank, unique per destination, same business, eligible state). One active conversion per booking (unique index + row lock). Draft linked / Billed / Paid / Part paid / Voided / Closed shown. Voiding returns the booking to Ready without making a new sale. Old `bk_mark_billed` now needs a real number and a conversion. | `bk_conversion_report`, `bk_mark_billed`, `bk_bill_list` | release-test.sql (blank, forged, other-business, reused number), release-race-test.sh (two screens at once) |
| BK-08 | P0 | Permissions come from Central (Full / Add & edit / View own jobs); Settings shows your access and where people are managed. Every new server function checks the business and level; direct API calls from another business or a lower level are refused. | `bk_level` (existing), all new functions | release-test.sql §BK-08 |
| BK-09 | P1 | Hours, leave, buffers and time zone are saved on the server (already were); daylight-saving changeover days, a shift to midnight, and a booking keeping its time after the business's time zone changes are tested. | — | release-test.sql §BK-09 |
| BK-10 | P2 | Signed in, only finished screens open (demo booking page, integrations, reports, permissions matrix, staff phone mock-ups are unreachable). | app.js router | e2e "#public … shows the real overview" |
| BK-11 | P0 | Everything from the address bar is checked against its expected shape before use; ids in buttons are checked; the toast buttons that put a customer's name into inline script are gone; names with quotes, markup and long Unicode render as text. | app.js `safeQuery`, `ID` | e2e "a crafted link puts no markup", "the name shows as text" |
| BK-12 | P1 | Remote changes while typing: no redraw, a "Show changes" bar; what's typed, the cursor and the scroll are kept. Offline and failed refresh (20 s limit) say so with the last good time and Try again; the first load has Try again too. Saves always go to the server (no duplicates). | app.js `refresh`, `bar`, `route(keep)` | bookings-refresh-test.js |
| BK-13 | P1 | Business currency (FJD / AUD / NZD / USD) on the page, the office screens and conversions; 16 px boxes; long names wrap with no sideways scroll; Australian English. | live.js `money`, app.css | e2e phone checks; bookings-form-test.js |

## Test commands and results (30 Nov 2026, local PostgreSQL 16 + fake REST server, made-up data)

```
psql -d t_bk -f test/bookings-engine-test.sql      -> ALL BOOKINGS ENGINE TESTS PASSED
sh test/bookings-race-test.sh                       -> BOOKINGS RACE TEST PASSED
psql -d t_rel -f test/bookings-release-test.sql    -> ALL RELEASE TESTS PASSED
sh test/bookings-release-race-test.sh               -> BOOKINGS RELEASE RACE TESTS PASSED
psql -f test/security-test.sql / rules-test.sql / sign-test.sql / person-codes-test.sql -> all PASSED
node test/bookings-{live,phone,pick,needs,form,refresh,release-e2e}-test.js -> all passed
node test/booking-page-test.js                      -> ALL BOOKING PAGE CHECKS PASSED
desktop: node --test test/bookings-handoff.test.js  -> 4 pass
riyeser: pytest tests/test_booking_handoff.py       -> 5 passed
```
Whole-suite runs: Central 483 pass / 9 fail and riyeser 96 failing tests: the same failures happen without these
changes (this machine's PDF and SQLite test stubs), none are new.

## Limitations (accepted or open)

- **Emails aren't sent**: no provider is connected. They're queued and shown as "waiting to send" (never as sent).
- **Real Safari / iPhone** not tested here (Chromium only). Please check on a phone after publishing.
- **POS draft lines**: POS sells products only, so a held sale gets the service's product when its POS code matches
  one; otherwise the cashier adds it (the agreed amount is on the sale's note). Invoices puts the exact line and amount.
- **Payment state** is reported for POS (paid at the till) and Invoices (unpaid / part paid / paid when the page is
  opened); there's no background check while nobody opens the From Bookings tab.
- Rate limits use the visitor's address from the proxy headers; check on staging with a spoofed X-Forwarded-For.

## Deployment checklist (owner presses; nothing before the OK)

1. Back up the database (Supabase dashboard → Database → Backups), or note the time for point-in-time restore.
2. **update-team-database** with ref `feat/bookings-release` (one transaction; safe to run again; tested twice on a
   database with data).
3. Merge `feat/bookings-release` into `module/desk-assistant`, then **publish-website** (layout combined).
4. Check: Settings → Booking page → Save (Unpublished), Publish, open the link on a phone, book, cancel from the link.
5. Release Central (relay) and POS / Invoices (From Bookings tab) with **publish-release**; check one Convert to Sale
   end to end on the PC.

## Rollback

- Website: re-run publish-website from the previous commit of `module/desk-assistant` (5032b67).
- Database: the new parts are additive (new columns with defaults, new tables, new functions). To switch the public
  page off without a rollback: Unpublish (or `update booking_pages set enabled = false`). `bk_mark_billed` and
  `bk_bill_list` were replaced: re-running the previous team-chat.sql restores them. Full restore: the backup in step 1.
- Programs: the previous Central and POS / Invoices installers stay downloadable; the From Bookings tab only reads
  files Central writes, so an older Central simply means an empty tab.
