/* The Millionaire Legend — public cloud configuration (game side).
 *
 * The Firebase web config below is a public client identifier, not a secret.
 * No service-account key, OAuth client secret, admin password or private token
 * belongs in this file or anywhere under www/.
 *
 * Remote documents used by the game:
 *   config/update          public latest/minimum app version
 *   config/maintenance     public maintenance message/link
 *   notifications/{id}     public active notifications
 *   users/{uid}            player's own profile and aggregate stats
 *   results/{id}           player's own match results
 *   bans/{uid}             player's own restriction (read-only for the player)
 *   gifts/{id}             player's own gifts (read-only for the player)
 *   config/sections         the per-section control (frozen / paused parts)
 *   playerIds/{id}         the reserved player id (7-12 digits, unique)
 *   bankMeta/current       the published question bank (manifest)
 *   bankQuestions/{id}     the published question bank (chunks)
 */
(function () {
  'use strict';
  window.ML_CLOUD_CONFIG = Object.freeze({
    schema: 1,
    firebase: Object.freeze({
      apiKey: 'AIzaSyDfiEzArHw6omi-QwHekhGgBnZo8iC40vo',
      authDomain: 'my-millionaire-legend.firebaseapp.com',
      projectId: 'my-millionaire-legend',
      storageBucket: 'my-millionaire-legend.firebasestorage.app',
      messagingSenderId: '195086590525',
      appId: '1:195086590525:web:6df6bd921492c4cdb3c054'
    }),
    appVersionName: '1.0.0',
    appVersionCode: 1,
    pollMs: 5 * 60 * 1000,
    maxQueue: 100,
    collections: Object.freeze({
      update: 'config/update',
      maintenance: 'config/maintenance',
      notifications: 'notifications',
      users: 'users',
      results: 'results',
      bans: 'bans',
      gifts: 'gifts',
      sections: 'config/sections',
      playerIds: 'playerIds',
      bankMeta: 'bankMeta/current',
      bankChunks: 'bankQuestions'
    })
  });
})();
