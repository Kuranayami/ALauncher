from __future__ import annotations

import asyncio
import hashlib
import json
import re
import shutil
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import httpx

from .config import USER_AGENT, safe_resolve_child
from .security import (
    MAX_ARCHIVE_FILES,
    MAX_SERVER_ZIP_UNCOMPRESSED_BYTES,
    safe_extract_zip_member,
)
from .server_properties import read_server_properties


def _read_json_list(path: Path) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8", errors="replace"))
        return data if isinstance(data, list) else []
    except Exception:
        return []


def _write_json_list(path: Path, data: list[dict[str, Any]]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2), encoding="utf-8")


def offline_player_uuid(username: str) -> str:
    """Standard Minecraft offline-mode UUIDv3 for OfflinePlayer:<name>."""
    digest = bytearray(hashlib.md5(f"OfflinePlayer:{username}".encode("utf-8")).digest())
    digest[6] = (digest[6] & 0x0F) | 0x30
    digest[8] = (digest[8] & 0x3F) | 0x80
    return str(uuid.UUID(bytes=bytes(digest)))


async def lookup_mojang_player(username: str) -> tuple[str, str]:
    """Return (formatted_uuid, canonical_name), falling back to offline UUID if unavailable."""
    clean = username.strip()
    try:
        async with httpx.AsyncClient(
            timeout=6.0, headers={"User-Agent": USER_AGENT}
        ) as client:
            resp = await client.get(
                f"https://api.mojang.com/users/profiles/minecraft/{clean}"
            )
            if resp.status_code == 200:
                data = resp.json()
                raw_id = data["id"]
                formatted = str(uuid.UUID(raw_id))
                return formatted, data.get("name", clean)
    except Exception:
        pass
    return offline_player_uuid(clean), clean


def get_players_state(server_dir: Path, online_players: list[str] | None = None) -> dict[str, Any]:
    return {
        "online": online_players or [],
        "ops": _read_json_list(server_dir / "ops.json"),
        "whitelist": _read_json_list(server_dir / "whitelist.json"),
        "banned_players": _read_json_list(server_dir / "banned-players.json"),
        "banned_ips": _read_json_list(server_dir / "banned-ips.json"),
    }


async def add_op(server_dir: Path, username: str, level: int = 4) -> list[dict[str, Any]]:
    player_uuid, name = await lookup_mojang_player(username)
    ops_path = server_dir / "ops.json"
    ops = [o for o in _read_json_list(ops_path) if o.get("name", "").lower() != name.lower()]
    ops.append(
        {
            "uuid": player_uuid,
            "name": name,
            "level": max(1, min(4, int(level))),
            "bypassesPlayerLimit": False,
        }
    )
    _write_json_list(ops_path, ops)
    return ops


def remove_op(server_dir: Path, username: str) -> list[dict[str, Any]]:
    ops_path = server_dir / "ops.json"
    ops = [o for o in _read_json_list(ops_path) if o.get("name", "").lower() != username.lower()]
    _write_json_list(ops_path, ops)
    return ops


async def add_whitelist(server_dir: Path, username: str) -> list[dict[str, Any]]:
    player_uuid, name = await lookup_mojang_player(username)
    wl_path = server_dir / "whitelist.json"
    wl = [p for p in _read_json_list(wl_path) if p.get("name", "").lower() != name.lower()]
    wl.append({"uuid": player_uuid, "name": name})
    _write_json_list(wl_path, wl)
    return wl


def remove_whitelist(server_dir: Path, username: str) -> list[dict[str, Any]]:
    wl_path = server_dir / "whitelist.json"
    wl = [p for p in _read_json_list(wl_path) if p.get("name", "").lower() != username.lower()]
    _write_json_list(wl_path, wl)
    return wl


async def ban_player(
    server_dir: Path, username: str, reason: str = "Banned by operator"
) -> list[dict[str, Any]]:
    player_uuid, name = await lookup_mojang_player(username)
    ban_path = server_dir / "banned-players.json"
    bans = [b for b in _read_json_list(ban_path) if b.get("name", "").lower() != name.lower()]
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S +0000")
    bans.append(
        {
            "uuid": player_uuid,
            "name": name,
            "created": now,
            "source": "ALauncher",
            "expires": "forever",
            "reason": reason or "Banned by operator",
        }
    )
    _write_json_list(ban_path, bans)
    return bans


def unban_player(server_dir: Path, username: str) -> list[dict[str, Any]]:
    ban_path = server_dir / "banned-players.json"
    bans = [b for b in _read_json_list(ban_path) if b.get("name", "").lower() != username.lower()]
    _write_json_list(ban_path, bans)
    return bans


def ban_ip(server_dir: Path, ip: str, reason: str = "Banned by operator") -> list[dict[str, Any]]:
    ban_path = server_dir / "banned-ips.json"
    bans = [b for b in _read_json_list(ban_path) if b.get("ip") != ip]
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S +0000")
    bans.append(
        {
            "ip": ip.strip(),
            "created": now,
            "source": "ALauncher",
            "expires": "forever",
            "reason": reason or "Banned by operator",
        }
    )
    _write_json_list(ban_path, bans)
    return bans


def unban_ip(server_dir: Path, ip: str) -> list[dict[str, Any]]:
    ban_path = server_dir / "banned-ips.json"
    bans = [b for b in _read_json_list(ban_path) if b.get("ip") != ip]
    _write_json_list(ban_path, bans)
    return bans


# ---------------------------------------------------------------------------
# World Backups
# ---------------------------------------------------------------------------

def _get_world_dirs(server_dir: Path) -> list[Path]:
    props, _ = read_server_properties(server_dir)
    raw_level = (props.get("level-name", "world") or "world").strip()
    found: list[Path] = []
    for name in (raw_level, f"{raw_level}_nether", f"{raw_level}_the_end"):
        try:
            candidate = safe_resolve_child(server_dir, name)
        except ValueError:
            continue
        if candidate.exists() and candidate.is_dir():
            found.append(candidate)
    return found


def list_backups(server_dir: Path) -> list[dict[str, Any]]:
    backup_dir = server_dir / "backups"
    if not backup_dir.exists():
        return []
    out: list[dict[str, Any]] = []
    for f in backup_dir.glob("*.zip"):
        st = f.stat()
        out.append(
            {
                "filename": f.name,
                "size_bytes": st.st_size,
                "created_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
            }
        )
    out.sort(key=lambda x: x["created_at"], reverse=True)
    return out


async def create_world_backup(
    server_dir: Path,
    label: str | None = None,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    backup_dir = server_dir / "backups"
    backup_dir.mkdir(parents=True, exist_ok=True)

    world_dirs = _get_world_dirs(server_dir)
    props, _ = read_server_properties(server_dir)
    level_name = props.get("level-name", "world") or "world"

    if not world_dirs:
        raise RuntimeError(
            f"World folder '{level_name}' does not exist yet. Start the server once to generate the world."
        )

    stamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    safe_label = ""
    if label:
        slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", label.strip()).strip("-")[:32]
        if slug:
            safe_label = f"_{slug}"

    zip_name = f"backup_{level_name}_{stamp}{safe_label}.zip"
    zip_path = backup_dir / zip_name

    def _do_zip() -> dict[str, Any]:
        all_files: list[tuple[Path, str]] = []
        for wd in world_dirs:
            for item in wd.rglob("*"):
                if item.is_file() and item.name != "session.lock":
                    rel = item.relative_to(server_dir).as_posix()
                    all_files.append((item, rel))

        total = max(len(all_files), 1)
        if progress_cb:
            progress_cb(5.0, f"Archiving {len(all_files)} world files...")

        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            for idx, (file_path, arcname) in enumerate(all_files, start=1):
                try:
                    zf.write(file_path, arcname)
                except PermissionError:
                    # Skip locked files while live if any
                    continue
                if progress_cb and (idx % 25 == 0 or idx == total):
                    pct = 5.0 + (idx / total) * 90.0
                    progress_cb(pct, f"Compressing world ({idx}/{total} files)...")

        st = zip_path.stat()
        return {
            "filename": zip_name,
            "size_bytes": st.st_size,
            "created_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
            "files_count": len(all_files),
        }

    return await asyncio.to_thread(_do_zip)


async def restore_world_backup(
    server_dir: Path,
    filename: str,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    backup_dir = server_dir / "backups"
    zip_path = safe_resolve_child(backup_dir, filename)
    if not zip_path.exists() or zip_path.suffix.lower() != ".zip":
        raise FileNotFoundError(f"Backup not found: {filename}")

    def _do_restore() -> dict[str, Any]:
        if progress_cb:
            progress_cb(10.0, "Inspecting backup archive...")

        with zipfile.ZipFile(zip_path, "r") as zf:
            members = zf.infolist()
            if len(members) > MAX_ARCHIVE_FILES:
                raise ValueError("Backup archive contains too many entries.")
            top_dirs = {m.filename.split("/", 1)[0] for m in members if "/" in m.filename}
            # Remove existing target world dirs before extracting cleanly
            if progress_cb:
                progress_cb(25.0, "Replacing existing world directories...")
            for td in top_dirs:
                target = safe_resolve_child(server_dir, td)
                if target.exists() and target.is_dir() and target.name != "backups":
                    shutil.rmtree(target, ignore_errors=True)

            total = max(len(members), 1)
            remaining = MAX_SERVER_ZIP_UNCOMPRESSED_BYTES
            for idx, member in enumerate(members, start=1):
                dest = safe_resolve_child(server_dir, member.filename)
                if member.is_dir():
                    dest.mkdir(parents=True, exist_ok=True)
                else:
                    written = safe_extract_zip_member(zf, member, dest, remaining)
                    remaining -= written
                if progress_cb and (idx % 25 == 0 or idx == total):
                    pct = 30.0 + (idx / total) * 68.0
                    progress_cb(pct, f"Restoring files ({idx}/{total})...")

        return {"restored": filename, "directories": sorted(top_dirs)}

    return await asyncio.to_thread(_do_restore)


def delete_backup(server_dir: Path, filename: str) -> None:
    backup_dir = server_dir / "backups"
    target = safe_resolve_child(backup_dir, filename)
    if not target.exists():
        raise FileNotFoundError(f"Backup not found: {filename}")
    target.unlink()
