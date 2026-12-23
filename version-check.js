/* Полоса «Вышла новая версия». Сравнивает открытую страницу с той, что лежит на сайте, и при отличии предлагает обновиться.
   Подключение: <script src="version-check.js" data-also="planner/index.html"></script>; data-also — ещё страницы, за которыми следить. */
(() => {
  'use strict';
  const me = document.currentScript, page = location.origin + location.pathname.replace(/\/$/, '/index.html');
  const urls = [page, ...(me.dataset.also || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => new URL(x, location.href.split('#')[0]).href)];
  const known = new Map();
  let shown = false, busy = false, last = 0;
  const tag = (r) => r.headers.get('etag') || r.headers.get('last-modified') || '';
  // Точка отсчёта — копия из кеша браузера, то есть ровно то, что сейчас открыто.
  const baseline = async () => { for (const u of urls) { const r = await fetch(u, { cache: 'force-cache' }); if (r.ok) known.set(u, { tag: tag(r), text: await r.text() }); } };
  async function check() {
    if (shown || busy || !known.size || Date.now() - last < 60000) return;
    busy = true; last = Date.now();
    try {
      for (const [u, k] of known) {
        const h = await fetch(u, { method: 'HEAD', cache: 'no-store' });
        if (!h.ok || (tag(h) && tag(h) === k.tag)) continue;
        // Метка меняется при каждой публикации сайта, поэтому сверяем и содержимое.
        const r = await fetch(u, { cache: 'no-store' });
        if (!r.ok) continue;
        const text = await r.text();
        if (text === k.text) k.tag = tag(r); else { show(); break; }
      }
    } catch (e) { /* нет связи — проверим позже */ } finally { busy = false; }
  }
  function show() {
    shown = true;
    const d = document.createElement('div');
    d.id = 'newVersion'; d.setAttribute('role', 'status');
    d.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:2147483000;display:flex;gap:12px;align-items:center;background:#1d2530;color:#fff;border-radius:10px;padding:9px 10px 9px 16px;font:14px/1.3 system-ui,sans-serif;box-shadow:0 8px 28px rgba(10,20,40,.35)';
    d.innerHTML = '<span>Вышла новая версия программы</span><button type="button" style="border:0;border-radius:7px;padding:7px 14px;background:#3b82f6;color:#fff;font:inherit;cursor:pointer">Обновить</button><button type="button" aria-label="Позже" title="Позже" style="border:0;background:transparent;color:#b8c0cc;font:inherit;cursor:pointer;padding:4px 6px">Позже</button>';
    const [now, later] = d.querySelectorAll('button');
    now.onclick = async () => {
      // Страница с несохранённой работой может сначала спросить о сохранении.
      if (window.beforeAppUpdate && !(await window.beforeAppUpdate())) return;
      now.disabled = true; now.textContent = 'Обновляю…';
      try { await Promise.all(urls.map((u) => fetch(u, { cache: 'reload' }))); } catch (e) { /* обновится при перезагрузке */ }
      location.reload();
    };
    later.onclick = () => { d.remove(); setTimeout(() => { shown = false; last = 0; check(); }, 30 * 60000); };
    const st = document.createElement('style'); st.textContent = '@media print{#newVersion{display:none!important}}';
    document.head.appendChild(st); document.body.appendChild(d);
  }
  baseline().then(check).catch(() => 0);
  setInterval(check, 5 * 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
})();
