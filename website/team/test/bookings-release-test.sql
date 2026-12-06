-- Riyeser Bookings release fixes (handover BK-01 … BK-13, 30 Nov 2026): what the database must prove.
--  BK-08 permissions and other businesses · BK-01 publish / unpublish · BK-02 the public page books on the same engine
--  (one booking per time, expired times, contact checks, nothing private shown) · BK-04 instant and request modes,
--  requests holding and running out, the customer's own link, cancelling before and after the cut-off · BK-05 one
--  email per change, never shown as sent · BK-06/07 Convert to Sale: one active conversion, blank, forged and other-
--  business numbers refused, closing a draft isn't billing, void back to ready.
-- Run on an empty PostgreSQL 16 database after test/supabase-stub.sql and ../team-chat.sql. Ends with ALL RELEASE TESTS PASSED.
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', coalesce(u, ''), false);
  perform set_config('request.jwt.claims', case when u is null then '{}' else json_build_object('sub', u, 'aal', 'aal2')::text end, false); end $$;
create function pg_temp.refused(sql text, why text, code text default null) returns void language plpgsql as $$
declare h text; begin
  begin execute sql; exception when others then get stacked diagnostics h = pg_exception_hint;
    if code is not null and h is distinct from code then raise exception 'refused with % (wanted %): % [%]', h, code, why, sqlerrm; end if; return; end;
  raise exception 'should have been refused: %', why; end $$;
-- a public answer that's a refusal with this code
create function pg_temp.pub_err(j json, code text, why text) returns void language plpgsql as $$ begin
  if j -> 'error' is null or j -> 'error' ->> 'code' is distinct from code then raise exception 'wanted % for %, got %', code, why, j; end if; end $$;
create function pg_temp.ok(c boolean, why text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FAILED: %', why; end if; end $$;
grant execute on function pg_temp.as_user(text), pg_temp.refused(text, text, text), pg_temp.pub_err(json, text, text), pg_temp.ok(boolean, text) to anon, authenticated;

-- Alex owns Test Plumbing (Full); Sam (Add & edit) and Kim (View: own jobs) join; Lee owns Other Cafe
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_team('Test Plumbing', 'Alex Owner') as ws \gset
select invite_code as code from public.workspaces where id = :'ws' \gset
select pg_temp.as_user('22222222-2222-2222-2222-222222222222'); select public.test_join(:'code', 'Sam Tech');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333'); select public.test_join(:'code', 'Kim View');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444'); select public.create_team('Other Cafe', 'Lee') as other \gset
reset role;
update public.members set levels = '{"bookings": 1}' where workspace_id = :'ws' and user_id = '33333333-3333-3333-3333-333333333333';
update public.workspaces set status = 'active' where id in (:'ws', :'other');
set role authenticated;

-- set up: Fiji time, Sam works every day 08:00-17:00, a call-out (at the customer's) and an in-house consult
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.bk_location_save(:'ws', '{"name": "Main", "timezone": "Pacific/Fiji"}');
select public.bk_resource_save(:'ws', '{"name": "Sam Tech", "user_id": "22222222-2222-2222-2222-222222222222", "hours": [
  {"weekday": 0, "starts": "08:00", "ends": "17:00"}, {"weekday": 1, "starts": "08:00", "ends": "17:00"}, {"weekday": 2, "starts": "08:00", "ends": "17:00"},
  {"weekday": 3, "starts": "08:00", "ends": "17:00"}, {"weekday": 4, "starts": "08:00", "ends": "17:00"}, {"weekday": 5, "starts": "08:00", "ends": "17:00"},
  {"weekday": 6, "starts": "08:00", "ends": "17:00"}]}') as sam \gset
select public.bk_service_save(:'ws', '{"name": "Plumbing call-out", "minutes": 60, "at_customer": true, "price_cents": 15000}') as callout \gset
select public.bk_service_save(:'ws', '{"name": "Consult", "minutes": 30, "price_cents": 0}') as consult \gset
-- a day 3 days ahead (Fiji), 10:00 and 10:30 local
-- times are matched on local_start (the business's own clock), so the test gives the same answer in any time zone
select ((now() at time zone 'Pacific/Fiji')::date + 3)::text as d3 \gset
select (:'d3' || ' 10:00')::timestamp at time zone 'Pacific/Fiji' as t10 \gset
select (:'d3' || ' 10:30')::timestamp at time zone 'Pacific/Fiji' as t1030 \gset

-- ================================================================ BK-08: who may do what
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');   -- Sam: Add & edit
select pg_temp.refused(format('select public.bk_page_save(%L, %L)', :'ws', '{"enabled": true}'), 'Add & edit publishing the page', 'forbidden');
select pg_temp.refused(format('select public.bk_page_get(%L)', :'ws'), 'Add & edit reading page settings', 'forbidden');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');   -- Lee: another business
select pg_temp.refused(format('select public.bk_page_save(%L, %L)', :'ws', '{"slug": "stolen-page"}'), 'another business changing the page', 'forbidden');
select pg_temp.refused(format('select public.bk_conversions_waiting(%L, %L)', :'ws', 'pos'), 'another business reading the POS list', 'forbidden');
select pg_temp.refused(format('select public.bk_bill_list(%L)', :'ws'), 'another business reading the billing list', 'forbidden');
select pg_temp.refused('select count(*) from public.bk_conversions', 'reading conversions directly');
select pg_temp.ok((select count(*) from public.bk_customers) = 0 and (select count(*) from public.bk_bookings) = 0, 'another business sees no customers or bookings');

-- ================================================================ BK-01: publish / unpublish
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.bk_page_save(:'ws', '{"slug": "Test Plumbing Suva!", "confirm_mode": "instant", "cancel_hours": 24, "currency": "FJD", "notice_minutes": 60}') as pg \gset
select pg_temp.ok(:'pg'::json ->> 'slug' = 'test-plumbing-suva' and :'pg'::json ->> 'state' = 'unpublished' and :'pg'::json ->> 'currency' = 'FJD', 'saved as an unpublished draft: ' || :'pg');
select pg_temp.refused(format('select public.bk_page_save(%L, %L)', :'ws', '{"cancel_hours": -1}'), 'a negative cut-off', 'invalid');
select pg_temp.refused(format('select public.bk_page_save(%L, %L)', :'ws', '{"currency": "EUR"}'), 'a currency it doesn''t do', 'invalid');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.bk_page_save(%L, %L)', :'other', '{"slug": "test-plumbing-suva"}'), 'taking another business''s address', 'invalid');
-- not published: the page takes nothing
set role anon; select pg_temp.as_user(null);
select pg_temp.pub_err(public.bk_public_page('test-plumbing-suva'), 'page_not_found', 'an unpublished page');
select pg_temp.pub_err(public.bk_public_book('test-plumbing-suva', format('{"service": "%s", "start": "%s", "customer": {"name": "X", "phone": "123456"}, "address": "1 Rd"}', :'callout', :'t10')::jsonb, 'unpub-0001'), 'page_not_found', 'booking an unpublished page');
set role authenticated;
-- a business with no staff hours can't publish
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select public.bk_service_save(:'other', '{"name": "Coffee", "minutes": 15}');
select pg_temp.refused(format('select public.bk_page_save(%L, %L)', :'other', '{"slug": "other-cafe", "enabled": true}'), 'publishing with nobody to do the work', 'invalid');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.bk_page_save(:'ws', '{"enabled": true}') ->> 'state' = 'live' as live \gset
select pg_temp.ok(:'live', 'published');

-- ================================================================ BK-02: the public page
set role anon; select pg_temp.as_user(null);
select public.bk_public_page('test-plumbing-suva') as pp \gset
select pg_temp.ok((:'pp'::json ->> 'engine')::boolean and :'pp'::json ->> 'name' = 'Test Plumbing' and :'pp'::json ->> 'mode' = 'instant', 'the page: ' || left(:'pp', 300));
select pg_temp.ok(json_array_length(:'pp'::json -> 'services') = 2 and :'pp'::json -> 'services' -> 1 ->> 'price' = '150.00' and :'pp'::json -> 'services' -> 1 ->> 'currency' = 'FJD', 'services with FJD prices');
select pg_temp.ok(:'pp'::json -> 'staff' -> 0 ->> 'name' = 'Sam' and :'pp'::text !~ '2222' and :'pp'::text !~ 'Kim', 'first names only, no Riyeser ids');
select pg_temp.pub_err(public.bk_public_page('no-such-page'), 'page_not_found', 'an address nobody has');
select pg_temp.pub_err(public.bk_public_page('<script>'), 'page_not_found', 'a crafted address');
select public.bk_public_slots('test-plumbing-suva', :'callout', :'d3', 1) as sl \gset
select pg_temp.ok(:'sl'::text ~ ('"local_start": "' || :'d3' || 'T10:00"') and :'sl'::text ~ ('"local_start": "' || :'d3' || 'T08:00"') and :'sl'::text !~ ('"local_start": "' || :'d3' || 'T16:15"'), 'free times inside working hours: ' || left(:'sl', 200));
select pg_temp.refused('select count(*) from public.bk_bookings', 'the public reading bookings');
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "%s"}', :'callout', :'t10')), 'the public using the office booking');
-- checks: name or business, phone or email, a good email, an address for a call-out
select public.bk_public_book('test-plumbing-suva', format('{"service": "%s", "start": "%s", "customer": {"email": "bad@"}}', :'callout', :'t10')::jsonb, 'bad-0000001') as bad \gset
select pg_temp.pub_err(:'bad'::json, 'invalid_payload', 'bad details');
select pg_temp.ok(:'bad'::text ~ 'customer.name' and :'bad'::text ~ 'customer.email' and :'bad'::text ~ '"address"', 'each problem named: ' || :'bad');
-- a business name alone is enough; booked straight away (instant)
select public.bk_public_book('test-plumbing-suva', format('{"service": "%s", "start": "%s", "customer": {"company": "Food Villa", "email": "orders@foodvilla.example", "phone": "+679 700 0000"}, "address": "12 Queens Rd, Nadi"}', :'callout', :'t10')::jsonb, 'pub-key-0001') as b1 \gset
select pg_temp.ok(:'b1'::json -> 'result' ->> 'state' = 'confirmed' and :'b1'::json -> 'result' ->> 'reference' ~ '^BK-', 'booked: ' || :'b1');
select :'b1'::json -> 'result' ->> 'manage' as tok1, :'b1'::json ->> 'id' as b1id \gset
-- the same key again: the same answer, not a second booking
select pg_temp.ok(public.bk_public_book('test-plumbing-suva', format('{"service": "%s", "start": "%s", "customer": {"company": "Food Villa", "email": "orders@foodvilla.example", "phone": "+679 700 0000"}, "address": "12 Queens Rd, Nadi"}', :'callout', :'t10')::jsonb, 'pub-key-0001') ->> 'id' = :'b1id', 'a retry gives the same booking');
-- the time is gone for the next customer; the times list no longer offers it
select public.bk_public_book('test-plumbing-suva', format('{"service": "%s", "start": "%s", "customer": {"name": "Second", "phone": "+679 111 1111"}, "address": "1 Rd"}', :'callout', :'t10')::jsonb, 'pub-key-0002') as b2 \gset
select pg_temp.pub_err(:'b2'::json, 'slot_not_available', 'the same time twice');
select pg_temp.ok(public.bk_public_slots('test-plumbing-suva', :'callout', :'d3', 1)::text !~ ('"local_start": "' || :'d3' || 'T10:00"'), 'a booked time leaves the list');
-- too soon (inside the hour's notice) can't be booked online
select pg_temp.pub_err(public.bk_public_book('test-plumbing-suva', format('{"service": "%s", "start": "%s", "customer": {"name": "Soon", "phone": "+679 222 2222"}, "address": "1 Rd"}', :'callout', now() + interval '10 minutes')::jsonb, 'pub-key-0003'), 'slot_not_available', 'inside the notice time');

-- ================================================================ BK-04: the customer's own link and cancelling
select public.bk_public_manage(:'tok1') as m1 \gset
select pg_temp.ok(:'m1'::json ->> 'state' = 'confirmed' and (:'m1'::json ->> 'can_cancel')::boolean and :'m1'::text !~ 'foodvilla', 'their booking (no contact details echoed): ' || :'m1');
select pg_temp.pub_err(public.bk_public_manage(repeat('a', 48)), 'not_found', 'a made-up link');
select pg_temp.pub_err(public.bk_public_manage('x'' or 1=1 --'), 'not_found', 'a crafted link');
select pg_temp.ok((public.bk_public_cancel(:'tok1') ->> 'state') = 'cancelled', 'cancelled online before the cut-off');
select pg_temp.ok(public.bk_public_slots('test-plumbing-suva', :'callout', :'d3', 1)::text ~ ('"local_start": "' || :'d3' || 'T10:00"'), 'cancelling frees the time');
-- after the cut-off: refused online
reset role;
update public.booking_pages set cancel_hours = 240 where workspace_id = :'ws';
set role anon;
select public.bk_public_book('test-plumbing-suva', format('{"service": "%s", "start": "%s", "customer": {"name": "Late Larry", "phone": "+679 333 3333"}, "address": "3 Rd"}', :'callout', :'t10')::jsonb, 'pub-key-0004') -> 'result' ->> 'manage' as tok2 \gset
select pg_temp.pub_err(public.bk_public_cancel(:'tok2'), 'too_late', 'inside the cancellation cut-off');
select pg_temp.ok(public.bk_public_manage(:'tok2') ->> 'state' = 'confirmed', 'a late cancel leaves it booked');
-- request mode: pending holds the time; not confirmed in time, it's let go
reset role;
update public.booking_pages set confirm_mode = 'request', cancel_hours = 24 where workspace_id = :'ws';
set role anon;
select public.bk_public_book('test-plumbing-suva', format('{"service": "%s", "start": "%s", "customer": {"name": "Rita Request", "email": "rita@example.test"}}', :'consult', (:'d3' || ' 14:00')::timestamp at time zone 'Pacific/Fiji')::jsonb, 'pub-key-0005') as r1 \gset
select pg_temp.ok(:'r1'::json -> 'result' ->> 'state' = 'pending', 'request mode: pending');
select pg_temp.ok(public.bk_public_slots('test-plumbing-suva', :'consult', :'d3', 1)::text !~ ('"local_start": "' || :'d3' || 'T14:00"'), 'a request holds its time');
reset role;
update public.bk_bookings set request_expires = now() - interval '1 minute' where id = (:'r1'::json ->> 'id')::uuid;
set role anon;
select pg_temp.ok(public.bk_public_slots('test-plumbing-suva', :'consult', :'d3', 1)::text ~ ('"local_start": "' || :'d3' || 'T14:00"'), 'an expired request frees its time');
select pg_temp.ok(public.bk_public_manage(:'r1'::json -> 'result' ->> 'manage') ->> 'state' = 'cancelled', 'the customer sees it was let go');
-- a request confirmed by the office doesn't run out
select public.bk_public_book('test-plumbing-suva', format('{"service": "%s", "start": "%s", "customer": {"name": "Cara Confirm", "email": "cara@example.test"}}', :'consult', (:'d3' || ' 15:00')::timestamp at time zone 'Pacific/Fiji')::jsonb, 'pub-key-0006') ->> 'id' as r2 \gset
set role authenticated; select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.bk_set_status(:'r2', 'confirmed');
reset role;
select pg_temp.ok((select request_expires is null and status = 'confirmed' from public.bk_bookings where id = :'r2'), 'confirmed: no longer runs out');

-- ================================================================ BK-05: emails (one per change, never "sent" by itself)
select pg_temp.ok((select count(*) from public.email_outbox where bk_booking_id = :'r2' and template = 'booking.request') = 1, 'request received email');
select pg_temp.ok((select count(*) from public.email_outbox where bk_booking_id = :'r2' and template = 'booking.confirmed') = 1, 'confirmed email');
select pg_temp.ok((select count(*) from public.email_outbox where bk_booking_id = (:'r1'::json ->> 'id')::uuid and template = 'booking.cancelled') = 1, 'let-go email');
select pg_temp.ok((select bool_and(status = 'queued') from public.email_outbox where bk_booking_id is not null), 'queued, not claimed as sent');
select pg_temp.ok((select bool_and(body_text ~ 'Powered by Riyeser' and body_html ~ 'Powered by' and body_html ~ 'Test Plumbing' and body_html !~ 'Riyeser Support') from public.email_outbox where bk_booking_id is not null), 'from the business, with Powered by Riyeser');
select pg_temp.ok((select body_text ~ 'Pacific/Fiji|Pacific Fiji' and body_text ~ 'ctz=Pacific/Fiji' from public.email_outbox where bk_booking_id = :'r2' and template = 'booking.confirmed'), 'the time zone in the email and calendar link');
insert into public.bk_outbox (workspace_id, event, booking_id, payload) values (:'ws', 'booking.confirmed', :'r2', '{}');
select pg_temp.ok((select count(*) from public.email_outbox where bk_booking_id = :'r2' and template = 'booking.confirmed') = 1, 'the same change twice: one email');

-- ================================================================ BK-06 / BK-07: Convert to Sale
set role authenticated; select pg_temp.as_user('22222222-2222-2222-2222-222222222222');   -- Sam books in the office
select public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "%s", "customer": {"name": "James Wilson", "email": "james@example.test"}, "site_address": "4 Rd"}', :'callout', (:'d3' || ' 12:00')::timestamp at time zone 'Pacific/Fiji')::jsonb) ->> 'id' as job \gset
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');   -- Kim (View) can't convert
select pg_temp.refused(format('select public.bk_convert(%L, %L, %L, %s, %L)', :'job', 'pos', 'Call-out', 15000, 'kim-key-0001'), 'View converting', 'forbidden');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.bk_convert(%L, %L, %L, %s, %L)', :'job', 'pos', 'Call-out', 15000, 'lee-key-0001'), 'another business converting', 'forbidden');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.bk_convert(:'job', 'pos', 'Plumbing call-out', null, 'conv-key-0001') as c1 \gset
select pg_temp.ok(:'c1'::json ->> 'state' = 'requested' and :'c1'::json ->> 'amount_cents' is null and :'c1'::json ->> 'currency' = 'FJD', 'blank amount stays unpriced: ' || :'c1');
select :'c1'::json ->> 'id' as c1id \gset
select pg_temp.ok(public.bk_convert(:'job', 'pos', 'Plumbing call-out', null, 'conv-key-0002') ->> 'id' = :'c1id', 'pressed again: the same conversion');
select pg_temp.refused(format('select public.bk_convert(%L, %L, %L, %s, %L)', :'job', 'invoices', 'Call-out', 0, 'conv-key-0003'), 'sent to Invoices as well', 'already');
select pg_temp.ok(json_array_length(public.bk_conversions_waiting(:'ws', 'pos')) = 1 and json_array_length(public.bk_conversions_waiting(:'ws', 'invoices')) = 0, 'waiting for POS only');
select pg_temp.ok((select bill_state from public.bk_bookings where id = :'job') <> 'billed', 'converting isn''t billing');
select pg_temp.refused(format('select public.bk_conversion_report(%L, %L, %L)', :'c1id', 'draft', ''), 'a draft with no number', 'invalid');
select public.bk_conversion_report(:'c1id', 'draft', 'POS-DRAFT-7');
select pg_temp.ok((select bill_state from public.bk_bookings where id = :'job') <> 'billed', 'a draft isn''t billed');
select pg_temp.refused(format('select public.bk_conversion_report(%L, %L, %L)', :'c1id', 'billed', '   '), 'billed with a blank number', 'invalid');
select pg_temp.refused(format('select public.bk_conversion_report(%L, %L, %L)', :'c1id', 'billed', '<img src=x>'), 'billed with a forged number', 'invalid');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.bk_conversion_report(%L, %L, %L)', :'c1id', 'billed', 'S-1'), 'another business marking it billed', 'forbidden');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
-- closing the draft: back to ready, not billed; converting again works
select public.bk_conversion_report(:'c1id', 'closed');
select pg_temp.ok((select bill_state from public.bk_bookings where id = :'job') <> 'billed', 'closing a draft doesn''t bill');
select public.bk_convert(:'job', 'invoices', 'Plumbing call-out', 0, 'conv-key-0004') as c2 \gset
select pg_temp.ok(:'c2'::json ->> 'amount_cents' = '0' and :'c2'::json ->> 'destination' = 'invoices', 'zero is an explicit zero');
select :'c2'::json ->> 'id' as c2id \gset
select public.bk_conversion_report(:'c2id', 'billed', 'INV-0042', 'unpaid');
select pg_temp.ok((select bill_state = 'billed' and billed_ref = 'INV-0042' from public.bk_bookings where id = :'job'), 'billed with the invoice''s own number');
select pg_temp.ok(public.bk_conversion_report(:'c2id', 'billed', 'INV-0042') ->> 'state' = 'billed', 'the same answer twice is fine');
select pg_temp.refused(format('select public.bk_conversion_report(%L, %L, %L)', :'c2id', 'billed', 'INV-0043'), 'a different number later', 'already');
select pg_temp.refused(format('select public.bk_convert(%L, %L, %L, %s, %L)', :'job', 'pos', 'Again', 100, 'conv-key-0005'), 'converting a billed booking', 'already');
select public.bk_conversion_report(:'c2id', 'payment', null, 'paid') ->> 'payment' = 'paid' as paid \gset
select pg_temp.ok(:'paid', 'paid status from the receiving program');
-- one number can't bill two bookings
select public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "%s", "customer": {"name": "Other Job"}, "site_address": "5 Rd"}', :'callout', (:'d3' || ' 16:00')::timestamp at time zone 'Pacific/Fiji')::jsonb) ->> 'id' as job2 \gset
select public.bk_convert(:'job2', 'invoices', 'Call-out', 15000, 'conv-key-0006') ->> 'id' as c3id \gset
select pg_temp.refused(format('select public.bk_conversion_report(%L, %L, %L)', :'c3id', 'billed', 'INV-0042'), 'the same invoice number on another booking', 'invalid');
-- voided there: back to ready (Bookings doesn't make a new sale by itself)
select public.bk_conversion_report(:'c2id', 'voided', null, 'refunded');
select pg_temp.ok((select bill_state <> 'billed' and billed_ref is null from public.bk_bookings where id = :'job'), 'voided: not billed any more');
select pg_temp.ok(public.bk_conversions_of(:'job')::text !~ '"state" : "(requested|draft)"' and json_array_length(public.bk_conversions_of(:'job')) = 2, 'no new sale made by itself');
-- cancelled without a fee: nothing to charge; with a fee: can be converted
select public.bk_cancel(:'job2', (select version from public.bk_bookings where id = :'job2'), 'Customer away', false);
select pg_temp.ok(public.bk_conversions_of(:'job2') -> 0 ->> 'state' = 'requested', 'its waiting conversion is still there (close it in Invoices)');
select public.bk_conversion_cancel(:'c3id');
select pg_temp.refused(format('select public.bk_convert(%L, %L, %L, %s, %L)', :'job2', 'pos', 'Fee', 5000, 'conv-key-0007'), 'converting a cancel without a fee', 'invalid');

-- ================================================================ BK-09: time zones, daylight saving, midnight
-- Other Cafe is in Adelaide (daylight saving: +10:30 in summer, +9:30 in winter). Staff work 09:00-17:00 on Sundays and
-- 20:00-midnight on Saturdays. Free times are 09:00 local on both changeover Sundays; a late shift runs to midnight.
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select public.bk_location_save(:'other', '{"name": "Cafe", "timezone": "Australia/Adelaide"}');
select public.bk_resource_save(:'other', '{"name": "Lee", "user_id": "44444444-4444-4444-4444-444444444444", "hours": [
  {"weekday": 0, "starts": "09:00", "ends": "17:00"}, {"weekday": 6, "starts": "20:00", "ends": "00:00"}]}');
select id as coffee from public.bk_services where workspace_id = :'other' \gset
select public.bk_availability(:'other', :'coffee', '2027-04-04 00:00 Australia/Adelaide', '2027-04-04 23:59 Australia/Adelaide') as apr \gset
select public.bk_availability(:'other', :'coffee', '2027-10-03 00:00 Australia/Adelaide', '2027-10-03 23:59 Australia/Adelaide') as oct \gset
select pg_temp.ok(:'apr'::json -> 'slots' -> 0 ->> 'local_start' = '2027-04-04T09:00' and (:'apr'::json -> 'slots' -> 0 ->> 'start')::timestamptz = '2027-04-03 23:30:00+00', 'April changeover Sunday: 09:00 local is 23:30 UTC (+9:30): ' || left(:'apr', 160));
select pg_temp.ok(:'oct'::json -> 'slots' -> 0 ->> 'local_start' = '2027-10-03T09:00' and (:'oct'::json -> 'slots' -> 0 ->> 'start')::timestamptz = '2027-10-02 22:30:00+00', 'October changeover Sunday: 09:00 local is 22:30 UTC (+10:30)');
select public.bk_availability(:'other', :'coffee', '2027-04-10 00:00 Australia/Adelaide', '2027-04-11 02:00 Australia/Adelaide') as sat \gset
select pg_temp.ok(:'sat'::text ~ '"local_start" ?: ?"2027-04-10T23:45"' and :'sat'::text !~ '"local_start" ?: ?"2027-04-11T00:00"', 'a shift to midnight: the last start is 23:45');
-- a booking keeps its time when the business's time zone is changed later
select public.bk_book(:'other', format('{"service_id": "%s", "start_at": "2027-04-04T09:00:00+09:30", "customer": {"name": "Early Bird"}}', :'coffee')::jsonb) ->> 'id' as early \gset
select public.bk_location_save(:'other', format('{"id": "%s", "timezone": "Pacific/Fiji"}', (select id from public.bk_locations where workspace_id = :'other'))::jsonb);
select pg_temp.ok((select starts_at = '2027-04-03 23:30:00+00' and timezone = 'Australia/Adelaide' from public.bk_bookings where id = :'early'), 'an earlier booking keeps its time and time zone');

reset role;
select 'ALL RELEASE TESTS PASSED' as result;
