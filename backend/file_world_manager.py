from __future__ import annotations

import asyncio
import hashlib
import json
import re
import shutil
import struct
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

import httpx

from .config import USER_AGENT, safe_resolve_child
from .security import (
    MAX_ARCHIVE_FILES,
    MAX_SERVER_ZIP_UNCOMPRESSED_BYTES,
    _is_private_or_local_ip,
    safe_extract_zip_member,
    sanitize_single_line,
)
from .server_properties import read_server_properties, write_server_properties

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
MAX_RESOURCE_PACK_BYTES = 250 * 1024 * 1024  # 250 MB Minecraft resource pack limit
_SHA1_HEX_RE = re.compile(r"^[0-9a-fA-F]{40}$")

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


# ---------------------------------------------------------------------------
# Server Resource Pack Auto-Prompt Manager (server.properties + SHA-1)
# ---------------------------------------------------------------------------

def validate_resource_pack_url(raw_url: str) -> str:
    """Allow public HTTPS resource pack URLs while blocking private/loopback SSRF targets."""
    clean = sanitize_single_line(raw_url, max_len=2048)
    if not clean:
        return ""
    parsed = urlparse(clean)
    if parsed.scheme != "https":
        raise ValueError("Resource pack URL must start with https://")
    host = (parsed.hostname or "").lower()
    if not host or _is_private_or_local_ip(host):
        raise ValueError("Resource pack URL cannot point to localhost or a private network address.")
    return clean


def get_resource_pack_config(server_dir: Path) -> dict[str, Any]:
    props, _ = read_server_properties(server_dir)
    return {
        "url": props.get("resource-pack", ""),
        "sha1": props.get("resource-pack-sha1", ""),
        "require_resource_pack": props.get("require-resource-pack", "false").lower() == "true",
        "prompt": props.get("resource-pack-prompt", ""),
    }


def apply_resource_pack_config(
    server_dir: Path,
    url: str,
    sha1: str = "",
    require_resource_pack: bool = False,
    prompt: str = "",
) -> dict[str, Any]:
    safe_url = validate_resource_pack_url(url) if url.strip() else ""
    clean_sha1 = sha1.strip().lower()
    if clean_sha1 and not _SHA1_HEX_RE.fullmatch(clean_sha1):
        raise ValueError("SHA-1 must be a 40-character hexadecimal string.")
    clean_prompt = sanitize_single_line(prompt, max_len=500)
    props, _ = read_server_properties(server_dir)
    if not safe_url:
        props["resource-pack"] = ""
        props["resource-pack-sha1"] = ""
        props["require-resource-pack"] = "false"
        props["resource-pack-prompt"] = ""
    else:
        props["resource-pack"] = safe_url
        props["resource-pack-sha1"] = clean_sha1
        props["require-resource-pack"] = "true" if require_resource_pack else "false"
        props["resource-pack-prompt"] = clean_prompt
    write_server_properties(server_dir, props)
    return get_resource_pack_config(server_dir)


async def inspect_and_hash_resource_pack_url(raw_url: str) -> dict[str, Any]:
    """Download a public HTTPS resource pack .zip safely (<=250 MB), compute SHA-1, and inspect pack.mcmeta."""
    current_url = validate_resource_pack_url(raw_url)
    if not current_url:
        raise ValueError("Paste a direct https:// resource pack .zip URL first.")

    tmp_fd, tmp_name = tempfile.mkstemp(prefix="alauncher_rp_", suffix=".zip")
    tmp_path = Path(tmp_name)
    try:
        import os

        os.close(tmp_fd)
        sha1_hasher = hashlib.sha1()
        total_bytes = 0

        async with httpx.AsyncClient(
            timeout=60.0, follow_redirects=False, headers={"User-Agent": USER_AGENT}
        ) as client:
            # Follow up to 5 redirects, validating every hop against SSRF
            resp = None
            for _ in range(6):
                req = client.build_request("GET", current_url)
                resp = await client.send(req, stream=True)
                if resp.status_code in (301, 302, 303, 307, 308) and resp.headers.get("location"):
                    loc = str(resp.headers["location"])
                    await resp.aclose()
                    next_url = str(httpx.URL(current_url).join(loc))
                    current_url = validate_resource_pack_url(next_url)
                    continue
                break

            if resp is None:
                raise ValueError("Could not download resource pack URL.")

            try:
                if resp.status_code >= 400:
                    raise ValueError(f"Resource pack URL returned HTTP {resp.status_code}.")
                with tmp_path.open("wb") as fh:
                    async for chunk in resp.aiter_bytes(65536):
                        total_bytes += len(chunk)
                        if total_bytes > MAX_RESOURCE_PACK_BYTES:
                            raise ValueError(
                                "Resource pack exceeds Minecraft's 250 MB limit."
                            )
                        sha1_hasher.update(chunk)
                        fh.write(chunk)
            finally:
                await resp.aclose()

        def _inspect_zip() -> dict[str, Any]:
            if not zipfile.is_zipfile(tmp_path):
                raise ValueError(
                    "The URL did not return a valid .zip archive. Make sure it is a direct download link."
                )
            has_mcmeta = False
            pack_format: int | None = None
            description = ""
            with zipfile.ZipFile(tmp_path, "r") as zf:
                names = zf.namelist()
                if "pack.mcmeta" in names:
                    has_mcmeta = True
                    try:
                        meta = json.loads(zf.read("pack.mcmeta").decode("utf-8", errors="replace"))
                        pack_obj = meta.get("pack") or {}
                        pf = pack_obj.get("pack_format")
                        if isinstance(pf, int):
                            pack_format = pf
                        desc = pack_obj.get("description")
                        if isinstance(desc, str):
                            description = desc[:200]
                        elif isinstance(desc, dict) and isinstance(desc.get("text"), str):
                            description = desc["text"][:200]
                    except Exception:
                        pass
            return {
                "has_pack_mcmeta": has_mcmeta,
                "pack_format": pack_format,
                "description": description,
            }

        zip_meta = await asyncio.to_thread(_inspect_zip)
        return {
            "url": raw_url.strip(),
            "resolved_url": current_url,
            "sha1": sha1_hasher.hexdigest().lower(),
            "size_bytes": total_bytes,
            **zip_meta,
        }
    finally:
        tmp_path.unlink(missing_ok=True)
