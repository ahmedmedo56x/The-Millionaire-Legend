#!/data/data/com.termux/files/usr/bin/bash
# نشر اللعبة واللوحة على موقعين منفصلين.
# اللعبة: https://my-millionaire-legend.web.app
# اللوحة: https://my-millionaire-admin.web.app
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
DEP="$ROOT/deploy"

VERSION="$(grep -oPm1 '(?<=versionName = ")[^"]+' "$ROOT/app/build.gradle.kts" | tr -d '\"')"
APK="$ROOT/app/build/outputs/apk/release/app-release.apk"
RELEASE_ZIP="$DEP/game/releases/app-release-$VERSION.zip"

# 1) نسخة اللعبة (www) — نحافظ على مجلد releases الموجود.
mkdir -p "$DEP/game"
cp -a "$ROOT/app/src/main/assets/www/." "$DEP/game/"

# 2) حزمة APK (ZIP) لتحديثات التطبيق — تُبنى من الـ Release الموقّع الحالي
#    وتُرفع إلى /releases/ على Hosting.
mkdir -p "$DEP/game/releases"
rm -f "$RELEASE_ZIP"
python3 - "$APK" "$RELEASE_ZIP" <<'PY'
import sys, os, zipfile
src, dst = sys.argv[1], sys.argv[2]
with open(src, 'rb') as f, zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as z:
    z.write(src, arcname=os.path.basename(src))
PY

# 3) نسخة اللوحة — ملفات النشر فقط، بدون أسرار أو قواعد أو مستندات.
rm -rf "$DEP/admin"
mkdir -p "$DEP/admin"
cp -a \
  "$ROOT/admin/index.html" \
  "$ROOT/admin/config.js" \
  "$ROOT/admin/firebase-config.js" \
  "$ROOT/admin/admin.js" \
  "$ROOT/admin/admin-core.js" \
  "$ROOT/admin/admin-cloud.js" \
  "$ROOT/admin/admin-i18n.js" \
  "$ROOT/admin/admin.css" \
  "$DEP/admin/"
cp -a "$ROOT/admin/fonts" "$ROOT/admin/vendor" "$ROOT/admin/data" "$DEP/admin/"

# 4) نشر الموقعين.
cd "$DEP"
firebase deploy --only hosting:admin,hosting:game --project my-millionaire-legend
