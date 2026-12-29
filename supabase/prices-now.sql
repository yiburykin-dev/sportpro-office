-- SPORTPRO OFFICE: обновление цен и остатков сразу после обмена 1С и по кнопке «Обновить».
-- Выполнить один раз в Supabase → SQL Editor после prices-sync.sql. Повторный запуск безопасен: цены, журнал и ключ не меняются.
-- Сайт раз в несколько минут спрашивает «пора?». Цены при этом не передаются. Программа отвечает «пора» в трёх случаях:
--   1) 1С закончила обмен с сайтом (через 10 минут и ещё раз через час, чтобы не взять данные на середине обмена);
--   2) в программе нажали «Обновить»;
--   3) последняя сверка была больше суток назад.

create table if not exists public.sportpro_price_state (
  workspace_id text primary key,
  seen_at timestamptz,   -- когда сайт последний раз спрашивал
  site_at timestamptz,   -- когда 1С последний раз обновляла сайт
  tried_at timestamptz,  -- когда программа ответила «пора»
  done_at timestamptz,   -- когда данные пришли и сверены
  asked_at timestamptz   -- когда нажали «Обновить»
);
alter table public.sportpro_price_state enable row level security;
revoke all on public.sportpro_price_state from anon, authenticated;
grant select on public.sportpro_price_state to authenticated;
drop policy if exists "sportpro price state member read" on public.sportpro_price_state;
create policy "sportpro price state member read"
  on public.sportpro_price_state for select to authenticated
  using (exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = sportpro_price_state.workspace_id and m.user_id = auth.uid()));

-- Любая сверка (с изменениями, без них или отклонённая) отмечается здесь сама.
create or replace function public.sportpro_price_done() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.sportpro_price_state as s (workspace_id, done_at, site_at) values (new.workspace_id, now(), new.site_at)
  on conflict (workspace_id) do update set done_at = now(), site_at = coalesce(excluded.site_at, s.site_at);
  return null;
end $$;
revoke all on function public.sportpro_price_done() from public, anon, authenticated;
drop trigger if exists sportpro_price_done on public.sportpro_price_sync;
create trigger sportpro_price_done after insert or update on public.sportpro_price_sync for each row execute function public.sportpro_price_done();

-- Спрашивает только сайт, по своему ключу.
create or replace function public.sportpro_prices_ask(key text, site timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ws text; s public.sportpro_price_state; done timestamptz; why text;
begin
  select k.workspace_id into ws from public.sportpro_sync_keys k where k.hash = encode(sha256(convert_to(coalesce(key, ''), 'UTF8')), 'hex');
  if ws is null then raise exception 'Ключ не подходит' using errcode = '28000'; end if;
  insert into public.sportpro_price_state as t (workspace_id, seen_at, site_at) values (ws, now(), site)
    on conflict (workspace_id) do update set seen_at = now(), site_at = coalesce(excluded.site_at, t.site_at)
    returning * into s;
  done := coalesce(s.done_at, '-infinity');
  why := case
    when s.asked_at > done then 'button'
    when exists (select 1 from unnest(array[interval '10 minutes', interval '60 minutes']) d where now() >= site + d and done < site + d) then 'exchange'
    when done < now() - interval '24 hours' then 'daily' end;
  -- Прошлая отправка не дошла: повторяем не чаще раза в полчаса, если кнопку не нажали заново.
  if why is not null and s.tried_at > done and s.tried_at > now() - interval '30 minutes' and (s.asked_at > s.tried_at) is not true then why := null; end if;
  if why is not null then update public.sportpro_price_state t set tried_at = now() where t.workspace_id = ws; end if;
  return jsonb_build_object('go', why is not null, 'why', why);
end $$;
revoke all on function public.sportpro_prices_ask(text, timestamptz) from public, authenticated;
grant execute on function public.sportpro_prices_ask(text, timestamptz) to anon;

-- Кнопка «Обновить» в программе: любой сотрудник после входа.
create or replace function public.sportpro_prices_request(ws text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s public.sportpro_price_state;
begin
  if not exists (select 1 from public.sportpro_workspace_members m where m.workspace_id = ws and m.user_id = auth.uid()) then
    raise exception 'Нет доступа' using errcode = '42501'; end if;
  insert into public.sportpro_price_state as t (workspace_id, asked_at) values (ws, now())
    on conflict (workspace_id) do update set asked_at = excluded.asked_at
    returning * into s;
  return to_jsonb(s);
end $$;
revoke all on function public.sportpro_prices_request(text) from public, anon;
grant execute on function public.sportpro_prices_request(text) to authenticated;

notify pgrst, 'reload schema';
select 'Готово: кнопка «Обновить» и обновление сразу после обмена 1С включены' as "Результат";
