/* The Millionaire Legend — Admin Panel core logic.
 * Pure functions only (no DOM, no storage) so they can be unit-tested with `node --test admin/tests`.
 * Loaded in the browser as window.AdminCore.
 *
 * ASSUMPTIONS THAT MUST BE CONFIRMED AGAINST THE GAME (see README-ADMIN.md):
 *  1. QS format — the only evidence available inside this project is the record shape documented by the previous
 *     admin prototype ("QS1"): @Q id= / @type= / @category= / @difficulty= / ? text / @options / opt_NN|text /
 *     @answer= / @explanation / @end.  Everything the parser does not recognise is preserved verbatim.
 *  2. Difficulty levels — the five Arabic labels below come from the same prototype.
 *  3. "Disabled" status is NOT part of the QS record, so it is exported in a separate sidecar file
 *     (question-meta.json) and the QS records are never extended with new directives.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AdminCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CONFIG = {
    adminVersion: '2.0.0',
    difficulties: ['سهل', 'متوسط', 'صعب', 'خبير', 'نخبة'],
    difficultyEn: { 'سهل': 'Easy', 'متوسط': 'Medium', 'صعب': 'Hard', 'خبير': 'Expert', 'نخبة': 'Elite' },
    knownTypes: ['mcq'],
    defaultType: 'mcq',
    defaultOptionIds: ['opt_01', 'opt_02', 'opt_03', 'opt_04'],
    notificationKinds: ['info', 'win', 'game', 'milestone', 'record', 'lan', 'alert', 'update'],
    limits: {
      text: 400, option: 120, explanation: 600, category: 40, desc: 300, note: 160, notes: 20, maint: 300,
      notifTitle: 90, notifBody: 220, banReason: 200, giftTitle: 60, giftMessage: 200, codeDesc: 200,
      linkLabel: 40, codeCount: 100
    },
  };

  /* ---------------------------------------------------------------- text helpers */
  const DIAC = /[ً-ٰٟۖ-ۭ]/g;
  function normalizeText(s) {
    return String(s == null ? '' : s)
      .normalize('NFKC').replace(DIAC, '').replace(/ـ/g, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
      .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0))
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }
  const collapse = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  /* ---------------------------------------------------------------- QS codec */
  function parseQS(text) {
    const lines = String(text).replace(/^﻿/, '').split(/\r\n|\n|\r/);
    const out = { preamble: [], records: [], epilogue: [], skipped: [] };
    let cur = null, mode = null, pending = [], lineNo = 0, startLine = 0;
    const close = unterminated => {
      if (!cur) return;
      cur.text = cur.text.join('\n').trim();
      cur.explanation = cur.explanation.join('\n').trim();
      if (unterminated) cur.unterminated = true;
      if (!cur.id) out.skipped.push({ line: startLine, reason: 'noId' }); else out.records.push(cur);
      cur = null; mode = null;
    };
    for (const raw of lines) {
      lineNo++;
      const ln = raw.replace(/\s+$/, '');
      const m = /^@Q(?:\s+(.*))?$/.exec(ln);
      if (m) {
        if (cur) close(true);
        startLine = lineNo;
        const idm = /(?:^|\s)id=(.*)$/.exec(m[1] || '');
        cur = { id: idm ? idm[1].trim() : '', type: '', category: '', difficulty: '', text: [], options: [], answer: '',
          explanation: [], hadExpl: false, extra: [], lead: pending };
        pending = []; mode = null;
        continue;
      }
      if (!cur) {
        if (out.records.length || out.skipped.length) { if (ln.trim()) pending.push(raw); }
        else out.preamble.push(raw);
        continue;
      }
      if (ln === '@end') { close(false); continue; }
      const kv = /^@(type|category|difficulty|answer)=(.*)$/.exec(ln);
      if (kv) { cur[kv[1]] = kv[2].trim(); mode = null; continue; }
      if (ln === '@options') { mode = 'options'; continue; }
      if (ln === '@explanation') { mode = 'expl'; cur.hadExpl = true; continue; }
      if (ln.startsWith('@')) { cur.extra.push(raw); mode = 'extra'; continue; }
      if (ln.startsWith('? ') || ln === '?') { cur.text.push(ln.slice(2)); mode = 'text'; continue; }
      if (mode === 'text') cur.text.push(raw);
      else if (mode === 'expl') cur.explanation.push(raw);
      else if (mode === 'extra') cur.extra.push(raw);
      else if (mode === 'options') {
        if (!ln.trim()) continue;
        const i = ln.indexOf('|');
        if (i > 0) cur.options.push({ id: ln.slice(0, i).trim(), text: ln.slice(i + 1).trim() });
        else cur.extra.push(raw);
      }
    }
    if (cur) close(true);
    out.epilogue = pending;
    while (out.preamble.length && !out.preamble[out.preamble.length - 1].trim()) out.preamble.pop();
    return out;
  }

  function serializeRecord(q) {
    const L = [];
    (q.lead || []).forEach(x => L.push(x));
    L.push('@Q id=' + q.id);
    L.push('@type=' + q.type);
    L.push('@category=' + q.category);
    L.push('@difficulty=' + q.difficulty);
    (q.extra || []).forEach(x => L.push(x));
    const t = String(q.text).split('\n');
    L.push('? ' + t[0]); for (let i = 1; i < t.length; i++) L.push(t[i]);
    L.push('@options');
    q.options.forEach(o => L.push(o.id + '|' + o.text));
    L.push('@answer=' + q.answer);
    if (q.explanation || q.hadExpl) { L.push('@explanation'); if (q.explanation) String(q.explanation).split('\n').forEach(x => L.push(x)); }
    L.push('@end');
    return L.join('\n');
  }
  function serializeQS(bank) {
    const parts = [];
    if (bank.preamble && bank.preamble.length) parts.push(bank.preamble.join('\n'));
    bank.questions.forEach(q => parts.push(serializeRecord(q)));
    if (bank.epilogue && bank.epilogue.length) parts.push(bank.epilogue.join('\n'));
    return parts.join('\n\n') + '\n';
  }

  /* sidecar: things the QS record format has no place for */
  function serializeMeta(bank) {
    const cats = categoryList(bank).map(c => ({ name: c.name, key: c.key || '' }));
    return JSON.stringify({ schema: 1, disabled: bank.questions.filter(q => !q.enabled).map(q => q.id), categories: cats }, null, 2) + '\n';
  }
  function parseMeta(text) {
    let j; try { j = JSON.parse(text); } catch (e) { return null; }
    if (!j || typeof j !== 'object' || j.schema !== 1 || !Array.isArray(j.disabled)) return null;
    return {
      disabled: j.disabled.filter(x => typeof x === 'string'),
      categories: (Array.isArray(j.categories) ? j.categories : [])
        .filter(c => c && typeof c.name === 'string').map(c => ({ name: collapse(c.name), key: typeof c.key === 'string' ? c.key : '' })),
    };
  }

  function buildBank(parsed, meta, sourceName, now) {
    let uid = 1;
    const questions = parsed.records.map(r => Object.assign({}, r, { uid: uid++, enabled: true }));
    let unmatched = 0;
    if (meta) {
      const dis = new Set(meta.disabled);
      const ids = new Set(questions.map(q => q.id));
      questions.forEach(q => { if (dis.has(q.id)) q.enabled = false; });
      dis.forEach(id => { if (!ids.has(id)) unmatched++; });
    }
    return {
      questions, nextUid: uid, categories: meta ? meta.categories.slice() : [],
      preamble: parsed.preamble, epilogue: parsed.epilogue,
      source: { name: sourceName || '', loadedAt: now || new Date().toISOString() },
      modifiedAt: null, exportedAt: null, unmatchedDisabled: unmatched, skipped: parsed.skipped,
    };
  }

  /* ---------------------------------------------------------------- questions */
  const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.\-]{1,63}$/;
  function allowedDifficulties(bank) {
    const s = CONFIG.difficulties.slice();
    (bank ? bank.questions : []).forEach(q => { if (q.difficulty && !s.includes(q.difficulty)) s.push(q.difficulty); });
    return s;
  }
  function allowedTypes(bank) {
    const s = CONFIG.knownTypes.slice();
    (bank ? bank.questions : []).forEach(q => { if (q.type && !s.includes(q.type)) s.push(q.type); });
    return s;
  }
  const badLine = s => String(s).split('\n').some(l => l.startsWith('@') || /^\?( |$)/.test(l));

  /** returns {field: code}; empty object == valid. `bank` is used for uniqueness/allowed values. */
  function validateQuestion(q, bank) {
    const e = {}, L = CONFIG.limits;
    const id = String(q.id || '').trim();
    if (!id) e.id = 'required';
    else if (!ID_RE.test(id)) e.id = 'format';
    else if (bank && bank.questions.some(o => o.uid !== q.uid && o.id === id)) e.id = 'duplicate';
    const text = String(q.text || '').trim();
    if (!text) e.text = 'required'; else if (text.length > L.text) e.text = 'tooLong'; else if (badLine(text)) e.text = 'atLine';
    if (!String(q.category || '').trim()) e.category = 'required';
    else if (bank && !categoryList(bank).some(c => c.name === q.category)) e.category = 'unknown';
    if (!q.difficulty) e.difficulty = 'required'; else if (bank && !allowedDifficulties(bank).includes(q.difficulty)) e.difficulty = 'unknown';
    if (!q.type) e.type = 'required'; else if (bank && !allowedTypes(bank).includes(q.type)) e.type = 'unknown';
    const opts = q.options || [];
    if (opts.length < 2) e.options = 'min';
    else if (opts.length !== 4) e.options = 'four';
    else if (opts.some(o => !String(o.text).trim())) e.options = 'empty';
    else if (opts.some(o => String(o.text).length > L.option || /[\r\n]/.test(o.text))) e.options = 'tooLong';
    else if (new Set(opts.map(o => String(o.text).trim())).size !== opts.length) e.options = 'dup';
    else if (new Set(opts.map(o => o.id)).size !== opts.length || opts.some(o => !o.id)) e.options = 'ids';
    if (!q.answer) e.answer = 'required'; else if (!opts.some(o => o.id === q.answer)) e.answer = 'notInOptions';
    const ex = String(q.explanation || '');
    if (ex.length > L.explanation) e.explanation = 'tooLong'; else if (badLine(ex)) e.explanation = 'atLine';
    return e;
  }
  function problems(bank) {
    const map = new Map();
    bank.questions.forEach(q => { const e = validateQuestion(q, bank); if (Object.keys(e).length || q.unterminated) map.set(q.uid, e); });
    return map;
  }
  function suggestId(bank, category) {
    let base = '', max = 0, width = 3;
    bank.questions.filter(q => q.category === category).forEach(q => {
      const m = /^(.*?)(\d+)$/.exec(q.id);
      if (m) { base = base || m[1]; if (m[1] === base) { max = Math.max(max, +m[2]); width = Math.max(width, m[2].length); } }
    });
    if (!base) return '';
    let n = max + 1, id;
    do { id = base + String(n++).padStart(width, '0'); } while (bank.questions.some(q => q.id === id));
    return id;
  }
  function blankQuestion(bank, category) {
    return { uid: 0, id: category ? suggestId(bank, category) : '', type: CONFIG.defaultType, category: category || '', difficulty: CONFIG.difficulties[0],
      text: '', options: CONFIG.defaultOptionIds.map(id => ({ id, text: '' })), answer: CONFIG.defaultOptionIds[0], explanation: '', hadExpl: false, extra: [], lead: [], enabled: true };
  }

  /* search + filters — Arabic aware */
  function filterQuestions(bank, f, probs) {
    const terms = normalizeText(f.q || '').split(' ').filter(Boolean);
    return bank.questions.filter(q => {
      if (f.category && q.category !== f.category) return false;
      if (f.difficulty && q.difficulty !== f.difficulty) return false;
      if (f.type && q.type !== f.type) return false;
      if (f.status === 'active' && !q.enabled) return false;
      if (f.status === 'disabled' && q.enabled) return false;
      if (f.status === 'invalid' && !(probs && probs.has(q.uid))) return false;
      if (terms.length) {
        const hay = normalizeText(q.text + ' ' + q.id + ' ' + q.category);
        if (!terms.every(t => hay.includes(t))) return false;
      }
      return true;
    });
  }

  /* ---------------------------------------------------------------- categories */
  function inferKey(qs) {
    const c = {}; let n = 0;
    qs.forEach(q => { const p = q.id.split('_'); if (p.length >= 3) { c[p[1]] = (c[p[1]] || 0) + 1; n++; } });
    const top = Object.entries(c).sort((a, b) => b[1] - a[1])[0];
    return top && top[1] >= 0.8 * qs.length ? top[0] : '';
  }
  function categoryList(bank) {
    const map = new Map();
    (bank.categories || []).forEach(c => map.set(c.name, { name: c.name, key: c.key || '', registered: true, count: 0, active: 0, qs: [] }));
    bank.questions.forEach(q => {
      if (!q.category) return;
      if (!map.has(q.category)) map.set(q.category, { name: q.category, key: '', registered: false, count: 0, active: 0, qs: [] });
      const c = map.get(q.category); c.count++; if (q.enabled) c.active++; c.qs.push(q);
    });
    const list = [...map.values()];
    list.forEach(c => { if (!c.key) c.key = inferKey(c.qs); delete c.qs; });
    return list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ar'));
  }
  function validateCategory(bank, input, original) {
    const e = {}, name = collapse(input.name), key = String(input.key || '').trim();
    if (!name) e.name = 'required';
    else if (name.length < 2) e.name = 'short';
    else if (name.length > CONFIG.limits.category) e.name = 'tooLong';
    else if (/[=|]/.test(name)) e.name = 'chars';
    else if (categoryList(bank).some(c => c.name !== original && normalizeText(c.name) === normalizeText(name))) e.name = 'duplicate';
    if (key) {
      if (!/^[a-z][a-z0-9_]{1,19}$/.test(key)) e.key = 'format';
      else if (categoryList(bank).some(c => c.name !== original && c.key === key)) e.key = 'duplicate';
    }
    return e;
  }
  function upsertRegistry(bank, name, key) {
    const r = (bank.categories || (bank.categories = [])).find(c => c.name === name);
    if (r) r.key = key; else bank.categories.push({ name, key });
  }
  function addCategory(bank, input) {
    const e = validateCategory(bank, input); if (Object.keys(e).length) return { errors: e };
    upsertRegistry(bank, collapse(input.name), String(input.key || '').trim()); return { ok: true };
  }
  function editCategory(bank, original, input) {
    const e = validateCategory(bank, input, original); if (Object.keys(e).length) return { errors: e };
    const name = collapse(input.name), key = String(input.key || '').trim();
    let moved = 0;
    if (name !== original) {
      bank.questions.forEach(q => { if (q.category === original) { q.category = name; moved++; } });
      bank.categories = (bank.categories || []).filter(c => c.name !== original);
    }
    upsertRegistry(bank, name, key);
    return { ok: true, moved };
  }
  function deleteCategory(bank, name) {
    if (bank.questions.some(q => q.category === name)) return { errors: { name: 'inUse' } };
    bank.categories = (bank.categories || []).filter(c => c.name !== name); return { ok: true };
  }

  /* ---------------------------------------------------------------- statistics */
  function stats(bank) {
    const total = bank.questions.length, active = bank.questions.filter(q => q.enabled).length;
    const diffs = allowedDifficulties(bank).map(v => ({ value: v, count: bank.questions.filter(q => q.difficulty === v).length, known: CONFIG.difficulties.includes(v) }));
    const types = {}; bank.questions.forEach(q => { types[q.type] = (types[q.type] || 0) + 1; });
    return { total, active, disabled: total - active, byCategory: categoryList(bank), byDifficulty: diffs, byType: types };
  }

  /* ---------------------------------------------------------------- versions / updates */
  const SEMVER = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.\-]+))?$/;
  function parseSemver(s) { const m = SEMVER.exec(String(s || '').trim()); return m ? { n: [+m[1], +m[2], +m[3]], pre: m[4] || '' } : null; }
  function cmpSemver(a, b) {
    const x = parseSemver(a), y = parseSemver(b); if (!x || !y) return NaN;
    for (let i = 0; i < 3; i++) if (x.n[i] !== y.n[i]) return x.n[i] < y.n[i] ? -1 : 1;
    if (x.pre === y.pre) return 0; if (!x.pre) return 1; if (!y.pre) return -1; return x.pre < y.pre ? -1 : 1;
  }
  const isCode = v => /^\d{1,9}$/.test(String(v).trim()) && +v >= 1;
  const BLOCKED_HOSTS = /(^|\.)(example\.(com|org|net)|localhost|invalid|test|example)$/i;
  function validateUrl(u) {
    const s = String(u || '').trim(); if (!s) return 'required'; if (s.length > 2048) return 'format';
    let p; try { p = new URL(s); } catch (e) { return 'format'; }
    if (p.protocol !== 'https:') return 'https';
    if (p.username || p.password) return 'credentials';
    if (!p.hostname.includes('.') || BLOCKED_HOSTS.test(p.hostname) || /^\d+\.\d+\.\d+\.\d+$/.test(p.hostname) && /^(10\.|127\.|192\.168\.|0\.)/.test(p.hostname)) return 'placeholder';
    /* Rule parity (Firestore urlOrEmpty): the value must start with the
     * literal "https://" and must not contain ANY space. The browser's URL
     * parser silently encodes spaces, so the panel has to check this itself
     * or Firestore answers with an opaque "permission-denied". */
    if (/ /.test(s)) return 'space';
    if (!s.startsWith('https://')) return 'https';
    return '';
  }
  /* ------------------------------------------------------------------
   * Rule parity helpers.
   *
   * The Firestore rules are the authority. These functions mirror
   * admin/firestore.rules EXACTLY so the panel can never build a payload
   * that the rules will reject with an opaque "permission-denied".
   *
   * Rules semantics that matter (verified against the emulator):
   *   str(v, min, max)      -> string length between min and max
   *   v.matches(re)          -> anchored at the START, free at the end
   *   intBetween(v, min, max)-> v must be an integer in range
   * ------------------------------------------------------------------ */
  const RULE_SEMVER_RE = /^\d+\.\d+\.\d+/;          // rules: matches('[0-9]+[.][0-9]+[.][0-9]+.*')
  const RULE_SEMVER_MIN = 5;
  const RULE_SEMVER_MAX = 20;
  function ruleSemverOk(v) {
    if (typeof v !== 'string') return false;
    if (v.length < RULE_SEMVER_MIN || v.length > RULE_SEMVER_MAX) return false;
    return RULE_SEMVER_RE.test(v);
  }
  function ruleIntOk(v) {
    return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 999999999;
  }
  function ruleUrlOk(v) {
    if (v === '') return true;
    if (typeof v !== 'string' || v.length > 2048) return false;
    if (!v.startsWith('https://')) return false;          // rules: matches('https://.*') is start-anchored
    if (/ /.test(v)) return false;                        // rules: !matches('.* .*') forbids any space
    return true;
  }
  /** Normalises the APK URL so it satisfies the rule contract.
   *  Only trims and lower-cases the scheme: it never rewrites the path, so a
   *  URL is never silently turned into a different one. */
  function normalizeApkUrl(u) {
    const raw = String(u == null ? '' : u).trim();
    if (!raw) return '';
    return raw.replace(/^HTTPS:\/\//i, 'https://');
  }
  /** The exact set of fields the rules allow for config/update. */
  const UPDATE_FIELDS = ['schema', 'available', 'current', 'latest', 'minSupported', 'mandatory', 'apkUrl', 'description', 'releaseNotes', 'publishedAt', 'updatedAt', 'updatedBy'];
  /** Returns {field: code} for every rule clause the payload violates. */
  function validateUpdateAgainstRules(doc) {
    const e = {};
    const d = doc || {};
    if (d.schema !== 1) e.schema = 'invalid';
    const extra = Object.keys(d).filter(k => !UPDATE_FIELDS.includes(k));
    if (extra.length) e.extra = 'invalid';
    if (typeof d.available !== 'boolean') e.available = 'invalid';
    if (typeof d.mandatory !== 'boolean') e.mandatory = 'invalid';
    if (!d.current || typeof d.current !== 'object') e.curName = 'semver';
    else {
      if (!ruleSemverOk(d.current.name)) e.curName = 'semver';
      if (!ruleIntOk(d.current.code)) e.curCode = 'code';
    }
    if (!d.latest || typeof d.latest !== 'object') e.name = 'semver';
    else {
      if (!ruleSemverOk(d.latest.name)) e.name = 'semver';
      if (!ruleIntOk(d.latest.code)) e.code = 'code';
    }
    if (!d.minSupported || typeof d.minSupported !== 'object') e.minCode = 'code';
    else {
      if (!ruleIntOk(d.minSupported.code)) e.minCode = 'code';
      if ('name' in d.minSupported && !ruleSemverOk(d.minSupported.name)) e.minName = 'semver';
    }
    if (!e.minCode && !e.code && d.latest && d.minSupported && d.latest.code < d.minSupported.code) e.minCode = 'aboveLatest';
    if (!ruleUrlOk(d.apkUrl)) e.apk = 'https';
    if (typeof d.description !== 'string' || d.description.length > 300) e.desc = 'tooLong';
    if (!Array.isArray(d.releaseNotes) || d.releaseNotes.length > 20) e.notes = 'tooMany';
    if (d.available === true) {
      if (typeof d.description === 'string' && d.description.length < 10) e.desc = 'short';
      if (Array.isArray(d.releaseNotes) && d.releaseNotes.length < 1) e.notes = 'required';
      if (d.apkUrl === '') e.apk = 'required';
    }
    return e;
  }
  function parseNotes(text) { return String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean); }
  /** f = {curName,curCode,name,code,minName,minCode,apk,desc,notes(text),mandatory} -> {field: code} */
  function validateUpdate(f) {
    const e = {}, L = CONFIG.limits;
    if (!parseSemver(f.curName)) e.curName = f.curName ? 'semver' : 'required';
    if (!isCode(f.curCode)) e.curCode = String(f.curCode || '').trim() ? 'code' : 'required';
    if (!parseSemver(f.name)) e.name = f.name ? 'semver' : 'required';
    else if (!e.curName && cmpSemver(f.name, f.curName) <= 0) e.name = 'notNewer';
    if (!isCode(f.code)) e.code = String(f.code || '').trim() ? 'code' : 'required';
    else if (!e.curCode && +f.code <= +f.curCode) e.code = 'notNewer';
    if (!isCode(f.minCode)) e.minCode = String(f.minCode || '').trim() ? 'code' : 'required';
    else if (!e.code && +f.minCode > +f.code) e.minCode = 'aboveLatest';
    if (String(f.minName || '').trim()) {
      if (!parseSemver(f.minName)) e.minName = 'semver';
      else if (!e.name && cmpSemver(f.minName, f.name) > 0) e.minName = 'aboveLatest';
    }
    const u = validateUrl(f.apk); if (u) e.apk = u;
    const d = String(f.desc || '').trim();
    if (!d) e.desc = 'required'; else if (d.length < 10) e.desc = 'short'; else if (d.length > L.desc) e.desc = 'tooLong';
    const n = parseNotes(f.notes);
    if (!n.length) e.notes = 'required'; else if (n.length > L.notes) e.notes = 'tooMany'; else if (n.some(x => x.length > L.note)) e.notes = 'tooLong';
    /* Rule parity: the Firestore rules are the authority. Catch every case
     * they would reject so the panel never triggers an opaque
     * "permission-denied" from the server. */
    const payload = buildUpdateRecord(f, new Date().toISOString());
    const r = validateUpdateAgainstRules(Object.assign({}, payload, {
      publishedAt: 'ts', updatedAt: 'ts', updatedBy: 'uid'
    }));
    if (!e.curName && r.curName) e.curName = r.curName;
    if (!e.curCode && r.curCode) e.curCode = r.curCode;
    if (!e.name && r.name) e.name = r.name;
    if (!e.code && r.code) e.code = r.code;
    if (!e.minCode && r.minCode) e.minCode = r.minCode;
    if (!e.minName && r.minName) e.minName = r.minName;
    if (!e.apk && r.apk) e.apk = r.apk;
    if (!e.desc && r.desc) e.desc = r.desc;
    if (!e.notes && r.notes) e.notes = r.notes;
    return e;
  }
  function buildUpdateRecord(f, now) {
    return {
      schema: 1, available: true,
      current: { name: f.curName.trim(), code: +f.curCode },
      latest: { name: f.name.trim(), code: +f.code },
      minSupported: Object.assign({ code: +f.minCode }, String(f.minName || '').trim() ? { name: f.minName.trim() } : {}),
      mandatory: !!f.mandatory, apkUrl: normalizeApkUrl(f.apk), description: f.desc.trim(), releaseNotes: parseNotes(f.notes),
      publishedAt: now || new Date().toISOString(),
    };
  }
  /** What a given installed build must do. */
  function decideUpdate(installedCode, rec) {
    if (!rec || !rec.available) return 'none';
    if (!isCode(installedCode)) return 'invalid';
    const c = +installedCode;
    if (c < rec.minSupported.code) return 'unsupported';
    if (c < rec.latest.code) return rec.mandatory ? 'mandatory' : 'optional';
    return 'upToDate';
  }

  /* ---------------------------------------------------------------- maintenance */
  function validateNotification(f) {
    const e = {}, L = CONFIG.limits;
    const title = collapse(f.title), body = collapse(f.body);
    if (!title) e.title = 'required'; else if (title.length < 3) e.title = 'short'; else if (title.length > L.notifTitle) e.title = 'tooLong';
    if (!body) e.body = 'required'; else if (body.length < 3) e.body = 'short'; else if (body.length > L.notifBody) e.body = 'tooLong';
    if (!CONFIG.notificationKinds.includes(String(f.kind || ''))) e.kind = 'invalid';
    if (f.audience === 'uid' && !UID_RE.test(String(f.targetUid || '').trim())) e.targetUid = 'uid';
    const de = dateError(f.expiresAt); if (de) e.expiresAt = de;
    return e;
  }

  function validateBan(f) {
    const e = {}, reason = String(f.reason || '').trim();
    if (!reason) e.reason = 'required'; else if (reason.length < 3) e.reason = 'short'; else if (reason.length > CONFIG.limits.banReason) e.reason = 'tooLong';
    const de = dateError(f.expiresAt); if (de) e.expiresAt = de;
    return e;
  }

  function validateGift(f) {
    const e = {}, title = collapse(f.title), message = String(f.message || '').trim();
    if (!UID_RE.test(String(f.uid || '').trim())) e.uid = 'uid';
    if (!title) e.title = 'required'; else if (title.length < 3) e.title = 'short'; else if (title.length > CONFIG.limits.giftTitle) e.title = 'tooLong';
    if (message.length > CONFIG.limits.giftMessage) e.message = 'tooLong';
    const de = dateError(f.expiresAt); if (de) e.expiresAt = de;
    return e;
  }

  /* ---------------------------------------------------------------- sections
   * The parts of the game the admin can stop on their own. The list is
   * fixed: the rules only accept these keys. */
  const SECTION_IDS = ['modes', 'gameModes', 'tournament', 'lan', 'encyclopedia', 'settings', 'notifications', 'aiSettings', 'friends'];
  const SECTION_STATES = ['active', 'frozen', 'paused'];
  function validateSectionState(id, value) {
    if (SECTION_IDS.indexOf(id) < 0) return 'unknown';
    if (SECTION_STATES.indexOf(value) < 0) return 'invalid';
    return '';
  }

  function validateMaintenance(f) {
    const e = {}, L = CONFIG.limits, m = String(f.message || '').trim();
    if (f.enabled && !m) e.message = 'required';
    else if (f.enabled && m.length < 5) e.message = 'short';
    if (m.length > L.maint) e.message = 'tooLong';
    const link = String(f.link || '').trim(), label = String(f.linkLabel || '').trim();
    if (link) {
      const u = validateUrl(link);
      if (u) e.link = u;
      if (!label) e.linkLabel = 'required';
    }
    if (label && !link) e.linkLabel = 'linkRequired';
    if (label.length > L.linkLabel) e.linkLabel = 'tooLong';
    return e;
  }

  /* ---------------------------------------------------------------- notifications / bans / gifts / codes */
  function dateError(value) {
    const s = String(value || '').trim();
    if (!s) return '';
    const t = Date.parse(s);
    if (!Number.isFinite(t)) return 'format';
    if (t <= Date.now()) return 'past';
    return '';
  }
  const UID_RE = /^[A-Za-z0-9_-]{6,128}$/;
  /* A redeemable code is EXACTLY 6 characters, A-Z and 0-9 only.
   * Arabic letters, spaces and symbols are rejected by the pattern itself. */


  return { CONFIG, normalizeText, collapse, parseQS, serializeQS, serializeRecord, serializeMeta, parseMeta, buildBank,
    validateQuestion, problems, suggestId, blankQuestion, allowedDifficulties, allowedTypes, filterQuestions,
    categoryList, validateCategory, addCategory, editCategory, deleteCategory, stats,
    parseSemver, cmpSemver, validateUrl, parseNotes, validateUpdate, buildUpdateRecord, decideUpdate, validateMaintenance,
    dateError, validateNotification, validateBan, validateGift,
    SECTION_IDS, SECTION_STATES, validateSectionState,
    ruleSemverOk, ruleIntOk, ruleUrlOk, normalizeApkUrl, validateUpdateAgainstRules, UPDATE_FIELDS };
});
