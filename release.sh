#!/usr/bin/env bash
# Release do Plasma: builda o APK, publica no Pages (APK + versão) e envia pro git.
# Uso: ./release.sh "notas da versão"
set -e
cd "$(dirname "$0")"

NOTES="${1:-}"

echo "== 1/5 Espelhando web + sincronizando Capacitor…"
for f in app.js cloudAdapter.js index.html styles.css sw.js manifest.json download.html app-version.json vendor; do
  cp -r "public/$f" "mobile/plasma-android/www/$f" 2>/dev/null || cp "public/$f" "mobile/plasma-android/www/$f"
done
cd mobile/plasma-android && npx cap sync android >/dev/null 2>&1 && cd ../..

echo "== 2/5 Buildando APK…"
cd mobile/plasma-android/android && mise x java@temurin-21.0.13.1+2.0.LTS -- ./gradlew assembleDebug -q && cd ../../..

echo "== 3/5 Publicando APK + versão…"
mkdir -p public/apk
cp mobile/plasma-android/android/app/build/outputs/apk/debug/app-debug.apk public/apk/Plasma.apk
V=$(grep -oP 'app\.js\?v=\K[\d.]+' public/index.html | head -1)
printf '{ "version": "%s", "apkDate": "%s", "notes": "%s" }\n' "$V" "$(date '+%d/%m/%Y %H:%M')" "$NOTES" > public/app-version.json
test -f mobile/plasma-android/android/app/build/outputs/apk/debug/app-debug.apk || { echo "ERRO: APK nao foi gerado"; exit 1; }

echo "== 4/5 Enviando…"
git add -A
git commit -q -m "Release v$V ${NOTES:+— $NOTES}" || echo "(nada a commitar)"
git push origin main -q

echo "== 5/5 OK!"
echo "   App/PWA : https://angelogcc.github.io/Plasma/"
echo "   Download: https://angelogcc.github.io/Plasma/download.html"
echo "   Versão publicada: v$V (o app avisa sozinho quando ficar pra trás)"
