/* لون اللعبة المختار من الإعدادات، يُطبَّق قبل رسم الصفحة */
(() => {
  'use strict';
  const read = () => { try { return localStorage.getItem('ml_palette') || 'lime'; } catch (_) { return 'lime'; } };
  let current = read();
  const apply = () => {
    document.documentElement.dataset.palette = current;
    document.querySelectorAll('[data-pal]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pal === current)));
  };
  apply();
  document.addEventListener('DOMContentLoaded', apply);
  document.addEventListener('ml:screen', apply);
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-pal]');
    if (!b) return;
    current = b.dataset.pal;
    try { localStorage.setItem('ml_palette', current); } catch (_) { /* التخزين غير متاح */ }
    apply();
  });
})();
