from __future__ import annotations

import hashlib
import io
import json
import os
import platform
import re
import shutil
import struct
import subprocess
import time
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

import httpx
import psutil

from .config import USER_AGENT
from .security import clean_subprocess_env, sanitize_single_line, validate_download_url

ProgressCb = Callable[[float, str], None]

# Pure-Python NBT tags (uncompressed Minecraft servers.dat format)
TAG_END = 0
TAG_BYTE = 1
TAG_SHORT = 2
TAG_INT = 3
TAG_LONG = 4
TAG_FLOAT = 5
TAG_DOUBLE = 6
TAG_BYTE_ARRAY = 7
TAG_STRING = 8
TAG_LIST = 9
TAG_COMPOUND = 10
TAG_INT_ARRAY = 11
TAG_LONG_ARRAY = 12


def _nbt_write_str(buf: io.BytesIO, value: str) -> None:
    raw = value.encode("utf-8")
    buf.write(struct.pack(">H", len(raw)))
    buf.write(raw)


def _nbt_read_str(buf: io.BytesIO) -> str:
    hdr = buf.read(2)
    if len(hdr) < 2:
        raise ValueError("Unexpected EOF reading NBT string length")
    length = struct.unpack(">H", hdr)[0]
    raw = buf.read(length)
    if len(raw) < length:
        raise ValueError("Unexpected EOF reading NBT string")
    return raw.decode("utf-8", errors="replace")


def _nbt_read_payload(buf: io.BytesIO, tag_type: int) -> Any:
    if tag_type == TAG_BYTE:
        return struct.unpack(">b", buf.read(1))[0]
    if tag_type == TAG_SHORT:
        return struct.unpack(">h", buf.read(2))[0]
    if tag_type == TAG_INT:
        return struct.unpack(">i", buf.read(4))[0]
    if tag_type == TAG_LONG:
        return struct.unpack(">q", buf.read(8))[0]
    if tag_type == TAG_FLOAT:
        return struct.unpack(">f", buf.read(4))[0]
    if tag_type == TAG_DOUBLE:
        return struct.unpack(">d", buf.read(8))[0]
    if tag_type == TAG_BYTE_ARRAY:
        n = struct.unpack(">i", buf.read(4))[0]
        return buf.read(max(0, n))
    if tag_type == TAG_STRING:
        return _nbt_read_str(buf)
    if tag_type == TAG_LIST:
        item_type = struct.unpack(">B", buf.read(1))[0]
        count = struct.unpack(">i", buf.read(4))[0]
        return [_nbt_read_payload(buf, item_type) for _ in range(max(0, count))]
    if tag_type == TAG_COMPOUND:
        out: dict[str, Any] = {}
        while True:
            t_raw = buf.read(1)
            if not t_raw:
                break
            t = struct.unpack(">B", t_raw)[0]
            if t == TAG_END:
                break
            name = _nbt_read_str(buf)
            out[name] = _nbt_read_payload(buf, t)
        return out
    if tag_type == TAG_INT_ARRAY:
        n = struct.unpack(">i", buf.read(4))[0]
        return list(struct.unpack(f">{max(0, n)}i", buf.read(max(0, n) * 4)))
    if tag_type == TAG_LONG_ARRAY:
        n = struct.unpack(">i", buf.read(4))[0]
        return list(struct.unpack(f">{max(0, n)}q", buf.read(max(0, n) * 8)))
    raise ValueError(f"Unsupported NBT tag type: {tag_type}")


def read_servers_dat(path: Path) -> list[dict[str, Any]]:
    """Read existing Minecraft servers.dat entries; returns [] if absent or malformed."""
    if not path.exists() or not path.is_file():
        return []
    try:
        buf = io.BytesIO(path.read_bytes())
        root_type = struct.unpack(">B", buf.read(1))[0]
        if root_type != TAG_COMPOUND:
            return []
        _nbt_read_str(buf)  # root compound name (usually "")
        root = _nbt_read_payload(buf, TAG_COMPOUND)
        servers = root.get("servers")
        if not isinstance(servers, list):
            return []
        cleaned: list[dict[str, Any]] = []
        for entry in servers:
            if isinstance(entry, dict) and entry.get("ip"):
                cleaned.append(
                    {
                        "name": str(entry.get("name") or "Minecraft Server"),
                        "ip": str(entry.get("ip")),
                        "acceptTextures": int(entry.get("acceptTextures", 1)),
                        "icon": str(entry["icon"]) if entry.get("icon") else None,
                    }
                )
        return cleaned
    except Exception:
        return []


def upsert_servers_dat(instance_dir: Path, server_name: str, server_ip: str) -> Path:
    """
    Create or update Minecraft's uncompressed NBT `servers.dat` inside an instance
    so the server appears automatically in Multiplayer with resource packs accepted.
    """
    instance_dir.mkdir(parents=True, exist_ok=True)
    target = instance_dir / "servers.dat"
    clean_name = sanitize_single_line(server_name, 64) or "ALauncher Server"
    clean_ip = sanitize_single_line(server_ip, 255)
    if not clean_ip:
        raise ValueError("Server address cannot be empty")

    entries = read_servers_dat(target)
    updated = False
    for entry in entries:
        if entry["ip"].lower() == clean_ip.lower():
            entry["name"] = clean_name
            entry["acceptTextures"] = 1
            updated = True
            break
    if not updated:
        entries.insert(
            0,
            {
                "name": clean_name,
                "ip": clean_ip,
                "acceptTextures": 1,
                "icon": None,
            },
        )

    buf = io.BytesIO()
    # Root TAG_Compound ""
    buf.write(struct.pack(">B", TAG_COMPOUND))
    _nbt_write_str(buf, "")
    # TAG_List "servers" of TAG_Compound
    buf.write(struct.pack(">B", TAG_LIST))
    _nbt_write_str(buf, "servers")
    buf.write(struct.pack(">B", TAG_COMPOUND))
    buf.write(struct.pack(">i", len(entries)))

    for entry in entries:
        # name (TAG_String)
        buf.write(struct.pack(">B", TAG_STRING))
        _nbt_write_str(buf, "name")
        _nbt_write_str(buf, entry["name"])
        # ip (TAG_String)
        buf.write(struct.pack(">B", TAG_STRING))
        _nbt_write_str(buf, "ip")
        _nbt_write_str(buf, entry["ip"])
        # acceptTextures (TAG_Byte = 1 so server resource packs auto-load cleanly)
        buf.write(struct.pack(">B", TAG_BYTE))
        _nbt_write_str(buf, "acceptTextures")
        buf.write(struct.pack(">b", 1 if entry.get("acceptTextures", 1) else 0))
        # Optional base64 icon
        if entry.get("icon"):
            buf.write(struct.pack(">B", TAG_STRING))
            _nbt_write_str(buf, "icon")
            _nbt_write_str(buf, str(entry["icon"]))
        buf.write(struct.pack(">B", TAG_END))

    buf.write(struct.pack(">B", TAG_END))

    tmp = target.with_suffix(".dat.tmp")
    tmp.write_bytes(buf.getvalue())
    os.replace(tmp, target)
    return target


def _is_sklauncher_running() -> bool:
    try:
        for proc in psutil.process_iter(["name"]):
            pname = (proc.info.get("name") or "").lower()
            if "sklauncher" in pname:
                return True
    except Exception:
        pass
    return False


def _find_sklauncher_paths() -> tuple[Path | None, Path | None]:
    """Return (data_dir, executable_path) for SKlauncher 4.x across Windows/Linux/macOS."""
    sys_name = platform.system().lower()
    home = Path.home()

    data_candidates: list[Path] = []
    exe_candidates: list[Path] = []

    if sys_name == "windows":
        appdata = Path(os.environ.get("APPDATA", str(home / "AppData" / "Roaming")))
        localapp = Path(os.environ.get("LOCALAPPDATA", str(home / "AppData" / "Local")))
        progfiles = Path(os.environ.get("ProgramFiles", r"C:\Program Files"))
        data_candidates = [
            appdata / ".sklauncher",
            appdata / "sklauncher",
        ]
        exe_candidates = [
            localapp / "Programs" / "sklauncher" / "sklauncher.exe",
            localapp / "sklauncher" / "sklauncher.exe",
            progfiles / "sklauncher" / "sklauncher.exe",
            progfiles / "SKlauncher" / "SKlauncher.exe",
        ]
    elif sys_name == "darwin":
        data_candidates = [
            home / "Library" / "Application Support" / "sklauncher",
            home / ".sklauncher",
        ]
        exe_candidates = [
            Path("/Applications/SKlauncher.app/Contents/MacOS/SKlauncher"),
        ]
    else:
        data_candidates = [
            home / ".sklauncher",
            home / ".local" / "share" / "sklauncher",
            home / ".config" / "sklauncher",
        ]
        which_bin = shutil.which("sklauncher")
        if which_bin:
            exe_candidates.append(Path(which_bin))
        exe_candidates.extend(
            [
                home / ".local" / "bin" / "sklauncher",
                Path("/opt/sklauncher/sklauncher"),
                Path("/usr/bin/sklauncher"),
                Path("/usr/local/bin/sklauncher"),
            ]
        )

    found_data: Path | None = None
    for d in data_candidates:
        if d.exists() and (
            (d / "instances.json").exists()
            or (d / "instances").exists()
            or (d / "settings.json").exists()
        ):
            found_data = d.resolve()
            break

    found_exe: Path | None = None
    for e in exe_candidates:
        if e.exists() and e.is_file():
            found_exe = e.resolve()
            break

    return found_data, found_exe


def detect_sklauncher() -> dict[str, Any]:
    data_dir, exe_path = _find_sklauncher_paths()
    instances_count = 0
    if data_dir and (data_dir / "instances.json").exists():
        try:
            raw = json.loads((data_dir / "instances.json").read_text(encoding="utf-8-sig"))
            instances_count = len(raw.get("instances") or [])
        except Exception:
            pass

    installed = bool(data_dir or exe_path)
    return {
        "installed": installed,
        "data_dir": str(data_dir) if data_dir else None,
        "executable": str(exe_path) if exe_path else None,
        "instances_count": instances_count,
        "running": _is_sklauncher_running() if installed else False,
        "platform": platform.system().lower(),
    }


def _slugify_instance_id(server_id: str, name: str) -> str:
    raw = f"alauncher-{server_id or name}"
    slug = re.sub(r"[^a-z0-9-]+", "-", raw.lower()).strip("-")
    return (slug[:56] or "alauncher-server")


def _safe_filename(filename: str, fallback: str) -> str:
    base = Path(filename.replace("\\", "/")).name
    base = re.sub(r"[^A-Za-z0-9._+-]+", "_", base).strip("._")
    if not base or base in {".", ".."}:
        return fallback
    return base[:120]


async def _resolve_fabric_loader_version(mc_version: str) -> str:
    try:
        async with httpx.AsyncClient(timeout=15.0, headers={"User-Agent": USER_AGENT}) as client:
            r = await client.get(f"https://meta.fabricmc.net/v2/versions/loader/{mc_version}")
            if r.status_code == 200:
                items = r.json()
                if isinstance(items, list) and items:
                    ver = items[0].get("loader", {}).get("version")
                    if ver:
                        return str(ver)
    except Exception:
        pass
    return "0.16.10"


async def _download_verified_file(
    client: httpx.AsyncClient,
    url: str,
    dest: Path,
    *,
    expected_sha512: str = "",
    expected_sha1: str = "",
    max_bytes: int = 250 * 1024 * 1024,
) -> bool:
    """Download a verified file safely; skips re-downloading if an identical hash already exists."""
    validate_download_url(url)

    if dest.exists() and dest.is_file():
        if expected_sha512:
            h = hashlib.sha512(dest.read_bytes()).hexdigest().lower()
            if h == expected_sha512.lower():
                return False
        elif expected_sha1:
            h = hashlib.sha1(dest.read_bytes()).hexdigest().lower()
            if h == expected_sha1.lower():
                return False

    tmp = dest.with_suffix(dest.suffix + ".part")
    sha512 = hashlib.sha512()
    sha1 = hashlib.sha1()
    total = 0
    try:
        async with client.stream("GET", url, follow_redirects=True) as resp:
            resp.raise_for_status()
            # Re-validate final URL after any redirects (anti-SSRF)
            validate_download_url(str(resp.url))
            with tmp.open("wb") as fh:
                async for chunk in resp.aiter_bytes(65536):
                    total += len(chunk)
                    if total > max_bytes:
                        raise ValueError(f"Download exceeded {max_bytes // (1024 * 1024)} MB safety limit")
                    sha512.update(chunk)
                    sha1.update(chunk)
                    fh.write(chunk)
        if expected_sha512 and sha512.hexdigest().lower() != expected_sha512.lower():
            raise ValueError(f"SHA-512 mismatch for {dest.name}")
        if expected_sha1 and sha1.hexdigest().lower() != expected_sha1.lower():
            raise ValueError(f"SHA-1 mismatch for {dest.name}")
        os.replace(tmp, dest)
        return True
    except Exception:
        tmp.unlink(missing_ok=True)
        raise


def _launch_sklauncher_app(exe_path: Path) -> bool:
    try:
        env = clean_subprocess_env()
        if platform.system().lower() == "windows":
            DETACHED = 0x00000008
            NEW_GROUP = 0x00000200
            subprocess.Popen(
                [str(exe_path)],
                cwd=str(exe_path.parent),
                env=env,
                creationflags=DETACHED | NEW_GROUP,
                close_fds=True,
            )
        else:
            subprocess.Popen(
                [str(exe_path)],
                cwd=str(exe_path.parent),
                env=env,
                start_new_session=True,
                close_fds=True,
            )
        return True
    except Exception:
        return False


async def install_server_to_sklauncher(
    listing: dict[str, Any],
    *,
    launch_after: bool = True,
    progress_cb: ProgressCb | None = None,
    override_data_dir: Path | None = None,
    override_exe: Path | None = None,
) -> dict[str, Any]:
    """
    Create or update an isolated SKlauncher 4.x instance for a public Minecraft server:
      1. Downloads all required Modrinth client mods into `<instance>/mods/`
      2. Downloads optional server resource pack into `<instance>/resourcepacks/`
      3. Pre-adds the server's public address into `<instance>/servers.dat` (NBT)
      4. Safely updates SKlauncher's `instances.json` (with backup)
      5. Launches SKlauncher (if not already open)
    """
    if progress_cb:
        progress_cb(0.05, "Detecting SKlauncher 4.0 installation...")

    if override_data_dir is not None:
        data_dir, exe_path = override_data_dir.resolve(), override_exe
    else:
        data_dir, exe_path = _find_sklauncher_paths()

    if not data_dir:
        raise FileNotFoundError(
            "SKlauncher 4.0 was not found on this computer. Use the Copy Server Address button to add the server manually."
        )

    sk_running = False if override_data_dir is not None else _is_sklauncher_running()

    server_name = sanitize_single_line(str(listing.get("name") or "ALauncher Server"), 64)
    server_id = str(listing.get("id") or "server")
    address = sanitize_single_line(str(listing.get("address") or ""), 255)
    mc_version = sanitize_single_line(str(listing.get("mc_version") or ""), 32)
    raw_loader = str(listing.get("loader") or "vanilla").lower()
    raw_loader_ver = sanitize_single_line(str(listing.get("loader_version") or ""), 48)
    client_mods: list[dict[str, Any]] = list(listing.get("client_mods") or [])
    resource_pack: dict[str, Any] = dict(listing.get("resource_pack") or {})

    if not address:
        raise ValueError("This server does not have a public playit.gg address yet.")
    if not mc_version:
        raise ValueError("Server listing is missing Minecraft version.")

    # Decide client gameType matching SKlauncher 4.0 schema
    if raw_loader in ("fabric", "forge", "neoforge"):
        game_type = raw_loader
    elif raw_loader in ("paper", "crossplay") and client_mods:
        # Paper/Crossplay servers with optional client companion mods (e.g. Simple Voice Chat, Emotecraft) use Fabric
        game_type = "fabric"
    else:
        game_type = "vanilla"

    loader_ver = raw_loader_ver
    if game_type == "fabric":
        if not loader_ver or raw_loader in ("paper", "crossplay"):
            if progress_cb:
                progress_cb(0.10, f"Resolving Fabric loader for MC {mc_version}...")
            loader_ver = await _resolve_fabric_loader_version(mc_version)
        version_id = f"fabric-loader-{loader_ver}-{mc_version}"
    elif game_type == "forge":
        version_id = f"{mc_version}-forge-{loader_ver}" if loader_ver else mc_version
    elif game_type == "neoforge":
        version_id = f"neoforge-{loader_ver}" if loader_ver else mc_version
    else:
        loader_ver = ""
        version_id = mc_version

    instance_id = _slugify_instance_id(server_id, server_name)
    instances_root = (data_dir / "instances").resolve()
    instance_dir = (instances_root / instance_id).resolve()
    if instances_root not in instance_dir.parents:
        raise ValueError("Invalid SKlauncher instance directory")

    mods_dir = instance_dir / "mods"
    rp_dir = instance_dir / "resourcepacks"
    mods_dir.mkdir(parents=True, exist_ok=True)
    rp_dir.mkdir(parents=True, exist_ok=True)

    # 1. Download client mods
    installed_mods = 0
    skipped_mods = 0
    failed_mods: list[str] = []

    async with httpx.AsyncClient(timeout=45.0, headers={"User-Agent": USER_AGENT}) as client:
        total_mods = len(client_mods)
        for idx, mod in enumerate(client_mods):
            url = str(mod.get("download_url") or "").strip()
            if not url:
                continue
            fname = _safe_filename(str(mod.get("filename") or f"mod-{idx + 1}.jar"), f"mod-{idx + 1}.jar")
            if not fname.lower().endswith(".jar"):
                fname += ".jar"
            dest = mods_dir / fname
            if progress_cb:
                pct = 0.15 + (0.60 * ((idx + 1) / max(total_mods, 1)))
                progress_cb(pct, f"Installing client mod ({idx + 1}/{total_mods}): {mod.get('name') or fname}")
            try:
                downloaded = await _download_verified_file(
                    client,
                    url,
                    dest,
                    expected_sha512=str(mod.get("sha512") or ""),
                    expected_sha1=str(mod.get("sha1") or ""),
                )
                if downloaded:
                    installed_mods += 1
                else:
                    skipped_mods += 1
            except Exception as exc:
                failed_mods.append(f"{mod.get('name') or fname}: {exc}")

        # 2. Download optional server resource pack
        rp_installed = False
        rp_url = str(resource_pack.get("url") or "").strip()
        if rp_url:
            if progress_cb:
                progress_cb(0.80, "Downloading server resource pack...")
            parsed_name = Path(urlparse(rp_url).path).name or f"{instance_id}-pack.zip"
            rp_fname = _safe_filename(parsed_name, f"{instance_id}-pack.zip")
            if not rp_fname.lower().endswith(".zip"):
                rp_fname += ".zip"
            try:
                await _download_verified_file(
                    client,
                    rp_url,
                    rp_dir / rp_fname,
                    expected_sha1=str(resource_pack.get("sha1") or ""),
                )
                rp_installed = True
            except Exception:
                # Minecraft will still prompt & auto-download it via server.properties + acceptTextures=1
                rp_installed = False

    # 3. Pre-add server into servers.dat
    if progress_cb:
        progress_cb(0.88, f"Adding {address} to SKlauncher Multiplayer list...")
    upsert_servers_dat(instance_dir, server_name, address)

    # 4. Safely update instances.json (with backup first)
    if progress_cb:
        progress_cb(0.93, "Registering instance in SKlauncher 4.0...")
    instances_file = data_dir / "instances.json"
    registry: dict[str, Any] = {"instances": [], "groups": []}
    if instances_file.exists():
        try:
            shutil.copy2(instances_file, data_dir / "instances.json.alauncher.bak")
            loaded = json.loads(instances_file.read_text(encoding="utf-8-sig"))
            if isinstance(loaded, dict):
                registry = loaded
                if not isinstance(registry.get("instances"), list):
                    registry["instances"] = []
        except Exception:
            registry = {"instances": [], "groups": []}

    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    existing_idx = next(
        (i for i, item in enumerate(registry["instances"]) if item.get("id") == instance_id),
        None,
    )
    entry: dict[str, Any] = {
        "id": instance_id,
        "name": server_name,
        "type": "custom",
        "installComplete": True,
        "icon": "Grass",
        "versionId": version_id,
        "gameType": game_type,
        "minecraftVersion": mc_version,
        "directory": str(instance_dir),
        "createdAt": (
            registry["instances"][existing_idx].get("createdAt", now_iso)
            if existing_idx is not None
            else now_iso
        ),
        "playTime": (
            registry["instances"][existing_idx].get("playTime", 0)
            if existing_idx is not None
            else 0
        ),
        "sessionCount": (
            registry["instances"][existing_idx].get("sessionCount", 0)
            if existing_idx is not None
            else 0
        ),
    }
    if loader_ver:
        entry["loaderVersion"] = loader_ver

    if existing_idx is not None:
        registry["instances"][existing_idx] = entry
    else:
        registry["instances"].append(entry)

    tmp_json = instances_file.with_suffix(".json.tmp")
    tmp_json.write_text(json.dumps(registry, indent=2), encoding="utf-8")
    os.replace(tmp_json, instances_file)

    # 5. Launch SKlauncher if not already open
    launched = False
    if launch_after and exe_path and not sk_running:
        if progress_cb:
            progress_cb(0.98, "Launching SKlauncher 4.0...")
        launched = _launch_sklauncher_app(exe_path)

    if progress_cb:
        progress_cb(1.0, f"Ready in SKlauncher! Open \"{server_name}\" and click Play.")

    return {
        "instance_id": instance_id,
        "instance_name": server_name,
        "instance_dir": str(instance_dir),
        "game_type": game_type,
        "minecraft_version": mc_version,
        "loader_version": loader_ver,
        "address": address,
        "installed_mods": installed_mods,
        "cached_mods": skipped_mods,
        "failed_mods": failed_mods,
        "resource_pack_installed": rp_installed,
        "sklauncher_launched": launched,
        "needs_sklauncher_restart": sk_running,
    }


def build_mrpack_from_listing(listing: dict[str, Any]) -> tuple[bytes, str]:
    """Build a portable .mrpack Modrinth archive directly from a public server listing."""
    server_name = sanitize_single_line(str(listing.get("name") or "ALauncher Server"), 64)
    mc_version = sanitize_single_line(str(listing.get("mc_version") or "1.21.1"), 32)
    raw_loader = str(listing.get("loader") or "fabric").lower()
    loader_ver = sanitize_single_line(str(listing.get("loader_version") or ""), 48)
    client_mods: list[dict[str, Any]] = list(listing.get("client_mods") or [])

    deps: dict[str, str] = {"minecraft": mc_version}
    if raw_loader in ("fabric", "paper", "crossplay") and loader_ver:
        deps["fabric-loader"] = loader_ver
    elif raw_loader == "forge" and loader_ver:
        deps["forge"] = loader_ver
    elif raw_loader == "neoforge" and loader_ver:
        deps["neoforge"] = loader_ver

    files_entries: list[dict[str, Any]] = []
    for mod in client_mods:
        url = str(mod.get("download_url") or "").strip()
        if not url:
            continue
        fname = _safe_filename(str(mod.get("filename") or "mod.jar"), "mod.jar")
        hashes: dict[str, str] = {}
        if mod.get("sha1"):
            hashes["sha1"] = str(mod["sha1"])
        if mod.get("sha512"):
            hashes["sha512"] = str(mod["sha512"])
        files_entries.append(
            {
                "path": f"mods/{fname}",
                "hashes": hashes,
                "env": {"client": "required", "server": "unsupported"},
                "downloads": [url],
                "fileSize": int(mod.get("size_bytes") or 0),
            }
        )

    index_obj = {
        "formatVersion": 1,
        "game": "minecraft",
        "versionId": f"alauncher-{int(time.time())}",
        "name": f"{server_name} (Client Pack)",
        "summary": f"Client mods for joining {server_name} ({listing.get('address') or ''})",
        "files": files_entries,
        "dependencies": deps,
    }

    mem = io.BytesIO()
    with zipfile.ZipFile(mem, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("modrinth.index.json", json.dumps(index_obj, indent=2))
    safe_slug = re.sub(r"[^a-z0-9-]+", "-", server_name.lower()).strip("-") or "server"
    return mem.getvalue(), f"{safe_slug}-client.mrpack"
