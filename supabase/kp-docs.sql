-- Архив коммерческих предложений SPORTPRO (страница kp/index.html).
-- Выполнить один раз в Supabase → SQL Editor → Run.
create table if not exists public.sportpro_kp (
  workspace_id text not null,
  num integer not null,
  data jsonb not null,
  client text not null default '',
  total numeric,
  currency text not null default 'KZT',
  manager text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, num)
);

alter table public.sportpro_kp enable row level security;

drop policy if exists "sportpro kp member read" on public.sportpro_kp;
drop policy if exists "sportpro kp member insert" on public.sportpro_kp;
drop policy if exists "sportpro kp member update" on public.sportpro_kp;

create policy "sportpro kp member read"
  on public.sportpro_kp for select to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_kp.workspace_id and m.user_id = auth.uid()));

create policy "sportpro kp member insert"
  on public.sportpro_kp for insert to authenticated
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_kp.workspace_id and m.user_id = auth.uid()));

create policy "sportpro kp member update"
  on public.sportpro_kp for update to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_kp.workspace_id and m.user_id = auth.uid()))
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_kp.workspace_id and m.user_id = auth.uid()));
