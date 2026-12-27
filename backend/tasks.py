from __future__ import annotations

import asyncio
import threading
import uuid
from datetime import datetime, timezone
from typing import Any, Callable, Coroutine


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class TaskManager:
    """Tracks long-running background operations (installs, downloads, backups, modpacks)."""

    def __init__(self) -> None:
        self._tasks: dict[str, dict[str, Any]] = {}
        self._lock = threading.RLock()

    def create(self, title: str, kind: str, server_id: str | None = None) -> str:
        task_id = uuid.uuid4().hex[:12]
        now = _now_iso()
        with self._lock:
            self._tasks[task_id] = {
                "id": task_id,
                "title": title,
                "kind": kind,
                "status": "queued",
                "progress": 0.0,
                "message": "Starting...",
                "server_id": server_id,
                "result": None,
                "error": None,
                "created_at": now,
                "updated_at": now,
            }
            # Keep last 60 tasks
            if len(self._tasks) > 60:
                oldest = sorted(self._tasks.values(), key=lambda t: t["created_at"])[:-60]
                for item in oldest:
                    if item["status"] in ("completed", "failed"):
                        self._tasks.pop(item["id"], None)
        return task_id

    def update(
        self,
        task_id: str,
        *,
        status: str | None = None,
        progress: float | None = None,
        message: str | None = None,
        result: Any = None,
        error: str | None = None,
        server_id: str | None = None,
    ) -> None:
        with self._lock:
            task = self._tasks.get(task_id)
            if not task:
                return
            if status is not None:
                task["status"] = status
            if progress is not None:
                task["progress"] = max(0.0, min(100.0, round(progress, 1)))
            if message is not None:
                task["message"] = message
            if result is not None:
                task["result"] = result
            if error is not None:
                task["error"] = error
            if server_id is not None:
                task["server_id"] = server_id
            task["updated_at"] = _now_iso()

    def get(self, task_id: str) -> dict[str, Any] | None:
        with self._lock:
            t = self._tasks.get(task_id)
            return dict(t) if t else None

    def list_all(self) -> list[dict[str, Any]]:
        with self._lock:
            return sorted(
                [dict(t) for t in self._tasks.values()],
                key=lambda x: x["created_at"],
                reverse=True,
            )

    def spawn(
        self,
        title: str,
        kind: str,
        coro_factory: Callable[[str], Coroutine[Any, Any, Any]],
        server_id: str | None = None,
    ) -> str:
        task_id = self.create(title, kind, server_id=server_id)

        async def _runner() -> None:
            self.update(task_id, status="running", progress=1.0)
            try:
                res = await coro_factory(task_id)
                self.update(
                    task_id,
                    status="completed",
                    progress=100.0,
                    message="Completed",
                    result=res,
                )
            except Exception as exc:
                self.update(
                    task_id,
                    status="failed",
                    message=f"Failed: {exc}",
                    error=str(exc),
                )

        asyncio.create_task(_runner())
        return task_id


task_manager = TaskManager()
