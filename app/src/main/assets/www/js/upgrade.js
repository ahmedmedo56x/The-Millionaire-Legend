(() => {
  'use strict';
  const ML = window.ML, $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  const watch = (node, fn, opt) => new MutationObserver(fn).observe(node, opt);
  ML.tourKind = 'online';

  /* لا توجد شاشة وسيطة: الرجوع من الإنشاء/الانضمام يعود لشاشة البطولة */
  const start = $('#lanStart');
  const guard = () => setTimeout(() => {
    if (ML.nav.current() !== 'lan' || start.hidden) return;
    ML.nav.returnTo('home'); ML.nav.show('modes'); ML.nav.show('tournament');
  }, 0);
  watch(start, guard, { attributes: true, attributeFilter: ['hidden'] });
  document.addEventListener('ml:screen', guard);

  /* أونلاين / أوف لاين */
  const boxes = [];
  function paint() {
    const conn = document.querySelector('#lanConnChoices .on');
    boxes.forEach((box) => box.querySelectorAll('button').forEach((b) => {
      b.classList.toggle('on', b.dataset.k ? b.dataset.k === ML.tourKind : !!conn && b.dataset.c === conn.dataset.conn);
    }));
    boxes.forEach((box) => { box.querySelector('.sub').hidden = ML.tourKind !== 'lan'; });
  }
  function pick(kind, where) {
    ML.tourKind = kind;
    $(kind === 'lan' ? '#tourLanHidden' : '#tourOnlineHidden').click();
    if (where === 'create') ML.nav.back(); else $('#openGuest').click();
    paint();
  }
  function toggle(where) {
    const box = el('div', 'netpick ' + where);
    const main = el('div', 'main'), sub = el('div', 'sub');
    [['online', 'أونلاين', 'عبر الإنترنت'], ['lan', 'أوف لاين', 'أجهزة قريبة بدون إنترنت']].forEach(([k, t, d]) => {
      const b = el('button'); b.type = 'button'; b.dataset.k = k;
      b.append(el('strong', '', t), el('small', '', d));
      b.onclick = () => pick(k, where); main.append(b);
    });
    [['wifi', 'نفس شبكة Wi-Fi'], ['hotspot', 'نقطة اتصال']].forEach(([c, t]) => {
      const b = el('button', 'chip', t); b.type = 'button'; b.dataset.c = c;
      b.onclick = () => { $('#lanConnChoices [data-conn="' + c + '"]').click(); paint(); }; sub.append(b);
    });
    box.append(main, sub); boxes.push(box); return box;
  }
  $('#lanSettings .panel2').before(toggle('create'));
  $('#guestRoom').prepend(toggle('join'));
  const save = $('#saveSettings');
  const mode = () => { $('#lanSettings').classList.toggle('creating', save.textContent === 'إنشاء الغرفة'); paint(); };
  watch(save, mode, { childList: true });
  document.addEventListener('ml:screen', mode);

  /* رابط الغرفة (أونلاين فقط) */
  const code = $('#roomCodeDisplay'), linkBox = el('div', 'panel2 roomlink'), url = el('bdi'), copy = el('button', 'btn sm', 'نسخ الرابط');
  url.dir = 'ltr'; copy.type = 'button';
  linkBox.append(el('strong', '', 'رابط الغرفة'), url, copy);
  code.closest('.panel2').after(linkBox);
  const link = () => {
    const n = code.textContent.replace(/\D/g, '');
    linkBox.hidden = n.length !== 6 || ML.tourKind !== 'online';
    url.textContent = 'https://my-millionaire-legend.web.app/join=' + n;
  };
  copy.onclick = () => {
    const done = () => ML.nav.toast('تم نسخ الرابط');
    const fail = () => { getSelection().selectAllChildren(url); ML.nav.toast('حدد الرابط وانسخه'); };
    if (navigator.clipboard) navigator.clipboard.writeText(url.textContent).then(done, fail); else fail();
  };
  watch(code, link, { childList: true, subtree: true, characterData: true }); link();

  /* نافذة إنهاء الجولة */
  const actions = $('#modalActions');
  watch(actions, () => {
    const first = actions.firstElementChild;
    $('.modal').classList.toggle('quit', !!first && ['متابعة اللعب', 'البقاء'].includes(first.textContent));
  }, { childList: true });


  /* تأكيد قبل مغادرة الغرفة أو التطبيق */
  const ask = (title, text, label, run) => ML.nav.modal(title, { text }, [{ label: 'متابعة اللعب' }, { label, primary: true, run }]);
  const leave = ML.settingsUI.handleLanBack;
  ML.settingsUI.handleLanBack = () => {
    if ($('#hostRoom').hidden && $('#guestWaiting').hidden) return leave();
    const host = !$('#hostRoom').hidden;
    ask(host ? 'إغلاق الغرفة؟' : 'مغادرة الغرفة؟', host ? 'سيخرج كل اللاعبين من الغرفة.' : 'ستخرج من هذه البطولة.', host ? 'إغلاق الغرفة' : 'مغادرة', leave);
    return true;
  };
  const exit = $('#exitBtn');
  let sure = false;
  exit.addEventListener('click', (e) => {
    if (sure) return;
    e.stopImmediatePropagation();
    ML.nav.modal('الخروج من اللعبة؟', { text: 'هل تريد إغلاق اللعبة؟' }, [{ label: 'البقاء' }, { label: 'خروج', primary: true, run: () => { sure = true; exit.click(); sure = false; } }]);
  }, true);
  /* زر الرجوع في الرئيسية يسأل قبل الخروج */
  const hw = window.__onBack;
  window.__onBack = () => {
    if (ML.nav.current() !== 'home' || document.querySelector('#modalActions').offsetParent) return hw();
    exit.click(); return true;
  };
  /* الإعدادات الرئيسية: لوحة صوت واحدة + استعادة الافتراضي */
  const sfxPanel = $('#sfxVolume').closest('.panel2'), musicPanel = $('#musicVolume').closest('.panel2');
  [...musicPanel.children].forEach((n) => { if (!n.matches('.lbl')) sfxPanel.append(n); });
  $('#testSfxBtn').remove(); $('#testMusicBtn').remove();
  $('#settingsTimerChips').closest('.panel2').remove();
  ML.storage.settings.setTimer(45);
  sfxPanel.querySelector('.lbl').textContent = 'الصوت'; musicPanel.remove();
  const set = (id, value) => {
    const n = $(id), check = n.type === 'checkbox';
    if (check) n.checked = value; else n.value = value;
    if (!check) n.dispatchEvent(new Event('input', { bubbles: true }));
    n.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const reset = el('button', 'btn push', 'استعادة الافتراضي'); reset.type = 'button';
  reset.onclick = () => ML.nav.modal('استعادة الافتراضي؟', { text: 'سيعود الصوت وتأكيد الإجابة للوضع الأصلي. بيانات اللاعب لا تتغير.' }, [{ label: 'إلغاء' }, { label: 'استعادة', primary: true, run: () => {
    set('#soundOnToggle', true); set('#musicOnToggle', true); set('#sfxVolume', 70); set('#musicVolume', 70); set('#confirmAnswerToggle', false);
    ML.nav.toast('تمت الاستعادة');
  } }]);
  $('#settingsDoneBtn').before(reset); reset.classList.remove('push');
})();
