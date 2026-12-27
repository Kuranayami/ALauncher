from __future__ import annotations

import argparse
import os
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path

# Ensure project root is importable
_ROOT = Path(__file__).resolve().parent.parent
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))


def _redirect_stdio_silently() -> None:
    """Under pythonw.exe (windowless Windows mode), stdout/stderr are None; route cleanly to log/devnull."""
    try:
        from backend.config import DATA_DIR, ensure_dirs

        ensure_dirs()
        log_path = DATA_DIR / "alauncher_web.log"
        # Truncate oversized logs so disk stays tidy
        if log_path.exists() and log_path.stat().st_size > 2 * 1024 * 1024:
            log_path.unlink(missing_ok=True)
        log_fh = open(log_path, "a", encoding="utf-8", errors="replace")
    except Exception:
        log_fh = open(os.devnull, "w", encoding="utf-8")

    if sys.stdout is None:
        sys.stdout = log_fh
    if sys.stderr is None:
        sys.stderr = log_fh


def _is_healthy(host: str, port: int, timeout: float = 0.5) -> bool:
    url = f"http://{host}:{port}/api/health"
    try:
        req = urllib.request.Request(url, headers={"Host": f"{host}:{port}"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status == 200
    except Exception:
        return False


def main() -> int:
    _redirect_stdio_silently()

    parser = argparse.ArgumentParser(description="ALauncher Silent Local Web Server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true", help="Start silently without opening a browser tab")
    args = parser.parse_args()

    url = f"http://{args.host}:{args.port}"

    # If ALauncher is already running (from website or ALauncher.exe), just open the browser tab and exit!
    if _is_healthy(args.host, args.port):
        if not args.no_browser:
            webbrowser.open(url)
        return 0

    import uvicorn
    from backend.main import app, register_shutdown_hook

    config = uvicorn.Config(
        app=app,
        host=args.host,
        port=args.port,
        log_config=None,
        access_log=False,
    )
    server = uvicorn.Server(config)

    def _graceful_stop() -> None:
        server.should_exit = True

    register_shutdown_hook(_graceful_stop)

    if not args.no_browser:
        def _open_when_ready() -> None:
            deadline = time.time() + 15.0
            while time.time() < deadline:
                if _is_healthy(args.host, args.port, timeout=0.4):
                    webbrowser.open(url)
                    return
                time.sleep(0.15)

        threading.Thread(target=_open_when_ready, name="alauncher-open-browser", daemon=True).start()

    server.run()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
