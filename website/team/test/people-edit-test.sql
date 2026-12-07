-- Owner, 7 Dec 2026: "where do you join with a code?" and "you can't even edit user details if you typed the wrong email".
-- Run on an empty PostgreSQL 16 database after test/supabase-stub.sql and ../team-chat.sql. Ends with
-- ALL PEOPLE EDIT TESTS PASSED. Made-up people only (Sample Trading Co).
--   1. Signing up with a join code (the sign-up keeps "joining" and the code) makes no business of their own: it asks to
--      join, and the owner approves it.
--   2. A waiting email invitation: name, job role and programs change in place; a new email cancels the old invitation
--      and sends a new one; a join code can't be given an email; used, cancelled or staff: refused; only the owner makes
--      someone an admin.
--   3. A person's name: owners and admins change it (only the owner changes the owner's), anyone their own; in the history.
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.refused(sql text, why text, msg text default null) returns void language plpgsql as $$ begin
  begin execute sql; exception when others then
    if msg is not null and position(msg in sqlerrm) = 0 then raise exception 'refused for the wrong reason (%): %', why, sqlerrm; end if;
    return; end;
  raise exception 'should have been refused: %', why; end $$;
insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('e1000000-0000-4000-8000-000000000001', 'olivia@sampletrading.example', now(), '{}'),
  ('e1000000-0000-4000-8000-000000000002', 'adam@sampletrading.example', now(), '{}'),
  ('e1000000-0000-4000-8000-000000000003', 'sam@sampletrading.example', now(), '{}'),
  ('e1000000-0000-4000-8000-000000000004', 'jo@example.com', now(),
   '{"riyeser_signup": {"you": "Jo Newbie", "country": "Australia", "email": "jo@example.com", "terms": "2026-12", "joining": true, "join": "PLACEHOLDER"}}');

-- Sample Trading Co: Olivia owns it; Adam is an admin, Sam is staff (added the test way)
set role authenticated;
select pg_temp.as_user('e1000000-0000-4000-8000-000000000001');
select (public.create_company('Sample Trading Co', 'Olivia Owner', '{}'::jsonb) ->> 'workspace_id') as ws \gset
select set_config('test.ws', :'ws', false);
select set_config('test.cid', (select company_code from public.workspaces where id = :'ws'), false);
select pg_temp.as_user('e1000000-0000-4000-8000-000000000002');
do $$ begin perform public.test_join(current_setting('test.cid'), 'Adam Admin'); end $$;
select pg_temp.as_user('e1000000-0000-4000-8000-000000000003');
do $$ begin perform public.test_join(current_setting('test.cid'), 'Sam Staff'); end $$;
reset role;
update public.members set role = 'admin' where workspace_id = :'ws' and user_id = 'e1000000-0000-4000-8000-000000000002';
do $$ begin assert (select count(*) from public.members where workspace_id = current_setting('test.ws')::uuid) = 3, 'three people'; end $$;

-- 1. Jo signed up with a join code: no business of her own, a join request instead
set role authenticated;
select pg_temp.as_user('e1000000-0000-4000-8000-000000000001');
select (public.person_invite_create(:'ws', 'Jo Newbie', 'sales', false, null, array['pos'], null, null)) ->> 'code' as jocode \gset
select (public.person_invite_create(:'ws', 'Code Person', 'bookkeeper', false, null, null, null, null)) ->> 'id' as codeid \gset
select set_config('test.jocode', :'jocode', false);
select set_config('test.codeid', :'codeid', false);
reset role;
update auth.users set raw_user_meta_data = jsonb_set(raw_user_meta_data, '{riyeser_signup,join}', to_jsonb(:'jocode'::text)) where id = 'e1000000-0000-4000-8000-000000000004';
set role authenticated;
select pg_temp.as_user('e1000000-0000-4000-8000-000000000004');
do $$ declare r json; begin
  r := public.provision_signup();
  assert r ->> 'status' <> 'ready', 'a sign-up to join doesn''t make a business: ' || r;
  assert not exists (select 1 from public.members where user_id = auth.uid()), 'no business of her own';
  r := public.request_join_any(current_setting('test.jocode'), 'Jo Newbie', null);
  assert r ->> 'status' = 'pending', 'her code asks to join: ' || r;
  assert not exists (select 1 from public.members where user_id = auth.uid()), 'still waiting for approval';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.join_requests where workspace_id = current_setting('test.ws')::uuid and user_id = 'e1000000-0000-4000-8000-000000000004' and status = 'pending') = 1, 'one request for the owner to approve';
  assert not exists (select 1 from public.workspaces w join public.members m on m.workspace_id = w.id where m.user_id = 'e1000000-0000-4000-8000-000000000004'), 'no business made for Jo';
end $$;

-- 2. a waiting email invitation, typed with the wrong email
set role authenticated;
select pg_temp.as_user('e1000000-0000-4000-8000-000000000001');
select (public.person_invite_email(:'ws', 'ana@wrong.example', 'Ana Kioa', 'staff', false, null, null, null, null, true)) ->> 'id' as invid \gset
select set_config('test.invid', :'invid', false);
do $$ declare r json; iid uuid := current_setting('test.invid')::uuid; begin
  -- same email: changed in place
  r := public.person_invite_edit(iid, 'Ana K. Kioa', 'ana@wrong.example', 'manager', false, array['pos', 'invoices']);
  assert (r ->> 'edited')::boolean and (r ->> 'id')::uuid = iid, 'edited in place: ' || r;
end $$;
reset role;
do $$ begin assert (select display_name || '|' || job_role || '|' || array_to_string(programs, ',') from public.person_invites where id = current_setting('test.invid')::uuid) = 'Ana K. Kioa|manager|pos,invoices', 'the new details'; end $$;
set role authenticated;
do $$ declare r json; iid uuid := current_setting('test.invid')::uuid; begin
  -- a new email: the old one stops, a new one goes out
  r := public.person_invite_edit(iid, 'Ana Kioa', 'Ana@Right.example ', 'manager', false, array['pos']);
  assert (r ->> 'replaced')::boolean and r ->> 'email' = 'ana@right.example' and (r ->> 'old_id')::uuid = iid, 'replaced: ' || r;
  perform set_config('test.newid', r ->> 'id', false);
end $$;
reset role;
do $$ begin
  assert (select cancelled_at is not null and token_hash is null from public.person_invites where id = current_setting('test.invid')::uuid), 'the old invitation is cancelled and its link stops';
  assert (select email || '|' || display_name || '|' || job_role || '|' || array_to_string(programs, ',') from public.person_invites where id = current_setting('test.newid')::uuid) = 'ana@right.example|Ana Kioa|manager|pos', 'the new one keeps the details';
end $$;
set role authenticated;
select pg_temp.refused($q$select public.person_invite_edit(current_setting('test.invid')::uuid, 'Ana', 'x@example.com', 'staff', false, null)$q$, 'a cancelled invitation', 'already used, cancelled or ran out');
select pg_temp.refused($q$select public.person_invite_edit(current_setting('test.codeid')::uuid, 'Code Person', 'code@example.com', 'staff', false, null)$q$, 'a join code has no email', 'A join code has no email');
select pg_temp.refused($q$select public.person_invite_edit(current_setting('test.newid')::uuid, '  ', null, 'staff', false, null)$q$, 'no name', 'Type the person''s name');
select pg_temp.refused($q$select public.person_invite_edit(current_setting('test.newid')::uuid, 'Ana', null, 'boss', false, null)$q$, 'unknown job', 'Choose a job role');
select pg_temp.refused($q$select public.person_invite_edit(current_setting('test.newid')::uuid, 'Ana', null, 'staff', false, array['nope'])$q$, 'unknown program', 'Choose the programs');
do $$ begin assert (public.person_invite_edit(current_setting('test.codeid')::uuid, 'Coda Person', null, 'bookkeeper', false, null) ->> 'edited')::boolean, 'a join code''s name changes'; end $$;
-- the admin can edit but can't make someone an admin; staff can't edit at all
select pg_temp.as_user('e1000000-0000-4000-8000-000000000002');
select pg_temp.refused($q$select public.person_invite_edit(current_setting('test.newid')::uuid, 'Ana', null, 'staff', true, null)$q$, 'an admin making an admin', 'Only the owner');
do $$ begin assert (public.person_invite_edit(current_setting('test.newid')::uuid, 'Ana Kioa', null, 'sales', false, null) ->> 'edited')::boolean, 'an admin edits'; end $$;
select pg_temp.as_user('e1000000-0000-4000-8000-000000000003');
select pg_temp.refused($q$select public.person_invite_edit(current_setting('test.newid')::uuid, 'Ana', null, 'staff', false, null)$q$, 'staff', 'Only the company''s owner or an admin');

-- 3. names
select pg_temp.as_user('e1000000-0000-4000-8000-000000000003');
select public.member_set_name(:'ws', 'e1000000-0000-4000-8000-000000000003', 'Samuel Staff');
select pg_temp.refused($q$select public.member_set_name(current_setting('test.ws')::uuid, 'e1000000-0000-4000-8000-000000000002', 'Nope')$q$, 'staff renaming someone', 'Only the company''s owner or an admin');
select pg_temp.as_user('e1000000-0000-4000-8000-000000000002');
select public.member_set_name(:'ws', 'e1000000-0000-4000-8000-000000000003', 'Sam Smith');
select pg_temp.refused($q$select public.member_set_name(current_setting('test.ws')::uuid, 'e1000000-0000-4000-8000-000000000001', 'Boss')$q$, 'an admin renaming the owner', 'Only the owner');
select pg_temp.refused($q$select public.member_set_name(current_setting('test.ws')::uuid, 'e1000000-0000-4000-8000-000000000003', '   ')$q$, 'an empty name', 'Type their name');
select pg_temp.as_user('e1000000-0000-4000-8000-000000000001');
select public.member_set_name(:'ws', 'e1000000-0000-4000-8000-000000000001', 'Olivia O.');
select pg_temp.refused($q$select public.member_set_name(current_setting('test.ws')::uuid, 'e1000000-0000-4000-8000-000000000009', 'Ghost')$q$, 'someone not in the business', 'isn''t in the company');
reset role;
do $$ declare ws uuid := current_setting('test.ws')::uuid; begin
  assert (select display_name from public.members where workspace_id = ws and user_id = 'e1000000-0000-4000-8000-000000000003') = 'Sam Smith', 'the admin''s change stuck';
  assert (select display_name from public.members where workspace_id = ws and user_id = 'e1000000-0000-4000-8000-000000000001') = 'Olivia O.', 'the owner renamed herself';
  assert (select count(*) from public.audit_log where workspace_id = ws and action = 'member.rename') = 3, 'each rename in the history';
  assert (select count(*) from public.audit_log where workspace_id = ws and action = 'person_invite.edit') = 4, 'each invitation edit in the history';
  assert not exists (select 1 from public.audit_log where workspace_id = ws and action = 'person_invite.edit' and details::text like '%ana@right%'), 'emails masked in the history';
end $$;

select 'ALL PEOPLE EDIT TESTS PASSED';
