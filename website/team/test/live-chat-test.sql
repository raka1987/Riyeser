-- Live chat on a help request (support_live, support_chat, hq_chat). Customers see Riyeser's replies straight away but
-- never internal notes or logged calls; another business can't read the chat or its live row; while the customer is
-- in the chat a reply isn't also emailed; a note never moves the live row (so it can't even hint that one was written).
-- On a fresh test database: supabase-stub.sql, team-chat.sql, then this. Ends with ALL LIVE CHAT TESTS PASSED.
\set ON_ERROR_STOP on
create function pg_temp.as_user(u text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claim.sub', u, false);
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', 'aal2')::text, false); end $$;
create function pg_temp.refused(sql text, what text) returns void language plpgsql as $$ begin
  begin execute sql; raise exception 'NOT REFUSED: %', what; exception when others then if sqlerrm like 'NOT REFUSED%' then raise; end if; end; end $$;
-- reply emails queued for the ticket (the outbox is for the database only, so this reads it as the test's owner)
create function pg_temp.mails() returns int language sql security definer as $$
  select count(*)::int from public.email_outbox where ticket_id = current_setting('x.tk')::uuid and template = 'ticket_reply' $$;

insert into auth.users (id, email) values ('d0000000-0000-4000-8000-000000000001', 'sue@riyeser.test'), ('d0000000-0000-4000-8000-000000000002', 'dev@riyeser.test'),
  ('d0000000-0000-4000-8000-000000000008', 'cara@shop.test'), ('d0000000-0000-4000-8000-000000000009', 'bo@other.test') on conflict do nothing;
insert into public.hq_staff (user_id, display_name, role) values ('d0000000-0000-4000-8000-000000000001', 'Sue Support', 'support'),
  ('d0000000-0000-4000-8000-000000000002', 'Dev Dan', 'developer');
set role authenticated;
select pg_temp.as_user('d0000000-0000-4000-8000-000000000009');
select public.create_team('Other Shop', 'Bo') as ws2 \gset
select pg_temp.as_user('d0000000-0000-4000-8000-000000000008');
select public.create_team('Cara Shop', 'Cara') as ws \gset
select public.open_ticket(:'ws', 'program', 'Printer stopped', 'The receipt printer prints nothing.') ->> 'id' as tk \gset
select set_config('x.tk', :'tk', false);

-- 1. the customer opens the chat: their own message, nobody from Riyeser there yet
do $$ declare r json; begin
  r := public.support_chat(current_setting('x.tk')::uuid, 0, null);
  assert json_array_length(r -> 'messages') = 1 and (r -> 'messages' -> 0 ->> 'mine')::boolean, 'first message is theirs';
  assert not (r ->> 'support_here')::boolean, 'nobody from Riyeser yet';
end $$;

-- 2. Sue (Support) opens it: sees the customer is there; types; writes a note, logs a call, then replies
select pg_temp.as_user('d0000000-0000-4000-8000-000000000001');
do $$ declare r json; n bigint; e int; begin
  r := public.hq_chat(current_setting('x.tk')::uuid, true);
  assert (r ->> 'customer_here')::boolean, 'Sue sees the customer is in the chat';
  select last_msg_id into n from public.support_live where ticket_id = current_setting('x.tk')::uuid;
  perform public.hq_ticket_reply(current_setting('x.tk')::uuid, 'INTERNAL: driver 4.2 is broken', true, null);
  perform public.hq_ticket_log_call(current_setting('x.tk')::uuid, 'out', 'Cara', 'Rang Cara about the printer');
  assert (select last_msg_id from public.support_live where ticket_id = current_setting('x.tk')::uuid) = n, 'a note or a call never moves the live row';
  assert (public.hq_chat(current_setting('x.tk')::uuid, null) ->> 'last_id')::bigint > n, 'staff see that something new is there';
  e := pg_temp.mails();
  perform public.hq_ticket_reply(current_setting('x.tk')::uuid, 'Please reinstall the printer from Settings.', false, null);
  assert pg_temp.mails() = e,
    'the customer is in the chat: no email as well';
end $$;

-- 3. the customer gets the reply straight away, and Support shows as here; never the note or the call
select pg_temp.as_user('d0000000-0000-4000-8000-000000000008');
do $$ declare r json; t text; begin
  r := public.support_chat(current_setting('x.tk')::uuid, 1, true);
  t := r::text;
  assert json_array_length(r -> 'messages') >= 1, 'the reply arrives';
  assert (r -> 'messages' -> -1 ->> 'body') = 'Please reinstall the printer from Settings.' and (r -> 'messages' -> -1 ->> 'from') = 'Riyeser Support', 'reply, as Riyeser Support';
  assert t not like '%INTERNAL%' and t not like '%Rang Cara%' and t not like '%Sue%', 'never a note, a call or a staff name';
  assert (r ->> 'support_here')::boolean, 'Riyeser Support is here';
  -- the customer's own reading of the table: only the safe columns, never internal rows
  assert not exists (select 1 from public.support_messages where ticket_id = current_setting('x.tk')::uuid and internal), 'row rules hide internal notes';
  assert (select count(*) from public.support_live where ticket_id = current_setting('x.tk')::uuid) = 1, 'they can read their live row';
end $$;
select public.reply_ticket(:'tk', 'Done, it works now!');

-- 4. another business: can't open the chat, can't see the live row
select pg_temp.as_user('d0000000-0000-4000-8000-000000000009');
select pg_temp.refused(format('select public.support_chat(%L, 0, null)', :'tk'), 'another business reads the chat');
do $$ begin
  assert (select count(*) from public.support_live where ticket_id = current_setting('x.tk')::uuid) = 0, 'another business can''t see the live row';
end $$;

-- 5. a developer (no support.view) can't use hq_chat or see live rows; nobody signed in can't either
select pg_temp.as_user('d0000000-0000-4000-8000-000000000002');
select pg_temp.refused(format('select public.hq_chat(%L, null)', :'tk'), 'a developer reads a ticket''s chat');
do $$ begin assert (select count(*) from public.support_live) = 0, 'a developer sees no live rows'; end $$;
reset role;
set role anon;
select pg_temp.refused(format('select public.support_chat(%L, 0, null)', :'tk'), 'anon reads a chat');
select pg_temp.refused('select count(*) from public.support_live', 'anon reads live rows');
reset role;

-- 6. the customer left (no chat for a minute): the next reply is emailed again; the table is in the realtime publication
update public.support_live set customer_at = now() - interval '2 minutes' where ticket_id = :'tk';
set role authenticated;
select pg_temp.as_user('d0000000-0000-4000-8000-000000000001');
do $$ declare e int; begin
  e := pg_temp.mails();
  perform public.hq_ticket_reply(current_setting('x.tk')::uuid, 'Great, glad it works.', false, 'done');
  assert pg_temp.mails() = e + 1, 'customer away: emailed';
end $$;
reset role;
do $$ begin
  assert exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'support_live'), 'support_live is sent by realtime';
  assert not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'support_messages'), 'message text is never sent by realtime';
end $$;
select 'ALL LIVE CHAT TESTS PASSED';
