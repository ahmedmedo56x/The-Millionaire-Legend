/* ==========================================================================
   أسطورة المليون — encyclopedia.js
   Question encyclopedia: live categories, search, list and detail view.
   Works with the bundled .qs bank.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});
  const { $, $$ } = ML.dom;

  let selectedCategory = 'الكل';

  function statusText() {
    if (ML.bank.status === 'loading') return 'جارٍ تحميل بنك الأسئلة...';
    if (ML.bank.status === 'error') return 'تعذّر تحميل بنك الأسئلة، وسيُستخدم آخر نسخة محفوظة إن وُجدت.';
    if (!ML.bank.count) return 'بنك الأسئلة فارغ حاليًا. تأكد من وجود ملفات data/questions/*.qs داخل التطبيق.';
    return '';
  }

  function renderCategories() {
    const box = $('#categoryFilters');
    if (!box) return;
    const categories = ['الكل'].concat(ML.bank.categories());
    if (!categories.includes(selectedCategory)) selectedCategory = 'الكل';
    box.textContent = '';
    categories.forEach((category) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'fchip' + (category === selectedCategory ? ' on' : '');
      chip.dataset.category = category;
      chip.textContent = category;
      chip.addEventListener('click', () => {
        selectedCategory = category;
        $$('#categoryFilters .fchip').forEach((c) => c.classList.toggle('on', c === chip));
        renderList();
      });
      box.appendChild(chip);
    });
  }

  function renderList() {
    const list = $('#questionList');
    if (!list) return;
    const input = $('#searchQuestions');
    const term = input ? input.value.trim() : '';
    let questions = ML.bank.search(term);
    if (selectedCategory !== 'الكل') {
      questions = questions.filter((q) => q.cat === selectedCategory);
    }

    list.textContent = '';
    if (!ML.bank.count) {
      const empty = document.createElement('div');
      empty.className = 'note2';
      empty.textContent =
        ML.bank.status === 'loading'
          ? 'جارٍ تحميل بنك الأسئلة...'
          : 'لا توجد أسئلة في البنك بعد. سيظهر المحتوى هنا فور إضافة الأسئلة.';
      list.appendChild(empty);
      return;
    }
    if (!questions.length) {
      const empty = document.createElement('div');
      empty.className = 'note2';
      empty.textContent = 'لا توجد نتائج مطابقة.';
      list.appendChild(empty);
      return;
    }

    questions.forEach((question) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'qi';
      const copy = document.createElement('span');
      const title = document.createElement('span');
      title.textContent = question.q;
      const meta = document.createElement('small');
      meta.className = 'qmeta';
      fillMeta(meta, question);
      copy.append(title, meta);
      const action = document.createElement('em');
      action.innerHTML = 'عرض <svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-chev"></use></svg>';
      button.append(copy, action);
      button.addEventListener('click', () => openQuestion(question));
      list.appendChild(button);
    });
  }

  function fillMeta(el, question, extra) {
    el.textContent = '';
    const cp = document.createElement('i');
    cp.className = 'cp'; cp.textContent = question.cat;
    let h = 0; String(question.cat).split('').forEach((c) => { h = (h * 31 + c.charCodeAt(0)) % 997; });
    cp.dataset.t = String(h % 5);
    const lv = { 'سهل': 1, 'متوسط': 2, 'صعب': 3 }[question.level] || 2;
    const dots = document.createElement('i');
    dots.className = 'dots'; dots.dataset.l = String(lv);
    dots.innerHTML = '<u></u><u></u><u></u>';
    const lab = document.createElement('span'); lab.textContent = question.level;
    el.append(cp, dots, lab);
    if (extra) { const x = document.createElement('span'); x.className = 'qx'; x.textContent = extra; el.append(x); }
  }

  function openQuestion(question) {
    if (!question) return;
    const meta = $('#detailMeta');
    const title = $('#detailQuestion');
    const answers = $('#detailAnswers');
    const correct = $('#detailCorrect');
    if (meta) { meta.classList.add('qmeta'); fillMeta(meta, question, ''); }
    if (title) title.textContent = question.q;
    if (answers) {
      answers.textContent = '';
      const LETTERS = ['أ', 'ب', 'ج', 'د'];
      question.a.forEach((answer, index) => {
        const cell = document.createElement('div');
        cell.className = 'da' + (index === question.c ? ' ok' : '');
        const letter = document.createElement('i');
        letter.textContent = LETTERS[index] || String(index + 1);
        const text = document.createElement('span');
        text.textContent = answer;
        cell.append(letter, text);
        if (index === question.c) {
          const tick = document.createElement('span');
          tick.className = 'tick';
          tick.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-check"></use></svg>';
          cell.appendChild(tick);
        }
        answers.appendChild(cell);
      });
    }
    if (correct) {
      correct.textContent =
        'الإجابة الصحيحة: ' +
        question.a[question.c] +
        (question.explanation ? ' — ' + question.explanation : '');
    }
    ML.nav.show('questionDetail');
  }

  function render() {
    const count = $('#bankCount');
    if (count) count.textContent = String(ML.bank.count);
    const status = $('#bankStatus');
    if (status) status.textContent = statusText();
    renderCategories();
    renderList();
  }

  function init() {
    const search = $('#searchQuestions');
    if (search) search.addEventListener('input', renderList);
    ML.bank.subscribe(render);
    render();
  }

  ML.encyclopedia = { init, render };
})();
