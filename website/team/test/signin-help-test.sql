-- Sign-in help (owner, 7 Dec 2026): Riyeser Support sees why a customer can't sign in and can email the account's own
-- address a password reset or confirmation link. Who may (people.signin_help, the Owner role at first), a reason, only
-- people of that business, at most 3 links an hour, the HQ history, the customer's notice, and never a password.
-- On a fresh test database: supabase-stub.sql, team-chat.sql, then this. Ends with ALL SIGN-IN HELP TESTS PASSED.
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.refused(sql text, what text, msg text default null) returns void language plpgsql as $$ begin
  begin execute sql; raise exception 'NOT REFUSED: %', what;
  exception when others then
    if sqlerrm like 'NOT REFUSED%' then raise; end if;
    if msg is not null and position(msg in sqlerrm) = 0 then raise exception 'refused for the wrong reason (%): %', what, sqlerrm; end if;
  end; end $$;
grant execute on function pg_temp.as_user(text), pg_temp.refused(text, text, text) to authenticated;

-- HQ: an Owner (two-step on, as HQ needs) and Support (no sign-in help until the Owner ticks it).
-- Customers: Cara owns Customer Shop; Tom works there and never confirmed his email; Kim owns Corner Cafe.
insert into auth.users (id, email) values ('f2000000-0000-4000-8000-000000000001', 'own@riyeser.test'),
  ('f2000000-0000-4000-8000-000000000002', 'sup@riyeser.test'), ('f2000000-0000-4000-8000-000000000009', 'cara@shop.test'),
  ('f2000000-0000-4000-8000-000000000008', 'tom@shop.test'), ('f2000000-0000-4000-8000-000000000007', 'kim@cafe.test');
insert into auth.mfa_factors (user_id) values ('f2000000-0000-4000-8000-000000000001'), ('f2000000-0000-4000-8000-000000000002');
insert into public.hq_staff (user_id, display_name, role) values ('f2000000-0000-4000-8000-000000000001', 'Ola Owner', 'owner'),
  ('f2000000-0000-4000-8000-000000000002', 'Sue Support', 'support');
set role authenticated;
select pg_temp.as_user('f2000000-0000-4000-8000-000000000009');
select public.create_team('Customer Shop', 'Cara') as ws \gset
select invite_code as code from public.workspaces where id = :'ws' \gset
select pg_temp.as_user('f2000000-0000-4000-8000-000000000008'); select public.test_join(:'code', 'Tom');
select pg_temp.as_user('f2000000-0000-4000-8000-000000000007');
select public.create_team('Corner Cafe', 'Kim') as ws2 \gset
reset role;
update auth.users set email_confirmed_at = null where id = 'f2000000-0000-4000-8000-000000000008';
select set_config('x.ws', :'ws', false), set_config('x.ws2', :'ws2', false);
do $$ begin
  assert 'people.signin_help' = any(public.hq_all_perms()), 'a permission';
  assert 'people.signin_help' = any(public.hq_role_perms('owner')), 'the Owner role has it';
  assert not ('people.signin_help' = any(public.hq_role_perms('support'))), 'Support doesn''t, until the Owner ticks it';
  assert not public.hq_is_never_perm('people.signin_help'), 'it can be given';
end $$;
set role authenticated;

-- 1. who may: the status needs customers.view (Support has it); sending needs people.signin_help; customers never
select pg_temp.as_user('f2000000-0000-4000-8000-000000000002');
do $$ declare s json; begin
  s := public.hq_signin_status(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000008');
  assert (s ->> 'email_confirmed')::boolean = false and s ->> 'email' = 'tom@shop.test' and s ->> 'business_status' = 'active', 'Tom''s sign-in: ' || s::text;
  assert (s ->> 'links_last_hour')::int = 0 and (s ->> 'two_step')::boolean = false, 'nothing sent yet';
  assert s::text !~* 'password|secret|hash', 'nothing about passwords: ' || s::text;
end $$;
select pg_temp.refused($$select public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000009', 'password_reset', 'Forgot password', null)$$,
  'Support without the tick', 'Your HQ role');
select pg_temp.as_user('f2000000-0000-4000-8000-000000000009');
select pg_temp.refused($$select public.hq_signin_status(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000008')$$, 'a customer reading status');
select pg_temp.refused($$select public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000008', 'password_reset', 'I am staff', null)$$, 'a customer sending');
reset role;
do $$ begin assert not exists (select 1 from public.hq_audit where action = 'people.signin_help'), 'nothing was sent or logged'; end $$;
set role authenticated;

-- 2. a reason; only what's on the list; only someone in that business; confirmation only while unconfirmed
select pg_temp.as_user('f2000000-0000-4000-8000-000000000001');
select pg_temp.refused($$select public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000009', 'password_reset', '', null)$$, 'no reason', 'Give a reason');
select pg_temp.refused($$select public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000009', 'set_password', 'Forgot password', null)$$, 'not on the list', 'Choose what to email');
select pg_temp.refused($$select public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000007', 'password_reset', 'Forgot password', null)$$,
  'someone from another business', 'isn''t in this business');
select pg_temp.refused($$select public.hq_signin_status(current_setting('x.ws2')::uuid, 'f2000000-0000-4000-8000-000000000009')$$, 'status through another business', 'isn''t in this business');
select pg_temp.refused($$select public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000009', 'confirm_email', 'No email arrived', null)$$,
  'confirmation for a confirmed email', 'already confirmed');
select pg_temp.refused($$select public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000009', 'password_reset', 'Forgot password', 'T-999999')$$,
  'a ticket that doesn''t exist', 'no ticket');

-- 3. sent: the email comes back (for Supabase Auth to send the link), the HQ history has it (no email address in it),
--    and the customer is told it was Riyeser Support
do $$ declare r json; begin
  r := public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000008', 'confirm_email', 'No confirmation email arrived', null);
  assert r ->> 'email' = 'tom@shop.test' and r ->> 'sent' = 'confirm_email', 'confirmation: ' || r::text;
  r := public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000009', 'password_reset', 'Forgot password, called back on file number', null);
  assert r ->> 'email' = 'cara@shop.test' and r ->> 'sent' = 'password_reset', 'reset: ' || r::text;
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.hq_audit where action = 'people.signin_help') = 2, 'both in the HQ history';
  assert exists (select 1 from public.hq_audit where action = 'people.signin_help' and workspace_id = current_setting('x.ws')::uuid
    and details ->> 'user_id' = 'f2000000-0000-4000-8000-000000000009' and details ->> 'sent' = 'password_reset'
    and details ->> 'reason' like 'Forgot password%' and actor = 'f2000000-0000-4000-8000-000000000001'), 'who, which business, what, why';
  assert not exists (select 1 from public.hq_audit where action = 'people.signin_help' and details::text like '%@%'), 'no email address in the history';
  assert (select count(*) from public.email_outbox where template = 'signin_help' and to_address = 'cara@shop.test') = 1, 'Cara is told it was Riyeser Support';
  assert not exists (select 1 from public.email_outbox where template = 'signin_help' and to_address = 'tom@shop.test'), 'no notice with a confirmation email';
end $$;
set role authenticated;

-- 4. at most 3 links per person an hour
select pg_temp.as_user('f2000000-0000-4000-8000-000000000001');
select public.hq_signin_help(:'ws', 'f2000000-0000-4000-8000-000000000009', 'password_reset', 'Still nothing in the inbox', null);
select public.hq_signin_help(:'ws', 'f2000000-0000-4000-8000-000000000009', 'password_reset', 'Checked spam, still nothing', null);
select pg_temp.refused($$select public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000009', 'password_reset', 'Once more', null)$$,
  'a fourth link in an hour', '3 links in the last hour');
do $$ begin
  assert (public.hq_signin_status(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000009') ->> 'links_last_hour')::int = 3, 'status shows 3 sent';
  assert public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000008', 'password_reset', 'Tom forgot his too', null) ->> 'sent'
    = 'password_reset', 'the limit is per person';
end $$;
reset role;
-- 5. the Owner can give it to Support; then Support can send
set role authenticated;
select pg_temp.as_user('f2000000-0000-4000-8000-000000000001');
select public.hq_set_staff_perms('f2000000-0000-4000-8000-000000000002', array['people.signin_help'], '{}');
select pg_temp.as_user('f2000000-0000-4000-8000-000000000002');
do $$ begin
  assert public.hq_signin_help(current_setting('x.ws')::uuid, 'f2000000-0000-4000-8000-000000000008', 'password_reset', 'Tom called again', null) ->> 'sent'
    = 'password_reset', 'Support with the tick';
end $$;
reset role;
select 'ALL SIGN-IN HELP TESTS PASSED';
