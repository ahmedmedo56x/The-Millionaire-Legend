/* ==========================================================================
   أسطورة المليون — qs-format.js
   The official question exchange format (.qs) - QS1.

   The format is line based and human readable. It is deliberately not JSON:

     QS1
     !format=qs
     !version=1
     !language=ar
     !count=1

     @Q id=math_0001
     @type=mcq
     @category=رياضيات
     @subcategory=حساب
     @difficulty=متوسط
     @tags=جمع;حساب
     @points=1

     ?ما ناتج 2 + 3؟

     @options
     opt_01|4
     opt_02|5
     opt_03|6
     opt_04|7

     @answer=opt_02

     @explanation
     الناتج هو 5.

     @end

   Markers: 'QS1' magic, '!key=value' header, '@Q' record header fields with
   key=value tokens, '? question text', '@options' block with `id|text` pairs,
   '@answer=id' reference, '@explanation' optional block (or legacy '='),
   '@end' terminator, '-'/'*' legacy answer markers, '=' legacy explanation,
   '#' comment.

   Identity: format name QS1, format type 'qs', internal version 1, extension
   '.qs'. Answer correctness is bound to stable option IDs (never position).
   Only the question type implemented by the game, 'mcq', is accepted; any
   other type produces a clear validation error.
   ========================================================================== */
(() => {
  'use strict';
  const ML = (window.ML = window.ML || {});

  const MAGIC = 'QS1';
  const FORMAT = 'qs';
  const VERSION = 1;
  const LEVELS = ['سهل', 'متوسط', 'صعب', 'خبير', 'نخبة'];
  const ALLOWED_TYPES = ['mcq'];
  const DEFAULT_CATEGORY = 'عام';
  const DEFAULT_LEVEL = 'متوسط';
  const DEFAULT_TYPE = 'mcq';
  const MAX_FILE_CHARS = 4 * 1024 * 1024;
  const MAX_QUESTIONS = 5000;
  const MAX_TEXT = 2000;
  const MIN_TEXT = 1;

  function clean(value, limit) {
    return String(value == null ? '' : value)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, limit || MAX_TEXT);
  }

  function escapeField(value) {
    return String(value == null ? '' : value)
      .replace(/\\/g, '\\\\')
      .replace(/\r\n|\r|\n/g, '\\n');
  }

  function unescapeField(value) {
    return String(value == null ? '' : value).replace(/\\(\\|n)/g, (match, token) =>
      token === 'n' ? '\n' : '\\'
    );
  }

  function dedupeKey(question) {
    const text = question && (question.q || question.question);
    return String(text || '')
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[إأآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و')
      .replace(/ئ/g, 'ي')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function normalizeType(value) {
    const type = clean(value, 20);
    return ALLOWED_TYPES.includes(type) ? type : DEFAULT_TYPE;
  }

  function canonical(raw, index) {
    if (!raw || typeof raw !== 'object') return null;
    const question = clean(raw.q || raw.question);
    const answersRaw = raw.a || raw.answers;
    if (!question) return null;
    let type = normalizeType(raw.type);
    let id = clean(raw.id, 80) || 'q-' + (index + 1);
    let cat = clean(raw.cat || raw.category, 80) || DEFAULT_CATEGORY;
    let subcategory = clean(raw.subcategory || raw.subcat, 80);
    let levelRaw = clean(raw.level || raw.difficulty, 20);
    let level = LEVELS.includes(levelRaw) ? levelRaw : DEFAULT_LEVEL;
    let tags = [];
    let points;
    let media = raw.media || null;
    let options = null;
    let correctIdx = -1;
    let correctId = '';
    let answers = null;

    if (Array.isArray(raw.options) && raw.options.length) {
      options = raw.options.map((o) => ({ id: clean(o.id || o.optId || ''), text: clean(o.text || o.a || '') }));
      if (options.length !== 4) return null;
      if (options.some((o) => !o.id || !o.text)) return null;
      if (new Set(options.map((o) => o.id)).size !== 4) return null;
      if (new Set(options.map((o) => o.text)).size !== 4) return null;
      const cid = clean(raw.correctId || raw.answerId || raw.correct || '');
      const found = options.findIndex((o) => o.id === cid);
      if (found < 0) return null;
      answers = options.map((o) => o.text);
      correctId = options[found].id;
      correctIdx = found;
      type = normalizeType(raw.type);
    } else {
      answers = Array.isArray(answersRaw) ? answersRaw.map((answer) => clean(answer)) : answersRaw;
      if (!question || !Array.isArray(answers) || answers.length !== 4) return null;
      if (answers.some((answer) => !answer)) return null;
      const c = Number(raw.c !== undefined ? raw.c : raw.correct);
      if (!Number.isInteger(c) || c < 0 || c > 3) return null;
      const opts = answers.map((text, i) => ({ id: 'opt_' + String(i + 1).padStart(2, '0'), text }));
      options = opts;
      correctId = opts[c].id;
      correctIdx = c;
      answers = answersRaw;
      level = LEVELS.includes(levelRaw) ? levelRaw : DEFAULT_LEVEL;
      cat = clean(raw.cat || raw.category, 80) || DEFAULT_CATEGORY;
      type = normalizeType(raw.type);
    }

    if (!ALLOWED_TYPES.includes(type)) type = DEFAULT_TYPE;
    if (raw.tagsStr) tags = clean(raw.tagsStr).split(/[;،,]+/).map((t) => clean(t)).filter(Boolean);
    else if (Array.isArray(raw.tags)) tags = raw.tags.map((t) => clean(t)).filter(Boolean);
    points = Number(raw.points);
    if (!Number.isFinite(points)) points = undefined;

    return {
      id,
      type,
      cat,
      subcategory: clean(raw.subcategory || raw.subcat, 80),
      level,
      tags,
      points,
      q: question,
      a: answers,
      options,
      correctId,
      c: correctIdx,
      explanation: clean(raw.explanation || raw.exp, 1200),
      media,
    };
  }

  function validateList(list) {
    const errors = [];
    if (!Array.isArray(list) || !list.length) {
      errors.push('لا توجد أسئلة في المجموعة.');
      return errors;
    }
    if (list.length > MAX_QUESTIONS) errors.push('عدد الأسئلة يتجاوز الحد المسموح.');
    const seenId = new Set();
    const seen = new Set();
    list.forEach((question, index) => {
      const rawType = question && typeof question === 'object' ? clean(question.type, 20) : '';
      const item = canonical(question, index);
      if (!item) {
        errors.push('السؤال رقم ' + (index + 1) + ' غير مكتمل أو تالف.');
        return;
      }
      if (rawType && !ALLOWED_TYPES.includes(rawType)) {
        errors.push('السؤال ' + item.id + ' نوع سؤال غير مدعوم: ' + rawType);
        return;
      }
      if (!item.id) errors.push('السؤال رقم ' + (index + 1) + ' يفتقد معرف السؤال.');
      if (item.id && seenId.has(item.id)) errors.push('معرف السؤال مكرر: ' + item.id);
      if (item.id) seenId.add(item.id);
      if (item.q.length < MIN_TEXT) errors.push('السؤال ' + item.id + ' فارغ.');
      if (item.q.length > MAX_TEXT) errors.push('السؤال ' + item.id + ' نصه أطول من الحد المسموح.');
      if (!item.a || !Array.isArray(item.a) || item.a.length !== 4) errors.push('السؤال ' + item.id + ' يجب أن يحتوي أربعة اختيارات.');
      if (item.options) {
        if (new Set(item.options.map((o) => o.id)).size !== 4) errors.push('السؤال ' + item.id + ' يحتوي معرفات اختيارات مكررة.');
        if (new Set(item.options.map((o) => o.text)).size !== 4) errors.push('السؤال ' + item.id + ' يحتوي اختيارات مكررة.');
        if (!item.options.some((o) => o.id === item.correctId)) errors.push('السؤال ' + item.id + ' مرجع إجابة صحيح غير موجود.');
      } else if (!Array.isArray(item.a) || new Set(item.a).size !== 4) {
        errors.push('السؤال ' + item.id + ' يحتوي إجابات مكررة.');
      }
      if (item.correctId && !item.options) errors.push('السؤال ' + item.id + ' إجابة صحيحة غير محددة.');
      if (item.level && !LEVELS.includes(item.level)) errors.push('السؤال ' + item.id + ' مستوى صعوبة غير صالح: ' + item.level);
      if (item.type && !ALLOWED_TYPES.includes(item.type)) errors.push('السؤال ' + item.id + ' نوع سؤال غير مدعوم: ' + item.type);
      const key = dedupeKey(item);
      if (seen.has(key)) errors.push('السؤال ' + item.id + ' مكرر داخل المجموعة.');
      seen.add(key);
    });
    return errors;
  }

  /* Parses .qs text. Never throws: returns { ok, meta, questions } or
     { ok:false, error, line }. Corrupted or unsupported files are rejected. */
  function parse(text) {
    if (typeof text !== 'string' || !text.trim()) {
      return { ok: false, error: 'الملف فارغ أو غير قابل للقراءة.', line: 0 };
    }
    if (text.length > MAX_FILE_CHARS) {
      return { ok: false, error: 'حجم الملف أكبر من الحد المسموح (4 ميجابايت).', line: 0 };
    }

    const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
    const meta = { name: '', language: 'ar', created: '', generator: '', count: 0 };
    const questions = [];
    let current = null;
    let magicSeen = false;
    let formatSeen = false;
    let versionSeen = false;
    let inHeader = true;
    let inExplanation = false;
    let inOptions = false;
    let duplicates = 0;
    const seenText = new Set();
    const seenId = new Set();

    function fail(message, lineNumber) {
      return { ok: false, error: message, line: lineNumber };
    }

    function finishRecord(record, lineNumber) {
      if (!record) return null;
      const question = clean(unescapeField(record.q));
      if (!question) return fail('السؤال رقم ' + (questions.length + 1) + ' بلا نص.', lineNumber);
      if (question.length > MAX_TEXT) {
        return fail('نص السؤال رقم ' + (questions.length + 1) + ' أطول من الحد المسموح.', lineNumber);
      }
      const id = clean(record.id, 80) || 'q-' + (questions.length + 1);
      if (!id) return fail('السؤال رقم ' + (questions.length + 1) + ' يفتقد معرف السؤال.', lineNumber);
      if (seenId.has(id)) return fail('معرف السؤال مكرر: ' + id, lineNumber);
      seenId.add(id);

      let answers = [];
      let options = [];
      let correctIdx = -1;
      let correctId = '';
      if (record.options && record.options.length) {
        options = record.options.map((o) => ({ id: clean(o.id), text: clean(unescapeField(o.text)) }));
        if (options.length !== 4) return fail('السؤال ' + id + ' يجب أن يحتوي أربعة اختيارات.', lineNumber);
        if (options.some((o) => !o.id || !o.text)) return fail('السؤال ' + id + ' يحتوي اختيارًا فارغًا أو بدون معرف.', lineNumber);
        if (new Set(options.map((o) => o.id)).size !== 4) return fail('السؤال ' + id + ' يحتوي معرفات اختيارات مكررة.', lineNumber);
        if (new Set(options.map((o) => o.text)).size !== 4) return fail('السؤال ' + id + ' يحتوي اختيارات مكررة.', lineNumber);
        correctId = clean(record.correctId);
        correctIdx = options.findIndex((o) => o.id === correctId);
        if (correctIdx < 0) return fail('السؤال ' + id + ' مرجع إجابة صحيح غير موجود.', lineNumber);
        answers = options.map((o) => o.text);
      } else {
        answers = record.answers.map((answer) => clean(unescapeField(answer)));
        if (answers.length !== 4) return fail('السؤال ' + id + ' يجب أن يحتوي أربعة اختيارات.', lineNumber);
        if (record.correct === null) return fail('السؤال ' + id + ' بلا إجابة صحيحة محددة بـ * أو @answer.', lineNumber);
        if (answers.some((answer) => !answer)) return fail('السؤال ' + id + ' يحتوي اختيارًا فارغًا.', lineNumber);
        if (new Set(answers).size !== 4) return fail('السؤال ' + id + ' يحتوي اختيارات مكررة.', lineNumber);
        correctIdx = record.correct;
        options = answers.map((text, i) => ({ id: 'opt_' + String(i + 1).padStart(2, '0'), text }));
        correctId = options[correctIdx].id;
      }

      const category = clean(record.cat, 80) || DEFAULT_CATEGORY;
      const level = LEVELS.includes(record.level) ? record.level : DEFAULT_LEVEL;
      const type = clean(record.type, 20);
      if (type && !ALLOWED_TYPES.includes(type)) {
        return fail('السؤال ' + id + ' نوع سؤال غير مدعوم: ' + type, lineNumber);
      }
      const finalType = ALLOWED_TYPES.includes(type) ? type : DEFAULT_TYPE;
      const subcategory = clean(record.subcategory, 80);
      const tags = Array.isArray(record.tags) ? record.tags.map((t) => clean(t)).filter(Boolean) : [];
      const points = record.points === '' || record.points === null || record.points === undefined ? undefined : Number(record.points);
      const item = {
        id,
        type: finalType,
        cat: category,
        subcategory,
        level,
        tags,
        points,
        q: question,
        a: answers,
        options,
        correctId,
        c: correctIdx,
        explanation: clean(unescapeField(record.explanation), 1200),
        media: record.media || null,
      };
      const key = dedupeKey(item);
      if (seenText.has(key)) {
        duplicates += 1;
        return null;
      }
      seenText.add(key);
      questions.push(item);
      return null;
    }

    for (let i = 0; i < lines.length; i += 1) {
      const lineNumber = i + 1;
      const line = lines[i].replace(/\s+$/, '');
      if (!line.trim()) continue;
      if (line.trim().startsWith('#')) continue;

      if (!magicSeen) {
        if (line.trim() !== MAGIC) {
          return fail('الملف ليس ملف أسئلة بصيغة QS صحيحة (ترويسة QS1 مفقودة).', lineNumber);
        }
        magicSeen = true;
        continue;
      }

      if (line.startsWith('!')) {
        if (!inHeader) return fail('ترويسة غير متوقعة بعد بداية الأسئلة.', lineNumber);
        const body = line.slice(1);
        const eq = body.indexOf('=');
        if (eq <= 0) return fail('سطر ترويسة غير صالح: ' + line.trim(), lineNumber);
        const key = body.slice(0, eq).trim().toLowerCase();
        const value = body.slice(eq + 1).trim();
        if (key === 'format') {
          if (value.toLowerCase() !== FORMAT) {
            return fail('صيغة الملف غير مدعومة: ' + value, lineNumber);
          }
          formatSeen = true;
        } else if (key === 'version') {
          const version = Number(value);
          if (version !== VERSION) {
            return fail('إصدار صيغة QS غير مدعوم: ' + value, lineNumber);
          }
          versionSeen = true;
        } else if (key === 'name') {
          meta.name = clean(unescapeField(value), 120);
        } else if (key === 'language') {
          meta.language = clean(value, 10) || 'ar';
        } else if (key === 'created') {
          meta.created = clean(value, 40);
        } else if (key === 'generator') {
          meta.generator = clean(unescapeField(value), 120);
        } else if (key === 'count') {
          meta.count = Number(value) || 0;
        }
        continue;
      }

      if (line.startsWith('@Q')) {
        const error = finishRecord(current, lineNumber);
        if (error) return error;
        current = {
          id: '',
          type: DEFAULT_TYPE,
          cat: '',
          subcategory: '',
          level: DEFAULT_LEVEL,
          tags: [],
          points: '',
          q: '',
          answers: [],
          options: [],
          correct: null,
          correctId: '',
          explanation: '',
          media: null,
          ended: false,
        };
        inExplanation = false;
        inHeader = false;
        const field = line.slice(2).trim();
        const tokens = field.split(/\s+/).filter(Boolean);
        if (tokens.length && tokens[0].includes('=')) {
          tokens.forEach((token) => {
            const eq = token.indexOf('=');
            if (eq < 0) return;
            const key = token.slice(0, eq).trim().toLowerCase();
            const value = token.slice(eq + 1).trim();
            if (key === 'id') current.id = value;
            else if (key === 'type') current.type = value;
            else if (key === 'cat') current.cat = value;
            else if (key === 'category') current.cat = value;
            else if (key === 'subcategory') current.subcategory = value;
            else if (key === 'subcat') current.subcategory = value;
            else if (key === 'difficulty') current.level = value;
            else if (key === 'level') current.level = value;
            else if (key === 'tags') current.tags = value.split(/[;،,]+/).map((t) => clean(t)).filter(Boolean);
            else if (key === 'points') current.points = value;
          });
        } else {
          current.id = clean(field, 80);
        }
        continue;
      }

      if (!current) {
        if (line.trim() === '@end') continue;
        return fail('بيانات سؤال خارج أي سجل @Q.', lineNumber);
      }

      if (line.trim() === '@end') {
        const error = finishRecord(current, lineNumber);
        if (error) return error;
        current = null;
        inExplanation = false;
        inOptions = false;
        continue;
      }

      if (line.startsWith('@options')) {
        inOptions = true;
        current.options = [];
        current.correct = null;
        current.correctId = '';
        continue;
      }

      if (line.startsWith('@answer')) {
        if (current.correct !== null) return fail('السؤال يحتوي أكثر من إجابة صحيحة.', lineNumber);
        inOptions = false;
        current.correctId = line.slice('@answer='.length).trim();
        const optIdx = current.options.findIndex((o) => o.id === current.correctId);
        current.correct = optIdx >= 0 ? optIdx : null;
        continue;
      }

      if (line.startsWith('@explanation')) {
        inExplanation = true;
        current.explanation = line.slice('@explanation='.length).trim();
        continue;
      }

      if (line.startsWith('@')) {
        const body = line.slice(1).trim();
        const eq = body.indexOf('=');
        const hasEq = eq >= 0;
        const key = hasEq ? body.slice(0, eq).trim().toLowerCase() : body.slice(0, body.indexOf(' ')).trim().toLowerCase();
        const value = hasEq ? body.slice(eq + 1).trim() : (body.indexOf(' ') < 0 ? '' : body.slice(body.indexOf(' ') + 1).trim());
        if (key === 'cat') current.cat = value;
        else if (key === 'category') current.cat = value;
        else if (key === 'level') current.level = value;
        else if (key === 'difficulty') current.level = value;
        else if (key === 'id') current.id = value;
        else if (key === 'type') current.type = value;
        else if (key === 'subcategory') current.subcategory = value;
        else if (key === 'subcat') current.subcategory = value;
        else if (key === 'tags') current.tags = value.split(/[;،,]+/).map((t) => clean(t)).filter(Boolean);
        else if (key === 'points') current.points = value;
        else return fail('حقل سؤال غير معروف: ' + line.trim(), lineNumber);
        continue;
      }

      if (inOptions) {
        const sep = line.indexOf('|');
        if (sep >= 0) {
          const optId = clean(line.slice(0, sep), 40);
          const optText = clean(line.slice(sep + 1), MAX_TEXT);
          if (optId && optText) current.options.push({ id: optId, text: optText });
        }
        continue;
      }

      if (inExplanation) {
        current.explanation = current.explanation
          ? current.explanation + ' ' + clean(line)
          : clean(line);
        continue;
      }

      if (line.startsWith('?')) {
        if (current.q) return fail('السؤال يحتوي أكثر من سطر نص.', lineNumber);
        current.q = line.slice(1).trim();
        continue;
      }
      if (line.startsWith('*')) {
        if (current.correct !== null) {
          return fail('السؤال يحتوي أكثر من إجابة صحيحة.', lineNumber);
        }
        if (current.answers.length >= 4) {
          return fail('السؤال يحتوي أكثر من أربعة اختيارات.', lineNumber);
        }
        current.correct = current.answers.length;
        current.answers.push(line.slice(1).trim());
        continue;
      }
      if (line.startsWith('-')) {
        if (current.answers.length >= 4) {
          return fail('السؤال يحتوي أكثر من أربعة اختيارات.', lineNumber);
        }
        current.answers.push(line.slice(1).trim());
        continue;
      }
      if (line.startsWith('=')) {
        if (current.explanation) return fail('السؤال يحتوي أكثر من شرح.', lineNumber);
        current.explanation = line.slice(1).trim();
        inExplanation = false;
        continue;
      }

      return fail('سطر غير معروف داخل السؤال: ' + line.trim().slice(0, 40), lineNumber);
    }

    if (!magicSeen) return fail('الملف ليس ملف أسئلة بصيغة QS صحيحة.', 0);
    if (!formatSeen) return fail('ترويسة !format=qs مفقودة.', 0);
    if (!versionSeen) return fail('ترويسة !version=1 مفقودة.', 0);

    const error = finishRecord(current, lines.length);
    if (error) return error;
    if (!questions.length) return fail('الملف لا يحتوي أي سؤال صالح.', 0);
    if (questions.length > MAX_QUESTIONS) {
      return fail('عدد الأسئلة يتجاوز الحد المسموح (' + MAX_QUESTIONS + ').', 0);
    }

    return {
      ok: true,
      meta,
      questions,
      duplicates,
      warnings: meta.count && meta.count !== questions.length
        ? ['عدد الأسئلة المعلن في الملف (' + meta.count + ') لا يطابق العدد المقروء (' + questions.length + ').']
        : [],
    };
  }

  function serialize(collection) {
    const source = collection || {};
    const list = Array.isArray(source.questions) ? source.questions : [];
    if (!list.length) throw new Error('لا يمكن تصدير مجموعة فارغة.');
    const errors = validateList(list);
    if (errors.length) throw new Error(errors[0]);

    const name = clean(source.name, 120) || 'مجموعة أسئلة';
    const lines = [
      MAGIC,
      '!format=' + FORMAT,
      '!version=' + VERSION,
      '!name=' + escapeField(name),
      '!language=' + clean(source.language, 10),
      '!created=' + clean(source.createdAt || source.created || new Date().toISOString().slice(0, 10), 40),
      '!generator=' + escapeField(source.generator || 'أسطورة المليون 0.8.5'),
      '!count=' + list.length,
      '',
    ];

    list.forEach((raw, index) => {
      const item = canonical(raw, index);
      if (!item) throw new Error('سؤال غير صالح عند الفهرس ' + index);
      lines.push('@Q id=' + escapeField(item.id));
      lines.push('@type=' + item.type);
      lines.push('@cat=' + escapeField(item.cat));
      if (item.subcategory) lines.push('@subcategory=' + escapeField(item.subcategory));
      lines.push('@level=' + escapeField(item.level));
      if (item.tags && item.tags.length) lines.push('@tags=' + item.tags.join(';'));
      if (item.points !== undefined) lines.push('@points=' + item.points);
      lines.push('? ' + escapeField(item.q));
      lines.push('@options');
      item.options.forEach((o) => lines.push(o.id + '|' + escapeField(o.text)));
      lines.push('@answer=' + item.correctId);
      if (item.explanation) {
        lines.push('@explanation');
        lines.push(item.explanation);
      }
      lines.push('@end');
      lines.push('');
    });

    return lines.join('\n');
  }

  function stats(list) {
    const byCategory = Object.create(null);
    const byLevel = Object.create(null);
    (list || []).forEach((question) => {
      const item = canonical(question, 0);
      if (!item) return;
      byCategory[item.cat] = (byCategory[item.cat] || 0) + 1;
      byLevel[item.level] = (byLevel[item.level] || 0) + 1;
    });
    return { byCategory, byLevel, total: (list || []).length };
  }

  ML.qs = {
    MAGIC,
    FORMAT,
    VERSION,
    LEVELS,
    ALLOWED_TYPES,
    DEFAULT_CATEGORY,
    DEFAULT_LEVEL,
    DEFAULT_TYPE,
    MAX_FILE_CHARS,
    MAX_QUESTIONS,
    parse,
    serialize,
    validateList,
    canonical,
    dedupeKey,
    escapeField,
    unescapeField,
    stats,
  };
})();
