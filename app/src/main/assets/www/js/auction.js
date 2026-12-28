/* المزاد: راهن على السؤال قبل ما تشوفه */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const $ = (q) => document.querySelector(q);
  const ROUNDS = 10, START = 1000, TIME = 20, KEY = 'ml_auction_best';
  const CATS = { entertainment: 'ترفيه', general: 'معلومات عامة', geography: 'جغرافيا', grammar: 'لغة وقواعد', history: 'تاريخ', literature: 'أدب', math: 'رياضيات', programming: 'برمجة', science: 'علوم', sports: 'رياضة' };
  const MULT = { 'سهل': 1, 'متوسط': 1.5, 'صعب': 2, 'نخبة': 3 };
  const fmt = (n) => Number(n).toLocaleString('en-US');
  const sound = (name) => { if (ML.audio) ML.audio.play(name); };
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i -= 1) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const best = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch (_) { return 0; } };
  let run = null, clock = null, wait = null;
  const busy = () => document.hidden || !$('#jSheet').hidden || !!document.querySelector('#modalBackdrop.show');
  const mult = () => MULT[run.list[run.i].level] || 1;

  function start() {
    const all = ML.bank ? ML.bank.getAll() : [];
    if (all.length <= ROUNDS) { ML.nav.toast('بنك الأسئلة غير جاهز بعد'); return; }
    const pool = shuffle(all.slice());
    const list = [];
    [['سهل', 3], ['متوسط', 3], ['صعب', 3], ['نخبة', 1]].forEach(([level, n]) => {
      list.push(...pool.filter((q) => q.level === level && !list.includes(q)).slice(0, n));
      while (list.length < ({ 'سهل': 3, 'متوسط': 6, 'صعب': 9, 'نخبة': 10 })[level]) list.push(pool.find((q) => !list.includes(q)));
    });
    run = { list, pool, i: 0, balance: START, bet: 0, results: [], used: {}, left: TIME, locked: true };
    ML.nav.show('auctionPlay');
    bid();
  }

  function hud() {
    $('#jTitle').innerHTML = 'المزاد <b>' + (run.i + 1) + '</b> <span>/ ' + ROUNDS + '</span>';
    $('#jRule').textContent = 'أعلى رصيد: ' + fmt(best());
    $('#jScore').textContent = fmt(run.balance);
    $('#jTarget').textContent = run.bet ? fmt(run.bet) : '—';
    $('#jTime').textContent = run.left;
    $('#jProg').style.strokeDashoffset = String(Math.round(163.4 * (1 - run.left / TIME)));
    $('#jRing').classList.toggle('warn', run.left <= 5);
    $('#jSteps').innerHTML = run.list.map((_, i) => '<i class="' + (run.results[i] === 'good' ? 'done' : run.results[i] || (i === run.i ? 'now' : '')) + '"></i>').join('');
  }

  function stamp(text, kind, ms) {
    const s = $('#aStamp');
    s.className = 'a-stamp';
    s.innerHTML = '<b>' + text + '</b>';
    void s.offsetWidth;
    s.className = 'a-stamp show ' + kind;
    setTimeout(() => { s.className = 'a-stamp'; }, ms);
  }
  function roll(to) {
    const el = $('#jScore'), from = Number(el.textContent.replace(/,/g, '')) || 0, t0 = performance.now();
    const step = (t) => { const p = Math.min(1, (t - t0) / 700); el.textContent = fmt(Math.round(from + (to - from) * p)); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  function bid() {
    clearInterval(clock);
    run.bet = 0; run.locked = true; run.left = TIME;
    const q = run.list[run.i], x = mult();
    $('#auctionPlay').classList.add('bidding');
    $('#aLot').textContent = 'القطعة رقم ' + (run.i + 1);
    $('#aCat').textContent = CATS[q.cat] || q.cat || 'سؤال';
    $('#aLevel').textContent = (q.level || 'سهل') + ' · الربح ×' + x;
    const box = $('#aBets');
    box.textContent = '';
    [['حذر', 0.1], ['واثق', 0.25], ['جريء', 0.5], ['الكل', 1]].forEach(([name, part]) => {
      const amount = Math.max(1, Math.round(run.balance * part));
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'a-bet' + (part === 1 ? ' all' : '');
      b.innerHTML = '<b>' + fmt(amount) + '</b><span><strong>' + name + '</strong><small>تكسب +' + fmt(Math.round(amount * x)) + '</small></span><i aria-hidden="true">←</i>';
      b.onclick = () => {
        if (run.bet) return;
        run.bet = amount;
        b.classList.add('raised');
        hud();
        stamp('تم البيع!', 'sold', 1000);
        sound('select');
        wait = setTimeout(ask, 950);
      };
      box.appendChild(b);
    });
    hud();
  }

  function lives() {
    document.querySelectorAll('[data-j]').forEach((x) => { x.disabled = !!run.used[x.dataset.j]; });
  }

  function ask() {
    const q = run.list[run.i], texts = q.a || q.answers, right = texts[q.c];
    $('#auctionPlay').classList.remove('bidding');
    run.left = TIME; run.locked = false;
    $('#jQ').textContent = q.q;
    const box = $('#jAns');
    box.textContent = '';
    shuffle(texts.slice()).forEach((t, k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'a';
      const letter = document.createElement('i'), text = document.createElement('span');
      letter.textContent = ['أ', 'ب', 'ج', 'د'][k];
      text.textContent = t;
      text.dir = 'auto';
      b.append(letter, text);
      b.dataset.ok = t === right ? '1' : '';
      b.onclick = () => answer(b);
      box.appendChild(b);
    });
    lives(); hud(); if (ML.audio) ML.audio.play('question', Math.floor(run.i * 1.5));
    clearInterval(clock);
    clock = setInterval(() => {
      if (busy()) return;
      run.left -= 1;
      hud();
      if (run.left <= 0) answer(null);
      else if (run.left <= 5) sound('countdown');
    }, 1000);
  }

  function answer(button) {
    if (!run || run.locked) return;
    run.locked = true;
    clearInterval(clock);
    const ok = !!(button && button.dataset.ok);
    run.results[run.i] = ok ? 'good' : 'bad';
    if (ok) run.maxWin = Math.max(run.maxWin || 0, Math.round(run.bet * mult()));
    run.balance = Math.max(0, run.balance + (ok ? Math.round(run.bet * mult()) : -run.bet));
    if (!ok && button) button.classList.add('wrong');
    document.querySelectorAll('#jAns button').forEach((b) => { if (b.dataset.ok) b.classList.add('correct'); });
    const before = $('#jScore').textContent;
    hud();
    $('#jScore').textContent = before;
    roll(run.balance);
    stamp(ok ? '+' + fmt(Math.round(run.bet * mult())) : '−' + fmt(run.bet), ok ? 'win' : 'lose', 1400);
    sound(ok ? 'correct' : 'wrong');
    const loud = !ML.storage || ML.storage.settings.soundOn;
    const next = () => {
      if (busy()) { wait = setTimeout(next, 300); return; }
      if (run.balance <= 0 || run.i + 1 >= ROUNDS) finish(run.balance > 0 ? 'انتهى المزاد' : 'أفلست!');
      else { run.i += 1; bid(); }
    };
    wait = setTimeout(next, loud ? (ok ? 3000 : 4500) : 1200);
  }

  function finish(title) {
    const total = run.balance, record = run.results.length > 0 && total > best();
    if (record) { try { localStorage.setItem(KEY, String(total)); } catch (_) { /* التخزين غير متاح */ } }
    sound(record ? 'milestone' : 'finish');
    $('#jSheet').hidden = true;
    const set = (id, v) => { $(id).textContent = v; };
    const diff = total - START;
    set('#arTitle', record ? 'رقم قياسي جديد!' : title);
    set('#arIcon', record ? '🏆' : total > 0 ? '🔨' : '💸');
    set('#arTotal', fmt(total));
    set('#arDiff', (diff >= 0 ? 'مكسب +' : 'خسارة −') + fmt(Math.abs(diff)));
    $('#arDiff').classList.toggle('down', diff < 0);
    set('#arRight', run.results.filter((r) => r === 'good').length + '/' + run.results.filter(Boolean).length);
    set('#arWin', fmt(run.maxWin || 0));
    set('#arBest', fmt(best()));
    $('#arLots').innerHTML = Array.from({ length: ROUNDS }, (_, i) => '<i class="' + (run.results[i] || '') + '"></i>').join('');
    ML.nav.show('auctionResult');
  }

  function endRound() {
    ML.nav.modal('إنهاء الجولة؟', { text: 'هتنتهي الجولة برصيدك الحالي.' }, [
      { label: 'متابعة اللعب' },
      { label: 'إنهاء الجولة', primary: true, run: () => {
        /* الرهان المفتوح يُخصم حتى لا يهرب اللاعب من سؤال صعب */
        if (run.bet && !run.results[run.i]) run.balance = Math.max(0, run.balance - run.bet);
        finish('انتهت الجولة');
      } },
    ]);
  }
  ML.auction = { back: () => { if ($('#jSheet').hidden) openSheet(); else $('#jSheet').hidden = true; } };

  const proxy = (e) => {
    const c = e.target.closest && e.target.closest('#jSheet [data-to]');
    if (!c) return;
    const main = document.getElementById(c.dataset.to);
    if (!main) return;
    if (c.type === 'checkbox') main.checked = c.checked;
    else { main.value = c.value; c.nextElementSibling.textContent = c.value; }
    main.dispatchEvent(new Event(e.type, { bubbles: true }));
  };
  if (ML.lifefx) ML.lifefx.bindConfirm('jAns');
  document.addEventListener('input', proxy);
  document.addEventListener('change', proxy);
  function openSheet() {
    document.querySelectorAll('#jSheet [data-to]').forEach((c) => {
      const main = document.getElementById(c.dataset.to);
      if (!main) return;
      if (c.type === 'checkbox') c.checked = main.checked;
      else { c.value = main.value; c.nextElementSibling.textContent = main.value; }
    });
    const set = (id, v) => { $(id).textContent = v; };
    set('#jsTotal', ROUNDS); set('#jsTimer', TIME + ' ث');
    set('#jsLife', (4 - Object.keys(run.used).length) + '/4');
    set('#jsQ', 'الجولة ' + (run.i + 1) + ' من ' + ROUNDS); set('#jsScore', 'رصيدك ' + fmt(run.balance));
    set('#jsRule', 'الرهان: ' + (run.bet ? fmt(run.bet) : '—')); set('#jsTarget', 'أعلى رصيد: ' + fmt(best()));
    $('#jsBar').style.width = ((run.i + 1) / ROUNDS * 100) + '%';
    $('#jSheet').hidden = false;
  }

  if (ML.lifefx) ML.lifefx.bindConfirm('jAns');
  document.addEventListener('click', (e) => {
    if (e.target.closest('#jGear')) openSheet();
    if (e.target.closest('#jTestSfx')) document.getElementById('ingameTestSfxBtn').click();
    if (e.target.closest('#jTestMusic')) document.getElementById('ingameTestMusicBtn').click();
    if (e.target.closest('[data-jresume]')) $('#jSheet').hidden = true;
    if (e.target.closest('#jQuit')) endRound();
    if (e.target.closest('#auctionBtn, #arAgain')) start();
    if (e.target.closest('#arHome')) ML.nav.show('home');
    const life = e.target.closest('[data-j]');
    if (!life || !run || run.locked || life.disabled) return;
    const kind = life.dataset.j;
    run.used[kind] = true;
    const q = run.list[run.i], texts = q.a || q.answers, right = texts[q.c];
    const btns = [...document.querySelectorAll('#jAns button')];
    const at = btns.findIndex((x) => x.dataset.ok);
    if (kind === 'fifty') {
      const out = shuffle(btns.filter((x) => !x.dataset.ok)).slice(0, 2);
      out.forEach((x) => { x.disabled = true; x.classList.add('fifty-removed'); });
      if (ML.lifefx) ML.lifefx.fifty(out, life);
      sound('fifty');
    } else if (kind === 'audience') {
      const open = btns.map((x, i) => i).filter((i) => i !== at && !btns[i].disabled);
      const values = [0, 0, 0, 0];
      values[at] = 45 + Math.floor(Math.random() * 36);
      let left = 100 - values[at];
      open.forEach((i, n) => { values[i] = n === open.length - 1 ? left : Math.floor(Math.random() * (left + 1)); left -= values[i]; });
      sound('audience');
      if (ML.lifefx) ML.lifefx.audience({ values, buttons: () => btns });
    } else if (kind === 'friend') {
      sound('friend');
      if (ML.lifefx) ML.lifefx.friend({ index: at, text: right, buttons: () => btns });
    } else {
      const spare = run.pool.find((x) => x.level === q.level && !run.list.includes(x));
      if (!spare) { run.used[kind] = false; return; }
      run.list[run.i] = spare;
      sound('switch');
      ask();
    }
    lives();
  });
  document.addEventListener('ml:screen', (e) => {
    if (e.detail && e.detail.id === 'auctionPlay') return;
    clearInterval(clock); clearTimeout(wait); $('#jSheet').hidden = true;
  });
})();
