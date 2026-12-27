/* ==========================================================================
   أسطورة المليون — audio.js
   Audio Manager: SFX + music channels with per-channel volume, debounce for
   rapid taps, one common unlock-on-gesture entry point, and graceful
   degradation (missing file or WebView policy must never break the game).
   All assets are original, locally bundled audio files (WAV/MP3).
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});

  // ملاحظة: الأسماء تعكس ملفات Sound system.zip الجديدة.
  // الخريطة التقريبية (تصحيحها إن أمكن): correct->correct-answer, wrong->wrong-answer,
  // friend->phone-a-friend; باقي keys تشير إلى بقية الملفات المتاحة.
  const FILES = {
    // interface
    select: 'sounds/sfx/let-s-play.mp3',
    back: 'sounds/sfx/commerical-break.mp3',
    error: 'sounds/sfx/fastest-finger.mp3',
    // match flow
    start: 'sounds/sfx/final-answer.mp3',
    question: 'sounds/sfx/100-1000-music.mp3',
    next: 'sounds/sfx/2000-32000.mp3',
    countdown: 'sounds/sfx/64000-music.mp3',
    tick: 'sounds/sfx/250000-music.mp3',
    milestone: 'sounds/sfx/5000000-music.mp3',
    win: 'sounds/sfx/1000000-music.mp3',
    finish: 'sounds/sfx/main-theme.mp3',
    // answers & lifelines
    correct: 'sounds/sfx/correct-answer.mp3',
    wrong: 'sounds/sfx/wrong-answer.mp3',
    fifty: 'sounds/sfx/phone-a-friend.mp3',
    audience: 'sounds/sfx/let-s-play.mp3',
    friend: 'sounds/sfx/phone-a-friend.mp3',
    switch: 'sounds/sfx/100-1000-music.mp3',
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
