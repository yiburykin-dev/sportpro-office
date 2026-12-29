/* Скрипт продаж SPORTPRO: разговор с клиентом, карточки, вопросы. База: supabase/sales-calls.sql.
   Каждая карточка сохраняется отдельно и только если её не изменил коллега. */
(() => {
'use strict';
const CFG_KEY = 'workspace-tables.cloud.supabase', SES_KEY = 'workspace-tables.cloud.session';
const DEF = { url: 'https://urzfbbtmkombzsmbmusw.supabase.co', key: 'sb_publishable_B8lkp9aldgRNOl2ptdSPew_xrWCtx-n', workspace: 'sportpro-main' };
const rd = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v } catch (e) { return d } };
const wr = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch (e) { /* хранилище недоступно */ } };
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
/* ---------- вход: общая с Office сессия ---------- */
const cfg = Object.assign({}, DEF, rd(CFG_KEY, {})); cfg.url = String(cfg.url).replace(/\/+$/, '').replace(/\/rest\/v1$/i, '');
const NOSES = { accessToken: '', refreshToken: '', expiresAt: 0, userId: '', email: '' };
let ses = Object.assign({}, NOSES, rd(SES_KEY, {})), loginP = null, refP = null;
const rawSes = () => { try { return localStorage.getItem(SES_KEY) || '' } catch (e) { return '' } };
let sesRaw = rawSes(); const saveSes = s => { ses = s; wr(SES_KEY, s); sesRaw = rawSes() };
// Вход общий на все вкладки. Его могли обновить или закрыть в другой вкладке: берём свежий, иначе старый ключ сбросит вход везде.
function syncSes() { const r = rawSes(); if (r === sesRaw) return false; sesRaw = r; const was = ses.userId; ses = Object.assign({}, NOSES, rd(SES_KEY, {}));
  if (was && ses.userId && ses.userId !== was) location.reload(); return true }
const fromAuth = (r, email) => ({ accessToken: r.access_token || '', refreshToken: r.refresh_token || '', expiresAt: Date.now() + (Number(r.expires_in) || 3600) * 1000, userId: (r.user && r.user.id) || '', email: (r.user && r.user.email) || email || '' });
async function auth(path, body) { const r = await fetch(cfg.url + '/auth/v1/' + path, { method: 'POST', headers: { apikey: cfg.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); const t = await r.text(); if (!r.ok) throw new Error(t || r.status); return t ? JSON.parse(t) : null }
function loginUI() {
  return loginP || (loginP = new Promise(ok => {
    const d = document.createElement('div'); d.className = 'login';
    d.innerHTML = '<form><img src="../assets/kp-logo.png" alt="SPORTPRO" style="width:210px;margin:4px auto"><h2 style="text-align:center">Скрипт продаж</h2><label>Email<input class="in" name="e" type="email" autocomplete="username" required></label><label>Пароль<input class="in" name="p" type="password" autocomplete="current-password" required></label><div class="er" role="alert"></div><button class="btn pri">Войти</button></form>';
    document.body.appendChild(d); const f = $('form', d); f.e.focus();
    f.onsubmit = async ev => { ev.preventDefault(); const b = $('button', f); b.disabled = true;
      try { const r = await auth('token?grant_type=password', { email: f.e.value.trim(), password: f.p.value }); saveSes(fromAuth(r, f.e.value.trim())); d.remove(); loginP = null; ok() }
      catch (e) { $('.er', f).textContent = e instanceof TypeError ? 'Нет связи с сервером' : 'Не удалось войти: проверьте email и пароль'; b.disabled = false } } })) }
async function token() {
  syncSes();
  // Одно обновление входа на все запросы сразу: повторный запрос с тем же ключом сбросил бы вход.
  if (ses.accessToken && ses.refreshToken && ses.expiresAt && Date.now() > ses.expiresAt - 60000) await (refP || (refP = (async () => {
    try { const r = await auth('token?grant_type=refresh_token', { refresh_token: ses.refreshToken }); saveSes(fromAuth(r, ses.email)) }
    catch (e) { if (e instanceof TypeError) throw new Error('нет связи с сервером'); if (!syncSes()) saveSes(Object.assign({}, NOSES)) } })().finally(() => { refP = null })));
  if (!ses.accessToken) await loginUI();
  return ses.accessToken }
async function sb(path, opt = {}) {
  for (let t = 0; t < 2; t++) {
    const tk = await token(); let r;
    try { r = await fetch(cfg.url + path, Object.assign({}, opt, { headers: Object.assign({ apikey: cfg.key, Authorization: 'Bearer ' + tk, 'Content-Type': 'application/json' }, opt.headers || {}) })) } catch (e) { throw new Error('Нет связи с сервером. Проверьте интернет и повторите') }
    if (r.status === 401 && t === 0) { if (!syncSes()) saveSes(Object.assign({}, NOSES)); continue }
    const x = await r.text(); let j = null; try { j = x ? JSON.parse(x) : null } catch (e) { /* не JSON */ }
    if (!r.ok) { const e = new Error((j && j.message) || 'Ошибка сервера ' + r.status); e.code = j && j.code; e.status = r.status; throw e }
    return j } }

/* ---------- общее ---------- */
const WS = encodeURIComponent(cfg.workspace), TT = '/rest/v1/sportpro_sales_talks', TS = '/rest/v1/sportpro_sales_script', TC = '/rest/v1/sportpro_clients';
const DRAFT = 'sportpro-sales.draft', CACHE = 'sportpro-sales.script', PREF = 'sportpro-sales.all';
const STATUS = ['Новый', 'Квалифицирован', 'КП', 'Сделка', 'Отказ'];
const J = o => JSON.stringify(o), copy = o => JSON.parse(J(o)), cn = v => String(v || '').replace(/\s+/g, ' ').trim(), low = s => String(s || '').toLowerCase().replace(/ё/g, 'е');
const dmy = d => d ? d.split('-').reverse().join('.') : '', today = () => { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-') };
const uid = () => crypto.randomUUID();
let sayT = 0;
const say = (t, tone = '') => { const e = $('#status'); clearTimeout(sayT); e.hidden = !t; e.textContent = t; e.className = 'toast ' + tone; if (t) sayT = setTimeout(() => { e.hidden = true }, tone === 'err' ? 8000 : 2500) };
const oops = e => say(e.message || String(e), 'err');
const noTable = e => e.status === 404 || e.code === '42P01' || e.code === 'PGRST205';
const NO_SQL = 'Карточки пока не сохраняются на сервере: владельцу нужно один раз выполнить supabase/sales-calls.sql в Supabase → SQL Editor. Ответы остаются в этом браузере.';
const box = t => { $('#box').hidden = !t; $('#box').textContent = t || '' };
const clip = t => navigator.clipboard.writeText(t).then(() => say('Скопировано', 'ok'), () => say('Не удалось скопировать: выделите текст вручную', 'err'));
// Окно с двумя кнопками. Закрытие по Esc возвращает null: ничего не делаем.
function ask(title, text, yes, no) { return new Promise(ok => { const d = $('#dAsk'); $('#aT').textContent = title; $('#aP').textContent = text; $('#aY').textContent = yes; $('#aN').textContent = no; let v = null;
  $('#aY').onclick = () => { v = true; d.close() }; $('#aN').onclick = () => { v = false; d.close() }; d.onclose = () => ok(v); d.showModal() }) }

/* ---------- набор вопросов ---------- */
const good = x => x && Array.isArray(x.topics) && x.topics.length && Array.isArray(x.questions) && Array.isArray(x.objections);
let D = good(rd(CACHE, null)) ? rd(CACHE, null) : copy(window.SALES_BASE), owner = false;

/* ---------- карточка разговора ---------- */
const blank = () => ({ id: uid(), client: '', phone: '', status: STATUS[0], a: {}, rev: '', dirty: false });
const isTalk = x => x && typeof x.id === 'string' && x.a && typeof x.a === 'object';
let S = isTalk(rd(DRAFT, null)) ? rd(DRAFT, null) : blank();
let tab = '', showAll = rd(PREF, true), ob = null, hit = null, saveT = 0, saving = null, hold = false, tableOk = true;
const A = id => S.a[id] || {}, vals = a => [...((a || {}).o || []), ((a || {}).t || '').trim()].filter(Boolean), has = id => vals(A(id)).length > 0;
const fitsIn = (x, a) => { const one = id => ((a[id] || {}).o || [])[0]; return !x.off && (!(x.types || []).length || x.types.includes(one('type'))) && (!(x.projects || []).length || x.projects.includes(one('proj'))) };
// Ответ на скрытый позже вопрос не теряем: если он дан, вопрос остаётся в карточке.
const inTopic = t => D.questions.filter(x => x.topic === t && (fitsIn(x, S.a) || has(x.id)));
const missing = () => D.questions.filter(x => x.key && fitsIn(x, S.a) && !has(x.id));
const shown = (x, a) => x.date ? dmy((a || {}).t) : vals(a).join(', ');
const empty = () => !cn(S.client) && !cn(S.phone) && !Object.values(S.a).some(x => vals(x).length);
const named = () => cn(S.client) || cn(S.phone);
const nextDate = () => { const q = D.questions.find(x => x.date), v = q && A(q.id).t; return /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null };
const keep = () => wr(DRAFT, S);
function state(t, c = '') { const e = $('#sv'); e.textContent = t; e.className = c }
function touch() { S.dirty = true; keep(); clearTimeout(saveT);
  if (!named()) { state(empty() ? '' : 'Чтобы сохранить, впишите имя или телефон'); return }
  if (hold) return; state('Сохраняю…'); saveT = setTimeout(flush, 900) }
const rowOf = s => ({ client: cn(s.client), phone: cn(s.phone), status: s.status, next_date: nextDate(), answers: s.a });
// Возвращает true, если всё на сервере. Правки, сделанные во время отправки, уходят следующим кругом.
function flush() { clearTimeout(saveT); return saving || (saving = (async () => {
  const s = S;
  while (S === s && s.dirty && named() && !hold) {
    s.dirty = false; const body = rowOf(s);
    try {
      let r;
      if (s.rev) r = await sb(`${TT}?workspace_id=eq.${WS}&id=eq.${encodeURIComponent(s.id)}&updated_at=eq.${encodeURIComponent(s.rev)}&deleted_at=is.null`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: J(body) });
      else r = await sb(TT, { method: 'POST', headers: { Prefer: 'return=representation' }, body: J(Object.assign({ workspace_id: cfg.workspace, id: s.id }, body)) });
      if (!r || !r.length) { s.dirty = true; keepIf(s); await conflict(s); break }
      s.rev = r[0].updated_at; keepIf(s); tableOk = true;
    } catch (e) {
      s.dirty = true; keepIf(s);
      if (e.code === '23505' && !s.rev) { const r = await one(s.id).catch(() => null); if (r && !r.deleted_at) { s.rev = r.updated_at; continue } }
      if (noTable(e)) { tableOk = false; box(NO_SQL) }
      if (S === s) state(noTable(e) ? 'Только в этом браузере' : 'Не сохранено, повторю сам', 'bad');
      saveT = setTimeout(flush, 15000); return false } }
  if (S === s && !s.dirty) state('Сохранено', 'ok');
  return !s.dirty })().finally(() => { saving = null })) }
const keepIf = s => { if (S === s) keep() };
const one = async id => (await sb(`${TT}?workspace_id=eq.${WS}&id=eq.${encodeURIComponent(id)}&select=*`))[0] || null;
const fromRow = r => ({ id: r.id, client: r.client, phone: r.phone, status: r.status, a: r.answers || {}, rev: r.updated_at, dirty: false });
async function conflict(s) {
  hold = true; state('Не сохранено', 'bad');
  try {
    const r = await one(s.id);
    if (!r || r.deleted_at) { const v = await ask('Карточку удалили', 'Коллега удалил эту карточку. Ваши ответы ещё на экране.', 'Сохранить как новую', 'Убрать с экрана');
      if (v) { s.id = uid(); s.rev = '' } else if (v === false) setTalk(blank()) }
    else { const v = await ask('Карточку изменил коллега', (r.updated_by || 'Другой пользователь') + ' изменил эту карточку, пока вы её заполняли.', 'Сохранить мой вариант', 'Взять вариант коллеги');
      if (v) s.rev = r.updated_at; else if (v === false) setTalk(fromRow(r)) }
  } finally { hold = false }
  if (S === s && s.dirty) { keep(); state('Не сохранено', 'bad'); saveT = setTimeout(flush, 300) } }
function setTalk(t) { S = t; ob = hit = null; tab = D.topics[0].id; keep(); fields(); state(t.rev ? 'Сохранено' : '', 'ok'); draw() }
// Перед сменой карточки: сначала сохранить, иначе спросить.
async function leave() {
  if (!S.dirty || empty()) return true;
  if (named() && await flush()) return true;
  return await ask('Разговор не сохранён', named() ? 'Нет связи с сервером. Если продолжить, ответы пропадут.' : 'Без имени и телефона карточка не сохраняется. Если продолжить, ответы пропадут.', 'Остаться', 'Не сохранять') === false }

/* ---------- разговор ---------- */
function fields() { $('#cName').value = S.client; $('#cPhone').value = S.phone; const l = STATUS.includes(S.status) ? STATUS : [S.status, ...STATUS]; $('#cStatus').innerHTML = l.map(x => `<option>${esc(x)}</option>`).join(''); $('#cStatus').value = S.status }
function drawNav() { $('#nav').innerHTML = D.topics.map((t, i) => { const l = inTopic(t.id), k = l.filter(x => has(x.id)).length; return `<button type="button" data-tab="${esc(t.id)}" aria-current="${tab === t.id}" class="${l.length && k === l.length ? 'done' : ''}">${i < 9 ? `<kbd>${i + 1}</kbd>` : ''}${esc(t.name)}<i>${k}/${l.length}</i></button>` }).join('') }
const tips = x => (x.options || []).filter(o => o.tip && (A(x.id).o || []).includes(o.v)).map(o => `<p class="tip">${esc(o.tip)}</p>`).join('');
function drawMid() {
  const i = Math.max(0, D.topics.findIndex(t => t.id === tab)), t = D.topics[i], l = inTopic(t.id).filter(x => showAll || x.key || x.id === hit || has(x.id)), p = D.topics[i - 1], n = D.topics[i + 1];
  $('#mid').innerHTML = `<div class="head"><h2>${esc(t.name)}</h2><div class="seg"><button class="btn" type="button" data-all="0" aria-pressed="${!showAll}">Главные</button><button class="btn" type="button" data-all="1" aria-pressed="${!!showAll}">Все</button></div></div>`
    + (t.say ? `<details class="say"><summary>Готовая фраза для переписки</summary><p>${esc(t.say)}</p><button class="lnk" type="button" data-cs="${esc(t.id)}">Копировать</button></details>` : '')
    + (l.map(x => `<div class="qq ${x.id === hit ? 'hit' : ''}" data-row="${esc(x.id)}"><div class="qh"><p>${esc(x.ask)}${x.key ? '<span class="key">главный</span>' : ''}</p><button class="lnk" type="button" data-cq="${esc(x.id)}" aria-label="Копировать вопрос: ${esc(x.label)}">Копировать</button></div>${x.why ? `<p class="mut">${esc(x.why)}</p>` : ''}
      <div class="opts">${(x.options || []).map(o => `<button class="btn" type="button" data-q="${esc(x.id)}" data-o="${esc(o.v)}" aria-pressed="${(A(x.id).o || []).includes(o.v)}">${esc(o.v)}</button>`).join('')}<input class="in" data-t="${esc(x.id)}" ${x.date ? 'type="date"' : `autocomplete="off" placeholder="${(x.options || []).length ? 'Другое или детали' : 'Ответ клиента'}"`} aria-label="${esc(x.label)}" value="${esc(A(x.id).t)}"></div><div data-tip="${esc(x.id)}">${tips(x)}</div></div>`).join('') || '<p class="mut" style="padding:14px 0">Главных вопросов в этой теме нет. Нажмите «Все».</p>')
    + `<div class="foot"><span>${p ? `<button class="btn" type="button" data-tab="${esc(p.id)}">← ${esc(p.name)}</button>` : ''}</span>${n ? `<button class="btn pri" type="button" data-tab="${esc(n.id)}">${esc(n.name)} →</button>` : '<button class="btn pri" type="button" data-end="1">Итог разговора</button>'}</div>` }
function drawSide() {
  const e = $('#side');
  if (ob) { const x = D.objections.find(y => y.id === ob), g = x && D.questions.find(q => q.id === x.goto && !q.off);
    if (x) { e.innerHTML = `<div class="card"><button class="btn" type="button" data-back="1">← Все возражения</button><h3>${esc(x.title)}</h3><span class="mut">Сначала спросите</span><p>${esc(x.ask)}</p><button class="lnk" type="button" data-co="ask">Копировать</button><br><span class="mut">Потом скажите</span><p>${esc(x.say)}</p><button class="lnk" type="button" data-co="say">Копировать</button><br>${g ? `<button class="btn pri" type="button" data-go="${esc(g.id)}">К вопросу «${esc(g.label)}»</button>` : ''}</div>`; return } }
  const m = missing();
  e.innerHTML = `<h3>Клиент возражает</h3><div class="obj">${D.objections.map(x => `<button class="btn" type="button" data-ob="${esc(x.id)}">${esc(x.title)}</button>`).join('')}</div><h3>Ещё не выяснили: <span id="mN">${m.length}</span></h3><div class="left" id="mL">${leftHtml(m)}</div><h3>Заметки</h3><textarea class="in" id="note" rows="4" style="flex:1 0 90px" placeholder="Всё, что не подошло к вопросам" aria-label="Заметки"></textarea>`;
  $('#note').value = A('_note').t || '' }
const leftHtml = m => m.map(x => `<button class="btn" type="button" data-go="${esc(x.id)}">${esc(x.label)}</button>`).join('') || '<p class="mut">Главное выяснили. Договоритесь о следующем шаге.</p>';
// Обновляем только список, чтобы не сбить курсор в заметках.
function drawLeft() { if (ob) return; const m = missing(); $('#mN').textContent = m.length; $('#mL').innerHTML = leftHtml(m) }
function draw() { if (!D.topics.some(t => t.id === tab)) tab = D.topics[0].id; drawNav(); drawMid(); drawSide(); pull() }
function pull() { $('#pull').textContent = $('#side').classList.contains('open') ? 'Закрыть' : 'Возражения' }
function go(t, id) { tab = t; hit = id || null; drawNav(); drawMid(); $('#mid').scrollTop = 0; if (id) $(`[data-row="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' }) }
function jump(id) { const x = D.questions.find(q => q.id === id); if (!x) return; ob = null; $('#side').classList.remove('open'); drawSide(); pull(); go(x.topic, id) }
function openOb(id) { ob = id; drawSide(); $('#side').scrollTop = 0; if (getComputedStyle($('#pull')).display !== 'none') $('#side').classList.add('open'); pull() }
function closeFind() { $('#q').value = ''; $('#res').hidden = true }
function find() {
  const w = low($('#q').value).trim().split(/\s+/).filter(Boolean), r = $('#res'); if (!w.length) { r.hidden = true; return }
  const ok = s => { s = low(s); return w.every(y => s.includes(y)) };
  const h = D.objections.filter(x => ok(x.title + ' ' + (x.words || ''))).map(x => `<button type="button" data-ob="${esc(x.id)}">${esc(x.title)}<span>Возражение</span></button>`).join('')
    + D.questions.filter(x => fitsIn(x, S.a) && ok([x.ask, x.label, x.why, ...(x.options || []).map(o => o.v)].join(' '))).map(x => `<button type="button" data-go="${esc(x.id)}">${esc(x.ask)}<span>${esc((D.topics.find(t => t.id === x.topic) || {}).name)}</span></button>`).join('');
  r.innerHTML = h || '<p class="mut" style="padding:10px">Не нашлось. Попробуйте другое слово.</p>'; r.hidden = false }
function summary() {
  const r = ['Разговор с клиентом SPORTPRO']; if (cn(S.client)) r.push('Клиент: ' + cn(S.client)); if (cn(S.phone)) r.push('Телефон: ' + cn(S.phone)); r.push('Статус: ' + S.status);
  D.topics.forEach(t => { const l = D.questions.filter(x => x.topic === t.id && has(x.id)); if (l.length) r.push('', t.name, ...l.map(x => x.label + ': ' + shown(x, A(x.id)))) });
  if (has('_note')) r.push('', 'Заметки: ' + A('_note').t.trim());
  const m = missing(); if (m.length) r.push('', 'Уточнить: ' + m.map(x => x.label.toLowerCase()).join(', ')); return r.join('\n') }

/* ---------- клиенты КП ---------- */
let KP = [], kpOk = false;
const inKp = n => KP.find(x => low(x.name) === low(cn(n)));
async function loadKp() { try { KP = await sb(`${TC}?workspace_id=eq.${WS}&deleted_at=is.null&select=name,phone,city&order=name&limit=1000`); kpOk = true } catch (e) { KP = []; kpOk = false }
  $('#kpList').innerHTML = KP.map(x => `<option value="${esc(x.name)}">${esc([x.city, x.phone].filter(Boolean).join(', '))}</option>`).join('') }
function kpUi() { const n = cn(S.client), was = n && inKp(n); $('#eKp').hidden = !kpOk || !n || !!was; $('#kpNote').textContent = !kpOk ? '' : was ? 'Клиент есть в базе КП и резервов.' : n ? 'Клиента ещё нет в базе КП и резервов.' : '' }
function openEnd() { $('#sum').textContent = summary(); kpUi(); $('#dEnd').showModal(); flush() }
$('#eKp').onclick = async () => { const b = $('#eKp'); b.disabled = true;
  try { await sb(TC, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: J({ workspace_id: cfg.workspace, name: cn(S.client), phone: cn(S.phone), city: vals(A('city')).join(', '), created_by: ses.email, updated_by: ses.email }) }); say('Клиент добавлен в базу КП', 'ok') }
  catch (e) { if (e.code !== '23505') oops(e) } finally { b.disabled = false }
  await loadKp(); kpUi() };
$('#eCopy').onclick = () => clip(summary()); $('#eClose').onclick = () => $('#dEnd').close();

/* ---------- список клиентов ---------- */
let R = [];
async function loadRows() { const out = []; for (let o = 0; ; o += 1000) { const r = await sb(`${TT}?workspace_id=eq.${WS}&deleted_at=is.null&select=*&order=updated_at.desc,id&limit=1000&offset=${o}`); out.push(...r); if (r.length < 1000) break } R = out }
const ansOf = (r, id) => vals((r.answers || {})[id]).join(', ');
function picked() { const q = low($('#fQ').value).trim(), s = $('#fS').value, me = $('#fM').value === 'me', open = r => r.next_date && !['Сделка', 'Отказ'].includes(r.status);
  return R.filter(r => (!s || r.status === s) && (!me || low(r.created_by) === low(ses.email) || low(r.updated_by) === low(ses.email)) && (!q || low([r.client, r.phone, ...Object.values(r.answers || {}).map(a => vals(a).join(' '))].join(' ')).includes(q)))
    .sort((a, b) => (open(b) ? 1 : 0) - (open(a) ? 1 : 0) || (open(a) ? a.next_date.localeCompare(b.next_date) : 0)) }
function drawRows() { const l = picked(), t = today();
  $('#rows').innerHTML = l.length ? '<table><thead><tr><th>Клиент</th><th>Объект</th><th>Бюджет</th><th>Статус</th><th>Следующий контакт</th><th>Менеджер</th><th class="noprint"></th></tr></thead><tbody>' + l.map(r => { const late = r.next_date && r.next_date < t && !['Сделка', 'Отказ'].includes(r.status);
    return `<tr><td><b>${esc(r.client || 'Без имени')}</b><small>${esc(r.phone)}</small></td><td>${esc([ansOf(r, 'type'), ansOf(r, 'area')].filter(Boolean).join(', '))}<small>${esc(ansOf(r, 'city'))}</small></td><td>${esc(ansOf(r, 'sum'))}</td><td><span class="tag">${esc(r.status)}</span></td><td class="${late ? 'late' : ''}">${esc(dmy(r.next_date))}${late ? ' (просрочен)' : ''}<small>${esc(ansOf(r, 'step'))}</small></td><td>${esc((r.created_by || r.updated_by || '').split('@')[0])}</td><td class="noprint"><button class="lnk" type="button" data-open="${esc(r.id)}">Открыть</button><button class="lnk bad" type="button" data-del="${esc(r.id)}">Удалить</button></td></tr>` }).join('') + '</tbody></table>'
    : `<div class="empty">${!tableOk ? 'Список появится после выполнения supabase/sales-calls.sql.' : R.length ? 'По этим условиям никого нет.' : 'Клиентов пока нет. Они появятся здесь после первого разговора.'}</div>` }
async function showRows() { $('#rows').innerHTML = '<div class="empty">Загружаю…</div>'; await flush();
  try { await loadRows(); tableOk = true; drawRows() } catch (e) { if (noTable(e)) { tableOk = false; box(NO_SQL); drawRows() } else $('#rows').innerHTML = `<div class="empty">Не удалось загрузить: ${esc(e.message)}</div>` } }
async function openRow(id) { if (id !== S.id && !await leave()) return;
  if (id === S.id && S.dirty) { location.hash = 'call'; return }
  try { const r = await one(id); if (!r || r.deleted_at) { say('Эту карточку уже удалили', 'err'); return showRows() } setTalk(fromRow(r)); location.hash = 'call' } catch (e) { oops(e) } }
async function delRow(id) { const r = R.find(x => x.id === id); if (!await ask('Удалить карточку?', `«${r.client || r.phone || 'Без имени'}» исчезнет у всех менеджеров.`, 'Удалить', 'Отмена')) return;
  try { if (S.id === id && saving) await saving; await sb(`${TT}?workspace_id=eq.${WS}&id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: J({ deleted_at: new Date().toISOString() }) });
    if (S.id === id) setTalk(blank()); await loadRows(); drawRows() } catch (e) { oops(e) } }
const lib = () => window.ExcelJS ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement('script'); s.src = '../kp/exceljs.min.js'; s.onload = ok; s.onerror = () => no(new Error('Не загрузился модуль Excel')); document.head.appendChild(s) });
$('#bXls').onclick = async () => { const l = picked(); if (!l.length) return say('Нет клиентов для выгрузки', 'err');
  try { await lib(); const w = new window.ExcelJS.Workbook(), s = w.addWorksheet('Клиенты', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] }), qs = D.questions.filter(x => l.some(r => vals((r.answers || {})[x.id]).length));
    s.addRow(['Клиент', 'Телефон', 'Статус', 'Менеджер', ...qs.map(x => x.label), 'Заметки']).font = { bold: true };
    l.forEach(r => s.addRow([r.client, r.phone, r.status, r.created_by || r.updated_by, ...qs.map(x => shown(x, (r.answers || {})[x.id])), ansOf(r, '_note')]));
    s.columns.forEach((c, i) => { c.width = i ? 20 : 28; c.alignment = { wrapText: true, vertical: 'top' } });
    const u = URL.createObjectURL(new Blob([await w.xlsx.writeBuffer()])), a = document.createElement('a'); a.href = u; a.download = 'klienty-prodazhi.xlsx'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000) } catch (e) { oops(e) } };
$('#bPdf').onclick = () => window.print();

/* ---------- вопросы: правит владелец ---------- */
let E = null, eDirty = false, old = null;
const optText = x => (x.options || []).map(o => o.v + (o.tip ? ' = ' + o.tip : '')).join('\n');
const optRead = t => t.split('\n').map(s => { const i = s.indexOf(' = '); return i < 0 ? { v: s.trim() } : { v: s.slice(0, i).trim(), tip: s.slice(i + 3).trim() } }).filter((o, i, l) => o.v && l.findIndex(y => y.v === o.v) === i);
const fld = (k, l, v, o = {}) => `<label class="${o.w ? 'w' : ''}">${l}${o.rows ? `<textarea class="in" rows="${o.rows}" data-f="${k}">${esc(v)}</textarea>` : `<input class="in" data-f="${k}" value="${esc(v)}">`}</label>`;
function drawEd() {
  const opened = new Set($$('#ed details[open]').map(d => d.dataset.id)), cond = (x, k, id, l) => { const q = E.questions.find(y => y.id === id), o = [...new Set([...((q && q.options) || []).map(y => y.v), ...(x[k] || [])])]; return x.id === id || !o.length ? '' : `<div class="w"><span class="mut">${l}</span><div class="cks">${o.map(v => `<label><input type="checkbox" data-c="${k}" value="${esc(v)}" ${(x[k] || []).includes(v) ? 'checked' : ''}>${esc(v)}</label>`).join('')}</div></div>` };
  $('#ed').innerHTML = `<div class="stick"><button class="btn pri" type="button" id="eSave" ${eDirty ? '' : 'disabled'}>Сохранить для всех</button><button class="btn" type="button" id="eUndo" ${eDirty ? '' : 'disabled'}>Отменить правки</button><span class="sp"></span><button class="btn" type="button" id="eBase">Вернуть базовые</button></div><p class="mut" style="margin-bottom:12px">Новые вопросы менеджеры увидят, когда откроют или обновят страницу.</p>`
    + E.topics.map(t => `<div class="sec" data-topic="${esc(t.id)}"><h3>${esc(t.name)}</h3><div class="fm" data-kind="topics" data-id="${esc(t.id)}">${fld('name', 'Название темы', t.name)}${fld('say', 'Готовая фраза для переписки', t.say, { rows: 3, w: 1 })}</div>`
      + E.questions.filter(x => x.topic === t.id).map(x => `<details class="ed ${x.off ? 'off' : ''}" data-id="${esc(x.id)}" ${opened.has(x.id) ? 'open' : ''}><summary>${esc(x.ask || 'Новый вопрос')}</summary><div class="fm" data-kind="questions" data-id="${esc(x.id)}">${fld('ask', 'Вопрос клиенту', x.ask, { rows: 2, w: 1 })}${fld('label', 'Коротко, для карточки', x.label)}${fld('why', 'Подсказка менеджеру', x.why)}${x.date ? '' : fld('options', 'Варианты ответа, каждый с новой строки. Подсказка после выбора: «Вариант = подсказка»', optText(x), { rows: 4, w: 1 })}
        <div class="w cks"><label><input type="checkbox" data-b="key" ${x.key ? 'checked' : ''}>Главный вопрос</label>${x.date ? '' : `<label><input type="checkbox" data-b="multi" ${x.multi ? 'checked' : ''}>Можно выбрать несколько</label>`}</div>${cond(x, 'types', 'type', 'Показывать только для объектов (не отмечено: для всех)')}${cond(x, 'projects', 'proj', 'Показывать только для проектов (не отмечено: для всех)')}
        <div class="w"><button class="lnk" type="button" data-mv="-1">Выше</button><button class="lnk" type="button" data-mv="1">Ниже</button>${['type', 'proj'].includes(x.id) || x.date ? '' : `<button class="lnk ${x.off ? '' : 'bad'}" type="button" data-off="1">${x.off ? 'Вернуть вопрос' : 'Убрать вопрос'}</button>`}</div></div></details>`).join('')
      + `<button class="lnk" type="button" data-add="${esc(t.id)}">+ Добавить вопрос</button></div>`).join('')
    + `<div class="sec"><h3>Возражения</h3>${E.objections.map(x => `<details class="ed" data-id="${esc(x.id)}" ${opened.has(x.id) ? 'open' : ''}><summary>${esc(x.title || 'Новое возражение')}</summary><div class="fm" data-kind="objections" data-id="${esc(x.id)}">${fld('title', 'Название', x.title)}${fld('words', 'Слова для поиска', x.words)}${fld('ask', 'Сначала спросите', x.ask, { rows: 2, w: 1 })}${fld('say', 'Потом скажите', x.say, { rows: 3, w: 1 })}<label>Перейти к вопросу<select class="in" data-f="goto"><option value="">Не переходить</option>${E.questions.filter(q => !q.off).map(q => `<option value="${esc(q.id)}" ${q.id === x.goto ? 'selected' : ''}>${esc(q.label)}</option>`).join('')}</select></label><div class="w"><button class="lnk bad" type="button" data-rm="1">Удалить возражение</button></div></div></details>`).join('')}<button class="lnk" type="button" data-add="_ob">+ Добавить возражение</button></div>`
    + (old ? `<details class="sec"><summary>Фразы из прежнего скрипта</summary><pre style="margin-top:10px">${esc(old)}</pre></details>` : '') }
const edOn = () => { eDirty = true; $('#eSave').disabled = $('#eUndo').disabled = false };
const eItem = el => { const b = el.closest('[data-kind]'); return b && [E[b.dataset.kind], E[b.dataset.kind].find(x => x.id === b.dataset.id)] };
$('#ed').addEventListener('input', ev => { const t = ev.target, p = eItem(t); if (!p) return; const x = p[1], d = t.dataset;
  if (d.f === 'options') x.options = optRead(t.value); else if (d.f) x[d.f] = t.value; else if (d.b) x[d.b] = t.checked;
  else if (d.c) x[d.c] = $$(`[data-c="${d.c}"]:checked`, t.closest('.fm')).map(y => y.value); edOn();
  const s = t.closest('details')?.querySelector('summary'); if (s && (d.f === 'title' || d.f === 'ask' && t.closest('[data-kind=questions]'))) s.textContent = t.value || 'Без названия' });
$('#ed').addEventListener('click', async ev => { const b = ev.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.add) { const id = 'x' + uid().slice(0, 8); if (d.add === '_ob') E.objections.push({ id, title: '', words: '', ask: '', say: '', goto: '' }); else E.questions.push({ id, topic: d.add, label: '', ask: '', why: '', options: [] });
    edOn(); drawEd(); const n = $(`#ed details[data-id="${id}"]`); n.open = true; $('.in', n).focus() }
  else if (d.off) { const x = eItem(b)[1]; x.off = !x.off; edOn(); drawEd() }
  else if (d.rm) { const [l, x] = eItem(b); l.splice(l.indexOf(x), 1); edOn(); drawEd() }
  else if (d.mv) { const [l, x] = eItem(b), s = l.filter(y => y.topic === x.topic), o = s[s.indexOf(x) + Number(d.mv)]; if (o) { const i = l.indexOf(x), k = l.indexOf(o); l[i] = o; l[k] = x; edOn(); drawEd() } }
  else if (b.id === 'eUndo') { E = copy(D); eDirty = false; drawEd() }
  else if (b.id === 'eBase') { if (await ask('Вернуть базовые вопросы?', 'Ваши правки заменятся базовым набором. На сервер он попадёт после кнопки «Сохранить для всех».', 'Вернуть', 'Отмена')) { E = copy(window.SALES_BASE); edOn(); drawEd() } }
  else if (b.id === 'eSave') saveEd(b) });
async function saveEd(b) {
  const bad = E.questions.find(x => !x.off && (!cn(x.ask) || !cn(x.label))) || E.objections.find(x => !cn(x.title) || !cn(x.ask)) || E.topics.find(t => !cn(t.name));
  if (bad) { const n = $(`#ed details[data-id="${CSS.escape(bad.id)}"]`); if (n) { n.open = true; n.scrollIntoView({ block: 'center' }) } return say(bad.name !== undefined ? 'Впишите название темы' : bad.title !== undefined ? 'Заполните название и вопрос в возражении' : 'Заполните вопрос и короткое название', 'err') }
  b.disabled = true; const data = copy(E);
  try { await sb(TS + '?on_conflict=workspace_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: J({ workspace_id: cfg.workspace, data }) }); D = data; wr(CACHE, D); eDirty = J(E) !== J(D); drawEd(); draw(); say('Вопросы сохранены для всех', 'ok') }
  catch (e) { b.disabled = false; noTable(e) ? say('Сначала выполните supabase/sales-calls.sql в Supabase', 'err') : oops(e) } }
async function showEd() { if (!E || !eDirty) E = copy(D); drawEd();
  if (old === null) { old = ''; try { const r = (await sb(`/rest/v1/sportpro_sales_settings?workspace_id=eq.${WS}&id=eq.main&select=record`))[0]?.record;
    if (r) { old = [...(r.stages || []).map(x => x.title + '\n' + x.text), ...(r.objections || []).map(x => 'Возражение: ' + x.title + '\n' + x.text + '\n' + x.followup)].join('\n\n'); if (!eDirty) drawEd() } } catch (e) { /* прежний скрипт только для справки */ } } }

/* ---------- события ---------- */
document.addEventListener('click', async ev => {
  if (!ev.target.closest('.find')) $('#res').hidden = true;
  const b = ev.target.closest('#vCall button, #vClients button'); if (!b) return; const d = b.dataset;
  if (d.tab) go(d.tab);
  else if (d.all) { showAll = d.all === '1'; wr(PREF, showAll); drawMid() }
  else if (d.q) { const x = D.questions.find(q => q.id === d.q), a = S.a[d.q] = Object.assign({}, A(d.q)), c = a.o || []; a.o = c.includes(d.o) ? c.filter(y => y !== d.o) : x.multi ? [...c, d.o] : [d.o]; touch();
    $$(`[data-q="${CSS.escape(d.q)}"]`).forEach(y => y.setAttribute('aria-pressed', a.o.includes(y.dataset.o))); $(`[data-tip="${CSS.escape(d.q)}"]`).innerHTML = tips(x); drawNav(); drawLeft() }
  else if (d.cq) clip(D.questions.find(x => x.id === d.cq).ask);
  else if (d.cs) clip(D.topics.find(x => x.id === d.cs).say);
  else if (d.co) clip(D.objections.find(x => x.id === ob)[d.co]);
  else if (d.ob) { closeFind(); openOb(d.ob) }
  else if (d.back) { ob = null; drawSide() }
  else if (d.go) { closeFind(); jump(d.go) }
  else if (d.end || b.id === 'bEnd') openEnd();
  else if (d.open) openRow(d.open);
  else if (d.del) delRow(d.del);
  else if (b.id === 'pull') { if (!$('#side').classList.toggle('open')) ob = null; drawSide(); pull() }
  else if (b.id === 'bNew') { b.disabled = true; try { if (await leave()) { setTalk(blank()); $('#cName').focus() } } finally { b.disabled = false } } });
$('#vCall').addEventListener('input', ev => { const t = ev.target;
  if (t.dataset.t) { S.a[t.dataset.t] = Object.assign({}, A(t.dataset.t), { t: t.value }); touch(); drawNav(); drawLeft() }
  else if (t.id === 'note') { S.a._note = { t: t.value }; touch() }
  else if (t.id === 'cName') { S.client = t.value; const k = inKp(t.value); if (k && k.phone && !cn(S.phone)) { S.phone = k.phone; $('#cPhone').value = k.phone } touch() }
  else if (t.id === 'cPhone') { S.phone = t.value; touch() }
  else if (t.id === 'cStatus') { S.status = t.value; touch() }
  else if (t.id === 'q') find() });
$('#fQ').addEventListener('input', drawRows); $('#fS').addEventListener('change', drawRows); $('#fM').addEventListener('change', drawRows);
document.addEventListener('keydown', ev => {
  if ($('dialog[open]') || $('.login') || $('#vCall').hidden) return; const el = ev.target, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
  if (ev.key === 'Escape') { if (!$('#res').hidden) closeFind(); else if (ob) { ob = null; drawSide() } el.blur?.() }
  else if (el.id === 'q' && ev.key === 'Enter') { const f = $('#res button'); if (f && !$('#res').hidden) { f.click(); $('#q').blur() } }
  else if (!typing && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { if (ev.key === '/' || ev.code === 'Slash') { ev.preventDefault(); $('#q').focus() } else if (/^[1-9]$/.test(ev.key) && D.topics[ev.key - 1]) go(D.topics[ev.key - 1].id) } });
function route() { let h = location.hash.slice(1); if (h === 'questions' && !owner || !['call', 'clients', 'questions'].includes(h)) h = 'call';
  $('#vCall').hidden = h !== 'call'; $('#vClients').hidden = h !== 'clients'; $('#vQuestions').hidden = h !== 'questions'; $$('#tabs a').forEach(a => a.getAttribute('href') === '#' + h ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (h === 'clients') showRows(); if (h === 'questions') showEd() }
window.addEventListener('hashchange', route);
window.addEventListener('online', () => flush());
window.addEventListener('beforeunload', ev => { if (eDirty || (S.dirty && named() && tableOk)) { flush(); ev.preventDefault(); ev.returnValue = '' } });
window.beforeAppUpdate = async () => { if (eDirty) { say('Сначала сохраните или отмените правки в вопросах', 'err'); return false } await flush(); return true };
$('#bOut').onclick = async () => { if (eDirty) return say('Сначала сохраните или отмените правки в вопросах', 'err'); if (!await leave()) return; clearTimeout(saveT);
  try { await fetch(cfg.url + '/auth/v1/logout', { method: 'POST', headers: { apikey: cfg.key, Authorization: 'Bearer ' + ses.accessToken } }) } catch (e) { /* выходим и без связи */ }
  try { localStorage.removeItem(DRAFT); localStorage.removeItem(CACHE) } catch (e) { /* хранилище недоступно */ } S = blank(); saveSes(Object.assign({}, NOSES)); location.reload() };

// Карточки прежнего раздела, которые остались только в этом браузере. Те, что были в облаке, переносит sales-calls.sql.
const OLD = 'workspace-tables.sales.clients', OLD_OK = 'sportpro-sales.moved';
async function moveOld() {
  const l = rd(OLD, []), gone = rd(OLD + '.deleted', {}); if (rd(OLD_OK, false) || !Array.isArray(l)) return;
  const map = { source: 'src', area: 'area', format: 'type', projectType: 'proj', audience: 'aud', budget: 'sum', deadline: 'open', spaceStatus: 'stage', nextStep: 'step', nextContactDate: 'date', comment: '_note' };
  const rows = l.filter(x => x && x.id && !gone[x.id]).map(x => ({ workspace_id: cfg.workspace, id: String(x.id), client: String(x.name || ''), phone: String(x.contact || ''), status: x.status || STATUS[0], next_date: /^\d{4}-\d{2}-\d{2}$/.test(x.nextContactDate || '') ? x.nextContactDate : null,
    answers: Object.fromEntries(Object.entries(map).filter(([k]) => String(x[k] || '').trim()).map(([k, v]) => [v, { t: String(x[k]) }])) }));
  if (rows.length) await sb(TT + '?on_conflict=workspace_id,id', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' }, body: J(rows) });
  wr(OLD_OK, true) }

/* ---------- запуск ---------- */
$('#fS').innerHTML = '<option value="">Все статусы</option>' + STATUS.map(x => `<option>${x}</option>`).join('');
fields(); draw();
(async () => {
  await token(); if (!ses.userId) { try { const u = await sb('/auth/v1/user'); saveSes(Object.assign({}, ses, { userId: u.id, email: u.email })) } catch (e) { /* покажем ошибку ниже */ } }
  $('#who').textContent = ses.email;
  try { const m = await sb(`/rest/v1/sportpro_workspace_members?workspace_id=eq.${WS}&user_id=eq.${ses.userId}&select=role`); owner = m[0]?.role === 'owner'; $('#tQ').hidden = !owner;
    if (!m.length) { box('У вас нет доступа к этому разделу. Попросите владельца добавить вас в «Доступ».'); $('#vCall').hidden = true; $('#tabs').hidden = true; return } } catch (e) { oops(e) }
  try { const r = (await sb(`${TS}?workspace_id=eq.${WS}&select=data`))[0]; D = r && good(r.data) ? r.data : copy(window.SALES_BASE); wr(CACHE, D) }
  catch (e) { if (noTable(e)) { tableOk = false; box(NO_SQL) } else oops(e) }
  // Не перерисовываем, если менеджер уже печатает ответ: свежий набор подставится при следующем переходе.
  if (!document.activeElement || !document.activeElement.closest('.mid,aside')) draw();
  loadKp(); if (S.dirty && named()) flush(); else if (S.rev) { state('Сохранено', 'ok'); const s = S; one(s.id).then(r => { if (S !== s || s.dirty || saving || !r || r.updated_at === s.rev) return; setTalk(r.deleted_at ? blank() : fromRow(r)) }).catch(() => 0) }
  if (tableOk) moveOld().catch(() => 0); route() })();
})();
