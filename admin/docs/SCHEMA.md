# مخطط Firestore وStorage

> المشروع: `my-millionaire-legend`
> قاعدة Firestore: Native، المنطقة `me-central2`
> هذه الوثيقة تصف الشكل المتوقع للبيانات والوصول. القواعد هي المرجع النهائي.

---

## 1. مجموعات ومستندات Firestore

### `config/update` — عام

سياسة إصدار التطبيق. قراءة عامة، كتابة Admin فقط.

| الحقل | النوع | ملاحظات |
|---|---|---|
| `schema` | number | `1` |
| `available` | boolean | هل سياسة التحديث منشورة |
| `current` | map | `{name: "0.8.6", code: 60}` |
| `latest` | map | `{name: "0.8.6", code: 60}` |
| `minSupported` | map | أدنى إصدار مدعوم |
| `mandatory` | boolean | تحديث إجباري |
| `apkUrl` | string | `https://…` أو فارغ؛ لا بيانات اعتماد |
| `description` | string | ≤ 300 |
| `releaseNotes` | list<string> | ≤ 20 عنصرًا |
| `publishedAt` | timestamp | وقت النشر |
| `updatedAt` | timestamp | `request.time` |
| `updatedBy` | string | UID المشرف |

اللعبة:
- تقرأه عند الاتصال.
- تحتفظ بآخر نسخة للعرض offline.
- لا تفرض تحديثًا إجباريًا عند بدء بلا إنترنت؛ تسمح باللعب المحلي.
- لا تنفذ أي JavaScript أو أوامر من هذه البيانات.

### `config/maintenance` — عام

| الحقل | النوع | ملاحظات |
|---|---|---|
| `schema` | number | `1` |
| `enabled` | boolean | |
| `message` | string | 5–300 عند التفعيل |
| `link` | string | `https://…` أو فارغ |
| `linkLabel` | string | لا يوجد نص رابط بلا رابط |
| `updatedAt` | timestamp | |
| `updatedBy` | string | |

اللعبة:
- تعرض رسالة/رابط الصيانة عند الاتصال.
- توقف المزامنة أثناء الصيانة.
- **لا تمنع اللعب المحلي**.
- تحتفظ برسالة آخر صيانة للعرض offline.

### `notifications/{id}` — إشعارات

| الحقل | النوع | ملاحظات |
|---|---|---|
| `schema` | number | `1` |
| `title` | string | 3–90 |
| `body` | string | 3–220 |
| `kind` | string | `info, win, game, milestone, record, lan, alert, update` |
| `audience` | string | `all` أو `uid` |
| `targetUid` | string | فارغ للعام، 6–128 للموجه |
| `active` | boolean | |
| `publishedAt` | timestamp | |
| `expiresAt` | timestamp/null | |
| `createdAt` | timestamp | وقت الإنشاء |
| `createdBy` | string | UID |
| `updatedAt` | timestamp | |
| `updatedBy` | string | |

الوصول:
- Admin: الكل.
- اللاعب: `active == true` مع `audience == "all"` أو `audience == "uid"` و`targetUid == uid()`.
- استعلامات اللعبة مقيدة بـ`audience` و`active` (و`targetUid` للموجه) حتى تثبت القواعد الفلترة.
- الإشعارات العامة فقط تظهر للجميع؛ لا تسريب للموجه.

### `users/{uid}` — ملف اللاعب

| الحقل | النوع | ملاحظات |
|---|---|---|
| `schema` | number | `1` |
| `displayName` | string | ≤ 40 |
| `age` | number | 0–120 |
| `appVersion` | string | ≤ 20 |
| `platform` | string | ≤ 40 |
| `stats` | map | `games, wins, correct, total, bestScore` أعداد صحيحة غير سالبة |
| `createdAt` | timestamp | ثابت |
| `lastSeenAt` | timestamp | |
| `updatedAt` | timestamp | `request.time` |

الوصول:
- المالك: قراءة/كتابة ملفه فقط، مع منع تناقص الإحصاءات.
- Admin: قراءة.
- لا يستطيع لاعب كتابة UID آخر.

### `results/{id}` — نتيجة مباراة

| الحقل | النوع | ملاحظات |
|---|---|---|
| `schema` | number | `1` |
| `uid` | string | `request.auth.uid` |
| `displayName` | string | ≤ 40 |
| `mode` | string | 1–32 |
| `won` | boolean | |
| `score` | number | 0–100,000,000 |
| `total` | number | 0–10,000 |
| `correct` | number | ≤ total |
| `category` | string | ≤ 60 |
| `durationSec` | number | 0–86,400 |
| `appVersion` | string | ≤ 20 |
| `createdAt` | timestamp | `request.time` |

الوصول:
- اللاعب: إنشاء/قراءة نتائجه فقط.
- Admin: قراءة.
- لا تعديل/حذف من اللاعب.
- `get` لمستند غير موجود مسموح من المالك فقط لكتابة idempotent.

### `bans/{uid}` — حظر

| الحقل | النوع | ملاحظات |
|---|---|---|
| `schema` | number | `1` |
| `uid` | string | |
| `active` | boolean | |
| `reason` | string | 3–200 |
| `expiresAt` | timestamp/null | |
| `createdAt` | timestamp | ثابت |
| `createdBy` | string | ثابت |
| `updatedAt` | timestamp | |
| `updatedBy` | string | |

الوصول:
- اللاعب: قراءة حظره فقط.
- Admin: قراءة/إنشاء/تحديث/حذف.
- الحظر يمنع مزامنة النتائج/الملف والأكواد عبر `notBanned()`، لكنه لا يمسح التقدم المحلي.

### `config/sections` — التحكم في أقسام اللعبة

| الحقل | النوع | ملاحظة |
|---|---|---|
| `schema` | int | `1` |
| `sections` | map | `{ modes: 'active'\|'frozen'\|'paused', ... }` — المفاتيح الثابتة: `modes`, `gameModes`, `tournament`, `lan`, `encyclopedia`, `settings`, `notifications`, `aiSettings` |
| `updatedAt` | timestamp | وقت الحفظ |
| `updatedBy` | string | UID المشرف |

القراءة عامة (اللعبة تقرأها قبل تسجيل الدخول)، والكتابة للمشرف فقط.

### `playerIds/{playerId}` — حجز معرّف اللاعب

| الحقل | النوع | ملاحظة |
|---|---|---|
| `schema` | int | `1` |
| `uid` | string | UID حساب Firebase المجهول |
| `createdAt` | timestamp | وقت الحجز |

معرّف اللاعب هو **معرّف المستند نفسه**: أرقام فقط (7–12 رقمًا). الحجز يتم داخل
صفقة (transaction) فيضمن عدم التكرار، والقواعد تمنع تغيير المعرّف أو حذفه.
لا يمكن لأي لاعب حجز معرّف غيره.

### `bankQuestions/{chunkId}` — بنك الأسئلة المنشور

| الحقل | النوع | ملاحظة |
|---|---|---|
| `schema` | int | `1` |
| `index` | int | رقم الجزء (0..) |
| `count` | int | عدد الأسئلة في الجزء |
| `questions` | list | أسئلة بصيغة الإدارة: `id, type, category, difficulty, text, options[], answer, explanation, enabled` |
| `updatedAt` | timestamp | وقت الحفظ |
| `updatedBy` | string | UID المشرف |

القراءة عامة، والكتابة للمشرف فقط. يُنشر البنك على أجزاء (200 سؤال لكل جزء)
حتى يبقى كل مستند بعيدًا عن حد 1 ميغابايت.

### `gifts/{id}` — هدايا مباشرة

| الحقل | النوع | ملاحظات |
|---|---|---|
| `schema` | number | `1` |
| `uid` | string | المستهدف |
| `title` | string | 3–60 |
| `message` | string | ≤ 200 |
| `active` | boolean | |
| `expiresAt` | timestamp/null | |
| `createdAt` | timestamp | |
| `createdBy` | string | |

الوصول:
- المالك: قراءة فقط.
- Admin: قراءة/إنشاء/حذف.
- اللعبة تحفظ الهدية محليًا وتعرضها في قائمة المكافآت؛ لا تغير النقاط/المؤقت/الوسائل.

### `admins/{uid}` — معلومات اختيارية

ليست مصدر الصلاحية. الصلاحية من `custom claim` + البريد + `email_verified` في القواعد.

| الحقل | النوع |
|---|---|
| `schema` | number |
| `email` | string |
| `role` | string |
| `active` | boolean |
| `createdAt`, `updatedAt` | timestamp |

الوصول:
- Admin/المالك: قراءة.
- لا كتابة من العميل.

### `auditLogs/{id}` — سجل العمليات

| الحقل | النوع |
|---|---|
| `schema` | number |
| `action` | string |
| `targetType` | string |
| `targetId` | string |
| `details` | string |
| `actorUid` | string |
| `actorEmail` | string |
| `ts` | timestamp |

الوصول:
- Admin: قراءة/إضافة.
- لا تعديل/حذف.

### `bankMeta/current` — بيانات بنك الأسئلة

| الحقل | النوع |
|---|---|
| `schema` | number |
| `bankVersion` | string |
| `total` | number |
| `sha256` | string (قد يكون فارغًا بعد تعديل محلي) |
| `categories` | list |
| `difficulties` | list |
| `files` | list |
| `generatedAt` | string |
| `updatedAt` | timestamp |
| `updatedBy` | string |

الوصول:
- قراءة عامة.
- كتابة Admin.
- ليست بديلًا عن ملفات QS.

### `_health/{uid}` — فحص كتابة

- يستخدمه زر اختبار Firestore في صفحة الخدمات.
- Admin فقط.
- يُنشأ ثم يُحذف فورًا.

---

## 2. Storage

> لا توجد حاوية Storage بعد. القواعد جاهزة للمستقبل.

| المسار | قراءة | كتابة | قيود |
|---|---|---|---|
| `public/**` | عامة | Admin | صور PNG/JPEG/WebP، ≤ 5MB |
| `releases/**` | عامة | Admin | APK فقط، ≤ 100MB |
| `admin/**` | Admin | Admin | ≤ 10MB |
| أي مسار آخر | رفض | رفض | |

---

## 3. الفهارس

`firestore.indexes.json` يتضمن:

- `results`: `uid ASC, createdAt DESC`
- `gifts`: `uid ASC, createdAt DESC`
- `notifications`: `audience ASC, active ASC, publishedAt DESC`
- `notifications`: `audience ASC, targetUid ASC, active ASC, publishedAt DESC`

إن لم تُنشر الفهارس، تستخدم اللعبة استعلامات بديلة غير مرتبة (fallback) مع الحفاظ على قيود القواعد.

---

## 4. مصادر الحقيقة

- **الأسئلة والتصنيفات**: **Firestore** هو مصدر الحقيقة (`bankQuestions/*` +
  `bankMeta/current`). ملفات QS في أصول التطبيق هي النسخة التي تُحمَّل عند أول
  تشغيل (أو دون اتصال) فقط؛ اللوحة تنشر كل تعديل على Firestore فورًا، واللعبة
  تقرأه وتخزّنه محليًا.
- **الصعوبة**: مشتقة من السؤال نفسه؛ لا مجموعة منفصلة.
- **مستويات/جوائز اللعبة**: شيفرة التطبيق (`game.js`)؛ Admin قراءة فقط.
- **سياسة التحديث والصيانة والأقسام**: Firestore (`config/*`).
- **الإشعارات**: Firestore + صندوق رسائل محلي في اللعبة.
- **اللاعب/النتائج/الحظر/معرّف اللاعب**: Firestore + ذاكرة/طابور محلي في التطبيق.
- **الهدايا**: Firestore + سجل محلي للعرض فقط.

---

## 5. إنشاء المستندات الأولى

بعد نشر القواعد وتسجيل الدخول:

1. `config/update`: من صفحة التحديثات → نشر.
2. `config/maintenance`: من صفحة الصيانة → حفظ.
3. `bankMeta/current`: Dashboard → نشر بيانات البنك.
4. `admins/{uid}`: اختياري من Console.
5. `notifications`: من صفحة الإشعارات.
6. `gifts`: من صفحة الهدايا المباشرة.

يمكن إنشاء كل ما سبق من اللوحة؛ لا حاجة لسكربت Seed. الاستثناء الوحيد هو `admins/{uid}` المعلوماتي و`custom claim` الذي يُضبط من الخادم.
