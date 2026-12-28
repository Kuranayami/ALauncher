#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "============================================================"
echo "  ALauncher - Linux Desktop Binary Builder"
echo "============================================================"

if [ ! -d ".venv-linux" ]; then
  echo "[1/4] Creating Python virtual environment (with system GTK/GI packages)..."
  python3 -m venv --system-site-packages .venv-linux
fi

source .venv-linux/bin/activate

echo "[2/4] Installing Python & PyInstaller dependencies..."
python -m pip install --upgrade pip >/dev/null
python -m pip install -r requirements-desktop.txt

echo "[3/4] Building frontend bundle..."
(cd frontend && npm ci && npm run build)

echo "[4/4] Generating icon & compiling dist/ALauncher..."
python desktop/generate_icon.py
python -m PyInstaller --noconfirm --clean desktop/ALauncher.spec

chmod +x dist/ALauncher

# Package clean downloadable tarball for Linux Xfce users
STAGE="dist/ALauncher-Linux-x64"
rm -rf "$STAGE" "dist/ALauncher-Linux-x64.tar.gz"
mkdir -p "$STAGE"
cp dist/ALauncher "$STAGE/ALauncher"
cp desktop/icon.png "$STAGE/icon.png"
cp desktop/install-desktop-shortcut.sh "$STAGE/install-desktop-shortcut.sh"
cp desktop/README-LINUX.txt "$STAGE/README-LINUX.txt"
chmod +x "$STAGE/ALauncher" "$STAGE/install-desktop-shortcut.sh"
tar -C dist -czf dist/ALauncher-Linux-x64.tar.gz ALauncher-Linux-x64

echo ""
echo "DONE! Built:"
echo "  - dist/ALauncher"
echo "  - dist/ALauncher-Linux-x64.tar.gz"
