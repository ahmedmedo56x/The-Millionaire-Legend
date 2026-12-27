# لوحة إدارة The Millionaire Legend

> نسخة جاهزة للنشر — 12 نوفمبر 2026
> المشروع: `my-millionaire-legend`
> البريد الإداري المسموح: `ahmed.medo56x@gmail.com`

هذا الملف هو نقطة البداية. يشرح ما تم تنفيذه، وما يجب فعله قبل النشر، وما لم يتم اختباره على الإنتاج. التفاصيل الإضافية في:

- `docs/SCHEMA.md` — مخطط Firestore والصلاحيات ومصادر الحقيقة.
- `docs/SECURITY-TESTS.md` — نتائج الاختبارات الفعلية والحدود.
- `docs/CHANGES.md` — الملفات المتغيرة والمحذوفة وأسباب الحذف.

---

## 1. الحالة الحالية باختصار

| العنصر | الحالة |
|---|---|
| لوحة Admin (15 قسمًا) | مكتملة داخل `admin/`، واجهة عربية/إنجليزية، Responsive |
| Firebase Auth | حساب إداري واحد، بريد + كلمة مرور، وGoogle بعد تفعيله |
| Custom Claim | `admin=true` و`role=owner` مضبوطان للحساب الحالي |
| جلسة Admin | في الذاكرة فقط (`NONE`) + خروج تلقائي بعد خمول 20 دقيقة |
| Firestore Rules | مكتوبة ومختبرة على Emulator — **غير منشورة** |
| Storage Rules | مكتوبة، وتم التحقق من تحميلها في Emulator — لا توجد حاوية Storage |
| Cloud Functions | كود اختياري جاهز — **غير منشورة** (خطة Spark) |
| Firebase Hosting | **غير منشور**؛ بانتظار رابط الموقع منك |
| بنك الأسئلة | 2,000 سؤال في 10 ملفات QS، نسخة Admin مطابقة، بصمة SHA-256 |
| دمج اللعبة مع Firebase | Anonymous Auth + مزامنة + أكواد + هدايا + وضع صيانة + تحديث |
| APK | `assembleDebug` ناجح بعد الدمج |

### ما هو منشور فعليًا في Firebase الآن

تم فقط:

1. تسجيل تطبيق ويب باسم **The Millionaire Legend Admin**:
   - App ID: `1:195086590525:web:6df6bd921492c4cdb3c054`
2. إنشاء/تجهيز حساب Firebase Auth للبريد الإداري، وتوثيق بريده.
3. ضبط Custom Claim للحساب:
   - UID: `T81PObWX0ygjkr1ZwxWdQaxiTC83`
   - `{"admin": true, "role": "owner"}`
4. إرسال رسالة إعادة تعيين كلمة المرور إلى البريد الإداري.

**لم يتم** نشر Firestore Rules أو Indexes أو Hosting أو Functions أو Storage، ولم تُنشأ مستندات الإعداد في Firestore، ولم يتم تغيير إعدادات إنتاج حساسة أخرى.

---

## 2. الملفات الأساسية

| الملف | الدور |
|---|---|
| `index.html` | بوابة الدخول + هيكل اللوحة + CSP |
| `admin.css` | التصميم الكامل، RTL/LTR، الوضع الليلي/النهاري، الجوال |
| `admin.js` | واجهة الإدارة والتفاعل (الملف النهائي الوحيد، لا أجزاء مؤقتة) |
| `admin-core.js` | تحليل/توليد QS، التحقق، البحث العربي، الإحصاءات، منطق التحديث |
| `admin-i18n.js` | نصوص الواجهة العربية والإنجليزية |
| `admin-cloud.js` | Firebase Auth + Firestore + الفحوصات + عمليات الإدارة |
| `config.js` | الإعدادات العامة للوحة (البريد المسموح، أسماء المجموعات…) |
| `firebase-config.js` | إعداد تطبيق ويب العام (ليس سرًا) |
| `firestore.rules` | قواعد Firestore الإنتاجية |
| `storage.rules` | قواعد Storage الإنتاجية |
| `firestore.indexes.json` | فهارس الاستعلامات المركبة |
| `firebase.json` | Hosting + CSP + Rules + Emulators |
| `functions/index.js` | دوال اختيارية (تتطلب Blaze) |
| `scripts/build-bank-manifest.mjs` | توليد بصمة/إحصاءات بنك الأسئلة |
| `data/questions/*.qs` | نسخة Admin من بنك اللعبة (10 ملفات × 200 سؤال) |
| `data/bank-manifest.json` | 2,000 سؤال + SHA-256 + أعداد/تصنيفات |
| `tests/` | اختبارات Node للبنك والمنطق الأساسي (لا تُنشر) |
| `vendor/` | Firebase compat SDK محلي الإصدار 10.12.5 |
| `fonts/` | خط Cairo مستضاف محليًا |

الملفات التي لا يجب نشرها مستبعدة في `firebase.json` (`functions/`, `tests/`, `scripts/`, `*.rules`, `docs/`, `*.md`, …).

---

## 3. تسجيل الدخول والصلاحيات

### القاعدة الصارمة

- لا يوجد تسجيل عام.
- لا توجد واجهة لإنشاء مشرفين.
- البريد المسموح حرفيًا: `ahmed.medo56x@gmail.com`.
- Google مسموح لهذا الحساب فقط.
- البريد/كلمة المرور مسموحان للحساب نفسه فقط.
- نجاح الدخول وحده لا يكفي: يجب أن يحمل التوكن `admin === true`.
- القواعد تتحقق من البريد الموثق + البريد الثابت + Claim في كل عملية إدارية.
- لا يستطيع العميل منح نفسه Claim؛ الـ Claim يُضبط من خادم موثوق فقط.
- تعديل `admins/{uid}` من العميل ممنوع تمامًا، ولا يمنح أي صلاحية.

### الجلسة

- `auth.setPersistence(NONE)`: لا تُحفظ جلسة Admin بعد إغلاق الصفحة/المتصفح.
- عند بدء الصفحة يتم إنهاء أي جلسة قديمة محفوظة من نسخة سابقة قبل الاستماع لحالة الدخول.
- خروج تلقائي بعد 20 دقيقة خمول (`APP.sessionIdleMinutes`).
- عند الخروج تُمسح بيانات اللوحة من الذاكرة.
- لا تُخزن كلمة المرور أو رموز الدخول في LocalStorage/SessionStorage/IndexedDB.
- Firebase Auth نفسه هو من يدير الجلسة في الذاكرة؛ كلمة المرور لا تمر إلى أي ملف موقع.

> ملاحظة: متصفحات لا تضمن حدث `beforeunload`؛ لذلك الاعتماد الأساسي على `NONE` وليس على حدث الإغلاق. هذا هو السلوك الصحيح والموثوق.

### الحساب الحالي

- البريد: `ahmed.medo56x@gmail.com`
- UID: `T81PObWX0ygjkr1ZwxWdQaxiTC83`
- الحالة: البريد موثق، والـ Claim مضبوط، ومزوّد كلمة المرور موجود.
- تم إرسال رابط إعادة تعيين كلمة المرور. **يجب عليك فتح البريد وتعيين كلمة مرور قوية** قبل أول دخول.

لا توجد كلمة مرور في المشروع، ولا يجب إضافتها إلى أي ملف.

### تفعيل Google Sign-In

1. Firebase Console → Authentication → Sign-in method → **Google** → Enable.
2. اختر بريد دعم مناسبًا، وأكمل **OAuth consent screen** إن طُلب (اسم التطبيق/البريد/النطاق).
3. أضف النطاقات المصرح بها بعد النشر:
   - `my-millionaire-legend.web.app`
   - `my-millionaire-legend.firebaseapp.com`
   - أضف `localhost` فقط إذا كنت تجرب محليًا.
4. إن كان حساب Google منفصلًا عن حساب كلمة المرور، فسيرفض Firebase الربط التلقائي. الحل:
   - سجّل أولًا بالبريد وكلمة المرور.
   - Settings → **ربط حساب Google** في اللوحة، ثم اختر حساب Google المطابق للبريد.
5. إن ظهر `auth/account-exists-with-different-credential`، اتبع الخطوة السابقة.

### تفعيل Anonymous Auth للعبة

اللعبة تستخدم **Anonymous Auth** لحفظ UID اللاعب محليًا ومزامنة النتائج. بدونه تعمل اللعبة محليًا فقط:

1. Firebase Console → Authentication → Sign-in method → **Anonymous** → Enable.
2. لا تستخدم Anonymous للوحة الإدارة؛ اللوحة ترفض أي مستخدم بلا بريد/Claim.
3. اختبر أول مزامنة من اللعبة بعد التفعيل.

### إنشاء أول Admin (لإعادة الإنتاج أو الطوارئ)

الحساب موجود بالفعل. إذا احتجت إنشاء حساب جديد في مشروع جديد:

1. Firebase Console → Authentication → Users → Add user.
2. استخدم البريد الإداري فقط، واضبط بريدًا موثقًا (أو فعّل التحقق).
3. اضبط Claim من Cloud Shell أو بيئة خادم موثوقة:

```bash
# في Google Cloud Shell أو جهاز يملك ADC، وليس من المتصفح
mkdir -p /tmp/ml-admin && cd /tmp/ml-admin
npm init -y >/dev/null
npm i firebase-admin >/dev/null
gcloud auth application-default login
node - <<'JS'
const { initializeApp, applicationDefault } = require('firebase-admin/app');
const { getAuth } = require('firebase-admin/auth');
initializeApp({ credential: applicationDefault(), projectId: 'my-millionaire-legend' });
getAuth().setCustomUserClaims('T81PObWX0ygjkr1ZwxWdQaxiTC83', { admin: true, role: 'owner' })
  .then(() => { console.log('claim set'); process.exit(0); })
  .catch((e) => { console.error(e.message); process.exit(1); });
JS
```

> لا تضع Service Account JSON في المشروع أو الموقع. لا تطبع كلمة المرور أو التوكنات.

4. (اختياري) أنشئ مستند `admins/{uid}` من Firebase Console للعرض فقط:
   - `schema: 1`, `email`, `role: "owner"`, `active: true`.
   - الصلاحيات لا تعتمد عليه؛ Claim هو المصدر.

---

## 4. الأقسام (13)

1. **Dashboard** — ملخص حقيقي من Firestore + حالة البنك المنشور.
2. **الأسئلة** — عرض/بحث/تحرير/استيراد/تصدير. **كل تعديل يُنشر على Firestore**
   (`bankQuestions/*` + `bankMeta/current`) وتقرأه اللعبة؛ رسالة النجاح لا
   تظهر إلا بعد تأكيد الكتابة.
3. **التصنيفات** — إضافة/تعديل/حذف (الحذف يمنع التصنيف المستخدم) مع نشر
   الرابط الجديد إلى اللعبة.
4. **تحديثات التطبيق** — نشر/سحب سياسة الإصدار إلى `config/update` (يشمل
   `minSupported` و`mandatory`).
5. **وضع الصيانة + التحكم في أقسام اللعبة** — `config/maintenance` (إيقاف كامل
   مع رابط اختياري) و`config/sections` (تجميد/إيقاف مؤقت/إعادة تفعيل لكل قسم
   على حدة).
6. **الإشعارات** — إرسال/تعديل/تفعيل/تعطيل، عربي وإنجليزي، مع ترتيب ووقت
   الإرسال والاستهداف.
7. **المستخدمون** — قراءة ملفات اللاعبين والإحصاءات ومعرّف اللاعب.
8. **المشرفون والصلاحيات** — عرض الحساب والـ Claim وطرق الدخول؛ لا إنشاء/منح من الواجهة.
9. **الحظر والقيود** — حظر/رفع حظر مع سبب وتاريخ انتهاء.
10. **الهدايا المباشرة** — هدية إلى UID مع انتهاء وصلاحية.
11. **إحصائيات اللعبة** — بيانات حقيقية من Firestore.
12. **سجل العمليات** — سجل append-only لكل عملية إدارية.
13. **الإعدادات** — الحساب الإداري والجلسة ومعلومات المشروع.

> لا توجد أزرار "وهمية": العمليات التي تحتاج Firestore تفشل بوضوح إن لم تُنشر القواعد.
> **حُذفت** أقسام «حالة الخدمات» و«مستويات الصعوبة» ونظام الأكواد والمكافآت
> بالكامل (البيانات القديمة في Firestore لم تُحذف).

---

## 5. بيانات اللعبة ومصادر الحقيقة

| البيانات | مصدر الحقيقة | ملاحظات |
|---|---|---|
| بنك الأسئلة | `app/src/main/assets/www/data/questions/*.qs` | 2,000 سؤال، 10 ملفات؛ لا يُستبدل بـ Firestore |
| نسخة Admin | `admin/data/questions/` | نسخة متطابقة + manifest؛ تُتحقق بصمتها في المتصفح |
| التصنيفات/الصعوبة | داخل ملفات QS ومحرك اللعبة | Admin يشتقها ويعرضها؛ تعديل الصعوبة لكل سؤال |
| مستويات اللعبة/الجوائز | `game.js` داخل التطبيق | قراءة فقط في Admin؛ تغييرها يتطلب تحديث التطبيق |
| التحديث/الحد الأدنى/الإجباري | `config/update` | يقرأه التطبيق عند الاتصال، ويحتفظ بآخر نسخة للعرض offline |
| الصيانة/الرابط | `config/maintenance` | اللعب المحلي يبقى متاحًا؛ المزامنة تتوقف عند الصيانة |
| الإشعارات | `notifications` | عامة أو موجهة؛ الفلترة على الخادم/القواعد |
| ملف اللاعب والنتائج | `users`, `results` | يُزامن من اللعبة؛ طابور محلي عند الانقطاع |
| الحظر | `bans` | يُقرأ عند الاتصال؛ لا يمسح التقدم المحلي |
| الأكواد/الهدايا | `codes`, `gifts` | الأكواد أحادية الاستخدام عبر Transaction |
| سجل العمليات | `auditLogs` | Append-only؛ المشرف فقط |
| بيانات البنك البعيدة | `bankMeta/current` | للعرض/التشخيص؛ ليست بديلًا عن ملفات QS |

### بنك الأسئلة

- 2,000 سؤال، 10 ملفات × 200 (نسخة الإقلاع داخل التطبيق).
- **مصدر الحقيقة الآن هو Firestore**: `bankMeta/current` (البيان) +
  `bankQuestions/{chunkId}` (200 سؤال لكل جزء). اللوحة تنشر كل تعديل فورًا،
  واللعبة تقرأه وتحفظه محليًا للعمل دون اتصال.
- 10 تصنيفات، 4 مستويات صعوبة (800/600/400/200).
- 0 أسئلة مكررة بعد التطبيع، و0 ملفات تالفة/غير قابلة للتحليل.
- SHA-256 المجمع: `40e735e9089d7cffad8d5d570a296052d8570397f333929bb1cdd498c98942cf`.
- للتحقق: `node --test admin/tests/` (يشمل مطابقة البصمات وعدد الأسئلة).
- عند تعديل محلي، لا تُنشر بصمة قديمة: `manifestFromBank` يفرغ `sha256` و`files` إذا كان البنك معدلًا وغير مصدّر.

---

## 6. نشر Firebase — خطوة بخطوة

> نفّذ من مجلد `admin/`. لا تنشر من جذر المشروع.
> لا تنشر Functions أو Storage قبل الموافقة/التهيئة.

### 6.1 تسجيل الدخول واختيار المشروع

```bash
cd /data/data/com.termux/files/home/The-Millionaire-Legend/admin
firebase login
firebase use my-millionaire-legend
```

### 6.2 نشر القواعد والفهارس أولًا

```bash
firebase deploy --only firestore:rules,firestore:indexes
```

هذا ضروري: بدونه سترفض القواعد عمليات Admin واللعبة. القواعد الحالية مبنية على Deny-by-default.

### 6.3 نشر الموقع

```bash
firebase deploy --only hosting
```

ثم تحقق من:

- `https://my-millionaire-legend.web.app/`
- `https://my-millionaire-legend.firebaseapp.com/`
- استجابة CSP وعدم وجود أخطاء console.
- فتح اللوحة في نافذة عادية (لا WebView مدمج) لتسجيل الدخول.

### 6.4 Storage (اختياري الآن)

لا توجد حاوية Storage في المشروع. عندما تُنشئها:

```bash
firebase deploy --only storage
```

القواعد جاهزة، لكنها **لم تُختبر سلوكيًا** لعدم وجود Bucket/بيانات.

### 6.5 Functions (اختياري — يتطلب Blaze)

المشروع على Spark. لا تنشر الدوال قبل الموافقة على الترقية:

```bash
firebase deploy --only functions
```

الكود يتضمن:
- `setAdminClaim` (بديل خادمي لضبط Claim).
- `redeemCode` (مسار معاملات بديل).
- `health`.
- `onPlayerDeleted`.
- `expireContent`.

اللعبة **لا تعتمد** على Functions حاليًا؛ استرداد الأكواد يتم عبر Firestore Transaction محمي بالقواعد.

### 6.6 أول دخول وإعداد البيانات

1. افتح الموقع بعد النشر.
2. سجّل بالبريد الإداري وكلمة المرور التي عيّنتها من رابط إعادة التعيين.
3. إن أردت Google: فعّل المزود ثم اربطه من Settings.
4. من صفحة **التحديثات** انشر سياسة `config/update` (أو اتركها فارغة إن لم يوجد تحديث).
5. من صفحة **الصيانة** احفظ `config/maintenance` (معطلة افتراضيًا).
6. من Dashboard اضغط نشر بيانات البنك لإنشاء `bankMeta/current`.
7. أنشئ إشعارًا تجريبيًا وتأكد من وصوله للعبة.
8. اختبر كودًا واحدًا وهدية واحدة على حساب لاعب تجريبي.

### 6.7 قيود API Key (موصى به بعد معرفة رابط النشر)

Firebase API Key عام وليس سرًا، لكن يُفضّل تقييده من Google Cloud Console:

- Application restrictions → HTTP referrers.
- أضف نطاقات Hosting:
  - `my-millionaire-legend.web.app/*`
  - `my-millionaire-legend.firebaseapp.com/*`
- أبقِ APIs اللازمة فقط (Identity Toolkit, Firestore, Token Service…).

لا تضف قيودًا تكسر WebView الخاص باللعبة قبل اختبارها؛ اللعبة تستخدم نفس المشروع.

---

## 7. الأمان — ملخص

### Firestore

- Deny by default.
- تحقق من `email_verified`, البريد الثابت, و`admin` Claim في كل كتابة إدارية.
- `hasOnly` للحقول، أنواع/أطوال/قيم للتحقق.
- منع تغيير `createdAt`/`createdBy` في التحديثات الحساسة.
- منع اللاعب من تعديل ملفه إلى UID آخر أو كتابة نتائج لغيره.
- منع تناقص الإحصاءات (`statsMonotonic`).
- منع استرداد الكود نفسه مرتين عبر معاملة + قواعد.
- الإشعارات العامة/الموجهة: كل لاعب يقرأ العام أو ما يستهدفه فقط.
- `auditLogs` للقراءة/الإضافة للمشرف فقط.
- لا يمكن منح Admin عبر كتابة مستند `admins`.

### Storage

- `public/**`: قراءة عامة، كتابة Admin، صور فقط، ≤ 5MB.
- `releases/**`: قراءة عامة، رفع Admin، APK فقط، ≤ 100MB.
- `admin/**`: Admin فقط، ≤ 10MB.
- رفض افتراضي لباقي المسارات.

### نقاط غير مغطاة (بصراحة)

- **App Check غير مفعّل** بسبب تعقيد WebView/الحاجة لإعداد المنصات.
- **Rate limiting** الحقيقي غير منشور (لا Functions). Firebase يطبق حدودًا عامة، والأكواد أحادية الاستخدام.
- **Storage** بلا Bucket؛ لا اختبار سلوكي.
- **Functions** غير منشورة (Spark).
- **قواعد الإنتاج** لم تُنشر بعد، والاختبارات تمت على Emulator.
- **Google/Anonymous** لم يتم اختبارهما على الإنتاج بعد؛ يجب تفعيلهما.
- **Playwright غير قابل للتشغيل على Termux/Android**: تم تثبيت حزمة `playwright`، لكن أمر `npx playwright install chromium` فشل قبل التنزيل لأن Playwright يرفض المنصة `android`، ولا يوجد متصفح نظام متاح.
- `releaseNotes` يتم التحقق من كونها قائمة وطولها الكلي في القواعد؛ التحقق من نوع كل عنصر يتم في العميل.

---

## 8. الاختبارات المنفذة فعليًا

| الاختبار | النتيجة |
|---|---|
| `node --test admin/tests/` (20 اختبارًا) | ناجح |
| مطابقة 2,000 سؤال وبصمات الملفات | ناجح |
| Admin Auth (jsdom + Firebase مزيف) | 22/22 |
| Admin UI (jsdom، 15 سيناريو + كل الصفحات) | ناجح، 0 أخطاء console |
| Firestore Rules Emulator | 73/73 |
| Game Cloud Harness | 36/36 |
| Game Notifications | 97/97 |
| تحقق بنك أسئلة اللعبة (`tests/validate-questions.js`) | PASS — 1,000 سؤال جديد، 0 تحذير |
| Gradle `assembleDebug` | ناجح |
| Storage Rules Emulator loading | ناجح (Syntax/Compile فقط) |

التفاصيل والقيود في `docs/SECURITY-TESTS.md`.

---

## 9. ما يحتاج رابط الموقع بعد النشر

بعد إرسال رابط Admin النهائي سأتحقق من:

1. تسجيل الدخول بالبريد وكلمة المرور.
2. Google بنفس الحساب ورفض حساب Google آخر.
3. بقاء الجلسة في الذاكرة وانتهاؤها عند الإغلاق.
4. قراءة Dashboard وكل الصفحات الـ15 دون أخطاء CSP.
5. نشر تحديث/صيانة/إشعار حقيقي ووصوله للتطبيق.
6. مزامنة لاعب Anonymous، والنتائج، والملف الشخصي.
7. كود أحادي الاستخدام + هدية + ظهورهما في قائمة المكافآت.
8. الحظر ورفعه.
9. العمل Offline ثم flush الطابور عند العودة.
10. رفض الوصول المباشر إلى Firestore دون صلاحية.
11. فحص رؤوس الأمان عبر curl.
12. التأكد أن القواعد المنشورة هي نفس `firestore.rules` المحلية.

### ما أحتاجه منك

- رابط Admin بعد النشر.
- تأكيد أن Google Sign-In مفعّل.
- تأكيد أن Anonymous Auth مفعّل للعبة.
- كلمة مرور الحساب الإداري ستعيّنها أنت (لا ترسلها لي).
- موافقتك قبل تفعيل Storage أو Functions أو App Check.

---

## 10. ملاحظات تشغيلية

- لا تضع كلمة المرور أو Service Account أو OAuth Secret في أي ملف.
- لا ترفع `functions/node_modules` أو مفاتيح.
- لا تعِد تسمية/حذف `firebase.json` أو `firestore.rules` دون تحديث النشر.
- عند تغيير البريد الإداري، يجب تحديث:
  `config.js`, `firestore.rules`, `storage.rules`, `functions/index.js` (والـ Claim).
- عند تعديل الأسئلة محليًا: صدّر QS وحدّث نسخة التطبيق/Admin يدويًا؛ لا تنشر SHA قديمًا.
- عند إضافة أسئلة، أعد توليد الـ manifest:
  ```bash
  node admin/scripts/build-bank-manifest.mjs
  node --test admin/tests/
  ```
- عند تغيير القواعد: أعد تشغيل Emulator Suite قبل النشر.
- بعد النشر، راقب `auditLogs` و`_health` وأخطاء Console.

---

## 11. مشاكل متبقية معروفة

1. Google وAnonymous غير مفعّلين بعد.
2. لم تُنشر القواعد/الفهارس/Hosting.
3. لا Bucket Storage.
4. Functions تحتاج Blaze.
5. `admins/{uid}` و`config/*` و`bankMeta/current` غير موجودة إلا بعد أول استخدام Admin.
6. App Check غير مفعّل.
7. لا Rate Limiting خادمي للأكواد/الطلبات الحساسة.
8. لا اختبار متصفح حقيقي/Playwright؛ تم تثبيت الحزمة، لكن التشغيل غير مدعوم على Android/Termux.
9. لا اختبار إنتاج لـGoogle/Anonymous/WebView.
10. المستويات وبنك الأسئلة ليسا قابلين للتحرير عن بُعد في هذه المرحلة (بالتصميم، حفاظًا على اللعب Offline).
11. رابط النشر واختبار ما بعده بانتظارك.

---

## 12. أوامر سريعة

```bash
# اختبارات Node
cd /data/data/com.termux/files/home/The-Millionaire-Legend
node --test admin/tests/

# بناء APK
./gradlew assembleDebug

# نشر القواعد والفهارس ثم الموقع
cd admin
firebase deploy --only firestore:rules,firestore:indexes
firebase deploy --only hosting

# تشغيل Firestore Emulator (لاختبارات القواعد)
firebase emulators:start --only firestore --project my-millionaire-legend
```

لأي تعديل على القواعد أو الوظائف الحساسة: اختبر أولًا، ثم انشر بموافقة صريحة.
