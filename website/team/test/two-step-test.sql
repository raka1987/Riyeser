-- Easier two-step sign-in (owner, 5 Dec 2026): trusted devices and the business's code window, backup codes, emailed
-- codes (only after the password; rate-limited; other owners and admins told), the owner's sign-in rules (owners only, a
-- real app code, a reason, the history), "Optional for admins", turning it off, and what still needs a real app code
-- (billing, refunds, the rules themselves, Riyeser HQ). Run on an empty PostgreSQL 16 database after
-- test/supabase-stub.sql and ../team-chat.sql. Ends with ALL TWO-STEP TESTS PASSED. Made-up people only (Sample Trading Co).
\set ON_ERROR_STOP on
-- These tests check the two-step rules as they are when they're on: hq_settings 'two_step.customers' = 'on'
-- (owner, 7 Dec 2026: off for customers by default; two-step-off-test.sql checks 'off').
update public.hq_settings set value = 'on' where key = 'two_step.customers';
-- A sign-in: who, its level (aal1/aal2), its session id, and how it was made (password, totp, otp for a magic link)
create function pg_temp.as_s(u text, aal text, sid text, how text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', aal, 'session_id', sid,
    'amr', (select coalesce(json_agg(json_build_object('method', m, 'timestamp', floor(extract(epoch from now())))), '[]') from unnest(string_to_array(how, ',')) m))::text, false); end $$;
create function pg_temp.refused(sql text, why text, msg text default null) returns void language plpgsql as $$ begin
  begin execute sql; exception when others then
    if msg is not null and position(msg in sqlerrm) = 0 then raise exception 'refused for the wrong reason (%): %', why, sqlerrm; end if;
    return; end;
  raise exception 'should have been refused: %', why; end $$;
alter table auth.users add column if not exists recovery_sent_at timestamptz;   -- Supabase has it; the stub doesn't
insert into auth.users (id, email) values ('66666666-6666-6666-6666-666666666666', 'priya@a.test');
grant execute on function pg_temp.as_s(text, text, text, text), pg_temp.refused(text, text, text) to authenticated, service_role;

-- Sam (owner) makes Sample Trading Co; Alex (admin), Tevita and Priya join. Sam and Alex have an authenticator app.
set role authenticated;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2', 'a0000000-0000-4000-8000-000000000001', 'password,totp');
select public.create_team('Sample Trading Co', 'Sam') as ws \gset
select invite_code as code from public.workspaces where id = :'ws' \gset
select pg_temp.as_s('22222222-2222-2222-2222-222222222222', 'aal2', 'b0000000-0000-4000-8000-000000000001', 'password,totp'); select public.test_join(:'code', 'Alex');
select pg_temp.as_s('44444444-4444-4444-4444-444444444444', 'aal1', 'c0000000-0000-4000-8000-000000000001', 'password'); select public.test_join(:'code', 'Tevita');
select pg_temp.as_s('66666666-6666-6666-6666-666666666666', 'aal1', 'd0000000-0000-4000-8000-000000000001', 'password'); select public.test_join(:'code', 'Priya');
reset role;
update public.members set role = 'admin' where workspace_id = :'ws' and user_id = '22222222-2222-2222-2222-222222222222';
delete from auth.mfa_factors;
insert into auth.mfa_factors (user_id) values ('11111111-1111-1111-1111-111111111111'), ('22222222-2222-2222-2222-222222222222'), ('66666666-6666-6666-6666-666666666666');
set role authenticated;

-- ===== the defaults, and nobody reads the tables directly
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2', 'a0000000-0000-4000-8000-000000000001', 'password,totp');
select set_config('test.ws', :'ws', false);
do $$ declare p json := public.two_step_policy_get(current_setting('test.ws')::uuid); begin
  assert (p ->> 'admins_required')::boolean and (p ->> 'code_window_hours')::int = 8 and (p ->> 'email_codes')::boolean, 'defaults: required, 8 hours, email codes allowed';
  assert not (p ->> 'email_ready')::boolean, 'email sending isn''t set up yet';
  assert (p ->> 'can_change')::boolean and (p ->> 'can_change_now')::boolean, 'the owner with a real code can change them';
  assert (p -> 'without')::text like '%Tevita%' is false, 'only owners and admins are listed as without';
end $$;
select pg_temp.refused('select * from public.two_step_devices', 'reading trusted devices directly', 'permission denied');
select pg_temp.refused('select * from public.two_step_backup_codes', 'reading backup codes directly', 'permission denied');
select pg_temp.refused('select * from public.two_step_email_codes', 'reading email codes directly', 'permission denied');
select pg_temp.refused('select * from public.two_step_grants', 'reading unlocks directly', 'permission denied');
select pg_temp.refused('select * from public.two_step_policy', 'reading the rules directly', 'permission denied');

-- ===== password only: no admin powers; a device that isn't trusted doesn't help
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-000000000002', 'password');
do $$ begin
  assert not public.is_admin(current_setting('test.ws')::uuid) and not public.is_owner(current_setting('test.ws')::uuid), 'password only: no admin powers';
  assert public.two_step_use_device(repeat('ab', 32)) ->> 'why' = 'not_trusted', 'an unknown device';
end $$;
select pg_temp.refused($$select public.two_step_trust_device(repeat('cd', 32), 'Office PC')$$, 'trusting a device without a code', 'Type a code');

-- ===== "Trust this device": with a real code just typed
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2', 'a0000000-0000-4000-8000-000000000001', 'password,totp');
select (public.two_step_trust_device(repeat('a1', 32), 'Office PC · Chrome') ->> 'id') as dev \gset
select pg_temp.refused($$select public.two_step_trust_device('not-a-key', 'x')$$, 'a key that isn''t 64 hex', 'doesn''t look right');
reset role;
do $$ begin
  assert (select token_hash from public.two_step_devices) = encode(sha256(convert_to(repeat('a1', 32), 'UTF8')), 'hex'), 'only the SHA-256 of the device''s key is kept';
  assert (select expires_at::date from public.two_step_devices) = (now() + interval '30 days')::date, 'trusted for 30 days';
end $$;
set role authenticated;
-- a new sign-in on that device, password only: unlocked without a code, for everyday management only
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-000000000003', 'password');
do $$ declare r json := public.two_step_use_device(repeat('a1', 32)); s json; begin
  assert (r ->> 'ok')::boolean, 'a trusted device inside the window: no code ' || r::text;
  assert (r ->> 'until')::timestamptz between now() + interval '7 hours 59 minutes' and now() + interval '8 hours 1 minute', 'until 8 hours after the last code';
  assert public.is_admin(current_setting('test.ws')::uuid) and public.is_owner(current_setting('test.ws')::uuid), 'admin powers work';
  assert not public.mfa_strict(), 'but it isn''t a real code';
  s := public.two_step_status();
  assert s ->> 'via' = 'device' and json_array_length(s -> 'devices') = 1 and s::text like '%Office PC%' and s::text not like '%a1a1a1%', 'my page: the device, never its key';
end $$;
-- what still needs a real code from the app
select pg_temp.refused(format('select public.request_refund(%L, %L, null, null, 1, %L, %L, %L, null)', :'ws', 'x', 'AUD', 'other', 'x'), 'a refund with a trusted device', 'For refunds');
select pg_temp.refused(format('select public.billing_cancel_start(%L)', :'ws'), 'cancelling billing with a trusted device', 'For billing');
select pg_temp.refused(format('select public.two_step_policy_set(%L, true, 8, true, %L)', :'ws', 'test'), 'the sign-in rules with a trusted device', 'type a code from your authenticator app');
select pg_temp.refused('select public.two_step_off()', 'turning it off as a required owner', 'stays on');
select pg_temp.refused('select public.two_step_backup_new()', 'new backup codes with a trusted device', 'Type a code');
-- Riyeser HQ never takes a trusted device
reset role;
insert into public.hq_staff (user_id, display_name, role) values ('11111111-1111-1111-1111-111111111111', 'Sam', 'owner');
set role authenticated;
do $$ begin assert not (public.hq_me() ->> 'two_step')::boolean, 'HQ needs a real code'; end $$;
select pg_temp.refused('select public.hq_emails()', 'HQ with a trusted device', 'two-step sign-in');
-- a magic-link sign-in (no password) on the same device: nothing
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-000000000004', 'otp');
do $$ begin
  assert public.two_step_use_device(repeat('a1', 32)) ->> 'why' = 'password', 'only after the password';
  assert not public.is_admin(current_setting('test.ws')::uuid), 'no powers';
end $$;
-- someone else with Sam's device key: nothing
select pg_temp.as_s('22222222-2222-2222-2222-222222222222', 'aal1', 'b0000000-0000-4000-8000-000000000002', 'password');
do $$ begin assert public.two_step_use_device(repeat('a1', 32)) ->> 'why' = 'not_trusted', 'the key is tied to its person'; end $$;
select pg_temp.refused($$select public.two_step_trust_device(repeat('a1', 32), 'mine now')$$, 'taking over another person''s device', 'Type a code');
select pg_temp.as_s('22222222-2222-2222-2222-222222222222', 'aal2', 'b0000000-0000-4000-8000-000000000001', 'password,totp');
select pg_temp.refused($$select public.two_step_trust_device(repeat('a1', 32), 'mine now')$$, 'taking over another person''s device with a code', 'new key');

-- ===== the window: 9 hours since the last code with the 8-hour default asks again; the owner's choice changes it
reset role; update public.two_step_devices set last_code_at = now() - interval '9 hours'; set role authenticated;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-000000000005', 'password');
do $$ begin assert public.two_step_use_device(repeat('a1', 32)) ->> 'why' = 'window', 'outside the window: a code'; end $$;
-- the owner changes the rules: only an owner, only with a real code, with a reason, in the history
select pg_temp.as_s('22222222-2222-2222-2222-222222222222', 'aal2', 'b0000000-0000-4000-8000-000000000001', 'password,totp');
select pg_temp.refused(format('select public.two_step_policy_set(%L, true, 24, true, %L)', :'ws', 'Fewer prompts'), 'an admin changing the rules', 'Only the business''s owner');
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2', 'a0000000-0000-4000-8000-000000000001', 'password,totp');
select pg_temp.refused(format('select public.two_step_policy_set(%L, true, 24, true, %L)', :'ws', ''), 'no reason', 'Say why');
select pg_temp.refused(format('select public.two_step_policy_set(%L, true, 12, true, %L)', :'ws', 'Twelve'), 'a window that isn''t offered', 'Choose each');
select public.two_step_policy_set(:'ws', true, 24, true, 'Fewer prompts in the office');
reset role;
do $$ declare d jsonb := (select details from public.audit_log where action = 'two_step.policy'); begin
  assert d -> 'code_window_hours' ->> 'was' = '8' and d -> 'code_window_hours' ->> 'now' = '24' and d ->> 'why' = 'Fewer prompts in the office', 'the history has before, after and why';
  assert (select actor from public.audit_log where action = 'two_step.policy') = '11111111-1111-1111-1111-111111111111', 'and who';
end $$;
set role authenticated;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-000000000005', 'password');
do $$ begin assert (public.two_step_use_device(repeat('a1', 32)) ->> 'ok')::boolean, 'a 1-day window: 9 hours is fine'; end $$;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2', 'a0000000-0000-4000-8000-000000000001', 'password,totp');
select public.two_step_policy_set(:'ws', true, 0, true, 'A code every time for now');
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-000000000006', 'password');
do $$ begin assert public.two_step_use_device(repeat('a1', 32)) ->> 'why' = 'every_time', '"Every time": always a code'; end $$;
-- typing a real code on the device starts its window again
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2', 'a0000000-0000-4000-8000-000000000001', 'password,totp');
select public.two_step_policy_set(:'ws', true, 8, true, 'Back to the default');
select public.two_step_trust_device(repeat('a1', 32), 'Office PC · Chrome');
reset role; do $$ begin assert (select count(*) from public.two_step_devices) = 1 and (select last_code_at > now() - interval '1 minute' from public.two_step_devices), 'the same device, fresh'; end $$; set role authenticated;

-- ===== Remove: the device and the sign-ins it unlocked
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-000000000007', 'password');
do $$ begin assert (public.two_step_use_device(repeat('a1', 32)) ->> 'ok')::boolean, 'unlocked by the device'; assert public.is_admin(current_setting('test.ws')::uuid), 'admin by the device'; end $$;
select pg_temp.as_s('22222222-2222-2222-2222-222222222222', 'aal2', 'b0000000-0000-4000-8000-000000000001', 'password,totp');
select set_config('test.dev', :'dev', false);
do $$ begin assert public.two_step_device_remove(current_setting('test.dev')::uuid) = 0, 'Alex can''t remove Sam''s device'; end $$;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-000000000007', 'password');
do $$ begin
  assert public.two_step_device_remove(current_setting('test.dev')::uuid) = 1, 'removed';
  assert not public.is_admin(current_setting('test.ws')::uuid), 'the sign-in it unlocked is locked again';
  assert public.two_step_use_device(repeat('a1', 32)) ->> 'why' = 'not_trusted', 'and it isn''t trusted any more';
  assert json_array_length(public.two_step_status() -> 'devices') = 0, 'gone from my page';
end $$;

-- ===== backup codes: 10, shown once, hashed, each once, "how many left"
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2', 'a0000000-0000-4000-8000-000000000001', 'password,totp');
select public.two_step_backup_new()::text as codes \gset
select set_config('test.codes', :'codes', false);
reset role;
do $$ declare c json := current_setting('test.codes')::json -> 'codes'; begin
  assert json_array_length(c) = 10 and (select count(distinct x) from json_array_elements_text(c) x) = 10, '10 different codes';
  assert (select bool_and(x ~ '^[a-hjkmnp-z2-9]{5}-[a-hjkmnp-z2-9]{5}$') from json_array_elements_text(c) x), 'easy to read: no 0, 1, i, l or o';
  assert (select count(*) from public.two_step_backup_codes) = 10 and not exists (select 1 from public.two_step_backup_codes b, json_array_elements_text(c) x where b.code_hash like '%' || x || '%'),
    'only hashes are kept';
end $$;
set role authenticated;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-000000000008', 'password');
do $$ declare c json := current_setting('test.codes')::json -> 'codes'; r json; begin
  r := public.two_step_use_backup('zzzzz-zzzzz'); assert not (r ->> 'ok')::boolean and r ->> 'error' like '%isn''t right%', 'a wrong code';
  r := public.two_step_use_backup(c ->> 0); assert (r ->> 'ok')::boolean and (r ->> 'left')::int = 9, 'a right code: 9 left';
  assert public.is_admin(current_setting('test.ws')::uuid) and not public.mfa_strict(), 'unlocked, but not a real code';
  assert public.two_step_recovery_ok(), 'good enough to get back in';
  r := public.two_step_use_backup(c ->> 0); assert not (r ->> 'ok')::boolean, 'each code works once';
  r := public.two_step_use_backup(upper(replace(c ->> 1, '-', ' '))); assert (r ->> 'ok')::boolean and (r ->> 'left')::int = 8, 'capitals and spaces are fine';
  assert (public.two_step_status() -> 'backup' ->> 'left')::int = 8, 'my page says 8 left';
end $$;
select pg_temp.refused(format('select public.billing_cancel_start(%L)', :'ws'), 'billing with a backup code', 'For billing');
-- a backup code just used: a new set can be made, and this device trusted
select (public.two_step_trust_device(repeat('b2', 32), 'Laptop · Edge') ->> 'id') is not null as trusted \gset
select json_array_length(public.two_step_backup_new() -> 'codes') = 10 as remade \gset
reset role; do $$ begin assert (select count(*) from public.two_step_backup_codes where used_at is null) = 10, 'the old ones stopped working'; end $$; set role authenticated;
-- after the password only
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-000000000009', 'otp');
select pg_temp.refused($$select public.two_step_use_backup('abcde-fghjk')$$, 'a backup code after a magic link', 'password first');

-- ===== wrong codes: 5 in 15 minutes and Alex waits, even with a right code
select pg_temp.as_s('22222222-2222-2222-2222-222222222222', 'aal2', 'b0000000-0000-4000-8000-000000000001', 'password,totp');
select public.two_step_backup_new() -> 'codes' ->> 0 as alex_code \gset
select pg_temp.as_s('22222222-2222-2222-2222-222222222222', 'aal1', 'b0000000-0000-4000-8000-000000000003', 'password');
select public.two_step_use_backup('wrong-wrong'), public.two_step_use_backup('wrong-wrong'), public.two_step_use_backup('wrong-wrong'), public.two_step_use_backup('wrong-wrong'), public.two_step_use_backup('wrong-wrong');
select set_config('test.alex', :'alex_code', false);
do $$ declare r json := public.two_step_use_backup(current_setting('test.alex')); begin
  assert not (r ->> 'ok')::boolean and r ->> 'error' like 'Too many%', 'too many wrong codes: wait';
end $$;

-- ===== emailed codes
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-00000000000a', 'password');
select pg_temp.refused('select public.two_step_email_request()', 'before email sending is set up', 'aren''t set up yet');
reset role; insert into public.hq_settings (key, value) values ('two_step.email', 'on'); set role authenticated;
do $$ begin assert (public.two_step_status() ->> 'email_available')::boolean, 'shown once it''s set up'; end $$;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-00000000000b', 'otp');
select pg_temp.refused('select public.two_step_email_request()', 'after a magic link', 'password first');
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-00000000000a', 'password');
select (public.two_step_email_request() ->> 'request') as req \gset
do $$ begin
  assert not has_function_privilege('authenticated', 'public.two_step_email_issue(bigint)', 'execute')
     and not has_function_privilege('anon', 'public.two_step_email_issue(bigint)', 'execute'), 'only the Edge Function gets the code';
end $$;
select pg_temp.refused('select public.two_step_email_request()', 'a second code within a minute', 'less than a minute');
-- the Edge Function (service role)
reset role; set role service_role;
select public.two_step_email_issue(:req) as issued \gset
select set_config('test.issued', :'issued', false);
select pg_temp.refused(format('select public.two_step_email_issue(%s)', :req), 'the same code twice', 'expired');
select public.two_step_email_sent(:req, true);
reset role;
do $$ declare i json := current_setting('test.issued')::json; begin
  assert i ->> 'to' = 'owner@a.test' and i ->> 'code' ~ '^[0-9]{6}$', 'to Sam''s email, 6 numbers';
  assert (select code_hash from public.two_step_email_codes) <> i ->> 'code' and (select status from public.two_step_email_codes) = 'sent', 'only a hash kept';
end $$;
set role authenticated;
-- another sign-in can't use it
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-00000000000c', 'password');
do $$ begin assert public.two_step_email_verify(current_setting('test.issued')::json ->> 'code') ->> 'error' like '%expired%', 'tied to the sign-in that asked'; end $$;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-00000000000a', 'password');
do $$ declare r json; begin
  r := public.two_step_email_verify('000000'); assert not (r ->> 'ok')::boolean and r ->> 'error' like '%isn''t right%', 'a wrong code';
  r := public.two_step_email_verify(current_setting('test.issued')::json ->> 'code'); assert (r ->> 'ok')::boolean, 'the right code ' || r::text;
  assert public.is_admin(current_setting('test.ws')::uuid) and not public.mfa_strict() and not public.two_step_recovery_ok(), 'unlocked for management only';
  r := public.two_step_email_verify(current_setting('test.issued')::json ->> 'code'); assert not (r ->> 'ok')::boolean, 'once';
end $$;
select pg_temp.refused('select public.two_step_off()', 'turning off with an emailed code', 'stays on');
select pg_temp.refused('select public.two_step_backup_new()', 'new backup codes with an emailed code', 'Type a code');
reset role;
do $$ begin
  assert exists (select 1 from public.email_outbox where to_address = 'staff@a.test' and template = 'two_step_email_used' and subject like 'Sam signed in with an emailed code'),
    'Alex (admin) is emailed';
  assert not exists (select 1 from public.email_outbox where to_address = 'owner@a.test' and template = 'two_step_email_used'), 'not Sam himself';
  assert not exists (select 1 from public.email_outbox where template = 'two_step_email_used' and body_text ~ '[0-9]{6}'), 'the code is never in it';
  assert exists (select 1 from public.audit_log where action = 'two_step.email_code'), 'in the business''s history';
end $$;
set role authenticated;
-- Needs you: Alex sees it until he marks it seen; Tevita (staff) and another business don't
select pg_temp.as_s('22222222-2222-2222-2222-222222222222', 'aal2', 'b0000000-0000-4000-8000-000000000001', 'password,totp');
select (public.two_step_alerts(:'ws') -> 0 ->> 'id') as alert \gset
do $$ begin assert json_array_length(public.two_step_alerts(current_setting('test.ws')::uuid)) = 1 and public.two_step_alerts(current_setting('test.ws')::uuid)::text like '%Sam%', 'Alex is told'; end $$;
select public.two_step_alert_seen(:'ws', :alert);
do $$ begin assert json_array_length(public.two_step_alerts(current_setting('test.ws')::uuid)) = 0, 'seen'; end $$;
select pg_temp.as_s('44444444-4444-4444-4444-444444444444', 'aal1', 'c0000000-0000-4000-8000-000000000001', 'password');
do $$ begin assert public.two_step_alerts(current_setting('test.ws')::uuid)::text = '[]', 'staff see nothing'; end $$;
select pg_temp.as_s('33333333-3333-3333-3333-333333333333', 'aal2', 'e0000000-0000-4000-8000-000000000001', 'password,totp');
do $$ begin assert public.two_step_alerts(current_setting('test.ws')::uuid)::text = '[]' and public.two_step_policy_get(current_setting('test.ws')::uuid) is null, 'another business sees nothing'; end $$;
-- three an hour; the business can turn them off; not for 7 days after a password reset
reset role; update public.two_step_email_codes set created_at = now() - interval '2 minutes'; set role authenticated;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-00000000000d', 'password');
select public.two_step_email_request();
reset role; update public.two_step_email_codes set created_at = now() - interval '2 minutes'; set role authenticated;
select public.two_step_email_request();
reset role; update public.two_step_email_codes set created_at = now() - interval '2 minutes'; set role authenticated;
select pg_temp.refused('select public.two_step_email_request()', 'a fourth in an hour', 'Three codes');
reset role; update public.two_step_email_codes set created_at = now() - interval '2 hours'; set role authenticated;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2', 'a0000000-0000-4000-8000-000000000001', 'password,totp');
select public.two_step_policy_set(:'ws', true, 8, false, 'No email codes here');
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-00000000000d', 'password');
select pg_temp.refused('select public.two_step_email_request()', 'the business turned them off', 'turned email codes off');
do $$ begin assert not (public.two_step_status() ->> 'email_available')::boolean, 'and the option isn''t shown'; end $$;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2', 'a0000000-0000-4000-8000-000000000001', 'password,totp');
select public.two_step_policy_set(:'ws', true, 8, true, 'Email codes back on');
reset role; update auth.users set recovery_sent_at = now() - interval '2 days' where id = '11111111-1111-1111-1111-111111111111'; set role authenticated;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal1', 'a0000000-0000-4000-8000-00000000000d', 'password');
select pg_temp.refused('select public.two_step_email_request()', 'two days after a password reset', '7 days after a password reset');
reset role; update auth.users set recovery_sent_at = null; set role authenticated;

-- ===== "Optional for admins": Tevita (admin, no app) manages with his password; Alex (has the app) still needs it
reset role; update public.members set role = 'admin' where user_id = '44444444-4444-4444-4444-444444444444'; set role authenticated;
select pg_temp.as_s('44444444-4444-4444-4444-444444444444', 'aal1', 'c0000000-0000-4000-8000-000000000001', 'password');
do $$ begin assert not public.is_admin(current_setting('test.ws')::uuid), 'required: no powers without it'; end $$;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2', 'a0000000-0000-4000-8000-000000000001', 'password,totp');
do $$ begin assert public.two_step_policy_get(current_setting('test.ws')::uuid)::text like '%Tevita%', 'the owner sees who hasn''t turned it on'; end $$;
select public.two_step_policy_set(:'ws', false, 8, true, 'Tevita has no smartphone');
select pg_temp.as_s('44444444-4444-4444-4444-444444444444', 'aal1', 'c0000000-0000-4000-8000-000000000001', 'password');
do $$ begin assert public.is_admin(current_setting('test.ws')::uuid), 'optional: Tevita manages'; end $$;
select pg_temp.refused(format('select public.billing_cancel_start(%L)', :'ws'), 'billing stays strict', 'Only the business owner');
select pg_temp.as_s('22222222-2222-2222-2222-222222222222', 'aal1', 'b0000000-0000-4000-8000-000000000004', 'password');
do $$ begin assert not public.is_admin(current_setting('test.ws')::uuid), 'Alex turned it on, so his password alone isn''t enough'; end $$;
-- turning it off: allowed when not required, with a real code (or a backup code), and it clears everything
select pg_temp.as_s('22222222-2222-2222-2222-222222222222', 'aal2', 'b0000000-0000-4000-8000-000000000001', 'password,totp');
select public.two_step_off();
reset role;
do $$ begin
  assert not exists (select 1 from auth.mfa_factors where user_id = '22222222-2222-2222-2222-222222222222') and not exists (select 1 from public.two_step_backup_codes where user_id = '22222222-2222-2222-2222-222222222222'),
    'Alex''s app and backup codes are gone';
end $$;
set role authenticated;
select pg_temp.as_s('11111111-1111-1111-1111-111111111111', 'aal2', 'a0000000-0000-4000-8000-000000000001', 'password,totp');
select public.two_step_policy_set(:'ws', true, 8, true, 'Required again');
select pg_temp.as_s('44444444-4444-4444-4444-444444444444', 'aal1', 'c0000000-0000-4000-8000-000000000001', 'password');
do $$ begin assert not public.is_admin(current_setting('test.ws')::uuid), 'required again: no powers'; end $$;
-- Priya (staff) may turn hers off, but not with only a password
select pg_temp.as_s('66666666-6666-6666-6666-666666666666', 'aal1', 'd0000000-0000-4000-8000-000000000002', 'password');
select pg_temp.refused('select public.two_step_off()', 'turning it off with only the password', 'Type a code');
do $$ begin assert (public.two_step_status() ->> 'can_turn_off')::boolean, 'staff: optional'; end $$;
select pg_temp.as_s('66666666-6666-6666-6666-666666666666', 'aal2', 'd0000000-0000-4000-8000-000000000002', 'password,totp');
select public.two_step_off();
-- an unlock ends when the app is gone (e.g. removed outside Riyeser)
reset role; insert into public.two_step_grants (user_id, session_id, via, expires_at) values ('66666666-6666-6666-6666-666666666666', 'd0000000-0000-4000-8000-000000000003', 'email', now() + interval '1 hour'); set role authenticated;
select pg_temp.as_s('66666666-6666-6666-6666-666666666666', 'aal1', 'd0000000-0000-4000-8000-000000000003', 'password');
do $$ begin assert public.two_step_grant_via() is null and not public.mfa_ok(), 'no app, no unlock'; end $$;

-- HQ's reset (lost phone) clears backup codes and trusted devices too
reset role;
do $$ begin
  assert exists (select 1 from public.two_step_backup_codes where user_id = '11111111-1111-1111-1111-111111111111');
  perform public.two_step_forget('11111111-1111-1111-1111-111111111111');
  assert not exists (select 1 from public.two_step_backup_codes where user_id = '11111111-1111-1111-1111-111111111111')
     and not exists (select 1 from public.two_step_devices where user_id = '11111111-1111-1111-1111-111111111111' and revoked_at is null), 'all cleared';
  assert not has_function_privilege('authenticated', 'public.two_step_forget(uuid)', 'execute'), 'not for customers';
end $$;

select 'ALL TWO-STEP TESTS PASSED' as result;
