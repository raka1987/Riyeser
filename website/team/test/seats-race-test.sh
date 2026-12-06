#!/bin/bash
# Phase 5 parallel check: two people take the last user at the same moment, in two separate connections.
# Run on a test database after seats-invites-test.sql: website/team/test/seats-race-test.sh <db>. Ends with SEATS RACE TEST PASSED.
DB=${1:-t5}; P="psql -h /var/run/postgresql -U postgres -d $DB -v ON_ERROR_STOP=1 -qtA"
$P <<'SQL' >/dev/null
do $$ declare w uuid; i int; begin
  insert into public.workspaces (name, company_code) values ('Race Seats', public.make_company_code()) returning id into w;
  for i in 1..6 loop
    insert into auth.users (id, email) values (('d0d0d0d0-0000-4000-8000-00000000000' || i)::uuid, 'seat' || i || '@race.test');
  end loop;
  insert into public.members (workspace_id, user_id, display_name, role) values (w, 'd0d0d0d0-0000-4000-8000-000000000001', 'Owner', 'owner');
  for i in 2..4 loop
    insert into public.members (workspace_id, user_id, display_name) values (w, ('d0d0d0d0-0000-4000-8000-00000000000' || i)::uuid, 'P' || i);
  end loop;
end $$;
SQL
code=$($P -c "select invite_code from public.workspaces where name = 'Race Seats'")
for i in 5 6; do
  ( $P 2>&1 <<SQL
begin;
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-4000-8000-00000000000$i', true);
set local role authenticated;
select 'joined $i ' || public.test_join('$code', 'Racer $i');
select pg_sleep(2);
commit;
SQL
  ) | grep -E "joined|All 5" | sed "s/^/  person $i: /" &
done
wait
n=$($P -c "select count(*) from public.members m join public.workspaces w on w.id = m.workspace_id where w.name = 'Race Seats'")
echo "people in Race Seats: $n (5 users: expect 5)"
# Two invitations for the last user at once (owner in two windows)
$P -c "delete from public.members where user_id = 'd0d0d0d0-0000-4000-8000-000000000005' or user_id = 'd0d0d0d0-0000-4000-8000-000000000006'" >/dev/null
for e in a b; do
  ( $P 2>&1 <<SQL
begin;
select set_config('request.jwt.claim.sub', 'd0d0d0d0-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"d0d0d0d0-0000-4000-8000-000000000001","aal":"aal2"}', true);
set local role authenticated;
select 'invited $e ' || (public.person_invite_email((select id from public.workspaces where name = 'Race Seats'), '$e@race.test', 'Racer $e', 'staff', false, null, null, null, null, false) ->> 'email');
select pg_sleep(2);
commit;
SQL
  ) | grep -E "invited|All 5" | sed "s/^/  invite $e: /" &
done
wait
k=$($P -c "select count(*) from public.person_invites i join public.workspaces w on w.id = i.workspace_id where w.name = 'Race Seats' and i.email is not null")
echo "invitations waiting: $k (expect 1)"
[ "$n" = 5 ] && [ "$k" = 1 ] && echo "SEATS RACE TEST PASSED" || { echo "SEATS RACE TEST FAILED"; exit 1; }
