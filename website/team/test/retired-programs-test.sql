-- Only Invoices and POS (owner, 9 Dec 2026): every other program is retired. Its licence says it has ended, so installed
-- copies stop at their next licence check; nobody can start it; riyeser.com/link doesn't list it; nothing is deleted.
-- Run on an empty PostgreSQL 16 database after test/supabase-stub.sql and ../team-chat.sql.
-- Ends with ALL RETIRED PROGRAMS TESTS PASSED.
\set ON_ERROR_STOP on
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e0000000-0000-4000-8000-000000000001', 'rae@rp.test', now(), '{"riyeser_signup": {"you": "Rae", "country": "Australia", "v": 2, "terms": "2026-12"}}');
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal1')::text, false); end $$;
set role authenticated;
select pg_temp.as_user('e0000000-0000-4000-8000-000000000001');
select public.provision_signup() ->> 'workspace_id' as ws \gset
reset role;
select set_config('test.ws', :'ws', false);

-- A business that had paid for Accounting Plus and Payroll until next year, and was trying Bookings and a Pro Tool.
insert into public.company_modules (workspace_id, module, status, trial_ends, paid_until) values
  (:'ws', 'plus', 'active', null, current_date + 200), (:'ws', 'payroll', 'active', null, current_date + 200),
  (:'ws', 'bookings', 'trial', current_date + 20, null), (:'ws', 'pro_fleet', 'trial', current_date + 20, null),
  (:'ws', 'pos', 'active', null, current_date + 200)
  on conflict (workspace_id, module) do update set status = excluded.status, trial_ends = excluded.trial_ends, paid_until = excluded.paid_until;

do $$ declare ws uuid := current_setting('test.ws')::uuid; l json; m text; begin
  assert public.riyeser_live_products() = array['invoices', 'pos'], 'only Invoices and POS are live';
  l := public.licence_json(ws);
  foreach m in array array['basic', 'plus', 'bookings', 'calls', 'payroll', 'as_built', 'estimate', 'pro_fleet', 'pro_draw'] loop
    assert (l -> 'modules' -> m ->> 'active')::boolean is false, m || ' is off in the licence: ' || (l -> 'modules' -> m);
    assert l -> 'modules' -> m ->> 'status' = 'ended' and (l -> 'modules' -> m ->> 'retired')::boolean, m || ' has ended (retired)';
  end loop;
  assert (l -> 'modules' -> 'pos' ->> 'active')::boolean and l -> 'modules' -> 'pos' ->> 'status' = 'active', 'POS keeps working: ' || (l -> 'modules' -> 'pos');
  -- nothing is deleted: the paid and trial rows are as they were
  assert (select count(*) from company_modules where workspace_id = ws and module in ('plus', 'payroll', 'bookings', 'pro_fleet')) = 4, 'rows kept';
  assert (select status from company_modules where workspace_id = ws and module = 'plus') = 'active', 'plus row unchanged';
  -- the US$1 payment test isn't a program
  assert not public.riyeser_retired('payment_test'), 'payment test not retired';
  assert not public.riyeser_retired('invoices') and not public.riyeser_retired('pos'), 'Invoices and POS live';
end $$;

set role authenticated;
select pg_temp.as_user('e0000000-0000-4000-8000-000000000001');
do $$ declare ws uuid := current_setting('test.ws')::uuid; p json; ok boolean := false; begin
  -- riyeser.com/link lists only Invoices and POS, even though the business paid for Accounting Plus and Payroll
  p := public.my_products(ws);
  assert json_array_length(p) = 2 and p -> 0 ->> 'module' = 'invoices' and p -> 1 ->> 'module' = 'pos', 'only Invoices and POS listed: ' || p;
  -- a retired program can't be started from a program's sign-in
  begin perform public.activate_product(ws, 'basic'); exception when others then ok := true; end;
  assert ok, 'starting Accounting Basics is refused';
  ok := false;
  begin perform public.activate_product(ws, 'estimate'); exception when others then ok := true; end;
  assert ok, 'starting Estimate is refused';
  -- Invoices still starts its 30 days
  assert (public.activate_product(ws, 'invoices') ->> 'started')::boolean, 'Invoices trial starts';
  -- customers can't see or change the list
  ok := false;
  begin perform 1 from public.hq_settings; exception when others then ok := true; end;
  assert ok, 'hq_settings is closed to customers';
end $$;
reset role;

-- Bringing a program back is putting it on the list: Accounting Plus's paid months are still there.
insert into public.hq_settings (key, value) values ('programs.live', 'invoices, pos, plus') on conflict (key) do update set value = excluded.value;
do $$ declare ws uuid := current_setting('test.ws')::uuid; l json; begin
  l := public.licence_json(ws);
  assert (l -> 'modules' -> 'plus' ->> 'active')::boolean and l -> 'modules' -> 'plus' ->> 'status' = 'active', 'plus back: ' || (l -> 'modules' -> 'plus');
  assert not (l -> 'modules' -> 'payroll' ->> 'active')::boolean, 'payroll still off';
end $$;
delete from public.hq_settings where key = 'programs.live';

select 'ALL RETIRED PROGRAMS TESTS PASSED';
