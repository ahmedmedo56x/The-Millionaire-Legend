/* ==========================================================================
   أسطورة المليون — notifications.js
   In-app notification center: a persistent notification feed, an unread
   badge on the home bell, and a dismissible top banner for fresh events.
   Notifications never block navigation or gameplay — during an active
   question they are only counted on the badge and the banner is deferred
   until the player is back on a safe screen.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});

  const STORAGE_KEY = 'ml_notifications';
  const BEST_PRIZE_KEY = 'ml_best_prize';
  const MAX_STORED = 40;
  const BANNER_MS = 4600;

  /* Visual + icon mapping per notification kind (falls back to info). */
  const KIND_META = {
    info: 'i-info',
    win: 'i-check',
    game: 'i-play',
    milestone: 'i-hour',
    record: 'i-idea',
    lan: 'i-wifi',
    alert: 'i-x',
    update: 'i-info',
    gift: 'i-gift',
  };

  let items = [];
  let booted = false;
  let bannerTimer = null;
  let pendingBanner = null;
  let actionHandler = null;
  /* LAN roster snapshot used to detect joins/leaves without touching the
     transport itself. */
  let seenPlayers = null;

  function $(selector) {
    return document.querySelector(selector);
  }

  /* ------------------------------------------------------------------ *
   * Storage (LocalStorage through the shared settings helper; corrupt or
   * oversized data degrades to an empty feed instead of breaking boot).
   * ------------------------------------------------------------------ */
  function readStore() {
    const settings = ML.storage && ML.storage.settings;
    if (!settings || typeof settings.getJSON !== 'function') return [];
    let raw = [];
    try {
      raw = settings.getJSON(STORAGE_KEY, []);
    } catch (_) {
      return [];
    }
    if (!Array.isArray(raw)) return [];
    return raw.filter(isValidEntry).slice(0, MAX_STORED);
  }

  function writeStore() {
    const settings = ML.storage && ML.storage.settings;
    if (!settings || typeof settings.setJSON !== 'function') return false;
    try {
      return settings.setJSON(STORAGE_KEY, items.slice(0, MAX_STORED));
    } catch (_) {
      return false;
    }
  }

  function isValidEntry(entry) {
    return !!entry && typeof entry === 'object' && typeof entry.id === 'number' && typeof entry.title === 'string';
  }

  /* Actions are small, typed payloads (accept a friend request, join a room)
   * so a notification can be acted on even hours after it arrived. */
  function cleanAction(action) {
    if (!action || typeof action !== 'object') return null;
    const type = String(action.type || '');
    if (type !== 'joinInvite' && type !== 'friendRequest') return null;
    const clean = { type };
    ['id', 'code', 'address', 'from', 'fromName', 'fromCode'].forEach((key) => {
      if (action[key] != null) clean[key] = String(action[key]).slice(0, 160);
    });
    return clean;
  }

  function sanitize(kind, title, body, createdAt, action, actionLabel) {
    const meta = KIND_META[kind] ? kind : 'info';
    return {
      id: Date.now() + Math.floor(Math.random() * 1000),
      kind: meta,
      title: String(title || '').slice(0, 90),
      body: String(body || '').slice(0, 220),
      createdAt: Number(createdAt) > 0 ? Number(createdAt) : Date.now(),
      read: false,
      action: cleanAction(action),
      actionLabel: action && cleanAction(action) ? String(actionLabel || '').slice(0, 24) : '',
    };
  }

  function onAction(handler) {
    actionHandler = typeof handler === 'function' ? handler : null;
  }

  /* ------------------------------------------------------------------ *
   * Feed API
   * ------------------------------------------------------------------ */
  function push(kind, title, body, action, actionLabel) {
    const entry = sanitize(kind, title, body, undefined, action, actionLabel);
    items.unshift(entry);
    while (items.length > MAX_STORED) items.pop();
    writeStore();
    updateBadge();
    announce(entry);
    return entry;
  }

  function pushAction(kind, title, body, action, label) {
    return push(kind, title, body, action, label);
  }

  function list() {
    return items.slice();
  }

  function unreadCount() {
    return items.reduce((count, entry) => count + (entry.read ? 0 : 1), 0);
  }

  /** Marks a single message as read (used when an admin message window is
   * dismissed). */
  function markRead(id) {
    const wanted = String(id);
    let changed = false;
    items = items.map((entry) => {
      if (!entry || String(entry.id) !== wanted || entry.read) return entry;
      changed = true;
      return Object.assign({}, entry, { read: true });
    });
    if (changed) {
      writeStore();
      updateBadge();
      render();
    }
    return changed;
  }

  function markAllRead() {
    let changed = false;
    items.forEach((entry) => {
      if (!entry.read) {
        entry.read = true;
        changed = true;
      }
    });
    if (changed) writeStore();
    updateBadge();
    return changed;
  }

  function clearAll() {
    items = [];
    writeStore();
    pendingBanner = null;
    hideBanner();
    updateBadge();
    render();
  }

  /* ------------------------------------------------------------------ *
   * Banner (fresh notification) — never rendered above an active game
   * ------------------------------------------------------------------ */
  function announce(entry) {
    try {
      document.dispatchEvent(new CustomEvent('ml:notification', { detail: { id: entry.id } }));
    } catch (_) {
      /* custom events must never break the flow */
    }
    if (canShowBanner()) {
      showBanner(entry);
    } else {
      pendingBanner = entry;
    }
    // Live refresh: a notification arriving while the center is open must
    // appear in the list immediately, not only on the next visit.
    if (ML.nav && typeof ML.nav.current === 'function' && ML.nav.current() === 'notifications') {
      render();
    }
  }

  function canShowBanner() {
    if (typeof document !== 'undefined' && document.hidden) return false;
    if (ML.nav && typeof ML.nav.isModalOpen === 'function' && ML.nav.isModalOpen()) return false;
    const screen = ML.nav && typeof ML.nav.current === 'function' ? ML.nav.current() : '';
    if (screen === 'game' || screen === 'lanGame') return false;
    if (ML.game && typeof ML.game.isActive === 'function' && ML.game.isActive()) return false;
    return true;
  }

  function iconSvg(symbol) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#' + symbol);
    svg.appendChild(use);
    return svg;
  }

  function showBanner(entry) {
    const banner = $('#notifBanner');
    if (!banner) return;
    if (entry && typeof entry.title === 'string' && entry.title.indexOf('أهل') === 0 && entry.title.indexOf('بك') > 0) return;
    const icon = $('#notifBannerIcon');
    const title = $('#notifBannerTitle');
    const body = $('#notifBannerBody');
    if (icon) {
      icon.textContent = '';
      icon.appendChild(iconSvg(KIND_META[entry.kind] || KIND_META.info));
      icon.dataset.kind = KIND_META[entry.kind] ? entry.kind : 'info';
    }
    if (title) title.textContent = entry.title;
    if (body) body.textContent = entry.body || '';
    const action = $('#notifBannerAction');
    if (action) {
      action.hidden = !entry.action;
      action.textContent = entry.actionLabel || 'فتح';
    }
    banner.dataset.notifId = String(entry.id);
    banner.hidden = false;
    void banner.offsetWidth; /* restart the slide-in animation */
    banner.classList.add('show');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(hideBanner, BANNER_MS);
  }

  function hideBanner() {
    clearTimeout(bannerTimer);
    bannerTimer = null;
    const banner = $('#notifBanner');
    if (!banner) return;
    banner.classList.remove('show');
    banner.dataset.notifId = '';
    const action = $('#notifBannerAction');
    if (action) action.hidden = true;
    setTimeout(() => {
      if (!banner.classList.contains('show')) banner.hidden = true;
    }, 350);
  }

  /** Deferred banners appear once the player leaves the game screens. */
  function flushPendingBanner() {
    if (!pendingBanner) return;
    if (!canShowBanner()) return;
    const entry = pendingBanner;
    pendingBanner = null;
    showBanner(entry);
  }

  /* ------------------------------------------------------------------ *
   * Center screen
   * ------------------------------------------------------------------ */
  function open() {
    if (ML.nav && typeof ML.nav.show === 'function') ML.nav.show('notifications');
    render();
  }

  function timeLabel(timestamp) {
    const date = new Date(Number(timestamp) || Date.now());
    try {
      return date.toLocaleDateString('ar', { day: 'numeric', month: 'long' }) +
        ' · ' +
        date.toLocaleTimeString('ar', { hour: '2-digit', minute: '2-digit' });
    } catch (_) {
      return '';
    }
  }

  function render() {
    const listEl = $('#notifList');
    const emptyEl = $('#notifEmpty');
    const actions = $('#notifActions');
    const sub = $('#notifSub');
    if (!listEl) return;
    listEl.textContent = '';
    const has = items.length > 0;
    if (emptyEl) emptyEl.hidden = has;
    if (actions) actions.hidden = !has;
    if (sub) {
      const unread = unreadCount();
      sub.textContent = unread > 0 ? unread + ' إشعار جديد غير مقروء' : 'آخر التحديثات والنتائج والإنجازات';
    }
    if (!has) return;

    const docFragment = document.createDocumentFragment();
    items.forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'notif-item' + (entry.read ? '' : ' unread');
      const icon = document.createElement('span');
      icon.className = 'ni-icon k-' + (KIND_META[entry.kind] ? entry.kind : 'info');
      icon.appendChild(iconSvg(KIND_META[entry.kind] || KIND_META.info));
      const main = document.createElement('div');
      main.className = 'ni-main';
      const title = document.createElement('b');
      title.textContent = entry.title;
      const body = document.createElement('small');
      body.textContent = entry.body || '';
      const time = document.createElement('em');
      time.textContent = timeLabel(entry.createdAt);
      main.append(title, body, time);
      if (entry.action) {
        const act = document.createElement('button');
        act.type = 'button';
        act.className = 'btn sm gold notif-act';
        act.style.marginTop = '8px';
        act.dataset.notifAction = String(entry.id);
        act.textContent = entry.actionLabel || 'فتح';
        main.appendChild(act);
      }
      if (!entry.read) {
        const dot = document.createElement('span');
        dot.className = 'ni-dot';
        dot.setAttribute('aria-label', 'جديد');
        row.appendChild(dot);
      }
      row.append(icon, main);
      docFragment.appendChild(row);
    });
    listEl.appendChild(docFragment);
    updateBadge();
  }

  function updateBadge() {
    const badge = $('#notifBadge');
    if (!badge) return;
    const count = unreadCount();
    badge.textContent = count > 9 ? '9+' : String(count);
    badge.hidden = count <= 0;
  }

  /* ------------------------------------------------------------------ *
   * Domain hooks (called from game.js / app.js / lan events)
   * ------------------------------------------------------------------ */
  const MODE_NAMES = {
    classic: 'المسابقة الكلاسيكية',
    ai: 'مباراة الذكاء الاصطناعي',
  };

  function bestPrize() {
    const settings = ML.storage && ML.storage.settings;
    let best = 0;
    try {
      best = Number(settings && typeof settings.getJSON === 'function' ? settings.getJSON(BEST_PRIZE_KEY, 0) : 0);
    } catch (_) {
      best = 0;
    }
    return Number.isFinite(best) && best > 0 ? best : 0;
  }

  function saveBestPrize(prize) {
    const settings = ML.storage && ML.storage.settings;
    try {
      if (settings && typeof settings.setJSON === 'function') settings.setJSON(BEST_PRIZE_KEY, prize);
    } catch (_) {
      /* best-prize tracking is optional */
    }
  }

  /** Called by game.finish(): result summary + personal-record detection. */
  function onMatchFinished(summary) {
    if (!summary || typeof summary !== 'object') return;
    const mode = MODE_NAMES[summary.mode] ? summary.mode : 'classic';
    const modeName = MODE_NAMES[mode];
    const won = !!summary.won;
    let title;
    let body;
    if (mode === 'ai') {
      const you = Number(summary.score) || 0;
      const bot = Number(summary.botScore) || 0;
      if (summary.draw) {
        title = 'تعادل في مباراة الذكاء الاصطناعي';
        body = 'انتهت المباراة بنتيجة ' + you + ' : ' + bot + '.';
      } else if (won) {
        title = 'فزت على الذكاء الاصطناعي!';
        body = 'النتيجة النهائية ' + you + ' : ' + bot + ' لصالحك.';
      } else {
        title = 'فاز الذكاء الاصطناعي';
        body = 'النتيجة النهائية ' + you + ' : ' + bot + '.';
      }
    } else {
      const prize = Number(summary.prize) || 0;
      title = won ? 'فوز عظيم — المليون!' : 'انتهت جولة ' + modeName;
      if (won) {
        body = 'أجبت عن جميع الأسئلة بشكل صحيح وحققت الجائزة الكبرى 1,000,000 ج.';
      } else {
        body = 'عُدت بمبلغ ' + (ML.nav && typeof ML.nav.formatMoney === 'function' ? ML.nav.formatMoney(prize) : prize + ' ج') + '.';
      }
      const previousBest = bestPrize();
      if (prize > previousBest && prize > 0) {
        saveBestPrize(prize);
        push('record', 'رقم قياسي جديد!', 'أعلى جائزة تحققها في المسابقة أصبحت ' + (ML.nav && typeof ML.nav.formatMoney === 'function' ? ML.nav.formatMoney(prize) : prize + ' ج') + '.');
      }
    }
    push(won || mode === 'ai' ? 'win' : 'game', title, body);
  }

  /** Called when the player crosses a safe haven (classic mode). */
  function onSafeMilestone(prize, level) {
    push(
      'milestone',
      'مستوى آمن جديد — السؤال ' + level,
      'ضمنت مبلغ ' + (ML.nav && typeof ML.nav.formatMoney === 'function' ? ML.nav.formatMoney(prize) : prize + ' ج') + ' مهما حدث لاحقًا.'
    );
  }

  /** LAN roster diff: announces joins/leaves without touching the transport. */
  function trackPlayers(players) {
    const names = Array.isArray(players)
      ? players
          .map((player) => (player && typeof player.name === 'string' ? player.name.replace(/\s+/g, ' ').trim() : ''))
          .filter(Boolean)
      : [];
    if (seenPlayers === null) {
      seenPlayers = names.slice();
      return;
    }
    const joined = names.filter((name) => seenPlayers.indexOf(name) < 0);
    const left = seenPlayers.filter((name) => names.indexOf(name) < 0);
    seenPlayers = names.slice();
    joined.forEach((name) => {
      push('lan', 'انضم لاعب إلى البطولة', 'انضم «' + name + '» إلى غرفة البطولة.');
    });
    left.forEach((name) => {
      push('lan', 'غادر لاعب البطولة', 'غادر «' + name + '» غرفة البطولة.');
    });
  }

  function resetRosterTracking() {
    seenPlayers = null;
  }

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */
  function runAction(entry) {
    if (!entry || !entry.action || typeof actionHandler !== 'function') return;
    entry.read = true;
    writeStore();
    updateBadge();
    render();
    actionHandler(entry.action, entry);
  }

  function bindUI() {
    const listEl = $('#notifList');
    if (listEl) {
      listEl.addEventListener('click', (event) => {
        const button = event.target.closest && event.target.closest('[data-notif-action]');
        if (!button) return;
        runAction(items.find((item) => String(item.id) === button.dataset.notifAction));
      });
    }
    const bell = $('#notifBtn');
    if (bell) {
      bell.addEventListener('click', () => {
        if (ML.audio) ML.audio.play('select');
        open();
      });
    }
    const banner = $('#notifBanner');
    if (banner) {
      banner.addEventListener('click', (event) => {
        if (event.target.closest && event.target.closest('#notifBannerClose')) return;
        const id = banner.dataset.notifId;
        const entry = items.find((item) => String(item.id) === id);
        hideBanner();
        if (event.target.closest && event.target.closest('#notifBannerAction') && entry && entry.action) {
          runAction(entry);
          return;
        }
        open();
      });
      const closeBtn = $('#notifBannerClose');
      if (closeBtn) {
        closeBtn.addEventListener('click', (event) => {
          event.stopPropagation();
          hideBanner();
        });
      }
    }
    const readAllBtn = $('#notifReadAllBtn');
    if (readAllBtn) {
      readAllBtn.addEventListener('click', () => {
        markAllRead();
        render();
      });
    }
    const clearBtn = $('#notifClearBtn');
    if (clearBtn) {
      clearBtn.addEventListener('click', () => {
        if (!items.length) return;
        if (ML.nav && typeof ML.nav.modal === 'function') {
          ML.nav.modal('مسح الإشعارات', { text: 'سيتم حذف جميع الإشعارات المحفوظة. هل تريد المتابعة؟' }, [
            { label: 'إلغاء' },
            { label: 'مسح الكل', primary: true, run: () => clearAll() },
          ]);
        } else {
          clearAll();
        }
      });
    }
  }

  function bindEvents() {
    /* Deferred banners surface as soon as the player is out of the game. */
    document.addEventListener('ml:screen', (event) => {
      const id = event.detail && event.detail.id;
      if (id !== 'game' && id !== 'lanGame') flushPendingBanner();
      if (id === 'notifications') render();
    });
    document.addEventListener('ml:modal-close', flushPendingBanner);

    if (ML.lan && typeof ML.lan.on === 'function') {
      ML.lan.on('room_state', (payload) => trackPlayers(payload && payload.players));
      ML.lan.on('room_closed', () => {
        push('lan', 'أُغلقت غرفة البطولة', 'انتهت جلسة البطولة الحالية.');
        resetRosterTracking();
      });
    }
  }

  function init() {
    if (booted) return;
    booted = true;
    items = readStore();
    bindUI();
    bindEvents();
    updateBadge();
    render();
  }

  ML.notifications = {
    init,
    push,
    pushAction,
    onAction,
    list,
    unreadCount,
    markRead,
    markAllRead,
    clearAll,
    open,
    render,
    onMatchFinished,
    onSafeMilestone,
    trackPlayers,
    resetRosterTracking,
    MAX_STORED,
  };
})();
