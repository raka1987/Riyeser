-- Phase 5: users per plan and email invitations. Run on an empty PostgreSQL 16 database after test/supabase-stub.sql
-- and ../team-chat.sql. Ends with ALL SEATS AND INVITATIONS TESTS PASSED. (The parallel check is seats-race-test.sh.)
\set ON_ERROR_STOP on
insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-4000-8000-000000000005', 'five@a.test', now()), ('a0000000-0000-4000-8000-000000000006', 'six@a.test', now()),
  ('a0000000-0000-4000-8000-000000000007', 'seven@a.test', now()), ('a0000000-0000-4000-8000-000000000008', 'unconfirmed@a.test', null),
  ('a0000000-0000-4000-8000-000000000009', 'books@a.test', now()), ('a0000000-0000-4000-8000-000000000010', 'ten@a.test', now());
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.refused(sql text, why text, msg text default null) returns void language plpgsql as $$ begin
  begin execute sql; exception when others then
    if msg is not null and position(msg in sqlerrm) = 0 then raise exception 'refused for the wrong reason (%): %', why, sqlerrm; end if;
    return; end;
  raise exception 'should have been refused: %', why; end $$;
-- a link's secret, from the link returned to the owner
create function pg_temp.tok(link text) returns text language sql as $$ select substr(link, position('invite=' in link) + 7) $$;
set role authenticated;

-- Owner Alex makes a business (both plans on trial: 5 users each). Sam is in (test_join); Kim joins with a join code.
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_team('Seat Cafe', 'Alex') as ws \gset
select set_config('test.ws', :'ws', false);
select invite_code as bizcode from public.workspaces where id = :'ws' \gset
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.test_join(:'bizcode', 'Sam');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select (public.person_invite_create(:'ws', 'Kim', 'staff', false, null, null, null, null))->>'code' as kimcode \gset
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select public.join_with_person_code(:'kimcode', 'Kim');
-- (every code asks first: the owner approves Kim's request, and the user her code held becomes hers)
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.decide_join((select id from public.join_requests where user_id = '44444444-4444-4444-4444-444444444444' and status = 'pending'), true, null, false, null);

select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ declare u json := public.users_licences(current_setting('test.ws')::uuid); begin
  assert (u -> 'plans' -> 0 ->> 'plan') = 'business' and (u -> 'plans' -> 0 ->> 'seats')::int = 5, 'Business Suite: 5 users';
  assert (u -> 'plans' -> 0 ->> 'assigned')::int = 3 and (u -> 'plans' -> 0 ->> 'reserved')::int = 0, 'owner, Sam and Kim use 3';
  assert (u -> 'plans' -> 1 ->> 'assigned')::int = 3, 'and 3 Pro Tools users (every program)';
end $$;

-- A 4th and 5th by email: each holds a user straight away. The 6th is refused.
select public.person_invite_email(:'ws', 'Five@A.test', 'Fay', 'staff', false, null, null, null, null) as inv5 \gset
select public.person_invite_email(:'ws', 'six@a.test', 'Sio', 'sales', false, null, null, null, null) as inv6 \gset
select pg_temp.tok(:'inv5'::json ->> 'link') as tok5, pg_temp.tok(:'inv6'::json ->> 'link') as tok6, (:'inv6'::json ->> 'id') as id6 \gset
do $$ declare u json := public.users_licences(current_setting('test.ws')::uuid); begin
  assert (u -> 'plans' -> 0 ->> 'assigned')::int = 3 and (u -> 'plans' -> 0 ->> 'reserved')::int = 2, '3 in use, 2 held for invitations';
end $$;
select pg_temp.refused(format('select public.person_invite_email(%L, %L, %L, %L, false, null, null, null, null)', :'ws', 'seven@a.test', 'Sev', 'staff'),
  'a 6th user on a 5-user plan', 'All 5 users');
select pg_temp.refused(format('select public.person_invite_create(%L, %L, %L, false, null, null, null, null)', :'ws', 'Code6', 'staff'), 'a 6th by join code', 'All 5 users');
select pg_temp.refused(format('select public.person_invite_email(%L, %L, %L, %L, false, null, null, null, null)', :'ws', 'five@a.test', 'Fay again', 'staff'),
  'a 2nd invitation to the same email', 'already has an invitation');
select pg_temp.refused(format('select public.person_invite_email(%L, %L, %L, %L, false, null, null, null, null)', :'ws', 'staff@a.test', 'Sam again', 'staff'),
  'someone already in the business', 'already in the business');
-- the 6th person can't get in another way either (the members check itself, as test_join adds them directly)
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select pg_temp.refused(format('select public.test_join(%L, %L)', :'bizcode', 'Sev'), 'Business ID when full', 'All 5 users');
-- …or through an approved join request
reset role; update public.workspaces set require_approval = true where id = current_setting('test.ws')::uuid; set role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
select public.request_join(:'bizcode', 'Sev', 'hi');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.decide_join((select id from public.join_requests where display_name = %L), true, %L, false, null)', 'Sev', 'staff'),
  'approving a request when full', 'All 5 users');

-- The email went to the outbox (not to HQ's eyes later), and the owner can't read the secret back
do $$ begin
  assert (select count(*) from public.person_invites where email is not null) = 2, 'two invitations';
end $$;
select pg_temp.refused('select token_hash from public.person_invites', 'reading the secret');
reset role;
do $$ begin
  assert (select count(*) from public.email_outbox where template = 'person_invite' and status = 'queued') = 2, 'two emails queued';
  assert (select count(*) from public.email_outbox where template = 'person_invite' and to_address = 'five@a.test' and invite_id is not null) = 1, 'to the invited address';
  assert not exists (select 1 from public.audit_log where details::text like '%invite=%'), 'no link in the history';
end $$;
set role authenticated;

-- Wrong email: refused, the invitation is untouched.
select set_config('test.tok5', :'tok5', false), set_config('test.tok6', :'tok6', false), set_config('test.id6', :'id6', false);
select pg_temp.as_user('a0000000-0000-4000-8000-000000000010');
do $$ declare r json; begin
  r := public.accept_invite(current_setting('test.tok5'), 'Not Fay');
  assert r ->> 'status' = 'wrong_email', 'another email can''t use it: ' || r;
  assert r ->> 'email' = 'f•••@a.test', 'the invited email is shown masked: ' || (r ->> 'email');
end $$;
-- the preview (before signing in) shows the business, never the full email
set role anon;
do $$ declare r json := public.invite_preview(current_setting('test.tok5')); begin
  assert r ->> 'status' = 'ok' and r ->> 'company_name' = 'Seat Cafe' and r ->> 'email' = 'f•••@a.test', 'preview: ' || r;
  assert (public.invite_preview('x' || current_setting('test.tok5')) ->> 'status') = 'invalid', 'a wrong link shows nothing';
end $$;
set role authenticated;

-- Fay accepts with the right, confirmed email: she's in with her held user; the same link again does nothing
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
do $$ declare r json; begin
  r := public.accept_invite(current_setting('test.tok5'), 'Fay');
  assert r ->> 'status' = 'member' and r ->> 'company_name' = 'Seat Cafe', 'Fay joins: ' || r;
  assert (public.accept_invite(current_setting('test.tok5'), 'Fay') ->> 'status') = 'invalid', 'a used link can''t be used again';
end $$;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ declare u json := public.users_licences(current_setting('test.ws')::uuid); begin
  assert (u -> 'plans' -> 0 ->> 'assigned')::int = 4 and (u -> 'plans' -> 0 ->> 'reserved')::int = 1, 'Fay''s held user became hers (4 + 1)';
end $$;

-- Staff can't resend, cancel or see users & licences
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.refused(format('select public.person_invite_resend(%L)', :'id6'), 'staff resending');
select pg_temp.refused(format('select public.person_invite_cancel(%L)', :'id6'), 'staff cancelling');
select pg_temp.refused(format('select public.users_licences(%L)', :'ws'), 'staff reading users & licences');

-- Resend: a new link; the old one stops working
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.tok(public.person_invite_resend(:'id6'::uuid, false) ->> 'link') as tok6b \gset
select set_config('test.tok6b', :'tok6b', false);
select pg_temp.as_user('a0000000-0000-4000-8000-000000000006');
do $$ begin
  assert (public.accept_invite(current_setting('test.tok6'), 'Sio') ->> 'status') = 'invalid', 'the replaced link is dead';
end $$;

-- Cancel: the link stops working at once, its held user is free again, and its unsent email is dropped
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.person_invite_cancel(:'id6'::uuid);
select pg_temp.as_user('a0000000-0000-4000-8000-000000000006');
do $$ begin
  assert (public.accept_invite(current_setting('test.tok6b'), 'Sio') ->> 'status') = 'invalid', 'a cancelled link is dead';
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from public.email_outbox where to_address = 'six@a.test' and (status = 'queued' or body_text like '%invite=%')), 'its email was dropped';
  assert (select token_hash from public.person_invites where id = current_setting('test.id6')::uuid) is null, 'its secret is wiped';
end $$;
set role authenticated;

-- That freed user can go to someone else; an unconfirmed email is told to confirm first and keeps its place
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.tok(public.person_invite_email(:'ws', 'unconfirmed@a.test', 'Una', 'staff', false, null, null, null, null) ->> 'link') as toku \gset
select set_config('test.toku', :'toku', false);
select pg_temp.as_user('a0000000-0000-4000-8000-000000000008');
do $$ begin
  assert (public.accept_invite(current_setting('test.toku'), 'Una') ->> 'status') = 'verify', 'confirm the email first';
end $$;
-- Expired: after 7 days the link is dead and its user is free
reset role;
update public.person_invites set expires_at = now() - interval '1 minute' where email = 'unconfirmed@a.test';
update auth.users set email_confirmed_at = now() where email = 'unconfirmed@a.test';
set role authenticated;
do $$ begin
  assert (public.accept_invite(current_setting('test.toku'), 'Una') ->> 'status') = 'invalid', 'an expired link is dead';
end $$;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ declare u json := public.users_licences(current_setting('test.ws')::uuid); begin
  assert (u -> 'plans' -> 0 ->> 'assigned')::int = 4 and (u -> 'plans' -> 0 ->> 'reserved')::int = 0, 'expired: nothing held (4 + 0)';
end $$;

-- The free accountant: a Bookkeeper joins even when the plan is full
select public.person_invite_email(:'ws', 'seven@a.test', 'Sev', 'staff', false, null, null, null, null) is not null as fifth;
select pg_temp.tok(public.person_invite_email(:'ws', 'books@a.test', 'Bea Books', 'bookkeeper', false, null, null, null, null) ->> 'link') as tokb \gset
select set_config('test.tokb', :'tokb', false);
select pg_temp.as_user('a0000000-0000-4000-8000-000000000009');
do $$ begin assert (public.accept_invite(current_setting('test.tokb'), 'Bea') ->> 'status') = 'member', 'the accountant is free'; end $$;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.person_invite_email(%L, %L, %L, %L, false, null, null, null, null)', :'ws', 'ten@a.test', 'Second books', 'bookkeeper'),
  'a second accountant is not free', 'All 5 users');

-- POS has unlimited cashiers (owner, 9 Dec 2026: users per product): someone using only POS takes no user at all, so
-- they get in even though Business Suite is full. (Pro Tools: owner, Sam, Kim, Fay = 4 + Sev held = 5.)
select (public.person_invite_email(:'ws', 'ten@a.test', 'Till', 'sales', false, null, array['pos'], null, null) ->> 'id') as tillinv \gset
select public.person_invite_cancel(:'tillinv');
select public.set_person_access(:'ws', '44444444-4444-4444-4444-444444444444', array['pos'], null);   -- narrowing is always fine
do $$ declare u json := public.users_licences(current_setting('test.ws')::uuid); begin
  assert (u -> 'plans' -> 1 ->> 'assigned')::int = 3, 'Kim no longer uses a Pro Tools user: ' || (u -> 'plans' -> 1);
end $$;
select pg_temp.refused(format('select public.set_person_access(%L, %L, null, null)', :'ws', '22222222-2222-2222-2222-222222222222'), 'no-op is fine') where false;
select public.person_invite_email(:'ws', 'ten@a.test', 'Pat Pro', 'staff', false, null, array['estimate'], null, null) is not null as pro_only_ok;

-- Another business can't touch these invitations or see the numbers (no cross-business grants)
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.create_team('Other Co', 'Bo') as ws2 \gset
select pg_temp.refused(format('select public.users_licences(%L)', :'ws'), 'another business''s users');
select pg_temp.refused(format('select public.person_invite_resend((select id from public.person_invites where email = %L))', 'seven@a.test'), 'another business''s invitation');
do $$ begin assert (select count(*) from public.person_invites) = 0, 'can''t list another business''s invitations'; end $$;

-- Payments: a checkout that isn't paid gives no extra users; HQ adding users (after a payment) does. Lowering never removes anyone.
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.billing_start(:'ws', array['pos'], 8, 'monthly', 'bank') is not null as order_started;
reset role;
do $$ begin
  assert public.plan_seats(current_setting('test.ws')::uuid, 'business') = 5, 'an unpaid order adds nothing';
end $$;
update public.billing_orders set status = 'payment_failed' where workspace_id = current_setting('test.ws')::uuid;
do $$ begin assert public.plan_seats(current_setting('test.ws')::uuid, 'business') = 5, 'a failed payment adds nothing'; end $$;
insert into public.company_plans (workspace_id, extra_users) values (current_setting('test.ws')::uuid, 2)
  on conflict (workspace_id) do update set extra_users = 2;
do $$ begin assert public.plan_seats(current_setting('test.ws')::uuid, 'business') = 7, 'paid extra users count'; end $$;
update public.company_plans set extra_users = 0 where workspace_id = current_setting('test.ws')::uuid;
do $$ begin
  assert (select count(*) from public.members where workspace_id = current_setting('test.ws')::uuid) = 5, 'nobody is removed when users go down';
end $$;

-- A plan that's off (trial over, not paid) has nothing to check
update public.workspaces set created_at = now() - interval '200 days' where id = current_setting('test.ws')::uuid;
do $$ begin assert not public.plan_on(current_setting('test.ws')::uuid, 'business'), 'trial over: plan off'; end $$;

-- After sending, an invitation email keeps no working link
update public.email_outbox set status = 'sent', sent_at = now() where template = 'person_invite';
do $$ begin
  assert not exists (select 1 from public.email_outbox where template = 'person_invite' and (body_text like '%invite=%' or body_html is not null)), 'links scrubbed';
end $$;

-- Invoices: 3 users per business (owner, 9 Dec 2026). A fresh business: nothing is counted until Invoices is on (trial).
set role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000010');
select public.create_team('Invoice Co', 'Ivy') as wsi \gset
select set_config('test.wsi', :'wsi', false);
select public.person_invite_email(:'wsi', 'i2@a.test', 'Two', 'staff', false, null, array['invoices'], null, null) is not null as i2;
select public.person_invite_email(:'wsi', 'i3@a.test', 'Three', 'staff', false, null, array['invoices'], null, null) is not null as i3;
select public.person_invite_email(:'wsi', 'i4@a.test', 'Four', 'staff', false, null, array['invoices'], null, null) is not null as i4_ok_while_off;
select public.person_invite_cancel((select id from public.person_invites where email = 'i4@a.test'));
select (public.activate_product(:'wsi', 'invoices') ->> 'started')::boolean as invoices_trial_started;
do $$ declare u json := public.users_licences(current_setting('test.wsi')::uuid); p json; begin
  select x into p from json_array_elements(u -> 'plans') x where x ->> 'plan' = 'invoices';
  assert (p ->> 'on')::boolean and (p ->> 'seats')::int = 3 and (p ->> 'included')::int = 3, 'Invoices on, 3 users: ' || p;
  assert (p ->> 'assigned')::int = 1 and (p ->> 'reserved')::int = 2, 'Ivy (owner) + 2 held: ' || p;
end $$;
select pg_temp.refused(format('select public.person_invite_email(%L, %L, %L, %L, false, null, array[%L], null, null)', :'wsi', 'i5@a.test', 'Five', 'staff', 'invoices'),
  'a 4th Invoices user', 'All 3 Invoices users');
select pg_temp.refused(format('select public.person_invite_email(%L, %L, %L, %L, false, null, null, null, null)', :'wsi', 'i5@a.test', 'Five', 'staff'),
  'a 4th person with every program (Invoices among them)', 'All 3 Invoices users');
-- POS only: unlimited cashiers; the free accountant still gets in with Invoices
select public.person_invite_email(:'wsi', 'p1@a.test', 'Cash One', 'sales', false, null, array['pos'], null, null) is not null as pos_only_ok;
select public.person_invite_email(:'wsi', 'b1@a.test', 'Bo Books', 'bookkeeper', false, null, array['invoices'], null, null) is not null as accountant_free;
-- a member's access can't grow into a full Invoices; narrowing is fine
reset role;
insert into public.members (workspace_id, user_id, display_name, role, job_role, programs)
  values (current_setting('test.wsi')::uuid, 'a0000000-0000-4000-8000-000000000006', 'Cash Two', 'member', 'sales', array['pos']);
set role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000010');
select pg_temp.refused(format('select public.set_person_access(%L, %L, array[%L, %L], null)', :'wsi', 'a0000000-0000-4000-8000-000000000006', 'pos', 'invoices'),
  'giving a cashier Invoices when its 3 users are taken', 'All 3 Invoices users');
-- HQ can give more Invoices users after a payment (company_plans.users->invoices)
reset role;
insert into public.company_plans (workspace_id, users) values (current_setting('test.wsi')::uuid, '{"invoices": 5}')
  on conflict (workspace_id) do update set users = '{"invoices": 5}';
do $$ begin assert public.plan_seats(current_setting('test.wsi')::uuid, 'invoices') = 5, 'paid Invoices users count'; end $$;
set role authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000010');
select public.set_person_access(:'wsi', 'a0000000-0000-4000-8000-000000000006', array['pos', 'invoices'], null) is null as now_fits;
reset role;

select 'ALL SEATS AND INVITATIONS TESTS PASSED';
