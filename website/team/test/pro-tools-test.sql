\set ON_ERROR_STOP on
-- Riyeser Pro Tools billing (Assets, Desk, Sign, Inspect, Vault, Reports, Fleet, Compliance, Automate, Draw). Run on an
-- empty PostgreSQL 16 database: supabase-stub.sql, then ../team-chat.sql, then this file. It ends with
-- ALL PRO TOOLS TESTS PASSED. Each program: US$10 a month, 5 users included, US$3 each extra user, monthly or yearly
-- (10 months for 12), no bundles, not part of the launch offer; paying switches the program on in the signed licence. Synthetic data only.
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$ begin
  if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
create function pg_temp.total(mods text[], users jsonb, billing text, half boolean) returns numeric language sql as $$
  select (public.riyeser_plan(mods, 3, users, 1, 0, billing, half) ->> 'total')::numeric $$;

set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_team('Sample Plumbing', 'Alex') as ws \gset
reset role;

-- prices
select pg_temp.check(cardinality(public.pro_tool_modules()) = 10, 'ten programs');
select pg_temp.check((select bool_and(public.riyeser_price(m) = 10) from unnest(public.pro_tool_modules()) m), 'each US$10');
select pg_temp.check(public.riyeser_price('users_included') = 5 and public.riyeser_price('extra_user_pro') = 3 and public.riyeser_price('extra_user') = 7, 'extra users: US$3 Pro Tools, US$7 the rest');
select pg_temp.check(public.module_label('pro_vault') = 'Vault' and public.module_label('pro_compliance') = 'Compliance', 'names');
select pg_temp.check(pg_temp.total(array['pro_assets'], null, 'monthly', false) = 10, 'Assets alone, 5 users included: 10');
select pg_temp.check(pg_temp.total(array['pro_assets'], '{"pro_assets": 7}', 'monthly', false) = 16, 'Assets with 7 users: 10 + 2 x 3');
select pg_temp.check(pg_temp.total(array['pro_assets', 'pro_fleet', 'pro_sign'], '{"pro_fleet": 6}', 'monthly', false) = 33, 'three programs, one extra user');
select pg_temp.check(pg_temp.total(array['basic', 'pro_assets'], '{"basic": 6, "pro_assets": 6}', 'monthly', false) = 10 + 7 + 10 + 3, 'mixed: each program its own extra-user price');
-- the launch offer halves the rest, never the Pro Tools
select pg_temp.check(pg_temp.total(array['basic', 'pro_assets'], null, 'monthly', true) = 5 + 10, 'launch offer: Basics halved, Assets full price');
select pg_temp.check(pg_temp.total(array['pro_draw'], '{"pro_draw": 8}', 'monthly', true) = 19, 'launch offer: Draw full price with its users');
-- no bundles (the Business bundle ended on 1 Dec 2026): every program on its own
select pg_temp.check(public.riyeser_plan(array['plus', 'bookings', 'calls', 'payroll', 'pos', 'pro_inspect'], 3, null, 1, 0, 'monthly', false) ->> 'bundle' is null
  and pg_temp.total(array['plus', 'bookings', 'calls', 'payroll', 'pos', 'pro_inspect'], null, 'monthly', false) = 100 + 10, 'five programs + Inspect, no bundle');
select pg_temp.check(public.billing_mods(array['pro_reports', 'junk', 'basic']) = array['basic', 'pro_reports'], 'billing_mods keeps them, drops junk');

-- monthly or yearly (10 months for 12), in the same subscription as the rest
select pg_temp.check((public.billing_terms(:'ws', array['pro_assets'], 3, 'monthly', '{"pro_assets": 6}') ->> 'amount')::numeric = 13, 'terms: monthly 13');
select pg_temp.check((public.billing_terms(:'ws', array['pro_assets'], 3, 'monthly') ->> 'extra_user_pro')::numeric = 3, 'terms say US$3');
select pg_temp.check((public.billing_terms(:'ws', array['pro_assets', 'basic'], 3, 'monthly') ->> 'first_amount')::numeric = 15, 'terms: launch offer only on Basics');
select pg_temp.check((public.billing_terms(:'ws', array['pro_assets'], 3, 'yearly') ->> 'amount')::numeric = 100, 'Assets yearly: US$100 (10 months for 12)');
select pg_temp.check((public.billing_terms(:'ws', array['pro_assets'], 3, 'yearly', '{"pro_assets": 7}') ->> 'amount')::numeric = 160, 'Assets yearly, 7 users: 100 + 2 x 30');
select pg_temp.check((public.billing_terms(:'ws', array['plus', 'bookings', 'calls', 'payroll', 'pos', 'pro_assets'], 3, 'yearly') ->> 'amount')::numeric = 1000 + 100,
  'five programs yearly plus Assets yearly, one subscription: 1100');
select pg_temp.check(pg_temp.total(array['basic', 'pro_assets'], null, 'yearly', true) = 50 + 100, 'yearly with the launch offer: Basics halved, Assets full price');

-- the licence (what each program reads, signed by the licence function)
select pg_temp.check((public.licence_json(:'ws') -> 'modules') ::jsonb ? 'pro_assets'
  and (public.licence_json(:'ws') -> 'modules' -> 'pro_draw' ->> 'status') = 'trial', 'every Pro Tool in the licence, on trial');
select public.licence_set_module(:'ws', 'pro_vault', 'active', null, current_date + 30);
select pg_temp.check((public.licence_json(:'ws') -> 'modules' -> 'pro_vault' ->> 'status') = 'active', 'paying switches Vault on');
select pg_temp.check(public.company_monthly(:'ws') = 10, 'HQ''s monthly estimate counts Vault');
do $$ begin
  insert into public.company_modules (workspace_id, module, status) values ((select id from public.workspaces limit 1), 'pro_nothing', 'active');
  raise exception 'FAILED: unknown module allowed';
exception when check_violation then null; end $$;

-- the invoice says US$3 for the Pro Tools' extra users, US$7 for the rest
select pg_temp.check((select string_agg(x ->> 'text', ' | ') from jsonb_array_elements(public.billing_lines(jsonb_populate_record(null::public.billing_orders,
  '{"modules": ["basic", "pro_assets"], "people": 7, "users": {"basic": 6, "pro_assets": 7}, "tills": 1, "billing": "monthly", "amount": 33}'))) x)
  = 'Accounting Basics, with 1 extra user × US$7.00 (a month) | Assets, with 2 extra users × US$3.00 (a month)', 'invoice lines');
-- 5 users included in every program (3 until 1 Dec 2026), in the licence each program reads
select pg_temp.check((public.licence_json(:'ws') -> 'seats' ->> 'included')::int = 5, 'licence: 5 included');

-- the US$1 payment test: Riyeser's HQ owner only, on its own, monthly, charged today, never halved, switches nothing on
insert into public.hq_staff (user_id, display_name, role) values ('11111111-1111-1111-1111-111111111111', 'Alex', 'owner');
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(public.billing_test_ok(), 'the HQ owner sees the payment test');
select public.billing_quote(:'ws', array['payment_test'], 1, 'monthly') as q \gset
select pg_temp.check((:'q'::json ->> 'amount')::numeric = 1 and (:'q'::json ->> 'charged_today')::boolean
  and not (:'q'::json ->> 'early_bird')::boolean and :'q'::json ->> 'first_amount' is null, 'US$1, today, no launch offer: ' || :'q');
do $$ begin
  perform public.billing_quote((select id from public.workspaces where name = 'Sample Plumbing'), array['payment_test', 'basic'], 1, 'monthly');
  raise exception 'FAILED: with other programs';
exception when others then if sqlerrm not like '%on its own%' then raise; end if; end $$;
do $$ begin
  perform public.billing_quote((select id from public.workspaces where name = 'Sample Plumbing'), array['payment_test'], 1, 'yearly');
  raise exception 'FAILED: yearly';
exception when others then if sqlerrm not like '%on its own, monthly%' then raise; end if; end $$;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.create_team('Corner Cafe', 'Kim') as ws2 \gset
select pg_temp.check(not public.billing_test_ok(), 'a customer doesn''t see it');
do $$ begin
  perform public.billing_quote((select id from public.workspaces where name = 'Corner Cafe'), array['payment_test'], 1, 'monthly');
  raise exception 'FAILED: a customer bought the payment test';
exception when others then if sqlerrm not like 'Choose a program%' then raise; end if; end $$;
reset role;
insert into public.company_modules (workspace_id, module, status, paid_until) values (:'ws', 'payment_test', 'active', current_date + 30);
select pg_temp.check(not ((public.licence_json(:'ws') -> 'modules')::jsonb ? 'payment_test') and public.company_monthly(:'ws') = 10,
  'paid, it switches nothing on and isn''t in HQ''s estimate');
select pg_temp.check(public.module_label('payment_test') = 'Payment test (US$1)', 'its name');

select 'ALL PRO TOOLS TESTS PASSED';
