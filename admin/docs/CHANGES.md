# تقرير الملفات المتغيرة والمحذوفة

> تاريخ: 12 نوفمبر 2026
> المسار العامل: `/data/data/com.termux/files/home/The-Millionaire-Legend`
> المشروع ليس Git repo؛ هذا التقرير مبني على الفحص المباشر، وليس `git diff`.

---

## 1. مجلد `admin/` — ملفات منشأة أو معاد كتابتها

| الملف | الحالة | الوصف |
|---|---|---|
| `admin/index.html` | أعيد بناؤه | بوابة دخول + هيكل 15 قسمًا + CSP + ترتيب السكربتات |
| `admin/admin.css` | أعيد بناؤه | تصميم كامل Responsive/RTL/LTR/ثيمات |
| `admin/admin.js` | أعيد بناؤه | واجهة اللوحة كاملة (ملف واحد نهائي) |
| `admin/admin-cloud.js` | جديد | Firebase Auth/Firestore/health/CRUD/audit |
| `admin/admin-core.js` | محدث | تحليل QS، التحقق، البحث، الإحصاءات، التحديث |
| `admin/admin-i18n.js` | جديد | نصوص عربية/إنجليزية |
| `admin/config.js` | جديد | إعدادات اللوحة العامة |
| `admin/firebase-config.js` | جديد | إعداد تطبيق Firebase العام |
| `admin/firestore.rules` | جديد | قواعد Firestore الإنتاجية |
| `admin/storage.rules` | جديد | قواعد Storage |
| `admin/firestore.indexes.json` | جديد | فهارس النتائج/الهدايا/الإشعارات |
| `admin/firebase.json` | جديد | Hosting/CSP/Rules/Emulators |
| `admin/.firebaserc` | جديد | المشروع الافتراضي |
| `admin/.gitignore` | جديد | منع رفع الأسرار/السجلات/الحزم المحلية |
| `admin/functions/index.js` | جديد | دوال اختيارية (غير منشورة) |
| `admin/functions/package.json` | جديد | تبعيات Functions |
| `admin/data/questions/*.qs` | جديد | نسخة Admin المطابقة لبنك اللعبة (10 ملفات) |
| `admin/data/bank-manifest.json` | جديد | 2,000 سؤال + SHA-256 + أعداد |
| `admin/scripts/build-bank-manifest.mjs` | جديد | توليد الـmanifest |
| `admin/fonts/cairo-*.woff2` | جديد | خطوط محلية |
| `admin/vendor/firebase-*-compat.js` | جديد | Firebase SDK 10.12.5 محلي |
| `admin/tests/core.test.js` | محدث | اختبارات المنطق |
| `admin/tests/fixture.qs` | محفوظ | بيانات اختبار فقط |
| `admin/tests/bank-manifest.test.js` | جديد | تحقق 2,000 سؤال/بصمات/تكرار |
| `admin/README-ADMIN.md` | استُبدل | دليل شامل جديد بدل README القديم |
| `admin/docs/SCHEMA.md` | جديد | مخطط Firestore/Storage |
| `admin/docs/SECURITY-TESTS.md` | جديد | نتائج الاختبارات |
| `admin/docs/CHANGES.md` | جديد | هذا الملف |

### ملاحظات

- `admin/data/questions/` نسخة عمل مطابقة byte-for-byte لملفات اللعبة.
- `admin/tests/fixture.qs` للاختبار فقط؛ مستبعد من النشر.
- `admin/functions/node_modules` غير موجود/غير مرفوع.
- لا توجد كلمة مرور أو Service Account أو مفتاح خاص في أي ملف.

---

## 2. اللعبة — ملفات تغيرت

| الملف | التغيير |
|---|---|
| `app/src/main/assets/www/index.html` | CSP، سكربتات Firebase المحلية، بوابة التحديث، واجهة الأكواد/المكافآت |
| `app/src/main/assets/www/js/cloud-config.js` | إعداد Firebase العام وإصدار اللعبة |
| `app/src/main/assets/www/js/cloud.js` | Anonymous Auth، المزامنة، الصيانة، التحديث، الإشعارات، الهدايا، الأكواد، الطابور offline، قائمة المكافآت |
| `app/src/main/assets/www/css/cloud.css` | تنسيق بوابة التحديث/الصيانة/المكافآت |
| `app/src/main/assets/www/js/app.js` | تهيئة `ML.cloud` |
| `app/src/main/assets/www/js/storage.js` | حقول النتائج (correct/category/duration) |
| `app/src/main/assets/www/js/notifications.js` | أنواع gift/update ومركز الإشعارات |
| `app/src/main/assets/www/js/game.js` | دمج دورة اللعب مع المزامنة دون تغيير النقاط/المؤقت/الوسائل |
| `app/src/main/assets/www/js/qs-format.js` | دعم صيغة QS 0.8.0 (أُنجز ضمن تجهيز البنك) |
| `app/src/main/assets/www/js/questions.js` | تحميل 10 ملفات/2,000 سؤال |
| `app/src/main/java/my/legend/millionaire/WebViewManager.kt` | `openExternal` HTTPS + إصدار/منصة |
| `tests/test-notifications.js` | اختبارات الإشعارات (97) |

> لم تُغيَّر نقاط اللعب أو المؤقت أو الوسائل أو منطق الفوز. مزامنة النتائج إضافية ولا تحجب اللعب المحلي.

---

## 3. الملفات المحذوفة وأسباب الحذف

| الملف/المجلد | السبب | التأكد |
|---|---|---|
| `admin/admin.new.js` | نسخة مولدة مكررة من `admin.js`؛ لا مراجع، وتسبب التباسًا | فحص المراجع |
| `admin/admin.part1.js` … `admin.part10.js` | أجزاء بناء مؤقتة؛ تم دمجها في `admin.js` النهائي | لا مراجع بعد الدمج |
| `admin/src/` | مجلد أجزاء مؤقت؛ `admin.js` أصبح المصدر النهائي الوحيد | لا مراجع |
| `admin/firebase-debug.log` | سجل تشخيص محلي للـEmulator | لا بيانات مطلوبة |
| `admin/firestore-debug.log` | سجل تشخيص محلي للـEmulator | لا بيانات مطلوبة |
| `admin/tests/ui.test.cjs` | اختبار Playwright قديم للنسخة المحلية ذات 6 أقسام؛ لا يطابق اللوحة الجديدة، وPlaywright غير متاح على Android/Termux | فحص المحتوى والتبعيات |
| `README-ADMIN.md` القديم | كان يصف لوحة محلية بلا Firebase/Auth؛ استُبدل بالدليل الجديد | تم الاحتفاظ كمرجع في النسخة الأصلية غير المعدلة |

### لم يُحذف

- `/storage/emulated/0/Download/admin` (النسخة الأصلية) — **بقيت دون تعديل**.
- ملفات QS الأصلية في اللعبة.
- `tests/core.test.js` و`tests/fixture.qs` — ما زالا صالحين.
- `keystore/` و`local.properties` — لم تُلمس.

---

## 4. تغييرات Firebase الإنتاجية (حتى الآن)

تمت فقط بعد موافقة/ضمن التجهيز:

1. تسجيل تطبيق ويب:
   - الاسم: `The Millionaire Legend Admin`
   - App ID: `1:195086590525:web:6df6bd921492c4cdb3c054`
2. تجهيز حساب Auth للبريد `ahmed.medo56x@gmail.com`.
3. توثيق بريد الحساب (`emailVerified: true`).
4. ضبط Custom Claim:
   - UID `T81PObWX0ygjkr1ZwxWdQaxiTC83`
   - `{admin: true, role: "owner"}`
5. إرسال رسالة إعادة تعيين كلمة المرور.

**تم (بعد موافقة):**

- نشر Firestore Rules.
- نشر Hosting (لوحة الإدارة).
- إنشاء مستند `config/maintenance`.
- تفعيل Google/Anonymous للحساب الإداري.

**لم يتم:**

- نشر Functions (يحتاج Blaze).
- إنشاء Storage Bucket أو نشر Storage Rules.
- نشر مستند `config/update` (فشل بسبب الصلاحيات — أُصلح في 0.8.6).
- تفعيل App Check.
- تغيير إعدادات إنتاج حساسة أخرى.

---

## 5. عمليات واختبارات إضافية (Playwright)

تم تثبيت حزمة `playwright` في مجلد مؤقت خارج المشروع:

- `/data/data/com.termux/files/usr/tmp/opencode/playwright`

فشل التنزيل/التشغيل لأن بيئة Termux تعتبرها `android`، وهو غير مدعوم لدى Playwright.
لم تُضاف أي اعتمادات أو ملفات اختبار Playwright إلى مجلد `admin/` لتجنب تضخيم النشر وتقليل خطر التباس إجراءات الاختبار.

## 6. أسرار ومنع التسريب

- مفتاح Firebase API في `firebase-config.js` و`cloud-config.js` **عام بطبيعته**، وليس سرًا.
- لا كلمات مرور.
- لا Service Account JSON.
- لا OAuth Client Secret.
- لا رموز Firebase CLI.
- لا مفاتيح توقيع APK.
- `grep` على المشروع لم يجد `private_key` أو `BEGIN PRIVATE` أو كلمة مرور مكتوبة.
- سجلات Firebase CLI المحلية خارج المشروع ولم تُرفع.

---

## 7. الحالة النهائية

- لوحة Admin: مكتملة وقابلة للنشر.
- القواعد: مكتوبة ومختبرة على Emulator.
- اللعبة: مدمجة مع Firebase، وتبني APK debug.
- النشر: **لم يُنفذ** بانتظار موافقتك ورابط الموقع.

---

## 8. تغييرات إصدار 0.8.6

| الملف | التغيير | السبب |
|---|---|---|
| `admin/firestore.rules` | فصل `allow create` عن `allow update` في `config/update` و`config/maintenance` و`bankMeta/current` | `resource.data` غير موجود عند الإنشاء، فكان الخطأ يُبلَّغ كـ `permission-denied` بدل رفض نظيف |
| `admin/firestore.rules` | مخطط 2 للأكواد: `maxUses` / `uses` / `usedBy` + مُتحقِّقات منفصلة لكل `schema` | دعم عدة استخدامات لكل كود مع منع الاسترداد المزدوج |
| `admin/firestore.rules` | `urlOrEmpty` و`tsOrNull` بإعادة ترتيب فحوص النوع | تفادي أخطاء التقييم التي تُخفى سبب الرفض |
| `admin/admin-core.js` | `validateUrl` يطابق القاعدة، `normalizeApkUrl`، `validateUpdateAgainstRules`، `parseManualCodes`، `validateCodeBatch`، `codeUsage` | مطابقة تحقق اللوحة لشروط القواعد + نظام الأكواد اليدوي |
| `admin/admin-cloud.js` | فحص مسبق قبل النشر (`admin/rule-mismatch`)، إنشاء أكواد يدوية بحد استخدامات، جلسة 24 ساعة (`LOCAL` persistence + طابع زمني) | إصلاح صلاحيات النشر + جلسة يومية |
| `admin/admin.js` | نموذج أكواد جديد (textarea + حد الاستخدامات)، جدول يعرض المستخدم/الحد/المتبقي/مستنفد | عرض عدّاد الاستخدامات كما طلب |
| `admin/admin-i18n.js` | نصوص جديدة (AR/EN) | دعم الواجهة الجديدة |
| `admin/config.js` | `sessionMaxHours: 24`، `codeLength: 6`، `codeMaxUses` | إعداد 0.8.6 |
| `app/.../js/cloud.js` | شاشة صيانة تحجب كل الأقسام، قفل لاصق، تحقق بدء محدود المدة، استرداد كود متعدد الاستخدامات مع تسليم المكافأة صندوق الرسائل | الصيانة الكاملة + الأكواد + السرعة |
| `app/.../js/app.js` | لا تُفتح اللعبة قبل اكتمال التحقق، وتأجيل تحميل البنك والصوت | سرعة التحقق |
| `app/.../index.html` | شاشة الصيانة وشاشة التحقق | واجهة الصيانة |
| `app/.../css/cloud.css` | تنسيق الشاشتين | واجهة الصيانة |
| `app/.../js/cloud-config.js`, `app/build.gradle.kts`, `AppConfig.kt`, `index.html` | الإصدار `0.8.6` / code `60` | إصدار 0.8.6 |
| `admin/tests/rules.test.js` | جديد: 53 فحصًا للقواعد | تغطية 0.8.6 |
| `admin/tests/codes-086.test.js` | جديد: 14 فحصًا | الأكواد اليدوية + مطابقة القواعد |
| `admin/tests/session-086.test.js` | جديد: 17 فحصًا | جلسة 24 ساعة |
| `tests/test-cloud-086.js` | جديد: 34 فحصًا | الصيانة والأكواد والسرعة |

---

## 9. إصلاحات ما بعد النشر (0.8.6 — الإنتاج)

تم نشر القواعد واللوحة إلى الإنتاج وتنفيذ كل الاختبارات على المشروع الحقيقي.
ظهرت أثناء ذلك ثلاث مشاكل حقيقية إضافية، وأُصلحت:

| الملف | التغيير | السبب |
|---|---|---|
| `admin/firestore.rules` | `(!request.resource.data.linkLabel \|\| ...)` ← `(request.resource.data.linkLabel == '' \|\| ...)` في `config/maintenance` (إنشاء + تعديل) | **`!` على نص غير مسموح في محرك Firestore** (`Unsupported operation error. Received: !string. Expected: !bool.`) ← خطأ تقييم يُبلَّغ كـ `permission-denied`، فيفشل حفظ الصيانة من اللوحة. نفس الفحص على `available` / `enabled` صار `== false` |
| `app/.../js/cloud.js` | `refreshSeq` + `refreshTail`: لا تكتب أي قراءة قديمة الحالةَ المشتركة، وتنتظر القراءة الأحدث قبل قرار الفتح | سباق حقيقي: قراءة أبطأ بدأت قبل قراءة أحدث كانت تُلغي الصيانة المفعَّلة حديثًا |
| `app/.../js/cloud.js` | قراءة `config/update` و `config/maintenance` بمصدر `source: 'server'` | لا يجوز أن يقرّر مستند مخزَّن (cached) فتح اللعبة أو إبقاء الصيانة |
| `admin/admin-cloud.js` | `getUpdate()` / `getMaintenance()` تقرآن من الخادم مباشرة | نفس السبب في اللوحة: الأدمن لا يرى حالة قديمة |

### نتائج الاختبار على الإنتاج الحقيقي (project `my-millionaire-legend`)

- **محرك قواعد Firestore الحقيقي** (Rules API على القواعد المنشورة): 17/18 ✅ — الفشل الوحيد هو دالة `exists()` غير مدعومة في *محاكي* Rules API، وقد ثبتت في Emulator (53/53) وفي استرداد حقيقي على الإنتاج.
- **اللعبة الحقيقية (jsdom + ملفات اللعبة المشحونة) على الإنتاج**: 35/35 ✅ (تكرار 4 مرات بدون تذبذب).
- **اختبار شامل على الإنتاج**: 32/32 ✅ (قراءة التحديث، إنشاء كود يدوي، استرداد، منع التكرار، سقف الاستخدام، الصيانة on/off).
- **الخادم المحلي**: القواعد 53/53، اختبارات اللعبة 34/34، الإشعارات 97/97، الأكواد 14/14، الجلسة 17/17، منطق اللوحة 17/17، واجهات اللوحة 15 صفحة.

### حالة الإنتاج بعد الإصلاح

- `config/update`: منشور — `0.8.6` / code `60`، رابط APK: `https://my-millionaire-legend.web.app/releases/app-release-0.8.6.zip`
- `config/maintenance`: `enabled=false` (اللعبة مفتوحة)
- `codes`: فارغة (كود الاختبار حُذف)
- سجل التدقيق: `update.publish | 0.8.6 (60) | ahmed.medo56x@gmail.com`
- القواعد المنشورة: `rulesets/95de6e13-eede-41c8-b0e9-b958c21a96cb`

### ملاحظة عن استضافة ملف APK

خطة **Spark** تمنع رفع الملفات التنفيذية إلى Hosting (`.apk`)، ولم يمكن إنشاء حاوية
Storage (لا يوجد billing). لذلك نُشر الحزمة كملف ZIP صالح:
`releases/app-release-0.8.6.zip` (يحتوي على `app-release-0.8.6.apk` نفسه — البصمة
`538b4df0b51eb1552417ec95e2e0308ce9d4e4e6bfb6f8c77646463d256deee8` مطابقة).
يمكن للوحة استبدال الرابط برابط APK مباشر من الخادم الخاص بك متى شئت.

---

## 10. جولة التحديث الجديدة (تسجيل، بنك الأسئلة، حظر، أقسام، لمس)

### 10.1 الملفات المعدلة

| الملف | التغيير |
|---|---|
| `admin/firestore.rules` | `config/sections` (التحكم في الأقسام) · `playerIds/{id}` (حجز معرّف اللاعب) · `bankQuestions/{id}` (بنك الأسئلة المنشور) · `playerId` داخل ملف اللاعب (غير قابل للتغيير بعد الحجز) · `titleEn`/`bodyEn`/`priority` في الإشعارات · حذف كتلة `codes` |
| `admin/admin-cloud.js` | `publishBank()` · `loadPublishedBank()` · `getSections()` / `saveSections()` · الإشعارات (عربي/إنجليزي/ترتيب) · حذف كل واجهة الأكواد |
| `admin/admin-core.js` | `SECTION_IDS` · `SECTION_STATES` · `validateSectionState()` · حذف أدوات الأكواد |
| `admin/admin.js` | `commitBank` صار ينشر على Firestore وينتظر التأكيد قبل رسالة النجاح · `bankFromPublished()` · بطاقة «التحكم في أقسام اللعبة» داخل قسم الصيانة · حذف قسم الخدمات وقسم مستويات الصعوبة · حذف تبويب الأكواد |
| `admin/admin-i18n.js` | نصوص الأقسام والإشعارات (عربي/إنجليزي) · حذف نصوص الخدمات والأكواد والمستويات |
| `admin/admin.css` | كتلة «اللمس»: أهداف لمس ≥44px · استجابة ضغط · `touch-action` · نوافذ قابلة للتمرير · جداول بتمرير جانبي · تخطيط هاتف/لوحي/بورتريه/لاندسكيب |
| `admin/config.js` | المجموعات الجديدة · حذف `codes` و`_health` |
| `admin/functions/index.js` | حذف دالة الاسترداد (النظام لم يعد موجودًا) |
| `app/.../js/cloud.js` | معرّف اللاعب · شاشة الحظر · التحكم بالأقسام · نافذة رسالة الإدارة · قراءة البنك المنشور · حذف نظام الأكواد |
| `app/.../js/navigation.js` | منع فتح قسم متوقف أو حساب محظور |
| `app/.../js/notifications.js` | `markRead()` (قراءة/غير قراءة لكل رسالة) |
| `app/.../js/questions.js` | قراءة البنك المنشور من المخزن المحلي أولًا |
| `app/.../js/game.js` | منع بدء اللعب وحفظ النتائج أثناء الحظر |
| `app/.../index.html` | شاشة الحظر · لوحة الأقسام · حذف لوحة الأكواد |
| `app/.../css/cloud.css` | تنسيق شاشة الحظر والأقسام المعطّلة ونافذة الرسالة |

### 10.2 الوظائف التي تم إصلاحها

- **التسجيل والحساب المجهول**: شاشة التسجيل كما هي، وبعدها يُنشأ حساب Firebase مجهول في الخلفية، والـ UID يبقى ثابتًا بين التشغيلات، ولا يظهر أي معرّف في الواجهة.
- **معرّف اللاعب**: أرقام فقط (7–12 رقمًا) يُنشئه النظام، يُحجز داخل صفقة في `playerIds/{id}` فلا يتكرر أبدًا، ويبقى مع اللاعب.
- **الأسئلة والتصنيفات**: التعديل في اللوحة يُنشر على Firestore (أجزاء + بيان) واللعبة تقرأه؛ رسالة النجاح لا تظهر إلا بعد تأكيد الكتابة.
- **الحظر**: شاشة كاملة تغطي كل الشاشات، تعرض السبب والمدة، وزرها الوحيد هو الخروج، وتمنع اللعب وحفظ النتائج، ولا تُفتح الشاشات الأخرى.
- **الأقسام**: «التحكم في أقسام اللعبة» داخل الصيانة: تجميد/إيقاف مؤقت/إعادة تفعيل، القسم يظهر رماديًا ولا يُفتح، والأقسام الأخرى تعمل، وانقطاع الشبكة لا يعيد تفعيل قسم متوقف.
- **الإشعارات**: نافذة في منتصف الشاشة + حفظها في صندوق الرسائل + حالة مقروء/غير مقروء + عرض عربي/إنجليزي + ترتيب.
- **اللمس**: أهداف لمس كبيرة، استجابة ضغط، لا اعتماد على hover، نوافذ وجداول قابلة للتمرير، وتخطيطات الهاتف/اللوحي.

### 10.3 الوظائف التي تم حذفها

- قسم «حالة الخدمات» بالكامل (التنقل، الصفحة، `AdminCloud.health()` و`writeTest()`، النصوص، صف الخدمات في لوحة المعلومات، مصفوفة الصلاحيات).
- قسم «مستويات الصعوبة» بالكامل (التنقل، الصفحة، وبطاقة الصعوبة داخل صفحة التصنيفات).
- نظام الأكواد والمكافآت بالكامل: واجهة الاسترداد في اللعبة، لوحة الأكواد في اللوحة، واجهة Cloud Function، وكتلة القواعد، وسجل التدقيق الخاص بالأكواد. **البيانات القديمة في Firestore لم تُحذف.**
- النصوص التعريفية الطويلة في اللوحة (أصبحت رسائل قصيرة أو حُذفت).

### 10.4 نتائج الاختبارات

| الاختبار | النتيجة |
|---|---|
| `admin/tests/rules.test.js` (Emulator) | 68/68 |
| `admin/tests/core.test.js` | 17/17 |
| `admin/tests/session-086.test.js` | 17/17 |
| `admin/tests/bank-manifest.test.js` | 3/3 |
| `admin/tests/admin-ui.test.js` (jsdom) | 12 قسمًا + نشر بنك الأسئلة |
| `admin/tests/touch.test.js` | 34/34 |
| `tests/test-cloud-086.js` (jsdom) | 81/81 |
| `tests/test-notifications.js` | 97/97 |
| `tests/validate-questions.js` | PASS (1000 سؤال، 0 تحذير) |

`admin/tests/touch.playwright.js` جاهز للتشغيل على جهاز سطح مكتب (Playwright لا
يعمل على Android/Termux ولا يوجد متصفح مثبت على هذه البيئة).
