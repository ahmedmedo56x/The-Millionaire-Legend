/* The Millionaire Legend — offline-first cloud bridge (game side).
 *
 * The game always works without a network. Firebase is used only for the
 * optional online layer: app update policy, maintenance notice, per-section
 * control, remote notifications, anonymous player identity, profile/results
 * sync, gifts and restrictions. Every network call is guarded and every write
 * is validated again by Firestore Security Rules.
 *
 * It deliberately does NOT store passwords, service-account keys or admin
 * credentials. The player identity is Firebase Anonymous Auth, persisted
 * locally by the Firebase SDK so the same UID survives app restarts.
 */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const CFG = window.ML_CLOUD_CONFIG || {};
  const FB_CFG = CFG.firebase || {};
  const COL = CFG.collections || {};

  const CACHE_KEY = 'ml_cloud_cache_v1';
  const NOTIF_SEEN_KEY = 'ml_cloud_seen_notifications';
  const GIFT_SEEN_KEY = 'ml_cloud_seen_gifts';
  const DISMISS_UPDATE_KEY = 'ml_cloud_dismissed_update';
  const DISMISS_MAINT_KEY = 'ml_cloud_dismissed_maintenance';
  const QUEUE_KEY = 'ml_cloud_result_queue';
  const GIFTS_KEY = 'ml_cloud_gifts';
  const MAX_SEEN = 200;
  /* The player id is a separate, numeric identifier (7-12 digits) that the
   * system creates on the first registration. It never replaces the Firebase
   * UID and it is never shown in the interface. */
  const PLAYER_ID_KEY = 'ml_player_id';
  const BAN_LOCK_KEY = 'ml_cloud_ban_lock';
  const SECTIONS_KEY = 'ml_cloud_sections';
  /* One mandatory online verification per local calendar day (from 00:00).
   * A fresh install or cleared app data has no record, so the first launch
   * always verifies. Between daily checks the game opens fully offline. */
  const STARTUP_DAY_KEY = 'ml_cloud_startup_check_day';
  const SECTION_IDS = ['friends', 'modes', 'gameModes', 'tournament', 'lan', 'encyclopedia', 'settings', 'notifications', 'aiSettings'];
  const SECTION_FROZEN_MSG = 'هذا القسم تحت الصيانة حاليًا';

  const state = {
    available: false,
    ready: false,
    online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
    user: null,
    authError: '',
    banned: false,
    banReason: '',
    banExpiresAt: 0,
    banKnown: false,
    playerId: '',
    sections: {},
    sectionsFetched: false,
    maintenance: null,
    maintenanceActive: false,
    maintenanceFetched: false,
    update: null,
    updateRequired: false,
    updateFetched: false,
    syncing: false,
    lastSync: 0,
    lastError: '',
    remoteNotifications: 0,
    bankVersion: '',
    gifts: 0,
    profileSyncedAt: 0
  };

  let app = null;
  let auth = null;
  let db = null;
  let started = false;
  let starting = false;
  let pollTimer = null;
  let profileTimer = null;
  let authReady = null;
  let playerIdInFlight = null;
  let authResolve = null;
  let promptedUpdate = '';

  const $ = (id) => document.getElementById(id);

  function settings() {
    return ML.storage && ML.storage.settings;
  }
  function read(key, fallback) {
    try {
      const s = settings();
      if (s && typeof s.getJSON === 'function') {
        const v = s.getJSON(key, fallback);
        return v === undefined ? fallback : v;
      }
    } catch (_) { /* ignore */ }
    return fallback;
  }
  function write(key, value) {
    try {
      const s = settings();
      if (s && typeof s.setJSON === 'function') return s.setJSON(key, value);
    } catch (_) { /* ignore */ }
    return false;
  }
  function log(where, error) {
    try {
      if (window.console && console.warn) console.warn('[cloud]', where, error && (error.code || error.message) || error);
    } catch (_) { /* ignore */ }
  }
  function toast(message) {
    if (ML.nav && typeof ML.nav.toast === 'function') ML.nav.toast(message);
  }
  function online() {
    try { return navigator.onLine !== false; } catch (_) { return true; }
  }
  function localDay() {
    const d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function dailyCheckDue() {
    return read(STARTUP_DAY_KEY, '') !== localDay();
  }
  function markDailyCheckDone() {
    write(STARTUP_DAY_KEY, localDay());
  }
  function serverTimestamp() {
    return window.firebase.firestore.FieldValue.serverTimestamp();
  }
  function toMillis(value) {
    if (!value) return 0;
    try {
      if (typeof value.toMillis === 'function') return value.toMillis();
      if (typeof value.seconds === 'number') return value.seconds * 1000;
      if (typeof value === 'number') return value;
      if (typeof value === 'string') return new Date(value).getTime() || 0;
      if (value instanceof Date) return value.getTime();
    } catch (_) { /* ignore */ }
    return 0;
  }
  function int(value, min, max) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return min || 0;
    return Math.max(min || 0, Math.min(max, n));
  }
  function text(value, max) {
    return String(value == null ? '' : value).slice(0, max);
  }
  function versionInfo() {
    let name = CFG.appVersionName || '0.8.6';
    let code = Number(CFG.appVersionCode) || 59;
    try {
      const host = window.MillionaireHost;
      if (host) {
        if (typeof host.getVersionName === 'function') {
          const n = String(host.getVersionName() || '');
          if (n) name = n;
        }
        if (typeof host.getVersionCode === 'function') {
          const c = Number(host.getVersionCode());
          if (Number.isFinite(c) && c > 0) code = c;
        }
      }
    } catch (_) { /* bridge is optional (browser tests) */ }
    return { name: text(name, 20), code: int(code, 1, 999999999) };
  }
  function platform() {
    try {
      const host = window.MillionaireHost;
      if (host && typeof host.getPlatform === 'function') {
        const value = text(host.getPlatform(), 20);
        if (value) return value;
      }
    } catch (_) { /* ignore */ }
    return window.MillionaireHost ? 'android' : 'web';
  }

  /* ------------------------------------------------------------------ public URLs */
  function openExternal(url) {
    const value = String(url == null ? '' : url).trim();
    if (!/^https:\/\//i.test(value) || value.length > 2048) {
      toast('الرابط غير صالح.');
      return false;
    }
    try {
      const host = window.MillionaireHost;
      if (host && typeof host.openExternal === 'function') {
        host.openExternal(value);
        return true;
      }
    } catch (error) {
      log('openExternal bridge', error);
    }
    try {
      const win = window.open(value, '_blank', 'noopener');
      if (win) {
        try { win.opener = null; } catch (_) { /* ignore */ }
        return true;
      }
    } catch (_) { /* ignore */ }
    toast('تعذّر فتح الرابط. انسخه وافتحه في المتصفح.');
    return false;
  }

  /* ------------------------------------------------------------------ cache */
  function sanitizeUpdate(doc) {
    if (!doc) return null;
    return {
      schema: Number(doc.schema) || 1,
      available: doc.available === true,
      current: doc.current && { name: text(doc.current.name, 20), code: int(doc.current.code, 1, 999999999) },
      latest: doc.latest && { name: text(doc.latest.name, 20), code: int(doc.latest.code, 1, 999999999) },
      minSupported: doc.minSupported && { name: text(doc.minSupported.name, 20), code: int(doc.minSupported.code, 1, 999999999) },
      mandatory: doc.mandatory === true,
      apkUrl: text(doc.apkUrl, 2048),
      description: text(doc.description, 300),
      releaseNotes: Array.isArray(doc.releaseNotes) ? doc.releaseNotes.map((x) => text(x, 160)).slice(0, 20) : [],
      publishedAt: toMillis(doc.publishedAt) || null,
      updatedAt: toMillis(doc.updatedAt) || null
    };
  }
  function sanitizeMaintenance(doc) {
    if (!doc) return null;
    return {
      schema: Number(doc.schema) || 1,
      enabled: doc.enabled === true,
      message: text(doc.message, 300),
      link: text(doc.link, 2048),
      linkLabel: text(doc.linkLabel, 40),
      updatedAt: toMillis(doc.updatedAt) || null
    };
  }
  function loadCache() {
    const cached = read(CACHE_KEY, null);
    if (!cached || typeof cached !== 'object') return;
    if (cached.update) state.update = sanitizeUpdate(cached.update);
    if (cached.maintenance) state.maintenance = sanitizeMaintenance(cached.maintenance);
  }
  function saveCache() {
    write(CACHE_KEY, {
      update: state.update,
      maintenance: state.maintenance,
      cachedAt: Date.now()
    });
  }

  /* ------------------------------------------------------------------ update policy */
  function decideUpdate(installed, policy) {
    if (!policy || policy.available !== true || !policy.latest) return 'withdrawn';
    const latestCode = int(policy.latest.code, 0, 999999999);
    const minCode = policy.minSupported ? int(policy.minSupported.code, 0, 999999999) : 0;
    if (!latestCode) return 'none';
    if (installed.code >= latestCode) return 'upToDate';
    if (minCode > 0 && installed.code < minCode) return 'mandatory';
    return policy.mandatory === true ? 'mandatory' : 'optional';
  }

  function showUpdateGate(policy, installed) {
    if (!ML.nav || typeof ML.nav.modal !== 'function') return;
    const gate = $('updateGate');
    state.updateRequired = true;
    if (!gate) {
      // Fallback for an older cached index.html: a normal modal is better than
      // silently ignoring a mandatory update.
      const actions = [{ label: 'إغلاق التطبيق', run: () => { if (ML.nav) ML.nav.exitApp(); } }];
      if (policy.apkUrl) actions.unshift({ label: 'تحديث الآن', primary: true, run: () => openExternal(policy.apkUrl) });
      ML.nav.modal('تحديث مطلوب', { text: policy.description || 'يلزم تحديث التطبيق للمتابعة.' }, actions);
      return;
    }
    const desc = $('updateGateText');
    if (desc) desc.textContent = policy.description || 'يلزم تحديث التطبيق للمتابعة.';
    const versions = $('updateGateVersions');
    if (versions) versions.textContent = 'المثبّت: ' + installed.name + ' (' + installed.code + ') · المطلوب: ' + policy.latest.name + ' (' + policy.latest.code + ')';
    const now = $('updateNowBtn');
    if (now) {
      if (/^https:\/\//i.test(policy.apkUrl || '')) {
        now.hidden = false;
        now.onclick = () => openExternal(policy.apkUrl);
      } else {
        now.hidden = true;
      }
    }
    gate.hidden = false;
    state.updateRequired = true;
  }
  function hideUpdateGate() {
    const gate = $('updateGate');
    if (gate) gate.hidden = true;
    state.updateRequired = false;
  }
  function showOptionalUpdate(policy) {
    if (!ML.nav || typeof ML.nav.modal !== 'function') return;
    const latest = policy.latest || {};
    if (String(read(DISMISS_UPDATE_KEY, '')) === String(latest.code)) return;
    if (promptedUpdate === String(latest.code)) return;
    if (ML.game && typeof ML.game.isActive === 'function' && ML.game.isActive()) return;
    promptedUpdate = String(latest.code);
    const actions = [
      { label: 'لاحقًا', run: () => write(DISMISS_UPDATE_KEY, String(latest.code)) }
    ];
    if (policy.apkUrl) {
      actions.unshift({
        label: 'تحديث الآن',
        primary: true,
        run: () => {
          write(DISMISS_UPDATE_KEY, String(latest.code));
          openExternal(policy.apkUrl);
        }
      });
    }
    ML.nav.modal(
      'تحديث متاح',
      { text: (policy.description || 'يتوفر إصدار جديد من اللعبة.') + '\n\nالمثبّت: ' + versionInfo().name + ' · الأحدث: ' + (latest.name || '') },
      actions
    );
  }

  /* ------------------------------------------------------------------ maintenance */
  function maintenanceKey(policy) {
    return String(policy.updatedAt || policy.message || policy.link || 'maintenance');
  }
  /* Full maintenance lock.
   *
   * Requirements:
   *  - while maintenance is ON, every game section is blocked;
   *  - there is NO "continue offline" escape hatch;
   *  - a stale local "maintenance off" record can never unlock the game;
   *  - once maintenance was seen ON it stays ON until Firebase confirms OFF;
   *  - the screen is never hidden on stale data, only on a fresh fetch. */
  const MAINT_LOCK_KEY = 'ml_cloud_maintenance_lock';
  function readMaintLock() {
    try {
      const raw = read(MAINT_LOCK_KEY, null);
      if (!raw || typeof raw !== 'object') return null;
      return raw;
    } catch (_) { return null; }
  }
  function writeMaintLock(policy) {
    write(MAINT_LOCK_KEY, {
      enabled: true,
      message: text(policy && policy.message, 300),
      link: text(policy && policy.link, 2048),
      linkLabel: text(policy && policy.linkLabel, 40),
      lockedAt: Date.now()
    });
  }
  function clearMaintLock() {
    write(MAINT_LOCK_KEY, null);
  }
  function showMaintenance(policy) {
    if (!policy || !policy.enabled) return;
    state.maintenanceActive = true;
    writeMaintLock(policy);
    const gate = $('maintenanceGate');
    const msg = $('maintenanceGateText');
    const link = $('maintenanceGateLink');
    const label = $('maintenanceGateLinkLabel');
    if (msg) msg.textContent = policy.message || 'الخدمات متوقفة مؤقتًا لأعمال الصيانة.';
    if (link && label) {
      if (policy.link && /^https:\/\//i.test(policy.link)) {
        link.href = policy.link;
        label.textContent = policy.linkLabel || 'حالة الخدمة';
        link.hidden = false;
      } else {
        link.hidden = true;
      }
    }
    if (gate) gate.hidden = false;
    document.body.classList.add('maintenance-on');
    if (ML.notifications && typeof ML.notifications.push === 'function') {
      ML.notifications.push('alert', 'وضع الصيانة', policy.message || 'الخدمات متوقفة مؤقتًا لأعمال الصيانة.');
    }
  }
  function hideMaintenance() {
    const gate = $('maintenanceGate');
    if (gate) gate.hidden = true;
    document.body.classList.remove('maintenance-on');
    state.maintenanceActive = false;
    clearMaintLock();
  }
  /* Applies the locally known lock (sticky) without touching the network. */
  function applyLocalMaintLock() {
    const lock = readMaintLock();
    if (!lock || lock.enabled !== true) return false;
    state.maintenanceActive = true;
    const gate = $('maintenanceGate');
    const msg = $('maintenanceGateText');
    const link = $('maintenanceGateLink');
    const label = $('maintenanceGateLinkLabel');
    if (msg) msg.textContent = lock.message || 'الخدمات متوقفة مؤقتًا لأعمال الصيانة.';
    if (link && label) {
      if (lock.link && /^https:\/\//i.test(lock.link)) {
        link.href = lock.link;
        label.textContent = lock.linkLabel || 'حالة الخدمة';
        link.hidden = false;
      } else {
        link.hidden = true;
      }
    }
    if (gate) gate.hidden = false;
    document.body.classList.add('maintenance-on');
    return true;
  }

  /* ------------------------------------------------------------------ player id
   * The player id is created by the system on the first registration: seven
   * to twelve digits, unique for every player. The reservation is a
   * Firestore transaction on `playerIds/{id}`, so two players can never get
   * the same id. It is stored next to (never instead of) the Firebase UID and
   * it is never shown in the interface. */
  function randomPlayerId() {
    const first = 1 + Math.floor(Math.random() * 9);
    let rest = '';
    for (let i = 0; i < 6; i += 1) rest += Math.floor(Math.random() * 10);
    return String(first) + rest;
  }
  function isValidPlayerId(value) {
    return typeof value === 'string' && /^[0-9]{7,12}$/.test(value);
  }
  function localPlayerId() {
    const raw = read(PLAYER_ID_KEY, '');
    return isValidPlayerId(raw) ? raw : '';
  }
  async function reservePlayerId(candidate) {
    const ref = db.doc('playerIds/' + candidate);
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists) return false;
      tx.set(ref, { schema: 1, uid: state.user.uid, createdAt: serverTimestamp() });
      return true;
    });
  }
  /** Creates the player id once and keeps it for every later start. */
  function ensurePlayerId() {
    if (!state.user || !db) return Promise.resolve('');
    const existing = localPlayerId();
    if (existing) { state.playerId = existing; return Promise.resolve(existing); }
    /* A single in-flight reservation: the friends screen and the auth
     * callback can ask at the same time, and two runs must never reserve
     * two different ids. */
    if (playerIdInFlight) return playerIdInFlight;
    playerIdInFlight = (async () => {
      for (let attempt = 0; attempt < 8; attempt += 1) {
        const candidate = randomPlayerId();
        try {
          const reserved = await reservePlayerId(candidate);
          if (reserved) {
            write(PLAYER_ID_KEY, candidate);
            state.playerId = candidate;
            return candidate;
          }
        } catch (error) {
          log('player id', error);
        }
      }
      return '';
    })().finally(() => { playerIdInFlight = null; });
    return playerIdInFlight;
  }

  /* ------------------------------------------------------------------ ban gate
   * A banned account cannot play at all. The screen is a hard lock: the only
   * available action is leaving the app, and it cannot be dismissed with the
   * back button or by opening another screen. */
  function readBanLock() {
    const raw = read(BAN_LOCK_KEY, null);
    return raw && typeof raw === 'object' ? raw : null;
  }
  function writeBanLock(reason, expiresAt) {
    write(BAN_LOCK_KEY, { active: true, reason: text(reason, 200), expiresAt: expiresAt || 0, lockedAt: Date.now() });
  }
  function clearBanLock() { write(BAN_LOCK_KEY, null); }
  function showBanGate(reason, expiresAt) {
    state.banned = true;
    state.banReason = text(reason, 200);
    state.banExpiresAt = expiresAt || 0;
    writeBanLock(state.banReason, state.banExpiresAt);
    const gate = $('banGate');
    const why = $('banGateReason');
    const until = $('banGateUntil');
    if (why) why.textContent = state.banReason || 'تم تقييد هذا الحساب من قبل الإدارة.';
    if (until) {
      until.hidden = !state.banExpiresAt;
      until.textContent = state.banExpiresAt
        ? ('ينتهي الحظر في ' + new Date(state.banExpiresAt).toLocaleString('ar'))
        : '';
    }
    if (gate) gate.hidden = false;
    document.body.classList.add('banned-on');
  }
  function hideBanGate() {
    state.banned = false;
    state.banReason = '';
    state.banExpiresAt = 0;
    state.banKnown = true;
    clearBanLock();
    const gate = $('banGate');
    if (gate) gate.hidden = true;
    document.body.classList.remove('banned-on');
  }
  /** Applies the stored ban without touching the network. */
  function applyLocalBanLock() {
    const lock = readBanLock();
    if (!lock || lock.active !== true) return false;
    showBanGate(lock.reason, lock.expiresAt);
    return true;
  }

  /* ------------------------------------------------------------------ section control
   * The admin can freeze one part of the game while the rest keeps working.
   * The last confirmed state is kept locally, and a dropped connection can
   * never re-enable a section that was stopped. */
  function defaultSections() {
    const map = {};
    SECTION_IDS.forEach((id) => { map[id] = 'active'; });
    return map;
  }
  function localSections() {
    const map = defaultSections();
    const raw = read(SECTIONS_KEY, null);
    if (raw && typeof raw === 'object') {
      SECTION_IDS.forEach((id) => {
        const v = raw[id];
        if (v === 'frozen' || v === 'paused' || v === 'active') map[id] = v;
      });
    }
    return map;
  }
  function applySections(map) {
    state.sections = map;
    SECTION_IDS.forEach((id) => {
      const blocked = map[id] !== 'active';
      const nodes = document.querySelectorAll('[data-section="' + id + '"]');
      for (let i = 0; i < nodes.length; i += 1) {
        nodes[i].classList.toggle('section-frozen', blocked);
        if (blocked) nodes[i].setAttribute('aria-disabled', 'true');
        else nodes[i].removeAttribute('aria-disabled');
      }
    });
  }
  function isSectionBlocked(id) {
    const v = state.sections[id];
    return !!v && v !== 'active';
  }
  async function refreshSections() {
    if (!db) return;
    try {
      const snap = await db.doc(COL.sections || 'config/sections').get({ source: 'server' });
      state.sectionsFetched = true;
      if (!snap.exists) { applySections(defaultSections()); return; }
      const data = snap.data() || {};
      const map = defaultSections();
      const sections = data.sections && typeof data.sections === 'object' ? data.sections : {};
      SECTION_IDS.forEach((id) => {
        const v = sections[id];
        if (v === 'frozen' || v === 'paused' || v === 'active') map[id] = v;
      });
      applySections(map);
      write(SECTIONS_KEY, map);
    } catch (error) {
      /* Keep the last confirmed state: a dropped connection must never
       * re-enable a section that the admin stopped. */
      log('sections', error);
      applySections(localSections());
    }
  }

  /* ------------------------------------------------------------------ startup
   * The game must not open before the maintenance state is known. The check
   * is a single read of the policy documents with a bounded timeout, so the
   * player is never stuck on an endless spinner. */
  const STARTUP_TIMEOUT_MS = 6000;
  const STARTUP_RETRY_MS = 4000;
  let startupResolve = null;
  let startupTimer = null;
  let startupRetry = null;
  let startupDone = false;

  function setBootStatus(text) {
    const el = $('bootStatus');
    if (el && text) el.textContent = text;
  }
  function showBoot() {
    const el = $('bootScreen');
    if (el) el.hidden = false;
  }
  function hideBoot() {
    /* app.js keeps the loader visible for a real 5-second startup while it
     * connects to the server and loads the resources. */
    if (window.__mlBootHold) return;
    const el = $('bootScreen');
    if (el) el.hidden = true;
  }
  function withTimeout(promise, ms) {
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => { if (!settled) { settled = true; resolve({ timedOut: true }); } }, ms);
      promise.then((value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ timedOut: false, value });
      }).catch((error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({ timedOut: false, error });
      });
    });
  }
  /* Resolves as soon as the policy state is known:
   *   'open'        -> no maintenance, the game may open
   *   'maintenance' -> maintenance is ON, the game stays locked
   *   'offline'     -> cannot be verified right now; the game stays locked
   *                    (a stale local "off" record must never unlock it). */
  /** The definite state of the startup check: maintenance, ban, open or pending. */
  function startupStatus() {
    if (state.maintenanceActive) return 'maintenance';
    if (state.banned) return 'banned';
    return startupDone ? 'open' : 'pending';
  }
  async function verifyStartup() {
    if (startupDone) return startupStatus();
    showBoot();
    /* First launch, cleared app data and every new local day (from 00:00)
     * require an online verification. On all other launches the game opens
     * offline immediately — the sticky maintenance/ban locks still apply. */
    if (!dailyCheckDue()) {
      if (state.maintenanceActive || applyLocalMaintLock()) {
        startupDone = true;
        setBootStatus('الخدمة في وضع الصيانة');
        hideBoot();
        return 'maintenance';
      }
      if (state.banned || applyLocalBanLock()) {
        startupDone = true;
        setBootStatus('الحساب مقيّد');
        hideBoot();
        return 'banned';
      }
      startupDone = true;
      setBootStatus('تم التحقق');
      hideBoot();
      return 'open';
    }
    const result = await withTimeout(refreshPublicConfig(), STARTUP_TIMEOUT_MS);
    if (result.timedOut) {
      log('startup', 'policy check timed out');
    } else if (result.error) {
      log('startup', result.error);
    }
    /* The sticky local lock is authoritative until Firebase says otherwise. */
    if (state.maintenanceActive || applyLocalMaintLock()) {
      startupDone = true;
      setBootStatus('الخدمة في وضع الصيانة');
      hideBoot();
      return 'maintenance';
    }
    /* The ban must be known before the game opens. The account check is
     * bounded so a slow network can never turn into an endless wait. */
    if (!state.banned) {
      if (authReady) await withTimeout(authReady, 3000);
      if (state.user && db) await withTimeout(checkBan(), 4000);
    }
    if (state.banned || applyLocalBanLock()) {
      startupDone = true;
      setBootStatus('الحساب مقيّد');
      hideBoot();
      return 'banned';
    }
    if (!state.online) {
      /* The daily verification cannot be skipped while offline: keep the game
       * closed instead of trusting a stale local "off" record. */
      setBootStatus('يلزم الاتصال بالإنترنت للتحقق اليومي. يتم المحاولة…');
      scheduleStartupRetry();
      return 'offline';
    }
    startupDone = true;
    /* Record the day only after a real server read, so a temporary Firebase
     * failure is retried on the next launch instead of skipping the check. */
    if (state.maintenanceFetched || state.updateFetched) markDailyCheckDone();
    setBootStatus('تم التحقق');
    hideBoot();
    return 'open';
  }
  function scheduleStartupRetry() {
    if (startupRetry) return;
    startupRetry = setTimeout(() => {
      startupRetry = null;
      if (!startupDone) verifyStartup().then((status) => {
        if (status === 'open' && typeof startupResolve === 'function') {
          const r = startupResolve;
          startupResolve = null;
          r('open');
        }
      });
    }, STARTUP_RETRY_MS);
  }
  /** Public entry point used by app.js before the game opens. */
  function waitForStartup() {
    if (startupDone) return Promise.resolve(startupStatus());
    return new Promise((resolve) => {
      startupResolve = resolve;
      verifyStartup().then((status) => {
        if (status === 'open' && typeof startupResolve === 'function') {
          const r = startupResolve;
          startupResolve = null;
          r('open');
        } else if (status === 'maintenance' && typeof startupResolve === 'function') {
          const r = startupResolve;
          startupResolve = null;
          r('maintenance');
        }
      });
    });
  }

  /* ------------------------------------------------------------------ auth/lifecycle */
  function friendlyAuthError(error) {
    const code = String((error && (error.code || error.message)) || 'unknown');
    if (code === 'auth/operation-not-allowed') return 'anonymous-disabled';
    if (code === 'auth/network-request-failed' || /offline|network/i.test(code)) return 'offline';
    return code;
  }
  function rememberGift(id, gift) {
    const idText = text(id, 120);
    if (!idText) return;
    const list = read(GIFTS_KEY, []);
    const rows = Array.isArray(list) ? list : [];
    if (rows.some((g) => g && g.id === idText)) return;
    rows.unshift({
      id: idText,
      title: text(gift.title, 60),
      message: text(gift.message || 'لديك هدية جديدة من الإدارة.', 200),
      at: toMillis(gift.createdAt) || Date.now()
    });
    write(GIFTS_KEY, rows.slice(0, 50));
  }
  function updateAccountStatus() {
    const el = $('cloudAccountStatus');
    let msg = '';
    if (!state.online) {
      msg = 'أنت غير متصل. اللعب المحلي متاح، وستتم مزامنة النتائج عند عودة الشبكة.';
    } else if (state.authError === 'anonymous-disabled') {
      msg = 'الدخول المجهول غير مفعّل في Firebase. اللعب المحلي متاح.';
    } else if (state.banned) {
      msg = 'هذا الحساب مقيّد من قبل الإدارة. لا يمكن تشغيل اللعبة.';
    } else if (state.maintenanceActive) {
      msg = 'المزامنة عبر الإنترنت متوقفة مؤقتًا للصيانة. النتائج محفوظة محليًا.';
    } else if (!state.user) {
      msg = state.available ? 'جارٍ الاتصال بالخدمة…' : 'المزامنة السحابية غير متاحة حاليًا. اللعب المحلي متاح.';
    } else {
      msg = 'المزامنة السحابية متصلة بحساب مجهول.';
    }
    if (el) el.textContent = msg;
  }
  function onAuth(user) {
    if (!user) {
      state.user = null;
      updateAccountStatus();
      if (state.online && auth) {
        auth.signInAnonymously().catch((error) => {
          state.authError = friendlyAuthError(error);
          log('anonymous auth', error);
          updateAccountStatus();
        });
      }
      return;
    }
    state.user = { uid: user.uid, anonymous: user.isAnonymous !== false };
    /* The startup check waits for a real account, not for the first (empty)
     * callback of the auth listener. It is resolved only after the state is
     * set, so the check can rely on it. */
    if (authResolve) {
      const resolve = authResolve;
      authResolve = null;
      resolve(state.user);
    }
    state.authError = '';
    updateAccountStatus();
    /* The account exists: give it its permanent player id. */
    ensurePlayerId().catch(() => '');
    syncAll();
  }
  async function start() {
    if (started || starting) return;
    if (!window.firebase || typeof window.firebase.initializeApp !== 'function') {
      state.available = false;
      state.ready = true;
      log('init', 'Firebase SDK is not loaded');
      updateAccountStatus();
      return;
    }
    starting = true;
    try {
      app = window.firebase.apps && window.firebase.apps.length ? window.firebase.app() : window.firebase.initializeApp(FB_CFG);
      auth = window.firebase.auth();
      db = window.firebase.firestore();
      try { db.settings({ ignoreUndefinedProperties: true }); } catch (_) { /* already set */ }
      try { await db.enablePersistence({ synchronizeTabs: false }); } catch (_) { /* cache is optional */ }
      try { await auth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL); } catch (_) { /* use default */ }
      state.available = true;
      started = true;
      // Public policy is readable even before anonymous auth succeeds.
      refreshPublicConfig();
      if (!authReady) {
        authReady = new Promise((resolve) => { authResolve = resolve; });
      }
      auth.onAuthStateChanged(onAuth);
      startPolling();
    } catch (error) {
      state.available = false;
      state.ready = true;
      state.lastError = error && (error.code || error.message) || 'init-failed';
      log('init', error);
    } finally {
      starting = false;
      updateAccountStatus();
    }
  }
  function startPolling() {
    if (pollTimer) return;
    const ms = Math.max(60000, Number(CFG.pollMs) || 300000);
    pollTimer = setInterval(() => {
      if (!state.online || !state.user || document.hidden) return;
      syncAll();
    }, ms);
  }
  function bindNetwork() {
    window.addEventListener('online', () => {
      state.online = true;
      updateAccountStatus();
      if (!started) start();
      else if (!state.user && auth) {
        auth.signInAnonymously().catch((error) => {
          state.authError = friendlyAuthError(error);
          updateAccountStatus();
        });
      } else {
        syncAll();
      }
    });
    window.addEventListener('offline', () => {
      state.online = false;
      updateAccountStatus();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      state.online = online();
      updateAccountStatus();
      if (state.online && state.user) syncAll();
    });
    // Native onResume does not fire visibilitychange on every WebView. Wrap
    // the existing hook without replacing the game's own resume logic.
    const previousResume = window.__onResume;
    window.__onResume = function () {
      if (typeof previousResume === 'function') {
        try { previousResume(); } catch (_) { /* ignore */ }
      }
      if (state.online && state.user) syncAll();
    };
  }

  /* ------------------------------------------------------------------ data sync */
  /* Reads only the two small policy documents. Everything else (profile,
   * results, notifications, gifts) waits until the game is unlocked, so the
   * startup check stays fast. */
  let refreshSeq = 0;
  let refreshTail = Promise.resolve();
  async function refreshPublicConfig() {
    if (!db) return;
    state.online = online();
    if (!state.online) return;
    /* Only the NEWEST refresh may write the shared state. Two refreshes can
     * overlap (the boot check and the poll), and a slow read that started
     * earlier must never overwrite a newer one: that could unlock the game
     * right after maintenance was enabled. */
    const seq = ++refreshSeq;
    const run = (async () => {
      let fetchedUpdate = false;
      let fetchedMaintenance = false;
      let updateData = null;
      let updateExists = false;
      let maintenanceData = null;
      let maintenanceExists = false;
      try {
        /* The policy is read straight from the server: a cached document
         * must never decide whether the game may open. */
        const snap = await db.doc(COL.update || 'config/update').get({ source: 'server' });
        updateExists = snap.exists;
        updateData = snap.exists ? snap.data() : null;
        fetchedUpdate = true;
      } catch (error) {
        log('update policy', error);
      }
      try {
        const snap = await db.doc(COL.maintenance || 'config/maintenance').get({ source: 'server' });
        maintenanceExists = snap.exists;
        maintenanceData = snap.exists ? snap.data() : null;
        fetchedMaintenance = true;
      } catch (error) {
        /* A failed read must NOT unlock the game: the sticky lock stays. */
        log('maintenance policy', error);
      }
      /* Superseded by a newer refresh: it owns the state now. */
      if (seq !== refreshSeq) return;
      if (fetchedUpdate) {
        state.update = updateExists ? sanitizeUpdate(updateData) : null;
        state.updateFetched = true;
      } else if (state.update) {
        state.updateFetched = false;
      }
      if (fetchedMaintenance) {
        state.maintenance = maintenanceExists ? sanitizeMaintenance(maintenanceData) : null;
        state.maintenanceFetched = true;
      }
      if (fetchedUpdate || fetchedMaintenance) saveCache();
      if (fetchedMaintenance) {
        if (state.maintenance && state.maintenance.enabled) {
          showMaintenance(state.maintenance);
        } else if (state.maintenanceActive) {
          /* Fresh confirmation from Firebase that maintenance is over. */
          hideMaintenance();
        }
      }
      if (fetchedUpdate) {
        const decision = decideUpdate(versionInfo(), state.update);
        if (decision === 'mandatory') {
          showUpdateGate(state.update, versionInfo());
        } else if (decision === 'optional') {
          hideUpdateGateIfPresent();
          showOptionalUpdate(state.update);
        } else {
          hideUpdateGateIfPresent();
        }
      }
      updateAccountStatus();
    })();
    refreshTail = run;
    await run;
    if (seq !== refreshSeq) {
      /* A newer refresh took over. Wait for it, so the caller (the startup
       * check) never decides on an empty or stale policy. */
      try { await refreshTail; } catch (_) { /* ignore */ }
    }
  }
  function hideUpdateGateIfPresent() {
    const gate = $('updateGate');
    if (gate && !gate.hidden) hideUpdateGate();
  }

  async function checkBan() {
    if (!state.user || !db) return;
    try {
      /* Read straight from the server: a cached ban state must never decide
       * whether the player may play. */
      const banPath = (COL.bans || 'bans') + '/' + state.user.uid;
      const snap = await db.doc(banPath).get({ source: 'server' });
      state.banKnown = true;
      if (!snap.exists) {
        hideBanGate();
        updateAccountStatus();
        return;
      }
      const ban = snap.data() || {};
      const expires = toMillis(ban.expiresAt);
      const active = ban.active === true && (!expires || expires > Date.now());
      const was = state.banned;
      if (active) showBanGate(ban.reason, expires);
      else hideBanGate();
      if (active && !was && ML.notifications && typeof ML.notifications.push === 'function') {
        ML.notifications.push('alert', 'تم تقييد الحساب', 'هذا الحساب مقيّد من قبل الإدارة. لا يمكن تشغيل اللعبة.');
      }
      updateAccountStatus();
    } catch (error) {
      /* The ban status could not be confirmed: the stored lock stays. */
      log('ban check', error);
      applyLocalBanLock();
      updateAccountStatus();
    }
  }

  async function queryNotificationSet(base, filters) {
    const run = async (ordered) => {
      let q = base;
      filters.forEach((f) => { q = q.where(f[0], '==', f[1]); });
      if (ordered) q = q.orderBy('publishedAt', 'desc');
      q = q.limit(20);
      return (await q.get()).docs || [];
    };
    try {
      return await run(true);
    } catch (error) {
      // Deploy the composite indexes, or fall back to an unordered query. The
      // rules still constrain audience/target, so this is never a data leak.
      log('notifications ordered query', error);
      try { return await run(false); } catch (error2) {
        log('notifications query', error2);
        return [];
      }
    }
  }
  /** The interface language decides which text of a message is shown. */
  function interfaceLang() {
    try {
      const raw = read('ml_lang', '');
      return raw === 'en' ? 'en' : 'ar';
    } catch (_) { return 'ar'; }
  }
  function pickLang(arabic, english) {
    if (interfaceLang() === 'en' && text(english, 220)) return text(english, 220);
    return text(arabic, 220);
  }
  /** Shows the new admin messages one after another in a centered window. */
  function showAdminMessages(fresh) {
    if (!fresh || !fresh.length) return;
    if (!ML.nav || typeof ML.nav.modal !== 'function') return;
    const queue = fresh.slice();
    const showNext = () => {
      const item = queue.shift();
      if (!item) return;
      const when = item.at ? new Date(item.at).toLocaleString('ar') : '';
      const html = '<div class="admin-msg">' +
        (when ? '<div class="admin-msg-when">' + escapeHtml(when) + '</div>' : '') +
        '<div class="admin-msg-body" dir="auto">' + escapeHtml(item.body || '') + '</div>' +
        '</div>';
      ML.nav.modal(item.title || 'رسالة من الإدارة', { html }, [{
        label: 'حسنًا',
        primary: true,
        run: () => {
          if (item.entry && ML.notifications && typeof ML.notifications.markRead === 'function') {
            ML.notifications.markRead(item.entry.id);
          }
          showNext();
        }
      }]);
    };
    showNext();
  }
  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  async function fetchNotifications() {
    if (!state.user || !db) return;
    const seenRaw = read(NOTIF_SEEN_KEY, []);
    const seen = new Set(Array.isArray(seenRaw) ? seenRaw.map(String) : []);
    const base = db.collection(COL.notifications || 'notifications');
    const [publicDocs, ownDocs] = await Promise.all([
      queryNotificationSet(base, [['audience', 'all'], ['active', true]]),
      queryNotificationSet(base, [['audience', 'uid'], ['targetUid', state.user.uid], ['active', true]])
    ]);
    const byId = new Map();
    publicDocs.concat(ownDocs).forEach((doc) => { if (doc && doc.id) byId.set(doc.id, doc); });
    const docs = Array.from(byId.values()).sort((a, b) => {
      const ta = toMillis((a.data() || {}).publishedAt);
      const tb = toMillis((b.data() || {}).publishedAt);
      return tb - ta;
    }).slice(0, 20);
    const now = Date.now();
    let added = 0;
    const fresh = [];
    docs.forEach((doc) => {
      const n = doc.data() || {};
      const expires = toMillis(n.expiresAt);
      if (expires && expires <= now) return;
      if (seen.has(doc.id)) return;
      /* Defense in depth: never trust an unfiltered response for targeting. */
      if (n.audience === 'uid' && n.targetUid !== state.user.uid) return;
      if (n.audience !== 'all' && n.audience !== 'uid') return;
      const kind = ['info', 'win', 'game', 'milestone', 'record', 'lan', 'alert', 'update'].indexOf(n.kind) >= 0 ? n.kind : 'info';
      if (ML.notifications && typeof ML.notifications.push === 'function') {
        const entry = ML.notifications.push(kind, text(pickLang(n.title, n.titleEn) || '', 90), text(pickLang(n.body, n.bodyEn) || '', 220));
        fresh.push({ id: doc.id, entry: entry || null, title: text(pickLang(n.title, n.titleEn) || '', 90), body: text(pickLang(n.body, n.bodyEn) || '', 220), at: toMillis(n.publishedAt) });
        added += 1;
      }
      seen.add(doc.id);
    });
    if (added) {
      write(NOTIF_SEEN_KEY, Array.from(seen).slice(-MAX_SEEN));
      state.remoteNotifications += added;
    }
    /* The window is an addition, not a replacement: the message is already
     * saved in the inbox above. */
    showAdminMessages(fresh);
  }

  async function fetchGifts() {
    if (!state.user || !db || state.banned || state.maintenanceActive) return;
    const seenRaw = read(GIFT_SEEN_KEY, []);
    const seen = new Set(Array.isArray(seenRaw) ? seenRaw.map(String) : []);
    let docs = [];
    try {
      const snap = await db.collection(COL.gifts || 'gifts')
        .where('uid', '==', state.user.uid)
        .orderBy('createdAt', 'desc')
        .limit(20)
        .get();
      docs = snap.docs || [];
    } catch (error) {
      log('gifts ordered query', error);
      try {
        const snap = await db.collection(COL.gifts || 'gifts')
          .where('uid', '==', state.user.uid)
          .limit(20)
          .get();
        docs = snap.docs || [];
      } catch (error2) {
        log('gifts query', error2);
        return;
      }
    }
    const now = Date.now();
    let added = 0;
    let touched = false;
    docs.forEach((doc) => {
      const g = doc.data() || {};
      if (g.active !== true) return;
      const expires = toMillis(g.expiresAt);
      if (expires && expires <= now) return;
      if (seen.has(doc.id)) return;
      rememberGift(doc.id, g);
      touched = true;
      if (added < 5 && ML.notifications && typeof ML.notifications.push === 'function') {
        ML.notifications.push('gift', 'هدية: ' + text(g.title || '', 60), text(g.message || 'لديك هدية جديدة من إدارة اللعبة.', 200));
        added += 1;
        state.gifts += 1;
      }
      seen.add(doc.id);
    });
    if (touched) write(GIFT_SEEN_KEY, Array.from(seen).slice(-MAX_SEEN));
  }

  function computeStats() {
    return ML.storage.results.list(1000).then((list) => {
      const stats = { games: 0, wins: 0, correct: 0, total: 0, bestScore: 0 };
      (list || []).forEach((r) => {
        stats.games += 1;
        if (r && r.won) stats.wins += 1;
        const total = int(r && r.total, 0, 10000);
        const correct = int(r && r.correct != null ? r.correct : (r && r.won ? total : 0), 0, total);
        stats.total = Math.min(100000000, stats.total + total);
        stats.correct = Math.min(100000000, stats.correct + correct);
        const score = int(Math.max(Number(r && r.prize) || 0, Number(r && r.score) || 0), 0, 100000000);
        if (score > stats.bestScore) stats.bestScore = score;
      });
      stats.games = int(stats.games, 0, 100000000);
      stats.wins = int(stats.wins, 0, 100000000);
      return stats;
    }).catch(() => ({ games: 0, wins: 0, correct: 0, total: 0, bestScore: 0 }));
  }

  async function syncProfile() {
    if (!state.user || !db || state.banned || state.maintenanceActive) return null;
    const profile = ML.storage.profile;
    if (!profile || typeof profile.isComplete !== 'function' || !profile.isComplete()) return null;
    const ref = db.doc((COL.users || 'users') + '/' + state.user.uid);
    const snap = await ref.get({ source: 'server' });
    const prev = snap.exists ? snap.data() || {} : null;
    /* The account already exists in the cloud: restore the player data
     * instead of asking for the registration again. */
    if (prev && prev.displayName && (!profile.isComplete() || !profile.name)) {
      try {
        profile.set({ name: text(prev.displayName, 24), age: int(prev.age, 4, 120) });
      } catch (_) { /* ignore */ }
    }
    if (!profile.isComplete()) return null;
    const local = await computeStats();
    const remote = prev && prev.stats ? prev.stats : {};
    const stats = {
      games: Math.max(local.games, int(remote.games, 0, 100000000)),
      wins: Math.max(local.wins, int(remote.wins, 0, 100000000)),
      correct: Math.max(local.correct, int(remote.correct, 0, 100000000)),
      total: Math.max(local.total, int(remote.total, 0, 100000000)),
      bestScore: Math.max(local.bestScore, int(remote.bestScore, 0, 100000000))
    };
    const version = versionInfo();
    const playerId = state.playerId || localPlayerId();
    const data = {
      schema: 1,
      displayName: text(profile.name || '', 40),
      age: int(profile.age, 0, 120),
      appVersion: version.name,
      platform: platform(),
      stats,
      createdAt: prev && prev.createdAt ? prev.createdAt : serverTimestamp(),
      lastSeenAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    };
    /* The player id is a second identifier next to the Firebase UID. */
    if (playerId && isValidPlayerId(playerId)) data.playerId = playerId;
    await ref.set(data);
    state.profileSyncedAt = Date.now();
    return data;
  }

  function profileChanged() {
    if (profileTimer) clearTimeout(profileTimer);
    profileTimer = setTimeout(() => {
      profileTimer = null;
      if (!state.online || !state.user || state.banned || state.maintenanceActive) return;
      syncProfile().catch((error) => log('profile sync', error));
    }, 1500);
  }

  /* ------------------------------------------------------------------ results */
  function makeClientId() {
    return 'r_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  }
  function normalizeResult(record) {
    const version = versionInfo();
    const mode = text(record && record.mode ? record.mode : 'classic', 32) || 'classic';
    const total = int(record && record.total, 0, 10000);
    const rawCorrect = record && record.correct != null ? record.correct : (record && record.won ? total : 0);
    const correct = int(rawCorrect, 0, total);
    const score = int(Math.max(Number(record && record.prize) || 0, Number(record && record.score) || 0), 0, 100000000);
    const duration = int(record && record.durationSec, 0, 86400);
    const displayName = text(ML.storage.profile && ML.storage.profile.name || '', 40);
    return {
      clientId: record && record.clientId ? String(record.clientId).slice(0, 120) : makeClientId(),
      data: {
        schema: 1,
        uid: state.user ? state.user.uid : '',
        displayName,
        mode,
        won: !!(record && record.won),
        score,
        total,
        correct,
        category: text(record && (record.category || record.mode) || mode, 60),
        durationSec: duration,
        appVersion: version.name
      }
    };
  }
  function retryable(error) {
    const code = String(error && (error.code || error.message) || '');
    return /unavailable|network|offline|deadline-exceeded|resource-exhausted|aborted/i.test(code);
  }
  function queueResult(payload) {
    const queue = read(QUEUE_KEY, []);
    const list = Array.isArray(queue) ? queue : [];
    if (list.some((item) => item && item.clientId === payload.clientId)) return;
    list.push(payload);
    while (list.length > Math.max(10, Number(CFG.maxQueue) || 100)) list.shift();
    write(QUEUE_KEY, list);
  }
  async function writeResult(payload) {
    if (!state.user || !db) throw Object.assign(new Error('not-ready'), { code: 'unavailable' });
    const ref = db.collection(COL.results || 'results').doc(payload.clientId);
    const existing = await ref.get();
    if (existing.exists) return false;
    const data = Object.assign({}, payload.data, {
      uid: state.user.uid,
      createdAt: serverTimestamp()
    });
    delete data.clientId;
    await ref.set(data);
    return true;
  }
  async function syncResult(record) {
    if (!state.user || !state.online || state.banned || state.maintenanceActive) {
      if (record) queueResult(normalizeResult(record));
      return;
    }
    const payload = normalizeResult(record);
    try {
      const written = await writeResult(payload);
      if (written) {
        state.dashDirty = true;
        await syncProfile();
      }
    } catch (error) {
      if (retryable(error)) queueResult(payload);
      else log('result sync', error);
    }
  }
  async function flushResults() {
    if (!state.user || !state.online || state.banned || state.maintenanceActive) return;
    const queue = read(QUEUE_KEY, []);
    if (!Array.isArray(queue) || !queue.length) return;
    const remaining = [];
    let wrote = false;
    for (let i = 0; i < queue.length; i += 1) {
      const item = queue[i];
      if (!item || !item.clientId) continue;
      try {
        const result = await writeResult(item);
        if (result) wrote = true;
      } catch (error) {
        if (retryable(error)) {
          remaining.push(item);
        } else {
          log('queued result drop', error);
        }
      }
    }
    write(QUEUE_KEY, remaining);
    if (wrote) {
      state.dashDirty = true;
      await syncProfile();
    }
  }

  /* ------------------------------------------------------------------ sync all */
  /* ------------------------------------------------------------------ question bank
   * Firestore is the source of truth for the admin's edits. The bundled .qs
   * files stay the offline fallback, and the last downloaded bank is cached
   * locally so the game keeps working without a connection. */
  const BANK_REMOTE_CACHE_KEY = 'questionBankRemote';
  const BANK_REMOTE_CACHE_VERSION = 1;
  function toRawQuestion(q) {
    if (!q || typeof q !== 'object') return null;
    const options = Array.isArray(q.options)
      ? q.options.map((o) => ({ id: text(o && o.id, 20), text: text(o && o.text, 200) }))
      : [];
    if (options.length !== 4) return null;
    const answer = text(q.answer || q.correctId, 20);
    if (!answer || !options.some((o) => o.id === answer)) return null;
    const cat = text(q.category || q.cat, 80);
    const level = text(q.difficulty || q.level, 20);
    if (!cat || !level) return null;
    return {
      id: text(q.id, 80),
      type: 'mcq',
      cat,
      level,
      q: text(q.text || q.q, 2000),
      options,
      correctId: answer,
      explanation: text(q.explanation, 1200)
    };
  }
  async function cacheRemoteBank(raw, version) {
    try {
      if (ML.storage && ML.storage.cache && typeof ML.storage.cache.set === 'function') {
        await ML.storage.cache.set(BANK_REMOTE_CACHE_KEY, JSON.stringify({
          v: BANK_REMOTE_CACHE_VERSION, version, questions: raw
        }));
      }
    } catch (error) {
      log('bank cache', error);
    }
  }
  async function refreshBank() {
    if (!db || !ML.bank || typeof ML.bank.setBuiltin !== 'function') return;
    try {
      const metaSnap = await db.doc(COL.bankMeta || 'bankMeta/current').get({ source: 'server' });
      if (!metaSnap.exists) return;
      const meta = metaSnap.data() || {};
      if (meta.source !== 'firestore') return;
      const version = text(meta.bankVersion, 40);
      const chunks = Array.isArray(meta.chunks) ? meta.chunks : [];
      if (!chunks.length) return;
      if (version && state.bankVersion === version) return;
      const questions = [];
      for (let i = 0; i < chunks.length; i += 1) {
        const chunk = chunks[i] || {};
        const id = text(chunk.id, 120);
        if (!id) continue;
        const snap = await db.doc((COL.bankChunks || 'bankQuestions') + '/' + id).get({ source: 'server' });
        if (!snap.exists) continue;
        const list = (snap.data() || {}).questions;
        if (Array.isArray(list)) questions.push(...list);
      }
      const raw = questions.map(toRawQuestion).filter(Boolean);
      if (!raw.length) return;
      ML.bank.setBuiltin(raw, {
        name: 'بنك أسطورة المليون',
        version: version || '1',
        language: 'ar',
        updated: new Date().toISOString()
      });
      state.bankVersion = version;
      await cacheRemoteBank(raw, version);
      log('bank', 'loaded ' + raw.length + ' questions from the server');
    } catch (error) {
      log('bank', error);
    }
  }

  async function syncAll() {
    if (!state.online || state.syncing) return;
    if (!db) {
      start();
      return;
    }
    state.syncing = true;
    try {
      await refreshPublicConfig();
      await refreshSections();
      if (!state.user) return;
      await checkBan();
      if (!state.maintenanceActive) {
        await fetchNotifications();
        if (!state.banned) {
          await syncProfile();
          await flushResults();
          await fetchGifts();
          await refreshBank();
        }
      }
      state.lastSync = Date.now();
    } catch (error) {
      state.lastError = String(error && (error.code || error.message) || error);
      log('sync', error);
    } finally {
      state.syncing = false;
      updateAccountStatus();
    }
  }

  /* ------------------------------------------------------------------ code redemption */
  /* Codes are written by hand by the admin: exactly 6 characters, A-Z0-9.
   * Each code carries its own maximum number of uses. Redemption is atomic:
   * the counter goes up by exactly one and the same account can never
   * redeem the same code twice (both enforced by Firestore Rules). */
  const CODE_INPUT_RE = /^[A-Z0-9]{6}$/;
  function normalizeInputCode(value) {
    return String(value == null ? '' : value).trim().toUpperCase();
  }
  function codeMaxUses(doc) {
    const n = Number(doc && doc.maxUses);
    return Number.isInteger(n) && n > 0 ? n : 1;
  }
  function codeUses(doc) {
    const n = Number(doc && doc.uses);
    return Number.isInteger(n) && n > 0 ? n : 0;
  }
  function bindUpdateUi() {
    const exit = $('updateExitBtn');
    if (exit && exit.dataset.cloudBound !== '1') {
      exit.dataset.cloudBound = '1';
      exit.addEventListener('click', () => {
        if (ML.nav && typeof ML.nav.exitApp === 'function') ML.nav.exitApp();
      });
    }
  }

  /* The ban screen is a hard lock: the only button leaves the app. */
  function bindBanUi() {
    const exit = $('banGateExit');
    if (exit && exit.dataset.cloudBound !== '1') {
      exit.dataset.cloudBound = '1';
      exit.addEventListener('click', (event) => {
        event.preventDefault();
        if (ML.nav && typeof ML.nav.exitApp === 'function') ML.nav.exitApp();
      });
    }
  }

  /* The maintenance screen is a hard lock: it has no "continue offline"
   * button and it cannot be dismissed. */
  function bindMaintenanceUi() {
    const link = $('maintenanceGateLink');
    if (link && link.dataset.cloudBound !== '1') {
      link.dataset.cloudBound = '1';
      link.addEventListener('click', (event) => {
        event.preventDefault();
        openExternal(link.getAttribute('href') || '');
      });
    }
  }

  function patchLocalHooks() {
    if (!ML.storage) return;
    const results = ML.storage.results;
    if (results && typeof results.add === 'function' && results.add.__cloudPatched !== true) {
      const originalAdd = results.add;
      const wrappedAdd = async function (record) {
        const entry = await originalAdd.call(results, record);
        try {
          const enriched = Object.assign({}, entry, {
            correct: record && record.correct,
            category: record && record.category,
            durationSec: record && record.durationSec
          });
          syncResult(enriched);
        } catch (error) {
          log('result hook', error);
        }
        return entry;
      };
      wrappedAdd.__cloudPatched = true;
      results.add = wrappedAdd;
    }
    const profile = ML.storage.profile;
    if (profile && typeof profile.set === 'function' && profile.set.__cloudPatched !== true) {
      const originalSet = profile.set;
      const wrappedSet = function (data) {
        const ret = originalSet.call(profile, data);
        try { profileChanged(); } catch (_) { /* ignore */ }
        return ret;
      };
      wrappedSet.__cloudPatched = true;
      profile.set = wrappedSet;
    }
  }

  function init() {
    if (state.ready) return;
    /* The promise is created up front: the startup check must be able to wait
     * for the anonymous account even before the SDK finished initialising. */
    if (!authReady) authReady = new Promise((resolve) => { authResolve = resolve; });
    loadCache();
    /* Apply any sticky maintenance lock immediately, before the network
     * check, so the game can never open on stale local data. */
    applyLocalMaintLock();
    applyLocalBanLock();
    applySections(localSections());
    bindNetwork();
    bindUpdateUi();
    bindMaintenanceUi();
    bindBanUi();
    patchLocalHooks();
    updateAccountStatus();
    if (!state.online) {
      state.ready = true;
      if (state.maintenance) state.maintenanceActive = state.maintenance.enabled === true;
      updateAccountStatus();
      return;
    }
    state.ready = true;
    start();
  }

  ML.cloud = {
    init,
    sync: syncAll,
    resume: () => {
      if (state.online && state.user) syncAll();
    },
    openExternal,
    versionInfo,
    decideUpdate,
    waitForStartup,
    verifyStartup,
    state: () => Object.assign({}, state),
    isBanned: () => state.banned,
    isMaintenance: () => state.maintenanceActive,
    isSectionBlocked: (id) => isSectionBlocked(id),
    sectionState: (id) => state.sections[id] || 'active',
    sections: () => Object.assign({}, state.sections),
    playerId: () => state.playerId || localPlayerId(),
    ensurePlayerId,
    isUpdateRequired: () => state.updateRequired,
    isReady: () => state.ready,
    startupStatus,
  };
})();
