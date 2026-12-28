from __future__ import annotations

import asyncio
import json
import platform
import re
import shutil
import subprocess
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from .config import EXPORTS_DIR, ensure_dirs, safe_resolve_child
from .java_manager import required_java_for_mc
from .loaders import detect_launch_spec
from .security import (
    MAX_ARCHIVE_FILES,
    MAX_SERVER_ZIP_UNCOMPRESSED_BYTES,
    clean_subprocess_env,
    safe_extract_zip_member,
    sanitize_bat_title,
    validate_launch_spec,
)
from .server_properties import read_eula, read_server_properties

EXPORT_MANIFEST_NAME = "alauncher.server.json"


# ---------------------------------------------------------------------------
# Native OS Folder Picker (zero extra dependencies)
# ---------------------------------------------------------------------------

def open_native_folder_dialog() -> str | None:
    """Open a native OS folder selection dialog and return the chosen path or None."""
    sys_name = platform.system()
    if sys_name == "Windows":
        ps_script = (
            "Add-Type -AssemblyName System.Windows.Forms; "
            "$f = New-Object System.Windows.Forms.FolderBrowserDialog; "
            "$f.Description = 'Select your existing Minecraft server folder'; "
            "$f.UseDescriptionForTitle = $true; "
            "$f.ShowNewFolderButton = $false; "
            "$owner = New-Object System.Windows.Forms.Form; "
            "$owner.TopMost = $true; "
            "$res = $f.ShowDialog($owner); "
            "if ($res -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $f.SelectedPath }"
        )
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = subprocess.run(
            ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-STA", "-Command", ps_script],
            capture_output=True,
            text=True,
            timeout=180,
            creationflags=creationflags,
        )
        chosen = (proc.stdout or "").strip()
        return chosen if chosen else None

    if sys_name == "Darwin":
        proc = subprocess.run(
            ["osascript", "-e", 'POSIX path of (choose folder with prompt "Select your existing Minecraft server folder")'],
            capture_output=True,
            text=True,
            timeout=180,
        )
        chosen = (proc.stdout or "").strip()
        return chosen if (proc.returncode == 0 and chosen) else None

    # Linux (zenity, kdialog, yad, or system python3 GTK fallback — always scrubbed of PyInstaller LD_LIBRARY_PATH!)
    clean_env = clean_subprocess_env()
    dialog_cmds: list[list[str]] = []
    if shutil.which("zenity"):
        dialog_cmds.append(["zenity", "--file-selection", "--directory", "--title=Select Minecraft server folder"])
    if shutil.which("kdialog"):
        dialog_cmds.append(["kdialog", "--getexistingdirectory", str(Path.home())])
    if shutil.which("yad"):
        dialog_cmds.append(["yad", "--file", "--directory", "--title=Select Minecraft server folder"])
    if shutil.which("python3"):
        gtk_script = (
            "import gi; gi.require_version('Gtk','3.0'); from gi.repository import Gtk; "
            "d=Gtk.FileChooserDialog(title='Select Minecraft server folder', action=Gtk.FileChooserAction.SELECT_FOLDER); "
            "d.add_buttons(Gtk.STOCK_CANCEL, Gtk.ResponseType.CANCEL, Gtk.STOCK_OPEN, Gtk.ResponseType.OK); "
            "r=d.run(); print(d.get_filename() or '') if r==Gtk.ResponseType.OK else None; d.destroy()"
        )
        dialog_cmds.append(["python3", "-c", gtk_script])

    saw_working_tool = False
    for cmd in dialog_cmds:
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=180,
                env=clean_env,
            )
            chosen = (proc.stdout or "").strip()
            if proc.returncode == 0:
                saw_working_tool = True
                return chosen if chosen else None
            # returncode 1 typically means user clicked Cancel in zenity/kdialog/yad
            if proc.returncode == 1 and cmd[0] in ("zenity", "kdialog", "yad"):
                saw_working_tool = True
                return None
        except subprocess.TimeoutExpired:
            return None
        except Exception:
            continue

    if not saw_working_tool:
        raise RuntimeError(
            "No Linux folder picker available (install 'zenity' or 'kdialog'), or paste the server folder path directly."
        )
    return None


# ---------------------------------------------------------------------------
# Smart Existing Server Inspection (Folder or .zip Archive)
# ---------------------------------------------------------------------------

def _calc_dir_size(path: Path, max_files: int = 12000) -> int:
    total = 0
    count = 0
    for item in path.rglob("*"):
        if item.is_file():
            try:
                total += item.stat().st_size
            except OSError:
                pass
            count += 1
            if count >= max_files:
                break
    return total


def _extract_mc_ver_from_jar(jar_path: Path) -> str | None:
    """Peek inside a server jar for version.json or filename version patterns."""
    # Check filename patterns like paper-1.21.4-232.jar, fabric-server-mc.1.21.4-loader.0.16.10.jar
    m = re.search(r"(?:mc\.|minecraft[_-]|paper-|purpur-|spigot-|forge-|server-)((?:1\.\d+(?:\.\d+)?)|(?:2\d\.\d+(?:\.\d+)?))", jar_path.name, re.IGNORECASE)
    if m:
        return m.group(1)
    try:
        with zipfile.ZipFile(jar_path, "r") as zf:
            names = zf.namelist()
            for candidate in ("version.json", "META-INF/versions.list"):
                if candidate in names:
                    raw = zf.read(candidate).decode("utf-8", errors="replace")
                    if candidate == "version.json":
                        data = json.loads(raw)
                        if data.get("id"):
                            return str(data["id"])
                    else:
                        mv = re.search(r"\t((?:1\.\d+(?:\.\d+)?)|(?:2\d\.\d+(?:\.\d+)?))\t", raw)
                        if mv:
                            return mv.group(1)
            # Check nested META-INF/versions/<mc>/server-<mc>.jar
            for n in names:
                m2 = re.match(r"META-INF/versions/([^/]+)/", n)
                if m2:
                    return m2.group(1)
    except Exception:
        pass
    return None


def _detect_jar_loader(jar_path: Path) -> tuple[str | None, str | None, str | None]:
    """Return (loader, mc_version, loader_version) from a jar file."""
    low = jar_path.name.lower()
    mc_ver = _extract_mc_ver_from_jar(jar_path)

    if any(k in low for k in ("paper", "purpur", "spigot", "craftbukkit", "folia", "pufferfish")):
        bm = re.search(r"-(\d+)\.jar$", low)
        return "paper", mc_ver, (bm.group(1) if bm else None)

    if "fabric" in low:
        lm = re.search(r"loader\.([0-9.]+)", low)
        return "fabric", mc_ver, (lm.group(1) if lm else None)

    if "neoforge" in low:
        return "neoforge", mc_ver, None

    if "forge" in low and "installer" not in low:
        fm = re.search(r"forge-([0-9.]+)-([0-9.]+)", low)
        if fm:
            return "forge", fm.group(1), fm.group(2)
        return "forge", mc_ver, None

    try:
        with zipfile.ZipFile(jar_path, "r") as zf:
            names = set(zf.namelist())
            if "fabric-server-launch.properties" in names or any(n.startswith("net/fabricmc/") for n in names):
                loader_v = None
                if "META-INF/MANIFEST.MF" in names:
                    mf = zf.read("META-INF/MANIFEST.MF").decode("utf-8", errors="replace")
                    m_mc = re.search(r"fabric-server-mc\.([0-9.]+)", mf)
                    if m_mc and not mc_ver:
                        mc_ver = m_mc.group(1)
                if "fabric-server-launch.properties" in names:
                    prop_txt = zf.read("fabric-server-launch.properties").decode("utf-8", errors="replace")
                    m_mc2 = re.search(r"serverJar=.*?((?:1\.\d+(?:\.\d+)?)|(?:2\d\.\d+(?:\.\d+)?))", prop_txt)
                    if m_mc2 and not mc_ver:
                        mc_ver = m_mc2.group(1)
                return "fabric", mc_ver, loader_v
            if any(n.startswith("io/papermc/") or n.startswith("org/bukkit/") for n in names):
                return "paper", mc_ver, None
            if "version.json" in names or "META-INF/versions.list" in names:
                return "vanilla", mc_ver, None
    except Exception:
        pass
    return None, mc_ver, None


def inspect_server_directory(folder: Path) -> dict[str, Any]:
    """Inspect an existing local Minecraft server folder and auto-detect loader, version, mods, world, and properties."""
    if not folder.exists() or not folder.is_dir():
        raise FileNotFoundError(f"Directory does not exist: {folder}")

    # 1. Check for ALauncher export manifest first!
    manifest_path = folder / EXPORT_MANIFEST_NAME
    manifest_data: dict[str, Any] = {}
    if manifest_path.exists():
        try:
            manifest_data = json.loads(manifest_path.read_text(encoding="utf-8", errors="replace"))
        except Exception:
            manifest_data = {}

    loader: str | None = manifest_data.get("loader")
    mc_version: str | None = manifest_data.get("mc_version")
    loader_version: str | None = manifest_data.get("loader_version")
    launch_spec: dict[str, Any] | None = None
    if manifest_data.get("launch_spec"):
        try:
            launch_spec = validate_launch_spec(folder, manifest_data.get("launch_spec"))
        except ValueError:
            launch_spec = None

    args_name = "win_args.txt" if platform.system() == "Windows" else "unix_args.txt"

    # 2. Auto-detect NeoForge / Forge libraries args file
    if not loader:
        nf_args = list(folder.glob(f"libraries/net/neoforged/neoforge/*/{args_name}")) or list(
            folder.glob("libraries/net/neoforged/neoforge/*/win_args.txt")
        )
        if nf_args:
            loader = "neoforge"
            nf_ver = nf_args[0].parent.name
            loader_version = nf_ver
            parts = nf_ver.split("-")[0].split(".")
            if len(parts) >= 2 and not mc_version:
                try:
                    maj, mn = int(parts[0]), int(parts[1])
                    if maj >= 26:
                        patch = int(parts[2]) if len(parts) > 2 else 0
                        mc_version = f"{maj}.{mn}" if patch == 0 else f"{maj}.{mn}.{patch}"
                    else:
                        mc_version = f"1.{maj}" if mn == 0 else f"1.{maj}.{mn}"
                except ValueError:
                    pass
            launch_spec = {"mode": "args_file", "target": nf_args[0].relative_to(folder).as_posix()}

    if not loader:
        fg_args = list(folder.glob(f"libraries/net/minecraftforge/forge/*/{args_name}")) or list(
            folder.glob("libraries/net/minecraftforge/forge/*/win_args.txt")
        )
        if fg_args:
            loader = "forge"
            full = fg_args[0].parent.name  # e.g. 1.20.1-47.4.0
            if "-" in full:
                mc_part, fg_part = full.split("-", 1)
                mc_version = mc_version or mc_part
                loader_version = fg_part
            launch_spec = {"mode": "args_file", "target": fg_args[0].relative_to(folder).as_posix()}

    # 3. Inspect root .jar files
    root_jars = [
        p
        for p in sorted(folder.glob("*.jar"), key=lambda x: (0 if x.name.lower() == "server.jar" else 1, x.name.lower()))
        if "installer" not in p.name.lower()
    ]
    if not loader:
        for jar in root_jars:
            det_ldr, det_mc, det_lv = _detect_jar_loader(jar)
            if det_ldr:
                loader = det_ldr
                mc_version = mc_version or det_mc
                loader_version = loader_version or det_lv
                launch_spec = {"mode": "jar", "target": jar.name}
                break

    # 4. Inspect Paper version_history.json or Fabric .fabric/server/
    if (folder / "version_history.json").exists():
        try:
            vh = json.loads((folder / "version_history.json").read_text(encoding="utf-8", errors="replace"))
            cur = str(vh.get("currentVersion", ""))
            m = re.search(r"MC:\s*([0-9.]+)", cur)
            if m and not mc_version:
                mc_version = m.group(1)
            if not loader and "paper" in cur.lower():
                loader = "paper"
        except Exception:
            pass

    if (folder / ".fabric").exists() and not loader:
        loader = "fabric"

    # Try launch spec detection if still missing
    if not launch_spec and loader:
        try:
            launch_spec = detect_launch_spec(folder, loader)
        except Exception:
            launch_spec = None
    elif not launch_spec and root_jars:
        launch_spec = {"mode": "jar", "target": root_jars[0].name}

    # Fallback loader inference from mods/plugins folders
    mods_dir = folder / "mods"
    plugins_dir = folder / "plugins"
    mods_count = (
        sum(1 for p in mods_dir.iterdir() if p.is_file() and (p.name.lower().endswith(".jar") or p.name.lower().endswith(".jar.disabled")))
        if mods_dir.exists() and mods_dir.is_dir()
        else 0
    )
    plugins_count = (
        sum(1 for p in plugins_dir.iterdir() if p.is_file() and (p.name.lower().endswith(".jar") or p.name.lower().endswith(".jar.disabled")))
        if plugins_dir.exists() and plugins_dir.is_dir()
        else 0
    )

    if not loader:
        if plugins_count > 0 or (folder / "bukkit.yml").exists() or (folder / "spigot.yml").exists():
            loader = "paper"
        elif mods_count > 0:
            loader = "fabric"
        else:
            loader = "vanilla"

    # Read server.properties & eula
    props, _ = read_server_properties(folder)
    has_props = (folder / "server.properties").exists()
    eula_ok = read_eula(folder)
    level_name = props.get("level-name", "world") or "world"
    has_world = (folder / level_name).exists()

    backups_dir = folder / "backups"
    backup_count = (
        sum(1 for p in backups_dir.glob("*.zip"))
        if backups_dir.exists() and backups_dir.is_dir()
        else 0
    )

    suggested_name = manifest_data.get("name") or folder.name
    size_bytes = _calc_dir_size(folder)
    detected_mc = mc_version or "1.21.4"

    return {
        "source_path": str(folder.resolve()),
        "has_alauncher_manifest": bool(manifest_data),
        "name": suggested_name,
        "loader": loader,
        "mc_version": detected_mc,
        "mc_version_detected": bool(mc_version),
        "loader_version": loader_version,
        "required_java": manifest_data.get("required_java") or required_java_for_mc(detected_mc),
        "min_ram_mb": int(manifest_data.get("min_ram_mb", 1024)),
        "max_ram_mb": int(manifest_data.get("max_ram_mb", 4096)),
        "jvm_preset": manifest_data.get("jvm_preset", "aikar"),
        "custom_jvm_args": manifest_data.get("custom_jvm_args", ""),
        "port": int(props.get("server-port", manifest_data.get("port", 25565)) or 25565),
        "motd": props.get("motd", manifest_data.get("motd", f"{suggested_name} (Imported)")),
        "eula_accepted": eula_ok,
        "has_server_properties": has_props,
        "has_world": has_world,
        "level_name": level_name,
        "mods_count": mods_count,
        "plugins_count": plugins_count,
        "backup_count": backup_count,
        "has_launchable": launch_spec is not None,
        "launch_spec": launch_spec,
        "root_jars": [p.name for p in root_jars[:10]],
        "size_bytes": size_bytes,
    }


def inspect_server_zip(zip_path: Path) -> dict[str, Any]:
    """Inspect a server .zip archive quickly without full extraction."""
    with zipfile.ZipFile(zip_path, "r") as zf:
        infos = [m for m in zf.infolist() if not m.filename.startswith("__MACOSX/")]
        files = [m for m in infos if not m.is_dir()]
        if not files:
            raise ValueError("ZIP archive is empty")

        # Detect single wrapper root folder inside the ZIP
        top_segments = {m.filename.split("/", 1)[0] for m in files if "/" in m.filename}
        has_root_files = any("/" not in m.filename for m in files)
        strip_prefix = ""
        if not has_root_files and len(top_segments) == 1:
            only = next(iter(top_segments))
            if only.lower() not in ("world", "mods", "plugins", "config", "libraries", "backups"):
                strip_prefix = only + "/"

        rel_names = [
            m.filename[len(strip_prefix) :] if strip_prefix and m.filename.startswith(strip_prefix) else m.filename
            for m in files
        ]
        rel_set = set(rel_names)

        manifest_data: dict[str, Any] = {}
        manifest_arc = f"{strip_prefix}{EXPORT_MANIFEST_NAME}"
        if EXPORT_MANIFEST_NAME in rel_set:
            try:
                manifest_data = json.loads(zf.read(manifest_arc).decode("utf-8", errors="replace"))
            except Exception:
                manifest_data = {}

        loader = manifest_data.get("loader")
        mc_version = manifest_data.get("mc_version")
        loader_version = manifest_data.get("loader_version")

        if not loader:
            nf_match = next((n for n in rel_names if n.startswith("libraries/net/neoforged/neoforge/") and n.endswith("/win_args.txt")), None)
            fg_match = next((n for n in rel_names if n.startswith("libraries/net/minecraftforge/forge/") and n.endswith("/win_args.txt")), None)
            if nf_match:
                loader = "neoforge"
                loader_version = nf_match.split("/")[4]
            elif fg_match:
                loader = "forge"
                full = fg_match.split("/")[4]
                if "-" in full:
                    mc_version, loader_version = full.split("-", 1)

        root_jars = [n for n in rel_names if "/" not in n and n.lower().endswith(".jar") and "installer" not in n.lower()]
        if not loader:
            for rj in root_jars:
                low = rj.lower()
                if any(k in low for k in ("paper", "purpur", "spigot", "folia")):
                    loader = "paper"
                    break
                if "fabric" in low:
                    loader = "fabric"
                    break
                if "neoforge" in low:
                    loader = "neoforge"
                    break
                if "forge" in low:
                    loader = "forge"
                    break

        if not loader:
            if any(n.startswith("plugins/") and n.lower().endswith(".jar") for n in rel_names) or "bukkit.yml" in rel_set:
                loader = "paper"
            elif any(n.startswith(".fabric/") for n in rel_names):
                loader = "fabric"
            elif any(n.startswith("mods/") and n.lower().endswith(".jar") for n in rel_names):
                loader = "fabric"
            else:
                loader = "vanilla"

        # Try reading server.properties from ZIP
        port = int(manifest_data.get("port", 25565))
        motd = manifest_data.get("motd", f"{zip_path.stem} (Imported)")
        level_name = "world"
        if "server.properties" in rel_set:
            try:
                raw_p = zf.read(f"{strip_prefix}server.properties").decode("utf-8", errors="replace")
                for line in raw_p.splitlines():
                    if "=" in line and not line.strip().startswith("#"):
                        k, v = line.split("=", 1)
                        k, v = k.strip(), v.strip()
                        if k == "server-port" and v.isdigit():
                            port = int(v)
                        elif k == "motd":
                            motd = v
                        elif k == "level-name" and v:
                            level_name = v
            except Exception:
                pass

        mods_count = sum(1 for n in rel_names if n.startswith("mods/") and (n.lower().endswith(".jar") or n.lower().endswith(".jar.disabled")))
        plugins_count = sum(1 for n in rel_names if n.startswith("plugins/") and (n.lower().endswith(".jar") or n.lower().endswith(".jar.disabled")))
        has_world = any(n.startswith(f"{level_name}/") for n in rel_names)
        total_uncompressed = sum(m.file_size for m in files)
        detected_mc = mc_version or "1.21.4"

        return {
            "has_alauncher_manifest": bool(manifest_data),
            "name": manifest_data.get("name") or zip_path.stem,
            "loader": loader,
            "mc_version": detected_mc,
            "mc_version_detected": bool(mc_version),
            "loader_version": loader_version,
            "required_java": manifest_data.get("required_java") or required_java_for_mc(detected_mc),
            "min_ram_mb": int(manifest_data.get("min_ram_mb", 1024)),
            "max_ram_mb": int(manifest_data.get("max_ram_mb", 4096)),
            "jvm_preset": manifest_data.get("jvm_preset", "aikar"),
            "custom_jvm_args": manifest_data.get("custom_jvm_args", ""),
            "port": port,
            "motd": motd,
            "has_world": has_world,
            "level_name": level_name,
            "mods_count": mods_count,
            "plugins_count": plugins_count,
            "has_launchable": bool(root_jars) or any(n.endswith("/win_args.txt") for n in rel_names),
            "root_jars": root_jars[:10],
            "file_count": len(files),
            "size_bytes": total_uncompressed,
            "strip_prefix": strip_prefix,
        }


# ---------------------------------------------------------------------------
# Import Execution (Copy Folder / Extract Server ZIP)
# ---------------------------------------------------------------------------

async def copy_server_directory(
    src_dir: Path,
    dst_dir: Path,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    def _do_copy() -> dict[str, Any]:
        dst_dir.mkdir(parents=True, exist_ok=True)
        all_files = [
            p for p in src_dir.rglob("*")
            if p.is_file() and p.name != "session.lock"
        ]
        total = max(len(all_files), 1)
        if progress_cb:
            progress_cb(5.0, f"Copying {len(all_files)} server files...")
        copied = 0
        for idx, file_path in enumerate(all_files, start=1):
            rel = file_path.relative_to(src_dir).as_posix()
            target = safe_resolve_child(dst_dir, rel)
            target.parent.mkdir(parents=True, exist_ok=True)
            try:
                shutil.copy2(file_path, target)
                copied += 1
            except PermissionError:
                continue
            if progress_cb and (idx % 25 == 0 or idx == total):
                pct = 5.0 + (idx / total) * 85.0
                progress_cb(pct, f"Copying server files ({idx}/{total})...")
        return {"copied_files": copied}

    return await asyncio.to_thread(_do_copy)


async def extract_server_zip(
    zip_path: Path,
    dst_dir: Path,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    def _do_extract() -> dict[str, Any]:
        dst_dir.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(zip_path, "r") as zf:
            members = [m for m in zf.infolist() if not m.filename.startswith("__MACOSX/")]
            file_members = [m for m in members if not m.is_dir()]
            if len(file_members) > MAX_ARCHIVE_FILES:
                raise ValueError("Server archive contains too many files.")
            top_segments = {m.filename.split("/", 1)[0] for m in file_members if "/" in m.filename}
            has_root = any("/" not in m.filename for m in file_members)
            strip_prefix = ""
            if not has_root and len(top_segments) == 1:
                only = next(iter(top_segments))
                if only.lower() not in ("world", "mods", "plugins", "config", "libraries", "backups"):
                    strip_prefix = only + "/"

            total = max(len(file_members), 1)
            remaining = MAX_SERVER_ZIP_UNCOMPRESSED_BYTES
            if progress_cb:
                progress_cb(8.0, f"Extracting {len(file_members)} files from archive...")
            extracted = 0
            for idx, m in enumerate(file_members, start=1):
                rel = m.filename
                if strip_prefix and rel.startswith(strip_prefix):
                    rel = rel[len(strip_prefix) :]
                if not rel or rel.endswith("session.lock"):
                    continue
                dest = safe_resolve_child(dst_dir, rel)
                written = safe_extract_zip_member(zf, m, dest, remaining)
                remaining -= written
                extracted += 1
                if progress_cb and (idx % 25 == 0 or idx == total):
                    pct = 8.0 + (idx / total) * 82.0
                    progress_cb(pct, f"Extracting server archive ({idx}/{total})...")
        return {"extracted_files": extracted}

    return await asyncio.to_thread(_do_extract)


# ---------------------------------------------------------------------------
# Server Exporter (Self-Contained .zip + alauncher.server.json + start-server.bat)
# ---------------------------------------------------------------------------

def list_server_exports(server_id: str) -> list[dict[str, Any]]:
    ensure_dirs()
    out: list[dict[str, Any]] = []
    prefix = f"{server_id}_"
    for f in EXPORTS_DIR.glob("*.zip"):
        if f.name.startswith(prefix):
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


async def export_server_archive(
    server_id: str,
    record: dict[str, Any],
    server_dir: Path,
    *,
    include_worlds: bool = True,
    include_mods: bool = True,
    include_backups: bool = False,
    include_logs: bool = False,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    ensure_dirs()
    props, _ = read_server_properties(server_dir)
    level_name = props.get("level-name", "world") or "world"
    world_roots = {level_name, f"{level_name}_nether", f"{level_name}_the_end"}

    stamp = datetime.now().strftime("%Y-%m-%d_%H-%M-%S")
    mode_tag = "full" if include_worlds else "template"
    zip_name = f"{server_id}_{mode_tag}_{stamp}.zip"
    zip_path = EXPORTS_DIR / zip_name

    manifest = {
        "format": "alauncher-server-export",
        "format_version": 1,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "name": record.get("name"),
        "loader": record.get("loader"),
        "mc_version": record.get("mc_version"),
        "loader_version": record.get("loader_version"),
        "required_java": record.get("required_java"),
        "min_ram_mb": record.get("min_ram_mb", 1024),
        "max_ram_mb": record.get("max_ram_mb", 4096),
        "jvm_preset": record.get("jvm_preset", "aikar"),
        "custom_jvm_args": record.get("custom_jvm_args", ""),
        "port": record.get("port", 25565),
        "motd": record.get("motd", ""),
        "launch_spec": record.get("launch_spec"),
        "options": {
            "include_worlds": include_worlds,
            "include_mods": include_mods,
            "include_backups": include_backups,
            "include_logs": include_logs,
        },
    }

    try:
        launch_spec = validate_launch_spec(server_dir, record.get("launch_spec") or {"mode": "jar", "target": "server.jar"})
    except ValueError:
        launch_spec = {"mode": "jar", "target": "server.jar"}
    min_r = max(256, min(65536, int(record.get("min_ram_mb", 1024))))
    max_r = max(512, min(65536, int(record.get("max_ram_mb", 4096))))
    safe_title = sanitize_bat_title(str(record.get("name") or "Minecraft Server"))
    if launch_spec.get("mode") == "args_file":
        launch_line = f'java -Xms{min_r}M -Xmx{max_r}M "@{launch_spec["target"]}" nogui'
    else:
        launch_line = f'java -Xms{min_r}M -Xmx{max_r}M -jar "{launch_spec.get("target", "server.jar")}" nogui'
    standalone_bat = (
        "@echo off\r\n"
        f"title {safe_title}\r\n"
        'cd /d "%~dp0"\r\n'
        f"{launch_line}\r\n"
        "pause\r\n"
    )

    def _do_export() -> dict[str, Any]:
        files_to_pack: list[tuple[Path, str]] = []
        for item in server_dir.rglob("*"):
            if not item.is_file():
                continue
            if item.name == "session.lock" or item.name.startswith(".tmp_") or item.name.startswith(".upload_"):
                continue
            rel = item.relative_to(server_dir).as_posix()
            top = rel.split("/", 1)[0]

            if not include_worlds and top in world_roots:
                continue
            if not include_mods and top in ("mods", "plugins"):
                continue
            if not include_backups and top == "backups":
                continue
            if not include_logs and top in ("logs", "crash-reports"):
                continue

            files_to_pack.append((item, rel))

        total = max(len(files_to_pack), 1)
        if progress_cb:
            progress_cb(6.0, f"Packaging {len(files_to_pack)} files into {zip_name}...")

        with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
            zf.writestr(EXPORT_MANIFEST_NAME, json.dumps(manifest, indent=2))
            if not any(arc.lower() == "start-server.bat" for _, arc in files_to_pack):
                zf.writestr("start-server.bat", standalone_bat)

            for idx, (fp, arcname) in enumerate(files_to_pack, start=1):
                if arcname == EXPORT_MANIFEST_NAME:
                    continue
                try:
                    zf.write(fp, arcname)
                except PermissionError:
                    continue
                if progress_cb and (idx % 25 == 0 or idx == total):
                    pct = 6.0 + (idx / total) * 90.0
                    progress_cb(pct, f"Compressing server ({idx}/{total} files)...")

        st = zip_path.stat()
        return {
            "filename": zip_name,
            "size_bytes": st.st_size,
            "files_count": len(files_to_pack),
            "download_url": f"/api/servers/{server_id}/exports/{zip_name}",
            "created_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
        }

    return await asyncio.to_thread(_do_export)
