-- Обучение, часть 2: группы, сроки, новые виды вопросов, проверка ответов, сертификаты.
-- Запускать после learn.sql. Можно повторно: курсы, ученики и прогресс не удаляются.

-- ---------- новые поля ----------
alter table public.sportpro_lms_courses add column if not exists cert boolean not null default true;
alter table public.sportpro_lms_items add column if not exists take integer not null default 0;
alter table public.sportpro_lms_enroll add column if not exists due date;
alter table public.sportpro_lms_progress add column if not exists draw jsonb;
alter table public.sportpro_lms_attempts add column if not exists status text not null default 'done';
alter table public.sportpro_lms_attempts add column if not exists reviewed_by text not null default '';
alter table public.sportpro_lms_attempts add column if not exists reviewed_at timestamptz;

-- ---------- группы ----------
create table if not exists public.sportpro_lms_groups (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  name text not null default '',
  auto boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.sportpro_lms_group_members (
  group_id uuid not null references public.sportpro_lms_groups(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (group_id, user_id)
);
create table if not exists public.sportpro_lms_group_courses (
  group_id uuid not null references public.sportpro_lms_groups(id) on delete cascade,
  course_id uuid not null references public.sportpro_lms_courses(id) on delete cascade,
  days integer check (days is null or days between 1 and 999),
  created_at timestamptz not null default now(),
  primary key (group_id, course_id)
);

-- ---------- сертификаты: номер не повторяется, отозванный остаётся в реестре ----------
create table if not exists public.sportpro_lms_certs (
  id uuid primary key default gen_random_uuid(),
  workspace_id text not null,
  num integer not null,
  course_id uuid not null references public.sportpro_lms_courses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default '',
  title text not null default '',
  score integer,
  at timestamptz not null default now(),
  revoked_at timestamptz,
  unique (workspace_id, num)
);
create unique index if not exists sportpro_lms_certs_live on public.sportpro_lms_certs (course_id, user_id) where revoked_at is null;

-- Кому какой курс доступен: назначен лично или через группу. Личный срок важнее группового.
create or replace view public.sportpro_lms_access with (security_invoker = true) as
  select x.course_id, x.user_id, min(x.since) as since, coalesce(min(x.own), min(x.grp)) as due, bool_or(x.direct) as direct
  from (
    select e.course_id, e.user_id, e.created_at as since, e.due as own, null::date as grp, true as direct
      from public.sportpro_lms_enroll e
    union all
    select gc.course_id, gm.user_id, greatest(gc.created_at, gm.created_at), null::date,
        (greatest(gc.created_at, gm.created_at) at time zone 'Asia/Almaty')::date + gc.days, false
      from public.sportpro_lms_group_courses gc join public.sportpro_lms_group_members gm on gm.group_id = gc.group_id
  ) x group by x.course_id, x.user_id;

-- ---------- внутренние функции (снаружи не вызываются) ----------
-- Сколько уроков и тестов осталось. null, если курс пустой.
create or replace function public.sportpro_lmsx_left(course uuid, who uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select case when count(*) = 0 then null else count(*) filter (where p.done_at is null)::integer end
  from public.sportpro_lms_items i
  left join public.sportpro_lms_progress p on p.item_id = i.id and p.user_id = who
  where i.course_id = course and i.deleted_at is null and i.kind <> 'block';
$$;

-- Курс пройден целиком: выдаём сертификат, если он включён и ещё не выдан.
create or replace function public.sportpro_lmsx_finish(course uuid, who uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.sportpro_lms_courses;
begin
  select * into c from public.sportpro_lms_courses where id = course;
  if c.id is null or not c.cert or public.sportpro_lmsx_left(course, who) is distinct from 0 then return; end if;
  perform pg_advisory_xact_lock(hashtext('sportpro_lms_certs' || c.workspace_id));
  if exists (select 1 from public.sportpro_lms_certs t where t.course_id = course and t.user_id = who and t.revoked_at is null) then return; end if;
  insert into public.sportpro_lms_certs (workspace_id, num, course_id, user_id, name, title, score)
  select c.workspace_id, coalesce((select max(t.num) from public.sportpro_lms_certs t where t.workspace_id = c.workspace_id), 0) + 1, course, who,
    coalesce((select s.name from public.sportpro_lms_students s where s.workspace_id = c.workspace_id and s.user_id = who), ''), c.title,
    (select round(avg(b.best))::integer from (
      select max(a.score) as best from public.sportpro_lms_attempts a
      join public.sportpro_lms_items i on i.id = a.item_id and i.deleted_at is null
      where a.course_id = course and a.user_id = who and a.passed group by a.item_id) b);
end $$;

-- Вопрос в том виде, в каком его можно отдать ученику: без верных ответов, эталона и пояснения.
create or replace function public.sportpro_lmsx_question(q jsonb)
returns jsonb language sql volatile set search_path = '' as $$
  select case coalesce(q->>'type', 'choice')
    when 'match' then q - 'pairs' - 'note' - 'opts' || jsonb_build_object(
      'left', (select jsonb_agg(jsonb_build_object('id', p.v->>'id', 't', p.v->>'a') order by p.n) from jsonb_array_elements(q->'pairs') with ordinality p(v, n)),
      'right', (select jsonb_agg(z.b order by random()) from (select distinct p->>'b' as b from jsonb_array_elements(q->'pairs') p) z))
    when 'order' then q - 'note' || jsonb_build_object(
      'opts', (select jsonb_agg(o order by random()) from jsonb_array_elements(q->'opts') o))
    when 'open' then q - 'note' - 'key' - 'opts'
    else q - 'note' || jsonb_build_object(
      'multi', (select count(*) > 1 from jsonb_array_elements(q->'opts') o where (o->>'ok')::boolean),
      'opts', (select jsonb_agg(o - 'ok') from jsonb_array_elements(q->'opts') o)) end;
$$;

-- Новый сотрудник Office сам становится учеником и попадает в группы с отметкой auto.
-- Удалённому из Office доступ к обучению закрывается. Ошибка здесь не должна мешать разделу «Доступ».
create or replace function public.sportpro_lmsx_staff()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    if tg_op = 'DELETE' then
      update public.sportpro_lms_students s set active = false where s.workspace_id = old.workspace_id and s.user_id = old.user_id;
    elsif new.role <> 'owner' then
      insert into public.sportpro_lms_students (workspace_id, user_id, email)
        select new.workspace_id, u.id, lower(u.email) from auth.users u where u.id = new.user_id and u.email is not null
        on conflict (workspace_id, user_id) do update set active = true;
      insert into public.sportpro_lms_group_members (group_id, user_id)
        select g.id, new.user_id from public.sportpro_lms_groups g
        join public.sportpro_lms_students s on s.workspace_id = g.workspace_id and s.user_id = new.user_id
        where g.workspace_id = new.workspace_id and g.auto on conflict do nothing;
    end if;
  exception when others then raise warning 'Обучение: %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists sportpro_lms_staff_sync on public.sportpro_workspace_members;
create trigger sportpro_lms_staff_sync after insert or delete on public.sportpro_workspace_members
  for each row execute function public.sportpro_lmsx_staff();

-- ---------- для ученика ----------
create or replace function public.sportpro_lms_enrolled(course uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.sportpro_lms_courses c
    join public.sportpro_lms_access e on e.course_id = c.id and e.user_id = auth.uid()
    join public.sportpro_lms_students s on s.workspace_id = c.workspace_id and s.user_id = e.user_id and s.active
    where c.id = course and c.published and c.deleted_at is null);
$$;

create or replace function public.sportpro_lms_home(ws text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'v', 2,
    'today', (now() at time zone 'Asia/Almaty')::date,
    'admin', public.sportpro_lms_admin(ws),
    'member', exists (select 1 from public.sportpro_workspace_members m where m.workspace_id = ws and m.user_id = auth.uid()),
    'name', coalesce((select s.name from public.sportpro_lms_students s where s.workspace_id = ws and s.user_id = auth.uid()), ''),
    'check', case when public.sportpro_lms_admin(ws) then (select count(*) from public.sportpro_lms_attempts a
      join public.sportpro_lms_courses c on c.id = a.course_id and c.workspace_id = ws and c.deleted_at is null where a.status = 'wait') else 0 end,
    'courses', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'descr', c.descr, 'due', e.due,
          'cert', (select jsonb_build_object('num', t.num, 'at', t.at, 'title', t.title, 'score', t.score, 'name', coalesce(nullif(t.name, ''), nullif(s.name, ''), s.email))
            from public.sportpro_lms_certs t join public.sportpro_lms_students s on s.workspace_id = ws and s.user_id = t.user_id
            where t.course_id = c.id and t.user_id = auth.uid() and t.revoked_at is null),
          'items', (
          select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title,
            'state', case when i.kind = 'block' then '' when p.done_at is not null then 'done'
              when public.sportpro_lms_unlocked(i.id) then 'open' else 'locked' end) order by i.pos, i.id), '[]'::jsonb)
          from public.sportpro_lms_items i
          left join public.sportpro_lms_progress p on p.item_id = i.id and p.user_id = auth.uid()
          where i.course_id = c.id and i.deleted_at is null)) order by e.due nulls last, e.since, c.title)
      from public.sportpro_lms_courses c
      join public.sportpro_lms_access e on e.course_id = c.id and e.user_id = auth.uid()
      where c.workspace_id = ws and public.sportpro_lms_enrolled(c.id)), '[]'::jsonb));
$$;

-- Счётчик для меню Office: сколько курсов не пройдено, сколько просрочено, сколько ответов ждут проверки.
create or replace function public.sportpro_lms_badge(ws text)
returns jsonb language sql stable security definer set search_path = '' as $$
  with mine as (
    select e.due from public.sportpro_lms_access e join public.sportpro_lms_courses c on c.id = e.course_id
    where e.user_id = auth.uid() and c.workspace_id = ws and public.sportpro_lms_enrolled(c.id) and public.sportpro_lmsx_left(c.id, auth.uid()) > 0)
  select jsonb_build_object('todo', (select count(*) from mine),
    'late', (select count(*) from mine where due < (now() at time zone 'Asia/Almaty')::date),
    'check', case when public.sportpro_lms_admin(ws) then (select count(*) from public.sportpro_lms_attempts a
      join public.sportpro_lms_courses c on c.id = a.course_id and c.workspace_id = ws and c.deleted_at is null where a.status = 'wait') else 0 end);
$$;

create or replace function public.sportpro_lms_open(item uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.sportpro_lms_items; p public.sportpro_lms_progress; n integer; a public.sportpro_lms_attempts; b jsonb; sz integer;
begin
  if not public.sportpro_lms_unlocked(item) then raise exception 'Урок ещё закрыт: сначала пройдите предыдущий'; end if;
  select * into i from public.sportpro_lms_items where id = item;
  insert into public.sportpro_lms_progress (item_id, user_id, course_id) values (item, auth.uid(), i.course_id)
    on conflict (item_id, user_id) do update set seen_at = now() returning * into p;
  b := i.body;
  if i.kind = 'test' then
    select count(*) into n from public.sportpro_lms_attempts t where t.item_id = item and t.user_id = auth.uid();
    select * into a from public.sportpro_lms_attempts t where t.item_id = item and t.user_id = auth.uid() order by t.at desc limit 1;
    sz := jsonb_array_length(i.body);
    if p.done_at is not null then
      -- После сдачи показываем верные ответы, но только на свои вопросы, а не на весь банк.
      -- Эталон для проверяющего не показываем никогда.
      select coalesce(jsonb_agg(q.v - 'key' order by q.n), '[]'::jsonb) into b from jsonb_array_elements(i.body) with ordinality q(v, n)
        where i.take = 0 or i.take >= sz or (a.passed and exists (select 1 from jsonb_array_elements(a.detail) d where d->>'id' = q.v->>'id'));
    elsif a.status = 'wait' then
      b := '[]'::jsonb;
    else
      if i.take > 0 and i.take < sz then
        -- Набор вопросов закрепляем за попыткой: обновление страницы не даёт вытянуть вопросы полегче.
        if p.draw is null or jsonb_array_length(p.draw) <> i.take
          or exists (select 1 from jsonb_array_elements_text(p.draw) d where not exists (select 1 from jsonb_array_elements(i.body) q where q->>'id' = d)) then
          select jsonb_agg(z.id) into p.draw from (select q->>'id' as id from jsonb_array_elements(i.body) q order by random() limit i.take) z;
          update public.sportpro_lms_progress x set draw = p.draw where x.item_id = item and x.user_id = auth.uid();
        end if;
      else p.draw := null; end if;
      select coalesce(jsonb_agg(public.sportpro_lmsx_question(q.v) order by q.n), '[]'::jsonb) into b
        from jsonb_array_elements(i.body) with ordinality q(v, n) where p.draw is null or p.draw ? (q.v->>'id');
    end if;
  end if;
  return jsonb_build_object('id', i.id, 'kind', i.kind, 'title', i.title, 'body', b, 'pass', i.pass, 'min_min', i.min_min,
    'seconds', p.seconds, 'done', p.done_at is not null, 'tries', i.tries, 'used', coalesce(n, 0),
    'left', case when i.tries = 0 then null else greatest(0, i.tries + p.extra - coalesce(n, 0)) end,
    'last', case when a.id is null then null else jsonb_build_object('at', a.at, 'score', a.score, 'passed', a.passed, 'status', a.status, 'detail', a.detail) end);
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
  perform public.sportpro_lmsx_finish(i.course_id, auth.uid());
  return true;
end $$;

-- answers по виду вопроса: выбор — ["id", ...], сопоставление — {"id слева": "текст справа"}, порядок — ["id", ...], открытый — "текст".
-- Открытые ответы проверяет администратор. До проверки тест не сдан, следующий урок закрыт.
create or replace function public.sportpro_lms_submit(item uuid, answers jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare i public.sportpro_lms_items; p public.sportpro_lms_progress; n integer; q jsonb; x jsonb; ty text; good integer := 0; hand integer := 0; total integer := 0;
  ok boolean; ans jsonb; det jsonb := '[]'::jsonb; sc integer; ps boolean; st text := 'done';
begin
  if not public.sportpro_lms_unlocked(item) then raise exception 'Тест ещё закрыт: сначала пройдите предыдущий урок'; end if;
  select * into i from public.sportpro_lms_items where id = item;
  if i.kind <> 'test' then raise exception 'Это не тест'; end if;
  perform public.sportpro_lms_ping(item);
  select * into p from public.sportpro_lms_progress where item_id = item and user_id = auth.uid() for update;
  if p.item_id is null then raise exception 'Сначала откройте тест'; end if;
  if p.done_at is not null then raise exception 'Тест уже сдан'; end if;
  if exists (select 1 from public.sportpro_lms_attempts t where t.item_id = item and t.user_id = auth.uid() and t.status = 'wait') then
    raise exception 'Ваши ответы ещё на проверке'; end if;
  select count(*) into n from public.sportpro_lms_attempts t where t.item_id = item and t.user_id = auth.uid();
  if i.tries > 0 and n >= i.tries + p.extra then raise exception 'Попытки закончились, обратитесь к администратору'; end if;
  if i.take > 0 and i.take < jsonb_array_length(i.body) and p.draw is null then raise exception 'Тест изменился. Обновите страницу'; end if;
  for q in select * from jsonb_array_elements(i.body) loop
    if i.take > 0 and i.take < jsonb_array_length(i.body) and not p.draw ? (q->>'id') then continue; end if;
    total := total + 1; ty := coalesce(q->>'type', 'choice'); x := answers->(q->>'id');
    if ty = 'match' then
      select coalesce(bool_and(coalesce(x->>(o->>'id'), '') = o->>'b'), false),
        jsonb_agg((o->>'a') || ' → ' || coalesce(nullif(x->>(o->>'id'), ''), 'нет ответа')) into ok, ans from jsonb_array_elements(q->'pairs') o;
    elsif ty = 'order' then
      select coalesce(jsonb_agg(o.v->'id' order by o.n) = x, false) into ok from jsonb_array_elements(q->'opts') with ordinality o(v, n);
      select coalesce(jsonb_agg(o->>'t' order by z.n), '[]'::jsonb) into ans
        from jsonb_array_elements_text(case when jsonb_typeof(x) = 'array' then x else '[]'::jsonb end) with ordinality z(id, n) join jsonb_array_elements(q->'opts') o on o->>'id' = z.id;
    elsif ty = 'open' then
      ans := to_jsonb(array[left(btrim(coalesce(answers->>(q->>'id'), '')), 5000)]);
      ok := case when ans->>0 = '' then false end;
    else
      select not exists (select 1 from jsonb_array_elements(q->'opts') o
        where coalesce((o->>'ok')::boolean, false) <> coalesce(x ? (o->>'id'), false)) into ok;
      select coalesce(jsonb_agg(o->>'t'), '[]'::jsonb) into ans from jsonb_array_elements(q->'opts') o where x ? (o->>'id');
    end if;
    if ok then good := good + 1; elsif ok is null then hand := hand + 1; end if;
    det := det || jsonb_build_array(jsonb_build_object('id', q->>'id', 'type', ty, 'q', q->>'q', 'ok', ok, 'a', ans));
  end loop;
  if total = 0 then raise exception 'В тесте нет вопросов'; end if;
  sc := floor(100.0 * good / total); ps := sc >= i.pass;
  -- На проверку отправляем, только если от неё зависит результат.
  if hand > 0 then
    if floor(100.0 * (good + hand) / total) >= i.pass then st := 'wait'; ps := false; end if;
  end if;
  insert into public.sportpro_lms_attempts (item_id, user_id, course_id, score, passed, detail, status)
    values (item, auth.uid(), i.course_id, sc, ps, det, st);
  update public.sportpro_lms_progress z set draw = null, done_at = case when ps then now() end where z.item_id = item and z.user_id = auth.uid();
  if ps then perform public.sportpro_lmsx_finish(i.course_id, auth.uid()); end if;
  return jsonb_build_object('score', sc, 'passed', ps, 'good', good, 'total', total, 'status', st,
    'left', case when i.tries = 0 then null else greatest(0, i.tries + p.extra - n - 1) end);
end $$;

-- ---------- для администратора ----------
-- marks: {"id вопроса": {"ok": true, "c": "комментарий"}} на каждый открытый ответ.
create or replace function public.sportpro_lms_review(attempt uuid, marks jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.sportpro_lms_attempts; i public.sportpro_lms_items; d jsonb; m jsonb; det jsonb := '[]'::jsonb; good integer := 0; sc integer; ps boolean;
begin
  select * into a from public.sportpro_lms_attempts where id = attempt for update;
  if a.id is null or not public.sportpro_lms_course_admin(a.course_id) then raise exception 'Нет доступа'; end if;
  if a.status <> 'wait' then raise exception 'Этот тест уже проверен'; end if;
  select * into i from public.sportpro_lms_items where id = a.item_id;
  for d in select * from jsonb_array_elements(a.detail) loop
    if jsonb_typeof(d->'ok') = 'null' then
      m := marks->(d->>'id');
      if m is null or jsonb_typeof(m->'ok') is distinct from 'boolean' then raise exception 'Оцените все ответы'; end if;
      d := d || jsonb_build_object('ok', m->'ok', 'c', left(btrim(coalesce(m->>'c', '')), 1000));
    end if;
    if (d->>'ok')::boolean then good := good + 1; end if;
    det := det || jsonb_build_array(d);
  end loop;
  sc := floor(100.0 * good / greatest(1, jsonb_array_length(det))); ps := sc >= i.pass;
  update public.sportpro_lms_attempts t set detail = det, score = sc, passed = ps, status = 'done', reviewed_at = now(),
    reviewed_by = coalesce((select u.email from auth.users u where u.id = auth.uid()), '') where t.id = attempt;
  if ps then
    update public.sportpro_lms_progress p set done_at = coalesce(p.done_at, now()) where p.item_id = a.item_id and p.user_id = a.user_id;
    perform public.sportpro_lmsx_finish(a.course_id, a.user_id);
  end if;
  return jsonb_build_object('score', sc, 'passed', ps);
end $$;

create or replace function public.sportpro_lms_group_admin(grp uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.sportpro_lms_groups g where g.id = grp and public.sportpro_lms_admin(g.workspace_id));
$$;

-- Кто из учеников работает в Office: пометка в списках.
create or replace function public.sportpro_lms_staff_ids(ws text)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.user_id from public.sportpro_workspace_members m where m.workspace_id = ws and public.sportpro_lms_admin(ws);
$$;

create or replace function public.sportpro_lms_fix(item uuid, who uuid, act text)
returns void language plpgsql security definer set search_path = '' as $$
declare i public.sportpro_lms_items; mail text;
begin
  select * into i from public.sportpro_lms_items where id = item;
  if i.id is null or i.kind = 'block' or not public.sportpro_lms_course_admin(i.course_id) then raise exception 'Нет доступа'; end if;
  if not exists (select 1 from public.sportpro_lms_access e where e.course_id = i.course_id and e.user_id = who) then
    raise exception 'Курс этому ученику не назначен'; end if;
  select u.email into mail from auth.users u where u.id = auth.uid();
  insert into public.sportpro_lms_progress (item_id, user_id, course_id) values (item, who, i.course_id) on conflict do nothing;
  if act not in ('pass', 'tries', 'reset') then raise exception 'Неизвестное действие'; end if;
  update public.sportpro_lms_attempts t set status = 'done', reviewed_by = coalesce(mail, ''), reviewed_at = now()
    where t.item_id = item and t.user_id = who and t.status = 'wait';
  if act = 'pass' then
    update public.sportpro_lms_progress p set done_at = coalesce(p.done_at, now()), done_by = coalesce(mail, '') where p.item_id = item and p.user_id = who;
    perform public.sportpro_lmsx_finish(i.course_id, who);
  else
    update public.sportpro_lms_progress p set draw = null,
      extra = (select count(*) from public.sportpro_lms_attempts t where t.item_id = item and t.user_id = who)
      where p.item_id = item and p.user_id = who;
    if act = 'reset' then
      update public.sportpro_lms_progress p set done_at = null, done_by = '', seconds = 0 where p.item_id = item and p.user_id = who;
      update public.sportpro_lms_certs t set revoked_at = now() where t.course_id = i.course_id and t.user_id = who and t.revoked_at is null;
    end if;
  end if;
end $$;

-- ---------- права ----------
do $$ declare t text; begin
  foreach t in array array['groups', 'group_members', 'group_courses', 'certs'] loop
    execute format('alter table public.sportpro_lms_%s enable row level security', t);
    execute format('revoke all on public.sportpro_lms_%s from anon, authenticated', t);
    execute format('drop policy if exists "sportpro lms admin" on public.sportpro_lms_%s', t);
  end loop;
end $$;
revoke all on public.sportpro_lms_access from anon, authenticated;
grant select on public.sportpro_lms_access, public.sportpro_lms_certs to authenticated;
grant update on public.sportpro_lms_enroll to authenticated;
grant select, insert, update, delete on public.sportpro_lms_groups, public.sportpro_lms_group_members, public.sportpro_lms_group_courses to authenticated;

create policy "sportpro lms admin" on public.sportpro_lms_groups for all to authenticated
  using (public.sportpro_lms_admin(workspace_id)) with check (public.sportpro_lms_admin(workspace_id));
create policy "sportpro lms admin" on public.sportpro_lms_group_members for all to authenticated
  using (public.sportpro_lms_group_admin(group_id)) with check (public.sportpro_lms_group_admin(group_id));
create policy "sportpro lms admin" on public.sportpro_lms_group_courses for all to authenticated
  using (public.sportpro_lms_group_admin(group_id)) with check (public.sportpro_lms_group_admin(group_id) and public.sportpro_lms_course_admin(course_id));
create policy "sportpro lms admin" on public.sportpro_lms_certs for select to authenticated
  using (public.sportpro_lms_admin(workspace_id));

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'sportpro\_lms\_%' loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like 'sportpro\_lmsx\_%' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- ---------- первое наполнение ----------
-- Сотрудники Office (кроме владельца) становятся учениками.
insert into public.sportpro_lms_students (workspace_id, user_id, email)
  select m.workspace_id, u.id, lower(u.email) from public.sportpro_workspace_members m join auth.users u on u.id = m.user_id
  where m.role <> 'owner' and u.email is not null
  on conflict do nothing;

-- Три группы для начала. Если группы уже есть, ничего не меняем.
do $$ declare w text; g uuid; begin
  for w in select distinct m.workspace_id from public.sportpro_workspace_members m loop
    if exists (select 1 from public.sportpro_lms_groups x where x.workspace_id = w) then continue; end if;
    insert into public.sportpro_lms_groups (workspace_id, name, auto) values (w, 'Менеджеры', true) returning id into g;
    insert into public.sportpro_lms_groups (workspace_id, name) values (w, 'Дилеры'), (w, 'Монтажники');
    insert into public.sportpro_lms_group_members (group_id, user_id)
      select g, m.user_id from public.sportpro_workspace_members m
      join public.sportpro_lms_students s on s.workspace_id = m.workspace_id and s.user_id = m.user_id
      where m.workspace_id = w and m.role <> 'owner';
  end loop;
end $$;

-- Сертификаты тем, кто уже прошёл курс целиком.
do $$ declare r record; begin
  for r in select a.course_id, a.user_id from public.sportpro_lms_access a loop perform public.sportpro_lmsx_finish(r.course_id, r.user_id); end loop;
end $$;

notify pgrst, 'reload schema';
