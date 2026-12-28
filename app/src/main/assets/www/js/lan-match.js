/* ==========================================================================
   أسطورة المليون — lan-match.js
   Host-authoritative LAN tournament match engine.

   The host is the only source of truth for the mode, teams, questions,
   deadlines, answers, points and the winner. Guests receive state through
   ordinary TCP messages and send only ANSWER messages; the host replies with
   each guest's next question after that guest answers. Every player advances
   independently: the host never waits for another player before moving to
   their next question, and a guest never waits for the host's own question.
   Both sides stay on the same ordered session (same questions, same order;
   only the timing differs). Authoritative scores are recomputed by the host
   for every recorded answer, and the final standings are broadcast in
   MATCH_END.

   Tournaments (LAN) run on the points-only play system since update 0.7.5:
   every correct answer is 1 point. Individual target 25, team target 40; a
   player who reaches the target wins the tournament. The million system is not
   part of the tournament anymore (it remains available for the other game modes
   through the classic/practice play paths).
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const { $, $$ } = ML.dom;

  const MODE_LABELS = {
    duel: '1v1',
    triple: '1v1v1',
    team: '2v2',
    ffa4: '1v1v1v1',
  };
  const TEAM_TARGET = 40;
  const INDIVIDUAL_TARGET = 25;
  const ANSWER_MS = 45000;

  function answerMs() {
    const live = ML.settingsUI && ML.settingsUI.lanSettings;
    const seconds = live ? Number(live.timer) : 0;
    return seconds >= 10 && seconds <= 120 ? Math.round(seconds * 1000) : ANSWER_MS;
  }
  const LOCAL_REVEAL_MS = 1500;
  const TARGET_GRACE_MS = 900;
  const MILLION_TOTAL = 15;
  const MILLION_PRIZES = [100, 200, 300, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 125000, 250000, 500000, 1000000];
  const MILLION_SAFE = [4, 9, 14];

  function millionPrize(index) {
    if (index < 0) return 0;
    if (index >= MILLION_PRIZES.length) return MILLION_PRIZES[MILLION_PRIZES.length - 1];
    return MILLION_PRIZES[index];
  }

  function millionSecuredAfter(index) {
    /* index is the answering index AFTER a correct answer (0-based). */
    let secured = 0;
    MILLION_SAFE.forEach((safeIndex) => {
      if (index >= safeIndex) secured = Math.max(secured, millionPrize(safeIndex));
    });
    return secured;
  }

  const state = {
    role: null,
    active: false,
    phase: 'idle',
    hostId: '',
    youId: '',
    players: [],
    connected: new Set(),
    teams: [],
    mode: null,
    target: 0,
    scores: {},
    // Million mode (tournament "pool" of 15 questions with a prize ladder)
    matchPlayMode: 'points',
    prizes: {},
    secured: {},
    eliminated: {},
    finishedPrize: {},
    session: [],
    total: 0,
    question: null,
    round: 0,
    progress: {},
    finished: new Set(),
    answerLog: new Map(),
    localAnswered: false,
    used: {},
    deadline: 0,
    timerId: null,
    revealTimerId: null,
    pendingQuestion: null,
    targetEndTimerId: null,
    targetReached: false,
    lastTickSecond: -1,
    lifelinesEnabled: true,
    lastResult: null,
    lastEnd: null,
    startedAt: 0,
    // Waiting-room state (host authoritative).
    lobbyPlayers: [],
    readyIds: new Set(),
    lobbyMode: null,
    lobbyTeams: [],
    rosterSignature: '',
    lastSetupSignature: '',
    // Guest waiting-room mirror.
    setupPlayers: [],
    setupTeams: [],
    setupMode: null,
    setupTarget: 0,
    setupPlayMode: 'points',
    guestReady: false,
    guestReadyPending: false,
    waiting: false,
  };

  let initialized = false;

  function escapeHTML(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function setText(id, value) {
    const el = document.getElementById(id);
    if (el) el.textContent = value == null ? '' : String(value);
  }

  function show(el) {
    if (el) el.hidden = false;
  }

  function hide(el) {
    if (el) el.hidden = true;
  }

  function toast(message) {
    if (ML.nav && ML.nav.toast) ML.nav.toast(message);
  }

  function modeForCount(count, chosen) {
    if (count === 2) return 'duel';
    if (count === 3) return 'triple';
    if (count === 4 && (chosen === 'team' || chosen === 'ffa4')) return chosen;
    return null;
  }

  function targetFor(mode) {
    return mode === 'team' ? TEAM_TARGET : INDIVIDUAL_TARGET;
  }

  function isMillion() {
    return state.matchPlayMode === 'million';
  }

  /* LAN tournaments run on the points-only mode since update 0.7.5.
     The million mode stays available for the other game modes (classic),
     but a tournament lobby can no longer select or play it. */
  function hostPlayMode() {
    return 'points';
  }

  function millionTotalQuestions() {
    return MILLION_TOTAL;
  }

  function teamPointsFor(correctAnswers) {
    if (correctAnswers >= 2) return 2;
    if (correctAnswers === 1) return 1;
    return 0;
  }

  function formatMoney(value) {
    const n = Number(value) || 0;
    try {
      return n.toLocaleString('en-US') + ' ج';
    } catch (_) {
      return n + ' ج';
    }
  }

  function modeLabel(mode) {
    return MODE_LABELS[mode] || '—';
  }

  function hostSnapshot() {
    const lan = ML.lan.getState();
    if (lan.role !== 'host') return null;
    const youId = (lan.you && lan.you.id) || state.hostId || lan.playerId || 'host';
    const seen = Object.create(null);
    const players = [];
    (lan.players || []).forEach((player, index) => {
      const id = player.id || (player.host ? youId : 'guest-' + index);
      if (seen[id]) return;
      seen[id] = true;
      players.push({
        id: id,
        pid: player.pid || (ML.friends && typeof ML.friends.roomPid === 'function' ? ML.friends.roomPid(id) : ''),
        name: player.name || 'لاعب',
        host: !!player.host,
      });
    });
    if (!players.some((player) => player.host)) {
      players.unshift({ id: youId, name: lan.playerName || 'المضيف', host: true });
    }
    return { lan: lan, players: players, hostId: youId };
  }

  function guestSnapshot() {
    const lan = ML.lan.getState();
    const source = state.setupPlayers.length
      ? state.setupPlayers
      : (lan.players || []).map((player, index) => ({
          id: player.id || 'guest-' + index,
          pid: player.pid || (ML.friends && typeof ML.friends.roomPid === 'function' ? ML.friends.roomPid(player.id) : ''),
          name: player.name,
          host: !!player.host,
        }));
    return { lan: lan, players: source, youId: (lan.you && lan.you.id) || state.youId };
  }

  function currentPlayers() {
    if (state.role === 'host') {
      const snap = hostSnapshot();
      return snap ? snap.players : [];
    }
    return guestSnapshot().players;
  }

  function isPlayerReady(player) {
    if (!player) return false;
    if (player.host || player.id === state.hostId) return true;
    return state.readyIds.has(player.id || '');
  }

  function playerName(id) {
    const found = state.players.find((player) => player.id === id);
    if (found) return found.name;
    const setup = state.setupPlayers.find((player) => player.id === id);
    if (setup) return setup.name;
    const lobby = state.lobbyPlayers.find((player) => player.id === id);
    return lobby ? lobby.name : 'لاعب';
  }

  function validTeamAssignment(teams, players) {
    if (!Array.isArray(teams) || teams.length !== 2) return false;
    const ids = players.map((player) => player.id);
    if (ids.length !== 4) return false;
    const flattened = teams.reduce((all, team) => all.concat(Array.isArray(team) ? team : []), []);
    if (flattened.length !== 4) return false;
    if (new Set(flattened).size !== 4) return false;
    return flattened.every((id) => ids.indexOf(id) >= 0);
  }

  function assignTeams() {
    const players = state.lobbyPlayers.slice();
    if (players.length !== 4) return [];
    const shuffled = players.slice();
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = shuffled[i];
      shuffled[i] = shuffled[j];
      shuffled[j] = temp;
    }
    return [
      shuffled.slice(0, 2).map((player) => player.id),
      shuffled.slice(2, 4).map((player) => player.id),
    ];
  }

  function allLobbyReady(players) {
    // The host has no ready toggle; every guest in the room must be ready.
    // An empty lobby can never satisfy this.
    const guests = players.filter((player) => !player.host && player.id !== state.hostId);
    return guests.length >= 1 && guests.every((player) => state.readyIds.has(player.id));
  }

  function canStart() {
    if (state.role !== 'host' || state.active) return false;
    const snap = hostSnapshot();
    if (!snap || !snap.lan.connected) return false;
    const players = snap.players;
    if (players.length < 2 || players.length > 4) return false;
    const mode = modeForCount(players.length, state.lobbyMode);
    if (!mode) return false;
    if (mode === 'team' && !validTeamAssignment(state.lobbyTeams, players)) return false;
    return allLobbyReady(players);
  }

  function selectedLobbyMode() {
    return modeForCount(state.lobbyPlayers.length, state.lobbyMode);
  }

  function renderTeams(box, teams, players, target, scores) {
    if (!box) return;
    box.textContent = '';
    if (!Array.isArray(teams) || teams.length !== 2) {
      box.hidden = true;
      return;
    }
    const labels = ['الفريق الأول', 'الفريق الثاني'];
    teams.forEach((team, index) => {
      const card = document.createElement('div');
      card.className = 'team-card';
      const heading = document.createElement('strong');
      heading.textContent = labels[index];
      card.appendChild(heading);
      const members = document.createElement('p');
      members.textContent = (Array.isArray(team) ? team : [])
        .map((id) => playerName(id))
        .join(' + ');
      card.appendChild(members);
      if (scores && scores[index] != null) {
        const score = document.createElement('b');
        score.className = 'team-score';
        score.textContent = String(scores[index]) + ' / ' + String(target || TEAM_TARGET);
        card.appendChild(score);
      }
      box.appendChild(card);
    });
    box.hidden = false;
  }

  function renderHostLobby() {
    if (state.role !== 'host') return;
    const players = state.lobbyPlayers;
    const count = players.length;
    const million = hostPlayMode() === 'million';
    const mode = selectedLobbyMode();
    const target = mode ? targetFor(mode) : 0;

    if (ML.settingsUI && ML.settingsUI.renderLobby) ML.settingsUI.renderLobby();

    const auto = document.getElementById('hostAutoMode');
    const autoLabel = document.getElementById('hostAutoModeLabel');
    if (auto) auto.hidden = count < 2 || count === 4;
    if (autoLabel && mode) {
      autoLabel.textContent = million
        ? modeLabel(mode) + ' · وضع المليون'
        : modeLabel(mode) + ' · هدف ' + target + ' نقطة';
    }

    const panel = document.getElementById('hostModePanel');
    if (panel) panel.hidden = count !== 4;
    // Million mode is individual-only: hide the 2vs2 option and keep ffa4.
    $$('[data-lan-mode]').forEach((button) => {
      if (button.dataset.lanMode === 'team') button.hidden = million;
      button.classList.toggle('active', button.dataset.lanMode === state.lobbyMode);
    });
    if (!million) {
      $$('[data-lan-mode]').forEach((button) => {
        if (button.dataset.lanMode === 'team') button.hidden = false;
      });
    }
    const modeHint = document.getElementById('hostModeHint');
    if (modeHint) {
      if (count !== 4) modeHint.textContent = '';
      else if (million) modeHint.textContent = 'وضع المليون فردي فقط — النمط 1v1v1v1 مع سُلّم جوائز.';
      else if (state.lobbyMode) modeHint.textContent = 'النمط المختار: ' + modeLabel(state.lobbyMode) + ' · هدف ' + target + ' نقطة';
      else modeHint.textContent = 'اختر نمط المنافسة قبل بدء المباراة.';
    }
    const teamsBox = document.getElementById('hostTeams');
    if (teamsBox) {
      if (count === 4 && state.lobbyMode === 'team') {
        renderTeams(teamsBox, state.lobbyTeams, players, TEAM_TARGET);
      } else {
        teamsBox.textContent = '';
        teamsBox.hidden = true;
      }
    }
    const reroll = document.getElementById('rerollTeams');
    if (reroll) reroll.hidden = million || !(count === 4 && state.lobbyMode === 'team');

    // The start button stays gray/disabled until every guest is ready and the
    // room is otherwise valid; it turns gold only when the tournament can start.
    const start = document.getElementById('hostStartMatch');
    if (start) {
      const startReady = canStart();
      start.disabled = !startReady;
      start.classList.toggle('gold', startReady);
    }
  }

  function hostSettingsSnapshot() {
    const s = (ML.settingsUI && ML.settingsUI.lanSettings) || {};
    return { difficulty: String(s.difficulty || 'mixed'), timer: Number(s.timer) || 0, count: Number(s.count) || 0, lifelines: s.lifelines !== false, change: !!s.change };
  }

  function setupPayload() {
    const mode = selectedLobbyMode();
    const million = hostPlayMode() === 'million';
    return {
      t: 'MATCH_SETUP',
      mode: mode,
      playMode: million ? 'million' : 'points',
      target: mode ? targetFor(mode) : 0,
      total: million ? MILLION_TOTAL : 0,
      teams: state.lobbyMode === 'team' ? state.lobbyTeams : [],
      players: state.lobbyPlayers.map((player) => ({
        id: player.id,
        pid: player.pid || '',
        name: player.name,
        host: !!player.host,
        ready: state.readyIds.has(player.id),
      })),
      ready: Array.from(state.readyIds),
      maxPlayers: 4,
      settings: hostSettingsSnapshot(),
    };
  }

  function broadcastSetup(force) {
    if (state.role !== 'host' || state.active) return;
    const payload = setupPayload();
    const signature = JSON.stringify(payload);
    if (!force && signature === state.lastSetupSignature) return;
    state.lastSetupSignature = signature;
    ML.lan.send(payload);
  }

  function broadcastReady() {
    if (state.role !== 'host' || state.active) return;
    ML.lan.send({
      t: 'READY_STATE',
      ready: Array.from(state.readyIds),
      players: state.lobbyPlayers.map((player) => ({
        id: player.id,
        pid: player.pid || '',
        name: player.name,
        host: !!player.host,
        ready: state.readyIds.has(player.id),
      })),
    });
  }

  function syncHostLobby() {
    const snap = hostSnapshot();
    if (!snap || state.active) return;
    state.role = 'host';
    state.hostId = snap.hostId;
    state.lobbyPlayers = snap.players;
    const ids = snap.players.map((player) => player.id);
    const signature = ids.join('|');
    const rosterChanged = signature !== state.rosterSignature;
    if (rosterChanged) {
      state.rosterSignature = signature;
      // A new roster invalidates readiness for players who left. Only guests
      // have a ready toggle; the host has none.
      Array.from(state.readyIds).forEach((id) => {
        if (id !== state.hostId && ids.indexOf(id) < 0) state.readyIds.delete(id);
      });
      if (state.lobbyPlayers.length !== 4) {
        state.lobbyMode = null;
        state.lobbyTeams = [];
      } else if (state.lobbyMode === 'team') {
        // The host approves a fresh fair assignment whenever the four players change.
        state.lobbyTeams = assignTeams();
      }
    }
    const million = hostPlayMode() === 'million';
    if (state.lobbyPlayers.length !== 4) {
      state.lobbyMode = null;
      state.lobbyTeams = [];
    } else if (million) {
      // Million mode is individual-only; 2vs2 is not a valid pairing.
      state.lobbyMode = 'ffa4';
      state.lobbyTeams = [];
    } else if (state.lobbyMode === 'team' && !validTeamAssignment(state.lobbyTeams, state.lobbyPlayers)) {
      state.lobbyTeams = assignTeams();
    }
    renderHostLobby();
    broadcastSetup(true);
    broadcastReady();
  }

  function setHostMode(mode) {
    if (state.role !== 'host' || state.active) return false;
    if (state.lobbyPlayers.length !== 4) {
      toast('اختيار النمط متاح فقط عند وجود أربعة لاعبين');
      return false;
    }
    if (mode !== 'team' && mode !== 'ffa4') return false;
    state.lobbyMode = mode;
    state.lobbyTeams = mode === 'team' ? assignTeams() : [];
    renderHostLobby();
    broadcastSetup(true);
    return true;
  }

  function rerollTeams() {
    if (state.role !== 'host' || state.lobbyMode !== 'team' || state.active) return;
    state.lobbyTeams = assignTeams();
    renderHostLobby();
    broadcastSetup(true);
  }

  function toggleGuestReady() {
    if (state.role !== 'guest' || state.active) return;
    const prev = state.guestReady;
    state.guestReady = !state.guestReady;
    state.guestReadyPending = true;
    if (ML.lan.send({ t: 'READY', ready: state.guestReady })) {
      renderGuestWaiting();
    } else {
      state.guestReady = prev;
      state.guestReadyPending = false;
      renderGuestWaiting();
      toast('تعذّر إرسال حالة الجاهزية');
    }
  }

  function renderGuestWaiting() {
    if (state.role !== 'guest') return;
    const snap = guestSnapshot();
    const players = state.setupPlayers.length ? state.setupPlayers : snap.players;
    const count = players.length;
    const host = players.find((player) => player.host);
    setText('guestHostName', host ? host.name : 'المضيف');
    setText('guestCount', String(count));
    const list = document.getElementById('guestPlayerList');
    if (list) {
      list.textContent = '';
      players.forEach((player) => {
        const li = document.createElement('li');
        const avatar = document.createElement('span');
        avatar.className = 'av';
        avatar.textContent = (player.name || '؟').charAt(0);
        const label = document.createElement('span');
        label.textContent = player.name;
        li.append(avatar, label);
        if (player.host) {
          const hostTag = document.createElement('span');
          hostTag.className = 'tag';
          hostTag.textContent = 'المضيف';
          li.appendChild(hostTag);
        }
        if (state.readyIds.has(player.id)) {
          const readyTag = document.createElement('span');
          readyTag.className = 'tag ready';
          readyTag.textContent = 'جاهز';
          li.appendChild(readyTag);
        }
        if (ML.friends && typeof ML.friends.markFor === 'function') {
          const pid = player.pid || (ML.friends.roomPid ? ML.friends.roomPid(player.id) : '');
          const mark = ML.friends.markFor(pid, player.name, player.id === state.youId);
          if (mark) li.insertAdjacentHTML('beforeend', mark);
        }
        list.appendChild(li);
      });
    }
    const mode = state.setupMode;
    const target = state.setupTarget;
    const millionSetup = state.setupPlayMode === 'million';
    setText(
      'guestModeLine',
      mode
        ? (millionSetup ? 'وضع المليون · ' : 'نمط المنافسة: ') +
          modeLabel(mode) +
          (millionSetup ? ' · 15 سؤالًا' : ' · هدف ' + target + ' نقطة')
        : 'نمط المنافسة: بانتظار اختيار المضيف…'
    );
    const teamsBox = document.getElementById('guestTeams');
    if (teamsBox) {
      if (state.setupMode === 'team' && state.setupTeams.length === 2) {
        renderTeams(teamsBox, state.setupTeams, players, TEAM_TARGET);
      } else {
        teamsBox.textContent = '';
        teamsBox.hidden = true;
      }
    }
    const guests = players.filter((player) => !player.host);
    const readyGuests = guests.filter((player) => state.readyIds.has(player.id)).length;
    setText(
      'guestReadyStatus',
      (state.readyIds.has(state.youId) ? 'أنت جاهز. ' : 'لم تُسجَّل جاهزيتك بعد. ') +
        readyGuests + '/' + guests.length + ' جاهز'
    );
    if (!state.guestReadyPending) state.guestReady = state.readyIds.has(state.youId);
    const readyButton = document.getElementById('guestReadyToggle');
    if (readyButton) {
      readyButton.textContent = state.guestReady ? 'إلغاء جاهزيتي' : 'أنا جاهز';
      readyButton.disabled = state.guestReadyPending;
    }
    setText('guestWaitingMsg', '');
  }

  function applySetup(payload) {
    if (state.role !== 'guest') return;
    if (payload && payload.settings && typeof payload.settings === 'object') {
      const s = payload.settings;
      state.roomSettings = { difficulty: String(s.difficulty || 'mixed'), timer: Number(s.timer) || 0, count: Number(s.count) || 0, lifelines: s.lifelines !== false, change: !!s.change };
    }
    if (Array.isArray(payload.players)) {
      state.setupPlayers = payload.players
        .filter((player) => player && player.id && player.name)
        .map((player) => ({
          id: String(player.id),
          pid: /^\d{7,12}$/.test(String(player.pid || '')) ? String(player.pid) : '',
          name: String(player.name).slice(0, 24),
          host: !!player.host,
        }));
    }
    state.setupMode = payload.mode === 'team' || payload.mode === 'ffa4' || payload.mode === 'duel' || payload.mode === 'triple'
      ? payload.mode
      : null;
    state.setupTarget = Number(payload.target) || (state.setupMode ? targetFor(state.setupMode) : 0);
    state.setupPlayMode = payload.playMode === 'million' ? 'million' : 'points';
    state.setupTeams = Array.isArray(payload.teams) ? payload.teams.slice() : [];
    if (Array.isArray(payload.ready)) state.readyIds = new Set(payload.ready.map(String));
    else if (Array.isArray(payload.players)) {
      state.readyIds = new Set(payload.players.filter((player) => player.ready).map((player) => String(player.id)));
    }
    state.guestReady = state.readyIds.has(state.youId);
    state.guestReadyPending = false;
    renderGuestWaiting();
  }

  function showGuestWaiting() {
    state.waiting = true;
    if (ML.settingsUI && ML.settingsUI.lanShow) ML.settingsUI.lanShow('guestWaiting');
    renderGuestWaiting();
    // Leaving the join form after a confirmed JOIN_ACCEPTED is the only
    // moment at which the keyboard is dismissed automatically.
    try {
      if (document.activeElement && typeof document.activeElement.blur === 'function') {
        document.activeElement.blur();
      }
    } catch (_) {
      /* no active element */
    }
  }

  function localPlayer() {
    return (
      state.players.find((player) => player.id === state.youId) || {
        id: state.youId,
        name: 'أنت',
      }
    );
  }

  function opponentPlayers() {
    if (state.mode === 'team') {
      const teamIndex = state.teams.findIndex((team) => team.indexOf(state.youId) >= 0);
      const oppIndex = teamIndex === 0 ? 1 : 0;
      return (state.teams[oppIndex] || [])
        .map((id) => state.players.find((player) => player.id === id))
        .filter(Boolean);
    }
    return state.players.filter((player) => player.id !== state.youId);
  }

  function answerButtons() {
    return $$('#lanAnswers .a');
  }

  /* The tournament screen shows the real player and opponent names from the
     host roster. The two cards share one component/class so both lines keep
     exactly the same width, height and type scale. */
  function renderScoreboard() {
    const selfName = document.getElementById('lanSelfName');
    const selfScore = document.getElementById('lanSelfScore');
    const oppName = document.getElementById('lanOppName');
    const oppScore = document.getElementById('lanOppScore');
    const selfLabel = document.getElementById('lanSelfLabel');
    const oppLabel = document.getElementById('lanOppLabel');
    if (!selfName || !oppName) return;
    if (!state.players.length) {
      selfName.textContent = '—';
      oppName.textContent = '—';
      return;
    }
    const teamMode = state.mode === 'team';
    const myTeam = teamMode ? state.teams.findIndex((team) => team.indexOf(state.youId) >= 0) : -1;
    const oppTeam = teamMode ? (myTeam === 0 ? 1 : 0) : -1;
    const others = opponentPlayers();
    const self = localPlayer();
    if (selfLabel) selfLabel.textContent = teamMode ? 'فريقك' : 'أنت';
    if (oppLabel) {
      oppLabel.textContent = teamMode
        ? 'الفريق المنافس'
        : others.length > 1
          ? 'المنافسون'
          : 'المنافس';
    }
    if (teamMode) {
      selfName.textContent = (state.teams[myTeam] || []).map((id) => playerName(id)).join(' + ') || '—';
      oppName.textContent = (state.teams[oppTeam] || []).map((id) => playerName(id)).join(' + ') || '—';
      selfScore.textContent = String(state.scores[myTeam] || 0) + ' / ' + state.target;
      oppScore.textContent = String(state.scores[oppTeam] || 0) + ' / ' + state.target;
    } else if (isMillion()) {
      const money = (v) => formatMoney(Number(v || 0));
      selfName.textContent = self.name || '—';
      oppName.textContent = others.map((player) => player.name).join(' · ') || '—';
      selfScore.textContent = money(state.prizes[state.youId]);
      oppScore.textContent = others.map((player) => money(state.prizes[player.id])).join(' · ') || formatMoney(0);
    } else {
      selfName.textContent = self.name || '—';
      oppName.textContent = others.map((player) => player.name).join(' · ') || '—';
      selfScore.textContent = String(state.scores[state.youId] || 0);
      oppScore.textContent = others.map((player) => String(state.scores[player.id] || 0)).join(' · ') || '0';
    }
  }

  /* Million-mode ladder inside the tournament. Points mode never shows it. */
  function renderLanLadder() {
    const aside = document.getElementById('lanLadderSide');
    const list = document.getElementById('lanLadderSideList');
    const game = document.getElementById('lanGame');
    const visible = isMillion() && state.active;
    if (game) game.classList.toggle('million', visible);
    if (aside) aside.hidden = !visible;
    if (!visible || !list) return;
    const current = Number(
      state.role === 'host' ? state.progress[state.youId] : state.round
    );
    list.textContent = '';
    for (let i = MILLION_PRIZES.length - 1; i >= 0; i -= 1) {
      const step = document.createElement('div');
      let cls = 'step';
      if (MILLION_SAFE.includes(i)) cls += ' safe';
      if (i === current) cls += ' cur';
      else if (i < current) cls += ' done';
      if (i === MILLION_PRIZES.length - 1) cls += ' top';
      step.className = cls;
      const number = document.createElement('span');
      number.textContent = String(i + 1);
      const prize = document.createElement('b');
      prize.textContent = formatMoney(MILLION_PRIZES[i]);
      step.append(number, prize);
      if (i === MILLION_PRIZES.length - 1) step.setAttribute('aria-label', 'الجائزة الكبرى مليون');
      list.appendChild(step);
    }
  }

  function renderLifelines() {
    const box = document.getElementById('lanLifelines');
    if (box) box.hidden = !state.lifelinesEnabled;
    $$('#lanLifelines .life').forEach((button) => {
      const type = button.dataset.life;
      button.disabled =
        !state.lifelinesEnabled ||
        !state.active ||
        state.phase !== 'answering' ||
        state.localAnswered ||
        !!state.used[type];
    });
  }

  function clearTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function clearNextTimers() {
    if (state.revealTimerId) {
      clearTimeout(state.revealTimerId);
      state.revealTimerId = null;
    }
    if (state.targetEndTimerId) {
      clearTimeout(state.targetEndTimerId);
      state.targetEndTimerId = null;
    }
    state.pendingQuestion = null;
  }

  const LAN_RING_LEN = 163.4;
  function renderTimer() {
    const timer = document.getElementById('lanTimer');
    if (timer) {
      const left = Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000));
      if (left <= 5 && left > 0 && state.phase === 'answering' && !state.localAnswered) {
        if (state.lastTickSecond !== left) {
          state.lastTickSecond = left;
          if (ML.audio) ML.audio.play('countdown');
        }
      } else {
        state.lastTickSecond = -1;
      }
      timer.textContent = String(left);
    }
    const ring = document.getElementById('lanTimerRing');
    const progress = document.getElementById('lanTimerProgress');
    if (progress) {
      const span = Math.max(1, state.questionMs || ANSWER_MS);
      const frac = Math.max(0, Math.min(1, (state.deadline - Date.now()) / span));
      progress.style.strokeDashoffset = String(Math.round(LAN_RING_LEN * (1 - frac)));
    }
    if (ring) ring.classList.toggle('warn', state.deadline - Date.now() <= 10000);
  }

  function startMatchTimer(durationMs) {
    clearTimer();
    if (durationMs) {
      state.questionMs = Math.max(1, Number(durationMs) || ANSWER_MS);
      state.deadline = Date.now() + state.questionMs;
    } else if (!state.questionMs) {
      state.questionMs = ANSWER_MS;
    }
    renderTimer();
    state.timerId = setInterval(() => {
      renderTimer();
      if (state.phase === 'answering' && !state.localAnswered && Date.now() >= state.deadline) {
        submitLocalAnswer(-1, true);
      }
    }, 250);
  }

  function renderQuestion(question, round, durationMs) {
    if (ML.audio) ML.audio.play('question', round);
    if (!question || !Array.isArray(question.a)) return;
    state.question = {
      q: String(question.q || ''),
      a: question.a.map(String),
      c: Number(question.c),
    };
    state.round = round;
    state.localAnswered = false;
    state.phase = 'answering';
    state.lastResult = null;
    state.pendingQuestion = null;
    setText(
      'lanGameMode',
      modeLabel(state.mode) +
        ' · ' +
        (isMillion() ? 'وضع المليون' : state.role === 'host' ? 'المضيف' : 'لاعب')
    );
    setText(
      'lanRound',
      isMillion()
        ? 'السؤال ' + String(round + 1) + ' / ' + String(state.total) + ' · الجائزة ' + formatMoney(millionPrize(round))
        : 'السؤال ' + String(round + 1) + ' / ' + String(state.total) + ' · هدف ' + state.target
    );
    setText('lanQuestion', state.question.q);
    const answers = document.getElementById('lanAnswers');
    if (answers) {
      answers.textContent = '';
      state.question.a.forEach((answer, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'a';
        button.dataset.index = String(index);
        const letter = document.createElement('i');
        letter.textContent = ['أ', 'ب', 'ج', 'د'][index] || String(index + 1);
        const text = document.createElement('span');
        text.textContent = answer;
        button.append(letter, text);
        button.addEventListener('click', () => submitLocalAnswer(index, false));
        answers.appendChild(button);
      });
    }
    setText('lanAnswerState', '');
    renderScoreboard();
    renderLifelines();
    renderLanLadder();
    state.questionMs = Math.max(1, Number(durationMs) || ANSWER_MS);
    startMatchTimer(state.questionMs);
    const box = document.querySelector('#lanGame .question-box');
    if (box) {
      box.classList.remove('question-enter');
      void box.offsetWidth;
      box.classList.add('question-enter');
    }
  }

  function disableAnswers() {
    answerButtons().forEach((button) => {
      button.disabled = true;
    });
  }

  function broadcastScores(extra) {
    if (state.role !== 'host' || !state.active) return;
    ML.lan.send({
      t: 'SCORE',
      scores: state.scores,
      teams: state.teams,
      mode: state.mode,
      playMode: state.matchPlayMode,
      prizes: isMillion() ? { ...state.prizes } : {},
      secured: isMillion() ? { ...state.secured } : {},
      target: state.target,
      total: state.total,
      targetReached: !!state.targetReached,
      playerId: extra && extra.playerId ? String(extra.playerId) : '',
      index: extra && Number.isInteger(extra.index) ? extra.index : -1,
      delta: extra && Number.isFinite(extra.delta) ? extra.delta : 0,
      correct: !!(extra && extra.correct),
      teamIndex: extra && Number.isInteger(extra.teamIndex) ? extra.teamIndex : -1,
    });
  }

  /* Host-authoritative scoring. An answer is accepted only once per player and
     per question index; progression is per player, so a fast player never
     waits for the opponent's question. */
  function hostRecordAnswer(playerId, index, choice) {
    if (state.role !== 'host' || !state.active) return { ok: false };
    if (!state.connected.has(playerId)) return { ok: false };
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0 || idx >= state.total) return { ok: false };
    if (Number(state.progress[playerId]) !== idx) return { ok: false };
    const key = playerId + ':' + idx;
    if (state.answerLog.has(key)) return { ok: false };
    const question = state.session[idx];
    if (!question) return { ok: false };
    const pick = Number(choice);
    if (!Number.isInteger(pick) || pick < -1 || pick >= question.a.length) return { ok: false };
    state.answerLog.set(key, pick);
    const correct = pick === Number(question.c);
    if (isMillion()) {
      const prevPrize = Number(state.prizes[playerId]) || 0;
      const prevSecured = Number(state.secured[playerId]) || 0;
      if (correct) {
        const prize = millionPrize(idx);
        state.prizes[playerId] = prize;
        const securedPrize = millionSecuredAfter(idx);
        state.secured[playerId] = Math.max(prevSecured, securedPrize);
        if (idx >= state.total - 1) state.finishedPrize[playerId] = prize;
      } else {
        state.prizes[playerId] = prevSecured;
        state.eliminated[playerId] = true;
        state.finishedPrize[playerId] = prevSecured;
      }
      broadcastScores({ playerId, index: idx, delta: correct ? 1 : 0, correct });
      renderScoreboard();
      renderLanLadder();
      if (!correct && state.eliminated[playerId]) {
        state.finished.add(playerId);
        if (playerId !== state.youId) {
          ML.lan.send({
            t: 'PLAYER_OUT',
            id: playerId,
            prize: Number(state.prizes[playerId]) || 0,
            prizes: { ...state.prizes },
          });
        }
        sendQuestionTo(playerId); // no-op signals finish
        maybeEndAfterFinish();
      }
      return { ok: true, correct };
    }
    if (state.mode === 'team') {
      const teamIndex = state.teams.findIndex((team) => team.indexOf(playerId) >= 0);
      if (teamIndex < 0) return { ok: true, correct };
      const team = state.teams[teamIndex] || [];
      const mateId = team.find((id) => id !== playerId) || '';
      const pairKey = 'team:' + teamIndex + ':' + idx;
      const mateConnected = !!mateId && state.connected.has(mateId);
      const mateAnswered = !!mateId && state.answerLog.has(mateId + ':' + idx);
      if (mateId && mateConnected && mateAnswered && !state.answerLog.has(pairKey)) {
        state.answerLog.set(pairKey, 1);
        const mine = state.answerLog.get(key);
        const mate = state.answerLog.get(mateId + ':' + idx);
        const mineOk = mine === Number(question.c);
        const mateOk = mate === Number(question.c);
        const points = teamPointsFor((mineOk ? 1 : 0) + (mateOk ? 1 : 0));
        state.scores[teamIndex] = (Number(state.scores[teamIndex]) || 0) + points;
        broadcastScores({ playerId, index: idx, delta: points, teamIndex, correct });
        renderScoreboard();
        if (state.scores[teamIndex] >= state.target) markTargetReached();
      } else if (!mateId || !mateConnected) {
        /* A disconnected teammate can no longer complete the pair. The old
           shared-round rule still gave the remaining teammate one point for a
           correct answer, so preserve that rule without waiting for anyone. */
        if (state.answerLog.has(pairKey)) return { ok: true, correct };
        state.answerLog.set(pairKey, 1);
        const points = correct ? 1 : 0;
        state.scores[teamIndex] = (Number(state.scores[teamIndex]) || 0) + points;
        broadcastScores({ playerId, index: idx, delta: points, teamIndex, correct });
        renderScoreboard();
        if (state.scores[teamIndex] >= state.target) markTargetReached();
      } else {
        broadcastScores({ playerId, index: idx, delta: 0, teamIndex, correct });
      }
      return { ok: true, correct };
    }
    const delta = correct ? 1 : 0;
    state.scores[playerId] = (Number(state.scores[playerId]) || 0) + delta;
    broadcastScores({ playerId, index: idx, delta, correct });
    renderScoreboard();
    if (state.scores[playerId] >= state.target) markTargetReached();
    return { ok: true, correct };
  }

  function markTargetReached() {
    if (state.targetReached || state.role !== 'host' || !state.active) return;
    state.targetReached = true;
    clearTimer();
    if (state.revealTimerId) {
      clearTimeout(state.revealTimerId);
      state.revealTimerId = null;
    }
    state.phase = 'ending';
    disableAnswers();
    renderLifelines();
    setText('lanAnswerState', '');
    broadcastScores({});
    state.targetEndTimerId = setTimeout(() => {
      state.targetEndTimerId = null;
      if (!state.active) return;
      const keys = state.mode === 'team' ? ['0', '1'] : state.players.map((player) => player.id);
      const winners = keys.filter((key) => (Number(state.scores[key]) || 0) >= state.target);
      endMatch('target', winners);
    }, TARGET_GRACE_MS);
  }

  function sendQuestionTo(playerId) {
    if (state.role !== 'host' || !state.active) return;
    if (state.targetReached) return;
    if (!state.connected.has(playerId) || playerId === state.youId) return;
    if (isMillion() && state.eliminated[playerId]) {
      state.finished.add(playerId);
      maybeEndAfterFinish();
      return;
    }
    if (state.finished.has(playerId)) return;
    const next = (Number(state.progress[playerId]) || 0) + 1;
    if (next >= state.total) {
      state.finished.add(playerId);
      maybeEndAfterFinish();
      return;
    }
    const question = state.session[next];
    if (!question) {
      state.finished.add(playerId);
      maybeEndAfterFinish();
      return;
    }
    state.progress[playerId] = next;
    ML.lan.send({
      t: 'QUESTION',
      to: playerId,
      round: next,
      total: state.total,
      durationMs: answerMs(),
      question: {
        q: question.q,
        a: question.a.slice(),
        c: Number(question.c),
      },
    });
  }

  function maybeEndAfterFinish() {
    if (state.role !== 'host' || !state.active) return;
    if (state.targetReached) return;
    const live = state.players.filter((player) => state.connected.has(player.id));
    if (!live.length) return;
    if (live.every((player) => state.finished.has(player.id))) {
      endMatch(isMillion() ? 'million_finished' : 'questions_exhausted');
    }
  }

  function submitLocalAnswer(index, isTimeout) {
    if (!state.active || state.phase !== 'answering' || state.localAnswered) return;
    const question = state.question;
    if (!question) return;
    let pick = Number(index);
    let timeout = !!isTimeout;
    if (!timeout && Date.now() > state.deadline) timeout = true;
    if (timeout) pick = -1;
    if (!Number.isInteger(pick) || pick < -1 || pick >= question.a.length) pick = -1;
    state.localAnswered = true;
    state.phase = 'reveal';
    clearTimer();
    renderLifelines();
    const buttons = answerButtons();
    buttons.forEach((button, buttonIndex) => {
      button.disabled = true;
      button.classList.toggle('selected', buttonIndex === pick);
      if (buttonIndex === question.c) button.classList.add('correct');
      if (!timeout && buttonIndex === pick && pick !== question.c) button.classList.add('wrong');
    });
    if (timeout) {
      setText('lanAnswerState', 'لم تُسجَّل إجابة لهذا السؤال. السؤال التالي…');
    } else if (pick === question.c) {
      setText('lanAnswerState', 'السؤال التالي بعد لحظات…');
    } else {
      setText('lanAnswerState', 'السؤال التالي بعد لحظات…');
    }
    if (ML.audio) ML.audio.play(pick === question.c ? 'correct' : 'wrong');
    if (ML.nav && typeof ML.nav.flashScreen === 'function') {
      ML.nav.flashScreen(pick === question.c ? 'good' : 'bad');
    }
    if (state.role === 'host') {
      const result = hostRecordAnswer(state.youId, state.round, pick);
      if (!result.ok && !state.finished.has(state.youId) && state.phase !== 'ending') {
        setText('lanAnswerState', 'تعذّر تسجيل الإجابة محليًا. تحقق من حالة المباراة.');
      }
    } else {
      const sent = ML.lan.send({ t: 'ANSWER', round: state.round, choice: pick });
      if (!sent) setText('lanAnswerState', 'تعذّر إرسال الإجابة — تحقق من اتصالك بالمضيف.');
    }
    if (state.phase === 'ending') return;
    state.revealTimerId = setTimeout(advanceAfterLocalReveal, LOCAL_REVEAL_MS);
  }

  function advanceAfterLocalReveal() {
    state.revealTimerId = null;
    if (!state.active) return;
    if (state.phase === 'ending' || state.phase === 'ended') return;
    if (isMillion() && state.eliminated[state.youId]) {
      state.finished.add(state.youId);
      state.phase = 'finished';
      disableAnswers();
      renderLifelines();
      renderLanLadder();
      setText('lanAnswerState', 'بانتظار بقية اللاعبين لاعتماد النتيجة النهائية من المضيف.');
      if (state.role === 'host') maybeEndAfterFinish();
      return;
    }
    const next = state.round + 1;
    if (state.role === 'host') {
      if (state.targetReached) return;
      if (next >= state.total) {
        state.finished.add(state.youId);
        state.phase = 'finished';
        disableAnswers();
        renderLifelines();
        setText('lanAnswerState', '');
        maybeEndAfterFinish();
        return;
      }
      showHostQuestion(next);
      return;
    }
    if (next >= state.total) {
      state.finished.add(state.youId);
      state.phase = 'finished';
      disableAnswers();
      renderLifelines();
      setText('lanAnswerState', '');
      return;
    }
    state.phase = 'waiting_next';
    setText('lanAnswerState', '');
    renderLifelines();
    if (state.pendingQuestion && Number(state.pendingQuestion.round) === next) {
      const pending = state.pendingQuestion;
      state.pendingQuestion = null;
      showGuestQuestion(pending);
    }
  }

  function showHostQuestion(index) {
    if (state.role !== 'host' || !state.active || state.targetReached) return;
    if (index > 0 && ML.audio) ML.audio.play('next');
    if (index >= state.total) {
      state.finished.add(state.youId);
      state.phase = 'finished';
      disableAnswers();
      renderLifelines();
      setText('lanAnswerState', '');
      maybeEndAfterFinish();
      return;
    }
    const question = state.session[index];
    if (!question) {
      state.finished.add(state.youId);
      maybeEndAfterFinish();
      return;
    }
    state.progress[state.youId] = index;
    renderQuestion(
      { q: question.q, a: question.a.slice(), c: Number(question.c) },
      index,
      answerMs()
    );
  }

  function showGuestQuestion(payload) {
    if (state.role !== 'guest' || !state.active) return;
    const index = Number(payload.round);
    if (!Number.isInteger(index) || index < 0) return;
    const raw = payload.question;
    if (!raw || typeof raw.q !== 'string' || !Array.isArray(raw.a) || raw.a.length !== 4) return;
    const correct = Number(raw.c);
    if (!Number.isInteger(correct) || correct < 0 || correct >= raw.a.length) return;
    state.total = Number(payload.total) || state.total;
    renderQuestion(
      { q: raw.q, a: raw.a.map(String), c: correct },
      index,
      Number(payload.durationMs) || ANSWER_MS
    );
  }

  function beginGuestQuestion(payload) {
    if (state.role !== 'guest' || !state.active) return;
    if (payload.to && String(payload.to) !== state.youId) return;
    const index = Number(payload.round);
    if (!Number.isInteger(index) || index < 0) return;
    if (state.phase === 'reveal') {
      if (index === state.round + 1) state.pendingQuestion = payload;
      return;
    }
    if (state.phase === 'starting') {
      if (index === 0) showGuestQuestion(payload);
      return;
    }
    if (state.phase === 'answering' && !state.localAnswered) return;
    if (state.phase === 'waiting_next' && index === state.round + 1) {
      showGuestQuestion(payload);
      return;
    }
    if (index === state.round + 1) showGuestQuestion(payload);
  }

  function applyGuestScores(payload) {
    if (state.role !== 'guest') return;
    if (payload.scores && typeof payload.scores === 'object') {
      const next = {};
      Object.keys(payload.scores).forEach((key) => {
        next[key] = Number(payload.scores[key]) || 0;
      });
      state.scores = next;
    }
    if (payload.prizes && typeof payload.prizes === 'object') {
      const nextPrizes = {};
      Object.keys(payload.prizes).forEach((key) => {
        nextPrizes[key] = Number(payload.prizes[key]) || 0;
      });
      state.prizes = nextPrizes;
    }
    if (payload.secured && typeof payload.secured === 'object') {
      const nextSecured = {};
      Object.keys(payload.secured).forEach((key) => {
        nextSecured[key] = Number(payload.secured[key]) || 0;
      });
      state.secured = nextSecured;
    }
    if (Array.isArray(payload.teams)) state.teams = payload.teams;
    if (payload.target) state.target = Number(payload.target) || state.target;
    renderScoreboard();
    renderLanLadder();
    if (payload.targetReached) {
      clearTimer();
      state.phase = 'ending';
      disableAnswers();
      renderLifelines();
      setText('lanAnswerState', '');
    }
  }

  /* Local lifelines: the tournament reuses the same modal/UI patterns and the
     same audience algorithm as the Classic engine. Each lifeline is once per
     match and only affects the local player's current question. */
  function useLanLifeline(type) {
    if (!state.active || state.phase !== 'answering' || state.localAnswered) return;
    if (!state.lifelinesEnabled || state.used[type]) return;
    if (type !== 'fifty' && type !== 'audience' && type !== 'friend') return;
    const question = state.question;
    if (!question) return;
    state.used[type] = true;
    renderLifelines();
    const LIFE_SOUND = { fifty: 'fifty', audience: 'audience', friend: 'friend' };
    if (ML.audio) ML.audio.play(LIFE_SOUND[type] || 'select');
    const buttons = answerButtons();
    if (type === 'fifty') {
      const wrongIndexes = buttons
        .map((button, index) => index)
        .filter((index) => index !== question.c)
        .sort(() => Math.random() - 0.5)
        .slice(0, 2);
      wrongIndexes.forEach((index) => {
        const button = buttons[index];
        if (!button) return;
        button.disabled = true;
        button.classList.add('fifty-removed');
        button.setAttribute('aria-disabled', 'true');
      });
      if (ML.lifefx) ML.lifefx.fifty(wrongIndexes.map((i) => buttons[i]));
      setText('lanAnswerState', 'استُبعدت إجابتان غير صحيحتين — الوقت مستمر.');
      return;
    }
    if (type === 'audience') {
      const correct = 45 + Math.floor(Math.random() * 36);
      let left = 100 - correct;
      const wrongValues = [];
      for (let i = 0; i < 2; i += 1) {
        const value = Math.floor(Math.random() * (left + 1));
        wrongValues.push(value);
        left -= value;
      }
      wrongValues.push(left);
      wrongValues.sort(() => Math.random() - 0.5);
      const values = [0, 0, 0, 0];
      values[question.c] = correct;
      let cursor = 0;
      for (let i = 0; i < 4; i += 1) {
        if (i !== question.c) {
          values[i] = wrongValues[cursor];
          cursor += 1;
        }
      }
      if (ML.lifefx) ML.lifefx.audience({ values, pause: false, buttons: answerButtons });
      setText('lanAnswerState', 'اطّلعت على تصويت الجمهور — الوقت مستمر.');
      return;
    }
    if (ML.lifefx) ML.lifefx.friend({ index: question.c, text: question.a[question.c] || '', pause: false, buttons: answerButtons });
    setText('lanAnswerState', 'استشرت صديقك — الوقت مستمر.');
  }

  function startHostMatch() {
    if (state.active) return false;
    const snap = hostSnapshot();
    if (!snap) return false;
    if (!canStart()) {
      if (snap.players.length < 2) toast('يلزم لاعبان على الأقل');
      else if (snap.players.length === 4 && !state.lobbyMode) toast('اختر نمط المنافسة أولًا');
      else toast('انتظر جاهزية جميع اللاعبين');
      return false;
    }
    if (!ML.bank || !ML.bank.count || !ML.bank.buildSession) {
      toast('بنك الأسئلة غير جاهز');
      return false;
    }
    const mode = modeForCount(snap.players.length, state.lobbyMode);
    if (!mode) return false;
    const settings = (ML.settingsUI && ML.settingsUI.lanSettings) || {};
    // LAN tournaments depend on the points-only mode since update 0.7.5.
    const playMode = 'points';
    const questionCount = playMode === 'million'
      ? MILLION_TOTAL
      : Math.min(100, Math.max(1, Number(settings.count) || (ML.bank && ML.bank.count) || 100));
    let session = [];
    try {
      session = ML.bank.buildSession({
        mode: 'classic',
        count: questionCount,
        difficulty: settings.difficulty || 'mixed',
        order: settings.order === 'random' ? 'random' : 'fixed',
      });
    } catch (_) {
      session = [];
    }
    if (!session.length) {
      toast('تعذّر تجهيز أسئلة البطولة');
      return false;
    }
    state.role = 'host';
    state.active = true;
    state.phase = 'starting';
    state.hostId = snap.hostId;
    state.youId = snap.hostId;
    state.players = snap.players.slice();
    state.connected = new Set(state.players.map((player) => player.id));
    state.mode = mode;
    state.matchPlayMode = playMode;
    state.target = playMode === 'million' ? 0 : targetFor(mode);
    state.teams = mode === 'team' ? state.lobbyTeams.map((team) => team.slice()) : [];
    state.scores = {};
    state.prizes = {};
    state.secured = {};
    state.eliminated = {};
    state.finishedPrize = {};
    state.players.forEach((player) => {
      state.scores[player.id] = 0;
      state.prizes[player.id] = 0;
      state.secured[player.id] = 0;
      state.eliminated[player.id] = false;
    });
    if (mode === 'team') {
      state.scores = { 0: 0, 1: 0 };
    }
    state.session = session;
    state.total = session.length;
    state.round = 0;
    state.progress = {};
    state.finished = new Set();
    state.answerLog = new Map();
    state.localAnswered = false;
    state.used = {};
    state.pendingQuestion = null;
    state.targetReached = false;
    state.lifelinesEnabled = settings.lifelines !== false;
    state.players.forEach((player) => {
      state.progress[player.id] = -1;
    });
    clearTimer();
    clearNextTimers();
    state.lastResult = null;
    state.lastEnd = null;
    state.startedAt = Date.now();
    state.readyIds = new Set();
    state.lobbyMode = null;
    state.lobbyTeams = [];
    ML.lan.send({
      t: 'MATCH_START',
      mode: mode,
      playMode: playMode,
      prizes: [],
      target: state.target,
      teams: state.teams,
      players: state.players.map((player) => ({
        id: player.id,
        name: player.name,
        host: !!player.host,
      })),
      hostId: state.hostId,
      maxPlayers: 4,
      total: state.total,
      durationMs: answerMs(),
      lifelines: state.lifelinesEnabled,
    });
    if (ML.nav) ML.nav.show('lanGame');
    if (ML.audio) ML.audio.play('start');
    if (ML.audio) ML.audio.startMusic();
    renderLanLadder();
    showHostQuestion(0);
    state.players
      .filter((player) => player.id !== state.youId)
      .forEach((player) => sendQuestionTo(player.id));
    ML.audio.play('select');
    return true;
  }

  function beginGuestMatch(payload) {
    if (state.role !== 'guest') return;
    const lan = ML.lan.getState();
    const players = Array.isArray(payload.players)
      ? payload.players
          .filter((player) => player && player.id && player.name)
          .map((player) => ({
            id: String(player.id),
            name: String(player.name).slice(0, 24),
            host: !!player.host,
          }))
      : [];
    if (players.length < 2) return;
    state.active = true;
    state.waiting = false;
    state.phase = 'starting';
    state.youId = (lan.you && lan.you.id) || state.youId;
    state.hostId = payload.hostId || (players.find((player) => player.host) || {}).id || '';
    state.players = players;
    state.connected = new Set(players.map((player) => player.id));
    state.mode = payload.mode;
    state.matchPlayMode = payload.playMode === 'million' ? 'million' : 'points';
    state.prizes = {};
    state.secured = {};
    state.eliminated = {};
    state.finishedPrize = {};
    players.forEach((player) => {
      state.prizes[player.id] = 0;
      state.secured[player.id] = 0;
      state.eliminated[player.id] = false;
    });
    state.target = state.matchPlayMode === 'million' ? 0 : (Number(payload.target) || targetFor(payload.mode));
    state.teams = Array.isArray(payload.teams) ? payload.teams.slice() : [];
    state.scores = {};
    players.forEach((player) => {
      state.scores[player.id] = 0;
    });
    if (state.mode === 'team') state.scores = { 0: 0, 1: 0 };
    state.session = [];
    state.total = Math.max(1, Number(payload.total) || 0);
    state.round = -1;
    state.progress = {};
    state.finished = new Set();
    state.answerLog = new Map();
    state.localAnswered = false;
    state.used = {};
    state.pendingQuestion = null;
    state.targetReached = false;
    state.lifelinesEnabled = payload.lifelines !== false;
    clearTimer();
    clearNextTimers();
    state.lastResult = null;
    state.lastEnd = null;
    state.startedAt = Date.now();
    if (ML.nav) ML.nav.show('lanGame');
    if (ML.audio) ML.audio.play('start');
    if (ML.audio) ML.audio.startMusic();
    setText(
      'lanGameMode',
      modeLabel(state.mode) + ' · ' + (state.matchPlayMode === 'million' ? 'وضع المليون' : 'لاعب')
    );
    setText(
      'lanRound',
      state.matchPlayMode === 'million'
        ? 'السؤال 1 / ' + state.total + ' · الجائزة ' + formatMoney(millionPrize(0))
        : 'السؤال 1 / ' + state.total + ' · هدف ' + state.target
    );
    setText('lanQuestion', 'بانتظار السؤال الأول من المضيف…');
    const answers = document.getElementById('lanAnswers');
    if (answers) answers.textContent = '';
    setText('lanAnswerState', '');
    setText('lanTimer', String(Math.round(answerMs() / 1000)));
    state.deadline = Date.now() + answerMs();
    renderScoreboard();
    renderLifelines();
    renderLanLadder();
  }

  function highestScoreKeys(scores, keys) {
    if (!keys.length) return [];
    const best = Math.max.apply(null, keys.map((key) => Number(scores[key]) || 0));
    return keys.filter((key) => (Number(scores[key]) || 0) === best);
  }

  function endMatch(reason, explicitWinners) {
    if (state.role !== 'host') return;
    if (state.phase === 'ended' && state.lastEnd) return;
    const players = state.players.slice();
    const million = isMillion();
    const scoreKeys = state.mode === 'team' ? ['0', '1'] : players.map((player) => player.id);
    let winners = Array.isArray(explicitWinners) ? explicitWinners.map(String) : [];
    if (!winners.length && million) {
      // In million mode the highest secured prize wins, not the points total.
      const cashOf = (id) => Number(state.prizes[id]) || 0;
      const best = Math.max.apply(null, scoreKeys.map(cashOf));
      winners = scoreKeys.filter((id) => cashOf(id) === best);
    }
    if (!winners.length && (reason === 'host_ended' || reason === 'questions_exhausted')) {
      winners = highestScoreKeys(state.scores, scoreKeys);
    }
    state.phase = 'ended';
    state.active = false;
    state.localAnswered = true;
    clearTimer();
    clearNextTimers();
    renderLanLadder();
    const payload = {
      t: 'MATCH_END',
      reason: reason,
      winners: winners,
      scores: state.scores,
      teams: state.teams,
      mode: state.mode,
      playMode: state.matchPlayMode,
      prizes: { ...state.prizes },
      secured: { ...state.secured },
      target: state.target,
      players: players,
      round: state.round + 1,
      total: state.total,
      hostId: state.hostId,
    };
    state.lastEnd = payload;
    if (ML.audio) {
      ML.audio.stopMusic();
      ML.audio.stopAllSfx();
      const winnerIds = Array.isArray(winners) ? winners.map(String) : [];
      const mine = state.mode === 'team'
        ? String(state.teams.findIndex((t) => t.indexOf(state.youId) >= 0))
        : state.youId;
      ML.audio.play(winnerIds.indexOf(mine) >= 0 ? 'win' : 'finish');
    }
    ML.lan.send(payload);
    renderFinalResult(payload, true);
  }

  function guestMatchEnd(payload) {
    if (state.role !== 'guest') return;
    state.phase = 'ended';
    state.active = false;
    state.localAnswered = true;
    state.pendingQuestion = null;
    clearTimer();
    clearNextTimers();
    if (payload.scores && typeof payload.scores === 'object') {
      const next = {};
      Object.keys(payload.scores).forEach((key) => {
        next[key] = Number(payload.scores[key]) || 0;
      });
      state.scores = next;
    }
    if (Array.isArray(payload.teams)) state.teams = payload.teams;
    if (payload.mode) state.mode = payload.mode;
    if (payload.playMode) state.matchPlayMode = payload.playMode === 'million' ? 'million' : 'points';
    if (payload.prizes && typeof payload.prizes === 'object') {
      const nextPrizes = {};
      Object.keys(payload.prizes).forEach((key) => {
        nextPrizes[key] = Number(payload.prizes[key]) || 0;
      });
      state.prizes = nextPrizes;
    }
    if (payload.secured && typeof payload.secured === 'object') {
      const nextSecured = {};
      Object.keys(payload.secured).forEach((key) => {
        nextSecured[key] = Number(payload.secured[key]) || 0;
      });
      state.secured = nextSecured;
    }
    if (payload.target) state.target = Number(payload.target);
    if (payload.total) state.total = Number(payload.total) || state.total;
    if (Array.isArray(payload.players)) state.players = payload.players;
    state.lastEnd = payload;
    renderLanLadder();
    if (ML.audio) {
      ML.audio.stopMusic();
      ML.audio.stopAllSfx();
      const winnerIds = Array.isArray(payload.winners) ? payload.winners.map(String) : [];
      const mine = state.mode === 'team'
        ? String(state.teams.findIndex((t) => t.indexOf(state.youId) >= 0))
        : state.youId;
      ML.audio.play(winnerIds.indexOf(mine) >= 0 ? 'win' : 'finish');
    }
    renderFinalResult(payload, false);
  }

  function winnerDisplay(payload) {
    const winners = (payload.winners || []).map(String);
    if (payload.mode === 'team') {
      return winners.map((index) => {
        const label = index === '0' ? 'الفريق الأول' : 'الفريق الثاني';
        const members = Array.isArray(payload.teams && payload.teams[Number(index)])
          ? payload.teams[Number(index)].map((id) => playerName(id)).join(' + ')
          : '';
        return label + (members ? ' (' + members + ')' : '');
      });
    }
    return winners.map((id) => playerName(id));
  }

  function renderFinalResult(payload, isHost) {
    const players = Array.isArray(payload.players) && payload.players.length ? payload.players : state.players;
    const teams = Array.isArray(payload.teams) ? payload.teams : state.teams;
    const scores = payload.scores || state.scores;
    const target = Number(payload.target) || state.target || 0;
    const mode = payload.mode || state.mode;
    const million = (payload.playMode || state.matchPlayMode) === 'million';
    const prizes = payload.prizes || state.prizes || {};
    const winners = (payload.winners || []).map(String);
    const names = winnerDisplay({ ...payload, mode: mode, teams: teams });
    const bestPrize = players.reduce(
      (best, player) => Math.max(best, Number(prizes[player.id]) || 0),
      0
    );
    let title = 'انتهت البطولة';
    let text = '';
    if (payload.reason === 'host_disconnected' || payload.reason === 'host_closed') {
      title = 'انتهت الجلسة';
      text = 'انقطع اتصال المضيف أو أغلق الغرفة، لذلك لا يمكن متابعة البطولة.';
    } else if (million) {
      if (payload.reason === 'players_left') {
        title = names.length === 1 ? 'فاز ' + names[0] + ' — انسحب الباقي' : 'انتهت البطولة — لم يتبقَّ لاعبون';
        text = 'انتهت الجلسة بعد انقطاع اللاعبين. تُعتمد أعلى جائزة مضمونة لكل لاعب.';
      } else if (payload.reason === 'host_ended') {
        if (names.length === 1) {
          title = bestPrize > 0 ? 'فاز ' + names[0] + ' بجائزة ' + formatMoney(bestPrize) + '!' : 'أنهى المضيف البطولة — فاز ' + names[0];
        } else {
          title = 'أنهى المضيف البطولة';
        }
        text = 'أوقف المضيف المباراة. اعتمدت أعلى جائزة مضمونة لكل لاعب.';
      } else if (names.length === 1) {
        title = bestPrize > 0
          ? 'فاز ' + names[0] + ' بجائزة ' + formatMoney(bestPrize) + '!'
          : 'فاز ' + names[0];
        text = 'وضع المليون: أعلى جائزة مضمونة تفوز. النتيجة النهائية معتمدة من المضيف.';
      } else if (names.length > 1) {
        title = 'تعادل في وضع المليون — ' + formatMoney(bestPrize);
        text = 'وصل أكثر من لاعب إلى أعلى جائزة مضمونة. النتيجة النهائية معتمدة من المضيف.';
      } else {
        title = 'انتهت بطولة المليون';
        text = 'لم تُحتسب جائزة لأي لاعب. النتيجة النهائية معتمدة من المضيف.';
      }
    } else if (payload.reason === 'target') {
      if (names.length === 1) {
        title = 'فاز ' + names[0] + '!';
        text = 'تم الوصول إلى هدف ' + target + ' نقطة.';
      } else if (names.length > 1) {
        title = 'تعادل عند هدف الفوز!';
        text = 'وصل أكثر من منافس إلى ' + target + ' نقطة قبل اعتماد النتيجة النهائية.';
      }
    } else if (payload.reason === 'questions_exhausted') {
      if (names.length === 1) {
        title = 'انتهت الأسئلة — فاز ' + names[0];
      } else if (names.length > 1) {
        title = 'انتهت الأسئلة — تعادل';
      } else {
        title = 'انتهت الأسئلة';
      }
      text = 'أكمل جميع اللاعبين المتصلين الأسئلة دون أن يصل أحد إلى هدف ' + target + ' نقطة. النتيجة النهائية معتمدة من المضيف.';
    } else if (payload.reason === 'players_left') {
      title = names.length === 1 ? 'فاز ' + names[0] + ' — انسحب الباقي' : 'انتهت البطولة — لم يتبقَّ لاعبون';
      text = 'انتهت الجلسة بعد انقطاع أو مغادرة اللاعبين. لا تُحتسب نقاط إضافية.';
    } else if (payload.reason === 'team_left') {
      title = names.length === 1 ? 'فاز ' + names[0] + ' — انسحب الفريق الآخر' : 'انتهت البطولة';
      text = 'لم يتبقَّ أي لاعب متصل في أحد الفريقين.';
    } else if (payload.reason === 'host_ended') {
      title = names.length === 1 ? 'أنهى المضيف البطولة — فاز ' + names[0] : 'أنهى المضيف البطولة';
      text = 'تم إيقاف المباراة بواسطة المضيف. النتائج الحالية معتمدة.';
    } else {
      title = names.length === 1 ? 'فاز ' + names[0] : 'انتهت البطولة';
      text = 'تم إنهاء المباراة. النتيجة النهائية معتمدة من المضيف.';
    }
    setText('lanResultTitle', title);
    setText('lanResultText', text);

    // In-app notification (0.7.0): the LAN match result lands in the feed so
    // it can be revisited later. The banner itself is allowed here because
    // this is the result screen, not an active question screen.
    if (ML.notifications && typeof ML.notifications.push === 'function') {
      try {
        ML.notifications.push('lan', title, text || 'انتهت مباراة البطولة.');
      } catch (_) {
        /* notifications must never break the LAN result screen */
      }
    }

    const box = document.getElementById('lanFinalStandings');
    if (box) {
      box.textContent = '';
      if (million) {
        const sorted = players
          .slice()
          .sort((a, b) => (Number(prizes[b.id]) || 0) - (Number(prizes[a.id]) || 0));
        sorted.forEach((player, index) => {
          const row = document.createElement('div');
          row.className = 'standing-row' + (winners.indexOf(player.id) >= 0 ? ' winner' : '');
          const name = document.createElement('strong');
          name.textContent = (index + 1) + '. ' + player.name + (player.id === state.youId ? ' (أنت)' : '');
          const prize = document.createElement('b');
          prize.className = 'lan-prz';
          prize.textContent = formatMoney(prizes[player.id]);
          row.append(name, prize);
          box.appendChild(row);
        });
      } else if (mode === 'team') {
        ['0', '1'].forEach((key, index) => {
          const row = document.createElement('div');
          row.className = 'standing-row' + (winners.indexOf(key) >= 0 ? ' winner' : '');
          const name = document.createElement('strong');
          name.textContent = (index === 0 ? 'الفريق الأول' : 'الفريق الثاني') +
            ' · ' + (Array.isArray(teams[index]) ? teams[index].map((id) => playerName(id)).join(' + ') : '');
          const score = document.createElement('b');
          score.textContent = String(scores[key] || 0) + ' / ' + target;
          row.append(name, score);
          box.appendChild(row);
        });
      } else {
        const sorted = players.slice().sort((a, b) => (Number(scores[b.id]) || 0) - (Number(scores[a.id]) || 0));
        sorted.forEach((player, index) => {
          const row = document.createElement('div');
          row.className = 'standing-row' + (winners.indexOf(player.id) >= 0 ? ' winner' : '');
          const name = document.createElement('strong');
          name.textContent = (index + 1) + '. ' + player.name + (player.id === state.youId ? ' (أنت)' : '');
          const score = document.createElement('b');
          score.textContent = String(scores[player.id] || 0) + ' / ' + target;
          row.append(name, score);
          box.appendChild(row);
        });
      }
    }
    const rounds = Number(payload.round) || state.round + 1;
    const total = Number(payload.total) || state.total || rounds;
    setText(
      'lanResultMeta',
      million
        ? 'وضع المليون · النمط: ' + modeLabel(mode) + ' · الأسئلة: ' + total +
          ' · الجائزة الكبرى: ' + formatMoney(MILLION_PRIZES[MILLION_PRIZES.length - 1]) +
          ' · النتائج معتمدة من المضيف.' + (isHost ? ' أنت المضيف.' : '')
        : 'النمط: ' + modeLabel(mode) + ' · الهدف: ' + target + ' نقطة · الأسئلة: ' + total +
          ' · النقاط والأسئلة معتمدة من المضيف.' + (isHost ? ' أنت المضيف.' : '')
    );
    if (ML.nav) ML.nav.show('lanResult', false);
    ML.audio.play(names.length ? 'win' : 'wrong');
  }

  function handleGameMessage(payload) {
    if (!payload || typeof payload !== 'object') return;
    const type = String(payload.t || '');
    if (!type) return;
    if (state.role === 'host') {
      if (type === 'READY') {
        if (state.active) return;
        const sender = String(payload.senderId || '');
        if (!sender || !state.lobbyPlayers.some((player) => player.id === sender)) return;
        if (payload.ready) state.readyIds.add(sender);
        else state.readyIds.delete(sender);
        renderHostLobby();
        broadcastReady();
        return;
      }
      if (type === 'ANSWER') {
        if (!state.active) return;
        const sender = String(payload.senderId || '');
        if (!sender || sender === state.youId || !state.connected.has(sender)) return;
        const result = hostRecordAnswer(sender, payload.round, payload.choice);
        if (result.ok) {
          sendQuestionTo(sender);
          maybeEndAfterFinish();
        }
        return;
      }
      return;
    }
    if (state.role !== 'guest') return;
    switch (type) {
      case 'MATCH_SETUP':
        if (!state.active) applySetup(payload);
        break;
      case 'READY_STATE':
        if (!state.active) {
          if (Array.isArray(payload.ready)) state.readyIds = new Set(payload.ready.map(String));
          if (Array.isArray(payload.players)) state.setupPlayers = payload.players;
          state.guestReady = state.readyIds.has(state.youId);
          state.guestReadyPending = false;
          renderGuestWaiting();
        }
        break;
      case 'MATCH_START':
        beginGuestMatch(payload);
        break;
      case 'QUESTION':
        beginGuestQuestion(payload);
        break;
      case 'SCORE':
        applyGuestScores(payload);
        break;
      case 'PLAYER_OUT':
        if (payload.id && String(payload.id) === state.youId) {
          state.eliminated[state.youId] = true;
          if (payload.prizes && typeof payload.prizes === 'object') {
            const nextPrizes = {};
            Object.keys(payload.prizes).forEach((key) => {
              nextPrizes[key] = Number(payload.prizes[key]) || 0;
            });
            state.prizes = nextPrizes;
          } else if (payload.prize != null) {
            state.prizes[state.youId] = Number(payload.prize) || 0;
          }
          renderScoreboard();
          renderLanLadder();
        }
        break;
      case 'MATCH_END':
        guestMatchEnd(payload);
        break;
      case 'PLAYER_LEFT':
        if (payload.id) state.connected.delete(String(payload.id));
        break;
      default:
        break;
    }
  }

  function onRoomState(payload) {
    if (state.role === 'host') {
      if (state.active) {
        const present = new Set(
          (ML.lan.getState().players || []).map((player) => player.id || '').filter(Boolean)
        );
        if (present.size) {
          const lost = state.players.filter((player) => !present.has(player.id));
          lost.forEach((player) => {
            if (state.connected.delete(player.id)) {
              ML.lan.send({ t: 'PLAYER_LEFT', id: player.id });
            }
          });
        }
        if (state.connected.size < 2) {
          const remaining = state.players.filter((player) => state.connected.has(player.id));
          const winner = remaining.length ? remaining[0].id : '';
          endMatch('players_left', winner ? [winner] : []);
          return;
        }
        if (state.mode === 'team') {
          const liveTeams = state.teams.map((team) => team.filter((id) => state.connected.has(id)).length);
          if (liveTeams[0] === 0 || liveTeams[1] === 0) {
            const winnerTeam = liveTeams[0] === 0 ? (liveTeams[1] > 0 ? '1' : '') : '0';
            endMatch('team_left', winnerTeam ? [winnerTeam] : []);
            return;
          }
        }
        maybeEndAfterFinish();
      } else {
        syncHostLobby();
      }
      return;
    }
    if (state.role === 'guest' && !state.active && state.waiting) {
      // Guest player list is mirrored by MATCH_SETUP; only refresh names if the
      // host hasn't sent a setup yet.
      if (!state.setupPlayers.length) renderGuestWaiting();
    }
  }

  function onJoinAccepted() {
    if (ML.lan.getState().role !== 'guest') return;
    state.role = 'guest';
    state.youId = (ML.lan.getState().you && ML.lan.getState().you.id) || state.youId;
    state.setupPlayers = [];
    state.setupTeams = [];
    state.setupMode = null;
    state.setupTarget = 0;
    state.setupPlayMode = 'points';
    state.readyIds = new Set();
    state.guestReady = false;
    state.guestReadyPending = false;
    showGuestWaiting();
  }

  function onLinkLost(reason) {
    if (state.role === 'guest' && (state.active || state.phase === 'ended')) {
      state.active = false;
      state.phase = 'ended';
      state.localAnswered = true;
      clearTimer();
      clearNextTimers();
      renderFinalResult(
        {
          reason: reason === 'room_closed' ? 'host_closed' : 'host_disconnected',
          winners: [],
          scores: state.scores,
          teams: state.teams,
          mode: state.mode,
          target: state.target,
          players: state.players,
          round: state.round + 1,
          total: state.total,
        },
        false
      );
    }
  }

  function onRoomClosed() {
    if (state.role === 'guest' && state.active) onLinkLost('room_closed');
    if (state.role === 'guest' && !state.active && state.waiting) {
      if (ML.settingsUI && ML.settingsUI.handleGuestLinkLost) {
        ML.settingsUI.handleGuestLinkLost('room_closed');
      }
      state.waiting = false;
    }
  }

  function resetLocalMatch() {
    clearTimer();
    clearNextTimers();
    state.active = false;
    state.phase = 'idle';
    state.players = [];
    state.connected = new Set();
    state.teams = [];
    state.mode = null;
    state.matchPlayMode = 'points';
    state.target = 0;
    state.scores = {};
    state.prizes = {};
    state.secured = {};
    state.eliminated = {};
    state.finishedPrize = {};
    state.session = [];
    state.total = 0;
    state.question = null;
    state.round = 0;
    state.progress = {};
    state.finished = new Set();
    state.answerLog = new Map();
    state.localAnswered = false;
    state.used = {};
    state.pendingQuestion = null;
    state.targetReached = false;
    state.lifelinesEnabled = true;
    state.lastResult = null;
    state.lastEnd = null;
    state.waiting = false;
    state.lobbyPlayers = [];
    state.readyIds = new Set();
    state.lobbyMode = null;
    state.lobbyTeams = [];
    state.rosterSignature = '';
    state.lastSetupSignature = '';
    state.setupPlayers = [];
    state.setupTeams = [];
    state.setupMode = null;
    state.setupTarget = 0;
    state.setupPlayMode = 'points';
    state.guestReady = false;
    state.guestReadyPending = false;
  }

  function requestQuitMatch() {
    if (!state.active) {
      returnToLan();
      return;
    }
    if (state.role === 'host') {
      ML.nav.modal('إنهاء البطولة', {
        text: 'هل تريد إنهاء المباراة وإعلان النتائج الحالية لجميع اللاعبين؟',
      }, [
        { label: 'متابعة اللعب' },
        {
          label: 'إنهاء البطولة',
          primary: true,
          run: () => endMatch('host_ended'),
        },
      ]);
      return;
    }
    ML.nav.modal('مغادرة المباراة', {
      text: 'هل تريد مغادرة الغرفة؟ سيتعامل المضيف مع انقطاعك وفق حالة المباراة.',
    }, [
      { label: 'متابعة اللعب' },
      {
        label: 'مغادرة',
        primary: true,
        run: () => {
          ML.lan.leave();
          resetLocalMatch();
          state.role = null;
          returnToLan();
        },
      },
    ]);
  }

  function openMatchSettings() {
    if (!state.active) return;
    setText('ingameModeLabel', isMillion() ? 'البطولة · وضع المليون' : 'البطولة · وضع النقاط');
    setTimeout(() => {
      setText('igQ', 'السؤال ' + String((Number(state.round) || 0) + 1) + ' من ' + String(state.total));
      if (isMillion()) return;
      setText('igTotal', String(state.total));
      setText('igPrize', 'الهدف ' + String(state.target));
      setText('igSafe', 'وضع النقاط: الترتيب حسب عدد النقاط');
      const bar = document.getElementById('igBar');
      if (bar) bar.style.width = (((Number(state.round) || 0) + 1) / state.total * 100) + '%';
    }, 60);
    if (ML.nav) ML.nav.show('ingame');
  }

  function returnToLan() {
    const role = state.role || ML.lan.getState().role;
    resetLocalMatch();
    if (role === 'host') {
      ML.lan.stopHost();
    } else if (role === 'guest') {
      ML.lan.leave();
    }
    state.role = null;
    state.hostId = '';
    state.youId = '';
    if (ML.nav) {
      if (typeof ML.nav.returnTo === 'function') ML.nav.returnTo('lan');
      else ML.nav.show('lan', false);
    }
    if (ML.settingsUI && ML.settingsUI.resetLanView) {
      ML.settingsUI.resetLanView('match_end');
    }
  }

  function handleBack() {
    if (!ML.nav) return false;
    if (ML.nav.current() === 'lanGame') {
      requestQuitMatch();
      return true;
    }
    if (ML.nav.current() === 'lanResult') {
      returnToLan();
      return true;
    }
    return false;
  }

  function leaveGuestWaiting() {
    ML.lan.leave();
    resetLocalMatch();
    state.role = null;
    if (ML.settingsUI && ML.settingsUI.resetLanView) ML.settingsUI.resetLanView('left');
    else if (ML.nav) ML.nav.show('lan', false);
  }

  function pause() {
    // Host authority does not rely on the WebView timer: on resume the
    // deadline is checked against the monotonic wall clock again.
  }

  function resume() {
    if (!state.active) return;
    if (state.phase === 'answering' && !state.localAnswered && Date.now() >= state.deadline) {
      submitLocalAnswer(-1, true);
    } else {
      renderTimer();
    }
  }

  function init() {
    if (initialized) return;
    initialized = true;
    ML.lan.on('join_accepted', onJoinAccepted);
    ML.lan.on('room_state', onRoomState);
    ML.lan.on('game_message', handleGameMessage);
    ML.lan.on('disconnected', (payload) => {
      onLinkLost(payload && payload.reason);
      if (state.role === 'guest' && !state.active && state.waiting && ML.settingsUI) {
        ML.settingsUI.handleGuestLinkLost((payload && payload.reason) || 'connection_lost');
        state.waiting = false;
      }
    });
    ML.lan.on('room_closed', onRoomClosed);
    ML.lan.on('host_stopped', () => {
      if (state.role === 'host') resetLocalMatch();
    });
    ML.lan.on('left', () => {
      if (state.role === 'guest') resetLocalMatch();
    });

    const guestReady = document.getElementById('guestReadyToggle');
    if (guestReady) guestReady.addEventListener('click', toggleGuestReady);
    const reroll = document.getElementById('rerollTeams');
    if (reroll) reroll.addEventListener('click', rerollTeams);
    $$('[data-lan-mode]').forEach((button) => {
      button.addEventListener('click', () => setHostMode(button.dataset.lanMode));
    });
    const leave = document.getElementById('lanLeaveMatch');
    if (leave) leave.addEventListener('click', openMatchSettings);
    $$('#lanLifelines .life').forEach((button) => {
      button.addEventListener('click', () => useLanLifeline(button.dataset.life));
    });
    const resultBack = document.getElementById('lanResultBack');
    if (resultBack) resultBack.addEventListener('click', returnToLan);
    const leaveWaiting = document.getElementById('leaveGuestRoom');
    if (leaveWaiting) leaveWaiting.addEventListener('click', leaveGuestWaiting);
  }

  ML.lanMatch = {
    init,
    modeForCount,
    targetFor,
    teamPointsFor,
    canStart,
    startHostMatch,
    setHostMode,
    rerollTeams,
    toggleGuestReady,
    handleGameMessage,
    requestQuitMatch,
    returnToLan,
    handleBack,
    leaveGuestWaiting,
    refreshHostLobby: syncHostLobby,
    getRoomSettings: () => state.roomSettings || null,
    refreshGuestWaiting: renderGuestWaiting,
    pause,
    resume,
    isInMatch: () => !!state.active || state.phase === 'result' || state.phase === 'ended',
    isActiveInMatch: () => !!state.active,
    isPlayerReady,
    openMatchSettings,
    getState: () => ({
      role: state.role,
      active: state.active,
      phase: state.phase,
      mode: state.mode,
      playMode: state.matchPlayMode,
      target: state.target,
      round: state.round,
      total: state.total,
      localAnswered: state.localAnswered,
      used: { ...state.used },
      finished: Array.from(state.finished),
      progress: { ...state.progress },
      answerLog: Array.from(state.answerLog.entries()),
      pendingQuestion: state.pendingQuestion ? { ...state.pendingQuestion } : null,
      scores: { ...state.scores },
      prizes: { ...state.prizes },
      secured: { ...state.secured },
      eliminated: { ...state.eliminated },
      players: state.players.map((player) => ({ ...player })),
      connected: Array.from(state.connected),
      teams: state.teams.map((team) => team.slice()),
      lobbyMode: state.lobbyMode,
      lobbyTeams: state.lobbyTeams.map((team) => team.slice()),
      ready: Array.from(state.readyIds),
      question: state.question
        ? { q: state.question.q, a: state.question.a.slice(), c: state.question.c }
        : null,
      lastEnd: state.lastEnd ? { ...state.lastEnd } : null,
    }),
  };
})();
