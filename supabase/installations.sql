-- SPORTPRO OFFICE: проекты монтажа в общей базе.
-- Выполнить один раз в Supabase → SQL Editor. Повторный запуск безопасен, проекты не трогает.
-- До этого проекты монтажа хранились только в браузере, где их создали. После запуска программа сама перенесёт их сюда
-- при первом открытии SPORTPRO OFFICE в том браузере.

create table if not exists public.sportpro_installations (
  workspace_id text not null,
  id text not null,
  data jsonb not null,                 -- проект целиком: данные клуба и все строки расходов
  name text not null default '',       -- ниже то, что нужно для выбора расчёта в КП
  city text not null default '',
  contractor text not null default '',
  date_from date,
  total numeric not null default 0,    -- «Общий бюджет»
  archived_at timestamptz,
  deleted_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by text not null default '',
  primary key (workspace_id, id)
);

alter table public.sportpro_installations enable row level security;
revoke all on public.sportpro_installations from anon, authenticated;
grant select, insert, update on public.sportpro_installations to authenticated;

drop policy if exists "sportpro installations member read" on public.sportpro_installations;
drop policy if exists "sportpro installations member insert" on public.sportpro_installations;
drop policy if exists "sportpro installations member update" on public.sportpro_installations;

create policy "sportpro installations member read"
  on public.sportpro_installations for select to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_installations.workspace_id and m.user_id = auth.uid()));

create policy "sportpro installations member insert"
  on public.sportpro_installations for insert to authenticated
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_installations.workspace_id and m.user_id = auth.uid()));

create policy "sportpro installations member update"
  on public.sportpro_installations for update to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_installations.workspace_id and m.user_id = auth.uid()))
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_installations.workspace_id and m.user_id = auth.uid()));

notify pgrst, 'reload schema';
select 'Готово: проекты монтажа теперь общие' as "Результат";
