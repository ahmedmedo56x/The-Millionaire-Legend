/* ==========================================================================
   أسطورة المليون — audio.js
   Audio Manager: SFX + music channels with per-channel volume, debounce for
   rapid taps, one common unlock-on-gesture entry point, and graceful
   degradation (missing file or WebView policy must never break the game).
   All assets are original, locally bundled WAVs (16-bit PCM).
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});

  const FILES = {
    // interface
    select: 'sounds/sfx/select.wav',
    back: 'sounds/sfx/back.wav',
    error: 'sounds/sfx/error.wav',
    // match flow
    start: 'sounds/sfx/start.wav',
    question: 'sounds/sfx/question.wav',
    next: 'sounds/sfx/next.wav',
    countdown: 'sounds/sfx/countdown.wav',
    tick: 'sounds/sfx/tick.wav',
    milestone: 'sounds/sfx/milestone.wav',
    win: 'sounds/sfx/win.wav',
    finish: 'sounds/sfx/finish.wav',
    // answers & lifelines
    correct: 'sounds/sfx/correct.wav',
    wrong: 'sounds/sfx/wrong.wav',
    fifty: 'sounds/sfx/fifty.wav',
    audience: 'sounds/sfx/audience.wav',
    friend: 'sounds/sfx/friend.wav',
    switch: 'sounds/sfx/switch.wav',
  };

  const MUSIC_SRC = 'sounds/music/game_loop.wav';
  const DEBOUNCE_MS = 90;

  const sfx = Object.create(null);
  const lastPlayed = Object.create(null);
  let unlocked = false;
  let music = null;
  let musicWanted = false;

  function clamp01(v) {
    return Math.max(0, Math.min(100, Number(v) || 0)) / 100;
  }

  function sfxVolume() {
    const s = ML.storage && ML.storage.settings;
    return s && typeof s.getSfxVolume === 'function' ? clamp01(s.getSfxVolume()) * 0.9 : 0.7;
  }

  function musicVolume() {
    const s = ML.storage && ML.storage.settings;
    return s && typeof s.getMusicVolume === 'function' ? clamp01(s.getMusicVolume()) * 0.55 : 0.7;
  }

  function sfxAllowed() {
    return !ML.storage || ML.storage.settings.soundOn;
  }

  function musicAllowed() {
    return !ML.storage || ML.storage.settings.musicOn;
  }

  function getSfx(name) {
    const src = FILES[name];
    if (!src) return null;
    let audio = sfx[name];
    if (!audio) {
      try {
        audio = new Audio(src);
        audio.preload = 'auto';
        sfx[name] = audio;
      } catch (_) {
        return null;
      }
    }
    return audio;
  }

  function playSfx(name) {
    if (!sfxAllowed()) return;
    const now = Date.now();
    if (lastPlayed[name] && now - lastPlayed[name] < DEBOUNCE_MS) return;
    lastPlayed[name] = now;
    const audio = getSfx(name);
    if (!audio) return;
    try {
      audio.pause();
      audio.currentTime = 0;
      audio.volume = sfxVolume();
      const promise = audio.play();
      if (promise && typeof promise.catch === 'function') promise.catch(() => {});
      unlocked = true;
    } catch (_) {
      /* silent by design */
    }
  }

  function stopAllSfx() {
    Object.keys(sfx).forEach((name) => {
      const audio = sfx[name];
      if (!audio) return;
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch (_) {
        /* ignore */
      }
    });
    lastPlayed.__all = Date.now();
  }

  function getMusic() {
    if (music) return music;
    try {
      music = new Audio(MUSIC_SRC);
      music.preload = 'auto';
      music.loop = true;
      music.volume = musicVolume();
    } catch (_) {
      music = null;
    }
    return music;
  }

  function startMusic() {
    musicWanted = true;
    if (!musicAllowed()) return;
    const audio = getMusic();
    if (!audio) return;
    try {
      audio.volume = musicVolume();
      const promise = audio.play();
      if (promise && typeof promise.catch === 'function') promise.catch(() => {});
    } catch (_) {
      /* silent by design */
    }
  }

  function stopMusic() {
    musicWanted = false;
    if (!music) return;
    try {
      music.pause();
      music.currentTime = 0;
    } catch (_) {
      /* ignore */
    }
  }

  /** Re-apply volumes after the settings screen changes a slider. */
  function applyVolumes() {
    Object.keys(sfx).forEach((name) => {
      const audio = sfx[name];
      if (audio) audio.volume = sfxVolume();
    });
    if (music) {
      music.volume = musicVolume();
      if (!musicAllowed() && !music.paused) stopMusic();
      else if (musicAllowed() && musicWanted && music.paused) startMusic();
    }
  }

  function preload() {
    Object.keys(FILES).forEach(getSfx);
    getMusic();
  }

  /* Must be called from a user gesture before any programmatic playback on
     stricter WebView versions. */
  function unlock() {
    if (unlocked) return;
    const audio = getSfx('select');
    if (!audio) return;
    try {
      const promise = audio.play();
      if (promise && typeof promise.then === 'function') {
        promise
          .then(() => {
            audio.pause();
            audio.currentTime = 0;
            unlocked = true;
          })
          .catch(() => {});
      }
    } catch (_) {
      /* ignore */
    }
  }

  ML.audio = {
    FILES,
    play: playSfx,
    preload,
    unlock,
    stopAllSfx,
    startMusic,
    stopMusic,
    applyVolumes,
    isMusicWanted: () => musicWanted,
    getAudioElement: (name) => getSfx(name),
  };
})();
