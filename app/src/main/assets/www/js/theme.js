/* ==========================================================================
   أسطورة المليون — theme.js
   Applies the saved light/dark appearance before the first paint so there is
   no flash of the other theme on launch. Persists both in WebView storage and
   in native shared preferences so the Android window background matches.
   ========================================================================== */
(() => {
  'use strict';
  const KEY = 'ml_dark_mode';
  const DARK_BG = '#0B0C10';
  const LIGHT_BG = '#F4F2EC';

  function readStored() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw === null ? null : raw === '1';
    } catch (_) {
      return null;
    }
  }

  let dark = readStored();
  if (dark === null) {
    try {
      const host = window.MillionaireHost;
      if (host && typeof host.isDarkTheme === 'function') dark = !!host.isDarkTheme();
    } catch (_) {
      /* browser / test environment without the Android bridge */
    }
  }
  dark = !!dark;

  function apply(next, persist) {
    dark = !!next;
    const root = document.documentElement;
    root.dataset.theme = dark ? 'dark' : 'light';
    root.style.colorScheme = dark ? 'dark' : 'light';

    const scheme = document.querySelector('meta[name="color-scheme"]');
    if (scheme) scheme.setAttribute('content', dark ? 'dark' : 'light');
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.setAttribute('content', dark ? DARK_BG : LIGHT_BG);

    if (persist !== false) {
      try {
        localStorage.setItem(KEY, dark ? '1' : '0');
      } catch (_) {
        /* ignore private-mode errors */
      }
      try {
        const host = window.MillionaireHost;
        if (host && typeof host.setTheme === 'function') host.setTheme(dark);
      } catch (_) {
        /* bridge optional */
      }
    }
    document.dispatchEvent(new CustomEvent('ml:theme', { detail: { dark } }));
  }

  apply(dark, false);

  const ML = (window.ML = window.ML || {});
  ML.theme = {
    isDark: () => dark,
    set: (on) => apply(on, true),
    apply,
  };
})();
