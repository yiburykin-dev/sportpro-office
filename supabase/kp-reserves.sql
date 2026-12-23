-- Резервы тренажёров SPORTPRO (вкладка «Резервы» на странице КП).
-- Выполнить один раз в Supabase → SQL Editor → Run.
create table if not exists public.sportpro_reserves (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  akey text not null,
  article text not null default '',
  name text not null default '',
  qty numeric not null check (qty > 0),
  client text not null default '',
  kp_num integer,
  note text not null default '',
  status text not null default 'active' check (status in ('active', 'released')),
  created_by text not null default '',
  created_at timestamptz not null default now(),
  released_by text not null default '',
  released_at timestamptz,
  release_note text not null default ''
);

create index if not exists sportpro_reserves_active
  on public.sportpro_reserves (workspace_id, status, akey);

alter table public.sportpro_reserves enable row level security;

drop policy if exists "sportpro reserves member read" on public.sportpro_reserves;
drop policy if exists "sportpro reserves member insert" on public.sportpro_reserves;
drop policy if exists "sportpro reserves member update" on public.sportpro_reserves;

create policy "sportpro reserves member read"
  on public.sportpro_reserves for select to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_reserves.workspace_id and m.user_id = auth.uid()));

create policy "sportpro reserves member insert"
  on public.sportpro_reserves for insert to authenticated
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_reserves.workspace_id and m.user_id = auth.uid()));

create policy "sportpro reserves member update"
  on public.sportpro_reserves for update to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_reserves.workspace_id and m.user_id = auth.uid()))
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_reserves.workspace_id and m.user_id = auth.uid()));
