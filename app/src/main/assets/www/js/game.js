/* ==========================================================================
   أسطورة المليون — game.js
   Quiz engine: classic ladder, topic game modes, the offline AI match, the
   question timer, lifelines and results. The engine is data-driven and does
   not contain any questions.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const { $, $$ } = ML.dom;

  const PRIZES = [100, 200, 300, 500, 1000, 2000, 4000, 8000, 16000, 32000, 64000, 125000, 250000, 500000, 1000000];
  const SAFE_LEVELS = [4, 9, 14]; // zero-based: questions 5, 10 and 15
  const LETTERS = ['أ', 'ب', 'ج', 'د'];
  const CLASSIC_QUESTIONS = 15;
  const AI_TARGET = 0; // target removed; result after completing all questions in AI mode

  /* Offline bot profiles: base accuracy plus a thinking-time window. The
     question level shifts accuracy so a genius bot is not perfect and an easy
     bot is still beatable on easy questions. Thinking time is deliberately
     shorter than the question timer so both competitors finish independently. */
  const BOT_PROFILES = {
    easy: { base: 0.42, min: 5200, max: 7000 },
    medium: { base: 0.6, min: 4000, max: 5600 },
    hard: { base: 0.75, min: 3000, max: 4400 },
    genius: { base: 0.88, min: 2000, max: 3200 },
  };
  const LEVEL_ACCURACY_MODIFIER = { 'سهل': 0.1, 'متوسط': 0, 'صعب': -0.08, 'خبير': -0.16 };
  const AI_ROUND_DELAY = 1500;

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
    // AI match
    bot: null,
    botTimerId: null,
    botAnswered: false,
    playerAnswered: false,
    roundResolved: false,
    playerOut: false,
    score: { player: 0, bot: 0 },
    playerWrong: 0,
    botWrong: 0,
    finished: false,
    resultDraw: false,
    aiTarget: AI_TARGET,
    aiReason: '',
    lifelinesEnabled: true,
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
    const game = $('#game');
    if (game) {
      game.classList.toggle('ai', state.mode === 'ai');
    }
    const ladder = $('#ladderSide');
    if (ladder) ladder.hidden = state.mode === 'ai';
    const modeText =
      state.mode === 'ai'
        ? 'مباراة الذكاء الاصطناعي'
        : state.mode === 'classic'
          ? 'المسابقة الكلاسيكية'
          : 'وضع اللعب · ' + state.mode;
    const label = $('#modeLabel');
    if (label) label.textContent = modeText;
    const ingameLabel = $('#ingameModeLabel');
    if (ingameLabel) ingameLabel.textContent = modeText;
    const aiBox = $('#aiScoreBox');
    if (aiBox) aiBox.hidden = state.mode !== 'ai';
    renderAiScore();
  }

  function renderAiScore() {
    if (state.mode !== 'ai') return;
    const player = $('#aiPlayerScore');
    const bot = $('#aiBotScore');
    const target = $('#aiTarget');
    if (player) player.textContent = String(state.score.player);
    // Both competitors share the same public scoreboard in v0.4.2.
    if (bot) {
      bot.hidden = false;
      bot.textContent = String(state.score.bot);
    }
    if (target) target.textContent = String(state.session ? state.session.length : 0);
  }

  function botStatus(text) {
    const el = $('#botState');
    if (el) el.textContent = text;
  }

  function start(mode) {
    /* A banned account cannot play: no session is built and no result is
     * written. The ban screen is the only thing the player can interact with. */
    if (ML.cloud && typeof ML.cloud.isBanned === 'function' && ML.cloud.isBanned()) {
      ML.nav.toast('هذا الحساب مقيّد من قبل الإدارة');
      return false;
    }
    const nextMode = mode === 'ai' ? 'ai' : mode === 'classic' ? 'classic' : String(mode || 'classic');
    const ai = ML.settingsUI && ML.settingsUI.aiSettings ? ML.settingsUI.aiSettings : null;
    const aiCount = ai ? Math.max(1, Number(ai.count) || CLASSIC_QUESTIONS) : CLASSIC_QUESTIONS;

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
      count: nextMode === 'ai' ? aiCount : CLASSIC_QUESTIONS,
      difficulty: nextMode === 'ai' && ai ? ai.difficulty : 'mixed',
      order: nextMode === 'ai' && ai ? ai.order : nextMode === 'classic' ? 'fixed' : 'random',
    });
    if (!session.length) {
      ML.nav.modal('لا توجد أسئلة', { text: 'تعذّر تجهيز جلسة جديدة من بنك الأسئلة.' });
      return false;
    }

    stopTimer();
    clearLadderCountdown(true);
    clearBot();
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
    state.timeLimit = nextMode === 'ai' && ai ? Number(ai.timer) || 0 : ML.storage.settings.timer;
    state.seconds = state.timeLimit;
    state.bot = null;
    state.botAnswered = false;
    state.playerAnswered = false;
    state.roundResolved = false;
    state.playerOut = false;
    state.score = { player: 0, bot: 0 };
    state.playerWrong = 0;
    state.botWrong = 0;
    state.finished = false;
    state.resultDraw = false;
    state.aiTarget = 0;
    state.aiReason = '';
    state.removed = [];
    state.lifelinesEnabled = nextMode !== 'ai' || !ai || ai.lifelines !== false;

    if (nextMode === 'ai') {
      const level = ai && BOT_PROFILES[ai.botLevel] ? ai.botLevel : 'medium';
      state.bot = { level, profile: BOT_PROFILES[level] };
    }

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
    state.botAnswered = false;
    state.playerAnswered = false;
    state.roundResolved = false;
    state.playerOut = false;
    state.removed = [];

    renderSteps();
    // Update 0.6.5: gameplay hides the question type / difficulty / category.
    const gameMetaCat = $('#gameMetaCat');
    const gameMetaLevel = $('#gameMetaLevel');
    if (gameMetaCat) gameMetaCat.textContent = '';
    if (gameMetaLevel) gameMetaLevel.textContent = '';
    $('#gameQuestion').textContent = question.q;
    $('#questionNumber').textContent = String(state.index + 1);
    const prizeMode = state.mode !== 'ai';
    $('#currentBalance').textContent = prizeMode ? formatMoney(state.secured) : '—';
    $('#nextPrize').textContent = prizeMode
      ? formatMoney(PRIZES[state.index] || PRIZES[PRIZES.length - 1])
      : '—';
    renderAiScore();
    if (state.mode === 'ai') botStatus('البوت يفكر…');

    if (ML.audio && ML.audio.play) ML.audio.play('question');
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
    // The bot starts thinking immediately and answers on its own timer,
    // independently of the player's timer and answer.
    if (state.mode === 'ai') scheduleBot();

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
      const prizeMode = state.mode !== 'ai' && SAFE_LEVELS.includes(i + 1);
      dot.className = i <= state.index ? 'on' + (prizeMode ? ' safe' : '') : (prizeMode ? 'safe' : '');
      bar.appendChild(dot);
    }
  }

  function renderLadder() {
    const targets = [document.getElementById('ladderList'), document.getElementById('ladderSideList')].filter(Boolean);
    targets.forEach((ladder) => {
      ladder.textContent = '';
      if (state.mode === 'ai') return;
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
      const ai = state.mode === 'ai';
      // The switch is hidden for the first four questions; in AI it only
      // appears at question 5, and it never appears when lifelines are off.
      const hidden =
        type === 'switch'
          ? state.index < 4 || (ai && !state.lifelinesEnabled)
          : (ai && !state.lifelinesEnabled);
      button.hidden = hidden;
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
      if (state.answerOpen) {
        if (state.mode === 'ai') aiAnswerTimeout();
        else answerTimedOut();
      }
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
    if (state.mode === 'ai') {
      aiAnswer(index, button);
      return;
    }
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
      ML.audio.play('correct');
      state.currentPrize = PRIZES[state.index];
      if (SAFE_LEVELS.includes(state.index)) {
        state.secured = state.currentPrize;
        ML.nav.toast('تم تأمين ' + formatMoney(state.secured));
        if (ML.notifications && typeof ML.notifications.onSafeMilestone === 'function') {
          ML.notifications.onSafeMilestone(state.secured, state.index + 1);
        }
      }
      setTimeout(afterCorrectAnswer, 950);
    } else {
      button.classList.add('wrong');
      const correctButton = buttons.find((b) => b.dataset.optionId && b.dataset.optionId === question.correctId) ||
        (question.options ? buttons[question.c] : null);
      if (correctButton) correctButton.classList.add('correct');
      ML.nav.flashScreen('bad');
      ML.audio.play('wrong');
      setTimeout(() => finish(false, 'إجابة غير صحيحة.', state.secured), 1150);
    }
  }

  function afterCorrectAnswer() {
    state.resolving = false;
    if (!state.active) return;
    /* The milestone sound must land on the question that actually secured a
       safe prize (5/10/15 — same moment as the "تم تأمين" toast), not one
       question earlier. The final question is excluded because the win jingle
       plays in finish(). */
    if (state.mode !== 'ai' && SAFE_LEVELS.indexOf(state.index) >= 0 && state.index + 1 < PRIZES.length) {
      ML.audio.play('milestone');
    }
    if (state.mode !== 'ai' && isPhonePortrait()) {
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

  /* ---------------------------------------------------------- AI match --- */

  function botAccuracyFor(level) {
    const profile = state.bot && state.bot.profile ? state.bot.profile : BOT_PROFILES.medium;
    const base = profile.base + (LEVEL_ACCURACY_MODIFIER[level] || 0);
    const accuracy = Math.max(0.2, Math.min(0.96, base));
    state.bot.accuracy = accuracy;
    return accuracy;
  }

  function scheduleBot(delay) {
    clearBot();
    if (state.mode !== 'ai' || !state.active || state.roundResolved || state.botAnswered) {
      return;
    }
    const profile = state.bot && state.bot.profile ? state.bot.profile : BOT_PROFILES.medium;
    const level = state.bot ? state.bot.level : 'medium';
    let min = profile.min;
    let max = profile.max;
    if (state.timeLimit && state.timeLimit > 0) {
      max = Math.min(max, Math.round((state.timeLimit * 0.75) * 1000));
      min = Math.min(min, max);
    }
    const span = Math.max(600, max - min);
    const delayMs = delay || Math.round(min + Math.random() * span);
    state.botTimerId = setTimeout(() => {
      state.botTimerId = null;
      botStatus('البوت يفكر…');
      botAnswer();
    }, delayMs);
  }

  function clearBot() {
    if (state.botTimerId) {
      clearTimeout(state.botTimerId);
      state.botTimerId = null;
    }
  }

  function botAnswer() {
    if (!state.active || state.mode !== 'ai' || state.roundResolved || state.botAnswered) return;
    state.botTimerId = null;
    const question = activeQuestion();
    if (!question) return;

    state.botAnswered = true;
    const accuracy = botAccuracyFor(question.level);
    const correct = Math.random() < accuracy;
    if (correct) state.score.bot += 1;
    else state.botWrong += 1;
    renderAiScore();
    // The bot follows its own independent timeline. It never waits for the
    // player and never locks the player's controls: the round is closed only
    // when BOTH sides have answered (or timed out) independently.
    if (state.playerAnswered) {
      resolveAiRound();
    } else {
      // The player is still working on the question on their own timeline;
      // the bot simply records its answer and keeps the player fully free.
      botStatus('تم تسجيل إجابة البوت');
    }
  }

  function finishAiOnTarget() {
    return false;
  }

  function resolveAiRound() {
    if (!state.active || state.roundResolved) return;
    if (!state.playerAnswered || !state.botAnswered) return;
    state.roundResolved = true;
    state.resolving = true;
    stopTimer();
    clearBot();
    const buttons = $$('#gameAnswers .a');
    buttons.forEach((b) => {
      b.disabled = true;
    });
    renderLives();
    renderAiScore();
    botStatus('اكتملت الجولة');
    setTimeout(aiNext, AI_ROUND_DELAY);
  }

  function aiAnswer(index, button) {
    if (!state.active || state.roundResolved || state.playerAnswered) return;
    const question = activeQuestion();
    if (!question) return;

    const correct = isCorrectAnswer(question, index);
    state.playerAnswered = true;
    state.locked = true;
    state.answerOpen = false;
    state.resolving = true;
    state.playerOut = true;
    stopTimer();
    const buttons = $$('#gameAnswers .a');
    buttons.forEach((b) => {
      b.disabled = true;
    });
    renderLives();

    if (correct) {
      state.score.player += 1;
      if (button) button.classList.add('correct');
      ML.nav.flashScreen('good');
      ML.audio.play('correct');
    } else {
      state.playerWrong += 1;
      if (button) button.classList.add('wrong');
      const correctButton = buttons.find((b) => b.dataset.optionId && b.dataset.optionId === question.correctId) ||
        (question.options ? buttons[question.c] : null);
      if (correctButton) correctButton.classList.add('correct');
      ML.nav.flashScreen('bad');
      ML.audio.play('wrong');
    }
    renderAiScore();

    if (state.botAnswered) {
      resolveAiRound();
    } else {
      // The player finished this question on their own timeline; the bot keeps
      // running its own timer and closes the round as soon as it finishes.
      botStatus('بانتظار إجابة البوت');
    }
  }

  function aiAnswerTimeout() {
    if (!state.active || state.roundResolved || state.playerAnswered) return;
    state.playerAnswered = true;
    state.locked = true;
    state.answerOpen = false;
    stopTimer();
    const question = activeQuestion();
    const buttons = $$('#gameAnswers .a');
    buttons.forEach((b) => {
      b.disabled = true;
    });
    if (question) {
      const correctButton = buttons.find((b) => b.dataset.optionId && b.dataset.optionId === question.correctId) ||
        (question.options ? buttons[question.c] : null);
      if (correctButton) correctButton.classList.add('correct');
    }
    ML.nav.flashScreen('bad');
    ML.audio.play('wrong');
    state.playerWrong += 1;
    renderAiScore();
    if (state.botAnswered) {
      resolveAiRound();
    } else {
      // Player timed out first; the bot is still on its own independent timer.
      botStatus('انتهى وقتك — بانتظار إجابة البوت');
    }
  }

  function aiNext() {
    if (!state.active) return;
    state.resolving = false;
    state.index += 1;
    if (state.index >= state.session.length) {
      state.aiReason = 'exhausted';
      finishAi();
      return;
    }
    loadQuestion();
  }

  /* Outcome is decided strictly by the number of correct answers. */
  function aiOutcome(playerCorrect, botCorrect) {
    return {
      playerCorrect,
      botCorrect,
      won: playerCorrect > botCorrect,
      draw: playerCorrect === botCorrect,
    };
  }

  function finishAi() {
    const playerCorrect = state.score.player;
    const botCorrect = state.score.bot;
    const outcome = aiOutcome(playerCorrect, botCorrect);
    state.resultDraw = outcome.draw;
    if (!state.aiReason) state.aiReason = 'exhausted';
    let text;
    if (outcome.draw) {
      text = 'انتهت المباراة بالتعادل — تساوى عدد الإجابات الصحيحة.';
    } else if (outcome.won) {
      text = 'فزت على البوت — عدد إجاباتك الصحيحة أعلى.';
    } else {
      text = 'فاز البوت هذه المرة — عدد إجاباته الصحيحة أعلى.';
    }
    state.finished = true;
    state.active = false;
    clearBot();
    stopTimer();
    renderAiScore();
    finish(outcome.won, text, 0);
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
    const ai = state.mode === 'ai';
    const prize = forcedPrize !== undefined ? forcedPrize : won ? PRIZES[PRIZES.length - 1] : state.secured;
    const score = ai ? state.score.player : won ? total : state.index;
    const icon = won ? 'ml-win' : ai ? 'ml-ai' : 'ml-loss';
    const iconBox = $('#resultIcon');
    if (iconBox) iconBox.innerHTML = '<img class="ic-result" src="icons/' + icon + '.svg" alt="">';

    const title = $('#resultTitle');
    const text = $('#resultText');
    const prizeEl = $('#resultPrize');
    const meta = $('#resultMeta');

    if (ai) {
      const player = state.score.player;
      const bot = state.score.bot;
      const playerWrong = state.playerWrong;
      const botWrong = state.botWrong;
      if (title) {
        title.textContent = state.resultDraw
          ? 'تعادل!'
          : won
            ? 'فوزك!'
            : player === bot
              ? 'تعادل'
              : 'فاز AI';
      }
      if (text) text.textContent = message;
      if (prizeEl) prizeEl.textContent = player + ' : ' + bot;
      if (meta) {
        meta.textContent =
          'نقاط صحيحة — أنت: ' +
          player +
          ' (أخطاء: ' +
          playerWrong +
          ') · AI: ' +
          bot +
          ' (أخطاء: ' +
          botWrong +
          '). تنتهي المباراة بعد إكمال ' +
          total +
          ' سؤالًا. مستوى البوت: ' +
          (state.bot ? state.bot.level : 'medium') +
          '. النتيجة تعتمد على العدد الأعلى من الإجابات الصحيحة.';
      }
    } else {
      if (title) title.textContent = won ? 'فوز عظيم!' : 'انتهت الجولة';
      if (text) text.textContent = message;
      if (prizeEl) prizeEl.textContent = formatMoney(prize);
      if (meta) meta.textContent = 'آخر مستوى آمن تم اجتيازه: ' + formatMoney(state.secured);
    }

    const recapC = document.getElementById('recapCorrect');
    if (recapC) recapC.textContent = String(state.mode === 'ai' ? state.score.player : won ? state.session.length : state.index);
    const recapQ = document.getElementById('recapQuestion');
    if (recapQ) recapQ.textContent = String(state.mode === 'ai' ? state.score.player + state.score.bot : Math.min(state.index + 1, state.session.length));
    const recapL = document.getElementById('recapLifelines');
    if (recapL) recapL.textContent = String(Object.keys(state.used).filter((k) => !k.startsWith('switched_')).length);
    const safeNote = document.getElementById('resultSafe');
    if (safeNote) {
      safeNote.textContent =
        state.mode === 'ai'
          ? 'مباراة الذكاء الاصطناعي لا تحتفظ بمستوى آمن'
          : 'آخر مستوى آمن تم اجتيازه: ' + formatMoney(state.secured);
    }
    const iconImg = document.getElementById('resultIconImg');
    if (iconImg) iconImg.src = 'icons/' + icon + '.svg';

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
          correct: state.mode === 'ai' ? state.score.player : won ? total : Math.min(total, state.index),
          category: state.mode === 'ai' ? 'ai' : state.mode === 'classic' ? 'classic' : state.mode,
          botScore: state.mode === 'ai' ? state.score.bot : undefined,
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
          score: ai ? state.score.player : score,
          botScore: ai ? state.score.bot : 0,
          draw: !!state.resultDraw,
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
    if (state.mode === 'ai' && !ML.aiQuitOk) {
      pause();
      ML.nav.modal('إنهاء الجولة؟', { text: 'لو أنهيت الآن تُحسب المباراة انسحابًا.' }, [
        { label: 'متابعة اللعب', run: resume },
        { label: 'إنهاء الجولة', primary: true, run: () => { ML.aiQuitOk = true; requestQuit(); ML.aiQuitOk = false; } },
      ]);
      return;
    }
    if (state.mode === 'ai') {
      pauseTimer();
      clearBot();
      state.active = false;
      state.answerOpen = false;
      state.locked = true;
      finish(false, 'اخترت الانسحاب من المباراة.', 0);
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
    if (type === 'switch' && state.mode === 'ai') {
      ML.nav.toast('تغيير السؤال غير متاح في مباراة AI');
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
    if (state.mode === 'ai') clearBot();
  }

  function resume() {
    resumeTimer();
    if (state.mode === 'ai' && state.active && !state.roundResolved && !state.botAnswered) {
      scheduleBot();
    }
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
    AI_TARGET,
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
      bot: state.bot ? { level: state.bot.level, accuracy: state.bot.accuracy } : null,
      score: { ...state.score },
      roundResolved: state.roundResolved,
      playerOut: state.playerOut,
      playerAnswered: state.playerAnswered,
      botAnswered: state.botAnswered,
      playerWrong: state.playerWrong,
      botWrong: state.botWrong,
      finished: state.finished,
      aiTarget: AI_TARGET,
      aiReason: state.aiReason,
    }),
    aiOutcome,
    bind,
  };
})();
