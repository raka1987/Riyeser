-- Shop linking by code (owner approved the mock-ups, 6 Dec 2026): the master list of codes (one global unique key,
-- one generator that picks again, retired codes never given out again, the backfill and its clash report), each
-- shop's link code, and the phone-call flow (call head office, say which branch, the matching number, accept or
-- decline with a reason, the PC collects its key once, the test message, unlink), with who may do what, the limits,
-- and another business's codes never saying whose they are.
-- Run on an empty PostgreSQL 16 database after test/supabase-stub.sql and ../team-chat.sql.
-- Ends with ALL SHOP LINKING TESTS PASSED. Made-up people and shops only (Sample Trading Co; Sam, Alex, Priya, Tevita).
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.signed_out() returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', '', false); perform set_config('request.jwt.claims', '{}', false); end $$;
create function pg_temp.refused(sql text, why text, msg text default null) returns void language plpgsql as $$ begin
  begin execute sql; exception when others then
    if msg is not null and position(msg in sqlerrm) = 0 then raise exception 'refused for the wrong reason (%): %', why, sqlerrm; end if;
    return; end;
  raise exception 'should have been refused: %', why; end $$;
insert into auth.users (id, email) values ('66666666-6666-6666-6666-666666666666', 'priya@a.test');
grant execute on function pg_temp.as_user(text), pg_temp.signed_out(), pg_temp.refused(text, text, text) to anon, authenticated;

-- Sam (owner) makes Sample Trading Co; Alex (admin), Tevita and Priya join. Kim has another business (Corner Cafe).
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_team('Sample Trading Co', 'Sam') as ws \gset
select invite_code as code, company_code as company from public.workspaces where id = :'ws' \gset
select pg_temp.as_user('22222222-2222-2222-2222-222222222222'); select public.test_join(:'code', 'Alex');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444'); select public.test_join(:'code', 'Tevita');
select pg_temp.as_user('66666666-6666-6666-6666-666666666666'); select public.test_join(:'code', 'Priya');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.create_team('Corner Cafe', 'Kim') as ws_b \gset
reset role;
update public.members set role = 'admin' where workspace_id = :'ws' and user_id = '22222222-2222-2222-2222-222222222222';
select set_config('t.ws', :'ws', false), set_config('t.ws_b', :'ws_b', false), set_config('t.company', :'company', false);
set role authenticated;

-- ===== 1. the master list
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.site_save(:'ws', null, 'HQ', 'Head office', 'head_office', 'Australia/Adelaide', 'midnight', null, 'Head office') as hq \gset
select public.site_save(:'ws', null, 'SUVA', 'Suva Central', 'shop', 'Pacific/Fiji', 'midnight', null, 'First shop') as suva \gset
select public.site_save(:'ws', null, 'NADI', 'Nadi Airport', 'shop', 'Pacific/Fiji', 'till_close', null, 'Airport shop') as nadi \gset
select public.site_save(:'ws', null, 'WH', 'Warehouse', 'warehouse', 'Australia/Adelaide', 'midnight', null, 'Stock store') as wh \gset
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.site_save(:'ws_b', null, 'NADI', 'Nadi', 'shop', 'Pacific/Fiji', 'midnight', null, 'Their shop') as nadi_b \gset
reset role;
select public.site_link_code(:'hq') as hq_code, public.site_link_code(:'nadi') as nadi_code, public.site_link_code(:'nadi_b') as nadi_b_code \gset
select set_config('t.hq_code', :'hq_code', false), set_config('t.nadi_code', :'nadi_code', false), set_config('t.nadi_b_code', :'nadi_b_code', false),
  set_config('t.nadi', :'nadi', false), set_config('t.hq', :'hq', false);
do $$ begin
  assert current_setting('t.hq_code') ~ '^HQ-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$', 'a link code is HQ-XXXX-XXXX with no 0, O, 1 or I: ' || current_setting('t.hq_code');
  assert current_setting('t.nadi_code') like 'NADI-%' and current_setting('t.nadi_b_code') like 'NADI-%', 'each shop''s short name comes first';
  assert current_setting('t.nadi_code') <> current_setting('t.nadi_b_code'), 'two businesses'' NADI shops get different codes';
  assert (select count(*) from public.issued_codes where kind = 'link' and state = 'in_use') = 5, 'every shop, warehouse and head office has one link code';
  -- everything the system issues is on the one list
  assert exists (select 1 from public.issued_codes where kind = 'company' and code = current_setting('t.company') and workspace_id = current_setting('t.ws')::uuid), 'the Company ID is listed';
  assert (select count(*) from public.issued_codes where kind = 'invite') = 2, 'both businesses'' invite codes are listed';
  assert (select count(*) from public.issued_codes where kind = 'branch') = 2, 'branch codes are listed';
  assert (select count(*) from public.issued_codes group by code_key having count(*) > 1 limit 1) is null, 'one row per code';
end $$;
-- one global unique key: the same code (any spelling) can't be listed twice, even with the database's powers
select pg_temp.refused(format('insert into public.issued_codes (code_key, code, kind) values (%L, %L, %L)', public.code_key(lower(:'hq_code')), lower(:'hq_code'), 'invite'), 'the same code twice', 'duplicate key');
-- the generator picks again when a code is taken: with only two letters it finds the second, then gives up honestly
select public.code_new('link', 'ZZZ', array[1], :'ws', 'test-a', 'AB') as z1 \gset
select public.code_new('link', 'ZZZ', array[1], :'ws', 'test-b', 'AB') as z2 \gset
select set_config('t.z1', :'z1', false), set_config('t.z2', :'z2', false);
do $$ begin assert current_setting('t.z1') <> current_setting('t.z2') and current_setting('t.z1') in ('ZZZ-A', 'ZZZ-B') and current_setting('t.z2') in ('ZZZ-A', 'ZZZ-B'), 'picked again'; end $$;
select pg_temp.refused(format('select public.code_new(%L, %L, array[1], %L, %L, %L)', 'link', 'ZZZ', :'ws', 'test-c', 'AB'), 'no codes left', 'couldn''t make a new code');
-- a row is never deleted and a retired code never comes back
select pg_temp.refused(format('delete from public.issued_codes where code = %L', :'z1'), 'deleting a code', 'never removed');
update public.issued_codes set state = 'retired', retired_at = now() where code = :'z1';
select pg_temp.refused(format('update public.issued_codes set state = %L where code = %L', 'in_use', :'z1'), 'bringing a retired code back', 'never given out again');
select pg_temp.refused(format('update public.issued_codes set kind = %L where code = %L', 'invite', :'z2'), 'changing a code''s kind', 'never changes');
do $$ begin assert not public.code_claim('link', current_setting('t.z1'), current_setting('t.ws')::uuid, 'test-a'), 'a retired code isn''t claimed again, even by its old owner'; end $$;
-- new codes from the old generators go on the list too (and new invite codes have no 0, O, 1 or I)
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.new_invite_code(:'ws') as new_invite \gset
select public.create_branch(:'ws', 'Riverside') as riverside \gset
reset role;
select set_config('t.new_invite', :'new_invite', false), set_config('t.old_invite', :'code', false);
do $$ begin
  assert current_setting('t.new_invite') ~ '^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{8}$', 'a new invite code: ' || current_setting('t.new_invite');
  assert (select state from public.issued_codes where code_key = public.code_key(current_setting('t.old_invite'))) = 'retired', 'the replaced invite code is retired';
  assert (select state from public.issued_codes where code_key = public.code_key(current_setting('t.new_invite'))) = 'in_use', 'the new one is listed';
  assert (select count(*) from public.issued_codes where kind = 'branch') = 3, 'a new branch''s code is listed';
end $$;
-- the backfill: re-running adds nothing; a code that was already used twice before the list is reported, not changed
do $$ begin assert public.issued_codes_backfill() = 0, 're-running the backfill adds nothing'; end $$;
alter table public.person_invites disable trigger codes_list;
insert into public.person_invites (workspace_id, code, display_name) values (:'ws_b', :'company', 'Twin code from before the list');
alter table public.person_invites enable trigger codes_list;
do $$ begin
  assert public.issued_codes_backfill() = 0, 'the twin isn''t added';
  assert (select count(*) from public.issued_code_clashes where code_key = public.code_key(current_setting('t.company')) and kind = 'person' and other_kind = 'company') = 1, 'the twin is reported with both owners';
  assert (select code from public.person_invites where display_name = 'Twin code from before the list') = current_setting('t.company'), 'and left exactly as it is';
  assert (select count(*) from public.issued_code_clashes) = 1, 'and nothing else';
end $$;
-- a brand-new row whose code is already listed gets a fresh one (nobody has seen it yet)
insert into public.person_invites (workspace_id, code, display_name) values (:'ws_b', :'nadi_code', 'Would clash');
do $$ begin
  assert (select code from public.person_invites where display_name = 'Would clash') like 'JOIN-%', 'a clashing new code is replaced';
  assert (select kind from public.issued_codes where code_key = public.code_key(current_setting('t.nadi_code'))) = 'link', 'the link code stays the shop''s';
end $$;
delete from public.person_invites where display_name in ('Would clash', 'Twin code from before the list');

-- ===== 2. calling head office
set role authenticated;
select pg_temp.signed_out();
select pg_temp.refused(format('select public.link_code_lookup(%L)', :'hq_code'), 'signed out', 'Sign in');
select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
select public.link_code_lookup(lower(replace(:'hq_code', '-', ' '))) as call \gset
select set_config('t.call', :'call', false);
do $$ declare c jsonb := current_setting('t.call')::jsonb; begin
  assert c ->> 'status' = 'ok' and c ->> 'business' = 'Sample Trading Co' and c #>> '{site,kind}' = 'head_office', 'head office answers (small letters, spaces: the same code): ' || c::text;
  assert jsonb_array_length(c -> 'sites') = 4 and (c -> 'sites' -> 0 ->> 'name') = 'Nadi Airport', 'it lists the branches, shops first';
  assert c ->> 'my_name' = 'Priya' and not (c ->> 'password')::boolean, 'who asks; no link password by default';
  assert position(current_setting('t.nadi_code') in c::text) = 0 and position(current_setting('t.hq_code') in c::text) = 0, 'no link code is given out';
  assert not (c ->> 'online')::boolean, 'nobody at head office seen yet: reachable, not online';
end $$;
reset role;
update public.devices set last_seen = now() where false;
insert into public.devices (id, workspace_id, user_id, device_name, last_seen) values ('d0000000-0000-4000-8000-0000000000a1', :'ws', '22222222-2222-2222-2222-222222222222', 'OFFICE-PC', now());
set role authenticated;
do $$ begin assert (public.link_code_lookup(current_setting('t.hq_code')) ->> 'online')::boolean, 'an admin''s PC seen just now: Online'; end $$;
-- wrong number, a company code, another business's code (says nothing about whose)
do $$ declare c jsonb; begin
  c := public.link_code_lookup('HQ-2222-2222');
  assert c ->> 'status' = 'invalid' and (c ->> 'tries_left')::int = 9, 'wrong number: ' || c::text;
  c := public.link_code_lookup(current_setting('t.company'));
  assert c ->> 'status' = 'not_link', 'a Company ID isn''t a link code';
  c := public.link_code_lookup(current_setting('t.nadi_b_code'));
  assert c ->> 'status' = 'other_business' and position('Corner' in c::text) = 0 and position('Kim' in c::text) = 0 and not (c ? 'business'), 'another business''s code doesn''t say whose: ' || c::text;
end $$;
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ declare c jsonb := public.link_code_lookup(current_setting('t.hq_code')); begin
  assert c ->> 'status' = 'other_business' and position('Sample' in c::text) = 0 and not (c ? 'sites'), 'Kim learns nothing about Sample Trading Co';
end $$;
reset role;
do $$ begin assert (select count(*) from public.join_code_attempts where user_id = '66666666-6666-6666-6666-666666666666') = 2, 'each wrong or other business''s code counts'; end $$;

-- ===== 3. saying which branch, and sending the request
set role authenticated;
select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
select encode(gen_random_bytes(32), 'hex') as sec1 \gset
select encode(digest(:'sec1', 'sha256'), 'hex') as sec1_hash \gset
select pg_temp.refused(format('select public.link_request_send(%L, %L, %L, %L, %L, %L, null, %L)', :'hq_code', :'nadi', 'warehouse', 'd0000000-0000-4000-8000-0000000000c2', 'FRONT-COUNTER-2', 'pos', :'sec1_hash'), 'a shop asked for as the warehouse', 'Nadi Airport is a shop');
select pg_temp.refused(format('select public.link_request_send(%L, %L, %L, %L, %L, %L, null, %L)', :'hq_code', :'nadi_b', 'shop', 'd0000000-0000-4000-8000-0000000000c2', 'FRONT-COUNTER-2', 'pos', :'sec1_hash'), 'another business''s branch', 'Choose one of the branches');
select pg_temp.refused(format('select public.link_request_send(%L, %L, %L, %L, %L, %L, null, %L)', :'hq_code', :'nadi', 'shop', 'd0000000-0000-4000-8000-0000000000c2', 'FRONT-COUNTER-2', 'pos', 'not-a-hash'), 'no request secret');
select public.link_request_send(:'hq_code', :'nadi', 'shop', 'd0000000-0000-4000-8000-0000000000c2', 'FRONT-COUNTER-2', 'pos', null, :'sec1_hash') as sent \gset
select (:'sent'::jsonb ->> 'id') as req1, (:'sent'::jsonb ->> 'matching') as match1 \gset
select set_config('t.sent', :'sent', false), set_config('t.req1', :'req1', false), set_config('t.sec1', :'sec1', false), set_config('t.match1', :'match1', false);
do $$ declare s jsonb := current_setting('t.sent')::jsonb; begin
  assert s ->> 'status' = 'pending' and s ->> 'matching' ~ '^[0-9]{4}$' and s ->> 'asked_name' = 'Priya' and s #>> '{site,name}' = 'Nadi Airport', 'sent: ' || s::text;
end $$;
-- a code alone attaches nothing
reset role;
do $$ begin
  assert not exists (select 1 from public.site_devices where device_id = 'd0000000-0000-4000-8000-0000000000c2'), 'nothing linked before someone accepts';
  assert not exists (select 1 from public.devices where id = 'd0000000-0000-4000-8000-0000000000c2'), 'not even a PC row';
  assert (select secret_hash from public.link_requests where id = current_setting('t.req1')::uuid) <> current_setting('t.sec1'), 'only the secret''s hash is kept';
end $$;
-- the PC's quiet check: only with its own secret, signed out or not
set role anon;
select pg_temp.signed_out();
do $$ begin
  assert public.link_request_poll(current_setting('t.req1')::uuid, current_setting('t.sec1')) ->> 'status' = 'pending', 'the PC sees it waiting';
  assert public.link_request_poll(current_setting('t.req1')::uuid, repeat('0', 64)) is null, 'a wrong secret sees nothing';
  assert public.link_request_pickup(current_setting('t.req1')::uuid, current_setting('t.sec1')) is null, 'no key before it''s accepted';
end $$;

-- ===== 4. accept or decline (owner, admins, or someone allowed to manage people)
set role authenticated;
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin
  assert public.link_requests_list(current_setting('t.ws')::uuid) = '[]'::jsonb and public.link_overview(current_setting('t.ws')::uuid) is null, 'staff see no requests';
end $$;
select pg_temp.refused(format('select public.link_request_decide(%L, %L, true, %L, null)', :'ws', :'req1', :'match1'), 'staff accepting', 'Only an owner, an admin');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.refused(format('select public.link_request_decide(%L, %L, true, %L, null)', :'ws', :'req1', :'match1'), 'another business accepting', 'Only an owner, an admin');
select pg_temp.refused(format('select public.link_request_decide(%L, %L, true, %L, null)', :'ws_b', :'req1', :'match1'), 'another business, its own id', 'isn''t in this business');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
do $$ declare l jsonb := public.link_requests_list(current_setting('t.ws')::uuid); begin
  assert jsonb_array_length(l) = 1 and l -> 0 ->> 'device_name' = 'FRONT-COUNTER-2' and l -> 0 ->> 'program_name' = 'Riyeser POS'
     and l -> 0 ->> 'asked_name' = 'Priya' and l -> 0 ->> 'matching' = current_setting('t.match1') and l -> 0 ->> 'site_name' = 'Nadi Airport', 'Alex sees the request: ' || l::text;
end $$;
select pg_temp.refused(format('select public.link_request_decide(%L, %L, true, %L, null)', :'ws', :'req1', '0000'), 'the wrong matching number', 'don''t match');
select public.link_request_decide(:'ws', :'req1', true, :'match1', null);
select pg_temp.refused(format('select public.link_request_decide(%L, %L, false, null, %L)', :'ws', :'req1', 'Changed my mind'), 'deciding twice', 'already been dealt with');
reset role;
do $$ begin
  assert (select site_id from public.site_devices where device_id = 'd0000000-0000-4000-8000-0000000000c2') = current_setting('t.nadi')::uuid, 'accepted: the PC is in Nadi Airport';
  assert (select role from public.site_devices where device_id = 'd0000000-0000-4000-8000-0000000000c2') = 'till', 'a POS PC at a shop is a till';
  assert (select user_id from public.devices where id = 'd0000000-0000-4000-8000-0000000000c2') = '66666666-6666-6666-6666-666666666666', 'the PC is recorded as Priya''s';
  assert (select pickup_until from public.site_devices where device_id = 'd0000000-0000-4000-8000-0000000000c2') > now(), 'it waits for the PC to collect its key';
end $$;
-- the PC collects its key once (the secret is the only way), then the test message and the first sync work
set role anon;
select pg_temp.signed_out();
select public.link_request_poll(:'req1', :'sec1') ->> 'status' as st1 \gset
select (public.link_request_pickup(:'req1', :'sec1') ->> 'token') as tok \gset
select set_config('t.tok', :'tok', false);
do $$ begin
  assert current_setting('t.tok') ~ '^[0-9a-f]{64}$', 'the key, once';
  assert public.link_request_pickup(current_setting('t.req1')::uuid, current_setting('t.sec1')) is null, 'once only';
  assert public.link_request_poll(current_setting('t.req1')::uuid, current_setting('t.sec1')) ->> 'decided_name' = 'Alex', 'who accepted';
  assert public.sync_ping(current_setting('t.tok'), '41-test') ->> 'nonce' = '41-test', 'the test message comes back';
  assert public.sync_ping(current_setting('t.tok'), 'x') #>> '{site,name}' = 'Nadi Airport', 'with the PC''s branch';
  assert public.sync_push(current_setting('t.tok'), '[]'::jsonb) #>> '{site,name}' = 'Nadi Airport', 'and the first sync goes through the usual door';
end $$;
reset role;
do $$ begin
  assert (select token_hash from public.site_devices where device_id = 'd0000000-0000-4000-8000-0000000000c2') = encode(digest(current_setting('t.tok'), 'sha256'), 'hex'), 'only the key''s hash is kept';
  assert exists (select 1 from public.issued_codes where kind = 'pc_key' and code = 'sha256:' || encode(digest(current_setting('t.tok'), 'sha256'), 'hex') and state = 'in_use'), 'the key''s fingerprint is on the master list';
  assert (select count(*) from public.issued_codes where kind = 'pc_key' and ref = 'd0000000-0000-4000-8000-0000000000c2' and state = 'retired') = 1, 'the placeholder key is retired';
  assert (select tested_at from public.link_requests where id = current_setting('t.req1')::uuid) is not null, 'the test is recorded';
  assert exists (select 1 from public.access_audit where what = 'pc.link_accept' and actor = '22222222-2222-2222-2222-222222222222'), 'accepting is in the history';
  assert exists (select 1 from public.access_audit where what = 'pc.link_ask' and actor = '66666666-6666-6666-6666-666666666666'), 'asking is in the history, with who asked';
end $$;
-- both places show the same: the Control centre's overview has the PC under Nadi Airport, linked by code
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ declare o jsonb := public.link_overview(current_setting('t.ws')::uuid); begin
  assert jsonb_array_length(o -> 'codes') = 4 and jsonb_array_length(o -> 'requests') = 0, 'the codes, nothing waiting';
  assert exists (select 1 from jsonb_array_elements(o -> 'pcs') p where p ->> 'device_id' = 'd0000000-0000-4000-8000-0000000000c2' and p ->> 'site_id' = current_setting('t.nadi') and p ->> 'asked_name' = 'Priya' and p ->> 'accepted_name' = 'Alex'), 'the PC under its shop';
  assert exists (select 1 from jsonb_array_elements(public.shops_overview(current_setting('t.ws')::uuid, current_date, current_date) -> 'devices') d where d ->> 'device_id' = 'd0000000-0000-4000-8000-0000000000c2' and d ->> 'site_id' = current_setting('t.nadi')), 'and on Shops & PCs';
end $$;

-- decline with a reason; cancel; expire
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select encode(gen_random_bytes(32), 'hex') as sec2 \gset
select public.link_request_send(:'hq_code', :'wh', 'warehouse', 'd0000000-0000-4000-8000-0000000000c3', 'WH-LAPTOP', 'accounting', null, encode(digest(:'sec2', 'sha256'), 'hex')) ->> 'id' as req2 \gset
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.link_request_decide(%L, %L, false, null, %L)', :'ws', :'req2', ''), 'declining with no reason', 'Say why');
select public.link_request_decide(:'ws', :'req2', false, null, 'We don''t know this PC');
set role anon;
select pg_temp.signed_out();
select public.link_request_poll(:'req2', :'sec2') as p2 \gset
select set_config('t.p2', :'p2', false);
do $$ declare p jsonb := current_setting('t.p2')::jsonb; begin
  assert p ->> 'status' = 'declined' and p ->> 'reason' = 'We don''t know this PC' and p ->> 'decided_name' = 'Sam', 'the PC is told plainly, with the reason';
end $$;
reset role;
do $$ begin assert not exists (select 1 from public.site_devices where device_id = 'd0000000-0000-4000-8000-0000000000c3'), 'declined: nothing changes'; end $$;
set role authenticated;
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select encode(gen_random_bytes(32), 'hex') as sec3 \gset
select public.link_request_send(:'hq_code', :'suva', 'shop', 'd0000000-0000-4000-8000-0000000000c4', 'KIOSK-TILL-2', 'pos', null, encode(digest(:'sec3', 'sha256'), 'hex')) ->> 'id' as req3 \gset
set role anon;
select pg_temp.signed_out();
select public.link_request_cancel(:'req3', :'sec3') ->> 'status' as c3 \gset
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.link_request_decide(%L, %L, true, %L, null)', :'ws', :'req3', '0000'), 'accepting a cancelled request', 'already been dealt with');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select encode(gen_random_bytes(32), 'hex') as sec4 \gset
select public.link_request_send(:'hq_code', :'suva', 'shop', 'd0000000-0000-4000-8000-0000000000c5', 'SUVA-TILL-3', 'pos', null, encode(digest(:'sec4', 'sha256'), 'hex')) as s4 \gset
select (:'s4'::jsonb ->> 'id') as req4, (:'s4'::jsonb ->> 'matching') as match4 \gset
reset role;
update public.link_requests set expires_at = now() - interval '1 minute' where id = :'req4';
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.link_request_decide(%L, %L, true, %L, null)', :'ws', :'req4', :'match4'), 'accepting an expired request', 'already been dealt with');
set role anon;
select pg_temp.signed_out();
do $$ begin assert public.link_request_poll(current_setting('t.ws')::uuid, repeat('a', 64)) is null, 'nothing for a made-up request'; end $$;
select public.link_request_poll(:'req4', :'sec4') ->> 'status' as p4 \gset
reset role;
select set_config('t.c3', :'c3', false), set_config('t.p4', :'p4', false);
do $$ begin assert current_setting('t.c3') = 'cancelled' and current_setting('t.p4') = 'expired', 'cancelled, and expired after 7 days'; end $$;

-- ===== 5. a new code retires the old one at once (linked PCs stay linked); the optional link password
set role authenticated;
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.site_link_code_new(%L, %L, %L)', :'ws', :'hq', 'Passed around'), 'staff making a new code', 'Only an owner or an admin');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.site_link_code_new(:'ws', :'hq', 'The old code was passed around') as hq_code2 \gset
select set_config('t.hq_code2', :'hq_code2', false);
select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
do $$ begin
  assert current_setting('t.hq_code2') <> current_setting('t.hq_code') and current_setting('t.hq_code2') like 'HQ-%', 'a new code';
  assert public.link_code_lookup(current_setting('t.hq_code')) ->> 'status' = 'retired', 'the old one says it was replaced';
  assert public.link_code_lookup(current_setting('t.hq_code2')) ->> 'status' = 'ok', 'the new one answers';
  assert public.sync_ping(current_setting('t.tok'), 'still') ->> 'nonce' = 'still', 'the PC linked with the old code stays linked';
end $$;
select pg_temp.refused(format('select public.link_request_send(%L, %L, %L, %L, %L, %L, null, %L)', :'hq_code', :'nadi', 'shop', 'd0000000-0000-4000-8000-0000000000c6', 'NEW-PC', 'pos', repeat('b', 64)), 'asking with a replaced code', 'replaced');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.link_settings_save(%L, true, %L, %L)', :'ws', 'short', 'Turn it on'), 'a short link password', '8 to 72');
select public.link_settings_save(:'ws', true, 'kava-and-cassava', 'Shops we don''t visit');
reset role;
do $$ begin
  assert (select link_password_hash from public.shop_groups where workspace_id = current_setting('t.ws')::uuid) like '$2%' , 'kept only as a bcrypt hash';
end $$;
set role authenticated;
select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
do $$ begin assert (public.link_code_lookup(current_setting('t.hq_code2')) ->> 'password')::boolean, 'the PC is told to ask for the link password'; end $$;
select pg_temp.refused('select link_password_hash from public.shop_groups', 'reading the password hash', 'permission denied');
do $$ declare r jsonb; begin
  r := public.link_request_send(current_setting('t.hq_code2'), current_setting('t.nadi')::uuid, 'shop', 'd0000000-0000-4000-8000-0000000000c7', 'NADI-TILL-3', 'pos', 'wrong-password', repeat('c', 64));
  assert r ->> 'status' = 'wrong_password', 'a wrong password: ' || r::text;
  r := public.link_request_send(current_setting('t.hq_code2'), current_setting('t.nadi')::uuid, 'shop', 'd0000000-0000-4000-8000-0000000000c7', 'NADI-TILL-3', 'pos', 'kava-and-cassava', repeat('c', 64));
  assert r ->> 'status' = 'pending', 'the right password: ' || r::text;
end $$;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.link_settings_save(:'ws', false, null, 'Back to the matching number only');
reset role;
do $$ begin
  assert (select link_password_hash from public.shop_groups where workspace_id = current_setting('t.ws')::uuid) is null, 'off: the hash is gone';
  assert (select count(*) from public.access_audit where what in ('shop.link_code', 'link.settings', 'pc.link_decline', 'pc.link_cancel', 'pc.pickup')) >= 6, 'each change is in the history';
  assert not exists (select 1 from public.access_audit where after::text like '%kava%' or why like '%kava%'), 'the password is never in the history';
end $$;

-- ===== 6. unlink from the PC: a reason, who; the PC is out of its shop at once
set role anon;
select pg_temp.signed_out();
select pg_temp.refused(format('select public.sync_unlink(%L, %L, %L)', :'tok', '', 'Sam'), 'unlinking with no reason', 'Say why');
select public.sync_unlink(:'tok', 'Moving this PC to another branch', 'Sam');
select pg_temp.refused(format('select public.sync_ping(%L, %L)', :'tok', 'x'), 'the test message after unlinking', 'any more');
select pg_temp.refused(format('select public.sync_push(%L, %L)', :'tok', '[]'), 'sending after unlinking', 'any more');
reset role;
do $$ begin
  assert (select retired_at from public.site_devices where device_id = 'd0000000-0000-4000-8000-0000000000c2') is not null, 'removed from the shop online';
  assert exists (select 1 from public.access_audit where what = 'pc.unlink' and why like 'Moving this PC to another branch%by Sam%'), 'unlinking is in the history with the reason and who';
  assert (select state from public.issued_codes where kind = 'pc_key' and code = 'sha256:' || encode(digest(current_setting('t.tok'), 'sha256'), 'hex')) = 'retired', 'its key is retired on the master list';
end $$;

-- ===== 7. the limits (the same as asking to join)
reset role;
insert into public.join_code_attempts (user_id) select '44444444-4444-4444-4444-444444444444' from generate_series(1, 10);
set role authenticated;
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin
  assert public.link_code_lookup(current_setting('t.hq_code2')) ->> 'status' = 'limit', '10 wrong codes an hour, then wait (even for a right code)';
end $$;
reset role;
delete from public.join_code_attempts;
insert into public.link_lookups (user_id) select '44444444-4444-4444-4444-444444444444' from generate_series(1, 60);
set role authenticated;
do $$ begin assert public.link_code_lookup(current_setting('t.hq_code2')) ->> 'status' = 'limit', '60 calls an hour'; end $$;
reset role;
delete from public.link_lookups;
insert into public.join_request_attempts (user_id, code) select '44444444-4444-4444-4444-444444444444', 'LINK-X' from generate_series(1, 20);
set role authenticated;
select pg_temp.refused(format('select public.link_request_send(%L, %L, %L, %L, %L, %L, null, %L)', :'hq_code2', :'suva', 'shop', 'd0000000-0000-4000-8000-0000000000c8', 'ANOTHER', 'pos', repeat('d', 64)), '20 requests an hour per account', 'too many requests');
reset role;
delete from public.join_request_attempts;
insert into public.link_requests (workspace_id, site_id, called_code, pc_kind, role, device_id, device_name, program, asked_by, asked_name, secret_hash, matching)
  select :'ws', :'suva', 'x', 'shop', 'till', gen_random_uuid(), 'PC ' || n, 'pos', '44444444-4444-4444-4444-444444444444', 'Tevita', encode(digest(n::text, 'sha256'), 'hex'), '1234' from generate_series(1, 50) n;
set role authenticated;
select pg_temp.refused(format('select public.link_request_send(%L, %L, %L, %L, %L, %L, null, %L)', :'hq_code2', :'suva', 'shop', 'd0000000-0000-4000-8000-0000000000c8', 'ANOTHER', 'pos', repeat('d', 64)), '50 waiting per business', '50 PCs waiting');
reset role;
select 'ALL SHOP LINKING TESTS PASSED';
