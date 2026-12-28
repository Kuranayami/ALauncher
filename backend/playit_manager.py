from __future__ import annotations

import asyncio
import json
import os
import platform
import re
import secrets
import shutil
import subprocess
import tarfile
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import httpx

from .config import PLAYIT_DIR, USER_AGENT, ensure_dirs, safe_resolve_child
from .security import (
    MAX_ARCHIVE_FILES,
    MAX_RUNTIME_UNCOMPRESSED_BYTES,
    clean_subprocess_env,
    validate_download_url,
    verify_file_hash,
)

PLAYIT_RELEASES_API = "https://api.github.com/repos/playit-cloud/playit-agent/releases/latest"
PLAYIT_API_BASE = "https://api.playit.gg"
PLAYIT_IPC_VERSION = 3

IS_WINDOWS = platform.system() == "Windows"
PLAYIT_BIN_NAME = "playitd.exe" if IS_WINDOWS else "playitd"
PLAYIT_META_FILE = PLAYIT_DIR / "agent_meta.json"
PLAYIT_SECRET_FILE = PLAYIT_DIR / "playit.toml"
PLAYIT_LOG_FILE = PLAYIT_DIR / "playitd.log"

_PORT_RE = re.compile(r":(\d{2,5})$")


def _parse_local_port(destination: str | None) -> int | None:
    if not destination:
        return None
    m = _PORT_RE.search(destination.strip())
    if not m:
        return None
    try:
        port = int(m.group(1))
        return port if 1 <= port <= 65535 else None
    except ValueError:
        return None


def _select_release_asset(assets: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Pick the official playitd release asset matching this OS & CPU architecture."""
    sys_name = platform.system().lower()
    machine = platform.machine().lower()
    by_name = {a.get("name", ""): a for a in assets}

    candidates: list[str] = []
    if sys_name == "windows":
        if machine in ("amd64", "x86_64", "x64"):
            candidates = [
                "playitd-windows-x86_64-signed.exe",
                "playitd-windows-x86_64.exe",
            ]
        else:
            candidates = [
                "playitd-windows-x86-signed.exe",
                "playitd-windows-x86.exe",
            ]
    elif sys_name == "darwin":
        candidates = ["playit-macos-universal.tar.gz"]
    else:
        if machine in ("arm64", "aarch64"):
            candidates = ["playit-linux-aarch64"]
        elif machine.startswith("armv7"):
            candidates = ["playit-linux-armv7"]
        elif machine in ("i386", "i686", "x86"):
            candidates = ["playit-linux-i686"]
        else:
            candidates = ["playit-linux-amd64"]

    for name in candidates:
        if name in by_name:
            return by_name[name]
    return None


def get_playit_binary_path() -> Path | None:
    ensure_dirs()
    managed = PLAYIT_DIR / PLAYIT_BIN_NAME
    if managed.exists() and managed.is_file():
        return managed
    # Also check PATH for system-installed playitd
    sys_bin = shutil.which("playitd")
    if sys_bin:
        return Path(sys_bin)
    return None


def _load_agent_meta() -> dict[str, Any]:
    if not PLAYIT_META_FILE.exists():
        return {}
    try:
        return json.loads(PLAYIT_META_FILE.read_text(encoding="utf-8", errors="replace"))
    except Exception:
        return {}


def _save_agent_meta(meta: dict[str, Any]) -> None:
    ensure_dirs()
    PLAYIT_META_FILE.write_text(json.dumps(meta, indent=2), encoding="utf-8")


async def install_playit_agent(
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Download and SHA-256 verify the official playit.gg daemon binary from GitHub Releases."""
    ensure_dirs()
    if progress_cb:
        progress_cb(5.0, "Checking latest official playit.gg agent release...")

    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/vnd.github+json",
    }
    async with httpx.AsyncClient(timeout=60.0, follow_redirects=True, headers=headers) as client:
        resp = await client.get(PLAYIT_RELEASES_API)
        resp.raise_for_status()
        release = resp.json()
        tag = str(release.get("tag_name") or "latest")
        assets = release.get("assets") or []
        asset = _select_release_asset(assets)
        if not asset:
            raise RuntimeError(
                f"No official playit.gg binary found for {platform.system()}/{platform.machine()}."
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

        tmp_path = PLAYIT_DIR / f".download_{asset_name}.tmp"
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
                            f"Downloading playit {tag} ({downloaded / 1048576:.1f} / {total_size / 1048576:.1f} MB)...",
                        )

    if expected_sha256:
        if progress_cb:
            progress_cb(84.0, "Verifying SHA-256 integrity checksum...")
        await asyncio.to_thread(verify_file_hash, tmp_path, expected_sha256, "sha256")

    if progress_cb:
        progress_cb(90.0, "Installing playit.gg daemon binary...")

    final_bin = PLAYIT_DIR / PLAYIT_BIN_NAME

    def _finalize() -> None:
        if asset_name.endswith(".tar.gz"):
            staging = PLAYIT_DIR / ".extract_staging"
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
                                    raise ValueError("Archive exceeded safe extraction cap")
                                dst.write(chunk)
                found = next(
                    (p for p in staging.rglob("playitd") if p.is_file()),
                    None,
                )
                if not found:
                    raise RuntimeError("Downloaded macOS archive did not contain playitd")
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
    _save_agent_meta(meta)
    return {"binary_path": str(final_bin.resolve()), **meta}


class PlayitManager:
    """Manages an embedded playit.gg daemon (`playitd --ipc stdio`) safely inside data/playit/."""

    def __init__(self) -> None:
        self._proc: asyncio.subprocess.Process | None = None
        self._reader_task: asyncio.Task[Any] | None = None
        self._stderr_task: asyncio.Task[Any] | None = None
        self._claim_task: asyncio.Task[Any] | None = None
        self._req_id: int = 0
        self._pending_responses: dict[int, asyncio.Future[dict[str, Any]]] = {}
        self._ipc_version: int = PLAYIT_IPC_VERSION

        # Live runtime state (never stores raw secret_key!)
        self._phase: str = "offline"
        self._agent_version: str = ""
        self._agent_id: str = ""
        self._account_status: str = "unknown"
        self._tunnels: list[dict[str, Any]] = []
        self._pending_tunnels: list[dict[str, Any]] = []
        self._notices: list[dict[str, Any]] = []
        self._stats: dict[str, Any] = {
            "bytes_in": 0,
            "bytes_out": 0,
            "active_tcp": 0,
            "active_udp": 0,
        }
        self._last_error: str | None = None
        self._logs: deque[dict[str, str]] = deque(maxlen=120)

        # Claim flow state
        self._claim_active: bool = False
        self._claim_code: str | None = None
        self._claim_url: str | None = None
        self._claim_status: str | None = None
        self._claim_error: str | None = None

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

    def has_secret_file(self) -> bool:
        try:
            return PLAYIT_SECRET_FILE.exists() and PLAYIT_SECRET_FILE.stat().st_size > 10
        except OSError:
            return False

    def get_status(self) -> dict[str, Any]:
        bin_path = get_playit_binary_path()
        meta = _load_agent_meta()
        running = self.is_running()
        phase = self._phase if running else "offline"
        return {
            "installed": bin_path is not None,
            "installed_version": self._agent_version or meta.get("version") or "",
            "running": running,
            "phase": phase,
            "has_secret": self.has_secret_file(),
            "account_status": self._account_status if running else "unknown",
            "agent_id": self._agent_id if running else "",
            "tunnels": list(self._tunnels) if running else [],
            "pending_tunnels": list(self._pending_tunnels) if running else [],
            "notices": list(self._notices) if running else [],
            "stats": dict(self._stats) if running else {
                "bytes_in": 0,
                "bytes_out": 0,
                "active_tcp": 0,
                "active_udp": 0,
            },
            "last_error": self._last_error,
            "claim": {
                "active": self._claim_active,
                "url": self._claim_url,
                "status": self._claim_status,
                "error": self._claim_error,
            },
            "logs": list(self._logs)[-50:],
        }

    async def _send_ipc(self, request_obj: dict[str, Any], timeout: float = 12.0) -> dict[str, Any]:
        if not self.is_running() or not self._proc or not self._proc.stdin:
            raise RuntimeError("playit.gg daemon is not running.")
        self._req_id += 1
        req_id = self._req_id
        loop = asyncio.get_running_loop()
        fut: asyncio.Future[dict[str, Any]] = loop.create_future()
        self._pending_responses[req_id] = fut

        envelope = {
            "ipc_version": self._ipc_version,
            "request_id": req_id,
            "request": request_obj,
        }
        payload = (json.dumps(envelope, separators=(",", ":")) + "\n").encode("utf-8")
        try:
            self._proc.stdin.write(payload)
            await self._proc.stdin.drain()
            return await asyncio.wait_for(fut, timeout=timeout)
        finally:
            self._pending_responses.pop(req_id, None)

    def _apply_lifecycle(self, lc: Any) -> None:
        if not isinstance(lc, dict):
            return
        state = str(lc.get("state") or "starting")
        data = lc.get("data")
        if state == "running" and isinstance(data, dict):
            self._phase = "running"
            self._last_error = None
            self._agent_version = str(data.get("version") or self._agent_version)
            self._agent_id = str(data.get("agent_id") or "")
            self._account_status = str(data.get("account_status") or "unknown")
            raw_tunnels = data.get("tunnels") or []
            parsed_tunnels: list[dict[str, Any]] = []
            for t in raw_tunnels:
                if not isinstance(t, dict):
                    continue
                dest = str(t.get("destination") or "")
                parsed_tunnels.append(
                    {
                        "id": str(t.get("id") or ""),
                        "display_address": str(t.get("display_address") or ""),
                        "destination": dest,
                        "local_port": _parse_local_port(dest),
                        "is_disabled": bool(t.get("is_disabled", False)),
                        "disabled_reason": t.get("disabled_reason"),
                    }
                )
            self._tunnels = parsed_tunnels
            self._pending_tunnels = [
                {
                    "id": str(p.get("id") or ""),
                    "status_msg": str(p.get("status_msg") or ""),
                }
                for p in (data.get("pending_tunnels") or [])
                if isinstance(p, dict)
            ]
            self._notices = [
                {
                    "priority": str(n.get("priority") or "info"),
                    "message": str(n.get("message") or ""),
                    "resolve_link": n.get("resolve_link"),
                }
                for n in (data.get("notices") or [])
                if isinstance(n, dict)
            ]
        elif state in ("waiting_for_secret", "starting", "stopping"):
            self._phase = state
            if state == "waiting_for_secret":
                self._tunnels = []
        elif state in ("has_invalid_secret", "disabled_over_limit", "error"):
            self._phase = state
            if isinstance(data, dict):
                self._last_error = str(data.get("message") or state)
            else:
                self._last_error = state

    def _apply_status(self, st: Any) -> None:
        if not isinstance(st, dict):
            return
        if st.get("version"):
            self._agent_version = str(st["version"])
        phase = st.get("phase")
        if phase and self._phase != "running":
            self._phase = str(phase)
        err = st.get("last_error")
        if isinstance(err, dict) and err.get("message"):
            self._last_error = str(err["message"])

    def _apply_stats(self, stats: Any) -> None:
        if not isinstance(stats, dict):
            return
        self._stats = {
            "bytes_in": int(stats.get("bytes_in") or 0),
            "bytes_out": int(stats.get("bytes_out") or 0),
            "active_tcp": int(stats.get("active_tcp") or 0),
            "active_udp": int(stats.get("active_udp") or 0),
        }

    def _handle_envelope(self, msg: dict[str, Any]) -> None:
        kind = msg.get("message_kind")
        data = msg.get("data")
        if kind == "hello" and isinstance(data, dict):
            proto = data.get("protocol") or {}
            ver = proto.get("ipc_version")
            if isinstance(ver, int):
                self._ipc_version = ver
            self._log("system", f"Connected to playitd IPC v{self._ipc_version}")
        elif kind == "response" and isinstance(data, dict):
            req_id = data.get("request_id")
            resp = data.get("response") or {}
            if isinstance(resp, dict) and resp.get("type") == "subscribe":
                snap = (resp.get("data") or {}).get("snapshot") or {}
                self._apply_status(snap.get("status"))
                self._apply_lifecycle(snap.get("lifecycle"))
                self._apply_stats(snap.get("stats"))
            fut = self._pending_responses.get(req_id) if isinstance(req_id, int) else None
            if fut and not fut.done():
                fut.set_result(resp)
        elif kind == "event" and isinstance(data, dict):
            ev = data.get("event") or {}
            if not isinstance(ev, dict):
                return
            ev_type = ev.get("type")
            ev_data = ev.get("data")
            if ev_type == "status":
                self._apply_status(ev_data)
            elif ev_type == "lifecycle":
                self._apply_lifecycle(ev_data)
            elif ev_type == "stats":
                self._apply_stats(ev_data)
            elif ev_type == "log" and isinstance(ev_data, dict):
                lvl = str(ev_data.get("level") or "info")
                txt = str(ev_data.get("message") or "").strip()
                if txt:
                    self._log(lvl, txt)

    async def _stdout_loop(self, proc: asyncio.subprocess.Process) -> None:
        assert proc.stdout is not None
        try:
            while True:
                raw = await proc.stdout.readline()
                if not raw:
                    break
                line = raw.decode("utf-8", errors="replace").strip()
                if not line:
                    continue
                try:
                    msg = json.loads(line)
                    if isinstance(msg, dict):
                        self._handle_envelope(msg)
                except json.JSONDecodeError:
                    self._log("info", line[:300])
        finally:
            code = await proc.wait()
            for fut in list(self._pending_responses.values()):
                if not fut.done():
                    fut.set_exception(RuntimeError(f"playitd exited with code {code}"))
            self._pending_responses.clear()
            if self._proc is proc:
                self._proc = None
                self._phase = "offline"
                self._tunnels = []
                self._pending_tunnels = []
                self._log("system", f"playit.gg tunnel stopped (exit code {code})")

    async def _stderr_loop(self, proc: asyncio.subprocess.Process) -> None:
        assert proc.stderr is not None
        try:
            while True:
                raw = await proc.stderr.readline()
                if not raw:
                    break
                line = raw.decode("utf-8", errors="replace").strip()
                if line:
                    self._log("warn", line[:300])
        except Exception:
            pass

    async def start(self) -> dict[str, Any]:
        if self.is_running():
            return self.get_status()

        ensure_dirs()
        bin_path = get_playit_binary_path()
        if not bin_path:
            raise RuntimeError(
                "playit.gg agent is not installed yet. Click 'Install playit.gg Agent' first."
            )

        self._last_error = None
        self._phase = "starting"
        self._tunnels = []
        self._pending_tunnels = []
        self._notices = []
        self._log("system", "Starting playit.gg tunnel agent...")

        cmd = [
            str(bin_path.resolve()),
            "--ipc",
            "stdio",
            "--secret-path",
            str(PLAYIT_SECRET_FILE.resolve()),
            "--log-path",
            str(PLAYIT_LOG_FILE.resolve()),
        ]
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=str(PLAYIT_DIR.resolve()),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            creationflags=creationflags,
            env=clean_subprocess_env(),
        )
        self._proc = proc
        self._reader_task = asyncio.create_task(self._stdout_loop(proc))
        self._stderr_task = asyncio.create_task(self._stderr_loop(proc))

        # Wait briefly for HelloEnvelope then subscribe
        await asyncio.sleep(0.35)
        if not self.is_running():
            raise RuntimeError(
                self._last_error or "playit.gg daemon exited immediately on startup."
            )

        try:
            await self._send_ipc({"type": "subscribe"}, timeout=8.0)
        except Exception as exc:
            self._last_error = f"IPC subscribe failed: {exc}"
            self._log("error", self._last_error)

        # If not yet claimed, automatically start claim URL flow so user gets 1-click link!
        if self._phase in ("waiting_for_secret", "has_invalid_secret") and not self._claim_active:
            await self.start_claim()

        return self.get_status()

    async def stop(self) -> dict[str, Any]:
        self._cancel_claim()
        proc = self._proc
        if not proc or proc.returncode is not None:
            self._proc = None
            self._phase = "offline"
            return self.get_status()

        try:
            await self._send_ipc({"type": "stop"}, timeout=3.0)
        except Exception:
            pass

        try:
            if proc.stdin:
                proc.stdin.close()
        except Exception:
            pass

        try:
            await asyncio.wait_for(proc.wait(), timeout=5.0)
        except asyncio.TimeoutError:
            try:
                proc.terminate()
                await asyncio.wait_for(proc.wait(), timeout=3.0)
            except Exception:
                try:
                    proc.kill()
                except Exception:
                    pass

        self._proc = None
        self._phase = "offline"
        self._tunnels = []
        self._pending_tunnels = []
        return self.get_status()

    def _cancel_claim(self) -> None:
        if self._claim_task and not self._claim_task.done():
            self._claim_task.cancel()
        self._claim_task = None
        self._claim_active = False
        self._claim_code = None
        self._claim_url = None
        self._claim_status = None
        self._claim_error = None

    async def start_claim(self) -> dict[str, Any]:
        """Generate a fresh playit.gg claim URL and poll until approved, then provision secret into playitd."""
        if not self.is_running():
            await self.start()
            if self._claim_active:
                return self.get_status()

        self._cancel_claim()
        code = secrets.token_hex(5)
        url = f"https://playit.gg/claim/{code}"
        self._claim_active = True
        self._claim_code = code
        self._claim_url = url
        self._claim_status = "waiting_for_visit"
        self._claim_error = None
        self._log("system", f"Claim link ready: {url}")

        self._claim_task = asyncio.create_task(self._poll_claim_flow(code))
        return self.get_status()

    async def _poll_claim_flow(self, code: str) -> None:
        headers = {"User-Agent": USER_AGENT, "Content-Type": "application/json"}
        try:
            async with httpx.AsyncClient(timeout=20.0, headers=headers) as client:
                # Poll claim/setup for up to 10 minutes
                accepted = False
                for _ in range(300):
                    if not self._claim_active or self._claim_code != code:
                        return
                    try:
                        r = await client.post(
                            f"{PLAYIT_API_BASE}/claim/setup",
                            json={
                                "code": code,
                                "agent_type": "assignable",
                                "version": "ALauncher 1.0.0",
                            },
                        )
                        if r.status_code == 200:
                            body = r.json()
                            if body.get("status") == "success":
                                state = body.get("data")
                                if state == "WaitingForUserVisit":
                                    self._claim_status = "waiting_for_visit"
                                elif state == "WaitingForUser":
                                    self._claim_status = "waiting_for_approval"
                                elif state == "UserAccepted":
                                    self._claim_status = "exchanging"
                                    accepted = True
                                    break
                                elif state == "UserRejected":
                                    self._claim_status = "rejected"
                                    self._claim_error = "Claim request was rejected in browser."
                                    self._claim_active = False
                                    return
                            elif body.get("status") == "fail":
                                reason = str(body.get("data") or "Claim failed")
                                if "Expired" in reason:
                                    self._claim_status = "expired"
                                    self._claim_error = "Claim link expired. Generate a fresh link."
                                    self._claim_active = False
                                    return
                    except Exception:
                        pass
                    await asyncio.sleep(2.0)

                if not accepted:
                    self._claim_status = "expired"
                    self._claim_error = "Claim link timed out. Click 'New Claim Link' to try again."
                    self._claim_active = False
                    return

                # Exchange approved claim code for agent secret key
                secret_key: str | None = None
                for _ in range(30):
                    try:
                        r = await client.post(
                            f"{PLAYIT_API_BASE}/claim/exchange",
                            json={"code": code},
                        )
                        if r.status_code == 200:
                            body = r.json()
                            if body.get("status") == "success":
                                data = body.get("data")
                                if isinstance(data, dict) and data.get("secret_key"):
                                    secret_key = str(data["secret_key"])
                                    break
                    except Exception:
                        pass
                    await asyncio.sleep(2.0)

                if not secret_key:
                    self._claim_status = "error"
                    self._claim_error = "Could not exchange claim code for agent secret."
                    self._claim_active = False
                    return

                # Hand secret directly to playitd over stdio IPC (saved to data/playit/playit.toml)
                resp = await self._send_ipc(
                    {"type": "set_secret", "secret": secret_key}, timeout=12.0
                )
                if resp.get("type") == "set_secret" and (resp.get("data") or {}).get("accepted"):
                    self._claim_status = "completed"
                    self._claim_active = False
                    self._claim_url = None
                    self._log("system", "Agent linked with playit.gg! Connecting tunnels...")
                else:
                    msg = (resp.get("data") or {}).get("message") or "playitd rejected the secret"
                    self._claim_status = "error"
                    self._claim_error = str(msg)
                    self._claim_active = False
        except asyncio.CancelledError:
            return
        except Exception as exc:
            self._claim_status = "error"
            self._claim_error = str(exc)
            self._claim_active = False

    async def get_login_url(self) -> str:
        if not self.is_running():
            raise RuntimeError("Start the playit.gg tunnel first to open your playit.gg dashboard.")
        resp = await self._send_ipc({"type": "get_account_login_url"}, timeout=12.0)
        if resp.get("type") == "account_login_url":
            url = (resp.get("data") or {}).get("login_url")
            if url:
                return str(url)
        err = (resp.get("data") or {}).get("message") or "Could not fetch playit.gg dashboard link."
        raise RuntimeError(str(err))

    async def reset_secret(self) -> dict[str, Any]:
        self._cancel_claim()
        if self.is_running():
            try:
                await self._send_ipc({"type": "reset_secret"}, timeout=8.0)
            except Exception:
                pass
        if PLAYIT_SECRET_FILE.exists():
            try:
                PLAYIT_SECRET_FILE.unlink()
            except OSError:
                pass
        self._tunnels = []
        self._pending_tunnels = []
        self._account_status = "unknown"
        self._agent_id = ""
        self._log("system", "Unlinked playit.gg agent secret.")
        if self.is_running():
            await self.start_claim()
        return self.get_status()


playit_manager = PlayitManager()
