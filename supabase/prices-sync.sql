-- SPORTPRO OFFICE: автоматический приём цен и остатков с сайта (Битрикс) в таблицу sportpro_prices.
-- Выполнить один раз в Supabase → SQL Editor после kp-prices.sql. Повторный запуск безопасен: данные и ключ сохраняются.
-- Последняя строка покажет секретный ключ. Его вставляют в профиль экспорта «SPORTPRO OFFICE» в Битриксе, больше нигде не хранят.
-- Новый ключ взамен старого: select public.sportpro_prices_new_key('sportpro-main');

-- Товар пропал из выгрузки: строку не удаляем (на неё могут ссылаться КП и резервы), а помечаем.
alter table public.sportpro_prices add column if not exists gone_at timestamptz;

-- Журнал обменов: по нему программа показывает, на какую дату остатки.
create table if not exists public.sportpro_price_sync (
  id bigint generated always as identity primary key,
  workspace_id text not null,
  at timestamptz not null default now(),          -- когда данные изменились
  checked_at timestamptz not null default now(),  -- когда сайт выходил на связь последний раз
  site_at timestamptz,                            -- когда 1С последний раз обновляла сайт
  status text not null,                           -- ok | test | rejected
  total integer not null default 0,
  added integer not null default 0,
  price integer not null default 0,
  stock integer not null default 0,
  gone integer not null default 0,
  note text not null default '',
  alerts jsonb not null default '[]'
);
-- Какие товары появились и пропали: [{ a: артикул, n: название, k: new | gone }]
alter table public.sportpro_price_sync add column if not exists items jsonb not null default '[]';
create index if not exists sportpro_price_sync_ws on public.sportpro_price_sync (workspace_id, id desc);
alter table public.sportpro_price_sync enable row level security;
revoke all on public.sportpro_price_sync from anon, authenticated;
grant select on public.sportpro_price_sync to authenticated;
drop policy if exists "sportpro price sync member read" on public.sportpro_price_sync;
create policy "sportpro price sync member read"
  on public.sportpro_price_sync for select to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_price_sync.workspace_id and m.user_id = auth.uid()));

-- Ключ сайта: храним только отпечаток, сам ключ из базы не прочитать.
create table if not exists public.sportpro_sync_keys (
  workspace_id text primary key,
  hash text not null,
  created_at timestamptz not null default now()
);
alter table public.sportpro_sync_keys enable row level security;
revoke all on public.sportpro_sync_keys from anon, authenticated;

create or replace function public.sportpro_prices_new_key(ws text) returns text
language plpgsql security definer set search_path = '' as $$
declare k text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into public.sportpro_sync_keys (workspace_id, hash) values (ws, encode(sha256(convert_to(k, 'UTF8')), 'hex'))
  on conflict (workspace_id) do update set hash = excluded.hash, created_at = now();
  return k;
end $$;
revoke all on function public.sportpro_prices_new_key(text) from public, anon, authenticated;

-- Ручная загрузка файла в Office снимает пометку «пропал»: товар снова есть.
create or replace function public.sportpro_prices_back() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.gone_at is not null and new.gone_at is not distinct from old.gone_at and new.updated_at is distinct from old.updated_at then new.gone_at := null; end if;
  return new;
end $$;
drop trigger if exists sportpro_prices_back on public.sportpro_prices;
create trigger sportpro_prices_back before update on public.sportpro_prices for each row execute function public.sportpro_prices_back();

/* ---------- разбор строк: те же правила, что у ручной загрузки в index.html (kpBaseBuildRecords) ---------- */
create or replace function public.sportpro_px_key(v text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(translate(upper(translate(coalesce(v, ''), 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя', 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ')),
    'АВЕЁКМНОРСТУХ', 'ABEEKMHOPCTYX'), '[\s\u00A0\u2007\u202F\uFEFF_./-]', '', 'g') $$;

create or replace function public.sportpro_px_num(v text) returns numeric
language sql immutable set search_path = '' as $$
  select case when x ~ '^(\d+\.?\d*|\.\d+)$' then x::numeric end
  from (select regexp_replace(regexp_replace(coalesce(v, ''), '[\s\u00A0\u202F]', '', 'g'), ',', '.') x) t $$;

create or replace function public.sportpro_px_text(v text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(replace(replace(replace(replace(replace(
    regexp_replace(regexp_replace(coalesce(v, ''), '<\s*br\s*/?>|</(p|div|li)>', ' ', 'gi'), '<[^>]*>', '', 'g'),
    '&nbsp;', ' '), '&amp;', '&'), '&quot;', '"'), '&lt;', '<'), '&gt;', '>'), '[\s\u00A0\u202F]+', ' ', 'g')) $$;

-- «120 x 60 x 150 см» → миллиметры
create or replace function public.sportpro_px_dims(v text) returns numeric[]
language sql immutable set search_path = '' as $$
  select case when count(*) >= 2 and count(*) filter (where i <= 3 and n is null) = 0
    then (array_agg(round(n * 10, 1) order by i))[1:3] end
  from (select i, public.sportpro_px_num(regexp_replace(p, '[^\d.,]', '', 'g')) n
    from regexp_split_to_table(regexp_replace(coalesce(v, ''), 'см\.?|мм\.?', '', 'gi'), '[xXхХ×*]') with ordinality s(p, i)) t $$;

/* ---------- приём: вызывает только сайт, по ключу ---------- */
-- payload: { rows: [{ a: артикул, n: название, p: анонс, c: [ОПТ, ОПТ1, ОПТ2, ОПТ3] в USD, q: остаток, d: размеры, w: вес, кг }], site_at, test }
create or replace function public.sportpro_prices_push(key text, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ws text; is_test boolean := coalesce((payload->>'test')::boolean, false); at_site timestamptz := nullif(payload->>'site_at', '')::timestamptz;
  n_new int; n_old int; s_new int; s_old int; c_add int; c_price int; c_stock int; c_card int; c_gone int; why text := ''; al jsonb; it jsonb;
begin
  select k.workspace_id into ws from public.sportpro_sync_keys k where k.hash = encode(sha256(convert_to(coalesce(key, ''), 'UTF8')), 'hex');
  if ws is null then raise exception 'Ключ не подходит' using errcode = '28000'; end if;
  if jsonb_typeof(payload->'rows') is distinct from 'array' then raise exception 'Нет списка товаров'; end if;
  perform pg_advisory_xact_lock(hashtext('sportpro_prices_push' || ws));

  drop table if exists pg_temp.px;
  create temp table px on commit drop as
  with raw as (
    select i, btrim(r->>'a') article, public.sportpro_px_key(btrim(r->>'a')) k, public.sportpro_px_text(r->>'n') as name, public.sportpro_px_text(r->>'p') preview,
      public.sportpro_px_num(r->'c'->>0) opt, public.sportpro_px_num(r->'c'->>1) opt1, public.sportpro_px_num(r->'c'->>2) opt2, public.sportpro_px_num(r->'c'->>3) opt3,
      public.sportpro_px_num(r->>'q') qty, round(public.sportpro_px_num(r->>'w'), 3) weight_kg, public.sportpro_px_dims(r->>'d') d
    from jsonb_array_elements(payload->'rows') with ordinality t(r, i)),
  good as (select *, public.sportpro_px_key(name) nk from raw where k <> '' and coalesce(opt, opt1, opt2, opt3) is not null),
  -- одинаковые артикул и название: берём карточку, где больше остаток
  one as (select distinct on (k, nk) * from good order by k, nk, coalesce(qty, 0) desc, i desc)
  -- Один артикул у разных товаров (DHZ и DHZ Brown): храним отдельно, ключ «артикул~название».
  -- Товар, который уже есть в базе, сохраняет свой ключ, даже если у артикула появился или исчез второй товар: на ключ ссылаются КП, резервы и пометки.
  select case
      when exists (select 1 from public.sportpro_prices o where o.workspace_id = ws and o.akey = k and public.sportpro_px_key(o.name) = nk) then k
      when exists (select 1 from public.sportpro_prices o where o.workspace_id = ws and o.akey = k || '~' || nk) then k || '~' || nk
      when count(*) over (partition by k) = 1 then k else k || '~' || nk end akey,
    article, name, preview, opt, opt1, opt2, opt3, qty, weight_kg, d[1] length_mm, d[2] width_mm, d[3] height_mm from one;
  create unique index on pg_temp.px (akey);

  select count(*), count(*) filter (where qty > 0) into n_new, s_new from pg_temp.px;
  select count(*), count(*) filter (where qty > 0) into n_old, s_old from public.sportpro_prices p where p.workspace_id = ws and p.gone_at is null;

  select count(*) filter (where o.akey is null or o.gone_at is not null),
    count(*) filter (where o.gone_at is null and o.akey is not null and (n.opt, n.opt1, n.opt2, n.opt3) is distinct from (o.opt, o.opt1, o.opt2, o.opt3)),
    count(*) filter (where o.gone_at is null and o.akey is not null and n.qty is distinct from o.qty),
    count(*) filter (where o.gone_at is null and o.akey is not null and (n.article, n.name, n.preview, n.weight_kg, n.length_mm, n.width_mm, n.height_mm)
      is distinct from (o.article, o.name, o.preview, o.weight_kg, o.length_mm, o.width_mm, o.height_mm))
    into c_add, c_price, c_stock, c_card
    from pg_temp.px n left join public.sportpro_prices o on o.workspace_id = ws and o.akey = n.akey;
  select count(*) into c_gone from public.sportpro_prices o where o.workspace_id = ws and o.gone_at is null and not exists (select 1 from pg_temp.px n where n.akey = o.akey);

  select coalesce(jsonb_agg(x), '[]') into it from (
    (select jsonb_build_object('a', n.article, 'n', n.name, 'k', 'new') x from pg_temp.px n
      where not exists (select 1 from public.sportpro_prices o where o.workspace_id = ws and o.akey = n.akey and o.gone_at is null) order by n.article limit 50)
    union all
    (select jsonb_build_object('a', o.article, 'n', o.name, 'k', 'gone') from public.sportpro_prices o
      where o.workspace_id = ws and o.gone_at is null and not exists (select 1 from pg_temp.px n where n.akey = o.akey) order by o.article limit 50)) t;

  -- Что стоит проверить глазами: цена изменилась больше чем на 30% или порядок цен нарушен (ОПТ3 должна быть самой низкой).
  select coalesce(jsonb_agg(x order by x->>'a'), '[]') into al from (
    select jsonb_build_object('a', n.article, 'n', n.name, 'k', case when j.jump then 'jump' else 'order' end,
      'was', case when o.akey is null then null else jsonb_build_array(o.opt, o.opt1, o.opt2, o.opt3) end, 'now', jsonb_build_array(n.opt, n.opt1, n.opt2, n.opt3)) x
    from pg_temp.px n left join public.sportpro_prices o on o.workspace_id = ws and o.akey = n.akey and o.gone_at is null
    cross join lateral (select
      coalesce(bool_or(a.v > 0 and b.v > 0 and abs(b.v - a.v) > 0.3 * a.v), false) jump
      from unnest(array[o.opt, o.opt1, o.opt2, o.opt3]) with ordinality a(v, i) join unnest(array[n.opt, n.opt1, n.opt2, n.opt3]) with ordinality b(v, i) using (i)) j
    where j.jump or ((n.opt < n.opt1 or n.opt1 < n.opt2 or n.opt2 < n.opt3) and (o.akey is null or (n.opt, n.opt1, n.opt2, n.opt3) is distinct from (o.opt, o.opt1, o.opt2, o.opt3)))
    limit 100) t;

  -- Сбой обмена не должен обнулить базу.
  if n_new < 50 then why := format('пришло всего %s товаров', n_new);
  elsif n_new < 0.8 * n_old then why := format('товаров стало %s вместо %s', n_new, n_old);
  elsif s_old >= 50 and s_new < 0.5 * s_old then why := format('в наличии %s товаров вместо %s', s_new, s_old); end if;

  if is_test or why <> '' then
    insert into public.sportpro_price_sync (workspace_id, site_at, status, total, added, price, stock, gone, note, alerts, items)
      values (ws, at_site, case when is_test then 'test' else 'rejected' end, n_new, c_add, c_price, c_stock, c_gone, why, al, it);
  elsif c_add + c_price + c_stock + c_card + c_gone = 0 and exists (select 1 from public.sportpro_price_sync s where s.workspace_id = ws and s.status = 'ok') then
    update public.sportpro_price_sync s set checked_at = now(), site_at = coalesce(at_site, s.site_at)
      where s.id = (select max(z.id) from public.sportpro_price_sync z where z.workspace_id = ws and z.status = 'ok');
  else
    insert into public.sportpro_prices as p (workspace_id, akey, article, name, preview, opt, opt1, opt2, opt3, qty, weight_kg, length_mm, width_mm, height_mm, updated_at, gone_at)
      select ws, n.akey, n.article, n.name, n.preview, n.opt, n.opt1, n.opt2, n.opt3, n.qty, n.weight_kg, n.length_mm, n.width_mm, n.height_mm, now(), null from pg_temp.px n
    on conflict (workspace_id, akey) do update set article = excluded.article, name = excluded.name, preview = excluded.preview, opt = excluded.opt, opt1 = excluded.opt1,
      opt2 = excluded.opt2, opt3 = excluded.opt3, qty = excluded.qty, weight_kg = excluded.weight_kg, length_mm = excluded.length_mm, width_mm = excluded.width_mm,
      height_mm = excluded.height_mm, updated_at = excluded.updated_at, gone_at = null
      where (p.article, p.name, p.preview, p.opt, p.opt1, p.opt2, p.opt3, p.qty, p.weight_kg, p.length_mm, p.width_mm, p.height_mm, p.gone_at) is distinct from
        (excluded.article, excluded.name, excluded.preview, excluded.opt, excluded.opt1, excluded.opt2, excluded.opt3, excluded.qty, excluded.weight_kg, excluded.length_mm, excluded.width_mm, excluded.height_mm, null);
    update public.sportpro_prices o set gone_at = now(), qty = 0, updated_at = now()
      where o.workspace_id = ws and o.gone_at is null and not exists (select 1 from pg_temp.px n where n.akey = o.akey);
    insert into public.sportpro_price_sync (workspace_id, site_at, status, total, added, price, stock, gone, alerts, items)
      values (ws, at_site, 'ok', n_new, c_add, c_price, c_stock, c_gone, al, it);
  end if;
  delete from public.sportpro_price_sync s where s.workspace_id = ws and s.id < (select min(z.id) from (select id from public.sportpro_price_sync where workspace_id = ws order by id desc limit 100) z);
  return jsonb_build_object('status', case when is_test then 'test' when why <> '' then 'rejected' when c_add + c_price + c_stock + c_card + c_gone = 0 then 'same' else 'ok' end,
    'total', n_new, 'added', c_add, 'price', c_price, 'stock', c_stock, 'gone', c_gone, 'note', why, 'alerts', jsonb_array_length(al));
end $$;
revoke all on function public.sportpro_prices_push(text, jsonb) from public, authenticated;
grant execute on function public.sportpro_prices_push(text, jsonb) to anon;

notify pgrst, 'reload schema';

-- Ключ создаётся один раз. Скопируйте его отсюда сразу: второй раз программа его не покажет.
select case when exists (select 1 from public.sportpro_sync_keys where workspace_id = 'sportpro-main')
  then 'Ключ уже создан раньше. Потеряли? Выполните: select public.sportpro_prices_new_key(''sportpro-main'');'
  else public.sportpro_prices_new_key('sportpro-main') end as "Ключ для Битрикса";
