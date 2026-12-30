#!/usr/bin/env bash
# Empacota o app desktop (Electron) como AppImage Linux e publica na pasta public/desktop/.
# Uso: ./build-desktop.sh [versão]   (padrão: lê de public/index.html ?v=)
set -e
cd "$(dirname "$0")"

V="${1:-$(grep -oP 'app\.js\?v=\K[\d.]+' public/index.html | head -1)}"
APPDIR="dist-desktop/AppDir"
rm -rf dist-desktop && mkdir -p "$APPDIR/resources/app"

echo "== 1/5 Runtime Electron (na raiz do AppDir)…"
cp -r node_modules/electron/dist/* "$APPDIR/"
mv "$APPDIR/electron" "$APPDIR/plasma-bin"

echo "== 2/5 App (server in-process + web + deps de produção)…"
cp package.json server.js "$APPDIR/resources/app/"
cp -r electron "$APPDIR/resources/app/electron"
cp -r public "$APPDIR/resources/app/public"
# só a árvore de produção (exclui o próprio electron — já embutido acima)
while IFS= read -r p; do
  rel="${p#$(pwd)/}"
  [[ "$rel" == node_modules/electron/* ]] && continue
  mkdir -p "$APPDIR/resources/app/$(dirname "$rel")"
  cp -r "$rel" "$APPDIR/resources/app/$rel"
done < <(npm ls --omit=dev --all --parseable 2>/dev/null | tail -n +2)

echo "== 3/5 AppRun + desktop + ícone…"
cat > "$APPDIR/AppRun" <<EOF
#!/bin/sh
HERE="\$(dirname "\$(readlink -f "\$0")")"
export LD_LIBRARY_PATH="\$HERE:\$LD_LIBRARY_PATH"
exec "\$HERE/plasma-bin" "\$@"
EOF
chmod +x "$APPDIR/AppRun"
cat > "$APPDIR/plasma.desktop" <<EOF
[Desktop Entry]
Name=Plasma
Comment=Seu streaming pessoal
Exec=AppRun
Icon=plasma
Type=Application
Categories=AudioVideo;Video;
EOF
cp public/icon-192.png "$APPDIR/plasma.png"
cp public/icon-192.png "$APPDIR/.DirIcon"

echo "== 4/5 Montando AppImage…"
mkdir -p dist-desktop/tools
TOOL="dist-desktop/tools/appimagetool-x86_64.AppImage"
if [ ! -f "$TOOL" ]; then
  curl -sL -o "$TOOL" https://github.com/AppImage/appimagetool/releases/latest/download/appimagetool-x86_64.AppImage
fi
chmod +x "$TOOL"
cd dist-desktop && ./tools/"$(basename "$TOOL")" --appimage-extract-and-run AppDir "Plasma-${V}-x86_64.AppImage" && cd ..

echo "== 5/5 Publicando…"
mkdir -p public/desktop
cp "dist-desktop/Plasma-${V}-x86_64.AppImage" public/desktop/Plasma-x86_64.AppImage
echo "OK: public/desktop/Plasma-x86_64.AppImage (v$V)"
