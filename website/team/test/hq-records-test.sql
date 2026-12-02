-- HQ Phase 3: HQ's own records (incidents and the public status page, known issues, bugs, releases, tasks, privacy and
-- restore requests, suppliers, policies, feedback, outside-service settings), notifications and the recovery page.
-- On a fresh test database: supabase-stub.sql, team-chat.sql, then this. Ends with ALL HQ RECORDS TESTS PASSED.
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.refused(sql text, what text) returns void language plpgsql as $$ begin
  begin execute sql; raise exception 'NOT REFUSED: %', what; exception when others then if sqlerrm like 'NOT REFUSED%' then raise; end if; end; end $$;

-- the people: an Owner, Support, Developer, Sales, a second Owner; someone in no HQ role; a customer business
insert into auth.users (id, email) values ('c0000000-0000-4000-8000-000000000001', 'own@riyeser.test'), ('c0000000-0000-4000-8000-000000000002', 'sup@riyeser.test'),
  ('c0000000-0000-4000-8000-000000000003', 'dev@riyeser.test'), ('c0000000-0000-4000-8000-000000000004', 'sales@riyeser.test'),
  ('c0000000-0000-4000-8000-000000000005', 'own2@riyeser.test'), ('c0000000-0000-4000-8000-000000000009', 'cust@shop.test') on conflict do nothing;
insert into public.hq_staff (user_id, display_name, role) values ('c0000000-0000-4000-8000-000000000001', 'Ola Owner', 'owner'),
  ('c0000000-0000-4000-8000-000000000002', 'Sue Support', 'support'), ('c0000000-0000-4000-8000-000000000003', 'Dev Dan', 'developer'),
  ('c0000000-0000-4000-8000-000000000004', 'Sal Sales', 'sales'), ('c0000000-0000-4000-8000-000000000005', 'Oscar Owner', 'owner');
set role authenticated;
select pg_temp.as_user('c0000000-0000-4000-8000-000000000009');
select public.create_team('Customer Shop', 'Cara') as ws \gset

-- 1. an incident: made by the Owner, an internal note and a public update; only the public parts reach the status page
select pg_temp.as_user('c0000000-0000-4000-8000-000000000001');
select public.hq_record_save('incident', null, jsonb_build_object('title', 'Riyeser Link Chat calls dropping', 'priority', 'urgent',
  'workspace_id', :'ws', 'data', jsonb_build_object('service', 'Riyeser Link Chat calls', 'impact', 'major', 'public', true,
  'public_title', 'Some calls are dropping', 'cause', 'TURN server restarted (internal)', 'secret_field', 'dropped', 'tickets', 'T-1, T-2, T-1')), 'Started 9:10am') ->> 'id' as inc \gset
select set_config('x.inc', :'inc', false);
do $$ declare r json; begin
  r := public.hq_record_get(current_setting('x.inc')::uuid);
  assert r ->> 'ref' like 'INC-%' and r ->> 'status' = 'investigating', 'made, first status: ' || (r ->> 'status');
  assert r -> 'data' ->> 'secret_field' is null, 'fields not listed for the kind are dropped';
  assert json_array_length(r -> 'data' -> 'tickets') = 2, 'ticket list: no repeats';
  assert json_array_length(r -> 'timeline') = 2, 'timeline: made + note';
  perform public.hq_record_note(current_setting('x.inc')::uuid, 'Internal: restarting TURN on the backup', false);
  perform public.hq_record_note(current_setting('x.inc')::uuid, 'We''re looking into calls dropping.', true);
end $$;
reset role;
set role anon;
do $$ declare s json := public.public_status(); t text := public.public_status()::text; begin
  assert json_array_length(s -> 'open') = 1 and s -> 'open' -> 0 ->> 'title' = 'Some calls are dropping', 'status page: the public title';
  assert json_array_length(s -> 'open' -> 0 -> 'updates') = 1, 'status page: only the public update';
  assert t not like '%TURN%' and t not like '%Customer Shop%' and t not like '%Ola%' and t not like '%internal%', 'nothing internal, no business, no staff';
end $$;
select pg_temp.refused('select public.hq_records_list(''incident'')', 'anon lists incidents');
reset role; set role authenticated;

-- 2. who can do what
select pg_temp.as_user('c0000000-0000-4000-8000-000000000004');   -- Sales: can see incidents (overview.view), can't change them
do $$ begin assert (public.hq_records_list('incident') ->> 'total')::int = 1 and not (public.hq_records_list('incident') ->> 'can_manage')::boolean, 'sales sees, can''t manage'; end $$;
select pg_temp.refused(format('select public.hq_record_save(%L, %L, %L)', 'incident', :'inc', '{"status":"resolved"}'), 'sales resolved an incident');
select pg_temp.refused('select public.hq_records_list(''privacy_request'')', 'sales saw privacy requests');
select pg_temp.refused('select public.hq_records_list(''nonsense'')', 'a made-up kind');
select pg_temp.as_user('c0000000-0000-4000-8000-000000000009');   -- a customer: nothing at all
select pg_temp.refused('select public.hq_records_list(''task'')', 'a customer listed HQ tasks');
select pg_temp.refused('select public.hq_notifications()', 'a customer read HQ notifications');
select pg_temp.refused(format('select public.hq_record_get(%L)', :'inc'), 'a customer opened an incident');

-- 3. known issue linked to two tickets; bug; release with the bug; statuses checked
select pg_temp.as_user('c0000000-0000-4000-8000-000000000002');   -- Support can see known issues
do $$ begin assert (public.hq_records_list('known_issue') ->> 'total') is not null, 'support sees known issues'; end $$;
select pg_temp.as_user('c0000000-0000-4000-8000-000000000001');
select public.hq_record_save('known_issue', null, '{"title": "POS receipt prints twice", "data": {"product": "POS", "versions": "2.11.8", "workaround": "Turn off Print on save", "tickets": ["T-10234", "T-10240"]}}') ->> 'id' as ki \gset
select public.hq_record_save('bug', null, jsonb_build_object('title', 'Receipt sent to the printer twice', 'data', jsonb_build_object('product', 'POS', 'known_issue', 'KI', 'tickets', '["T-10234"]'::jsonb))) ->> 'id' as bug \gset
select public.hq_record_save('release', null, '{"title": "POS 2.11.9", "data": {"product": "POS", "version": "2.11.9", "bugs": ["BUG-1"], "rollback": "Reinstall 2.11.8"}}') ->> 'id' as rel \gset
select set_config('x.ki', :'ki', false);
do $$ declare r json := public.hq_record_get(current_setting('x.ki')::uuid); begin
  assert json_array_length(r -> 'data' -> 'tickets') = 2, 'two tickets on one known issue'; end $$;
select pg_temp.refused(format('select public.hq_record_save(%L, %L, %L)', 'known_issue', :'ki', '{"status":"done"}'), 'a status that kind doesn''t have');
select public.hq_record_save('known_issue', :'ki', '{"status": "fixed", "data": {"bug": "BUG-1"}}', 'Fixed in 2.11.9') ->> 'closed_at' is not null as closed \gset

-- 4. tasks: made for someone; only they, whoever made it, or a manager can change it; overdue shows
select public.hq_record_save('task', null, jsonb_build_object('title', 'Call Customer Shop about setup', 'owner', 'c0000000-0000-4000-8000-000000000002', 'due_at', (current_date - 1)::text)) ->> 'id' as task \gset
select pg_temp.as_user('c0000000-0000-4000-8000-000000000003');   -- the developer: not theirs
select pg_temp.refused(format('select public.hq_record_save(%L, %L, %L)', 'task', :'task', '{"status":"done"}'), 'someone else closed the task');
select pg_temp.as_user('c0000000-0000-4000-8000-000000000002');   -- Sue: it's hers
do $$ declare n json := public.hq_notifications(); begin
  assert exists (select 1 from json_array_elements(n -> 'items') x where x ->> 'kind' = 'task' and x ->> 'title' = 'Task overdue'), 'Sue is told her task is overdue';
  assert (n ->> 'unread')::int >= 1, 'unread counted';
  perform public.hq_notifications_read(array(select x ->> 'key' from json_array_elements(n -> 'items') x));
  assert (public.hq_notifications() ->> 'unread')::int = 0, 'all read';
  assert (select count(*) from json_array_elements(public.hq_notifications_mute(array['task']) -> 'items') x where x ->> 'kind' = 'task') = 0, 'muted tasks: none shown';
  perform public.hq_notifications_mute('{}');
end $$;
select set_config('x.task', :'task', false);
do $$ begin assert public.hq_record_save('task', current_setting('x.task')::uuid, '{"status":"done"}') ->> 'status' = 'done', 'Sue closes her own task'; end $$;

-- 5. restore request: asked by one Owner, can't be approved by the same person; approved by the other Owner only
select pg_temp.as_user('c0000000-0000-4000-8000-000000000001');
select public.hq_record_save('restore_request', null, '{"title": "Practise restoring last night''s copy", "data": {"database": "team", "reason": "Monthly practice", "scope": "Throwaway database only"}}') ->> 'id' as rst \gset
select pg_temp.refused(format('select public.hq_record_save(%L, %L, %L)', 'restore_request', :'rst', '{"status":"approved"}'), 'approved their own restore');
select pg_temp.as_user('c0000000-0000-4000-8000-000000000005');
do $$ begin assert exists (select 1 from json_array_elements(public.hq_notifications() -> 'items') x where x ->> 'kind' = 'restore'), 'the other Owner is told'; end $$;
select public.hq_record_save('restore_request', :'rst', '{"status":"approved"}') ->> 'status' = 'approved' as approved \gset
do $$ declare r json := public.hq_recovery(); begin
  assert (r ->> 'rpo_hours')::int = 6 and (r ->> 'rto_hours')::int = 4 and json_array_length(r -> 'requests') = 1, 'recovery page: targets and the request';
end $$;

-- 6. privacy request (Owner) and an outside-service setting: saved, never connected
select public.hq_record_save('privacy_request', null, jsonb_build_object('title', 'Delete my account', 'workspace_id', :'ws', 'due_at', (current_date + 30)::text,
  'data', '{"request": "delete", "identity_checked": "true", "legal_deadline": "2027-01-01", "request_bogus": "x"}'::jsonb)) -> 'data' ->> 'identity_checked' = 'true' as pr \gset
select public.hq_record_save('integration', null, '{"title": "Support email", "status": "waiting_for_approval", "data": {"service": "Inbound and outbound email", "provider": "e.g. Postmark or Resend", "estimated_cost": "about US$15 a month", "requirements": "A sending domain and DNS records"}}') ->> 'status' as ints \gset

-- 7. the HQ history has every change, without personal details
reset role;
do $$ begin
  assert (select count(*) from public.hq_audit where action like 'record.%') >= 10, 'every change is in the HQ history';
  assert not exists (select 1 from public.hq_audit where action like 'record.%' and details::text ~* 'delete my account|Mere|Cara'), 'no personal details in the history';
end $$;
-- 8. P3-036: As Built files: "not set up" until a files copy passes, then on the recovery page
set role authenticated; select pg_temp.as_user('c0000000-0000-4000-8000-000000000001');
do $$ begin assert json_array_length(public.hq_recovery() -> 'not_covered') = 1, 'files copy not set up: said so'; end $$;
reset role; select public.ops_record_run('files_backup', 'asbuilt', true, null, '{"files": 3}', null);
set role authenticated; select pg_temp.as_user('c0000000-0000-4000-8000-000000000001');
do $$ declare r json := public.hq_recovery(); begin
  assert json_array_length(r -> 'not_covered') = 0, 'files copy passed: nothing left uncovered';
  assert exists (select 1 from json_array_elements(r -> 'jobs') j where j ->> 'job' = 'files_backup' and (j ->> 'ok')::boolean), 'the files copy is on the recovery page';
end $$;
reset role;
select 'ALL HQ RECORDS TESTS PASSED';
