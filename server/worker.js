/* The Millionaire Legend — online tournament server (Cloudflare Worker).
 *
 * - Room Durable Object: a 6-digit room holding one host and up to three
 *   guests over WebSockets. The host is authoritative; the server only relays
 *   messages and tracks presence, exactly like the native LAN bridge.
 * - Presence Durable Object: small heartbeat store used by the friends screen
 *   to show who is online, independent of the network both players use.
 */

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
};

function json(data, status) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: Object.assign({ 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' }, CORS),
  });
}

function cleanName(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, 24);
}

function validId(value) {
  return /^[A-Za-z0-9_-]{4,64}$/.test(String(value || ''));
}

function validUid(value) {
  return /^[A-Za-z0-9_-]{4,64}$/.test(String(value || ''));
}

/* Public friend code. It is only a lookup id shown by players to each other;
 * no connection details or server information is carried in it. */
function cleanPid(value) {
  const code = String(value || '');
  return /^\d{7,12}$/.test(code) ? code : '';
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (url.pathname === '/health') {
      return json({ ok: true, service: 'millionaire-online', time: Date.now() });
    }

    if (url.pathname === '/ws') {
      const upgrade = request.headers.get('Upgrade') || '';
      if (upgrade.toLowerCase() !== 'websocket') {
        return json({ ok: false, error: 'expected_websocket' }, 426);
      }
      const code = String(url.searchParams.get('code') || '');
      const role = url.searchParams.get('role') === 'host' ? 'host' : 'guest';
      const id = String(url.searchParams.get('id') || '');
      const name = cleanName(url.searchParams.get('name'));
      if (!/^\d{6}$/.test(code)) return json({ ok: false, error: 'invalid_code' }, 400);
      if (!validId(id)) return json({ ok: false, error: 'invalid_player' }, 400);
      if (!name) return json({ ok: false, error: 'invalid_name' }, 400);
      url.searchParams.set('role', role);
      const roomId = env.ROOMS.idFromName(code);
      return env.ROOMS.get(roomId).fetch(request);
    }

    if (url.pathname === '/api/presence' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch (_) {
        return json({ ok: false, error: 'invalid_json' }, 400);
      }
      const uid = String((body && body.uid) || '');
      if (!validUid(uid)) return json({ ok: false, error: 'invalid_uid' }, 400);
      const name = cleanName(body && body.name);
      const presenceId = env.PRESENCE.idFromName('global');
      const payload = JSON.stringify({ uid, name, ts: Date.now() });
      const response = await env.PRESENCE.get(presenceId).fetch('https://presence/update', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: payload,
      });
      return new Response(response.body, {
        status: response.status,
        headers: Object.assign({ 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' }, CORS),
      });
    }

    if (url.pathname === '/api/presence/query' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch (_) {
        return json({ ok: false, error: 'invalid_json' }, 400);
      }
      const uids = Array.isArray(body && body.uids) ? body.uids : [];
      const clean = uids.map(String).filter(validUid).slice(0, 100);
      const presenceId = env.PRESENCE.idFromName('global');
      const response = await env.PRESENCE.get(presenceId).fetch('https://presence/query', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ uids: clean, now: Date.now() }),
      });
      return new Response(response.body, {
        status: response.status,
        headers: Object.assign({ 'content-type': 'application/json;charset=utf-8', 'cache-control': 'no-store' }, CORS),
      });
    }

    return json({ ok: false, error: 'not_found' }, 404);
  },
};

export class Room {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  send(ws, payload) {
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch (_) {
      return false;
    }
  }

  sockets() {
    try {
      return this.ctx.getWebSockets();
    } catch (_) {
      return [];
    }
  }

  meta(ws) {
    try {
      return ws.deserializeAttachment() || {};
    } catch (_) {
      return {};
    }
  }

  hostSocket() {
    return this.sockets().find((ws) => {
      const meta = this.meta(ws);
      return meta.role === 'host' && ws.readyState === 1;
    }) || null;
  }

  players() {
    return this.sockets()
      .filter((ws) => ws.readyState === 1)
      .map((ws) => this.meta(ws))
      .filter((meta) => meta && meta.id)
      .map((meta) => ({ id: meta.id, pid: meta.pid || '', name: meta.name, host: meta.role === 'host' }))
      .sort((a, b) => (a.host === b.host ? 0 : a.host ? -1 : 1));
  }

  broadcast(payload, skip) {
    this.sockets().forEach((ws) => {
      if (ws === skip || ws.readyState !== 1) return;
      this.send(ws, payload);
    });
  }

  broadcastPlayers() {
    const players = this.players();
    this.broadcast({ t: 'players', players, capacity: 4 });
  }

  async fetch(request) {
    const url = new URL(request.url);
    const role = url.searchParams.get('role') === 'host' ? 'host' : 'guest';
    const id = String(url.searchParams.get('id') || '');
    const name = cleanName(url.searchParams.get('name'));
    const code = String(url.searchParams.get('code') || '');
    const pid = cleanPid(url.searchParams.get('pid'));

    if (url.pathname === '/probe') {
      return json({ ok: true, used: !!this.hostSocket() });
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    const existing = this.hostSocket();
    if (role === 'host' && existing) {
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ role, id, name, pid });
      this.send(server, { t: 'error', reason: 'code_in_use' });
      try {
        server.close(1008, 'code_in_use');
      } catch (_) {
        /* ignore */
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    if (role === 'guest' && !existing) {
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ role, id, name, pid });
      this.send(server, { t: 'error', reason: 'room_not_found' });
      try {
        server.close(1008, 'room_not_found');
      } catch (_) {
        /* ignore */
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    const live = this.players();
    if (live.length >= 4) {
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ role, id, name, pid });
      this.send(server, { t: 'error', reason: 'room_full' });
      try {
        server.close(1008, 'room_full');
      } catch (_) {
        /* ignore */
      }
      return new Response(null, { status: 101, webSocket: client });
    }
    if (live.some((player) => player.id === id)) {
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ role, id, name, pid });
      this.send(server, { t: 'error', reason: 'duplicate_player' });
      try {
        server.close(1008, 'duplicate_player');
      } catch (_) {
        /* ignore */
      }
      return new Response(null, { status: 101, webSocket: client });
    }
    if (live.some((player) => !player.host && player.name === name)) {
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ role, id, name, pid });
      this.send(server, { t: 'error', reason: 'duplicate_name' });
      try {
        server.close(1008, 'duplicate_name');
      } catch (_) {
        /* ignore */
      }
      return new Response(null, { status: 101, webSocket: client });
    }

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ role, id, name, pid });

    const players = this.players();
    this.send(server, {
      t: 'welcome',
      role,
      code,
      players,
      you: { id, pid, name, host: role === 'host' },
      capacity: 4,
    });
    this.broadcastPlayers();

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, message) {
    const meta = this.meta(ws);
    if (!meta || !meta.id) return;
    let data;
    try {
      data = JSON.parse(String(message));
    } catch (_) {
      return;
    }
    if (!data || typeof data !== 'object') return;
    if (data.t === 'ping') {
      this.send(ws, { t: 'pong' });
      return;
    }
    if (data.t !== 'msg') return;
    const payload = data.data;
    if (!payload || typeof payload !== 'object') return;
    const encoded = JSON.stringify(payload);
    if (encoded.length > 48 * 1024) return;

    if (meta.role === 'host') {
      this.sockets().forEach((peer) => {
        const other = this.meta(peer);
        if (other.role !== 'guest' || peer.readyState !== 1) return;
        this.send(peer, { t: 'msg', from: meta.id, data: payload });
      });
      return;
    }

    const host = this.hostSocket();
    if (!host) {
      this.send(ws, { t: 'error', reason: 'room_closed' });
      return;
    }
    /* The native bridge stamps every guest message with its sender id; the
     * host-authoritative engine relies on it for answers and ready flags. */
    const stamped = Object.assign({}, payload, { senderId: meta.id });
    this.send(host, { t: 'msg', from: meta.id, data: stamped });
  }

  async webSocketClose(ws, code, reason, wasClean) {
    const meta = this.meta(ws);
    if (!meta || !meta.id) return;
    if (meta.role === 'host') {
      this.sockets().forEach((peer) => {
        if (peer === ws) return;
        this.send(peer, { t: 'closed', reason: 'room_closed' });
        try {
          peer.close(1000, 'room_closed');
        } catch (_) {
          /* ignore */
        }
      });
      return;
    }
    this.broadcastPlayers();
  }

  async webSocketError(ws) {
    return this.webSocketClose(ws, 1006, 'error', false);
  }

  async alarm() {
    try {
      await this.ctx.storage.deleteAll();
    } catch (_) {
      /* ignore */
    }
  }
}

export class Presence {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    let body = {};
    try {
      body = await request.json();
    } catch (_) {
      body = {};
    }
    if (url.pathname === '/update') {
      const uid = String(body.uid || '');
      if (!validUid(uid)) return json({ ok: false, error: 'invalid_uid' }, 400);
      const ts = Number(body.ts) || Date.now();
      await this.ctx.storage.put('p:' + uid, {
        uid,
        name: cleanName(body.name),
        ts,
      });
      return json({ ok: true, ts });
    }
    if (url.pathname === '/query') {
      const now = Number(body.now) || Date.now();
      const uids = Array.isArray(body.uids) ? body.uids.map(String).filter(validUid).slice(0, 100) : [];
      const entries = await Promise.all(uids.map((uid) => this.ctx.storage.get('p:' + uid)));
      const online = [];
      entries.forEach((entry) => {
        if (!entry) return;
        if (now - Number(entry.ts || 0) < 90000) {
          online.push({ uid: entry.uid, name: entry.name || '', online: true });
        }
      });
      return json({ ok: true, online });
    }
    return json({ ok: false, error: 'not_found' }, 404);
  }
}
