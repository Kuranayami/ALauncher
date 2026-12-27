#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "============================================================"
echo "  ALauncher - Local Minecraft Server Launcher"
echo "============================================================"

PYTHON_BIN="${PYTHON_BIN:-python3}"
if ! command -v "$PYTHON_BIN" >/dev/null 2>&1; then
  echo "[ERROR] python3 (3.10+) was not found on your PATH."
  exit 1
fi

if [ ! -x ".venv/bin/python" ]; then
  echo "[Setup] Creating isolated Python virtual environment (.venv)..."
  "$PYTHON_BIN" -m venv .venv
fi

VENV_PY=".venv/bin/python"

if ! "$VENV_PY" -c "import fastapi, uvicorn, psutil, httpx, tomlkit, yaml" >/dev/null 2>&1; then
  echo "[Setup] Installing Python dependencies from requirements.txt..."
  "$VENV_PY" -m pip install --upgrade pip >/dev/null
  "$VENV_PY" -m pip install -r requirements.txt
fi

if [ ! -f "frontend/dist/index.html" ]; then
  echo "[Setup] Building web UI (first-time setup)..."
  if ! command -v npm >/dev/null 2>&1; then
    echo "[ERROR] Node.js (npm) is required to build the frontend on first run."
    echo "Install Node.js LTS from https://nodejs.org/ and re-run ./start-alauncher.sh."
    exit 1
  fi
  (cd frontend && npm install && npm run build)
fi

URL="http://127.0.0.1:8765"
echo ""
echo "  Starting ALauncher strictly on $URL"
echo "  Press Ctrl+C to stop ALauncher cleanly."
echo "============================================================"

if command -v xdg-open >/dev/null 2>&1; then
  (sleep 1.5 && xdg-open "$URL" >/dev/null 2>&1 || true) &
elif command -v open >/dev/null 2>&1; then
  (sleep 1.5 && open "$URL" >/dev/null 2>&1 || true) &
fi

exec "$VENV_PY" -m uvicorn backend.main:app --host 127.0.0.1 --port 8765 --no-access-log --log-level warning
