-- Riyeser staging: made-up businesses so HQ and Riyeser Link have something to show. NEVER run this on the live database
-- (.github/workflows/staging.yml refuses to). Safe to run again: each business is made once, by its owner's email.
-- Nobody can sign in as these people (no passwords). Sign up on the staging site with your own email to try things.
-- All of them are marked "demo", so HQ's business figures leave them out unless "Include test accounts" is ticked.
\set ON_ERROR_STOP on

create temporary table seed_people (email text primary key, id uuid not null, name text not null, business text, joins text);
insert into seed_people values
  ('owner@plumbing.staging.riyeser.test', 'a0000000-5ea0-4000-8000-000000000001', 'Mere Waqa',   'Waqa Plumbing (demo)', null),
  ('tech@plumbing.staging.riyeser.test',  'a0000000-5ea0-4000-8000-000000000002', 'Sam Tech',    null, 'owner@plumbing.staging.riyeser.test'),
  ('owner@cafe.staging.riyeser.test',     'a0000000-5ea0-4000-8000-000000000003', 'Priya Nand',  'Harbour Cafe (demo)', null),
  ('till@cafe.staging.riyeser.test',      'a0000000-5ea0-4000-8000-000000000004', 'Jo Till',     null, 'owner@cafe.staging.riyeser.test'),
  ('owner@builders.staging.riyeser.test', 'a0000000-5ea0-4000-8000-000000000005', 'Alex Builder','Coral Coast Builders (demo)', null);

-- the people (auth.users): only the id and email, plus Supabase's own columns where they exist
insert into auth.users (id, email) select id, email from seed_people on conflict (id) do nothing;
do $$ declare c text; begin
  foreach c in array array['aud', 'role'] loop
    if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = c) then
      execute format('update auth.users set %I = ''authenticated'' where id in (select id from seed_people) and %I is null', c, c);
    end if;
  end loop;
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'email_confirmed_at') then
    update auth.users set email_confirmed_at = now() where id in (select id from seed_people) and email_confirmed_at is null;
  end if;
end $$;

-- each business, made the way the app makes it (as its owner), then its staff join with the invite code
do $$ declare p record; q record; ws uuid; code text; begin
  for p in select * from seed_people where business is not null loop
    perform set_config('request.jwt.claim.sub', p.id::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', p.id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    select m.workspace_id into ws from public.members m where m.user_id = p.id and m.role = 'owner' limit 1;
    if ws is null then ws := public.create_team(p.business, p.name); end if;
    update public.workspaces set account_kind = 'demo' where id = ws;
    select invite_code into code from public.workspaces where id = ws;
    for q in select * from seed_people s where s.joins = p.email loop
      if not exists (select 1 from public.members where user_id = q.id and workspace_id = ws) then
        perform set_config('request.jwt.claim.sub', q.id::text, true);
        perform set_config('request.jwt.claims', json_build_object('sub', q.id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
        perform public.join_team(code, q.name);
      end if;
    end loop;
  end loop;
end $$;

select w.name, w.account_kind, count(m.*) as people from public.workspaces w join public.members m on m.workspace_id = w.id
 where w.id in (select workspace_id from public.members where user_id in (select id from seed_people)) group by 1, 2 order by 1;
