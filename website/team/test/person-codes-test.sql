-- People: one-time invite codes, programs and permissions (the owner's Phase 3). Run on an empty PostgreSQL 16
-- database after test/supabase-stub.sql and ../team-chat.sql. Ends with ALL PERSON CODE TESTS PASSED.
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.refused(sql text, why text) returns void language plpgsql as $$ begin
  begin execute sql; exception when others then return; end;
  raise exception 'should have been refused: %', why; end $$;
set role authenticated;

-- the owner (Alex) makes a business, and Sam is in it as an ordinary member (test_join: the test's setup)
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_team('Demo Cafe', 'Alex') as ws \gset
select set_config('test.ws', :'ws', false);
select invite_code as bizcode from public.workspaces where id = :'ws' \gset
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.test_join(:'bizcode', 'Sam');

-- staff can't make codes; nor can an admin make an admin code
select pg_temp.refused(format('select public.person_invite_create(%L, %L, %L, false, null, null, null, null)', :'ws', 'Kim', 'staff'), 'staff making a code');

-- the owner makes a code for Kim: POS and Riyeser Link Chat, cashier permissions, extension 150
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select (public.person_invite_create(:'ws', 'Kim Cashier', 'sales', false, null, array['pos', 'link'],
        '{"sales": 2, "stock": 1, "setup": 0}'::jsonb, 150))->>'code' as kimcode \gset
do $$ begin
  assert current_setting('test.ws') is not null;
  assert (select count(*) from public.person_invites) = 1, 'the owner sees the code';
  assert (select code from public.person_invites) ~ '^JOIN-[A-Z2-9]{4}-[A-Z2-9]{4}$', 'a JOIN-XXXX-XXXX code';
end $$;
select pg_temp.refused(format('select public.person_invite_create(%L, %L, %L, false, null, array[%L], null, null)', :'ws', 'X', 'staff', 'hacked'), 'an unknown program');
select pg_temp.refused(format('select public.person_invite_create(%L, %L, %L, false, null, null, %L::jsonb, null)', :'ws', 'X', 'staff', '{"sales": 9}'), 'an unknown level');

-- staff don't see codes
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
do $$ begin assert (select count(*) from public.person_invites) = 0, 'staff can''t read codes'; end $$;

-- Kim (another account) types the code: since 5 Dec 2026 (owner) every code asks first, a join code too
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select set_config('test.kimcode', :'kimcode', false);
do $$ begin
  assert public.request_join_any(lower(current_setting('test.kimcode')), 'Kim', null) ->> 'status' = 'pending', 'a join code asks';
  assert not exists (select 1 from public.members where user_id = auth.uid()), 'not in yet';
  assert (select status from public.my_join_requests() limit 1) = 'pending', 'Kim sees her request waiting';
end $$;
-- while Kim's request waits, nobody else can use her code
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ begin assert public.join_with_person_code(current_setting('test.kimcode'), 'Someone') ->> 'status' = 'invalid', 'the code is taken while it waits'; end $$;
-- the owner sees it (saying it came from the code) and approves it: Kim is in with exactly what the code says, whatever
-- the approval screen sent (staff, no programs)
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ declare r record; begin
  select * into r from public.join_requests where user_id = '44444444-4444-4444-4444-444444444444' and status = 'pending';
  assert r.person_invite is not null and r.note like 'Used the join code made for Kim Cashier%', 'the request says it came from the code';
  perform public.decide_join(r.id, true, 'staff', false, null);
  assert (select used_by from public.person_invites where id = r.person_invite) = '44444444-4444-4444-4444-444444444444', 'the code is used up';
end $$;
do $$ declare m record; begin
  select * into m from public.members where user_id = '44444444-4444-4444-4444-444444444444';
  assert m.role = 'member' and m.job_role = 'sales', 'member, sales';
  assert m.programs = array['pos', 'link'], 'the programs from the code';
  assert m.levels = '{"sales": 2, "stock": 1, "setup": 0}'::jsonb, 'the permissions from the code';
  assert m.extension = 150, 'the extension from the code';
  assert m.joined_with ~ '^JOIN-', 'which code they joined with';
end $$;
-- Kim can't give herself more (only the name can be changed directly)
select pg_temp.refused(format('update public.members set levels = %L::jsonb where user_id = %L', '{"setup": 3}', '44444444-4444-4444-4444-444444444444'), 'raising your own permissions');
select pg_temp.refused(format('update public.members set programs = null where user_id = %L', '44444444-4444-4444-4444-444444444444'), 'giving yourself every program');

-- the code works once: a third account is refused, and wrong codes are counted
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
reset role; delete from public.join_code_attempts where user_id = '33333333-3333-3333-3333-333333333333'; set role authenticated;   -- (its try while Kim's request waited)
do $$ begin
  assert public.join_with_person_code(current_setting('test.kimcode'), 'Someone')->>'status' = 'invalid', 'a used code';
  assert not exists (select 1 from public.members where user_id = '33333333-3333-3333-3333-333333333333' and workspace_id = current_setting('test.ws')::uuid), 'not joined';
  for i in 1..9 loop perform public.join_with_person_code('JOIN-AAAA-AAAA', 'X'); end loop;
end $$;
do $$ begin
  begin perform public.join_with_person_code('JOIN-CCCC-CCCC', 'X'); raise exception 'no limit';
  exception when others then assert sqlerrm like 'Too many codes tried%', 'the limit says so: ' || sqlerrm; end;
end $$;

-- a cancelled code doesn't work
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select (public.person_invite_create(:'ws', 'Lee', 'staff', false, null, null, null, null))->>'id' as leeid \gset
select code as leecode from public.person_invites where id = :'leeid' \gset
select public.person_invite_cancel(:'leeid');
reset role;
-- History has the made and cancelled codes, by name, and never the code itself
do $$ begin
  assert (select count(*) from public.audit_log where action = 'person_invite.create') >= 2, 'making a code is in History';
  assert (select count(*) from public.audit_log where action = 'person_invite.cancel' and details->>'display_name' = 'Lee') = 1, 'cancelling is in History';
  -- only a used code shows (as who joined with it: it can't be used again); a waiting or cancelled one never does
  assert not exists (select 1 from public.audit_log a join public.person_invites i on a.details::text like '%' || i.code || '%'
                     where i.used_at is null), 'no working code in History';
end $$;
delete from public.join_code_attempts;
set role authenticated;
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select set_config('test.leecode', :'leecode', false);
do $$ begin assert public.join_with_person_code(current_setting('test.leecode'), 'Lee')->>'status' = 'invalid', 'a cancelled code'; end $$;

-- a declined request cancels its code: whoever used it, the business didn't let in (the owner makes a new one)
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select (public.person_invite_create(:'ws', 'Mo', 'staff', false, null, null, null, null))->>'code' as mocode \gset
select set_config('test.mocode', :'mocode', false);
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ begin assert public.join_with_person_code(current_setting('test.mocode'), 'Not Mo') ->> 'status' = 'pending', 'asks'; end $$;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.decide_join((select id from public.join_requests where user_id = '33333333-3333-3333-3333-333333333333' and status = 'pending'), false, null, false, null);
do $$ begin
  assert (select cancelled_at from public.person_invites where code = current_setting('test.mocode')) is not null, 'declining cancels the code';
  assert not exists (select 1 from public.members where user_id = '33333333-3333-3333-3333-333333333333' and workspace_id = current_setting('test.ws')::uuid), 'not in';
end $$;
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ begin assert public.join_with_person_code(current_setting('test.mocode'), 'Not Mo') ->> 'status' = 'invalid', 'a declined code is cancelled'; end $$;

-- the profile: programs and permissions changed later, by the owner; not for the owner themself; staff can't
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.set_person_access(:'ws', '44444444-4444-4444-4444-444444444444', array['pos', 'invoices', 'link'], '{"sales": 3}'::jsonb);
do $$ begin assert (select programs from public.members where user_id = '44444444-4444-4444-4444-444444444444') = array['pos', 'invoices', 'link']; end $$;
select pg_temp.refused(format('select public.set_person_access(%L, %L, null, null)', :'ws', '11111111-1111-1111-1111-111111111111'), 'changing the owner');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.refused(format('select public.set_person_access(%L, %L, null, %L::jsonb)', :'ws', '22222222-2222-2222-2222-222222222222', '{"setup": 3}'), 'staff changing access');
-- everyone in the business can see who has what (the programs need it to follow the profile)
do $$ begin assert (select count(*) from public.members where programs is not null) = 1, 'members can read programs'; end $$;

reset role;

-- On Supabase, gen_random_bytes lives in the "extensions" schema: every function that uses it must look there
do $$ begin
  assert not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosrc like '%gen_random_bytes%'
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%extensions%')),
    'a function uses gen_random_bytes without "extensions" in its search_path';
end $$;

select 'ALL PERSON CODE TESTS PASSED' as result;
