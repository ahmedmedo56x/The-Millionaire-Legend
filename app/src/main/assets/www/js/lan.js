/* ==========================================================================
   أسطورة المليون — lan.js
   Thin JavaScript facade over the Android LAN bridge (MillionaireLan).

   Every room action is real: host creation starts a TCP server + NSD
   advertisement, joining performs discovery/connection and waits for the
   host's JOIN_ACCEPTED. No success state is ever fabricated here.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});

  /* 'lan' uses the native Android TCP/NSD bridge; 'online' delegates to the
   * Cloudflare WebSocket transport in online.js. The match engine only talks
   * to this facade, so the same tournament code runs on both transports. */
  let transportKind = 'lan';
  function onlineTransport() {
    return transportKind === 'online' && ML.online ? ML.online : null;
  }

  const bridge =
    window.MillionaireLan && typeof window.MillionaireLan.startHost === 'function'
      ? window.MillionaireLan
      : null;

  const listeners = Object.create(null);
  const state = {
    available: !!bridge,
    role: null,
    code: null,
    port: 0,
    addresses: [],
    hostAddress: '',
    connectionMode: 'wifi',
    players: [],
    capacity: 4,
    playerId: '',
    playerName: '',
    you: null,
    connecting: false,
    connected: false,
    lastReason: '',
  };

  const NAME_KEY = 'ml_lan_name';
  const ID_KEY = 'ml_lan_player_id';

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
    const handlers = listeners[type];
    if (!handlers) return;
    handlers.slice().forEach((handler) => {
      try {
        handler(payload);
      } catch (error) {
        if (window.console && window.console.warn) window.console.warn('LAN handler failed', error);
      }
    });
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
    // The player profile is the single source of truth; the LAN key is kept as
    // a migration fallback for older installations.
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
    if (!keepIdentity) state.playerName = '';
  }

  function startHost(name, connectionMode) {
    const online = onlineTransport();
    if (online) return online.startHost(name, 'online');
    if (!bridge) return { ok: false, reason: 'bridge_unavailable' };
    const cleanName = String(name || 'المضيف').replace(/\s+/g, ' ').trim().slice(0, 24) || 'المضيف';
    const mode = connectionMode === 'hotspot' ? 'hotspot' : 'wifi';
    reset(true);
    state.playerName = cleanName;
    state.role = 'host';
    state.connectionMode = mode;
    state.connecting = true;
    const result = parse(bridge.startHost(cleanName, ensurePlayerId(), mode));
    if (!result.ok) {
      reset(true);
      state.lastReason = result.reason || 'server_start_failed';
      return result;
    }
    state.code = result.code || null;
    state.port = Number(result.port) || 0;
    state.connectionMode = result.connectionMode === 'hotspot' ? 'hotspot' : mode;
    state.addresses = Array.isArray(result.addresses) ? result.addresses.slice() : [];
    state.hostAddress =
      state.addresses.length && state.port ? state.addresses[0] + ':' + state.port : '';
    state.players = Array.isArray(result.players) ? result.players.slice() : [];
    state.you = result.you || null;
    state.capacity = Number(result.capacity) || 4;
    state.connecting = false;
    state.connected = true;
    emit('host_started', result);
    return result;
  }

  function stopHost() {
    const online = onlineTransport();
    if (online) return online.stopHost();
    if (bridge) bridge.stopHost();
    reset(true);
    emit('host_stopped', {});
    return true;
  }

  function join(code, name, address, connectionMode) {
    const online = onlineTransport();
    if (online) return online.join(code, name, address, 'online');
    if (!bridge) return { ok: false, reason: 'bridge_unavailable' };
    reset(true);
    state.role = 'guest';
    state.code = code;
    state.connectionMode = connectionMode === 'hotspot' ? 'hotspot' : 'wifi';
    state.playerName = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 24) || 'لاعب';
    state.connecting = true;
    const result = parse(
      bridge.joinRoom(code, address || '', ensurePlayerId(), state.playerName)
    );
    if (result.ok === false) {
      state.role = null;
      state.connecting = false;
      state.lastReason = result.reason || 'join_failed';
      return result;
    }
    emit('join_pending', { code: code });
    return result;
  }

  function leave() {
    const online = onlineTransport();
    if (online) {
      online.leave();
      return;
    }
    if (bridge && state.role === 'guest') bridge.leaveRoom();
    reset(true);
    emit('left', {});
  }

  function send(message) {
    const online = onlineTransport();
    if (online) return online.send(message);
    if (!bridge) return false;
    try {
      bridge.sendMessage(JSON.stringify(message || {}));
      return true;
    } catch (_) {
      return false;
    }
  }

  const REASONS = {
    bridge_unavailable: 'الاتصال المباشر متاح داخل تطبيق Android فقط.',
    invalid_code: 'كود الغرفة غير صحيح. أدخل 6 أرقام بالضبط.',
    invalid_name: 'أدخل اسمًا صالحًا (حتى 24 حرفًا).',
    invalid_player: 'معرّف اللاعب غير صالح.',
    invalid_address: 'عنوان المضيف غير صالح. استخدم الصيغة IP:PORT.',
    room_full: 'الغرفة ممتلئة (4 لاعبين كحد أقصى، بمن فيهم المضيف).',
    duplicate_player: 'هذا الجهاز مسجّل في الغرفة بالفعل.',
    duplicate_name: 'يوجد لاعب بهذا الاسم في الغرفة.',
    room_closed: 'الغرفة مغلقة.',
    room_not_found: 'لم يُعثر على غرفة بهذا الكود. تأكد أن الأجهزة على الشبكة نفسها.',
    connect_timeout: 'انتهت مهلة الاتصال.',
    connection_failed: 'فشل الاتصال. تحقق من الشبكة وحاول مجددًا.',
    connection_lost: 'انقطع الاتصال.',
    bad_protocol: 'استجابة غير صالحة.',
    server_start_failed: 'تعذّر إنشاء الغرفة على هذا الجهاز.',
    nsd_register_failed: 'تعذّر تجهيز الغرفة على هذه الشبكة.',
    join_rejected: 'رفض المضيف الانضمام.',
    host_closed: 'أغلق المضيف الغرفة.',
    host_disconnected: 'انقطع اتصال المضيف، لذلك انتهت جلسة البطولة.',
    invalid_message: 'رسالة غير صالحة من الشبكة.',
    rate_limited: 'تم إرسال طلبات كثيرة بسرعة. أعد المحاولة.',
  };

  function reason(code) {
    const online = onlineTransport();
    if (online && typeof online.reason === 'function') return online.reason(code);
    return REASONS[code] || 'تعذّر إتمام العملية (' + String(code || 'unknown') + ').';
  }

  /* Switches transport before a tournament starts. Any active room on the old
   * transport is closed so the match engine never mixes two sessions. */
  function setTransport(kind) {
    const next = kind === 'online' ? 'online' : 'lan';
    if (next === transportKind) return transportKind;
    const current = transportKind === 'online' && ML.online && typeof ML.online.getState === 'function'
      ? ML.online.getState()
      : state;
    if (current.role === 'host') {
      if (transportKind === 'online' && ML.online) ML.online.stopHost();
      else if (bridge) bridge.stopHost();
    } else if (current.role === 'guest') {
      if (transportKind === 'online' && ML.online) ML.online.leave();
      else if (bridge) bridge.leaveRoom();
    }
    reset(true);
    transportKind = next;
    state.available = next === 'online' ? true : !!bridge;
    return transportKind;
  }

  /**
   * Native bridge events. Called by WebViewManager on the UI thread.
   * The payload is a JSON string so no executable content can cross the bridge.
   */
  window.__mlLanEvent = function (type, payloadJson) {
    const payload = parse(payloadJson);
    switch (type) {
      case 'join_accepted':
        state.connecting = false;
        state.connected = true;
        state.role = 'guest';
        state.code = payload.code || state.code;
        state.capacity = Number(payload.capacity) || state.capacity;
        state.connectionMode = payload.connectionMode === 'hotspot' ? 'hotspot' : state.connectionMode;
        state.players = Array.isArray(payload.players) ? payload.players.slice() : [];
        state.you = payload.you || null;
        break;
      case 'join_rejected':
        state.connecting = false;
        state.connected = false;
        state.role = null;
        state.lastReason = payload.reason || 'join_rejected';
        break;
      case 'room_state':
        state.connected = true;
        state.code = payload.code || state.code;
        state.capacity = Number(payload.capacity) || state.capacity;
        state.connectionMode = payload.connectionMode === 'hotspot' ? 'hotspot' : state.connectionMode;
        state.players = Array.isArray(payload.players) ? payload.players.slice() : [];
        break;
      case 'room_closed':
        state.connected = false;
        state.connecting = false;
        state.lastReason = payload.reason || 'room_closed';
        if (state.role === 'guest') state.role = null;
        break;
      case 'disconnected':
        state.connected = false;
        state.connecting = false;
        state.lastReason = payload.reason || 'connection_lost';
        break;
      case 'host_warning':
        state.lastReason = payload.reason || 'nsd_register_failed';
        break;
      case 'error':
        state.lastReason = payload.reason || 'error';
        break;
      case 'game_message':
        // Forwarded host-authoritative match event (guest or host side).
        break;
      default:
        break;
    }
    emit(type, payload);
  };

  ML.lan = {
    available: !!bridge || !!ML.online,
    isAvailable: () => transportKind === 'online' ? !!ML.online : !!bridge,
    on,
    off,
    startHost,
    stopHost,
    join,
    leave,
    send,
    reason,
    savedName,
    saveName,
    playerId: ensurePlayerId,
    setTransport,
    getTransport: () => transportKind,
    getState: () => {
      const online = onlineTransport();
      if (online && typeof online.getState === 'function') {
        return Object.assign(online.getState(), { available: true, transport: 'online' });
      }
      return {
        available: state.available,
        transport: 'lan',
        role: state.role,
        code: state.code,
        port: state.port,
        addresses: state.addresses.slice(),
        hostAddress: state.hostAddress,
        connectionMode: state.connectionMode,
        players: state.players.map((player) => ({
          id: player.id || '',
          pid: player.pid || (ML.friends && typeof ML.friends.roomPid === 'function' ? ML.friends.roomPid(player.id) : ''),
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
    },
  };
})();
