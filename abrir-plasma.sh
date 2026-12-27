#!/usr/bin/env bash
set -euo pipefail

DIR="/home/angelo/Plasma"
cd "$DIR"

if command -v electron43 >/dev/null 2>&1; then
  exec electron43 "$DIR" --ozone-platform-hint=auto --class=plasma "$@"
elif [[ -x "$DIR/node_modules/.bin/electron" ]]; then
  exec "$DIR/node_modules/.bin/electron" "$DIR" --ozone-platform-hint=auto --class=plasma "$@"
else
  echo "Electron não encontrado. Instale electron43 ou execute npm install em $DIR." >&2
  exit 1
fi
