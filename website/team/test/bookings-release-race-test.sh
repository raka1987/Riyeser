#!/bin/sh
# Riyeser Bookings release: things pressed at the same moment (handover BK-02 and BK-07). Run after
# bookings-release-test.sql on the same database:  PSQL="psql -d t_rel" sh website/team/test/bookings-release-race-test.sh
#  1. Two customers on the public page take the same last time at once: one gets it, the other "that time has just gone".
#  2. Convert to Sale pressed on two screens at once (POS and Invoices): one conversion; the other is told it's already sent.
set -e
PSQL=${PSQL:-psql}
D=$($PSQL -At -c "select ((now() at time zone 'Pacific/Fiji')::date + 4)::text")
SVC=$($PSQL -At -c "select id from public.bk_services where name = 'Plumbing call-out'")
cat > /tmp/bkr-pub.sql <<SQL
set role anon;
begin;
select 'PUB ' || coalesce(r -> 'result' ->> 'reference', r -> 'error' ->> 'code') from (select public.bk_public_book('test-plumbing-suva',
  format('{"service": "%s", "start": "%s", "customer": {"name": "Race %s", "phone": "+679 555 000%s"}, "address": "1 Rd"}', '$SVC', ('$D 09:00')::timestamp at time zone 'Pacific/Fiji', :n, :n)::jsonb,
  'race-key-000' || :n) as r) x;
select pg_sleep(:wait);
commit;
SQL
$PSQL -q -v wait=3 -v n=1 -f /tmp/bkr-pub.sql > /tmp/bkr1.out 2>&1 &
sleep 1
$PSQL -q -v wait=0 -v n=2 -f /tmp/bkr-pub.sql > /tmp/bkr2.out 2>&1 || true
wait
got=$(cat /tmp/bkr1.out /tmp/bkr2.out | grep -c 'PUB BK-' || true); lost=$(cat /tmp/bkr1.out /tmp/bkr2.out | grep -c 'PUB slot_not_available' || true)
[ "$got" = 1 ] && [ "$lost" = 1 ] || { echo "PUBLIC RACE FAILED: $got got the time, $lost told it had gone"; cat /tmp/bkr1.out /tmp/bkr2.out; exit 1; }
gone=$($PSQL -qAt -c "set role anon; select public.bk_public_book('test-plumbing-suva', format('{\"service\": \"%s\", \"start\": \"%s\", \"customer\": {\"name\": \"Late\", \"phone\": \"+679 555 0009\"}, \"address\": \"1 Rd\"}', '$SVC', ('$D 09:00')::timestamp at time zone 'Pacific/Fiji')::jsonb, 'race-key-0009') -> 'error' ->> 'code'")
[ "$gone" = "slot_not_available" ] || { echo "PUBLIC RACE FAILED: the loser wasn't told the time had gone ($gone)"; exit 1; }
echo "ok   public page: two customers, one time: one booked, the other told it has gone"

JOB=$($PSQL -At -c "select id from public.bk_bookings where status <> 'cancelled' and bill_state <> 'billed' and source = 'web' order by created_at desc limit 1")
cat > /tmp/bkr-conv.sql <<SQL
set role authenticated;
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false);
select set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","aal":"aal2"}', false);
begin;
select 'CONV ' || (public.bk_convert('$JOB', :'dest', 'Race', 1000, 'race-conv-' || :'dest') ->> 'id');
select pg_sleep(:wait);
commit;
SQL
$PSQL -q -v wait=3 -v dest=pos -f /tmp/bkr-conv.sql > /tmp/bkc1.out 2>&1 &
sleep 1
$PSQL -q -v wait=0 -v dest=invoices -f /tmp/bkr-conv.sql > /tmp/bkc2.out 2>&1 || true
wait
made=$(cat /tmp/bkc1.out /tmp/bkc2.out | grep -c 'CONV ' || true)
told=$(grep -c "already sent to POS" /tmp/bkc2.out || true)
n=$($PSQL -At -c "select count(*) from public.bk_conversions where booking_id = '$JOB' and state in ('requested', 'draft', 'billed')")
[ "$made" = 1 ] && [ "$told" = 1 ] && [ "$n" = 1 ] || { echo "CONVERT RACE FAILED: made $made, told $told, active $n"; cat /tmp/bkc1.out /tmp/bkc2.out; exit 1; }
echo "ok   Convert to Sale on two screens at once: one conversion, the other told it's already sent"
echo "BOOKINGS RELEASE RACE TESTS PASSED"
