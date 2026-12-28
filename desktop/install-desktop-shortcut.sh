#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_BIN="$APP_DIR/ALauncher"
ICON_PATH="$APP_DIR/icon.png"
DESKTOP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
DESKTOP_FILE="$DESKTOP_DIR/alauncher.desktop"

if [ ! -f "$APP_BIN" ]; then
  echo "[ERROR] ALauncher binary not found at: $APP_BIN"
  exit 1
fi

chmod +x "$APP_BIN"
mkdir -p "$DESKTOP_DIR"

cat > "$DESKTOP_FILE" <<EOF
[Desktop Entry]
Version=1.0
Type=Application
Name=ALauncher
GenericName=Minecraft Server Launcher
Comment=Create, mod, and manage local Minecraft servers
Exec="$APP_BIN"
Icon=$ICON_PATH
Terminal=false
Categories=Game;Utility;
StartupNotify=true
EOF

chmod +x "$DESKTOP_FILE"
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
fi

echo "Installed ALauncher menu shortcut at: $DESKTOP_FILE"
echo "You can now launch ALauncher from your Xfce / Linux Applications menu."
