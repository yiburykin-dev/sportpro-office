-- SPORTPRO OFFICE: база цен и остатков для коммерческих предложений.
-- Выполнить один раз в Supabase → SQL Editor. Цены в долларах (как в 1С и Битриксе), остаток — общий по всем складам.
-- Таблица закрыта входом: читать и менять могут только участники рабочего пространства (sportpro_workspace_members).

create table if not exists public.sportpro_prices (
  workspace_id text not null,
  akey text not null,            -- нормализованный артикул (латиница, верхний регистр, без пробелов)
  article text not null,
  name text not null default '',
  preview text not null default '',   -- описание (анонс) из карточки товара
  opt numeric,                   -- ОПТ, USD
  opt1 numeric,
  opt2 numeric,
  opt3 numeric,
  qty numeric,                   -- общее количество на всех складах
  weight_kg numeric,
  length_mm numeric,
  width_mm numeric,
  height_mm numeric,
  updated_at timestamptz not null default now(),
  primary key (workspace_id, akey)
);

alter table public.sportpro_prices enable row level security;

drop policy if exists "sportpro prices member read" on public.sportpro_prices;
drop policy if exists "sportpro prices member insert" on public.sportpro_prices;
drop policy if exists "sportpro prices member update" on public.sportpro_prices;

create policy "sportpro prices member read"
  on public.sportpro_prices for select to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_prices.workspace_id and m.user_id = auth.uid()));

create policy "sportpro prices member insert"
  on public.sportpro_prices for insert to authenticated
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_prices.workspace_id and m.user_id = auth.uid()));

create policy "sportpro prices member update"
  on public.sportpro_prices for update to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_prices.workspace_id and m.user_id = auth.uid()))
  with check (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_prices.workspace_id and m.user_id = auth.uid()));
