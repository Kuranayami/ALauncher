from __future__ import annotations

import asyncio
import time
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .config import (
    get_server_dir,
    get_server_record,
    load_servers_registry,
    upsert_server_record,
)
from .crash_analyzer import analyze_server_crashes
from .discord_alerts import send_discord_alert
from .players_backups import create_world_backup, delete_backup, list_backups
from .playit_manager import playit_manager
from .process_manager import process_manager
from .tasks import task_manager

DEFAULT_AUTOMATION: dict[str, Any] = {
    "auto_restart_on_crash": False,
    "max_crash_restarts": 3,
    "crash_window_minutes": 10,
    "scheduled_backup_enabled": False,
    "backup_interval_hours": 6,
    "backup_keep_last": 5,
    "scheduled_restart_enabled": False,
    "restart_interval_hours": 12,
    "restart_warn_seconds": 60,
}


def get_server_automation(record: dict[str, Any]) -> dict[str, Any]:
    merged = dict(DEFAULT_AUTOMATION)
    raw = record.get("automation")
    if isinstance(raw, dict):
        merged.update(raw)
    return merged


def _format_public_addresses(port: int, bedrock_port: int | None = None) -> str:
    st = playit_manager.get_status()
    if not st.get("running"):
        return ""
    addrs: list[str] = []
    for t in st.get("tunnels") or []:
        if t.get("is_disabled"):
            continue
        lp = t.get("local_port")
        if lp == port or (bedrock_port and lp == bedrock_port):
            addrs.append(str(t.get("display_address")))
    if not addrs:
        for t in st.get("tunnels") or []:
            if not t.get("is_disabled") and t.get("display_address"):
                addrs.append(str(t["display_address"]))
                break
    return " · ".join(addrs)


class AutomationManager:
    """Runs background scheduled world backups, scheduled restarts, crash auto-restart, and Discord alerts."""

    def __init__(self) -> None:
        self._loop_task: asyncio.Task[Any] | None = None
        self._crash_times: dict[str, list[float]] = defaultdict(list)
        self._last_auto_backup: dict[str, float] = {}
        self._restarting_scheduled: set[str] = set()
        self._backing_up: set[str] = set()

    def start(self) -> None:
        process_manager.set_event_hook(self.on_server_event)
        if self._loop_task is None or self._loop_task.done():
            self._loop_task = asyncio.create_task(self._scheduler_loop())

    async def stop(self) -> None:
        if self._loop_task and not self._loop_task.done():
            self._loop_task.cancel()
            try:
                await self._loop_task
            except asyncio.CancelledError:
                pass
        self._loop_task = None

    async def on_server_event(self, event: str, server_id: str, extra: dict[str, Any]) -> None:
        record = get_server_record(server_id)
        if not record:
            return
        name = record.get("name") or server_id
        loader = str(record.get("loader") or "vanilla").title()
        mc_ver = str(record.get("mc_version") or "")
        port = int(record.get("port") or 25565)
        bport = int(record.get("bedrock_port") or 19132) if record.get("crossplay_enabled") else None

        if event == "online":
            public_addr = _format_public_addresses(port, bport)
            fields = [
                {"name": "Engine", "value": f"{loader} {mc_ver}", "inline": True},
                {"name": "Local Port", "value": f"`:{port}`", "inline": True},
            ]
            if public_addr:
                fields.append({"name": "Join Address (playit.gg)", "value": f"`{public_addr}`", "inline": False})
            await send_discord_alert(
                f"🟢 {name} is Online!",
                "Minecraft server finished starting and is ready for players.",
                color=0x22C55E,
                fields=fields,
                event_key="discord_notify_start",
            )
        elif event == "stopped":
            await send_discord_alert(
                f"⚪ {name} Stopped",
                "Server shut down cleanly.",
                color=0x64748B,
                event_key="discord_notify_stop",
            )
        elif event == "crashed":
            code = extra.get("exit_code")
            # Run quick crash diagnosis for Discord summary
            diag_note = ""
            try:
                server_dir = get_server_dir(server_id)
                diag = await asyncio.to_thread(
                    analyze_server_crashes,
                    server_dir,
                    process_manager.get_logs(server_id, limit=250),
                    str(record.get("loader") or "vanilla"),
                )
                if diag.get("findings"):
                    diag_note = f"\n**Likely cause:** {diag['findings'][0]['title']}"
            except Exception:
                pass

            auto = get_server_automation(record)
            will_restart = False
            attempt_num = 0
            max_attempts = max(1, int(auto.get("max_crash_restarts", 3)))
            window_sec = max(1, int(auto.get("crash_window_minutes", 10))) * 60

            if auto.get("auto_restart_on_crash"):
                now = time.time()
                recent = [t for t in self._crash_times[server_id] if now - t <= window_sec]
                recent.append(now)
                self._crash_times[server_id] = recent
                attempt_num = len(recent)
                if attempt_num <= max_attempts:
                    will_restart = True

            desc = f"Server process crashed with exit code `{code}`.{diag_note}"
            if will_restart:
                desc += f"\nAuto-restarting in 5 seconds (attempt {attempt_num}/{max_attempts})."
            elif auto.get("auto_restart_on_crash"):
                desc += f"\nCrash-loop protection paused auto-restart after {max_attempts} crashes in {auto.get('crash_window_minutes', 10)} min."

            await send_discord_alert(
                f"🔴 {name} Crashed",
                desc,
                color=0xF43F5E,
                event_key="discord_notify_crash",
            )

            if will_restart:
                asyncio.create_task(self._delayed_crash_restart(server_id, attempt_num, max_attempts))
        elif event == "player_join":
            player = extra.get("player", "Player")
            count = extra.get("player_count", 1)
            await send_discord_alert(
                f"👋 {player} joined {name}",
                f"Players online: **{count}**",
                color=0x38BDF8,
                event_key="discord_notify_players",
            )
        elif event == "player_leave":
            player = extra.get("player", "Player")
            count = extra.get("player_count", 0)
            await send_discord_alert(
                f"🚪 {player} left {name}",
                f"Players online: **{count}**",
                color=0x94A3B8,
                event_key="discord_notify_players",
            )

    async def _delayed_crash_restart(self, server_id: str, attempt: int, max_attempts: int) -> None:
        await process_manager.append_system_log(
            server_id,
            f"[ALauncher] Crash auto-restart scheduled in 5s (attempt {attempt}/{max_attempts})...",
            level="warn",
        )
        await asyncio.sleep(5.0)
        if process_manager.is_running(server_id):
            return
        try:
            await process_manager.start_server(server_id)
        except Exception as exc:
            await process_manager.append_system_log(
                server_id,
                f"[ALauncher] Auto-restart failed: {exc}",
                level="error",
            )

    async def _scheduler_loop(self) -> None:
        while True:
            try:
                await asyncio.sleep(30.0)
                await self._tick()
            except asyncio.CancelledError:
                return
            except Exception:
                continue

    async def _tick(self) -> None:
        reg = load_servers_registry()
        now = time.time()
        for server_id, record in reg.items():
            if record.get("install_status") != "ready":
                continue
            auto = get_server_automation(record)

            # 1. Scheduled World Backup
            if auto.get("scheduled_backup_enabled") and server_id not in self._backing_up:
                interval_sec = max(1, int(auto.get("backup_interval_hours", 6))) * 3600
                last_iso = record.get("last_auto_backup_at")
                last_ts = self._last_auto_backup.get(server_id)
                if last_ts is None and last_iso:
                    try:
                        last_ts = datetime.fromisoformat(last_iso).timestamp()
                    except Exception:
                        last_ts = 0.0
                if last_ts is None:
                    # Wait full interval from startup if never backed up yet, unless server is running
                    self._last_auto_backup[server_id] = now
                    last_ts = now
                if now - last_ts >= interval_sec:
                    asyncio.create_task(self.run_auto_backup(server_id, int(auto.get("backup_keep_last", 5))))

            # 2. Scheduled Safe Restart (only while server is running)
            if (
                auto.get("scheduled_restart_enabled")
                and server_id not in self._restarting_scheduled
                and process_manager.is_running(server_id)
            ):
                st = process_manager.get_status(server_id)
                interval_sec = max(1, int(auto.get("restart_interval_hours", 12))) * 3600
                if st.get("status") == "running" and st.get("uptime_seconds", 0) >= interval_sec:
                    warn_sec = max(10, min(300, int(auto.get("restart_warn_seconds", 60))))
                    asyncio.create_task(self._run_scheduled_restart(server_id, warn_sec))

    async def run_auto_backup(self, server_id: str, keep_last: int = 5) -> None:
        if server_id in self._backing_up:
            return
        self._backing_up.add(server_id)
        try:
            record = get_server_record(server_id)
            if not record:
                return
            server_dir = get_server_dir(server_id)

            async def _job(task_id: str) -> Any:
                def _cb(pct: float, msg: str) -> None:
                    task_manager.update(task_id, progress=pct, message=msg)

                if process_manager.is_running(server_id):
                    try:
                        await process_manager.send_command(server_id, "save-all")
                        await asyncio.sleep(1.5)
                    except Exception:
                        pass
                res = await create_world_backup(server_dir, label="auto", progress_cb=_cb)
                # Prune old auto backups beyond keep_last
                all_bks = list_backups(server_dir)
                auto_bks = [b for b in all_bks if b["filename"].endswith("_auto.zip")]
                keep = max(1, min(50, keep_last))
                for stale in auto_bks[keep:]:
                    try:
                        delete_backup(server_dir, stale["filename"])
                    except Exception:
                        pass
                rec = get_server_record(server_id)
                if rec:
                    rec["last_auto_backup_at"] = datetime.now(timezone.utc).isoformat()
                    upsert_server_record(server_id, rec)
                return res

            self._last_auto_backup[server_id] = time.time()
            task_manager.spawn(
                title=f"Scheduled Backup: {record.get('name', server_id)}",
                kind="backup_create",
                coro_factory=_job,
                server_id=server_id,
            )
        finally:
            self._backing_up.discard(server_id)

    async def _run_scheduled_restart(self, server_id: str, warn_seconds: int) -> None:
        self._restarting_scheduled.add(server_id)
        try:
            if not process_manager.is_running(server_id):
                return
            try:
                await process_manager.send_command(
                    server_id,
                    f"say [ALauncher] Scheduled server restart in {warn_seconds} seconds!",
                )
            except Exception:
                pass
            if warn_seconds > 10:
                await asyncio.sleep(warn_seconds - 10)
                if not process_manager.is_running(server_id):
                    return
                try:
                    await process_manager.send_command(
                        server_id, "say [ALauncher] Restarting in 10 seconds..."
                    )
                except Exception:
                    pass
                await asyncio.sleep(10.0)
            else:
                await asyncio.sleep(warn_seconds)

            if process_manager.is_running(server_id):
                try:
                    await process_manager.send_command(server_id, "save-all")
                    await asyncio.sleep(1.5)
                except Exception:
                    pass
                await process_manager.restart_server(server_id)
        finally:
            self._restarting_scheduled.discard(server_id)


automation_manager = AutomationManager()
