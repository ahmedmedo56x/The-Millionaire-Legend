/* ==========================================================================
   أسطورة المليون — questions.js
   Question-bank loader for the official .qs format (v0.8.5).

   - Loads the bundled bank from data/questions/*.qs, one file per topic
     (never .json). The files are merged in a stable category order.
   - Validates every record with qs-format.js and caches the raw files for
     offline start-up.
   - Merges the bundled bank with every imported .qs collection, removing
     duplicates.
   - Builds competition sessions with a progressive difficulty ladder and a
     fresh answer order per competition. The stored question is never mutated:
     a session item is a frozen view that keeps the original answers.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});

  const SCHEMA_VERSION = 1;
  const BANK_VERSION = '0.8.5';
  // One bundled .qs file per topic. The order is also the order used when the
  // files are merged, so the built-in bank keeps a stable question order.
  const TOPIC_FILES = [
    'data/questions/entertainment.qs',
    'data/questions/general.qs',
    'data/questions/geography.qs',
    'data/questions/grammar.qs',
    'data/questions/history.qs',
    'data/questions/literature.qs',
    'data/questions/math.qs',
    'data/questions/programming.qs',
    'data/questions/science.qs',
    'data/questions/sports.qs',
  ];
  const DEFAULT_URL = TOPIC_FILES;
  const BANK_NAME = 'بنك أسئلة أسطورة المليون';
  const CACHE_KEY = 'questionBankQs';
  const CACHE_VERSION = 2;
  /* The bank published by the admin is cached under its own key so it can be
   * used offline without touching the bundled .qs files. */
  const REMOTE_CACHE_KEY = 'questionBankRemote';
  const REMOTE_CACHE_VERSION = 1;
  const MIN_CLASSIC_QUESTIONS = 15;
  const LEVELS = ['سهل', 'متوسط', 'صعب', 'خبير', 'نخبة'];
  const DIFFICULTY_LABEL = { easy: 'سهل', medium: 'متوسط', hard: 'صعب', genius: 'نخبة' };

  let builtin = [];
  let bank = [];
  let meta = {
    schema: SCHEMA_VERSION,
    name: 'البنك الأساسي',
    version: BANK_VERSION,
    language: 'ar',
    updated: '',
    count: 0,
  };
  let status = 'idle'; // idle | loading | ready | error
  let lastError = null;
  const listeners = new Set();

  function emit() {
    const snapshot = { bank, meta, status, error: lastError, count: bank.length };
    listeners.forEach((fn) => {
      try {
        fn(snapshot);
      } catch (_) {
        /* a listener must never break loading */
      }
    });
  }

  function toText(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  function canonicalList(list) {
    if (!Array.isArray(list)) return [];
    return list.map((item, index) => ML.qs.canonical(item, index)).filter(Boolean);
  }

  function tag(question, source) {
    return {
      id: question.id,
      type: question.type || 'mcq',
      cat: question.cat,
      subcategory: question.subcategory || '',
      level: question.level,
      tags: Array.isArray(question.tags) ? question.tags : [],
      points: question.points,
      q: question.q,
      a: question.a ? question.a.slice() : [],
      options: question.options || null,
      correctId: question.correctId || '',
      c: question.c,
      explanation: question.explanation || '',
      source,
    };
  }

  function setBuiltin(list, newMeta) {
    builtin = canonicalList(list);
    const source = newMeta && typeof newMeta === 'object' ? newMeta : {};
    meta = {
      schema: SCHEMA_VERSION,
      name: toText(source.name) || 'البنك الأساسي',
      version: toText(source.version) || BANK_VERSION,
      language: toText(source.language) || 'ar',
      updated: toText(source.updated || source.created),
      count: builtin.length,
    };
    rebuild();
    return builtin.length;
  }

  /* Kept for compatibility with older callers/tests: sets the bundled bank. */
  function setBank(list, newMeta) {
    lastError = null;
    status = 'ready';
    return setBuiltin(list, newMeta);
  }

  function rebuild() {
    const merged = [];
    const seenText = new Set();
    const seenId = new Set();

    function add(question, source) {
      const key = ML.qs.dedupeKey(question);
      if (!key || seenText.has(key)) return;
      seenText.add(key);
      let id = question.id;
      if (seenId.has(id)) {
        let suffix = 2;
        while (seenId.has(id + '-' + suffix)) suffix += 1;
        id = id + '-' + suffix;
      }
      seenId.add(id);
      merged.push(tag({ ...question, id }, source));
    }

    builtin.forEach((question) => add(question, 'builtin'));

    bank = merged;
    meta = { ...meta, count: bank.length };
    emit();
    return bank.length;
  }

  function sourceList(url) {
    if (Array.isArray(url)) {
      const list = url.map(toText).filter(Boolean);
      return list.length ? list : TOPIC_FILES.slice();
    }
    const single = toText(url);
    return single ? [single] : TOPIC_FILES.slice();
  }

  function combineFiles(files) {
    const questions = [];
    let firstMeta = null;
    files.forEach((file) => {
      const parsed = ML.qs.parse(file.text);
      if (!parsed.ok) {
        throw new Error((file.url ? file.url + ': ' : '') + (parsed.error || 'invalid .qs file'));
      }
      questions.push(...parsed.questions);
      if (!firstMeta) firstMeta = parsed.meta;
    });
    if (!questions.length) throw new Error('empty question bank');
    return { questions, meta: firstMeta || {} };
  }

  async function readCache() {
    let cachedText = null;
    try {
      cachedText = ML.storage && ML.storage.cache ? await ML.storage.cache.get(CACHE_KEY) : null;
    } catch (_) {
      cachedText = null;
    }
    if (!cachedText || typeof cachedText !== 'string') return null;

    let payload = null;
    try {
      const obj = JSON.parse(cachedText);
      if (obj && obj.v === CACHE_VERSION && Array.isArray(obj.files)) payload = obj;
    } catch (_) {
      /* Legacy builds cached one raw .qs document. */
    }

    try {
      if (!payload) {
        const parsed = ML.qs.parse(cachedText);
        if (!parsed.ok) return null;
        return {
          questions: parsed.questions,
          meta: parsed.meta || {},
          name: parsed.meta && parsed.meta.name,
          language: parsed.meta && parsed.meta.language,
          updated: parsed.meta && parsed.meta.created,
        };
      }

      const files = payload.files.filter((file) => file && typeof file.text === 'string');
      if (!files.length) return null;
      const combined = combineFiles(files);
      return {
        questions: combined.questions,
        meta: combined.meta,
        name: payload.name,
        language: payload.language,
        updated: payload.updated,
      };
    } catch (_) {
      return null;
    }
  }

  /** The bank the admin published, cached locally for offline play. */
  async function readRemoteCache() {
    let raw = null;
    try {
      raw = ML.storage && ML.storage.cache ? await ML.storage.cache.get(REMOTE_CACHE_KEY) : null;
    } catch (_) {
      raw = null;
    }
    if (!raw || typeof raw !== 'string') return null;
    try {
      const payload = JSON.parse(raw);
      if (!payload || payload.v !== REMOTE_CACHE_VERSION || !Array.isArray(payload.questions)) return null;
      const questions = payload.questions.map((q, i) => ML.qs.canonical(q, i)).filter(Boolean);
      if (!questions.length) return null;
      return {
        questions,
        meta: { name: 'بنك أسطورة المليون', version: payload.version || '', language: 'ar' },
        name: 'بنك أسطورة المليون',
        language: 'ar',
        updated: payload.updated || '',
      };
    } catch (_) {
      return null;
    }
  }

  async function load(url = DEFAULT_URL) {
    status = 'loading';
    lastError = null;
    emit();

    /* The published bank wins over the bundled files. */
    const remote = await readRemoteCache();
    if (remote && remote.questions.length) {
      setBuiltin(remote.questions, remote.meta);
      status = 'ready';
      lastError = null;
      emit();
      return remote.questions.length;
    }

    const sources = sourceList(url);
    try {
      if (typeof fetch !== 'function') throw new Error('fetch unavailable');
      const files = [];
      const seenText = new Set();
      for (const source of sources) {
        const response = await fetch(source, { cache: 'no-store' });
        if (!response || !response.ok) {
          throw new Error(source + ': HTTP ' + (response ? response.status : 'error'));
        }
        const text = await response.text();
        // Guards against a misconfigured manifest that points twice at the
        // same document; identical text is parsed only once.
        if (seenText.has(text)) continue;
        seenText.add(text);
        files.push({ url: source, text });
      }
      if (!files.length) throw new Error('empty question bank');

      const combined = combineFiles(files);
      const multi = files.length > 1;
      const name = multi ? BANK_NAME : combined.meta.name || BANK_NAME;
      if (ML.storage && ML.storage.cache) {
        ML.storage.cache
          .set(
            CACHE_KEY,
            JSON.stringify({
              v: CACHE_VERSION,
              name,
              language: combined.meta.language || 'ar',
              updated: combined.meta.created || '',
              files: files.map((file) => ({ url: file.url, text: file.text })),
            })
          )
          .catch(() => {});
      }
      setBuiltin(combined.questions, {
        name,
        language: combined.meta.language,
        updated: combined.meta.created,
      });
      status = 'ready';
      lastError = null;
      emit();
      return bank;
    } catch (err) {
      lastError = err;
      const cached = await readCache();
      if (cached) {
        setBuiltin(cached.questions, {
          name: cached.name || cached.meta.name || 'البنك الأساسي',
          language: cached.language || cached.meta.language,
          updated: cached.updated || cached.meta.created,
        });
        status = 'ready';
        emit();
        return bank;
      }
      builtin = [];
      bank = [];
      status = 'error';
      emit();
      return bank;
    }
  }

  function getAll() {
    return bank.slice();
  }

  function getBuiltin() {
    return builtin.map((question, index) => tag(ML.qs.canonical(question, index), 'builtin'));
  }

  function get(id) {
    return bank.find((question) => question.id === String(id)) || null;
  }

  function categories() {
    const out = [];
    bank.forEach((question) => {
      if (!out.includes(question.cat)) out.push(question.cat);
    });
    return out;
  }

  function modes() {
    const out = [];
    bank.forEach((question) => {
      const cat = question.cat;
      if (!cat) return;
      const existing = out.find((m) => m.id === cat);
      if (existing) {
        existing.count += 1;
        return;
      }
      out.push({ id: cat, name: cat, count: 1 });
    });
    return out;
  }

  function search(term) {
    const needle = toText(term).toLowerCase();
    if (!needle) return getAll();
    return bank.filter(
      (question) =>
        question.q.toLowerCase().includes(needle) ||
        question.cat.toLowerCase().includes(needle) ||
        question.level.toLowerCase().includes(needle)
    );
  }

  function shuffle(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  /* A frozen per-competition view: the answer options are shuffled together
     with their stable IDs, and the correct answer is remapped through the
     stable option ID so randomization never changes the outcome. `origin` keeps
     the untouched stored question. */
  function makeView(question) {
    const source =
      question.options && question.options.length
        ? question.options
        : (question.a || []).map((text, i) => ({ id: 'opt_' + String(i + 1).padStart(2, '0'), text }));
    const order = shuffle([0, 1, 2, 3]);
    const options = order.map((i) => ({ id: source[i].id, text: source[i].text }));
    const correctId = question.correctId || (question.origin && question.origin.correctId) || '';
    const correctOpt = options.find((o) => o.id === correctId) || options[0];
    const correctIdx = Math.max(0, options.indexOf(correctOpt));
    const answers = options.map((o) => o.text);
    const origin = question.origin || {
      a: (question.a || []).slice(),
      c: question.c,
      options: question.options || null,
      correctId: correctId,
      id: question.id,
    };
    const originOptions = origin.options || source;
    return Object.freeze({
      id: question.id,
      type: question.type || 'mcq',
      cat: question.cat,
      subcategory: question.subcategory || '',
      level: question.level,
      tags: question.tags || [],
      points: question.points,
      q: question.q,
      a: Object.freeze(answers),
      options: Object.freeze(options.map((o) => Object.assign({}, o))),
      correctId: correctOpt.id,
      c: correctIdx,
      explanation: question.explanation,
      source: question.source,
      origin: Object.freeze({
        a: Object.freeze((origin.a || []).slice()),
        c: origin.c,
        options: Object.freeze((originOptions || []).map((o) => Object.assign({}, o))),
        correctId: origin.correctId || '',
        id: origin.id,
      }),
    });
  }

  function filteredPool(difficulty) {
    if (!difficulty || difficulty === 'mixed') return bank;
    const label = DIFFICULTY_LABEL[difficulty];
    if (!label) return bank;
    const filtered = bank.filter((question) => question.level === label);
    return filtered.length ? filtered : bank;
  }

  /* Picks questions progressively from easy to genius. The schedule spreads
     the four levels over the requested count (15 -> 4/4/4/3). */
  function ladderPick(pool, count) {
    const buckets = LEVELS.map((level) => shuffle(pool.filter((question) => question.level === level)));
    const picked = [];
    for (let i = 0; i < count; i += 1) {
      const levelIndex = Math.min(LEVELS.length - 1, Math.floor((i * LEVELS.length) / count));
      let question = buckets[levelIndex].pop();
      if (!question) {
        for (let b = 0; b < buckets.length; b += 1) {
          if (buckets[b].length) {
            question = buckets[b].pop();
            break;
          }
        }
      }
      if (!question) break;
      picked.push(question);
    }
    return picked;
  }

  function selectQuestions(options) {
    const opts = options || {};
    const mode = opts.mode || 'classic';
    const wanted = Math.max(1, Number(opts.count) || MIN_CLASSIC_QUESTIONS);
    if (!bank.length) return [];

    if (mode === 'ai') {
      const pool = filteredPool(opts.difficulty);
      let selected = shuffle(pool);
      if (selected.length > wanted) selected = selected.slice(0, wanted);
      return selected;
    }

    // Game mode: the mode identifier is a topic (category) resolved from the
    // bank itself, so one game mode only ever plays questions of a single topic.
    const pool = mode === 'classic' ? filteredPool(opts.difficulty) : bank.filter((q) => q.cat === mode);
    if (!pool.length) return [];
    const count = Math.min(wanted, pool.length);
    if (mode !== 'classic' || opts.order === 'random') {
      return shuffle(pool).slice(0, count);
    }
    return ladderPick(pool, count);
  }

  function buildSession(options) {
    return selectQuestions(options).map(makeView);
  }

  /* Compatibility alias: sessions now always carry shuffled answers. */
  function pickSession(options) {
    return buildSession(options);
  }

  function subscribe(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  ML.bank = {
    SCHEMA_VERSION,
    BANK_VERSION,
    MIN_CLASSIC_QUESTIONS,
    LEVELS,
    TOPIC_FILES,
    load,
    setBank,
    setBuiltin,
    rebuild,
    getAll,
    getBuiltin,
    get,
    categories,
    modes,
    search,
    selectQuestions,
    buildSession,
    pickSession,
    shuffle,
    subscribe,
    get count() {
      return bank.length;
    },
    get status() {
      return status;
    },
    get meta() {
      return { ...meta };
    },
    get error() {
      return lastError;
    },
    isClassicReady() {
      return bank.length >= MIN_CLASSIC_QUESTIONS;
    },
  };
})();
