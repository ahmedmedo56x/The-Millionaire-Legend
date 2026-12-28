/* The Millionaire Legend — Admin Cloud layer.
 * Firebase Auth + Firestore + aggregation/health helpers.
 * Security rule: the client never decides that a user is an admin. The
 * custom claim `admin === true` is issued by a trusted backend and is checked
 * here only as a UX gate; Firestore Security Rules enforce it again.
 */
(function () {
  'use strict';
  const CFG = window.ADMIN_CONFIG;
  const FBC = window.FIREBASE_CONFIG;
  if (!CFG || !FBC) return;

  const listeners = new Set();
  const SESSION_KEY = 'mla.admin.session';
  const SESSION_MAX_MS = 24 * 60 * 60 * 1000;

  /* ---------------------------------------------------------------- session
   * The panel session lasts up to 24 hours and survives a page refresh.
   * Only a start timestamp is stored (never a token, password or secret),
   * so the Firebase SDK stays the single owner of the auth credential.
   *
   * The 24-hour window starts at the FIRST sign-in and is not extended by a
   * refresh or by in-site navigation. */
  function sessionStatus() {
    let raw = null;
    try { raw = window.localStorage.getItem(SESSION_KEY); } catch (_) { raw = null; }
    if (!raw) return { exists: false, startedAt: 0, expired: false };
    let s = null;
    try { s = JSON.parse(raw); } catch (_) { s = null; }
    if (!s || typeof s.startedAt !== 'number') {
      clearSession();
      return { exists: false, startedAt: 0, expired: false };
    }
    if (Date.now() - s.startedAt > SESSION_MAX_MS) {
      clearSession();
      return { exists: true, startedAt: s.startedAt, expired: true };
    }
    return { exists: true, startedAt: s.startedAt, expired: false };
  }
  function writeSession() {
    try {
      window.localStorage.setItem(SESSION_KEY, JSON.stringify({ startedAt: Date.now() }));
      return true;
    } catch (_) { return false; }
  }
  function clearSession() {
    try { window.localStorage.removeItem(SESSION_KEY); } catch (_) { /* ignore */ }
  }
  function sessionExpired() {
    return sessionStatus().expired;
  }
  function sessionInfo() {
    const s = sessionStatus();
    return {
      startedAt: s.startedAt,
      expiresAt: s.startedAt ? s.startedAt + SESSION_MAX_MS : 0,
      maxHours: Math.round(SESSION_MAX_MS / 3600000),
      expired: s.expired
    };
  }
  const state = {
    ready: false,
    pending: false,
    user: null,
    claims: null,
    admin: false,
    error: null,
    lastError: null,
    initializedAt: null,
    providers: []
  };
  let app = null;
  let auth = null;
  let db = null;

  const now = () => Date.now();

  function emit() {
    const snap = {
      ...state,
      providers: state.providers.slice(),
      user: state.user ? {
        uid: state.user.uid,
        email: state.user.email,
        displayName: state.user.displayName || '',
        photoURL: state.user.photoURL || '',
        emailVerified: !!state.user.emailVerified,
        metadata: state.user.metadata
      } : null
    };
    listeners.forEach((fn) => {
      try { fn(snap); } catch (_) { /* listener must never break auth */ }
    });
  }

  function onChange(fn) {
    listeners.add(fn);
    if (state.ready) {
      fn({
        ...state,
        providers: state.providers.slice(),
        user: state.user ? {
          uid: state.user.uid,
          email: state.user.email,
          displayName: state.user.displayName || '',
          photoURL: state.user.photoURL || '',
          emailVerified: !!state.user.emailVerified,
          metadata: state.user.metadata
        } : null
      });
    }
    return () => listeners.delete(fn);
  }
  function normalizeEmail(value) {
    return String(value == null ? '' : value).trim().toLowerCase();
  }

  function friendlyError(error) {
    const code = String((error && (error.code || error.message)) || 'unknown');
    if (/checksum mismatch/i.test(String(error && error.message))) {
      return 'فشل التحقق من بصمة ملفات بنك الأسئلة. لم تُحمَّل بيانات غير موثوقة.';
    }
    const map = {
      'auth/invalid-email': 'البريد الإلكتروني غير صالح.',
      'auth/user-disabled': 'تم تعطيل هذا الحساب.',
      'auth/user-not-found': 'بيانات الدخول غير صحيحة.',
      'auth/wrong-password': 'بيانات الدخول غير صحيحة.',
      'auth/invalid-credential': 'بيانات الدخول غير صحيحة.',
      'auth/invalid-login-credentials': 'بيانات الدخول غير صحيحة.',
      'auth/too-many-requests': 'محاولات كثيرة. انتظر قليلًا ثم أعد المحاولة.',
      'auth/network-request-failed': 'تعذّر الاتصال بالشبكة. تحقق من الإنترنت.',
      'auth/popup-closed-by-user': 'أُغلقت نافذة تسجيل الدخول قبل إكمالها.',
      'auth/popup-blocked': 'المتصفح منع نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة ثم أعد المحاولة.',
      'auth/unauthorized-domain': 'النطاق الحالي غير مصرح به في Firebase Authentication.',
      'auth/account-exists-with-different-credential': 'هذا البريد مسجل بطريقة دخول أخرى. سجّل بالبريد وكلمة المرور ثم اربط Google من الإعدادات.',
      'auth/provider-already-linked': 'حساب Google مرتبط بالفعل.',
      'auth/requires-recent-login': 'أعد تسجيل الدخول ثم حاول مرة أخرى.',
      'auth/operation-not-allowed': 'طريقة الدخول هذه غير مفعّلة في Firebase.',
      'permission-denied': 'ليس لديك صلاحية لتنفيذ هذه العملية.',
      'unavailable': 'خدمة Firestore غير متاحة مؤقتًا.',
      'failed-precondition': 'تحتاج العملية إلى فهرس Firestore أو شرط إضافي.',
      'not-found': 'العنصر المطلوب غير موجود.',
      'auth/admin-restricted-operation': 'إنشاء الحسابات من الواجهة غير مسموح.',
      'auth/email-already-in-use': 'هذا البريد مستخدم بالفعل.',
      'auth/weak-password': 'كلمة المرور ضعيفة.',
      'admin/claim-missing': 'هذا الحساب لا يملك صلاحية Admin. لم يُمنح أي وصول.',
      'admin/email-mismatch': 'هذا الحساب ليس الحساب الإداري المسموح.',
      'admin/email-unverified': 'يجب التحقق من البريد الإلكتروني أولًا.',
      'admin/session-expired': 'انتهت مدة الجلسة (24 ساعة). سجّل الدخول من جديد.',
      'admin/rule-mismatch': 'البيانات لا تطابق شروط قواعد Firestore. راجع الحقول المميزة.',
      'admin/invalid-code-format': 'صيغة الكود غير صحيحة. يجب أن يكون 6 خانات بحروف إنجليزية وأرقام فقط.',
      'admin/duplicate-codes': 'يوجد كود مكرر في القائمة.',
      'admin/no-codes': 'لم يتم إدخال أي كود صالح.',
      'admin/not-configured': 'لم تُهيأ خدمة Firebase بعد.'
    };
    if (map[code]) return map[code];
    if (/network|offline|failed to fetch/i.test(String(error && error.message))) return 'تعذّر الاتصال بالخادم. تحقق من الإنترنت.';
    return 'حدث خطأ غير متوقع. حاول مرة أخرى.';
  }

  function requireFirebase() {
    if (!window.firebase) throw Object.assign(new Error('firebase SDK not loaded'), { code: 'admin/not-configured' });
    if (!app || !auth || !db) throw Object.assign(new Error('cloud not initialized'), { code: 'admin/not-configured' });
  }

  function init() {
    if (state.initializedAt) return;
    state.initializedAt = now();
    if (!window.firebase) {
      state.ready = true;
      state.error = 'admin/not-configured';
      emit();
      return;
    }
    try {
      app = window.firebase.apps && window.firebase.apps.length ? window.firebase.app() : window.firebase.initializeApp(FBC);
      auth = window.firebase.auth();
      db = window.firebase.firestore();
      try { db.settings({ ignoreUndefinedProperties: true }); } catch (_) { /* already configured */ }
      auth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL)
        .then(() => {
          /* The session is persisted by the Firebase SDK (token only — never
             a password), so a page refresh or in-site navigation does not end
             it. The hard 24-hour limit is enforced by the panel. */
          auth.onAuthStateChanged(handleUser);
        })
        .catch((error) => {
          state.ready = true;
          state.error = 'admin/not-configured';
          state.lastError = friendlyError(error);
          emit();
        });
    } catch (error) {
      state.ready = true;
      state.error = 'admin/not-configured';
      state.lastError = friendlyError(error);
      emit();
    }
  }

  async function handleUser(user) {
    if (!user) {
      state.user = null;
      state.claims = null;
      state.admin = false;
      state.pending = false;
      state.providers = [];
      state.ready = true;
      /* Keep a rejection message set by handleUser(); an explicit signOut()
         clears it. Clearing it here would race with the wrong-account path. */
      emit();
      return;
    }
    state.pending = true;
    state.admin = false;
    state.error = null;
    state.lastError = null;
    emit();
    try {
      /* A session that is older than 24 hours is ended, even if the SDK still
       * holds a valid token. A session that does not exist yet is a fresh
       * sign-in: its 24-hour window starts now. */
      const session = sessionStatus();
      if (session.expired) {
        await auth.signOut();
        clearSession();
        state.error = 'admin/session-expired';
        return;
      }
      const token = await user.getIdTokenResult(true);
      const claims = token.claims || {};
      const email = normalizeEmail(user.email);
      if (email !== CFG.allowedEmailNormalized) {
        await auth.signOut();
        clearSession();
        state.error = 'admin/email-mismatch';
        return;
      }
      if (!user.emailVerified) {
        await auth.signOut();
        clearSession();
        state.error = 'admin/email-unverified';
        return;
      }
      if (claims.admin !== true) {
        await auth.signOut();
        clearSession();
        state.error = 'admin/claim-missing';
        return;
      }
      /* The 24-hour window starts at the first sign-in and is NOT extended
       * by a refresh or by in-site navigation. */
      if (!session.exists) writeSession();
      state.user = user;
      state.claims = claims;
      state.admin = true;
      state.providers = (user.providerData || []).map((p) => p.providerId).filter(Boolean);
      state.error = null;
    } catch (error) {
      state.lastError = friendlyError(error);
      state.error = 'admin/auth-failed';
      try { await auth.signOut(); } catch (_) { /* ignore */ }
    } finally {
      state.pending = false;
      state.ready = true;
      emit();
    }
  }

  async function signInGoogle() {
    requireFirebase();
    state.pending = true;
    state.error = null;
    emit();
    try {
      const provider = new window.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      await auth.signInWithPopup(provider);
    } catch (error) {
      state.pending = false;
      state.error = 'admin/sign-in-failed';
      state.lastError = friendlyError(error);
      emit();
      throw error;
    }
  }

  async function signInEmail(email, password) {
    requireFirebase();
    state.pending = true;
    state.error = null;
    emit();
    try {
      await auth.signInWithEmailAndPassword(String(email || '').trim(), String(password || ''));
    } catch (error) {
      state.pending = false;
      state.error = 'admin/sign-in-failed';
      state.lastError = friendlyError(error);
      emit();
      throw error;
    }
  }

  async function resetPassword(email) {
    requireFirebase();
    const target = normalizeEmail(email) || CFG.allowedEmailNormalized;
    if (target !== CFG.allowedEmailNormalized) throw Object.assign(new Error('email mismatch'), { code: 'admin/email-mismatch' });
    await auth.sendPasswordResetEmail(CFG.allowedEmail);
  }

  async function linkGoogle() {
    requireFirebase();
    if (!auth.currentUser) throw Object.assign(new Error('not signed in'), { code: 'auth/requires-recent-login' });
    const provider = new window.firebase.auth.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    await auth.currentUser.linkWithPopup(provider);
    await auth.currentUser.getIdTokenResult(true);
  }

  async function signOut() {
    if (!auth) return;
    clearSession();
    try { await auth.signOut(); } finally {
      state.user = null;
      state.claims = null;
      state.admin = false;
      state.pending = false;
      state.providers = [];
      state.error = null;
      state.lastError = null;
      emit();
    }
  }

  async function refreshClaims() {
    if (!auth || !auth.currentUser) return null;
    const user = auth.currentUser;
    const token = await user.getIdTokenResult(true);
    const claims = token.claims || {};
    const email = normalizeEmail(user.email);
    if (email !== CFG.allowedEmailNormalized) {
      await auth.signOut();
      state.error = 'admin/email-mismatch';
      state.lastError = friendlyError({ code: state.error });
      emit();
      return null;
    }
    if (!user.emailVerified) {
      await auth.signOut();
      state.error = 'admin/email-unverified';
      state.lastError = friendlyError({ code: state.error });
      emit();
      return null;
    }
    if (claims.admin !== true) {
      await auth.signOut();
      state.error = 'admin/claim-missing';
      state.lastError = friendlyError({ code: state.error });
      emit();
      return null;
    }
    state.user = user;
    state.claims = claims;
    state.admin = true;
    state.providers = (user.providerData || []).map((p) => p.providerId).filter(Boolean);
    state.error = null;
    state.lastError = null;
    emit();
    return state.claims;
  }

  function fs() {
    requireFirebase();
    return db;
  }
  const ts = () => window.firebase.firestore.FieldValue.serverTimestamp();
  const Timestamp = (v) => window.firebase.firestore.Timestamp.fromDate(v instanceof Date ? v : new Date(v));

  async function getDoc(path, opts) {
    /* The policy documents are read straight from the server: the admin must
     * never act on a cached "maintenance off" or on a stale update record. */
    const snap = await fs().doc(path).get(opts || undefined);
    return snap.exists ? { ...snap.data(), id: snap.id } : null;
  }

  async function queryDocs(collection, opts) {
    const o = opts || {};
    let q = fs().collection(collection);
    (o.where || []).forEach((w) => { q = q.where(w[0], w[1], w[2]); });
    (o.orderBy || []).forEach((o2) => { q = q.orderBy(o2[0], o2[1] || 'asc'); });
    if (o.limit) q = q.limit(o.limit);
    const snap = await q.get();
    return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
  }

  async function getUpdate() { return getDoc(CFG.collections.update, { source: 'server' }); }
  async function getMaintenance() { return getDoc(CFG.collections.maintenance, { source: 'server' }); }
  async function getBankMeta() { return getDoc(CFG.collections.bankMeta); }
  async function getAdminDoc(uid) { return getDoc(CFG.collections.admins + '/' + uid); }
  async function getUser(uid) { return getDoc(CFG.collections.users + '/' + uid); }

  function auditData(action, targetType, targetId, details) {
    return {
      schema: 1,
      action: String(action || '').slice(0, 60),
      targetType: String(targetType || '').slice(0, 40),
      targetId: String(targetId || '').slice(0, 120),
      details: String(details || '').slice(0, 500),
      actorUid: state.user ? state.user.uid : '',
      actorEmail: state.user ? normalizeEmail(state.user.email) : '',
      ts: ts()
    };
  }

  function auditRef() {
    return fs().collection(CFG.collections.audit).doc();
  }

  async function commitBatch(ops) {
    const batch = fs().batch();
    (ops || []).forEach((op) => {
      if (!op) return;
      if (op.type === 'set') batch.set(fs().doc(op.path), op.data, op.options || {});
      else if (op.type === 'update') batch.update(fs().doc(op.path), op.data);
      else if (op.type === 'delete') batch.delete(fs().doc(op.path));
      else if (op.type === 'setRef') batch.set(op.ref, op.data, op.options || {});
      else if (op.type === 'deleteRef') batch.delete(op.ref);
      else throw new Error('unknown batch op');
    });
    await batch.commit();
  }

  /** Writes only the audit entry (the operation itself is already done). */
  async function writeAuditOnly(action, targetType, targetId, details) {
    const ref = auditRef();
    await commitBatch([{ type: 'set', ref, data: auditData(action, targetType, targetId, details) }]);
    return ref.id;
  }
  async function writeWithAudit(op, action, targetType, targetId, details) {
    const ref = auditRef();
    await commitBatch([op, { type: 'setRef', ref, data: auditData(action, targetType, targetId, details) }]);
    return ref.id;
  }

  async function saveUpdate(record) {
    if (!record || !record.latest) throw new Error('invalid update record');
    const data = {
      schema: 1,
      available: record.available !== false,
      current: record.current,
      latest: record.latest,
      minSupported: record.minSupported,
      mandatory: !!record.mandatory,
      apkUrl: String(record.apkUrl || ''),
      description: String(record.description || ''),
      releaseNotes: Array.isArray(record.releaseNotes) ? record.releaseNotes : [],
      publishedAt: ts(),
      updatedAt: ts(),
      updatedBy: state.user ? state.user.uid : ''
    };
    /* Preflight against the Firestore rule contract. The rules are the
     * authority; this catches every clause they would reject BEFORE the
     * write, so the panel shows a precise field error instead of an opaque
     * "permission-denied" from the server. */
    const core = window.AdminCore;
    if (core && typeof core.validateUpdateAgainstRules === 'function') {
      const problems = core.validateUpdateAgainstRules(data);
      const fields = Object.keys(problems);
      if (fields.length) {
        const err = new Error('update payload rejected by the Firestore rules');
        err.code = 'admin/rule-mismatch';
        err.fields = problems;
        throw err;
      }
    }
    await writeWithAudit({ type: 'set', path: CFG.collections.update, data }, 'update.publish', 'config', 'update', record.latest.name + ' (' + record.latest.code + ')');
    return data;
  }

  async function withdrawUpdate(record) {
    if (!record) throw new Error('missing update record');
    const { id: _ignored, ...clean } = record;
    const data = {
      ...clean,
      available: false,
      updatedAt: ts(),
      updatedBy: state.user ? state.user.uid : ''
    };
    await writeWithAudit({ type: 'set', path: CFG.collections.update, data }, 'update.withdraw', 'config', 'update', String(record.latest && record.latest.name || ''));
  }

  async function saveMaintenance(payload) {
    const data = {
      schema: 1,
      enabled: !!payload.enabled,
      message: String(payload.message || ''),
      link: String(payload.link || ''),
      linkLabel: String(payload.linkLabel || ''),
      updatedAt: ts(),
      updatedBy: state.user ? state.user.uid : ''
    };
    await writeWithAudit({ type: 'set', path: CFG.collections.maintenance, data }, 'maintenance.save', 'config', 'maintenance', data.enabled ? 'enabled' : 'disabled');
    return data;
  }

  /* The question bank is published in chunks: one Firestore document per
   * 200 questions keeps every document far below the 1 MiB limit while the
   * manifest points at the whole set. */
  const BANK_CHUNK_SIZE = 200;
  function chunkQuestions(questions) {
    const list = Array.isArray(questions) ? questions : [];
    const chunks = [];
    for (let i = 0; i < list.length; i += BANK_CHUNK_SIZE) {
      const part = list.slice(i, i + BANK_CHUNK_SIZE);
      chunks.push({ id: 'chunk-' + String(chunks.length + 1).padStart(3, '0'), index: chunks.length, questions: part });
    }
    return chunks;
  }
  /** Writes the changed chunks and then the manifest. The manifest is written
   * last, so the game never sees a half published bank. */
  async function publishBank(questions, meta) {
    const chunks = chunkQuestions(questions);
    const core = window.AdminCore;
    const payload = [];
    for (let i = 0; i < chunks.length; i += 1) {
      const chunk = chunks[i];
      const record = {
        schema: 1,
        index: chunk.index,
        count: chunk.questions.length,
        questions: chunk.questions,
        updatedAt: ts(),
        updatedBy: state.user ? state.user.uid : ''
      };
      payload.push({ path: CFG.collections.bankChunks + '/' + chunk.id, data: record, id: chunk.id, count: chunk.questions.length });
    }
    /* Remove the chunks that are no longer needed. */
    let existing = [];
    try { existing = await queryDocs(CFG.collections.bankChunks, { limit: 100 }); } catch (_) { existing = []; }
    const keep = new Set(chunks.map((c) => c.id));
    const stale = existing.filter((d) => !keep.has(d.id)).map((d) => d.id);
    const manifest = {
      schema: 1,
      bankVersion: String((meta && meta.bankVersion) || ''),
      total: questions.length,
      sha256: String((meta && meta.sha256) || ''),
      categories: (meta && Array.isArray(meta.categories)) ? meta.categories : [],
      difficulties: (meta && Array.isArray(meta.difficulties)) ? meta.difficulties : [],
      files: [],
      chunks: payload.map((p) => ({ id: p.id, count: p.count })),
      source: 'firestore',
      generatedAt: String((meta && meta.generatedAt) || new Date().toISOString()),
      updatedAt: ts(),
      updatedBy: state.user ? state.user.uid : ''
    };
    await commitBatch(payload.map((p) => ({ type: 'set', path: p.path, data: p.data }))
      .concat(stale.map((id) => ({ type: 'delete', path: CFG.collections.bankChunks + '/' + id })))
      .concat([{ type: 'set', path: CFG.collections.bankMeta, data: manifest }]));
    await writeAuditOnly('bank.publish', 'bank', 'current', questions.length + ' questions');
    return manifest;
  }
  /** Reads the published bank (chunks + manifest). */
  async function loadPublishedBank() {
    const meta = await getDoc(CFG.collections.bankMeta, { source: 'server' });
    if (!meta || meta.source !== 'firestore') return null;
    const chunks = Array.isArray(meta.chunks) ? meta.chunks : [];
    const questions = [];
    for (let i = 0; i < chunks.length; i += 1) {
      const id = String((chunks[i] && chunks[i].id) || '');
      if (!id) continue;
      const doc = await getDoc(CFG.collections.bankChunks + '/' + id, { source: 'server' });
      if (!doc || !Array.isArray(doc.questions)) continue;
      questions.push(...doc.questions);
    }
    return { meta, questions };
  }

  /* The per-section control: which parts of the game the admin stopped. */
  async function getSections() {
    return getDoc(CFG.collections.sections, { source: 'server' });
  }
  async function saveSections(sections) {
    const map = {};
    const core = window.AdminCore;
    const allowed = core && Array.isArray(core.SECTION_IDS) ? core.SECTION_IDS : [];
    allowed.forEach((id) => {
      const v = String((sections && sections[id]) || 'active');
      map[id] = (v === 'frozen' || v === 'paused') ? v : 'active';
    });
    const data = {
      schema: 1,
      sections: map,
      updatedAt: ts(),
      updatedBy: state.user ? state.user.uid : ''
    };
    await writeWithAudit({ type: 'set', path: CFG.collections.sections, data }, 'sections.save', 'config', 'sections', Object.keys(map).filter((k) => map[k] !== 'active').join(', ') || 'all active');
    return data;
  }

  async function saveBankMeta(manifest) {
    const data = {
      schema: 1,
      bankVersion: String(manifest.bankVersion || ''),
      total: Number(manifest.total) || 0,
      sha256: String(manifest.sha256 || ''),
      categories: Array.isArray(manifest.categories) ? manifest.categories : [],
      difficulties: Array.isArray(manifest.difficulties) ? manifest.difficulties : [],
      files: (manifest.files || []).map((f) => ({ file: f.file, count: f.count, sha256: f.sha256 })),
      generatedAt: String(manifest.generatedAt || ''),
      updatedAt: ts(),
      updatedBy: state.user ? state.user.uid : ''
    };
    await writeWithAudit({ type: 'set', path: CFG.collections.bankMeta, data }, 'bank.meta.publish', 'bank', 'current', String(data.total) + ' questions');
    return data;
  }

  async function listNotifications(limit) {
    /* The order is explicit: priority first, then the sending time. */
    try {
      return await queryDocs(CFG.collections.notifications, { orderBy: [['priority', 'desc'], ['publishedAt', 'desc']], limit: limit || 100 });
    } catch (_) {
      return queryDocs(CFG.collections.notifications, { orderBy: [['publishedAt', 'desc']], limit: limit || 100 });
    }
  }

  async function saveNotification(payload, id) {
    const base = {
      schema: 1,
      title: String(payload.title || ''),
      body: String(payload.body || ''),
      titleEn: String(payload.titleEn || ''),
      bodyEn: String(payload.bodyEn || ''),
      priority: Math.max(0, Math.min(100, Number(payload.priority) || 0)),
      kind: String(payload.kind || 'info'),
      audience: payload.audience === 'uid' ? 'uid' : 'all',
      targetUid: payload.audience === 'uid' ? String(payload.targetUid || '') : '',
      active: !!payload.active,
      publishedAt: ts(),
      expiresAt: payload.expiresAt ? Timestamp(payload.expiresAt) : null,
      updatedAt: ts(),
      updatedBy: state.user ? state.user.uid : ''
    };
    let ref;
    let data = base;
    if (id) {
      const prev = await getDoc(CFG.collections.notifications + '/' + id);
      if (!prev) throw new Error('missing notification');
      const { id: _ignored, ...clean } = prev;
      /* Full replacement: rules validate the complete resulting document and
         createdAt/createdBy remain immutable. A merge would hide those fields
         from request.resource.data and fail the immutable check. */
      data = { ...clean, ...base, createdAt: clean.createdAt, createdBy: clean.createdBy };
      ref = fs().doc(CFG.collections.notifications + '/' + id);
    } else {
      ref = fs().collection(CFG.collections.notifications).doc();
      data.createdAt = ts();
      data.createdBy = state.user ? state.user.uid : '';
    }
    const op = { type: 'set', path: ref.path, data };
    await writeWithAudit(op, id ? 'notification.update' : 'notification.publish', 'notification', ref.id, data.title);
    return ref.id;
  }

  async function deleteNotification(id) {
    await writeWithAudit({ type: 'delete', path: CFG.collections.notifications + '/' + id }, 'notification.delete', 'notification', id, '');
  }

  async function listUsers(limit) {
    try {
      return await queryDocs(CFG.collections.users, { orderBy: [['lastSeenAt', 'desc']], limit: limit || 200 });
    } catch (_) {
      return queryDocs(CFG.collections.users, { limit: limit || 200 });
    }
  }

  async function listBans(limit) {
    try {
      return await queryDocs(CFG.collections.bans, { orderBy: [['updatedAt', 'desc']], limit: limit || 200 });
    } catch (_) {
      return queryDocs(CFG.collections.bans, { limit: limit || 200 });
    }
  }

  async function banUser(uid, reason, expiresAt) {
    const prev = await getDoc(CFG.collections.bans + '/' + uid);
    const base = {
      schema: 1,
      uid,
      active: true,
      reason: String(reason || ''),
      expiresAt: expiresAt ? Timestamp(expiresAt) : null,
      updatedAt: ts(),
      updatedBy: state.user ? state.user.uid : ''
    };
    let data = base;
    if (prev) {
      const { id: _ignored, ...clean } = prev;
      data = { ...clean, ...base, createdAt: clean.createdAt, createdBy: clean.createdBy };
    } else {
      data.createdAt = ts();
      data.createdBy = state.user ? state.user.uid : '';
    }
    await writeWithAudit({ type: 'set', path: CFG.collections.bans + '/' + uid, data }, 'user.ban', 'user', uid, data.reason);
    return data;
  }

  async function unbanUser(uid) {
    const prev = await getDoc(CFG.collections.bans + '/' + uid);
    if (!prev) return null;
    const { id: _ignored, ...clean } = prev;
    const next = { ...clean, active: false, updatedAt: ts(), updatedBy: state.user ? state.user.uid : '' };
    await writeWithAudit({ type: 'set', path: CFG.collections.bans + '/' + uid, data: next }, 'user.unban', 'user', uid, '');
    return next;
  }

  async function listGifts(limit) {
    try {
      return await queryDocs(CFG.collections.gifts, { orderBy: [['createdAt', 'desc']], limit: limit || 200 });
    } catch (_) {
      return queryDocs(CFG.collections.gifts, { limit: limit || 200 });
    }
  }

  async function createGift(payload) {
    const ref = fs().collection(CFG.collections.gifts).doc();
    const data = {
      schema: 1,
      uid: String(payload.uid || ''),
      title: String(payload.title || ''),
      message: String(payload.message || ''),
      active: true,
      expiresAt: payload.expiresAt ? Timestamp(payload.expiresAt) : null,
      createdAt: ts(),
      createdBy: state.user ? state.user.uid : ''
    };
    await writeWithAudit({ type: 'set', path: ref.path, data }, 'gift.create', 'user', data.uid, data.title);
    return ref.id;
  }

  async function deleteGift(id) {
    await writeWithAudit({ type: 'delete', path: CFG.collections.gifts + '/' + id }, 'gift.delete', 'gift', id, '');
  }

  async function listAudit(limit) {
    try {
      return await queryDocs(CFG.collections.audit, { orderBy: [['ts', 'desc']], limit: limit || 100 });
    } catch (_) {
      return queryDocs(CFG.collections.audit, { limit: limit || 100 });
    }
  }

  /* ------------------------------------------------------------------ counts (REST aggregation, scalable) */
  function valueOf(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'string') return { stringValue: v };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (v instanceof Date) return { timestampValue: v.toISOString() };
    if (v && typeof v.toDate === 'function') return { timestampValue: v.toDate().toISOString() };
    if (v && v.__timestamp === true) return { timestampValue: new Date(v.value).toISOString() };
    throw new Error('unsupported filter value');
  }

  const REST_OPS = {
    '==': 'EQUAL',
    '!=': 'NOT_EQUAL',
    '>': 'GREATER_THAN',
    '>=': 'GREATER_THAN_OR_EQUAL',
    '<': 'LESS_THAN',
    '<=': 'LESS_THAN_OR_EQUAL',
    'array-contains': 'ARRAY_CONTAINS',
    'in': 'IN',
    'not-in': 'NOT_IN'
  };

  function fieldFilter(filter) {
    const op = REST_OPS[String(filter[1])];
    if (!op) throw new Error('unsupported filter operator: ' + filter[1]);
    return { fieldFilter: { field: { fieldPath: String(filter[0]) }, op, value: valueOf(filter[2]) } };
  }

  async function countCollection(collection, filters) {
    requireFirebase();
    if (!auth.currentUser) throw Object.assign(new Error('not signed in'), { code: 'auth/requires-recent-login' });
    const token = await auth.currentUser.getIdToken();
    const list = Array.isArray(filters) ? filters.filter(Boolean) : [];
    const structuredQuery = { from: [{ collectionId: String(collection) }] };
    if (list.length === 1) structuredQuery.where = fieldFilter(list[0]);
    else if (list.length > 1) structuredQuery.where = { compositeFilter: { op: 'AND', filters: list.map(fieldFilter) } };
    const body = { structuredAggregationQuery: { structuredQuery, aggregations: [{ count: { upTo: 100000 } }] } };
    const url = 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(CFG.projectId) + '/databases/(default)/documents:runAggregationQuery';
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store'
    });
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) { /* ignore */ }
    if (!res.ok) {
      const msg = json && json.error && json.error.message ? json.error.message : 'aggregation HTTP ' + res.status;
      throw Object.assign(new Error(msg), { code: res.status === 403 ? 'permission-denied' : 'internal' });
    }
    const row = Array.isArray(json) ? json[0] : null;
    const fields = row && row.result && row.result.aggregateFields;
    const c = fields && fields.count;
    if (!c) return 0;
    return Number(c.integerValue != null ? c.integerValue : c.doubleValue != null ? c.doubleValue : 0);
  }

  function daysAgo(n) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - n);
    return d;
  }

  async function dashboardSummary() {
    const calls = {
      users: countCollection(CFG.collections.users),
      results: countCollection(CFG.collections.results),
      bans: countCollection(CFG.collections.bans, [['active', '==', true]]),
      notifications: countCollection(CFG.collections.notifications, [['active', '==', true]]),
      codes: countCollection(CFG.collections.codes, [['active', '==', true]]),
      redeemed: countCollection(CFG.collections.codes, [['redeemedBy', '!=', null]]),
      newUsers7: countCollection(CFG.collections.users, [['createdAt', '>=', daysAgo(7)]]),
      resultsToday: countCollection(CFG.collections.results, [['createdAt', '>=', daysAgo(0)]])
    };
    const out = {};
    for (const [k, p] of Object.entries(calls)) {
      try { out[k] = { ok: true, value: await p }; }
      catch (error) { out[k] = { ok: false, error: friendlyError(error) }; }
    }
    return out;
  }

  async function recentResults(days, limit) {
    const where = [['createdAt', '>=', daysAgo(days)]];
    try {
      return await queryDocs(CFG.collections.results, { where, orderBy: [['createdAt', 'desc']], limit: limit || 1000 });
    } catch (_) {
      return queryDocs(CFG.collections.results, { where, limit: limit || 1000 });
    }
  }

  async function statsSummary() {
    const result = { counts: null, daily: [], recent: [], users: [], errors: [] };
    try { result.counts = await dashboardSummary(); } catch (e) { result.errors.push(friendlyError(e)); }
    const dailyPromises = [];
    for (let i = 6; i >= 0; i--) {
      const start = daysAgo(i);
      const end = daysAgo(i - 1);
      dailyPromises.push(countCollection(CFG.collections.results, [['createdAt', '>=', start], ['createdAt', '<', end]]).then((n) => ({ day: start.toISOString().slice(0, 10), count: n })).catch(() => ({ day: start.toISOString().slice(0, 10), count: null })));
    }
    result.daily = await Promise.all(dailyPromises);
    try { result.recent = await recentResults(30, 1000); } catch (e) { result.errors.push(friendlyError(e)); }
    try { result.users = await listUsers(300); } catch (e) { result.errors.push(friendlyError(e)); }
    const recent = result.recent || [];
    result.totals = {
      games: recent.length,
      wins: recent.filter((r) => r.won === true).length,
      scoreSum: recent.reduce((s, r) => s + (Number(r.score) || 0), 0),
      correctSum: recent.reduce((s, r) => s + (Number(r.correct) || 0), 0),
      questionSum: recent.reduce((s, r) => s + (Number(r.total) || 0), 0)
    };
    const byCat = new Map();
    const byMode = new Map();
    recent.forEach((r) => {
      if (r.category) byCat.set(r.category, (byCat.get(r.category) || 0) + 1);
      if (r.mode) byMode.set(r.mode, (byMode.get(r.mode) || 0) + 1);
    });
    result.byCategory = [...byCat.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    result.byMode = [...byMode.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
    result.topPlayers = (result.users || []).slice().sort((a, b) => ((b.stats && b.stats.bestScore) || 0) - ((a.stats && a.stats.bestScore) || 0)).slice(0, 10);
    return result;
  }

  window.AdminCloud = {
    init, onChange, signInGoogle, signInEmail, resetPassword, linkGoogle, signOut, refreshClaims,
    state: () => ({ ...state }),
    friendlyError,
    getUpdate, getMaintenance, getBankMeta, getAdminDoc, getUser,
    saveUpdate, withdrawUpdate, saveMaintenance, saveBankMeta,
    publishBank, loadPublishedBank, getSections, saveSections,
    listNotifications, saveNotification, deleteNotification,
    listUsers, listBans, banUser, unbanUser,
    listGifts, createGift, deleteGift,
    listAudit,
    dashboardSummary, statsSummary, countCollection, recentResults,
    sessionInfo, sessionExpired,
    Timestamp, serverTimestamp: ts
  };
})();
