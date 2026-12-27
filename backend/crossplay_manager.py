from __future__ import annotations

import asyncio
import re
from pathlib import Path
from typing import Any, Callable

import httpx

from .config import USER_AGENT, safe_resolve_child
from .mod_manager import get_content_folder, install_modrinth_mod
from .security import validate_download_url, verify_file_hash

GEYSER_API_BASE = "https://download.geysermc.org/v2"
CROSSPLAY_SUPPORTED_LOADERS = frozenset({"crossplay", "paper", "fabric", "neoforge"})


def is_crossplay_supported(loader: str) -> bool:
    return loader in CROSSPLAY_SUPPORTED_LOADERS


def detect_crossplay_state(
    server_dir: Path,
    loader: str,
    record: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Detect whether GeyserMC & Floodgate are installed in this server's plugins/ or mods/ folder."""
    supported = is_crossplay_supported(loader)
    folder = server_dir / ("plugins" if loader in ("paper", "crossplay") else "mods")
    geyser_file: str | None = None
    floodgate_file: str | None = None

    if folder.exists() and folder.is_dir():
        for item in sorted(folder.iterdir(), key=lambda p: p.name.lower()):
            if not item.is_file():
                continue
            low = item.name.lower()
            if not low.endswith(".jar"):
                continue
            if "geyser" in low and not geyser_file:
                geyser_file = item.name
            elif "floodgate" in low and not floodgate_file:
                floodgate_file = item.name

    bedrock_port = int((record or {}).get("bedrock_port") or 19132)
    enabled = bool(geyser_file) or bool((record or {}).get("crossplay_enabled") and (record or {}).get("install_status") == "installing")
    return {
        "supported": supported,
        "enabled": enabled,
        "geyser_installed": bool(geyser_file),
        "floodgate_installed": bool(floodgate_file),
        "geyser_file": geyser_file,
        "floodgate_file": floodgate_file,
        "bedrock_port": bedrock_port,
    }


def _patch_geyser_config_port(server_dir: Path, loader: str, bedrock_port: int) -> None:
    """If Geyser config.yml already exists, update bedrock.port safely."""
    candidates = [
        server_dir / "plugins" / "Geyser-Spigot" / "config.yml",
        server_dir / "config" / "Geyser-Fabric" / "config.yml",
        server_dir / "config" / "Geyser-NeoForge" / "config.yml",
        server_dir / "config" / "Geyser-Neoforge" / "config.yml",
    ]
    for cfg in candidates:
        if not cfg.exists() or not cfg.is_file():
            continue
        try:
            text = cfg.read_text(encoding="utf-8", errors="replace")
            # Replace first `port: <num>` inside the bedrock: block
            updated = re.sub(
                r"(?m)^(\s*port:\s*)\d+",
                rf"\g<1>{int(bedrock_port)}",
                text,
                count=1,
            )
            if updated != text:
                cfg.write_text(updated, encoding="utf-8")
        except Exception:
            pass


async def _download_geysermc_artifact(
    client: httpx.AsyncClient,
    project: str,
    platform_key: str,
    dest_dir: Path,
    progress_cb: Callable[[float, str], None] | None = None,
    pct: float = 50.0,
) -> dict[str, Any]:
    """Download an official SHA-256 verified jar from download.geysermc.org/v2."""
    meta_url = f"{GEYSER_API_BASE}/projects/{project}/versions/latest/builds/latest"
    resp = await client.get(meta_url)
    resp.raise_for_status()
    data = resp.json()
    version = str(data.get("version") or "latest")
    build = data.get("build")
    downloads = data.get("downloads") or {}
    dl_entry = downloads.get(platform_key)
    if not dl_entry or not dl_entry.get("name"):
        raise RuntimeError(f"GeyserMC API has no '{platform_key}' download for {project}")

    filename = Path(str(dl_entry["name"])).name
    expected_sha256 = dl_entry.get("sha256")
    dl_url = validate_download_url(
        f"{GEYSER_API_BASE}/projects/{project}/versions/{version}/builds/{build}/downloads/{platform_key}"
    )

    dest = safe_resolve_child(dest_dir, filename)
    if progress_cb:
        progress_cb(pct, f"Downloading {filename} (v{version} #{build})...")

    async with client.stream("GET", dl_url) as stream:
        stream.raise_for_status()
        with dest.open("wb") as fh:
            async for chunk in stream.aiter_bytes(131072):
                fh.write(chunk)

    if expected_sha256:
        await asyncio.to_thread(verify_file_hash, dest, str(expected_sha256), "sha256")

    return {
        "project": project,
        "filename": filename,
        "version": version,
        "build": build,
        "sha256": expected_sha256,
    }


async def install_crossplay_addons(
    server_dir: Path,
    loader: str,
    mc_version: str,
    bedrock_port: int = 19132,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Install official SHA-256/SHA-512 verified GeyserMC + Floodgate for Java + Bedrock crossplay."""
    if not is_crossplay_supported(loader):
        raise ValueError(
            f"Crossplay is supported on Crossplay (Paper), Paper, Fabric, and NeoForge — not '{loader}'."
        )

    folder = get_content_folder(server_dir, loader)
    installed: list[str] = []
    warnings: list[str] = []
    headers = {"User-Agent": USER_AGENT}

    if loader in ("crossplay", "paper"):
        async with httpx.AsyncClient(timeout=90.0, follow_redirects=True, headers=headers) as client:
            if progress_cb:
                progress_cb(15.0, "Fetching official Geyser-Spigot (Java + Bedrock bridge)...")
            g_res = await _download_geysermc_artifact(
                client, "geyser", "spigot", folder, progress_cb=progress_cb, pct=30.0
            )
            installed.append(g_res["filename"])

            if progress_cb:
                progress_cb(62.0, "Fetching official Floodgate (Bedrock account auth)...")
            f_res = await _download_geysermc_artifact(
                client, "floodgate", "spigot", folder, progress_cb=progress_cb, pct=78.0
            )
            installed.append(f_res["filename"])
    else:
        # Fabric or NeoForge: prefer exact mc_version match via Modrinth (auto-installs fabric-api!)
        if progress_cb:
            progress_cb(15.0, f"Installing GeyserMC for {loader.title()} {mc_version}...")
        try:
            g_mod = await install_modrinth_mod(
                server_dir=server_dir,
                loader=loader,
                mc_version=mc_version,
                project_id="geyser",
                install_dependencies=True,
                filter_client_mods=True,
                progress_cb=lambda p, m: progress_cb(15.0 + p * 0.4, m) if progress_cb else None,
            )
            installed.extend(g_mod.get("installed") or [])
        except Exception:
            # Fallback to latest official GeyserMC download for fabric/neoforge
            async with httpx.AsyncClient(timeout=90.0, follow_redirects=True, headers=headers) as client:
                g_res = await _download_geysermc_artifact(
                    client, "geyser", loader, folder, progress_cb=progress_cb, pct=45.0
                )
                installed.append(g_res["filename"])
                warnings.append(
                    f"Installed latest Geyser-{loader.title()} build; verify compatibility with MC {mc_version}."
                )

        if progress_cb:
            progress_cb(62.0, f"Installing Floodgate for {loader.title()} {mc_version}...")
        try:
            f_mod = await install_modrinth_mod(
                server_dir=server_dir,
                loader=loader,
                mc_version=mc_version,
                project_id="floodgate",
                install_dependencies=True,
                filter_client_mods=True,
                progress_cb=lambda p, m: progress_cb(62.0 + p * 0.3, m) if progress_cb else None,
            )
            installed.extend(f_mod.get("installed") or [])
        except Exception as exc:
            warnings.append(
                f"Floodgate build for {loader.title()} {mc_version} was unavailable ({exc}). "
                "Geyser is installed, so Bedrock players with Java accounts can still join."
            )

    if progress_cb:
        progress_cb(94.0, "Finalizing Bedrock crossplay configuration...")

    await asyncio.to_thread(_patch_geyser_config_port, server_dir, loader, bedrock_port)
    state = await asyncio.to_thread(
        detect_crossplay_state,
        server_dir,
        loader,
        {"bedrock_port": bedrock_port, "crossplay_enabled": True},
    )
    return {
        "installed": installed,
        "warnings": warnings,
        "crossplay": state,
    }


def remove_crossplay_addons(server_dir: Path, loader: str) -> dict[str, Any]:
    """Remove GeyserMC & Floodgate jar files from a server."""
    folder = get_content_folder(server_dir, loader)
    removed: list[str] = []
    if folder.exists():
        for item in list(folder.iterdir()):
            if not item.is_file():
                continue
            low = item.name.lower()
            if (low.endswith(".jar") or low.endswith(".jar.disabled")) and (
                "geyser" in low or "floodgate" in low
            ):
                item.unlink(missing_ok=True)
                removed.append(item.name)
    return {
        "removed": removed,
        "crossplay": detect_crossplay_state(server_dir, loader, {"crossplay_enabled": False}),
    }
