-- POS branches, step 1 (head office's products go out to the branches): what the database must prove.
-- Owner/admin publishes from a linked PC; the first such PC becomes head office and another PC is refused until head
-- office is moved; members' linked PCs read what changed since they last looked (paged); products head office stops
-- selling come through as inactive; unchanged products aren't sent again; another business sees nothing; the tables
-- can't be read directly.
-- Run on an empty PostgreSQL 16 database after test/supabase-stub.sql and ../team-chat.sql. Ends with ALL POS BRANCH TESTS PASSED.
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', coalesce(u, ''), false);
  perform set_config('request.jwt.claims', case when u is null then '{}' else json_build_object('sub', u, 'aal', 'aal1')::text end, false); end $$;
create function pg_temp.refused(sql text, why text, code text default null) returns void language plpgsql as $$
declare h text; begin
  begin execute sql; exception when others then get stacked diagnostics h = pg_exception_hint;
    if code is not null and h is distinct from code then raise exception 'refused with % (wanted %): % [%]', h, code, why, sqlerrm; end if; return; end;
  raise exception 'should have been refused: %', why; end $$;
create function pg_temp.ok(c boolean, why text) returns void language plpgsql as $$ begin if c is not true then raise exception 'FAILED: %', why; end if; end $$;
grant execute on function pg_temp.as_user(text), pg_temp.refused(text, text, text), pg_temp.ok(boolean, text) to anon, authenticated;

-- Alex owns Harbour Cafe; Sam (a member) runs the branch PC; Lee owns Other Cafe
set role authenticated;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_team('Harbour Cafe', 'Alex Owner') as ws \gset
select invite_code as code from public.workspaces where id = :'ws' \gset
select pg_temp.as_user('22222222-2222-2222-2222-222222222222'); select public.test_join(:'code', 'Sam Branch');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444'); select public.create_team('Other Cafe', 'Lee') as other \gset
reset role;
update public.workspaces set status = 'active' where id in (:'ws', :'other');
set role authenticated;
\set headpc   'aaaaaaaa-0000-0000-0000-000000000001'
\set officepc 'aaaaaaaa-0000-0000-0000-000000000002'
\set branchpc 'aaaaaaaa-0000-0000-0000-000000000003'
\set leepc    'aaaaaaaa-0000-0000-0000-000000000004'
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.link_device(:'ws', :'headpc', 'Head office', 'win32', 'test');
select public.link_device(:'ws', :'officepc', 'Back office', 'win32', 'test');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.link_device(:'ws', :'branchpc', 'Lautoka till', 'win32', 'test');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select public.link_device(:'other', :'leepc', 'Lee PC', 'win32', 'test');

-- ================================================================ who may publish
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');   -- a member
select pg_temp.refused(format('select public.pos_publish_branch_products(%L, %L, %L)', :'ws', :'branchpc', '[]'), 'a member publishing products', 'forbidden');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');   -- another business, with its own PC
select pg_temp.refused(format('select public.pos_publish_branch_products(%L, %L, %L)', :'ws', :'leepc', '[]'), 'another business publishing', 'forbidden');
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.refused(format('select public.pos_publish_branch_products(%L, %L, %L)', :'ws', :'branchpc', '[]'), 'the owner using a PC that isn''t theirs', 'forbidden');

-- ================================================================ publishing (head office: the first PC to publish)
select public.pos_publish_branch_products(:'ws', :'headpc', '[
  {"key": "i1", "sku": "COF-L", "barcodes": "9400001,9400002", "name": "Flat white (large)", "category": "Coffee", "price": 6.5, "tax_code": "GST", "tax_rate": 15, "kind": "stock"},
  {"key": "i2", "sku": "MUF", "name": "Blueberry muffin", "category": "Food", "price": 4.9, "tax_code": "GST", "tax_rate": 15},
  {"key": "i3", "name": "Service fee", "price": 1, "kind": "service"},
  {"key": "bad key!", "name": "Nope", "price": 1},
  {"key": "i4", "name": "", "price": 1},
  {"key": "i5", "name": "Minus", "price": -3}]')::jsonb as r1 \gset
select pg_temp.ok((:'r1'::jsonb ->> 'products')::int = 3 and (:'r1'::jsonb ->> 'changed')::int = 3, 'three products saved: ' || :'r1');
select pg_temp.ok(jsonb_array_length(:'r1'::jsonb -> 'skipped') = 3, 'three skipped with reasons');
select pg_temp.refused(format('select public.pos_publish_branch_products(%L, %L, %L)', :'ws', :'officepc', '[]'), 'a second PC publishing while another is head office', 'not_head');
-- the same list again: nothing changes (branches aren't sent it again)
select (public.pos_publish_branch_products(:'ws', :'headpc', '[
  {"key": "i1", "sku": "COF-L", "barcodes": "9400001,9400002", "name": "Flat white (large)", "category": "Coffee", "price": 6.5, "tax_code": "GST", "tax_rate": 15, "kind": "stock"},
  {"key": "i2", "sku": "MUF", "name": "Blueberry muffin", "category": "Food", "price": 4.9, "tax_code": "GST", "tax_rate": 15},
  {"key": "i3", "name": "Service fee", "price": 1, "kind": "service"}]') ->> 'changed')::int as same \gset
select pg_temp.ok(:'same'::int = 0, 'the same list changes nothing');

-- ================================================================ a branch reads them
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.pos_branch_products_since(:'ws', :'branchpc', null, null, 2)::jsonb as p1 \gset
select pg_temp.ok(jsonb_array_length(:'p1'::jsonb -> 'items') = 2 and (:'p1'::jsonb ->> 'more')::boolean, 'first page of 2, more to come');
select pg_temp.ok(:'p1'::jsonb -> 'head' ->> 'name' = 'Head office', 'the branch sees which PC is head office');
select (:'p1'::jsonb -> 'items' -> 1 ->> 'updated_at') as cur, (:'p1'::jsonb -> 'items' -> 1 ->> 'key') as curkey \gset
select public.pos_branch_products_since(:'ws', :'branchpc', :'cur', :'curkey', 2)::jsonb as p2 \gset
select pg_temp.ok(jsonb_array_length(:'p2'::jsonb -> 'items') = 1 and not (:'p2'::jsonb ->> 'more')::boolean, 'second page: the last one');
select (:'p2'::jsonb -> 'items' -> 0 ->> 'updated_at') as cur2, (:'p2'::jsonb -> 'items' -> 0 ->> 'key') as cur2key \gset
select pg_temp.ok(jsonb_array_length(public.pos_branch_products_since(:'ws', :'branchpc', :'cur2', :'cur2key', 500)::jsonb -> 'items') = 0, 'nothing new');

-- head office changes a price and stops selling the muffin: only those two come through
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.pos_publish_branch_products(:'ws', :'headpc', '[
  {"key": "i1", "sku": "COF-L", "barcodes": "9400001,9400002", "name": "Flat white (large)", "category": "Coffee", "price": 7, "tax_code": "GST", "tax_rate": 15, "kind": "stock"},
  {"key": "i3", "name": "Service fee", "price": 1, "kind": "service"}]')::jsonb as r2 \gset
select pg_temp.ok((:'r2'::jsonb ->> 'changed')::int = 1 and (:'r2'::jsonb ->> 'stopped')::int = 1, 'one price changed, one stopped: ' || :'r2');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.pos_branch_products_since(:'ws', :'branchpc', :'cur2', :'cur2key', 500)::jsonb as p3 \gset
select pg_temp.ok(jsonb_array_length(:'p3'::jsonb -> 'items') = 2, 'two changes come through: ' || (:'p3'::jsonb -> 'items')::text);
select pg_temp.ok(exists (select 1 from jsonb_array_elements(:'p3'::jsonb -> 'items') e where e ->> 'key' = 'i1' and (e ->> 'price')::numeric = 7), 'the new price');
select pg_temp.ok(exists (select 1 from jsonb_array_elements(:'p3'::jsonb -> 'items') e where e ->> 'key' = 'i2' and not (e ->> 'active')::boolean), 'the muffin is inactive');

-- ================================================================ outsiders and direct reads
select pg_temp.refused(format('select public.pos_branch_products_since(%L, %L, null, null, 10)', :'ws', :'headpc'), 'a member using someone else''s PC', 'forbidden');
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
select pg_temp.refused(format('select public.pos_branch_products_since(%L, %L, null, null, 10)', :'ws', :'leepc'), 'another business reading the products', 'forbidden');
select pg_temp.refused('select count(*) from public.pos_branch_products', 'reading the products table directly');
select pg_temp.refused('select count(*) from public.pos_branch_head', 'reading head office directly');
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.refused(format('select public.pos_branch_make_head(%L, %L)', :'ws', :'branchpc'), 'a member moving head office', 'forbidden');

-- ================================================================ moving head office
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.pos_branch_make_head(:'ws', :'officepc');
select pg_temp.ok((public.pos_publish_branch_products(:'ws', :'officepc', '[{"key": "i1", "name": "Flat white (large)", "price": 7}]')::jsonb ->> 'products')::int = 1, 'the new head office publishes');
select pg_temp.refused(format('select public.pos_publish_branch_products(%L, %L, %L)', :'ws', :'headpc', '[]'), 'the old head office is refused now', 'not_head');

reset role;
select 'ALL POS BRANCH TESTS PASSED';
