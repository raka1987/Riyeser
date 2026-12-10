-- Stock and products from online (owner, 11 Dec 2026): only the owner or an admin makes a change, always with a reason;
-- every change is kept as a record that is never edited or deleted; each shop's PC collects only its own shop's
-- changes with its own key (sync_pull) and says how each went (sync_pull_ack); a shop's change is done once; a move
-- "in" waits for its "out" and fails with it; product changes go to every PC joined when they were made; a change no
-- PC has started can be cancelled; nobody outside the business sees or makes any.
-- Run on an empty PostgreSQL 16 database after test/supabase-stub.sql and ../team-chat.sql.
-- Ends with ALL STOCK ONLINE TESTS PASSED. Made-up people and shops only (Sample Trading Co).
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
grant execute on function pg_temp.as_user(text), pg_temp.signed_out(), pg_temp.refused(text, text, text) to anon, authenticated;

-- Sam (owner) makes Sample Trading Co; Alex (admin) and Tevita (staff) join; Bo (owner@b.test) has another business
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_team('Sample Trading Co', 'Sam') as ws \gset
select invite_code as code from public.workspaces where id = :'ws' \gset
select pg_temp.as_user('22222222-2222-2222-2222-222222222222'); select public.test_join(:'code', 'Alex');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444'); select public.test_join(:'code', 'Tevita');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.create_team('Other Business', 'Bo') as ws2 \gset
reset role;
update public.members set role = 'admin' where workspace_id = :'ws' and user_id = '22222222-2222-2222-2222-222222222222';
insert into public.devices (id, workspace_id, user_id, device_name) values
  ('d0000000-0000-4000-8000-000000000001', :'ws', '22222222-2222-2222-2222-222222222222', 'NADI-TILL-1'),
  ('d0000000-0000-4000-8000-000000000002', :'ws', '22222222-2222-2222-2222-222222222222', 'SUVA-TILL-1'),
  ('d0000000-0000-4000-8000-000000000003', :'ws', '22222222-2222-2222-2222-222222222222', 'SUVA-TILL-2');
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.site_save(:'ws', null, 'SUVA', 'Suva Central', 'shop', 'Pacific/Fiji', 'midnight', null, 'First shop') as suva \gset
select public.site_save(:'ws', null, 'NADI', 'Nadi Airport', 'shop', 'Pacific/Fiji', 'midnight', null, 'Second shop') as nadi \gset
select public.site_save(:'ws', null, 'HQ', 'Head office', 'head_office', 'Pacific/Fiji', 'midnight', null, 'Office') as hq \gset
select (public.site_device_join(:'ws', 'd0000000-0000-4000-8000-000000000001', :'nadi', 'till', true) ->> 'token') as nadi_tok \gset
select (public.site_device_join(:'ws', 'd0000000-0000-4000-8000-000000000002', :'suva', 'till', true) ->> 'token') as suva_tok \gset
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select public.site_save(:'ws2', null, 'BO', 'Bo''s shop', 'shop', null, 'midnight', null, 'Mine') as bo_site \gset

-- ===== only the owner or an admin, always with a reason, only the business's own shops
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'nadi', 'stock_adjust', '{"lines":[{"sku":"CB330","qty":5}]}', 'Count'), 'staff', 'Only the owner or an admin');
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'nadi', 'stock_adjust', '{"lines":[{"sku":"CB330","qty":5}]}', 'Count'), 'another business''s owner', 'Only the owner or an admin');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws2', :'nadi', 'stock_adjust', '{"lines":[{"sku":"CB330","qty":5}]}', 'Count'), 'a shop of another business', 'Choose one of the business');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'nadi', 'stock_adjust', '{"lines":[{"sku":"CB330","qty":5}]}', ' '), 'no reason', 'Say why');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'hq', 'stock_adjust', '{"lines":[{"sku":"CB330","qty":5}]}', 'Count'), 'head office holds no stock', 'Choose one of the business');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'nadi', 'stock_adjust', '{"lines":[]}', 'Count'), 'no lines', 'at least one product');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'nadi', 'stock_adjust', '{"lines":[{"sku":"CB330","qty":-2,"mode":"set"}]}', 'Count'), 'set below 0', 'below 0');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'nadi', 'stock_receive', '{"lines":[{"sku":"CB330","qty":5}]}', 'Delivery'), 'no supplier', 'supplier');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'nadi', 'transfer', format('{"to_site":"%s","lines":[{"sku":"CB330","qty":5}]}', :'nadi'), 'Move'), 'to the same shop', 'different shop');
select pg_temp.refused(format('select public.shop_change_add(%L, null, %L, %L, %L)', :'ws', 'product', '{"sku":"NEW1","new":true,"name":"New thing"}', 'New'), 'a new product with no price', 'name and a price');
select pg_temp.refused(format('select public.shop_change_add(%L, null, %L, %L, %L)', :'ws', 'product', '{"sku":"CB330"}', 'Nothing'), 'nothing changed', 'at least one thing');
select pg_temp.refused(format('select public.shop_change_add(%L, null, %L, %L, %L)', :'ws', 'robots', '{}', 'Robots please'), 'an unknown kind', 'doesn''t know');

-- ===== Alex counts Nadi's cold brew: the record says who, when and why
select (public.shop_change_add(:'ws', :'nadi', 'stock_adjust', '{"lines":[{"key":"uid-cb","sku":"CB330","name":"Island Cold Brew","qty":12,"mode":"set"},{"sku":"WAT600","qty":-3,"mode":"add"}]}', 'Counted the fridge') -> 'ids' ->> 0)::bigint as adj \gset
select set_config('t.adj', :'adj', false) \g /dev/null
reset role;
do $$ declare c public.shop_changes; begin
  select * into c from public.shop_changes where id = current_setting('t.adj')::bigint;
  assert c.made_by_name = 'Alex' and c.why = 'Counted the fridge' and c.kind = 'stock_adjust', 'who and why are kept';
  assert jsonb_array_length(c.payload -> 'lines') = 2 and c.payload #>> '{lines,1,mode}' = 'add', 'the lines, cleaned';
  assert exists (select 1 from public.access_audit a where a.what = 'stock.stock_adjust' and a.why = 'Counted the fridge'), 'in the history too';
end $$;
set role authenticated;

-- ===== the PCs' doors: signed out, each with its own key, only its own shop
select pg_temp.signed_out();
reset role; set role anon;
select pg_temp.refused('select public.sync_pull(''nope'')', 'no key', 'isn''t linked');
select (public.sync_pull(:'suva_tok') -> 'changes') as suva_got \gset
select set_config('t.suva_got', :'suva_got', false) \g /dev/null
select (public.sync_pull(:'nadi_tok') -> 'changes') as nadi_got \gset
select set_config('t.nadi_got', :'nadi_got', false) \g /dev/null
do $$ begin
  assert jsonb_array_length(current_setting('t.suva_got')::jsonb) = 0, 'Suva never gets Nadi''s change';
  assert jsonb_array_length(current_setting('t.nadi_got')::jsonb) = 1 and (current_setting('t.nadi_got')::jsonb #>> '{0,why}') = 'Counted the fridge', 'Nadi gets it, with the reason';
end $$;
-- Suva can't answer for Nadi's change; Nadi can, once
select (public.sync_pull_ack(:'suva_tok', format('[{"id":%s,"ok":true,"result":"Done"}]', :'adj')::jsonb) ->> 'taken')::int as t1 \gset
select set_config('t.t1', :'t1', false) \g /dev/null
select (public.sync_pull_ack(:'nadi_tok', format('[{"id":%s,"ok":true,"result":"Cold brew set to 12; water 3 less"}]', :'adj')::jsonb) ->> 'taken')::int as t2 \gset
select set_config('t.t2', :'t2', false) \g /dev/null
select (public.sync_pull_ack(:'nadi_tok', format('[{"id":%s,"ok":false,"result":"again"}]', :'adj')::jsonb) ->> 'taken')::int as t3 \gset
select set_config('t.t3', :'t3', false) \g /dev/null
select jsonb_array_length(public.sync_pull(:'nadi_tok') -> 'changes') as left_nadi \gset
select set_config('t.left_nadi', :'left_nadi', false) \g /dev/null
do $$ begin
  assert current_setting('t.t1')::int = 0 and current_setting('t.t2')::int = 1 and current_setting('t.t3')::int = 0, 'answered once, by the right PC';
  assert current_setting('t.left_nadi')::int = 0, 'done: not given again';
end $$;
reset role;
do $$ begin assert (select ok and result like 'Cold brew%' and done_by = 'd0000000-0000-4000-8000-000000000001' from public.shop_changes where id = current_setting('t.adj')::bigint), 'how it went is kept'; end $$;

-- ===== the record is never edited or deleted (not even by the database's own owner)
select pg_temp.refused(format('update public.shop_changes set why = %L where id = %s', 'Changed my mind', :'adj'), 'editing the reason', 'never edited');
select pg_temp.refused(format('update public.shop_changes set ok = false where id = %s', :'adj'), 'changing how it went', 'already done');
select pg_temp.refused(format('delete from public.shop_changes where id = %s', :'adj'), 'deleting it', 'never deleted');
set role authenticated;
select pg_temp.refused('select * from public.shop_changes', 'reading the table directly', 'permission denied');

-- ===== moving stock: Suva → Nadi. Nadi's "in" waits for Suva's "out"
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select (public.shop_change_add(:'ws', :'suva', 'transfer', format('{"to_site":"%s","lines":[{"sku":"SUN100","name":"Sunscreen","qty":6}]}', :'nadi')::jsonb, 'Nadi is running low')) as mv \gset
select (:'mv'::jsonb -> 'ids' ->> 0)::bigint as mv_out, (:'mv'::jsonb -> 'ids' ->> 1)::bigint as mv_in \gset
select pg_temp.signed_out(); reset role; set role anon;
select jsonb_array_length(public.sync_pull(:'nadi_tok') -> 'changes') as nadi_before \gset
select set_config('t.nadi_before', :'nadi_before', false) \g /dev/null
select (public.sync_pull(:'suva_tok') -> 'changes' -> 0 ->> 'kind') as suva_kind \gset
select set_config('t.suva_kind', :'suva_kind', false) \g /dev/null
do $$ begin
  assert current_setting('t.nadi_before')::int = 0, 'nothing arrives at Nadi before it leaves Suva';
  assert current_setting('t.suva_kind') = 'transfer_out', 'Suva sends it';
end $$;
select public.sync_pull_ack(:'suva_tok', format('[{"id":%s,"ok":true,"result":"6 sent"}]', :'mv_out')::jsonb);
select (public.sync_pull(:'nadi_tok') -> 'changes' -> 0) as nadi_in \gset
select set_config('t.nadi_in', :'nadi_in', false) \g /dev/null
do $$ begin
  assert (current_setting('t.nadi_in')::jsonb ->> 'kind') = 'transfer_in' and (current_setting('t.nadi_in')::jsonb #>> '{payload,other_name}') = 'Suva Central', 'then Nadi takes it in';
end $$;
select public.sync_pull_ack(:'nadi_tok', format('[{"id":%s,"ok":true,"result":"6 in"}]', :'mv_in')::jsonb);
-- a move whose "out" fails never comes in
select pg_temp.as_user('22222222-2222-2222-2222-222222222222'); reset role; set role authenticated;
select (public.shop_change_add(:'ws', :'suva', 'transfer', format('{"to_site":"%s","lines":[{"sku":"KAVA250","qty":500}]}', :'nadi')::jsonb, 'Too many') -> 'ids') as mv2 \gset
select set_config('t.mv2', :'mv2', false) \g /dev/null
select pg_temp.signed_out(); reset role; set role anon;
select public.sync_pull(:'suva_tok');
select public.sync_pull_ack(:'suva_tok', format('[{"id":%s,"ok":false,"result":"Only 12 at Suva Central"}]', :'mv2'::jsonb ->> 0)::jsonb);
select jsonb_array_length(public.sync_pull(:'nadi_tok') -> 'changes') as nadi_after \gset
select set_config('t.nadi_after', :'nadi_after', false) \g /dev/null
reset role;
do $$ begin
  assert current_setting('t.nadi_after')::int = 0, 'the "in" isn''t given';
  assert (select not ok and result like 'Not done%' from public.shop_changes where id = (current_setting('t.mv2')::jsonb ->> 1)::bigint), 'and is marked not done';
end $$;

-- ===== product changes: every PC joined when it was made; each answers for itself
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select (public.shop_change_add(:'ws', null, 'product', '{"sku":"CB330","price":480,"name":"Island Cold Brew 330 ml"}', 'New price list') -> 'ids' ->> 0)::bigint as pr \gset
select set_config('t.pr', :'pr', false) \g /dev/null
reset role; select pg_sleep(0.01); set role authenticated;
select (public.site_device_join(:'ws', 'd0000000-0000-4000-8000-000000000003', :'suva', 'till', true) ->> 'token') as suva2_tok \gset
select pg_temp.signed_out(); reset role; set role anon;
select (public.sync_pull(:'nadi_tok') -> 'changes') as p1 \gset
select set_config('t.p1', :'p1', false) \g /dev/null
select (public.sync_pull(:'suva2_tok') -> 'changes') as p3 \gset
select set_config('t.p3', :'p3', false) \g /dev/null
do $$ begin
  assert (current_setting('t.p1')::jsonb #>> '{0,payload,price}') = '480', 'Nadi gets the new price';
  assert jsonb_array_length(current_setting('t.p3')::jsonb) = 0, 'a PC joined afterwards doesn''t get older product changes';
end $$;
select public.sync_pull_ack(:'nadi_tok', format('[{"id":%s,"ok":true,"result":"Price 4.80"}]', :'pr')::jsonb);
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.shop_changes_list(:'ws') as l1 \gset
select set_config('t.l1', :'l1', false) \g /dev/null
do $$ declare c jsonb; begin
  select x into c from jsonb_array_elements(current_setting('t.l1')::jsonb -> 'changes') x where (x ->> 'id')::bigint = current_setting('t.pr')::bigint;
  assert c ->> 'status' = 'waiting' and (c ->> 'pcs_done')::int = 1 and (c ->> 'pcs')::int = 2, 'one of the two PCs has it';
end $$;
select pg_temp.signed_out(); reset role; set role anon;
select public.sync_pull_ack(:'suva_tok', format('[{"id":%s,"ok":true,"result":"Price 4.80"}]', :'pr')::jsonb);
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.shop_changes_list(:'ws') as l2 \gset
select set_config('t.l2', :'l2', false) \g /dev/null
do $$ declare l jsonb := current_setting('t.l2')::jsonb; c jsonb; begin
  assert (l ->> 'can_change')::boolean, 'the owner may change';
  select x into c from jsonb_array_elements(l -> 'changes') x where (x ->> 'id')::bigint = current_setting('t.pr')::bigint;
  assert c ->> 'status' = 'done', 'both PCs have it';
  select x into c from jsonb_array_elements(l -> 'changes') x where (x ->> 'id')::bigint = current_setting('t.adj')::bigint;
  assert c ->> 'status' = 'done' and c ->> 'made_by' = 'Alex' and c ->> 'why' = 'Counted the fridge', 'the count, done';
  assert (select count(*) from jsonb_array_elements(l -> 'changes') x where x ->> 'status' = 'failed') = 2, 'the failed move: both halves';
end $$;

-- ===== cancelling: only before a PC starts; a cancelled change is never given
select (public.shop_change_add(:'ws', :'nadi', 'stock_receive', '{"supplier":"Pacific Wholesale","reference":"INV-881","lines":[{"sku":"CB330","qty":24,"cost":210}]}', 'Delivery came in') -> 'ids' ->> 0)::bigint as rc \gset
select pg_temp.refused(format('select public.shop_change_cancel(%L, %s, %L)', :'ws', :'rc', ''), 'no reason', 'Say why');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.shop_change_cancel(%L, %s, %L)', :'ws', :'rc', 'Wrong'), 'staff cancelling', 'Only the owner or an admin');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.shop_change_cancel(:'ws', :'rc', 'Typed the wrong shop');
select pg_temp.signed_out(); reset role; set role anon;
select jsonb_array_length(public.sync_pull(:'nadi_tok') -> 'changes') as after_cancel \gset
select set_config('t.after_cancel', :'after_cancel', false) \g /dev/null
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select (public.shop_change_add(:'ws', :'nadi', 'stock_receive', '{"supplier":"Pacific Wholesale","lines":[{"sku":"CB330","qty":24}]}', 'Delivery came in') -> 'ids' ->> 0)::bigint as rc2 \gset
select pg_temp.signed_out(); reset role; set role anon; select public.sync_pull(:'nadi_tok');
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.shop_change_cancel(%L, %s, %L)', :'ws', :'rc2', 'Too late'), 'a PC has started', 'already started');
do $$ begin assert current_setting('t.after_cancel')::int = 0, 'a cancelled change is never given'; end $$;

-- ===== nobody outside the business sees the record; staff see nothing without reports
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select (public.shop_changes_list(:'ws') is null)::text as other \gset
select set_config('t.other', :'other', false) \g /dev/null
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select public.shop_changes_list(:'ws') as staff \gset
select set_config('t.staff', :'staff', false) \g /dev/null
do $$ begin
  assert current_setting('t.other') = 'true', 'another business sees nothing';
  assert jsonb_array_length(current_setting('t.staff')::jsonb -> 'changes') = 0, 'staff without reports see nothing';
end $$;

-- ===== till staff (11 Dec 2026): the till sends its list (never a PIN); the owner or an admin adds or changes a person
reset role; set role anon; select pg_temp.signed_out();
select pg_temp.refused('select public.sync_staff(''nope'', ''[]'')', 'no key', 'isn''t linked');
select public.sync_staff(:'nadi_tok', '[{"key":"mele","name":"Mele Tupou","job":"cashier","active":true,"has_pin":true},{"key":"admin","name":"Sam","admin":true,"has_pin":false}]');
select public.sync_staff(:'suva_tok', '[{"key":"ana","name":"Ana Kioa","job":"supervisor","has_pin":false}]');
select public.sync_staff(:'nadi_tok', '[{"key":"mele","name":"Mele Tupou","job":"cashier","active":true,"has_pin":true},{"key":"admin","name":"Sam","admin":true}]');
set role authenticated; select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.shop_staff(:'ws') as st1 \gset
select set_config('t.st1', :'st1', false) \g /dev/null
do $$ declare l jsonb := current_setting('t.st1')::jsonb; begin
  assert (l ->> 'can_change')::boolean and jsonb_array_length(l -> 'staff') = 3, 'each shop''s list, replaced not added to';
  assert not (l::text ~ 'pin_hash|password'), 'no PIN or password anywhere';
end $$;
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'nadi', 'staff', '{"new":true,"name":"Tevita","job":"cashier","pin":"1234"}', 'New starter'), 'a PIN online', 'set at the till');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'nadi', 'staff', '{"new":true,"name":"Tevita","job":"boss"}', 'New starter'), 'an unknown job', 'Choose a job');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'nadi', 'staff', '{"new":true,"name":"Tevita"}', 'New starter'), 'no job', 'job');
select (public.shop_change_add(:'ws', :'nadi', 'staff', '{"new":true,"name":"Tevita Fifita","job":"cashier"}', 'New starter Monday') -> 'ids' ->> 0)::bigint as stf \gset
select (public.shop_change_add(:'ws', :'nadi', 'staff', '{"key":"mele","active":false}', 'Left the business') -> 'ids' ->> 0)::bigint as stf2 \gset
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.shop_change_add(%L, %L, %L, %L, %L)', :'ws', :'nadi', 'staff', '{"key":"mele","job":"manager"}', 'Promote'), 'staff promoting staff', 'Only the owner or an admin');
select (public.shop_staff(:'ws') is null)::text as staff_sees \gset
select set_config('t.staff_sees', :'staff_sees', false) \g /dev/null
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
select (public.shop_staff(:'ws') is null)::text as other_sees \gset
select set_config('t.other_sees', :'other_sees', false) \g /dev/null
select pg_temp.signed_out(); reset role; set role anon;
select (public.sync_pull(:'nadi_tok') -> 'changes') as nst \gset
select set_config('t.nst', :'nst', false) \g /dev/null
do $$ declare c jsonb := current_setting('t.nst')::jsonb; begin
  assert current_setting('t.staff_sees') = 'true' and current_setting('t.other_sees') = 'true', 'staff and other businesses don''t see the list';
  assert (select count(*) from jsonb_array_elements(c) x where x ->> 'kind' = 'staff') = 2, 'Nadi''s till gets both staff changes';
end $$;

reset role;
select 'ALL STOCK ONLINE TESTS PASSED';
