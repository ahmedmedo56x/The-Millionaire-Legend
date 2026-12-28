/* ==========================================================================
   أسطورة المليون — navigation.js
   Screen stack, modal, toast, screen flash and the Android back-button bridge
   (window.__onBack / __onPause / __onResume).
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.prototype.slice.call(root.querySelectorAll(selector));

  let current = 'home';
  const stack = [];
  let toastTimer = null;

  const nav = {
    current: () => current,
    show,
    back,
    returnTo,
    home,
    toast,
    modal,
    modalHTML,
    closeModal,
    isModalOpen,
    flashScreen,
    exitApp,
    formatMoney,
  };

  function show(id, push = true) {
    const target = document.getElementById(id);
    if (!target) return false;
    /* A banned account cannot open any screen. */
    if (ML.cloud && typeof ML.cloud.isBanned === 'function' && ML.cloud.isBanned()) {
      return false;
    }
    /* A section the admin stopped cannot be opened from any path. */
    if (ML.cloud && typeof ML.cloud.isSectionBlocked === 'function' && ML.cloud.isSectionBlocked(id)) {
      toast('هذا القسم تحت الصيانة حاليًا');
      return false;
    }
    if (id === current) {
      target.classList.add('active');
      return true;
    }
    if (ML.audio && typeof ML.audio.stopAllSfx === 'function') ML.audio.stopAllSfx();
    if (push) stack.push(current);
    $$('.screen').forEach((screen) => screen.classList.toggle('active', screen.id === id));
    current = id;
    document.body.dataset.screen = id;
    try {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (_) {
      window.scrollTo(0, 0);
    }
    document.dispatchEvent(new CustomEvent('ml:screen', { detail: { id, previous: stack[stack.length - 1] } }));
    return true;
  }

  /** Replaces the whole back stack with one destination. */
  function returnTo(id) {
    stack.length = 0;
    return show(id, false);
  }

  function back() {
    if (isModalOpen()) {
      closeModal();
      return true;
    }
    if (current === 'game' && ML.game && ML.game.isActive()) {
      ML.game.requestQuit();
      return true;
    }
    if (current === 'auctionResult') { nav.show('home'); return true; }
    if (current === 'auctionPlay' && ML.auction) {
      ML.auction.back();
      return true;
    }
    if ((current === 'lanGame' || current === 'lanResult') && ML.lanMatch) {
      if (ML.lanMatch.handleBack()) return true;
    }
    if (current === 'lan' && ML.settingsUI && ML.settingsUI.handleLanBack) {
      if (ML.settingsUI.handleLanBack()) return true;
    }
    if (stack.length) {
      const id = stack.pop();
      show(id, false);
      return true;
    }
    if (current !== 'home') {
      show('home', false);
      return true;
    }
    return false;
  }

  function home() {
    stack.length = 0;
    show('home', false);
  }

  function toast(message) {
    const el = $('#toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function isModalOpen() {
    const backdrop = $('#modalBackdrop');
    return !!backdrop && backdrop.classList.contains('show');
  }

  function renderActions(actions) {
    const box = $('#modalActions');
    if (!box) return;
    box.textContent = '';
    (actions || []).forEach((action) => {
      if (!action) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn' + (action.primary ? ' gold' : '');
      button.textContent = action.label || 'حسنًا';
      button.addEventListener('click', () => {
        if (!action.keepOpen) closeModal();
        if (typeof action.run === 'function') action.run();
      });
      box.appendChild(button);
    });
  }

  function modal(title, content, actions) {
    const titleEl = $('#modalTitle');
    const textEl = $('#modalText');
    if (!titleEl || !textEl) return;
    titleEl.textContent = title || 'تنبيه';
    if (content && typeof content === 'object' && typeof content.html === 'string') {
      textEl.innerHTML = content.html;
    } else if (content && typeof content === 'object') {
      textEl.textContent = content.text || '';
    } else {
      textEl.textContent = content == null ? '' : String(content);
    }
    renderActions(actions || [{ label: 'حسنًا', primary: true }]);
    const backdrop = $('#modalBackdrop');
    if (backdrop) backdrop.classList.add('show');
    const first = $('#modalActions .btn');
    if (first && typeof first.focus === 'function') first.focus();
  }

  function modalHTML(title, html, actions) {
    modal(title, { html }, actions);
  }

  function closeModal() {
    const backdrop = $('#modalBackdrop');
    if (backdrop) backdrop.classList.remove('show');
    document.dispatchEvent(new CustomEvent('ml:modal-close'));
  }

  function flashScreen(kind) {
    let flash = document.getElementById('visualFlash');
    if (!flash) {
      flash = document.createElement('div');
      flash.id = 'visualFlash';
      flash.className = 'screen-flash';
      flash.setAttribute('aria-hidden', 'true');
      document.body.appendChild(flash);
    }
    flash.className = 'screen-flash ' + kind;
    // restart the animation
    void flash.offsetWidth;
  }

  function formatMoney(value) {
    const n = Number(value) || 0;
    try {
      return n.toLocaleString('en-US') + ' ج';
    } catch (_) {
      return n + ' ج';
    }
  }

  function exitApp() {
    const host = window.MillionaireHost;
    if (host && typeof host.exitApp === 'function') {
      try {
        host.exitApp();
        return;
      } catch (_) {
        /* fall through to the browser message */
      }
    }
    modal('الخروج من اللعبة', {
      text: 'يمكنك إغلاق التطبيق من زر الرجوع أو من قائمة التطبيقات.',
    });
  }

  function bindGlobalControls() {
    $$('[data-back]').forEach((button) => {
      button.addEventListener('click', () => back());
    });
    $$('[data-go]').forEach((button) => {
      button.addEventListener('click', () => show(button.dataset.go));
    });

    const backdrop = $('#modalBackdrop');
    if (backdrop) {
      backdrop.addEventListener('click', (event) => {
        if (event.target === backdrop) closeModal();
      });
    }

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && isModalOpen()) {
        closeModal();
        event.preventDefault();
      }
    });
  }

  // Android: WebViewManager evaluates window.__onBack() and finishes the
  // activity when the result is not true.
  window.__onBack = () => {
    try {
      return back();
    } catch (_) {
      return false;
    }
  };
  window.__onPause = () => {
    document.dispatchEvent(new Event('ml:app-pause'));
    if (ML.game && typeof ML.game.pause === 'function') ML.game.pause();
    if (ML.lanMatch && typeof ML.lanMatch.pause === 'function') ML.lanMatch.pause();
  };
  window.__onResume = () => {
    document.dispatchEvent(new Event('ml:app-resume'));
    if (ML.game && typeof ML.game.resume === 'function') ML.game.resume();
    if (ML.lanMatch && typeof ML.lanMatch.resume === 'function') ML.lanMatch.resume();
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      window.__onPause();
    } else {
      window.__onResume();
    }
  });

  ML.dom = { $, $$ };
  ML.nav = nav;
  ML.nav.bindGlobalControls = bindGlobalControls;
})();
