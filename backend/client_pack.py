from __future__ import annotations

import asyncio
import json
import re
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from .config import EXPORTS_DIR, USER_AGENT, ensure_dirs, safe_resolve_child
from .loaders import list_loader_builds
from .mod_manager import (
    MODRINTH_API,
    _file_sha1,
    get_content_folder,
    list_installed_mods,
)
from .security import validate_download_url

# Well-known Paper/Spigot plugins that have companion Java client mods on Modrinth
KNOWN_PLUGIN_CLIENT_SLUGS: dict[str, str] = {
    "voicechat": "simple-voice-chat",
    "simplevoicechat": "simple-voice-chat",
    "emotecraft": "emotecraft",
    "plasmovoice": "plasmo-voice",
    "pv": "plasmo-voice",
    "simplevoicechat-enhancedgroups": "enhanced-groups",
    "figuraserver": "figura",
    "distant-horizons": "distanthorizons",
    "distanthorizons": "distanthorizons",
    "vivecraft": "vivecraft",
}

CLIENT_LOADERS = ("fabric", "neoforge", "forge")


def _norm_key(val: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (val or "").lower())


def default_client_loader_for(server_loader: str) -> str:
    if server_loader in CLIENT_LOADERS:
        return server_loader
    return "fabric"


async def _resolve_client_loader_dependency(
    client_loader: str, mc_version: str
) -> tuple[str, str]:
    """Return (mrpack_dep_key, version_str) for Fabric / Forge / NeoForge."""
    key_map = {
        "fabric": "fabric-loader",
        "forge": "forge",
        "neoforge": "neoforge",
    }
    dep_key = key_map.get(client_loader, "fabric-loader")
    try:
        builds = await list_loader_builds(client_loader, mc_version)
        if builds:
            rec = next((b for b in builds if b.get("recommended")), builds[0])
            ver = str(rec.get("id") or "").strip()
            if ver:
                return dep_key, ver
    except Exception:
        pass
    # Safe fallback loader versions if upstream metadata is temporarily unavailable
    fallback = {
        "fabric-loader": "0.16.10",
        "forge": "47.3.0",
        "neoforge": "21.1.72",
    }
    return dep_key, fallback[dep_key]


async def analyze_client_pack(
    server_dir: Path,
    server_name: str,
    server_loader: str,
    mc_version: str,
    client_loader: str | None = None,
) -> dict[str, Any]:
    """Scan installed mods/plugins and resolve matching client-side Modrinth mods for friends."""
    target_loader = (
        client_loader
        if client_loader in CLIENT_LOADERS
        else default_client_loader_for(server_loader)
    )
    items = await asyncio.to_thread(list_installed_mods, server_dir, server_loader)
    enabled_items = [m for m in items if m.get("enabled")]
    content_dir = get_content_folder(server_dir, server_loader)

    # Compute SHA-1 for every enabled .jar
    hash_to_mod: dict[str, dict[str, Any]] = {}
    mod_hashes: dict[str, str] = {}
    for m in enabled_items:
        jar_path = content_dir / m["filename"]
        if jar_path.is_file():
            sha1 = await asyncio.to_thread(_file_sha1, jar_path)
            hash_to_mod[sha1] = m
            mod_hashes[m["filename"]] = sha1

    headers = {"User-Agent": USER_AGENT}
    matched_version_by_hash: dict[str, dict[str, Any]] = {}
    projects_by_id: dict[str, dict[str, Any]] = {}

    async with httpx.AsyncClient(timeout=25.0, headers=headers) as client:
        # 1. Batch SHA-1 lookup on Modrinth
        all_hashes = list(hash_to_mod.keys())
        for i in range(0, len(all_hashes), 100):
            batch = all_hashes[i : i + 100]
            try:
                resp = await client.post(
                    f"{MODRINTH_API}/version_files",
                    json={"hashes": batch, "algorithm": "sha1"},
                )
                if resp.status_code == 200:
                    matched_version_by_hash.update(resp.json())
            except Exception:
                pass

        # 2. Fetch Modrinth project metadata for all matched project IDs + known plugin slugs
        project_ids: set[str] = {
            str(v.get("project_id"))
            for v in matched_version_by_hash.values()
            if v.get("project_id")
        }
        fallback_slug_by_file: dict[str, str] = {}
        for m in enabled_items:
            h = mod_hashes.get(m["filename"], "")
            if h in matched_version_by_hash:
                continue
            for cand in (m.get("mod_id") or "", m.get("name") or "", Path(m["display_filename"]).stem):
                slug = KNOWN_PLUGIN_CLIENT_SLUGS.get(_norm_key(cand))
                if slug:
                    fallback_slug_by_file[m["filename"]] = slug
                    project_ids.add(slug)
                    break

        if project_ids:
            pid_list = list(project_ids)
            for i in range(0, len(pid_list), 100):
                batch = pid_list[i : i + 100]
                try:
                    pr = await client.get(
                        f"{MODRINTH_API}/projects",
                        params={"ids": json.dumps(batch)},
                    )
                    if pr.status_code == 200:
                        for proj in pr.json():
                            projects_by_id[str(proj["id"])] = proj
                            if proj.get("slug"):
                                projects_by_id[str(proj["slug"]).lower()] = proj
                except Exception:
                    pass

        # 3. Classify each enabled jar: included (needs client), skipped (server-only), or manual
        included_mods: list[dict[str, Any]] = []
        skipped_server_only: list[dict[str, Any]] = []
        manual_mods: list[dict[str, Any]] = []
        seen_project_ids: set[str] = set()

        async def _find_client_version(pid: str) -> dict[str, Any] | None:
            for params in (
                {"loaders": json.dumps([target_loader]), "game_versions": json.dumps([mc_version])},
                {"loaders": json.dumps([target_loader])},
            ):
                try:
                    vr = await client.get(f"{MODRINTH_API}/project/{pid}/version", params=params)
                    if vr.status_code == 200:
                        vlist = vr.json()
                        if vlist:
                            return vlist[0]
                except Exception:
                    continue
            return None

        for m in enabled_items:
            fname = m["filename"]
            sha1 = mod_hashes.get(fname, "")
            vinfo = matched_version_by_hash.get(sha1)
            proj: dict[str, Any] | None = None
            if vinfo and vinfo.get("project_id"):
                proj = projects_by_id.get(str(vinfo["project_id"]))
            elif fname in fallback_slug_by_file:
                proj = projects_by_id.get(fallback_slug_by_file[fname].lower())

            if proj:
                pid = str(proj["id"])
                client_side = str(proj.get("client_side") or "unknown").lower()
                server_side = str(proj.get("server_side") or "unknown").lower()

                if client_side == "unsupported":
                    skipped_server_only.append(
                        {
                            "name": proj.get("title") or m["name"],
                            "filename": m["display_filename"],
                            "reason": "Server-only (players need nothing installed)",
                        }
                    )
                    continue

                if pid in seen_project_ids:
                    continue
                seen_project_ids.add(pid)

                # If server already uses the exact same loader and matched version has a primary file, reuse it!
                chosen_ver: dict[str, Any] | None = None
                if (
                    vinfo
                    and target_loader in [str(x).lower() for x in (vinfo.get("loaders") or [])]
                    and (not mc_version or mc_version in (vinfo.get("game_versions") or []))
                ):
                    chosen_ver = vinfo
                else:
                    chosen_ver = await _find_client_version(pid)

                if chosen_ver:
                    files = chosen_ver.get("files") or []
                    primary = next((f for f in files if f.get("primary")), files[0] if files else None)
                    if primary and primary.get("url"):
                        included_mods.append(
                            {
                                "project_id": pid,
                                "slug": proj.get("slug", pid),
                                "name": proj.get("title") or m["name"],
                                "icon_url": proj.get("icon_url"),
                                "client_side": client_side,
                                "server_side": server_side,
                                "version_number": chosen_ver.get("version_number") or m.get("version", ""),
                                "filename": Path(primary["filename"]).name,
                                "url": primary["url"],
                                "hashes": primary.get("hashes") or {},
                                "size_bytes": int(primary.get("size") or 0),
                                "project_url": f"https://modrinth.com/{proj.get('project_type', 'mod')}/{proj.get('slug', pid)}",
                                "game_versions": chosen_ver.get("game_versions") or [],
                                "exact_mc_match": mc_version in (chosen_ver.get("game_versions") or []),
                            }
                        )
                        continue

                manual_mods.append(
                    {
                        "name": proj.get("title") or m["name"],
                        "filename": m["display_filename"],
                        "reason": f"No {target_loader.title()} client build found on Modrinth for MC {mc_version}",
                        "project_url": f"https://modrinth.com/{proj.get('project_type', 'mod')}/{proj.get('slug', pid)}",
                        "can_bundle_override": server_loader == target_loader,
                    }
                )
            else:
                if m.get("environment") == "server_only" or server_loader in ("paper", "crossplay"):
                    skipped_server_only.append(
                        {
                            "name": m["name"],
                            "filename": m["display_filename"],
                            "reason": "Server plugin (no client mod required)",
                        }
                    )
                else:
                    manual_mods.append(
                        {
                            "name": m["name"],
                            "filename": m["display_filename"],
                            "reason": "Not matched on Modrinth (custom or CurseForge mod)",
                            "project_url": None,
                            "can_bundle_override": server_loader == target_loader,
                        }
                    )

    dep_key, loader_ver = await _resolve_client_loader_dependency(target_loader, mc_version)

    # Build a ready-to-send Discord/Messenger Friend Setup Guide
    lines = [
        f"🎮 **{server_name} — Friend Client Mods (MC {mc_version} · {target_loader.title()})**",
        "",
    ]
    if included_mods:
        lines.append("**Install these client mods (or import the `.mrpack` in Modrinth App / Prism / SKlauncher):**")
        for im in included_mods:
            lines.append(f"- {im['name']} ({im['version_number']}): {im['project_url']}")
    else:
        lines.append("No extra client mods required — you can join with standard Vanilla Minecraft!")
    if manual_mods:
        lines.append("")
        lines.append("**Manual mods:**")
        for mm in manual_mods:
            suffix = f" ({mm['project_url']})" if mm.get("project_url") else ""
            lines.append(f"- {mm['name']} [{mm['filename']}]{suffix}")
    share_text = "\n".join(lines)

    return {
        "server_name": server_name,
        "server_loader": server_loader,
        "mc_version": mc_version,
        "client_loader": target_loader,
        "loader_dependency_key": dep_key,
        "loader_version": loader_ver,
        "included_mods": included_mods,
        "skipped_server_only": skipped_server_only,
        "manual_mods": manual_mods,
        "share_text": share_text,
    }


async def build_client_mrpack(
    server_id: str,
    server_dir: Path,
    server_name: str,
    server_loader: str,
    mc_version: str,
    client_loader: str | None = None,
    include_custom_overrides: bool = False,
) -> dict[str, Any]:
    """Generate a Modrinth-compliant .mrpack file for friends to import in 1 click."""
    ensure_dirs()
    analysis = await analyze_client_pack(
        server_dir=server_dir,
        server_name=server_name,
        server_loader=server_loader,
        mc_version=mc_version,
        client_loader=client_loader,
    )

    files_entries: list[dict[str, Any]] = []
    for im in analysis["included_mods"]:
        safe_url = validate_download_url(str(im["url"]))
        hashes = {}
        if im["hashes"].get("sha1"):
            hashes["sha1"] = im["hashes"]["sha1"]
        if im["hashes"].get("sha512"):
            hashes["sha512"] = im["hashes"]["sha512"]
        files_entries.append(
            {
                "path": f"mods/{im['filename']}",
                "hashes": hashes,
                "env": {
                    "client": "required" if im["client_side"] == "required" else "optional",
                    "server": im["server_side"] if im["server_side"] in ("required", "optional", "unsupported") else "optional",
                },
                "downloads": [safe_url],
                "fileSize": int(im["size_bytes"] or 0),
            }
        )

    mrpack_index = {
        "formatVersion": 1,
        "game": "minecraft",
        "versionId": datetime.now(timezone.utc).strftime("%Y.%m.%d-%H%M"),
        "name": f"{server_name} (Friend Client Pack)",
        "summary": (
            f"Client modpack for {server_name} (MC {mc_version} · {analysis['client_loader'].title()}). "
            "Generated by ALauncher."
        ),
        "files": files_entries,
        "dependencies": {
            "minecraft": mc_version,
            analysis["loader_dependency_key"]: analysis["loader_version"],
        },
    }

    safe_mc = re.sub(r"[^A-Za-z0-9._-]+", "", mc_version) or "mc"
    filename = f"{server_id}_client_{analysis['client_loader']}_{safe_mc}.mrpack"
    dest_path = safe_resolve_child(EXPORTS_DIR, filename)
    content_dir = get_content_folder(server_dir, server_loader)

    def _write_archive() -> tuple[int, int]:
        bundled_overrides = 0
        with zipfile.ZipFile(dest_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("modrinth.index.json", json.dumps(mrpack_index, indent=2))
            if include_custom_overrides and server_loader == analysis["client_loader"]:
                for mm in analysis["manual_mods"]:
                    src_jar = content_dir / mm["filename"]
                    if src_jar.is_file():
                        zf.write(src_jar, arcname=f"overrides/mods/{src_jar.name}")
                        bundled_overrides += 1
        return dest_path.stat().st_size, bundled_overrides

    size_bytes, bundled_overrides = await asyncio.to_thread(_write_archive)

    return {
        "filename": filename,
        "size_bytes": size_bytes,
        "download_url": f"/api/servers/{server_id}/client-pack/download/{filename}",
        "included_count": len(files_entries),
        "bundled_overrides": bundled_overrides,
        "skipped_count": len(analysis["skipped_server_only"]),
        "manual_count": len(analysis["manual_mods"]),
        "share_text": analysis["share_text"],
    }
