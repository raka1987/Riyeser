#!/usr/bin/env bash
# The Bookings browser tests against a fresh local test database each time (replaces the old /tmp/fakesb/reset.sh).
# Made-up people only: Alex Owner (11111111-…, owner of "Test Plumbing") and Sam Tech (22222222-…).
#   bash website/team/test/bookings-e2e.sh              every bookings-*-test.js that uses port 8098
#   bash website/team/test/bookings-e2e.sh reset        just a fresh database and the stand-in server (then run one by hand)
# Needs: a local PostgreSQL (PGHOST/PGUSER, default the local socket as postgres), python3, node with playwright (NODE_PATH).
set -u
cd "$(dirname "$0")/.."                      # website/team
export PGHOST="${PGHOST:-/var/run/postgresql}" PGUSER="${PGUSER:-postgres}"
DB="${DB:-t_live}"; PORT=8098
P="psql -v ON_ERROR_STOP=1 -q"

reset() {
  pkill -f "fake-supabase.py $DB" 2>/dev/null; sleep 0.5
  $P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1 || { echo "can't make $DB"; exit 2; }
  $P -d "$DB" -f test/supabase-stub.sql >/dev/null 2>&1 && $P -d "$DB" -f team-chat.sql >/dev/null 2>&1 || { echo "schema failed"; exit 2; }
  $P -d "$DB" >/dev/null <<'SQL' || { echo "setup failed"; exit 2; }
insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 'alex@test.example'),
  ('22222222-2222-2222-2222-222222222222', 'sam@test.example') on conflict (id) do update set email = excluded.email;
set role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', false),
       set_config('request.jwt.claims', '{"sub":"11111111-1111-1111-1111-111111111111","aal":"aal2"}', false);
select public.create_team('Test Plumbing', 'Alex Owner') as ws \gset
select invite_code from public.workspaces where id = :'ws' \gset
select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', false),
       set_config('request.jwt.claims', '{"sub":"22222222-2222-2222-2222-222222222222","aal":"aal2"}', false);
select public.test_join(:'invite_code', 'Sam Tech');
SQL
  (setsid python3 test/fake-supabase.py "$DB" "$PWD" $PORT >/tmp/fake-supabase-$PORT.log 2>&1 &)
  for _ in $(seq 1 40); do curl -s -o /dev/null "http://127.0.0.1:$PORT/bookings/" && return 0; sleep 0.25; done
  echo "the stand-in server didn't start"; exit 2
}

if [ "${1:-}" = reset ]; then reset; echo "fresh $DB, server on $PORT"; exit 0; fi
fail=0
for t in test/bookings-*-test.js; do
  grep -q "$PORT" "$t" || continue
  reset
  out=$(timeout 300 node "$t" 2>&1); rc=$?
  # the older report-style tests print FAILED / REFUSED lines instead of exiting 1
  if [ $rc -ne 0 ] || grep -qE '^FAIL|FAILED|^errors: \[.+\]' <<<"$out"; then echo "FAIL $t"; tail -8 <<<"$out" | sed 's/^/     /'; fail=$((fail + 1)); else echo "ok   $t"; fi
done
pkill -f "fake-supabase.py $DB" 2>/dev/null
[ $fail -eq 0 ] && echo "ALL BOOKINGS E2E TESTS PASSED" || { echo "$fail BOOKINGS E2E TEST(S) FAILED"; exit 1; }
