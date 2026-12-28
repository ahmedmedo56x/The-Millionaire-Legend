/* The Millionaire Legend — Admin public configuration.
 * No secrets live here. The Firebase web config is public by design.
 */
(function () {
  'use strict';
  window.ADMIN_CONFIG = Object.freeze({
    adminVersion: '2.0.0',
    projectId: 'my-millionaire-legend',
    allowedEmail: 'ahmed.medo56x@gmail.com',
    allowedEmailNormalized: 'ahmed.medo56x@gmail.com',
    bankVersion: '0.8.6',
    currentAppName: '1.0.0',
    currentAppCode: 1,
    bankDir: 'data/questions/',
    bankManifest: 'data/bank-manifest.json',
    functionsRegion: 'europe-west1',
    collections: Object.freeze({
      update: 'config/update',
      maintenance: 'config/maintenance',
      sections: 'config/sections',
      notifications: 'notifications',
      users: 'users',
      bans: 'bans',
      gifts: 'gifts',
      results: 'results',
      audit: 'auditLogs',
      admins: 'admins',
      bankMeta: 'bankMeta/current',
      bankChunks: 'bankQuestions'
    }),
    /* The parts of the game the admin can stop on their own. */
    sectionIds: Object.freeze(['modes', 'gameModes', 'tournament', 'lan', 'encyclopedia', 'settings', 'notifications', 'aiSettings', 'friends']),
    sessionMaxHours: 24,
    pageSize: 25
  });
})();
