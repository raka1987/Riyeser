-- Multi-shop steps 0 and A: the group, shops, PCs joined to shops, access control (People → Access) with its safety
-- rules, the PCs' one door (sync_push: idempotent, append-only) and what the Shops pages may read, per shop and with
-- or without costs. Run on an empty PostgreSQL 16 database after test/supabase-stub.sql and ../team-chat.sql.
-- Ends with ALL MULTI-SHOP TESTS PASSED. Made-up people and shops only (Sample Trading Co).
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
insert into auth.users (id, email) values ('66666666-6666-6666-6666-666666666666', 'priya@a.test'), ('77777777-7777-7777-7777-777777777777', 'mele@a.test');
grant execute on function pg_temp.as_user(text), pg_temp.signed_out(), pg_temp.refused(text, text, text) to anon, authenticated;

-- Sam (owner) makes Sample Trading Co; Alex, Tevita, Priya and Mele join; Alex is an admin
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_team('Sample Trading Co', 'Sam') as ws \gset
select invite_code as code from public.workspaces where id = :'ws' \gset
select pg_temp.as_user('22222222-2222-2222-2222-222222222222'); select public.join_team(:'code', 'Alex');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444'); select public.join_team(:'code', 'Tevita');
select pg_temp.as_user('66666666-6666-6666-6666-666666666666'); select public.join_team(:'code', 'Priya');
select pg_temp.as_user('77777777-7777-7777-7777-777777777777'); select public.join_team(:'code', 'Mele');
reset role;
update public.members set role = 'admin' where workspace_id = :'ws' and user_id = '22222222-2222-2222-2222-222222222222';
insert into public.devices (id, workspace_id, user_id, device_name) values
  ('d0000000-0000-4000-8000-000000000001', :'ws', '44444444-4444-4444-4444-444444444444', 'NADI-TILL-1'),
  ('d0000000-0000-4000-8000-000000000002', :'ws', '22222222-2222-2222-2222-222222222222', 'SUVA-TILL-1');
set role authenticated;

-- ===== the group and the shops: owners only for the group; a reason every time
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.refused(format('select public.shop_group_save(%L, %L, %L, %L)', :'ws', 'one_company', 'undecided', 'Setting up'), 'an admin setting up the group', 'Only an owner');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.shop_group_save(%L, %L, %L, %L)', :'ws', 'one_company', 'undecided', ''), 'no reason', 'Say why');
select pg_temp.refused(format('select public.shop_group_save(%L, %L, %L, %L)', :'ws', 'merged', 'undecided', 'Setting up'), 'an unknown structure');
select public.shop_group_save(:'ws', 'separate_companies', 'addon_per_shop', 'Setting up the group');
select public.site_save(:'ws', null, 'suva', 'Suva Central', 'shop', 'Pacific/Fiji', 'midnight', null, 'First shop') as suva \gset
select public.site_save(:'ws', null, 'NADI', 'Nadi Airport', 'shop', 'Pacific/Fiji', 'till_close', null, 'Airport shop') as nadi \gset
select public.site_save(:'ws', null, 'KIOSK', 'Beach Kiosk', 'shop', 'Pacific/Fiji', 'midnight', null, 'Kiosk') as kiosk \gset
select public.site_save(:'ws', null, 'WH', 'Warehouse', 'warehouse', 'Pacific/Fiji', 'midnight', null, 'Stock store') as wh \gset
select pg_temp.refused(format('select public.site_save(%L, null, %L, %L, %L, null, %L, null, %L)', :'ws', 'NADI', 'Again', 'shop', 'midnight', 'dup'), 'two shops with one code', 'already has the code');
select pg_temp.refused(format('select public.site_save(%L, null, %L, %L, %L, null, %L, null, %L)', :'ws', 'X Y', 'Bad', 'shop', 'midnight', 'bad'), 'a bad code');
select pg_temp.refused(format('select public.site_save(%L, null, %L, %L, %L, null, %L, null, %L)', :'ws', 'ZZ', 'Bad', 'shop', 'noon', 'bad'), 'an unknown day end');
do $$ begin
  assert (select code from public.sites where name = 'Suva Central') = 'SUVA', 'codes in capitals';
  assert (select structure from public.shop_groups) = 'separate_companies' and (select pricing from public.shop_groups) = 'addon_per_shop', 'the group''s choice is recorded';
  assert (select count(*) from public.access_audit where what in ('group', 'shop.add')) = 5, 'each in the history';
end $$;

-- ===== joining PCs to shops: the token is shown once and only its hash is kept
select (public.site_device_join(:'ws', 'd0000000-0000-4000-8000-000000000001', :'nadi', 'till', true) ->> 'token') as nadi_tok \gset
select (public.site_device_join(:'ws', 'd0000000-0000-4000-8000-000000000002', :'suva', 'till', true) ->> 'token') as suva_tok \gset
select pg_temp.refused(format('select public.site_device_join(%L, %L, %L, %L, true)', :'ws', 'd0000000-0000-4000-8000-000000000001', :'nadi', 'robot'), 'an unknown role');
select pg_temp.refused('select token_hash from public.site_devices', 'reading the token hashes', 'permission denied');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.site_device_join(%L, %L, %L, %L, true)', :'ws', 'd0000000-0000-4000-8000-000000000001', :'nadi', 'till'), 'staff joining a PC', 'Only an owner or an admin');

-- ===== a PC joined from another PC collects its own key, once, the next time it is online
reset role;
insert into public.devices (id, workspace_id, user_id, device_name) values ('d0000000-0000-4000-8000-000000000003', :'ws', '66666666-6666-6666-6666-666666666666', 'KIOSK-TILL-1');
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.site_device_join(:'ws', 'd0000000-0000-4000-8000-000000000003', :'nadi', 'till', false) as j3 \gset
select set_config('t.j3', :'j3', false);
do $$ begin
  assert not (current_setting('t.j3')::jsonb ? 'token') and current_setting('t.j3')::jsonb ? 'pickup_until', 'joined from another PC: no key here, it waits to be collected';
end $$;
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin assert public.site_device_pickup('d0000000-0000-4000-8000-000000000003') is null, 'someone else can''t collect another PC''s key'; end $$;
select pg_temp.as_user('66666666-6666-6666-6666-666666666666');
select (public.site_device_pickup('d0000000-0000-4000-8000-000000000003') ->> 'token') as kiosk_tok \gset
select set_config('t.kiosk_tok', :'kiosk_tok', false);
do $$ begin
  assert current_setting('t.kiosk_tok') ~ '^[0-9a-f]{64}$', 'the PC''s own account collects its key';
  assert public.site_device_pickup('d0000000-0000-4000-8000-000000000003') is null, 'once only';
end $$;
reset role;
do $$ begin
  assert (select token_hash from public.site_devices where device_id = 'd0000000-0000-4000-8000-000000000003') = encode(digest(current_setting('t.kiosk_tok'), 'sha256'), 'hex'), 'only its hash is kept';
  assert (select picked_up_at is not null and pickup_until is null from public.site_devices where device_id = 'd0000000-0000-4000-8000-000000000003');
  assert exists (select 1 from public.access_audit where what = 'pc.pickup'), 'in the history';
end $$;
set role authenticated;

-- ===== access: what each role can do, as it comes
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select set_config('t.ws', :'ws', false), set_config('t.suva', :'suva', false), set_config('t.nadi', :'nadi', false), set_config('t.kiosk', :'kiosk', false);
do $$ declare ws uuid := current_setting('t.ws')::uuid; o jsonb; begin
  o := public.access_overview(ws);
  assert o #>> '{roles,shop_manager,transfers}' = 'true', 'shop managers send and receive transfers';
  assert o #>> '{roles,area_manager,costs}' = 'true', 'area managers see costs and margins';
  assert o #>> '{roles,shop_manager,costs}' = 'false' and o #>> '{roles,cashier,costs}' = 'false', 'shop managers and cashiers don''t see costs';
  assert (select count(*) from jsonb_array_elements(o -> 'people')) = 5, 'the owner sees everyone';
  assert (select x ->> 'role' from jsonb_array_elements(o -> 'people') x where x ->> 'name' = 'Sam') = 'owner';
  assert (select x ->> 'role' from jsonb_array_elements(o -> 'people') x where x ->> 'name' = 'Alex') = 'area_manager', 'an admin starts as area manager';
  assert (select x ->> 'role' from jsonb_array_elements(o -> 'people') x where x ->> 'name' = 'Mele') = 'cashier', 'everyone else starts as cashier';
end $$;
-- Sam sets everyone up: Alex area manager at Suva and the kiosk; Tevita shop manager at Nadi; Priya accounts, every shop;
-- Mele cashier at Nadi, POS only
select public.access_person_save(:'ws', '22222222-2222-2222-2222-222222222222', 'area_manager', '{}', false, array[:'suva', :'kiosk']::uuid[], null, 'Looks after Suva and the kiosk');
select public.access_person_save(:'ws', '44444444-4444-4444-4444-444444444444', 'shop_manager', '{}', false, array[:'nadi']::uuid[], null, 'Runs Nadi Airport');
select public.access_person_save(:'ws', '66666666-6666-6666-6666-666666666666', 'accounts', '{}', true, '{}', array['accounting'], 'Keeps the books');
select public.access_person_save(:'ws', '77777777-7777-7777-7777-777777777777', 'cashier', '{}', false, array[:'nadi']::uuid[], array['pos'], 'Sells at Nadi');
select pg_temp.refused(format('select public.access_person_save(%L, %L, %L, %L, false, %L, null, %L)', :'ws', '77777777-7777-7777-7777-777777777777', 'cashier', '{"fly": true}', '{}', 'x y z'), 'an unknown switch');
select pg_temp.refused(format('select public.access_person_save(%L, %L, %L, %L, false, %L, null, %L)', :'ws', '77777777-7777-7777-7777-777777777777', 'cashier', '{}', '{}', ''), 'no reason', 'Say why');
select pg_temp.refused(format('select public.access_person_save(%L, %L, %L, %L, false, %L, null, %L)', :'ws', '11111111-1111-1111-1111-111111111111', 'cashier', '{}', '{}', 'Oops'), 'the business owner losing owner level', 'always has everything');
do $$ begin
  assert (select programs from public.members where user_id = '77777777-7777-7777-7777-777777777777') = array['pos'], 'per-program access';
  assert (select count(*) from public.access_audit where what = 'access.person' and why <> '' and actor is not null and before is not null and after is not null) = 4, 'who, when, why, before and after';
end $$;

-- ===== the safety rules
-- Alex (an admin, area manager, no "manage people"): may manage as an admin, but only an owner gives owner level,
-- nobody raises their own access, and nobody gives what they don't have
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.refused(format('select public.access_person_save(%L, %L, %L, %L, false, %L, null, %L)', :'ws', '44444444-4444-4444-4444-444444444444', 'owner', '{}', '{}', 'Promote'), 'an admin giving owner level', 'Only an owner can give owner level');
select pg_temp.refused(format('select public.access_person_save(%L, %L, %L, %L, true, %L, null, %L)', :'ws', '22222222-2222-2222-2222-222222222222', 'area_manager', '{}', '{}', 'More for me'), 'raising your own shops', 'Nobody can give themselves more');
select pg_temp.refused(format('select public.access_person_save(%L, %L, %L, %L, false, %L, null, %L)', :'ws', '22222222-2222-2222-2222-222222222222', 'area_manager', '{"people": true}', array[:'suva']::text, 'More for me'), 'raising your own switches', 'Nobody can give themselves more');
select pg_temp.refused(format('select public.access_person_save(%L, %L, %L, %L, false, %L, null, %L)', :'ws', '44444444-4444-4444-4444-444444444444', 'shop_manager', '{"people": true}', array[:'nadi']::text, 'Let him'), 'giving a switch you don''t have', 'only give switches you have');
select pg_temp.refused(format('select public.access_person_save(%L, %L, %L, %L, false, %L, null, %L)', :'ws', '77777777-7777-7777-7777-777777777777', 'cashier', '{}', array[:'nadi']::text, 'Move'), 'giving a shop you can''t see', 'only give shops you can see');
select pg_temp.refused(format('select public.access_role_save(%L, %L, %L, %L)', :'ws', 'cashier', '{"reports": true}', 'Let them'), 'an admin changing a role', 'Only an owner');
-- lowering your own access is fine
select public.access_person_save(:'ws', '22222222-2222-2222-2222-222222222222', 'area_manager', '{"write_off": false}', false, array[:'suva']::uuid[], null, 'Only Suva for now');
-- Tevita (shop manager, not an admin) can't change anyone
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.access_person_save(%L, %L, %L, %L, false, %L, null, %L)', :'ws', '77777777-7777-7777-7777-777777777777', 'cashier', '{}', '{}', 'Move'), 'a shop manager managing people', 'Only an owner, an admin');
do $$ begin assert (select count(*) from public.access_audit) = 0, 'and can''t read the history'; end $$;
-- the owner: role switches, a per-person exception, and a second owner who can't take away the last one
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.access_role_save(:'ws', 'cashier', '{"reports": true}', 'Cashiers see their shop''s takings');
select pg_temp.refused(format('select public.access_role_save(%L, %L, %L, %L)', :'ws', 'owner', '{"costs": false}', 'x y z'), 'changing the owner role', 'always do everything');
select public.access_person_save(:'ws', '44444444-4444-4444-4444-444444444444', 'shop_manager', '{"costs": true}', false, array[:'nadi']::uuid[], null, 'Tevita may see margins at Nadi');
select public.access_person_save(:'ws', '22222222-2222-2222-2222-222222222222', 'owner', '{}', true, '{}', null, 'Alex is a co-owner');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.access_person_save(:'ws', '22222222-2222-2222-2222-222222222222', 'area_manager', '{}', false, array[:'suva', :'kiosk']::uuid[], null, 'Back to area manager');
select pg_temp.refused('update public.access_audit set why = ''hidden''', 'editing the history');
reset role;
select pg_temp.refused('update public.access_audit set why = ''hidden''', 'editing the history, even with the database''s powers', 'never changed');
select pg_temp.refused('delete from public.access_audit', 'deleting the history', 'never changed');
set role authenticated;
do $$ declare ws uuid := current_setting('t.ws')::uuid; begin
  perform pg_temp.as_user('77777777-7777-7777-7777-777777777777');
  assert public.ms_perm(ws, 'reports') and not public.ms_perm(ws, 'costs'), 'the cashier role switch took effect';
  perform pg_temp.as_user('44444444-4444-4444-4444-444444444444');
  assert public.ms_perm(ws, 'costs') and public.ms_perm(ws, 'transfers'), 'Tevita''s own exception';
  perform pg_temp.as_user('22222222-2222-2222-2222-222222222222');
  assert not public.ms_can_see_site(ws, current_setting('t.nadi')::uuid) and public.ms_can_see_site(ws, current_setting('t.suva')::uuid), 'Alex: his shops only';
end $$;

-- ===== the PCs' one door: signed out, with the PC's own token
select pg_temp.signed_out();
set role anon;
select set_config('t.nadi_tok', :'nadi_tok', false), set_config('t.suva_tok', :'suva_tok', false);
create temp table if not exists t_ev (n int, e jsonb);
grant all on t_ev to anon, authenticated;
insert into t_ev select n, jsonb_build_object('event_id', format('0193a000-0000-7000-8000-%s', lpad(n::text, 12, '0')), 'seq', n, 'kind', 'sale',
  'site_id', current_setting('t.nadi'), 'occurred_at', '2026-12-03 10:0' || n || ':00', 'business_date', '2026-12-03', 'payload_hash', repeat('a', 64),
  'payload', jsonb_build_object('sale_id', n, 'total', 1000 * n, 'tax', 100 * n, 'hour', 10, 'tenders', jsonb_build_object(case when n = 2 then 'card' else 'cash' end, 1000 * n),
     'cashier', jsonb_build_object('name', 'Mele'), 'lines', jsonb_build_array(jsonb_build_object('item_uid', 'cb', 'name', 'Island Cold Brew', 'qty', n, 'gross', 1000 * n, 'tax', 100 * n, 'cost', 400 * n)))) from generate_series(1, 3) n;
do $$ declare r jsonb; begin
  r := public.sync_push(current_setting('t.nadi_tok'), (select jsonb_agg(e order by n) from t_ev));
  assert jsonb_array_length(r -> 'acked') = 3 and jsonb_array_length(r -> 'refused') = 0, 'three new sales: ' || r::text;
  assert r #>> '{site,name}' = 'Nadi Airport' and r #>> '{site,day_end}' = 'till_close' and r #>> '{site,structure}' = 'separate_companies', 'the shop''s settings come back';
  -- the same again (a lost reply): already had, counted once
  r := public.sync_push(current_setting('t.nadi_tok'), (select jsonb_agg(e order by n) from t_ev));
  assert jsonb_array_length(r -> 'acked') = 0 and jsonb_array_length(r -> 'duplicate') = 3, 'already had: ' || r::text;
  -- an event for another shop, a reused number, a different event with a used id, a bad date
  r := public.sync_push(current_setting('t.nadi_tok'), jsonb_build_array(
    (select e from t_ev where n = 1) || jsonb_build_object('event_id', '0193a000-0000-7000-8000-000000000011', 'site_id', current_setting('t.suva'), 'seq', 11),
    (select e from t_ev where n = 1) || jsonb_build_object('event_id', '0193a000-0000-7000-8000-000000000012', 'seq', 2),
    (select e from t_ev where n = 1) || jsonb_build_object('payload_hash', repeat('b', 64)),
    (select e from t_ev where n = 1) || jsonb_build_object('event_id', '0193a000-0000-7000-8000-000000000013', 'seq', 13, 'business_date', '2020-01-01')));
  assert jsonb_array_length(r -> 'refused') = 4 and jsonb_array_length(r -> 'acked') = 0, 'each refused with its reason: ' || r::text;
  assert (r -> 'refused' -> 0 ->> 'why') = 'This PC is joined to another shop.';
  -- a void of sale 3, and Suva's till sends a refund-free day
  r := public.sync_push(current_setting('t.nadi_tok'), jsonb_build_array(jsonb_build_object('event_id', '0193a000-0000-7000-8000-000000000004', 'seq', 4, 'kind', 'void',
    'site_id', current_setting('t.nadi'), 'occurred_at', '2026-12-03 11:00:00', 'business_date', '2026-12-03', 'payload_hash', repeat('c', 64),
    'payload', jsonb_build_object('sale_id', 3, 'total', 3000, 'tax', 300)),
    jsonb_build_object('event_id', '0193a000-0000-7000-8000-000000000005', 'seq', 5, 'kind', 'till_close', 'site_id', current_setting('t.nadi'), 'occurred_at', '2026-12-03 22:00:00',
    'business_date', '2026-12-03', 'payload_hash', repeat('d', 64), 'payload', jsonb_build_object('till', jsonb_build_object('name', 'Till 1'), 'variance', 0, 'closed_at', '2026-12-03 22:00:00')),
    jsonb_build_object('event_id', '0193a000-0000-7000-8000-000000000006', 'seq', 6, 'kind', 'stock_snapshot', 'site_id', current_setting('t.nadi'), 'occurred_at', '2026-12-03 22:00:00',
    'business_date', '2026-12-03', 'payload_hash', repeat('e', 64), 'payload', jsonb_build_object('items', jsonb_build_array(jsonb_build_object('item_uid', 'cb', 'sku', 'CB330', 'name', 'Island Cold Brew', 'qty', 18, 'reorder', 24, 'cost', 210))))));
  assert jsonb_array_length(r -> 'acked') = 3, 'void, close, stock: ' || r::text;
  r := public.sync_push(current_setting('t.suva_tok'), jsonb_build_array((select e from t_ev where n = 1) || jsonb_build_object('event_id', '0193a000-0000-7000-8000-000000000101', 'site_id', current_setting('t.suva'))));
  assert jsonb_array_length(r -> 'acked') = 1, 'Suva''s own sale (its own numbers: seq 1 again is fine on another PC)';
end $$;
select pg_temp.refused('select public.sync_push(''' || repeat('0', 64) || ''', ''[]'')', 'a made-up token', 'isn''t joined to a shop');
select pg_temp.refused('select public.sync_push(''nope'', ''[]'')', 'not a token');
do $$ begin assert public.sync_push(current_setting('t.kiosk_tok'), '[]') #>> '{site,name}' = 'Nadi Airport', 'the collected key works'; end $$;
select pg_temp.refused('select public.shops_overview(''' || current_setting('t.ws') || ''', current_date, current_date)', 'signed out reading the shops');
select pg_temp.refused('select * from public.sync_events', 'signed out reading events', 'permission denied');
reset role;
select pg_temp.refused('update public.sync_events set payload = ''{}''', 'changing an event, even with the database''s powers', 'never changed');
select pg_temp.refused('delete from public.sync_events', 'deleting an event', 'never changed');
do $$ declare d record; begin
  select * into d from public.shop_daily where site_id = current_setting('t.nadi')::uuid and business_date = '2026-12-03';
  assert d.sales = 3 and d.gross = 6000 and d.tax = 600, 'Nadi''s day: ' || row_to_json(d)::text;
  assert d.voids = 1 and d.void_amount = 3000 and d.tenders = '{"cash": 1000, "card": 2000}'::jsonb, 'the void comes off the takings and its payment: ' || d.tenders::text;
  assert d.hours ->> '10' = '3000' and d.tills -> 'Till 1' ->> 'variance' = '0', 'hours and tills';
  assert (select qty from public.stock_now where site_id = current_setting('t.nadi')::uuid and item_key = 'cb') = 18, 'stock from the snapshot';
end $$;
-- a removed PC is refused at once
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.site_device_remove(:'ws', 'd0000000-0000-4000-8000-000000000002', 'Till replaced');
select pg_temp.signed_out();
set role anon;
select pg_temp.refused('select public.sync_push(''' || current_setting('t.suva_tok') || ''', ''[]'')', 'a removed PC', 'isn''t joined to a shop any more');

-- ===== what each person may read (the server, not the screen)
set role authenticated;
do $$ declare ws uuid := current_setting('t.ws')::uuid; o jsonb; ev jsonb; st jsonb; begin
  -- Sam: everything, with costs
  perform pg_temp.as_user('11111111-1111-1111-1111-111111111111');
  o := public.shops_overview(ws, '2026-12-01', '2026-12-04'); ev := public.shops_events(ws, '2026-12-01', '2026-12-04'); st := public.shops_stock(ws);
  assert jsonb_array_length(o -> 'sites') = 4 and jsonb_array_length(o -> 'days') = 2 and (o ->> 'costs')::boolean, 'the owner sees every shop';
  assert jsonb_array_length(ev) = 5 and ev -> 0 -> 'payload' -> 'lines' -> 0 ? 'cost', 'and costs';
  assert st -> 0 ->> 'cost' = '210';
  -- Alex: Suva and the kiosk only (not Nadi), with costs (area manager)
  perform pg_temp.as_user('22222222-2222-2222-2222-222222222222');
  o := public.shops_overview(ws, '2026-12-01', '2026-12-04'); ev := public.shops_events(ws, '2026-12-01', '2026-12-04');
  assert jsonb_array_length(o -> 'days') = 1 and o -> 'days' -> 0 ->> 'site_id' = current_setting('t.suva'), 'Alex sees Suva''s day only';
  assert jsonb_array_length(ev) = 1 and jsonb_array_length(public.shops_stock(ws)) = 0, 'no Nadi events or stock for Alex';
  assert (select count(*) from public.shop_daily) = 1 and (select count(*) from public.sync_events) = 1, 'the row rules say the same';
  -- Mele (cashier, reports switched on for cashiers): Nadi only and NO costs, anywhere
  perform pg_temp.as_user('77777777-7777-7777-7777-777777777777');
  ev := public.shops_events(ws, '2026-12-01', '2026-12-04'); st := public.shops_stock(ws);
  assert jsonb_array_length(ev) = 4 and not (ev -> 0 -> 'payload' -> 'lines' -> 0 ? 'cost'), 'Nadi''s events without costs';
  assert st -> 0 ->> 'cost' is null and st -> 0 ->> 'qty' = '18', 'stock without costs';
  assert not (public.shops_overview(ws, '2026-12-01', '2026-12-04') ->> 'costs')::boolean;
  -- Priya: every shop (accounts), with costs
  perform pg_temp.as_user('66666666-6666-6666-6666-666666666666');
  assert jsonb_array_length(public.shops_events(ws, '2026-12-01', '2026-12-04')) = 5 and public.shops_events(ws, '2026-12-01', '2026-12-04') -> 0 -> 'payload' -> 'lines' -> 0 ? 'cost';
  -- acknowledging a Needs you line
  perform public.shops_ack(ws, 'pc-quiet:d1');
  assert (select count(*) from public.shop_acks) = 1;
end $$;
select pg_temp.as_user('77777777-7777-7777-7777-777777777777');
select pg_temp.refused('select payload from public.sync_events', 'reading payloads (costs) directly', 'permission denied');
select pg_temp.refused('select cost from public.stock_now', 'reading stock costs directly', 'permission denied');
select pg_temp.refused('insert into public.member_access (workspace_id, user_id, role) values (''' || current_setting('t.ws') || ''', ''77777777-7777-7777-7777-777777777777'', ''owner'')', 'writing access directly', 'permission denied');
select pg_temp.refused('insert into public.sync_events (event_id) values (gen_random_uuid())', 'writing events directly', 'permission denied');

-- ===== another business sees and changes nothing
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.create_team('Corner Cafe', 'Kim') as ws_b \gset
do $$ declare ws uuid := current_setting('t.ws')::uuid; begin
  assert public.shops_overview(ws, '2026-12-01', '2026-12-04') is null and public.access_overview(ws) is null;
  assert jsonb_array_length(public.shops_events(ws, '2026-12-01', '2026-12-04')) = 0 and jsonb_array_length(public.shops_stock(ws)) = 0;
  assert (select count(*) from public.sites) = 0 and (select count(*) from public.shop_daily) = 0 and (select count(*) from public.access_audit) = 0;
end $$;
select pg_temp.refused(format('select public.access_person_save(%L, %L, %L, %L, true, %L, null, %L)', :'ws', '33333333-3333-3333-3333-333333333333', 'owner', '{}', '{}', 'Take over'), 'another business');
select pg_temp.refused(format('select public.site_device_join(%L, %L, %L, %L, true)', :'ws', 'd0000000-0000-4000-8000-000000000001', :'nadi', 'till'), 'another business joining a PC');
select pg_temp.refused(format('select public.shops_ack(%L, %L)', :'ws', 'x'), 'another business acknowledging');
reset role;
select 'ALL MULTI-SHOP TESTS PASSED';
