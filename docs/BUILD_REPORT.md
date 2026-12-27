# تقرير البناء — أسطورة المليون 0.4.2

تاريخ البناء: 2026-11-02
البيئة: Termux (aarch64 / Android)، OpenJDK 21، Gradle 9.8.2، AGP 9.5.0.

## 1. الإصدار

| المفردة | القيمة |
|---|---|
| versionName | `0.4.2` |
| versionCode | `33` |
| minSdk | 24 |
| compileSdk / targetSdk | 36 / 36 |
| الأداء | debug/release |

## 2. المخرجات

| المهمة | الحالة | الملاحظات |
|---|---|---|
| `:app:compileDebugKotlin` | ناجح | |
| `:app:compileReleaseKotlin` | ناجح | 3 تحذيرات موجودة سابقًا (deprecated NSD API) |
| `:app:assembleRelease` | **نجح** | APK: `app/build/outputs/apk/release/app-release.apk` — 2,346,584 بايت (~2.24 MiB) |
| `:app:lintRelease` | **نجح** | 0 أخطاء / 8 تحذيرات (ملحوظة: استدلالات API قديمة لـ NsdManager) |
| `:app:testDebugUnitTest` | **نجح** | 18/18 PASS |

## 3. مكوّنات البناء

- Kotlin + Android Gradle Plugin + Gradle Kotlin DSL.
- WebView + WebViewAssetLoader.
- لا مكتبات خارجية غير ضرورية في واجهة اللعب.

## 4. محتوى الـAPK

- يحتوي على `assets/www/index.html`.
- يحتوي على `assets/www/css/style.css`, `responsive.css`, `animations.css`.
- يحتوي على JavaScript موحدة بما فيها `assets/www/js/lan-match.js` (محرك المباراة).
- يحتوي على `data/questions.qs`.
- يحتوي على الأيقونات والأصوات والخطوط المحلية.
- الفحص الثابت `static-check.js` أكد المحتوى: **175 PASS / 0 FAIL**.

## 5. التوقيع

- Keystore: `keystore/millionaire-release.jks`.
- Alias: `millionaire`.
- ملاحظة: مفتاح تطوير مرفق.

## 6. الخلاصة

البناء Release ناجح، والاختبارات Unit ناجحة، والـAPK جاهز كنسخة v0.4.2. التشغيل الفعلي على جهاز لا يزال **NOT RUNTIME VERIFIED**.
