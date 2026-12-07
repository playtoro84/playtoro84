#!/usr/bin/env bash
# Compila l'APK di Pixel Rows senza Gradle (aapt2 + javac + d8 + apksigner).
# Richiede: JDK 17, Android SDK con build-tools 34.0.0 e platforms/android-34.
#
# Ogni build prende un versionCode piu' alto (android/version-code) e firma con
# lo stesso keystore (android/debug.keystore): l'APK si installa SOPRA quello
# vecchio, senza disinstallare.
#
# Insieme all'APK viene prodotta pixel-rows.html: la stessa versione in un solo
# file HTML autonomo, per iPhone/iPad (Safari) e per condividerla via mail.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
JAVA_HOME="${JAVA_HOME:-$HOME/toolchain/jdk}"
SDK="${ANDROID_SDK_ROOT:-$HOME/android-sdk}"
BT="$SDK/build-tools/34.0.0"
PLATFORM="$SDK/platforms/android-34/android.jar"
OUT="$ROOT/pixel-rows.apk"

command -v "$JAVA_HOME/bin/javac" >/dev/null 2>&1 || { echo "ERRORE: JDK non trovato ($JAVA_HOME)"; exit 1; }
[ -x "$BT/aapt2" ] || { echo "ERRORE: Android SDK non trovato ($SDK)"; exit 1; }
[ -f "$PLATFORM" ] || { echo "ERRORE: manca $PLATFORM"; exit 1; }

export PATH="$JAVA_HOME/bin:$PATH"

# ---- versione crescente ----
VF="$ROOT/android/version-code"
LAST="$(cat "$VF" 2>/dev/null || echo 1)"
case "$LAST" in ''|*[!0-9]*) LAST=1 ;; esac
VCODE=$((LAST + 1))
VNAME="1.$VCODE"
printf '%s\n' "$VCODE" > "$VF"
echo "versione: $VNAME (versionCode $VCODE)"

cd "$ROOT/android"
rm -rf build
mkdir -p build/gen build/classes build/dex assets

# sorgenti web dentro l'APK
cp -f "$ROOT/web/index.html" "$ROOT/web/style.css" "$ROOT/web/game.js" assets/
sed -i "s|content=\"dev\"|content=\"$VNAME\"|" assets/index.html

echo "== risorse =="
# manifest generato con la versione giusta (aapt2 non sovrascrive quella del file)
sed -e "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$VCODE\"/" \
    -e "s/android:versionName=\"[^\"]*\"/android:versionName=\"$VNAME\"/" \
    AndroidManifest.xml > build/AndroidManifest.xml
grep -o 'android:version[^ ]*' build/AndroidManifest.xml | head -2
"$BT/aapt2" compile --dir res -o build/res.zip
"$BT/aapt2" link -o build/base.apk -I "$PLATFORM" \
  --manifest build/AndroidManifest.xml -A assets build/res.zip \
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

# keystore SEMPRE lo stesso: e' quello che permette l'aggiornamento
KS="$ROOT/android/debug.keystore"
if [ ! -f "$KS" ]; then
  echo "creo il keystore (una volta sola)"
  keytool -genkeypair -keystore "$KS" -storepass android -keypass android \
    -alias androiddebugkey -dname "CN=Android Debug,O=Android,C=US" \
    -keyalg RSA -keysize 2048 -validity 10000 >/dev/null 2>&1
fi
"$BT/apksigner" sign --ks "$KS" --ks-pass pass:android --key-pass pass:android \
  --ks-key-alias androiddebugkey --out "$OUT" build/aligned.apk
"$BT/apksigner" verify "$OUT"

echo "== versione html =="
bash "$ROOT/tools/build-html.sh" "$VNAME"

echo "== versione installabile (PWA) =="
bash "$ROOT/tools/build-webapp.sh" "$VNAME"

echo "== controllo =="
"$BT/aapt2" dump badging "$OUT" > build/badging.txt
head -1 build/badging.txt
ls -lh "$OUT" "$ROOT/pixel-rows.html" "$ROOT/pixel-rows-webapp.zip"
