from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any, Callable

import httpx

from .config import USER_AGENT, safe_resolve_child
from .crossplay_manager import detect_crossplay_state, install_crossplay_addons
from .loaders import install_server_loader, list_loader_builds
from .mod_manager import MODRINTH_API, get_content_folder, list_installed_mods
from .players_backups import create_world_backup
from .security import validate_download_url, verify_file_hash


async def check_mod_updates(
    server_dir: Path,
    loader: str,
    mc_version: str,
) -> dict[str, Any]:
    """Check installed mods/plugins against Modrinth SHA-1 batch update API."""
    installed = await asyncio.to_thread(list_installed_mods, server_dir, loader)
    by_sha1 = {m["sha1"]: m for m in installed if m.get("sha1") and m.get("enabled")}
    if not by_sha1:
        return {"checked": 0, "updates": []}

    modrinth_loaders = (
        ["paper", "spigot", "bukkit", "purpur"]
        if loader in ("paper", "crossplay")
        else ([loader] if loader != "vanilla" else [])
    )
    if not modrinth_loaders:
        return {"checked": len(by_sha1), "updates": []}

    updates: list[dict[str, Any]] = []
    hashes = list(by_sha1.keys())
    headers = {"User-Agent": USER_AGENT}

    async with httpx.AsyncClient(timeout=30.0, headers=headers) as client:
        for i in range(0, len(hashes), 100):
            batch = hashes[i : i + 100]
            resp = await client.post(
                f"{MODRINTH_API}/version_files/update",
                json={
                    "hashes": batch,
                    "algorithm": "sha1",
                    "loaders": modrinth_loaders,
                    "game_versions": [mc_version],
                },
            )
            if resp.status_code != 200:
                continue
            data = resp.json()
            if not isinstance(data, dict):
                continue
            for old_sha1, latest_ver in data.items():
                if not isinstance(latest_ver, dict):
                    continue
                files = latest_ver.get("files") or []
                primary = next((f for f in files if f.get("primary")), files[0] if files else None)
                if not primary or not primary.get("url"):
                    continue
                latest_hashes = primary.get("hashes") or {}
                new_sha1 = str(latest_hashes.get("sha1") or "").lower()
                if new_sha1 and new_sha1 == old_sha1.lower():
                    continue
                cur = by_sha1.get(old_sha1)
                if not cur:
                    continue
                updates.append(
                    {
                        "current_filename": cur["filename"],
                        "mod_name": cur["name"],
                        "current_version": cur["version"],
                        "latest_version": latest_ver.get("version_number") or latest_ver.get("name") or "latest",
                        "latest_filename": Path(str(primary["filename"])).name,
                        "project_id": latest_ver.get("project_id"),
                        "version_id": latest_ver.get("id"),
                        "download_url": str(primary["url"]),
                        "sha512": latest_hashes.get("sha512"),
                        "sha1": latest_hashes.get("sha1"),
                        "date_published": latest_ver.get("date_published", ""),
                    }
                )

    updates.sort(key=lambda u: u["mod_name"].lower())
    return {
        "checked": len(by_sha1),
        "updates": updates,
    }


async def apply_mod_updates(
    server_dir: Path,
    loader: str,
    mc_version: str,
    filenames: list[str] | None = None,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Download & SHA-512/SHA-1 verify updated mods from Modrinth and replace old jars safely."""
    check = await check_mod_updates(server_dir, loader, mc_version)
    candidates = check["updates"]
    if filenames:
        wanted = set(filenames)
        candidates = [u for u in candidates if u["current_filename"] in wanted]

    if not candidates:
        return {"updated": [], "failed": []}

    folder = get_content_folder(server_dir, loader)
    updated: list[dict[str, str]] = []
    failed: list[str] = []
    headers = {"User-Agent": USER_AGENT}
    total = len(candidates)

    async with httpx.AsyncClient(timeout=90.0, follow_redirects=True, headers=headers) as client:
        for idx, item in enumerate(candidates, start=1):
            old_name = item["current_filename"]
            new_name = item["latest_filename"]
            if progress_cb:
                progress_cb(
                    10.0 + ((idx - 1) / total) * 85.0,
                    f"Updating {item['mod_name']} → {item['latest_version']} ({idx}/{total})...",
                )
            try:
                safe_url = validate_download_url(item["download_url"])
                old_path = safe_resolve_child(folder, old_name)
                new_path = safe_resolve_child(folder, new_name)
                tmp_path = safe_resolve_child(folder, f".update_{new_name}.tmp")

                async with client.stream("GET", safe_url) as r:
                    r.raise_for_status()
                    with tmp_path.open("wb") as fh:
                        async for chunk in r.aiter_bytes(131072):
                            fh.write(chunk)

                if item.get("sha512"):
                    await asyncio.to_thread(verify_file_hash, tmp_path, item["sha512"], "sha512")
                elif item.get("sha1"):
                    await asyncio.to_thread(verify_file_hash, tmp_path, item["sha1"], "sha1")

                if old_path.exists() and old_path != new_path:
                    old_path.unlink(missing_ok=True)
                if new_path.exists():
                    new_path.unlink(missing_ok=True)
                tmp_path.rename(new_path)
                updated.append(
                    {
                        "name": item["mod_name"],
                        "from": item["current_version"],
                        "to": item["latest_version"],
                        "filename": new_name,
                    }
                )
            except Exception as exc:
                failed.append(f"{item['mod_name']}: {exc}")

    return {"updated": updated, "failed": failed}


async def check_engine_update(record: dict[str, Any]) -> dict[str, Any]:
    loader = str(record.get("loader") or "vanilla")
    mc_version = str(record.get("mc_version") or "")
    current_build = str(record.get("loader_version") or "")
    if loader == "vanilla" or not mc_version:
        return {
            "loader": loader,
            "mc_version": mc_version,
            "current_build": current_build,
            "latest_build": current_build,
            "update_available": False,
        }
    builds = await list_loader_builds(loader, mc_version)
    if not builds:
        return {
            "loader": loader,
            "mc_version": mc_version,
            "current_build": current_build,
            "latest_build": current_build,
            "update_available": False,
        }
    rec = next((b for b in builds if b.get("recommended")), builds[0])
    latest_id = str(rec["id"])
    return {
        "loader": loader,
        "mc_version": mc_version,
        "current_build": current_build,
        "latest_build": latest_id,
        "latest_label": rec.get("label", latest_id),
        "update_available": bool(latest_id and latest_id != current_build),
    }


async def update_server_engine(
    server_dir: Path,
    record: dict[str, Any],
    *,
    create_backup_first: bool = True,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    loader = str(record.get("loader") or "vanilla")
    mc_version = str(record.get("mc_version") or "")
    if create_backup_first:
        try:
            if progress_cb:
                progress_cb(5.0, "Creating safety backup before engine update...")
            await create_world_backup(server_dir, label="pre-update")
        except Exception:
            pass

    def _lcb(pct: float, msg: str) -> None:
        if progress_cb:
            progress_cb(15.0 + pct * 0.65, msg)

    res = await install_server_loader(
        server_dir=server_dir,
        loader=loader,
        mc_version=mc_version,
        loader_version=None,
        java_path=record.get("java_path"),
        auto_download_java=True,
        progress_cb=_lcb,
    )

    cp = detect_crossplay_state(server_dir, loader, record)
    if cp.get("enabled"):
        if progress_cb:
            progress_cb(82.0, "Refreshing GeyserMC + Floodgate crossplay addons...")
        await install_crossplay_addons(
            server_dir=server_dir,
            loader=loader,
            mc_version=mc_version,
            bedrock_port=int(cp.get("bedrock_port") or 19132),
        )

    return res
