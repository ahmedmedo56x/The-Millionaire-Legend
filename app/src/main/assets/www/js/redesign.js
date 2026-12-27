/* redesign.js — ربط عناصر التصميم الجديد (v0.9) */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const $ = (s, r = document) => r.querySelector(s);

  /* ترحيب اللاعب بجانب رقم الإصدار */
  function refreshHello() {
    const el = $('#homeHello');
    if (!el) return;
    let name = '';
    try { name = (ML.storage && ML.storage.profile && ML.storage.profile.name) || ''; } catch (e) { /* ignore */ }
    el.textContent = name ? 'أهلًا، ' + name : 'أهلًا';
  }

  /* إعداد تأكيد الإجابة */
  function bindConfirmToggle() {
    const t = $('#confirmAnswerToggle');
    if (!t || t.__bound) return;
    t.__bound = true;
    t.checked = !ML.lifefx || ML.lifefx.confirmEnabled();
    t.addEventListener('change', () => { if (ML.lifefx) ML.lifefx.setConfirm(t.checked); });
  }

  /* شاشة التحميل: شريط تقدم + نصائح + شرارات */
  const TIPS = [
    'وسائل المساعدة الأربع تُستخدم مرة واحدة في كل مسابقة.',
    'المستويات الآمنة تحفظ جائزتك حتى لو أخطأت لاحقًا.',
    'تحدَّ أصدقاءك في البطولة وتنافسوا على النقاط.'
  ];
  function bindBoot() {
    const boot = $('#bootScreen');
    if (!boot || boot.__bound) return;
    boot.__bound = true;
    const bar = $('#btBar'), pct = $('#btPct'), tip = $('#btTip'), sp = $('#btSparks');
    for (let i = 0; i < 16; i += 1) {
      const e = document.createElement('i');
      e.style.left = Math.random() * 100 + '%';
      e.style.animationDelay = Math.random() * 6 + 's';
      e.style.animationDuration = 4 + Math.random() * 4 + 's';
      sp.appendChild(e);
    }
    /* شريط التقدم أصبح حقيقيًا ويُدار من app.js (اتصال السيرفر + الموارد). */
    let ti = 0;
    if (bar) bar.style.width = '0%';
    if (pct) pct.textContent = '0%';
    tip.textContent = TIPS[0];
    setInterval(() => {
      if (boot.hidden) return;
      ti = (ti + 1) % TIPS.length;
      tip.textContent = TIPS[ti];
    }, 3200);
  }

  function init() {
    refreshHello(); bindConfirmToggle(); bindBoot();
    const obs = new MutationObserver(refreshHello);
    const home = $('#home');
    if (home) obs.observe(home, { attributes: true, attributeFilter: ['class'] });
    window.addEventListener('storage', refreshHello);
  }
  ML.redesign = { refreshHello };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
