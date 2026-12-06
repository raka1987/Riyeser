-- Joining with a code always needs approval (owner's decision, 5 Dec 2026). Every code (a branch code, the Company ID,
-- the invite code, a one-person join code) makes a join request an owner or admin approves, even with "approve new
-- people" off; join_team adds nobody and can't be used to check codes; a join code's request is approved exactly as the
-- code says, and declining it cancels the code; email invitations still work only for the invited email. And the limits:
-- 10 wrong codes an hour, 20 requests an hour and 10 businesses a day for each account, 20 requests an hour for each
-- code, 50 waiting for each business. Run on an empty PostgreSQL 16 database after test/supabase-stub.sql and
-- ../team-chat.sql. Ends with ALL JOIN APPROVAL TESTS PASSED. Made-up people only (Sample Trading Co).
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.refused(sql text, why text, msg text default null) returns void language plpgsql as $$ begin
  begin execute sql; exception when others then
    if msg is not null and position(msg in sqlerrm) = 0 then raise exception 'refused for the wrong reason (%): %', why, sqlerrm; end if;
    return; end;
  raise exception 'should have been refused: %', why; end $$;
-- people j0000000-…-000000000001 … 000000000080
insert into auth.users (id, email) select ('a1000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'person' || i || '@sampletrading.example'
  from generate_series(1, 80) i;
create function pg_temp.p(i int) returns text language sql as $$ select 'a1000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0') $$;

-- Sample Trading Co (owner Olivia, person 1), with "approve new people" OFF: the codes still only ask
set role authenticated;
select pg_temp.as_user(pg_temp.p(1));
select (public.create_company('Sample Trading Co', 'Olivia Owner', '{}'::jsonb) ->> 'workspace_id') as ws \gset
select set_config('test.ws', :'ws', false);
reset role; update public.workspaces set require_approval = false where id = :'ws'; set role authenticated;
select set_config('test.head', (select code from public.branches where workspace_id = :'ws' and name = 'Head office'), false);
select set_config('test.cid', (select company_code from public.workspaces where id = :'ws'), false);
select set_config('test.inv', (select invite_code from public.workspaces where id = :'ws'), false);

-- 1. each kind of code, with approval off: a request, not a member; the owner is emailed once per request
select pg_temp.as_user(pg_temp.p(2));
do $$ declare ws uuid := current_setting('test.ws')::uuid; r json; begin
  r := public.request_join(current_setting('test.head'), 'Ben Branch', 'New at head office');
  assert r ->> 'status' = 'pending' and r ->> 'company_name' = 'Sample Trading Co', 'a branch code asks: ' || r::text;
  assert not exists (select 1 from public.members where workspace_id = ws and user_id = auth.uid()), 'not in by a branch code';
end $$;
select pg_temp.as_user(pg_temp.p(3));
do $$ declare ws uuid := current_setting('test.ws')::uuid; begin
  assert public.request_join(lower(current_setting('test.cid')), 'Cara Company', null) ->> 'status' = 'pending', 'the Company ID asks';
  assert public.request_join(current_setting('test.cid'), 'Cara Company', 'again') ->> 'status' = 'pending', 'asking again is the same request';
  assert (select count(*) from public.join_requests where workspace_id = ws and user_id = auth.uid()) = 1, 'one request, not two';
  assert not exists (select 1 from public.members where workspace_id = ws and user_id = auth.uid()), 'not in by the Company ID';
end $$;
select pg_temp.as_user(pg_temp.p(4));
do $$ declare ws uuid := current_setting('test.ws')::uuid; begin
  assert public.request_join_any(current_setting('test.inv'), 'Ivy Invite', null) ->> 'status' = 'pending', 'the invite code asks';
  assert not exists (select 1 from public.members where workspace_id = ws and user_id = auth.uid()), 'not in by the invite code';
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.email_outbox where template = 'join_request' and workspace_id = current_setting('test.ws')::uuid) = 3,
    'the owner is emailed once for each of the 3 requests (not again when Cara asked again)';
end $$;
set role authenticated;

-- 2. join_team adds nobody: the same words for a right code, a branch code and a wrong one (it can't check codes)
select pg_temp.as_user(pg_temp.p(5));
do $$ declare c text; begin
  foreach c in array array[current_setting('test.cid'), current_setting('test.inv'), current_setting('test.head'), 'RIY-NOPE-00', ''] loop
    begin perform public.join_team(c, 'Stranger'); raise exception 'join_team let someone in with %', c;
    exception when others then assert sqlerrm = 'Ask to join with this code: an owner or admin approves everyone who joins with a code.', sqlerrm; end;
  end loop;
  assert not exists (select 1 from public.members where workspace_id = current_setting('test.ws')::uuid and user_id = auth.uid()), 'still not in';
end $$;
-- for someone already in, it just says which business (nothing changes)
select pg_temp.as_user(pg_temp.p(1));
do $$ begin assert public.join_team(current_setting('test.cid'), 'Olivia') = current_setting('test.ws')::uuid, 'the owner: already in'; end $$;

-- 3. the owner approves Ben (branch code): in the branch, with the job role chosen; declines Cara
do $$ declare ws uuid := current_setting('test.ws')::uuid; begin
  perform public.decide_join((select id from public.join_requests where user_id = pg_temp.p(2)::uuid), true, 'sales', false, null);
  assert (select job_role from public.members where workspace_id = ws and user_id = pg_temp.p(2)::uuid) = 'sales', 'Ben is in, as Sales';
  assert exists (select 1 from public.branch_members bm join public.branches b on b.id = bm.branch_id
                 where b.workspace_id = ws and b.name = 'Head office' and bm.user_id = pg_temp.p(2)::uuid), 'Ben is in Head office';
  perform public.decide_join((select id from public.join_requests where user_id = pg_temp.p(3)::uuid), false, null, false, null);
  assert not exists (select 1 from public.members where workspace_id = ws and user_id = pg_temp.p(3)::uuid), 'Cara declined';
end $$;
-- staff can't approve
select id as ivyreq from public.join_requests where user_id = pg_temp.p(4)::uuid \gset
select pg_temp.as_user(pg_temp.p(2));
select pg_temp.refused(format('select public.decide_join(%L, true, null, false, null)', :'ivyreq'), 'staff approving', 'Only the company''s owner or an admin');

-- 4. a join code: a request carrying what the code says. An admin's code needs the owner; an admin can't approve it.
select pg_temp.as_user(pg_temp.p(1));
select public.decide_join((select id from public.join_requests where user_id = pg_temp.p(4)::uuid), true, 'manager', true, null);   -- Ivy: admin
select (public.person_invite_create(:'ws', 'Dana Admin', 'manager', true, null, null, null, null)) ->> 'code' as admincode \gset
select (public.person_invite_create(:'ws', 'Eli Cashier', 'sales', false, null, array['pos'], '{"sales": 2}'::jsonb, 175)) ->> 'code' as elicode \gset
select set_config('test.admincode', :'admincode', false); select set_config('test.elicode', :'elicode', false);
select pg_temp.as_user(pg_temp.p(6));
do $$ begin assert public.request_join_any(current_setting('test.admincode'), 'Dana', null) ->> 'status' = 'pending', 'an admin code asks'; end $$;
select pg_temp.as_user(pg_temp.p(7));
do $$ begin assert public.request_join_any(lower(current_setting('test.elicode')), 'Eli', null) ->> 'status' = 'pending', 'a cashier code asks'; end $$;
select pg_temp.as_user(pg_temp.p(4));   -- Ivy, an admin
select id as danareq from public.join_requests where user_id = pg_temp.p(6)::uuid and status = 'pending' \gset
select pg_temp.refused(format('select public.decide_join(%L, true, null, false, null)', :'danareq'), 'an admin approving an admin code', 'only the owner can approve it');
-- the admin approves Eli's: exactly what the code says (sales, POS, level 2, extension 175), whatever the screen sent
do $$ declare m record; begin
  perform public.decide_join((select id from public.join_requests where user_id = pg_temp.p(7)::uuid and status = 'pending'), true, 'readonly', false, null);
  select * into m from public.members where workspace_id = current_setting('test.ws')::uuid and user_id = pg_temp.p(7)::uuid;
  assert m.role = 'member' and m.job_role = 'sales' and m.programs = array['pos'] and m.levels = '{"sales": 2}'::jsonb and m.extension = 175
    and m.joined_with = current_setting('test.elicode'), 'Eli is in as the code says: ' || row_to_json(m)::text;
end $$;
select pg_temp.as_user(pg_temp.p(1));
do $$ begin
  perform public.decide_join((select id from public.join_requests where user_id = pg_temp.p(6)::uuid and status = 'pending'), true, null, false, null);
  assert (select role from public.members where workspace_id = current_setting('test.ws')::uuid and user_id = pg_temp.p(6)::uuid) = 'admin', 'the owner approved Dana: admin';
end $$;
-- a code that ran out while the request waited can't be approved
-- (Finn is the free accountant: the 5 users are taken)
select (public.person_invite_create(:'ws', 'Finn Late', 'bookkeeper', false, null, null, null, null)) ->> 'code' as finncode \gset
select set_config('test.finncode', :'finncode', false);
select pg_temp.as_user(pg_temp.p(8));
do $$ begin assert public.join_with_person_code(current_setting('test.finncode'), 'Finn') ->> 'status' = 'pending', 'Finn asks'; end $$;
reset role; update public.person_invites set expires_at = now() - interval '1 minute' where code = :'finncode'; set role authenticated;
select pg_temp.as_user(pg_temp.p(1));
select pg_temp.refused(format('select public.decide_join(%L, true, null, false, null)', (select id from public.join_requests where user_id = pg_temp.p(8)::uuid and status = 'pending')),
  'an expired code', 'more than 7 days old');

-- 5. wrong codes are answers (so they count): 10 an hour, then refused
select pg_temp.as_user(pg_temp.p(9));
do $$ declare i int; r json; begin
  for i in 1..10 loop
    r := public.request_join('ZZZ-' || lpad(i::text, 4, '0'), 'Guesser', null);
    assert r ->> 'status' = 'invalid' and r ->> 'message' like 'We couldn''t find a business%', 'a wrong code: ' || r::text;
  end loop;
  begin perform public.request_join(current_setting('test.head'), 'Guesser', null); raise exception 'an 11th try in the hour';
  exception when others then assert sqlerrm like 'Too many codes tried%', sqlerrm; end;
  begin perform public.join_with_person_code('JOIN-AAAA-AAAA', 'Guesser'); raise exception 'join codes share the limit';
  exception when others then assert sqlerrm like 'Too many codes tried%', sqlerrm; end;
  assert not exists (select 1 from public.join_requests where user_id = auth.uid()), 'the guesser asked nobody';
end $$;

-- 6. each account: 20 requests an hour (here: 10 businesses, twice each)
select pg_temp.as_user(pg_temp.p(10));
do $$ declare i int; w uuid; begin
  for i in 11..20 loop
    perform set_config('request.jwt.claim.sub', pg_temp.p(i), false);
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(i), 'aal', 'aal2')::text, false);
    w := (public.create_company('Shop ' || i, 'Owner ' || i, '{}'::jsonb) ->> 'workspace_id')::uuid;
    perform set_config('test.shop' || i, (select company_code from public.workspaces where id = w), false);
  end loop;
end $$;
select pg_temp.as_user(pg_temp.p(10));
do $$ declare i int; begin
  for i in 11..20 loop perform public.request_join(current_setting('test.shop' || i), 'Busy Asker', null); end loop;
  for i in 11..20 loop perform public.request_join(current_setting('test.shop' || i), 'Busy Asker', 'again'); end loop;
  begin perform public.request_join(current_setting('test.shop11'), 'Busy Asker', null); raise exception 'a 21st request in the hour';
  exception when others then assert sqlerrm like 'You''ve asked to join too many times in the last hour%', sqlerrm; end;
end $$;

-- 7. each code: 20 requests an hour from everyone together; each business: 50 waiting
select pg_temp.as_user(pg_temp.p(1));
select (public.create_company('Busy Bakery', 'Olivia Owner', '{}'::jsonb) ->> 'workspace_id') as bws \gset
select set_config('test.bws', :'bws', false);
select set_config('test.bhead', (select code from public.branches where workspace_id = :'bws' and name = 'Head office'), false);
select set_config('test.bcid', (select company_code from public.workspaces where id = :'bws'), false);
select set_config('test.binv', (select invite_code from public.workspaces where id = :'bws'), false);
do $$ declare i int; c text; begin
  for i in 21..72 loop
    perform set_config('request.jwt.claim.sub', pg_temp.p(i), false);
    perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.p(i), 'aal', 'aal2')::text, false);
    c := case when i <= 41 then current_setting('test.bcid') when i <= 61 then current_setting('test.binv') else current_setting('test.bhead') end;
    if i = 41 then   -- the 21st with the Company ID this hour
      begin perform public.request_join(c, 'Person ' || i, null); raise exception 'a 21st request with one code';
      exception when others then assert sqlerrm like 'Many people have asked to join with this code%', sqlerrm; end;
      continue;
    end if;
    if i = 72 then   -- 20 + 20 + 10 waiting: the 51st is refused, whichever code
      begin perform public.request_join(c, 'Person ' || i, null); raise exception 'a 51st waiting';
      exception when others then assert sqlerrm like 'This business already has 50 requests to join waiting%', sqlerrm; end;
      continue;
    end if;
    assert public.request_join(c, 'Person ' || i, null) ->> 'status' = 'pending', 'request ' || i;
  end loop;
end $$;
reset role;
do $$ begin assert (select count(*) from public.join_requests where workspace_id = current_setting('test.bws')::uuid and status = 'pending') = 50, '50 waiting'; end $$;
set role authenticated;

-- 8. email invitations are as they were: only the invited, confirmed email, straight in once accepted
select pg_temp.as_user(pg_temp.p(1));
select public.person_invite_email(:'bws', 'person74@sampletrading.example', 'Gia Email', 'staff', false, null, null, null, null) as gia \gset
select split_part(:'gia'::json ->> 'link', 'invite=', 2) as giatok \gset
select set_config('test.giatok', :'giatok', false);
select pg_temp.as_user(pg_temp.p(75));
do $$ begin assert public.accept_invite(current_setting('test.giatok'), 'Not Gia') ->> 'status' = 'wrong_email', 'another email can''t use it'; end $$;
select pg_temp.as_user(pg_temp.p(74));
do $$ begin
  assert public.accept_invite(current_setting('test.giatok'), 'Gia') ->> 'status' = 'member', 'the invited email is in';
  assert exists (select 1 from public.members where workspace_id = current_setting('test.bws')::uuid and user_id = auth.uid()), 'Gia is a member';
end $$;

reset role;
select 'ALL JOIN APPROVAL TESTS PASSED' as result;
