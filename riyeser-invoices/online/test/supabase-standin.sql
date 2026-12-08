-- Test only: the small part of Supabase + Riyeser Link (team-chat.sql) that invoices-online.sql relies on.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claims', true)::json ->> 'sub', '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb $$;
create table public.workspaces (id uuid primary key default gen_random_uuid(), name text not null, status text not null default 'active');
create table public.members (workspace_id uuid references public.workspaces(id) on delete cascade, user_id uuid references auth.users(id), display_name text, role text default 'member', primary key (workspace_id, user_id));
create function public.is_member(ws uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from members m join workspaces w on w.id = m.workspace_id where m.workspace_id = ws and m.user_id = auth.uid() and w.status = 'active') $$;
grant usage on schema public, auth to authenticated, anon;
grant select on public.workspaces, public.members to authenticated;
