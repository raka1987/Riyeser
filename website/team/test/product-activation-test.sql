-- Programs without Riyeser Central (owner, 9 Dec 2026): signing in inside a program starts that product's 30-day trial for
-- the business, once ever; riyeser.com/link lists each product's state. Run on an empty PostgreSQL 16 database after
-- test/supabase-stub.sql and ../team-chat.sql. Ends with ALL PRODUCT ACTIVATION TESTS PASSED.
\set ON_ERROR_STOP on
-- These rules are the retired programs' (only Invoices and POS are live from 9 Dec 2026): switch them back on to test them.
insert into public.hq_settings (key, value) values ('programs.live', 'invoices,pos,basic,plus,bookings,calls,payroll,as_built,estimate,' || array_to_string(public.pro_tool_modules(), ','))
  on conflict (key) do update set value = excluded.value;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('d0000000-0000-4000-8000-000000000001', 'ana@pa.test', now(), '{"riyeser_signup": {"you": "Ana", "country": "Australia", "v": 2, "terms": "2026-12"}}'),
  ('d0000000-0000-4000-8000-000000000002', 'zed@pa.test', now(), '{"riyeser_signup": {"you": "Zed", "country": "Australia", "v": 2, "terms": "2026-12"}}');
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal1')::text, false); end $$;
create function pg_temp.refused(sql text, why text) returns void language plpgsql as $$ begin
  begin execute sql; exception when others then return; end;
  raise exception 'should have been refused: %', why; end $$;
set role authenticated;
select pg_temp.as_user('d0000000-0000-4000-8000-000000000002');
select public.provision_signup() ->> 'workspace_id' as zws \gset
select set_config('test.zws', :'zws', false);
select pg_temp.as_user('d0000000-0000-4000-8000-000000000001');
select public.provision_signup() ->> 'workspace_id' as ws \gset
select set_config('test.ws', :'ws', false);

do $$ declare ws uuid := current_setting('test.ws')::uuid; p json; r json; begin
  -- a new account: nothing on; Invoices and POS listed as available
  p := public.my_products(ws);
  assert json_array_length(p) = 2, 'two products listed: ' || p;
  assert p -> 0 ->> 'module' = 'invoices' and p -> 0 ->> 'status' = 'available', 'invoices available: ' || p;
  assert p -> 1 ->> 'module' = 'pos' and p -> 1 ->> 'status' = 'available', 'pos available: ' || p;
  -- signing in to POS starts POS's 30 days, and nothing else
  r := public.activate_product(ws, 'pos');
  assert (r ->> 'started')::boolean and r -> 'state' ->> 'status' = 'trial', 'pos started: ' || r;
  assert (r -> 'state' ->> 'trial_ends')::date = current_date + 30, '30 days: ' || r;
  assert (public.my_products(ws) -> 0 ->> 'status') = 'available', 'invoices untouched';
  assert (public.company_licence(ws) -> 'modules' -> 'plus' ->> 'status') = 'available', 'Accounting Plus untouched';
  assert (public.company_licence(ws) -> 'modules' -> 'pos' ->> 'status') = 'trial', 'the program''s licence has POS on trial';
  -- again (another PC, another sign-in): the same trial, not a new one
  r := public.activate_product(ws, 'pos');
  assert not (r ->> 'started')::boolean and (r -> 'state' ->> 'trial_ends')::date = current_date + 30, 'once: ' || r;
  -- Invoices (no module row before)
  r := public.activate_product(ws, 'invoices');
  assert (r ->> 'started')::boolean and r -> 'state' ->> 'status' = 'trial', 'invoices started: ' || r;
  p := public.my_products(ws);
  assert p -> 0 ->> 'status' = 'trial' and p -> 1 ->> 'status' = 'trial', 'both on trial: ' || p;
  -- Accounting Basics appears in the list once started
  perform public.activate_product(ws, 'basic');
  assert json_array_length(public.my_products(ws)) = 3, 'basics listed once started';
  perform pg_temp.refused(format('select public.activate_product(%L, %L)', ws, 'payment_test'), 'not a product');
  perform pg_temp.refused(format('select public.activate_product(%L, %L)', ws, 'calls'), 'Link Chat is not a program product');
  perform pg_temp.refused(format('select public.activate_product(%L, %L)', current_setting('test.zws'), 'pos'), 'another business');
  perform pg_temp.refused(format('select public.my_products(%L)', current_setting('test.zws')), 'another business''s list');
end $$;

-- the trial ends, or HQ puts the row back to available: still no second trial
reset role;
update public.company_modules set trial_ends = current_date - 1 where workspace_id = current_setting('test.ws')::uuid and module = 'pos';
set role authenticated;
do $$ declare ws uuid := current_setting('test.ws')::uuid; r json; begin
  r := public.activate_product(ws, 'pos');
  assert not (r ->> 'started')::boolean and r -> 'state' ->> 'status' = 'ended', 'ended stays ended: ' || r;
end $$;
reset role;
update public.company_modules set status = 'available', trial_ends = null where workspace_id = current_setting('test.ws')::uuid and module = 'pos';
set role authenticated;
do $$ declare ws uuid := current_setting('test.ws')::uuid; r json; begin
  r := public.activate_product(ws, 'pos');
  assert not (r ->> 'started')::boolean and r -> 'state' ->> 'status' = 'available', 'only once ever: ' || r;
end $$;

-- a paid product is left as it is
reset role;
update public.company_modules set status = 'active', paid_until = current_date + 20 where workspace_id = current_setting('test.ws')::uuid and module = 'pos';
set role authenticated;
do $$ declare ws uuid := current_setting('test.ws')::uuid; r json; begin
  r := public.activate_product(ws, 'pos');
  assert r -> 'state' ->> 'status' = 'active' and (r -> 'state' ->> 'paid_until')::date = current_date + 20, 'paid untouched: ' || r;
end $$;

-- signed out: nothing
reset role;
set role anon;
select pg_temp.refused(format('select public.activate_product(%L, %L)', current_setting('test.zws'), 'pos'), 'signed out');
reset role;
do $$ begin
  assert (select count(*) from public.product_trials) = 3, 'three trials recorded';
  assert (select count(*) from public.audit_log where action = 'trial.start' and details ->> 'from' = 'program') = 3, 'audited';
end $$;
select 'ALL PRODUCT ACTIVATION TESTS PASSED';
