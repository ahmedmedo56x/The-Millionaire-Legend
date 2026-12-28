'use strict';

/* The Millionaire Legend — trusted Cloud Functions.
 *
 * These functions are OPTIONAL for the admin panel. The panel and the game
 * use Firestore Security Rules for their core operations, so the project keeps
 * working on the Spark plan. Deploying these functions requires the Blaze plan.
 *
 * Deploy:
 *   cd admin && firebase deploy --only functions
 *
 * Secrets: none. The Admin SDK uses the function's service account at runtime.
 * Never place a service-account JSON in this repository.
 */

const { onCall, onRequest, HttpsError } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const functionsV1 = require('firebase-functions/v1');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getAuth } = require('firebase-admin/auth');
const logger = require('firebase-functions/logger');

initializeApp();
const db = getFirestore();
const auth = getAuth();

const ALLOWED_EMAIL = 'ahmed.medo56x@gmail.com';
const REGION = 'europe-west1';
const CODE_RE = /^[A-Z0-9]{6,32}$/;

function normalizeEmail(value) {
  return String(value == null ? '' : value).trim().toLowerCase();
}


function assertAdmin(request) {
  const token = request.auth && request.auth.token;
  if (!token) throw new HttpsError('unauthenticated', 'Authentication required.');
  if (normalizeEmail(token.email) !== ALLOWED_EMAIL) {
    throw new HttpsError('permission-denied', 'This account is not the allowed administrator.');
  }
  if (token.email_verified !== true) {
    throw new HttpsError('failed-precondition', 'The administrator email must be verified.');
  }
  return token;
}

/* Sets the admin custom claim for the single allowed account.
 * This is the only account that can call it, and it can only grant `admin`.
 * Firestore Rules independently require the claim plus the exact verified email.
 */
exports.setAdminClaim = onCall({ region: REGION, enforceAppCheck: false }, async (request) => {
  const token = assertAdmin(request);
  const uid = request.auth.uid;

  // Basic anti-repeat protection: at most once per minute per uid.
  const rateRef = db.doc(`rateLimits/${uid}`);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(rateRef);
    const now = Date.now();
    const last = snap.exists && snap.data().lastClaimAt ? snap.data().lastClaimAt.toMillis() : 0;
    if (now - last < 60 * 1000) {
      throw new HttpsError('resource-exhausted', 'Please wait before retrying.');
    }
    tx.set(rateRef, { lastClaimAt: FieldValue.serverTimestamp() }, { merge: true });
  });

  await auth.setCustomUserClaims(uid, { admin: true, role: 'owner' });
  await db.collection('auditLogs').add({
    schema: 1,
    action: 'admin.claim.set',
    targetType: 'admin',
    targetId: uid,
    details: 'Custom claim admin=true set by trusted function',
    actorUid: uid,
    actorEmail: normalizeEmail(token.email),
    ts: FieldValue.serverTimestamp()
  });
  logger.info('admin claim set', { uid });
  return { ok: true, admin: true };
});

exports.health = onRequest({ region: REGION, cors: false }, (req, res) => {
  res.status(200).json({ ok: true, service: 'millionaire-legend-functions', at: new Date().toISOString() });
});

/* Best-effort cleanup when a player account is deleted from Firebase Auth.
 * Firestore rules never allow a client to delete these documents.
 * Uses the v1 auth trigger because background Auth triggers are still v1-only. */
exports.onPlayerDeleted = functionsV1.region(REGION).auth.user().onDelete(async (user) => {
  const uid = user.uid;
  const batch = db.batch();
  batch.delete(db.doc(`users/${uid}`));
  batch.delete(db.doc(`bans/${uid}`));
  await batch.commit().catch((error) => logger.warn('cleanup batch failed', { uid, error: error.message }));

  const results = await db.collection('results').where('uid', '==', uid).limit(400).get().catch(() => null);
  if (results && !results.empty) {
    const b = db.batch();
    results.docs.forEach((doc) => b.delete(doc.ref));
    await b.commit().catch((error) => logger.warn('result cleanup failed', { uid, error: error.message }));
  }
  logger.info('player cleaned up', { uid });
});

/* Expire the remote notifications. Runs daily at 03:17 UTC. */
exports.expireContent = onSchedule({ region: REGION, schedule: '17 3 * * *', timeZone: 'UTC' }, async () => {
  const now = new Date();
  const expiredNotifications = await db.collection('notifications')
    .where('active', '==', true)
    .where('expiresAt', '<=', now)
    .limit(400)
    .get();

  const batch = db.batch();
  expiredNotifications.docs.forEach((doc) => batch.update(doc.ref, { active: false, updatedAt: FieldValue.serverTimestamp() }));
  await batch.commit();
  logger.info('expired content', { notifications: expiredNotifications.size });
});
