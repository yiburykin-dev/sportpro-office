-- Отметка «ждёт поступления» у резервов и пометки товаров («брак», «не для опта»).
-- Выполнить один раз в Supabase → SQL Editor → Run.
alter table public.sportpro_reserves
  add column if not exists awaiting boolean not null default false;

create table if not exists public.sportpro_marks (
  workspace_id text not null,
  akey text not null,
  article text not null default '',
  name text not null default '',
  kind text not null default 'note' check (kind in ('stop', 'defect', 'note')),
  note text not null default '',
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (workspace_id, akey)
);

alter table public.sportpro_marks enable row level security;

drop policy if exists "sportpro marks member read" on public.sportpro_marks;
drop policy if exists "sportpro marks member insert" on public.sportpro_marks;
drop policy if exists "sportpro marks member update" on public.sportpro_marks;

create policy "sportpro marks member read"
  on public.sportpro_marks for select to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_marks.workspace_id and m.user_id = auth.uid()));

create policy "sportpro marks member insert"
  on public.sportpro_marks for insert to authenticated
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_marks.workspace_id and m.user_id = auth.uid()));

create policy "sportpro marks member update"
  on public.sportpro_marks for update to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_marks.workspace_id and m.user_id = auth.uid()))
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_marks.workspace_id and m.user_id = auth.uid()));
