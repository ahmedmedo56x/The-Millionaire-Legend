/* ==========================================================================
   أسطورة المليون — storage.js
   LocalStorage for simple preferences, IndexedDB for the results history and
   the question-bank cache. No network, no cookies, no third-party storage.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});

  const DB_NAME = 'millionaire_legend';
  const DB_VERSION = 2;
  const RESULTS_STORE = 'results';
  const KV_STORE = 'kv';
  const FALLBACK_RESULTS_KEY = 'ml_results_fallback';
  const MAX_FALLBACK_RESULTS = 50;

  /* Keys that belonged to the removed demo question bank. Only these are
     deleted; sound, timer and every other preference is preserved. */
  const LEGACY_QUESTION_KEYS = [
    'ml_questions',
    'ml_question_bank',
    'ml_questionBank',
    'ml_bank',
    'ml_bank_cache',
    'ml_explanations',
    'ml_demo_questions',
    'ml_quiz_bank',
    'ml_questions_v1',
  ];

  const hasLS = (() => {
    try {
      const k = '__ml_test__';
      localStorage.setItem(k, '1');
      localStorage.removeItem(k);
      return true;
    } catch (_) {
      return false;
    }
  })();

  function readRaw(key) {
    if (!hasLS) return null;
    try {
      return localStorage.getItem(key);
    } catch (_) {
      return null;
    }
  }

  function writeRaw(key, value) {
    if (!hasLS) return false;
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (_) {
      return false;
    }
  }

  function removeRaw(key) {
    if (!hasLS) return;
    try {
      localStorage.removeItem(key);
    } catch (_) {
      /* ignore quota / privacy-mode errors */
    }
  }

  function getJSON(key, fallback) {
    const raw = readRaw(key);
    if (raw === null) return fallback;
    try {
      const parsed = JSON.parse(raw);
      return parsed === null ? fallback : parsed;
    } catch (_) {
      return fallback;
    }
  }

  function setJSON(key, value) {
    try {
      return writeRaw(key, JSON.stringify(value));
    } catch (_) {
      return false;
    }
  }

  const settings = {
    get soundOn() {
      return readRaw('ml_sound') !== 'off';
    },
    setSound(on) {
      writeRaw('ml_sound', on ? 'on' : 'off');
    },
    get timer() {
      const raw = readRaw('ml_timer');
      const n = Number(raw);
      return raw !== null && [15, 20, 30, 45, 60, 0].includes(n) ? n : 45;
    },
    setTimer(seconds) {
      writeRaw('ml_timer', String(seconds));
    },
    get language() {
      const lang = readRaw('ml_lang');
      return lang === 'en' ? 'en' : 'ar';
    },
    setLanguage(lang) {
      writeRaw('ml_lang', lang === 'en' ? 'en' : 'ar');
    },
    get reduceMotion() {
      return readRaw('ml_reduce_motion') === '1';
    },
    setReduceMotion(on) {
      writeRaw('ml_reduce_motion', on ? '1' : '0');
    },
    get darkMode() {
      return readRaw('ml_dark_mode') === '1';
    },
    setDarkMode(on) {
      writeRaw('ml_dark_mode', on ? '1' : '0');
    },
    get musicOn() {
      return readRaw('ml_music') !== 'off';
    },
    setMusic(on) {
      writeRaw('ml_music', on ? 'on' : 'off');
    },
    getSfxVolume() {
      const raw = Number(readRaw('ml_sfx_volume') ?? 70);
      return Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 70;
    },
    setSfxVolume(value) {
      const n = Math.max(0, Math.min(100, Number(value) || 0));
      writeRaw('ml_sfx_volume', String(Math.round(n)));
    },
    getMusicVolume() {
      const raw = Number(readRaw('ml_music_volume') ?? 70);
      return Number.isFinite(raw) ? Math.max(0, Math.min(100, raw)) : 70;
    },
    setMusicVolume(value) {
      const n = Math.max(0, Math.min(100, Number(value) || 0));
      writeRaw('ml_music_volume', String(Math.round(n)));
    },
    getJSON,
    setJSON,
    remove: removeRaw,
  };

  const profile = {
    get name() {
      const raw = readRaw('ml_player_name');
      return raw && typeof raw === 'string' ? raw.slice(0, 24) : '';
    },
    get age() {
      const raw = Number(readRaw('ml_player_age'));
      return Number.isFinite(raw) && raw >= 4 && raw <= 120 ? Math.round(raw) : null;
    },
    /** Avatar image as a small data URL (resized before saving). */
    get avatar() {
      const raw = readRaw('ml_player_avatar');
      return raw && typeof raw === 'string' ? raw : '';
    },
    set({ name, age, avatar } = {}) {
      // Only touch the fields that were actually provided, so updating the
      // avatar never erases the player's name or age.
      if (name !== undefined) {
        const cleanName = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 24);
        if (cleanName) writeRaw('ml_player_name', cleanName);
        else removeRaw('ml_player_name');
      }
      if (age !== undefined && age !== null) {
        const n = Number(age);
        if (Number.isFinite(n)) writeRaw('ml_player_age', String(Math.max(4, Math.min(120, Math.round(n)))));
      }
      if (typeof avatar === 'string') {
        if (avatar) writeRaw('ml_player_avatar', avatar);
        else removeRaw('ml_player_avatar');
      }
      return true;
    },
    /** True once the player has entered both a name and an age. */
    isComplete() {
      return !!profile.name && profile.age != null;
    },
    clear() {
      removeRaw('ml_player_name');
      removeRaw('ml_player_age');
      removeRaw('ml_player_avatar');
    },
  };

  /* ------------------------------------------------------------------ *
   * IndexedDB
   * ------------------------------------------------------------------ */
  let dbPromise = null;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined' || !indexedDB) {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      let req;
      try {
        req = indexedDB.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(RESULTS_STORE)) {
          const store = db.createObjectStore(RESULTS_STORE, {
            keyPath: 'id',
            autoIncrement: true,
          });
          store.createIndex('createdAt', 'createdAt', { unique: false });
          store.createIndex('mode', 'mode', { unique: false });
        }
        if (!db.objectStoreNames.contains(KV_STORE)) {
          db.createObjectStore(KV_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
    return dbPromise;
  }

  function tx(storeName, mode, action) {
    return openDB().then(
      (db) =>
        new Promise((resolve, reject) => {
          let transaction;
          try {
            transaction = db.transaction(storeName, mode);
          } catch (err) {
            reject(err);
            return;
          }
          const store = transaction.objectStore(storeName);
          let request;
          try {
            request = action(store);
          } catch (err) {
            reject(err);
            return;
          }
          transaction.oncomplete = () => resolve(request ? request.result : undefined);
          transaction.onerror = () => reject(transaction.error || new Error('IndexedDB error'));
          transaction.onabort = () => reject(transaction.error || new Error('IndexedDB aborted'));
        })
    );
  }

  /* ------------------------------------------------------------------ *
   * Results history
   * ------------------------------------------------------------------ */
  const fallbackResults = {
    add(record) {
      const list = getJSON(FALLBACK_RESULTS_KEY, []);
      list.push(record);
      while (list.length > MAX_FALLBACK_RESULTS) list.shift();
      setJSON(FALLBACK_RESULTS_KEY, list);
      return Promise.resolve(record);
    },
    list(limit) {
      const list = getJSON(FALLBACK_RESULTS_KEY, []).slice().reverse();
      return Promise.resolve(list.slice(0, limit));
    },
    clear() {
      removeRaw(FALLBACK_RESULTS_KEY);
      return Promise.resolve();
    },
  };

  const results = {
    async add(record) {
      const rawMode = record.mode == null ? '' : String(record.mode);
      const mode = rawMode === 'ai' ? 'ai' : rawMode === 'classic' || !rawMode ? 'classic' : rawMode;
      const entry = {
        mode,
        won: !!record.won,
        prize: Number.isFinite(record.prize) ? record.prize : 0,
        score: Number.isFinite(record.score) ? record.score : 0,
        total: Number.isFinite(record.total) ? record.total : 0,
        correct: Number.isFinite(record.correct) ? Math.max(0, Math.floor(record.correct)) : null,
        category: record.category == null ? '' : String(record.category).slice(0, 60),
        durationSec: Number.isFinite(record.durationSec) ? Math.max(0, Math.floor(record.durationSec)) : 0,
        createdAt: record.createdAt || Date.now(),
      };
      try {
        await tx(RESULTS_STORE, 'readwrite', (store) => store.add(entry));
        return entry;
      } catch (_) {
        return fallbackResults.add(entry);
      }
    },
    async list(limit = 10) {
      try {
        const all = await tx(RESULTS_STORE, 'readonly', (store) => store.getAll());
        return (all || []).sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
      } catch (_) {
        return fallbackResults.list(limit);
      }
    },
    async clear() {
      try {
        await tx(RESULTS_STORE, 'readwrite', (store) => store.clear());
      } catch (_) {
        /* fall through to the local fallback */
      }
      return fallbackResults.clear();
    },
  };

  /* ------------------------------------------------------------------ *
   * Key/value cache (question bank, schema metadata)
   * ------------------------------------------------------------------ */
  const cache = {
    async get(key) {
      try {
        const row = await tx(KV_STORE, 'readonly', (store) => store.get(key));
        return row ? row.value : null;
      } catch (_) {
        return getJSON('ml_cache_' + key, null);
      }
    },
    async set(key, value) {
      try {
        await tx(KV_STORE, 'readwrite', (store) => store.put({ key, value, savedAt: Date.now() }));
        return true;
      } catch (_) {
        return setJSON('ml_cache_' + key, value);
      }
    },
    async remove(key) {
      try {
        await tx(KV_STORE, 'readwrite', (store) => store.delete(key));
      } catch (_) {
        /* ignore */
      }
      removeRaw('ml_cache_' + key);
    },
  };

  /* Remove only question-bank data left by older builds. Preferences,
     sound, timer and results are untouched. */
  function cleanupLegacyQuestionData() {
    // Only keys that older builds used for demo questions. The v0.2.0 cache
    // held the intentionally empty JSON bank; it is removed so the new .qs
    // bank is always the source of truth. User preferences and results stay.
    LEGACY_QUESTION_KEYS.forEach(removeRaw);
    try {
      cache.remove('questionBank').catch(() => {});
    } catch (_) {
      /* ignore */
    }
  }

  ML.storage = {
    settings,
    profile,
    results,
    cache,
    cleanupLegacyQuestionData,
    legacyQuestionKeys: LEGACY_QUESTION_KEYS.slice(),
  };
})();
