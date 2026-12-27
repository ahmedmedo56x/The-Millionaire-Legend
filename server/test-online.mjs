const BASE = 'wss://millionaire-online.dardasha-app.workers.dev/ws';
const code = String(Math.floor(100000 + Math.random() * 900000));

function connect(role, id, name) {
  const url = BASE + '?role=' + role + '&code=' + code + '&id=' + encodeURIComponent(id) + '&name=' + encodeURIComponent(name);
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = [];
    const waiters = [];
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      const index = waiters.findIndex((w) => w.match(msg));
      if (index >= 0) {
        const w = waiters.splice(index, 1)[0];
        w.resolve(msg);
      } else {
        queue.push(msg);
      }
    };
    ws.onerror = () => reject(new Error('ws error ' + role));
    ws.onopen = () => {
      resolve({
        ws,
        next(match, timeout = 8000) {
          const found = queue.findIndex(match);
          if (found >= 0) return Promise.resolve(queue.splice(found, 1)[0]);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error('timeout waiting ' + role)), timeout);
            waiters.push({ match, resolve: (m) => { clearTimeout(timer); res(m); } });
          });
        },
      });
    };
  });
}

const results = [];
function check(name, ok) {
  results.push([name, !!ok]);
  console.log((ok ? 'PASS' : 'FAIL') + ' ' + name);
}

const host = await connect('host', 'p_host_11111111', 'Host');
const hostWelcome = await host.next((m) => m.t === 'welcome');
check('host welcome', hostWelcome.role === 'host' && hostWelcome.code === code);
await host.next((m) => m.t === 'players');

const guest = await connect('guest', 'p_guest_22222222', 'Guest');
const guestWelcome = await guest.next((m) => m.t === 'welcome');
check('guest welcome', guestWelcome.role === 'guest' && guestWelcome.players.length === 2);
await guest.next((m) => m.t === 'players');
const hostPlayers = await host.next((m) => m.t === 'players');
check('host sees guest', hostPlayers.players.length === 2);

host.ws.send(JSON.stringify({ t: 'msg', data: { t: 'MATCH_SETUP', mode: 'ffa4' } }));
const setup = await guest.next((m) => m.t === 'msg');
check('host broadcast reaches guest', setup.data.t === 'MATCH_SETUP');

guest.ws.send(JSON.stringify({ t: 'msg', data: { t: 'ANSWER', round: 1, choice: 2 } }));
const answer = await host.next((m) => m.t === 'msg');
check('guest answer reaches host with senderId', answer.data.senderId === 'p_guest_22222222' && answer.data.choice === 2);

guest.ws.close();
const playersAfter = await host.next((m) => m.t === 'players');
check('guest leave updates room', playersAfter.players.length === 1);

const guest2 = await connect('guest', 'p_guest_33333333', 'Guest2');
await guest2.next((m) => m.t === 'welcome');
await host.next((m) => m.t === 'players');
host.ws.close();
const closed = await guest2.next((m) => m.t === 'closed');
check('host close notifies guest', closed.reason === 'room_closed');

const missing = await connect('guest', 'p_guest_44444444', 'Guest3').catch((e) => ({ error: e }));
if (missing.error) {
  check('join missing room fails', false);
} else {
  const err = await missing.next((m) => m.t === 'error').catch(() => null);
  check('join missing room rejected', !!err && err.reason === 'room_not_found');
}

const failed = results.filter(([, ok]) => !ok);
console.log('\n' + (results.length - failed.length) + '/' + results.length + ' checks passed');
process.exit(failed.length ? 1 : 0);
