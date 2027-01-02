from __future__ import annotations

import json
import os
import re
import sys
import threading
from pathlib import Path
from typing import Any

IS_FROZEN = bool(getattr(sys, "frozen", False))


def _resolve_bundle_dir() -> Path:
    if IS_FROZEN and hasattr(sys, "_MEIPASS"):
        return Path(getattr(sys, "_MEIPASS")).resolve()
    return Path(__file__).resolve().parent.parent


def _dir_is_writable(path: Path) -> bool:
    try:
        path.mkdir(parents=True, exist_ok=True)
        probe = path / ".alauncher_write_probe"
        probe.write_text("ok", encoding="utf-8")
        probe.unlink(missing_ok=True)
        return True
    except OSError:
        return False


def _resolve_data_dir(root_dir: Path) -> Path:
    override = os.environ.get("ALAUNCHER_DATA_DIR", "").strip()
    if override:
        return Path(override).expanduser().resolve()

    if IS_FROZEN:
        exe_dir = Path(sys.executable).resolve().parent
        # 1. If placed alongside an existing repo or portable data folder, share it!
        if (exe_dir / "data").exists() or (exe_dir / "backend").exists():
            return (exe_dir / "data").resolve()
        # 2. If running out of <project>/dist/ALauncher.exe, share <project>/data with the website!
        if (exe_dir.parent / "backend").exists() and (
            (exe_dir.parent / "data").exists() or (exe_dir.parent / "start-alauncher.bat").exists()
        ):
            return (exe_dir.parent / "data").resolve()
        # 3. Portable mode next to ALauncher.exe when writable (Downloads, Desktop, USB, etc.)
        if _dir_is_writable(exe_dir):
            return (exe_dir / "data").resolve()
        # 4. Fallback for read-only install folders (e.g. Program Files)
        local_app = os.environ.get("LOCALAPPDATA")
        if local_app:
            return (Path(local_app) / "ALauncher" / "data").resolve()
        return (Path.home() / ".alauncher" / "data").resolve()

    return (root_dir / "data").resolve()


BUNDLE_DIR = _resolve_bundle_dir()
ROOT_DIR = Path(sys.executable).resolve().parent if IS_FROZEN else Path(__file__).resolve().parent.parent
DATA_DIR = _resolve_data_dir(ROOT_DIR)
SERVERS_DIR = DATA_DIR / "servers"
EXPORTS_DIR = DATA_DIR / "exports"
RUNTIMES_DIR = DATA_DIR / "runtimes"
PLAYIT_DIR = DATA_DIR / "playit"
FRONTEND_DIST_DIR = BUNDLE_DIR / "frontend" / "dist"
CONFIG_FILE = DATA_DIR / "config.json"
SERVERS_INDEX_FILE = DATA_DIR / "servers.json"

APP_VERSION = "1.3.4"
USER_AGENT = f"ALauncher/{APP_VERSION} (Minecraft Server Launcher; localhost)"
DEFAULT_PUBLIC_DIRECTORY_URL = "https://alauncher-public-directory.kuralauncher.workers.dev"

DEFAULT_SETTINGS: dict[str, Any] = {
    "curseforge_api_key": "",
    "discord_webhook_url": "",
    "discord_notify_start": True,
    "discord_notify_stop": True,
    "discord_notify_crash": True,
    "discord_notify_players": False,
    "default_min_ram_mb": 1024,
    "default_max_ram_mb": 4096,
    "default_port": 25565,
    "default_jvm_preset": "aikar",
    "auto_accept_eula": True,
    "auto_download_java": True,
    "close_to_tray": True,
    "theme": "emerald",
    "public_directory_url": DEFAULT_PUBLIC_DIRECTORY_URL,
}

_lock = threading.RLock()


def ensure_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    SERVERS_DIR.mkdir(parents=True, exist_ok=True)
    EXPORTS_DIR.mkdir(parents=True, exist_ok=True)
    RUNTIMES_DIR.mkdir(parents=True, exist_ok=True)
    PLAYIT_DIR.mkdir(parents=True, exist_ok=True)


def load_settings() -> dict[str, Any]:
    ensure_dirs()
    with _lock:
        if not CONFIG_FILE.exists():
            save_settings(DEFAULT_SETTINGS.copy())
            return DEFAULT_SETTINGS.copy()
        try:
            data = json.loads(CONFIG_FILE.read_text(encoding="utf-8-sig"))
            merged = DEFAULT_SETTINGS.copy()
            merged.update(data)
            # Upgrade existing installs that had empty public_directory_url before global directory launch
            if not str(merged.get("public_directory_url") or "").strip():
                merged["public_directory_url"] = DEFAULT_PUBLIC_DIRECTORY_URL
            return merged
        except Exception:
            return DEFAULT_SETTINGS.copy()


def save_settings(settings: dict[str, Any]) -> dict[str, Any]:
    ensure_dirs()
    with _lock:
        merged = DEFAULT_SETTINGS.copy()
        merged.update(settings)
        CONFIG_FILE.write_text(json.dumps(merged, indent=2), encoding="utf-8")
        return merged


def load_servers_registry() -> dict[str, dict[str, Any]]:
    ensure_dirs()
    with _lock:
        if not SERVERS_INDEX_FILE.exists():
            return {}
        try:
            return json.loads(SERVERS_INDEX_FILE.read_text(encoding="utf-8-sig"))
        except Exception:
            return {}


def save_servers_registry(registry: dict[str, dict[str, Any]]) -> None:
    ensure_dirs()
    with _lock:
        SERVERS_INDEX_FILE.write_text(json.dumps(registry, indent=2), encoding="utf-8")


def get_server_record(server_id: str) -> dict[str, Any] | None:
    validate_server_id(server_id)
    return load_servers_registry().get(server_id)


def upsert_server_record(server_id: str, record: dict[str, Any]) -> dict[str, Any]:
    validate_server_id(server_id)
    with _lock:
        reg = load_servers_registry()
        reg[server_id] = record
        save_servers_registry(reg)
        return record


def delete_server_record(server_id: str) -> None:
    validate_server_id(server_id)
    with _lock:
        reg = load_servers_registry()
        reg.pop(server_id, None)
        save_servers_registry(reg)


def slugify_server_id(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    if not slug:
        slug = "mc-server"
    slug = slug[:40]
    reg = load_servers_registry()
    candidate = slug
    idx = 2
    while candidate in reg or (SERVERS_DIR / candidate).exists():
        candidate = f"{slug}-{idx}"
        idx += 1
    return candidate


def validate_server_id(server_id: str) -> str:
    if not re.fullmatch(r"[a-z0-9][a-z0-9_-]{0,63}", server_id):
        raise ValueError(f"Invalid server ID: {server_id}")
    return server_id


def get_server_dir(server_id: str) -> Path:
    validate_server_id(server_id)
    rec = load_servers_registry().get(server_id)
    if rec and rec.get("custom_path"):
        return Path(rec["custom_path"]).resolve()
    path = (SERVERS_DIR / server_id).resolve()
    if SERVERS_DIR.resolve() not in path.parents:
        raise ValueError("Invalid server path")
    return path


def safe_resolve_child(base_dir: Path, relative_path: str) -> Path:
    if "\x00" in relative_path:
        raise ValueError("Null byte in path")
    clean = relative_path.replace("\\", "/").lstrip("/")
    if not clean:
        raise ValueError("Empty relative path")
    parts = [p for p in clean.split("/") if p]
    if any(p == ".." for p in parts):
        raise ValueError(f"Unsafe path traversal detected: {relative_path}")
    # Also block Windows drive-letter prefixes embedded in relative archive entries (e.g. C:/evil)
    if re.match(r"^[A-Za-z]:", parts[0]):
        raise ValueError(f"Absolute drive path blocked: {relative_path}")
    target = (base_dir / clean).resolve()
    base_resolved = base_dir.resolve()
    if target != base_resolved and base_resolved not in target.parents:
        raise ValueError(f"Unsafe path traversal detected: {relative_path}")
    return target
