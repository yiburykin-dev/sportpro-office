/* Светлая или тёмная тема: одна на все разделы, выбор хранится в этом браузере.
   Подключается в <head> до содержимого, чтобы страница не мигала белым. Кнопка — внизу меню Office. */
(() => {
  'use strict';
  const KEY = 'sportpro-theme', root = document.documentElement;
  const read = () => { try { return localStorage.getItem(KEY) === 'dark' ? 'dark' : 'light'; } catch (e) { return 'light'; } };
  const apply = (t) => { root.dataset.theme = t; window.dispatchEvent(new CustomEvent('themechange', { detail: t })); };
  apply(read());
  // Другие открытые вкладки и вложенный план зала меняются сразу.
  window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) apply(read()); });
  // Возврат кнопкой «Назад» показывает сохранённую копию страницы: сверяем тему.
  window.addEventListener('pageshow', () => { if (root.dataset.theme !== read()) apply(read()); });
  window.sportproTheme = { get: () => root.dataset.theme, set: (t) => { try { localStorage.setItem(KEY, t); } catch (e) { /* только до перезагрузки */ } apply(t); } };
})();
