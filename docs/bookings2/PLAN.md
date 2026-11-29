# Riyeser Bookings 2.0: what exists, what changes, and how to go back

From the owner's "Riyeser Bookings 2.0 Complete Development Guide" (phases 1 to 5). Plain notes for whoever picks it up.

## What exists today (phase 1 inventory)
- **The Bookings program** (riyeser repo, `riyeser/views/bookings.py`, `jobsite.py`): bookings live in each PC's own
  company file (SQLite): `bookings` (visits), `booking_jobs` (the job and its price), `booking_resources`,
  `booking_services`, `booking_time`, `booking_materials`, `booking_checks`, `booking_photos`, `booking_signoffs`.
  Nothing is shared between PCs, so a time taken on one PC isn't taken on another (the owner's complaint).
- **Online bookings today** (`team-chat.sql`, "Online connections"): the sync PC publishes open times
  (`api_open_times`, `api_staff`, `api_booking_settings`); the booking page and API put requests in the post box
  (`api_inbox`); Riyeser Central brings them into the PC's file. The server never decides whether a time is free.
- **Money stays where it is**: invoices and POS sales stay in Accounting / Invoices / POS. Bookings only hands over the
  customer (the guide: no financial transaction from Bookings).

## The decision
For a business that is **online** (linked in Riyeser Central), the one calendar is on Riyeser's server
(`bk_*` tables in `team-chat.sql`). The office, staff phones, the booking page, the widget and the API all use it, so a
time taken anywhere is taken everywhere, live. **Riyeser Bookings used on its own** (not linked) keeps its own calendar
on the PC exactly as now.

## Done (phase 2: the engine), on branch `feat/bookings-engine`, not live
- Tables: locations (time zone), resources (staff, rooms, tables, vehicles, equipment; skills, capacity, working
  hours), services (minutes, buffers, travel, at the customer's address, price, what they need), leave and closures,
  customers, bookings, allocations, idempotency, outbox.
- Functions: `bk_book`, `bk_reschedule`, `bk_cancel`, `bk_set_status`, `bk_availability`, set-up (`bk_service_save`,
  `bk_resource_save`, `bk_location_save`, `bk_exception_add`). Any start minute; one transaction with the resources
  locked; half-open times; buffers and travel; capacity across overlaps; leave and closures; versions for moves;
  Idempotency-Key; "On my way" / "Arrived" only at the customer's address; outbox written with each change.
- Access: the person's Bookings level from Riyeser Central → People (Full: set up and override hours; Add & edit:
  book, move, cancel; View: their own schedule only). Another business can't see or touch anything.
- Tests: `website/team/test/bookings-engine-test.sql`, `bookings-race-test.sh` (two people, one last slot).

## Next
3. Screens on the shared calendar (day / week / month / agenda, resource columns, drag to move, My schedule on the
   phone), wired to the functions above; live updates (Supabase realtime on `bk_bookings`).
4. Emails after commit from `bk_outbox` (confirmation with an .ics "Add to calendar", updated on move, cancellation,
   reminder); hosted page, widget and API on `bk_availability` / `bk_book`; webhooks; "Open in POS / Invoicing"
   (customer only, single-use token).
5. Moving a business across: copy its PC bookings (future and recent past) into `bk_*` with `legacy_ref`, compare the
   counts and times, then switch that business on.

## Going back
- The PC's own bookings tables are never changed or deleted by the move; switching a business back to its PC calendar
  is one setting. New bookings made online in between can be exported back.
- The `bk_*` tables only add to the database; dropping them removes nothing else.
