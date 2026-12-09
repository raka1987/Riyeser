\set ON_ERROR_STOP on
-- These rules are the retired programs' (only Invoices and POS are live from 9 Dec 2026): switch them back on to test them.
insert into public.hq_settings (key, value) values ('programs.live', 'invoices,pos,basic,plus,bookings,calls,payroll,as_built,estimate,' || array_to_string(public.pro_tool_modules(), ','))
  on conflict (key) do update set value = excluded.value;
-- Pricing v4 with the 10 Pro Tools Windows programs (Assets, Desk, Sign, Inspect, Vault, Reports, Fleet, Compliance,
-- Automate, Draw) in the Pro Tools plan, Business Suite's prices, and the US$1 payment test. Run on an empty
-- PostgreSQL 16 database: supabase-stub.sql, then ../team-chat.sql, then this file. Ends with ALL PRO TOOLS TESTS PASSED.
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$ begin
  if ok is not true then raise exception 'FAILED: %', what; end if; end $$;
-- a plan's monthly total: founding = the founding price
create function pg_temp.total(mods text[], users jsonb, tills int, billing text, founding boolean) returns numeric language sql as $$
  select (public.riyeser_plan(mods, 5, users, tills, 0, billing, founding) ->> 'total')::numeric $$;

set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_team('Sample Plumbing', 'Alex') as ws \gset
reset role;

-- the 10 programs are in Pro Tools
select pg_temp.check(cardinality(public.pro_tool_modules()) = 10, 'ten programs');
select pg_temp.check((select bool_and(public.riyeser_plan_of(m) = 'pro') from unnest(public.pro_tool_modules()) m), 'each is in Pro Tools');
select pg_temp.check(public.riyeser_plan_mods('pro') @> (public.pro_tool_modules() || array['basic', 'estimate', 'as_built']), 'Pro Tools switches them all on');
select pg_temp.check(public.billing_mods(array['pro_vault']) @> array['basic', 'estimate', 'pro_assets', 'pro_draw'], 'buying one brings the whole plan');
select pg_temp.check(public.module_label('pro_vault') = 'Vault' and public.module_label('pro_compliance') = 'Compliance', 'names');

-- Pro Tools prices: US$15 founding, US$29 after; 5 users included, US$5 each extra; one line however many programs
select pg_temp.check(pg_temp.total(array['pro_assets'], null, 1, 'monthly', true) = 15, 'Assets alone: the Pro Tools plan, US$15 founding');
select pg_temp.check(pg_temp.total(array['pro_assets'], null, 1, 'monthly', false) = 29, 'US$29 after the founding months');
select pg_temp.check(pg_temp.total(array['pro_assets', 'pro_fleet', 'basic', 'estimate'], null, 1, 'monthly', true) = 15
  and jsonb_array_length(public.riyeser_plan(array['pro_assets', 'pro_fleet', 'basic'], 5, null, 1, 0, 'monthly', true) -> 'lines') = 1, 'many Pro Tools: still one US$15 line');
select pg_temp.check(pg_temp.total(array['pro_inspect'], '{"pro": 7}', 1, 'monthly', true) = 25, 'Pro Tools with 7 users: 15 + 2 x 5');
select pg_temp.check(pg_temp.total(array['pro_inspect'], null, 1, 'yearly', true) = 150, 'yearly: 10 months');

-- Business Suite prices: US$25 founding, US$49 after; 5 users, US$5 each extra; 2 registers, US$15 each extra
select pg_temp.check(pg_temp.total(array['pos'], null, 1, 'monthly', true) = 25, 'Business Suite: US$25 founding');
select pg_temp.check(pg_temp.total(array['plus', 'payroll'], null, 1, 'monthly', false) = 49, 'US$49 after');
select pg_temp.check(pg_temp.total(array['pos'], '{"business": 8}', 3, 'monthly', true) = 25 + 15 + 15, '8 users and 3 registers: 25 + 3 x 5 + 1 x 15');
select pg_temp.check(pg_temp.total(array['pos'], null, 2, 'monthly', true) = 25, '2 registers included');
-- both plans
select pg_temp.check(pg_temp.total(array['pro_vault', 'calls'], null, 1, 'monthly', true) = 40, 'both plans: 15 + 25');
select pg_temp.check(pg_temp.total(array['pro_vault', 'calls'], null, 1, 'monthly', false) = 78, 'both plans after: 29 + 49');

-- billing_terms (what PayPal and bank invoices charge): the founding price while places are left
-- (#34: the regular amount is the list price; the founding price is first_amount for the founding months)
select public.billing_terms(:'ws', array['pro_sign'], 5, 'monthly') as t \gset
select pg_temp.check((:'t'::json ->> 'amount')::numeric = 29 and (:'t'::json ->> 'first_amount')::numeric = 15
  and (:'t'::json ->> 'early_cycles')::int = 12, 'terms: US$15 for 12 months, then 29: ' || :'t');
select public.billing_terms(:'ws', array['pro_sign'], 5, 'yearly') as ty \gset
select pg_temp.check((:'ty'::json ->> 'amount')::numeric = 290 and (:'ty'::json ->> 'first_amount')::numeric = 150, 'terms: yearly 150 the first year, then 290: ' || :'ty');

-- paying switches the programs on in the licence they read
select pg_temp.check((public.licence_json(:'ws') -> 'modules')::jsonb ? 'pro_assets'
  and (public.licence_json(:'ws') -> 'modules' -> 'pro_draw' ->> 'status') = 'trial', 'every Pro Tool in the licence, on trial');
select public.licence_set_module(:'ws', 'pro_vault', 'active', null, current_date + 30);
select pg_temp.check((public.licence_json(:'ws') -> 'modules' -> 'pro_vault' ->> 'status') = 'active', 'paying switches Vault on');
do $$ begin
  insert into public.company_modules (workspace_id, module, status) values ((select id from public.workspaces limit 1), 'pro_nothing', 'active');
  raise exception 'FAILED: unknown module allowed';
exception when check_violation then null; end $$;

-- the US$1 payment test: Riyeser's HQ owner only, on its own, monthly, charged today, never a founding place
insert into public.hq_staff (user_id, display_name, role) values ('11111111-1111-1111-1111-111111111111', 'Alex', 'owner');
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check(public.billing_test_ok(), 'the HQ owner sees the payment test');
select public.billing_quote(:'ws', array['payment_test'], 1, 'monthly') as q \gset
select pg_temp.check((:'q'::json ->> 'amount')::numeric = 1 and (:'q'::json ->> 'charged_today')::boolean
  and not (:'q'::json ->> 'early_bird')::boolean and json_array_length(:'q'::json -> 'modules') = 1, 'US$1, today, no founding place: ' || :'q');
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
select pg_temp.check(not ((public.licence_json(:'ws') -> 'modules')::jsonb ? 'payment_test'), 'paid, it switches nothing on');
select pg_temp.check(public.module_label('payment_test') = 'Payment test (US$1)', 'its name');

select 'ALL PRO TOOLS TESTS PASSED';
