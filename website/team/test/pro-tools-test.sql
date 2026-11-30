\set ON_ERROR_STOP on
-- Riyeser Pro Tools billing (Assets, Desk, Sign, Inspect, Vault, Reports, Fleet, Compliance, Automate, Draw). Run on an
-- empty PostgreSQL 16 database: supabase-stub.sql, then ../team-chat.sql, then this file. It ends with
-- ALL PRO TOOLS TESTS PASSED. Each program: US$10 a month, 3 users included, US$3 each extra user, monthly or yearly
-- (10 months for 12), never in a bundle, not part of the launch offer; paying switches the program on in the signed licence. Synthetic data only.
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
select pg_temp.check(public.riyeser_price('extra_user_pro') = 3 and public.riyeser_price('extra_user') = 7, 'extra users: US$3 Pro Tools, US$7 the rest');
select pg_temp.check(public.module_label('pro_vault') = 'Vault' and public.module_label('pro_compliance') = 'Compliance', 'names');
select pg_temp.check(pg_temp.total(array['pro_assets'], null, 'monthly', false) = 10, 'Assets alone, 3 users: 10');
select pg_temp.check(pg_temp.total(array['pro_assets'], '{"pro_assets": 5}', 'monthly', false) = 16, 'Assets with 5 users: 10 + 2 x 3');
select pg_temp.check(pg_temp.total(array['pro_assets', 'pro_fleet', 'pro_sign'], '{"pro_fleet": 4}', 'monthly', false) = 33, 'three programs, one extra user');
select pg_temp.check(pg_temp.total(array['basic', 'pro_assets'], '{"basic": 4, "pro_assets": 4}', 'monthly', false) = 10 + 7 + 10 + 3, 'mixed: each program its own extra-user price');
-- the launch offer halves the rest, never the Pro Tools
select pg_temp.check(pg_temp.total(array['basic', 'pro_assets'], null, 'monthly', true) = 5 + 10, 'launch offer: Basics halved, Assets full price');
select pg_temp.check(pg_temp.total(array['pro_draw'], '{"pro_draw": 6}', 'monthly', true) = 19, 'launch offer: Draw full price with its users');
-- never part of the Business bundle, which still applies to its own programs
select pg_temp.check(public.riyeser_plan(array['plus', 'bookings', 'calls', 'payroll', 'pos', 'pro_inspect'], 3, null, 1, 0, 'monthly', false) ->> 'bundle' = 'business'
  and pg_temp.total(array['plus', 'bookings', 'calls', 'payroll', 'pos', 'pro_inspect'], null, 'monthly', false) = 99 + 10, 'bundle + Inspect');
select pg_temp.check(public.billing_mods(array['pro_reports', 'junk', 'basic']) = array['basic', 'pro_reports'], 'billing_mods keeps them, drops junk');

-- monthly or yearly (10 months for 12), in the same subscription as the rest
select pg_temp.check((public.billing_terms(:'ws', array['pro_assets'], 3, 'monthly', '{"pro_assets": 4}') ->> 'amount')::numeric = 13, 'terms: monthly 13');
select pg_temp.check((public.billing_terms(:'ws', array['pro_assets'], 3, 'monthly') ->> 'extra_user_pro')::numeric = 3, 'terms say US$3');
select pg_temp.check((public.billing_terms(:'ws', array['pro_assets', 'basic'], 3, 'monthly') ->> 'first_amount')::numeric = 15, 'terms: launch offer only on Basics');
select pg_temp.check((public.billing_terms(:'ws', array['pro_assets'], 3, 'yearly') ->> 'amount')::numeric = 100, 'Assets yearly: US$100 (10 months for 12)');
select pg_temp.check((public.billing_terms(:'ws', array['pro_assets'], 3, 'yearly', '{"pro_assets": 5}') ->> 'amount')::numeric = 160, 'Assets yearly, 5 users: 100 + 2 x 30');
select pg_temp.check((public.billing_terms(:'ws', array['plus', 'bookings', 'calls', 'payroll', 'pos', 'pro_assets'], 3, 'yearly') ->> 'amount')::numeric = 990 + 100,
  'the Business bundle yearly plus Assets yearly, one subscription: 1090');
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

select 'ALL PRO TOOLS TESTS PASSED';
