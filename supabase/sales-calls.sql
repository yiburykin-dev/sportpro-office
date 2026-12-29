-- Скрипт продаж: карточки разговоров и общий набор вопросов.
-- Выполнить один раз в Supabase → SQL Editor → Run. Повторный запуск безопасен: данные не удаляются.

create table if not exists public.sportpro_sales_talks (
  workspace_id text not null,
  id text not null,
  client text not null default '',
  phone text not null default '',
  status text not null default 'Новый',
  next_date date,
  answers jsonb not null default '{}'::jsonb,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_by text not null default '',
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  primary key (workspace_id, id)
);

create table if not exists public.sportpro_sales_script (
  workspace_id text primary key,
  data jsonb not null,
  updated_by text not null default '',
  updated_at timestamptz not null default now()
);

-- Кто и когда записал, решает база, а не часы на компьютере менеджера.
create or replace function public.sportpro_sales_stamp() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is null then return new; end if;
  new.updated_at := clock_timestamp();
  new.updated_by := coalesce(auth.jwt() ->> 'email', '');
  if tg_table_name = 'sportpro_sales_talks' then
    if tg_op = 'INSERT' then
      new.created_by := new.updated_by;
    else
      new.created_by := old.created_by;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists sportpro_sales_talks_stamp on public.sportpro_sales_talks;
create trigger sportpro_sales_talks_stamp before insert or update on public.sportpro_sales_talks
  for each row execute function public.sportpro_sales_stamp();
drop trigger if exists sportpro_sales_script_stamp on public.sportpro_sales_script;
create trigger sportpro_sales_script_stamp before insert or update on public.sportpro_sales_script
  for each row execute function public.sportpro_sales_stamp();

alter table public.sportpro_sales_talks enable row level security;
alter table public.sportpro_sales_script enable row level security;

-- Карточки: читают и правят все сотрудники рабочего пространства.
drop policy if exists "sportpro sales talks member read" on public.sportpro_sales_talks;
drop policy if exists "sportpro sales talks member insert" on public.sportpro_sales_talks;
drop policy if exists "sportpro sales talks member update" on public.sportpro_sales_talks;
create policy "sportpro sales talks member read" on public.sportpro_sales_talks for select to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_sales_talks.workspace_id and m.user_id = auth.uid()));
create policy "sportpro sales talks member insert" on public.sportpro_sales_talks for insert to authenticated
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_sales_talks.workspace_id and m.user_id = auth.uid()));
create policy "sportpro sales talks member update" on public.sportpro_sales_talks for update to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_sales_talks.workspace_id and m.user_id = auth.uid()))
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_sales_talks.workspace_id and m.user_id = auth.uid()));

-- Вопросы: читают все сотрудники, меняет только владелец.
drop policy if exists "sportpro sales script member read" on public.sportpro_sales_script;
drop policy if exists "sportpro sales script owner insert" on public.sportpro_sales_script;
drop policy if exists "sportpro sales script owner update" on public.sportpro_sales_script;
create policy "sportpro sales script member read" on public.sportpro_sales_script for select to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_sales_script.workspace_id and m.user_id = auth.uid()));
create policy "sportpro sales script owner insert" on public.sportpro_sales_script for insert to authenticated
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_sales_script.workspace_id and m.user_id = auth.uid() and m.role = 'owner'));
create policy "sportpro sales script owner update" on public.sportpro_sales_script for update to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_sales_script.workspace_id and m.user_id = auth.uid() and m.role = 'owner'))
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_sales_script.workspace_id and m.user_id = auth.uid() and m.role = 'owner'));

revoke all on public.sportpro_sales_talks, public.sportpro_sales_script from anon, authenticated;
grant select, insert, update on public.sportpro_sales_talks, public.sportpro_sales_script to authenticated;

-- Перенос карточек из прежнего раздела. Старая таблица остаётся нетронутой.
insert into public.sportpro_sales_talks (workspace_id, id, client, phone, status, next_date, answers, created_at, updated_at, deleted_at)
select c.workspace_id, c.id, coalesce(c.record ->> 'name', ''), coalesce(c.record ->> 'contact', ''),
  coalesce(nullif(c.record ->> 'status', ''), 'Новый'),
  case when c.record ->> 'nextContactDate' ~ '^\d{4}-\d{2}-\d{2}$' then (c.record ->> 'nextContactDate')::date end,
  coalesce((select jsonb_object_agg(k.new, jsonb_build_object('t', c.record ->> k.old))
    from (values ('source','src'),('area','area'),('format','type'),('projectType','proj'),('audience','aud'),('budget','sum'),
      ('deadline','open'),('spaceStatus','stage'),('nextStep','step'),('nextContactDate','date'),('comment','_note')) as k(old, new)
    where btrim(coalesce(c.record ->> k.old, '')) <> ''), '{}'::jsonb),
  coalesce(c.updated_at, now()), coalesce(c.updated_at, now()), c.deleted_at
from public.sportpro_sales_clients c
on conflict (workspace_id, id) do nothing;

notify pgrst, 'reload schema';
