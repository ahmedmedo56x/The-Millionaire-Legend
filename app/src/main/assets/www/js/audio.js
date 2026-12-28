/* أسطورة المليون — audio.js
   Hybrid audio: قناة موسيقى خلفية واحدة فقط مع تلاشٍ سلس عند الانتقال،
   قناة مؤثرات مستقلة، ونغمات مولَّدة بـ WebAudio. جميع المقاطع الأصلية محفوظة. */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const S = 'sounds/sfx/';
  const FILES = {
    menu: S + 'main-theme.mp3', lobby: S + 'fastest-finger.mp3',
    tier1: S + '100-1000-music.mp3', tier2: S + '2000-32000.mp3', tier3: S + '64000-music.mp3',
    tier4: S + '250000-music.mp3', tier5: S + '1000000-music.mp3',
    start: S + 'let-s-play.mp3', correct: S + 'correct-answer.mp3', wrong: S + 'wrong-answer.mp3',
    win: S + '5000000-music.mp3', final: S + 'final-answer.mp3', milestone: S + 'commerical-break.mp3', friend: S + 'phone-a-friend.mp3',
  };
  /* نغمات مولَّدة: [تردد، بداية، مدة] */
  const TONES = {
    select: [[660, 0, .05]], back: [[440, 0, .06]], error: [[180, 0, .18]], next: [[520, 0, .07], [780, .07, .09]],
    countdown: [[900, 0, .09]], fifty: [[780, 0, .1], [520, .12, .1], [300, .24, .2]],
    audience: [[330, 0, .15], [415, .15, .15], [494, .3, .15], [660, .45, .35]],
    switch: [[400, 0, .08], [600, .08, .08], [900, .16, .14]],
  };
  /* كل الشاشات العشرون مرتبطة بموسيقى مناسبة؛ شاشات اللعب تختار المرحلة حسب السؤال */
  const SCREEN = {
    playerSetup: 'menu', home: 'menu', settings: 'menu', modes: 'menu', gameModes: 'menu',
    tournament: 'lobby', lan: 'lobby', lanSettings: 'lobby',
    encyclopedia: 'menu', questionDetail: 'menu', about: 'menu', notifications: 'menu',
    ladder: 'menu', ingame: 'menu', result: 'menu', lanResult: 'menu', auctionResult: 'menu',
    game: 'tier1', lanGame: 'tier1', auctionPlay: 'tier1',
  };
  const SHORT_SFX = /^(start|correct|wrong)$/;
  const MUSIC = /^(menu|lobby|tier[1-5]|start)$/;

  const settings = () => ML.storage && ML.storage.settings;
  const vol = (getter, scale) => {
    const s = settings();
    return s && typeof s[getter] === 'function' ? Math.max(0, Math.min(100, Number(s[getter]()) || 0)) / 100 * scale : .6 * scale;
  };
  /* الصوت العام من الإعدادات يضبط كل أصوات اللعبة */
  const master = () => { try { const v = localStorage.getItem('ml_master'); return v === null ? 1 : Math.max(0, Math.min(100, Number(v) || 0)) / 100; } catch (_) { return 1; } };
  const sfxVol = () => vol('getSfxVolume', .9) * master();
  const musicVol = () => vol('getMusicVolume', .5) * master();
  const soundOn = () => !settings() || settings().soundOn;
  const musicOn = () => !settings() || settings().musicOn;
  const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

  document.addEventListener('input', (e) => {
    if (e.target.id !== 'masterVolume') return;
    try { localStorage.setItem('ml_master', e.target.value); } catch (_) { /* التخزين غير متاح */ }
    const label = document.getElementById('masterVolumeValue');
    if (label) label.textContent = e.target.value;
    applyVolumes();
  });
  setTimeout(() => {
    const r = document.getElementById('masterVolume');
    if (r) {
      r.value = String(Math.round(master() * 100));
      const label = document.getElementById('masterVolumeValue');
      if (label) label.textContent = r.value;
    }
  }, 0);

  const cache = Object.create(null);
  const timers = Object.create(null);
  const last = Object.create(null);
  let ctx = null;
  let musicEl = null;      // العنصر الوحيد للموسيقى الخلفية
  let introEl = null;      // مقدمة اللعب (let-s-play) قبل موسيقى المرحلة
  let desired = 'menu';    // المقطع المطلوب للشاشة/الوضع الحالي
  let wanted = true;       // نية تشغيل الموسيقى (startMusic / stopMusic)
  let paused = false;      // خروج مؤقت / إخفاء الصفحة
  let seq = 0;             // رمز الانتقال لمنع تداخل الوعود والمؤقتات
  let fadeTimer = null;
  let fadeEl = null;
  let introTimer = null;
  let stingAt = 0;
  let suspendedSfx = [];

  function unlock() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) {
      ctx = ctx || new AC();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    }
  }

  function el(name) {
    if (!FILES[name]) return null;
    if (!cache[name]) {
      const a = new Audio(FILES[name]);
      a.preload = SHORT_SFX.test(name) || name === 'menu' ? 'auto' : 'metadata';
      a.loop = false;
      a.addEventListener('canplay', () => {
        if (a === musicEl && wanted && !paused && musicOn() && a.paused) {
          safePlay(a);
          if (fadeEl !== a) fade(a, true, 360);
        }
      });
      a.addEventListener('playing', () => {
        if (a === musicEl && !fadeTimer) a.volume = clamp01(musicVol());
      });
      a.addEventListener('ended', () => {
        if (a === introEl) { finishIntro(); return; }
        if (a === musicEl && wanted && !paused && musicOn()) {
          a.currentTime = 0;
          safePlay(a);
          return;
        }
        a.currentTime = 0;
      });
      cache[name] = a;
    }
    return cache[name];
  }

  const safePlay = (a) => {
    const p = a.play();
    if (p && typeof p.catch === 'function') p.catch(() => { /* إعادة المحاولة عند أول لمسة أو canplay */ });
    return p;
  };
  function stopOne(name) {
    clearTimeout(timers[name]);
    clearInterval(timers[name]);
    delete timers[name];
    const a = cache[name];
    if (a && a !== musicEl && a !== introEl) { a.pause(); a.currentTime = 0; }
  }
  function stopFade() {
    if (fadeTimer) { clearTimeout(fadeTimer); fadeTimer = null; }
    fadeEl = null;
  }
  /* تلاشٍ تدريجي: live = يقرأ مستوى الموسيقى الحالي أثناء التلاشي */
  function fade(a, live, ms, done) {
    stopFade();
    fadeEl = a;
    const from = clamp01(a.volume);
    const startAt = performance.now();
    const tick = () => {
      const t = Math.min(1, (performance.now() - startAt) / ms);
      const to = live ? clamp01(musicVol()) : 0;
      a.volume = clamp01(from + (to - from) * t);
      if (t < 1) fadeTimer = setTimeout(tick, 30);
      else { fadeTimer = null; fadeEl = null; if (done) done(); }
    };
    tick();
  }
  function pauseMusic(fadeMs) {
    stopFade();
    const old = musicEl;
    musicEl = null;
    if (!old || old.paused) return;
    if (fadeMs > 0) fade(old, false, fadeMs, () => { old.pause(); old.currentTime = 0; });
    else { old.pause(); old.currentTime = 0; }
  }
  function preloadNext() {
    if (FILES[desired]) el(desired).preload = 'auto';
    el('menu').preload = 'auto';
    if (MUSIC.test(desired)) el('menu').preload = 'auto';
  }
  function syncMusic() {
    const token = ++seq;
    stopFade();
    if (introEl && !introEl.paused) { pauseMusic(0); return; }
    if (!wanted || paused || document.hidden || !musicOn() || !FILES[desired]) {
      pauseMusic(180);
      return;
    }
    const next = el(desired);
    next.loop = true;
    next.preload = 'auto';
    if (musicEl === next && !next.paused) {
      if (!fadeTimer) next.volume = clamp01(musicVol());
      preloadNext();
      return;
    }
    const old = musicEl;
    const startNext = () => {
      if (token !== seq || !wanted || paused || document.hidden || !musicOn()) return;
      if (old && old !== next) { old.pause(); old.currentTime = 0; }
      const same = next === old;
      musicEl = next;
      next.loop = true;
      if (next.paused) {
        if (!same) next.currentTime = 0;
        next.volume = 0;
        safePlay(next);
      }
      fade(next, true, 360);
      preloadNext();
    };
    if (old && !old.paused) fade(old, false, 180, startNext);
    else { musicEl = null; startNext(); }
  }
  function setTrack(next) {
    if (!FILES[next]) return;
    if (next === desired && musicEl && !musicEl.paused) return;
    desired = next;
    syncMusic();
  }
  function finishIntro() {
    clearTimeout(introTimer);
    introTimer = null;
    const a = introEl;
    introEl = null;
    if (a) { a.pause(); a.currentTime = 0; }
    syncMusic();
  }
  function startIntro() {
    unlock();
    clearTimeout(introTimer);
    pauseMusic(140);
    const a = el('start');
    a.loop = false;
    a.currentTime = 0;
    a.volume = clamp01(musicVol());
    introEl = a;
    safePlay(a);
    /* احتياط لو لم يُطلق حدث ended داخل WebView */
    introTimer = setTimeout(finishIntro, ((a.duration || 10.3) * 1000) + 1200);
  }
  function tierFor(index) {
    const i = Number(index) || 0;
    return 'tier' + (i < 5 ? 1 : i < 10 ? 2 : i < 12 ? 3 : i < 14 ? 4 : 5);
  }
  function trackForScreen(id) {
    if (id === 'game' && ML.game && typeof ML.game.getState === 'function') {
      const st = ML.game.getState();
      if (st) return tierFor(st.index);
    }
    if ((id === 'lanGame' || id === 'auctionPlay') && /^tier[1-5]$/.test(desired)) return desired;
    return SCREEN[id] || 'menu';
  }
  function tone(name) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !TONES[name]) return;
    ctx = ctx || new AC();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    TONES[name].forEach(([f, at, len]) => {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + at;
      o.type = 'triangle'; o.frequency.value = f;
      g.gain.setValueAtTime(Math.max(.0001, clamp01(sfxVol() * .35)), t);
      g.gain.exponentialRampToValueAtTime(.0001, t + len);
      o.connect(g).connect(ctx.destination); o.start(t); o.stop(t + len);
    });
  }

  /* level = رقم السؤال (يبدأ من 0) لاختيار موسيقى المرحلة */
  function play(name, level) {
    const now = Date.now();
    if (last[name] && now - last[name] < 90) return;
    last[name] = now;
    if (name === 'question') {
      desired = tierFor(level);
      wanted = true;
      stopOne('final');
      if (introEl && !introEl.paused) return;
      syncMusic();
      return;
    }
    if (name === 'start') { startIntro(); return; }
    if (/^(correct|wrong|win|finish)$/.test(name)) stingAt = now;
    if (!soundOn()) return;
    if (TONES[name]) { tone(name); return; }
    if (!FILES[name] || MUSIC.test(name)) return;
    const a = el(name);
    stopOne(name);
    a.loop = false;
    a.volume = clamp01(sfxVol());
    safePlay(a);
  }

  function stopAllSfx() {
    const keepSting = Date.now() - stingAt < 600;
    Object.keys(cache).forEach((n) => {
      const a = cache[n];
      if (a === musicEl || a === introEl) return;
      if (keepSting && /^(correct|wrong|win|finish|milestone)$/.test(n)) return;
      stopOne(n);
    });
  }
  function startMusic() { wanted = true; paused = false; syncMusic(); }
  function stopMusic() { wanted = false; pauseMusic(180); }
  function applyVolumes() {
    if (!soundOn()) stopAllSfx();
    Object.keys(cache).forEach((n) => {
      const a = cache[n];
      if (a !== musicEl && a !== introEl && fadeEl !== a) a.volume = clamp01(sfxVol());
    });
    if (introEl && !introEl.paused) introEl.volume = clamp01(musicVol());
    if (!wanted || !musicOn()) pauseMusic(180);
    else syncMusic();
  }
  function suspend() {
    if (paused) return;
    paused = true;
    clearTimeout(introTimer);
    introTimer = null;
    suspendedSfx = Object.keys(cache).filter((n) => {
      const a = cache[n];
      return a !== musicEl && a !== introEl && !a.paused;
    });
    Object.keys(cache).forEach((n) => cache[n].pause());
    if (ctx) ctx.suspend().catch(() => {});
  }
  function resume() {
    if (!paused) return;
    paused = false;
    if (ctx) ctx.resume().catch(() => {});
    suspendedSfx.forEach((n) => {
      const a = cache[n];
      if (a && a !== musicEl && a !== introEl && a.paused) safePlay(a);
    });
    suspendedSfx = [];
    if (introEl && introEl.paused) {
      safePlay(introEl);
      introTimer = setTimeout(finishIntro, (Math.max(0, (introEl.duration || 10.3) - introEl.currentTime) * 1000) + 1200);
      return;
    }
    if (introEl && !introEl.paused) return;
    syncMusic();
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? suspend() : resume()));
  /* onPause في أندرويد لا يطلق visibilitychange دائماً */
  document.addEventListener('ml:app-pause', suspend);
  document.addEventListener('ml:app-resume', resume);

  document.addEventListener('ml:screen', (e) => {
    const id = e.detail && e.detail.id;
    if (!id) return;
    wanted = true;
    const next = trackForScreen(id);
    if (introEl && !introEl.paused) { desired = next; return; }
    setTrack(next);
  });
  /* تثبيت الإجابة (قبل ظهور النتيجة) */
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('#gameAnswers .a, #jAns .a, #lanAnswers .a');
    if (a) setTimeout(() => { if (a.classList.contains('sel') && !a.matches('.correct, .wrong')) play('final'); }, 0);
  }, true);
  /* المتصفح يمنع التشغيل قبل أول لمسة */
  document.addEventListener('pointerdown', () => {
    unlock();
    if (wanted && !paused && musicOn() && !(musicEl && !musicEl.paused) && !(introEl && !introEl.paused)) syncMusic();
  }, true);
  /* بدء موسيقى القوائم فوراً مع شاشة التحميل دون انتظار */
  el('menu');
  syncMusic();
  /* إعادة محاولة محدودة أثناء تهيئة WebView (بلا مؤقتات ثابتة توقف الموسيقى) */
  let bootTries = 0;
  const kick = setInterval(() => {
    bootTries += 1;
    if (bootTries > 6 || (musicEl && !musicEl.paused) || (introEl && !introEl.paused)) { clearInterval(kick); return; }
    if (wanted && !paused) syncMusic();
  }, 400);

  ML.audio = {
    FILES, play, stopAllSfx, startMusic, stopMusic, applyVolumes,
    preload: () => ['start', 'correct', 'wrong'].forEach(el),
    unlock,
    isMusicWanted: () => wanted,
    getAudioElement: el,
    /* تحميل خفيف للمؤثرات القصيرة فقط؛ مقاطع الموسيقى تُحمَّل عند الطلب
       لتجنّب جلب ~19MB بلا استخدام أثناء شاشة التحميل. */
    warm: (name) => Promise.resolve().then(() => {
      if (SHORT_SFX.test(name)) el(name);
    }),
    getStatus: () => ({
      desired,
      playing: musicEl && !musicEl.paused ? desired : introEl && !introEl.paused ? 'start' : null,
      wanted,
      paused,
      musicOn: musicOn(),
      soundOn: soundOn(),
      volume: musicEl ? musicEl.volume : 0,
      activeMusicElements: Object.keys(cache).filter((n) => n !== 'start' && cache[n] === musicEl).length,
    }),
  };
})();
