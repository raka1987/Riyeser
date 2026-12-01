#!/bin/bash
# FIX-04 parallel check. Run on a test database after rules-test.sql: website/team/test/founding-race-test.sh <db>. Expect one founding order.
# Two owners start a checkout for the last founding place at the same moment, in two separate connections.
# Each holds its transaction open for 2 s after billing_start, so without the lock both would read "1 place left".
DB=${1:-rt}; P="psql -h /var/run/postgresql -U postgres -d $DB -v ON_ERROR_STOP=1 -qtA"
$P <<'SQL' >/dev/null
delete from public.members where user_id in ('c0c0c0c0-0000-4000-8000-000000000001','c0c0c0c0-0000-4000-8000-000000000002');
delete from auth.users where id in ('c0c0c0c0-0000-4000-8000-000000000001','c0c0c0c0-0000-4000-8000-000000000002');
do $$ declare w uuid; i int; begin
  for i in 1..2 loop
    insert into public.workspaces (name, company_code) values ('Race Co ' || i, public.make_company_code()) returning id into w;
    insert into auth.users (id, email) values (('c0c0c0c0-0000-4000-8000-00000000000' || i)::uuid, 'race' || i || '@pay.test');
    insert into public.members (workspace_id, user_id, display_name, role) values (w, ('c0c0c0c0-0000-4000-8000-00000000000' || i)::uuid, 'R' || i, 'owner');
  end loop;
  update public.price_versions set prices = prices || jsonb_build_object('founding_places', public.founding_taken() + 1) where id = public.price_version_now();
end $$;
SQL
echo "places left before: $($P -c "select (prices->>'founding_places')::int - public.founding_taken() from public.price_versions where id = public.price_version_now()")"
for i in 1 2; do
  ( $P <<SQL
begin;
select set_config('request.jwt.claim.sub', 'c0c0c0c0-0000-4000-8000-00000000000$i', true);
select set_config('request.jwt.claims', '{"sub":"c0c0c0c0-0000-4000-8000-00000000000$i","aal":"aal1"}', true);
set local role authenticated;
select 'Race Co $i: founding=' || (o ->> 'early_bird') || ' total=' || (o ->> 'total') || ' list=' || (o ->> 'amount')
  from (select public.billing_start((select workspace_id from public.members where user_id = 'c0c0c0c0-0000-4000-8000-00000000000$i'), array['basic'], 5, 'monthly', 'bank') o) x;
select pg_sleep(2);
commit;
SQL
  ) | grep "Race Co" &
done
wait
echo "founding orders for Race Co: $($P -c "select count(*) from public.billing_orders o join public.workspaces w on w.id = o.workspace_id where w.name like 'Race Co%' and o.early_bird")"
$P -c "update public.price_versions set prices = prices || '{\"founding_places\": 500}'::jsonb where status = 'published'" >/dev/null
