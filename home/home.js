/* Сводка SPORTPRO OFFICE: открывается по клику на логотип.
   Реклама, контент, поставки, калькулятор и монтаж берутся из данных, которые index.html уже загрузил;
   КП, резервы, планы, скрипт, обучение и обмен с сайтом читаются из Supabase. Страница ничего не записывает.
   Раздел, закрытый в «Доступе», не показывается, и его данные не запрашиваются. */
(() => {
  'use strict';
  const box = () => document.querySelector('#homeBody');
  const esc = (v) => escapeHtml(String(v ?? ''));
  const num = (v) => formatNumber(Math.round(Number(v) || 0));
  const day = (v) => formatIsoDate(v instanceof Date ? v : new Date(v));
  const ago = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return day(d); };
  const from30 = () => ago(29), from7 = () => ago(6);
  const inside = (d, a, b) => Boolean(d) && d >= a && d <= b;
  const plural = (n, a, b, c) => { const x = n % 100, y = n % 10; return x > 10 && x < 20 || y > 4 || !y ? c : y === 1 ? a : b; };
  const nice = (v) => new Date(v.length === 10 ? v + 'T00:00:00' : v).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  // Крупные суммы сокращаем, точные есть в разделе.
  const money = (v) => v >= 1e6 ? (v / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' млн' : num(v);

  const NET = {};           // ключ → { rows } или { error }
  let loadedAt = 0, busy = false, forUser = '', drawTimer = 0;

  async function all(table, query) {
    const out = [];
    for (;;) {
      const part = await cloudRequest(`${cloudEndpoint(table)}?workspace_id=eq.${encodeURIComponent(cloudConfig.workspace)}&${query}&limit=1000&offset=${out.length}`);
      out.push(...part);
      if (part.length < 1000) return out;
    }
  }
  const SOURCES = {
    script: ['sales', () => all('sportpro_sales_script', 'select=data,updated_at&order=workspace_id')],
    talks: ['sales', () => all('sportpro_sales_talks', 'deleted_at=is.null&select=id,status,next_date,created_at&order=id')],
    kp: ['proposal', () => all('sportpro_kp', 'select=num,total,currency,updated_at,date:data->>date&order=num')],
    reserves: ['reserves', () => all('sportpro_reserves', 'status=eq.active&select=*&order=id')],
    plans: ['floorPlanner', () => all('sportpro_floor_plans', 'deleted_at=is.null&select=id,name,updated_at&order=id')],
    sync: ['proposal', () => cloudRequest(`${cloudEndpoint('sportpro_price_sync')}?workspace_id=eq.${encodeURIComponent(cloudConfig.workspace)}&status=eq.ok&select=checked_at,site_at,total,alerts&order=id.desc&limit=1`)],
    learn: ['learn', async () => [await cloudRpc('sportpro_lms_home', { ws: cloudConfig.workspace })]],
  };

  async function load(force) {
    if (forUser !== cloudSession.userId) { Object.keys(NET).forEach((k) => delete NET[k]); loadedAt = 0; forUser = cloudSession.userId; }
    if (busy || !isCloudReady() || (!force && Date.now() - loadedAt < 60000)) return;
    busy = true; draw();
    const user = forUser;
    if (!isViewClosed('installation')) syncInstallationProjects().then(soon);
    if (!isViewClosed('clientSources')) ensureClientSourcesLoaded();
    await Promise.all(Object.entries(SOURCES).map(async ([key, [view, get]]) => {
      if (isViewClosed(view)) return;
      let got;
      try { got = { rows: await get() }; }
      // При обрыве связи оставляем прежние цифры, если они уже были.
      catch (e) { got = NET[key]?.rows ? { rows: NET[key].rows, stale: true } : { error: /PGRST205|42P01|PGRST202/.test(e?.message) ? 'Раздел ещё не настроен в базе.' : 'Не удалось загрузить. Нажмите «Обновить».' }; }
      if (user === cloudSession.userId) NET[key] = got;
    }));
    busy = false; loadedAt = Date.now(); draw();
  }

  const need = (...keys) => {
    for (const k of keys) {
      if (!isCloudReady()) return { msg: 'Войдите, чтобы увидеть данные.' };
      if (NET[k]?.error) return { msg: NET[k].error };
      if (!NET[k]) return { msg: 'Загружаю…' };
    }
    return null;
  };
  const rows = (k) => NET[k]?.rows || [];
  // Дата КП считается так же, как в списке КП: дата документа, а без неё дата изменения.
  const kpDay = (x) => /^\d{4}-\d\d-\d\d/.test(x.date || '') ? x.date.slice(0, 10) : day(x.updated_at);
  // Дата создания плана записана в его номере: «p» + время + 4 случайных знака. У самых первых планов её нет.
  const planDay = (id) => { const m = /^p([0-9a-z]{8})[0-9a-z]{1,4}$/.exec(id), t = m ? parseInt(m[1], 36) : 0; return t > 1.6e12 && t <= Date.now() + 864e5 ? day(t) : ''; };

  /* ---------- карточки: { nums: [[число, подпись, прирост]], facts: [[подпись, значение, тревога]], meter } ---------- */
  const CARDS = {
    sales() {
      const wait = need('script', 'talks'); if (wait) return wait;
      const s = rows('script')[0], t = rows('talks'), today = ago(0);
      const open = t.filter((x) => !['Сделка', 'Отказ'].includes(x.status));
      const call = open.filter((x) => x.next_date && x.next_date <= today).length;
      return { nums: [[s ? nice(s.updated_at) : 'Базовый', s ? 'последнее обновление скрипта' : 'скрипт ещё не меняли']],
        facts: [...(s ? [['Вопросов в скрипте', num((s.data?.questions || []).filter((q) => !q.off).length)]] : []),
          ['Разговоров с клиентами', num(t.length)], ['Новых за 30 дней', num(t.filter((x) => day(x.created_at) >= from30()).length)],
          ['Дошли до сделки', num(t.filter((x) => x.status === 'Сделка').length)], ['Пора связаться', num(call), call > 0]] };
    },
    proposal() {
      const wait = need('kp'); if (wait) return wait;
      const k = rows('kp'), today = ago(0), m = k.filter((x) => inside(kpDay(x), from30(), today));
      const sum = (usd) => m.filter((x) => (x.currency === 'USD') === usd).reduce((a, x) => a + (Number(x.total) || 0), 0);
      return { nums: [[num(k.length), 'всего КП', plus(k.filter((x) => inside(kpDay(x), from7(), today)).length, 'за 7 дней')]],
        facts: [['Новых за 30 дней', num(m.length)], ['Сумма за 30 дней, ₸', money(sum(false))], ['Сумма за 30 дней, $', money(sum(true))]] };
    },
    reserves() {
      const wait = need('reserves'); if (wait) return wait;
      const r = rows('reserves'), old = r.filter((x) => day(x.created_at) < from30()).length;
      return { nums: [[num(r.length), `${plural(r.length, 'позиция', 'позиции', 'позиций')} в резерве на ${nice(ago(0))}`]],
        facts: [['Всего штук', num(r.reduce((a, x) => a + (Number(x.qty) || 0), 0))], ['Клиентов', num(new Set(r.map((x) => String(x.client || '').trim().toLowerCase()).filter(Boolean)).size)],
          ['Стоят дольше 30 дней', num(old), old > 0]] };
    },
    wholesale() {
      const every = isCloudReady() && canViewAllWholesaleTables(), mine = currentCloudEmail() || wholesaleDefaultOwnerEmail();
      const inv = wholesaleData.invoices.filter((x) => every || normalizeEmail(x.ownerEmail || wholesaleDefaultOwnerEmail()) === mine);
      const month = monthRange(new Date()), today = ago(0), soonDay = ago(-7), add = (f) => inv.reduce((a, x) => a + f(x), 0);
      const late = add(wholesaleOverdueAmount);
      return { late, nums: [[money(wholesaleAggregateGoodsStats(inv).debt), `долг по товару, ${every ? 'все таблицы' : 'моя таблица'}`]],
        facts: [['Просрочено', money(late), late > 0],
          ['Оплатить в ближайшие 7 дней', money(add((x) => (inside(x.paymentDeadline, today, soonDay) ? wholesaleGoodsDebt(x) : 0) + (inside(x.transportDeadline, today, soonDay) ? wholesaleTransportDebt(x) : 0)))],
          ['Долг по транспорту', money(add(wholesaleTransportDebt))],
          ['Оплачено в этом месяце', money(add((x) => x.payments.filter((p) => inside(p.date, month.from, month.to)).reduce((a, p) => a + p.amount, 0)))],
          ['Поставок за 30 дней', num(inv.filter((x) => inside(x.shipDate, from30(), today)).length)]] };
    },
    gymCalculator() {
      const last = [...gymRecords].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''))[0];
      return { nums: [[num(gymRecords.length), plural(gymRecords.length, 'расчёт', 'расчёта', 'расчётов'), plus(gymRecords.filter((x) => day(x.createdAt) >= from30()).length, 'за 30 дней')]],
        facts: last ? [['Последний', last.clubName || 'Без названия'], ['Изменён', nice(last.updatedAt)]] : [] };
    },
    prices() {
      const wait = need('sync'); if (wait) return wait;
      const s = rows('sync')[0]; if (!s) return { msg: 'Сайт ещё ничего не присылал.' };
      const n = (s.alerts || []).length;
      return { nums: [[num(s.total), 'товаров в базе цен']],
        facts: [['Сверка с сайтом', formatDateTime(s.checked_at)], ['1С обновила сайт', s.site_at ? formatDateTime(s.site_at) : 'нет данных'], ['Проверить цены в 1С', num(n), n > 0]] };
    },
    floorPlanner() {
      const wait = need('plans'); if (wait) return wait;
      const p = rows('plans'), last = [...p].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
      return { nums: [[num(p.length), plural(p.length, 'план зала', 'плана зала', 'планов залов'), plus(p.filter((x) => planDay(x.id) >= from30()).length, 'за 30 дней')]],
        facts: [['Меняли за 7 дней', num(p.filter((x) => day(x.updated_at) >= from7()).length)], ...(last ? [['Последний', last.name || 'Без названия']] : [])] };
    },
    installation() {
      const today = ago(0), list = installationProjects.filter((x) => !x.archivedAt).map((x) => { const d = [x.project.dateFrom, x.project.dateTo].filter(Boolean).sort(); return { x, a: d[0] || '', b: d[1] || d[0] || '' }; });
      const done = list.filter((x) => x.b && x.b < today), fresh = done.filter((x) => x.b >= from30());
      const arch = installationProjects.length - list.length;
      return { nums: [[num(done.length), `${plural(done.length, 'монтаж завершён', 'монтажа завершено', 'монтажей завершено')}`, plus(fresh.length, 'за 30 дней')]],
        facts: [['Идут сейчас', num(list.filter((x) => x.a && x.a <= today && x.b >= today).length)], ['Запланировано', num(list.filter((x) => x.a > today).length)],
          ['Бюджет за 30 дней', money(fresh.reduce((a, x) => a + installationTotals(x.x).total, 0)) + ' ₸'], ...(arch ? [['В архиве, не посчитаны', num(arch)]] : [])] };
    },
    ads() {
      // Публикация из контент-плана попадает в «Рекламу» без площадки и записывается как Instagram, поэтому площадку берём из плана.
      const place = new Map(contentPlanItems.map((x) => [x.id, x.platform]));
      const pub = records.filter(isPublishedAdRecord), of = (p) => pub.filter((x) => (place.get(x.linkedContentId) || x.platform) === p), fresh = (l) => l.filter((x) => x.date >= from30());
      const ig = of('Instagram'), yt = of('YouTube'), rest = pub.length - ig.length - yt.length;
      return { nums: [[num(ig.length), 'в Instagram', plus(fresh(ig).length, 'за 30 дней')], [num(yt.length), 'на YouTube', plus(fresh(yt).length, 'за 30 дней')]],
        facts: [...(rest ? [['На других площадках', num(rest)]] : []), ['Подписчики Instagram', num(getAccountFollowersTotal('Instagram'))], ['Подписчики YouTube', num(getAccountFollowersTotal('YouTube'))],
          ['Расход на рекламу за 30 дней', formatUsd(adSpendInRange(records, { from: from30(), to: ago(0) }))]] };
    },
    contentPlan() {
      const m = monthRange(new Date()), today = ago(0), list = contentPlanItems.filter((x) => !x.archivedAt && !['Идея', 'Отложено'].includes(x.status));
      const plan = list.filter((x) => inside(x.date, m.from, m.to)), done = plan.filter(isContentPublished).length, late = list.filter(isContentOverdue).length;
      const next = list.filter((x) => !isContentPublished(x) && x.date >= today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0];
      const name = new Date().toLocaleDateString('ru-RU', { month: 'long' });
      return { late, nums: [[num(plan.length), `в плане на ${name}`], [num(done), 'из них опубликовано']], meter: plan.length ? done / plan.length : null,
        facts: [['Дата прошла, не вышли', num(late), late > 0], ['Следующая публикация', next ? nice(next.date) : 'не назначена', !next], ['Идей в запасе', num(contentIdeas.length)]] };
    },
    clientSources() {
      const d = normalizeClientSourcesData(clientSourcesData), top = d.sources[0];
      if (!top) return { msg: 'Данных пока нет.' };
      return { nums: [[num(d.total), 'ответов клиентов']], facts: [['Главный источник', top.name], ['Его доля', num(top.percent) + '%'], ...(d.updatedAt ? [['Обновлено', formatDateTime(d.updatedAt)]] : [])] };
    },
    learn() {
      const wait = need('learn'); if (wait) return wait;
      const h = rows('learn')[0] || {}, c = (h.courses || []).map((x) => { const i = (x.items || []).filter((y) => y.kind !== 'block'); return { due: x.due, n: i.length, done: i.filter((y) => y.state === 'done').length }; });
      const ready = c.filter((x) => x.n && x.done === x.n).length, late = c.filter((x) => x.done < x.n && x.due && x.due < h.today).length;
      const n = c.reduce((a, x) => a + x.n, 0), d = c.reduce((a, x) => a + x.done, 0);
      return { late, nums: [[num(c.length), `${plural(c.length, 'курс назначен', 'курса назначено', 'курсов назначено')} вам`], [num(ready), 'пройдено']], meter: n ? d / n : null,
        facts: [['Уроков и тестов пройдено', `${d} из ${n}`], ['Просрочено курсов', num(late), late > 0], ...(h.admin ? [['Ответов на проверку', num(h.check), h.check > 0]] : [])] };
    },
  };
  const plus = (n, when) => n ? `+${num(n)} ${when}` : `новых ${when} нет`;
  const GROUPS = [['Продажи и расчёты', ['sales', 'proposal', 'reserves', 'wholesale', 'gymCalculator', 'prices']], ['Проектирование и монтаж', ['floorPlanner', 'installation']], ['Маркетинг', ['ads', 'contentPlan', 'clientSources']], ['Обучение', ['learn']]];
  const viewOf = (key) => key === 'prices' ? 'proposal' : key;
  const navButton = (view) => document.querySelector(`.nav [data-view="${view}"]`);

  function cardHtml(key, c) {
    const nav = navButton(viewOf(key)), name = key === 'prices' ? 'Цены и остатки' : nav.querySelector('.nav-label').textContent;
    return `<button class="hm-card" type="button" data-home="${key}"><span class="hm-top">${nav.querySelector('svg').outerHTML}${esc(name)}<em aria-hidden="true">→</em></span>${c.msg ? `<span class="hm-msg">${esc(c.msg)}</span>` : `
      <span class="hm-nums">${c.nums.map(([v, label, extra]) => `<span class="hm-num"><strong>${esc(v)}</strong><span>${esc(label)}</span>${extra ? `<span class="${extra[0] === '+' ? 'hm-new' : ''}">${esc(extra)}</span>` : ''}</span>`).join('')}</span>
      ${c.meter == null ? '' : `<span class="hm-meter" aria-hidden="true"><i style="width:${Math.round(c.meter * 100)}%"></i></span>`}
      <span class="hm-facts">${c.facts.map(([label, v, bad]) => `<span class="hm-fact${bad ? ' bad' : ''}"><span>${esc(label)}</span><b title="${esc(v)}">${esc(v)}</b></span>`).join('')}</span>`}</button>`;
  }

  function alerts(open, cards) {
    const out = [], today = ago(0), put = (key, n, text, bad) => { if (n && open(key)) out.push({ key, n, text, bad }); };
    if (cards.wholesale) put('wholesale', cards.wholesale.late && money(cards.wholesale.late), 'просрочено по оплатам', true);
    const call = rows('talks').filter((x) => x.next_date && x.next_date <= today && !['Сделка', 'Отказ'].includes(x.status)).length;
    put('sales', call, `${plural(call, 'клиент ждёт', 'клиента ждут', 'клиентов ждут')} звонка`, true);
    const old = rows('reserves').filter((x) => day(x.created_at) < from30()).length;
    put('reserves', old, `${plural(old, 'резерв стоит', 'резерва стоят', 'резервов стоят')} дольше 30 дней`);
    const late = cards.contentPlan?.late;
    put('contentPlan', late, `${plural(late, 'публикация не вышла', 'публикации не вышли', 'публикаций не вышли')} в срок`);
    const s = rows('sync')[0], quiet = s ? Math.floor((Date.now() - new Date(s.checked_at)) / 864e5) : 0;
    put('prices', quiet > 8 && quiet, `${plural(quiet, 'день', 'дня', 'дней')} нет сверки цен с сайтом`, true);
    put('learn', cards.learn?.late, `${plural(cards.learn?.late, 'курс просрочен', 'курса просрочено', 'курсов просрочено')}`);
    return out;
  }

  function heroHtml(open) {
    const h = new Date().getHours(), hello = h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
    const name = String(currentUserProfile().displayName || '').trim(), date = new Date().toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    const hi = `<div class="hm-hi"><h3>${hello}${name ? ', ' + esc(name) : ''}</h3><p>Сегодня ${esc(date)}</p>`;
    if (!open('proposal') || !NET.kp?.rows) return `<section class="hm-hero solo">${hi}</div></section>`;
    // 12 отрезков по 7 дней, последний заканчивается сегодня: он совпадает с числом «за 7 дней».
    const list = rows('kp').map(kpDay), weeks = Array.from({ length: 12 }, (_, i) => { const a = ago((11 - i) * 7 + 6), b = ago((11 - i) * 7); return { a, b, n: list.filter((d) => inside(d, a, b)).length }; });
    const max = Math.max(1, ...weeks.map((w) => w.n)), peak = weeks.findIndex((w) => w.n === max), now = weeks[11].n;
    return `<section class="hm-hero">${hi}<div class="hm-lead"><strong>${num(now)}</strong><span>${plural(now, 'новое КП', 'новых КП', 'новых КП')} за последние 7 дней</span></div></div>
      <div class="hm-chart"><h4 id="hmChart">Новые КП по неделям, за 12 недель</h4><div class="hm-bars" role="list" aria-labelledby="hmChart">${weeks.map((w, i) => `<div class="hm-bar${i === 11 ? ' now' : ''}" role="listitem" tabindex="0" aria-label="${esc(nice(w.a))} – ${esc(nice(w.b))}: ${w.n} КП">${w.n && (i === 11 || i === peak) ? `<b>${w.n}</b>` : ''}<i style="height:${w.n ? Math.max(3, w.n / max * 82) : 0}%"></i><span class="hm-tip"><strong>${w.n} КП</strong>${esc(nice(w.a))} – ${esc(nice(w.b))}</span></div>`).join('')}</div>
      <div class="hm-ends"><span>${esc(nice(weeks[0].a))}</span><span>сегодня</span></div></div></section>`;
  }

  function draw() {
    if (currentAppView !== 'home' || !box()) return;
    const open = (key) => !isViewClosed(viewOf(key)), cards = {};
    GROUPS.forEach(([, keys]) => keys.filter(open).forEach((key) => {
      try { cards[key] = CARDS[key](); } catch (e) { console.error('Сводка:', key, e); cards[key] = { msg: 'Не удалось посчитать.' }; }
    }));
    const warn = alerts(open, cards), signed = isCloudReady(), partial = Object.values(NET).some((x) => x.error || x.stale);
    const line = !signed ? '<span class="hm-calm">Вы не вошли: показаны только данные этого браузера.</span><button class="btn primary" type="button" data-home-login>Войти</button>'
      : warn.length ? `<h3>Требует внимания</h3>${warn.map((x) => `<button class="hm-alert${x.bad ? ' bad' : ''}" type="button" data-home="${x.key}"><b>${esc(x.n)}</b>${esc(x.text)}</button>`).join('')}`
      : `<span class="hm-calm">${busy || !loadedAt ? 'Загружаю данные…' : partial ? 'Часть данных не загрузилась.' : 'Срочных дел нет.'}</span>`;
    // Перерисовка не должна сбивать того, кто ходит по карточкам с клавиатуры.
    const held = box().contains(document.activeElement) ? document.activeElement.dataset.home : '';
    box().innerHTML = `${heroHtml(open)}<div class="hm-line">${line}${signed ? `<span class="hm-tools">${busy ? 'Обновляю…' : loadedAt ? `${partial ? 'Не всё обновилось' : 'Обновлено'} в ${new Date(loadedAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : ''}<button class="btn" type="button" data-home-refresh ${busy ? 'disabled' : ''}>Обновить</button></span>` : ''}</div>
      ${GROUPS.map(([title, keys]) => { const own = keys.filter((k) => cards[k]); return own.length ? `<h3 class="hm-group">${title}</h3><div class="hm-grid">${own.map((k) => cardHtml(k, cards[k])).join('')}</div>` : ''; }).join('')}`;
    if (held) box().querySelector(`.hm-card[data-home="${held}"]`)?.focus({ preventScroll: true });
  }
  const soon = () => { clearTimeout(drawTimer); drawTimer = setTimeout(draw, 60); };

  document.addEventListener('click', (e) => {
    if (e.target.closest('#brandHome')) { activateMainView('home'); window.scrollTo({ top: 0 }); return; }
    if (e.target.closest('[data-home-login]')) { openAuthModal(); return; }
    if (e.target.closest('[data-home-refresh]')) { load(true); return; }
    const go = e.target.closest('[data-home]');
    if (!go) return;
    if (go.dataset.home === 'prices') activateMainView('proposal'); else navButton(go.dataset.home).click();
    window.scrollTo({ top: 0 });
  });
  window.addEventListener('focus', () => { if (currentAppView === 'home') load(); });

  // open — раздел открыли; refresh — в программе обновились данные, вход или права.
  // Отложенный запуск нужен при старте: index.html открывает раздел раньше, чем дочитает свой код.
  window.sportproHome = {
    open: () => setTimeout(() => { draw(); load(); }, 0),
    refresh: () => { if (currentAppView === 'home') { soon(); setTimeout(load, 0); } },
  };
})();
