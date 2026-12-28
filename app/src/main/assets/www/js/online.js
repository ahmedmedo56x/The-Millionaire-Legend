/* ==========================================================================
   أسطورة المليون — online.js
   Online tournament transport backed by a Cloudflare Worker + Durable Objects.

   It implements exactly the same public surface as the LAN facade in lan.js
   (startHost / stopHost / join / leave / send / getState / reason) so the
   host-authoritative match engine in lan-match.js works unchanged. Events are
   reported through window.__mlLanEvent with the same names and payload shapes
   as the native Android bridge.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});

  const DEFAULT_BASE = 'https://millionaire-online.dardasha-app.workers.dev';
  const BASE = String(window.ML_ONLINE_URL || DEFAULT_BASE).replace(/\/+$/, '');
  const WS_BASE = BASE.replace(/^http/i, 'ws');

  const ID_KEY = 'ml_lan_player_id';
  const NAME_KEY = 'ml_lan_name';

  const listeners = Object.create(null);
  const state = {
    available: true,
    role: null,
    code: null,
    port: 0,
    addresses: [],
    hostAddress: '',
    connectionMode: 'online',
    players: [],
    capacity: 4,
    playerId: '',
    playerName: '',
    you: null,
    connecting: false,
    connected: false,
    lastReason: '',
  };

  let socket = null;
  let closing = false;
  let hostRetries = 0;
  let pingTimer = null;

  function parse(value) {
    if (value && typeof value === 'object') return value;
    try {
      const parsed = JSON.parse(String(value == null ? '{}' : value));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (_) {
      return {};
    }
  }

  function emit(type, payload) {
    try {
      if (typeof window.__mlLanEvent === 'function') {
        window.__mlLanEvent(type, JSON.stringify(payload || {}));
      }
    } catch (error) {
      if (window.console && window.console.warn) window.console.warn('online event failed', error);
    }
  }

  function on(type, handler) {
    if (typeof handler !== 'function') return () => {};
    (listeners[type] = listeners[type] || []).push(handler);
    return () => off(type, handler);
  }

  function off(type, handler) {
    const handlers = listeners[type];
    if (!handlers) return;
    const index = handlers.indexOf(handler);
    if (index >= 0) handlers.splice(index, 1);
  }

  function storageGet(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch (_) {
      return '';
    }
  }

  function storageSet(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch (_) {
      /* private mode / disabled storage */
    }
  }

  function ensurePlayerId() {
    if (state.playerId) return state.playerId;
    let id = storageGet(ID_KEY);
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
      const randomA = Math.random().toString(36).slice(2, 10);
      const randomB = Math.random().toString(36).slice(2, 10);
      id = 'p' + Date.now().toString(36) + randomA + randomB;
      storageSet(ID_KEY, id);
    }
    state.playerId = id;
    return id;
  }

  function savedName() {
    const profile = ML.storage && ML.storage.profile;
    const name = profile && profile.name ? profile.name : '';
    return (name || storageGet(NAME_KEY)).slice(0, 24);
  }

  function saveName(name) {
    const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    if (clean) {
      storageSet(NAME_KEY, clean);
      if (ML.storage && ML.storage.profile) ML.storage.profile.set({ name: clean });
    }
    return clean;
  }

  function randomCode() {
    return String(Math.floor(100000 + Math.random() * 900000));
  }

  function reset(keepIdentity) {
    state.role = null;
    state.code = null;
    state.port = 0;
    state.addresses = [];
    state.hostAddress = '';
    state.players = [];
    state.you = null;
    state.connecting = false;
    state.connected = false;
    state.lastReason = '';
    state.connectionMode = 'online';
    if (!keepIdentity) state.playerName = '';
  }

  function stopPing() {
    if (pingTimer) {
      clearInterval(pingTimer);
      pingTimer = null;
    }
  }

  function startPing() {
    stopPing();
    pingTimer = setInterval(() => {
      if (socket && socket.readyState === 1) {
        try {
          socket.send(JSON.stringify({ t: 'ping' }));
        } catch (_) {
          /* ignore */
        }
      }
    }, 25000);
  }

  function closeSocket() {
    stopPing();
    if (!socket) return;
    const old = socket;
    socket = null;
    try {
      old.close();
    } catch (_) {
      /* ignore */
    }
  }

  function applyWelcome(payload) {
    const players = Array.isArray(payload.players) ? payload.players.slice() : [];
    state.role = payload.role === 'host' ? 'host' : 'guest';
    state.code = payload.code || state.code;
    state.capacity = Number(payload.capacity) || 4;
    state.players = players;
    state.you = payload.you || null;
    state.connecting = false;
    state.connected = true;
    state.lastReason = '';
    if (state.role === 'host') {
      emit('host_started', {
        ok: true,
        code: state.code,
        port: 0,
        addresses: [],
        players: players,
        you: state.you,
        capacity: state.capacity,
        connectionMode: 'online',
      });
    } else {
      emit('join_accepted', {
        ok: true,
        code: state.code,
        players: players,
        you: state.you,
        capacity: state.capacity,
        connectionMode: 'online',
      });
    }
    emit('room_state', { code: state.code, players: players, capacity: state.capacity });
  }

  function handleMessage(raw) {
    const message = parse(raw);
    const type = String(message.t || '');
    if (!type) return;
    if (type === 'pong') return;
    if (type === 'welcome') {
      applyWelcome(message);
      return;
    }
    if (type === 'players') {
      state.players = Array.isArray(message.players) ? message.players.slice() : state.players;
      state.code = message.code || state.code;
      state.connected = true;
      emit('room_state', { code: state.code, players: state.players, capacity: state.capacity });
      return;
    }
    if (type === 'msg') {
      emit('game_message', message.data || {});
      return;
    }
    if (type === 'error') {
      const reason = String(message.reason || 'connection_failed');
      state.connecting = false;
      state.lastReason = reason;
      if (reason === 'code_in_use' && state.role === 'host') {
        hostRetries += 1;
        if (hostRetries <= 4) {
          /* Extremely rare 6-digit collision: pick another room code and
           * attach again. The lobby updates through host_started. */
          closing = true;
          closeSocket();
          closing = false;
          state.code = randomCode();
          state.lastReason = '';
          state.connecting = true;
          openSocket('host', state.code, state.playerName);
          return;
        }
      }
      emit(state.role === 'host' ? 'host_warning' : 'join_rejected', { reason: reason });
      closing = true;
      closeSocket();
      closing = false;
      if (state.role === 'guest') {
        state.role = null;
        state.connected = false;
      }
      return;
    }
    if (type === 'closed' || type === 'room_closed') {
      const reason = String(message.reason || 'room_closed');
      state.connected = false;
      state.connecting = false;
      state.lastReason = reason;
      closing = true;
      closeSocket();
      closing = false;
      emit('room_closed', { reason: reason });
    }
  }

  function friendCode() {
    try {
      const code = ML.cloud && typeof ML.cloud.playerId === 'function' ? ML.cloud.playerId() : '';
      return /^\d{7,12}$/.test(String(code || '')) ? String(code) : '';
    } catch (_) {
      return '';
    }
  }

  function openSocket(role, code, name) {
    const id = ensurePlayerId();
    const query =
      '?role=' + encodeURIComponent(role) +
      '&code=' + encodeURIComponent(code) +
      '&id=' + encodeURIComponent(id) +
      '&name=' + encodeURIComponent(name) +
      '&pid=' + encodeURIComponent(friendCode());
    let ws;
    try {
      ws = new WebSocket(WS_BASE + '/ws' + query);
    } catch (_) {
      state.connecting = false;
      state.lastReason = 'connection_failed';
      emit(role === 'host' ? 'host_warning' : 'join_rejected', { reason: 'connection_failed' });
      return false;
    }
    socket = ws;
    ws.onopen = () => {
      if (socket !== ws) return;
      state.connecting = true;
      startPing();
    };
    ws.onmessage = (event) => {
      if (socket !== ws) return;
      handleMessage(event.data);
    };
    ws.onerror = () => {
      if (socket !== ws) return;
      state.lastReason = 'connection_failed';
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      stopPing();
      if (closing) return;
      const wasConnected = state.connected;
      state.connected = false;
      state.connecting = false;
      if (state.role === 'host') {
        state.lastReason = 'host_closed';
        reset(true);
        emit('host_stopped', {});
        return;
      }
      if (state.role === 'guest') {
        const reason = state.lastReason || (wasConnected ? 'connection_lost' : 'connection_failed');
        state.lastReason = reason;
        emit('disconnected', { reason: reason });
      }
    };
    return true;
  }

  function startHost(name, connectionMode) {
    const cleanName = String(name || 'المضيف').replace(/\s+/g, ' ').trim().slice(0, 24) || 'المضيف';
    reset(true);
    hostRetries = 0;
    state.playerName = cleanName;
    state.role = 'host';
    state.connectionMode = 'online';
    state.connecting = true;
    state.code = randomCode();
    state.players = [{ id: ensurePlayerId(), pid: friendCode(), name: cleanName, host: true }];
    state.you = state.players[0];
    state.capacity = 4;
    if (!openSocket('host', state.code, cleanName)) {
      reset(true);
      return { ok: false, reason: state.lastReason || 'connection_failed' };
    }
    return {
      ok: true,
      code: state.code,
      port: 0,
      addresses: [],
      players: state.players.slice(),
      you: state.you,
      capacity: state.capacity,
      connectionMode: 'online',
    };
  }

  function stopHost() {
    closing = true;
    closeSocket();
    closing = false;
    reset(true);
    emit('host_stopped', {});
    return true;
  }

  function join(code, name, address, connectionMode) {
    reset(true);
    hostRetries = 0;
    state.role = 'guest';
    state.code = String(code || '');
    state.connectionMode = 'online';
    state.playerName = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'لاعب';
    state.connecting = true;
    if (!openSocket('guest', state.code, state.playerName)) {
      state.role = null;
      state.connecting = false;
      return { ok: false, reason: state.lastReason || 'connection_failed' };
    }
    emit('join_pending', { code: state.code });
    return { ok: true, code: state.code };
  }

  function leave() {
    closing = true;
    closeSocket();
    closing = false;
    reset(true);
    emit('left', {});
  }

  function send(message) {
    if (!socket || socket.readyState !== 1) return false;
    try {
      socket.send(JSON.stringify({ t: 'msg', data: message || {} }));
      return true;
    } catch (_) {
      return false;
    }
  }

  const REASONS = {
    room_not_found: ' لم يُعثر على غرفة أونلاين بهذا الكود. تأكد من الكود وأن المضيف ما زال متصلًا.',
    room_full: 'الغرفة ممتلئة (4 لاعبين كحد أقصى، بمن فيهم المضيف).',
    duplicate_player: 'هذا الجهاز مسجّل في الغرفة بالفعل.',
    duplicate_name: 'يوجد لاعب بهذا الاسم في الغرفة.',
    code_in_use: 'هذا الكود مستخدم، جرّب إنشاء الغرفة مرة أخرى.',
    connection_failed: 'تعذّر الاتصال. تحقق من الإنترنت وحاول مجددًا.',
    connection_lost: 'انقطع الاتصال.',
    room_closed: 'أُغلقت الغرفة.',
    host_closed: 'أغلق المضيف الغرفة.',
    host_disconnected: 'انقطع اتصال المضيف، لذلك انتهت جلسة البطولة.',
    invalid_code: 'كود الغرفة غير صحيح. أدخل 6 أرقام بالضبط.',
    invalid_name: 'أدخل اسمًا صالحًا (حتى 24 حرفًا).',
    invalid_message: 'حدث خطأ في الاتصال.',
    rate_limited: 'تم إرسال طلبات كثيرة بسرعة. أعد المحاولة.',
    server_error: 'حدث خطأ. أعد المحاولة.',
  };

  function reason(code) {
    return REASONS[code] || 'تعذّر إتمام العملية (' + String(code || 'unknown') + ').';
  }

  /* ------------------------------------------------------------------ presence */
  function request(path, body, timeoutMs) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs || 9000) : null;
    return fetch(BASE + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: controller ? controller.signal : undefined,
      cache: 'no-store',
    })
      .then((response) => {
        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
      })
      .finally(() => {
        if (timer) clearTimeout(timer);
      });
  }

  function presence(uid, name) {
    const cleanUid = String(uid || '').slice(0, 64);
    if (!/^[A-Za-z0-9_-]{4,64}$/.test(cleanUid)) return Promise.resolve({ ok: false });
    return request('/api/presence', { uid: cleanUid, name: String(name || '').slice(0, 40) });
  }

  function onlineFriends(uids) {
    const list = (Array.isArray(uids) ? uids : [])
      .map((id) => String(id || ''))
      .filter((id) => /^[A-Za-z0-9_-]{4,64}$/.test(id))
      .slice(0, 100);
    if (!list.length) return Promise.resolve({});
    return request('/api/presence/query', { uids: list }).then((data) => {
      const map = {};
      (data && data.online ? data.online : []).forEach((entry) => {
        if (entry && entry.uid) map[entry.uid] = true;
      });
      return map;
    });
  }

  function getState() {
    return {
      available: true,
      transport: 'online',
      role: state.role,
      code: state.code,
      port: 0,
      addresses: [],
      hostAddress: '',
      connectionMode: 'online',
      players: state.players.map((player) => ({
        id: player.id || '',
        pid: /^\d{7,12}$/.test(String(player.pid || ''))
          ? String(player.pid)
          : (ML.friends && typeof ML.friends.roomPid === 'function' ? ML.friends.roomPid(player.id) : ''),
        name: player.name,
        host: !!player.host,
      })),
      capacity: state.capacity,
      playerName: state.playerName,
      you: state.you,
      connecting: state.connecting,
      connected: state.connected,
      lastReason: state.lastReason,
    };
  }

  ML.online = {
    available: true,
    base: BASE,
    isAvailable: () => true,
    on,
    off,
    startHost,
    stopHost,
    join,
    leave,
    send,
    reason,
    presence,
    onlineFriends,
    savedName,
    saveName,
    playerId: ensurePlayerId,
    getState,
  };
})();
