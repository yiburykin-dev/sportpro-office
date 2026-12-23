-- База клиентов SPORTPRO (вкладка «Клиенты» на странице КП и резервов).
-- Выполнить один раз в Supabase → SQL Editor → Run.
create table if not exists public.sportpro_clients (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  name text not null check (btrim(name) <> ''),
  contact text not null default '',
  phone text not null default '',
  city text not null default '',
  note text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Два клиента с одинаковым названием не допускаются (без учёта регистра).
create unique index if not exists sportpro_clients_name
  on public.sportpro_clients (workspace_id, lower(name)) where deleted_at is null;

alter table public.sportpro_clients enable row level security;

drop policy if exists "sportpro clients member read" on public.sportpro_clients;
drop policy if exists "sportpro clients member insert" on public.sportpro_clients;
drop policy if exists "sportpro clients member update" on public.sportpro_clients;

create policy "sportpro clients member read"
  on public.sportpro_clients for select to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_clients.workspace_id and m.user_id = auth.uid()));

create policy "sportpro clients member insert"
  on public.sportpro_clients for insert to authenticated
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_clients.workspace_id and m.user_id = auth.uid()));

create policy "sportpro clients member update"
  on public.sportpro_clients for update to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_clients.workspace_id and m.user_id = auth.uid()))
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_clients.workspace_id and m.user_id = auth.uid()));
