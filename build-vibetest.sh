#!/usr/bin/env bash
# Compila vibe-test.apk: app separata per provare la vibrazione al tocco.
# Pacchetto com.pixelblocks.vibetest, quindi convive con Pixel Rows.
# Stessa firma e stessi strumenti di build.sh (niente Gradle).
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
JAVA_HOME="${JAVA_HOME:-$HOME/toolchain/jdk}"
SDK="${ANDROID_SDK_ROOT:-$HOME/android-sdk}"
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
OUT="$ROOT/vibe-test.apk"
SRC="$ROOT/vibetest"

command -v "$JAVA_HOME/bin/javac" >/dev/null 2>&1 || { echo "ERRORE: JDK non trovato ($JAVA_HOME)"; exit 1; }
[ -x "$BT/aapt2" ] || { echo "ERRORE: Android SDK non trovato ($SDK)"; exit 1; }
[ -f "$PLATFORM" ] || { echo "ERRORE: manca $PLATFORM"; exit 1; }

export PATH="$JAVA_HOME/bin:$PATH"

VF="$SRC/version-code"
LAST="$(cat "$VF" 2>/dev/null || echo 0)"
case "$LAST" in ''|*[!0-9]*) LAST=0 ;; esac
VCODE=$((LAST + 1))
printf '%s\n' "$VCODE" > "$VF"
echo "versione: 1.$VCODE (versionCode $VCODE)"

cd "$SRC"
rm -rf build
mkdir -p build/gen build/classes build/dex build/res
cp -R res/. build/res/

# icone prese dal gioco, cosi' l'app ha un'icona vera
for d in "$ROOT"/android/res/mipmap-*; do
  n="$(basename "$d")"
  if [ -f "$d/ic_launcher.png" ]; then
    mkdir -p "build/res/$n"
    cp -f "$d/ic_launcher.png" "build/res/$n/"
  fi
done

echo "== risorse =="
sed -e "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$VCODE\"/" \
    -e "s/android:versionName=\"[^\"]*\"/android:versionName=\"1.$VCODE\"/" \
    AndroidManifest.xml > build/AndroidManifest.xml
grep -o 'android:version[^ ]*' build/AndroidManifest.xml | head -2
"$BT/aapt2" compile --dir build/res -o build/res.zip
"$BT/aapt2" link -o build/base.apk -I "$PLATFORM" \
  --manifest build/AndroidManifest.xml build/res.zip \
  --java build/gen --min-sdk-version 21 --target-sdk-version 34

echo "== java =="
javac -source 8 -target 8 -bootclasspath "$PLATFORM" -encoding UTF-8 \
  -d build/classes $(find java build/gen -name '*.java')

echo "== dex =="
"$BT/d8" --min-api 21 --lib "$PLATFORM" --output build/dex $(find build/classes -name '*.class')

cp build/base.apk build/unsigned.apk
(cd build/dex && zip -q -X ../unsigned.apk classes.dex)

echo "== allineamento e firma =="
"$BT/zipalign" -f -p 4 build/unsigned.apk build/aligned.apk

KS="$ROOT/android/debug.keystore"
[ -f "$KS" ] || { echo "ERRORE: manca $KS (esegui prima build.sh)"; exit 1; }
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:android --key-pass pass:android \
  --ks-key-alias androiddebugkey --out "$OUT" build/aligned.apk
"$BT/apksigner" verify "$OUT"

echo "== controllo =="
"$BT/aapt2" dump badging "$OUT" > build/badging.txt
head -1 build/badging.txt
ls -lh "$OUT"
