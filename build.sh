#!/usr/bin/env bash
# يرفع رقم البناء في مكان واحد وبيتحقق إن اسم الكاش مش مكتوب بإيد.
set -euo pipefail
NEW="${1:-}"
[ -n "$NEW" ] || { echo "usage: ./build.sh 2026-12-10-111"; exit 2; }
OLD=$(grep -o "window.QMS_BUILD = '[^']*'" index.html | head -1 | sed "s/.*'\(.*\)'/\1/")
[ -n "$OLD" ] || { echo "FAIL: build string not found in index.html"; exit 1; }
echo "build: $OLD -> $NEW"
sed -i "s/$OLD/$NEW/g" index.html sw.js

# 1) sw.js ممنوع يحمل اسم كاش مكتوب بإيد
if grep -qE "CACHE *= *['\"]qms-[0-9]" sw.js; then
  echo "FAIL: sw.js has a hand-typed cache name again"; exit 1
fi
# 2) sw.js لازم يشتق الاسم من ?v=
grep -q "searchParams.get('v')" sw.js || { echo "FAIL: sw.js does not derive the cache name from ?v="; exit 1; }
# 3) التسجيل لازم يبعت رقم البناء في رابط العامل
grep -q "register('sw.js?v=' + " index.html || { echo "FAIL: service worker registration does not pass ?v=<build>"; exit 1; }
# 4) رقم البناء لازم يطابق اللي في sw.js كاحتياطي
SWF=$(grep -o "FALLBACK = '[^']*'" sw.js | head -1 | sed "s/.*'\(.*\)'/\1/")
[ "$SWF" = "$NEW" ] || { echo "FAIL: sw.js fallback build ($SWF) != $NEW"; exit 1; }
echo "OK: build $NEW, cache name derived from ?v=$NEW, no hand-typed cache name"
