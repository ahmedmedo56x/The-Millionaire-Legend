/* ============================================================
   lifefx.js — تأثيرات وسائل المساعدة + تأكيد الإجابة (v0.9)
   - تأكيد الإجابة: الضغط الأول يحدّد، ضغطة على إجابة أخرى تنقل التحديد،
     والضغط على المحدّدة يثبّتها (قابل للإيقاف من الإعدادات).
   - تصويت الجمهور: 5 ثوانٍ تتأرجح فيها الأعمدة ثم تستقر على النتيجة.
   - اتصل بصديق: رنين ثم اتصال ثم كتابة ثم الرد.
   - 50:50 وتغيير السؤال: حركات استبعاد وقلب.
   ============================================================ */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const LETTERS = ['أ', 'ب', 'ج', 'د'];
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- تأكيد الإجابة ---------- */
  const KEY = 'ml_confirm_answer';
  function confirmEnabled() {
    try {
      const raw = ML.storage && ML.storage.get ? ML.storage.get(KEY) : localStorage.getItem(KEY);
      /* افتراضيًا «لا»: التأكيد يعمل فقط عند تفعيله صراحةً من الإعدادات. */
      return raw === '1' || raw === 'on';
    } catch (e) { return false; }
  }
  function setConfirm(on) {
    try {
      if (ML.storage && ML.storage.set) ML.storage.set(KEY, on ? '1' : '0');
      else localStorage.setItem(KEY, on ? '1' : '0');
    } catch (e) { /* ignore */ }
  }
  function bindConfirm(id) {
    const box = document.getElementById(id);
    if (!box || box.__fxConfirm) return;
    box.__fxConfirm = true;
    box.addEventListener('click', (event) => {
      if (!confirmEnabled()) return;
      const btn = event.target.closest('.a');
      if (!btn || btn.disabled || btn.classList.contains('fifty-removed')) return;
      if (btn.classList.contains('sel')) { btn.classList.add('locked-in'); return; } // تثبيت: يمرّ للمعالج الأصلي
      event.stopImmediatePropagation();
      event.preventDefault();
      $$('.a.sel', box).forEach((x) => x.classList.remove('sel'));
      btn.classList.add('sel');
      if (ML.audio && ML.audio.play) ML.audio.play('select');
    }, true);
  }

  /* ---------- مساعدة ---------- */
  function modalOpen() {
    const b = document.getElementById('modalBackdrop');
    return !!(b && b.classList.contains('show'));
  }
  function watchClose(onClose) {
    const iv = setInterval(() => {
      if (!modalOpen()) { clearInterval(iv); onClose(); }
    }, 150);
  }

  /* ---------- تصويت الجمهور ---------- */
  function audience(opts) {
    const values = opts.values.slice(0, 4);
    const pause = opts.pause !== false && ML.game && ML.game.pause && ML.game.isActive && ML.game.isActive();
    const html =
      '<div class="aud-live"><span><i></i>مباشر</span><span class="aud-st">جارٍ احتساب الأصوات…</span></div>' +
      '<div class="audience-chart">' +
      values.map((_, i) => '<div class="aud-col"><strong>' + LETTERS[i] + '</strong><div class="aud-bar-wrap"><i style="width:0"></i></div><b>0%</b></div>').join('') +
      '</div><div class="aud-prog"><b></b></div>';
    ML.nav.modalHTML('رأي الجمهور', html, [{ label: 'حسنًا', primary: true }]);
    if (pause) { try { ML.game.pause(); } catch (e) { /* ignore */ } }
    const root = $('#modalBackdrop');
    const bars = $$('.aud-bar-wrap i', root), vals = $$('.aud-col b', root), st = $('.aud-st', root), pb = $('.aud-prog b', root);
    const t0 = Date.now();
    let done = false;
    const iv = setInterval(() => {
      if (!modalOpen()) { clearInterval(iv); return; }
      const pr = Math.min(1, (Date.now() - t0) / 5000), amp = 1 - pr, now = Date.now();
      values.forEach((v, k) => {
        const h = Math.max(4, Math.min(100, v * pr + (16 + 24 * Math.sin(now / (190 + k * 83) + k * 2.1)) * amp * (k % 2 ? 1 : 1.3)));
        if (bars[k]) bars[k].style.width = h + '%';
        if (vals[k]) vals[k].textContent = Math.round(h) + '%';
      });
      if (pb) pb.style.width = pr * 100 + '%';
      if (pr >= 1 && !done) {
        done = true; clearInterval(iv);
        values.forEach((v, k) => {
          if (bars[k]) bars[k].style.width = v + '%';
          if (vals[k]) vals[k].textContent = v + '%';
        });
        if (st) st.textContent = 'اكتملت الأصوات';
        { const cols = $$('.aud-col', root); let mi = 0; values.forEach((v, k) => { if (v > values[mi]) mi = k; }); if (cols[mi]) cols[mi].classList.add('win'); }
        const buttons = opts.buttons ? opts.buttons() : $$('#gameAnswers .a');
        buttons.forEach((btn, k) => {
          if (!btn || values[k] == null) return;
          let chip = btn.querySelector('.pct');
          if (!chip) { chip = document.createElement('b'); chip.className = 'pct'; btn.appendChild(chip); }
          chip.textContent = values[k] + '%';
        });
      }
    }, 100);
    if (pause) watchClose(() => { try { ML.game.resume(); } catch (e) { /* ignore */ } });
  }

  /* ---------- الاتصال بصديق ---------- */
  function friend(opts) {
    const pause = opts.pause !== false && ML.game && ML.game.pause && ML.game.isActive && ML.game.isActive();
    const confidence = 70 + Math.floor(Math.random() * 25);
    const name = opts.name || 'صديقك';
    const html =
      '<div class="fc" id="fcRoot">' +
      '<div class="fc-top"><span class="fc-st">جارٍ الاتصال…</span><span class="fc-tm">00:00</span></div>' +
      '<div class="fc-av"><i></i><i></i><i></i><span><svg class="i"><use href="#i-user"/></svg></span></div>' +
      '<b class="nm">' + esc(name) + '</b><small class="st">يرنّ…</small>' +
      '<div class="fc-bub"><span class="fc-dots"><i></i><i></i><i></i></span></div>' +
      '<div class="fc-prog"><b></b></div></div>';
    ML.nav.modalHTML('اتصل بصديق', html, [{ label: 'العودة للسؤال', primary: true }]);
    if (pause) { try { ML.game.pause(); } catch (e) { /* ignore */ } }
    const root = document.getElementById('fcRoot');
    if (!root) return;
    const t0 = Date.now();
    const q = (s) => root.querySelector(s);
    const alive = () => modalOpen() && document.getElementById('fcRoot') === root;
    const iv = setInterval(() => {
      if (!alive()) { clearInterval(iv); return; }
      const ms = Date.now() - t0;
      q('.fc-prog b').style.width = Math.min(100, ms / 50) + '%';
      if (ms > 1800) q('.fc-tm').textContent = '00:0' + Math.min(5, Math.floor((ms - 1800) / 1000));
    }, 100);
    setTimeout(() => { if (!alive()) return; q('.fc-prog b').style.width = '100%'; }, 1800);
    setTimeout(() => { if (!alive()) return; q('.fc-st').textContent = 'متصل'; q('.st').textContent = 'متصل'; root.classList.add('on'); }, 1800);
    setTimeout(() => { if (!alive()) return; root.classList.add('typing'); }, 2500);
    setTimeout(() => {
      if (!alive()) return;
      q('.fc-bub').innerHTML = 'أنا متأكد بنسبة ' + confidence + '% إن الإجابة هي «' + LETTERS[opts.index] + '» — ' + esc(opts.text);
      const buttons = opts.buttons ? opts.buttons() : $$('#gameAnswers .a');
      const btn = buttons[opts.index];
      if (btn) {
        btn.classList.add('fc-hint');
        if (!btn.querySelector('.fch')) btn.insertAdjacentHTML('beforeend', '<svg class="i fch"><use href="#i-friend"/></svg>');
      }
    }, 4300);
    setTimeout(() => { if (!alive()) return; clearInterval(iv); q('.st').textContent = 'انتهت المكالمة'; q('.fc-st').textContent = 'مكتملة'; }, 5000);
    if (pause) watchClose(() => { try { ML.game.resume(); } catch (e) { /* ignore */ } });
  }

  /* ---------- 50:50 وتغيير السؤال ---------- */
  function fifty(btnEls, lifeEl) {
    (btnEls || []).forEach((b) => { if (b) b.classList.remove('sel'); });
    const life = lifeEl || $('[data-life="fifty"]');
    if (life) { life.classList.add('fifty-fx'); setTimeout(() => life.classList.remove('fifty-fx'), 900); }
  }
  function swap() {
    const qb = $('#game .qbox'), ans = $('#gameAnswers'), life = $('[data-life="switch"]');
    [[qb, 'q-swap'], [ans, 'a-swap']].forEach(([el, cls]) => {
      if (!el) return;
      el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
      setTimeout(() => el.classList.remove(cls), 900);
    });
    if (life) { life.classList.add('swap-fx'); setTimeout(() => life.classList.remove('swap-fx'), 900); }
  }

  function init() { ['gameAnswers', 'lanAnswers'].forEach(bindConfirm); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

  ML.lifefx = { audience, friend, fifty, swap, confirmEnabled, setConfirm, bindConfirm };
})();
