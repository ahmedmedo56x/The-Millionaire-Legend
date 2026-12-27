/* ==========================================================================
   أسطورة المليون — app.js
   Bootstraps the modules, wires the menus and owns the offline-first start-up.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const { $, $$ } = ML.dom;

  let booted = false;
  let opened = false;
  let errorShown = false;

  /* شاشة التحميل: 5 ثوانٍ كحد أدنى، مع عرض حقيقي لمراحل الاتصال والموارد. */
  const BOOT_MIN_MS = 2000;
  let bootStartedAt = 0;
  let bootTick = null;
  let bootComplete = false;

  const MODE_LABELS = {
    classic: 'ابدأ المسابقة الكلاسيكية',
    gamemodes: 'اختيار وضع اللعب',
    ai: 'الانتقال إلى إعدادات AI',
    tournament: 'الانتقال إلى البطولة',
  };

  function openMode(mode) {
    if (mode === 'classic') {
      ML.game.start('classic');
      return;
    }
    if (mode === 'ai') {
      ML.nav.show('aiSettings');
      return;
    }
    if (mode === 'gamemodes') {
      renderGameModes();
      ML.nav.show('gameModes');
      return;
    }
    if (mode === 'tournament') {
      ML.nav.show('tournament');
      return;
    }
  }

  function bindModes() {
    $$('.modebig[data-mode]').forEach((button) => {
      button.addEventListener('click', () => openMode(button.dataset.mode));
    });
    // Legacy deck/pager markup is gone; the guard keeps the binder harmless if
    // an older cached index.html is ever loaded.
    const modeBtn = $('#modeStartBtn');
    if (modeBtn) {
      modeBtn.addEventListener('click', () => openMode(modeBtn.dataset.mode || 'classic'));
    }
  }

  function validProfile(name, age) {
    return !!name && Number.isInteger(age) && age >= 4 && age <= 120;
  }

  /* Red border + shake for a missing/invalid setup field. */
  function flagInvalid(input) {
    if (!input) return;
    if (input.__invalidTimer) clearTimeout(input.__invalidTimer);
    input.classList.remove('invalid');
    /* Force a reflow so the shake animation restarts on every attempt. */
    void input.offsetWidth;
    input.classList.add('invalid');
    try {
      input.focus({ preventScroll: true });
    } catch (_) {
      input.focus();
    }
    input.__invalidTimer = setTimeout(() => {
      input.classList.remove('invalid');
      input.__invalidTimer = null;
    }, 1600);
  }

  function clearInvalid(input) {
    if (!input) return;
    if (input.__invalidTimer) {
      clearTimeout(input.__invalidTimer);
      input.__invalidTimer = null;
    }
    input.classList.remove('invalid');
  }

  function bindPlayerSetup() {
    const form = $('#playerSetupForm');
    if (form) {
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        savePlayerSetup();
      });
    }
    const start = $('#playerSetupStart');
    if (start) start.addEventListener('click', savePlayerSetup);
    ['#playerNameInput', '#playerAgeInput'].forEach((selector) => {
      const input = $(selector);
      if (input) input.addEventListener('input', () => clearInvalid(input));
    });
  }

  function savePlayerSetup() {
    const nameInput = $('#playerNameInput');
    const ageInput = $('#playerAgeInput');
    const name = nameInput ? String(nameInput.value || '').replace(/\s+/g, ' ').trim() : '';
    const age = ageInput ? Number(ageInput.value) : NaN;
    if (!name) {
      ML.nav.toast('أدخل اسم اللاعب أولًا');
      flagInvalid(nameInput);
      return false;
    }
    clearInvalid(nameInput);
    if (!validProfile(name, Math.round(age))) {
      ML.nav.toast(ageInput && !String(ageInput.value || '').trim()
        ? 'أدخل عمرك أولًا'
        : 'أدخل عمرًا صحيحًا بين 4 و120');
      flagInvalid(ageInput);
      return false;
    }
    clearInvalid(ageInput);
    const wasIncomplete = !(ML.storage.profile && ML.storage.profile.isComplete());
    ML.storage.profile.set({ name, age: Math.round(age) });
    ML.lan.saveName(name);
    if (ML.audio) {
      ML.audio.unlock();
      ML.audio.play('select');
    }
    if (wasIncomplete && ML.notifications && typeof ML.notifications.push === 'function') {
      ML.notifications.push(
        'info',
        'أهلاً بك يا ' + name,
        'رحلتك نحو المليون بدأت الآن. جولاتك وإنجازاتك ستظهر في الإشعارات.'
      );
    }
    ML.nav.show('home', false);
    return true;
  }

  function renderGameModes() {
    const list = $('#gameModesList');
    if (!list) return;
    const modes = ML.bank && typeof ML.bank.modes === 'function' ? ML.bank.modes() : [];
    list.textContent = '';
    if (!modes.length) {
      const empty = document.createElement('p');
      empty.className = 'note';
      empty.textContent = 'لا توجد موضوعات متاحة في بنك الأسئلة بعد.';
      list.appendChild(empty);
      return;
    }
    const MODE_ICONS = {
      'أدب ولغة': 'i-lit',
      'فنون وترفيه': 'i-film',
      'معلومات عامة': 'i-idea',
      'جغرافيا': 'i-pin',
      'نحو': 'i-pen',
      'تاريخ': 'i-hour',
      'رياضيات': 'i-math',
      'علوم': 'i-flask',
      'رياضة': 'i-ball',
      'برمجة': 'i-code',
      'تقنية وبرمجة': 'i-code',
      'ثقافة عامة': 'i-bulb',
    };
    modes.forEach((mode) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'topic';
      card.dataset.gm = mode.id;
      const icon = document.createElement('span');
      icon.className = 'ti';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '#' + (MODE_ICONS[mode.name] || MODE_ICONS[mode.id] || 'i-idea'));
      svg.appendChild(use);
      icon.appendChild(svg);
      const title = document.createElement('strong');
      title.textContent = mode.name;
      const small = document.createElement('small');
      small.textContent = mode.count + ' سؤال';
      card.append(icon, title, small);
      card.addEventListener('click', () => ML.game.start(mode.id));
      list.appendChild(card);
    });
  }

  function bindResult() {
    const again = $('#playAgain');
    if (again) {
      again.addEventListener('click', () => {
        ML.game.start(ML.game.currentMode());
      });
    }
    const home = $('#resultHome');
    const toHome = $('#resultToHome');
    [home, toHome].forEach((button) => {
      if (!button) return;
      button.addEventListener('click', () => ML.nav.home());
    });
  }

  function bindExit() {
    const exit = $('#exitBtn');
    if (exit) exit.addEventListener('click', () => ML.nav.exitApp());
  }

  function bindKeyboard() {
    document.addEventListener('keydown', (event) => {
      if (ML.nav.isModalOpen()) return;
      if (ML.nav.current() !== 'game') return;
      const index = ['1', '2', '3', '4'].indexOf(event.key);
      if (index < 0) return;
      const button = $$('#gameAnswers .a')[index];
      if (button && !button.disabled) {
        event.preventDefault();
        button.click();
      }
    });
  }

  function bindScreenSafety() {
    document.addEventListener('ml:screen', (event) => {
      const id = event.detail && event.detail.id;
      if (id !== 'game' && ML.game.isActive() && id !== 'result' && id !== 'ingame') {
        ML.game.pause();
      }
      if (id === 'game' && ML.game.isActive()) ML.game.resume();
    });
  }

  function bindErrors() {
    window.addEventListener('error', (event) => {
      try {
        console.error('ML error:', event.message || event.error);
      } catch (_) {
        /* ignore */
      }
      if (errorShown) return;
      errorShown = true;
      if (ML.nav && ML.nav.toast) {
        ML.nav.toast('حدث خطأ غير متوقع. أعد فتح الشاشة للمتابعة.');
      }
    });
  }

  /* The SFX/music WAVs total ~2MB. Downloading them synchronously at boot
     competes with the question bank (.qs) fetch and slows the first playable
     screen. Defer the audio warm-up to the browser's idle slot so the bank
     fetch is already in flight first. Every play() path still creates its own
     element on demand, so no sound is ever missing if the preload has not
     run yet. */
  function scheduleAudioPreload() {
    try {
      const idle =
        window.requestIdleCallback ||
        function (fn) {
          return setTimeout(fn, 350);
        };
      idle(() => {
        try {
          ML.audio.preload();
        } catch (_) {
          /* audio preload is best-effort */
        }
      });
    } catch (_) {
      try {
        ML.audio.preload();
      } catch (_) {
        /* ignore */
      }
    }
  }

  function start() {
    if (booted) return;
    booted = true;

    try {
      ML.storage.cleanupLegacyQuestionData();
    } catch (_) {
      /* cleanup must never block the app */
    }

    ML.nav.bindGlobalControls();
    ML.settingsUI.init();
    if (ML.notifications && typeof ML.notifications.init === 'function') ML.notifications.init();
    if (ML.cloud && typeof ML.cloud.init === 'function') {
      try {
        ML.cloud.init();
      } catch (_) {
        /* cloud sync is optional; local play must always boot */
      }
    }
    if (ML.lanMatch && typeof ML.lanMatch.init === 'function') ML.lanMatch.init();
    ML.encyclopedia.init();
    ML.game.bind();
    bindModes();
    bindPlayerSetup();
    renderGameModes();
    if (ML.bank && typeof ML.bank.subscribe === 'function') ML.bank.subscribe(renderGameModes);
    bindResult();
    bindExit();
    bindKeyboard();
    bindScreenSafety();
    bindErrors();

    startBootProgress();
    setBootText('جارٍ تحميل الموارد والأسئلة…');
    const resources = loadGameResources();

    /* The game does not open before the maintenance state is known. The
     * check is a single bounded read; heavy resources (bank, audio) are only
     * loaded once the game is allowed to start. Resources are downloaded first
     * and the gate runs afterwards, so first launch always fetches the bank
     * before it verifies the service state. */
    const gate = (ML.cloud && typeof ML.cloud.waitForStartup === 'function')
      ? ML.cloud.waitForStartup()
      : Promise.resolve('open');

    /* Safety net: the startup screen is already visible from the first paint.
     * If the policy check never settles (for example the WebView reports no
     * network at launch), never leave the player stranded on the loader. An
     * explicit maintenance/ban lock or a known offline state is still
     * respected, so the daily verification can never be skipped. */
    const failsafe = setTimeout(() => {
      if (opened) return;
      const cloud = ML.cloud;
      const snapshot = cloud && typeof cloud.state === 'function' ? cloud.state() : null;
      const locked = snapshot
        ? !!(snapshot.maintenanceActive || snapshot.banned || snapshot.online === false)
        : !!(cloud && (
            (typeof cloud.isMaintenance === 'function' && cloud.isMaintenance()) ||
            (typeof cloud.isBanned === 'function' && cloud.isBanned())
          ));
      if (locked) return;
      stopBootTick();
      openGame();
    }, 12000);

    const finish = async (status) => {
      clearTimeout(failsafe);
      if (status === 'maintenance' || status === 'banned') {
        /* Maintenance/ban lock: the gate screen replaces the loader. */
        stopBootTick();
        hideBoot();
        return;
      }
      if (status === 'offline') {
        /* The cloud layer keeps the loader with its retry message. */
        stopBootTick();
        return;
      }
      if (opened) return;
      await resources;
      if (opened) return;
      setBootText('جارٍ تجهيز الصوت والواجهة…');
      scheduleAudioPreload();
      finishBoot();
      revealGame();
    };
    gate.then(finish).catch(() => finish('open'));
  }

  function bootNode(id) {
    return document.getElementById(id);
  }

  function setBootText(text) {
    const el = bootNode('bootStatus');
    if (el && text) el.textContent = text;
  }

  function paintBootProgress() {
    const bar = bootNode('btBar');
    const pct = bootNode('btPct');
    if (!bar && !pct) return;
    const elapsed = bootStartedAt ? Date.now() - bootStartedAt : 0;
    const value = bootComplete
      ? 100
      : Math.min(92, Math.round((elapsed / BOOT_MIN_MS) * 92));
    if (bar) bar.style.width = value + '%';
    if (pct) pct.textContent = value + '%';
  }

  function stopBootTick() {
    if (bootTick) {
      clearInterval(bootTick);
      bootTick = null;
    }
  }

  function startBootProgress() {
    window.__mlBootHold = true;
    bootStartedAt = Date.now();
    bootComplete = false;
    stopBootTick();
    paintBootProgress();
    bootTick = setInterval(paintBootProgress, 80);
  }

  /* Resolves when the 5-second minimum has elapsed since the first paint. */
  function bootMinimumWait() {
    return new Promise((resolve) => {
      const check = () => {
        const left = Math.max(0, BOOT_MIN_MS - (Date.now() - bootStartedAt));
        if (left <= 0) resolve();
        else setTimeout(check, left);
      };
      check();
    });
  }

  function finishBoot() {
    bootComplete = true;
    stopBootTick();
    paintBootProgress();
    setBootText('اكتمل التحميل');
    setTimeout(hideBoot, 260);
  }

  function hideBoot() {
    window.__mlBootHold = false;
    const boot = bootNode('bootScreen');
    if (boot) boot.hidden = true;
  }

  /* Loads the question bank and refreshes every UI part that depends on it. */
  function loadGameResources() {
    if (!ML.bank || typeof ML.bank.load !== 'function') return Promise.resolve();
    return ML.bank
      .load()
      .then(() => {
        renderGameModes();
        ML.encyclopedia.render();
        notifyBankReady();
      })
      .catch(() => {
        renderGameModes();
        ML.encyclopedia.render();
      });
  }

  /* Reveals the first screen (home or player setup) once boot finishes. */
  function revealGame() {
    if (opened) return;
    opened = true;
    const profile = ML.storage.profile;
    if (profile && profile.isComplete()) {
      ML.nav.show('home', false);
    } else {
      const nameInput = $('#playerNameInput');
      if (nameInput && profile && profile.name) nameInput.value = profile.name;
      const ageInput = $('#playerAgeInput');
      if (ageInput && profile && profile.age != null) ageInput.value = String(profile.age);
      ML.nav.show('playerSetup', false);
    }
  }

  /* Emergency path only: the policy check never settled within 12 seconds. */
  function openGame() {
    if (opened) return;
    hideBoot();
    scheduleAudioPreload();
    revealGame();
    loadGameResources();
  }

  /* A single, first-per-version bank notification so the feed stays useful
     without becoming noisy. */
  function notifyBankReady() {
    if (!ML.notifications || typeof ML.notifications.push !== 'function') return;
    const settings = ML.storage && ML.storage.settings;
    if (!settings || typeof settings.getJSON !== 'function') return;
    const flag = 'ml_notif_bank_v070';
    try {
      if (settings.getJSON(flag, false)) return;
      settings.setJSON(flag, true);
    } catch (_) {
      return;
    }
    const count = ML.bank && typeof ML.bank.count === 'number' ? ML.bank.count : 0;
    ML.notifications.push(
      'info',
      'بنك الأسئلة جاهز',
      count > 0 ? 'تم تحميل ' + count + ' سؤالًا عبر 10 أوضاع لعب.' : 'تم تحميل بنك الأسئلة بنجاح.'
    );
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }

  ML.app = { start, isBooted: () => booted };
})();
