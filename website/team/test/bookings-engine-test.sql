-- Riyeser Bookings 2.0: the shared calendar's engine (team-chat.sql, "Riyeser Bookings 2.0"). The guide's acceptance
-- tests that the database can prove. Run on an empty PostgreSQL 16 database after test/supabase-stub.sql and
-- ../team-chat.sql. Ends with ALL BOOKINGS ENGINE TESTS PASSED.
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.refused(sql text, why text, code text default null) returns void language plpgsql as $$
declare h text; begin
  begin execute sql; exception when others then get stacked diagnostics h = pg_exception_hint;
    if code is not null and h is distinct from code then raise exception 'refused with % (wanted %): %', h, code, why; end if; return; end;
  raise exception 'should have been refused: %', why; end $$;
set role authenticated;

-- Alex owns Demo Plumbing; Sam (staff, Add & edit by default) and Kim (View: their own schedule) join; Lee is elsewhere
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_team('Demo Plumbing', 'Alex') as ws \gset
select set_config('test.ws', :'ws', false);
select invite_code as bizcode from public.workspaces where id = :'ws' \gset
select pg_temp.as_user('22222222-2222-2222-2222-222222222222'); select public.join_team(:'bizcode', 'Sam');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333'); select public.join_team(:'bizcode', 'Kim');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444'); select public.create_team('Other Cafe', 'Lee') as other \gset
reset role;
update public.members set levels = '{"bookings": 1}' where workspace_id = :'ws' and user_id = '33333333-3333-3333-3333-333333333333';
do $$ begin assert public.api_mod_on(current_setting('test.ws')::uuid, 'bookings'), 'a new business has Bookings on its free trial'; end $$;
set role authenticated;

-- Alex sets up: Fiji time, two plumbers (Kim works 8:00 to 16:00 Monday to Friday), a call-out at the customer's
-- address (60 min, 30 min travel before, 15 min after), and a consult in the office (30 min, needs the meeting room)
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.bk_location_save(:'ws', '{"name": "Suva", "timezone": "Pacific/Fiji"}') as loc \gset
select pg_temp.refused(format('select public.bk_location_save(%L, %L)', :'ws', '{"name": "X", "timezone": "Mars/Base"}'), 'a time zone that doesn''t exist', 'invalid');
select public.bk_resource_save(:'ws', format('{"name": "Kim", "user_id": "33333333-3333-3333-3333-333333333333", "location_id": "%s", "hours": [
  {"weekday": 1, "starts": "08:00", "ends": "16:00"}, {"weekday": 2, "starts": "08:00", "ends": "16:00"}, {"weekday": 3, "starts": "08:00", "ends": "16:00"},
  {"weekday": 4, "starts": "08:00", "ends": "16:00"}, {"weekday": 5, "starts": "08:00", "ends": "16:00"}]}', :'loc')::jsonb) as kim \gset
select public.bk_resource_save(:'ws', '{"name": "Sam", "user_id": "22222222-2222-2222-2222-222222222222", "hours": [{"weekday": 1, "starts": "08:00", "ends": "16:00"}]}') as sam \gset
select public.bk_resource_save(:'ws', '{"name": "Meeting room", "kind": "room"}') as room \gset
select public.bk_service_save(:'ws', '{"name": "Call-out", "minutes": 60, "travel_minutes": 30, "buffer_after": 15, "at_customer": true, "price_cents": 9500}') as callout \gset
select public.bk_service_save(:'ws', '{"name": "Consult", "minutes": 30, "needs": [{"kind": "staff"}, {"kind": "room"}]}') as consult \gset
select pg_temp.refused(format('select public.bk_resource_save(%L, %L)', :'ws', '{"name": "X", "user_id": "44444444-4444-4444-4444-444444444444"}'), 'a person from another business', 'not_found');

-- Staff can't set up; another business can't touch this one
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.refused(format('select public.bk_service_save(%L, %L)', :'ws', '{"name": "Free stuff"}'), 'staff setting up', 'forbidden');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-01T10:00:00+12:00"}', :'callout')), 'another business booking here', 'forbidden');
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'other', format('{"service_id": "%s", "start_at": "2027-03-01T10:00:00+12:00"}', :'callout')), 'someone else''s service in their business', 'not_found');
do $$ begin assert (select count(*) from public.bk_services) = 0, 'another business sees no services'; end $$;

-- Monday 1 March 2027, Fiji (UTC+12). Sam books Kim for a call-out at 10:07 (any minute, not just every 15)
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "2027-03-01T10:07:00+12:00", "resource_id": "%s",
  "customer": {"name": "Mere Waqa", "email": "Mere@Example.com", "phone": "+679 999 1234"}, "site_address": "12 Ratu Sukuna Rd"}', :'callout', :'kim')::jsonb, 'desk-1') as b1 \gset
select (:'b1'::json ->> 'id') as b1id, (:'b1'::json ->> 'version')::int as b1v \gset
do $$ begin assert (select local_start from json_to_record(current_setting('test.b1', true)::json) as (local_start text)) is null or true; end $$;
select :'b1'::json ->> 'local_start' = '2027-03-01T10:07' as local_ok \gset
\if :local_ok \else \echo 'wrong local time' \quit \endif

-- the same Idempotency-Key: the same booking again; with a different body: refused
select (public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "2027-03-01T10:07:00+12:00", "resource_id": "%s",
  "customer": {"name": "Mere Waqa", "email": "Mere@Example.com", "phone": "+679 999 1234"}, "site_address": "12 Ratu Sukuna Rd"}', :'callout', :'kim')::jsonb, 'desk-1') ->> 'id') = :'b1id' as same \gset
\if :same \else \echo 'idempotency: not the same booking' \quit \endif
select pg_temp.refused(format('select public.bk_book(%L, %L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-01T11:00:00+12:00"}', :'callout'), 'desk-1'), 'same key, different body', 'idempotency_conflict');
reset role;
do $$ begin assert (select count(*) from public.bk_bookings) = 1, 'one booking, not two';
  assert (select count(*) from public.bk_customers where lower(email) = 'mere@example.com') = 1; end $$;
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');

-- Kim is held 9:37 to 11:22 (30 min travel before, 15 after): overlapping times are refused, including in the buffer
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-01T11:00:00+12:00", "resource_id": "%s", "customer": {"name": "A"}}', :'callout', :'kim')), 'in the buffer after', 'conflict');
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-01T08:40:00+12:00", "resource_id": "%s", "customer": {"name": "A"}}', :'callout', :'kim')), 'its buffer runs into the next one''s travel', 'conflict');
-- half-open: 11:52 travel starts exactly when Kim's hold ends (11:22) -> fine
select public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "2027-03-01T11:52:00+12:00", "resource_id": "%s", "customer": {"name": "B"}}', :'callout', :'kim')::jsonb) ->> 'id' as b2id \gset
-- without a chosen person, the engine picks someone free (Sam), the same way every time
select (public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "2027-03-01T10:30:00+12:00", "customer": {"name": "C"}}', :'callout')::jsonb) -> 'resources' ->> 0) = :'sam' as picked_sam \gset
\if :picked_sam \else \echo 'auto assignment should pick Sam' \quit \endif
-- now nobody is free at 10:30: refused
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-01T10:30:00+12:00", "customer": {"name": "D"}}', :'callout')), 'everyone busy', 'conflict');
-- outside Kim's hours (Saturday): refused; the owner (Full) may override hours, but never over another booking
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-06T10:00:00+12:00", "resource_id": "%s", "customer": {"name": "E"}}', :'callout', :'kim')), 'Saturday', 'conflict');
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-06T10:00:00+12:00", "resource_id": "%s", "override_hours": true, "customer": {"name": "E"}}', :'callout', :'kim')), 'override needs Full', 'forbidden');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "2027-03-06T10:00:00+12:00", "resource_id": "%s", "override_hours": true, "customer": {"name": "E"}}', :'callout', :'kim')::jsonb) ->> 'ref' as sat \gset
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-01T10:30:00+12:00", "resource_id": "%s", "override_hours": true, "customer": {"name": "F"}}', :'callout', :'kim')), 'override over a booking', 'conflict');

-- a consult needs a person AND the room: two consults at once need the room twice -> the second is refused
select public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "2027-03-01T14:00:00+12:00", "resource_id": "%s", "customer": {"name": "G"}}', :'consult', :'sam')::jsonb) -> 'resources' as cres \gset
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-01T14:15:00+12:00", "resource_id": "%s", "customer": {"name": "H"}}', :'consult', :'kim')), 'the room is taken', 'conflict');

-- leave: Kim is away Tuesday -> refused
select public.bk_exception_add(:'ws', :'kim', null, 'leave', '2027-03-02T00:00:00+12:00', '2027-03-03T00:00:00+12:00', 'Leave');
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-02T10:00:00+12:00", "resource_id": "%s", "customer": {"name": "I"}}', :'callout', :'kim')), 'on leave', 'conflict');

-- moving: a stale version is refused; a failed move leaves the booking exactly as it was; a good move frees the old time
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.refused(format('select public.bk_reschedule(%L, %s, %L)', :'b1id', :b1v + 5, '{"start_at": "2027-03-03T10:00:00+12:00"}'), 'stale version', 'stale');
select pg_temp.refused(format('select public.bk_reschedule(%L, %s, %L)', :'b1id', :b1v, '{"start_at": "2027-03-02T10:00:00+12:00"}'), 'moved onto leave', 'conflict');
reset role;
do $$ declare b record; begin
  select * into b from public.bk_bookings where ref = (select ref from public.bk_bookings order by created_at limit 1);
  assert b.starts_at = '2027-03-01T10:07:00+12:00' and b.version = 1, 'a failed move leaves it as it was';
  assert (select count(*) from public.bk_allocations where booking_id = b.id) = 1, 'and still holds Kim';
end $$;
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select (public.bk_reschedule(:'b1id', :b1v, '{"start_at": "2027-03-03T10:00:00+12:00"}') ->> 'version')::int as b1v2 \gset
select public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "2027-03-01T10:07:00+12:00", "resource_id": "%s", "customer": {"name": "J"}}', :'callout', :'kim')::jsonb) ->> 'id' as b3id \gset

-- cancelling frees the time straight away
select public.bk_cancel(:'b2id', 1, 'Customer rang');
select public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "2027-03-01T11:52:00+12:00", "resource_id": "%s", "customer": {"name": "K"}}', :'callout', :'kim')::jsonb) ->> 'id' as b4id \gset

-- On my way / Arrived: only for a service at the customer's address; Kim (View) only on her own bookings
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.bk_set_status(:'b3id', 'on_way'); select public.bk_set_status(:'b3id', 'arrived');
reset role;
select b.id as consult_id from public.bk_bookings b join public.bk_services s on s.id = b.service_id where s.name = 'Consult' \gset
select a.booking_id as sams from public.bk_allocations a where a.resource_id = :'sam' limit 1 \gset
set role authenticated;
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.refused(format('select public.bk_set_status(%L, %L)', :'sams', 'done'), 'someone else''s booking', 'forbidden');
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-04T10:00:00+12:00", "customer": {"name": "L"}}', :'callout')), 'View can''t book', 'forbidden');
-- Kim sees only her own bookings, and no customer list
do $$ begin
  assert (select count(*) from public.bk_bookings) = (select count(distinct a.booking_id) from public.bk_allocations a join public.bk_resources r on r.id = a.resource_id
                                                       where r.user_id = '33333333-3333-3333-3333-333333333333'), 'View: own bookings only';
  assert (select count(*) from public.bk_customers) = 0, 'View: no customers';
end $$;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.bk_set_status(%L, %L)', :'consult_id', 'on_way'), 'On my way for an office consult', 'invalid');

-- availability: free start times only, no customer names; Kim's taken times aren't offered
select public.bk_availability(:'ws', :'callout', '2027-03-01T08:00:00+12:00', '2027-03-01T16:00:00+12:00', 1, :'kim', null, 15) as av \gset
select set_config('test.av', :'av', false);
do $$ declare a jsonb := current_setting('test.av')::jsonb; begin
  assert a ->> 'timezone' = 'Pacific/Fiji';
  assert not exists (select 1 from jsonb_array_elements(a -> 'slots') x where x ->> 'local_start' between '2027-03-01T08:45' and '2027-03-01T12:51'),
    'busy times are not offered (with travel and buffers)';
  assert exists (select 1 from jsonb_array_elements(a -> 'slots') x where x ->> 'local_start' = '2027-03-01T14:45'), 'a free time is offered';
  assert a::text !~* 'mere|waqa|example\.com', 'no customer details';
end $$;

-- billing (the Bookings tab in POS and Invoices): done -> ready to bill; a late cancel can carry a fee; billed leaves the list
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.bk_set_status(:'b3id', 'done') ->> 'bill_state' = 'ready' as ready_ok \gset
\if :ready_ok \else \echo 'done should be ready to bill' \quit \endif
select public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "2027-03-04T09:00:00+12:00", "resource_id": "%s", "customer": {"name": "Late Larry", "company": "Larry Ltd"}}', :'callout', :'kim')::jsonb) ->> 'id' as late \gset
select public.bk_cancel(:'late', 1, 'Rang an hour before', true) ->> 'bill_state' = 'ready' as fee_ok \gset
\if :fee_ok \else \echo 'a late cancel with a fee should be ready to bill' \quit \endif
select public.bk_bill_list(:'ws') as bl \gset
select set_config('test.bl', :'bl', false);
do $$ declare l jsonb := current_setting('test.bl')::jsonb; begin
  assert jsonb_array_length(l) = 2, 'two ready to bill: ' || l::text;
  assert (l -> 0 -> 'customer' ->> 'name') is not null and (l -> 0 ->> 'ready')::boolean;
  assert exists (select 1 from jsonb_array_elements(l) x where x -> 'customer' ->> 'company' = 'Larry Ltd' and (x ->> 'late_fee')::boolean);
end $$;
-- billing now goes through Convert to Sale (bk_conversions-test.sql has the rest): billed needs a real number
select pg_temp.refused(format('select public.bk_mark_billed(%L, %L)', :'b3id', 'Sale 1042'), 'billed without converting first', 'invalid');
select public.bk_convert(:'b3id', 'pos', 'Plumbing call-out', 9500, 'engine-test-0001') ->> 'id' as conv \gset
select pg_temp.refused(format('select public.bk_mark_billed(%L, %L)', :'b3id', ''), 'a blank sale number', 'invalid');
select public.bk_mark_billed(:'b3id', 'Sale 1042') ->> 'bill_state' = 'billed' as billed_ok \gset
\if :billed_ok \else \echo 'billed' \quit \endif
select jsonb_array_length(public.bk_bill_list(:'ws')::jsonb) = 1 as left_one \gset
\if :left_one \else \echo 'billed should leave the list' \quit \endif
-- fixing a customer's details: a business name and a new email; a bad email is refused
reset role;
select customer_id as mere from public.bk_bookings where id = :'b1id' \gset
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.bk_customer_save(:'ws', format('{"id": "%s", "name": "Mere Waqa", "company": "Waqa Plumbing Supplies", "email": "accounts@waqa.example", "phone": "+679 999 0000"}', :'mere')::jsonb);
select pg_temp.refused(format('select public.bk_customer_save(%L, %L)', :'ws', format('{"id": "%s", "name": "Mere", "email": "not-an-email"}', :'mere')), 'a bad email', 'invalid');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.bk_customer_save(%L, %L)', :'ws', format('{"id": "%s", "name": "Hacked"}', :'mere')), 'another business editing', 'forbidden');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.refused(format('select public.bk_bill_list(%L)', :'ws'), 'View can''t see the billing list', 'forbidden');
reset role;
do $$ begin assert (select company from public.bk_customers where email = 'accounts@waqa.example') = 'Waqa Plumbing Supplies'; end $$;
set role authenticated;

-- the outbox has each change, written with it (sent after commit)
reset role;
do $$ begin
  assert (select count(*) from public.bk_outbox where event = 'booking.created') >= 7;
  assert (select count(*) from public.bk_outbox where event = 'booking.rescheduled') = 1;
  assert (select count(*) from public.bk_outbox where event = 'booking.cancelled') = 2;
  assert (select count(*) from public.bk_outbox where event = 'booking.status') = 3;
  assert exists (select 1 from public.audit_log where action = 'booking.create');
end $$;

-- the free trial over and not paid: no new bookings
update public.workspaces set status = 'closed' where id = :'ws';
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.bk_book(%L, %L)', :'ws', format('{"service_id": "%s", "start_at": "2027-03-04T10:00:00+12:00", "customer": {"name": "M"}}', :'callout')), 'a closed business', 'forbidden');
reset role;

select 'ALL BOOKINGS ENGINE TESTS PASSED' as result;
