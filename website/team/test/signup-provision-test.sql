-- Customer experience brief (2 Dec 2026): sign up first, set up later. Run on an empty PostgreSQL 16 database after
-- test/supabase-stub.sql and ../team-chat.sql. Ends with ALL SIGN-UP PROVISIONING TESTS PASSED.
--   A01: name, email, password and country only (no plan); confirming the email makes exactly one business with both
--        plans "available" (not on, not counted). The owner starts each plan's 90-day trial from their account, once.
--        (Accounts from the first version of the page, which asked for plans, still get those plans' trials.)
--   A02: setting up again (refresh, two tabs, retry) finds the same business; no second business or trial reset.
--   A05: nothing works before the email is confirmed; the sign-up's choices can't grant prices, roles or paid plans; a
--        plan's trial can only start once; another business can't read the subscription.
\set ON_ERROR_STOP on
-- These rules are the retired programs' (only Invoices and POS are live from 9 Dec 2026): switch them back on to test them.
insert into public.hq_settings (key, value) values ('programs.live', 'invoices,pos,basic,plus,bookings,calls,payroll,as_built,estimate,' || array_to_string(public.pro_tool_modules(), ','))
  on conflict (key) do update set value = excluded.value;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('c0000000-0000-4000-8000-000000000001', 'ana@cx.test', '2026-12-02 09:00+00',
   '{"riyeser_signup": {"you": "Ana Kioa", "country": "Fiji", "v": 2, "terms": "2026-12", "price_version": 1}}'),
  ('c0000000-0000-4000-8000-000000000002', 'ben@cx.test', null,
   '{"riyeser_signup": {"you": "Ben", "country": "Australia", "plans": ["pro", "business"], "terms": "2026-12"}}'),
  ('c0000000-0000-4000-8000-000000000003', 'cat@cx.test', now(),
   '{"riyeser_signup": {"you": "Cat", "plans": ["pro", "business", "everything"], "role": "owner", "price": 0, "status": "active", "terms": "2026-12"}}'),
  ('c0000000-0000-4000-8000-000000000004', 'old@cx.test', now(), '{"riyeser_signup": {"you": "Old Style", "biz": "Old Co"}}');
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal1')::text, false); end $$;
create function pg_temp.refused(sql text, why text) returns void language plpgsql as $$ begin
  begin execute sql; exception when others then return; end;
  raise exception 'should have been refused: %', why; end $$;
set role authenticated;

-- A01: Ana signed up (no plan). Confirming her email set up one business, both plans available; she starts Business Suite.
select pg_temp.as_user('c0000000-0000-4000-8000-000000000001');
select public.provision_signup() as r1 \gset
select set_config('test.r1', :'r1', false);
do $$ declare r json := current_setting('test.r1')::json; ws uuid := (r ->> 'workspace_id')::uuid; s json; begin
  assert r ->> 'status' = 'ready', 'ready: ' || r;
  assert (select count(*) from public.workspaces w join public.members m on m.workspace_id = w.id where m.user_id = auth.uid()) = 1, 'one business';
  assert (select role from public.members where workspace_id = ws and user_id = auth.uid()) = 'owner', 'Ana owns it';
  assert (select name from public.workspaces where id = ws) = 'Ana Kioa''s business', 'a name to start with';
  s := public.my_subscription(ws);
  assert s -> 'plans' -> 0 ->> 'status' = 'available' and s -> 'plans' -> 1 ->> 'status' = 'available', 'nothing on yet: ' || s;
end $$;
reset role;
do $$ declare ws uuid := (current_setting('test.r1')::json ->> 'workspace_id')::uuid; begin
  assert not public.plan_on(ws, 'pro') and not public.plan_on(ws, 'business'), 'no plan on, no users counted';
  assert (public.module_state(ws, 'pos') ->> 'active')::boolean = false and (public.module_state(ws, 'pro_assets') ->> 'active')::boolean = false, 'programs locked until a trial starts';
  assert (select plans from public.signup_intents) = '{}'::text[], 'no plan asked for';
end $$;
set role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-000000000001');
do $$ declare ws uuid := (current_setting('test.r1')::json ->> 'workspace_id')::uuid; r json; begin
  r := public.start_plan_trial(ws, 'business');
  assert (r ->> 'trial_ends')::date = current_date + 30, 'Business Suite: 30 days from when she starts it';
  assert public.my_subscription(ws) -> 'plans' -> 0 ->> 'status' = 'trial' and public.my_subscription(ws) -> 'plans' -> 1 ->> 'status' = 'available', 'only Business Suite on';
end $$;
reset role;
do $$ declare ws uuid := (current_setting('test.r1')::json ->> 'workspace_id')::uuid; begin
  assert public.plan_on(ws, 'business') and not public.plan_on(ws, 'pro'), 'now Business Suite is on';
end $$;
set role authenticated;

-- A02: again (a refresh, a second tab, a retry): the same business, the trial untouched
select pg_temp.as_user('c0000000-0000-4000-8000-000000000001');
do $$ declare r json := public.provision_signup(); begin
  assert r ->> 'status' = 'ready' and (r ->> 'workspace_id') = current_setting('test.r1')::json ->> 'workspace_id' and (r ->> 'again')::boolean, 'same business: ' || r;
  assert (select count(*) from public.members where user_id = auth.uid()) = 1, 'still one business';
end $$;
reset role;
do $$ begin assert (select count(*) from public.workspaces) = 1, 'one business in all'; end $$;
set role authenticated;

-- A05: not confirmed yet: nothing is set up
select pg_temp.as_user('c0000000-0000-4000-8000-000000000002');
do $$ begin assert (public.provision_signup() ->> 'status') = 'verify', 'confirm the email first'; end $$;
reset role;
do $$ begin assert (select count(*) from public.workspaces) = 1, 'nothing made for Ben'; end $$;
-- Ben confirms: both plans on trial
update auth.users set email_confirmed_at = now() where email = 'ben@cx.test';
set role authenticated;
do $$ declare r json := public.provision_signup(); s json; begin
  assert r ->> 'status' = 'ready', 'Ben ready: ' || r;
  s := public.my_subscription((r ->> 'workspace_id')::uuid);
  assert s -> 'plans' -> 0 ->> 'status' = 'trial' and s -> 'plans' -> 1 ->> 'status' = 'trial', 'both plans on trial: ' || s;
  assert (s -> 'plans' -> 1 ->> 'days_left')::int = 30, '30 days left';
end $$;

-- A05: a sign-up can't hand itself a role, price or paid plan: only the plan names count, the rest is ignored
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select public.provision_signup() as r3 \gset
select set_config('test.r3', :'r3', false);
reset role;
do $$ declare ws uuid := (current_setting('test.r3')::json ->> 'workspace_id')::uuid; begin
  assert (select plans from public.signup_intents where user_id = 'c0000000-0000-4000-8000-000000000003') = array['business', 'pro'], 'unknown plans dropped';
  assert not exists (select 1 from public.company_modules where workspace_id = ws and status = 'active'), 'nothing paid';
  assert not exists (select 1 from public.company_plans where workspace_id = ws), 'no price set';
end $$;
set role authenticated;

-- start_plan_trial: Ana starts Pro Tools' trial once; a second start, a paid or trialled plan, or a staff member: refused
select pg_temp.as_user('c0000000-0000-4000-8000-000000000001');
do $$ declare ws uuid := (current_setting('test.r1')::json ->> 'workspace_id')::uuid; r json; begin
  r := public.start_plan_trial(ws, 'pro');
  assert (r ->> 'trial_ends')::date = current_date + 30, 'Pro Tools trial: 30 days from today';
  assert public.my_subscription(ws) -> 'plans' -> 1 ->> 'status' = 'trial', 'now on trial';
end $$;
select pg_temp.refused(format('select public.start_plan_trial(%L, %L)', current_setting('test.r1')::json ->> 'workspace_id', 'pro'), 'a second Pro Tools trial');
select pg_temp.refused(format('select public.start_plan_trial(%L, %L)', current_setting('test.r1')::json ->> 'workspace_id', 'business'), 'restarting Business Suite''s trial');
-- Ben (another business) can't start Ana's, or read her subscription
select pg_temp.as_user('c0000000-0000-4000-8000-000000000002');
select pg_temp.refused(format('select public.start_plan_trial(%L, %L)', current_setting('test.r1')::json ->> 'workspace_id', 'pro'), 'another business''s trial');
select pg_temp.refused(format('select public.my_subscription(%L)', current_setting('test.r1')::json ->> 'workspace_id'), 'another business''s subscription');
-- An older sign-up (no plans): the old set-up form, nothing made here
select pg_temp.as_user('c0000000-0000-4000-8000-000000000004');
do $$ begin assert (public.provision_signup() ->> 'status') in ('no_signup', 'member'), 'older sign-ups keep the old set-up'; end $$;

-- Businesses from before keep their trials exactly as they were (no company_modules rows: 30 days from when they were made, owner 9 Dec 2026)
reset role;
do $$ declare w uuid; begin
  insert into public.workspaces (name, company_code, created_at) values ('Before Co', public.make_company_code(), now() - interval '10 days') returning id into w;
  assert (public.module_state(w, 'pos') ->> 'status') = 'trial' and (public.module_state(w, 'pos') ->> 'days_left')::int = 20, 'old trials: 30 days from when they were made';
  assert (public.module_state(w, 'pro_assets') ->> 'status') = 'trial', 'both plans, as before';
end $$;

-- Email me the download link: own email only, 3 an hour
set role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-000000000001');
select public.email_me_download() is not null as sent1;
select public.email_me_download() is not null as sent2;
select public.email_me_download() is not null as sent3;
select pg_temp.refused('select public.email_me_download()', 'a 4th email in an hour');
reset role;
do $$ begin
  assert (select count(*) from public.email_outbox where template = 'download_link' and to_address = 'ana@cx.test') = 3, 'sent to her own email';
  assert not exists (select 1 from public.email_outbox where template = 'download_link' and body_text ~* 'password:'), 'no password in it';
end $$;
-- The welcome email went once; trial reminders 14 and 3 days before the end, once each
do $$ begin
  assert (select count(*) from public.email_outbox where template = 'welcome' and to_address = 'ana@cx.test') = 1, 'one welcome email';
  assert (select body_text from public.email_outbox where template = 'welcome' and to_address = 'ana@cx.test') like '%No payment is required during your free trial%', 'it says no payment is needed';
end $$;
update public.company_modules set trial_ends = current_date + 14
  where workspace_id = (current_setting('test.r1')::json ->> 'workspace_id')::uuid and module in ('plus', 'bookings', 'calls', 'payroll', 'pos');
do $$ begin
  assert public.trial_reminder_sweep() >= 1, 'a 14-day reminder';
  assert public.trial_reminder_sweep() = 0, 'not twice';
  assert exists (select 1 from public.email_outbox where template = 'trial_14' and to_address = 'ana@cx.test' and subject like '%Business Suite%'), 'to the owner, for Business Suite';
end $$;

-- S12: one free trial of each plan per person. Cat (trials of both plans) leaves her business and sets up again: the new
-- business has both plans "available", not a fresh 90 days; a second business she makes gets none either.
reset role;
delete from public.members where user_id = 'c0000000-0000-4000-8000-000000000003';
set role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');
select public.provision_signup() as r3b \gset
select set_config('test.r3b', :'r3b', false);
select (public.create_company('Cat Two', 'Cat', '{}'::jsonb) ->> 'workspace_id') as ws3c \gset
select set_config('test.ws3c', :'ws3c', false);
do $$ begin
  begin perform public.start_plan_trial(current_setting('test.ws3c')::uuid, 'business'); raise exception 'second trial started';
  exception when others then assert sqlerrm like 'You''ve already had a free trial%', sqlerrm; end;
end $$;
reset role;
do $$ declare ws uuid := (current_setting('test.r3b')::json ->> 'workspace_id')::uuid; w2 uuid := current_setting('test.ws3c')::uuid; begin
  assert ws <> (current_setting('test.r3')::json ->> 'workspace_id')::uuid, 'a new business';
  assert public.module_state(ws, 'plus') ->> 'status' = 'available' and public.module_state(ws, 'basic') ->> 'status' = 'available', 'S12 no second trial from signing up again';
  assert public.module_state(w2, 'plus') ->> 'status' = 'available' and public.module_state(w2, 'basic') ->> 'status' = 'available', 'S12 no trial in a second business';
  -- her first business keeps its trials
  assert public.module_state((current_setting('test.r3')::json ->> 'workspace_id')::uuid, 'plus') ->> 'status' = 'trial', 'the first business keeps its trial';
end $$;
select 'ALL SIGN-UP PROVISIONING TESTS PASSED';

-- Trials to 30 days (owner, 9 Dec 2026, "cut to 30 now"): a running trial is cut to 30 days from its start, once
reset role;
do $$ declare a uuid; b uuid; begin
  insert into public.workspaces (name, company_code) values ('Forty Days In', public.make_company_code()) returning id into a;
  insert into public.workspaces (name, company_code) values ('Ten Days In', public.make_company_code()) returning id into b;
  -- started 40 and 10 days ago on the old 90 days
  insert into public.company_modules (workspace_id, module, status, trial_ends) values (a, 'pos', 'trial', current_date + 50), (b, 'pos', 'trial', current_date + 80);
  delete from public.riyeser_once where key = 'trial_30_days';
  perform public.trial_30_days_once();
  assert (public.module_state(a, 'pos') ->> 'status') = 'ended', '40 days in: the trial has ended';
  assert (public.module_state(b, 'pos') ->> 'days_left')::int = 20, '10 days in: 20 days left';
  perform public.trial_30_days_once();
  assert (public.module_state(b, 'pos') ->> 'days_left')::int = 20, 'running it again cuts nothing more';
  raise notice 'trial 30 days: PASSED';
end $$;
