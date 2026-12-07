-- Remote fix (owner, 7 Dec 2026: "fix buttons only"): Riyeser Support asks a customer's PC to do one fixed thing, and the
-- person at that PC allows it there. Who may send, the fixed list (no commands), only the PC's own person sees and answers
-- its requests, another business never does, expiry, cancel, done/failed, and the HQ and business histories.
-- On a fresh test database: supabase-stub.sql, team-chat.sql, then this. Ends with ALL REMOTE FIX TESTS PASSED.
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

-- HQ: an Owner, Support (no remote fix until the Owner ticks it), Developer. Customers: Cara owns Customer Shop (her PC),
-- Tom works there (his own PC); Kim owns Corner Cafe (her PC).
insert into auth.users (id, email) values ('f1000000-0000-4000-8000-000000000001', 'own@riyeser.test'), ('f1000000-0000-4000-8000-000000000002', 'sup@riyeser.test'),
  ('f1000000-0000-4000-8000-000000000003', 'dev@riyeser.test'), ('f1000000-0000-4000-8000-000000000009', 'cara@shop.test'),
  ('f1000000-0000-4000-8000-000000000008', 'tom@shop.test'), ('f1000000-0000-4000-8000-000000000007', 'kim@cafe.test') on conflict do nothing;
insert into public.hq_staff (user_id, display_name, role) values ('f1000000-0000-4000-8000-000000000001', 'Ola Owner', 'owner'),
  ('f1000000-0000-4000-8000-000000000002', 'Sue Support', 'support'), ('f1000000-0000-4000-8000-000000000003', 'Dev Dan', 'developer');
set role authenticated;
select pg_temp.as_user('f1000000-0000-4000-8000-000000000009');
select public.create_team('Customer Shop', 'Cara') as ws \gset
select invite_code as code from public.workspaces where id = :'ws' \gset
select pg_temp.as_user('f1000000-0000-4000-8000-000000000008'); select public.test_join(:'code', 'Tom');
select pg_temp.as_user('f1000000-0000-4000-8000-000000000007');
select public.create_team('Corner Cafe', 'Kim') as ws2 \gset
reset role;
insert into public.devices (id, workspace_id, user_id, device_name) values
  ('d1000000-0000-4000-8000-000000000001', :'ws', 'f1000000-0000-4000-8000-000000000009', 'FRONT-DESK'),
  ('d1000000-0000-4000-8000-000000000002', :'ws', 'f1000000-0000-4000-8000-000000000008', 'BACK-OFFICE'),
  ('d1000000-0000-4000-8000-000000000003', :'ws2', 'f1000000-0000-4000-8000-000000000007', 'CAFE-PC');
select set_config('x.ws', :'ws', false), set_config('x.ws2', :'ws2', false);
-- the tests below run as "authenticated", so the settings must be readable there
set role authenticated;

-- 1. who may send: only staff with support.remote_fix (the Owner role at first); customers and other staff are refused
select pg_temp.as_user('f1000000-0000-4000-8000-000000000002');
select pg_temp.refused($$select public.hq_remote_fix_send(current_setting('x.ws')::uuid, 'd1000000-0000-4000-8000-000000000001', 'recheck_licence', null, 'Licence shows expired', null)$$, 'Support without the tick');
select pg_temp.as_user('f1000000-0000-4000-8000-000000000003');
select pg_temp.refused($$select public.hq_remote_fix_list(current_setting('x.ws')::uuid)$$, 'Developer');
select pg_temp.as_user('f1000000-0000-4000-8000-000000000009');
select pg_temp.refused($$select public.hq_remote_fix_send(current_setting('x.ws')::uuid, 'd1000000-0000-4000-8000-000000000001', 'recheck_licence', null, 'I am staff', null)$$, 'a customer');
reset role;
do $$ begin assert not ('support.remote_fix' = any(public.hq_role_perms('support'))), 'Support doesn''t have it until the Owner ticks it';
  assert 'support.remote_fix' = any(public.hq_role_perms('owner')), 'the Owner role has it';
  assert not public.hq_is_never_perm('support.remote_fix'), 'it can be given'; end $$;
set role authenticated;

-- 2. the fixed list only; a reason; the PC must be this business's
select pg_temp.as_user('f1000000-0000-4000-8000-000000000001');
select pg_temp.refused($$select public.hq_remote_fix_send(current_setting('x.ws')::uuid, 'd1000000-0000-4000-8000-000000000001', 'run_command', null, 'Run cmd.exe please', null)$$, 'unknown action', 'Choose one of the fixes');
select pg_temp.refused($$select public.hq_remote_fix_send(current_setting('x.ws')::uuid, 'd1000000-0000-4000-8000-000000000001', 'repair_program', 'C:\Windows\evil.exe', 'Repair it', null)$$, 'program not on the list', 'Choose the program');
select pg_temp.refused($$select public.hq_remote_fix_send(current_setting('x.ws')::uuid, 'd1000000-0000-4000-8000-000000000001', 'repair_program', 'central', 'Repair it', null)$$, 'Central itself isn''t repaired this way', 'Choose the program');
select pg_temp.refused($$select public.hq_remote_fix_send(current_setting('x.ws')::uuid, 'd1000000-0000-4000-8000-000000000001', 'recheck_licence', null, 'x', null)$$, 'no reason', 'Give a reason');
select pg_temp.refused($$select public.hq_remote_fix_send(current_setting('x.ws')::uuid, 'd1000000-0000-4000-8000-000000000003', 'recheck_licence', null, 'Licence shows expired', null)$$, 'another business''s PC', 'isn''t linked to this business');
select public.hq_remote_fix_send(:'ws', 'd1000000-0000-4000-8000-000000000001', 'repair_program', 'pos', 'POS won''t open after update', null) ->> 'id' as r1 \gset
select public.hq_remote_fix_send(:'ws', 'd1000000-0000-4000-8000-000000000001', 'recheck_licence', 'pos', 'Licence shows expired', null) ->> 'id' as r2 \gset
select public.hq_remote_fix_send(:'ws', 'd1000000-0000-4000-8000-000000000001', 'send_diagnostics', null, 'Need a fresh report', null) ->> 'id' as r3 \gset
select pg_temp.refused($$select public.hq_remote_fix_send(current_setting('x.ws')::uuid, 'd1000000-0000-4000-8000-000000000001', 'restart_sync', null, 'One more please', null)$$, 'a fourth waiting', 'already has 3 requests waiting');
select set_config('x.r1', :'r1', false), set_config('x.r2', :'r2', false), set_config('x.r3', :'r3', false);
do $$ declare l json := public.hq_remote_fix_list(current_setting('x.ws')::uuid); begin
  assert json_array_length(l) = 3, 'HQ sees 3 requests';
  assert (select count(*) from json_array_elements(l) e where e ->> 'status' = 'waiting') = 3, 'all waiting';
  assert (select e ->> 'program' from json_array_elements(l) e where e ->> 'id' = current_setting('x.r2')) is null, 'program dropped when not repairing';
  assert (select e ->> 'label' from json_array_elements(l) e where e ->> 'id' = current_setting('x.r1')) like 'Repair Riyeser POS%', 'plain label';
  assert (select e ->> 'by' from json_array_elements(l) e where e ->> 'id' = current_setting('x.r1')) = 'Ola Owner', 'who asked';
end $$;

-- 3. only the PC's own person sees and answers its requests
select pg_temp.as_user('f1000000-0000-4000-8000-000000000008');   -- Tom, same business, another PC
do $$ begin assert json_array_length(public.remote_fix_waiting('d1000000-0000-4000-8000-000000000001')) = 0, 'Tom can''t see Cara''s PC''s requests';
  assert json_array_length(public.remote_fix_waiting('d1000000-0000-4000-8000-000000000002')) = 0, 'nothing for Tom''s PC'; end $$;
select pg_temp.refused($$select public.remote_fix_answer(current_setting('x.r1')::uuid, 'd1000000-0000-4000-8000-000000000001', true)$$, 'Tom allowing for Cara''s PC');
select pg_temp.refused($$select public.remote_fix_answer(current_setting('x.r1')::uuid, 'd1000000-0000-4000-8000-000000000002', true)$$, 'Tom allowing with his own PC', 'expired or was cancelled');
select pg_temp.as_user('f1000000-0000-4000-8000-000000000007');   -- Kim, another business
do $$ begin assert json_array_length(public.remote_fix_waiting('d1000000-0000-4000-8000-000000000001')) = 0, 'Kim sees nothing of Customer Shop'; end $$;
select pg_temp.refused($$select public.remote_fix_answer(current_setting('x.r1')::uuid, 'd1000000-0000-4000-8000-000000000003', true)$$, 'Kim with her own PC');
select pg_temp.as_user('f1000000-0000-4000-8000-000000000009');   -- Cara at FRONT-DESK
do $$ declare w json := public.remote_fix_waiting('d1000000-0000-4000-8000-000000000001'); begin
  assert json_array_length(w) = 3, 'Cara''s PC sees its 3 requests';
  assert w -> 0 ->> 'id' = current_setting('x.r1'), 'oldest first';
  assert w -> 0 ->> 'by' = 'Ola', 'first name only';
  assert w -> 0 ->> 'reason' = 'POS won''t open after update', 'the reason';
  assert w::text not like '%requested_by%', 'no staff ids';
  -- done before allowed is refused
  begin perform public.remote_fix_done(current_setting('x.r1')::uuid, 'd1000000-0000-4000-8000-000000000001', true, 'ok');
    raise exception 'NOT REFUSED'; exception when others then if sqlerrm = 'NOT REFUSED' then raise exception 'done before allowed'; end if; end;
  assert public.remote_fix_answer(current_setting('x.r1')::uuid, 'd1000000-0000-4000-8000-000000000001', true) = 'allowed', 'allowed';
  assert public.remote_fix_answer(current_setting('x.r2')::uuid, 'd1000000-0000-4000-8000-000000000001', false) = 'declined', 'declined';
  perform public.remote_fix_done(current_setting('x.r1')::uuid, 'd1000000-0000-4000-8000-000000000001', true, 'Riyeser POS 3.4.1 reinstalled');
  assert json_array_length(public.remote_fix_waiting('d1000000-0000-4000-8000-000000000001')) = 1, 'one still waiting';
end $$;
select pg_temp.refused($$select public.remote_fix_answer(current_setting('x.r1')::uuid, 'd1000000-0000-4000-8000-000000000001', true)$$, 'answered twice', 'expired or was cancelled');
select pg_temp.refused($$select public.remote_fix_done(current_setting('x.r2')::uuid, 'd1000000-0000-4000-8000-000000000001', true, 'ran anyway')$$, 'done after declined', 'wasn''t allowed');

-- 4. cancel, and expiry after 30 minutes
select pg_temp.as_user('f1000000-0000-4000-8000-000000000001');
select public.hq_remote_fix_cancel(:'r3');
select pg_temp.refused($$select public.hq_remote_fix_cancel(current_setting('x.r1')::uuid)$$, 'cancel a finished one', 'isn''t waiting');
select public.hq_remote_fix_send(:'ws', 'd1000000-0000-4000-8000-000000000001', 'restart_sync', null, 'Orders not arriving', null) ->> 'id' as r4 \gset
reset role;
select set_config('x.r4', (select id::text from public.remote_fix_requests where action = 'restart_sync'), false);
update public.remote_fix_requests set expires_at = now() - interval '1 second' where action = 'restart_sync';
set role authenticated;
select pg_temp.as_user('f1000000-0000-4000-8000-000000000009');
do $$ begin assert json_array_length(public.remote_fix_waiting('d1000000-0000-4000-8000-000000000001')) = 0, 'expired: not shown'; end $$;
select pg_temp.refused($$select public.remote_fix_answer(current_setting('x.r4')::uuid, 'd1000000-0000-4000-8000-000000000001', true)$$, 'allow after expiry', 'expired or was cancelled');

-- 4b. a fresh diagnostic report: only for an allowed send_diagnostics request on this PC; no new help request
select pg_temp.as_user('f1000000-0000-4000-8000-000000000001');
select public.hq_remote_fix_send(:'ws', 'd1000000-0000-4000-8000-000000000001', 'send_diagnostics', null, 'Need a fresh report', null) ->> 'id' as r5 \gset
select set_config('x.r5', :'r5', false);
select pg_temp.as_user('f1000000-0000-4000-8000-000000000009');
select pg_temp.refused($$select public.remote_fix_diagnostic(current_setting('x.r5')::uuid, 'd1000000-0000-4000-8000-000000000001', '{"product":"central"}')$$, 'report before allowed', 'wasn''t allowed');
select pg_temp.refused($$select public.remote_fix_diagnostic(current_setting('x.r1')::uuid, 'd1000000-0000-4000-8000-000000000001', '{"product":"central"}')$$, 'report on a repair request', 'wasn''t allowed');
do $$ declare ref text; begin
  perform public.remote_fix_answer(current_setting('x.r5')::uuid, 'd1000000-0000-4000-8000-000000000001', true);
  ref := public.remote_fix_diagnostic(current_setting('x.r5')::uuid, 'd1000000-0000-4000-8000-000000000001',
    '{"product":"central","central_version":"1.14.0","os":"Windows 11 Pro","log_lines":"started\nsync ok","programs":[{"id":"pos","version":"3.4.1"}]}');
  assert ref like 'DG-%', 'a diagnostic reference: ' || coalesce(ref, 'none');
  perform public.remote_fix_done(current_setting('x.r5')::uuid, 'd1000000-0000-4000-8000-000000000001', true, 'Sent diagnostic report ' || ref);
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.support_diagnostics where source = 'central' and central_version = '1.14.0') = 1, 'the report is filed';
  assert (select count(*) from public.support_tickets) = 0, 'no help request opened';
end $$;
set role authenticated;

-- 5. what HQ sees now, and the histories
select pg_temp.as_user('f1000000-0000-4000-8000-000000000001');
do $$ declare l json := public.hq_remote_fix_list(current_setting('x.ws')::uuid); begin
  assert (select e ->> 'status' from json_array_elements(l) e where e ->> 'id' = current_setting('x.r1')) = 'done', 'done';
  assert (select e ->> 'result' from json_array_elements(l) e where e ->> 'id' = current_setting('x.r1')) = 'Riyeser POS 3.4.1 reinstalled', 'result';
  assert (select e ->> 'answered_by' from json_array_elements(l) e where e ->> 'id' = current_setting('x.r1')) = 'Cara', 'who allowed it';
  assert (select e ->> 'status' from json_array_elements(l) e where e ->> 'id' = current_setting('x.r2')) = 'declined', 'declined';
  assert (select e ->> 'status' from json_array_elements(l) e where e ->> 'id' = current_setting('x.r3')) = 'cancelled', 'cancelled';
  assert (select e ->> 'status' from json_array_elements(l) e where e ->> 'id' = current_setting('x.r4')) = 'expired', 'expired';
  assert json_array_length(public.hq_remote_fix_list(current_setting('x.ws2')::uuid)) = 0, 'nothing for the cafe';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.hq_audit where action = 'support.remote_fix') = 5, 'every send in the HQ history';
  assert exists (select 1 from public.hq_audit where action = 'support.remote_fix' and details ->> 'reason' = 'POS won''t open after update'
    and details ->> 'action' = 'repair_program' and details ->> 'program' = 'pos'), 'with reason, action and program';
  assert exists (select 1 from public.hq_audit where action = 'remote_fix.allowed'), 'allowed in HQ history';
  assert exists (select 1 from public.hq_audit where action = 'remote_fix.declined'), 'declined in HQ history';
  assert exists (select 1 from public.hq_audit where action = 'remote_fix.done'), 'done in HQ history';
  assert exists (select 1 from public.hq_audit where action = 'support.remote_fix_cancel'), 'cancel in HQ history';
  assert (select count(*) from public.access_audit where workspace_id = current_setting('x.ws')::uuid and what in ('support.fix_allowed', 'support.fix_declined')) = 3,
    'the business''s own history shows what it allowed and declined';
  -- customers can't read the table directly
  set local role authenticated;
  begin perform 1 from public.remote_fix_requests; raise exception 'NOT REFUSED'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'ALL REMOTE FIX TESTS PASSED';
