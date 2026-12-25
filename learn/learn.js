/* Обучение SPORTPRO. Порядок уроков, проверка тестов и доступ к файлам решает база (supabase/learn.sql), здесь только показ. */
(() => {
'use strict';
const CFG_KEY = 'workspace-tables.cloud.supabase', SES_KEY = 'workspace-tables.cloud.session';
const DEF = { url: 'https://urzfbbtmkombzsmbmusw.supabase.co', key: 'sb_publishable_B8lkp9aldgRNOl2ptdSPew_xrWCtx-n', workspace: 'sportpro-main' };
const rd = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v } catch (e) { return d } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { /* хранилище недоступно */ } };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const uid = () => crypto.randomUUID(), plural = (n, a, b, c) => n + ' ' + (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? b : c);

/* ---------- вход: общая с Office сессия ---------- */
const cfg = Object.assign({}, DEF, rd(CFG_KEY, {})); cfg.url = String(cfg.url).replace(/\/+$/, '').replace(/\/rest\/v1$/i, '');
const NOSES = { accessToken: '', refreshToken: '', expiresAt: 0, userId: '', email: '' };
let ses = Object.assign({}, NOSES, rd(SES_KEY, {})), loginP = null, refP = null;
const saveSes = s => { ses = s; wr(SES_KEY, s) };
const fromAuth = (r, email) => ({ accessToken: r.access_token || '', refreshToken: r.refresh_token || '', expiresAt: Date.now() + (Number(r.expires_in) || 3600) * 1000, userId: (r.user && r.user.id) || '', email: (r.user && r.user.email) || email || '' });
async function auth(path, body) { const r = await fetch(cfg.url + '/auth/v1/' + path, { method: 'POST', headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const t = await r.text(); if (!r.ok) throw new Error(t || r.status); return t ? JSON.parse(t) : null }
function loginUI() {
  return loginP || (loginP = new Promise(ok => {
    const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;background:#e9edf3;display:grid;place-items:center;z-index:150;padding:14px';
    d.innerHTML = '<form class="dlg card" style="width:min(370px,100%)"><img src="../assets/kp-logo.png" alt="SPORTPRO" style="width:210px;margin:4px auto"><h2 style="text-align:center">Обучение</h2><label class="f">Email<input name="e" type="email" autocomplete="username" required></label><label class="f">Пароль<input name="p" type="password" autocomplete="current-password" required></label><div class="er small" style="color:var(--bad)" role="alert"></div><button class="btn pri">Войти</button></form>';
    document.body.appendChild(d); const f = $('form', d);
    f.onsubmit = async ev => { ev.preventDefault(); const b = $('button', f); b.disabled = true;
      try { const r = await auth('token?grant_type=password', { email: f.e.value.trim(), password: f.p.value }); saveSes(fromAuth(r, f.e.value.trim())); d.remove(); loginP = null; ok() }
      catch (e) { $('.er', f).textContent = e instanceof TypeError ? 'Нет связи с сервером' : 'Не удалось войти: проверьте email и пароль'; b.disabled = false } } })) }
async function token() {
  // Одно обновление входа на все запросы сразу: повторный запрос с тем же ключом сбросил бы вход.
  if (ses.accessToken && ses.refreshToken && ses.expiresAt && Date.now() > ses.expiresAt - 60000) await (refP || (refP = (async () => {
    try { const r = await auth('token?grant_type=refresh_token', { refresh_token: ses.refreshToken }); saveSes(fromAuth(r, ses.email)) }
    catch (e) { if (e instanceof TypeError) throw new Error('нет связи с сервером'); saveSes(Object.assign({}, NOSES)) } })().finally(() => { refP = null })));
  if (!ses.accessToken) await loginUI();
  return ses.accessToken }
async function sb(path, opt = {}) {
  for (let t = 0; t < 2; t++) {
    const tk = await token(); let r;
    try { r = await fetch(cfg.url + path, Object.assign({}, opt, { headers: Object.assign({ apikey: cfg.key, Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, opt.headers || {}) })) } catch (e) { throw new Error('Нет связи с сервером. Проверьте интернет и повторите') }
    if (r.status === 401 && t === 0) { saveSes(Object.assign({}, NOSES)); continue }
    const x = await r.text(); let j = null; try { j = x ? JSON.parse(x) : null } catch (e) { /* не JSON */ }
    if (!r.ok) { const e = new Error((j && j.message) || 'Ошибка сервера ' + r.status); e.code = j && j.code; e.status = r.status; throw e }
    return j } }
const WS = cfg.workspace, T = '/rest/v1/sportpro_lms_';
const rpc = (f, a) => sb('/rest/v1/rpc/sportpro_lms_' + f, { method: 'POST', body: JSON.stringify(a) });
async function all(t, q) { const out = []; for (let o = 0; ; o += 1000) { const r = await sb(T + t + '?' + q + '&limit=1000&offset=' + o); out.push(...r); if (r.length < 1000) return out } }
const send = (m, t, q, d, prefer) => sb(T + t + (q ? '?' + q : ''), { method: m, body: d === undefined ? undefined : JSON.stringify(d), headers: prefer ? { Prefer: prefer } : {} });

/* ---------- мелочи ---------- */
let sayT = 0;
const say = (t, tone = '') => { const e = $('#status'); clearTimeout(sayT); e.hidden = !t; e.textContent = t; e.className = 'toast ' + tone; if (t) sayT = setTimeout(() => { e.hidden = true }, tone === 'err' ? 9000 : 3500) };
const oops = e => say(e.message || String(e), 'err');
const dur = s => s < 60 ? (s ? 'меньше минуты' : '—') : s < 3600 ? Math.round(s / 60) + ' мин' : Math.floor(s / 3600) + ' ч ' + Math.round(s % 3600 / 60) + ' мин';
const when = d => d ? new Date(d).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const IC = {
  done: '<svg viewBox="0 0 24 24" aria-label="пройдено"><circle cx="12" cy="12" r="11" fill="#1a7f4b"/><path d="m7 12.5 3.4 3.4L17 9" fill="none" stroke="#fff" stroke-width="2.4"/></svg>',
  open: '<svg viewBox="0 0 24 24" aria-label="доступен"><circle cx="12" cy="12" r="9.8" fill="#fff" stroke="#1b5fb4" stroke-width="2.4"/><circle cx="12" cy="12" r="4.4" fill="#1b5fb4"/></svg>',
  locked: '<svg viewBox="0 0 24 24" aria-label="закрыт"><path fill="#98a2b0" d="M17 9V7A5 5 0 0 0 7 7v2H5v13h14V9h-2ZM9 7a3 3 0 0 1 6 0v2H9V7Z"/></svg>',
  lesson: '<svg viewBox="0 0 24 24" aria-label="урок"><path fill="#6b7686" d="M5 2h10l5 5v15H5V2Zm2 2v16h11V8h-4V4H7Zm2 7h7v2H9v-2Zm0 4h7v2H9v-2Z"/></svg>',
  test: '<svg viewBox="0 0 24 24" aria-label="тест"><path fill="#1b5fb4" d="M4 3h16v18H4V3Zm2 2v14h12V5H6Zm2 3.6 1-1 1.2 1.2 2.4-2.4 1 1-3.4 3.4L8 8.6ZM8 13h8v2H8v-2Zm0 3h5v1.6H8V16Z"/></svg>' };
// Из текста оставляем только простое оформление: вставка из Word и с сайтов приносит чужие стили и скрипты.
const TAGS = { P: 'p', DIV: 'p', BR: 'br', B: 'b', STRONG: 'b', I: 'i', EM: 'i', U: 'u', H1: 'h3', H2: 'h3', H3: 'h3', H4: 'h4', H5: 'h4', UL: 'ul', OL: 'ol', LI: 'li', A: 'a', TABLE: 'table', THEAD: 'thead', TBODY: 'tbody', TR: 'tr', TD: 'td', TH: 'th', BLOCKQUOTE: 'blockquote' };
function clean(html) {
  const src = new DOMParser().parseFromString(String(html || ''), 'text/html').body, out = document.createElement('div');
  const walk = (from, to) => from.childNodes.forEach(n => {
    if (n.nodeType === 3) { to.appendChild(document.createTextNode(n.data)); return }
    if (n.nodeType !== 1 || /^(SCRIPT|STYLE|TITLE|META|LINK|IFRAME|OBJECT|SVG|TEMPLATE|NOSCRIPT)$/i.test(n.tagName)) return;
    let t = TAGS[n.tagName];
    if (t === 'p' && $('p,div,ul,ol,table,h1,h2,h3,h4', n)) t = null;
    if (!t || (t === 'a' && !/^(https?:|mailto:|tel:)/i.test(n.getAttribute('href') || ''))) { walk(n, to); return }
    const e = document.createElement(t);
    if (t === 'a') { e.href = n.getAttribute('href'); e.target = '_blank'; e.rel = 'noopener' }
    if (t === 'td' || t === 'th') ['colspan', 'rowspan'].forEach(a => { const v = parseInt(n.getAttribute(a), 10); if (v > 1 && v < 50) e.setAttribute(a, v) });
    if (t === 'table') e.className = 'tb';
    walk(n, e); to.appendChild(e) });
  walk(src, out); return out.innerHTML }
const textOf = h => { const d = new DOMParser().parseFromString(h || '', 'text/html'); return d.body.textContent.trim() };
const ytId = u => { const m = String(u).match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/); return m ? m[1] : '' };
// Ссылки на закрытые файлы действуют 6 часов.
async function signed(paths) {
  const m = new Map(); paths = [...new Set(paths.filter(Boolean))]; if (!paths.length) return m;
  const r = await sb('/storage/v1/object/sign/learn', { method: 'POST', body: JSON.stringify({ expiresIn: 21600, paths }) });
  r.forEach(x => { if (x.signedURL) m.set(x.path, cfg.url + '/storage/v1' + x.signedURL) }); return m }
const dropFiles = p => p.length ? sb('/storage/v1/object/learn', { method: 'DELETE', body: JSON.stringify({ prefixes: p }) }).catch(() => 0) : 0;
const filesOf = (kind, body) => (body || []).map(x => kind === 'test' ? x.img : x.path).filter(Boolean);

/* ---------- маршруты ---------- */
let ME = { admin: false, member: false, name: '', courses: [] }, leave = null, dirty = false, seq = 0;
const app = $('#app');
const go = h => { if (location.hash === h) route(); else location.hash = h };
const askLeave = () => !dirty || confirm('Есть несохранённые изменения. Уйти без сохранения?');
window.beforeAppUpdate = async () => { if (!askLeave()) return false; dirty = false; return true };
addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = '' } });
let lastHash = location.hash;
addEventListener('hashchange', () => {
  if (location.hash === lastHash) return;
  if (!askLeave()) { history.replaceState(null, '', lastHash || '#/'); return }
  dirty = false; route() });
function shell(tab, title) {
  $('#ttl').textContent = title; document.title = title + ' · SPORTPRO'; $('#who').textContent = ME.name || ses.email;
  $('#bBack').hidden = !ME.member; $('#tabs').hidden = !ME.admin;
  $('#tabs').innerHTML = [['', 'Моё обучение'], ['courses', 'Курсы'], ['students', 'Ученики'], ['progress', 'Прогресс']].map(([h, l]) => `<a href="#/${h}"${h === tab ? ' aria-current="page"' : ''}>${l}</a>`).join('') }
async function route() {
  if (leave) { leave(); leave = null } lastHash = location.hash; const my = ++seq, live = () => my === seq;
  const [p, a, b] = location.hash.replace(/^#\/?/, '').split('/');
  try {
    ME = await rpc('home', { ws: WS }); if (!live()) return;
    const adm = { courses: vCourses, edit: vEdit, students: vStudents, progress: vProgress }[p];
    if (adm && ME.admin) await adm(live, a, b); else if (p === 'c') await vCourse(live, a, b); else vHome();
    if (live()) window.scrollTo(0, 0)
  } catch (e) { if (!live()) return;
    const no = e.status === 404 || /PGRST20[25]|42P01|42883/.test(e.code || '');
    app.innerHTML = `<div class="empty">${no ? 'Раздел обучения ещё не подключён к базе. Выполните <b>supabase/learn.sql</b> в Supabase.' : esc(e.message)}<br><br><button class="btn" id="rtry">Повторить</button></div>`; $('#rtry').onclick = route } }

/* ---------- ученик: список курсов ---------- */
const steps = c => c.items.filter(i => i.kind !== 'block'), doneN = c => steps(c).filter(i => i.state === 'done').length;
const bar = (n, m) => `<div class="pb" role="progressbar" aria-valuemin="0" aria-valuemax="${m}" aria-valuenow="${n}"><i style="width:${m ? 100 * n / m : 0}%"></i></div>`;
function vHome() {
  shell('', 'Обучение');
  app.innerHTML = ME.courses.length ? '<div class="cards">' + ME.courses.map(c => { const n = doneN(c), m = steps(c).length, nx = steps(c).find(i => i.state === 'open');
    return `<section class="card cc"><h2>${esc(c.title)}</h2>${c.descr ? `<p>${esc(c.descr)}</p>` : ''}<div>${bar(n, m)}<div class="small mut" style="margin-top:5px">${n === m && m ? 'Курс пройден' : `Пройдено ${n} из ${m}`}${nx ? '. Дальше: ' + esc(nx.title) : ''}</div></div><a class="btn ${n === m ? '' : 'pri'}" href="#/c/${c.id}">${n === m ? 'Повторить' : n ? 'Продолжить' : 'Начать'}</a></section>` }).join('') + '</div>'
    : `<div class="empty">Вам пока не назначили курсы.${ME.admin ? '<br><br><a class="btn pri" href="#/courses">Создать курс</a>' : '<br>Обратитесь к администратору.'}</div>` }

/* ---------- ученик: курс ---------- */
async function vCourse(live, cid, iid) {
  const c = ME.courses.find(x => x.id === cid);
  if (!c) { shell('', 'Обучение'); app.innerHTML = '<div class="empty">Этот курс вам не назначен или снят с публикации.<br><br><a class="btn" href="#/">К списку курсов</a></div>'; return }
  shell('', c.title);
  const st = steps(c), cur = st.find(i => i.id === iid && i.state !== 'locked') || st.find(i => i.state === 'open') || st[0], n = doneN(c);
  app.innerHTML = `<div class="two"><nav class="side fold" aria-label="Содержание курса"><div class="pad"><a class="lnk" style="padding:0;text-decoration:none" href="#/">← Все курсы</a><h2 style="margin:8px 0">${esc(c.title)}</h2>${bar(n, st.length)}<div class="small mut" style="margin-top:5px">Пройдено ${n} из ${st.length}</div><button class="btn sm foldb" type="button" style="margin-top:8px">Содержание</button></div>
    <div class="list">${c.items.map(i => i.kind === 'block' ? `<div class="blk">${esc(i.title)}</div>` : `<button class="it" type="button" data-i="${i.id}"${i.state === 'locked' ? ' disabled title="Откроется после предыдущего"' : ''}${cur && i.id === cur.id ? ' aria-current="true"' : ''}>${IC[i.state]}<span class="t">${esc(i.title)}${i.kind === 'test' ? ' <span class="tag">тест</span>' : ''}</span></button>`).join('')}</div></nav>
    <article class="card les" id="les"><div class="mut">Загружаю…</div></article></div>`;
  $('.foldb').onclick = () => $('.side').classList.toggle('fold');
  $('.side .list').onclick = e => { const b = e.target.closest('[data-i]'); if (b) go(`#/c/${cid}/${b.dataset.i}`) };
  if (!cur) { $('#les').innerHTML = '<div class="empty">В курсе пока нет уроков</div>'; return }
  const L = await rpc('open', { item: cur.id }); if (!live()) return;
  const url = await signed(filesOf(L.kind, L.body)); if (!live()) return;
  const k = st.indexOf(cur), next = st[k + 1], ctx = { L, url, box: $('#les'), next: next ? `#/c/${cid}/${next.id}` : '', finish: () => next ? go(`#/c/${cid}/${next.id}`) : fin(c) };
  const tick = () => { if (!document.hidden) rpc('ping', { item: L.id }).then(s => { L.seconds = s; ctx.upd && ctx.upd() }).catch(() => 0) }, tm = setInterval(tick, 20000), off = L.kind === 'test' ? runTest(ctx) : runLesson(ctx);
  leave = () => { clearInterval(tm); off && off(); tick() } }
function fin(c) { if (leave) { leave(); leave = null } app.innerHTML = `<div class="empty"><h1 style="color:var(--ink)">Курс пройден</h1><p>${esc(c.title)}</p><a class="btn pri" href="#/">К списку курсов</a></div>` }

function blocks(list, url) {
  return list.map((b, i) => {
    if (b.t === 'text') return `<div class="b">${clean(b.html)}</div>`;
    if (b.t === 'table') return `<div class="b w"><div class="tw"><table class="tb">${(b.rows || []).map((r, y) => '<tr>' + r.map(x => b.head && !y ? `<th>${esc(x)}</th>` : `<td>${esc(x)}</td>`).join('') + '</tr>').join('')}</table></div>${b.cap ? `<div class="small mut" style="margin-top:6px">${esc(b.cap)}</div>` : ''}</div>`;
    const u = url.get(b.path), cap = b.cap ? `<figcaption>${esc(b.cap)}</figcaption>` : '', miss = '<div class="mut">Файл не найден</div>';
    if (b.t === 'photo') return `<div class="b"><figure>${u ? `<img src="${esc(u)}" alt="${esc(b.cap || 'Фото к уроку')}">` : miss}${cap}</figure></div>`;
    if (b.t === 'file') return `<div class="b">${u ? `<a class="btn" href="${esc(u)}" target="_blank" rel="noopener">Открыть: ${esc(b.name || 'файл')}</a>` : miss}</div>`;
    if (b.t === 'video') { const y = ytId(b.link || '');
      return `<div class="b"><figure>${b.path ? (u ? `<video data-v="${i}" src="${esc(u)}" controls controlslist="nodownload" playsinline preload="metadata"></video>` : miss) : y ? `<div class="yt"><iframe data-y="${i}" id="yt${i}" src="https://www.youtube-nocookie.com/embed/${y}?enablejsapi=1&rel=0&origin=${encodeURIComponent(location.origin)}" title="Видео" allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>` : /^https?:\/\//i.test(b.link || '') ? `<a class="btn" href="${esc(b.link)}" target="_blank" rel="noopener">Открыть видео</a>` : miss}${cap}</figure></div>` }
    return '' }).join('') }
const zoom = e => { if (e.target.matches('.b img,.q img')) { $('#dImg img').src = e.target.src; $('#dImg').showModal() } };
$('#dImg').onclick = () => $('#dImg').close();
let ytP = null;
const ytApi = () => ytP || (ytP = new Promise((ok, no) => { if (window.YT && YT.Player) return ok(YT); window.onYouTubeIframeAPIReady = () => ok(window.YT); const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = no; document.head.appendChild(s); setTimeout(no, 8000) }));

function runLesson(x) {
  const { L, url, box } = x, KEY = 'learn.seen:' + ses.userId, seen = rd(KEY, {}), need = new Set(), vids = L.body.map((b, i) => [b, i]).filter(([b]) => b.t === 'video');
  box.innerHTML = `<h1>${esc(L.title)}</h1>${blocks(L.body, url) || '<div class="mut b">В этом уроке пока пусто</div>'}<div id="end"></div><div class="foot"><button class="btn pri" id="bDone" type="button"></button><span class="mut small" id="why"></span></div>`;
  box.onclick = zoom; let bottom = L.done, gone = false; const t0 = Date.now(), s0 = L.seconds;
  const vk = i => L.id + ':' + (L.body[i].path || L.body[i].link), watched = i => { need.delete(i); seen[vk(i)] = 1; wr(KEY, seen); upd() };
  const upd = x.upd = () => { if (gone) return; const left = L.min_min * 60 - Math.max(L.seconds, s0 + (Date.now() - t0) / 1000), w = L.done ? [] : [need.size && 'досмотрите видео до конца', !bottom && 'долистайте урок до конца', left > 0 && 'осталось ' + (left > 60 ? Math.ceil(left / 60) + ' мин' : 'меньше минуты')].filter(Boolean);
    $('#bDone').disabled = !!w.length; $('#bDone').textContent = L.done ? (x.next ? 'Следующий' : 'К итогам') : x.next ? 'Урок пройден, дальше' : 'Завершить курс'; $('#why').textContent = w.length ? 'Чтобы продолжить: ' + w.join(', ') : L.done ? 'Урок уже пройден' : '' };
  if (!L.done) {
    vids.forEach(([b, i]) => { if (!seen[vk(i)] && (b.path ? url.get(b.path) : ytId(b.link || ''))) need.add(i) });
    $$('video[data-v]', box).forEach(v => { const i = +v.dataset.v; if (!need.has(i)) return; let far = 0;
      v.ontimeupdate = () => { if (!v.seeking && v.currentTime - far < 2) far = Math.max(far, v.currentTime) };
      v.onseeking = () => { if (need.has(i) && v.currentTime > far + 1) { v.currentTime = far; say('Первый просмотр без перемотки вперёд') } };
      v.onended = () => watched(i); v.onerror = () => { say('Видео не открылось в этом браузере. Сообщите администратору', 'err'); need.delete(i); upd() } });
    const ys = $$('iframe[data-y]', box).filter(f => need.has(+f.dataset.y));
    // Если YouTube недоступен, ученик не должен застрять: требование снимаем.
    if (ys.length) ytApi().then(YT => ys.forEach(f => new YT.Player(f, { events: { onStateChange: e => { if (e.data === 0) watched(+f.dataset.y) }, onError: () => watched(+f.dataset.y) } }))).catch(() => { ys.forEach(f => need.delete(+f.dataset.y)); upd() }) }
  const io = new IntersectionObserver(e => { if (e.some(z => z.isIntersecting)) { bottom = true; upd() } }, { rootMargin: '0px 0px 40px' });
  // Пока картинки не загрузились, страница короткая и «конец» виден сразу. Ждём их.
  Promise.all($$('img', box).map(i => i.complete ? 0 : new Promise(r => { i.onload = i.onerror = r }))).then(() => { if (!gone) io.observe($('#end')) });
  const tm = setInterval(upd, 5000); upd();
  $('#bDone').onclick = async e => { if (L.done) return x.finish(); e.target.disabled = true; try { await rpc('done', { item: L.id }); x.finish() } catch (er) { oops(er); upd() } };
  return () => { gone = true; clearInterval(tm); io.disconnect() } }

const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1));[a[i], a[j]] = [a[j], a[i]] } return a };
function runTest(x) {
  const { L, url, box } = x, last = L.last, KEY = 'learn.test:' + ses.userId + ':' + L.id;
  const lastHtml = r => { if (!r) return ''; const bad = r.detail.filter(d => !d.ok); return `<div class="res${r.passed ? ' ok' : ''}"><b>${r.passed ? 'Тест сдан' : 'Тест не сдан'}: ${r.score}%</b><div>Верно ${r.detail.length - bad.length} из ${r.detail.length}, нужно ${L.pass}%.</div>${bad.length ? `<div style="margin-top:8px">Ошибки в вопросах:</div><ul>${bad.map(d => `<li>${esc(d.q)}</li>`).join('')}</ul>` : ''}</div>` };
  const img = q => url.get(q.img) ? `<img src="${esc(url.get(q.img))}" alt="Фото к вопросу">` : '';
  if (L.done) {
    const by = new Map(((last && last.passed && last.detail) || []).map(d => [d.id, d]));
    box.innerHTML = `<h1>${esc(L.title)}</h1>${last && last.passed ? lastHtml(last) : '<div class="res ok"><b>Тест засчитан</b></div>'}${L.body.map((q, n) => { const d = by.get(q.id); return `<fieldset class="q"><legend>${n + 1}. ${esc(q.q)}</legend>${img(q)}${q.opts.map(o => `<div class="o st${o.ok ? ' right' : ''}">${o.ok ? IC.done.replace('<svg', '<svg width="18" height="18" style="flex:none;margin-top:2px"').replace('пройдено', 'верный ответ') : ''}<span>${esc(o.t)}${d && d.a.includes(o.t) ? ' <span class="tag">ваш ответ</span>' : ''}</span></div>`).join('')}</fieldset>` }).join('')}<div class="foot"><button class="btn pri" id="bDone" type="button">${x.next ? 'Следующий' : 'К итогам'}</button></div>`;
    box.onclick = zoom; $('#bDone').onclick = x.finish; return }
  const start = () => {
    const ans = rd(KEY, {}), info = [plural(L.body.length, 'вопрос', 'вопроса', 'вопросов'), 'проходной балл ' + L.pass + '%', L.left == null ? 'попытки не ограничены' : 'осталось попыток: ' + L.left].join(', ');
    box.innerHTML = `<h1>${esc(L.title)}</h1><p class="mut" style="margin-top:0">${info}</p><form id="tf">${L.body.map((q, n) => `<fieldset class="q"><legend>${n + 1}. ${esc(q.q)}</legend>${img(q)}${q.multi ? '<div class="small mut" style="margin-bottom:6px">Верных ответов несколько</div>' : ''}${shuffle(q.opts).map(o => `<label class="o"><input type="${q.multi ? 'checkbox' : 'radio'}" name="${esc(q.id)}" value="${esc(o.id)}"${(ans[q.id] || []).includes(o.id) ? ' checked' : ''}><span>${esc(o.t)}</span></label>`).join('')}</fieldset>`).join('')}<div class="foot"><button class="btn pri" id="bSend">Завершить тест</button><span class="mut small" id="why"></span></div></form>`;
    const f = $('#tf'), get = () => Object.fromEntries(L.body.map(q => [q.id, $$('input:checked', f).filter(i => i.name === q.id).map(i => i.value)]));
    const upd = () => { const a = get(), k = L.body.filter(q => !a[q.id].length).length; $('#bSend').disabled = !!k; $('#why').textContent = k ? 'Без ответа: ' + k : '' };
    f.onchange = () => { wr(KEY, get()); upd() }; upd(); window.scrollTo(0, 0);
    f.onsubmit = async e => { e.preventDefault(); $('#bSend').disabled = true;
      try { await rpc('submit', { item: L.id, answers: get() }); localStorage.removeItem(KEY); say('Ответы проверены'); route() } catch (er) { oops(er); upd() } } };
  const out = L.left === 0;
  if (last && !last.passed || out) {
    box.innerHTML = `<h1>${esc(L.title)}</h1>${lastHtml(last)}${out ? '<p>Попытки закончились. Повторите материал и попросите администратора открыть тест ещё раз.</p>' : `<p>Вернитесь к урокам блока и попробуйте снова. ${L.left == null ? '' : 'Осталось попыток: ' + L.left + '.'}</p><button class="btn pri" id="bAgain" type="button">Пройти ещё раз</button>`}`;
    if (!out) $('#bAgain').onclick = start } else start();
  box.onclick = zoom }

/* ---------- администратор: курсы ---------- */
const cq = 'select=*&workspace_id=eq.' + encodeURIComponent(WS) + '&deleted_at=is.null&order=created_at';
const inq = a => 'in.(' + a.join(',') + ')';
async function vCourses(live) {
  shell('courses', 'Курсы'); const cs = await all('courses', cq), ids = cs.map(c => c.id);
  const [its, en] = ids.length ? await Promise.all([all('items', 'select=id,course_id,kind&deleted_at=is.null&course_id=' + inq(ids) + '&order=id'), all('enroll', 'select=course_id,user_id&course_id=' + inq(ids) + '&order=course_id,user_id')]) : [[], []];
  if (!live()) return; const n = (c, k) => its.filter(i => i.course_id === c.id && i.kind === k).length;
  app.innerHTML = '<div class="head"><span class="sp"></span><button class="btn pri" id="bNew" type="button">+ Новый курс</button></div>' + (cs.length ? '<div class="cards">' + cs.map(c => `<section class="card cc"><div class="btns" style="justify-content:space-between;flex-wrap:nowrap;align-items:flex-start"><h2>${esc(c.title)}</h2><span class="tag ${c.published ? 'ok' : ''}">${c.published ? 'Опубликован' : 'Черновик'}</span></div>${c.descr ? `<p>${esc(c.descr)}</p>` : ''}<div class="small mut">${plural(n(c, 'lesson'), 'урок', 'урока', 'уроков')}, ${plural(n(c, 'test'), 'тест', 'теста', 'тестов')}, ${plural(en.filter(e => e.course_id === c.id).length, 'ученик', 'ученика', 'учеников')}</div><div class="btns" style="margin-top:auto"><a class="btn pri" href="#/edit/${c.id}">Открыть</a><a class="btn" href="#/progress/${c.id}">Прогресс</a></div></section>`).join('') + '</div>' : '<div class="empty">Курсов пока нет. Нажмите «Новый курс»: внутри сразу будут блок, урок и тест.</div>');
  $('#bNew').onclick = async e => { e.target.disabled = true; try {
    const [c] = await send('POST', 'courses', '', { workspace_id: WS, title: 'Новый курс' }, 'return=representation');
    await send('POST', 'items', '', trio(c.id, 0, 1)); go('#/edit/' + c.id) } catch (er) { oops(er); e.target.disabled = false } } }
const mkItem = (course_id, pos, kind, title) => ({ id: uid(), course_id, pos, kind, title });
const trio = (c, p, n) => [mkItem(c, p, 'block', 'Блок ' + n), mkItem(c, p + 1, 'lesson', 'Новый урок'), mkItem(c, p + 2, 'test', 'Тест по блоку ' + n)];

/* ---------- администратор: редактор курса ---------- */
// Что мешает ученику пройти тест.
const testBad = body => { if (!body.length) return 'нет вопросов'; for (const [n, q] of body.entries()) { const o = q.opts.filter(z => z.t.trim()); if (!q.q.trim()) return `вопрос ${n + 1} без текста`; if (o.length < 2) return `в вопросе ${n + 1} меньше двух вариантов`; if (o.length !== q.opts.length) return `в вопросе ${n + 1} пустой вариант`; if (new Set(o.map(z => z.t.trim())).size < o.length) return `в вопросе ${n + 1} одинаковые варианты`; if (!o.some(z => z.ok)) return `в вопросе ${n + 1} не отмечен верный ответ` } return '' };
async function vEdit(live, cid, iid) {
  const [c] = await sb(T + 'courses?' + cq + '&id=eq.' + cid); if (!live()) return;
  if (!c) { shell('courses', 'Курсы'); app.innerHTML = '<div class="empty">Курс не найден</div>'; return }
  let its = await all('items', 'select=*&deleted_at=is.null&course_id=eq.' + cid + '&order=pos,id'); if (!live()) return;
  shell('courses', c.title);
  const cur = its.find(i => i.id === iid) || null;
  app.innerHTML = `<div class="head"><a class="btn" href="#/courses">← Курсы</a><span class="tag ${c.published ? 'ok' : ''}">${c.published ? 'Опубликован' : 'Черновик, ученики не видят'}</span><span class="sp"></span><a class="btn" href="#/progress/${cid}">Прогресс</a><button class="btn" id="bPub" type="button">${c.published ? 'Снять с публикации' : 'Опубликовать'}</button></div>
    <div class="two"><nav class="side" aria-label="Содержание курса"><button class="it" type="button" data-i=""${cur ? '' : ' aria-current="true"'}><span class="t"><b>О курсе</b></span></button><div class="list">${its.map((i, n) => `<button class="${i.kind === 'block' ? 'it blk0' : 'it'}" type="button" data-i="${i.id}"${cur === i ? ' aria-current="true"' : ''}>${IC[i.kind] || ''}<span class="t"${i.kind === 'block' ? ' style="font-weight:700"' : ''}>${esc(i.title || 'Без названия')}</span></button><span class="mv"><button class="btn sm" type="button" data-mv="-1"${n ? '' : ' disabled'} aria-label="Выше">↑</button><button class="btn sm" type="button" data-mv="1"${n < its.length - 1 ? '' : ' disabled'} aria-label="Ниже">↓</button><button class="btn sm danger" type="button" data-rm>Удалить</button></span>`).join('')}</div>
    <div class="btns" style="padding:12px 10px 4px"><button class="btn sm" type="button" data-add="lesson">+ Урок</button><button class="btn sm" type="button" data-add="test">+ Тест</button><button class="btn sm" type="button" data-add="block">+ Блок</button></div></nav><section class="card" id="pane"></section></div>`;
  const reorder = list => send('POST', 'items', 'on_conflict=id', list.map((i, pos) => ({ id: i.id, course_id: cid, kind: i.kind, pos })), 'resolution=merge-duplicates');
  const guard = f => async e => { if (!askLeave()) return; dirty = false; const b = e && e.target; if (b && b.tagName === 'BUTTON') b.disabled = true; try { await f(e) } catch (er) { oops(er); if (b) b.disabled = false } };
  $('.side .list').parentNode.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.i !== undefined) return go(b.dataset.i ? `#/edit/${cid}/${b.dataset.i}` : '#/edit/' + cid);
    if (b.dataset.mv) return guard(async () => { const k = its.indexOf(cur), j = k + +b.dataset.mv;[its[k], its[j]] = [its[j], its[k]]; await reorder(its); route() })({ target: b });
    if (b.dataset.rm !== undefined) { if (confirm(cur.kind === 'block' ? 'Удалить заголовок блока? Уроки останутся.' : `Удалить «${cur.title}»? Его прогресс у учеников тоже исчезнет из отчёта.`)) { dirty = false; guard(async () => { await send('PATCH', 'items', 'id=eq.' + cur.id, { deleted_at: new Date().toISOString() }); await dropFiles(filesOf(cur.kind, cur.body)); go('#/edit/' + cid) })({ target: b }) } return }
    if (b.dataset.add) guard(async () => { const kind = b.dataset.add; let add, at = cur ? its.indexOf(cur) + 1 : its.length;
      if (kind === 'block') { at = its.length; add = trio(cid, 0, its.filter(i => i.kind === 'block').length + 1) }
      else { if (kind === 'lesson' && its[at - 1] && its[at - 1].kind === 'test') at--; add = [mkItem(cid, 0, kind, kind === 'test' ? 'Новый тест' : 'Новый урок')] }
      const list = its.slice(); list.splice(at, 0, ...add); add.forEach(i => { i.pos = list.indexOf(i) }); await send('POST', 'items', '', add); await reorder(list); go(`#/edit/${cid}/${add[kind === 'block' ? 1 : 0].id}`) })({ target: b }) });
  $('#bPub').onclick = guard(async () => {
    if (!c.published) {
      const st = its.filter(i => i.kind !== 'block'); if (!st.length) throw new Error('В курсе нет уроков');
      for (const i of its) if (i.kind === 'test') { const w = testBad(i.body); if (w) throw new Error(`Тест «${i.title}»: ${w}`) }
      const warn = its.filter(i => i.kind === 'lesson' && !i.body.length).map(i => `урок «${i.title}» пустой`);
      let b = null, lk = ''; const chk = () => { if (lk === 'lesson') warn.push(b ? `«${b.title}» заканчивается без теста` : 'в конце нет теста') };
      its.forEach(i => { if (i.kind === 'block') { chk(); b = i; lk = '' } else lk = i.kind }); chk();
      if (warn.length && !confirm('Проверьте курс:\n- ' + warn.join('\n- ') + '\n\nВсё равно опубликовать?')) { $('#bPub').disabled = false; return } }
    else if (!confirm('Ученики перестанут видеть курс. Прогресс сохранится. Снять с публикации?')) { $('#bPub').disabled = false; return }
    await send('PATCH', 'courses', 'id=eq.' + cid, { published: !c.published, updated_at: new Date().toISOString() }); say(c.published ? 'Курс снят с публикации' : 'Курс опубликован', 'ok'); route() });
  if (!cur) paneCourse(c); else if (cur.kind === 'block') paneBlock(cur); else await paneItem(c, cur, live) }
const mark = () => { dirty = true; const s = $('#svs'); if (s) { s.textContent = 'Не сохранено'; s.style.color = 'var(--warn)' } };
const saveBar = '<div class="btns"><button class="btn pri" id="bSave" type="button">Сохранить</button><span class="small mut" id="svs"></span></div>';
async function doSave(f) { const b = $('#bSave'); b.disabled = true; try { await f(); dirty = false; say('Сохранено', 'ok'); return true } catch (e) { oops(e) } finally { b.disabled = false } }
function paneCourse(c) {
  $('#pane').innerHTML = `<div class="dlg" style="padding:0"><label class="f">Название курса<input id="cT" maxlength="160" value="${esc(c.title)}"></label><label class="f">О чём курс<textarea id="cD" rows="4">${esc(c.descr)}</textarea></label><div class="btns" style="justify-content:space-between">${saveBar}<button class="btn danger" id="bDel" type="button">Удалить курс</button></div><p class="mut small" style="margin:0">Урок открывается, когда пройдено всё, что стоит выше. Блок объединяет уроки, в конце блока ставьте тест.</p></div>`;
  $('#pane').oninput = mark;
  $('#bSave').onclick = async () => { const title = $('#cT').value.trim(); if (!title) return say('Введите название курса', 'err'); if (await doSave(() => send('PATCH', 'courses', 'id=eq.' + c.id, { title, descr: $('#cD').value.trim(), updated_at: new Date().toISOString() }))) route() };
  $('#bDel').onclick = async () => { if (!confirm(`Удалить курс «${c.title}»? Ученики потеряют к нему доступ.`)) return; try { await send('PATCH', 'courses', 'id=eq.' + c.id, { deleted_at: new Date().toISOString(), published: false }); const its = await all('items', 'select=kind,body&course_id=eq.' + c.id + '&order=pos,id'); await dropFiles(its.flatMap(i => filesOf(i.kind, i.body))); dirty = false; go('#/courses') } catch (e) { oops(e) } } }
function paneBlock(i) {
  $('#pane').innerHTML = `<div class="dlg" style="padding:0"><label class="f">Название блока<input id="cT" maxlength="160" value="${esc(i.title)}"></label>${saveBar}</div>`; $('#pane').oninput = mark;
  $('#bSave').onclick = async () => { if (await doSave(() => send('PATCH', 'items', 'id=eq.' + i.id, { title: $('#cT').value.trim() || 'Блок', updated_at: new Date().toISOString() }))) route() } }

/* загрузка файлов */
async function shrink(f) {
  if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return f;
  try { const b = await createImageBitmap(f), k = Math.min(1, 1800 / Math.max(b.width, b.height)); if (k === 1 && f.size < 700000) return f;
    const c = document.createElement('canvas'); c.width = Math.round(b.width * k); c.height = Math.round(b.height * k); const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height);
    const r = await new Promise(ok => c.toBlob(ok, 'image/jpeg', .86)); return r && r.size < f.size ? r : f } catch (e) { return f } }
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm', 'application/pdf': 'pdf' };
async function upload(cid, iid, file) {
  if (!EXT[file.type]) throw new Error(/^video|\.mov$/i.test(file.type + file.name) ? 'Видео нужно в формате MP4. На iPhone: Настройки, Камера, Форматы, «Наиболее совместимые»' : 'Этот формат не подходит. Нужны JPG, PNG, WEBP, GIF, MP4, WEBM или PDF');
  const f = await shrink(file); if (f.size > 52428800) throw new Error(`Файл ${Math.round(f.size / 1048576)} МБ, а можно до 50 МБ. Загрузите видео на YouTube с доступом по ссылке и вставьте ссылку`);
  const path = `${cid}/${iid}/${uid()}.${EXT[f.type]}`, tk = await token();
  await new Promise((ok, no) => { const x = new XMLHttpRequest(); x.open('POST', cfg.url + '/storage/v1/object/learn/' + path); x.setRequestHeader('apikey', cfg.key); x.setRequestHeader('Authorization', 'Bearer ' + tk); x.setRequestHeader('Content-Type', f.type);
    x.upload.onprogress = e => { if (e.lengthComputable && f.size > 2e6) say('Загружаю: ' + Math.round(100 * e.loaded / e.total) + '%') };
    x.onload = () => { if (x.status < 300) return ok(); let m = ''; try { m = JSON.parse(x.responseText).message } catch (e) { /* пусто */ } no(new Error('Файл не загрузился: ' + (/exceeded|too large/i.test(m) ? 'слишком большой' : m || x.status))) }; x.onerror = () => no(new Error('Файл не загрузился: нет связи')); x.send(f) });
  return path }
const pick = (accept, many) => new Promise(ok => { const f = $('#fUp'); f.accept = accept; f.multiple = !!many; f.value = ''; f.onchange = () => ok([...f.files]); f.click() });

async function paneItem(c, it, live) {
  const test = it.kind === 'test', B = JSON.parse(JSON.stringify(it.body || [])), url = await signed(filesOf(it.kind, B)); if (!live()) return;
  const fresh = [];
  $('#pane').innerHTML = `<div class="dlg" style="padding:0"><div class="row"><label class="f" style="flex:3">${test ? 'Название теста' : 'Название урока'}<input id="iT" maxlength="200" value="${esc(it.title)}"></label>${test ? `<label class="f">Проходной балл, %<input id="iP" type="number" min="1" max="100" value="${it.pass}"></label><label class="f">Попыток, 0 без лимита<input id="iN" type="number" min="0" value="${it.tries}"></label>` : `<label class="f">Не меньше минут<input id="iM" type="number" min="0" value="${it.min_min}"></label>`}</div></div>
    <div class="btns stick">${saveBar}<button class="btn" id="bPrev" type="button">Посмотреть как ученик</button></div><div id="blk"></div><div class="add" id="adds"></div>`;
  $('#pane').addEventListener('input', mark);
  const box = $('#blk'), pull = () => test ? pullQ() : pullB();
  /* уроки */
  const head = (n, l, extra = '') => `<header><span>${l}</span><span class="sp"></span>${extra}<button class="btn" type="button" data-up="${n}" aria-label="Выше"${n ? '' : ' disabled'}>↑</button><button class="btn" type="button" data-dn="${n}" aria-label="Ниже"${n < B.length - 1 ? '' : ' disabled'}>↓</button><button class="btn danger" type="button" data-del="${n}">Удалить</button></header>`;
  const cap = b => `<input class="in" data-f="cap" placeholder="Подпись, если нужна" value="${esc(b.cap || '')}" style="margin-top:8px">`;
  const drawB = () => { box.innerHTML = B.map((b, n) => `<div class="eb" data-n="${n}">` + ({
      text: () => head(n, 'Текст', '<button class="btn" type="button" data-cmd="bold" title="Жирный"><b>Ж</b></button><button class="btn" type="button" data-cmd="h3">Заголовок</button><button class="btn" type="button" data-cmd="insertUnorderedList">Список</button><button class="btn" type="button" data-cmd="insertOrderedList">1. 2. 3.</button>') + `<div class="in0 rt" contenteditable="true" role="textbox" aria-label="Текст урока" data-ph="Введите текст или вставьте из Word">${clean(b.html)}</div>`,
      photo: () => head(n, 'Фото') + `<div class="in0">${url.get(b.path) ? `<img src="${esc(url.get(b.path))}" alt="">` : 'Файл не найден'}${cap(b)}</div>`,
      file: () => head(n, 'Файл PDF') + `<div class="in0"><input class="in" data-f="name" value="${esc(b.name || '')}" placeholder="Название файла"></div>`,
      video: () => head(n, 'Видео') + `<div class="in0">${b.path ? `<video controls preload="metadata" src="${esc(url.get(b.path) || '')}"></video>` : `<input class="in" data-f="link" value="${esc(b.link || '')}" placeholder="Ссылка на YouTube">`}${cap(b)}</div>`,
      table: () => head(n, 'Таблица', '<button class="btn" type="button" data-tb="r+">+ строка</button><button class="btn" type="button" data-tb="c+">+ столбец</button><button class="btn" type="button" data-tb="r-">− строка</button><button class="btn" type="button" data-tb="c-">− столбец</button>') + `<div class="in0"><div class="tw"><table class="tb">${b.rows.map(r => '<tr>' + r.map(x => `<td contenteditable="plaintext-only">${esc(x)}</td>`).join('') + '</tr>').join('')}</table></div><label class="ck small"><input type="checkbox" data-f="head"${b.head ? ' checked' : ''}>Первая строка — заголовок</label>${cap(b)}<div class="small mut" style="margin-top:6px">Таблицу из Excel можно вставить прямо в ячейку</div></div>`
    }[b.t] || (() => head(n, 'Блок')))() + '</div>').join('') || '<div class="empty" style="margin-bottom:14px">Урок пустой. Добавьте текст, фото, таблицу или видео.</div>' };
  const pullB = () => $$('.eb', box).forEach(e => { const b = B[+e.dataset.n]; if (b.t === 'text') b.html = clean($('.rt', e).innerHTML); if (b.t === 'table') b.rows = $$('tr', e).map(r => $$('td', r).map(d => d.innerText.replace(/\n$/, '').trim())); $$('[data-f]', e).forEach(f => { b[f.dataset.f] = f.type === 'checkbox' ? f.checked : f.value.trim() }) });
  /* тесты */
  const drawQ = () => { box.innerHTML = B.map((q, n) => `<div class="eb" data-n="${n}">${head(n, 'Вопрос ' + (n + 1), `<button class="btn" type="button" data-img>${q.img ? 'Убрать фото' : 'Фото'}</button>`)}<div class="in0"><textarea class="in" rows="2" data-q placeholder="Текст вопроса">${esc(q.q)}</textarea>${q.img ? `<div style="margin-top:8px">${url.get(q.img) ? `<img src="${esc(url.get(q.img))}" alt="">` : 'Фото не найдено'}</div>` : ''}<div class="small mut" style="margin:10px 0 6px">Отметьте верные ответы, один или несколько</div>${q.opts.map((o, k) => `<div class="op" data-o="${esc(o.id)}"><input type="checkbox" aria-label="Верный ответ"${o.ok ? ' checked' : ''}><input class="in" value="${esc(o.t)}" placeholder="Вариант ${k + 1}"><button class="btn sm" type="button" data-od="${k}" aria-label="Убрать вариант">×</button></div>`).join('')}<button class="lnk" type="button" data-oa>+ вариант</button></div></div>`).join('') || '<div class="empty" style="margin-bottom:14px">Вопросов пока нет</div>' };
  const pullQ = () => $$('.eb', box).forEach(e => { const q = B[+e.dataset.n]; q.q = $('[data-q]', e).value.trim(); $$('.op', e).forEach((r, k) => { q.opts[k].ok = $('[type=checkbox]', r).checked; q.opts[k].t = $('.in', r).value.trim() }) });
  const draw = () => test ? drawQ() : drawB(), re = (f, el) => { pull(); f(); draw(); mark(); if (el) { const e = $$('.eb', box)[el()]; e && e.scrollIntoView({ block: 'center' }); const i = e && $('.rt,[data-q],input.in', e); i && i.focus({ preventScroll: true }) } };
  const newQ = (q = '', opts) => ({ id: uid().slice(0, 8), q, opts: opts || [0, 1, 2].map(() => ({ id: uid().slice(0, 8), t: '', ok: false })) });
  const put = async (files, at) => { for (const f of files) { say('Загружаю…'); const path = await upload(c.id, it.id, f); fresh.push(path); (await signed([path])).forEach((v, k) => url.set(k, v)); if (!live()) return; re(() => B.splice(at++, 0, f.type === 'application/pdf' ? { t: 'file', path, name: f.name.replace(/\.pdf$/i, '') } : { t: /^video/.test(f.type) ? 'video' : 'photo', path, cap: '' })) } say('Загружено. Не забудьте сохранить', 'ok') };
  draw();
  $('#adds').innerHTML = test ? '<button class="btn" type="button" data-a="q">+ Вопрос</button><button class="btn" type="button" data-a="list">Вставить списком</button>' : '<span class="mut small">Добавить:</span><button class="btn" type="button" data-a="text">Текст</button><button class="btn" type="button" data-a="photo">Фото</button><button class="btn" type="button" data-a="table">Таблица</button><button class="btn" type="button" data-a="video">Видео файлом</button><button class="btn" type="button" data-a="link">Видео с YouTube</button><button class="btn" type="button" data-a="file">PDF</button>';
  $('#adds').onclick = async e => { const a = e.target.dataset.a, end = () => B.length - 1; if (!a) return; try {
    if (a === 'q') re(() => B.push(newQ()), end); if (a === 'list') { $('#insT').value = ''; $('#dIns').showModal() }
    if (a === 'text') re(() => B.push({ t: 'text', html: '' }), end); if (a === 'table') re(() => B.push({ t: 'table', head: true, rows: [['', '', ''], ['', '', ''], ['', '', '']], cap: '' }), end); if (a === 'link') re(() => B.push({ t: 'video', link: '', cap: '' }), end);
    if (a === 'photo') await put(await pick('image/jpeg,image/png,image/webp,image/gif', true), B.length); if (a === 'video') await put(await pick('video/*'), B.length); if (a === 'file') await put(await pick('application/pdf'), B.length) } catch (er) { oops(er) } };
  $('#insOk').onclick = () => { const qs = []; let q = null; $('#insT').value.split(/\r?\n/).forEach(l => { l = l.trim(); if (!l) { q = null; return } const m = l.match(/^([+\-–—])\s*(.+)$/); if (m && q) q.opts.push({ id: uid().slice(0, 8), t: m[2], ok: m[1] === '+' }); else if (q && !q.opts.length) q.q += ' ' + l; else qs.push(q = newQ(l.replace(/^\d+[.)]\s*/, ''), [])) });
    if (!qs.length) return say('Вопросов не нашлось', 'err'); $('#dIns').close(); re(() => B.push(...qs), () => B.length - qs.length); say('Добавлено: ' + plural(qs.length, 'вопрос', 'вопроса', 'вопросов'), 'ok') };
  box.addEventListener('mousedown', e => { if (e.target.closest('[data-cmd]')) e.preventDefault() });
  box.addEventListener('click', async e => { const b = e.target.closest('button'); if (!b) return; const d = b.dataset, el = b.closest('.eb'), n = +el.dataset.n;
    if (d.cmd) { const r = $('.rt', el); if (!r.contains(getSelection().anchorNode)) r.focus(); d.cmd === 'h3' ? document.execCommand('formatBlock', false, getSelection().anchorNode.parentElement.closest('h3') ? 'p' : 'h3') : document.execCommand(d.cmd); mark(); return }
    if (d.up !== undefined) re(() => { [B[n - 1], B[n]] = [B[n], B[n - 1]] }); if (d.dn !== undefined) re(() => { [B[n + 1], B[n]] = [B[n], B[n + 1]] });
    if (d.del !== undefined) { pull(); const x = B[n], full = test ? x.q : x.path || x.link || (x.html && textOf(x.html)) || (x.rows && x.rows.flat().some(Boolean)); if (!full || confirm(test ? 'Удалить вопрос?' : 'Удалить этот фрагмент урока?')) re(() => B.splice(n, 1)) }
    if (d.tb) re(() => { const r = B[n].rows; if (d.tb === 'r+') r.push(r[0].map(() => '')); if (d.tb === 'c+') r.forEach(x => x.push('')); if (d.tb === 'r-' && r.length > 1) r.pop(); if (d.tb === 'c-' && r[0].length > 1) r.forEach(x => x.pop()) });
    if (d.od !== undefined) re(() => B[n].opts.splice(+d.od, 1)); if (d.oa !== undefined) { re(() => B[n].opts.push({ id: uid().slice(0, 8), t: '', ok: false })); const i = $$('.op .in', $$('.eb', box)[n]); i[i.length - 1].focus() }
    if (d.img !== undefined) { if (B[n].img) return re(() => { delete B[n].img }); try { const [f] = await pick('image/jpeg,image/png,image/webp'); say('Загружаю…'); const p = await upload(c.id, it.id, f); fresh.push(p); (await signed([p])).forEach((v, k) => url.set(k, v)); if (live()) re(() => { B[n].img = p }); say('Фото добавлено', 'ok') } catch (er) { oops(er) } } });
  box.addEventListener('paste', e => { const el = e.target.closest && e.target.closest('.eb'); if (!el || test) return; const n = +el.dataset.n, cd = e.clipboardData, td = e.target.closest('td'), tx = cd.getData('text/plain');
    const pics = [...cd.files].filter(f => /^image\//.test(f.type)); if (pics.length && !tx) { e.preventDefault(); put(pics, n + 1).catch(oops); return }
    if (td && $('table.tb', el).contains(td) && B[n].t === 'table') { if (!/[\t\n]/.test(tx.trim())) return; e.preventDefault(); const y0 = td.parentNode.rowIndex, x0 = td.cellIndex, g = tx.replace(/\r/g, '').replace(/\n+$/, '').split('\n').map(l => l.split('\t'));
      re(() => { const r = B[n].rows, w = Math.max(r[0].length, x0 + Math.max(...g.map(l => l.length))); while (r.length < y0 + g.length) r.push([]); r.forEach(l => { while (l.length < w) l.push('') }); g.forEach((l, y) => l.forEach((v, x) => { r[y0 + y][x0 + x] = v.trim() })) }); return }
    if (e.target.closest('.rt')) { const h = cd.getData('text/html'); if (h) { e.preventDefault(); document.execCommand('insertHTML', false, clean(h)); mark() } } });
  $('#bPrev').onclick = () => { pull(); const d = $('#dDet'); const fake = { title: $('#iT').value, body: B };
    $('.dlg', d).innerHTML = `<div class="btns" style="justify-content:space-between"><span class="tag">Так увидит ученик</span><button class="btn" type="button" data-close>Закрыть</button></div><div><h1 style="margin-bottom:14px">${esc(fake.title)}</h1>${test ? B.map((q, n) => `<fieldset class="q"><legend>${n + 1}. ${esc(q.q)}</legend>${url.get(q.img) ? `<img src="${esc(url.get(q.img))}" alt="">` : ''}${q.opts.map(o => `<label class="o"><input type="${q.opts.filter(z => z.ok).length > 1 ? 'checkbox' : 'radio'}" name="p${n}"><span>${esc(o.t)}</span></label>`).join('')}</fieldset>`).join('') : blocks(B, url)}</div>`; d.showModal() };
  $('#bSave').onclick = async () => {
    pull(); if (test) B.forEach(q => { if (q.opts.filter(o => o.t).length > 1) q.opts = q.opts.filter(o => o.t || o.ok) }); const num = (s, d, lo, hi) => { const v = parseInt($(s).value, 10); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d };
    const w = test ? testBad(B) : ''; if (w && c.published) { draw(); return say('Курс уже опубликован, тест нельзя сохранить: ' + w, 'err') }
    const bl = B.find(b => b.t === 'video' && !b.path && !/^https?:\/\//i.test(b.link || '')); if (!test && bl) return say('Вставьте ссылку на видео целиком, начиная с https://', 'err');
    const d = Object.assign({ title: $('#iT').value.trim() || (test ? 'Тест' : 'Урок'), body: B, updated_at: new Date().toISOString() }, test ? { pass: num('#iP', 80, 1, 100), tries: num('#iN', 3, 0, 99) } : { min_min: num('#iM', 0, 0, 600) });
    if (!await doSave(() => send('PATCH', 'items', 'id=eq.' + it.id, d))) return;
    // Файлы, которых в уроке больше нет, удаляем: место в хранилище ограничено.
    const keep = new Set(filesOf(it.kind, B)), gone = [...new Set([...filesOf(it.kind, it.body), ...fresh])].filter(p => !keep.has(p));
    await dropFiles(gone);
    if (w) say('Сохранено. До публикации исправьте: ' + w); const y = scrollY; await route(); window.scrollTo(0, y) } }
document.addEventListener('click', e => { if (e.target.matches('[data-close]')) e.target.closest('dialog').close() });

/* ---------- администратор: ученики ---------- */
const loadStu = () => all('students', 'select=*&workspace_id=eq.' + encodeURIComponent(WS) + '&order=name,email');
async function vStudents(live) {
  shell('students', 'Ученики');
  const [st, cs, staff] = await Promise.all([loadStu(), all('courses', cq), rpc('staff', { ws: WS })]), en = cs.length ? await all('enroll', 'select=course_id,user_id&course_id=' + inq(cs.map(c => c.id)) + '&order=course_id,user_id') : []; if (!live()) return;
  const mine = s => cs.filter(c => en.some(e => e.course_id === c.id && e.user_id === s.user_id));
  app.innerHTML = `<form class="card" id="fAdd" style="margin-bottom:16px"><div class="row"><label class="f">Email для входа<input name="mail" type="email" list="staff" required autocomplete="off"></label><label class="f">Имя и фамилия<input name="fio" required></label><button class="btn pri">Добавить ученика</button></div><datalist id="staff">${staff.map(m => `<option value="${esc(m)}">`).join('')}</datalist><div class="small mut" style="margin-top:8px">Сотрудники Office уже могут входить, просто выберите email. Для нового человека сначала создайте вход в Supabase: Authentication, Add user. В раздел «Доступ» его не добавляйте, тогда он увидит только обучение.</div>${staff.length ? `<div class="btns" style="margin-top:12px"><span class="small">Сотрудники Office, которых здесь ещё нет:</span>${staff.map(m => `<button class="btn sm" type="button" data-mail="${esc(m)}">+ ${esc(m)}</button>`).join('')}</div>` : ''}</form>
    ${st.length ? `<div class="card scroll"><table class="tbl"><thead><tr><th>Ученик</th><th>Курсы</th><th></th></tr></thead><tbody>${st.map((s, n) => `<tr><td><b>${esc(s.name || s.email)}</b>${s.active ? '' : ' <span class="tag bad">доступ закрыт</span>'}<div class="small mut">${esc(s.email)}</div></td><td>${mine(s).map(c => `<span class="tag acc" style="margin:2px 4px 2px 0;white-space:normal">${esc(c.title)}</span>`).join('') || '<span class="mut">не назначены</span>'}</td><td style="text-align:right"><button class="btn sm" type="button" data-s="${n}">Изменить</button></td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Учеников пока нет</div>'}`;
  const edit = s => { const d = $('#dStu'), f = $('form', d), has = new Set(mine(s).map(c => c.id));
    f.innerHTML = `<h2>${esc(s.name || s.email)}</h2><label class="f">Имя и фамилия<input id="sN" value="${esc(s.name)}"></label><div><div class="small mut">Назначенные курсы</div>${cs.map(c => `<label class="ck"><input type="checkbox" value="${c.id}"${has.has(c.id) ? ' checked' : ''}><span>${esc(c.title)}${c.published ? '' : ' <span class="tag">черновик</span>'}</span></label>`).join('') || '<div>Сначала создайте курс</div>'}</div><label class="ck"><input type="checkbox" id="sA"${s.active ? ' checked' : ''}><span>Доступ к обучению открыт</span></label><div class="btns"><button class="btn" type="button" data-close>Отмена</button><button class="btn pri" id="sOk">Сохранить</button></div>`;
    f.onsubmit = async e => { e.preventDefault(); $('#sOk').disabled = true; const on = $$('input[value]', f).filter(i => i.type === 'checkbox' && i.checked && i.id !== 'sA').map(i => i.value), add = on.filter(i => !has.has(i)), del = [...has].filter(i => !on.includes(i));
      try { await send('PATCH', 'students', `workspace_id=eq.${encodeURIComponent(WS)}&user_id=eq.${s.user_id}`, { name: $('#sN').value.trim(), active: $('#sA').checked });
        if (add.length) await send('POST', 'enroll', '', add.map(course_id => ({ course_id, user_id: s.user_id })), 'resolution=ignore-duplicates'); if (del.length) await send('DELETE', 'enroll', `user_id=eq.${s.user_id}&course_id=${inq(del)}`);
        d.close(); say('Сохранено', 'ok'); route() } catch (er) { oops(er); $('#sOk').disabled = false } }; d.showModal() };
  app.onclick = null; $$('[data-s]').forEach(b => b.onclick = () => edit(st[+b.dataset.s]));
  $$('[data-mail]').forEach(b => b.onclick = () => { $('#fAdd').mail.value = b.dataset.mail; $('#fAdd').fio.focus() });
  $('#fAdd').onsubmit = async e => { e.preventDefault(); const f = e.target, b = $('.pri', f); b.disabled = true;
    try { const id = await rpc('add_student', { ws: WS, mail: f.mail.value, fio: f.fio.value }); await vStudents(live); const s = (await loadStu()).find(x => x.user_id === id); say('Ученик добавлен, назначьте курсы', 'ok');
      if (s && live()) edit(s) } catch (er) { oops(er); b.disabled = false } } }

/* ---------- администратор: прогресс ---------- */
async function vProgress(live, cid) {
  shell('progress', 'Прогресс'); const cs = await all('courses', cq); if (!live()) return;
  if (!cs.length) { app.innerHTML = '<div class="empty">Сначала создайте курс</div>'; return }
  const c = cs.find(x => x.id === cid) || cs.find(x => x.published) || cs[0], q = 'course_id=eq.' + c.id;
  const [its, st, en, pr, at] = await Promise.all([all('items', 'select=id,kind,title,pos,tries,pass&deleted_at=is.null&' + q + '&order=pos,id'), loadStu(), all('enroll', 'select=user_id,created_at&' + q + '&order=user_id'), all('progress', 'select=*&' + q + '&order=item_id,user_id'), all('attempts', 'select=*&' + q + '&order=at,id')]); if (!live()) return;
  const S = its.filter(i => i.kind !== 'block'), sid = new Set(S.map(i => i.id)), by = new Map(st.map(s => [s.user_id, s]));
  const R = en.map(e => { const s = by.get(e.user_id) || { user_id: e.user_id, name: 'Удалённый ученик', email: '' }, P = new Map(pr.filter(p => p.user_id === e.user_id && sid.has(p.item_id)).map(p => [p.item_id, p])), A = at.filter(a => a.user_id === e.user_id && sid.has(a.item_id));
    const n = S.filter(i => P.get(i.id)?.done_at).length, cur = S.find(i => !P.get(i.id)?.done_at), p = cur && P.get(cur.id), used = cur ? A.filter(a => a.item_id === cur.id).length : 0;
    const stuck = !!(cur && cur.kind === 'test' && cur.tries && used >= cur.tries + (p ? p.extra : 0)), seen = [...P.values()].map(z => z.seen_at).concat(A.map(a => a.at)).sort().pop();
    const best = S.filter(i => i.kind === 'test').map(i => Math.max(-1, ...A.filter(a => a.item_id === i.id).map(a => a.score))).filter(v => v >= 0);
    return { s, P, A, n, cur, stuck, seen, sec: [...P.values()].reduce((a, z) => a + z.seconds, 0), avg: best.length ? Math.round(best.reduce((a, b) => a + b) / best.length) : null, state: S.length && n === S.length ? ['ok', 'Завершил'] : stuck ? ['bad', 'Нет попыток'] : P.size ? ['acc', 'Учится'] : ['', 'Не начал'] } })
    .sort((a, b) => b.stuck - a.stuck || a.s.name.localeCompare(b.s.name, 'ru'));
  const cnt = k => R.filter(r => r.state[1] === k).length;
  // Вопросы, где ошибаются чаще: повод переписать урок, а не ругать учеников.
  const hard = new Map(); at.filter(a => sid.has(a.item_id)).forEach(a => a.detail.forEach(d => { const h = hard.get(a.item_id + d.id) || { q: d.q, t: its.find(i => i.id === a.item_id).title, n: 0, bad: 0 }; h.n++; if (!d.ok) h.bad++; hard.set(a.item_id + d.id, h) }));
  const H = [...hard.values()].filter(h => h.bad).sort((a, b) => b.bad / b.n - a.bad / a.n || b.bad - a.bad).slice(0, 8);
  app.innerHTML = `<div class="head"><label class="f" style="min-width:min(340px,100%)">Курс<select id="pc">${cs.map(x => `<option value="${x.id}"${x === c ? ' selected' : ''}>${esc(x.title)}${x.published ? '' : ' (черновик)'}</option>`).join('')}</select></label><span class="mut" style="align-self:end;padding-bottom:9px">${R.length ? ['Завершил', 'Учится', 'Нет попыток', 'Не начал'].filter(cnt).map(k => k.toLowerCase() + ': ' + cnt(k)).join(', ') : ''}</span><span class="sp"></span><button class="btn" id="pr" type="button">Обновить</button></div>
    ${R.length ? `<div class="card scroll"><table class="tbl"><thead><tr><th>Ученик</th><th>Состояние</th><th>Пройдено</th><th>Сейчас на</th><th>Тесты, лучший балл</th><th>Время</th><th>Был(а)</th></tr></thead><tbody>${R.map((r, n) => `<tr class="go" data-r="${n}"><td><button class="lnk" type="button" style="padding:0;font-weight:600;text-align:left">${esc(r.s.name || r.s.email)}</button><div class="small mut">${esc(r.s.email)}</div></td><td><span class="tag ${r.state[0]}">${r.state[1]}</span></td><td style="min-width:130px">${bar(r.n, S.length)}<div class="small mut">${r.n} из ${S.length}</div></td><td>${r.cur ? esc(r.cur.title) : '—'}</td><td>${r.avg == null ? '—' : r.avg + '%'}</td><td>${dur(r.sec)}</td><td class="small">${when(r.seen)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Курс никому не назначен. Откройте «Ученики» и отметьте этот курс.</div>'}
    ${H.length ? `<div class="card scroll" style="margin-top:16px"><h2 style="margin-bottom:6px">Где чаще ошибаются</h2><table class="tbl"><thead><tr><th>Вопрос</th><th>Тест</th><th>Ошиблись</th></tr></thead><tbody>${H.map(h => `<tr><td>${esc(h.q)}</td><td>${esc(h.t)}</td><td style="white-space:nowrap">${h.bad} из ${h.n}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
  $('#pc').onchange = e => go('#/progress/' + e.target.value); $('#pr').onclick = route;
  const show = r => { const d = $('#dDet');
    $('.dlg', d).innerHTML = `<div class="btns" style="justify-content:space-between"><div><h2>${esc(r.s.name || r.s.email)}</h2><div class="small mut">${esc(c.title)}, пройдено ${r.n} из ${S.length}</div></div><button class="btn" type="button" data-close>Закрыть</button></div><div class="scroll"><table class="tbl"><thead><tr><th>Урок</th><th>Открыт</th><th>Пройден</th><th>Время</th><th></th></tr></thead><tbody>${S.map(i => { const p = r.P.get(i.id), A = r.A.filter(a => a.item_id === i.id);
      return `<tr><td><b>${esc(i.title)}</b>${A.length ? `<details class="small"><summary>${plural(A.length, 'попытка', 'попытки', 'попыток')}: ${A.map(a => a.score + '%').join(', ')}</summary>${A.map(a => `<div style="margin:8px 0">${when(a.at)}, ${a.score}%, ${a.passed ? 'сдан' : 'не сдан'}<ul style="margin:2px 0;padding-left:18px">${a.detail.map(x => `<li style="color:${x.ok ? 'var(--ok)' : 'var(--bad)'}">${esc(x.q)} <span class="mut">Ответ: ${esc(x.a.join('; ')) || 'нет'}</span></li>`).join('')}</ul></div>`).join('')}</details>` : ''}</td><td class="small">${when(p?.opened_at)}</td><td class="small">${p?.done_at ? when(p.done_at) + (p.done_by ? '<div class="mut">засчитал ' + esc(p.done_by) + '</div>' : '') : '—'}</td><td class="small">${p ? dur(p.seconds) : '—'}</td><td style="text-align:right;white-space:nowrap">${p?.done_at ? `<button class="lnk small" data-x="reset" data-i="${i.id}">Пройти заново</button>` : `${i.kind === 'test' && A.length && i.tries ? `<button class="lnk small" data-x="tries" data-i="${i.id}">Дать попытки</button> ` : ''}<button class="lnk small" data-x="pass" data-i="${i.id}">Засчитать</button>`}</td></tr>` }).join('')}</tbody></table></div>`;
    $('.dlg', d).onclick = async e => { const b = e.target.closest('[data-x]'); if (!b) return; const i = S.find(z => z.id === b.dataset.i), x = b.dataset.x;
      if (!confirm({ pass: `Засчитать «${i.title}» без прохождения?`, reset: `Отменить прохождение «${i.title}»? Следующие непройденные уроки закроются, пока ученик не пройдёт его снова.`, tries: `Дать ещё ${plural(i.tries, 'попытку', 'попытки', 'попыток')} на «${i.title}»?` }[x])) return;
      b.disabled = true; try { await rpc('fix', { item: i.id, who: r.s.user_id, act: x }); d.close(); say('Готово', 'ok'); await route() } catch (er) { oops(er); b.disabled = false } }; if (!d.open) d.showModal() };
  $$('[data-r]').forEach(t => t.onclick = () => show(R[+t.dataset.r])) }

$('#bOut').onclick = async () => { if (!askLeave()) return; dirty = false; try { await fetch(cfg.url + '/auth/v1/logout', { method: 'POST', headers: { apikey: cfg.key, Authorization: 'Bearer ' + ses.accessToken } }) } catch (e) { /* выходим и без связи */ } saveSes(Object.assign({}, NOSES)); if (leave) { leave = null } location.hash = '#/'; location.reload() };
route();
})();
