from __future__ import annotations

import asyncio
import shutil
import struct
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from .config import safe_resolve_child
from .security import (
    MAX_ARCHIVE_FILES,
    MAX_SERVER_ZIP_UNCOMPRESSED_BYTES,
    safe_extract_zip_member,
)
from .server_properties import read_server_properties

EDITABLE_EXTENSIONS: frozenset[str] = frozenset(
    {
        ".properties",
        ".yml",
        ".yaml",
        ".toml",
        ".json",
        ".json5",
        ".cfg",
        ".conf",
        ".txt",
        ".log",
        ".mcmeta",
        ".js",
        ".zs",
        ".snbt",
        ".ini",
        ".md",
    }
)
MAX_TEXT_EDIT_BYTES = 1_500_000  # 1.5 MB text edit ceiling
MAX_ICON_BYTES = 512 * 1024  # 512 KB max for 64x64 server-icon.png

PROTECTED_DELETE_NAMES = frozenset(
    {
        "server.jar",
        "server.properties",
        "eula.txt",
        "libraries",
        "versions",
        "backups",
    }
)


def _is_editable_file(path: Path) -> bool:
    return path.suffix.lower() in EDITABLE_EXTENSIONS


def list_server_files(server_dir: Path, rel_path: str = "") -> dict[str, Any]:
    """List directory entries strictly inside server_dir."""
    base = server_dir.resolve()
    target = base if not rel_path.strip() else safe_resolve_child(base, rel_path)
    if not target.exists() or not target.is_dir():
        raise FileNotFoundError(f"Directory not found: {rel_path or '/'}")

    entries: list[dict[str, Any]] = []
    for item in sorted(target.iterdir(), key=lambda p: (0 if p.is_dir() else 1, p.name.lower())):
        if item.name.startswith(".tmp_") or item.name.startswith(".upload_") or item.name == ".alauncher_mod_sides.json":
            continue
        try:
            if item.is_symlink():
                # Do not traverse symlinks pointing outside server_dir
                resolved = item.resolve()
                if resolved != base and base not in resolved.parents:
                    continue
            st = item.stat()
        except OSError:
            continue
        rel = item.relative_to(base).as_posix()
        entries.append(
            {
                "name": item.name,
                "path": rel,
                "is_dir": item.is_dir(),
                "size_bytes": 0 if item.is_dir() else st.st_size,
                "editable": (not item.is_dir()) and _is_editable_file(item) and st.st_size <= MAX_TEXT_EDIT_BYTES,
                "modified_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
            }
        )

    current_rel = "" if target == base else target.relative_to(base).as_posix()
    parent_rel = None
    if current_rel:
        parent = target.parent
        parent_rel = "" if parent == base else parent.relative_to(base).as_posix()

    return {
        "path": current_rel,
        "parent": parent_rel,
        "entries": entries,
    }


def read_server_text_file(server_dir: Path, rel_path: str) -> dict[str, Any]:
    target = safe_resolve_child(server_dir, rel_path)
    if not target.exists() or not target.is_file():
        raise FileNotFoundError(f"File not found: {rel_path}")
    if not _is_editable_file(target):
        raise ValueError(f"File type '{target.suffix}' cannot be opened in the text editor.")
    st = target.stat()
    if st.st_size > MAX_TEXT_EDIT_BYTES:
        raise ValueError(
            f"File is too large to edit in browser ({st.st_size // 1024} KB > {MAX_TEXT_EDIT_BYTES // 1024} KB)."
        )
    content = target.read_text(encoding="utf-8", errors="replace")
    return {
        "path": target.relative_to(server_dir.resolve()).as_posix(),
        "name": target.name,
        "size_bytes": st.st_size,
        "content": content,
        "modified_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
    }


def write_server_text_file(server_dir: Path, rel_path: str, content: str) -> dict[str, Any]:
    target = safe_resolve_child(server_dir, rel_path)
    if not _is_editable_file(target):
        raise ValueError(f"File type '{target.suffix}' is not editable.")
    encoded = content.encode("utf-8")
    if len(encoded) > MAX_TEXT_EDIT_BYTES:
        raise ValueError("File content exceeds maximum editable size limit.")
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(encoded)
    st = target.stat()
    return {
        "path": target.relative_to(server_dir.resolve()).as_posix(),
        "name": target.name,
        "size_bytes": st.st_size,
        "modified_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
    }


def delete_server_file_entry(server_dir: Path, rel_path: str) -> None:
    base = server_dir.resolve()
    target = safe_resolve_child(base, rel_path)
    if target == base:
        raise ValueError("Cannot delete server root directory.")
    rel = target.relative_to(base).as_posix()
    if rel.lower() in PROTECTED_DELETE_NAMES:
        raise ValueError(f"Protected server file/folder cannot be deleted here: {rel}")
    if not target.exists():
        raise FileNotFoundError(f"Path not found: {rel_path}")
    if target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink()


# ---------------------------------------------------------------------------
# Server Icon (`server-icon.png` — strict 64x64 PNG validation)
# ---------------------------------------------------------------------------

def validate_and_save_server_icon(server_dir: Path, raw_bytes: bytes) -> dict[str, Any]:
    if not raw_bytes or len(raw_bytes) > MAX_ICON_BYTES:
        raise ValueError("Icon file must be a PNG under 512 KB.")
    # Verify PNG signature + IHDR chunk dimensions == 64x64
    if len(raw_bytes) < 24 or raw_bytes[:8] != b"\x89PNG\r\n\x1a\n" or raw_bytes[12:16] != b"IHDR":
        raise ValueError("Server icon must be a valid PNG image.")
    width, height = struct.unpack(">II", raw_bytes[16:24])
    if width != 64 or height != 64:
        raise ValueError(f"Minecraft requires server-icon.png to be exactly 64x64 pixels (got {width}x{height}).")
    dest = server_dir / "server-icon.png"
    dest.write_bytes(raw_bytes)
    return {"saved": True, "size_bytes": len(raw_bytes), "width": width, "height": height}


def delete_server_icon(server_dir: Path) -> None:
    icon = server_dir / "server-icon.png"
    icon.unlink(missing_ok=True)


# ---------------------------------------------------------------------------
# World & Datapack Management
# ---------------------------------------------------------------------------

def _dir_size(path: Path, max_files: int = 8000) -> int:
    if not path.exists():
        return 0
    total = 0
    cnt = 0
    for item in path.rglob("*"):
        if item.is_file():
            try:
                total += item.stat().st_size
            except OSError:
                pass
            cnt += 1
            if cnt >= max_files:
                break
    return total


def get_worlds_and_datapacks(server_dir: Path) -> dict[str, Any]:
    props, _ = read_server_properties(server_dir)
    level_name = (props.get("level-name", "world") or "world").strip()
    try:
        overworld = safe_resolve_child(server_dir, level_name)
    except ValueError:
        level_name = "world"
        overworld = server_dir / "world"

    # Vanilla/Fabric/Forge store Nether & End inside world/DIM-1 & world/DIM1; Paper splits into world_nether & world_the_end
    paper_nether = safe_resolve_child(server_dir, f"{level_name}_nether")
    paper_end = safe_resolve_child(server_dir, f"{level_name}_the_end")
    vanilla_nether = overworld / "DIM-1"
    vanilla_end = overworld / "DIM1"

    nether_path = paper_nether if paper_nether.exists() else vanilla_nether
    end_path = paper_end if paper_end.exists() else vanilla_end

    dp_dir = overworld / "datapacks"
    datapacks: list[dict[str, Any]] = []
    if dp_dir.exists() and dp_dir.is_dir():
        for item in sorted(dp_dir.iterdir(), key=lambda p: p.name.lower()):
            if item.is_file() and (item.name.lower().endswith(".zip") or item.name.lower().endswith(".zip.disabled")):
                st = item.stat()
                datapacks.append(
                    {
                        "filename": item.name,
                        "enabled": not item.name.lower().endswith(".disabled"),
                        "size_bytes": st.st_size,
                        "is_dir": False,
                        "modified_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
                    }
                )
            elif item.is_dir() and (item / "pack.mcmeta").exists():
                st = item.stat()
                datapacks.append(
                    {
                        "filename": item.name,
                        "enabled": True,
                        "size_bytes": _dir_size(item, max_files=1000),
                        "is_dir": True,
                        "modified_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
                    }
                )

    return {
        "level_name": level_name,
        "dimensions": [
            {
                "id": "overworld",
                "label": "Overworld",
                "path": overworld.relative_to(server_dir.resolve()).as_posix(),
                "exists": overworld.exists(),
                "size_bytes": _dir_size(overworld),
            },
            {
                "id": "nether",
                "label": "The Nether",
                "path": nether_path.relative_to(server_dir.resolve()).as_posix(),
                "exists": nether_path.exists(),
                "size_bytes": _dir_size(nether_path),
            },
            {
                "id": "end",
                "label": "The End",
                "path": end_path.relative_to(server_dir.resolve()).as_posix(),
                "exists": end_path.exists(),
                "size_bytes": _dir_size(end_path),
            },
        ],
        "datapacks": datapacks,
    }


def reset_world_dimension(server_dir: Path, dimension: str) -> dict[str, Any]:
    if dimension not in ("overworld", "nether", "end"):
        raise ValueError(f"Invalid dimension: {dimension}")
    props, _ = read_server_properties(server_dir)
    level_name = (props.get("level-name", "world") or "world").strip()
    overworld = safe_resolve_child(server_dir, level_name)
    removed: list[str] = []

    if dimension == "overworld":
        for name in (level_name, f"{level_name}_nether", f"{level_name}_the_end"):
            target = safe_resolve_child(server_dir, name)
            if target.exists() and target.is_dir():
                shutil.rmtree(target)
                removed.append(name)
    elif dimension == "nether":
        for target in (safe_resolve_child(server_dir, f"{level_name}_nether"), overworld / "DIM-1"):
            if target.exists() and target.is_dir():
                shutil.rmtree(target)
                removed.append(target.relative_to(server_dir.resolve()).as_posix())
    elif dimension == "end":
        for target in (safe_resolve_child(server_dir, f"{level_name}_the_end"), overworld / "DIM1"):
            if target.exists() and target.is_dir():
                shutil.rmtree(target)
                removed.append(target.relative_to(server_dir.resolve()).as_posix())

    return {"dimension": dimension, "removed": removed}


async def install_uploaded_world_zip(
    server_dir: Path,
    zip_path: Path,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Replace the server's active world folder from a custom uploaded world/map .zip."""
    props, _ = read_server_properties(server_dir)
    level_name = (props.get("level-name", "world") or "world").strip()
    world_dir = safe_resolve_child(server_dir, level_name)

    def _extract() -> dict[str, Any]:
        with zipfile.ZipFile(zip_path, "r") as zf:
            members = [m for m in zf.infolist() if not m.filename.startswith("__MACOSX/")]
            file_members = [m for m in members if not m.is_dir()]
            if not file_members:
                raise ValueError("Uploaded world ZIP is empty.")
            if len(file_members) > MAX_ARCHIVE_FILES:
                raise ValueError("World archive contains too many files.")

            # Find level.dat to strip any wrapper folder cleanly
            level_entry = next(
                (m.filename for m in file_members if m.filename == "level.dat" or m.filename.endswith("/level.dat")),
                None,
            )
            strip_prefix = ""
            if level_entry and "/" in level_entry:
                strip_prefix = level_entry[: -len("level.dat")]
            elif not level_entry:
                top_segments = {m.filename.split("/", 1)[0] for m in file_members if "/" in m.filename}
                if len(top_segments) == 1 and not any("/" not in m.filename for m in file_members):
                    strip_prefix = next(iter(top_segments)) + "/"

            if progress_cb:
                progress_cb(12.0, f"Replacing world folder '{level_name}'...")

            if world_dir.exists():
                shutil.rmtree(world_dir, ignore_errors=True)
            world_dir.mkdir(parents=True, exist_ok=True)

            total = max(len(file_members), 1)
            remaining = MAX_SERVER_ZIP_UNCOMPRESSED_BYTES
            extracted = 0
            for idx, m in enumerate(file_members, start=1):
                rel = m.filename
                if strip_prefix:
                    if not rel.startswith(strip_prefix):
                        continue
                    rel = rel[len(strip_prefix) :]
                if not rel or rel.endswith("session.lock"):
                    continue
                dest = safe_resolve_child(world_dir, rel)
                written = safe_extract_zip_member(zf, m, dest, remaining)
                remaining -= written
                extracted += 1
                if progress_cb and (idx % 25 == 0 or idx == total):
                    progress_cb(15.0 + (idx / total) * 80.0, f"Extracting world ({idx}/{total})...")

            return {
                "level_name": level_name,
                "extracted_files": extracted,
                "found_level_dat": bool(level_entry),
            }

    return await asyncio.to_thread(_extract)


def delete_datapack(server_dir: Path, filename: str) -> None:
    props, _ = read_server_properties(server_dir)
    level_name = (props.get("level-name", "world") or "world").strip()
    dp_dir = safe_resolve_child(server_dir, f"{level_name}/datapacks")
    target = safe_resolve_child(dp_dir, filename)
    if not target.exists():
        raise FileNotFoundError(f"Datapack not found: {filename}")
    if target.is_dir():
        shutil.rmtree(target)
    else:
        target.unlink()
