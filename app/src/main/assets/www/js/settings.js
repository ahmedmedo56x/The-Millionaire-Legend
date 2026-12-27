/* ==========================================================================
   أسطورة المليون — settings.js
   Sound, display preferences, results history, AI/LAN settings and the
   complete LAN tournament lobby UI (Wi-Fi/Hotspot, host, guest, waiting).

   The lobby is UI only. Room creation/joining and all match authority live in
   the native TCP layer and js/lan-match.js. This file never fakes a successful
   connection and never touches the Android keyboard while the user is typing.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const { $, $$ } = ML.dom;
  const settings = ML.storage.settings;
  const BOT_PROFILES = {
    easy: { base: 0.42, min: 5200, max: 7000 },
    medium: { base: 0.6, min: 4000, max: 5600 },
    hard: { base: 0.75, min: 3000, max: 4400 },
    genius: { base: 0.88, min: 2000, max: 3200 },
  };

  const BOT_LABELS = { easy: 'سهل', medium: 'متوسط', hard: 'صعب', genius: 'عبقري' };

  const AI_DEFAULTS = {
    botLevel: 'medium',
    difficulty: 'mixed',
    timer: 45,
    count: 15,
    order: 'fixed',
    lifelines: true,
  };
  const LAN_DEFAULTS = {
    conn: 'wifi',
    playMode: 'points',
    timer: 45,
    difficulty: 'mixed',
    count: 15,
    order: 'fixed',
    lifelines: true,
    change: true,
  };
  const DIFF_LABELS = { easy: 'سهل', medium: 'متوسط', hard: 'صعب', genius: 'نخبة', mixed: 'مختلط' };
  const MAX_PLAYERS = 4;
  const MIN_PLAYERS = 2;
  const ROOM_CODE_RE = /^[0-9]{6}$/;

  const rawAi = settings.getJSON('ml_ai_settings', {}) || {};
  const aiSettings = { ...AI_DEFAULTS };
  if (rawAi.botLevel && BOT_PROFILES && BOT_PROFILES[rawAi.botLevel]) aiSettings.botLevel = rawAi.botLevel;
  if (rawAi.difficulty) aiSettings.difficulty = rawAi.difficulty;
  if (rawAi.timer !== undefined && rawAi.timer !== null) {
    const t = Number(rawAi.timer);
    if (!isNaN(t)) aiSettings.timer = t >= 0 ? t : 45;
  }
  if (rawAi.count !== undefined && rawAi.count !== null) {
    const c = Number(rawAi.count);
    if (!isNaN(c)) aiSettings.count = Math.max(1, Math.min(50, c));
  }
  if (rawAi.order === 'random' || rawAi.order === 'fixed') aiSettings.order = rawAi.order;
  if (rawAi.lifelines !== undefined) aiSettings.lifelines = !!rawAi.lifelines;
  const rawLan = settings.getJSON('ml_lan_settings', {}) || {};
  const lanSettings = { ...LAN_DEFAULTS };
  if (rawLan.conn === 'hotspot' || rawLan.conn === 'wifi') lanSettings.conn = rawLan.conn;
  // LAN tournaments depend on the points-only mode since update 0.7.5; the
  // million mode is no longer part of the tournament settings.
  lanSettings.playMode = 'points';
  if (rawLan.timer !== undefined && rawLan.timer !== null) {
    const t = Number(rawLan.timer);
    if (!isNaN(t)) lanSettings.timer = t >= 0 ? t : 45;
  }
  if (rawLan.difficulty) lanSettings.difficulty = rawLan.difficulty;
  if (rawLan.count !== undefined && rawLan.count !== null) {
    const c = Number(rawLan.count);
    if (!isNaN(c)) lanSettings.count = Math.max(1, Math.min(50, c));
  }
  if (rawLan.order === 'random' || rawLan.order === 'fixed') lanSettings.order = rawLan.order;
  if (rawLan.lifelines !== undefined) lanSettings.lifelines = !!rawLan.lifelines;
  if (rawLan.change !== undefined) lanSettings.change = !!rawLan.change;
  let tourKind = 'lan';
  let activeRoomCode = null;
  let settingsMode = 'create';
  let joinPending = false;

  function persistAI() {
    settings.setJSON('ml_ai_settings', aiSettings);
  }
  function persistLAN() {
    settings.setJSON('ml_lan_settings', lanSettings);
  }

  /* ------------------------------------------------------------------ *
   * Sound + display preferences
   * ------------------------------------------------------------------ */
  function updateSoundIcon() {
    const sound = $('#soundOnToggle');
    if (sound) sound.checked = !!settings.soundOn;
  }

  function applyDisplayPreferences() {
    const root = document.documentElement;
    root.lang = settings.language;
    root.dir = settings.language === 'en' ? 'ltr' : 'rtl';
    if (settings.reduceMotion) root.dataset.reduceMotion = '1';
    else delete root.dataset.reduceMotion;
    const dark = !!settings.darkMode;
    if (ML.theme && typeof ML.theme.apply === 'function') ML.theme.apply(dark, false);
    else root.dataset.theme = dark ? 'dark' : 'light';
    const darkToggle = $('#darkModeToggle');
    if (darkToggle) darkToggle.checked = dark;
  }

  function toggleSound(force) {
    const next = typeof force === 'boolean' ? force : !settings.soundOn;
    settings.setSound(next);
    updateSoundIcon();
    if (next) ML.audio.play('select');
    return next;
  }

  /* ------------------------------------------------------------------ *
   * Settings dialog
   * ------------------------------------------------------------------ */
  function formatResult(entry) {
    const date = new Date(entry.createdAt || Date.now());
    let when = '';
    try {
      when = date.toLocaleDateString('ar', { day: '2-digit', month: '2-digit' });
    } catch (_) {
      when = String(date.getDate());
    }
    const mode =
      entry.mode === 'ai'
        ? 'مباراة AI'
        : entry.mode === 'classic'
          ? 'كلاسيكي'
          : String(entry.mode || 'كلاسيكي');
    const value =
      entry.mode === 'ai'
        ? (entry.score || 0) + ' : ' + (entry.botScore || 0)
        : ML.nav.formatMoney(entry.prize || 0);
    return `${mode} · ${value} · ${when}`;
  }

  async function renderResults(box) {
    if (!box) return;
    box.textContent = '';
    const entries = await ML.storage.results.list(5);
    // The dialog may have been closed while the history was loading.
    if (!box.isConnected) return;
    const countEl = $('#resCount');
    if (countEl) countEl.textContent = entries.length ? entries.length + ' نتيجة' : '';
    if (!entries.length) {
      const li = document.createElement('li');
      li.textContent = 'لا توجد نتائج محفوظة بعد.';
      box.appendChild(li);
      return;
    }
    entries.forEach((entry) => {
      const li = document.createElement('li');
      const icon = document.createElement('span');
      icon.className = 'av';
      icon.textContent = entry.mode === 'ai' ? '🤖' : entry.won ? '★' : '•';
      const text = document.createElement('span');
      text.textContent = formatResult(entry);
      li.append(icon, text);
      box.appendChild(li);
    });
  }

  /* ------------------------------------------------------------------ *
   * General settings screen (player profile + game-wide audio/display)
   * ------------------------------------------------------------------ */
  let generalSettingsBound = false;

  function renderProfilePanel() {
    const profile = ML.storage.profile;
    const name = profile ? profile.name : '';
    const avatar = profile ? profile.avatar : '';
    const nameEl = $('#settingsPlayerName');
    if (nameEl) nameEl.textContent = name || 'لم يُحدَّد بعد';
    const nameInput = $('#settingsNameInput');
    if (nameInput && document.activeElement !== nameInput) nameInput.value = name;
    const ageInput = $('#settingsAgeInput');
    if (ageInput && document.activeElement !== ageInput) {
      ageInput.value = profile && profile.age != null ? String(profile.age) : '';
    }
    const letter = $('#settingsAvatarLetter');
    const img = $('#settingsAvatarImg');
    if (img) {
      if (avatar) {
        img.src = avatar;
        img.hidden = false;
        if (letter) letter.style.display = 'none';
      } else {
        img.hidden = true;
        img.removeAttribute('src');
        if (letter) {
          letter.style.display = '';
          letter.textContent = name ? name.charAt(0) : '?';
        }
      }
    } else if (letter) {
      letter.textContent = name ? name.charAt(0) : '?';
    }
    const aiName = $('#aiPlayerName');
    if (aiName) aiName.textContent = name || 'أنت';
    const aiAvatar = $('#aiPlayerAvatar');
    if (aiAvatar) {
      aiAvatar.textContent = '';
      if (avatar) {
        const img = document.createElement('img');
        img.src = avatar;
        img.alt = '';
        aiAvatar.appendChild(img);
      } else {
        aiAvatar.innerHTML =
          '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-user"/></svg>';
      }
    }
  }

  function saveProfilePanel() {
    const profile = ML.storage.profile;
    const nameInput = $('#settingsNameInput');
    const ageInput = $('#settingsAgeInput');
    const status = $('#profileStatus');
    const name = nameInput ? String(nameInput.value || '').replace(/\s+/g, ' ').trim() : '';
    const age = ageInput ? Number(ageInput.value) : NaN;
    if (!name) {
      if (status) status.textContent = 'أدخل اسم اللاعب أولًا.';
      ML.nav.toast('أدخل اسم اللاعب أولًا');
      if (nameInput) nameInput.focus();
      return false;
    }
    if (!Number.isInteger(age) || age < 4 || age > 120) {
      if (status) status.textContent = 'أدخل عمرًا صحيحًا بين 4 و120.';
      ML.nav.toast('العمر يجب أن يكون بين 4 و120');
      if (ageInput) ageInput.focus();
      return false;
    }
    profile.set({ name, age });
    ML.lan.saveName(name);
    renderProfilePanel();
    if (status) status.textContent = 'تم حفظ بيانات اللاعب.';
    ML.nav.toast('تم حفظ بيانات اللاعب');
    return true;
  }

  function resizeAvatar(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\//.test(file.type || '')) {
        reject(new Error('not-image'));
        return;
      }
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('read-failed'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('decode-failed'));
        img.onload = () => {
          try {
            const size = 160;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw new Error('canvas-unavailable');
            const min = Math.min(img.width, img.height);
            ctx.drawImage(
              img,
              Math.max(0, (img.width - min) / 2),
              Math.max(0, (img.height - min) / 2),
              min,
              min,
              0,
              0,
              size,
              size
            );
            resolve(canvas.toDataURL('image/jpeg', 0.82));
          } catch (error) {
            reject(error);
          }
        };
        img.src = String(reader.result || '');
      };
      reader.readAsDataURL(file);
    });
  }

  function renderAudioSettings() {
    const sound = $('#soundOnToggle');
    if (sound) sound.checked = !!settings.soundOn;
    const sfx = $('#sfxVolume');
    if (sfx) sfx.value = String(settings.getSfxVolume());
    const sfxValue = $('#sfxVolumeValue');
    if (sfxValue) sfxValue.textContent = String(settings.getSfxVolume());
    const music = $('#musicOnToggle');
    if (music) music.checked = !!settings.musicOn;
    const musicVol = $('#musicVolume');
    if (musicVol) musicVol.value = String(settings.getMusicVolume());
    const musicValue = $('#musicVolumeValue');
    if (musicValue) musicValue.textContent = String(settings.getMusicVolume());
    const motion = $('#reduceMotionToggle');
    if (motion) motion.checked = !!settings.reduceMotion;
    const darkToggle = $('#darkModeToggle');
    if (darkToggle) darkToggle.checked = !!settings.darkMode;
  }

  function syncIngameTimerChips() {
    const timer = settings.timer;
    $$('#ingameClassicTimerChips .chip').forEach((chip) => {
      chip.classList.toggle('on', Number(chip.dataset.timer) === timer);
    });
  }

  function openGeneralSettings() {
    renderProfilePanel();
    renderAudioSettings();
    const status = $('#profileStatus');
    if (status) status.textContent = '';
    if (ML.audio) ML.audio.unlock();
    ML.nav.show('settings');
  }

  function bindGeneralSettings() {
    if (generalSettingsBound) return;
    generalSettingsBound = true;

    const save = $('#saveProfileBtn');
    if (save) save.addEventListener('click', saveProfilePanel);

    const avatarBtn = $('#changeAvatarBtn');
    const avatarInput = $('#avatarFileInput');
    if (avatarBtn && avatarInput) {
      avatarBtn.addEventListener('click', () => avatarInput.click());
      avatarInput.addEventListener('change', async () => {
        const file = avatarInput.files && avatarInput.files[0];
        avatarInput.value = '';
        if (!file) return;
        try {
          const data = await resizeAvatar(file);
          ML.storage.profile.set({ avatar: data });
          renderProfilePanel();
          ML.nav.toast('تم تحديث الصورة الشخصية');
        } catch (_) {
          ML.nav.toast('تعذّر قراءة الصورة — اختر صورة أخرى');
        }
      });
    }

    const sound = $('#soundOnToggle');
    if (sound) {
      sound.addEventListener('change', () => {
        ML.audio.unlock();
        toggleSound(sound.checked);
        ML.audio.applyVolumes();
        if (sound.checked) ML.audio.play('select');
      });
    }
    const sfx = $('#sfxVolume');
    if (sfx) {
      sfx.addEventListener('input', () => {
        settings.setSfxVolume(sfx.value);
        const label = $('#sfxVolumeValue');
        if (label) label.textContent = String(settings.getSfxVolume());
        ML.audio.applyVolumes();
      });
      sfx.addEventListener('change', () => ML.audio.play('correct'));
    }
    const testSfx = $('#testSfxBtn');
    if (testSfx) {
      testSfx.addEventListener('click', () => {
        ML.audio.unlock();
        ML.audio.play('correct');
      });
    }

    const music = $('#musicOnToggle');
    if (music) {
      music.addEventListener('change', () => {
        settings.setMusic(music.checked);
        ML.audio.applyVolumes();
        if (music.checked) ML.audio.startMusic();
        else ML.audio.stopMusic();
      });
    }
    const musicVol = $('#musicVolume');
    if (musicVol) {
      musicVol.addEventListener('input', () => {
        settings.setMusicVolume(musicVol.value);
        const label = $('#musicVolumeValue');
        if (label) label.textContent = String(settings.getMusicVolume());
        ML.audio.applyVolumes();
      });
    }
    const testMusic = $('#testMusicBtn');
    if (testMusic) {
      testMusic.addEventListener('click', () => {
        if (!settings.musicOn) {
          ML.nav.toast('شغّل الموسيقى أولًا من المفتاح أعلاه');
          return;
        }
        ML.audio.startMusic();
        ML.nav.toast('تعمل الموسيقى الآن');
      });
    }

    const settingsTimerRoot = $('#settingsTimerChips');
    if (settingsTimerRoot) {
      const syncSettingsTimer = () => {
        $$('.chip', settingsTimerRoot).forEach((chip) => {
          chip.classList.toggle('on', Number(chip.dataset.val) === settings.timer);
        });
      };
      $$('.chip', settingsTimerRoot).forEach((chip) => {
        chip.addEventListener('click', () => {
          const value = Number(chip.dataset.val);
          settings.setTimer(value);
          syncSettingsTimer();
          ML.nav.toast(value === 0 ? 'تم إيقاف مؤقت السؤال' : 'مؤقت السؤال: ' + value + ' ث');
        });
      });
      syncSettingsTimer();
    }

    const motion = $('#reduceMotionToggle');
    if (motion) {
      motion.addEventListener('change', () => {
        settings.setReduceMotion(motion.checked);
        applyDisplayPreferences();
      });
    }

    const darkToggle = $('#darkModeToggle');
    if (darkToggle) {
      darkToggle.addEventListener('change', () => {
        const dark = !!darkToggle.checked;
        settings.setDarkMode(dark);
        if (ML.theme && typeof ML.theme.set === 'function') ML.theme.set(dark);
        else applyDisplayPreferences();
        if (ML.nav && ML.nav.toast) ML.nav.toast(dark ? 'تم تفعيل الوضع الداكن' : 'تم تفعيل الوضع الفاتح');
      });
    }

    const done = $('#settingsDoneBtn');
    if (done) {
      done.addEventListener('click', () => {
        ML.audio.stopMusic();
        if (ML.nav.current() === 'settings') ML.nav.back();
        else ML.nav.home();
      });
    }

    $$('#ingameClassicTimerChips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        const value = Number(chip.dataset.timer);
        settings.setTimer(value);
        syncIngameTimerChips();
        ML.nav.toast(value === 0 ? 'تم إيقاف مؤقت المسابقة' : 'مؤقت المسابقة: ' + value + ' ث');
      });
    });
    syncIngameTimerChips();

    document.addEventListener('ml:screen', (event) => {
      const id = event.detail && event.detail.id;
      if (id === 'ingame') syncIngameTimerChips();
      if (id === 'settings') renderAudioSettings();
    });
  }

  /* ------------------------------------------------------------------ *
   * AI / LAN settings screens
   * ------------------------------------------------------------------ */
  function syncSettingsUI() {
    $$('#aiSettings .set-group, #aiSettings .grp[data-key], #lanSettings .set-group, #lanSettings .grp[data-key]').forEach((group) => {
      const isAI = !!group.closest('#aiSettings');
      const isLAN = !!group.closest('#lanSettings');
      if (!isAI && !isLAN) return;
      if (group.dataset.key === 'conn') return; // Wi-Fi/Hotspot toggles handled by updateConnectionChoices()
      const source = isAI ? aiSettings : lanSettings;
      const key = group.dataset.key;
      $$('.chip', group).forEach((chip) => {
        chip.classList.toggle('on', String(source[key]) === chip.dataset.val);
      });
    });

    const setLifelines = $('#setLifelines');
    const setChange = $('#setChange');
    if (setLifelines) setLifelines.checked = !!lanSettings.lifelines;
    if (setChange) {
      setChange.checked = !!lanSettings.change;
      setChange.disabled = !lanSettings.lifelines;
    }
    const aiLifelines = $('#aiLifelines');
    if (aiLifelines) aiLifelines.checked = !!aiSettings.lifelines;
    const aiBotLevel = $('#aiBotLevelLabel');
    if (aiBotLevel) aiBotLevel.textContent = 'المستوى: ' + (BOT_LABELS[aiSettings.botLevel] || aiSettings.botLevel);
    updateConnectionChoices();
  }

  function activeConnectionMode() {
    const lan = ML.lan && ML.lan.getState ? ML.lan.getState() : null;
    if (lan && lan.code && (lan.connectionMode === 'hotspot' || lan.connectionMode === 'wifi')) {
      return lan.connectionMode;
    }
    return lanSettings.conn === 'hotspot' ? 'hotspot' : 'wifi';
  }

  function connectionLabel() {
    if (tourKind === 'online') return 'أونلاين';
    return activeConnectionMode() === 'hotspot' ? 'Hotspot' : 'Wi-Fi';
  }

  function updateConnectionChoices() {
    if (tourKind === 'online') {
      const hostBadge = $('#hostConnBadge');
      if (hostBadge) hostBadge.textContent = 'أونلاين';
      const guestBadge = $('#guestConnBadge');
      if (guestBadge) guestBadge.textContent = 'أونلاين';
      return;
    }
    const mode = activeConnectionMode();
    $$('#lanConnChoices [data-conn]').forEach((button) => {
      button.classList.toggle('on', button.dataset.conn === mode);
    });
    const hostBadge = $('#hostConnBadge');
    if (hostBadge) hostBadge.textContent = connectionLabel();
    const guestBadge = $('#guestConnBadge');
    if (guestBadge) guestBadge.textContent = connectionLabel();
  }

  function setConnectionMode(mode) {
    const next = mode === 'hotspot' ? 'hotspot' : 'wifi';
    const lanState = ML.lan.getState();
    const busy = !!lanState.code || lanState.connecting || lanState.role === 'guest';
    if (busy) {
      ML.nav.toast('لا يمكن تغيير طريقة الاتصال أثناء وجود غرفة أو اتصال نشط');
      updateConnectionChoices();
      return false;
    }
    lanSettings.conn = next;
    persistLAN();
    updateConnectionChoices();
    syncSettingsUI();
    ML.nav.toast(next === 'hotspot' ? 'وضع Hotspot: يشغّل المضيف نقطة الاتصال' : 'وضع Wi-Fi: الأجهزة على الشبكة نفسها');
    return true;
  }

  /* ------------------------------------------------------------------ *
   * LAN lobby stages and status
   * ------------------------------------------------------------------ */
  function stageVisible(id) {
    const el = document.getElementById(id);
    return !!el && !el.hidden;
  }

  function lanShow(id) {
    ['lanStart', 'hostRoom', 'guestRoom', 'guestWaiting'].forEach((key) => {
      const el = document.getElementById(key);
      if (el) el.hidden = key !== id;
    });
    if (id === 'hostRoom' || id === 'guestWaiting') updateConnectionChoices();
  }

  function settingsSummaryText() {
    const L = lanSettings;
    const rows = [
      ['الصعوبة', DIFF_LABELS[L.difficulty] || L.difficulty],
      ['هدف الفوز', 'فردي 25 · فريق 40'],
    ];
    return rows
      .map(
        ([label, value]) =>
          '<div><span>' + label + '</span><b>' + value + '</b><em>جاهز</em></div>'
      )
      .join('');
  }

  function hostPlayers() {
    const state = ML.lan.getState();
    if (state.players.length) {
      return state.players.map((player, index) => ({
        id: player.id || (player.host ? (state.you && state.you.id) || '' : 'guest-' + index),
        pid: player.pid || (ML.friends && typeof ML.friends.roomPid === 'function' ? ML.friends.roomPid(player.id) : ''),
        name: player.name || 'لاعب',
        host: !!player.host,
      }));
    }
    if (state.role === 'host') {
      return [
        {
          id: (state.you && state.you.id) || '',
          name: state.playerName || 'المضيف',
          host: true,
        },
      ];
    }
    return [];
  }

  function renderPlayers() {
    const list = $('#playerList');
    if (!list) return;
    list.textContent = '';
    const players = hostPlayers();
    const lanState = ML.lan.getState();
    const youId = (lanState.you && lanState.you.id) || '';
    let ready = [];
    try {
      ready = (ML.lanMatch && ML.lanMatch.getState && ML.lanMatch.getState().ready) || [];
    } catch (_) {
      ready = [];
    }
    players.forEach((player) => {
      const li = document.createElement('li');
      const avatar = document.createElement('span');
      avatar.className = 'av';
      if (player.host) {
        const profileAvatar = ML.storage.profile && ML.storage.profile.avatar;
        if (profileAvatar) {
          const img = document.createElement('img');
          img.src = profileAvatar;
          img.alt = '';
          avatar.appendChild(img);
        } else {
          avatar.textContent = (player.name || '؟').charAt(0);
        }
      } else {
        avatar.textContent = (player.name || '؟').charAt(0);
      }
      const label = document.createElement('span');
      label.textContent = player.name;
      li.append(avatar, label);
      const tag = document.createElement('span');
      tag.className = 'tag';
      tag.textContent = player.host ? 'المضيف' : 'لاعب';
      li.appendChild(tag);
      if (player.id && ready.indexOf(player.id) >= 0) {
        const readyTag = document.createElement('span');
        readyTag.className = 'tag ready';
        readyTag.textContent = 'جاهز';
        li.appendChild(readyTag);
      }
      if (ML.friends && typeof ML.friends.markFor === 'function') {
        const mark = ML.friends.markFor(player.pid, player.name, player.id === youId);
        if (mark) li.insertAdjacentHTML('beforeend', mark);
      }
      list.appendChild(li);
    });

    const count = $('#playerCount');
    if (count) count.textContent = String(players.length);
    const badge = $('#hostConnBadge');
    if (badge) badge.textContent = connectionLabel();
    const summary = $('#settingsSummary');
    if (summary) summary.innerHTML = settingsSummaryText();
    // Host start/minimum gating belongs to lan-match.js because it depends on
    // the selected mode, the teams and every player's ready state.
  }

  function updateHostAddress() {
    const state = ML.lan.getState();
    const online = state.transport === 'online';
    const port = Number(state.port) || 0;
    const addresses = Array.isArray(state.addresses) ? state.addresses : [];
    const primary =
      state.hostAddress || (addresses.length && port ? addresses[0] + ':' + port : '');
    const address = $('#roomAddress');
    if (address) {
      const code = String(state.code || activeRoomCode || '');
      if (online) {
        address.hidden = !code;
        address.textContent = code ? 'https://my-millionaire-legend.web.app/join=' + code : '';
        address.classList.add('room-url');
        address.onclick = () => { try { navigator.clipboard.writeText(address.textContent); ML.nav.toast('تم نسخ رابط الغرفة'); } catch (e) { /* ignore */ } };
      } else {
        address.hidden = false;
        address.textContent = primary || 'لم يُعثر على عنوان محلي — تحقق من اتصال Wi-Fi/Hotspot';
      }
    }
    const all = $('#roomAddresses');
    if (all) {
      all.textContent = !online && addresses.length && port
        ? 'عناوين الاتصال البديلة: ' + addresses.map((item) => item + ':' + port).join(' · ')
        : '';
    }
    const info = $('#roomOnlineInfo');
    if (info) info.hidden = !online;
  }

  function resetGuestForm() {
    const code = $('#roomCode');
    if (code) code.value = '';
    const address = $('#lanHostAddress');
    if (address) address.value = '';
    const name = $('#lanPlayerName');
    if (name) name.value = ML.lan.savedName();
    const joined = $('#guestJoined');
    if (joined) {
      joined.hidden = true;
      joined.textContent = '';
    }
    const status = $('#guestStatus');
    if (status) status.textContent = '';
    joinPending = false;
    updateJoinState();
  }

  function sanitizeRoomCode(value) {
    return String(value == null ? '' : value)
      .replace(/[^0-9]/g, '')
      .slice(0, 6);
  }

  function updateJoinState() {
    const input = $('#roomCode');
    const join = $('#joinRoom');
    if (!input || !join) return;
    const valid = ROOM_CODE_RE.test(input.value);
    join.disabled = !valid || joinPending;
    join.setAttribute('aria-disabled', join.disabled ? 'true' : 'false');
  }

  function isLanBusy() {
    const state = ML.lan.getState();
    return !!state.code || state.connecting || state.role === 'guest';
  }

  function createRoom() {
    if (ML.lan && typeof ML.lan.setTransport === 'function') ML.lan.setTransport(tourKind);
    const state = ML.lan.getState();
    if (state.role === 'host' && state.code) {
      lanShow('hostRoom');
      renderPlayers();
      return true;
    }
    if (state.role === 'guest') ML.lan.leave();
    const status = $('#roomStatus');
    const hostName = ML.lan.savedName() || 'المضيف';
    const result = ML.lan.startHost(hostName, lanSettings.conn);
    if (!result || !result.ok) {
      const message = ML.lan.reason(result && result.reason);
      if (status) status.textContent = message;
      ML.nav.toast(message);
      lanShow('lanStart');
      return false;
    }
    activeRoomCode = String(result.code || '');
    const code = $('#roomCodeDisplay');
    if (code) code.textContent = activeRoomCode || '------';
    updateHostAddress();
    lanShow('hostRoom');
    renderPlayers();
    if (ML.lanMatch && typeof ML.lanMatch.refreshHostLobby === 'function') {
      ML.lanMatch.refreshHostLobby();
    }
    if (status) status.textContent = 'الغرفة جاهزة — شارك الكود مع أصدقائك.';
    ML.audio.play('select');
    return true;
  }

  function openSettingsScreen(mode) {
    const view = mode === 'view';
    const screen = $('#lanSettings');
    if (view) {
      const rs = ML.lanMatch && ML.lanMatch.getRoomSettings && ML.lanMatch.getRoomSettings();
      if (!rs) { ML.nav.toast('لم تصل إعدادات المضيف بعد'); return; }
      $$('#lanSettings .grp[data-key]').forEach((group) => {
        const key = group.dataset.key;
        if (key === 'conn') return;
        $$('.chip', group).forEach((chip) => chip.classList.toggle('on', rs[key] !== undefined && String(rs[key]) === chip.dataset.val));
      });
      const l = $('#setLifelines'); if (l) l.checked = !!rs.lifelines;
      const c = $('#setChange'); if (c) { c.checked = !!rs.change; c.disabled = true; }
    } else {
      settingsMode = mode;
      const save = $('#saveSettings');
      if (save) save.textContent = mode === 'create' ? 'إنشاء الغرفة' : 'حفظ الإعدادات';
      syncSettingsUI();
    }
    if (screen) {
      screen.classList.toggle('view-only', view);
      const p = $('.head p', screen); if (p) p.textContent = view ? 'للاطلاع فقط' : 'يحددها المضيف وتُطبَّق على الجميع';
    }
    ML.nav.show('lanSettings');
  }

  function revealLanStage() {
    const state = ML.lan.getState();
    if (state.role === 'host' && state.code) {
      activeRoomCode = String(state.code);
      const code = $('#roomCodeDisplay');
      if (code) code.textContent = activeRoomCode;
      updateHostAddress();
      lanShow('hostRoom');
      renderPlayers();
      if (ML.lanMatch && typeof ML.lanMatch.refreshHostLobby === 'function') {
        ML.lanMatch.refreshHostLobby();
      }
      return;
    }
    if (state.role === 'guest' && state.connected) {
      lanShow('guestWaiting');
      if (ML.lanMatch && typeof ML.lanMatch.refreshGuestWaiting === 'function') {
        ML.lanMatch.refreshGuestWaiting();
      }
      return;
    }
    lanShow('lanStart');
    updateJoinState();
  }

  function applyTourKind(kind) {
    tourKind = kind === 'online' ? 'online' : 'lan';
    if (ML.lan && typeof ML.lan.setTransport === 'function') ML.lan.setTransport(tourKind);
    const online = tourKind === 'online';
    const title = $('#lanTitle');
    if (title) title.textContent = 'البطولة';
    const sub = $('#lanSub');
    if (sub) sub.textContent = 'تحدَّ لاعبين آخرين';
    const connPanel = $('#lanConnPanel');
    if (connPanel) connPanel.hidden = online;
    const addressPanel = $('#guestAddressPanel');
    if (addressPanel) addressPanel.hidden = online;
    const onlineInfo = $('#roomOnlineInfo');
    if (onlineInfo) onlineInfo.hidden = !online;
    const address = $('#roomAddress');
    if (address) address.hidden = online;
    const addresses = $('#roomAddresses');
    if (addresses && online) addresses.textContent = '';
    updateConnectionChoices();
  }

  function handleGuestLinkLost(reason) {
    const message = ML.lan.reason(reason);
    joinPending = false;
    const joined = $('#guestJoined');
    if (joined) {
      joined.hidden = true;
      joined.textContent = '';
    }
    lanShow('guestRoom');
    const status = $('#guestStatus');
    if (status) status.textContent = message;
    updateJoinState();
    ML.nav.toast(message);
  }

  function resetLanView(reason) {
    activeRoomCode = null;
    joinPending = false;
    resetGuestForm();
    lanShow('lanStart');
    const status = $('#roomStatus');
    if (status) {
      if (reason === 'match_end') status.textContent = 'انتهت البطولة.';
      else if (reason === 'left') status.textContent = 'غادرت الغرفة.';
      else if (reason === 'room_closed') status.textContent = 'أُغلقت الغرفة.';
      else status.textContent = '';
    }
    updateConnectionChoices();
  }

  function handleLanBack() {
    const inStage =
      stageVisible('hostRoom') || stageVisible('guestRoom') || stageVisible('guestWaiting');
    if (!inStage) return false;
    if (ML.lanMatch && typeof ML.lanMatch.returnToLan === 'function') {
      ML.lanMatch.returnToLan();
      return true;
    }
    const state = ML.lan.getState();
    if (state.role === 'host') ML.lan.stopHost();
    else if (state.role === 'guest') ML.lan.leave();
    resetLanView('back');
    return true;
  }

  /* ------------------------------------------------------------------ *
   * LAN events
   * ------------------------------------------------------------------ */
  function bindLanEvents() {
    ML.lan.on('room_state', (payload) => {
      const state = ML.lan.getState();
      updateConnectionChoices();
      if (state.role === 'host') {
        if (state.code) {
          activeRoomCode = String(state.code);
          const codeEl = $('#roomCodeDisplay');
          if (codeEl) codeEl.textContent = activeRoomCode;
        }
        renderPlayers();
        updateHostAddress();
        return;
      }
      if (state.role !== 'guest') return;
      const count = Array.isArray(payload.players) ? payload.players.length : state.players.length;
      const joined = $('#guestJoined');
      if (joined && !joined.hidden) {
        joined.textContent = '';
        joined.hidden = true;
      }
      const guestCount = $('#guestCount');
      if (guestCount) guestCount.textContent = String(count);
      if (ML.lanMatch && typeof ML.lanMatch.refreshGuestWaiting === 'function') {
        ML.lanMatch.refreshGuestWaiting();
      }
    });

    ML.lan.on('join_accepted', (payload) => {
      joinPending = false;
      const count = Array.isArray(payload.players) ? payload.players.length : 1;
      const joined = $('#guestJoined');
      if (joined) {
        joined.hidden = false;
        joined.textContent = '✓ تم قبول انضمامك من المضيف. عدد اللاعبين: ' + count + '.';
      }
      const status = $('#guestStatus');
      if (status) status.textContent = 'تم التحقق من الغرفة على المضيف.';
      updateJoinState();
      updateConnectionChoices();
      ML.audio.play('select');
    });

    ML.lan.on('join_rejected', (payload) => {
      joinPending = false;
      const message = ML.lan.reason(payload.reason);
      const joined = $('#guestJoined');
      if (joined) joined.hidden = true;
      const status = $('#guestStatus');
      if (status) status.textContent = message;
      updateJoinState();
      ML.nav.toast(message);
    });

    ML.lan.on('disconnected', (payload) => {
      const message = ML.lan.reason(payload.reason);
      joinPending = false;
      if (stageVisible('guestRoom')) {
        const joined = $('#guestJoined');
        if (joined) joined.hidden = true;
        const status = $('#guestStatus');
        if (status) status.textContent = message;
        updateJoinState();
      }
    });

    ML.lan.on('room_closed', () => {
      joinPending = false;
      if (stageVisible('guestRoom')) {
        const joined = $('#guestJoined');
        if (joined) joined.hidden = true;
        const status = $('#guestStatus');
        if (status) status.textContent = 'أغلق المضيف الغرفة.';
        updateJoinState();
      }
    });

    ML.lan.on('host_warning', (payload) => {
      const message = ML.lan.reason(payload.reason);
      if (tourKind === 'online') {
        activeRoomCode = null;
        if (ML.lan.getState().role === 'host') ML.lan.stopHost();
        resetLanView('room_closed');
        const roomStatus = $('#roomStatus');
        if (roomStatus) roomStatus.textContent = message;
        ML.nav.toast(message);
        return;
      }
      const status = $('#roomStatus');
      if (status) {
        status.textContent = message + ' استخدم عنوان المضيف الظاهر أعلاه وأدخله يدويًا على الجهاز الآخر.';
      }
    });

    ML.lan.on('host_started', (payload) => {
      const state = ML.lan.getState();
      if (state.role !== 'host') return;
      activeRoomCode = String(state.code || payload.code || '');
      const codeEl = $('#roomCodeDisplay');
      if (codeEl) codeEl.textContent = activeRoomCode || '------';
      updateHostAddress();
      renderPlayers();
    });
  }

  /* ------------------------------------------------------------------ *
   * Lobby bindings
   * ------------------------------------------------------------------ */
  function bindRoomCodeInput() {
    const input = $('#roomCode');
    if (!input) return;
    input.addEventListener('input', () => {
      const clean = sanitizeRoomCode(input.value);
      if (input.value !== clean) {
        input.value = clean;
        try {
          input.setSelectionRange(clean.length, clean.length);
        } catch (_) {
          /* selection is best-effort */
        }
      }
      // The input node is never recreated and is never blurred here. The
      // keyboard stays open while the rest of the lobby updates.
      updateJoinState();
    });
    input.addEventListener('keydown', (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key && event.key.length === 1 && !/[0-9]/.test(event.key)) {
        event.preventDefault();
      }
    });
    input.addEventListener('paste', () => {
      // Let the browser insert the clipboard, then sanitize on the input event.
      setTimeout(() => {
        const clean = sanitizeRoomCode(input.value);
        if (input.value !== clean) {
          input.value = clean;
          try {
            input.setSelectionRange(clean.length, clean.length);
          } catch (_) {
            /* ignore */
          }
        }
        updateJoinState();
      }, 0);
    });
  }

  function bindTournament() {
    const openHost = $('#openHost');
    if (openHost) {
      openHost.addEventListener('click', () => {
        const state = ML.lan.getState();
        if (state.role === 'host' && state.code) {
          lanShow('hostRoom');
          renderPlayers();
          return;
        }
        if (state.role === 'guest') ML.lan.leave();
        resetGuestForm();
        openSettingsScreen('create');
      });
    }

    const openGuest = $('#openGuest');
    if (openGuest) {
      openGuest.addEventListener('click', () => {
        const state = ML.lan.getState();
        if (state.role === 'host' && state.code) {
          ML.nav.toast('أنت مضيف غرفة حالية. أغلق الغرفة أولًا للانضمام إلى غرفة أخرى.');
          lanShow('hostRoom');
          return;
        }
        resetGuestForm();
        lanShow('guestRoom');
        updateJoinState();
        const input = $('#roomCode');
        if (input) {
          try {
            input.focus({ preventScroll: true });
          } catch (_) {
            input.focus();
          }
        }
      });
    }

    const backChoices = $('#backLanChoices');
    if (backChoices) {
      backChoices.addEventListener('click', () => {
        const state = ML.lan.getState();
        if (state.role === 'guest') ML.lan.leave();
        joinPending = false;
        resetGuestForm();
        lanShow('lanStart');
        const status = $('#roomStatus');
        if (status) status.textContent = 'أدخل كود الغرفة للانضمام، أو أنشئ غرفة جديدة.';
      });
    }

    const copy = $('#copyRoomCode');
    if (copy) {
      copy.addEventListener('click', async () => {
        const code = activeRoomCode || '';
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(code);
            ML.nav.toast('تم نسخ كود الغرفة');
          } else {
            throw new Error('clipboard unavailable');
          }
        } catch (_) {
          ML.nav.toast('كود الغرفة: ' + code);
        }
      });
    }

    const join = $('#joinRoom');
    if (join) {
      join.addEventListener('click', () => {
        const input = $('#roomCode');
        const code = input ? sanitizeRoomCode(input.value) : '';
        if (input && input.value !== code) input.value = code;
        const nameInput = $('#lanPlayerName');
        const name = nameInput ? nameInput.value.trim() : '';
        const addressInput = $('#lanHostAddress');
        const address = addressInput ? addressInput.value.trim() : '';
        if (!ROOM_CODE_RE.test(code)) {
          ML.nav.toast('أدخل كودًا مكوّنًا من 6 أرقام');
          updateJoinState();
          return;
        }
        if (!name) {
          ML.nav.toast('أدخل اسمك أولًا');
          if (nameInput) nameInput.focus();
          return;
        }
        if (tourKind !== 'online' && address && !/^[^\s:]+:\d{1,5}$/.test(address)) {
          ML.nav.toast('عنوان المضيف يجب أن يكون بالصيغة IP:PORT');
          return;
        }
        ML.lan.saveName(name);
        const joined = $('#guestJoined');
        if (joined) joined.hidden = true;
        const status = $('#guestStatus');
        if (status) {
          status.textContent = tourKind === 'online'
            ? 'جارٍ الاتصال…'
            : 'جارٍ الاتصال بالمضيف والتحقق من الغرفة…';
        }
        joinPending = true;
        updateJoinState();
        const result = ML.lan.join(code, name, tourKind === 'online' ? '' : address, lanSettings.conn);
        if (!result || result.ok === false) {
          joinPending = false;
          const message = ML.lan.reason(result && result.reason);
          if (status) status.textContent = message;
          updateJoinState();
          ML.nav.toast(message);
        }
      });
    }

    const startMatch = $('#hostStartMatch');
    if (startMatch) {
      startMatch.addEventListener('click', () => {
        if (ML.lanMatch && typeof ML.lanMatch.startHostMatch === 'function') {
          ML.lanMatch.startHostMatch();
        } else {
          ML.nav.toast('محرك مباراة LAN غير جاهز');
        }
      });
    }

    const endRoom = $('#hostEndRoom');
    if (endRoom) endRoom.addEventListener('click', () => { const b = document.querySelector('#lan [data-back]'); if (b) b.click(); });
    const viewSettings = $('#guestViewSettings');
    if (viewSettings) viewSettings.addEventListener('click', () => openSettingsScreen('view'));
    const openSettings = $('#openSettings');
    if (openSettings) openSettings.addEventListener('click', () => openSettingsScreen('edit'));

    const save = $('#saveSettings');
    if (save) {
      save.addEventListener('click', () => {
        if (settingsMode === 'create') {
          if (ML.lan.getState().role === 'host' && ML.lan.getState().code) {
            if (typeof ML.nav.returnTo === 'function') ML.nav.returnTo('lan');
            else ML.nav.show('lan', false);
            lanShow('hostRoom');
            renderPlayers();
            ML.nav.toast('الغرفة الحالية قيد التشغيل');
            return;
          }
          if (typeof ML.nav.returnTo === 'function') ML.nav.returnTo('lan');
          else ML.nav.back();
          createRoom();
        } else {
          ML.nav.back();
          renderPlayers();
          if (ML.lanMatch && typeof ML.lanMatch.refreshHostLobby === 'function') {
            ML.lanMatch.refreshHostLobby();
          }
          ML.nav.toast('تم حفظ إعدادات البطولة');
        }
      });
    }

    const reset = $('#resetSettings');
    if (reset) {
      reset.addEventListener('click', () => {
        Object.assign(lanSettings, LAN_DEFAULTS);
        persistLAN();
        syncSettingsUI();
        ML.nav.toast('تمت استعادة الإعدادات الافتراضية');
      });
    }

    $$('#lanConnChoices [data-conn]').forEach((button) => {
      button.addEventListener('click', () => setConnectionMode(button.dataset.conn));
    });

    $$('[data-tour]').forEach((button) => {
      button.addEventListener('click', () => {
        applyTourKind(button.dataset.tour === 'online' ? 'online' : 'lan');
        ML.nav.show('lan');
        revealLanStage();
      });
    });
  }

  function bindSettingChips() {
    $$('#aiSettings .set-group, #aiSettings .grp[data-key], #lanSettings .set-group, #lanSettings .grp[data-key]').forEach((group) => {
      const isAI = !!group.closest('#aiSettings');
      const isLAN = !!group.closest('#lanSettings');
      if (!isAI && !isLAN) return;
      $$('.chip', group).forEach((chip) => {
        chip.addEventListener('click', () => {
          const source = isAI ? aiSettings : lanSettings;
          const key = group.dataset.key;
          if (key === 'conn') return; // Wi-Fi/Hotspot handled by setConnectionMode
          const value = chip.dataset.val;
          source[key] = key === 'timer' || key === 'count' ? Number(value) : value;
          if (isAI && key === 'botLevel') source.difficulty = value === 'genius' ? 'hard' : value;
          if (isAI) persistAI();
          else persistLAN();
          syncSettingsUI();
        });
      });
    });

    const setLifelines = $('#setLifelines');
    if (setLifelines) {
      setLifelines.addEventListener('change', (event) => {
        lanSettings.lifelines = event.target.checked;
        persistLAN();
        syncSettingsUI();
      });
    }
    const setChange = $('#setChange');
    if (setChange) {
      setChange.addEventListener('change', (event) => {
        lanSettings.change = event.target.checked;
        persistLAN();
      });
    }
    const aiLifelines = $('#aiLifelines');
    if (aiLifelines) {
      aiLifelines.addEventListener('change', (event) => {
        aiSettings.lifelines = event.target.checked;
        persistAI();
      });
    }
    const aiStart = $('#aiStart');
    if (aiStart) {
      aiStart.addEventListener('click', () => {
        ML.nav.toast('مباراة AI الآن تعمل محليًا — لا توجد حاجة إلى سيرفر أو إنترنت.');
        const started = ML.game.start('ai');
        if (!started) ML.nav.toast('تعذّر بدء مباراة AI من البنك الحالي.');
      });
    }
  }

  function bindTournamentSounds() {
    const bindChannel = (prefix, soundOnId, sfxVolId, sfxValId, testSfxId, musicOnId, musicVolId, musicValId, testMusicId) => {
      const sfxOn = $(soundOnId);
      if (sfxOn) {
        sfxOn.addEventListener('change', () => {
          ML.audio.unlock();
          settings.setSound(sfxOn.checked);
          ML.audio.applyVolumes();
          if (sfxOn.checked) ML.audio.play('select');
        });
      }
      const sfxVol = $(sfxVolId);
      if (sfxVol) {
        sfxVol.addEventListener('input', () => {
          settings.setSfxVolume(sfxVol.value);
          const label = $(sfxValId);
          if (label) label.textContent = String(settings.getSfxVolume());
          ML.audio.applyVolumes();
        });
        sfxVol.addEventListener('change', () => ML.audio.play('correct'));
      }
      const testSfx = $(testSfxId);
      if (testSfx) {
        testSfx.addEventListener('click', () => {
          ML.audio.unlock();
          ML.audio.play('correct');
        });
      }
      const musicOn = $(musicOnId);
      if (musicOn) {
        musicOn.addEventListener('change', () => {
          settings.setMusic(musicOn.checked);
          ML.audio.applyVolumes();
          if (musicOn.checked) ML.audio.startMusic();
          else ML.audio.stopMusic();
        });
      }
      const musicVol = $(musicVolId);
      if (musicVol) {
        musicVol.addEventListener('input', () => {
          settings.setMusicVolume(musicVol.value);
          const label = $(musicValId);
          if (label) label.textContent = String(settings.getMusicVolume());
          ML.audio.applyVolumes();
        });
      }
      const testMusic = $(testMusicId);
      if (testMusic) {
        testMusic.addEventListener('click', () => {
          if (!settings.musicOn) {
            ML.nav.toast('شغّل الموسيقى أولًا من المفتاح أعلاه');
            return;
          }
          ML.audio.startMusic();
          ML.nav.toast('تعمل الموسيقى الآن');
        });
      }
    };

    bindChannel('#lanSfxOnToggle', '#lanSfxOnToggle', '#lanSfxVolume', '#lanSfxVolumeValue', '#lanTestSfxBtn', '#lanMusicOnToggle', '#lanMusicVolume', '#lanMusicVolumeValue', '#lanTestMusicBtn');
    bindChannel('#ingameSfxOnToggle', '#ingameSfxOnToggle', '#ingameSfxVolume', '#ingameSfxVolumeValue', '#ingameTestSfxBtn', '#ingameMusicOnToggle', '#ingameMusicVolume', '#ingameMusicVolumeValue', '#ingameTestMusicBtn');
  }

  function init() {
    applyDisplayPreferences();
    updateSoundIcon();
    bindGeneralSettings();

    const settingsBtn = $('#settingsBtn');
    if (settingsBtn) settingsBtn.addEventListener('click', openGeneralSettings);

    bindSettingChips();
    bindRoomCodeInput();
    bindLanEvents();
    bindTournament();
    bindTournamentSounds();
    syncSettingsUI();
    applyTourKind(tourKind);
    updateJoinState();
    renderProfilePanel();
  }


  ML.settingsUI = {
    init,
    getTourKind: () => tourKind,
    openSettingsDialog: openGeneralSettings,
    openGeneralSettings,
    renderProfilePanel,
    renderAudioSettings,
    toggleSound,
    updateSoundIcon,
    applyDisplayPreferences,
    lanShow,
    renderLobby: renderPlayers,
    renderPlayers,
    resetLanView,
    handleLanBack,
    handleGuestLinkLost,
    sanitizeRoomCode,
    updateJoinState,
    setConnectionMode,
    createRoom,
    aiSettings,
    lanSettings,
    MAX_PLAYERS,
    MIN_PLAYERS,
  };
})();
