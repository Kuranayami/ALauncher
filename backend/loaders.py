from __future__ import annotations

import asyncio
import platform
import re
import subprocess
import time
from pathlib import Path
from typing import Any, Callable

import httpx

from .config import USER_AGENT
from .java_manager import ensure_java_for_version, required_java_for_mc
from .security import clean_subprocess_env, validate_download_url, validate_url_segment, verify_file_hash

_cache: dict[str, tuple[float, Any]] = {}
CACHE_TTL_SECONDS = 600.0


def _cache_get(key: str) -> Any | None:
    item = _cache.get(key)
    if not item:
        return None
    ts, val = item
    if time.time() - ts > CACHE_TTL_SECONDS:
        _cache.pop(key, None)
        return None
    return val


def _cache_set(key: str, val: Any) -> Any:
    _cache[key] = (time.time(), val)
    return val


async def _fetch_json(url: str, timeout: float = 25.0) -> Any:
    headers = {"User-Agent": USER_AGENT}
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=True, headers=headers) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        return resp.json()


async def _download_file(
    url: str,
    dest: Path,
    progress_cb: Callable[[float, str], None] | None = None,
    pct_start: float = 10.0,
    pct_end: float = 80.0,
    label: str = "Downloading",
) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    headers = {"User-Agent": USER_AGENT}
    async with httpx.AsyncClient(timeout=180.0, follow_redirects=True, headers=headers) as client:
        async with client.stream("GET", url) as resp:
            resp.raise_for_status()
            total = int(resp.headers.get("content-length") or 0)
            done = 0
            with dest.open("wb") as fh:
                async for chunk in resp.aiter_bytes(chunk_size=131072):
                    fh.write(chunk)
                    done += len(chunk)
                    if progress_cb and total > 0:
                        pct = pct_start + (done / total) * (pct_end - pct_start)
                        progress_cb(
                            pct,
                            f"{label} ({done / 1048576:.1f} / {total / 1048576:.1f} MB)...",
                        )
                    elif progress_cb:
                        progress_cb(
                            (pct_start + pct_end) * 0.5,
                            f"{label} ({done / 1048576:.1f} MB)...",
                        )
    return dest


# ---------------------------------------------------------------------------
# Version Catalogs
# ---------------------------------------------------------------------------

async def get_mojang_manifest() -> dict[str, Any]:
    cached = _cache_get("mojang_manifest")
    if cached:
        return cached
    data = await _fetch_json("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json")
    return _cache_set("mojang_manifest", data)


async def get_mojang_version_meta(mc_version: str) -> dict[str, Any] | None:
    key = f"mojang_ver:{mc_version}"
    cached = _cache_get(key)
    if cached:
        return cached
    manifest = await get_mojang_manifest()
    for entry in manifest.get("versions", []):
        if entry["id"] == mc_version:
            meta = await _fetch_json(entry["url"])
            return _cache_set(key, meta)
    return None


def _parse_version_tuple(v: str) -> tuple[int, ...]:
    nums = re.findall(r"\d+", v)
    return tuple(int(n) for n in nums[:4]) if nums else (0,)


def _neoforge_to_mc(nf_version: str) -> str | None:
    """Map NeoForge version string to its corresponding Minecraft version."""
    base = nf_version.split("-")[0]
    parts = base.split(".")
    if len(parts) < 3:
        return None
    try:
        major = int(parts[0])
        minor = int(parts[1])
        patch = int(parts[2])
    except ValueError:
        return None
    if major >= 26:
        # 26.4.1.7-beta -> 26.4.1 ; 26.1.0.12-beta -> 26.1
        return f"{major}.{minor}" if patch == 0 else f"{major}.{minor}.{patch}"
    # 21.4.x -> 1.21.4 ; 21.0.x -> 1.21 ; 20.4.x -> 1.20.4
    return f"1.{major}" if minor == 0 else f"1.{major}.{minor}"


async def list_mc_versions(loader: str, include_snapshots: bool = False) -> list[dict[str, Any]]:
    cache_key = f"mc_versions:{loader}:{include_snapshots}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    if loader == "vanilla":
        manifest = await get_mojang_manifest()
        out = []
        for v in manifest.get("versions", []):
            is_release = v.get("type") == "release"
            if not include_snapshots and not is_release:
                continue
            out.append(
                {
                    "id": v["id"],
                    "stable": is_release,
                    "release_time": v.get("releaseTime", ""),
                }
            )
        return _cache_set(cache_key, out)

    if loader == "fabric":
        games = await _fetch_json("https://meta.fabricmc.net/v2/versions/game")
        out = [
            {"id": g["version"], "stable": bool(g.get("stable", False))}
            for g in games
            if include_snapshots or g.get("stable", False)
        ]
        return _cache_set(cache_key, out)

    if loader in ("paper", "crossplay"):
        data = await _fetch_json("https://fill.papermc.io/v3/projects/paper")
        groups = data.get("versions", {})
        out = []
        for _major, ver_list in groups.items():
            for v in ver_list:
                is_stable = not any(tok in v for tok in ("-rc", "-pre", "-snapshot", "w"))
                if not include_snapshots and not is_stable:
                    continue
                out.append({"id": v, "stable": is_stable})
        return _cache_set(cache_key, out)

    if loader == "forge":
        promos = (
            await _fetch_json(
                "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json"
            )
        ).get("promos", {})
        mc_map: dict[str, dict[str, str]] = {}
        for k, forge_ver in promos.items():
            if k.endswith("-recommended"):
                mc = k[: -len("-recommended")]
                mc_map.setdefault(mc, {})["recommended"] = forge_ver
            elif k.endswith("-latest"):
                mc = k[: -len("-latest")]
                mc_map.setdefault(mc, {})["latest"] = forge_ver
        versions = sorted(mc_map.keys(), key=_parse_version_tuple, reverse=True)
        out = [
            {
                "id": mc,
                "stable": "recommended" in mc_map[mc],
                "recommended": mc_map[mc].get("recommended"),
                "latest": mc_map[mc].get("latest"),
            }
            for mc in versions
        ]
        return _cache_set(cache_key, out)

    if loader == "neoforge":
        data = await _fetch_json(
            "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge"
        )
        nf_versions = data.get("versions", [])
        grouped: dict[str, list[str]] = {}
        for nf in nf_versions:
            if "snapshot" in nf.lower():
                continue
            mc = _neoforge_to_mc(nf)
            if not mc:
                continue
            grouped.setdefault(mc, []).append(nf)
        mc_list = sorted(grouped.keys(), key=_parse_version_tuple, reverse=True)
        out = [
            {
                "id": mc,
                "stable": any("-beta" not in x for x in grouped[mc]),
                "latest": grouped[mc][-1],
            }
            for mc in mc_list
        ]
        return _cache_set(cache_key, out)

    raise ValueError(f"Unknown loader: {loader}")


async def list_loader_builds(loader: str, mc_version: str) -> list[dict[str, Any]]:
    mc_version = validate_url_segment(mc_version, "mc_version")
    cache_key = f"loader_builds:{loader}:{mc_version}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    if loader == "vanilla":
        return [{"id": mc_version, "label": f"Official {mc_version}", "recommended": True}]

    if loader == "fabric":
        loaders = await _fetch_json(f"https://meta.fabricmc.net/v2/versions/loader/{mc_version}")
        out = []
        for idx, entry in enumerate(loaders[:30]):
            lv = entry["loader"]["version"]
            stable = bool(entry["loader"].get("stable", True))
            out.append(
                {
                    "id": lv,
                    "label": f"{lv}{' (Latest)' if idx == 0 else ''}",
                    "recommended": idx == 0 and stable,
                    "stable": stable,
                }
            )
        return _cache_set(cache_key, out)

    if loader in ("paper", "crossplay"):
        builds = await _fetch_json(
            f"https://fill.papermc.io/v3/projects/paper/versions/{mc_version}/builds"
        )
        out = []
        for idx, b in enumerate(builds[:30]):
            bid = str(b["id"])
            chan = b.get("channel", "STABLE")
            out.append(
                {
                    "id": bid,
                    "label": f"Build #{bid} ({chan})",
                    "recommended": idx == 0,
                    "stable": chan == "STABLE",
                }
            )
        return _cache_set(cache_key, out)

    if loader == "forge":
        promos = (
            await _fetch_json(
                "https://files.minecraftforge.net/net/minecraftforge/forge/promotions_slim.json"
            )
        ).get("promos", {})
        rec = promos.get(f"{mc_version}-recommended")
        lat = promos.get(f"{mc_version}-latest")
        out = []
        if rec:
            out.append({"id": rec, "label": f"{rec} (Recommended)", "recommended": True, "stable": True})
        if lat and lat != rec:
            out.append({"id": lat, "label": f"{lat} (Latest)", "recommended": not rec, "stable": True})
        return _cache_set(cache_key, out)

    if loader == "neoforge":
        data = await _fetch_json(
            "https://maven.neoforged.net/api/maven/versions/releases/net/neoforged/neoforge"
        )
        matches = [nf for nf in data.get("versions", []) if _neoforge_to_mc(nf) == mc_version]
        matches.reverse()
        out = []
        for idx, nf in enumerate(matches[:30]):
            stable = "-beta" not in nf
            out.append(
                {
                    "id": nf,
                    "label": f"{nf}{' (Latest)' if idx == 0 else ''}",
                    "recommended": idx == 0,
                    "stable": stable,
                }
            )
        return _cache_set(cache_key, out)

    raise ValueError(f"Unknown loader: {loader}")


# ---------------------------------------------------------------------------
# Server Loader Installation
# ---------------------------------------------------------------------------

async def _run_installer_jar(
    java_exe: str,
    installer_jar: Path,
    server_dir: Path,
    progress_cb: Callable[[float, str], None] | None = None,
) -> None:
    """Run Forge / NeoForge `--installServer` cleanly inside server_dir."""
    if progress_cb:
        progress_cb(55.0, f"Running {installer_jar.name} --installServer (this may take 1-2 min)...")

    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    proc = await asyncio.create_subprocess_exec(
        java_exe,
        "-jar",
        str(installer_jar),
        "--installServer",
        cwd=str(server_dir),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
        creationflags=creationflags,
        env=clean_subprocess_env(),
    )

    last_lines: list[str] = []
    step = 0
    assert proc.stdout is not None
    while True:
        raw = await proc.stdout.readline()
        if not raw:
            break
        line = raw.decode("utf-8", errors="replace").strip()
        if not line:
            continue
        last_lines.append(line)
        if len(last_lines) > 30:
            last_lines.pop(0)
        step += 1
        if progress_cb and step % 3 == 0:
            pct = min(92.0, 55.0 + step * 0.45)
            short = line[:90]
            progress_cb(pct, f"Installing loader: {short}")

    code = await proc.wait()
    if code != 0:
        tail = "\n".join(last_lines[-8:])
        raise RuntimeError(f"Loader installer exited with code {code}:\n{tail}")


def detect_launch_spec(server_dir: Path, loader: str) -> dict[str, Any]:
    """Inspect a server folder and determine whether to launch via @args_file or -jar."""
    if loader in ("forge", "neoforge"):
        # Modern Forge (1.17+) & NeoForge create libraries/.../win_args.txt (Windows) or unix_args.txt (Linux/macOS)
        args_name = "win_args.txt" if platform.system() == "Windows" else "unix_args.txt"
        args_files = list(server_dir.glob(f"libraries/net/minecraftforge/forge/*/{args_name}"))
        if not args_files:
            args_files = list(server_dir.glob(f"libraries/net/neoforged/neoforge/*/{args_name}"))
        if not args_files:
            args_files = list(server_dir.glob(f"libraries/**/{args_name}"))
        if args_files:
            # Pick most recently modified
            args_files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
            rel = args_files[0].relative_to(server_dir).as_posix()
            return {"mode": "args_file", "target": rel}

        # Legacy Forge (<=1.16.5): forge-<mc>-<ver>.jar
        jars = [
            p
            for p in server_dir.glob("forge-*.jar")
            if "installer" not in p.name.lower()
        ]
        if jars:
            jars.sort(key=lambda p: p.stat().st_mtime, reverse=True)
            return {"mode": "jar", "target": jars[0].name}

    if (server_dir / "server.jar").exists():
        return {"mode": "jar", "target": "server.jar"}

    # Fallback: any non-installer jar in root
    jars = [
        p
        for p in server_dir.glob("*.jar")
        if "installer" not in p.name.lower()
    ]
    if jars:
        return {"mode": "jar", "target": jars[0].name}

    raise RuntimeError(f"Could not find a launchable server jar or win_args.txt in {server_dir}")


async def install_server_loader(
    server_dir: Path,
    loader: str,
    mc_version: str,
    loader_version: str | None = None,
    java_path: str | None = None,
    auto_download_java: bool = True,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Download and install Vanilla, Fabric, Forge, NeoForge, or Paper into server_dir."""
    mc_version = validate_url_segment(mc_version, "mc_version")
    if loader_version:
        loader_version = validate_url_segment(loader_version, "loader_version")
    server_dir.mkdir(parents=True, exist_ok=True)
    (server_dir / ("plugins" if loader in ("paper", "crossplay") else "mods")).mkdir(exist_ok=True)
    (server_dir / "backups").mkdir(exist_ok=True)

    # Determine required Java version from Mojang metadata when available
    mojang_major = None
    try:
        meta = await get_mojang_version_meta(mc_version)
        if meta and isinstance(meta.get("javaVersion"), dict):
            mojang_major = int(meta["javaVersion"].get("majorVersion"))
    except Exception:
        meta = None

    req_java = required_java_for_mc(mc_version, mojang_major=mojang_major)
    resolved_loader_ver = loader_version
    resolved_java_path = java_path

    if loader == "vanilla":
        if progress_cb:
            progress_cb(10.0, f"Resolving Vanilla {mc_version} server download...")
        if not meta:
            meta = await get_mojang_version_meta(mc_version)
        if not meta or "server" not in meta.get("downloads", {}):
            raise RuntimeError(f"Vanilla server download not available for Minecraft {mc_version}")
        server_dl = meta["downloads"]["server"]
        dl_url = validate_download_url(server_dl["url"])
        jar_dest = server_dir / "server.jar"
        await _download_file(
            dl_url,
            jar_dest,
            progress_cb=progress_cb,
            pct_start=15.0,
            pct_end=88.0,
            label=f"Downloading Vanilla {mc_version}",
        )
        if server_dl.get("sha1"):
            await asyncio.to_thread(verify_file_hash, jar_dest, server_dl["sha1"], "sha1")
        resolved_loader_ver = mc_version

    elif loader == "fabric":
        if progress_cb:
            progress_cb(10.0, f"Resolving Fabric loader for Minecraft {mc_version}...")
        if not resolved_loader_ver:
            builds = await list_loader_builds("fabric", mc_version)
            if not builds:
                raise RuntimeError(f"No Fabric loader builds found for Minecraft {mc_version}")
            resolved_loader_ver = builds[0]["id"]
        installers = await _fetch_json("https://meta.fabricmc.net/v2/versions/installer")
        installer_ver = next((i["version"] for i in installers if i.get("stable")), installers[0]["version"])
        dl_url = (
            f"https://meta.fabricmc.net/v2/versions/loader/"
            f"{mc_version}/{resolved_loader_ver}/{installer_ver}/server/jar"
        )
        await _download_file(
            dl_url,
            server_dir / "server.jar",
            progress_cb=progress_cb,
            pct_start=15.0,
            pct_end=90.0,
            label=f"Downloading Fabric {resolved_loader_ver} (MC {mc_version})",
        )

    elif loader in ("paper", "crossplay"):
        if progress_cb:
            progress_cb(10.0, f"Resolving PaperMC {mc_version} build...")
        builds = await _fetch_json(
            f"https://fill.papermc.io/v3/projects/paper/versions/{mc_version}/builds"
        )
        if not builds:
            raise RuntimeError(f"No Paper builds found for Minecraft {mc_version}")
        chosen = builds[0]
        if resolved_loader_ver:
            for b in builds:
                if str(b["id"]) == str(resolved_loader_ver):
                    chosen = b
                    break
        resolved_loader_ver = str(chosen["id"])
        dl_info = chosen.get("downloads", {}).get("server:default")
        if not dl_info or not dl_info.get("url"):
            raise RuntimeError(f"Paper build #{resolved_loader_ver} missing server download URL")
        paper_url = validate_download_url(dl_info["url"])
        paper_dest = server_dir / "server.jar"
        await _download_file(
            paper_url,
            paper_dest,
            progress_cb=progress_cb,
            pct_start=15.0,
            pct_end=88.0,
            label=f"Downloading Paper {mc_version} #{resolved_loader_ver}",
        )
        paper_sha256 = (dl_info.get("checksums") or {}).get("sha256")
        if paper_sha256:
            await asyncio.to_thread(verify_file_hash, paper_dest, paper_sha256, "sha256")

    elif loader == "forge":
        if progress_cb:
            progress_cb(8.0, f"Resolving Forge version for Minecraft {mc_version}...")
        if not resolved_loader_ver:
            builds = await list_loader_builds("forge", mc_version)
            if not builds:
                raise RuntimeError(f"No Forge build found for Minecraft {mc_version}")
            resolved_loader_ver = builds[0]["id"]

        # Ensure Java is ready to run Forge installer
        def _java_cb(p: float, msg: str) -> None:
            if progress_cb:
                progress_cb(10.0 + p * 0.25, msg)

        java_info = await ensure_java_for_version(
            req_java,
            preferred_path=java_path,
            auto_download=auto_download_java,
            progress_cb=_java_cb,
        )
        resolved_java_path = java_info["path"]

        full_ver = f"{mc_version}-{resolved_loader_ver}"
        installer_url = (
            f"https://maven.minecraftforge.net/net/minecraftforge/forge/"
            f"{full_ver}/forge-{full_ver}-installer.jar"
        )
        installer_path = server_dir / f"forge-{full_ver}-installer.jar"
        await _download_file(
            installer_url,
            installer_path,
            progress_cb=progress_cb,
            pct_start=36.0,
            pct_end=54.0,
            label=f"Downloading Forge {full_ver} installer",
        )
        await _run_installer_jar(resolved_java_path, installer_path, server_dir, progress_cb=progress_cb)
        installer_path.unlink(missing_ok=True)
        (server_dir / f"forge-{full_ver}-installer.jar.log").unlink(missing_ok=True)

    elif loader == "neoforge":
        if progress_cb:
            progress_cb(8.0, f"Resolving NeoForge version for Minecraft {mc_version}...")
        if not resolved_loader_ver:
            builds = await list_loader_builds("neoforge", mc_version)
            if not builds:
                raise RuntimeError(f"No NeoForge build found for Minecraft {mc_version}")
            resolved_loader_ver = builds[0]["id"]

        def _java_cb(p: float, msg: str) -> None:
            if progress_cb:
                progress_cb(10.0 + p * 0.25, msg)

        java_info = await ensure_java_for_version(
            req_java,
            preferred_path=java_path,
            auto_download=auto_download_java,
            progress_cb=_java_cb,
        )
        resolved_java_path = java_info["path"]

        installer_url = (
            f"https://maven.neoforged.net/releases/net/neoforged/neoforge/"
            f"{resolved_loader_ver}/neoforge-{resolved_loader_ver}-installer.jar"
        )
        installer_path = server_dir / f"neoforge-{resolved_loader_ver}-installer.jar"
        await _download_file(
            installer_url,
            installer_path,
            progress_cb=progress_cb,
            pct_start=36.0,
            pct_end=54.0,
            label=f"Downloading NeoForge {resolved_loader_ver} installer",
        )
        await _run_installer_jar(resolved_java_path, installer_path, server_dir, progress_cb=progress_cb)
        installer_path.unlink(missing_ok=True)
        (server_dir / f"neoforge-{resolved_loader_ver}-installer.jar.log").unlink(missing_ok=True)

    else:
        raise ValueError(f"Unsupported loader: {loader}")

    launch_spec = detect_launch_spec(server_dir, loader)
    return {
        "loader": loader,
        "mc_version": mc_version,
        "loader_version": resolved_loader_ver,
        "required_java": req_java,
        "java_path": resolved_java_path,
        "launch_spec": launch_spec,
    }
