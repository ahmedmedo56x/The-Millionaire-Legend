/* ==========================================================================
   أسطورة المليون — game.js
   Quiz engine: classic ladder, topic game modes, the question timer,
   lifelines and results. The engine is data-driven and does not contain
   any questions.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const { $, $$ } = ML.dom;

  const PRIZES = [100, 200, 300, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 125000, 250000, 500000, 1000000];
  const SAFE_LEVELS = [4, 9, 14]; // zero-based: questions 5, 10 and 15
  const LETTERS = ['أ', 'ب', 'ج', 'د'];
  const CLASSIC_QUESTIONS = 15;

  const state = {
    mode: 'classic',
    session: [],
    index: 0,
    secured: 0,
    currentPrize: 0,
    used: Object.create(null),
    locked: false,
    timeLimit: 45,
    seconds: 0,
    timerId: null,
    answerOpen: false,
    paused: false,
    active: false,
    awaitingContinue: false,
    resolving: false,
    ladderTimerId: null,
    ladderTickId: null,
    ladderBaseText: '',
    startedAt: 0,
    removed: [],
  };

  const formatMoney = (value) => ML.nav.formatMoney(value);

  function isPhonePortrait() {
    try {
      return window.matchMedia('(max-width:650px) and (orientation:portrait)').matches;
    } catch (_) {
      return false;
    }
  }

  function escapeHTML(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function activeQuestion() {
    return state.session[state.index] || null;
  }

  /* Correctness is resolved through stable option IDs when the session item
     carries options (new QS1 structure), and through the stored correct index
     otherwise. Randomization therefore never changes the outcome. */
  function chosenOptionId(question, index) {
    if (question && Array.isArray(question.options) && question.options[index]) {
      return question.options[index].id;
    }
    return question && question.correctId ? question.correctId : '';
  }

  function isCorrectAnswer(question, index) {
    const chosenId = chosenOptionId(question, index);
    const correctId = (question && (question.correctId || (question.origin && question.origin.correctId))) || '';
    if (question && question.options && question.correctId) {
      return !!chosenId && chosenId === correctId;
    }
    return index === (question ? question.c : -1);
  }

  function setModeChrome() {
    const modeText = state.mode === 'classic' ? 'المسابقة الكلاسيكية' : 'وضع اللعب · ' + state.mode;
    const label = $('#modeLabel');
    if (label) label.textContent = modeText;
    const ingameLabel = $('#ingameModeLabel');
    if (ingameLabel) ingameLabel.textContent = modeText;
  }

  function start(mode) {
    /* A banned account cannot play: no session is built and no result is
     * written. The ban screen is the only thing the player can interact with. */
    if (ML.cloud && typeof ML.cloud.isBanned === 'function' && ML.cloud.isBanned()) {
      ML.nav.toast('هذا الحساب مقيّد من قبل الإدارة');
      return false;
    }
    const nextMode = mode === 'classic' ? 'classic' : String(mode || 'classic');

    if (!ML.bank.count) {
      ML.nav.modal('بنك الأسئلة فارغ', {
        text: 'لم يُعثر على أسئلة صالحة في بنك الأسئلة. تأكد من وجود ملفات data/questions/*.qs داخل التطبيق.',
      });
      return false;
    }
    if (nextMode === 'classic' && !ML.bank.isClassicReady()) {
      ML.nav.modal('بنك الأسئلة غير مكتمل', {
        text: `المسابقة الكلاسيكية تحتاج ${CLASSIC_QUESTIONS} سؤالًا على الأقل، والبنك الحالي يحتوي ${ML.bank.count}. يمكنك اختيار وضع لعب من بنك الأسئلة.`,
      });
      return false;
    }

    const session = ML.bank.buildSession({
      mode: nextMode,
      count: CLASSIC_QUESTIONS,
      difficulty: 'mixed',
      order: nextMode === 'classic' ? 'fixed' : 'random',
    });
    if (!session.length) {
      ML.nav.modal('لا توجد أسئلة', { text: 'تعذّر تجهيز جلسة جديدة من بنك الأسئلة.' });
      return false;
    }

    stopTimer();
    clearLadderCountdown(true);
    state.mode = nextMode;
    state.session = session;
    state.index = 0;
    state.secured = 0;
    state.currentPrize = 0;
    state.used = Object.create(null);
    state.locked = false;
    state.answerOpen = false;
    state.paused = false;
    state.active = true;
    state.awaitingContinue = false;
    state.resolving = false;
    state.startedAt = Date.now();
    state.timeLimit = ML.storage.settings.timer;
    state.seconds = state.timeLimit;
    state.removed = [];

    renderSteps();

    setModeChrome();
    ML.nav.show('game');
    ML.audio.play('start');
    ML.audio.startMusic();
    loadQuestion();
    return true;
  }

  function loadQuestion() {
    if (state.index >= state.session.length) {
      finish(true, 'أجبت عن جميع الأسئلة بنجاح!');
      return;
    }
    const question = activeQuestion();
    if (!question) {
      finish(true, 'انتهت الأسئلة المتاحة.');
      return;
    }

    renderSteps();

    state.locked = false;
    state.answerOpen = true;
    state.awaitingContinue = false;
    state.resolving = false;
    state.removed = [];

    renderSteps();
    // Update 0.6.5: gameplay hides the question type / difficulty / category.
    const gameMetaCat = $('#gameMetaCat');
    const gameMetaLevel = $('#gameMetaLevel');
    if (gameMetaCat) gameMetaCat.textContent = '';
    if (gameMetaLevel) gameMetaLevel.textContent = '';
    $('#gameQuestion').textContent = question.q;
    $('#questionNumber').textContent = String(state.index + 1);
    $('#currentBalance').textContent = formatMoney(state.secured);
    $('#nextPrize').textContent = formatMoney(PRIZES[state.index] || PRIZES[PRIZES.length - 1]);

    if (ML.audio && ML.audio.play) ML.audio.play('question', state.index);
    const answers = $('#gameAnswers');
    answers.textContent = '';
    const options = Array.isArray(question.options) && question.options.length
      ? question.options
      : question.a.map((answer, index) => ({ id: 'opt_' + String(index + 1).padStart(2, '0'), text: answer }));
    options.forEach((option, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'a';
      button.dataset.index = String(index);
      button.dataset.optionId = option.id || '';
      const letter = document.createElement('i');
      letter.textContent = LETTERS[index];
      const text = document.createElement('span');
      text.textContent = option.text;
      button.append(letter, text);
      button.addEventListener('click', () => answerQuestion(index, button));
      answers.appendChild(button);
    });

    renderLadder();
    renderLives();
    state.seconds = state.timeLimit;
    startTimer(true);

    const box = $('.question-box');
    if (box) {
      box.classList.remove('question-enter');
      void box.offsetWidth;
      box.classList.add('question-enter');
    }
  }

  function renderSteps() {
    const bar = $('#stepsBar');
    if (!bar) return;
    bar.textContent = '';
    const total = state.session.length;
    for (let i = 0; i < total; i += 1) {
      const dot = document.createElement('i');
      const prizeMode = SAFE_LEVELS.includes(i + 1);
      dot.className = i <= state.index ? 'on' + (prizeMode ? ' safe' : '') : (prizeMode ? 'safe' : '');
      bar.appendChild(dot);
    }
  }

  function renderLadder() {
    const targets = [document.getElementById('ladderList'), document.getElementById('ladderSideList')].filter(Boolean);
    targets.forEach((ladder) => {
      ladder.textContent = '';
      for (let i = PRIZES.length - 1; i >= 0; i -= 1) {
        const step = document.createElement('div');
        let cls = 'step';
        if (SAFE_LEVELS.includes(i)) cls += ' safe';
        if (i === state.index) cls += ' cur';
        else if (i < state.index) cls += ' done';
        if (i === PRIZES.length - 1) cls += ' top';
        step.className = cls;
        const number = document.createElement('span');
        number.textContent = String(i + 1);
        const prize = document.createElement('b');
        prize.textContent = formatMoney(PRIZES[i]);
        step.append(number, prize);
        ladder.appendChild(step);
      }
    });
  }

  function renderLives() {
    $$('.life').forEach((button) => {
      const type = button.dataset.life;
      // The switch is hidden for the first four questions.
      button.hidden = type === 'switch' && state.index < 4;
      button.disabled = !!state.used[type] || state.locked;
    });
  }

  const RING_LEN = 163.4;
  function renderTimer() {
    const timer = $('#timer');
    if (timer) {
      timer.textContent = state.timeLimit === 0 ? '∞' : String(Math.max(0, state.seconds));
    }
    const ring = $('#timerRing');
    const progress = $('#timerProgress');
    if (progress) {
      if (state.timeLimit === 0) {
        progress.style.strokeDashoffset = '0';
      } else {
        const frac = Math.max(0, Math.min(1, state.seconds / state.timeLimit));
        progress.style.strokeDashoffset = String(Math.round(RING_LEN * (1 - frac)));
      }
    }
    if (ring) ring.classList.toggle('warn', state.timeLimit !== 0 && state.seconds <= 10);
  }

  function tickTimer() {
    state.seconds -= 1;
    renderTimer();
    if (state.seconds <= 5 && state.seconds > 0) ML.audio.play('countdown');
    if (state.seconds <= 0) {
      stopTimer();
      if (state.answerOpen) answerTimedOut();
    }
  }

  function startTimer(reset) {
    stopTimer();
    state.paused = false;
    if (state.timeLimit === 0) {
      const timer = $('#timer');
      if (timer) {
        timer.textContent = '∞';
        timer.classList.remove('warning');
      }
      return;
    }
    if (reset) state.seconds = state.timeLimit;
    if (state.seconds <= 0) state.seconds = state.timeLimit;
    renderTimer();
    state.timerId = setInterval(tickTimer, 1000);
  }

  function stopTimer() {
    if (state.timerId) {
      clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function pauseTimer() {
    if (state.timerId) {
      stopTimer();
      state.paused = true;
    }
  }

  function resumeTimer() {
    if (state.paused && state.active && state.answerOpen) {
      startTimer(false);
    }
  }

  function answerQuestion(index, button) {
    if (!state.active || !state.answerOpen || state.locked) return;

    const question = activeQuestion();
    if (!question) return;

    state.locked = true;
    state.answerOpen = false;
    state.resolving = true;
    stopTimer();

    const correct = isCorrectAnswer(question, index);

    const buttons = $$('#gameAnswers .a');
    buttons.forEach((b) => {
      b.disabled = true;
    });
    renderLives();

    if (correct) {
      button.classList.add('correct');
      ML.nav.flashScreen('good');
      /* المبلغ المضمون له مقطعه الخاص بدل صوت الإجابة الصحيحة */
      const safe = SAFE_LEVELS.includes(state.index) && state.index + 1 < PRIZES.length;
      ML.audio.play(safe ? 'milestone' : 'correct');
      state.currentPrize = PRIZES[state.index];
      if (SAFE_LEVELS.includes(state.index)) {
        state.secured = state.currentPrize;
        ML.nav.toast('تم تأمين ' + formatMoney(state.secured));
        if (ML.notifications && typeof ML.notifications.onSafeMilestone === 'function') {
          ML.notifications.onSafeMilestone(state.secured, state.index + 1);
        }
      }
      setTimeout(afterCorrectAnswer, soundWait(safe ? 6900 : 3000, 950));
    } else {
      button.classList.add('wrong');
      const correctButton = buttons.find((b) => b.dataset.optionId && b.dataset.optionId === question.correctId) ||
        (question.options ? buttons[question.c] : null);
      if (correctButton) correctButton.classList.add('correct');
      ML.nav.flashScreen('bad');
      ML.audio.play('wrong');
      setTimeout(() => finish(false, 'إجابة غير صحيحة.', state.secured), soundWait(4500, 1150));
    }
  }

  /* ننتظر اكتمال المقطع، ولا ننتظر إذا كان الصوت مقفولاً */
  function soundWait(withSound, silent) {
    return !ML.storage || ML.storage.settings.soundOn ? withSound : silent;
  }

  function afterCorrectAnswer() {
    state.resolving = false;
    if (!state.active) return;
    if (isPhonePortrait()) {
      const nextText = $('#ladderNextText');
      if (nextText) {
        const nextPrize = PRIZES[state.index + 1];
        nextText.textContent = nextPrize
          ? 'إجابة صحيحة! الجائزة التالية ' + formatMoney(nextPrize)
          : 'إجابة صحيحة!';
      }
      renderLadder();
      ML.nav.show('ladder');
      state.awaitingContinue = true;
      startLadderCountdown();
      return;
    }
    advance();
  }

  /* On phones the prize screen waits for a tap that can sit below the fold,
     which leaves the match stuck on the prize screen. Give it a visible
     five-second countdown and move on automatically. Tablets/desktop keep
     their existing instant transition and never see this screen. */
  const LADDER_WAIT_SECONDS = 5;
  const LADDER_CONTINUE_TEXT = 'متابعة للسؤال التالي';

  function clearLadderCountdown(restoreText) {
    if (state.ladderTimerId) {
      clearTimeout(state.ladderTimerId);
      state.ladderTimerId = null;
    }
    if (state.ladderTickId) {
      clearInterval(state.ladderTickId);
      state.ladderTickId = null;
    }
    const nextText = $('#ladderNextText');
    const continueBtn = $('#ladderContinue');
    if (restoreText) {
      if (nextText && state.ladderBaseText) nextText.textContent = state.ladderBaseText;
      if (continueBtn) continueBtn.textContent = LADDER_CONTINUE_TEXT;
    }
    state.ladderBaseText = '';
  }

  function startLadderCountdown() {
    clearLadderCountdown(false);
    const nextText = $('#ladderNextText');
    const continueBtn = $('#ladderContinue');
    const base = nextText ? nextText.textContent : '';
    state.ladderBaseText = base;
    let remaining = LADDER_WAIT_SECONDS;
    const render = () => {
      if (nextText) nextText.textContent = base + ' · الانتقال خلال ' + remaining + ' ث';
      if (continueBtn) continueBtn.textContent = LADDER_CONTINUE_TEXT + ' (' + remaining + ')';
    };
    render();
    state.ladderTickId = setInterval(() => {
      remaining -= 1;
      if (remaining > 0) render();
    }, 1000);
    state.ladderTimerId = setTimeout(() => {
      state.ladderTimerId = null;
      if (state.active && state.awaitingContinue) {
        clearLadderCountdown(true);
        advance();
      }
    }, LADDER_WAIT_SECONDS * 1000);
  }

  function advance() {
    if (!state.active) return;
    clearLadderCountdown(true);
    ML.audio.play('next');
    state.awaitingContinue = false;
    state.index += 1;
    if (state.index >= state.session.length) {
      finish(true, 'أجبت عن جميع الأسئلة بنجاح!');
      return;
    }
    // The phone prize screen is a separate screen, so returning to the board
    // is part of advancing. On tablets this is already the active screen.
    ML.nav.show('game');
    loadQuestion();
  }

  function answerTimedOut() {
    if (!state.active) return;
    state.locked = true;
    state.answerOpen = false;
    stopTimer();
    const question = activeQuestion();
    const buttons = $$('#gameAnswers .a');
    buttons.forEach((b) => {
      b.disabled = true;
    });
    if (question && buttons[question.c]) buttons[question.c].classList.add('correct');
    ML.nav.flashScreen('bad');
    ML.audio.play('wrong');
    finish(false, 'انتهى الوقت قبل اختيار إجابة.', state.secured);
  }

  function finish(won, message, forcedPrize) {
    stopTimer();
    clearLadderCountdown(true);
    state.active = false;
    state.answerOpen = false;
    state.awaitingContinue = false;
    state.resolving = false;
    state.locked = true;

    const total = state.session.length;
    const prize = forcedPrize !== undefined ? forcedPrize : won ? PRIZES[PRIZES.length - 1] : state.secured;
    const score = won ? total : state.index;

    const trophy = document.getElementById('resultTrophy');
    if (trophy) trophy.dataset.outcome = won ? 'win' : 'loss';

    const title = $('#resultTitle');
    const text = $('#resultText');
    const prizeEl = $('#resultPrize');
    const meta = $('#resultMeta');
    if (title) title.textContent = won ? 'فوز عظيم!' : 'انتهت الجولة';
    if (text) text.textContent = message;
    if (prizeEl) prizeEl.textContent = formatMoney(prize);
    if (meta) meta.textContent = 'آخر مستوى آمن تم اجتيازه: ' + formatMoney(state.secured);

    const recapC = document.getElementById('recapCorrect');
    if (recapC) recapC.textContent = String(won ? state.session.length : state.index);
    const recapQ = document.getElementById('recapQuestion');
    if (recapQ) recapQ.textContent = String(Math.min(state.index + 1, state.session.length));
    const recapL = document.getElementById('recapLifelines');
    if (recapL) recapL.textContent = String(Object.keys(state.used).filter((k) => !k.startsWith('switched_')).length);
    const safeNote = document.getElementById('resultSafe');
    if (safeNote) safeNote.textContent = 'آخر مستوى آمن تم اجتيازه: ' + formatMoney(state.secured);

    /* A banned account must not write results. */
    if (ML.cloud && typeof ML.cloud.isBanned === 'function' && ML.cloud.isBanned()) {
      ML.nav.toast('لا يمكن حفظ نتيجة اللعب أثناء تقييد الحساب');
    } else if (ML.storage && ML.storage.results) {
      ML.storage.results
        .add({
          mode: state.mode,
          won: !!won,
          prize,
          score,
          total,
          correct: won ? total : Math.min(total, state.index),
          category: state.mode === 'classic' ? 'classic' : state.mode,
          durationSec: Math.max(0, Math.round((Date.now() - state.startedAt) / 1000)),
        })
        .catch(() => {});
    }

    if (ML.notifications && typeof ML.notifications.onMatchFinished === 'function') {
      try {
        ML.notifications.onMatchFinished({
          mode: state.mode,
          won: !!won,
          prize,
          score,
          total,
        });
      } catch (_) {
        /* notifications must never break the result screen */
      }
    }

    ML.audio.stopMusic();
    ML.audio.stopAllSfx();
    ML.audio.play(won ? 'win' : 'finish');
    ML.nav.show('result', false);
  }

  function requestQuit() {
    if (!state.active) {
      ML.nav.show('home', false);
      return;
    }
    // A classic answer is being resolved (the 950/1150 ms reveal animation).
    if (state.resolving) {
      ML.nav.toast('انتظر لحظة حتى تُحتسب الإجابة');
      return;
    }
    pauseTimer();
    const prize = state.currentPrize;
    ML.nav.modal('تأكيد الانسحاب', {
      text: `هل تريد إنهاء الجولة والاحتفاظ بالجائزة الحالية ${formatMoney(prize)}؟`,
    }, [
      { label: 'متابعة اللعب', run: resumeTimer },
      { label: 'انسحاب', primary: true, run: () => finish(false, 'اخترت الانسحاب من المسابقة.', prize) },
    ]);
  }

  function useLife(type) {
    if (!state.active || state.locked || state.used[type]) return;
    const question = activeQuestion();
    if (!question) return;
    if (type === 'switch' && state.mode === 'classic' && state.index < 4) {
      ML.nav.toast('تغيير السؤال متاح بداية من السؤال الخامس');
      return;
    }
    if (!['fifty', 'audience', 'friend', 'switch'].includes(type)) return;

    // Resolve the replacement before consuming the lifeline: with a bank that
    // has no spare questions the player must not lose the lifeline.
    let switchTarget = null;
    let switchSwapIndex = -1;
    if (type === 'switch') {
      const sessionIds = new Set(state.session.map((q) => q.id));
      const sparePool =
        state.mode === 'classic' ? ML.bank.getAll() : ML.bank.getAll().filter((q) => q.cat === state.mode);
      switchTarget =
        sparePool.find(
          (q) => !sessionIds.has(q.id) && !state.used['switched_' + q.id] && q.id !== question.id
        ) || null;
      if (!switchTarget) {
        ML.nav.toast('لا يوجد سؤال بديل متاح');
        return;
      }
    }

    state.used[type] = true;
    renderLives();
    const LIFE_SOUND = { fifty: 'fifty', audience: 'audience', friend: 'friend', switch: 'switch' };
    ML.audio.play(LIFE_SOUND[type] || 'select');

    const buttons = $$('#gameAnswers .a');

    if (type === 'fifty') {
      const wrongIndexes = buttons
        .map((_, index) => index)
        .filter((index) => {
          const optionId = buttons[index] && buttons[index].dataset.optionId;
          return !optionId || optionId !== question.correctId;
        })
        .sort(() => Math.random() - 0.5)
        .slice(0, 2);
      state.removed = wrongIndexes.slice();
      wrongIndexes.forEach((index) => {
        if (!buttons[index]) return;
        buttons[index].disabled = true;
        buttons[index].classList.add('fifty-removed');
        buttons[index].setAttribute('aria-disabled', 'true');
      });
      if (ML.lifefx) ML.lifefx.fifty(wrongIndexes.map((i) => buttons[i]));
      ML.nav.toast('تم استبعاد إجابتين');
      return;
    }

    if (type === 'audience') {
      const correct = 45 + Math.floor(Math.random() * 36); // 45..80
      let left = 100 - correct;
      const wrongValues = [];
      for (let i = 0; i < 2; i += 1) {
        const value = Math.floor(Math.random() * (left + 1));
        wrongValues.push(value);
        left -= value;
      }
      wrongValues.push(left);
      wrongValues.sort(() => Math.random() - 0.5);
      const values = [0, 0, 0, 0];
      values[question.c] = correct;
      let cursor = 0;
      for (let i = 0; i < 4; i += 1) {
        if (i !== question.c) {
          values[i] = wrongValues[cursor];
          cursor += 1;
        }
      }
      if (ML.lifefx) {
        ML.lifefx.audience({ values, pause: true });
      } else {
        ML.nav.modalHTML('تصويت الجمهور', '<p>' + values.join('% / ') + '%</p>', [{ label: 'حسنًا', primary: true }]);
      }
      return;
    }

    if (type === 'friend') {
      if (ML.lifefx) {
        ML.lifefx.friend({ index: question.c, text: question.a[question.c], pause: true });
      } else {
        ML.nav.modalHTML('مساعدة صديقك', '<p>أعتقد أن الإجابة هي: <b>' + escapeHTML(question.a[question.c]) + '</b></p>', [{ label: 'العودة للسؤال', primary: true }]);
      }
      return;
    }

    // switch
    const replacement = switchTarget;
    state.used['switched_' + question.id] = true;
    state.used['switched_' + replacement.id] = true;
    if (switchSwapIndex >= 0) state.session[switchSwapIndex] = question;
    state.session[state.index] = replacement;
    state.locked = false;
    state.answerOpen = true;

    $('#gameQuestion').textContent = replacement.q;
    const answers = $('#gameAnswers');
    answers.textContent = '';
    replacement.a.forEach((answer, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'a';
      button.dataset.index = String(index);
      const letter = document.createElement('i');
      letter.textContent = LETTERS[index];
      const text = document.createElement('span');
      text.textContent = answer;
      button.append(letter, text);
      button.addEventListener('click', () => answerQuestion(index, button));
      answers.appendChild(button);
    });
    renderLives();
    startTimer(true);
    if (ML.lifefx) ML.lifefx.swap();
    ML.nav.toast('تم استبدال السؤال');
  }

  function pause() {
    if (!state.active) return;
    pauseTimer();
  }

  function resume() {
    resumeTimer();
  }

  function bind() {
    const quit = $('#quitGame');
    if (quit) {
      quit.addEventListener('click', () => ML.nav.show('ingame'));
    }

    $$('.life').forEach((button) => {
      button.addEventListener('click', () => useLife(button.dataset.life));
    });

    const ladderContinue = $('#ladderContinue');
    if (ladderContinue) {
      ladderContinue.addEventListener('click', () => {
        if (!state.awaitingContinue) return;
        advance();
      });
    }
    const ingameBack = $('#ingameBack');
    if (ingameBack) ingameBack.addEventListener('click', () => {
      if (ML.lanMatch && typeof ML.lanMatch.isActiveInMatch === 'function' && ML.lanMatch.isActiveInMatch()) {
        ML.nav.show('lanGame');
      } else {
        ML.nav.show('game');
      }
    });
    const ingameContinue = $('#ingameContinue');
    if (ingameContinue) ingameContinue.addEventListener('click', () => {
      if (ML.lanMatch && typeof ML.lanMatch.isActiveInMatch === 'function' && ML.lanMatch.isActiveInMatch()) {
        ML.nav.show('lanGame');
      } else {
        ML.nav.show('game');
      }
    });
    const ingameEnd = $('#ingameEndBtn');
    if (ingameEnd) ingameEnd.addEventListener('click', () => {
      if (ML.lanMatch && typeof ML.lanMatch.isActiveInMatch === 'function' && ML.lanMatch.isActiveInMatch()) {
        ML.lanMatch.requestQuitMatch();
      } else {
        requestQuit();
      }
    });

    // Closing the withdraw dialog (backdrop / Escape / "متابعة") resumes the
    // classic timer exactly where it stopped.
    document.addEventListener('ml:modal-close', () => {
      if (state.paused) resumeTimer();
    });
  }

  ML.game = {
    PRIZES,
    SAFE_LEVELS,
    CLASSIC_QUESTIONS,
    start,
    requestQuit,
    pause,
    resume,
    isActive: () => state.active,
    currentMode: () => state.mode,
    getState: () => ({
      mode: state.mode,
      index: state.index,
      secured: state.secured,
      currentPrize: state.currentPrize,
      active: state.active,
      answerOpen: state.answerOpen,
      locked: state.locked,
      resolving: state.resolving,
      total: state.session.length,
      timeLimit: state.timeLimit,
      seconds: state.seconds,
      used: { ...state.used },
    }),
    bind,
  };
})();
