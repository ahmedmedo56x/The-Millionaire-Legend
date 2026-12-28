/* العصر الجديد — سلوك تجميلي فقط: لا يغيّر منطق اللعبة */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* 1) البطولة: "إنشاء بطولة" و"الانضمام بكود" يفتحان الغرفة مباشرة (أونلاين) */
  function openTournament(btnId) {
    var hidden = $(window.ML.tourKind === 'lan' ? '#tourLanHidden' : '#tourOnlineHidden');
    if (hidden) hidden.click();
    var b = $(btnId); if (b) b.click();
  }
  var tc = $('#tourCreate'), tj = $('#tourJoin');
  if (tc) tc.addEventListener('click', function () { openTournament('#openHost'); });
  if (tj) tj.addEventListener('click', function () { openTournament('#openGuest'); });

  /* 2) كود الغرفة: مربعات منفصلة لكل رقم */
  function boxes(el) {
    if (!el || el.dataset.ne === el.textContent) return;
    var txt = (el.textContent || '').replace(/\s+/g, '');
    if (!txt || /[^0-9]/.test(txt) && txt.length > 8) return;
    el.dataset.ne = txt; el.setAttribute('aria-label', 'كود الغرفة ' + txt);
    el.innerHTML = '';
    txt.split('').forEach(function (c) { var i = document.createElement('i'); i.textContent = c; el.appendChild(i); });
    el.dataset.ne = el.textContent;
  }
  $$('.roomcode').forEach(function (el) {
    new MutationObserver(function () { if (!el.querySelector('i') || el.dataset.ne !== el.textContent) boxes(el); }).observe(el, { childList: true, characterData: true, subtree: true });
    boxes(el);
  });

  /* 3) قائمة اللاعبين: عدد اللاعبين كخاصية للتنسيق (1v1 / 1v1v1 / 1v1v1v1) */
  $$('ul.pl').forEach(function (ul) {
    var set = function () { ul.setAttribute('data-count', String(ul.children.length)); };
    new MutationObserver(set).observe(ul, { childList: true }); set();
  });

  /* 4) المنزلقات: لون الجزء المملوء */
  function fill(r) { var min = +r.min || 0, max = +r.max || 100; r.style.setProperty('--p', ((r.value - min) / (max - min) * 100) + '%'); }
  $$('input[type=range]').forEach(function (r) { fill(r); r.addEventListener('input', function () { fill(r); }); });
  document.addEventListener('change', function (e) { if (e.target && e.target.type === 'range') fill(e.target); });
})();
/* تحديث لون الجزء المملوء في المنزلقات + شارة صيغة المنافسة */
(function () {
  'use strict';
  function tick() {
    Array.prototype.forEach.call(document.querySelectorAll('input[type=range]'), function (r) {
      var min = +r.min || 0, max = +r.max || 100;
      r.style.setProperty('--p', ((r.value - min) / ((max - min) || 1) * 100) + '%');
    });
    var lab = document.getElementById('hostAutoModeLabel'), ph = document.querySelector('#hostRoom .plhead');
    if (lab && ph && lab.textContent) ph.setAttribute('data-fmt', lab.textContent.trim());
  }
  setInterval(tick, 400); tick();
})();

/* ملخص إعدادات المسابقة + شارات المهارات */
(function () {
  'use strict';
  var ICONS = { fifty: '<circle cx=\"12\" cy=\"12\" r=\"9\" fill=\"#fff\" stroke=\"#07080B\" stroke-width=\"1.6\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M12 3a9 9 0 0 0 0 18z\" fill=\"#C8F560\" stroke=\"#07080B\" stroke-width=\"1.6\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/><path d=\"M12 3v18\" fill=\"none\" stroke=\"#07080B\" stroke-width=\"1.6\" stroke-linejoin=\"round\" stroke-linecap=\"round\"/>', switch: '<path d=\"M5 9h13l-3.4-3.4M19 15H6l3.4 3.4\" fill=\"none\" stroke=\"#07080B\" stroke-width=\"1.6\" stroke-linejoin=\"round\" stroke-linecap=\"round\" stroke-width=\"1.9\"/>' };
  function fmt(n) { return Number(n).toLocaleString('en'); }
  function fillClassic() {
    var box = document.getElementById('ingameClassic'); if (!box || !window.ML || !ML.game) return;
    var st = ML.game.getState && ML.game.getState();
    var ai = document.getElementById('ingameAiTools');
    if (!st || st.mode !== 'classic' || (ai && !ai.hidden)) { box.hidden = true; return; }
    var total = st.total || 15, q = Math.min(total, (st.index || 0) + 1), prizes = ML.game.PRIZES || [];
    var cur = st.currentPrize || 0, safe = st.secured || 0;
    var used = st.used ? Object.keys(st.used).filter(function (k) { return st.used[k]; }).length : 0;
    var set = function (id, v) { var e = document.getElementById(id); if (e) e.textContent = v; };
    set('igTotal', total); set('igTimer', (st.timeLimit || 45) + ' ث'); set('igLife', Math.max(0, 4 - used) + '/4');
    set('igQ', 'السؤال ' + q + ' من ' + total); set('igPrize', 'الجائزة الحالية ' + fmt(cur || 0) + ' ج');
    set('igSafe', 'المستوى الآمن: ' + fmt(safe || 0) + ' ج');
    var bar = document.getElementById('igBar'); if (bar) bar.style.width = (q / total * 100) + '%';
    box.hidden = false;
  }
  var ing = document.getElementById('ingame');
  if (ing) new MutationObserver(function () { if (ing.classList.contains('active')) fillClassic(); }).observe(ing, { attributes: true, attributeFilter: ['class'] });
  function chip(text, key) {
    var box = document.querySelector('#game .qbox'); if (!box) return;
    var old = box.querySelector('.fx-chip'); if (old) old.remove();
    var c = document.createElement('span'); c.className = 'fx-chip';
    c.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[key] + '</svg>' + text;
    box.appendChild(c); setTimeout(function () { if (c.parentNode) c.remove(); }, 2600);
  }
  var ans = document.getElementById('gameAnswers'), qb = document.querySelector('#game .qbox');
  if (ans) new MutationObserver(function (list) {
    for (var i = 0; i < list.length; i++) { var t = list[i].target; if (t.classList && t.classList.contains('fifty-removed') && !ans.__fx) { ans.__fx = true; chip('تم حذف إجابتين', 'fifty'); setTimeout(function () { ans.__fx = false; }, 1500); break; } }
  }).observe(ans, { attributes: true, subtree: true, attributeFilter: ['class'] });
  if (qb) new MutationObserver(function () { if (qb.classList.contains('q-swap')) chip('سؤال جديد', 'switch'); }).observe(qb, { attributes: true, attributeFilter: ['class'] });
})();

/* رابط الغرفة: استخراج الكود من الرابط + فتح الانضمام تلقائيًا من ?join=كود */
(function () {
  'use strict';
  function codeFrom(v) { var m = String(v || '').match(/(?:join|room|code)=(\d{6})/i) || String(v || '').match(/(\d{6})(?!.*\d)/); return m ? m[1] : ''; }
  var url = document.getElementById('roomUrl'), code = document.getElementById('roomCode');
  function put(c) { if (!c || !code) return; code.value = c; code.dispatchEvent(new Event('input', { bubbles: true })); }
  if (url) { var fn = function () { put(codeFrom(url.value)); }; url.addEventListener('input', fn); url.addEventListener('paste', function () { setTimeout(fn, 30); }); }
  var m = (location.pathname + location.search).match(/[\/?&]join=(\d{6})/);
  if (m) {
    var tries = 0, iv = setInterval(function () {
      tries++;
      var home = document.querySelector('#home.active'), join = document.getElementById('tourJoin');
      if (home && join) { clearInterval(iv); join.click(); setTimeout(function () { put(m[1]); }, 400); }
      if (tries > 80) clearInterval(iv);
    }, 400);
  }
})();

/* عنوان شاشة اللعب: "السؤال X / Y" */
(function () {
  'use strict';
  var qn = document.getElementById('questionNumber'), lt = document.querySelector('#game .topline .lt');
  if (!qn || !lt) return;
  var orig = lt.textContent;
  function sync() {
    var st = window.ML && ML.game && ML.game.getState && ML.game.getState();
    if (st && st.mode === 'classic') lt.innerHTML = 'السؤال <b>' + ((st.index || 0) + 1) + '</b> <span>/ ' + (st.total || 15) + '</span>';
    else if (lt.querySelector('b')) lt.textContent = orig;
  }
  new MutationObserver(sync).observe(qn, { childList: true, characterData: true, subtree: true });
  var g = document.getElementById('game'); if (g) new MutationObserver(sync).observe(g, { attributes: true, attributeFilter: ['class'] });
  sync();
})();
