(() => {
  'use strict';
  const ML = window.ML, KEY = 'ml_haptics';
  const read = () => { try { return localStorage.getItem(KEY) !== 'off'; } catch (_) { return true; } };
  let on = read();
  const buzz = (p) => { if (on && navigator.vibrate) navigator.vibrate(p); };
  const P = {
    select: 25, next: 30, question: 40, start: [60, 60, 120], countdown: [70, 90, 70],
    correct: [50, 60, 90, 60, 160], wrong: [250, 80, 350], milestone: [80, 50, 80, 50, 220],
    win: [100, 60, 100, 60, 100, 60, 400], finish: [200, 100, 200],
    fifty: [90, 70, 90], switch: [30, 30, 40, 30, 60, 30, 120],
    audience: Array.from({ length: 23 }, (_, i) => (i % 2 ? 190 : 25)).concat(150, 200),
    friend: [400, 200, 400, 800, 40, 80, 40, 80, 40, 1800, 180],
  };
  const LIFE = {
    fifty: ['50:50', 'حذف إجابتين'], audience: ['#i-audience', 'رأي الجمهور'],
    friend: ['#i-friend', 'الاتصال بصديق'], switch: ['#i-switch', 'تغيير السؤال'],
  };
  function stage(name) {
    const [icon, label] = LIFE[name];
    const box = document.createElement('div');
    box.className = 'lf-stage lf-' + name;
    box.innerHTML = '<div class="lf-core"><i></i><i></i><i></i><span>' +
      (icon[0] === '#' ? '<svg viewBox="0 0 24 24"><use href="' + icon + '"/></svg>' : icon) +
      '</span></div><b>' + label + '</b>';
    document.body.append(box);
    setTimeout(() => box.remove(), 1100);
  }
  const play = ML.audio.play;
  ML.audio.play = function (name) {
    if (P[name]) buzz(P[name]);
    if (LIFE[name]) stage(name);
    return play.apply(this, arguments);
  };
  /* كل ضغطة زر لها نبضة */
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button, .switch-row');
    if (b && !b.disabled) buzz(b.matches('.a, .cta, .btn.gold, .modebig') ? 40 : 18);
  }, { capture: true, passive: true });
  /* نبض توتر بعد تثبيت الإجابة */
  document.addEventListener('click', (e) => {
    const answer = e.target.closest('#gameAnswers .a, #lanAnswers .a');
    if (answer && !answer.disabled && !answer.classList.contains('sel')) buzz([60, 90, 35, 260, 60, 90, 35]);
  }, true);
  document.addEventListener('ml:modal-close', () => { if (navigator.vibrate) navigator.vibrate(0); });

  /* مفتاح الاهتزاز في الإعدادات */
  const confirm = document.getElementById('confirmAnswerToggle');
  if (!confirm) return;
  const row = document.createElement('label');
  row.className = 'switch-row';
  row.innerHTML = '<span>الاهتزاز<small>اهتزاز مع الأزرار والإجابات ووسائل المساعدة</small></span><input type="checkbox" id="hapticsToggle">';
  confirm.closest('.switch-row').after(row);
  const box = row.querySelector('input');
  box.checked = on;
  box.addEventListener('change', () => {
    on = box.checked;
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (_) {}
    buzz([60, 60, 120]);
  });
})();
