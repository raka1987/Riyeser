-- Each program reports itself (owner, 11 Dec 2026): Riyeser Invoices and POS say which of them runs on a PC, and what
-- Riyeser Central sent before (deleted programs) is dropped. HQ's Programs tab also gets Invoices.
-- Run on an empty PostgreSQL 16 database after test/supabase-stub.sql and ../team-chat.sql.
-- Ends with ALL REPORT PROGRAM TESTS PASSED.
\set ON_ERROR_STOP on
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1000000-0000-4000-8000-000000000001', 'rp@rp.test', now(), '{"riyeser_signup": {"you": "Rae", "country": "Fiji", "v": 2, "terms": "2026-12"}}'),
  ('e1000000-0000-4000-8000-000000000002', 'out@rp.test', now(), '{"riyeser_signup": {"you": "Out", "country": "Fiji", "v": 2, "terms": "2026-12"}}');
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal1')::text, false); end $$;
set role authenticated;
select pg_temp.as_user('e1000000-0000-4000-8000-000000000001');
select public.provision_signup() ->> 'workspace_id' as ws \gset
select pg_temp.as_user('e1000000-0000-4000-8000-000000000002');
select public.provision_signup() ->> 'workspace_id' as ws2 \gset
reset role;
select set_config('test.ws', :'ws', false), set_config('test.ws2', :'ws2', false);

-- The PC as Riyeser Central left it: every program it ever saw, and no 'at' on any of them
insert into public.devices (id, workspace_id, user_id, device_name, platform, app_version, programs, programs_at, last_seen) values
  ('d1000000-0000-4000-8000-000000000001', :'ws', 'e1000000-0000-4000-8000-000000000001', 'MSI', 'win32', '1.8.8',
   '[{"id":"accounting-basics","version":"2.10.1"},{"id":"bookings","version":"2.10.1"},{"id":"pos","version":"2.10.1"},{"id":"linkoffice","version":"1.3.1"}]',
   now() - interval '13 days', now() - interval '13 days');

set role authenticated;
select pg_temp.as_user('e1000000-0000-4000-8000-000000000001');
select public.report_program(:'ws', 'd1000000-0000-4000-8000-000000000001', 'pos', '2.19.0', 'MSI', 'win32');
reset role;
do $$ declare p jsonb; begin
  select programs into p from public.devices where id = 'd1000000-0000-4000-8000-000000000001';
  assert jsonb_array_length(p) = 1 and p -> 0 ->> 'id' = 'pos' and p -> 0 ->> 'version' = '2.19.0' and p -> 0 ? 'at',
    'only POS, as POS reported it: Central''s old list is gone: ' || p;
  assert (select last_seen > now() - interval '1 minute' and app_version = '1.8.8' from public.devices where id = 'd1000000-0000-4000-8000-000000000001'),
    'seen now (its link version stays as it was)';
end $$;

set role authenticated;
select pg_temp.as_user('e1000000-0000-4000-8000-000000000001');
select public.report_program(:'ws', 'd1000000-0000-4000-8000-000000000001', 'invoices', '2.19.0', 'MSI', 'win32');
select public.report_program(:'ws', 'd1000000-0000-4000-8000-000000000001', 'pos', '2.20.0', 'MSI', 'win32');
reset role;
do $$ declare p jsonb; begin
  select programs into p from public.devices where id = 'd1000000-0000-4000-8000-000000000001';
  assert jsonb_array_length(p) = 2 and p -> 0 ->> 'id' = 'invoices' and p -> 1 ->> 'id' = 'pos' and p -> 1 ->> 'version' = '2.20.0',
    'both programs on the PC, each with its own version: ' || p;
end $$;

-- a new PC is linked by its first report; a retired program, another business's PC or a stranger are refused
set role authenticated;
select pg_temp.as_user('e1000000-0000-4000-8000-000000000001');
select public.report_program(:'ws', 'd1000000-0000-4000-8000-000000000002', 'invoices', '2.19.0', 'Front desk', 'win32');
do $$ declare ok boolean; begin
  begin perform public.report_program(current_setting('test.ws')::uuid, 'd1000000-0000-4000-8000-000000000001', 'bookings', '1', null, null); ok := true;
  exception when others then ok := false; end;
  assert not ok, 'a deleted program can''t report';
end $$;
select pg_temp.as_user('e1000000-0000-4000-8000-000000000002');
do $$ declare ok boolean; begin
  begin perform public.report_program(current_setting('test.ws')::uuid, 'd1000000-0000-4000-8000-000000000001', 'pos', '1', null, null); ok := true;
  exception when others then ok := false; end;
  assert not ok, 'someone outside the business can''t report for it';
  begin perform public.report_program(current_setting('test.ws2')::uuid, 'd1000000-0000-4000-8000-000000000001', 'pos', '1', null, null); ok := true;
  exception when others then ok := false; end;
  assert not ok, 'a PC of another business can''t be taken over';
end $$;
reset role;
do $$ begin
  assert (select workspace_id = current_setting('test.ws')::uuid and programs -> 0 ->> 'id' = 'invoices' and device_name = 'Front desk'
          from public.devices where id = 'd1000000-0000-4000-8000-000000000002'), 'a PC not linked yet is linked by its first report';
end $$;

-- HQ's Programs tab: Invoices is there, with its own product state, next to POS
insert into public.hq_staff (user_id, display_name, role, active) values ('e1000000-0000-4000-8000-000000000002', 'HQ Test', 'owner', true)
  on conflict do nothing;
do $$ declare ws uuid := current_setting('test.ws')::uuid; l jsonb; begin
  l := (select json_build_object('licence', (select x.l || jsonb_build_object('modules', coalesce(x.l -> 'modules', '{}'::jsonb)
        || jsonb_build_object('invoices', public.product_state(ws, 'invoices')::jsonb)) from (select licence_json(ws)::jsonb l) x)))::jsonb -> 'licence';
  assert l -> 'modules' ? 'invoices' and l -> 'modules' ? 'pos', 'Invoices and POS both in the licence HQ shows: ' || (l -> 'modules');
end $$;

select 'ALL REPORT PROGRAM TESTS PASSED';
