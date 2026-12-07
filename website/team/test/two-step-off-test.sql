-- Two-step sign-in off for customers (owner, 7 Dec 2026): hq_settings 'two_step.customers' = 'off' (the default).
-- Customers need no two-step code for anything (admin powers, the owner's billing, refund requests, owner level, the
-- sign-in rules); Riyeser HQ still needs a real app code; nothing is deleted; 'on' brings back the old rules.
-- On a fresh test database: supabase-stub.sql, team-chat.sql, then this. Ends with ALL TWO-STEP OFF TESTS PASSED.
-- Made-up people only (Sample Trading Co).
\set ON_ERROR_STOP on
create function pg_temp.as_s(u text, aal text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', aal, 'session_id', md5(u || aal)::uuid,
    'amr', json_build_array(json_build_object('method', 'password', 'timestamp', floor(extract(epoch from now())))))::text, false); end $$;
-- the error a statement gives ('' when it works)
create function pg_temp.err(sql text) returns text language plpgsql as $$ begin
  begin execute sql; exception when others then return sqlerrm; end; return ''; end $$;
grant execute on function pg_temp.as_s(text, text), pg_temp.err(text) to authenticated, anon;

-- the default: the switch is there, and off
do $$ begin
  assert (select value from public.hq_settings where key = 'two_step.customers') = 'off', 'the switch is there, off';
  assert not public.two_step_required(), 'off by default';
end $$;

-- Sam owns Sample Trading Co and has an authenticator app; Ola is Riyeser HQ's Owner and has one too.
insert into auth.users (id, email) values ('c0000000-0000-4000-8000-000000000001', 'ola@riyeser.test') on conflict do nothing;
insert into public.hq_staff (user_id, display_name, role) values ('c0000000-0000-4000-8000-000000000001', 'Ola Owner', 'owner');
set role authenticated;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2');
select public.create_team('Sample Trading Co', 'Sam') as ws \gset
select set_config('test.ws', :'ws', false);
reset role;
delete from auth.mfa_factors;
insert into auth.mfa_factors (user_id) values ('11111111-1111-1111-1111-111111111111'), ('c0000000-0000-4000-8000-000000000001');
-- a trusted device and backup codes, made while two-step was in use: they must stay
insert into public.two_step_backup_codes (user_id, code_hash) values ('11111111-1111-1111-1111-111111111111', 'x');

-- ===== anyone may ask whether a code is needed (the apps ask before showing a code screen); it says nothing else
set role anon;
do $$ begin assert public.two_step_required() = false, 'a signed-out app can ask'; end $$;

-- ===== off: the owner with just a password (aal1) has every customer power
set role authenticated;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1');
do $$ declare ws uuid := current_setting('test.ws')::uuid; e text; begin
  assert public.mfa_strict() and public.mfa_ok() and public.two_step_recovery_ok(), 'off: the customer checks pass';
  assert public.is_admin(ws) and public.is_owner(ws), 'off: admin and owner powers with the password only';
  e := pg_temp.err(format('select public.billing_cancel_start(%L)', ws));
  assert e not like '%two-step%' and e not like '%authenticator%', 'off: billing cancel isn''t blocked by two-step: ' || e;
  e := pg_temp.err(format('select public.two_step_policy_set(%L, false, 8, true, %L)', ws, 'testing the switch'));
  assert e not like '%authenticator%', 'off: the sign-in rules aren''t blocked by two-step: ' || e;
  assert (public.two_step_status() ->> 'strict')::boolean, 'off: the status says this sign-in is good enough';
end $$;

-- ===== off: Riyeser HQ still needs a real app code
select pg_temp.as_s('c0000000-0000-4000-8000-000000000001', 'aal1');
do $$ declare e text; begin
  assert not public.mfa_strict_hq(), 'HQ check: aal1 isn''t enough';
  e := pg_temp.err('select public.hq_team()');
  assert e like '%two-step%', 'HQ refused without the code: ' || e;
  assert (public.hq_me() ->> 'two_step')::boolean is distinct from true, 'hq_me says two-step is still needed';
end $$;
select pg_temp.as_s('c0000000-0000-4000-8000-000000000001', 'aal2');
do $$ begin
  assert pg_temp.err('select public.hq_team()') = '', 'HQ with a real code: in';
  assert (public.hq_me() ->> 'two_step')::boolean, 'hq_me: two-step done';
end $$;

-- ===== nothing was deleted
reset role;
do $$ begin
  assert (select count(*) from auth.mfa_factors) = 2, 'authenticators kept';
  assert (select count(*) from public.two_step_backup_codes) = 1, 'backup codes kept';
end $$;

-- ===== on: the old rules, exactly
update public.hq_settings set value = 'on' where key = 'two_step.customers';
set role authenticated;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1');
do $$ declare ws uuid := current_setting('test.ws')::uuid; e text; begin
  assert public.two_step_required(), 'on';
  assert not public.mfa_strict() and not public.mfa_ok(), 'on: a password alone isn''t two-step';
  assert not public.is_admin(ws) and not public.is_owner(ws), 'on: no admin powers without the code';
  e := pg_temp.err(format('select public.billing_cancel_start(%L)', ws));
  assert e like '%authenticator%' or e like '%two-step%', 'on: billing cancel needs the code again: ' || e;
end $$;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2');
do $$ begin assert public.is_owner(current_setting('test.ws')::uuid), 'on: with the code, the owner again'; end $$;

-- ===== re-running team-chat.sql never turns it back on or off by itself (insert ... on conflict do nothing)
reset role;
insert into public.hq_settings (key, value) values ('two_step.customers', 'off') on conflict (key) do nothing;
do $$ begin assert public.two_step_required(), 'the owner''s choice is kept'; end $$;

select 'ALL TWO-STEP OFF TESTS PASSED';
