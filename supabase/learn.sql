-- Обучение: курсы, уроки, тесты, ученики, прогресс. Можно запускать повторно, данные не удаляются.
-- Если запускаете этот файл заново, после него обязательно запустите learn-2.sql: там более новые версии функций.
-- Ученик не обязан быть участником рабочего пространства: он видит только назначенные ему курсы и не видит прайс, КП и резервы.
-- Порядок уроков и проверка тестов выполняются здесь, в базе. Закрытый урок и правильные ответы в браузер ученика не попадают.

create table if not exists public.sportpro_lms_courses (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  title text not null default '',
  descr text not null default '',
  published boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Строки курса по порядку: block — заголовок блока, lesson — урок, test — тест.
create table if not exists public.sportpro_lms_items (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.sportpro_lms_courses(id) on delete cascade,
  pos integer not null default 0,
  kind text not null check (kind in ('block', 'lesson', 'test')),
  title text not null default '',
  body jsonb not null default '[]'::jsonb,
  pass integer not null default 80 check (pass between 1 and 100),
  tries integer not null default 3 check (tries >= 0),
  min_min integer not null default 0 check (min_min >= 0),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists sportpro_lms_items_course_idx on public.sportpro_lms_items (course_id, pos);

create table if not exists public.sportpro_lms_students (
  workspace_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  name text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table if not exists public.sportpro_lms_enroll (
  course_id uuid not null references public.sportpro_lms_courses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (course_id, user_id)
);

create table if not exists public.sportpro_lms_progress (
  item_id uuid not null references public.sportpro_lms_items(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.sportpro_lms_courses(id) on delete cascade,
  opened_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  seconds integer not null default 0,
  done_at timestamptz,
  extra integer not null default 0,
  done_by text not null default '',
  primary key (item_id, user_id)
);

create table if not exists public.sportpro_lms_attempts (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.sportpro_lms_items(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  course_id uuid not null references public.sportpro_lms_courses(id) on delete cascade,
  at timestamptz not null default now(),
  score integer not null,
  passed boolean not null,
  detail jsonb not null default '[]'::jsonb
);
create index if not exists sportpro_lms_attempts_idx on public.sportpro_lms_attempts (item_id, user_id, at);

-- ---------- кто есть кто ----------
create or replace function public.sportpro_lms_admin(ws text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sportpro_workspace_members m
    where m.workspace_id = ws and m.user_id = auth.uid() and m.role = 'owner');
$$;

create or replace function public.sportpro_lms_course_admin(course uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sportpro_lms_courses c
    where c.id = course and public.sportpro_lms_admin(c.workspace_id));
$$;

create or replace function public.sportpro_lms_enrolled(course uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sportpro_lms_courses c
    join public.sportpro_lms_enroll e on e.course_id = c.id and e.user_id = auth.uid()
    join public.sportpro_lms_students s on s.workspace_id = c.workspace_id and s.user_id = e.user_id and s.active
    where c.id = course and c.published and c.deleted_at is null);
$$;

-- Урок открыт, если пройден сам или пройдено всё, что стоит перед ним.
create or replace function public.sportpro_lms_unlocked(item uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sportpro_lms_items i
    where i.id = item and i.deleted_at is null and i.kind <> 'block'
      and public.sportpro_lms_enrolled(i.course_id)
      and (exists (select 1 from public.sportpro_lms_progress p
             where p.item_id = i.id and p.user_id = auth.uid() and p.done_at is not null)
        or not exists (
          select 1 from public.sportpro_lms_items b
          where b.course_id = i.course_id and b.deleted_at is null and b.kind <> 'block'
            and (b.pos, b.id) < (i.pos, i.id)
            and not exists (select 1 from public.sportpro_lms_progress p
              where p.item_id = b.id and p.user_id = auth.uid() and p.done_at is not null))));
$$;

-- Файлы лежат по пути <курс>/<урок>/<файл>: урок закрыт, значит, и его фото с видео закрыты.
create or replace function public.sportpro_lms_file(path text, writing boolean)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare c text := split_part(path, '/', 1); i text := split_part(path, '/', 2);
  re constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if c !~ re or i !~ re then return false; end if;
  if public.sportpro_lms_course_admin(c::uuid) then return true; end if;
  if writing then return false; end if;
  return exists (select 1 from public.sportpro_lms_items x where x.id = i::uuid and x.course_id = c::uuid)
    and public.sportpro_lms_unlocked(i::uuid);
end $$;

-- ---------- для ученика ----------
create or replace function public.sportpro_lms_home(ws text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'admin', public.sportpro_lms_admin(ws),
    'member', exists (select 1 from public.sportpro_workspace_members m where m.workspace_id = ws and m.user_id = auth.uid()),
    'name', coalesce((select s.name from public.sportpro_lms_students s where s.workspace_id = ws and s.user_id = auth.uid()), ''),
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'descr', c.descr, 'items', (
          select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title,
            'state', case when i.kind = 'block' then '' when p.done_at is not null then 'done'
              when public.sportpro_lms_unlocked(i.id) then 'open' else 'locked' end) order by i.pos, i.id), '[]'::jsonb)
          from public.sportpro_lms_items i
          left join public.sportpro_lms_progress p on p.item_id = i.id and p.user_id = auth.uid()
          where i.course_id = c.id and i.deleted_at is null)) order by e.created_at, c.title)
      from public.sportpro_lms_courses c
      join public.sportpro_lms_enroll e on e.course_id = c.id and e.user_id = auth.uid()
      where c.workspace_id = ws and public.sportpro_lms_enrolled(c.id)), '[]'::jsonb));
$$;

create or replace function public.sportpro_lms_open(item uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.sportpro_lms_items; p public.sportpro_lms_progress; n integer; a public.sportpro_lms_attempts; b jsonb;
begin
  if not public.sportpro_lms_unlocked(item) then raise exception 'Урок ещё закрыт: сначала пройдите предыдущий'; end if;
  select * into i from public.sportpro_lms_items where id = item;
  insert into public.sportpro_lms_progress (item_id, user_id, course_id) values (item, auth.uid(), i.course_id)
    on conflict (item_id, user_id) do update set seen_at = now() returning * into p;
  b := i.body;
  if i.kind = 'test' then
    select count(*) into n from public.sportpro_lms_attempts t where t.item_id = item and t.user_id = auth.uid();
    select * into a from public.sportpro_lms_attempts t where t.item_id = item and t.user_id = auth.uid() order by t.at desc limit 1;
    -- Правильные ответы уходят в браузер только после сдачи.
    if p.done_at is null then
      select coalesce(jsonb_agg(q.v - 'opts' || jsonb_build_object(
          'multi', (select count(*) > 1 from jsonb_array_elements(q.v->'opts') o where (o->>'ok')::boolean),
          'opts', (select jsonb_agg(o - 'ok') from jsonb_array_elements(q.v->'opts') o)) order by q.n), '[]'::jsonb)
        into b from jsonb_array_elements(i.body) with ordinality q(v, n);
    end if;
  end if;
  return jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title, 'body', b, 'pass', i.pass, 'min_min', i.min_min,
    'seconds', p.seconds, 'done', p.done_at is not null, 'tries', i.tries, 'used', coalesce(n, 0),
    'left', case when i.tries = 0 then null else greatest(0, i.tries + p.extra - coalesce(n, 0)) end,
    'last', case when a.id is null then null else jsonb_build_object('at', a.at, 'score', a.score, 'passed', a.passed, 'detail', a.detail) end);
end $$;

-- Время на уроке: засчитываем не больше минуты за один сигнал, чтобы забытая вкладка не накрутила часы.
create or replace function public.sportpro_lms_ping(item uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare s integer;
begin
  if not public.sportpro_lms_unlocked(item) then return 0; end if;
  update public.sportpro_lms_progress p
    set seconds = p.seconds + least(60, greatest(0, extract(epoch from now() - p.seen_at)))::integer, seen_at = now()
    where p.item_id = item and p.user_id = auth.uid() returning p.seconds into s;
  return coalesce(s, 0);
end $$;

create or replace function public.sportpro_lms_done(item uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare i public.sportpro_lms_items; s integer;
begin
  if not public.sportpro_lms_unlocked(item) then raise exception 'Урок ещё закрыт: сначала пройдите предыдущий'; end if;
  select * into i from public.sportpro_lms_items where id = item;
  if i.kind <> 'lesson' then raise exception 'Тест нужно сдать'; end if;
  s := public.sportpro_lms_ping(item);
  if not exists (select 1 from public.sportpro_lms_progress p where p.item_id = item and p.user_id = auth.uid()) then
    raise exception 'Сначала откройте урок'; end if;
  if s < i.min_min * 60 and not exists (select 1 from public.sportpro_lms_progress p
      where p.item_id = item and p.user_id = auth.uid() and p.done_at is not null) then
    raise exception 'На урок отведено не меньше % мин.', i.min_min; end if;
  update public.sportpro_lms_progress p set done_at = coalesce(p.done_at, now()) where p.item_id = item and p.user_id = auth.uid();
  return true;
end $$;

-- answers: {"id вопроса": ["id варианта", ...]}. Вопрос засчитан, если отмечены все верные варианты и ни одного лишнего.
create or replace function public.sportpro_lms_submit(item uuid, answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.sportpro_lms_items; p public.sportpro_lms_progress; n integer; q jsonb; good integer := 0; total integer := 0;
  ok boolean; det jsonb := '[]'::jsonb; sc integer; ps boolean;
begin
  if not public.sportpro_lms_unlocked(item) then raise exception 'Тест ещё закрыт: сначала пройдите предыдущий урок'; end if;
  select * into i from public.sportpro_lms_items where id = item;
  if i.kind <> 'test' then raise exception 'Это не тест'; end if;
  perform public.sportpro_lms_ping(item);
  select * into p from public.sportpro_lms_progress where item_id = item and user_id = auth.uid() for update;
  if p.item_id is null then raise exception 'Сначала откройте тест'; end if;
  if p.done_at is not null then raise exception 'Тест уже сдан'; end if;
  select count(*) into n from public.sportpro_lms_attempts t where t.item_id = item and t.user_id = auth.uid();
  if i.tries > 0 and n >= i.tries + p.extra then raise exception 'Попытки закончились, обратитесь к администратору'; end if;
  for q in select * from jsonb_array_elements(i.body) loop
    total := total + 1;
    select not exists (select 1 from jsonb_array_elements(q->'opts') o
      where coalesce((o->>'ok')::boolean, false) <> coalesce((answers->(q->>'id')) ? (o->>'id'), false)) into ok;
    if ok then good := good + 1; end if;
    det := det || jsonb_build_array(jsonb_build_object('id', q->>'id', 'q', q->>'q', 'ok', ok, 'a',
      (select coalesce(jsonb_agg(o->>'t'), '[]'::jsonb) from jsonb_array_elements(q->'opts') o where (answers->(q->>'id')) ? (o->>'id'))));
  end loop;
  if total = 0 then raise exception 'В тесте нет вопросов'; end if;
  sc := floor(100.0 * good / total); ps := sc >= i.pass;
  insert into public.sportpro_lms_attempts (item_id, user_id, course_id, score, passed, detail)
    values (item, auth.uid(), i.course_id, sc, ps, det);
  if ps then update public.sportpro_lms_progress x set done_at = now() where x.item_id = item and x.user_id = auth.uid(); end if;
  return jsonb_build_object('score', sc, 'passed', ps, 'good', good, 'total', total,
    'left', case when i.tries = 0 then null else greatest(0, i.tries + p.extra - n - 1) end);
end $$;

-- ---------- для администратора ----------
create or replace function public.sportpro_lms_add_student(ws text, mail text, fio text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid; m text := lower(btrim(mail));
begin
  if not public.sportpro_lms_admin(ws) then raise exception 'Добавлять учеников может только владелец'; end if;
  select x.id into u from auth.users x where lower(x.email) = m limit 1;
  if u is null then raise exception 'Нет входа с адресом %. Сначала создайте пользователя в Supabase: Authentication, Add user', m; end if;
  insert into public.sportpro_lms_students (workspace_id, user_id, email, name) values (ws, u, m, btrim(fio))
    on conflict (workspace_id, user_id) do update set email = excluded.email, active = true,
      name = case when excluded.name = '' then public.sportpro_lms_students.name else excluded.name end;
  return u;
end $$;

-- Сотрудники Office, которых ещё нет среди учеников: подсказка при добавлении.
create or replace function public.sportpro_lms_staff(ws text)
returns setof text language sql stable security definer set search_path = '' as $$
  select u.email::text from public.sportpro_workspace_members m join auth.users u on u.id = m.user_id
  where m.workspace_id = ws and public.sportpro_lms_admin(ws)
    and not exists (select 1 from public.sportpro_lms_students s where s.workspace_id = ws and s.user_id = m.user_id and s.active)
  order by 1;
$$;

-- act: pass — засчитать вручную, tries — дать попытки ещё раз, reset — пройти заново.
create or replace function public.sportpro_lms_fix(item uuid, who uuid, act text)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.sportpro_lms_items; mail text;
begin
  select * into i from public.sportpro_lms_items where id = item;
  if i.id is null or i.kind = 'block' or not public.sportpro_lms_course_admin(i.course_id) then raise exception 'Нет доступа'; end if;
  if not exists (select 1 from public.sportpro_lms_enroll e where e.course_id = i.course_id and e.user_id = who) then
    raise exception 'Курс этому ученику не назначен'; end if;
  select u.email into mail from auth.users u where u.id = auth.uid();
  insert into public.sportpro_lms_progress (item_id, user_id, course_id) values (item, who, i.course_id) on conflict do nothing;
  if act = 'pass' then
    update public.sportpro_lms_progress p set done_at = coalesce(p.done_at, now()), done_by = coalesce(mail, '') where p.item_id = item and p.user_id = who;
  elsif act = 'tries' then
    update public.sportpro_lms_progress p set extra = (select count(*) from public.sportpro_lms_attempts t where t.item_id = item and t.user_id = who)
      where p.item_id = item and p.user_id = who;
  elsif act = 'reset' then
    update public.sportpro_lms_progress p set done_at = null, done_by = '', seconds = 0,
      extra = (select count(*) from public.sportpro_lms_attempts t where t.item_id = item and t.user_id = who)
      where p.item_id = item and p.user_id = who;
  else raise exception 'Неизвестное действие'; end if;
end $$;

-- ---------- права ----------
do $$ declare t text; begin
  foreach t in array array['courses', 'items', 'students', 'enroll', 'progress', 'attempts'] loop
    execute format('alter table public.sportpro_lms_%s enable row level security', t);
    execute format('revoke all on public.sportpro_lms_%s from anon, authenticated', t);
    execute format('drop policy if exists "sportpro lms admin" on public.sportpro_lms_%s', t);
  end loop;
end $$;
-- Напрямую с таблицами работает только владелец. Ученик получает данные через функции выше.
grant select, insert, update on public.sportpro_lms_courses, public.sportpro_lms_items to authenticated;
grant select, update on public.sportpro_lms_students to authenticated;
grant select, insert, delete on public.sportpro_lms_enroll to authenticated;
grant select on public.sportpro_lms_progress, public.sportpro_lms_attempts to authenticated;

create policy "sportpro lms admin" on public.sportpro_lms_courses for all to authenticated
  using (public.sportpro_lms_admin(workspace_id)) with check (public.sportpro_lms_admin(workspace_id));
create policy "sportpro lms admin" on public.sportpro_lms_students for all to authenticated
  using (public.sportpro_lms_admin(workspace_id)) with check (public.sportpro_lms_admin(workspace_id));
create policy "sportpro lms admin" on public.sportpro_lms_items for all to authenticated
  using (public.sportpro_lms_course_admin(course_id)) with check (public.sportpro_lms_course_admin(course_id));
create policy "sportpro lms admin" on public.sportpro_lms_enroll for all to authenticated
  using (public.sportpro_lms_course_admin(course_id)) with check (public.sportpro_lms_course_admin(course_id));
create policy "sportpro lms admin" on public.sportpro_lms_progress for select to authenticated
  using (public.sportpro_lms_course_admin(course_id));
create policy "sportpro lms admin" on public.sportpro_lms_attempts for select to authenticated
  using (public.sportpro_lms_course_admin(course_id));

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'sportpro\_lms\_%' loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------- файлы уроков: закрытое хранилище ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('learn', 'learn', false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "sportpro learn read" on storage.objects;
drop policy if exists "sportpro learn insert" on storage.objects;
drop policy if exists "sportpro learn delete" on storage.objects;
create policy "sportpro learn read" on storage.objects for select to authenticated
  using (bucket_id = 'learn' and public.sportpro_lms_file(name, false));
create policy "sportpro learn insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'learn' and public.sportpro_lms_file(name, true));
create policy "sportpro learn delete" on storage.objects for delete to authenticated
  using (bucket_id = 'learn' and public.sportpro_lms_file(name, true));

notify pgrst, 'reload schema';
