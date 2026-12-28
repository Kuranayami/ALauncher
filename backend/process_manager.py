from __future__ import annotations

import asyncio
import re
import shlex
import subprocess
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Awaitable, Callable

import psutil
from fastapi import WebSocket

from .config import DATA_DIR, get_server_dir, get_server_record, load_settings, upsert_server_record
from .java_manager import ensure_java_for_version, required_java_for_mc
from .loaders import detect_launch_spec
from .mod_manager import list_installed_mods
from .security import clean_subprocess_env, sanitize_single_line, validate_java_executable_path, validate_launch_spec
from .server_properties import read_eula

AIKAR_FLAGS = [
    "-XX:+UseG1GC",
    "-XX:+ParallelRefProcEnabled",
    "-XX:MaxGCPauseMillis=200",
    "-XX:+UnlockExperimentalVMOptions",
    "-XX:+DisableExplicitGC",
    "-XX:+AlwaysPreTouch",
    "-XX:G1NewSizePercent=30",
    "-XX:G1MaxNewSizePercent=40",
    "-XX:G1HeapRegionSize=8M",
    "-XX:G1ReservePercent=20",
    "-XX:G1HeapWastePercent=5",
    "-XX:G1MixedGCCountTarget=4",
    "-XX:InitiatingHeapOccupancyPercent=15",
    "-XX:G1MixedGCLiveThresholdPercent=90",
    "-XX:G1RSetUpdatingPauseTimePercent=5",
    "-XX:SurvivorRatio=32",
    "-XX:+PerfDisableSharedMem",
    "-XX:MaxTenuringThreshold=1",
]

G1GC_FLAGS = [
    "-XX:+UseG1GC",
    "-XX:+ParallelRefProcEnabled",
    "-XX:MaxGCPauseMillis=150",
]

ANSI_ESCAPE_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")
MC_COLOR_RE = re.compile(r"§[0-9A-FK-ORa-fk-or]")
_PLAYER_TOKEN = r"(\.?[A-Za-z0-9_][A-Za-z0-9_.-]{0,31})"

# Matches Vanilla, Fabric, Forge, NeoForge, Paper 1.21+, Paper 26.x ("System chat: ..."), and Geyser/Floodgate (".BedrockName")
JOIN_RE = re.compile(rf":\s+(?:System chat:\s+)?{_PLAYER_TOKEN}\s+joined the game\b")
LOGGED_IN_RE = re.compile(rf":\s+{_PLAYER_TOKEN}\[/\S+\]\s+logged in with entity id\b")
LEAVE_RE = re.compile(rf":\s+(?:System chat:\s+)?{_PLAYER_TOKEN}\s+left the game\b")
LOST_CONN_RE = re.compile(rf":\s+{_PLAYER_TOKEN}\s+lost connection:")
LIST_RE = re.compile(r"There are\s+(\d+)\s+of a max of\s+\d+\s+players online:\s*(.*)$", re.IGNORECASE)
DONE_RE = re.compile(r'Done \([\d.]+s\)! For help, type "help"', re.IGNORECASE)
STOPPING_RE = re.compile(r"Stopping the server", re.IGNORECASE)


def strip_console_formatting(line: str) -> str:
    """Remove ANSI color escape sequences and Minecraft § formatting codes from server stdout."""
    cleaned = ANSI_ESCAPE_RE.sub("", line)
    cleaned = MC_COLOR_RE.sub("", cleaned)
    return cleaned


def parse_player_log_event(clean_line: str) -> tuple[str, Any] | None:
    """Parse join, leave, or /list responses from cleaned server log lines."""
    m_join = JOIN_RE.search(clean_line) or LOGGED_IN_RE.search(clean_line)
    if m_join:
        return ("join", m_join.group(1))

    m_leave = LEAVE_RE.search(clean_line) or LOST_CONN_RE.search(clean_line)
    if m_leave:
        return ("leave", m_leave.group(1))

    m_list = LIST_RE.search(clean_line)
    if m_list:
        count = int(m_list.group(1))
        if count == 0:
            return ("sync", set())
        raw_names = m_list.group(2).strip()
        parsed: set[str] = set()
        for part in raw_names.split(","):
            token = part.strip()
            if not token:
                continue
            # Strip optional plugin prefixes/suffixes if present (keep last valid username token)
            cand = token.split()[-1].strip("[]()<>")
            if re.fullmatch(r"\.?[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}", cand):
                parsed.add(cand)
        return ("sync", parsed)

    return None


def classify_log_level(line: str) -> str:
    upper = line.upper()
    if "/ERROR]" in upper or "EXCEPTION" in upper or "FATAL" in upper or "[STDERR]" in upper:
        return "error"
    if "/WARN]" in upper or "WARNING" in upper:
        return "warn"
    if "[ALAUNCHER]" in upper:
        return "system"
    if "JOINED THE GAME" in upper or "LEFT THE GAME" in upper or "DONE (" in upper:
        return "success"
    return "info"


@dataclass
class ManagedServerRuntime:
    server_id: str
    status: str = "stopped"  # stopped | starting | running | stopping | crashed
    process: asyncio.subprocess.Process | None = None
    pid: int | None = None
    started_at: float | None = None
    logs: deque[dict[str, Any]] = field(default_factory=lambda: deque(maxlen=1500))
    online_players: set[str] = field(default_factory=set)
    subscribers: set[WebSocket] = field(default_factory=set)
    cpu_percent: float = 0.0
    ram_mb: float = 0.0
    exit_code: int | None = None
    _reader_task: asyncio.Task[Any] | None = None
    _stats_task: asyncio.Task[Any] | None = None
    _ps_proc: psutil.Process | None = None


class ProcessManager:
    def __init__(self) -> None:
        self._runtimes: dict[str, ManagedServerRuntime] = {}
        self._event_hook: Callable[[str, str, dict[str, Any]], Awaitable[None]] | None = None

    def set_event_hook(
        self, hook: Callable[[str, str, dict[str, Any]], Awaitable[None]] | None
    ) -> None:
        self._event_hook = hook

    def _emit_event(self, event: str, server_id: str, extra: dict[str, Any] | None = None) -> None:
        if self._event_hook is None:
            return
        try:
            asyncio.create_task(self._event_hook(event, server_id, extra or {}))
        except Exception:
            pass

    async def append_system_log(self, server_id: str, line: str, level: str = "system") -> None:
        await self._append_log(server_id, line, level=level)

    def _rt(self, server_id: str) -> ManagedServerRuntime:
        if server_id not in self._runtimes:
            self._runtimes[server_id] = ManagedServerRuntime(server_id=server_id)
        return self._runtimes[server_id]

    def get_status(self, server_id: str) -> dict[str, Any]:
        rt = self._rt(server_id)
        uptime = int(time.time() - rt.started_at) if (rt.started_at and rt.status in ("starting", "running", "stopping")) else 0
        return {
            "status": rt.status,
            "pid": rt.pid,
            "uptime_seconds": uptime,
            "cpu_percent": round(rt.cpu_percent, 1),
            "ram_mb": round(rt.ram_mb, 1),
            "online_players": sorted(rt.online_players),
            "player_count": len(rt.online_players),
            "exit_code": rt.exit_code,
        }

    def get_logs(self, server_id: str, limit: int = 400) -> list[dict[str, Any]]:
        rt = self._rt(server_id)
        items = list(rt.logs)
        return items[-limit:]

    def is_running(self, server_id: str) -> bool:
        rt = self._rt(server_id)
        return rt.status in ("starting", "running", "stopping") and rt.process is not None

    async def _broadcast(self, server_id: str, payload: dict[str, Any]) -> None:
        rt = self._rt(server_id)
        dead: list[WebSocket] = []
        for ws in list(rt.subscribers):
            try:
                await ws.send_json(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            rt.subscribers.discard(ws)

    async def _append_log(self, server_id: str, line: str, level: str | None = None) -> None:
        rt = self._rt(server_id)
        entry = {
            "ts": datetime.now(timezone.utc).strftime("%H:%M:%S"),
            "level": level or classify_log_level(line),
            "line": line,
        }
        rt.logs.append(entry)
        await self._broadcast(server_id, {"type": "log", "data": entry})

    async def subscribe(self, server_id: str, ws: WebSocket) -> None:
        rt = self._rt(server_id)
        rt.subscribers.add(ws)
        # Send initial snapshot
        await ws.send_json(
            {
                "type": "snapshot",
                "status": self.get_status(server_id),
                "logs": self.get_logs(server_id, limit=500),
            }
        )

    def unsubscribe(self, server_id: str, ws: WebSocket) -> None:
        rt = self._rt(server_id)
        rt.subscribers.discard(ws)

    def _build_jvm_flags(self, record: dict[str, Any]) -> list[str]:
        min_ram = int(record.get("min_ram_mb", 1024))
        max_ram = int(record.get("max_ram_mb", 4096))
        if min_ram > max_ram:
            min_ram = max_ram
        flags = [f"-Xms{min_ram}M", f"-Xmx{max_ram}M"]
        preset = record.get("jvm_preset", "aikar")
        if preset == "aikar":
            flags.extend(AIKAR_FLAGS)
        elif preset == "g1gc":
            flags.extend(G1GC_FLAGS)
        custom = sanitize_single_line(record.get("custom_jvm_args") or "", 1000)
        if custom:
            try:
                flags.extend(shlex.split(custom))
            except Exception:
                flags.extend(custom.split())
        return flags

    async def start_server(self, server_id: str) -> dict[str, Any]:
        record = get_server_record(server_id)
        if not record:
            raise FileNotFoundError(f"Server not found: {server_id}")

        rt = self._rt(server_id)
        if rt.status in ("starting", "running", "stopping") and rt.process is not None:
            return self.get_status(server_id)

        server_dir = get_server_dir(server_id)
        if not read_eula(server_dir):
            raise RuntimeError(
                "Minecraft EULA is not accepted. Enable 'Accept Mojang EULA' in Server Properties before starting."
            )

        rt.logs.clear()
        rt.online_players.clear()
        rt.exit_code = None
        rt.cpu_percent = 0.0
        rt.ram_mb = 0.0
        rt.status = "starting"
        rt.started_at = time.time()
        await self._broadcast(server_id, {"type": "status", "data": self.get_status(server_id)})

        settings = load_settings()
        req_java = int(record.get("required_java") or required_java_for_mc(record["mc_version"]))

        async def _java_notify(pct: float, msg: str) -> None:
            await self._append_log(server_id, f"[ALauncher] {msg} ({pct:.0f}%)", level="system")

        loop = asyncio.get_running_loop()

        def _sync_cb(pct: float, msg: str) -> None:
            asyncio.run_coroutine_threadsafe(_java_notify(pct, msg), loop)

        try:
            await self._append_log(
                server_id,
                f"[ALauncher] Preparing Java {req_java} runtime for {record['loader'].title()} {record['mc_version']}...",
                level="system",
            )
            preferred_java = validate_java_executable_path(record.get("java_path"))
            java_info = await ensure_java_for_version(
                req_java,
                preferred_path=preferred_java,
                auto_download=bool(settings.get("auto_download_java", True)),
                progress_cb=_sync_cb,
            )
            java_exe = validate_java_executable_path(java_info["path"])
            assert java_exe is not None
            if record.get("java_path") != java_exe:
                record["java_path"] = java_exe
                upsert_server_record(server_id, record)

            raw_spec = record.get("launch_spec") or detect_launch_spec(server_dir, record["loader"])
            launch_spec = validate_launch_spec(server_dir, raw_spec)
            jvm_flags = self._build_jvm_flags(record)

            if launch_spec["mode"] == "args_file":
                # Also write user_jvm_args.txt for compatibility
                (server_dir / "user_jvm_args.txt").write_text(
                    "\n".join(jvm_flags) + "\n", encoding="utf-8"
                )
                cmd = [java_exe, *jvm_flags, f"@{launch_spec['target']}", "nogui"]
            else:
                cmd = [java_exe, *jvm_flags, "-jar", launch_spec["target"], "nogui"]

            # Pre-launch check for enabled client-only mods that could crash a dedicated server
            if record.get("loader") in ("fabric", "forge", "neoforge"):
                try:
                    installed = await asyncio.to_thread(list_installed_mods, server_dir, record["loader"])
                    risky = [
                        m["name"]
                        for m in installed
                        if m.get("enabled") and m.get("environment") == "client_only"
                    ]
                    if risky:
                        preview = ", ".join(risky[:6]) + (f" (+{len(risky) - 6} more)" if len(risky) > 6 else "")
                        await self._append_log(
                            server_id,
                            f"[ALauncher] WARNING: {len(risky)} enabled client-only mod(s) detected ({preview}). "
                            "Disable them in the Mods tab if the server crashes on startup.",
                            level="warn",
                        )
                except Exception:
                    pass

            await self._append_log(
                server_id,
                f"[ALauncher] Launching with Java {java_info['version']} ({java_info['vendor']})",
                level="system",
            )
            await self._append_log(
                server_id,
                f"[ALauncher] Command: {' '.join(cmd)}",
                level="system",
            )

            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                cwd=str(server_dir),
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.STDOUT,
                creationflags=creationflags,
                env=clean_subprocess_env(),
            )
            rt.process = proc
            rt.pid = proc.pid
            try:
                rt._ps_proc = psutil.Process(proc.pid)
                rt._ps_proc.cpu_percent(interval=None)
            except Exception:
                rt._ps_proc = None

            rt._reader_task = asyncio.create_task(self._read_output_loop(server_id, proc))
            rt._stats_task = asyncio.create_task(self._stats_loop(server_id, proc))
            await self._broadcast(server_id, {"type": "status", "data": self.get_status(server_id)})
            return self.get_status(server_id)
        except Exception as exc:
            rt.status = "crashed"
            rt.process = None
            rt.pid = None
            await self._append_log(server_id, f"[ALauncher] Failed to start server: {exc}", level="error")
            await self._broadcast(server_id, {"type": "status", "data": self.get_status(server_id)})
            raise

    async def _read_output_loop(self, server_id: str, proc: asyncio.subprocess.Process) -> None:
        rt = self._rt(server_id)
        assert proc.stdout is not None
        try:
            while True:
                raw = await proc.stdout.readline()
                if not raw:
                    break
                raw_line = raw.decode("utf-8", errors="replace").rstrip("\r\n")
                line = strip_console_formatting(raw_line)
                if not line:
                    continue

                status_changed = False
                if DONE_RE.search(line) and rt.status == "starting":
                    rt.status = "running"
                    status_changed = True
                    self._emit_event("online", server_id)
                elif STOPPING_RE.search(line) and rt.status in ("running", "starting"):
                    rt.status = "stopping"
                    status_changed = True

                ev = parse_player_log_event(line)
                if ev:
                    kind, payload = ev
                    if kind == "join":
                        player_name = str(payload)
                        if player_name not in rt.online_players:
                            rt.online_players.add(player_name)
                            status_changed = True
                            self._emit_event(
                                "player_join",
                                server_id,
                                {"player": player_name, "player_count": len(rt.online_players)},
                            )
                    elif kind == "leave":
                        player_name = str(payload)
                        if player_name in rt.online_players:
                            rt.online_players.discard(player_name)
                            status_changed = True
                            self._emit_event(
                                "player_leave",
                                server_id,
                                {"player": player_name, "player_count": len(rt.online_players)},
                            )
                    elif kind == "sync":
                        synced = set(payload)
                        if synced != rt.online_players:
                            rt.online_players = synced
                            status_changed = True

                await self._append_log(server_id, line)
                if status_changed:
                    await self._broadcast(server_id, {"type": "status", "data": self.get_status(server_id)})
        finally:
            code = await proc.wait()
            rt.exit_code = code
            was_stopping = rt.status == "stopping"
            rt.process = None
            rt.pid = None
            rt._ps_proc = None
            rt.online_players.clear()
            rt.cpu_percent = 0.0
            rt.ram_mb = 0.0
            rt.status = "stopped" if (was_stopping or code == 0) else "crashed"
            if rt._stats_task:
                rt._stats_task.cancel()
                rt._stats_task = None
            await self._append_log(
                server_id,
                f"[ALauncher] Server process exited with code {code}.",
                level="system" if rt.status == "stopped" else "error",
            )
            await self._broadcast(server_id, {"type": "status", "data": self.get_status(server_id)})
            self._emit_event(
                "crashed" if rt.status == "crashed" else "stopped",
                server_id,
                {"exit_code": code},
            )

    async def _stats_loop(self, server_id: str, proc: asyncio.subprocess.Process) -> None:
        rt = self._rt(server_id)
        try:
            while proc.returncode is None and rt.process is proc:
                await asyncio.sleep(2.0)
                if rt._ps_proc is not None:
                    try:
                        cpu = rt._ps_proc.cpu_percent(interval=None)
                        mem = rt._ps_proc.memory_info().rss / (1024 * 1024)
                        rt.cpu_percent = min(100.0, cpu / max(psutil.cpu_count() or 1, 1))
                        rt.ram_mb = mem
                    except (psutil.NoSuchProcess, psutil.AccessDenied):
                        break
                await self._broadcast(server_id, {"type": "status", "data": self.get_status(server_id)})
        except asyncio.CancelledError:
            return

    async def send_command(self, server_id: str, command: str) -> None:
        rt = self._rt(server_id)
        if not rt.process or not rt.process.stdin or rt.process.returncode is not None:
            raise RuntimeError("Server is not running.")
        clean = sanitize_single_line(command, max_len=1000).lstrip("/")
        if not clean:
            return
        await self._append_log(server_id, f"> {clean}", level="system")
        rt.process.stdin.write((clean + "\n").encode("utf-8"))
        await rt.process.stdin.drain()

    async def stop_server(self, server_id: str, force: bool = False) -> dict[str, Any]:
        rt = self._rt(server_id)
        proc = rt.process
        if not proc or proc.returncode is not None:
            rt.status = "stopped"
            return self.get_status(server_id)

        rt.status = "stopping"
        await self._broadcast(server_id, {"type": "status", "data": self.get_status(server_id)})

        if force:
            await self._append_log(server_id, "[ALauncher] Force killing server process...", level="warn")
            try:
                proc.kill()
            except Exception:
                pass
            return self.get_status(server_id)

        try:
            await self.send_command(server_id, "stop")
        except Exception:
            try:
                proc.terminate()
            except Exception:
                pass

        try:
            await asyncio.wait_for(proc.wait(), timeout=20.0)
        except asyncio.TimeoutError:
            await self._append_log(
                server_id,
                "[ALauncher] Server did not stop within 20s; terminating process...",
                level="warn",
            )
            try:
                proc.kill()
            except Exception:
                pass
        return self.get_status(server_id)

    async def restart_server(self, server_id: str) -> dict[str, Any]:
        if self.is_running(server_id):
            await self.stop_server(server_id, force=False)
            await asyncio.sleep(0.8)
        return await self.start_server(server_id)

    async def stop_all(self) -> None:
        running = [sid for sid in list(self._runtimes.keys()) if self.is_running(sid)]
        if running:
            await asyncio.gather(*[self.stop_server(sid, force=False) for sid in running], return_exceptions=True)

    def get_host_stats(self) -> dict[str, Any]:
        vm = psutil.virtual_memory()
        try:
            disk = psutil.disk_usage(str(DATA_DIR.resolve()))
            disk_free_gb = round(disk.free / (1024**3), 1)
            disk_total_gb = round(disk.total / (1024**3), 1)
        except Exception:
            disk_free_gb, disk_total_gb = 0.0, 0.0
        return {
            "cpu_percent": round(psutil.cpu_percent(interval=None), 1),
            "cpu_cores": psutil.cpu_count(logical=True) or 1,
            "ram_used_gb": round(vm.used / (1024**3), 1),
            "ram_total_gb": round(vm.total / (1024**3), 1),
            "ram_percent": round(vm.percent, 1),
            "disk_free_gb": disk_free_gb,
            "disk_total_gb": disk_total_gb,
            "running_servers": sum(1 for sid in self._runtimes if self.is_running(sid)),
        }


process_manager = ProcessManager()
