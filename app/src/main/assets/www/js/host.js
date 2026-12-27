/* ==========================================================================
   أسطورة المليون — host.js
   Saving .qs files. Inside the Android app the narrow MillionaireHost bridge
   writes to the public Downloads folder; in a desktop browser the same call
   falls back to a normal file download. No network, no permissions.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});

  const SAVE_TIMEOUT_MS = 12000;
  let pending = null;

  /* Called by the Android host after the write attempt. */
  window.__mlFileSaved = (ok, message) => {
    if (!pending) return;
    const resolve = pending;
    pending = null;
    resolve({ ok: !!ok, message: String(message || '') });
  };

  function hostBridge() {
    const host = window.MillionaireHost;
    return host && typeof host.saveQuestionFile === 'function' ? host : null;
  }

  function browserDownload(name, text) {
    try {
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = name;
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      return { ok: true, message: 'تم تنزيل الملف.' };
    } catch (_) {
      return { ok: false, message: 'تعذّر إنشاء ملف التنزيل.' };
    }
  }

  function saveFile(name, text) {
    const fileName = String(name || 'questions.qs').replace(/[\\/:*?"<>|]+/g, '-');
    const content = String(text == null ? '' : text);
    if (!content) return Promise.resolve({ ok: false, message: 'لا يوجد محتوى للتصدير.' });

    const host = hostBridge();
    if (!host) return Promise.resolve(browserDownload(fileName, content));

    return new Promise((resolve) => {
      pending = resolve;
      try {
        host.saveQuestionFile(fileName, content);
      } catch (_) {
        pending = null;
        resolve({ ok: false, message: 'تعذّر الاتصال بنظام حفظ الملفات.' });
        return;
      }
      setTimeout(() => {
        if (!pending) return;
        pending = null;
        resolve({ ok: false, message: 'لم يصل تأكيد حفظ الملف. حاول مرة أخرى.' });
      }, SAVE_TIMEOUT_MS);
    });
  }

  ML.host = {
    saveFile,
    canUseNativeSave: () => !!hostBridge(),
  };
})();
