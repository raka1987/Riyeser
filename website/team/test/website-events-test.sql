-- Phase 4: website events (button presses on riyeser.com), the HQ website funnel, and HQ's product listings for the
-- website. On a fresh test database: supabase-stub.sql, team-chat.sql, then this. Ends with ALL WEBSITE EVENTS TESTS PASSED.
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.refused(sql text, what text) returns void language plpgsql as $$ begin
  begin execute sql; raise exception 'NOT REFUSED: %', what; exception when others then if sqlerrm like 'NOT REFUSED%' then raise; end if; end; end $$;
insert into auth.users (id, email) values ('d0000000-0000-4000-8000-000000000001', 'own@riyeser.test'), ('d0000000-0000-4000-8000-000000000002', 'sup@riyeser.test'),
  ('d0000000-0000-4000-8000-000000000009', 'cust@shop.test') on conflict do nothing;
insert into public.hq_staff (user_id, display_name, role) values ('d0000000-0000-4000-8000-000000000001', 'Ola Owner', 'owner'), ('d0000000-0000-4000-8000-000000000002', 'Sue Support', 'support');

-- 1. a visitor (signed out) presses buttons; odd values are dropped; repeats count once; nothing can be read back
set role anon;
select public.track_event('abcdef1234', 'download_click', 'pos', '/programs/pos.html');
select public.track_event('abcdef1234', 'download_click', 'pos', '/programs/pos.html');     -- same tab, same hour: once
select public.track_event('abcdef1234', 'download_click', 'payroll', '/programs/payroll.html');
select public.track_event('abcdef1234', 'trial_click', null, '/');
select public.track_event('zzzzzzzz99', 'buy_click', 'business', '/pricing.html');
select public.track_event('abcdef1234', 'steal_data', 'pos', '/');                             -- not a kind: dropped
select public.track_event('NOT VALID!', 'trial_click', null, '/');                             -- bad tab id: dropped
select public.track_event('abcdef1234', 'contact_click', '<script>', '/');                      -- bad product: kept without it
select pg_temp.refused('select count(*) from public.site_events', 'a visitor read the events');
select pg_temp.refused('select public.hq_website_funnel(30)', 'a visitor read the funnel');
reset role;
do $$ begin
  assert (select count(*) from public.site_events) = 5, 'five kept: ' || (select count(*) from public.site_events);
  assert (select count(*) from public.site_events where kind = 'download_click' and product = 'pos') = 1, 'a repeat counts once';
  assert not exists (select 1 from public.site_events where product !~ '^[a-z0-9-]+$'), 'odd product ids are dropped';
end $$;
-- the per-tab daily limit: 60
set role anon;
select public.track_event('limittab01', 'download_click', 'p' || g, '/') from generate_series(1, 80) g;
reset role;
do $$ begin assert (select count(*) from public.site_events where session_id = 'limittab01') = 60, 'at most 60 a tab a day'; end $$;

-- 2. the funnel: HQ only, each step from its own source, test accounts left out
insert into public.download_events (program, visitor, bot, test) values ('pos', 'aaaaaaaaaaaaaaaa', false, false), ('pos', 'bbbbbbbbbbbbbbbb', true, false), ('pos', 'cccccccccccccccc', false, true);
set role authenticated;
select pg_temp.as_user('d0000000-0000-4000-8000-000000000009');
select public.create_team('Real Shop', 'Cara') as ws \gset
select pg_temp.refused('select public.hq_website_funnel(30)', 'a customer read the funnel');
select pg_temp.as_user('d0000000-0000-4000-8000-000000000001');
do $$ declare f json := public.hq_website_funnel(30); begin
  assert (f ->> 'download_clicks')::int = 62, 'download clicks: ' || (f ->> 'download_clicks');
  assert (f ->> 'download_requests')::int = 1, 'robots and tests left out of download requests';
  assert (f ->> 'registrations')::int = 1 and (f ->> 'trial_clicks')::int = 1 and (f ->> 'buy_clicks')::int = 1, 'registrations and clicks';
  assert exists (select 1 from json_array_elements(f -> 'by_product') x where x ->> 'product' = 'pos' and (x ->> 'download_clicks')::int = 1 and (x ->> 'download_requests')::int = 1), 'by product';
end $$;
reset role;
update public.workspaces set account_kind = 'test' where id = :'ws';
set role authenticated; select pg_temp.as_user('d0000000-0000-4000-8000-000000000001');
do $$ begin assert (public.hq_website_funnel(30) ->> 'registrations')::int = 0, 'a test account isn''t a registration'; end $$;

-- 3. product listings: HQ decides whether a product is listed on the website; only prices.manage (the Owner) changes it
do $$ declare l json := public.hq_product_listings(); begin assert json_typeof(l -> 'items') = 'array', 'the list'; end $$;
select public.hq_set_product_listing('fleet', 'hidden', 'Not ready for Fiji yet') ->> 'ok' as ok1 \gset
select pg_temp.refused('select public.hq_set_product_listing(''fleet'', ''hidden'', '''')', 'no reason given');
select pg_temp.refused('select public.hq_set_product_listing(''../etc'', ''hidden'', ''x'')', 'an odd product id');
select pg_temp.refused('select public.hq_set_product_listing(''fleet'', ''for_sale_cheap'', ''x'')', 'an odd listing');
select pg_temp.as_user('d0000000-0000-4000-8000-000000000002');   -- Support: can see, can't change
do $$ begin assert (public.hq_product_listings() ->> 'can_manage')::boolean is false, 'support can''t change listings'; end $$;
select pg_temp.refused('select public.hq_set_product_listing(''fleet'', ''listed'', ''x'')', 'support changed a listing');
reset role; set role anon;
do $$ declare c json := public.published_catalogue(); begin
  assert exists (select 1 from json_array_elements(c -> 'products') x where x ->> 'id' = 'fleet' and x ->> 'listing' = 'hidden'), 'the website sees fleet hidden';
  assert c::text not like '%Fiji%', 'the reason stays inside HQ';
end $$;
reset role;
do $$ begin assert exists (select 1 from public.hq_audit where action = 'product.listing' and details ->> 'product' = 'fleet'), 'the change is in the HQ history'; end $$;
select 'ALL WEBSITE EVENTS TESTS PASSED';
