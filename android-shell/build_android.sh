#!/bin/bash
# Build + sign one Android app: APK (installable) and AAB (Play upload).
#   usage: KS_PW=... ./build_android.sh hse [versionCode] [versionName]
# Paths come from the environment so the same script runs on any machine.
set -euo pipefail

APP=${1:?app: hse|qms}
VCODE=${2:-1}
VNAME=${3:-1.0.0}

KIT=$(cd "$(dirname "$0")" && pwd)
ROOT=${KIT}/$APP
OUT=${OUT_DIR:-/downloads/out}/$APP
KS=${KS:-/downloads/keys/instinct-apps-upload.jks}
BTJAR=${BTJAR:-/downloads/kit/bundletool.jar}
BT=${BT:-$(ls -d "$HOME"/android-sdk/build-tools/36.* 2>/dev/null | head -1)}
PLAT=${PLAT:-$(ls "$HOME"/android-sdk/platforms/android-3*/android.jar 2>/dev/null | head -1)}
JAVA_HOME=${JAVA_HOME:-$(ls -d "$HOME"/tc/jdk-17* 2>/dev/null | head -1)}
export JAVA_HOME PATH="$JAVA_HOME/bin:$PATH"
export LANG=C.UTF-8 LC_ALL=C.UTF-8   # Arabic literals in the Java sources

if [ "${SKIP_SIGN:-0}" != "1" ]; then
  : "${KS_PW:?KS_PW is empty - read it from the vault, never from disk}"
fi
[ -f "$KS" ] || { echo "FATAL: keystore not found: $KS"; exit 2; }
[ -d "$BT" ] || { echo "FATAL: android build-tools not found: $BT"; exit 2; }
[ -f "$PLAT" ] || { echo "FATAL: android platform jar not found: $PLAT"; exit 2; }

rm -rf "$ROOT/build" "$OUT"
mkdir -p "$ROOT/build/gen" "$ROOT/build/classes" "$ROOT/build/dex" "$OUT"

echo "== aapt2 compile =="
"$BT/aapt2" compile --dir "$ROOT/res" -o "$ROOT/build/res.zip"

echo "== aapt2 link (binary, for APK) =="
"$BT/aapt2" link -o "$ROOT/build/base.apk" -I "$PLAT" \
  --manifest "$ROOT/AndroidManifest.xml" -A "$ROOT/assets" \
  --java "$ROOT/build/gen" --min-sdk-version 24 --target-sdk-version 36 \
  --version-code "$VCODE" --version-name "$VNAME" "$ROOT/build/res.zip"

echo "== javac =="
find "$ROOT/src" "$ROOT/build/gen" -name '*.java' > "$ROOT/build/sources.txt"
if ! javac -encoding UTF-8 -J-Dfile.encoding=UTF-8 --release 11 -classpath "$PLAT" \
      -d "$ROOT/build/classes" @"$ROOT/build/sources.txt" 2> "$ROOT/build/javac.log"; then
  grep -v 'uses unchecked\|deprecat' "$ROOT/build/javac.log" || true
  echo "FATAL: javac failed - the sources above did not compile"
  exit 1
fi
grep -v 'uses unchecked\|deprecat' "$ROOT/build/javac.log" || true

echo "== d8 =="
(cd "$ROOT/build/classes" && find . -name '*.class' > "$ROOT/build/classes.txt")
"$BT/d8" --release --min-api 24 --lib "$PLAT" --output "$ROOT/build/dex" \
  $(sed "s|^\./|$ROOT/build/classes/|" "$ROOT/build/classes.txt" | tr '\n' ' ')

echo "== assemble APK =="
cp "$ROOT/build/base.apk" "$ROOT/build/app.apk"
(cd "$ROOT/build/dex" && zip -q -X "$ROOT/build/app.apk" classes.dex)
"$BT/zipalign" -f -p 4 "$ROOT/build/app.apk" "$ROOT/build/app-aligned.apk"

APK="$OUT/${APP}-${VNAME}-release.apk"
if [ "${SKIP_SIGN:-0}" = "1" ]; then
  cp "$ROOT/build/app-aligned.apk" "$APK"
else
  "$BT/apksigner" sign --ks "$KS" --ks-pass env:KS_PW --ks-key-alias "$APP" \
    --key-pass env:KS_PW --out "$APK" "$ROOT/build/app-aligned.apk"
  "$BT/apksigner" verify --print-certs "$APK" | head -6
fi

echo "== aapt2 link (proto, for AAB) =="
"$BT/aapt2" link --proto-format -o "$ROOT/build/base-proto.apk" -I "$PLAT" \
  --manifest "$ROOT/AndroidManifest.xml" -A "$ROOT/assets" \
  --min-sdk-version 24 --target-sdk-version 36 \
  --version-code "$VCODE" --version-name "$VNAME" "$ROOT/build/res.zip"

rm -rf "$ROOT/build/aab"
mkdir -p "$ROOT/build/aab/base"
(cd "$ROOT/build/aab/base" && unzip -q ../../base-proto.apk)
# aapt2 puts the manifest at the module root; bundletool wants manifest/AndroidManifest.xml
if [ -f "$ROOT/build/aab/base/AndroidManifest.xml" ]; then
  mkdir -p "$ROOT/build/aab/base/manifest"
  mv "$ROOT/build/aab/base/AndroidManifest.xml" "$ROOT/build/aab/base/manifest/AndroidManifest.xml"
fi
mkdir -p "$ROOT/build/aab/base/dex"
cp "$ROOT/build/dex/classes.dex" "$ROOT/build/aab/base/dex/classes.dex"
(cd "$ROOT/build/aab/base" && zip -q -X -r ../base.zip .)

AAB="$OUT/${APP}-${VNAME}-release.aab"
java -jar "$BTJAR" build-bundle --modules="$ROOT/build/aab/base.zip" --output="$AAB"
if [ "${SKIP_SIGN:-0}" != "1" ]; then
  PWF=$(mktemp); printf '%s' "$KS_PW" > "$PWF"; chmod 600 "$PWF"
  jarsigner -keystore "$KS" -storepass:file "$PWF" -keypass:file "$PWF" \
    -sigalg SHA256withRSA -digestalg SHA-256 "$AAB" "$APP"
  rm -f "$PWF"
fi

echo "== verify bundle =="
java -jar "$BTJAR" validate --bundle="$AAB" && echo "bundle valid"
java -jar "$BTJAR" build-apks --bundle="$AAB" --output="$ROOT/build/universal.apks" --mode=universal >/dev/null
(cd "$ROOT/build" && unzip -o -q universal.apks universal.apk)
"$BT/aapt2" dump badging "$ROOT/build/universal.apk" \
  | grep -E "^package|uses-permission|uses-feature|application-label|sdkVersion|targetSdkVersion" | head -14

echo "== CAPABILITY CHECK (a shell that cannot export files is not shippable) =="
MISSING=""
for sym in saveBase64 openBase64 printHtml onDownloadStart shouldInterceptRequest goOnline applyUpdate; do
  grep -qa "$sym" "$ROOT/build/dex/classes.dex" || MISSING="$MISSING $sym"
done
if [ -n "$MISSING" ]; then
  echo "FATAL: the built app is missing:$MISSING"
  exit 1
fi
echo "capabilities ok: export/save, open, print-html, downloads, bundled-asset serving"

echo "== results =="
ls -l "$APK" "$AAB"
sha256sum "$APK" "$AAB"
