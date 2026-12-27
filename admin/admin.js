/* The Millionaire Legend — Admin Panel v2.
 * Real Firebase-backed admin UI. Authentication is enforced by admin-cloud.js
 * and by Firestore Security Rules; this file only renders and calls trusted
 * helpers. No password, token or service-account secret is written to storage.
 */
(() => {
'use strict';

const C = window.AdminCore;
const CFG = C.CONFIG;
const APP = window.ADMIN_CONFIG || {};
const T = window.ADMIN_T || { ar: {}, en: {} };
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/* ================================================================ language / helpers */
const t = (k, p) => {
  let s = (T[lang] && T[lang][k] != null) ? T[lang][k] : (T.ar[k] != null ? T.ar[k] : k);
  if (p) for (const x in p) s = String(s).replace('{' + x + '}', p[x]);
  return s;
};
const ic = (n, cls = '') => `<svg class="ic ${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ltr = s => `<span class="ltr">${esc(s)}</span>`;
const tr = (field, code) => t('err.' + code);
const num = n => Number(n || 0).toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB');
const pct = (a, b) => b ? Math.round((a / b) * 100) + '%' : '—';
const nowIso = () => new Date().toISOString();
const errorText = e => (window.AdminCloud && AdminCloud.friendlyError ? AdminCloud.friendlyError(e) : (e && e.message ? e.message : String(e)));

function asDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return isFinite(v.getTime()) ? v : null;
  if (v && typeof v.toDate === 'function') { try { return v.toDate(); } catch (_) { return null; } }
  const d = new Date(v);
  return isFinite(d.getTime()) ? d : null;
}
function fmtDate(v) {
  const d = asDate(v);
  if (!d) return t('none');
  try {
    return d.toLocaleString(lang === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  } catch (_) { return d.toISOString(); }
}
function fmtInput(v) {
  const d = asDate(v);
  if (!d) return '';
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
}
function plain(v, dropId) {
  if (v == null) return v;
  if (v && typeof v.toDate === 'function') return v.toDate().toISOString();
  if (Array.isArray(v)) return v.map(x => plain(x, false));
  if (typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v)) {
      if (dropId && k === 'id') continue;
      o[k] = plain(v[k], false);
    }
    return o;
  }
  return v;
}

const KEY = 'mla.admin.v2.';
function load(k, d) { try { const v = localStorage.getItem(KEY + k); return v ? JSON.parse(v) : d; } catch (_) { return d; } }
function persist(k, v) {
  try { localStorage.setItem(KEY + k, JSON.stringify(v)); return true; }
  catch (e) { toast(t('saveFail'), true); return false; }
}
function drop(k) { try { localStorage.removeItem(KEY + k); } catch (_) { /* ignore */ } }

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: type + ';charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function downloadJSON(name, obj, dropId) {
  download(name, JSON.stringify(plain(obj, dropId !== false), null, 2), 'application/json');
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); }
  catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (__) { /* ignore */ }
    ta.remove();
  }
  toast(t('copied'));
}

let toastTimer = 0;
function toast(msg, bad, info) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('bad', !!bad);
  el.classList.toggle('info', !!info);
  el.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), 4400);
}
function setBusy(btn, on) {
  if (!btn) return;
  btn.disabled = !!on;
  btn.classList.toggle('loading', !!on);
}
function badge(txt, cls = '') { return `<span class="badge ${cls}">${esc(txt)}</span>`; }
function statusPill(on, onTxt, offTxt) { return on ? badge(onTxt || t('active'), 'ok') : badge(offTxt || t('inactive')); }
function syncBadge(modifiedAt, exportedAt, hasData) {
  if (!hasData) return `<span class="badge">${t('d.notConnected')}</span>`;
  const m = asDate(modifiedAt), e = asDate(exportedAt);
  if (!e) return `<span class="badge warn">${t('sync.never')}</span>`;
  return (m && m.getTime() > e.getTime())
    ? `<span class="badge warn">${t('sync.dirty')}</span>`
    : `<span class="badge ok">${t('sync.clean')}</span>`;
}
function pageLoading(msg) {
  return `<div class="card empty">${ic('loader', 'spin')}<p>${esc(msg || t('loading'))}</p></div>`;
}
function notice(html, cls = '', icon = 'info') {
  return `<div class="notice ${cls}">${ic(icon)}<span>${html}</span></div>`;
}
function emptyState(icon, title, body) {
  return `<div class="card empty">${ic(icon)}<h3>${esc(title)}</h3>${body ? `<p>${esc(body)}</p>` : ''}</div>`;
}
function statCard(icon, label, value, sub, cls) {
  return `<div class="stat ${cls || ''}"><small>${ic(icon)}${esc(label)}</small><b>${value}</b>${sub ? `<span class="muted small">${sub}</span>` : ''}</div>`;
}
function barList(items, total, nameFn) {
  const max = Math.max(1, ...items.map(i => i.count));
  return `<div class="bars">${items.map(i => `<div class="brow"><span class="nm" title="${esc(nameFn(i))}">${esc(nameFn(i))}</span><span class="track"><i style="--w:${(i.count / max * 100).toFixed(1)}%"></i></span><span class="n">${num(i.count)}${total ? ` · ${pct(i.count, total)}` : ''}</span></div>`).join('')}</div>`;
}

/* ================================================================ modal / forms */
let askResolve = null;
let modalSeq = 0;
function modal(html, wide) {
  const m = $('#modal');
  if (!m) return;
  m.hidden = false;
  m.dataset.seq = String(++modalSeq);
  m.classList.toggle('wide', !!wide);
  $('#mBody').innerHTML = html;
  const f = $('#mBody input:not([type=hidden]),#mBody textarea,#mBody select');
  if (f) setTimeout(() => { try { f.focus({ preventScroll: true }); } catch (_) { /* ignore */ } }, 40);
}
function closeModal(token) {
  const m = $('#modal');
  if (token != null && (!m || m.hidden || m.dataset.seq !== String(token))) return false;
  if (m) { m.hidden = true; $('#mBody').innerHTML = ''; }
  if (askResolve) { const r = askResolve; askResolve = null; r(false); }
  return true;
}
function ask(title, body, okLabel, danger) {
  return new Promise(resolve => {
    if (askResolve) { const r = askResolve; askResolve = null; r(false); }
    askResolve = resolve;
    modal(`<h3>${title}</h3><div class="askbody">${body}</div><div class="acts"><button class="btn" data-act="askNo">${esc(t('cancel'))}</button><button class="btn danger ${danger === false ? '' : 'solid'}" data-act="askYes">${esc(okLabel || t('confirm'))}</button></div>`, true);
  });
}
function settleAsk(v) {
  const r = askResolve;
  askResolve = null;
  closeModal();
  if (r) r(!!v);
}
function field(id, label, html, hint) {
  return `<div class="f" id="w-${id}"><label for="${id}">${esc(label)}</label>${html}${hint ? `<div class="hint">${esc(hint)}</div>` : ''}<div class="err"></div></div>`;
}
function setErr(id, msg) {
  const w = $('#w-' + id);
  if (!w) return;
  w.classList.toggle('bad', !!msg);
  const e = w.querySelector('.err');
  if (e) e.textContent = msg || '';
}
function clearErrs() {
  $$('.f.bad').forEach(w => { w.classList.remove('bad'); const e = w.querySelector('.err'); if (e) e.textContent = ''; });
}
function showErrors(er, prefix, map) {
  clearErrs();
  let first = null;
  for (const k in er) {
    if (!er[k]) continue;
    const id = (map && map[k]) || (prefix + k.charAt(0).toUpperCase() + k.slice(1));
    setErr(id, tr(id, er[k]));
    if (!first) first = id;
  }
  if (first) {
    const el = $('#w-' + first + ' input,#w-' + first + ' textarea,#w-' + first + ' select');
    if (el) { try { el.focus(); } catch (_) { /* ignore */ } }
  }
  return !Object.keys(er).some(k => er[k]);
}

/* ================================================================ chrome */
function applyPrefs() {
  const h = document.documentElement;
  h.lang = lang;
  h.dir = lang === 'ar' ? 'rtl' : 'ltr';
  h.dataset.theme = prefs.theme;
  const meta = $('meta[name=theme-color]');
  if (meta) meta.content = prefs.theme === 'dark' ? '#0B0C10' : '#F4F2EC';
  document.body.classList.toggle('compact', !!prefs.compact);
  document.body.classList.toggle('calm', !!prefs.calm);
}
function renderChrome() {
  applyPrefs();
  const s = window.AdminCloud ? AdminCloud.state() : { user: null, admin: false, claims: null, providers: [] };
  const bn = $('#brandName'); if (bn) bn.textContent = t('brand');
  const vt = $('#verTag'); if (vt) vt.textContent = t('ver', { v: APP.adminVersion || '' });
  const lt = $('#langTxt'); if (lt) lt.textContent = t('langTxt');
  const pt = $('#pageTitle'); if (pt) pt.textContent = t('n.' + page);
  const ac = $('#access');
  if (ac) {
    ac.title = t('access.adminTip');
    const sp = ac.querySelector('span'); if (sp) sp.textContent = t('access.admin');
    ac.classList.toggle('bad', !s.admin);
  }
  const su = $('#sideUser');
  if (su) su.innerHTML = ic('shield-check') + '<span>' + esc(s.user ? s.user.email : '') + '</span>';
  const nav = $('#nav');
  if (nav) {
    nav.innerHTML = NAV.map(g => `<div class="navgroup">${esc(t(g.label))}</div>` + g.items.map(([p, icon, label]) =>
      `<button data-go="${p}" class="${p === page ? 'on' : ''}">${ic(icon)}<span>${esc(t(label))}</span></button>`).join('')).join('');
  }
  const tb = $('#themeBtn');
  if (tb) {
    tb.innerHTML = ic(prefs.theme === 'dark' ? 'sun' : 'moon');
    tb.title = t('s.theme');
    tb.setAttribute('aria-label', t('s.theme'));
  }
  const lb = $('#logoutBtn'); if (lb) lb.title = t('set.logout');
  const rf = $('#refreshBtn'); if (rf) rf.title = t('refresh');
  document.title = t('brand') + ' — ' + t('n.' + page);
}
function openNav() { document.body.classList.add('nav-open'); }
function closeNav() { document.body.classList.remove('nav-open'); }

const PAGE_ALIASES = {
  dashboard: 'manage', updates: 'manage', maintenance: 'manage',
  categories: 'questions',
  users: 'security', admins: 'security', bans: 'security', gifts: 'security',
  stats: 'security', audit: 'security', settings: 'security'
};
function go(p) {
  if (!p) return;
  captureDrafts();
  page = PAGE_ALIASES[p] || p;
  closeNav();
  renderChrome();
  const view = $('#view');
  if (view) view.innerHTML = pageLoading();
  render();
}

/* ================================================================ state */
const DEFAULT_PREFS = { lang: 'ar', theme: 'dark', compact: false, calm: false };
let prefs = Object.assign({}, DEFAULT_PREFS, load('prefs', {}));
if (prefs.lang !== 'en') prefs.lang = 'ar';
let lang = prefs.lang;
let bank = load('bank', null);
if (!bank || !Array.isArray(bank.questions)) bank = null;
let bankManifest = null;
let exportedU = load('exportedU', null);
let exportedM = load('exportedM', null);
let page = 'manage';
let draftU = null, draftM = null, pendingUpdate = null;
let initRun = 0, booted = false, wasAdmin = false, idleStarted = false, lastActivity = Date.now();

const NAV = [
  { label: 'g.sections', items: [
    ['questions', 'circle-question-mark', 'n.questions'],
    ['notifications', 'bell', 'n.notifications'],
    ['security', 'shield-check', 'n.security'],
    ['manage', 'wrench', 'n.manage']
  ] }
];

function blankData() {
  return {
    update: undefined, updateLoaded: false, updateError: null,
    maintenance: undefined, maintenanceLoaded: false, maintenanceError: null,
    notifications: null, notificationsError: null,
    sections: null, sectionsError: null,
    bankPublished: false, bankError: null, bankPublishedAt: 0,
    users: null, usersError: null,
    bans: null, bansError: null,
    gifts: null, giftsError: null,
    audit: null, auditError: null, auditPreview: null,
    dash: null, dashError: null,
    stats: null, statsError: null,
    adminDoc: undefined, adminDocError: null,
    bankUpdateAvailable: null, bankFetchError: null
  };
}
let store = blankData();
const ui = {
  f: { q: '', category: '', difficulty: '', type: '', status: '' },
  pg: 1, size: APP.pageSize || 25,
  userQ: '', banQ: '', banFilter: 'active',
  giftTab: 'gifts', giftQ: '', auditQ: ''
};

/* ================================================================ authentication gate */
function showGate() {
  const g = $('#authGate'), s = $('#shell');
  if (g) g.hidden = false;
  if (s) s.hidden = true;
}
function showShell() {
  const g = $('#authGate'), s = $('#shell');
  if (g) g.hidden = true;
  if (s) s.hidden = false;
}
function setAuthError(text) {
  const el = $('#authError');
  if (!el) return;
  el.hidden = !text;
  const sp = el.querySelector('span');
  if (sp) sp.textContent = text || '';
}
function setAuthStatus(text) {
  const el = $('#authStatus');
  if (!el) return;
  el.hidden = !text;
  const sp = el.querySelector('span');
  if (sp) sp.textContent = text || '';
  const svg = el.querySelector('svg');
  if (svg) svg.classList.toggle('spin', !!text);
}
function setAuthPending(on) {
  ['googleBtn', 'loginBtn', 'resetBtn'].forEach(id => {
    const b = $('#' + id);
    if (b) b.disabled = !!on;
  });
}
function onAuth(s) {
  if (!s) return;
  setAuthPending(!!s.pending);

  if (s.user && s.admin) {
    wasAdmin = true;
    showShell();
    setAuthError('');
    setAuthStatus('');
    if (!booted) { booted = true; initApp(); }
    return;
  }

  if (wasAdmin) {
    wasAdmin = false;
    booted = false;
    initRun++;
    store = blankData();
    draftU = null; draftM = null; pendingUpdate = null;
    closeModal();
    const p = $('#loginPass');
    if (p) p.value = '';
  }

  showGate();

  if (s.error) {
    setAuthStatus('');
    setAuthError(s.lastError || errorText({ code: s.error }));
  } else if (s.pending) {
    setAuthError('');
    setAuthStatus(t('auth.verifying'));
  } else if (!s.ready) {
    setAuthStatus(t('auth.verifying'));
  } else {
    setAuthStatus('');
    setAuthError('');
  }
}

function initApp() {
  const run = ++initRun;
  renderChrome();
  const view = $('#view');
  if (view) view.innerHTML = pageLoading(t('auth.loading'));
  startIdle();

  (async () => {
    await loadBank();
    if (run !== initRun || !AdminCloud.state().admin) return;
    await Promise.allSettled([loadUpdate(true), loadMaintenance(true)]);
    if (run !== initRun || !AdminCloud.state().admin) return;
    await render();
  })().catch(e => {
    if (run === initRun) {
      const v = $('#view');
      if (v) v.innerHTML = notice(esc(errorText(e)), 'bad', 'triangle-alert');
    }
  });
}

function startIdle() {
  /* The panel session lasts up to 24 hours and survives page refreshes.
   * There is NO short inactivity timeout: an admin signs in once a day and
   * is not logged out while working. The 24-hour hard limit lives in
   * AdminCloud (sessionInfo/sessionExpired). */
  if (idleStarted) return;
  idleStarted = true;
}

async function doLogin(e) {
  if (e && e.preventDefault) e.preventDefault();
  if (!window.AdminCloud) { setAuthError(t('auth.configError')); return; }
  const email = (($('#loginEmail') && $('#loginEmail').value) || APP.allowedEmail || '').trim();
  const passEl = $('#loginPass');
  const pass = passEl ? passEl.value : '';
  if (!email || !pass) { setAuthError(t('err.required')); if (!pass && passEl) passEl.focus(); return; }
  setAuthError('');
  setAuthStatus(t('auth.verifying'));
  try { await AdminCloud.signInEmail(email, pass); }
  catch (e2) { setAuthStatus(''); setAuthError(errorText(e2)); }
}
async function doGoogle() {
  if (!window.AdminCloud) { setAuthError(t('auth.configError')); return; }
  setAuthError('');
  setAuthStatus(t('auth.verifying'));
  try { await AdminCloud.signInGoogle(); }
  catch (e) { setAuthStatus(''); setAuthError(errorText(e)); }
}
async function doReset() {
  if (!window.AdminCloud) { setAuthError(t('auth.configError')); return; }
  const email = (($('#loginEmail') && $('#loginEmail').value) || APP.allowedEmail || '').trim();
  if (!email) { setAuthError(t('err.required')); return; }
  setAuthError('');
  try {
    await AdminCloud.resetPassword(email);
    toast(t('auth.resetSent'));
  } catch (e) { setAuthError(errorText(e)); }
}
async function doLogout() {
  const ok = await ask(esc(t('auth.logoutT')), `<p>${esc(t('auth.logoutP'))}</p>`, t('auth.logoutBtn'), true);
  if (!ok) return;
  try { await AdminCloud.signOut(); }
  catch (e) { toast(errorText(e), true); }
}
function bootAuth() {
  if (!window.AdminCloud) { setAuthError(t('auth.configError')); return; }
  AdminCloud.onChange(onAuth);
  setAuthStatus(t('auth.verifying'));
  AdminCloud.init();
}

/* ================================================================ question bank */
async function sha256Buffers(buffers) {
  if (!buffers.length || buffers.some(b => !b)) return '';
  if (!(window.crypto && window.crypto.subtle && window.crypto.subtle.digest)) return '';
  const total = buffers.reduce((n, b) => n + b.byteLength, 0);
  const merged = new Uint8Array(total);
  let offset = 0;
  buffers.forEach(b => { merged.set(b, offset); offset += b.byteLength; });
  const digest = await window.crypto.subtle.digest('SHA-256', merged);
  return Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, '0')).join('');
}

async function fetchBundledBank() {
  const mres = await fetch(APP.bankManifest || 'data/bank-manifest.json', { cache: 'no-store' });
  if (!mres.ok) throw new Error('Manifest HTTP ' + mres.status);
  const manifest = await mres.json();
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  if (!files.length) throw new Error('The manifest contains no files');
  const reads = await Promise.all(files.map(async f => {
    const res = await fetch((APP.bankDir || 'data/questions/') + f.file, { cache: 'no-store' });
    if (!res.ok) throw new Error(f.file + ' HTTP ' + res.status);
    if (typeof res.arrayBuffer === 'function') {
      const buf = new Uint8Array(await res.arrayBuffer());
      const decoder = window.TextDecoder ? new window.TextDecoder('utf-8') : new TextDecoder('utf-8');
      return { text: decoder.decode(buf), buffer: buf };
    }
    return { text: await res.text(), buffer: null };
  }));
  const digest = await sha256Buffers(reads.map(r => r.buffer));
  if (digest && manifest.sha256 && digest !== manifest.sha256) {
    throw new Error('Bank checksum mismatch: the bundled files do not match the signed manifest.');
  }
  const all = { preamble: [], records: [], epilogue: [], skipped: [] };
  reads.forEach(({ text: txt }) => {
    const p = C.parseQS(txt);
    all.preamble.push(...(p.preamble || []));
    all.records.push(...(p.records || []));
    all.epilogue.push(...(p.epilogue || []));
    all.skipped.push(...(p.skipped || []));
  });
  const b = C.buildBank(all, null, 'bundled · ' + files.length + ' files');
  b.source = b.source || {};
  b.source.manifestSha = manifest.sha256 || '';
  b.source.checksumVerified = !!digest;
  b.source.bankVersion = manifest.bankVersion || APP.bankVersion || '';
  b.source.bundled = true;
  b.source.files = files.length;
  return { bank: b, manifest };
}

/* Rebuilds the panel's bank object from the published Firestore bank. */
function bankFromPublished(published) {
  const questions = (published.questions || []).map((q, i) => ({
    id: String(q.id || ''),
    uid: i + 1,
    type: String(q.type || 'mcq'),
    category: String(q.category || ''),
    difficulty: String(q.difficulty || ''),
    text: String(q.text || ''),
    options: (q.options || []).map((o) => ({ id: String(o.id || ''), text: String(o.text || '') })),
    answer: String(q.answer || ''),
    explanation: String(q.explanation || ''),
    hadExpl: !!q.explanation,
    extra: [],
    lead: [],
    enabled: q.enabled !== false
  }));
  const cats = ((published.meta && published.meta.categories) || []).map((c) => ({ name: c.name, key: c.key || '' }));
  return {
    questions,
    nextUid: questions.length + 1,
    categories: cats,
    preamble: [],
    epilogue: [],
    skipped: [],
    source: { name: 'Firestore', loadedAt: new Date().toISOString(), bankVersion: (published.meta && published.meta.bankVersion) || '' },
    modifiedAt: null,
    exportedAt: null,
    unmatchedDisabled: 0
  };
}
async function loadBank() {
  store.bankFetchError = null;
  try {
    const { bank: fresh, manifest } = await fetchBundledBank();
    bankManifest = manifest;
    if (!bank) {
      bank = fresh;
      persist('bank', bank);
    } else if (bank.source && bank.source.manifestSha && manifest.sha256 && bank.source.manifestSha !== manifest.sha256) {
      store.bankUpdateAvailable = { manifest };
    }
  } catch (e) {
    store.bankFetchError = errorText(e);
  }
  /* The published bank carries the admin's edits, so it wins over the files
   * that ship with the panel. */
  try {
    const published = await AdminCloud.loadPublishedBank();
    if (published && published.questions && published.questions.length) {
      bank = bankFromPublished(published);
      persist('bank', bank);
      store.bankPublished = true;
      store.bankPublishedAt = Date.now();
    }
  } catch (e) {
    /* Offline: the local copy stays in use. */
    store.bankPublished = false;
  }
}

async function syncBankFromFiles() {
  const ok = await ask(esc(t('d.bankSync')), `<p>${esc(t('d.bankSyncP'))}</p>`, t('d.bankSync'), true);
  if (!ok) return;
  try {
    const { bank: fresh, manifest } = await fetchBundledBank();
    bank = fresh;
    bankManifest = manifest;
    store.bankUpdateAvailable = null;
    store.bankFetchError = null;
    persist('bank', bank);
    closeModal();
    toast(t('d.bankSynced'));
    renderChrome();
    await render();
  } catch (e) {
    toast(errorText(e), true);
  }
}

function manifestFromBank() {
  const S = bank ? C.stats(bank) : null;
  const dirty = !!(bank && bank.modifiedAt && (!bank.exportedAt
    || new Date(bank.modifiedAt).getTime() > new Date(bank.exportedAt).getTime()));
  return {
    bankVersion: (bankManifest && bankManifest.bankVersion) || (bank && bank.source && bank.source.bankVersion) || APP.bankVersion || '',
    total: bank ? bank.questions.length : 0,
    /* An edited local bank no longer matches the bundled files. Never publish
       a checksum that belongs to a different payload. */
    sha256: dirty ? '' : ((bankManifest && bankManifest.sha256) || (bank && bank.source && bank.source.manifestSha) || ''),
    categories: S ? S.byCategory.map(c => ({ name: c.name, count: c.count })) : [],
    difficulties: S ? S.byDifficulty.map(d => ({ name: d.value, count: d.count, known: !!d.known })) : [],
    files: dirty ? [] : ((bankManifest && Array.isArray(bankManifest.files)) ? bankManifest.files : []),
    generatedAt: nowIso()
  };
}

async function publishBankMeta() {
  if (!bank) { toast(t('err.noBank') || t('noBank'), true); return; }
  const ok = await ask(esc(t('d.publishMeta')), `<p>${esc(t('d.metaPublishP') || t('d.publishMeta'))}</p>`, t('publish'), false);
  if (!ok) return;
  try {
    await AdminCloud.saveBankMeta(manifestFromBank());
    toast(t('d.metaPublished'));
    store.dash = null;
  } catch (e) { toast(errorText(e), true); }
}

/* ================================================================ dashboard */
function auditLabel(action) {
  const k = 'au.' + action;
  return (T[lang] && T[lang][k]) || (T.ar && T.ar[k]) || action;
}
function noBankState() {
  return `<div class="card empty">${ic('circle-question-mark')}<h3>${esc(t('d.noBankT'))}</h3><p>${esc(store.bankFetchError || t('d.noBankP'))}</p><div class="acts"><button class="btn primary" data-act="syncBank">${esc(t('d.bankSync'))}</button><button class="btn" data-act="import">${esc(t('q.import'))}</button></div></div>`;
}
function dashItem(k) {
  const it = store.dash && store.dash[k];
  return it && it.ok ? it.value : null;
}
function dashVal(k) {
  const it = store.dash && store.dash[k];
  return it && it.ok ? num(it.value) : '—';
}
function dashTitle(k) {
  const it = store.dash && store.dash[k];
  return it && !it.ok && it.error ? it.error : '';
}

async function rDash() {
  const v = $('#view');
  if (!v) return;
  if (store.dash === null) v.innerHTML = pageLoading();
  if (store.dash === null) {
    try { store.dash = await AdminCloud.dashboardSummary(); store.dashError = null; }
    catch (e) { store.dash = {}; store.dashError = errorText(e); }
  }
  if (page !== 'dashboard' || !AdminCloud.state().admin) return;
  if (!store.auditPreview) {
    try { store.auditPreview = await AdminCloud.listAudit(8); }
    catch (_) { store.auditPreview = []; }
  }
  if (page !== 'dashboard' || !AdminCloud.state().admin) return;
  const s = AdminCloud.state();
  const S = bank ? C.stats(bank) : null;
  const P = bank ? C.problems(bank) : null;
  const rec = store.update;
  const m = store.maintenance;
  const name = (s.user && (s.user.displayName || String(s.user.email || '').split('@')[0])) || '';
  let h = `<div class="pagehead"><div><h2>${esc(t('d.welcome', { name }))}</h2></div><div class="acts"><button class="btn sm" data-go="stats">${ic('bar-chart')}<span>${esc(t('d.viewStats'))}</span></button></div></div>`;

  if (store.dashError) h += notice(esc(store.dashError), 'bad', 'triangle-alert');
  if (store.bankFetchError) {
    h += `<div class="notice bad">${ic('triangle-alert')}<span><b>${esc(t('err.bankChecksum'))}</b> ${esc(store.bankFetchError)}</span><button class="btn sm" data-act="syncBank">${esc(t('d.bankUpdateBtn'))}</button></div>`;
  }
  if (store.bankUpdateAvailable) {
    h += `<div class="notice warn">${ic('circle-arrow-up')}<span><b>${esc(t('d.bankUpdateTitle'))}</b> ${esc(t('d.bankUpdateP'))}</span><button class="btn sm primary" data-act="syncBank">${esc(t('d.bankUpdateBtn'))}</button></div>`;
  }

  h += `<div class="stats">`;
  h += statCard('users', t('d.users'), dashVal('users'), `${esc(t('d.newUsers'))}: ${dashVal('newUsers7')}`);
  h += statCard('circle-question-mark', t('d.questions'), S ? num(S.total) : '—', S ? `${esc(t('d.active'))}: ${num(S.active)}` : esc(t('d.noBankT')));
  h += statCard('bar-chart', t('d.results'), dashVal('results'), `${esc(t('d.todayResults'))}: ${dashVal('resultsToday')}`);
  h += statCard('ban', t('d.activeBans'), dashVal('bans'), '');
  h += statCard('bell', t('d.activeNotifs'), dashVal('notifications'), '');
  h += `</div>`;

  h += `<div class="grid2">`;
  h += `<div class="card"><div class="cardhead"><h3>${esc(t('d.appStatus'))}</h3>${rec ? badge(rec.available ? t('d.updateAvailable') : t('d.updateWithdrawn'), rec.available ? 'ok' : 'bad') : badge(t('d.notSet'))}</div>`;
  h += `<div class="kv"><span>${esc(t('d.latest'))}</span><b>${rec && rec.latest ? esc(rec.latest.name) + ' (' + esc(rec.latest.code) + ')' : t('none')}</b></div>`;
  h += `<div class="kv"><span>${esc(t('d.minSupported'))}</span><b>${rec && rec.minSupported ? esc(rec.minSupported.name || '') + ' (' + esc(rec.minSupported.code) + ')' : t('none')}</b></div>`;
  h += `<div class="kv"><span>${esc(t('d.maintStatus'))}</span><b>${m ? (m.enabled ? badge(t('d.maintOn') || t('enabled'), 'warn') : badge(t('d.maintOff') || t('disabled'), 'ok')) : badge(t('d.notConfigured'))}</b></div>`;
  if (store.updateError) h += `<div class="muted small">${esc(store.updateError)}</div>`;
  if (store.maintenanceError) h += `<div class="muted small">${esc(store.maintenanceError)}</div>`;
  h += `<div class="acts"><button class="btn sm" data-go="updates">${ic('circle-arrow-up')}<span>${esc(t('d.manageUpdate'))}</span></button><button class="btn sm" data-go="maintenance">${ic('wrench')}<span>${esc(t('d.manageMaint'))}</span></button></div></div>`;

  h += `</div>`;

  h += `<div class="grid2">`;
  h += `<div class="card"><div class="cardhead"><h3>${esc(t('d.bankDist'))}</h3>${S ? badge(t('d.bankSource') + ': ' + (bank.source && bank.source.name ? bank.source.name : '—')) : ''}</div>`;
  if (S) {
    h += barList(S.byCategory.map(c => ({ name: c.name, count: c.count })), S.total, i => i.name);
    h += `<div class="muted small">${esc(t('d.total')) || ''} ${num(S.total)} · ${esc(t('d.disabled'))}: ${num(S.disabled)} · ${esc(t('d.invalid'))}: ${num(P ? P.size : 0)}</div>`;
    h += `<div class="acts"><button class="btn sm" data-go="questions">${ic('circle-question-mark')}<span>${esc(t('d.goQuestions'))}</span></button><button class="btn sm ghost" data-act="publishMeta">${ic('database')}<span>${esc(t('d.publishMeta'))}</span></button></div>`;
  } else {
    h += `<p class="muted small">${esc(t('d.noBankP'))}</p><div class="acts"><button class="btn primary sm" data-act="syncBank">${esc(t('d.bankSync'))}</button></div>`;
  }
  h += `</div>`;

  h += `<div class="card"><div class="cardhead"><h3>${esc(t('d.quick'))}</h3></div><div class="quick">`;
  h += `<button class="btn" data-act="newNotif">${ic('bell')}<span>${esc(t('d.newNotif'))}</span></button>`;
  h += `<button class="btn" data-go="updates">${ic('circle-arrow-up')}<span>${esc(t('d.manageUpdate'))}</span></button>`;
  h += `<button class="btn" data-go="maintenance">${ic('wrench')}<span>${esc(t('d.manageMaint'))}</span></button>`;
  h += `<button class="btn" data-go="users">${ic('users')}<span>${esc(t('n.users'))}</span></button>`;
  h += `<button class="btn" data-go="gifts">${ic('gift')}<span>${esc(t('gc.direct'))}</span></button>`;
  h += `<button class="btn" data-go="audit">${ic('history')}<span>${esc(t('au.title'))}</span></button>`;
  h += `</div></div>`;
  h += `</div>`;

  h += `<div class="card"><div class="cardhead"><h3>${esc(t('d.recentAudit'))}</h3><button class="btn sm ghost" data-go="audit">${esc(t('view'))}</button></div>`;
  if (store.auditPreview && store.auditPreview.length) {
    h += store.auditPreview.map(a => `<div class="lrow"><span>${esc(auditLabel(a.action))}</span><small class="muted">${esc(fmtDate(a.ts))}</small></div>`).join('');
  } else {
    h += `<p class="muted small">${esc(t('au.empty') || t('noData'))}</p>`;
  }
  h += `</div>`;

  v.innerHTML = h;
}

/* ================================================================ questions */
let log = load('log', []);
const diffL = d => lang === 'en' && CFG.difficultyEn[d] ? CFG.difficultyEn[d] : d;
const typeL = ty => ty === 'mcq' ? (lang === 'ar' ? 'اختيار من متعدد' : 'Multiple choice') : ty;
function addLog(kind, detail) {
  log.unshift({ ts: nowIso(), k: kind, d: detail || '' });
  log = log.slice(0, 200);
  persist('log', log);
}
/* Every change to the question bank is written to Firestore. The browser copy
 * is only a cache: the game reads the published bank, so a change that is not
 * published has not really been saved. */
async function publishBankToCloud() {
  const questions = (bank.questions || []).map((q) => ({
    id: String(q.id || ''),
    type: String(q.type || 'mcq'),
    category: String(q.category || ''),
    difficulty: String(q.difficulty || ''),
    text: String(q.text || ''),
    options: (q.options || []).map((o) => ({ id: String(o.id || ''), text: String(o.text || '') })),
    answer: String(q.answer || ''),
    explanation: String(q.explanation || ''),
    enabled: q.enabled !== false
  }));
  const stats = C.stats(bank);
  const meta = {
    bankVersion: (bankManifest && bankManifest.bankVersion) || APP.bankVersion || '',
    categories: C.categoryList(bank).map((c) => ({ name: c.name, key: c.key || '', count: c.count })),
    difficulties: stats.byDifficulty.map((d) => ({ name: d.value, count: d.count })),
    generatedAt: nowIso()
  };
  try {
    await AdminCloud.publishBank(questions, meta);
    store.bankPublished = true;
    store.bankError = null;
    store.bankPublishedAt = Date.now();
    return true;
  } catch (error) {
    store.bankPublished = false;
    store.bankError = errorText(error);
    toast(t('bank.publishFail') + ': ' + errorText(error), true);
    return false;
  }
}
async function commitBank(mutate, kind, detail) {
  const snap = JSON.stringify(bank);
  let ok = false;
  try { mutate(); bank.modifiedAt = nowIso(); ok = persist('bank', bank); }
  catch (_) { ok = false; }
  if (!ok) { bank = JSON.parse(snap); toast(t('saveFail'), true); return false; }
  addLog(kind, detail);
  /* The success message is only shown after Firestore confirmed the write. */
  const published = await publishBankToCloud();
  if (!published) { bank = JSON.parse(snap); persist('bank', bank); return false; }
  return true;
}
function filterRow() {
  const f = ui.f, cats = C.categoryList(bank), diffs = C.allowedDifficulties(bank), types = C.allowedTypes(bank).filter(ty => bank.questions.some(q => q.type === ty));
  const o = (v, l, sel) => `<option value="${esc(v)}" ${sel === v ? 'selected' : ''}>${esc(l)}</option>`;
  return `<div class="toolbar"><div class="srch">${ic('search')}<input id="qSearch" type="search" value="${esc(f.q)}" placeholder="${esc(t('q.search'))}" aria-label="${esc(t('q.search'))}"></div>
   <select id="qCat" aria-label="${esc(t('q.cat'))}">${o('', t('q.allCat'), f.category)}${cats.filter(c => c.count).map(c => o(c.name, c.name, f.category)).join('')}</select>
   <select id="qDiff" aria-label="${esc(t('q.diff'))}">${o('', t('q.allDiff'), f.difficulty)}${diffs.map(d => o(d, diffL(d), f.difficulty)).join('')}</select>
   <select id="qStatus" aria-label="${esc(t('q.status'))}">${o('', t('q.allStatus'), f.status)}${o('active', t('q.active'), f.status)}${o('disabled', t('q.disabled'), f.status)}${o('invalid', t('q.invalid'), f.status)}</select>
   ${types.length > 1 ? `<select id="qType" aria-label="${esc(t('q.type'))}">${o('', t('q.allType'), f.type)}${types.map(ty => o(ty, typeL(ty), f.type)).join('')}</select>` : ''}</div>`;
}
function rQuestions() {
  const v = $('#view');
  if (!bank) { v.innerHTML = `<div class="pagebar"></div>` + noBankState(); return; }
  v.innerHTML = `<div class="pagehead"><div><h2>${esc(t('n.questions'))}</h2><p class="muted small" style="margin:2px 0 0">${esc(t('d.version') || '')}</p></div><div class="acts"><button class="btn sm" data-act="refresh">${ic('refresh')}<span>${esc(t('refresh'))}</span></button></div></div>
    <div class="pagebar"><span class="muted small" id="qCount"></span><span class="badge ${store.bankPublished ? 'ok' : 'warn'}" id="qPublished">${esc(store.bankPublished ? t('bank.published') : t('bank.notPublished'))}</span><div class="acts"><button class="btn sm" data-act="import">${ic('upload')}<span>${esc(t('q.import'))}</span></button><button class="btn sm" data-act="exportBank">${ic('download')}<span>${esc(t('q.export'))}</span></button><button class="btn sm primary" data-act="addQ">${ic('plus')}<span>${esc(t('q.add'))}</span></button></div></div>
    <div id="qFilters">${filterRow()}</div><div class="card tw" id="qTable"></div>`;
  renderQTable();
}
function renderQTable() {
  const P = C.problems(bank), L = C.filterQuestions(bank, ui.f, P), n = L.length, m = Math.max(1, Math.ceil(n / ui.size));
  ui.pg = Math.min(Math.max(1, ui.pg), m);
  const a = (ui.pg - 1) * ui.size, rows = L.slice(a, a + ui.size);
  const hasType = new Set(bank.questions.map(q => q.type)).size > 1;
  const cnt = $('#qCount');
  if (cnt) cnt.textContent = n ? t('q.showing', { a: a + 1, b: a + rows.length, n }) : '';
  const btn = (act, uid, icon, label, cls = '') => `<button class="icon-btn ${cls}" data-act="${act}" data-uid="${uid}" title="${esc(label)}" aria-label="${esc(label)}">${ic(icon)}</button>`;
  const body = rows.map(q => `<tr class="${q.enabled ? '' : 'off'}"><td><code>${esc(q.id)}</code></td><td class="qt" dir="auto">${esc(q.text)}</td><td>${esc(q.category)}</td>
    <td><span class="badge ${C.CONFIG.difficulties.includes(q.difficulty) ? 'info' : 'warn'}">${esc(diffL(q.difficulty))}</span></td><td class="c-type">${esc(typeL(q.type))}</td>
    <td>${P.has(q.uid) ? `<span class="badge bad" title="${esc(Object.entries(P.get(q.uid)).map(([f, c]) => f + ': ' + tr(f, c)).join(' | '))}">${esc(t('q.invalid'))}</span> ` : ''}<span class="badge ${q.enabled ? 'ok' : ''}">${esc(t(q.enabled ? 'q.active' : 'q.disabled'))}</span></td>
    <td class="c-act"><div class="rowact">${btn('viewQ', q.uid, 'eye', t('q.view'))}${btn('editQ', q.uid, 'pencil', t('q.edit'))}${btn('togQ', q.uid, q.enabled ? 'ban' : 'circle-check', t(q.enabled ? 'q.disable' : 'q.enable'))}${btn('delQ', q.uid, 'trash-2', t('q.del'), 'dng')}</div></td></tr>`).join('');
  const table = $('#qTable');
  if (!table) return;
  table.innerHTML = n ? `<div class="tscroll"><table class="tbl"><thead><tr><th>${esc(t('q.id'))}</th><th>${esc(t('q.text'))}</th><th>${esc(t('q.cat'))}</th><th>${esc(t('q.diff'))}</th><th class="c-type">${esc(t('q.type'))}</th><th>${esc(t('q.status'))}</th><th>${esc(t('q.actions'))}</th></tr></thead><tbody>${body}</tbody></table></div>
    <div class="pager"><span>${esc(t('q.of', { p: ui.pg, m }))}</span><div class="acts"><button class="icon-btn" data-act="pg" data-d="-1" ${ui.pg <= 1 ? 'disabled' : ''} aria-label="‹">${ic('chevron-left', 'flip')}</button><button class="icon-btn" data-act="pg" data-d="1" ${ui.pg >= m ? 'disabled' : ''} aria-label="›">${ic('chevron-right', 'flip')}</button></div></div>`
    : `<div class="empty">${ic('search')}<h3>${esc(t(bank.questions.length ? 'q.noMatch' : 'q.empty'))}</h3></div>`;
  if (!hasType) $$('.c-type', table).forEach(e => e.remove());
}

function qForm(q, ro) {
  const isNew = !q;
  q = q || C.blankQuestion(bank, ui.f.category || '');
  const cats = C.categoryList(bank).map(c => c.name), dis = ro ? 'disabled' : '';
  if (!cats.length && !ro) {
    modal(`<h3>${esc(t('q.newT'))}</h3><div class="notice warn">${ic('triangle-alert')}<span>${esc(t('q.needCat'))}</span></div><div class="acts"><button class="btn" data-act="closeModal">${esc(t('cancel'))}</button><button class="btn primary" data-go="categories">${esc(t('n.categories'))}</button></div>`, true);
    return;
  }
  const sel = (id, vals, cur, lab) => `<select id="${id}" ${dis}>${vals.map(x => `<option value="${esc(x)}" ${x === cur ? 'selected' : ''}>${esc(lab ? lab(x) : x)}</option>`).join('')}</select>`;
  const diffs = C.allowedDifficulties(bank), types = C.allowedTypes(bank);
  const catVals = cats.includes(q.category) || !q.category ? cats : cats.concat(q.category);
  const opts = (q.options || []).map((o, i) => `<div class="optrow"><input type="radio" name="fAns" value="${esc(o.id)}" ${o.id === q.answer ? 'checked' : ''} ${dis} aria-label="${esc(t('q.correct'))} ${i + 1}"><code>${esc(o.id)}</code><input class="fOpt" data-oid="${esc(o.id)}" dir="auto" value="${esc(o.text)}" ${dis}></div>`).join('');
  modal(`<h3>${esc(t(ro ? 'q.viewT' : isNew ? 'q.newT' : 'q.editT'))}</h3><form id="qForm" data-uid="${q.uid}" novalidate>
   ${field('fId', t('q.id'), `<input id="fId" dir="ltr" value="${esc(q.id)}" ${dis} autocomplete="off">`)}
   ${field('fText', t('q.text'), `<textarea id="fText" rows="3" dir="auto" ${dis}>${esc(q.text)}</textarea>`)}
   <div class="grid2">${field('fCat', t('q.cat'), sel('fCat', catVals, q.category || catVals[0]))}${field('fDiff', t('q.diff'), sel('fDiff', diffs.includes(q.difficulty) ? diffs : diffs.concat(q.difficulty), q.difficulty, d => diffL(d) + (lang === 'en' && diffL(d) !== d ? ' · ' + d : '')))}</div>
   ${types.length > 1 || !isNew ? field('fType', t('q.typeOnly'), sel('fType', types.includes(q.type) ? types : types.concat(q.type), q.type, typeL)) : `<input type="hidden" id="fType" value="${esc(q.type)}">`}
   <div class="f" id="w-fOpts"><label>${esc(t('q.opts'))} · ${esc(t('q.correct'))}</label>${opts}<div class="err"></div></div>
   <div class="f" id="w-fAns" style="margin-top:-8px"><div class="err"></div></div>
   ${field('fExp', t('q.exp'), `<textarea id="fExp" rows="2" dir="auto" ${dis}>${esc(q.explanation)}</textarea>`)}
   <div class="acts"><button type="button" class="btn" data-act="closeModal">${esc(t(ro ? 'close' : 'cancel'))}</button>${ro ? `<button type="button" class="btn primary" data-act="editQ" data-uid="${q.uid}">${ic('pencil')}<span>${esc(t('q.edit'))}</span></button>` : `<button type="submit" class="btn primary">${ic('save')}<span>${esc(t('save'))}</span></button>`}</div></form>`, true);
}
function readQForm() {
  const f = $('#qForm');
  if (!f) return null;
  const uid = +f.dataset.uid, old = uid ? bank.questions.find(x => x.uid === uid) : null;
  const ans = $('input[name=fAns]:checked', f);
  return Object.assign({}, old || C.blankQuestion(bank), {
    uid,
    id: $('#fId').value.trim(), type: $('#fType').value, category: $('#fCat').value, difficulty: $('#fDiff').value,
    text: $('#fText').value.trim(),
    options: $$('.fOpt', f).map(i => ({ id: i.dataset.oid, text: i.value.trim() })),
    answer: ans ? ans.value : '',
    explanation: $('#fExp').value.trim()
  });
}
async function saveQ(e) {
  if (e && e.preventDefault) e.preventDefault();
  const q = readQForm();
  if (!q) return;
  const er = C.validateQuestion(q, bank);
  if (!showErrors(er, 'f', { id: 'fId', text: 'fText', category: 'fCat', difficulty: 'fDiff', type: 'fType', options: 'fOpts', answer: 'fAns', explanation: 'fExp' })) return;
  const isNew = !q.uid;
  const ok = await commitBank(() => {
    if (isNew) { q.uid = bank.nextUid++; q.enabled = true; q.hadExpl = !!q.explanation; bank.questions.push(q); }
    else {
      const o = bank.questions.find(x => x.uid === q.uid);
      q.hadExpl = o.hadExpl || !!q.explanation;
      Object.assign(o, q);
    }
  }, isNew ? 'qAdd' : 'qEdit', q.id);
  if (ok) { closeModal(); toast(t(isNew ? 'q.added' : 'q.updated')); ui.pg = 1; renderChrome(); render(); }
}
const findQ = uid => bank.questions.find(q => q.uid === +uid);

async function doImport(files) {
  let qsText = null, qsName = '', meta = null, failed = false;
  for (const f of files) {
    let txt;
    try { txt = await f.text(); } catch (_) { failed = true; continue; }
    const m = /\.json$/i.test(f.name) ? C.parseMeta(txt) : null;
    if (m) meta = m;
    else if (/@Q\b/.test(txt)) { qsText = txt; qsName = f.name; }
  }
  if (failed && qsText === null && !meta) return toast(t('i.readFail'), true);
  if (qsText === null) {
    if (meta && bank) {
      if (await commitBank(() => {
        const d = new Set(meta.disabled);
        bank.questions.forEach(q => { q.enabled = !d.has(q.id); });
        bank.categories = meta.categories;
      }, 'import', 'meta')) { toast(t('i.metaOnly')); renderChrome(); render(); }
      return;
    }
    return toast(t(meta ? 'i.metaNeedsBank' : 'i.noQs'), true);
  }
  const parsed = C.parseQS(qsText);
  if (!parsed.records.length) return toast(t('i.noRecords'), true);
  const next = C.buildBank(parsed, meta, qsName);
  const apply = () => {
    next.modifiedAt = null;
    const prev = bank;
    bank = next;
    if (!persist('bank', bank)) { bank = prev; toast(t('saveFail'), true); return; }
    addLog('import', qsName);
    ui.pg = 1;
    ui.f = { q: '', category: '', difficulty: '', status: '', type: '' };
    const ids = new Map(); let dup = 0;
    bank.questions.forEach(q => { if (ids.has(q.id)) dup++; ids.set(q.id, 1); });
    const bad = C.problems(bank).size, li = [t('i.imported', { n: bank.questions.length })];
    if (next.skipped.length) li.push(t('i.skipped', { n: next.skipped.length }));
    if (dup) li.push(t('i.dupIds', { n: dup }));
    if (bad) li.push(t('i.bad', { n: bad }));
    if (next.unmatchedDisabled) li.push(t('i.unmatched', { n: next.unmatchedDisabled }));
    modal(`<h3>${esc(t('i.reportT'))}</h3><ul class="list">${li.map(x => `<li>${esc(x)}</li>`).join('')}</ul><div class="acts"><button class="btn primary" data-act="closeModal">${esc(t('close'))}</button></div>`, true);
    renderChrome();
    render();
  };
  if (bank && bank.questions.length) {
    const ok = await ask(esc(t('i.replaceT')), `<p class="muted">${esc(t('i.replaceP', { n: bank.questions.length }))}</p>`, t('i.replaceBtn'));
    if (ok) apply();
  } else apply();
}
function exportBank() {
  const dis = bank.questions.some(q => !q.enabled) || C.categoryList(bank).some(c => !c.count);
  const nm = bank.source && bank.source.name && /\.(qs|txt)$/i.test(bank.source.name) ? bank.source.name : 'questions.qs';
  modal(`<h3>${esc(t('q.exportT'))}</h3><p class="muted">${esc(t('q.exportP'))}</p><div class="srcs"><div class="src"><span class="ico">${ic('file-text')}</span><div><b>${esc(t('q.dlQs'))}</b><small>${ltr(nm)} · ${num(bank.questions.length)}</small></div><button class="btn sm primary" data-act="dlQs">${ic('download')}</button></div>
   <div class="src"><span class="ico">${ic('file-text')}</span><div><b>${esc(t('q.dlMeta'))}</b><small>${ltr('question-meta.json')}${dis ? '' : ' · ' + esc(t('none'))}</small></div><button class="btn sm" data-act="dlMeta">${ic('download')}</button></div></div>
   <div class="acts"><button class="btn" data-act="closeModal">${esc(t('close'))}</button></div>`, true);
  window.__exportName = nm;
}
function markExported(kind) {
  const ok = persist('bank', Object.assign(bank, { exportedAt: nowIso() }));
  if (!ok) toast(t('saveFail'), true);
  addLog(kind);
  renderChrome();
  render();
}

/* ================================================================ categories */
function catStatus(c) {
  return !c.count ? `<span class="badge">${esc(t('c.emptyCat'))}</span>` : c.active ? `<span class="badge ok">${esc(t('c.available'))}</span>` : `<span class="badge warn">${esc(t('c.noActive'))}</span>`;
}
function rCats() {
  const v = $('#view');
  if (!bank) { v.innerHTML = noBankState(); return; }
  const cats = C.categoryList(bank);
  const btn = (act, n, icon, label, cls = '', dis = false) => `<button class="icon-btn ${cls}" data-act="${act}" data-name="${esc(n)}" title="${esc(label)}" aria-label="${esc(label)}" ${dis ? 'disabled' : ''}>${ic(icon)}</button>`;
  v.innerHTML = `<div class="pagebar"><div class="acts"><button class="btn sm primary" data-act="addCat">${ic('plus')}<span>${esc(t('c.add'))}</span></button></div></div>
   <div class="card tw">${cats.length ? `<div class="tscroll"><table class="tbl"><thead><tr><th>${esc(t('c.name'))}</th><th>${esc(t('c.key'))}</th><th>${esc(t('c.count'))}</th><th>${esc(t('c.activeN'))}</th><th>${esc(t('c.status'))}</th><th>${esc(t('q.actions'))}</th></tr></thead><tbody>
   ${cats.map(c => `<tr><td class="qt">${esc(c.name)}</td><td>${c.key ? `<code>${esc(c.key)}</code>` : '—'}</td><td class="num">${num(c.count)}</td><td class="num">${num(c.active)}</td><td>${catStatus(c)}</td>
   <td class="c-act"><div class="rowact">${btn('catQs', c.name, 'list-checks', t('c.viewQ'), '', !c.count)}${btn('editCat', c.name, 'pencil', t('q.edit'))}${btn('delCat', c.name, 'trash-2', c.count ? t('c.delInUse') : t('q.del'), 'dng', !!c.count)}</div></td></tr>`).join('')}</tbody></table></div>`
    : `<div class="empty">${ic('tags')}<h3>${esc(t('q.needCat'))}</h3></div>`}</div>
`;
}
function catForm(name) {
  const c = name ? C.categoryList(bank).find(x => x.name === name) : null;
  modal(`<h3>${esc(t(c ? 'c.editT' : 'c.newT'))}</h3><form id="catForm" data-orig="${esc(name || '')}" novalidate>
   ${field('cName', t('c.name'), `<input id="cName" dir="auto" maxlength="60" value="${esc(c ? c.name : '')}" autocomplete="off">`, c && c.count ? t('c.usage', { n: c.count }) : '')}
   ${field('cKey', t('c.key'), `<input id="cKey" dir="ltr" maxlength="20" value="${esc(c ? c.key : '')}" autocomplete="off">`, t('c.keyHint'))}
   <div class="acts"><button type="button" class="btn" data-act="closeModal">${esc(t('cancel'))}</button><button type="submit" class="btn primary">${ic('save')}<span>${esc(t('save'))}</span></button></div></form>`, true);
}
async function saveCat(e) {
  if (e && e.preventDefault) e.preventDefault();
  const orig = $('#catForm').dataset.orig, input = { name: $('#cName').value, key: $('#cKey').value };
  const er = C.validateCategory(bank, input, orig || undefined);
  if (!showErrors(er, 'c', { name: 'cName', key: 'cKey' })) return;
  const name = C.collapse(input.name);
  const used = orig ? bank.questions.filter(q => q.category === orig).length : 0;
  if (orig && name !== orig && used) {
    const ok = await ask(esc(t('c.renameT')), `<p class="muted">${esc(t('c.renameP', { n: used, a: orig, b: name }))}</p>`, t('c.renameBtn'), false);
    if (!ok) return;
  }
  let res;
  const token = $('#modal') && !$('#modal').hidden ? String($('#modal').dataset.seq || 'no-modal') : 'no-modal';
  const ok = await commitBank(() => {
    res = orig ? C.editCategory(bank, orig, input) : C.addCategory(bank, input);
    if (res && res.errors) throw new Error('category');
  }, orig ? 'cEdit' : 'cAdd', name);
  if (ok) { closeModal(token); toast(t(orig ? 'c.updated' : 'c.added')); renderChrome(); render(); }
}

/* ================================================================ updates */
async function loadUpdate(force) {
  if (!force && store.updateLoaded) return;
  try { store.update = await AdminCloud.getUpdate(); store.updateError = null; }
  catch (e) { store.update = null; store.updateError = errorText(e); }
  finally { store.updateLoaded = true; }
}
function updFormVals() {
  if (draftU) return draftU;
  const r = store.update;
  return r ? {
    curName: r.current.name, curCode: String(r.current.code),
    name: r.latest.name, code: String(r.latest.code),
    minName: r.minSupported.name || '', minCode: String(r.minSupported.code),
    apk: r.apkUrl, desc: r.description, notes: (r.releaseNotes || []).join('\n'), mandatory: !!r.mandatory
  } : {
    curName: APP.currentAppName || '', curCode: String(APP.currentAppCode || ''),
    name: '', code: '', minName: '', minCode: '', apk: '', desc: '', notes: '', mandatory: false
  };
}
function renderUPrev() {
  const el = $('#uPrev');
  if (!el) return;
  const f = readUForm();
  if (!f) return;
  const notes = C.parseNotes(f.notes);
  el.innerHTML = `<div class="gamedlg">${ic('circle-arrow-up', 'big')}<h4>${esc(t('u.dlgT'))}</h4><p style="margin:0 0 6px;color:var(--ink)" dir="ltr">${esc(f.name || '—')}</p><p dir="auto">${esc(f.desc || '—')}</p>${notes.length ? `<ul dir="auto">${notes.slice(0, 6).map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}<div class="row"><span class="gbtn gold">${esc(t('u.now'))}</span>${f.mandatory ? '' : `<span class="gbtn">${esc(t('u.later'))}</span>`}</div></div>`;
}
function renderSim() {
  const o = $('#simOut'), input = $('#simIn');
  if (!o || !input) return;
  const rec = store.update;
  if (!rec) { o.textContent = ''; return; }
  const d = C.decideUpdate(input.value, rec);
  o.textContent = t('u.d.' + d);
  o.style.color = d === 'upToDate' ? 'var(--ok)' : d === 'invalid' ? 'var(--muted)' : d === 'optional' ? 'var(--info)' : 'var(--warn)';
}
function readUForm() {
  if (!$('#uForm')) return null;
  const g = id => ($('#' + id) ? $('#' + id).value : '');
  return {
    curName: g('uCurName'), curCode: g('uCurCode'),
    name: g('uName'), code: g('uCode'),
    minName: g('uMinName'), minCode: g('uMinCode'),
    apk: g('uApk'), desc: g('uDesc'), notes: g('uNotes'),
    mandatory: $('#uMand') ? $('#uMand').checked : false
  };
}
const U_MAP = { curName: 'uCurName', curCode: 'uCurCode', name: 'uName', code: 'uCode', minName: 'uMinName', minCode: 'uMinCode', apk: 'uApk', desc: 'uDesc', notes: 'uNotes' };

async function rUpdates(target, check = true) {
  const v = target || $('#view');
  if (!v) return;
  if (!store.updateLoaded) { v.innerHTML = pageLoading(); await loadUpdate(true); }
  if ((check && page !== 'updates') || !AdminCloud.state().admin) return;
  if (!store.updateLoaded) return;
  const r = store.update, fv = updFormVals();
  const inp = (id, key, label, extra = '', hint = '') => field(id, label, `<input id="${id}" data-d="${key}" dir="ltr" value="${esc(fv[key])}" autocomplete="off" ${extra}>`, hint);
  const statusB = r ? (r.available ? badge(t('u.availYes'), 'ok') : badge(t('u.withdrawn'), 'warn')) : badge(t('u.availNo'));
  let h = '';
  if (store.updateError) h += notice(esc(store.updateError), 'bad', 'triangle-alert') + `<div class="acts"><button class="btn sm" data-act="retryUpdate">${esc(t('retry'))}</button></div>`;
  h += `<div class="stats">
   <div class="stat"><small>${ic('package-check')}${esc(t('u.cur'))}</small><b class="sm ltr">${r ? esc(r.current.name) + ' (' + esc(r.current.code) + ')' : esc(t('d.notSet'))}</b></div>
   <div class="stat"><small>${ic('circle-arrow-up')}${esc(t('u.latest'))}</small><b class="sm ltr">${r ? esc(r.latest.name) + ' (' + esc(r.latest.code) + ')' : esc(t('d.notSet'))}</b></div>
   <div class="stat"><small>${ic('shield-check')}${esc(t('u.min'))}</small><b class="sm ltr">${r ? (r.minSupported.name ? esc(r.minSupported.name) + ' ' : '') + '(' + esc(r.minSupported.code) + ')' : esc(t('d.notSet'))}</b></div>
   <div class="stat"><small>${ic('triangle-alert')}${esc(t('u.mand'))}</small><b class="sm">${r ? esc(t(r.mandatory ? 'u.mandatory' : 'u.optional')) : esc(t('d.notSet'))}</b></div>
   <div class="stat"><small>${ic('info')}${esc(t('u.avail'))}</small><b class="sm">${statusB}</b></div></div>`;
  h += `<div class="split"><form class="card" id="uForm" novalidate><h3>${esc(t('u.sCur'))}</h3><div class="grid2">${inp('uCurName', 'curName', t('u.curName'))}${inp('uCurCode', 'curCode', t('u.curCode'), 'inputmode="numeric"')}</div>
   <h3 style="margin-top:6px">${esc(t('u.sNew'))}</h3><div class="grid2">${inp('uName', 'name', t('u.name'))}${inp('uCode', 'code', t('u.code'), 'inputmode="numeric"')}</div>
   <h3 style="margin-top:6px">${esc(t('u.sMin'))}</h3><div class="grid2">${inp('uMinName', 'minName', t('u.minName'))}${inp('uMinCode', 'minCode', t('u.minCode'), 'inputmode="numeric"', t('u.minHint'))}</div>
   <h3 style="margin-top:6px">${esc(t('u.sDl'))}</h3>${inp('uApk', 'apk', t('u.apk'), 'type="url" inputmode="url"', t('u.apkHint'))}
   <h3 style="margin-top:6px">${esc(t('u.sContent'))}</h3>${field('uDesc', t('u.desc'), `<textarea id="uDesc" data-d="desc" rows="2" dir="auto">${esc(fv.desc)}</textarea>`)}${field('uNotes', t('u.notes'), `<textarea id="uNotes" data-d="notes" rows="4" dir="auto">${esc(fv.notes)}</textarea>`)}
   <label class="sw"><input type="checkbox" id="uMand" data-d="mandatory" ${fv.mandatory ? 'checked' : ''}><i></i><span>${esc(t('u.mandSw'))}</span></label>
   <div class="acts" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px"><button type="submit" class="btn primary">${ic('circle-arrow-up')}<span>${esc(t('u.publish'))}</span></button>${r && r.available ? `<button type="button" class="btn danger" data-act="withdrawU">${esc(t('u.withdraw'))}</button>` : ''}</div></form>
   <div><div class="card"><h3>${esc(t('u.prev'))}</h3><div id="uPrev"></div><p class="muted small" style="margin:8px 0 0">${esc(t('u.prevNote'))}</p></div>
   <div class="card"><h3>${esc(t('u.simT'))}</h3>${r ? `<p class="muted small" style="margin-top:-6px">${esc(t('u.simP'))}</p><div class="sim"><label for="simIn" class="lbl" style="margin:0">${esc(t('u.simIn'))}</label><input id="simIn" dir="ltr" inputmode="numeric" value="${esc(r.current.code)}"></div><p id="simOut" style="margin:10px 0 0;font-weight:600"></p>` : `<p class="muted">${esc(t('u.simNone'))}</p>`}</div>
   <div class="card"><h3>${esc(t('u.sync'))}</h3><p class="muted small" style="margin-top:-6px">${esc(t('u.syncNote'))}</p>${r ? `<div class="chips" style="margin-bottom:10px">${syncBadge(r.updatedAt, exportedU, true)}<span class="badge">${esc(t('u.publishedAt'))}: ${esc(fmtDate(r.publishedAt))}</span>${r.updatedAt ? `<span class="badge">${esc(t('updated'))}: ${esc(fmtDate(r.updatedAt))}</span>` : ''}</div><button class="btn sm" data-act="exportU">${ic('download')}<span>${esc(t('u.export'))}</span></button>` : `<p class="muted">${esc(t('u.noRecord'))}</p>`}</div></div></div>`;
  v.innerHTML = h;
  renderUPrev();
  renderSim();
}

async function publishU(e) {
  if (e && e.preventDefault) e.preventDefault();
  const f = readUForm();
  if (!f) return;
  draftU = f;
  const er = C.validateUpdate(f);
  if (!showErrors(er, 'u', U_MAP)) { toast(t('fixFields'), true); return; }
  let rec;
  try { rec = C.buildUpdateRecord(f, nowIso()); }
  catch (err) { toast(errorText(err), true); return; }
  pendingUpdate = rec;
  const body = `<dl class="kv"><dt>${esc(t('u.cur'))}</dt><dd>${ltr(rec.current.name + ' (' + rec.current.code + ')')}</dd><dt>${esc(t('u.latest'))}</dt><dd>${ltr(rec.latest.name + ' (' + rec.latest.code + ')')}</dd>
   <dt>${esc(t('u.min'))}</dt><dd>${ltr((rec.minSupported.name ? rec.minSupported.name + ' ' : '') + '(' + rec.minSupported.code + ')')}</dd><dt>${esc(t('u.apk'))}</dt><dd>${ltr(rec.apkUrl)}</dd></dl>
   <div class="notice ${rec.mandatory ? 'warn' : ''}">${ic(rec.mandatory ? 'triangle-alert' : 'info')}<span><b>${esc(t(rec.mandatory ? 'u.confMand' : 'u.confOpt'))}</b></span></div>`;
  const ok = await ask(esc(t('u.confT')), body, t('u.confBtn'), false);
  if (!ok) return;
  await doPublishUpdate();
}
async function doPublishUpdate() {
  const rec = pendingUpdate;
  if (!rec) return;
  try {
    await AdminCloud.saveUpdate(rec);
    store.update = await AdminCloud.getUpdate();
    store.updateLoaded = true;
    store.updateError = null;
    store.dash = null;
    exportedU = null; drop('exportedU');
    draftU = null; pendingUpdate = null;
    toast(t('u.published'));
    renderChrome();
    await render();
  } catch (e) { toast(errorText(e), true); }
}
async function withdrawUpdateAction() {
  const r = store.update;
  if (!r) return;
  const ok = await ask(esc(t('u.withdrawT')), `<p>${esc(t('u.withdrawP'))}</p>`, t('u.withdraw'), true);
  if (!ok) return;
  try {
    await AdminCloud.withdrawUpdate(r);
    store.update = await AdminCloud.getUpdate();
    store.updateLoaded = true;
    store.updateError = null;
    store.dash = null;
    toast(t('u.withdrawDone') || t('u.withdrawn'));
    renderChrome();
    await render();
  } catch (e) { toast(errorText(e), true); }
}
function exportUpdate() {
  if (!store.update) return;
  downloadJSON('update.json', store.update, true);
  exportedU = nowIso();
  persist('exportedU', exportedU);
  toast(t('u.exported') || t('u.export'));
  render();
}

/* ================================================================ maintenance */
async function loadMaintenance(force) {
  if (!force && store.maintenanceLoaded) return;
  try { store.maintenance = await AdminCloud.getMaintenance(); store.maintenanceError = null; }
  catch (e) { store.maintenance = null; store.maintenanceError = errorText(e); }
  finally { store.maintenanceLoaded = true; }
}
function maintVals() {
  if (draftM) return draftM;
  const m = store.maintenance;
  return m ? { enabled: !!m.enabled, message: m.message || '', link: m.link || '', linkLabel: m.linkLabel || '' }
    : { enabled: false, message: '', link: '', linkLabel: '' };
}
function renderMPrev() {
  const el = $('#mPrev');
  if (!el) return;
  const on = $('#mOn') ? $('#mOn').checked : false;
  const msg = $('#mMsg') ? $('#mMsg').value.trim() : '';
  const link = $('#mLink') ? $('#mLink').value.trim() : '';
  const label = $('#mLinkLabel') ? $('#mLinkLabel').value.trim() : '';
  const safe = link && !C.validateUrl(link) ? link : '';
  el.innerHTML = `<div class="gamedlg ${(store.maintenance && store.maintenance.enabled) || on ? '' : 'dim'}">${ic('wrench', 'big')}<h4>${esc(t('m.title'))}</h4><p dir="auto">${esc(msg || '—')}</p><div class="row">${safe ? `<a class="gbtn gold" href="${esc(safe)}" target="_blank" rel="noopener noreferrer">${esc(label || t('m.ok'))}</a>` : `<span class="gbtn gold">${esc(label || t('m.ok'))}</span>`}</div></div>`;
  const cur = store.maintenance || {};
  const dirty = on !== !!cur.enabled || msg !== (cur.message || '') || link !== (cur.link || '') || label !== (cur.linkLabel || '');
  const d = $('#mDirty');
  if (d) d.hidden = !dirty;
}
async function rMaint(target, check = true) {
  const v = target || $('#view');
  if (!v) return;
  if (!store.maintenanceLoaded) { v.innerHTML = pageLoading(); await loadMaintenance(true); }
  if (!store.sections) { v.innerHTML = pageLoading(); await loadSections(true); }
  if ((check && page !== 'maintenance') || !AdminCloud.state().admin) return;
  const m = store.maintenance, f = maintVals();
  const cur = m || {};
  const dirty = f.enabled !== !!cur.enabled || f.message !== (cur.message || '') || f.link !== (cur.link || '') || f.linkLabel !== (cur.linkLabel || '');
  let h = '';
  if (store.maintenanceError) h += notice(esc(store.maintenanceError), 'bad', 'triangle-alert') + `<div class="acts"><button class="btn sm" data-act="retryMaint">${esc(t('retry'))}</button></div>`;
  h += `<div class="split"><div class="card"><h3>${esc(t('m.status'))}</h3><div class="chips" style="margin-bottom:12px"><span class="badge ${m ? (m.enabled ? 'warn' : 'ok') : ''}" id="mBadge">${esc(m ? t(m.enabled ? 'm.on' : 'm.off') : t('m.never'))}</span>
   ${m ? `<span class="badge">${esc(t('updated'))}: ${esc(fmtDate(m.updatedAt))}</span>${syncBadge(m.updatedAt, exportedM, true)}` : ''}</div>
   <form id="mForm" novalidate><label class="sw"><input type="checkbox" id="mOn" ${f.enabled ? 'checked' : ''}><i></i><span>${esc(t('m.toggle'))}</span></label>
   ${field('mMsg', t('m.msg'), `<textarea id="mMsg" rows="5" dir="auto" maxlength="${CFG.limits.maint + 50}">${esc(f.message)}</textarea>`, t('m.msgHint'))}
   <div class="grid2">${field('mLink', t('m.link'), `<input id="mLink" type="url" dir="ltr" inputmode="url" value="${esc(f.link)}" placeholder="https://...">`, t('m.linkHint'))}
   ${field('mLinkLabel', t('m.linkLabel'), `<input id="mLinkLabel" dir="auto" maxlength="${CFG.limits.linkLabel}" value="${esc(f.linkLabel)}">`)}</div>
   <div id="mDirty" class="notice warn" ${dirty ? '' : 'hidden'}>${ic('info')}<span>${esc(t('m.unsaved'))}</span></div>
   <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" type="submit">${ic('save')}<span>${esc(t('m.save'))}</span></button>${m ? `<button class="btn" type="button" data-act="exportM">${ic('download')}<span>${esc(t('m.export'))}</span></button>` : ''}</div></form>
   <p class="muted small" style="margin-bottom:0">${esc(t('m.syncNote'))}</p></div>
   <div class="card"><h3>${esc(t('m.prev'))}</h3><div id="mPrev"></div>${m && m.enabled ? '' : `<p class="muted small" style="margin:8px 0 0">${esc(t('m.prevOff'))}</p>`}</div></div>`;
  h += sectionControlCard();
  v.innerHTML = h;
  renderMPrev();
}

/* ---------------------------------------------------------------- sections
 * The per-section control lives inside the maintenance section: the admin can
 * stop one part of the game while the rest keeps working. */
function sectionLabels() {
  const map = {
    modes: t('sc.modes'),
    gameModes: t('sc.gameModes'),
    tournament: t('sc.tournament'),
    lan: t('sc.lan'),
    encyclopedia: t('sc.encyclopedia'),
    settings: t('sc.settings'),
    notifications: t('sc.notifications'),
    aiSettings: t('sc.aiSettings'),
    friends: t('sc.friends')
  };
  return map;
}
function sectionControlCard() {
  const ids = (C.SECTION_IDS || []).slice();
  const labels = sectionLabels();
  const current = store.sections && store.sections.sections ? store.sections.sections : {};
  const states = C.SECTION_STATES || ['active', 'frozen', 'paused'];
  const rows = ids.map((id) => {
    const value = current[id] || 'active';
    const options = states.map((st) => `<option value="${esc(st)}" ${value === st ? 'selected' : ''}>${esc(t('sc.state.' + st))}</option>`).join('');
    return `<div class="lrow section-row"><span>${esc(labels[id] || id)}</span><select data-section-state="${esc(id)}" aria-label="${esc(labels[id] || id)}">${options}</select></div>`;
  }).join('');
  return `<div class="card tw" id="sectionsCard"><div class="cardhead"><h3>${esc(t('sc.title'))}</h3><div class="acts"><button class="btn sm primary" data-act="saveSections">${ic('save')}<span>${esc(t('sc.save'))}</span></button></div></div>
   ${store.sectionsError ? notice(esc(store.sectionsError), 'bad', 'triangle-alert') : ''}
   <div class="section-list">${rows}</div>
   <p class="muted small" id="sectionsSaved">${store.sections && store.sections.updatedAt ? esc(t('updated') + ': ' + fmtDate(store.sections.updatedAt)) : ''}</p></div>`;
}
async function loadSections(force) {
  if (!force && store.sections) return;
  try { store.sections = await AdminCloud.getSections(); store.sectionsError = null; }
  catch (e) { store.sections = null; store.sectionsError = errorText(e); }
}
async function saveSectionsAction() {
  const map = {};
  const nodes = document.querySelectorAll('[data-section-state]');
  for (let i = 0; i < nodes.length; i += 1) {
    map[nodes[i].getAttribute('data-section-state')] = nodes[i].value;
  }
  const err = {};
  Object.keys(map).forEach((id) => {
    const e = C.validateSectionState(id, map[id]);
    if (e) err[id] = e;
  });
  if (Object.keys(err).length) { toast(t('sc.invalid'), true); return; }
  try {
    await AdminCloud.saveSections(map);
    store.sections = await AdminCloud.getSections();
    store.sectionsError = null;
    toast(t('sc.saved'));
    await render();
  } catch (e) {
    store.sectionsError = errorText(e);
    toast(errorText(e), true);
  }
}
async function saveMaint(e) {
  if (e && e.preventDefault) e.preventDefault();
  const f = {
    enabled: $('#mOn').checked,
    message: $('#mMsg').value.trim(),
    link: $('#mLink') ? $('#mLink').value.trim() : '',
    linkLabel: $('#mLinkLabel') ? $('#mLinkLabel').value.trim() : ''
  };
  const er = C.validateMaintenance(f);
  if (!showErrors(er, 'm', { message: 'mMsg', link: 'mLink', linkLabel: 'mLinkLabel' })) return;
  draftM = f;
  const prev = store.maintenance;
  if (f.enabled && !(prev && prev.enabled)) {
    const ok = await ask(esc(t('m.confOnT')), `<p>${esc(t('m.confOnP'))}</p>`, t('m.confOnBtn'), true);
    if (!ok) return;
  }
  try {
    await AdminCloud.saveMaintenance(f);
    store.maintenance = await AdminCloud.getMaintenance();
    store.maintenanceLoaded = true;
    store.maintenanceError = null;
    store.dash = null;
    draftM = null;
    toast(t('m.saved'));
    renderChrome();
    await render();
  } catch (e2) { toast(errorText(e2), true); }
}
function exportMaint() {
  if (!store.maintenance) return;
  downloadJSON('maintenance.json', store.maintenance, true);
  exportedM = nowIso();
  persist('exportedM', exportedM);
  toast(t('m.exported') || t('m.export'));
  render();
}

/* ================================================================ notifications */
function kindLabel(k) {
  const s = t('kind.' + k);
  return s === 'kind.' + k ? k : s;
}
async function loadNotifications(force) {
  if (!force && store.notifications) return;
  try { store.notifications = await AdminCloud.listNotifications(200); store.notificationsError = null; }
  catch (e) { store.notifications = []; store.notificationsError = errorText(e); }
}
function nStatus(n) {
  const exp = n.expiresAt ? asDate(n.expiresAt) : null;
  if (exp && exp.getTime() <= Date.now()) return badge(t('n.expired'), 'bad');
  return n.active ? badge(t('active'), 'ok') : badge(t('inactive'));
}
async function rNotifications() {
  const v = $('#view');
  if (!v) return;
  if (!store.notifications) { v.innerHTML = pageLoading(); await loadNotifications(true); }
  if (page !== 'notifications' || !AdminCloud.state().admin) return;
  let h = `<div class="pagehead"><div><h2>${esc(t('n.notifications'))}</h2><p class="muted small" style="margin:2px 0 0">${esc(t('m.desc') || '')}</p></div><div class="acts"><button class="btn sm" data-act="refresh">${ic('refresh')}<span>${esc(t('refresh'))}</span></button></div></div>
  <div class="pagebar"><div class="acts"><button class="btn sm primary" data-act="newNotif">${ic('plus')}<span>${esc(t('nForm.new'))}</span></button></div></div>`;
  if (store.notificationsError) h += notice(esc(store.notificationsError), 'bad', 'triangle-alert');
  if (!store.notifications || !store.notifications.length) {
    h += emptyState('bell', t('n.empty'), '');
  } else {
    const rows = store.notifications.map(n => {
      const target = n.audience === 'uid' ? `${esc(t('n.one'))} · ${ltr(String(n.targetUid || '').slice(0, 10))}` : esc(t('n.all'));
      const en = n.titleEn ? `<div class="muted small" dir="ltr">${esc(String(n.titleEn).slice(0, 90))}</div>` : '';
      return `<tr class="${n.active ? '' : 'off'}"><td class="qt"><b dir="auto">${esc(n.title)}</b>${en}<div class="muted small" dir="auto">${esc(String(n.body || '').slice(0, 140))}</div></td>
       <td>${esc(kindLabel(n.kind))}</td><td>${target}</td><td>${nStatus(n)}</td><td class="num">${num(Number(n.priority) || 0)}</td><td class="ltr">${esc(fmtDate(n.publishedAt))}</td><td class="ltr">${esc(n.expiresAt ? fmtDate(n.expiresAt) : t('never'))}</td>
       <td class="c-act"><div class="rowact"><button class="icon-btn" data-act="editN" data-id="${esc(n.id)}" title="${esc(t('edit'))}" aria-label="${esc(t('edit'))}">${ic('pencil')}</button><button class="icon-btn" data-act="toggleN" data-id="${esc(n.id)}" title="${esc(t('active'))}" aria-label="${esc(t('active'))}">${ic(n.active ? 'ban' : 'circle-check')}</button><button class="icon-btn dng" data-act="delN" data-id="${esc(n.id)}" title="${esc(t('delete'))}" aria-label="${esc(t('delete'))}">${ic('trash-2')}</button></div></td></tr>`;
    }).join('');
    h += `<div class="card tw"><div class="tscroll"><table class="tbl"><thead><tr><th>${esc(t('n.title'))}</th><th>${esc(t('n.kind'))}</th><th>${esc(t('n.audience'))}</th><th>${esc(t('status'))}</th><th>${esc(t('n.order'))}</th><th>${esc(t('created'))}</th><th>${esc(t('expires'))}</th><th>${esc(t('actions'))}</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
  }
  v.innerHTML = h;
}
function nForm(n) {
  n = n || { kind: 'info', audience: 'all', targetUid: '', active: true, title: '', body: '', expiresAt: null, id: '' };
  const kinds = CFG.notificationKinds || ['info', 'win', 'game', 'milestone', 'record', 'lan', 'alert', 'update'];
  const opts = kinds.map(k => `<option value="${esc(k)}" ${n.kind === k ? 'selected' : ''}>${esc(kindLabel(k))}</option>`).join('');
  modal(`<h3>${esc(t(n.id ? 'nForm.edit' : 'nForm.new'))}</h3><form id="nForm" data-id="${esc(n.id || '')}" novalidate>
   ${field('nTitle', t('n.title'), `<input id="nTitle" dir="auto" maxlength="${CFG.limits.notifTitle}" value="${esc(n.title || '')}" autocomplete="off">`)}
   ${field('nBody', t('n.body'), `<textarea id="nBody" rows="4" dir="auto" maxlength="${CFG.limits.notifBody}">${esc(n.body || '')}</textarea>`)}
   <div class="grid2">${field('nTitleEn', t('n.titleEn'), `<input id="nTitleEn" dir="ltr" maxlength="${CFG.limits.notifTitle}" value="${esc(n.titleEn || '')}" autocomplete="off">`, t('n.enHint'))}
   ${field('nBodyEn', t('n.bodyEn'), `<input id="nBodyEn" dir="ltr" maxlength="${CFG.limits.notifBody}" value="${esc(n.bodyEn || '')}" autocomplete="off">`)}</div>
   ${field('nPriority', t('n.priority'), `<input id="nPriority" type="number" min="0" max="100" step="1" value="${Number(n.priority) || 0}" inputmode="numeric">`, t('n.priorityHint'))}
   <div class="grid2">${field('nKind', t('n.kind'), `<select id="nKind">${opts}</select>`)}
   ${field('nAudience', t('n.audience'), `<select id="nAudience"><option value="all" ${n.audience !== 'uid' ? 'selected' : ''}>${esc(t('n.all'))}</option><option value="uid" ${n.audience === 'uid' ? 'selected' : ''}>${esc(t('n.one'))}</option></select>`)}</div>
   <div id="nTargetWrap" ${n.audience === 'uid' ? '' : 'hidden'}>${field('nTarget', t('n.target'), `<input id="nTarget" dir="ltr" value="${esc(n.targetUid || '')}" autocomplete="off">`, t('n.targetHint'))}</div>
   ${field('nExpires', t('n.expires'), `<input id="nExpires" type="datetime-local" value="${fmtInput(n.expiresAt)}">`)}
   <label class="sw"><input type="checkbox" id="nActive" ${n.active !== false ? 'checked' : ''}><i></i><span>${esc(t('n.active'))}</span></label>
   <div class="acts"><button type="button" class="btn" data-act="closeModal">${esc(t('cancel'))}</button><button type="submit" class="btn primary">${ic('save')}<span>${esc(t(n.id ? 'save' : 'n.publish'))}</span></button></div></form>`, true);
}
function readNForm() {
  const exp = $('#nExpires') ? $('#nExpires').value : '';
  return {
    title: $('#nTitle').value.trim(),
    body: $('#nBody').value.trim(),
    titleEn: $('#nTitleEn') ? $('#nTitleEn').value.trim() : '',
    bodyEn: $('#nBodyEn') ? $('#nBodyEn').value.trim() : '',
    priority: $('#nPriority') ? Number($('#nPriority').value) || 0 : 0,
    kind: $('#nKind').value,
    audience: $('#nAudience').value === 'uid' ? 'uid' : 'all',
    targetUid: $('#nAudience').value === 'uid' && $('#nTarget') ? $('#nTarget').value.trim() : '',
    active: $('#nActive').checked,
    expiresAt: exp ? new Date(exp) : null
  };
}
async function saveN(e) {
  if (e && e.preventDefault) e.preventDefault();
  const pay = readNForm();
  const er = C.validateNotification(Object.assign({}, pay, { expiresAt: pay.expiresAt ? pay.expiresAt.toISOString() : '' }));
  if (!showErrors(er, 'n', { title: 'nTitle', body: 'nBody', kind: 'nKind', targetUid: 'nTarget', expiresAt: 'nExpires' })) return;
  const id = $('#nForm').dataset.id || '';
  const token = $('#modal') && !$('#modal').hidden ? String($('#modal').dataset.seq || 'no-modal') : 'no-modal';
  try {
    await AdminCloud.saveNotification(pay, id || null);
    store.notifications = null;
    store.dash = null;
    closeModal(token);
    toast(t('n.saved'));
    renderChrome();
    await render();
  } catch (e2) { toast(errorText(e2), true); }
}
async function toggleNotificationAction(id) {
  const n = (store.notifications || []).find(x => x.id === id);
  if (!n) return;
  const pay = {
    title: n.title, body: n.body, titleEn: n.titleEn || '', bodyEn: n.bodyEn || '',
    priority: Number(n.priority) || 0, kind: n.kind, audience: n.audience,
    targetUid: n.targetUid || '', active: !n.active,
    expiresAt: asDate(n.expiresAt)
  };
  try {
    await AdminCloud.saveNotification(pay, id);
    store.notifications = null;
    store.dash = null;
    toast(t('n.saved'));
    await render();
  } catch (e) { toast(errorText(e), true); }
}
async function deleteNotificationAction(id) {
  const ok = await ask(esc(t('confirmDelete')), `<p>${esc(t('confirmDelete'))}</p>`, t('delete'), true);
  if (!ok) return;
  try {
    await AdminCloud.deleteNotification(id);
    store.notifications = null;
    store.dash = null;
    toast(t('n.deleted'));
    await render();
  } catch (e) { toast(errorText(e), true); }
}

/* ================================================================ users */
function shortUid(uid) {
  const s = String(uid || '');
  return s.length > 14 ? s.slice(0, 6) + '…' + s.slice(-4) : s;
}
function userLabel(u, uid) {
  if (!u) return uid ? t('player') + ' ' + shortUid(uid) : '—';
  return u.displayName || u.nickname || u.name || (u.email ? String(u.email).split('@')[0] : t('player') + ' ' + shortUid(u.id || u.uid || uid));
}
function userUid(u) { return (u && (u.id || u.uid)) || ''; }
function banOf(uid) {
  const b = (store.bans || []).find(x => x.id === uid || x.uid === uid);
  if (!b || !b.active) return null;
  const exp = b.expiresAt ? asDate(b.expiresAt) : null;
  if (exp && exp.getTime() <= Date.now()) return null;
  return b;
}
async function loadUsers(force) {
  if (!force && store.users && store.bans) return;
  const [u, b] = await Promise.allSettled([AdminCloud.listUsers(300), AdminCloud.listBans(300)]);
  if (u.status === 'fulfilled') { store.users = u.value; store.usersError = null; }
  else { store.users = []; store.usersError = errorText(u.reason); }
  if (b.status === 'fulfilled') { store.bans = b.value; store.bansError = null; }
  else { store.bans = []; store.bansError = errorText(b.reason); }
}
async function rUsers() {
  const v = $('#view');
  if (!v) return;
  if (!store.users) { v.innerHTML = pageLoading(); await loadUsers(true); }
  if (page !== 'users' || !AdminCloud.state().admin) return;
  let h = `<div class="pagebar"><div class="srch">${ic('search')}<input id="userSearch" type="search" value="${esc(ui.userQ)}" placeholder="${esc(t('u.search'))}" aria-label="${esc(t('u.search'))}"></div><div class="acts"><span class="muted small" id="usersCount"></span><button class="btn sm" data-act="banManual">${ic('ban')}<span>${esc(t('b.manual'))}</span></button></div></div>`;
  if (store.usersError) h += notice(esc(store.usersError), 'bad', 'triangle-alert');
  h += `<div id="usersTable"></div>`;
  v.innerHTML = h;
  renderUsersTable();
}
function renderUsersTable() {
  const wrap = $('#usersTable');
  if (!wrap) return;
  const q = ui.userQ.toLowerCase();
  const list = (store.users || []).filter(u => {
    if (!q) return true;
    const uid = userUid(u).toLowerCase();
    return userLabel(u).toLowerCase().includes(q) || uid.includes(q);
  }).slice().sort((a, b) => {
    const ta = asDate(a.lastSeenAt || a.lastSeen)?.getTime() || 0;
    const tb = asDate(b.lastSeenAt || b.lastSeen)?.getTime() || 0;
    return tb - ta;
  });
  const cnt = $('#usersCount');
  if (cnt) cnt.textContent = t('q.showing', { a: list.length ? 1 : 0, b: list.length, n: list.length });
  if (!list.length) {
    wrap.innerHTML = emptyState('users', store.users.length ? t('u.searchNo') : t('u.noUsers'), store.users.length ? '' : t('u.noUsersP'));
    return;
  }
  const rows = list.map(u => {
    const uid = userUid(u), ban = banOf(uid), st = u.stats || {};
    const ver = u.appVersion || u.version || '';
    return `<tr><td><div class="urow"><span class="avt">${esc(userLabel(u).slice(0, 1).toUpperCase())}</span><div><b dir="auto">${esc(userLabel(u))}</b><small class="ltr">${esc(shortUid(uid))}</small></div></div></td>
     <td class="ltr">${esc(ver || '—')}</td><td class="num">${num(st.games || 0)}</td><td class="num">${num(st.wins || 0)}</td><td class="num">${num(st.bestScore || 0)}</td>
     <td class="ltr">${esc(u.lastSeenAt || u.lastSeen ? fmtDate(u.lastSeenAt || u.lastSeen) : '—')}</td><td>${ban ? badge(t('u.banActive'), 'bad') : badge(t('u.notBanned'), 'ok')}</td>
     <td class="c-act"><div class="rowact"><button class="icon-btn" data-act="uView" data-uid="${esc(uid)}" title="${esc(t('u.details'))}" aria-label="${esc(t('u.details'))}">${ic('eye')}</button>${ban ? `<button class="icon-btn" data-act="uUnban" data-uid="${esc(uid)}" title="${esc(t('u.unban'))}" aria-label="${esc(t('u.unban'))}">${ic('circle-check')}</button>` : `<button class="icon-btn dng" data-act="uBanOpen" data-uid="${esc(uid)}" title="${esc(t('u.ban'))}" aria-label="${esc(t('u.ban'))}">${ic('user-x')}</button>`}</div></td></tr>`;
  }).join('');
  wrap.innerHTML = `<div class="card tw"><div class="tscroll"><table class="tbl"><thead><tr><th>${esc(t('user'))}</th><th>${esc(t('u.appVersion'))}</th><th>${esc(t('u.games'))}</th><th>${esc(t('u.wins'))}</th><th>${esc(t('u.best'))}</th><th>${esc(t('u.lastSeen'))}</th><th>${esc(t('status'))}</th><th>${esc(t('actions'))}</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function userView(uid) {
  const u = (store.users || []).find(x => userUid(x) === uid);
  const ban = banOf(uid), st = (u && u.stats) || {};
  modal(`<h3>${esc(t('u.details'))}</h3><div class="uview"><span class="avt big">${esc(userLabel(u, uid).slice(0, 1).toUpperCase())}</span><div><b dir="auto">${esc(userLabel(u, uid))}</b><div class="ltr muted small">${esc(uid)}</div></div></div>
   <dl class="kv"><dt>${esc(t('u.games'))}</dt><dd>${num(st.games || 0)}</dd><dt>${esc(t('u.wins'))}</dt><dd>${num(st.wins || 0)}</dd><dt>${esc(t('u.best'))}</dt><dd>${num(st.bestScore || 0)}</dd>
   <dt>${esc(t('u.appVersion'))}</dt><dd>${esc((u && (u.appVersion || u.version)) || '—')}</dd><dt>${esc(t('u.platform'))}</dt><dd>${esc((u && u.platform) || '—')}</dd>
   <dt>${esc(t('u.joined'))}</dt><dd>${esc(u ? fmtDate(u.createdAt) : '—')}</dd><dt>${esc(t('status'))}</dt><dd>${ban ? badge(t('u.banActive'), 'bad') : badge(t('u.notBanned'), 'ok')}</dd></dl>
   ${ban ? `<div class="notice bad">${ic('ban')}<span>${esc(ban.reason || '')} · ${esc(t('expires'))}: ${esc(ban.expiresAt ? fmtDate(ban.expiresAt) : t('never'))}</span></div>` : ''}
   <div class="acts"><button class="btn" data-act="closeModal">${esc(t('close'))}</button>${ban ? `<button class="btn" data-act="uUnban" data-uid="${esc(uid)}">${ic('circle-check')}<span>${esc(t('u.unban'))}</span></button>` : `<button class="btn danger" data-act="uBanOpen" data-uid="${esc(uid)}">${ic('user-x')}<span>${esc(t('u.ban'))}</span></button>`}</div>`, true);
}
function banForm(uid) {
  uid = uid || '';
  modal(`<h3>${esc(t('u.banTitle'))}</h3><form id="uBanForm" data-uid="${esc(uid)}" novalidate>
   ${field('bUid', t('b.uid'), `<input id="bUid" dir="ltr" value="${esc(uid)}" ${uid ? 'readonly' : ''} autocomplete="off" placeholder="Firebase UID">`, t('u.uidHint'))}
   ${field('bReason', t('b.reasonReq'), `<textarea id="bReason" rows="3" dir="auto" maxlength="${CFG.limits.banReason}"></textarea>`)}
   ${field('bExpires', t('u.banExpiry'), `<input id="bExpires" type="datetime-local">`)}
   <div class="acts"><button type="button" class="btn" data-act="closeModal">${esc(t('cancel'))}</button><button type="submit" class="btn danger solid">${ic('ban')}<span>${esc(t('u.banBtn'))}</span></button></div></form>`, true);
}
async function doBanSave(e) {
  if (e && e.preventDefault) e.preventDefault();
  const uid = $('#bUid').value.trim(), reason = $('#bReason').value.trim(), exp = $('#bExpires').value;
  const er = {};
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(uid)) er.uid = 'uid';
  Object.assign(er, C.validateBan({ reason, expiresAt: exp ? new Date(exp).toISOString() : '' }));
  if (!showErrors(er, 'b', { uid: 'bUid', reason: 'bReason', expiresAt: 'bExpires' })) return;
  const token = $('#modal') && !$('#modal').hidden ? String($('#modal').dataset.seq || 'no-modal') : 'no-modal';
  try {
    await AdminCloud.banUser(uid, reason, exp ? new Date(exp) : null);
    store.users = null; store.bans = null; store.dash = null;
    closeModal(token);
    toast(t('b.saved'));
    renderChrome();
    await render();
  } catch (e2) { toast(errorText(e2), true); }
}
async function unbanAction(uid) {
  const ok = await ask(esc(t('b.unbanT')), `<p>${esc(t('b.unbanP'))}</p>`, t('u.unban'), false);
  if (!ok) return;
  try {
    await AdminCloud.unbanUser(uid);
    store.users = null; store.bans = null; store.dash = null;
    toast(t('u.unbanSaved'));
    renderChrome();
    await render();
  } catch (e) { toast(errorText(e), true); }
}

/* ================================================================ bans */
function banStatus(b) {
  if (!b.active) return badge(t('inactive'));
  const exp = b.expiresAt ? asDate(b.expiresAt) : null;
  if (exp && exp.getTime() <= Date.now()) return badge(t('expired'), 'warn');
  return badge(t('active'), 'bad');
}
async function rBans(target, check = true) {
  const v = target || $('#view');
  if (!v) return;
  if (!store.bans) { v.innerHTML = pageLoading(); await loadUsers(true); }
  if ((check && page !== 'bans') || !AdminCloud.state().admin) return;
  let h = `<div class="pagebar"><div class="toolbar"><div class="srch">${ic('search')}<input id="banSearch" type="search" value="${esc(ui.banQ)}" placeholder="${esc(t('search'))}" aria-label="${esc(t('search'))}"></div>
   <select id="banFilter" aria-label="${esc(t('b.filter'))}"><option value="active" ${ui.banFilter === 'active' ? 'selected' : ''}>${esc(t('b.activeOnly'))}</option><option value="all" ${ui.banFilter === 'all' ? 'selected' : ''}>${esc(t('b.all'))}</option></select></div><div class="acts"><button class="btn sm" data-act="banManual">${ic('ban')}<span>${esc(t('b.manual'))}</span></button></div></div>`;
  if (store.bansError) h += notice(esc(store.bansError), 'bad', 'triangle-alert');
  h += `<div id="bansTable"></div>`;
  v.innerHTML = h;
  renderBansTable();
}
function renderBansTable() {
  const wrap = $('#bansTable');
  if (!wrap) return;
  const q = ui.banQ.toLowerCase();
  const list = (store.bans || []).filter(b => {
    if (ui.banFilter === 'active' && !banOf(b.uid || b.id)) return false;
    if (!q) return true;
    const u = (store.users || []).find(x => userUid(x) === (b.uid || b.id));
    return userLabel(u, b.uid || b.id).toLowerCase().includes(q) || String(b.uid || b.id).toLowerCase().includes(q) || String(b.reason || '').toLowerCase().includes(q);
  });
  if (!list.length) { wrap.innerHTML = emptyState('ban', t('b.empty'), ''); return; }
  const rows = list.map(b => {
    const uid = b.uid || b.id;
    const u = (store.users || []).find(x => userUid(x) === uid);
    return `<tr><td><div class="urow"><span class="avt">${esc(userLabel(u, uid).slice(0, 1).toUpperCase())}</span><div><b dir="auto">${esc(userLabel(u, uid))}</b><small class="ltr">${esc(shortUid(uid))}</small></div></div></td>
     <td dir="auto">${esc(b.reason || '')}</td><td>${banStatus(b)}</td><td class="ltr">${esc(b.expiresAt ? fmtDate(b.expiresAt) : t('never'))}</td><td class="ltr">${esc(fmtDate(b.updatedAt))}</td>
     <td class="c-act"><div class="rowact">${b.active ? `<button class="icon-btn" data-act="uUnban" data-uid="${esc(uid)}" title="${esc(t('u.unban'))}" aria-label="${esc(t('u.unban'))}">${ic('circle-check')}</button>` : ''}<button class="icon-btn" data-act="uView" data-uid="${esc(uid)}" title="${esc(t('u.details'))}" aria-label="${esc(t('u.details'))}">${ic('eye')}</button></div></td></tr>`;
  }).join('');
  wrap.innerHTML = `<div class="card tw"><div class="tscroll"><table class="tbl"><thead><tr><th>${esc(t('b.user'))}</th><th>${esc(t('b.reason'))}</th><th>${esc(t('status'))}</th><th>${esc(t('b.expires'))}</th><th>${esc(t('b.updated'))}</th><th>${esc(t('actions'))}</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}

/* ================================================================ admins */
async function rAdmins(target, check = true) {
  const v = target || $('#view');
  if (!v) return;
  if (store.adminDoc === undefined) {
    try { store.adminDoc = await AdminCloud.getAdminDoc(AdminCloud.state().user.uid); store.adminDocError = null; }
    catch (e) { store.adminDoc = null; store.adminDocError = errorText(e); }
  }
  if ((check && page !== 'admins') || !AdminCloud.state().admin) return;
  const s = AdminCloud.state();
  const doc = store.adminDoc || {};
  const claims = s.claims || {};
  const providers = (s.providers || []).map(p => p === 'google.com' ? 'Google' : p === 'password' ? (lang === 'ar' ? 'بريد وكلمة مرور' : 'Email/password') : p).join(' · ');
  const sections = [
    ['manage', 'n.manage'], ['questions', 'n.questions'],
    ['notifications', 'n.notifications'], ['security', 'n.security']
  ];
  let h = `<div class="pagehead"><div><h2>${esc(t('n.admins'))}</h2></div></div>`;
  if (store.adminDocError) h += notice(esc(store.adminDocError), 'bad', 'triangle-alert');
  h += `<div class="grid2"><div class="card"><div class="cardhead"><h3>${esc(t('set.account'))}</h3>${badge(t('a.owner'), 'ok')}</div>
   <div class="uview"><span class="avt big">${esc(adminInitial(s.user))}</span><div><b class="ltr">${esc(s.user.email)}</b><div class="muted small">${esc(s.user.displayName || '')}</div></div></div>
   <dl class="kv"><dt>${esc(t('a.uid'))}</dt><dd class="ltr">${esc(s.user.uid)}</dd><dt>${esc(t('a.email'))}</dt><dd class="ltr">${esc(s.user.email)}</dd>
   <dt>${esc(t('a.role'))}</dt><dd>${esc(String(claims.role || doc.role || 'owner'))}</dd><dt>${esc(t('a.verified'))}</dt><dd>${s.user.emailVerified ? badge(t('yes'), 'ok') : badge(t('no'), 'bad')}</dd>
   <dt>${esc(t('a.lastSignIn'))}</dt><dd>${esc(s.user.metadata && s.user.metadata.lastSignInTime ? fmtDate(s.user.metadata.lastSignInTime) : '—')}</dd>
   <dt>${esc(t('a.providers'))}</dt><dd>${esc(providers || '—')}</dd><dt>${esc(t('a.session'))}</dt><dd>${esc(t('a.memory'))}</dd></dl>
   <div class="chips">${badge(t('a.claimAdmin'), claims.admin === true ? 'ok' : 'bad')}${badge(t('a.claimRole') + ': ' + String(claims.role || '—'), claims.role ? 'ok' : '')}${badge(t('a.active'), store.adminDoc ? (doc.active === false ? 'bad' : 'ok') : '')}</div>
   <p class="muted small">${esc(t('a.noAdd'))}</p></div>
   <div class="card"><h3>${esc(t('a.permissions'))}</h3><div class="tscroll"><table class="tbl"><thead><tr><th>${esc(t('a.section'))}</th><th>${esc(t('a.access'))}</th></tr></thead><tbody>
   ${sections.map(([p, k]) => `<tr><td>${esc(t(k))}</td><td>${badge(t('yes'), 'ok')}</td></tr>`).join('')}</tbody></table></div>
   <p class="muted small">${esc(t('a.note'))}</p></div></div>
   <div class="card"><h3>${esc(t('a.claim'))}</h3><pre class="fmt ltr">${esc(JSON.stringify(claims, null, 2))}</pre>
   ${store.adminDoc === null && !store.adminDocError ? `<div class="notice warn">${ic('info')}<span>${esc(t('a.docMissing'))}</span></div>` : ''}</div>`;
  v.innerHTML = h;
}
function adminInitial(u) {
  return String((u && (u.displayName || u.email)) || 'A').slice(0, 1).toUpperCase();
}

/* ================================================================ gifts */
async function loadGiftsCodes(force) {
  if (!force && store.gifts) return;
  try { store.gifts = await AdminCloud.listGifts(300); store.giftsError = null; }
  catch (error) { store.gifts = []; store.giftsError = errorText(error); }
  if (!store.users) {
    try { store.users = await AdminCloud.listUsers(300); }
    catch (_) { store.users = []; }
  }
}
function giftActive(g) {
  if (!g.active) return false;
  const exp = g.expiresAt ? asDate(g.expiresAt) : null;
  return !(exp && exp.getTime() <= Date.now());
}
async function rGifts() {
  const v = $('#view');
  if (!v) return;
  if (!store.gifts) { v.innerHTML = pageLoading(); await loadGiftsCodes(true); }
  if (page !== 'gifts' || !AdminCloud.state().admin) return;
  const gifts = store.gifts || [];
  let h = `<div class="pagebar"><div class="acts"><button class="btn sm primary" data-act="newGift">${ic('gift')}<span>${esc(t('gc.direct'))}</span></button></div></div>`;
  if (store.giftsError) h += notice(esc(store.giftsError), 'bad', 'triangle-alert');
  h += `<div class="toolbar"><div class="srch">${ic('search')}<input id="giftQ" type="search" value="${esc(ui.giftQ)}" placeholder="${esc(t('search'))}" aria-label="${esc(t('search'))}"></div></div><div id="giftsTable"></div>`;
  v.innerHTML = h;
  renderGiftsTable();
}
function renderGiftsTable() {
  const wrap = $('#giftsTable');
  if (!wrap) return;
  const q = ui.giftQ.toLowerCase();
  const list = (store.gifts || []).filter(g => {
    if (!q) return true;
    const u = (store.users || []).find(x => userUid(x) === g.uid);
    return String(g.title || '').toLowerCase().includes(q) || String(g.uid || '').toLowerCase().includes(q) || userLabel(u, g.uid).toLowerCase().includes(q);
  });
  if (!list.length) { wrap.innerHTML = emptyState('gift', t('gc.noGifts'), ''); return; }
  const rows = list.map(g => {
    const u = (store.users || []).find(x => userUid(x) === g.uid);
    const gs = g.active ? (giftActive(g) ? badge(t('active'), 'ok') : badge(t('expired'), 'warn')) : badge(t('inactive'));
    return `<tr class="${giftActive(g) ? '' : 'off'}"><td><div class="urow"><span class="avt">${esc(userLabel(u, g.uid).slice(0, 1).toUpperCase())}</span><div><b dir="auto">${esc(userLabel(u, g.uid))}</b><small class="ltr">${esc(shortUid(g.uid))}</small></div></div></td>
     <td class="qt"><b dir="auto">${esc(g.title || '')}</b>${g.message ? `<div class="muted small" dir="auto">${esc(g.message)}</div>` : ''}</td><td>${gs}</td>
     <td class="ltr">${esc(fmtDate(g.createdAt))}</td><td class="ltr">${esc(g.expiresAt ? fmtDate(g.expiresAt) : t('never'))}</td>
     <td class="c-act"><div class="rowact"><button class="icon-btn dng" data-act="delGift" data-id="${esc(g.id)}" title="${esc(t('gc.giftDelete'))}" aria-label="${esc(t('gc.giftDelete'))}">${ic('trash-2')}</button></div></td></tr>`;
  }).join('');
  wrap.innerHTML = `<div class="card tw"><div class="tscroll"><table class="tbl"><thead><tr><th>${esc(t('gc.userCol'))}</th><th>${esc(t('gc.messageCol'))}</th><th>${esc(t('status'))}</th><th>${esc(t('created'))}</th><th>${esc(t('expires'))}</th><th>${esc(t('actions'))}</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function giftForm() {
  modal(`<h3>${esc(t('gc.direct'))}</h3><form id="giftForm" novalidate>
   ${field('gUid', t('gc.giftUid'), `<input id="gUid" dir="ltr" autocomplete="off" placeholder="Firebase UID">`, t('u.uidHint'))}
   ${field('gTitle', t('gc.giftTitle'), `<input id="gTitle" dir="auto" maxlength="${CFG.limits.giftTitle}" autocomplete="off">`)}
   ${field('gMessage', t('gc.giftMsg'), `<textarea id="gMessage" rows="3" dir="auto" maxlength="${CFG.limits.giftMessage}"></textarea>`)}
   ${field('gExpires', t('gc.giftExpiry'), `<input id="gExpires" type="datetime-local">`)}
   <div class="notice info">${ic('info')}<span>${esc(t('gc.giftNote'))}</span></div>
   <div class="acts"><button type="button" class="btn" data-act="closeModal">${esc(t('cancel'))}</button><button type="submit" class="btn primary">${ic('gift')}<span>${esc(t('gc.giftSave'))}</span></button></div></form>`, true);
}
async function saveGift(e) {
  if (e && e.preventDefault) e.preventDefault();
  const exp = $('#gExpires').value;
  const pay = { uid: $('#gUid').value.trim(), title: $('#gTitle').value.trim(), message: $('#gMessage').value.trim(), expiresAt: exp ? new Date(exp) : null };
  const er = C.validateGift(Object.assign({}, pay, { expiresAt: pay.expiresAt ? pay.expiresAt.toISOString() : '' }));
  if (!showErrors(er, 'g', { uid: 'gUid', title: 'gTitle', message: 'gMessage', expiresAt: 'gExpires' })) return;
  const token = $('#modal') && !$('#modal').hidden ? String($('#modal').dataset.seq || 'no-modal') : 'no-modal';
  try {
    await AdminCloud.createGift(pay);
    store.gifts = null; store.dash = null;
    closeModal(token);
    toast(t('gc.giftSaved'));
    renderChrome();
    await render();
  } catch (e2) { toast(errorText(e2), true); }
}
async function deleteGiftAction(id) {
  const ok = await ask(esc(t('gc.giftDelete')), `<p>${esc(t('confirmDelete'))}</p>`, t('delete'), true);
  if (!ok) return;
  try { await AdminCloud.deleteGift(id); store.gifts = null; store.dash = null; toast(t('gc.giftDeleted')); await render(); }
  catch (e) { toast(errorText(e), true); }
}

/* ================================================================ stats */
function countVal(counts, k) {
  const it = counts && counts[k];
  return it && it.ok ? it.value : null;
}
async function rStats() {
  const v = $('#view');
  if (!v) return;
  if (!store.stats) { v.innerHTML = pageLoading(t('st.loading')); }
  if (!store.stats) {
    try { store.stats = await AdminCloud.statsSummary(); store.statsError = null; }
    catch (e) { store.stats = null; store.statsError = errorText(e); }
  }
  if (page !== 'stats' || !AdminCloud.state().admin) return;
  if (!store.stats) {
    v.innerHTML = notice(esc(store.statsError || t('st.someErrors')), 'bad', 'triangle-alert') + `<div class="acts"><button class="btn" data-act="refresh">${esc(t('retry'))}</button></div>`;
    return;
  }
  const s = store.stats, c = s.counts || {}, T2 = s.totals || { games: 0, wins: 0, scoreSum: 0, correctSum: 0, questionSum: 0 };
  const games = T2.games || 0, winRate = games ? Math.round((T2.wins / games) * 100) : 0;
  const avgScore = games ? Math.round(T2.scoreSum / games) : 0;
  const correctRate = T2.questionSum ? Math.round((T2.correctSum / T2.questionSum) * 100) : 0;
  const cv = k => { const n = countVal(c, k); return n == null ? '—' : num(n); };
  let h = `<div class="pagehead"><div><h2>${esc(t('n.stats'))}</h2></div><div class="acts"><button class="btn sm" data-act="refresh">${ic('refresh')}<span>${esc(t('refresh'))}</span></button></div></div>`;
  if (s.errors && s.errors.length) h += notice(esc(t('st.someErrors') + ' ' + s.errors.join(' · ')), 'warn', 'triangle-alert');
  if (store.statsError) h += notice(esc(store.statsError), 'bad', 'triangle-alert');
  h += `<div class="stats">${statCard('users', t('st.users'), cv('users'), '')}${statCard('bar-chart', t('st.results'), cv('results'), '')}${statCard('activity', t('st.games'), num(games), t('st.sample'))}
   ${statCard('award', t('st.winRate'), winRate + '%', `${num(T2.wins)} / ${num(games)}`)}${statCard('bar-chart', t('st.avgScore'), num(avgScore), '')}${statCard('circle-check', t('st.correctRate'), correctRate + '%', '')}
   ${statCard('ban', t('st.bans'), cv('bans'), '')}${statCard('bell', t('st.notifs'), cv('notifications'), '')}</div>`;
  if (!games && !countVal(c, 'results')) {
    h += notice(esc(t('st.empty')), '', 'info');
  }
  h += `<div class="grid2"><div class="card"><h3>${esc(t('st.daily'))}</h3><div class="chart">${s.daily.map(d => {
    const max = Math.max(1, ...s.daily.map(x => x.count || 0));
    const v2 = d.count == null ? 0 : d.count;
    return `<div class="cbar" title="${esc(d.day)}"><b>${d.count == null ? '—' : num(d.count)}</b><i style="--h:${(v2 / max * 100).toFixed(1)}%"></i><span>${esc(String(d.day || '').slice(5))}</span></div>`;
  }).join('')}</div></div>
   <div class="card"><h3>${esc(t('st.byCat'))}</h3>${s.byCategory && s.byCategory.length ? barList(s.byCategory, s.byCategory.reduce((a, x) => a + x.count, 0), i => i.name) : `<p class="muted">${esc(t('st.noResults'))}</p>`}
   <h3 style="margin-top:14px">${esc(t('st.byMode'))}</h3>${s.byMode && s.byMode.length ? barList(s.byMode, s.byMode.reduce((a, x) => a + x.count, 0), i => i.name) : `<p class="muted">${esc(t('st.noResults'))}</p>`}</div></div>`;
  h += `<div class="card tw"><h3>${esc(t('st.top'))}</h3>${s.topPlayers && s.topPlayers.length ? `<div class="tscroll"><table class="tbl"><thead><tr><th>${esc(t('st.col.name'))}</th><th>${esc(t('st.col.games'))}</th><th>${esc(t('st.col.wins'))}</th><th>${esc(t('st.col.best'))}</th></tr></thead><tbody>
   ${s.topPlayers.map(u => { const st = u.stats || {}; return `<tr><td class="qt">${esc(userLabel(u))}</td><td class="num">${num(st.games || 0)}</td><td class="num">${num(st.wins || 0)}</td><td class="num">${num(st.bestScore || 0)}</td></tr>`; }).join('')}</tbody></table></div>` : `<p class="muted">${esc(t('st.noUsers'))}</p>`}</div>`;
  v.innerHTML = h;
}

/* ================================================================ audit */
async function rAudit(target, check = true) {
  const v = target || $('#view');
  if (!v) return;
  if (!store.audit) { v.innerHTML = pageLoading(); }
  if (!store.audit) {
    try { store.audit = await AdminCloud.listAudit(300); store.auditError = null; }
    catch (e) { store.audit = []; store.auditError = errorText(e); }
  }
  if ((check && page !== 'audit') || !AdminCloud.state().admin) return;
  let h = `<div class="pagebar"><div class="srch">${ic('search')}<input id="auditQ" type="search" value="${esc(ui.auditQ)}" placeholder="${esc(t('au.search'))}" aria-label="${esc(t('au.search'))}"></div><div class="acts"><button class="btn sm" data-act="exportAudit">${ic('download')}<span>${esc(t('au.export'))}</span></button></div></div>`;
  if (store.auditError) h += notice(esc(store.auditError), 'bad', 'triangle-alert');
  h += `<div id="auditTable"></div>`;
  v.innerHTML = h;
  renderAuditTable();
}
function renderAuditTable() {
  const wrap = $('#auditTable');
  if (!wrap) return;
  const q = ui.auditQ.toLowerCase();
  const list = (store.audit || []).filter(a => !q || String(a.action || '').toLowerCase().includes(q) || String(a.targetId || '').toLowerCase().includes(q) || String(a.actorEmail || '').toLowerCase().includes(q) || String(a.details || '').toLowerCase().includes(q));
  if (!list.length) { wrap.innerHTML = emptyState('history', t('au.empty'), ''); return; }
  const rows = list.map(a => `<tr><td class="ltr">${esc(fmtDate(a.ts))}</td><td><b>${esc(auditLabel(a.action))}</b><div class="muted small ltr">${esc(a.action || '')}</div></td>
   <td class="ltr">${esc((a.targetType || '') + (a.targetId ? '/' + shortUid(a.targetId) : ''))}</td><td class="ltr">${esc(a.actorEmail || a.actorUid || '')}</td><td dir="auto">${esc(String(a.details || '').slice(0, 180))}</td></tr>`).join('');
  wrap.innerHTML = `<div class="card tw"><div class="tscroll"><table class="tbl"><thead><tr><th>${esc(t('au.time'))}</th><th>${esc(t('au.action'))}</th><th>${esc(t('au.target'))}</th><th>${esc(t('au.actor'))}</th><th>${esc(t('au.details'))}</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}
function exportAudit() { downloadJSON('audit-log.json', store.audit || [], false); }

/* ================================================================ settings */
function rSettings() {
  const v = $('#view');
  if (!v) return;
  const s = AdminCloud.state();
  const providers = (s.providers || []);
  const hasGoogle = providers.includes('google.com');
  const opt = (act, value, cur, icon, label) => `<button data-act="${act}" data-v="${value}" class="${value === cur ? 'on' : ''}" aria-pressed="${value === cur}">${ic(icon)}<span>${esc(label)}</span></button>`;
  v.innerHTML = `<div class="grid2"><div class="card"><div class="cardhead"><h3>${esc(t('set.account'))}</h3>${badge(s.user.emailVerified ? t('a.verified') : t('a.notVerified'), s.user.emailVerified ? 'ok' : 'bad')}</div>
   <div class="uview"><span class="avt big">${esc(adminInitial(s.user))}</span><div><b class="ltr">${esc(s.user.email)}</b><div class="muted small ltr">${esc(s.user.uid)}</div></div></div>
   <dl class="kv"><dt>${esc(t('a.providers'))}</dt><dd>${esc(providers.map(p => p === 'google.com' ? 'Google' : p === 'password' ? (lang === 'ar' ? 'بريد وكلمة مرور' : 'Email/password') : p).join(' · ') || '—')}</dd>
   <dt>${esc(t('set.session'))}</dt><dd>${esc(t('set.sessionVal', { n: APP.sessionMaxHours || 24 }))}</dd>
   <dt>${esc(t('a.lastSignIn'))}</dt><dd>${esc(s.user.metadata && s.user.metadata.lastSignInTime ? fmtDate(s.user.metadata.lastSignInTime) : '—')}</dd></dl>
   <div class="acts">${!hasGoogle ? `<button class="btn" data-act="linkGoogle">${ic('link')}<span>${esc(t('set.linkGoogle'))}</span></button>` : ''}<button class="btn danger" data-act="logout">${ic('log-out')}<span>${esc(t('set.logout'))}</span></button></div>
   <p class="muted small">${esc(t('set.memory'))}</p></div>
   <div class="card"><h3>${esc(t('set.prefs'))}</h3><h4>${esc(t('s.lang'))}</h4><div class="opts">${opt('setLang', 'ar', lang, 'globe', t('s.ar'))}${opt('setLang', 'en', lang, 'globe', t('s.en'))}</div>
   <h4>${esc(t('s.theme'))}</h4><div class="opts">${opt('setTheme', 'dark', prefs.theme, 'moon', t('s.dark'))}${opt('setTheme', 'light', prefs.theme, 'sun', t('s.light'))}</div>
   <label class="sw"><input type="checkbox" id="sCompact" ${prefs.compact ? 'checked' : ''}><i></i><span>${esc(t('s.compact'))}</span></label>
   <label class="sw"><input type="checkbox" id="sCalm" ${prefs.calm ? 'checked' : ''}><i></i><span>${esc(t('s.calm'))}</span></label></div></div>
   <div class="grid2"><div class="card"><h3>${esc(t('s.data'))}</h3>${bank ? `<dl class="kv"><dt>${esc(t('s.source'))}</dt><dd>${bank.source && bank.source.name ? ltr(bank.source.name) : '—'} · ${num(bank.questions.length)}</dd>
   <dt>${esc(t('s.loaded'))}</dt><dd>${esc(bank.source && bank.source.loadedAt ? fmtDate(bank.source.loadedAt) : '—')}</dd><dt>${esc(t('updated'))}</dt><dd>${esc(bank.modifiedAt ? fmtDate(bank.modifiedAt) : '—')}</dd><dt>${esc(t('sync.exportedAt'))}</dt><dd>${esc(bank.exportedAt ? fmtDate(bank.exportedAt) : t('never'))}</dd></dl>` : `<p class="muted">${esc(t('d.noBankP'))}</p>`}
   <div class="acts"><button class="btn sm" data-act="reloadBank">${ic('rotate-ccw')}<span>${esc(t('set.reloadBank'))}</span></button><button class="btn sm" data-act="import">${ic('upload')}<span>${esc(t('q.import'))}</span></button>${bank ? `<button class="btn sm" data-act="exportBank">${ic('download')}<span>${esc(t('q.export'))}</span></button>` : ''}<button class="btn sm danger" data-act="clearLocal">${ic('trash-2')}<span>${esc(t('set.clearLocal'))}</span></button></div>
   <p class="muted small">${esc(t('set.clearLocalP'))}</p></div>
   <div class="card"><h3>${esc(t('set.about'))}</h3><dl class="kv"><dt>${esc(t('set.adminVersion'))}</dt><dd class="ltr">${esc(APP.adminVersion || '')}</dd><dt>${esc(t('set.project'))}</dt><dd class="ltr">${esc(APP.projectId || '')}</dd>
   <dt>${esc(t('set.bankVersion'))}</dt><dd class="ltr">${esc((bankManifest && bankManifest.bankVersion) || (bank && bank.source && bank.source.bankVersion) || APP.bankVersion || '')}</dd>
   <dt>${esc(t('set.bankSource'))}</dt><dd>${bank && bank.source && bank.source.name ? ltr(bank.source.name) : '—'}</dd><dt>Firebase SDK</dt><dd class="ltr">${esc(window.firebase && firebase.SDK_VERSION ? firebase.SDK_VERSION : '—')}</dd></dl>
   <div class="notice info">${ic('info')}<span>${esc(t('set.securityNote'))}</span></div></div></div>`;
}

/* ================================================================ actions / events */
function readMForm() {
  return {
    enabled: $('#mOn') ? $('#mOn').checked : false,
    message: $('#mMsg') ? $('#mMsg').value.trim() : '',
    link: $('#mLink') ? $('#mLink').value.trim() : '',
    linkLabel: $('#mLinkLabel') ? $('#mLinkLabel').value.trim() : ''
  };
}
function captureDrafts() {
  if ((page === 'updates' || page === 'manage') && $('#uForm')) draftU = readUForm();
  if ((page === 'maintenance' || page === 'manage') && $('#mForm')) draftM = readMForm();
}
function setLang(l) {
  captureDrafts();
  lang = l === 'en' ? 'en' : 'ar';
  prefs.lang = lang;
  persist('prefs', prefs);
  closeModal();
  renderChrome();
  render();
}
function setTheme(v) {
  prefs.theme = v === 'light' ? 'light' : 'dark';
  persist('prefs', prefs);
  applyPrefs();
  renderChrome();
  if (page === 'settings') render();
}
function refreshPage() {
  if (page === 'dashboard') { store.dash = null; store.dashError = null; store.auditPreview = null; }
  if (page === 'updates' || page === 'manage') { store.updateLoaded = false; store.update = undefined; store.updateError = null; }
  if (page === 'maintenance' || page === 'manage') { store.maintenanceLoaded = false; store.maintenance = undefined; store.maintenanceError = null; store.sections = null; store.sectionsError = null; }
  if (page === 'notifications') { store.notifications = null; store.notificationsError = null; }
  if (page === 'users' || page === 'bans' || page === 'security') { store.users = null; store.bans = null; store.usersError = null; store.bansError = null; }
  if (page === 'admins' || page === 'security') { store.adminDoc = undefined; store.adminDocError = null; }
  if (page === 'gifts') { store.gifts = null; store.giftsError = null; }
  if (page === 'stats') { store.stats = null; store.statsError = null; }
  if (page === 'audit' || page === 'security') { store.audit = null; store.auditError = null; }
  render();
}
async function toggleQuestion(uid) {
  const q = findQ(uid);
  if (!q) return;
  if (await commitBank(() => { q.enabled = !q.enabled; }, q.enabled ? 'qDisable' : 'qEnable', q.id)) {
    toast(t('saved'));
    renderChrome();
    render();
  }
}
async function deleteQuestion(uid) {
  const q = findQ(uid);
  if (!q) return;
  const ok = await ask(esc(t('confirmDelete')), `<p>${esc(q.text)}</p>`, t('delete'), true);
  if (!ok) return;
  if (await commitBank(() => { bank.questions = bank.questions.filter(x => x.uid !== q.uid); }, 'qDel', q.id)) {
    toast(t('deleted'));
    renderChrome();
    render();
  }
}
async function deleteCategory(name) {
  const ok = await ask(esc(t('confirmDelete')), `<p>${esc(name)}</p>`, t('delete'), true);
  if (!ok) return;
  if (await commitBank(() => { const r = C.deleteCategory(bank, name); if (r && r.errors) throw new Error('category'); }, 'cDel', name)) {
    toast(t('deleted'));
    renderChrome();
    render();
  }
}
function dlQs() {
  if (!bank) return;
  const nm = window.__exportName || 'questions.qs';
  download(nm, C.serializeQS(bank), 'text/plain');
  markExported('export');
  closeModal();
}
function dlMeta() {
  if (!bank) return;
  download('question-meta.json', C.serializeMeta(bank), 'application/json');
  markExported('exportMeta');
  closeModal();
}
async function linkGoogleAction() {
  try {
    await AdminCloud.linkGoogle();
    await AdminCloud.refreshClaims();
    toast(t('set.googleLinked'));
    renderChrome();
    await render();
  } catch (e) { toast(errorText(e), true); }
}
async function clearLocalAction() {
  const ok = await ask(esc(t('set.clearLocal')), `<p>${esc(t('set.clearLocalP'))}</p>`, t('set.clearLocal'), true);
  if (!ok) return;
  ['bank', 'prefs', 'log', 'exportedU', 'exportedM'].forEach(drop);
  bank = null; bankManifest = null; bank = null;
  exportedU = null; exportedM = null;
  draftU = null; draftM = null; pendingUpdate = null;
  prefs = Object.assign({}, DEFAULT_PREFS);
  lang = prefs.lang;
  store = blankData();
  ui.f = { q: '', category: '', difficulty: '', type: '', status: '' };
  ui.pg = 1;
  applyPrefs();
  toast(t('set.cleared'));
  await loadBank();
  renderChrome();
  await render();
}
async function reloadBankAction() {
  const ok = await ask(esc(t('set.reloadBank')), `<p>${esc(t('set.reloadBankP'))}</p>`, t('set.reloadBank'), true);
  if (!ok) return;
  try {
    const { bank: fresh, manifest } = await fetchBundledBank();
    bank = fresh;
    bankManifest = manifest;
    store.bankUpdateAvailable = null;
    store.bankFetchError = null;
    persist('bank', bank);
    toast(t('set.bankReloaded'));
    renderChrome();
    await render();
  } catch (e) { toast(errorText(e), true); }
}

/* The panel is intentionally limited to four sections. "manage" combines
 * updates + maintenance + section controls, and "security" combines bans,
 * access details and the audit log. */
async function rManage() {
  const v = $('#view');
  if (!v) return;
  v.innerHTML = `<div class="pagehead"><div><h2>${esc(t('n.manage'))}</h2><p class="muted small" style="margin:2px 0 0">${esc(t('m.desc') || '')}</p></div><div class="acts"><button class="btn sm" data-act="refresh">${ic('refresh')}<span>${esc(t('refresh'))}</span></button></div></div>
   <div id="manageUpdates"></div><div id="manageMaint" style="margin-top:18px"></div>`;
  await rUpdates($('#manageUpdates'), false);
  await rMaint($('#manageMaint'), false);
}
async function rSecurity() {
  const v = $('#view');
  if (!v) return;
  v.innerHTML = `<div class="pagehead"><div><h2>${esc(t('n.security'))}</h2></div><div class="acts"><button class="btn sm" data-act="refresh">${ic('refresh')}<span>${esc(t('refresh'))}</span></button></div></div>
   <div id="securityBans"></div><div id="securityAudit" style="margin-top:18px"></div><div id="securityAdmins" style="margin-top:18px"></div>`;
  await rBans($('#securityBans'), false);
  await rAudit($('#securityAudit'), false);
  await rAdmins($('#securityAdmins'), false);
}

const ROUTES = {
  manage: rManage, questions: rQuestions, notifications: rNotifications,
  security: rSecurity
};
async function render() {
  const v = $('#view');
  if (!v) return;
  const fn = ROUTES[page] || rManage;
  try { await fn(); }
  catch (e) { v.innerHTML = notice(esc(errorText(e)), 'bad', 'triangle-alert'); }
}

const ACTIONS = {
  openNav: () => openNav(),
  closeNav: () => closeNav(),
  closeModal: () => closeModal(),
  lang: () => setLang(lang === 'ar' ? 'en' : 'ar'),
  setLang: d => setLang(d.v),
  theme: () => setTheme(prefs.theme === 'dark' ? 'light' : 'dark'),
  setTheme: d => setTheme(d.v),
  refresh: () => refreshPage(),
  syncBank: () => syncBankFromFiles(),
  publishMeta: () => publishBankMeta(),
  retryUpdate: () => { store.updateLoaded = false; store.update = undefined; store.updateError = null; return render(); },
  retryMaint: () => { store.maintenanceLoaded = false; store.maintenance = undefined; store.maintenanceError = null; return render(); },
  import: () => { const f = $('#fileIn'); if (f) f.click(); },
  exportBank: () => exportBank(),
  dlQs: () => dlQs(),
  dlMeta: () => dlMeta(),
  addQ: () => qForm(null),
  viewQ: d => qForm(findQ(d.uid), true),
  editQ: d => qForm(findQ(d.uid), false),
  togQ: d => toggleQuestion(d.uid),
  delQ: d => deleteQuestion(d.uid),
  pg: d => { ui.pg += Number(d.d) || 0; renderQTable(); },
  addCat: () => catForm(''),
  editCat: d => catForm(d.name),
  delCat: d => deleteCategory(d.name),
  catQs: d => { ui.f.category = d.name; ui.pg = 1; go('questions'); },
  withdrawU: () => withdrawUpdateAction(),
  exportU: () => exportUpdate(),
  exportM: () => exportMaint(),
  saveSections: () => saveSectionsAction(),
  newNotif: () => nForm(null),
  editN: d => nForm((store.notifications || []).find(x => x.id === d.id) || null),
  toggleN: d => toggleNotificationAction(d.id),
  delN: d => deleteNotificationAction(d.id),
  uView: d => userView(d.uid),
  uBanOpen: d => { closeModal(); banForm(d.uid); },
  uUnban: d => { closeModal(); return unbanAction(d.uid); },
  banManual: () => banForm(''),
  newGift: () => giftForm(),
  giftTab: () => rGifts(),
  delGift: d => deleteGiftAction(d.id),
  exportAudit: () => exportAudit(),
  linkGoogle: () => linkGoogleAction(),
  logout: () => doLogout(),
  clearLocal: () => clearLocalAction(),
  reloadBank: () => reloadBankAction()
};

document.addEventListener('click', async e => {
  const g = e.target.closest('[data-go]');
  if (g) { e.preventDefault(); closeModal(); go(g.dataset.go); return; }
  if (e.target.id === 'modal') { closeModal(); return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'askYes' || act === 'askNo') { e.preventDefault(); settleAsk(act === 'askYes'); return; }
  const fn = ACTIONS[act];
  if (!fn) return;
  e.preventDefault();
  try { await fn(b.dataset, b, e); }
  catch (err) { console.error(err); toast(errorText(err), true); }
});

const SUBMITS = {
  loginForm: doLogin,
  qForm: saveQ,
  catForm: saveCat,
  uForm: publishU,
  mForm: saveMaint,
  nForm: saveN,
  uBanForm: doBanSave,
  giftForm: saveGift
};
document.addEventListener('submit', async e => {
  const fn = SUBMITS[e.target.id];
  if (!fn) return;
  e.preventDefault();
  try { await fn(e); }
  catch (err) { console.error(err); toast(errorText(err), true); }
});

document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'qSearch') { ui.f.q = e.target.value; ui.pg = 1; renderQTable(); }
  else if (id === 'giftQ') { ui.giftQ = e.target.value; renderGiftsTable(); }
  else if (id === 'auditQ') { ui.auditQ = e.target.value; renderAuditTable(); }
  else if (id === 'userSearch') { ui.userQ = e.target.value; renderUsersTable(); }
  else if (id === 'banSearch') { ui.banQ = e.target.value; renderBansTable(); }
  else if (id === 'simIn') renderSim();
  else if (e.target.closest('#uForm')) { draftU = readUForm(); renderUPrev(); }
  else if (e.target.closest('#mForm')) { draftM = readMForm(); renderMPrev(); }
});

document.addEventListener('change', e => {
  const id = e.target.id;
  if (id === 'fileIn') {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (files.length) doImport(files);
  } else if (id === 'qCat') { ui.f.category = e.target.value; ui.pg = 1; renderQTable(); }
  else if (id === 'qDiff') { ui.f.difficulty = e.target.value; ui.pg = 1; renderQTable(); }
  else if (id === 'qStatus') { ui.f.status = e.target.value; ui.pg = 1; renderQTable(); }
  else if (id === 'qType') { ui.f.type = e.target.value; ui.pg = 1; renderQTable(); }
  else if (id === 'banFilter') { ui.banFilter = e.target.value; renderBansTable(); }
  else if (id === 'nAudience') {
    const w = $('#nTargetWrap');
    if (w) w.hidden = e.target.value !== 'uid';
  } else if (id === 'sCompact') { prefs.compact = e.target.checked; persist('prefs', prefs); applyPrefs(); }
  else if (id === 'sCalm') { prefs.calm = e.target.checked; persist('prefs', prefs); applyPrefs(); }
  else if (e.target.closest('#mForm')) { draftM = readMForm(); renderMPrev(); }
  else if (e.target.closest('#uForm')) { draftU = readUForm(); renderUPrev(); }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (!$('#modal').hidden) closeModal();
    else closeNav();
  }
});

/* ================================================================ boot */
const googleBtn = $('#googleBtn');
if (googleBtn) googleBtn.addEventListener('click', () => { doGoogle(); });
const resetBtn = $('#resetBtn');
if (resetBtn) resetBtn.addEventListener('click', () => { doReset(); });

applyPrefs();
renderChrome();
bootAuth();

})();
