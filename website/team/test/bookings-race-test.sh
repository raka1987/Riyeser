#!/bin/sh
# Riyeser Bookings 2.0: two people take the same last slot at the same moment; only one gets it (the guide's
# "concurrent last-slot requests"). Run after bookings-engine-test.sql on the same database:
#   PSQL="psql -d t_bk" sh website/team/test/bookings-race-test.sh
set -e
PSQL=${PSQL:-psql}
cat > /tmp/bk-race.sql <<'SQL'
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false);
select set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","aal":"aal2"}', false);
select id as ws from workspaces where name = 'Demo Plumbing' \gset
select id as svc from bk_services where name = 'Call-out' \gset
select id as kim from bk_resources where name = 'Kim' \gset
begin;
select 'GOT ' || (public.bk_book(:'ws', format('{"service_id": "%s", "start_at": "2027-03-05T09:00:00+12:00", "resource_id": "%s", "customer": {"name": "Race"}}', :'svc', :'kim')::jsonb) ->> 'ref');
select pg_sleep(:wait);
commit;
SQL
$PSQL -q -c "update workspaces set status = 'active' where name = 'Demo Plumbing'"
$PSQL -q -v wait=3 -f /tmp/bk-race.sql > /tmp/bk-race1.out 2>&1 &
sleep 1
$PSQL -q -v wait=0 -f /tmp/bk-race.sql > /tmp/bk-race2.out 2>&1 || true
wait
got=$(cat /tmp/bk-race1.out /tmp/bk-race2.out | grep -c 'GOT BK-' || true)
refused=$(grep -c "isn't free then" /tmp/bk-race2.out || true)
[ "$got" = 1 ] && [ "$refused" = 1 ] || { echo "RACE TEST FAILED: $got got it, $refused refused"; cat /tmp/bk-race1.out /tmp/bk-race2.out; exit 1; }
echo "BOOKINGS RACE TEST PASSED: one got the last slot, the other was told it isn't free"
