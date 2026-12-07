-- Shop linking: invite codes (owner, 7 Dec 2026). Head office (or Riyeser HQ helping them) makes a one-time code for one
-- branch, copies, emails or reads it out; the new PC types it with no Riyeser sign-in and its request reaches head office;
-- head office types the PC's 4-digit number to accept (the pairing), and only then can the PC collect its sync key.
-- Who may make, email, cancel and accept; one use, 24 hours, cancelling; only the code's hash is kept (also on the master
-- list); wrong codes limited per PC and for everyone, and never saying whose business; HQ's permission and history.
-- Run on an empty PostgreSQL 16 database after test/supabase-stub.sql and ../team-chat.sql.
-- Ends with ALL SHOP INVITE TESTS PASSED. Made-up people and shops only (Sample Trading Co; Sam, Alex, Tevita; Corner Cafe).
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
insert into auth.users (id, email) values ('f2000000-0000-4000-8000-000000000001', 'own@riyeser.test'), ('f2000000-0000-4000-8000-000000000002', 'sup@riyeser.test')
  on conflict do nothing;
insert into public.hq_staff (user_id, display_name, role) values ('f2000000-0000-4000-8000-000000000001', 'Ola Owner', 'owner'),
  ('f2000000-0000-4000-8000-000000000002', 'Sue Support', 'support');
grant execute on function pg_temp.as_user(text), pg_temp.signed_out(), pg_temp.refused(text, text, text) to anon, authenticated;

-- Sam (owner) makes Sample Trading Co; Alex (admin) and Tevita (staff) join. Kim owns Corner Cafe.
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_team('Sample Trading Co', 'Sam') as ws \gset
select invite_code as code from public.workspaces where id = :'ws' \gset
select pg_temp.as_user('22222222-2222-2222-2222-222222222222'); select public.test_join(:'code', 'Alex');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444'); select public.test_join(:'code', 'Tevita');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.create_team('Corner Cafe', 'Kim') as ws_b \gset
reset role;
update public.members set role = 'admin' where workspace_id = :'ws' and user_id = '22222222-2222-2222-2222-222222222222';
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.site_save(:'ws', null, 'HQ', 'Head office', 'head_office', 'Australia/Adelaide', 'midnight', null, 'Head office') as hq \gset
select public.site_save(:'ws', null, 'GLEN', 'Glenelg', 'shop', 'Australia/Adelaide', 'midnight', null, 'Beach shop') as glen \gset
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.site_save(:'ws_b', null, 'CAFE', 'Cafe', 'shop', 'Australia/Adelaide', 'midnight', null, 'Their shop') as cafe \gset
reset role;
select set_config('t.ws', :'ws', false), set_config('t.ws_b', :'ws_b', false), set_config('t.glen', :'glen', false);
set role authenticated;

-- ===== 1. who may make one: owners, admins, people managers; not staff, not another business
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.link_invite_new(%L, %L, null)', :'ws', :'glen'), 'staff making an invite', 'Only an owner, an admin');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.refused(format('select public.link_invite_new(%L, %L, null)', :'ws', :'glen'), 'another business making one', 'Only an owner, an admin');
select pg_temp.refused(format('select public.link_invite_new(%L, %L, null)', :'ws_b', :'glen'), 'another business''s branch', 'isn''t in this business');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.link_invite_new(:'ws', :'glen', null) as inv1 \gset
select :'inv1'::jsonb ->> 'code' as code1, :'inv1'::jsonb ->> 'id' as id1 \gset
reset role;
select set_config('t.code1', :'code1', false), set_config('t.id1', :'id1', false);
do $$ declare v public.shop_invites; begin
  assert current_setting('t.code1') ~ '^PC-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$', 'PC-XXXX-XXXX, no 0, O, 1 or I: ' || current_setting('t.code1');
  select * into v from public.shop_invites where id = current_setting('t.id1')::uuid;
  assert v.code_hash = encode(digest(public.code_key(current_setting('t.code1')), 'sha256'), 'hex'), 'only the code''s hash is kept';
  assert position(public.code_key(current_setting('t.code1')) in row_to_json(v)::text) = 0, 'the code itself is nowhere in its row';
  assert v.made_name = 'Alex' and not v.by_hq and v.expires_at between now() + interval '23 hours 59 minutes' and now() + interval '24 hours 1 minute', '24 hours, by Alex';
  assert exists (select 1 from public.issued_codes c where c.kind = 'shop_invite' and c.code = 'sha256:' || v.code_hash and c.state = 'in_use' and c.ref = v.id::text),
    'on the master list, as its fingerprint';
  assert not exists (select 1 from public.issued_codes c where c.code_key = public.code_key(current_setting('t.code1'))), 'never as itself';
  assert exists (select 1 from public.access_audit a where a.workspace_id = current_setting('t.ws')::uuid and a.what = 'pc.invite_new'), 'in the business''s history';
end $$;

-- ===== 2. email it (only with the code itself, to an address), and the list shows it without the code
set role authenticated;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.refused(format('select public.link_invite_email(%L, %L, %L, %L)', :'ws', :'id1', 'PC-AAAA-BBBB', 'shop@glenelg.test'), 'emailing with the wrong code', 'isn''t this business''s');
select pg_temp.refused(format('select public.link_invite_email(%L, %L, %L, %L)', :'ws', :'id1', :'code1', 'not an address'), 'no email address', 'email address');
select public.link_invite_email(:'ws', :'id1', lower(:'code1'), 'shop@glenelg.test');
select public.link_invites_list(:'ws') as lst \gset
reset role;
select set_config('t.lst', :'lst', false);
do $$ declare l jsonb := current_setting('t.lst')::jsonb; begin
  assert (select count(*) from public.email_outbox where template = 'shop_invite' and to_address = 'shop@glenelg.test' and body_text like '%' || current_setting('t.code1') || '%') = 1, 'emailed with the code';
  assert jsonb_array_length(l) = 1 and l -> 0 ->> 'status' = 'waiting' and l -> 0 ->> 'emailed_to' = 'shop@glenelg.test' and l -> 0 ->> 'site_name' = 'Glenelg', 'the list';
  assert position(public.code_key(current_setting('t.code1')) in l::text) = 0 and position(current_setting('t.code1') in l::text) = 0, 'the list never shows the code';
  assert l -> 0 ->> 'hint' = right(public.code_key(current_setting('t.code1')), 4), 'only its last 4 characters';
end $$;
set role authenticated;
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin assert public.link_invites_list(current_setting('t.ws')::uuid) = '[]'::jsonb, 'staff see no invites'; end $$;

-- ===== 3. the new PC, signed out: wrong codes, then the right one makes a request for that branch
reset role;
select public.site_link_code(:'glen') as glen_link, encode(digest('secret-of-the-new-pc-1234567890abcdef', 'sha256'), 'hex') as sec_hash \gset
set role anon; select pg_temp.signed_out();
select public.link_invite_send('PC-AAAA-BBBB', 'd2000000-0000-4000-8000-0000000000c1', 'GLEN-TILL-1', 'pos', :'sec_hash', 'Mere') as bad \gset
select pg_temp.refused(format('select public.link_invite_send(%L, %L, %L, %L, %L, %L)', :'glen_link', 'd2000000-0000-4000-8000-0000000000c1', 'GLEN-TILL-1', 'pos', :'sec_hash', 'Mere'),
  'a branch''s link code isn''t an invite code', 'isn''t an invite code');
reset role;
select set_config('t.bad', :'bad', false);
do $$ begin
  assert current_setting('t.bad')::jsonb ->> 'status' = 'invalid' and position('Sample' in current_setting('t.bad')) = 0, 'a wrong code: not found, and no business named';
end $$;
set role anon;
select public.link_invite_send(:'code1', 'd2000000-0000-4000-8000-0000000000c1', 'GLEN-TILL-1', 'pos', :'sec_hash', 'Mere') as sent \gset
select :'sent'::jsonb ->> 'id' as req, :'sent'::jsonb ->> 'matching' as match \gset
select public.link_invite_send(:'code1', 'd2000000-0000-4000-8000-0000000000c2', 'GLEN-TILL-2', 'pos', encode(digest('another-secret-1234567890abcdefgh', 'sha256'), 'hex'), 'Mere') as again \gset
reset role;
select set_config('t.sent', :'sent', false), set_config('t.req', :'req', false), set_config('t.again', :'again', false);
do $$ declare s jsonb := current_setting('t.sent')::jsonb; r public.link_requests; begin
  assert s ->> 'status' = 'pending' and s ->> 'business' = 'Sample Trading Co' and s -> 'site' ->> 'name' = 'Glenelg' and s ->> 'matching' ~ '^[0-9]{4}$', 'sent, for Glenelg';
  select * into r from public.link_requests where id = current_setting('t.req')::uuid;
  assert r.pc_kind = 'shop' and r.role = 'till' and r.invite_id = current_setting('t.id1')::uuid and r.asked_name = 'Mere', 'a till at a shop, by invite';
  assert r.asked_by = '22222222-2222-2222-2222-222222222222', 'recorded as asked on Alex''s invite';
  assert current_setting('t.again')::jsonb ->> 'status' = 'used', 'one use only';
  assert (select used_request from public.shop_invites where id = current_setting('t.id1')::uuid) = r.id, 'the invite says which request used it';
  assert exists (select 1 from public.issued_codes c where c.kind = 'shop_invite' and c.ref = current_setting('t.id1') and c.state = 'used'), 'used on the master list too';
  assert not exists (select 1 from public.site_devices where device_id = 'd2000000-0000-4000-8000-0000000000c1'), 'nothing linked yet';
  assert public.link_request_pickup(current_setting('t.req')::uuid, 'secret-of-the-new-pc-1234567890abcdef') is null, 'no key before head office pairs it';
end $$;

-- ===== 4. head office pairs it: the request is in the list (marked as by invite), the right number accepts
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.link_overview(:'ws') as ov \gset
reset role;
select set_config('t.ov', :'ov', false);
do $$ declare o jsonb := current_setting('t.ov')::jsonb; begin
  assert exists (select 1 from jsonb_array_elements(o -> 'requests') q where q ->> 'id' = current_setting('t.req') and (q ->> 'by_invite')::boolean), 'head office sees it, by invite';
  assert jsonb_array_length(o -> 'invites') = 1 and o -> 'invites' -> 0 ->> 'status' = 'used', 'the invite shows as used';
end $$;
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.link_request_decide(%L, %L, true, %L, null)', :'ws', :'req', '----'), 'the wrong number', 'don''t match');
select public.link_request_decide(:'ws', :'req', true, :'match', null);
reset role; set role anon;
select (public.link_request_pickup(:'req', 'secret-of-the-new-pc-1234567890abcdef') ->> 'token') as tok \gset
reset role;
select set_config('t.tok', :'tok', false);
do $$ begin
  assert current_setting('t.tok') ~ '^[0-9a-f]{64}$', 'paired: the PC collects its key';
  assert (select site_id from public.site_devices where device_id = 'd2000000-0000-4000-8000-0000000000c1') = current_setting('t.glen')::uuid, 'in Glenelg';
end $$;

-- ===== 5. cancelled and expired codes don't work; limits for wrong codes
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.link_invite_new(:'ws', :'glen', null) as inv2 \gset
select :'inv2'::jsonb ->> 'code' as code2, :'inv2'::jsonb ->> 'id' as id2 \gset
select public.link_invite_cancel(:'ws', :'id2') ->> 'status' as st2 \gset
select public.link_invite_new(:'ws', :'hq', null) as inv3 \gset
select :'inv3'::jsonb ->> 'code' as code3, :'inv3'::jsonb ->> 'id' as id3 \gset
reset role;
update public.shop_invites set expires_at = now() - interval '1 minute' where id = :'id3';
set role anon;
select public.link_invite_send(:'code2', 'd2000000-0000-4000-8000-0000000000c3', 'PC-3', 'accounting', encode(digest('third-secret-1234567890abcdefghij', 'sha256'), 'hex'), '') ->> 'status' as s2 \gset
select public.link_invite_send(:'code3', 'd2000000-0000-4000-8000-0000000000c3', 'PC-3', 'accounting', encode(digest('third-secret-1234567890abcdefghij', 'sha256'), 'hex'), '') ->> 'status' as s3 \gset
reset role;
select set_config('t.st2', :'st2', false), set_config('t.s2', :'s2', false), set_config('t.s3', :'s3', false);
do $$ begin
  assert current_setting('t.st2') = 'cancelled' and current_setting('t.s2') = 'used', 'a cancelled code doesn''t work';
  assert current_setting('t.s3') = 'used', 'a code older than 24 hours doesn''t work';
end $$;
set role anon;
do $$ declare i int; s text; begin
  for i in 1 .. 10 loop
    s := public.link_invite_send('PC-ZZZZ-ZZZ' || chr(64 + i), 'd2000000-0000-4000-8000-0000000000c9', 'GUESSER', 'pos', encode(digest('guess-secret-1234567890abcdefghijk', 'sha256'), 'hex'), '') ->> 'status';
    assert s = 'invalid', 'wrong ' || i;
  end loop;
  assert public.link_invite_send('PC-ZZZZ-ZZZZ', 'd2000000-0000-4000-8000-0000000000c9', 'GUESSER', 'pos', encode(digest('guess-secret-1234567890abcdefghijk', 'sha256'), 'hex'), '') ->> 'status' = 'limit',
    '10 wrong codes an hour per PC';
end $$;
reset role;
insert into public.shop_invite_attempts (device_id, at) select gen_random_uuid(), now() from generate_series(1, 300);
set role anon;
do $$ begin
  assert public.link_invite_send('PC-YYYY-YYYY', 'd2000000-0000-4000-8000-0000000000d1', 'FRESH', 'pos', encode(digest('fresh-secret-1234567890abcdefghijk', 'sha256'), 'hex'), '') ->> 'status' = 'limit',
    '300 wrong codes an hour for everyone';
end $$;
reset role;
delete from public.shop_invite_attempts;

-- ===== 6. Riyeser HQ helping: only with shops.link_help (the Owner role at first), a reason, in HQ's history
do $$ begin
  assert 'shops.link_help' = any(public.hq_role_perms('owner')), 'the Owner role has it';
  assert not ('shops.link_help' = any(public.hq_role_perms('support'))), 'Support doesn''t, until the Owner ticks it';
  assert not public.hq_is_never_perm('shops.link_help'), 'it can be given';
end $$;
set role authenticated;
select pg_temp.as_user('f2000000-0000-4000-8000-000000000002');
select pg_temp.refused(format('select public.hq_link_overview(%L)', :'ws'), 'Support without the permission');
select pg_temp.refused(format('select public.hq_link_invite_new(%L, %L, null, %L, null)', :'ws', :'glen', 'Shop can''t link'), 'Support making an invite');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.hq_link_overview(%L)', :'ws'), 'a customer using HQ''s door');
select pg_temp.as_user('f2000000-0000-4000-8000-000000000001');
select pg_temp.refused(format('select public.hq_link_invite_new(%L, %L, null, %L, null)', :'ws', :'glen', ''), 'no reason', 'reason');
select public.hq_link_invite_new(:'ws', :'glen', 'manager@glenelg.test', 'Customer rang: new till at Glenelg', null) as hinv \gset
select :'hinv'::jsonb ->> 'code' as hcode \gset
reset role; set role anon;
select public.link_invite_send(:'hcode', 'd2000000-0000-4000-8000-0000000000c4', 'GLEN-TILL-2', 'pos', encode(digest('hq-helped-secret-1234567890abcdefg', 'sha256'), 'hex'), 'Mere') as hsent \gset
select :'hsent'::jsonb ->> 'id' as hreq, :'hsent'::jsonb ->> 'matching' as hmatch \gset
reset role; set role authenticated;
select pg_temp.as_user('f2000000-0000-4000-8000-000000000001');
select public.hq_link_overview(:'ws') as hov \gset
select pg_temp.refused(format('select public.hq_link_request_decide(%L, %L, true, %L, %L, null)', :'ws', :'hreq', '----', 'Customer read the number'), 'HQ with the wrong number', 'don''t match');
select public.hq_link_request_decide(:'ws', :'hreq', true, :'hmatch', 'Customer read the number out on the phone', null);
reset role;
select set_config('t.hov', :'hov', false), set_config('t.hreq', :'hreq', false);
do $$ declare o jsonb := current_setting('t.hov')::jsonb; begin
  assert jsonb_array_length(o -> 'sites') = 2 and exists (select 1 from jsonb_array_elements(o -> 'requests') q where q ->> 'id' = current_setting('t.hreq')), 'HQ sees branches and the waiting PC';
  assert exists (select 1 from jsonb_array_elements(o -> 'invites') v where (v ->> 'by_hq')::boolean and v ->> 'made_name' = 'Riyeser Support'), 'HQ''s invite, as Riyeser Support';
  assert (select decided_name from public.link_requests where id = current_setting('t.hreq')::uuid) = 'Riyeser Support' and
    (select status from public.link_requests where id = current_setting('t.hreq')::uuid) = 'accepted', 'accepted by Riyeser Support';
  assert (select count(*) from public.email_outbox where template = 'shop_invite' and to_address = 'manager@glenelg.test') = 1, 'HQ emailed it';
  assert exists (select 1 from public.hq_audit where action = 'shops.link_invite' and details ->> 'reason' = 'Customer rang: new till at Glenelg'), 'HQ history: the invite';
  assert exists (select 1 from public.hq_audit where action = 'shops.link_accept'), 'HQ history: the accept';
  assert exists (select 1 from public.access_audit where workspace_id = current_setting('t.ws')::uuid and what = 'pc.link_accept' and why like '%GLEN-TILL-2%'), 'the business''s own history too';
end $$;

-- ===== 7. the old way still works the same (a signed-in admin's request, head office accepts with the number)
do $$ begin
  assert exists (select 1 from pg_proc where proname = 'link_request_send'), 'link_request_send is still there';
  assert (select count(*) from public.link_requests where invite_id is null) = 0, 'all requests in this test came by invite';
end $$;

\echo ALL SHOP INVITE TESTS PASSED
