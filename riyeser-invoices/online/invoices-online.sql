-- Riyeser Invoices online: the copy of each business's invoices that its PC keeps in step with, and that the web
-- and phone app (riyeser.com/invoices) use.
--
-- Where: the Riyeser Link Supabase project (accounts, businesses = workspaces, members, linked PCs), after
-- website/team/team-chat.sql. Run it in Supabase -> SQL Editor; running it again is safe.
--
-- How it works:
--   * Every record (client, invoice, quote, payment, product...) is one row of inv_records, by business, kind and id,
--     holding the same JSON the PC keeps. Settings are rows of inv_settings.
--   * Each change gets the next number from inv_rev_seq ("rev"). A device asks for everything after the last rev it
--     saw (inv_pull) and sends what changed on it (inv_push).
--   * The same record changed in two places before they synced: the later change wins (by when it was made), and the
--     other version is kept in inv_kept, so nothing is lost silently. The device is told, to show a notice.
--   * Invoice numbers: each device takes a block of numbers (inv_reserve_numbers), so two devices never use the same
--     number, even offline.
-- Nobody can read or write these tables directly: only through the functions below, and only for businesses they are
-- a user of (inv_users, below), within what their role allows.

create sequence if not exists public.inv_rev_seq;

create table if not exists public.inv_records (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null check (kind in ('customers', 'items', 'documents', 'payments', 'recurring', 'suppliers', 'purchases',
                                     'expenses', 'accounts', 'moves', 'adjustments')),
  id text not null check (length(id) between 1 and 80),
  data jsonb not null check (pg_column_size(data) <= 262144),
  changed_at timestamptz not null,                 -- when it was changed on the device that changed it
  deleted_at timestamptz,                          -- in Trash
  rev bigint not null default nextval('public.inv_rev_seq'),
  changed_by uuid references auth.users(id) on delete set null,
  device text check (length(device) <= 80),
  primary key (workspace_id, kind, id)
);
create index if not exists inv_records_rev on public.inv_records (workspace_id, rev);

create table if not exists public.inv_settings (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  key text not null check (key ~ '^[A-Za-z][A-Za-z0-9_]{0,40}$'),
  value jsonb,
  changed_at timestamptz not null,
  rev bigint not null default nextval('public.inv_rev_seq'),
  changed_by uuid references auth.users(id) on delete set null,
  primary key (workspace_id, key),
  check (pg_column_size(value) <= 1048576)         -- a logo is kept in settings
);
create index if not exists inv_settings_rev on public.inv_settings (workspace_id, rev);

create table if not exists public.inv_kept (       -- the version that lost when a record was changed in two places
  id bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  kind text not null,
  record_id text not null,
  data jsonb,
  changed_at timestamptz,
  device text,
  kept_at timestamptz not null default now()
);
create index if not exists inv_kept_ws on public.inv_kept (workspace_id, kept_at desc);

create table if not exists public.inv_numbers (    -- the next number not yet given to any device, per series
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  series text not null check (series in ('invoice', 'quote', 'credit', 'receipt', 'purchase', 'order')),
  next_number integer not null default 1 check (next_number > 0),
  primary key (workspace_id, series)
);

alter table public.inv_records enable row level security;
alter table public.inv_settings enable row level security;
alter table public.inv_kept enable row level security;
alter table public.inv_numbers enable row level security;
revoke all on public.inv_records, public.inv_settings, public.inv_kept, public.inv_numbers from anon;
revoke insert, update, delete on public.inv_records, public.inv_settings, public.inv_kept, public.inv_numbers from authenticated;
revoke select on public.inv_records, public.inv_settings, public.inv_numbers from authenticated;
grant select on public.inv_kept to authenticated;   -- rows: only the business's own (inv_kept_read)

drop function if exists public.inv_need_member(uuid);   -- was (ws); now (ws, need)

-- ---- Who can use a business's invoices: Riyeser Invoices' own list of users -------------------------------------------
-- Separate from Riyeser Link's members. Roles: owner (everything, users and plan), manager (everything but users and
-- plan), staff (clients, quotes, invoices, payments), accountant (sees everything, changes nothing; free, not counted).
-- The first owner or admin of the business (its Riyeser Link workspace) to open it in Invoices becomes its owner; after
-- that people are added by invitation (by email), within the plan's users.
-- Plans: individual = 1 user, US$10/month; team = up to 5 users, US$20/month, and US$5/month for each user over 5.
create table if not exists public.inv_users (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default '' check (length(name) <= 80),
  role text not null check (role in ('owner', 'manager', 'staff', 'accountant')),
  added_at timestamptz not null default now(),
  added_by uuid,
  primary key (workspace_id, user_id)
);
create table if not exists public.inv_invites (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  email text not null check (email = lower(email) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 200),
  name text not null default '' check (length(name) <= 80),
  role text not null check (role in ('owner', 'manager', 'staff', 'accountant')),
  invited_at timestamptz not null default now(),
  invited_by uuid,
  primary key (workspace_id, email)
);
create table if not exists public.inv_plans (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  plan text not null default 'team' check (plan in ('individual', 'team')),
  extra_users int not null default 0 check (extra_users between 0 and 500),
  changed_at timestamptz not null default now(),
  changed_by uuid
);
create table if not exists public.inv_plan_log (    -- every plan change, for billing
  id bigserial primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  plan text not null, extra_users int not null, monthly_usd numeric(10, 2) not null,
  changed_at timestamptz not null default now(), changed_by uuid
);
alter table public.inv_users enable row level security;
alter table public.inv_invites enable row level security;
alter table public.inv_plans enable row level security;
alter table public.inv_plan_log enable row level security;
revoke all on public.inv_users, public.inv_invites, public.inv_plans, public.inv_plan_log from anon, authenticated;
-- Users may read their business's kept copies (the "changed in two places" list); everything else via functions.
drop policy if exists inv_kept_read on public.inv_kept;
create or replace function public.inv_is_user(ws uuid) returns boolean
  language sql stable security definer set search_path = public as $$
  select exists (select 1 from inv_users where workspace_id = ws and user_id = auth.uid()) $$;
revoke all on function public.inv_is_user(uuid) from public, anon;
grant execute on function public.inv_is_user(uuid) to authenticated;
create policy inv_kept_read on public.inv_kept for select to authenticated using (public.inv_is_user(workspace_id));

create or replace function public.inv_price(plan text, extra_users int) returns numeric
  language sql immutable as $$ select case when plan = 'individual' then 10 else 20 + 5 * greatest(coalesce(extra_users, 0), 0) end::numeric $$;
create or replace function public.inv_limit(plan text, extra_users int) returns int
  language sql immutable as $$ select case when plan = 'individual' then 1 else 5 + greatest(coalesce(extra_users, 0), 0) end $$;
-- Users counted against the plan: everyone but accountants, including invitations not yet taken up.
create or replace function public.inv_used(ws uuid) returns int
  language sql stable security definer set search_path = public as $$
  select (select count(*) from inv_users where workspace_id = ws and role <> 'accountant')::int
       + (select count(*) from inv_invites where workspace_id = ws and role <> 'accountant')::int $$;

-- This person's role in the business, or null. Claims a business nobody has opened in Invoices yet for its Link owner.
create or replace function public.inv_role(ws uuid) returns text
  language plpgsql security definer set search_path = public as $$
declare r text; nm text;
begin
  if auth.uid() is null then return null; end if;
  select role into r from inv_users where workspace_id = ws and user_id = auth.uid();
  if r is not null then return r; end if;
  if not exists (select 1 from inv_users where workspace_id = ws)
     and exists (select 1 from members m join workspaces w on w.id = m.workspace_id
                 where m.workspace_id = ws and m.user_id = auth.uid() and m.role in ('owner', 'admin') and w.status = 'active') then
    select coalesce(nullif(m.display_name, ''), '') into nm from members m where m.workspace_id = ws and m.user_id = auth.uid();
    insert into inv_users (workspace_id, user_id, name, role, added_by) values (ws, auth.uid(), left(coalesce(nm, ''), 80), 'owner', auth.uid())
      on conflict do nothing;
    insert into inv_plans (workspace_id) values (ws) on conflict do nothing;
    return 'owner';
  end if;
  return null;
end $$;

-- need: 'read' (any user), 'write' (not accountants), 'manage' (owner, manager), 'owner'.
create or replace function public.inv_need_member(ws uuid, need text default 'read') returns text
  language plpgsql security definer set search_path = public as $$
declare r text := public.inv_role(ws);
begin
  if r is null then
    raise exception 'Sign in with an account that belongs to this business.' using errcode = '42501';
  end if;
  if (need = 'write' and r = 'accountant') or (need = 'manage' and r not in ('owner', 'manager')) or (need = 'owner' and r <> 'owner') then
    raise exception 'Your role in this business (%) can''t do that. Ask the owner.', r using errcode = '42501';
  end if;
  return r;
end $$;

-- The businesses this person can open: theirs in Invoices, invitations waiting for them (pending), and businesses
-- they own in Riyeser Link that nobody has opened in Invoices yet.
create or replace function public.inv_my_businesses() returns json
  language sql stable security definer set search_path = public as $$
  with me as (select lower(email) as email from auth.users where id = auth.uid()),
  x as (
    select w.id, w.name, u.role, false as pending from inv_users u join workspaces w on w.id = u.workspace_id
      where u.user_id = auth.uid() and w.status = 'active'
    union all
    select w.id, w.name, i.role, true from inv_invites i join workspaces w on w.id = i.workspace_id, me
      where i.email = me.email and w.status = 'active'
        and not exists (select 1 from inv_users u where u.workspace_id = i.workspace_id and u.user_id = auth.uid())
    union all
    select w.id, w.name, 'owner', false from members m join workspaces w on w.id = m.workspace_id
      where m.user_id = auth.uid() and m.role in ('owner', 'admin') and w.status = 'active'
        and not exists (select 1 from inv_users u where u.workspace_id = m.workspace_id))
  select coalesce(json_agg(json_build_object('id', id, 'name', name, 'role', role, 'pending', pending) order by lower(name)), '[]') from x
$$;

-- Take up an invitation (the signed-in account's email must match).
create or replace function public.inv_accept_invite(ws uuid) returns json
  language plpgsql security definer set search_path = public as $$
declare i inv_invites; em text;
begin
  select lower(email) into em from auth.users where id = auth.uid();
  select * into i from inv_invites where workspace_id = ws and email = em;
  if i.email is null then raise exception 'There''s no invitation to this business for %.', coalesce(em, 'this account'); end if;
  insert into inv_users (workspace_id, user_id, name, role, added_by) values (ws, auth.uid(), i.name, i.role, i.invited_by)
    on conflict (workspace_id, user_id) do update set role = excluded.role;
  delete from inv_invites where workspace_id = ws and email = em;
  return json_build_object('role', i.role);
end $$;

-- The business's users, invitations and plan, for Settings -> Users.
create or replace function public.inv_team(ws uuid) returns json
  language plpgsql security definer set search_path = public as $$
declare r text := public.inv_need_member(ws); p inv_plans;
begin
  insert into inv_plans (workspace_id) values (ws) on conflict do nothing;
  select * into p from inv_plans where workspace_id = ws;
  return json_build_object(
    'me', json_build_object('id', auth.uid(), 'role', r),
    'users', (select coalesce(json_agg(json_build_object('id', u.user_id, 'name', u.name, 'email', a.email, 'role', u.role, 'added_at', u.added_at)
                order by case u.role when 'owner' then 0 when 'manager' then 1 when 'staff' then 2 else 3 end, lower(u.name)), '[]')
              from inv_users u left join auth.users a on a.id = u.user_id where u.workspace_id = ws),
    'invites', (select coalesce(json_agg(json_build_object('email', email, 'name', name, 'role', role, 'invited_at', invited_at) order by invited_at), '[]')
              from inv_invites where workspace_id = ws),
    'plan', json_build_object('plan', p.plan, 'extra_users', p.extra_users, 'limit', public.inv_limit(p.plan, p.extra_users),
              'used', public.inv_used(ws), 'monthly_usd', public.inv_price(p.plan, p.extra_users)));
end $$;

create or replace function public.inv_check_seats(ws uuid) returns void
  language plpgsql security definer set search_path = public as $$
declare p inv_plans;
begin
  select * into p from inv_plans where workspace_id = ws;
  if public.inv_used(ws) > public.inv_limit(coalesce(p.plan, 'team'), coalesce(p.extra_users, 0)) then
    raise exception 'That''s more users than the plan has (%). %', public.inv_limit(coalesce(p.plan, 'team'), coalesce(p.extra_users, 0)),
      case when coalesce(p.plan, 'team') = 'individual' then 'Change to Team (up to 5 users, US$20/month) first.' else 'Add a user to the plan (US$5/month each) first.' end
      using errcode = 'P0001';
  end if;
end $$;

create or replace function public.inv_invite(ws uuid, email text, name text, role text) returns json
  language plpgsql security definer set search_path = public as $$
declare em text := lower(trim(email));
begin
  perform public.inv_need_member(ws, 'owner');
  if inv_invite.role not in ('owner', 'manager', 'staff', 'accountant') then raise exception 'Unknown role %.', inv_invite.role; end if;
  if exists (select 1 from inv_users u join auth.users a on a.id = u.user_id where u.workspace_id = ws and lower(a.email) = em) then
    raise exception '% already uses this business.', em;
  end if;
  insert into inv_invites (workspace_id, email, name, role, invited_by) values (ws, em, left(coalesce(trim(inv_invite.name), ''), 80), inv_invite.role, auth.uid())
    on conflict on constraint inv_invites_pkey do update set name = excluded.name, role = excluded.role;
  perform public.inv_check_seats(ws);
  return public.inv_team(ws);
end $$;

create or replace function public.inv_cancel_invite(ws uuid, email text) returns json
  language plpgsql security definer set search_path = public as $$
begin
  perform public.inv_need_member(ws, 'owner');
  delete from inv_invites where workspace_id = ws and inv_invites.email = lower(trim(inv_cancel_invite.email));
  return public.inv_team(ws);
end $$;

create or replace function public.inv_set_user(ws uuid, person uuid, role text, name text default null) returns json
  language plpgsql security definer set search_path = public as $$
begin
  perform public.inv_need_member(ws, 'owner');
  if inv_set_user.role not in ('owner', 'manager', 'staff', 'accountant') then raise exception 'Unknown role %.', inv_set_user.role; end if;
  update inv_users set role = inv_set_user.role, name = coalesce(left(trim(inv_set_user.name), 80), inv_users.name)
    where workspace_id = ws and user_id = person;
  if not exists (select 1 from inv_users where workspace_id = ws and inv_users.role = 'owner') then
    raise exception 'A business needs at least one owner.';
  end if;
  perform public.inv_check_seats(ws);
  return public.inv_team(ws);
end $$;

create or replace function public.inv_remove_user(ws uuid, person uuid) returns json
  language plpgsql security definer set search_path = public as $$
begin
  perform public.inv_need_member(ws, 'owner');
  delete from inv_users where workspace_id = ws and user_id = person;
  if not exists (select 1 from inv_users where workspace_id = ws and role = 'owner') then
    raise exception 'A business needs at least one owner.';
  end if;
  return public.inv_team(ws);
end $$;

-- A new business, made from Riyeser Invoices online (for people who don't use a PC): the same as making one in
-- Riyeser Central or Link (create_team), and the person who makes it is its Invoices owner.
create or replace function public.inv_create_business(name text, your_name text default '') returns json
  language plpgsql security definer set search_path = public as $$
declare ws uuid; nm text := left(trim(coalesce(inv_create_business.name, '')), 80);
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if nm = '' then raise exception 'Give the business a name.'; end if;
  if (select count(*) from inv_users where user_id = auth.uid() and role = 'owner') >= 10 then
    raise exception 'You already own 10 businesses here.';
  end if;
  if to_regprocedure('public.create_team(text,text)') is not null then
    execute 'select public.create_team($1, $2)' into ws using nm, coalesce(nullif(trim(your_name), ''), 'Owner');
  else   -- (the test stand-in has no Link)
    insert into workspaces (name) values (nm) returning id into ws;
    insert into members (workspace_id, user_id, display_name, role) values (ws, auth.uid(), coalesce(your_name, ''), 'owner');
  end if;
  insert into inv_users (workspace_id, user_id, name, role, added_by) values (ws, auth.uid(), left(coalesce(trim(your_name), ''), 80), 'owner', auth.uid())
    on conflict do nothing;
  insert into inv_plans (workspace_id) values (ws) on conflict do nothing;
  return json_build_object('id', ws, 'name', nm, 'role', 'owner');
end $$;

-- The owner changes the plan. Payment isn't connected yet: every change is logged (inv_plan_log) for billing.
create or replace function public.inv_set_plan(ws uuid, plan text, extra_users int) returns json
  language plpgsql security definer set search_path = public as $$
declare x int := case when inv_set_plan.plan = 'individual' then 0 else greatest(coalesce(extra_users, 0), 0) end;
begin
  perform public.inv_need_member(ws, 'owner');
  if inv_set_plan.plan not in ('individual', 'team') then raise exception 'Unknown plan %.', inv_set_plan.plan; end if;
  insert into inv_plans (workspace_id, plan, extra_users, changed_by) values (ws, inv_set_plan.plan, x, auth.uid())
    on conflict on constraint inv_plans_pkey do update set plan = excluded.plan, extra_users = excluded.extra_users, changed_at = now(), changed_by = auth.uid();
  perform public.inv_check_seats(ws);
  insert into inv_plan_log (workspace_id, plan, extra_users, monthly_usd, changed_by) values (ws, inv_set_plan.plan, x, public.inv_price(inv_set_plan.plan, x), auth.uid());
  return public.inv_team(ws);
end $$;

-- Everything changed after `since` (a rev), oldest first, at most max_items. more = true: ask again from the new rev.
create or replace function public.inv_pull(ws uuid, since bigint, max_items int default 1000) returns json
  language plpgsql security definer set search_path = public as $$
declare lim int := least(greatest(coalesce(max_items, 1000), 1), 5000); r json; s json; top bigint; n int;
begin
  perform public.inv_need_member(ws);
  with x as (
    select kind, id, data, changed_at, deleted_at, rev from inv_records
    where workspace_id = ws and rev > coalesce(since, 0) order by rev limit lim)
  select coalesce(json_agg(json_build_object('kind', kind, 'id', id, 'data', data, 'changed_at', changed_at,
           'deleted_at', deleted_at, 'rev', rev) order by rev), '[]'), max(rev), count(*)
    into r, top, n from x;
  select coalesce(json_agg(json_build_object('key', key, 'value', value, 'changed_at', changed_at, 'rev', rev) order by rev), '[]'),
         greatest(coalesce(top, 0), coalesce(max(rev), 0))
    into s, top
    from inv_settings where workspace_id = ws and rev > coalesce(since, 0) and (n < lim or rev <= top);
  return json_build_object('records', r, 'settings', s, 'rev', greatest(coalesce(top, 0), coalesce(since, 0)), 'more', n >= lim);
end $$;

-- What changed on a device. records: [{kind, id, data, changed_at, deleted_at, base}] where base is the rev the device
-- last had for that record (0 = new to it). settings: [{key, value, changed_at, base}].
-- Returns {applied, conflicts: [{kind, id, kept: 'theirs'|'yours'}], rev}.
create or replace function public.inv_push(ws uuid, device text, records jsonb, settings jsonb default '[]') returns json
  language plpgsql security definer set search_path = public as $$
declare
  x jsonb; cur inv_records; scur inv_settings; applied int := 0; conflicts jsonb := '[]';
  t timestamptz; b bigint; k text; i text; r text := public.inv_need_member(ws); refused jsonb := '[]';
begin
  if jsonb_typeof(coalesce(records, '[]')) <> 'array' or jsonb_array_length(coalesce(records, '[]')) > 500 then
    raise exception 'Send at most 500 changes at a time.';
  end if;
  for x in select * from jsonb_array_elements(coalesce(records, '[]')) loop
    k := x ->> 'kind'; i := x ->> 'id';
    -- Roles: accountants change nothing; staff only clients, quotes and invoices, and payments.
    if r = 'accountant' or (r = 'staff' and k not in ('customers', 'documents', 'payments')) then
      refused := refused || jsonb_build_object('kind', k, 'id', i); continue;
    end if;
    t := coalesce((x ->> 'changed_at')::timestamptz, now());
    if t > now() + interval '1 day' then t := now(); end if;   -- a PC whose clock runs far ahead can't win every time
    b := coalesce((x ->> 'base')::bigint, 0);
    select * into cur from inv_records where workspace_id = ws and kind = k and id = i for update;
    if cur.id is null then
      insert into inv_records (workspace_id, kind, id, data, changed_at, deleted_at, changed_by, device)
        values (ws, k, i, x -> 'data', t, (x ->> 'deleted_at')::timestamptz, auth.uid(), left(inv_push.device, 80));
      applied := applied + 1;
    elsif cur.rev <= b or cur.device is not distinct from left(inv_push.device, 80) then
      -- Nobody else changed it since this device last saw it: a plain update.
      update inv_records set data = x -> 'data', changed_at = t, deleted_at = (x ->> 'deleted_at')::timestamptz,
          rev = nextval('public.inv_rev_seq'), changed_by = auth.uid(), device = left(inv_push.device, 80)
        where workspace_id = ws and kind = k and id = i;
      applied := applied + 1;
    elsif t >= cur.changed_at then
      -- Changed in two places: this change is later, so it wins; the other version is kept.
      insert into inv_kept (workspace_id, kind, record_id, data, changed_at, device) values (ws, k, i, cur.data, cur.changed_at, cur.device);
      update inv_records set data = x -> 'data', changed_at = t, deleted_at = (x ->> 'deleted_at')::timestamptz,
          rev = nextval('public.inv_rev_seq'), changed_by = auth.uid(), device = left(inv_push.device, 80)
        where workspace_id = ws and kind = k and id = i;
      applied := applied + 1;
      conflicts := conflicts || jsonb_build_object('kind', k, 'id', i, 'kept', 'theirs');
    else
      -- Changed in two places, and the other change is later: it stays; this one is kept.
      insert into inv_kept (workspace_id, kind, record_id, data, changed_at, device) values (ws, k, i, x -> 'data', t, left(inv_push.device, 80));
      conflicts := conflicts || jsonb_build_object('kind', k, 'id', i, 'kept', 'yours');
    end if;
  end loop;
  for x in select * from jsonb_array_elements(coalesce(settings, '[]')) loop
    k := x ->> 'key';
    -- Settings: owners and managers; everyone who adds invoices moves the numbering on.
    if not (r in ('owner', 'manager') or (r = 'staff' and k = 'numbering')) then
      refused := refused || jsonb_build_object('key', k); continue;
    end if;
    t := least(coalesce((x ->> 'changed_at')::timestamptz, now()), now() + interval '1 day');
    select * into scur from inv_settings where workspace_id = ws and key = k for update;
    if scur.key is null then
      insert into inv_settings (workspace_id, key, value, changed_at, changed_by) values (ws, k, x -> 'value', t, auth.uid());
    elsif t >= scur.changed_at then
      update inv_settings set value = x -> 'value', changed_at = t, rev = nextval('public.inv_rev_seq'), changed_by = auth.uid()
        where workspace_id = ws and key = k;
    end if;
  end loop;
  return json_build_object('applied', applied, 'conflicts', conflicts, 'refused', refused, 'rev', (select last_value from public.inv_rev_seq));
end $$;

-- A block of `how_many` numbers for one device, in one series. at_least: the device's own next number, so numbering
-- carries on from where the PC was (the first PC to sync sets where online numbering starts).
create or replace function public.inv_reserve_numbers(ws uuid, series text, how_many int, at_least int default 1) returns json
  language plpgsql security definer set search_path = public as $$
declare n int := least(greatest(coalesce(how_many, 20), 1), 200); first int;
begin
  perform public.inv_need_member(ws, 'write');
  insert into inv_numbers (workspace_id, series, next_number) values (ws, inv_reserve_numbers.series, greatest(coalesce(at_least, 1), 1))
    on conflict on constraint inv_numbers_pkey do update set next_number = greatest(inv_numbers.next_number, excluded.next_number);
  update inv_numbers set next_number = next_number + n where workspace_id = ws and inv_numbers.series = inv_reserve_numbers.series
    returning next_number - n into first;
  return json_build_object('from', first, 'to', first + n - 1);
end $$;

revoke all on function public.inv_need_member(uuid, text) from public, anon, authenticated;
revoke all on function public.inv_role(uuid) from public, anon, authenticated;
revoke all on function public.inv_used(uuid) from public, anon, authenticated;
revoke all on function public.inv_check_seats(uuid) from public, anon, authenticated;
revoke all on function public.inv_accept_invite(uuid) from public, anon;
revoke all on function public.inv_team(uuid) from public, anon;
revoke all on function public.inv_invite(uuid, text, text, text) from public, anon;
revoke all on function public.inv_cancel_invite(uuid, text) from public, anon;
revoke all on function public.inv_set_user(uuid, uuid, text, text) from public, anon;
revoke all on function public.inv_remove_user(uuid, uuid) from public, anon;
revoke all on function public.inv_set_plan(uuid, text, int) from public, anon;
revoke all on function public.inv_create_business(text, text) from public, anon;
grant execute on function public.inv_create_business(text, text) to authenticated;
grant execute on function public.inv_accept_invite(uuid) to authenticated;
grant execute on function public.inv_team(uuid) to authenticated;
grant execute on function public.inv_invite(uuid, text, text, text) to authenticated;
grant execute on function public.inv_cancel_invite(uuid, text) to authenticated;
grant execute on function public.inv_set_user(uuid, uuid, text, text) to authenticated;
grant execute on function public.inv_remove_user(uuid, uuid) to authenticated;
grant execute on function public.inv_set_plan(uuid, text, int) to authenticated;
revoke all on function public.inv_my_businesses() from public, anon;
revoke all on function public.inv_pull(uuid, bigint, int) from public, anon;
revoke all on function public.inv_push(uuid, text, jsonb, jsonb) from public, anon;
revoke all on function public.inv_reserve_numbers(uuid, text, int, int) from public, anon;
grant execute on function public.inv_my_businesses() to authenticated;
grant execute on function public.inv_pull(uuid, bigint, int) to authenticated;
grant execute on function public.inv_push(uuid, text, jsonb, jsonb) to authenticated;
grant execute on function public.inv_reserve_numbers(uuid, text, int, int) to authenticated;
