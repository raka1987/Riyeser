-- Riyeser AI writing help (supabase/functions/assist): how many requests each business has made this month.
-- Only the count is kept: never what was written. Run once in the Supabase SQL editor (or add to team-chat.sql on
-- branch module/desk-assistant), before deploying the function. Safe to run again.

create table if not exists public.assist_usage (
  workspace_id uuid not null,
  month text not null,                 -- 'YYYY-MM' in UTC
  requests integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, month)
);
alter table public.assist_usage enable row level security;   -- no policies: nobody but the service role reads it

-- Count one request if the business is under its cap: returns the new count, or -1 when the cap is reached.
create or replace function public.assist_use(p_ws uuid, p_cap integer)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  m text := to_char(now() at time zone 'utc', 'YYYY-MM');
  n integer;
begin
  insert into assist_usage (workspace_id, month, requests) values (p_ws, m, 0)
    on conflict (workspace_id, month) do nothing;
  update assist_usage set requests = requests + 1, updated_at = now()
    where workspace_id = p_ws and month = m and requests < p_cap
    returning requests into n;
  return coalesce(n, -1);
end;
$$;

revoke all on function public.assist_use(uuid, integer) from public, anon, authenticated;
grant execute on function public.assist_use(uuid, integer) to service_role;
