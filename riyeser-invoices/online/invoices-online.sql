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
-- a member of (public.is_member, the same rule as Riyeser Link).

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
-- Members may read their business's kept copies (the "changed in two places" list); everything else via functions.
drop policy if exists inv_kept_read on public.inv_kept;
create policy inv_kept_read on public.inv_kept for select to authenticated using (public.is_member(workspace_id));
revoke all on public.inv_records, public.inv_settings, public.inv_kept, public.inv_numbers from anon;
revoke insert, update, delete on public.inv_records, public.inv_settings, public.inv_kept, public.inv_numbers from authenticated;
revoke select on public.inv_records, public.inv_settings, public.inv_numbers from authenticated;
grant select on public.inv_kept to authenticated;   -- rows: only the business's own (inv_kept_read)

create or replace function public.inv_need_member(ws uuid) returns void
  language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_member(ws) then
    raise exception 'Sign in with an account that belongs to this business.' using errcode = '42501';
  end if;
end $$;

-- The businesses this person can open in Riyeser Invoices online.
create or replace function public.inv_my_businesses() returns json
  language sql stable security definer set search_path = public as $$
  select coalesce(json_agg(json_build_object('id', w.id, 'name', w.name, 'role', m.role) order by lower(w.name)), '[]')
  from members m join workspaces w on w.id = m.workspace_id
  where m.user_id = auth.uid() and w.status = 'active'
$$;

-- Everything changed after `since` (a rev), oldest first, at most max_items. more = true: ask again from the new rev.
create or replace function public.inv_pull(ws uuid, since bigint, max_items int default 1000) returns json
  language plpgsql stable security definer set search_path = public as $$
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
  t timestamptz; b bigint; k text; i text;
begin
  perform public.inv_need_member(ws);
  if jsonb_typeof(coalesce(records, '[]')) <> 'array' or jsonb_array_length(coalesce(records, '[]')) > 500 then
    raise exception 'Send at most 500 changes at a time.';
  end if;
  for x in select * from jsonb_array_elements(coalesce(records, '[]')) loop
    k := x ->> 'kind'; i := x ->> 'id';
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
    t := least(coalesce((x ->> 'changed_at')::timestamptz, now()), now() + interval '1 day');
    select * into scur from inv_settings where workspace_id = ws and key = k for update;
    if scur.key is null then
      insert into inv_settings (workspace_id, key, value, changed_at, changed_by) values (ws, k, x -> 'value', t, auth.uid());
    elsif t >= scur.changed_at then
      update inv_settings set value = x -> 'value', changed_at = t, rev = nextval('public.inv_rev_seq'), changed_by = auth.uid()
        where workspace_id = ws and key = k;
    end if;
  end loop;
  return json_build_object('applied', applied, 'conflicts', conflicts, 'rev', (select last_value from public.inv_rev_seq));
end $$;

-- A block of `how_many` numbers for one device, in one series. at_least: the device's own next number, so numbering
-- carries on from where the PC was (the first PC to sync sets where online numbering starts).
create or replace function public.inv_reserve_numbers(ws uuid, series text, how_many int, at_least int default 1) returns json
  language plpgsql security definer set search_path = public as $$
declare n int := least(greatest(coalesce(how_many, 20), 1), 200); first int;
begin
  perform public.inv_need_member(ws);
  insert into inv_numbers (workspace_id, series, next_number) values (ws, inv_reserve_numbers.series, greatest(coalesce(at_least, 1), 1))
    on conflict on constraint inv_numbers_pkey do update set next_number = greatest(inv_numbers.next_number, excluded.next_number);
  update inv_numbers set next_number = next_number + n where workspace_id = ws and inv_numbers.series = inv_reserve_numbers.series
    returning next_number - n into first;
  return json_build_object('from', first, 'to', first + n - 1);
end $$;

revoke all on function public.inv_need_member(uuid) from public, anon;
revoke all on function public.inv_my_businesses() from public, anon;
revoke all on function public.inv_pull(uuid, bigint, int) from public, anon;
revoke all on function public.inv_push(uuid, text, jsonb, jsonb) from public, anon;
revoke all on function public.inv_reserve_numbers(uuid, text, int, int) from public, anon;
grant execute on function public.inv_my_businesses() to authenticated;
grant execute on function public.inv_pull(uuid, bigint, int) to authenticated;
grant execute on function public.inv_push(uuid, text, jsonb, jsonb) to authenticated;
grant execute on function public.inv_reserve_numbers(uuid, text, int, int) to authenticated;
