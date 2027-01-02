from __future__ import annotations

import asyncio
import hmac
import json
import os
import platform
import re
import secrets
import shutil
import subprocess
import tarfile
import time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

import httpx

from .config import DATA_DIR, USER_AGENT, ensure_dirs, safe_resolve_child
from .security import (
    MAX_ARCHIVE_FILES,
    MAX_RUNTIME_UNCOMPRESSED_BYTES,
    clean_subprocess_env,
    validate_download_url,
    verify_file_hash,
)

CLOUDFLARED_RELEASES_API = "https://api.github.com/repos/cloudflare/cloudflared/releases/latest"
CLOUDFLARED_DIR = DATA_DIR / "cloudflared"
CLOUDFLARED_META_FILE = CLOUDFLARED_DIR / "meta.json"
IS_WINDOWS = platform.system() == "Windows"
CLOUDFLARED_BIN_NAME = "cloudflared.exe" if IS_WINDOWS else "cloudflared"

REMOTE_SESSION_COOKIE = "alauncher_remote_session"
SESSION_TTL_SECONDS = 12 * 3600  # 12 hours max per session
AUTH_FAIL_WINDOW_SECONDS = 300
AUTH_FAIL_MAX = 10

_TRYCLOUDFLARE_URL_RE = re.compile(r"https://([a-z0-9-]+\.trycloudflare\.com)\b", re.IGNORECASE)
_TRYCLOUDFLARE_HOST_RE = re.compile(r"^[a-z0-9-]+\.trycloudflare\.com$", re.IGNORECASE)


def _select_cloudflared_asset(assets: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Pick the official cloudflared binary matching this OS and CPU architecture."""
    sys_name = platform.system().lower()
    machine = platform.machine().lower()
    by_name = {a.get("name", ""): a for a in assets}

    candidates: list[str] = []
    if sys_name == "windows":
        if machine in ("amd64", "x86_64", "x64"):
            candidates = ["cloudflared-windows-amd64.exe"]
        else:
            candidates = ["cloudflared-windows-386.exe"]
    elif sys_name == "darwin":
        if machine in ("arm64", "aarch64"):
            candidates = ["cloudflared-darwin-arm64.tgz"]
        else:
            candidates = ["cloudflared-darwin-amd64.tgz"]
    else:
        if machine in ("arm64", "aarch64"):
            candidates = ["cloudflared-linux-arm64"]
        elif machine.startswith("armv7") or machine.startswith("arm"):
            candidates = ["cloudflared-linux-arm"]
        elif machine in ("i386", "i686", "x86"):
            candidates = ["cloudflared-linux-386"]
        else:
            candidates = ["cloudflared-linux-amd64"]

    for name in candidates:
        if name in by_name:
            return by_name[name]
    return None


def get_cloudflared_binary_path() -> Path | None:
    ensure_dirs()
    CLOUDFLARED_DIR.mkdir(parents=True, exist_ok=True)
    managed = CLOUDFLARED_DIR / CLOUDFLARED_BIN_NAME
    if managed.exists() and managed.is_file():
        return managed
    sys_bin = shutil.which("cloudflared")
    if sys_bin:
        return Path(sys_bin)
    return None


def _load_meta() -> dict[str, Any]:
    if not CLOUDFLARED_META_FILE.exists():
        return {}
    try:
        return json.loads(CLOUDFLARED_META_FILE.read_text(encoding="utf-8", errors="replace"))
    except Exception:
        return {}


def _save_meta(meta: dict[str, Any]) -> None:
    CLOUDFLARED_DIR.mkdir(parents=True, exist_ok=True)
    CLOUDFLARED_META_FILE.write_text(json.dumps(meta, indent=2), encoding="utf-8")


async def install_cloudflared(
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Download and SHA-256 verify the official Cloudflare Tunnel client (cloudflared) from GitHub Releases."""
    ensure_dirs()
    CLOUDFLARED_DIR.mkdir(parents=True, exist_ok=True)
    if progress_cb:
        progress_cb(5.0, "Checking latest official Cloudflare cloudflared release...")

    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/vnd.github+json",
    }
    async with httpx.AsyncClient(timeout=60.0, follow_redirects=True, headers=headers) as client:
        resp = await client.get(CLOUDFLARED_RELEASES_API)
        resp.raise_for_status()
        release = resp.json()
        tag = str(release.get("tag_name") or "latest")
        assets = release.get("assets") or []
        asset = _select_cloudflared_asset(assets)
        if not asset:
            raise RuntimeError(
                f"No official cloudflared binary found for {platform.system()}/{platform.machine()}."
            )

        asset_name = str(asset["name"])
        dl_url = validate_download_url(str(asset["browser_download_url"]))
        total_size = int(asset.get("size") or 0)
        digest_raw = str(asset.get("digest") or "")
        expected_sha256 = (
            digest_raw.split(":", 1)[1].strip()
            if digest_raw.lower().startswith("sha256:")
            else None
        )

        tmp_path = CLOUDFLARED_DIR / f".download_{asset_name}.tmp"
        if progress_cb:
            progress_cb(12.0, f"Downloading {asset_name} ({tag})...")

        downloaded = 0
        async with client.stream("GET", dl_url) as stream:
            stream.raise_for_status()
            if not total_size:
                total_size = int(stream.headers.get("content-length") or 0)
            with tmp_path.open("wb") as fh:
                async for chunk in stream.aiter_bytes(chunk_size=131072):
                    fh.write(chunk)
                    downloaded += len(chunk)
                    if progress_cb and total_size > 0:
                        pct = 12.0 + (downloaded / total_size) * 68.0
                        progress_cb(
                            pct,
                            f"Downloading cloudflared {tag} ({downloaded / 1048576:.1f} / {total_size / 1048576:.1f} MB)...",
                        )

    if expected_sha256:
        if progress_cb:
            progress_cb(84.0, "Verifying SHA-256 checksum...")
        await asyncio.to_thread(verify_file_hash, tmp_path, expected_sha256, "sha256")

    if progress_cb:
        progress_cb(90.0, "Installing cloudflared binary...")

    final_bin = CLOUDFLARED_DIR / CLOUDFLARED_BIN_NAME

    def _finalize() -> None:
        if asset_name.endswith((".tgz", ".tar.gz")):
            staging = CLOUDFLARED_DIR / ".extract_staging"
            if staging.exists():
                shutil.rmtree(staging, ignore_errors=True)
            staging.mkdir(parents=True, exist_ok=True)
            remaining = MAX_RUNTIME_UNCOMPRESSED_BYTES
            try:
                with tarfile.open(tmp_path, "r:gz") as tf:
                    members = tf.getmembers()
                    if len(members) > MAX_ARCHIVE_FILES:
                        raise ValueError("Archive has too many entries")
                    for member in members:
                        if member.issym() or member.islnk() or not member.isfile():
                            continue
                        dest = safe_resolve_child(staging, member.name)
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        src = tf.extractfile(member)
                        if src is None:
                            continue
                        with src, dest.open("wb") as dst:
                            while True:
                                chunk = src.read(65536)
                                if not chunk:
                                    break
                                remaining -= len(chunk)
                                if remaining < 0:
                                    raise ValueError("Archive exceeded safe extraction limit")
                                dst.write(chunk)
                found = next((p for p in staging.rglob("cloudflared") if p.is_file()), None)
                if not found:
                    raise RuntimeError("Downloaded archive did not contain cloudflared binary")
                shutil.copy2(found, final_bin)
            finally:
                shutil.rmtree(staging, ignore_errors=True)
                tmp_path.unlink(missing_ok=True)
        else:
            if final_bin.exists():
                final_bin.unlink(missing_ok=True)
            tmp_path.rename(final_bin)

        if not IS_WINDOWS:
            os.chmod(final_bin, 0o755)

    await asyncio.to_thread(_finalize)
    meta = {
        "version": tag,
        "asset_name": asset_name,
        "sha256": expected_sha256,
        "installed_at": datetime.now(timezone.utc).isoformat(),
    }
    _save_meta(meta)
    return {"binary_path": str(final_bin.resolve()), **meta}


def _mask_ip(raw_ip: str) -> str:
    clean = (raw_ip or "").strip()
    if not clean:
        return "unknown"
    if ":" in clean:
        parts = clean.split(":")
        return ":".join(parts[:3]) + ":…"
    parts = clean.split(".")
    if len(parts) == 4:
        return f"{parts[0]}.{parts[1]}.•.•"
    return "remote"


def is_cloudflare_or_proxied_request(headers: Any) -> bool:
    """Detect any request arriving through Cloudflare Quick Tunnel or a reverse proxy."""
    host = (headers.get("host") or "").strip().lower().split(":", 1)[0]
    if host.endswith(".trycloudflare.com"):
        return True
    for h in ("cf-connecting-ip", "cf-ray", "cf-visitor", "x-forwarded-for", "x-forwarded-host"):
        if headers.get(h):
            return True
    return False


def is_remote_request_blocked_route(method: str, path: str, safe_mode: bool) -> str | None:
    """Return a denial reason if this route is forbidden over the shared remote control link."""
    p = path.rstrip("/") or "/"
    m = method.upper()

    # Always host-only (even in Full Co-Admin mode!) — protects host OS, secrets & credentials
    if p in (
        "/api/system/shutdown",
        "/api/system/open-browser",
        "/api/system/pick-folder",
        "/api/desktop/show",
        "/api/servers/import/inspect-folder",
        "/api/servers/import/folder",
        "/api/settings",
        "/api/settings/test-discord",
        "/api/playit/reset",
        "/api/playit/login-url",
        "/api/sklauncher/status",
        "/api/public-servers/join-sklauncher",
        "/api/tailscale/install",
        "/api/tailscale/login",
        "/api/tailscale/open-invite",
        "/api/tailscale/auto-setup",
        "/api/tailscale/auto-fill",
        "/api/tailscale/open-share-console",
        "/api/app/update/apply",
    ):
        return "This action is restricted to the host PC for security."

    if p.endswith("/open-folder"):
        return "Opening local folders is restricted to the host PC."

    if p.startswith("/api/remote/") and p not in ("/api/remote/auth", "/api/remote/session", "/api/remote/logout"):
        return "Managing remote sharing links is restricted to the host PC."

    # Additional guardrails when Safe Co-Admin Mode is ON (default!)
    if safe_mode:
        if m == "DELETE" and re.fullmatch(r"/api/servers/[a-z0-9_-]+", p):
            return "Safe Co-Admin mode prevents deleting servers. Ask the host to enable Full Co-Admin."
        if m == "DELETE" and re.fullmatch(r"/api/servers/[a-z0-9_-]+/files", p):
            return "Safe Co-Admin mode prevents deleting server files."
        if m == "POST" and re.fullmatch(r"/api/servers/[a-z0-9_-]+/worlds/reset", p):
            return "Safe Co-Admin mode prevents resetting world dimensions."
        if re.fullmatch(r"/api/servers/[a-z0-9_-]+/backups/[^/]+/restore", p) and m == "POST":
            return "Safe Co-Admin mode prevents restoring backups (would overwrite the world)."
        if re.fullmatch(r"/api/servers/[a-z0-9_-]+/backups/[^/]+", p) and m == "DELETE":
            return "Safe Co-Admin mode prevents deleting backups."

    return None


def validate_friend_invite_url(raw_input: str) -> str:
    """Validate a friend's shared Cloudflare Quick Tunnel URL before opening it."""
    clean = (raw_input or "").strip()
    if not clean:
        raise ValueError("Paste your friend's shared link first.")
    if not clean.startswith("https://"):
        raise ValueError("Remote control links must start with https:// for security.")
    parsed = urlparse(clean)
    host = (parsed.hostname or "").lower()
    if not host or not _TRYCLOUDFLARE_HOST_RE.fullmatch(host):
        raise ValueError(
            "Only official Cloudflare Quick Tunnel links (https://*.trycloudflare.com) are allowed."
        )
    return clean


class RemoteShareManager:
    """Manages an opt-in Cloudflare Quick Tunnel for sharing ALauncher control with trusted friends."""

    def __init__(self) -> None:
        self._proc: asyncio.subprocess.Process | None = None
        self._reader_task: asyncio.Task[Any] | None = None
        self._stderr_task: asyncio.Task[Any] | None = None
        self._phase: str = "offline"  # offline | starting | online | error
        self._public_url: str | None = None
        self._public_host: str | None = None
        self._invite_token: str = ""
        self._safe_mode: bool = True
        self._last_error: str | None = None
        self._started_at: str | None = None
        self._sessions: dict[str, dict[str, Any]] = {}
        self._auth_failures: dict[str, list[float]] = {}
        self._logs: deque[dict[str, str]] = deque(maxlen=80)

    def _log(self, level: str, message: str) -> None:
        self._logs.append(
            {
                "ts": datetime.now(timezone.utc).strftime("%H:%M:%S"),
                "level": level,
                "message": message,
            }
        )

    def is_running(self) -> bool:
        return self._proc is not None and self._proc.returncode is None

    @property
    def safe_mode(self) -> bool:
        return self._safe_mode

    @property
    def public_host(self) -> str | None:
        return self._public_host if self.is_running() else None

    def is_valid_remote_host(self, host_header: str | None) -> bool:
        if not self.is_running() or not self._public_host or not host_header:
            return False
        host = host_header.strip().lower().split(":", 1)[0]
        return hmac.compare_digest(host, self._public_host.lower())

    def is_valid_remote_origin(self, origin_header: str | None) -> bool:
        if not origin_header:
            return True
        if not self.is_running() or not self._public_host:
            return False
        expected = f"https://{self._public_host}".lower()
        return hmac.compare_digest(origin_header.strip().lower().rstrip("/"), expected)

    def _prune_sessions(self) -> None:
        now = time.time()
        expired = [sid for sid, s in self._sessions.items() if now - s["last_seen_ts"] > SESSION_TTL_SECONDS]
        for sid in expired:
            self._sessions.pop(sid, None)

    def _check_rate_limit(self, client_ip: str) -> bool:
        now = time.time()
        recent = [t for t in self._auth_failures.get(client_ip, []) if now - t < AUTH_FAIL_WINDOW_SECONDS]
        self._auth_failures[client_ip] = recent
        return len(recent) < AUTH_FAIL_MAX

    def _record_auth_failure(self, client_ip: str) -> None:
        now = time.time()
        recent = [t for t in self._auth_failures.get(client_ip, []) if now - t < AUTH_FAIL_WINDOW_SECONDS]
        recent.append(now)
        self._auth_failures[client_ip] = recent

    def redeem_invite_token(self, token: str, client_ip: str, user_agent: str) -> tuple[str | None, str | None]:
        """Validate invite token in constant time; returns (session_id, error_msg)."""
        if not self.is_running() or not self._invite_token:
            return None, "Remote sharing is currently offline."
        if not self._check_rate_limit(client_ip):
            return None, "Too many invalid attempts. Please wait 5 minutes and try again."
        candidate = (token or "").strip()
        if not candidate or not hmac.compare_digest(candidate, self._invite_token):
            self._record_auth_failure(client_ip)
            self._log("warn", f"Rejected invalid invite attempt from {_mask_ip(client_ip)}")
            return None, "Invalid invite token. Ask the host for the latest shared link."

        self._prune_sessions()
        sid = secrets.token_urlsafe(32)
        now = time.time()
        self._sessions[sid] = {
            "id": sid[:8],
            "ip_masked": _mask_ip(client_ip),
            "user_agent": (user_agent or "Browser")[:80],
            "created_at": datetime.now(timezone.utc).isoformat(),
            "last_seen_ts": now,
        }
        self._log("system", f"Friend connected from {_mask_ip(client_ip)}")
        return sid, None

    def validate_session(self, session_id: str | None) -> bool:
        if not self.is_running() or not session_id:
            return False
        self._prune_sessions()
        sess = self._sessions.get(session_id)
        if not sess:
            return False
        sess["last_seen_ts"] = time.time()
        return True

    def revoke_session(self, session_id: str | None) -> None:
        if session_id:
            self._sessions.pop(session_id, None)

    def rotate_token_and_revoke_all(self) -> dict[str, Any]:
        """Immediately disconnect all remote friends and generate a brand-new invite link."""
        self._sessions.clear()
        self._auth_failures.clear()
        if self.is_running():
            self._invite_token = secrets.token_urlsafe(24)
            self._log("system", "Rotated invite token and disconnected all remote sessions.")
        return self.get_status()

    def set_safe_mode(self, enabled: bool) -> dict[str, Any]:
        self._safe_mode = bool(enabled)
        self._log(
            "system",
            "Safe Co-Admin mode enabled (host-destructive actions blocked)."
            if self._safe_mode
            else "Full Co-Admin mode enabled (trusted friends can delete/restore).",
        )
        return self.get_status()

    def get_status(self) -> dict[str, Any]:
        self._prune_sessions()
        bin_path = get_cloudflared_binary_path()
        meta = _load_meta()
        running = self.is_running()
        invite_url = (
            f"{self._public_url}/?invite={self._invite_token}"
            if (running and self._public_url and self._invite_token)
            else None
        )
        return {
            "installed": bin_path is not None,
            "installed_version": meta.get("version") or ("system" if bin_path else ""),
            "running": running,
            "phase": self._phase if running else ("error" if self._last_error else "offline"),
            "public_url": self._public_url if running else None,
            "invite_url": invite_url,
            "invite_token": self._invite_token if running else None,
            "safe_mode": self._safe_mode,
            "started_at": self._started_at if running else None,
            "sessions": [
                {
                    "id": s["id"],
                    "ip_masked": s["ip_masked"],
                    "user_agent": s["user_agent"],
                    "created_at": s["created_at"],
                }
                for s in self._sessions.values()
            ]
            if running
            else [],
            "last_error": self._last_error,
            "logs": list(self._logs)[-30:],
        }

    def _scan_output_line(self, line: str) -> None:
        m = _TRYCLOUDFLARE_URL_RE.search(line)
        if m:
            host = m.group(1).lower()
            if _TRYCLOUDFLARE_HOST_RE.fullmatch(host):
                self._public_host = host
                self._public_url = f"https://{host}"
                self._phase = "online"
                self._last_error = None
                self._log("system", f"Remote control HTTPS tunnel live: {self._public_url}")
                return
        if any(k in line.lower() for k in ("error", "failed", "unable to")):
            self._log("warn", line[:240])

    async def _read_stream(self, stream: asyncio.StreamReader | None) -> None:
        if stream is None:
            return
        try:
            while True:
                raw = await stream.readline()
                if not raw:
                    break
                line = raw.decode("utf-8", errors="replace").strip()
                if line:
                    self._scan_output_line(line)
        except Exception:
            pass

    async def start(self, port: int = 8765, safe_mode: bool = True) -> dict[str, Any]:
        if self.is_running():
            return self.get_status()

        bin_path = get_cloudflared_binary_path()
        if not bin_path:
            raise RuntimeError(
                "Cloudflare Tunnel agent (cloudflared) is not installed yet. Click 'Install Cloudflare Tunnel' first."
            )

        self._safe_mode = bool(safe_mode)
        self._last_error = None
        self._public_url = None
        self._public_host = None
        self._sessions.clear()
        self._auth_failures.clear()
        self._invite_token = secrets.token_urlsafe(24)
        self._phase = "starting"
        self._started_at = datetime.now(timezone.utc).isoformat()
        self._log("system", f"Starting Cloudflare Quick Tunnel to http://127.0.0.1:{port}...")

        cmd = [
            str(bin_path.resolve()),
            "tunnel",
            "--url",
            f"http://127.0.0.1:{port}",
            "--no-autoupdate",
        ]
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=str(CLOUDFLARED_DIR.resolve()),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            creationflags=creationflags,
            env=clean_subprocess_env(),
        )
        self._proc = proc
        self._reader_task = asyncio.create_task(self._read_stream(proc.stdout))
        self._stderr_task = asyncio.create_task(self._read_stream(proc.stderr))

        async def _watch_exit() -> None:
            code = await proc.wait()
            if self._proc is proc:
                self._proc = None
                self._public_url = None
                self._public_host = None
                self._invite_token = ""
                self._sessions.clear()
                if self._phase == "starting":
                    self._last_error = f"cloudflared exited unexpectedly (code {code})."
                    self._phase = "error"
                else:
                    self._phase = "offline"
                self._log("system", f"Remote sharing tunnel stopped (exit code {code})")

        asyncio.create_task(_watch_exit())

        # Wait up to 15s for the generated trycloudflare.com URL
        deadline = time.time() + 15.0
        while time.time() < deadline:
            if self._public_url:
                break
            if not self.is_running():
                raise RuntimeError(self._last_error or "cloudflared exited before creating a tunnel URL.")
            await asyncio.sleep(0.2)

        return self.get_status()

    async def stop(self) -> dict[str, Any]:
        proc = self._proc
        self._sessions.clear()
        self._auth_failures.clear()
        self._public_url = None
        self._public_host = None
        self._invite_token = ""
        self._phase = "offline"
        self._last_error = None
        if not proc or proc.returncode is not None:
            self._proc = None
            return self.get_status()
        try:
            proc.terminate()
            await asyncio.wait_for(proc.wait(), timeout=4.0)
        except asyncio.TimeoutError:
            try:
                proc.kill()
                await asyncio.wait_for(proc.wait(), timeout=2.0)
            except Exception:
                pass
        except Exception:
            pass
        self._proc = None
        self._log("system", "Remote sharing stopped.")
        return self.get_status()


remote_share_manager = RemoteShareManager()
