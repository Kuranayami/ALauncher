from __future__ import annotations

import asyncio
import hashlib
import json
import re
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import httpx
import tomlkit
import yaml

from .config import USER_AGENT, load_settings, safe_resolve_child
from .security import (
    MAX_ARCHIVE_FILES,
    MAX_MODPACK_UNCOMPRESSED_BYTES,
    safe_extract_zip_member,
    validate_download_url,
    validate_url_segment,
    verify_file_hash,
)

MODRINTH_API = "https://api.modrinth.com/v2"
CURSEFORGE_API = "https://api.curseforge.com/v1"
CURSEFORGE_MINECRAFT_GAME_ID = 432
CURSEFORGE_CLASS_MODS = 6
CURSEFORGE_CLASS_MODPACKS = 4471
CURSEFORGE_CLASS_PLUGINS = 5
CURSEFORGE_CLASS_WORLDS = 17
CURSEFORGE_CLASS_DATAPACKS = 6945

CURSEFORGE_LOADER_MAP = {
    "forge": 1,
    "fabric": 4,
    "quilt": 5,
    "neoforge": 6,
}

SIDES_CACHE_FILE = ".alauncher_mod_sides.json"

# Curated strictly client-only mod IDs (normalized: lowercase, alphanumeric/underscore/hyphen)
# Deliberately excludes dual-side mods (Lithium, FerriteCore, AppleSkin, JEI/REI, SimpleVoiceChat, etc.)
KNOWN_CLIENT_ONLY_IDS: set[str] = {
    # Rendering, Shaders, Culling
    "sodium",
    "iris",
    "oculus",
    "rubidium",
    "embeddium",
    "xenon",
    "indium",
    "optifine",
    "optifabric",
    "canvas",
    "nvidium",
    "vulkanmod",
    "bobby",
    "immediatelyfast",
    "entityculling",
    "moreculling",
    "cullleaves",
    "culllessleaves",
    "continuity",
    "citresewn",
    "animatica",
    "cem",
    "entity_model_features",
    "entity_texture_features",
    "etf",
    "emf",
    "freshanimations",
    "lambdynlights",
    "ryoamiclights",
    "dynamiclights",
    "sodiumdynamiclights",
    "reeses_sodium_options",
    "reeses-sodium-options",
    "sodium_extra",
    "sodium-extra",
    "sodiumextra",
    "sodiumoptionsapi",
    "sodiumleafculling",
    "embeddiumplus",
    "embeddium_extra",
    "rubidium_extra",
    "textrues_embeddium_options",
    "betterclouds",
    "visuality",
    "fallingleaves",
    "falling_leaves",
    "particular",
    "subtle_effects",
    "make_bubbles_pop",
    "wakes",
    "effective",
    "explosiveenhancement",
    "enhancedblockentities",
    "ebe",
    "exordium",
    "fadeless",
    "modelgapfix",
    "modelfix",
    # Menus, HUD, UI, Tooltips, Controls
    "modmenu",
    "catalogue",
    "fancymenu",
    "drippyloadingscreen",
    "konkrete",
    "melody",
    "packmenu",
    "mainmenucredits",
    "betterf3",
    "better_f3",
    "advancementplaques",
    "legendarytooltips",
    "equipmentcompare",
    "itemborders",
    "prism",
    "iceberg",
    "chat_heads",
    "chatheads",
    "emojitype",
    "blur",
    "betterloadingscreen",
    "loadingbackgrounds",
    "darkloadingscreen",
    "detailab",
    "detailarmorbar",
    "armorchroma",
    "raised",
    "statuseffectbars",
    "controlling",
    "mousetweaks",
    "inventoryprofilesnext",
    "libipn",
    "itemscroller",
    "litematica",
    "minihud",
    "tweakeroo",
    "malilib",
    "voxelmap",
    "toastcontrol",
    "cleanview",
    "borderlessmining",
    "cubes-without-borders",
    "cubes_without_borders",
    "fullscreenwindowed",
    "dynamicfps",
    "dynamic_fps",
    "fpsreducer",
    "fpsdisplay",
    "betterpingdisplay",
    "neat",
    "highlighter",
    "pickuptip",
    "pickupnotifier",
    "inventoryhud",
    "customcrosshairmod",
    "advancementinfo",
    # Camera, Zoom, Animations, Audio, Client Cosmetics
    "zoomify",
    "ok_zoomer",
    "okzoomer",
    "wi_zoom",
    "wizoom",
    "logical_zoom",
    "firstperson",
    "firstpersonmod",
    "skinlayers3d",
    "3dskinlayers",
    "notenoughanimations",
    "eatinganimation",
    "eatinganimationid",
    "cameraoverhaul",
    "betterthirdperson",
    "shoulder_surfing",
    "shouldersurfing",
    "freecam",
    "replaymod",
    "flashback",
    "ambientsounds",
    "presencefootsteps",
    "sound_physics_remastered",
    "soundphysics",
    "extrasounds",
    "dripsounds",
    "waveycapes",
    "capes",
    "ears",
    "essential",
    "worldhost",
    "world-host",
    "e4mc",
    "e4mc_minecraft",
    "sodiumoptionsmodcompat",
    "cullclouds",
    "bettergrass",
    "lambdabettergrass",
    "polytone",
    "colormatic",
    "optigui",
    "fabricskyboxes",
    "fsb_interop",
    "fsb-interop",
    "puzzle",
    "morechathistory",
    "chatpatches",
    "resourcify",
    "respackopts",
    "controlify",
    "midnightcontrols",
    "controllable",
    "lambdacontrols",
    "irisflw",
    "chlorine",
    "magnesium",
    "halogen",
    "reforgium",
    "textrues_rubidium_options",
    "magnesium_extras",
    "rubidium_extras",
    "zume",
    "auudio",
    "loadmyresources",
    "betteranimationscollection",
    "configured",
    "fabrishot",
    "screenshot_viewer",
    "language_reload",
    "languagereload",
    "fastquit",
    "no_telemetry",
    "notelemetry",
    "custom-entity-models",
    "customentitymodels",
    "entitytexturefeatures",
    "entitymodelfeatures",
    "sodium-options-api",
    "sodium-leaf-culling",
    "better-clouds",
    "falling-leaves",
    "sound-physics-remastered",
    "presence-footsteps",
    "ambient-sounds",
    "shoulder-surfing",
    "skin-layers-3d",
    "not-enough-animations",
    "dynamic-fps",
    "mouse-tweaks",
    "better-f3",
    "chat-heads",
    "mod-menu",
}

# Strictly client-only dependency IDs: if a mod requires any of these, it cannot run on a dedicated server
STRICT_CLIENT_DEPENDS: set[str] = {
    "sodium",
    "iris",
    "oculus",
    "indium",
    "embeddium",
    "rubidium",
    "optifine",
    "optifabric",
    "modmenu",
    "malilib",
    "fancymenu",
    "konkrete",
    "iceberg",
    "catalogue",
    "fabric-key-binding-api-v1",
    "fabric-screen-api-v1",
    "fabric-rendering-v1",
    "fabric-rendering-fluids-v1",
    "fabric-renderer-api-v1",
    "fabric-renderer-indigo",
    "fabric-model-loading-api-v1",
    "fabric-textures-v0",
    "fabric-particles-v1",
    "fabric-client-gametest-api-v1",
}

# Non-mod client-only files/folders bundled inside modpacks that servers never need
CLIENT_ONLY_PACK_PREFIXES: tuple[str, ...] = (
    "resourcepacks/",
    "shaderpacks/",
)
CLIENT_ONLY_PACK_FILES: set[str] = {
    "options.txt",
    "optionsof.txt",
    "optionsshaders.txt",
    "servers.dat",
    "realms_persistence.json",
}

MODRINTH_CDN_PROJECT_RE = re.compile(r"cdn\.modrinth\.com/data/([A-Za-z0-9]+)/", re.IGNORECASE)

KNOWN_CLIENT_FILENAME_TOKENS: tuple[str, ...] = (
    "sodium-",
    "sodium_",
    "iris-",
    "oculus-",
    "rubidium-",
    "embeddium-",
    "optifine",
    "optifabric",
    "indium-",
    "modmenu-",
    "entityculling",
    "immediatelyfast",
    "continuity-",
    "lambdynamiclights",
    "reeses_sodium",
    "reeses-sodium",
    "sodium-extra",
    "zoomify-",
    "betterf3-",
    "fancymenu",
    "drippyloadingscreen",
    "ambientsounds",
    "presencefootsteps",
    "sound-physics",
    "sound_physics",
    "3dskinlayers",
    "notenoughanimations",
    "firstperson-",
    "dynamic-fps",
    "dynamic_fps",
    "mousetweaks",
    "controlling-",
    "chat_heads",
    "chatheads",
    "replaymod",
    "litematica",
    "minihud",
    "tweakeroo",
    "malilib",
    "essential_",
    "e4mc-",
    "entity_model_features",
    "entity_texture_features",
    "enhancedblockentities",
    "betterclouds",
    "visuality-",
    "fallingleaves",
    "legendarytooltips",
    "advancementplaques",
    "waveycapes",
    "fabricskyboxes",
    "fsb-interop",
    "optigui-",
    "polytone-",
    "colormatic-",
    "lambdabettergrass",
    "bettergrass",
    "moreculling",
    "cullleaves",
    "cullclouds",
    "controlify-",
    "midnightcontrols",
    "controllable-",
    "resourcify-",
    "respackopts-",
    "morechathistory",
    "chatpatches",
    "fabrishot-",
    "fastquit-",
    "language-reload",
    "languagereload",
    "configured-",
    "catalogue-",
    "irisflw-",
    "betteranimationscollection",
    "auudio_",
    "loadmyresources",
)

KNOWN_SERVER_ONLY_IDS: set[str] = {
    "chunky",
    "luckperms",
    "ledger",
    "spark",
    "flan",
    "ftbbackups2",
    "simplebackups",
    "tabtps",
    "servercore",
    "krypton",
    "alternate-current",
    "alternate_current",
    "c2me",
    "scalablelux",
    "noisium",
    "vmp",
    "carpet",
    "servux",
    "styledchat",
    "styledplayerlist",
    "banhammer",
    "bluemap",
    "dynmap",
    "squaremap",
    "discordsrv",
    "dcintegration",
    "chunkpregenerator",
    "geyser",
    "geyser-fabric",
    "geyser-neoforge",
    "geyser-spigot",
    "geyser_fabric",
    "geyser_neoforge",
    "floodgate",
    "floodgate-fabric",
    "floodgate-neoforge",
    "viaversion",
    "viabackwards",
}


def get_content_folder(server_dir: Path, loader: str) -> Path:
    folder = server_dir / ("plugins" if loader in ("paper", "crossplay") else "mods")
    folder.mkdir(parents=True, exist_ok=True)
    return folder


def _normalize_id(val: str | None) -> str:
    if not val:
        return ""
    return re.sub(r"[^a-z0-9_-]", "", val.lower())


def _filename_looks_client_only(filename: str) -> str | None:
    low = Path(filename).name.lower()
    for tok in KNOWN_CLIENT_FILENAME_TOKENS:
        if tok in low:
            return f"Known client-only mod ({tok.rstrip('-_')})"
    return None


def _is_client_only_pack_asset(rel_path: str) -> bool:
    norm = rel_path.replace("\\", "/").lstrip("./").lower()
    if norm in CLIENT_ONLY_PACK_FILES:
        return True
    return any(norm.startswith(prefix) for prefix in CLIENT_ONLY_PACK_PREFIXES)


async def _lookup_modrinth_client_only_entries(
    client: httpx.AsyncClient,
    sha1_hashes: list[str],
    project_ids: list[str],
) -> tuple[set[str], set[str], dict[str, dict[str, Any]]]:
    """Batch-check SHA-1 hashes and Modrinth project IDs to find server_side=unsupported mods before download."""
    hash_to_project: dict[str, str] = {}
    unique_hashes = sorted({h.lower() for h in sha1_hashes if h})
    for i in range(0, len(unique_hashes), 100):
        batch = unique_hashes[i : i + 100]
        try:
            resp = await client.post(
                f"{MODRINTH_API}/version_files",
                json={"hashes": batch, "algorithm": "sha1"},
            )
            if resp.status_code == 200:
                for h, ver_obj in resp.json().items():
                    if isinstance(ver_obj, dict) and ver_obj.get("project_id"):
                        hash_to_project[h.lower()] = str(ver_obj["project_id"])
        except Exception:
            continue

    all_pids = sorted({*project_ids, *hash_to_project.values()})
    proj_map: dict[str, dict[str, Any]] = {}
    for i in range(0, len(all_pids), 100):
        batch_ids = all_pids[i : i + 100]
        try:
            resp = await client.get(
                f"{MODRINTH_API}/projects",
                params={"ids": json.dumps(batch_ids)},
            )
            if resp.status_code == 200:
                for proj in resp.json():
                    if isinstance(proj, dict) and proj.get("id"):
                        proj_map[str(proj["id"])] = proj
        except Exception:
            continue

    client_only_pids: set[str] = set()
    client_only_hashes: set[str] = set()
    cache_entries: dict[str, dict[str, Any]] = {}

    for pid, proj in proj_map.items():
        env, _ = _classify_modrinth_sides(proj.get("client_side"), proj.get("server_side"))
        if env == "client_only":
            client_only_pids.add(pid)

    for h, pid in hash_to_project.items():
        proj = proj_map.get(pid)
        if not proj:
            continue
        env, reason = _classify_modrinth_sides(proj.get("client_side"), proj.get("server_side"))
        cache_entries[h] = {
            "environment": env,
            "environment_reason": reason,
            "client_side": proj.get("client_side"),
            "server_side": proj.get("server_side"),
            "modrinth_title": proj.get("title"),
        }
        if env == "client_only":
            client_only_hashes.add(h)

    return client_only_hashes, client_only_pids, cache_entries


def _file_sha1(path: Path) -> str:
    h = hashlib.sha1()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(131072), b""):
            h.update(chunk)
    return h.hexdigest()


def _load_sides_cache(server_dir: Path) -> dict[str, dict[str, Any]]:
    p = server_dir / SIDES_CACHE_FILE
    if not p.exists():
        return {}
    try:
        data = json.loads(p.read_text(encoding="utf-8", errors="replace"))
        return data if isinstance(data, dict) else {}
    except Exception:
        return {}


def _save_sides_cache(server_dir: Path, cache: dict[str, dict[str, Any]]) -> None:
    p = server_dir / SIDES_CACHE_FILE
    try:
        p.write_text(json.dumps(cache, indent=2), encoding="utf-8")
    except Exception:
        pass


def _classify_modrinth_sides(client_side: str | None, server_side: str | None) -> tuple[str, str]:
    c = (client_side or "").lower()
    s = (server_side or "").lower()
    if s == "unsupported":
        return "client_only", "Modrinth: server_side=unsupported (client-only)"
    if c == "unsupported" and s in ("required", "optional"):
        return "server_only", f"Modrinth: client_side=unsupported, server_side={s}"
    if s in ("required", "optional"):
        return "both", f"Modrinth: server_side={s}, client_side={c or 'unknown'}"
    return "unknown", ""


# ---------------------------------------------------------------------------
# Local Mod / Plugin .jar Metadata & Environment Inspector
# ---------------------------------------------------------------------------

def _inspect_jar_metadata(
    jar_path: Path,
    sides_cache: dict[str, dict[str, Any]] | None = None,
) -> dict[str, Any]:
    enabled = not jar_path.name.endswith(".disabled")
    base_name = jar_path.name[:-9] if not enabled else jar_path.name
    st = jar_path.stat()

    try:
        sha1 = _file_sha1(jar_path)
    except Exception:
        sha1 = ""

    meta: dict[str, Any] = {
        "filename": jar_path.name,
        "display_filename": base_name,
        "name": base_name[:-4] if base_name.lower().endswith(".jar") else base_name,
        "mod_id": None,
        "version": "unknown",
        "description": "",
        "authors": [],
        "loader": "unknown",
        "enabled": enabled,
        "size_bytes": st.st_size,
        "modified_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
        "environment": "unknown",  # client_only | server_only | both | unknown
        "environment_reason": "",
        "sha1": sha1,
    }

    try:
        with zipfile.ZipFile(jar_path, "r") as zf:
            names = set(zf.namelist())

            # 1. Fabric (fabric.mod.json)
            if "fabric.mod.json" in names:
                raw = zf.read("fabric.mod.json").decode("utf-8", errors="replace")
                data = json.loads(raw)
                meta["loader"] = "fabric"
                meta["mod_id"] = data.get("id")
                meta["name"] = data.get("name") or meta["name"]
                meta["version"] = str(data.get("version") or meta["version"])
                meta["description"] = str(data.get("description") or "")[:240]
                authors = data.get("authors", [])
                meta["authors"] = [
                    a["name"] if isinstance(a, dict) else str(a)
                    for a in authors[:5]
                ]

                env_field = str(data.get("environment") or "*").strip().lower()
                if env_field == "client":
                    meta["environment"] = "client_only"
                    meta["environment_reason"] = "fabric.mod.json: environment=client"
                elif env_field == "server":
                    meta["environment"] = "server_only"
                    meta["environment_reason"] = "fabric.mod.json: environment=server"
                else:
                    # Check strictly client-only required dependencies (e.g. sodium, iris, fabric-rendering-v1)
                    depends = data.get("depends") or {}
                    if isinstance(depends, dict):
                        for dep_id in depends.keys():
                            norm_dep = _normalize_id(str(dep_id))
                            if norm_dep in STRICT_CLIENT_DEPENDS:
                                meta["environment"] = "client_only"
                                meta["environment_reason"] = (
                                    f"fabric.mod.json: depends on client-only mod ({dep_id})"
                                )
                                break

                if meta["environment"] == "unknown":
                    # Inspect entrypoints & mixins to detect unmarked client-only Fabric mods
                    eps = data.get("entrypoints") or {}
                    ep_keys = {k.lower() for k, v in eps.items() if v} if isinstance(eps, dict) else set()
                    client_only_keys = {
                        "client",
                        "modmenu",
                        "prelaunch",
                        "rei_client",
                        "jei_mod_plugin",
                        "emi",
                    }
                    has_common_or_server = bool(
                        ep_keys
                        & {
                            "main",
                            "server",
                            "fabric-datagen",
                            "cardinal-components",
                            "cardinal-components-entity",
                        }
                    )
                    has_common_mixin = False
                    has_client_mixin = False
                    for mx in data.get("mixins") or []:
                        mx_file = mx.get("config") if isinstance(mx, dict) else str(mx)
                        mx_env = (mx.get("environment") if isinstance(mx, dict) else None) or "*"
                        if mx_env == "client":
                            has_client_mixin = True
                            continue
                        if mx_file in names:
                            try:
                                mxd = json.loads(zf.read(mx_file).decode("utf-8", errors="replace"))
                                if mxd.get("mixins") or mxd.get("server"):
                                    has_common_mixin = True
                                if mxd.get("client"):
                                    has_client_mixin = True
                            except Exception:
                                pass

                    if (
                        ("client" in ep_keys or "modmenu" in ep_keys)
                        and not has_common_or_server
                        and not has_common_mixin
                        and ep_keys.issubset(client_only_keys)
                    ):
                        meta["environment"] = "client_only"
                        meta["environment_reason"] = "fabric.mod.json: client-only entrypoints"
                    elif (
                        not ep_keys
                        and has_client_mixin
                        and not has_common_mixin
                        and not any(n.startswith("data/") and not n.endswith("/") for n in names)
                    ):
                        meta["environment"] = "client_only"
                        meta["environment_reason"] = "fabric.mod.json: client-only mixins"

            # 2. NeoForge (META-INF/neoforge.mods.toml) or Forge (META-INF/mods.toml)
            elif "META-INF/neoforge.mods.toml" in names or "META-INF/mods.toml" in names:
                toml_path = (
                    "META-INF/neoforge.mods.toml"
                    if "META-INF/neoforge.mods.toml" in names
                    else "META-INF/mods.toml"
                )
                ldr = "neoforge" if "neoforge" in toml_path else "forge"
                raw = zf.read(toml_path).decode("utf-8", errors="replace")
                parsed = tomlkit.parse(raw)
                mods_list = parsed.get("mods", [])
                mod_id = None
                if mods_list:
                    first = mods_list[0]
                    meta["loader"] = ldr
                    mod_id = str(first.get("modId", "")) or None
                    meta["mod_id"] = mod_id
                    meta["name"] = str(first.get("displayName", "")) or meta["name"]
                    ver = str(first.get("version", ""))
                    if "${file.jarVersion}" in ver and "META-INF/MANIFEST.MF" in names:
                        mf = zf.read("META-INF/MANIFEST.MF").decode("utf-8", errors="replace")
                        m = re.search(r"Implementation-Version:\s*(.+)", mf)
                        if m:
                            ver = m.group(1).strip()
                    meta["version"] = ver or meta["version"]
                    meta["description"] = str(first.get("description", "")).strip()[:240]
                    auth = first.get("authors")
                    if isinstance(auth, str) and auth.strip():
                        meta["authors"] = [a.strip() for a in auth.split(",")[:5]]
                    elif isinstance(auth, list):
                        meta["authors"] = [str(a) for a in auth[:5]]

                # Explicit clientSideOnly=true in Forge/NeoForge TOML
                if parsed.get("clientSideOnly") is True:
                    meta["environment"] = "client_only"
                    meta["environment_reason"] = f"{toml_path}: clientSideOnly=true"
                elif mod_id and isinstance(parsed.get("dependencies"), dict):
                    dep_entries = parsed["dependencies"].get(mod_id, [])
                    sides = {
                        str(d.get("side", "BOTH")).upper()
                        for d in dep_entries
                        if isinstance(d, dict) and d.get("side")
                    }
                    if sides == {"CLIENT"}:
                        meta["environment"] = "client_only"
                        meta["environment_reason"] = f"{toml_path}: CLIENT-only dependencies"
                    elif sides == {"SERVER"}:
                        meta["environment"] = "server_only"
                        meta["environment_reason"] = f"{toml_path}: SERVER-only dependencies"
                    else:
                        # Check required dependencies on strictly client-only mods (e.g. embeddium, oculus)
                        for d in dep_entries:
                            if not isinstance(d, dict):
                                continue
                            is_req = d.get("mandatory") is True or str(d.get("type", "")).lower() == "required"
                            dep_side = str(d.get("side", "BOTH")).upper()
                            dep_id = _normalize_id(str(d.get("modId") or ""))
                            if is_req and dep_side != "SERVER" and dep_id in STRICT_CLIENT_DEPENDS:
                                meta["environment"] = "client_only"
                                meta["environment_reason"] = (
                                    f"{toml_path}: requires client-only mod ({d.get('modId')})"
                                )
                                break

            # 3. Paper / Spigot / Bukkit plugin
            elif "paper-plugin.yml" in names or "plugin.yml" in names:
                yml_path = "paper-plugin.yml" if "paper-plugin.yml" in names else "plugin.yml"
                raw = zf.read(yml_path).decode("utf-8", errors="replace")
                data = yaml.safe_load(raw) or {}
                if isinstance(data, dict):
                    meta["loader"] = "paper"
                    meta["name"] = str(data.get("name") or meta["name"])
                    meta["mod_id"] = str(data.get("name") or "").lower() or None
                    meta["version"] = str(data.get("version") or meta["version"])
                    meta["description"] = str(data.get("description") or "")[:240]
                    if data.get("authors"):
                        meta["authors"] = [str(a) for a in list(data["authors"])[:5]]
                    elif data.get("author"):
                        meta["authors"] = [str(data["author"])]
                meta["environment"] = "server_only"
                meta["environment_reason"] = "Server plugin"

            # 4. Legacy Forge (mcmod.info)
            elif "mcmod.info" in names:
                raw = zf.read("mcmod.info").decode("utf-8", errors="replace")
                data = json.loads(raw)
                items = data if isinstance(data, list) else data.get("modList", [])
                if items:
                    first = items[0]
                    meta["loader"] = "forge"
                    meta["mod_id"] = first.get("modid")
                    meta["name"] = first.get("name") or meta["name"]
                    meta["version"] = str(first.get("version") or meta["version"])
                    meta["description"] = str(first.get("description") or "")[:240]
                    meta["authors"] = [str(a) for a in (first.get("authorList") or [])[:5]]
    except Exception:
        pass

    # Layer 2: Curated known client-only / server-only mod IDs & filenames (when manifest was neutral)
    if meta["environment"] == "unknown":
        norm_id = _normalize_id(meta.get("mod_id"))
        if norm_id in KNOWN_CLIENT_ONLY_IDS:
            meta["environment"] = "client_only"
            meta["environment_reason"] = f"Known client-only mod ({norm_id})"
        elif norm_id in KNOWN_SERVER_ONLY_IDS:
            meta["environment"] = "server_only"
            meta["environment_reason"] = f"Known server-side mod ({norm_id})"
        else:
            fname_reason = _filename_looks_client_only(base_name)
            if fname_reason:
                meta["environment"] = "client_only"
                meta["environment_reason"] = fname_reason

    # Layer 3: Modrinth cached SHA1 database verification (authoritative override if present!)
    if sides_cache and sha1 and sha1 in sides_cache:
        cached = sides_cache[sha1]
        c_env = cached.get("environment")
        if c_env in ("client_only", "server_only", "both"):
            # If local manifest explicitly said client_only, keep client_only; otherwise trust Modrinth
            if meta["environment"] != "client_only" or c_env == "client_only":
                meta["environment"] = c_env
                meta["environment_reason"] = cached.get("environment_reason") or meta["environment_reason"]

    # Default remaining non-flagged mods with valid metadata to "both" if not client/server only
    if meta["environment"] == "unknown" and meta["loader"] in ("fabric", "forge", "neoforge"):
        meta["environment"] = "both"
        meta["environment_reason"] = meta["environment_reason"] or "Universal / server-compatible"

    return meta


def list_installed_mods(server_dir: Path, loader: str) -> list[dict[str, Any]]:
    folder = get_content_folder(server_dir, loader)
    sides_cache = _load_sides_cache(server_dir)
    items: list[dict[str, Any]] = []
    for path in sorted(folder.iterdir(), key=lambda p: p.name.lower()):
        if not path.is_file():
            continue
        low = path.name.lower()
        if low.endswith(".jar") or low.endswith(".jar.disabled"):
            items.append(_inspect_jar_metadata(path, sides_cache=sides_cache))
    return items


async def scan_mods_with_modrinth(
    server_dir: Path,
    loader: str,
    auto_disable_client: bool = False,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Batch-verify installed .jar SHA1 hashes against Modrinth to catch client-only mods accurately."""
    folder = get_content_folder(server_dir, loader)
    sides_cache = _load_sides_cache(server_dir)
    items = await asyncio.to_thread(list_installed_mods, server_dir, loader)

    hashes = [m["sha1"] for m in items if m.get("sha1") and m["sha1"] not in sides_cache]
    matched_count = 0

    if hashes:
        if progress_cb:
            progress_cb(20.0, f"Checking {len(hashes)} mod hashes against Modrinth...")
        headers = {"User-Agent": USER_AGENT}
        async with httpx.AsyncClient(timeout=30.0, headers=headers) as client:
            hash_to_project: dict[str, str] = {}
            for i in range(0, len(hashes), 100):
                batch = hashes[i : i + 100]
                try:
                    resp = await client.post(
                        f"{MODRINTH_API}/version_files",
                        json={"hashes": batch, "algorithm": "sha1"},
                    )
                    if resp.status_code == 200:
                        data = resp.json()
                        for h, ver_obj in data.items():
                            if isinstance(ver_obj, dict) and ver_obj.get("project_id"):
                                hash_to_project[h] = ver_obj["project_id"]
                except Exception:
                    continue

            proj_ids = sorted(set(hash_to_project.values()))
            proj_map: dict[str, dict[str, Any]] = {}
            if proj_ids:
                if progress_cb:
                    progress_cb(60.0, f"Loading side compatibility for {len(proj_ids)} Modrinth projects...")
                for i in range(0, len(proj_ids), 100):
                    batch_ids = proj_ids[i : i + 100]
                    try:
                        resp = await client.get(
                            f"{MODRINTH_API}/projects",
                            params={"ids": json.dumps(batch_ids)},
                        )
                        if resp.status_code == 200:
                            for proj in resp.json():
                                proj_map[proj["id"]] = proj
                    except Exception:
                        continue

            for h, pid in hash_to_project.items():
                proj = proj_map.get(pid)
                if not proj:
                    continue
                env, reason = _classify_modrinth_sides(
                    proj.get("client_side"), proj.get("server_side")
                )
                sides_cache[h] = {
                    "environment": env,
                    "environment_reason": reason,
                    "client_side": proj.get("client_side"),
                    "server_side": proj.get("server_side"),
                    "modrinth_title": proj.get("title"),
                }
                matched_count += 1

        _save_sides_cache(server_dir, sides_cache)

    # Re-inspect with updated cache
    updated_items = await asyncio.to_thread(list_installed_mods, server_dir, loader)
    disabled_now: list[str] = []
    if auto_disable_client:
        for mod in updated_items:
            if mod["enabled"] and mod["environment"] == "client_only":
                try:
                    toggle_mod(server_dir, loader, mod["filename"])
                    disabled_now.append(mod["name"])
                except Exception:
                    pass
        if disabled_now:
            updated_items = await asyncio.to_thread(list_installed_mods, server_dir, loader)

    client_only_items = [m for m in updated_items if m["environment"] == "client_only"]
    enabled_client_only = [m for m in client_only_items if m["enabled"]]

    return {
        "scanned_total": len(updated_items),
        "modrinth_matched": matched_count,
        "client_only_total": len(client_only_items),
        "enabled_client_only": len(enabled_client_only),
        "disabled_now": disabled_now,
        "items": updated_items,
    }


def filter_client_mods_bulk(
    server_dir: Path,
    loader: str,
    action: str = "disable",  # "disable" | "delete"
) -> dict[str, Any]:
    """Disable or delete all client-only mods in a server's mods folder."""
    items = list_installed_mods(server_dir, loader)
    affected: list[str] = []
    for mod in items:
        if mod["environment"] != "client_only":
            continue
        if action == "delete":
            try:
                delete_mod(server_dir, loader, mod["filename"])
                affected.append(mod["name"])
            except Exception:
                pass
        elif mod["enabled"]:
            try:
                toggle_mod(server_dir, loader, mod["filename"])
                affected.append(mod["name"])
            except Exception:
                pass

    return {
        "action": action,
        "affected_count": len(affected),
        "affected_names": affected,
        "items": list_installed_mods(server_dir, loader),
    }


def toggle_mod(server_dir: Path, loader: str, filename: str) -> dict[str, Any]:
    folder = get_content_folder(server_dir, loader)
    target = safe_resolve_child(folder, filename)
    if not target.exists():
        raise FileNotFoundError(f"Mod file not found: {filename}")
    if target.name.endswith(".disabled"):
        new_path = target.with_name(target.name[:-9])
    else:
        new_path = target.with_name(target.name + ".disabled")
    if new_path.exists():
        new_path.unlink()
    target.rename(new_path)
    return _inspect_jar_metadata(new_path, sides_cache=_load_sides_cache(server_dir))


def delete_mod(server_dir: Path, loader: str, filename: str) -> None:
    folder = get_content_folder(server_dir, loader)
    target = safe_resolve_child(folder, filename)
    if not target.exists():
        raise FileNotFoundError(f"Mod file not found: {filename}")
    target.unlink()


# ---------------------------------------------------------------------------
# Modrinth API v2 (Search, Versions, Direct Mod Install, .mrpack Install)
# ---------------------------------------------------------------------------

async def search_modrinth(
    query: str = "",
    project_type: str = "mod",
    loader: str | None = None,
    mc_version: str | None = None,
    sort: str = "relevance",
    server_only: bool = False,
    categories: list[str] | None = None,
    limit: int = 20,
    offset: int = 0,
) -> dict[str, Any]:
    facets: list[list[str]] = []
    if project_type in ("mod", "modpack", "plugin", "datapack"):
        facets.append([f"project_type:{project_type}"])
    elif project_type == "world":
        # Modrinth hosts world-generation datapacks (Terralith, Tectonic, Incendium, etc.)
        facets.append(["project_type:datapack"])
        facets.append(["categories:worldgen"])
    if loader and loader != "vanilla" and project_type not in ("datapack", "world"):
        if project_type == "plugin" or loader in ("paper", "crossplay"):
            facets.append(["categories:paper", "categories:spigot", "categories:bukkit", "categories:purpur"])
        else:
            facets.append([f"categories:{loader}"])
    if mc_version:
        facets.append([f"versions:{mc_version}"])
    if server_only and project_type in ("mod", "modpack"):
        facets.append(["server_side:required", "server_side:optional"])
    if categories:
        for cat in categories:
            clean_cat = cat.strip().lower()
            if clean_cat:
                facets.append([f"categories:{clean_cat}"])

    params: dict[str, Any] = {
        "query": query,
        "index": sort if sort in ("relevance", "downloads", "follows", "newest", "updated") else "relevance",
        "limit": max(1, min(50, limit)),
        "offset": max(0, offset),
    }
    if facets:
        params["facets"] = json.dumps(facets)

    async with httpx.AsyncClient(
        timeout=20.0, headers={"User-Agent": USER_AGENT}
    ) as client:
        resp = await client.get(f"{MODRINTH_API}/search", params=params)
        resp.raise_for_status()
        data = resp.json()

    raw_hits = data.get("hits", [])
    hits = []
    for h in raw_hits:
        env, _ = _classify_modrinth_sides(h.get("client_side"), h.get("server_side"))
        # Guard against stale Modrinth search facets returning server_side=unsupported items
        if server_only and project_type in ("mod", "modpack") and env == "client_only":
            continue
        gallery = h.get("gallery") or []
        banner = h.get("featured_gallery") or (gallery[0] if gallery else None)
        hits.append(
            {
                "source": "modrinth",
                "id": h["project_id"],
                "slug": h.get("slug", ""),
                "title": h.get("title", ""),
                "description": h.get("description", ""),
                "author": h.get("author", ""),
                "icon_url": h.get("icon_url"),
                "banner_url": banner,
                "downloads": h.get("downloads", 0),
                "categories": h.get("categories", []),
                "versions": h.get("versions", []),
                "project_type": h.get("project_type", project_type),
                "server_side": h.get("server_side", "unknown"),
                "client_side": h.get("client_side", "unknown"),
                "environment": env,
                "date_modified": h.get("date_modified", ""),
                "url": f"https://modrinth.com/{h.get('project_type', 'mod')}/{h.get('slug', h['project_id'])}",
            }
        )
    return {
        "hits": hits,
        "raw_count": len(raw_hits),
        "total_hits": data.get("total_hits", len(hits)),
        "offset": data.get("offset", offset),
        "limit": data.get("limit", limit),
    }


async def get_modrinth_versions(
    project_id: str,
    loader: str | None = None,
    mc_version: str | None = None,
) -> list[dict[str, Any]]:
    project_id = validate_url_segment(project_id, "project_id")
    params: dict[str, str] = {}
    if loader and loader != "vanilla":
        if loader in ("paper", "crossplay"):
            params["loaders"] = json.dumps(["paper", "spigot", "bukkit", "purpur"])
        else:
            params["loaders"] = json.dumps([loader])
    if mc_version:
        params["game_versions"] = json.dumps([mc_version])

    async with httpx.AsyncClient(
        timeout=20.0, headers={"User-Agent": USER_AGENT}
    ) as client:
        resp = await client.get(f"{MODRINTH_API}/project/{project_id}/version", params=params)
        resp.raise_for_status()
        versions = resp.json()

    if not versions and params:
        async with httpx.AsyncClient(
            timeout=20.0, headers={"User-Agent": USER_AGENT}
        ) as client:
            fallback_params = {"game_versions": params["game_versions"]} if "game_versions" in params else {}
            resp = await client.get(f"{MODRINTH_API}/project/{project_id}/version", params=fallback_params)
            if resp.status_code == 200:
                versions = resp.json()

    out = []
    for v in versions[:30]:
        files = v.get("files", [])
        primary = next((f for f in files if f.get("primary")), files[0] if files else None)
        out.append(
            {
                "id": v["id"],
                "name": v.get("name") or v.get("version_number"),
                "version_number": v.get("version_number"),
                "version_type": v.get("version_type", "release"),
                "loaders": v.get("loaders", []),
                "game_versions": v.get("game_versions", []),
                "downloads": v.get("downloads", 0),
                "date_published": v.get("date_published", ""),
                "dependencies": v.get("dependencies", []),
                "file": primary,
            }
        )
    return out


async def install_modrinth_mod(
    server_dir: Path,
    loader: str,
    mc_version: str,
    project_id: str,
    version_id: str | None = None,
    project_type: str = "mod",
    install_dependencies: bool = True,
    filter_client_mods: bool = True,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    is_datapack = project_type in ("datapack", "world")
    if is_datapack:
        from .server_properties import read_server_properties

        props, _ = read_server_properties(server_dir)
        level_name = (props.get("level-name", "world") or "world").strip()
        folder = safe_resolve_child(server_dir, f"{level_name}/datapacks")
        folder.mkdir(parents=True, exist_ok=True)
    else:
        level_name = "world"
        folder = get_content_folder(server_dir, loader)

    project_id = validate_url_segment(project_id, "project_id")
    if version_id:
        version_id = validate_url_segment(version_id, "version_id")
    headers = {"User-Agent": USER_AGENT}

    async with httpx.AsyncClient(timeout=90.0, follow_redirects=True, headers=headers) as client:
        # Fetch project side metadata upfront so we cache it immediately
        proj_env, proj_reason = "unknown", ""
        if not is_datapack:
            try:
                pr = await client.get(f"{MODRINTH_API}/project/{project_id}")
                if pr.status_code == 200:
                    pdata = pr.json()
                    proj_env, proj_reason = _classify_modrinth_sides(
                        pdata.get("client_side"), pdata.get("server_side")
                    )
            except Exception:
                pass

        if version_id:
            resp = await client.get(f"{MODRINTH_API}/version/{version_id}")
            resp.raise_for_status()
            ver = resp.json()
        else:
            query_loader = "datapack" if is_datapack else loader
            versions = await get_modrinth_versions(project_id, loader=query_loader, mc_version=mc_version)
            if not versions and is_datapack:
                versions = await get_modrinth_versions(project_id, loader="datapack", mc_version=None)
            if not versions:
                raise RuntimeError(
                    f"No compatible Modrinth version found for {query_loader} / MC {mc_version}."
                )
            resp = await client.get(f"{MODRINTH_API}/version/{versions[0]['id']}")
            resp.raise_for_status()
            ver = resp.json()

        files = ver.get("files", [])
        if is_datapack:
            primary = (
                next((f for f in files if f.get("primary") and str(f.get("filename", "")).lower().endswith(".zip")), None)
                or next((f for f in files if str(f.get("filename", "")).lower().endswith(".zip")), None)
                or next((f for f in files if f.get("primary")), files[0] if files else None)
            )
        else:
            primary = next((f for f in files if f.get("primary")), files[0] if files else None)
        if not primary:
            raise RuntimeError("Selected Modrinth version has no downloadable files.")

        filename = Path(primary["filename"]).name
        primary_url = validate_download_url(primary["url"])
        primary_hashes = primary.get("hashes") or {}
        if filename.endswith(".mrpack"):
            tmp_pack = server_dir / f".tmp_{filename}"
            if progress_cb:
                progress_cb(10.0, f"Downloading modpack {filename}...")
            async with client.stream("GET", primary_url) as dl:
                dl.raise_for_status()
                with tmp_pack.open("wb") as fh:
                    async for chunk in dl.aiter_bytes(131072):
                        fh.write(chunk)
            if primary_hashes.get("sha512"):
                await asyncio.to_thread(verify_file_hash, tmp_pack, primary_hashes["sha512"], "sha512")
            elif primary_hashes.get("sha1"):
                await asyncio.to_thread(verify_file_hash, tmp_pack, primary_hashes["sha1"], "sha1")
            try:
                return await install_mrpack_file(
                    server_dir,
                    tmp_pack,
                    loader=loader,
                    filter_client_mods=filter_client_mods,
                    progress_cb=progress_cb,
                )
            finally:
                tmp_pack.unlink(missing_ok=True)

        dest = safe_resolve_child(folder, filename)
        if progress_cb:
            progress_cb(25.0, f"Downloading {filename}...")
        async with client.stream("GET", primary_url) as dl:
            dl.raise_for_status()
            with dest.open("wb") as fh:
                async for chunk in dl.aiter_bytes(131072):
                    fh.write(chunk)
        if primary_hashes.get("sha512"):
            await asyncio.to_thread(verify_file_hash, dest, primary_hashes["sha512"], "sha512")
        elif primary_hashes.get("sha1"):
            await asyncio.to_thread(verify_file_hash, dest, primary_hashes["sha1"], "sha1")

        if is_datapack:
            if progress_cb:
                progress_cb(100.0, f"Installed datapack {filename} into {level_name}/datapacks/")
            return {
                "installed": [filename],
                "datapack": True,
                "folder": f"{level_name}/datapacks",
            }

        # Record Modrinth side info in cache
        if proj_env in ("client_only", "server_only", "both"):
            sides_cache = _load_sides_cache(server_dir)
            sides_cache[_file_sha1(dest)] = {
                "environment": proj_env,
                "environment_reason": proj_reason,
            }
            _save_sides_cache(server_dir, sides_cache)

        installed_files = [filename]

        # Install required dependencies automatically (skip client-only dependencies!)
        if install_dependencies:
            deps = [
                d
                for d in ver.get("dependencies", [])
                if d.get("dependency_type") == "required"
            ]
            for idx, dep in enumerate(deps, start=1):
                try:
                    if progress_cb:
                        progress_cb(
                            55.0 + (idx / max(len(deps), 1)) * 40.0,
                            f"Installing required dependency ({idx}/{len(deps)})...",
                        )
                    dep_pid = dep.get("project_id")
                    if dep_pid and filter_client_mods:
                        pr_dep = await client.get(f"{MODRINTH_API}/project/{dep_pid}")
                        if pr_dep.status_code == 200 and pr_dep.json().get("server_side") == "unsupported":
                            continue

                    dep_ver = None
                    if dep.get("version_id"):
                        r = await client.get(f"{MODRINTH_API}/version/{dep['version_id']}")
                        if r.status_code == 200:
                            dep_ver = r.json()
                    elif dep_pid:
                        dvs = await get_modrinth_versions(
                            dep_pid, loader=loader, mc_version=mc_version
                        )
                        if dvs:
                            r = await client.get(f"{MODRINTH_API}/version/{dvs[0]['id']}")
                            if r.status_code == 200:
                                dep_ver = r.json()
                    if dep_ver:
                        dfiles = dep_ver.get("files", [])
                        dprim = next((f for f in dfiles if f.get("primary")), dfiles[0] if dfiles else None)
                        if dprim:
                            dfname = Path(dprim["filename"]).name
                            ddest = safe_resolve_child(folder, dfname)
                            if not ddest.exists():
                                durl = validate_download_url(dprim["url"])
                                async with client.stream("GET", durl) as dl2:
                                    dl2.raise_for_status()
                                    with ddest.open("wb") as fh:
                                        async for chunk in dl2.aiter_bytes(131072):
                                            fh.write(chunk)
                                dhashes = dprim.get("hashes") or {}
                                if dhashes.get("sha512"):
                                    await asyncio.to_thread(verify_file_hash, ddest, dhashes["sha512"], "sha512")
                                elif dhashes.get("sha1"):
                                    await asyncio.to_thread(verify_file_hash, ddest, dhashes["sha1"], "sha1")
                                installed_files.append(dfname)
                except Exception:
                    continue

    return {
        "installed": installed_files,
        "primary": _inspect_jar_metadata(dest, sides_cache=_load_sides_cache(server_dir)),
    }


# ---------------------------------------------------------------------------
# Modpack Inspection & Installation (.mrpack, CurseForge .zip, Custom .zip)
# ---------------------------------------------------------------------------

def inspect_modpack_archive(archive_path: Path) -> dict[str, Any]:
    """Detect modpack format, Minecraft version, loader, and client-only vs server-ready counts."""
    with zipfile.ZipFile(archive_path, "r") as zf:
        names = set(zf.namelist())

        # Modrinth .mrpack
        if "modrinth.index.json" in names:
            idx = json.loads(zf.read("modrinth.index.json").decode("utf-8", errors="replace"))
            deps = idx.get("dependencies", {})
            mc_ver = deps.get("minecraft")
            loader = "vanilla"
            loader_ver = None
            if "fabric-loader" in deps:
                loader, loader_ver = "fabric", deps["fabric-loader"]
            elif "neoforge" in deps:
                loader, loader_ver = "neoforge", deps["neoforge"]
            elif "forge" in deps:
                loader, loader_ver = "forge", deps["forge"]

            all_files = idx.get("files", [])
            client_preview: list[str] = []
            server_count = 0
            client_count = 0
            for f in all_files:
                env = f.get("env") or {}
                fpath = str(f.get("path", ""))
                is_client = (
                    env.get("server") == "unsupported"
                    or _is_client_only_pack_asset(fpath)
                    or bool(_filename_looks_client_only(fpath))
                )
                if is_client:
                    client_count += 1
                    if len(client_preview) < 15:
                        client_preview.append(Path(fpath).name)
                else:
                    server_count += 1

            return {
                "format": "mrpack",
                "name": idx.get("name") or archive_path.stem,
                "version": idx.get("versionId", ""),
                "mc_version": mc_ver,
                "loader": loader,
                "loader_version": loader_ver,
                "file_count": len(all_files),
                "server_files_count": server_count,
                "client_only_count": client_count,
                "client_only_preview": client_preview,
            }

        # CurseForge manifest.json
        manifest_name = next(
            (n for n in names if n == "manifest.json" or n.endswith("/manifest.json")),
            None,
        )
        if manifest_name:
            manifest = json.loads(zf.read(manifest_name).decode("utf-8", errors="replace"))
            mc_info = manifest.get("minecraft", {})
            mc_ver = mc_info.get("version")
            loader = "vanilla"
            loader_ver = None
            for ml in mc_info.get("modLoaders", []):
                ml_id = str(ml.get("id", ""))
                if ml_id.startswith("neoforge-"):
                    loader, loader_ver = "neoforge", ml_id[len("neoforge-") :]
                    break
                if ml_id.startswith("forge-"):
                    loader, loader_ver = "forge", ml_id[len("forge-") :]
                    break
                if ml_id.startswith("fabric-"):
                    loader, loader_ver = "fabric", ml_id[len("fabric-") :]
                    break
            return {
                "format": "curseforge",
                "name": manifest.get("name") or archive_path.stem,
                "version": manifest.get("version", ""),
                "mc_version": mc_ver,
                "loader": loader,
                "loader_version": loader_ver,
                "file_count": len(manifest.get("files", [])),
                "server_files_count": len(manifest.get("files", [])),
                "client_only_count": 0,
                "client_only_preview": [],
            }

        # Generic custom modpack ZIP
        jars = [n for n in names if n.lower().endswith(".jar")]
        client_preview = []
        client_count = 0
        for j in jars:
            if _filename_looks_client_only(j):
                client_count += 1
                if len(client_preview) < 15:
                    client_preview.append(Path(j).name)
        return {
            "format": "custom_zip",
            "name": archive_path.stem,
            "version": "",
            "mc_version": None,
            "loader": None,
            "loader_version": None,
            "file_count": len(jars),
            "server_files_count": len(jars) - client_count,
            "client_only_count": client_count,
            "client_only_preview": client_preview,
        }


async def install_mrpack_file(
    server_dir: Path,
    mrpack_path: Path,
    loader: str = "fabric",
    filter_client_mods: bool = True,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Install a Modrinth .mrpack archive into server_dir, filtering out client-only mods & assets."""
    with zipfile.ZipFile(mrpack_path, "r") as zf:
        index = json.loads(zf.read("modrinth.index.json").decode("utf-8", errors="replace"))

    files = index.get("files", [])
    candidates: list[dict[str, Any]] = []
    skipped_client_names: list[str] = []

    for f in files:
        env = f.get("env") or {}
        fpath = str(f.get("path", ""))
        if filter_client_mods and (
            env.get("server") == "unsupported"
            or _is_client_only_pack_asset(fpath)
            or (fpath.replace("\\", "/").startswith("mods/") and _filename_looks_client_only(fpath))
        ):
            skipped_client_names.append(Path(fpath).name)
            continue
        candidates.append(f)

    headers = {"User-Agent": USER_AGENT}
    server_files: list[dict[str, Any]] = []

    async with httpx.AsyncClient(timeout=90.0, follow_redirects=True, headers=headers) as client:
        # Pre-download Modrinth API check: catch unmarked client-only mods via SHA-1 or CDN project ID
        if filter_client_mods and candidates:
            if progress_cb:
                progress_cb(10.0, f"Verifying server compatibility for {len(candidates)} modpack files...")
            mod_hashes: list[str] = []
            mod_pids: list[str] = []
            entry_pid_map: dict[int, str] = {}
            for idx_e, entry in enumerate(candidates):
                fpath = str(entry.get("path", "")).replace("\\", "/")
                if not fpath.startswith("mods/"):
                    continue
                sha1 = str((entry.get("hashes") or {}).get("sha1") or "").lower()
                if sha1:
                    mod_hashes.append(sha1)
                for u in entry.get("downloads") or []:
                    m = MODRINTH_CDN_PROJECT_RE.search(str(u))
                    if m:
                        entry_pid_map[idx_e] = m.group(1)
                        mod_pids.append(m.group(1))
                        break

            client_hashes, client_pids, cache_entries = await _lookup_modrinth_client_only_entries(
                client, mod_hashes, mod_pids
            )
            if cache_entries:
                sides_cache = _load_sides_cache(server_dir)
                sides_cache.update(cache_entries)
                _save_sides_cache(server_dir, sides_cache)

            for idx_e, entry in enumerate(candidates):
                fpath = str(entry.get("path", "")).replace("\\", "/")
                sha1 = str((entry.get("hashes") or {}).get("sha1") or "").lower()
                pid = entry_pid_map.get(idx_e, "")
                if fpath.startswith("mods/") and (
                    (sha1 and sha1 in client_hashes) or (pid and pid in client_pids)
                ):
                    skipped_client_names.append(Path(fpath).name)
                    continue
                server_files.append(entry)
        else:
            server_files = candidates

        total = len(server_files)
        downloaded = 0
        failed: list[str] = []
        sem = asyncio.Semaphore(6)

        async def _dl_one(entry: dict[str, Any]) -> None:
            nonlocal downloaded
            rel_path = entry["path"]
            urls = entry.get("downloads", [])
            if not urls:
                failed.append(rel_path)
                return
            dest = safe_resolve_child(server_dir, rel_path)
            dest.parent.mkdir(parents=True, exist_ok=True)
            async with sem:
                ok = False
                hashes = entry.get("hashes") or {}
                for url in urls:
                    try:
                        safe_url = validate_download_url(str(url))
                        async with client.stream("GET", safe_url) as r:
                            r.raise_for_status()
                            with dest.open("wb") as fh:
                                async for chunk in r.aiter_bytes(65536):
                                    fh.write(chunk)
                        if hashes.get("sha512"):
                            await asyncio.to_thread(verify_file_hash, dest, hashes["sha512"], "sha512")
                        elif hashes.get("sha1"):
                            await asyncio.to_thread(verify_file_hash, dest, hashes["sha1"], "sha1")
                        ok = True
                        break
                    except Exception:
                        dest.unlink(missing_ok=True)
                        continue
                if not ok:
                    failed.append(rel_path)
                downloaded += 1
                if progress_cb and total > 0:
                    pct = 15.0 + (downloaded / total) * 60.0
                    progress_cb(
                        pct,
                        f"Downloading server mods ({downloaded}/{total}; filtered {len(skipped_client_names)} client-only)...",
                    )

        if progress_cb:
            progress_cb(
                15.0,
                f"Downloading {total} server mods (skipped {len(skipped_client_names)} client-only)...",
            )
        await asyncio.gather(*[_dl_one(f) for f in server_files])

    # Extract overrides & server-overrides (skip client-only resource/shader packs when filtering)
    if progress_cb:
        progress_cb(78.0, "Applying modpack overrides & configs...")

    def _extract_overrides() -> int:
        count = 0
        remaining = MAX_MODPACK_UNCOMPRESSED_BYTES
        with zipfile.ZipFile(mrpack_path, "r") as zf:
            members = zf.infolist()
            if len(members) > MAX_ARCHIVE_FILES:
                raise ValueError("Modpack archive contains too many entries.")
            for prefix in ("overrides/", "server-overrides/"):
                for member in members:
                    if not member.filename.startswith(prefix) or member.is_dir():
                        continue
                    rel = member.filename[len(prefix) :]
                    if not rel:
                        continue
                    if filter_client_mods and _is_client_only_pack_asset(rel):
                        continue
                    dest = safe_resolve_child(server_dir, rel)
                    written = safe_extract_zip_member(zf, member, dest, remaining)
                    remaining -= written
                    count += 1
        return count

    overrides_count = await asyncio.to_thread(_extract_overrides)

    # Post-install deep scan of mods/ to catch any unmarked client-only jars inside overrides or index
    disabled_post: list[str] = []
    if filter_client_mods:
        if progress_cb:
            progress_cb(86.0, "Scanning installed jars for hidden client-only mods...")
        scan = await scan_mods_with_modrinth(server_dir, loader, auto_disable_client=True)
        disabled_post = scan["disabled_now"]

    return {
        "format": "mrpack",
        "pack_name": index.get("name", mrpack_path.stem),
        "downloaded": downloaded - len(failed),
        "skipped_client_only": len(skipped_client_names) + len(disabled_post),
        "skipped_client_names": skipped_client_names + disabled_post,
        "overrides_extracted": overrides_count,
        "failed": failed,
    }


async def install_curseforge_zip(
    server_dir: Path,
    zip_path: Path,
    loader: str = "forge",
    filter_client_mods: bool = True,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Install a CurseForge modpack ZIP (manifest.json + overrides) and auto-filter client-only mods."""
    settings = load_settings()
    api_key = (settings.get("curseforge_api_key") or "").strip()

    with zipfile.ZipFile(zip_path, "r") as zf:
        manifest_entry = next(
            (n for n in zf.namelist() if n == "manifest.json" or n.endswith("/manifest.json")),
            None,
        )
        if not manifest_entry:
            raise RuntimeError("CurseForge archive missing manifest.json")
        root_prefix = manifest_entry[: -len("manifest.json")]
        manifest = json.loads(zf.read(manifest_entry).decode("utf-8", errors="replace"))

    overrides_dir_name = manifest.get("overrides", "overrides").strip("/")
    overrides_prefix = f"{root_prefix}{overrides_dir_name}/"

    if progress_cb:
        progress_cb(12.0, "Extracting CurseForge modpack overrides...")

    def _extract_overrides() -> int:
        count = 0
        remaining = MAX_MODPACK_UNCOMPRESSED_BYTES
        with zipfile.ZipFile(zip_path, "r") as zf:
            members = zf.infolist()
            if len(members) > MAX_ARCHIVE_FILES:
                raise ValueError("Modpack archive contains too many entries.")
            for member in members:
                if not member.filename.startswith(overrides_prefix) or member.is_dir():
                    continue
                rel = member.filename[len(overrides_prefix) :]
                if not rel:
                    continue
                if filter_client_mods and _is_client_only_pack_asset(rel):
                    continue
                dest = safe_resolve_child(server_dir, rel)
                written = safe_extract_zip_member(zf, member, dest, remaining)
                remaining -= written
                count += 1
        return count

    overrides_count = await asyncio.to_thread(_extract_overrides)

    cf_files = manifest.get("files", [])
    mods_dir = server_dir / "mods"
    mods_dir.mkdir(parents=True, exist_ok=True)

    if not cf_files:
        disabled_post: list[str] = []
        if filter_client_mods:
            scan = await scan_mods_with_modrinth(server_dir, loader, auto_disable_client=True)
            disabled_post = scan["disabled_now"]
        return {
            "format": "curseforge",
            "pack_name": manifest.get("name", zip_path.stem),
            "downloaded": 0,
            "overrides_extracted": overrides_count,
            "skipped_client_only": len(disabled_post),
            "skipped_client_names": disabled_post,
            "manual_required": [],
            "note": "Overrides extracted (manifest listed 0 external mod files).",
        }

    if not api_key:
        disabled_post = []
        if filter_client_mods:
            scan = await scan_mods_with_modrinth(server_dir, loader, auto_disable_client=True)
            disabled_post = scan["disabled_now"]
        return {
            "format": "curseforge",
            "pack_name": manifest.get("name", zip_path.stem),
            "downloaded": 0,
            "overrides_extracted": overrides_count,
            "skipped_client_only": len(disabled_post),
            "skipped_client_names": disabled_post,
            "manual_required": [
                {
                    "project_id": f.get("projectID"),
                    "file_id": f.get("fileID"),
                    "url": f"https://www.curseforge.com/minecraft/mc-mods/{f.get('projectID')}",
                }
                for f in cf_files[:200]
            ],
            "note": (
                f"Extracted {overrides_count} override files. To automatically download all "
                f"{len(cf_files)} CurseForge mods from manifest.json, add your CurseForge API key in Settings."
            ),
        }

    if progress_cb:
        progress_cb(22.0, f"Resolving {len(cf_files)} CurseForge mod files...")

    file_ids = [int(f["fileID"]) for f in cf_files if "fileID" in f]
    cf_headers = {"x-api-key": api_key, "User-Agent": USER_AGENT, "Accept": "application/json"}
    resolved_files: list[dict[str, Any]] = []

    async with httpx.AsyncClient(timeout=90.0, follow_redirects=True, headers=cf_headers) as client:
        for i in range(0, len(file_ids), 100):
            batch = file_ids[i : i + 100]
            resp = await client.post(f"{CURSEFORGE_API}/mods/files", json={"fileIds": batch})
            resp.raise_for_status()
            resolved_files.extend(resp.json().get("data", []))

        cf_client_hashes: set[str] = set()
        if filter_client_mods and resolved_files:
            cf_sha1s: list[str] = []
            for finfo in resolved_files:
                for h_obj in finfo.get("hashes") or []:
                    if isinstance(h_obj, dict) and h_obj.get("algo") == 1 and h_obj.get("value"):
                        cf_sha1s.append(str(h_obj["value"]).lower())
            if cf_sha1s:
                async with httpx.AsyncClient(timeout=30.0, headers={"User-Agent": USER_AGENT}) as mr_client:
                    cf_client_hashes, _, cf_cache = await _lookup_modrinth_client_only_entries(
                        mr_client, cf_sha1s, []
                    )
                    if cf_cache:
                        sc = _load_sides_cache(server_dir)
                        sc.update(cf_cache)
                        _save_sides_cache(server_dir, sc)

        sem = asyncio.Semaphore(6)
        downloaded = 0
        skipped_pre: list[str] = []
        manual_required: list[dict[str, Any]] = []
        total = max(len(resolved_files), 1)

        async def _dl_cf(finfo: dict[str, Any]) -> None:
            nonlocal downloaded
            fname = finfo.get("fileName") or f"cf-{finfo.get('id')}.jar"
            if filter_client_mods:
                gvers = {str(v).lower() for v in (finfo.get("gameVersions") or [])}
                is_cf_client_only = ("client" in gvers) and ("server" not in gvers)
                f_sha1 = next(
                    (
                        str(h.get("value", "")).lower()
                        for h in (finfo.get("hashes") or [])
                        if isinstance(h, dict) and h.get("algo") == 1
                    ),
                    "",
                )
                if (
                    is_cf_client_only
                    or (f_sha1 and f_sha1 in cf_client_hashes)
                    or _filename_looks_client_only(fname)
                ):
                    skipped_pre.append(fname)
                    return

            dl_url = finfo.get("downloadUrl")
            if not dl_url:
                fid = str(finfo.get("id", ""))
                if len(fid) >= 5:
                    p1, p2 = fid[:4], str(int(fid[4:]))
                    dl_url = f"https://edge.forgecdn.net/files/{p1}/{p2}/{fname}"
                else:
                    manual_required.append(
                        {
                            "project_id": finfo.get("modId"),
                            "file_id": finfo.get("id"),
                            "filename": fname,
                        }
                    )
                    return

            dest = safe_resolve_child(mods_dir, Path(fname).name)
            async with sem:
                try:
                    safe_url = validate_download_url(dl_url)
                    async with client.stream("GET", safe_url, headers={"User-Agent": USER_AGENT}) as r:
                        r.raise_for_status()
                        with dest.open("wb") as fh:
                            async for chunk in r.aiter_bytes(65536):
                                fh.write(chunk)
                    downloaded += 1
                except Exception:
                    manual_required.append(
                        {
                            "project_id": finfo.get("modId"),
                            "file_id": finfo.get("id"),
                            "filename": fname,
                        }
                    )
                if progress_cb:
                    pct = 26.0 + ((downloaded + len(manual_required) + len(skipped_pre)) / total) * 56.0
                    progress_cb(
                        pct,
                        f"Downloading CurseForge mods ({downloaded}/{total})...",
                    )

        await asyncio.gather(*[_dl_cf(fi) for fi in resolved_files])

    disabled_post = []
    if filter_client_mods:
        if progress_cb:
            progress_cb(85.0, "Scanning downloaded CurseForge mods for client-only jars...")
        scan = await scan_mods_with_modrinth(server_dir, loader, auto_disable_client=True)
        disabled_post = scan["disabled_now"]

    return {
        "format": "curseforge",
        "pack_name": manifest.get("name", zip_path.stem),
        "downloaded": downloaded,
        "overrides_extracted": overrides_count,
        "skipped_client_only": len(skipped_pre) + len(disabled_post),
        "skipped_client_names": skipped_pre + disabled_post,
        "manual_required": manual_required,
    }


async def install_custom_zip(
    server_dir: Path,
    loader: str,
    zip_path: Path,
    filter_client_mods: bool = True,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Install a custom user ZIP containing .jar mods and/or mods/, plugins/, config/ folders."""
    content_folder = get_content_folder(server_dir, loader)

    def _extract() -> dict[str, Any]:
        extracted_mods = 0
        extracted_other = 0
        with zipfile.ZipFile(zip_path, "r") as zf:
            members = [m for m in zf.infolist() if not m.is_dir()]
            if len(members) > MAX_ARCHIVE_FILES:
                raise ValueError("Archive contains too many files.")
            top_parts = {m.filename.split("/", 1)[0] for m in members if "/" in m.filename}
            strip_prefix = ""
            if len(top_parts) == 1:
                only = next(iter(top_parts))
                if only.lower() not in ("mods", "plugins", "config", "defaultconfigs", "kubejs", "datapacks"):
                    strip_prefix = only + "/"

            total = max(len(members), 1)
            remaining = MAX_MODPACK_UNCOMPRESSED_BYTES
            for idx, m in enumerate(members, start=1):
                rel = m.filename
                if strip_prefix and rel.startswith(strip_prefix):
                    rel = rel[len(strip_prefix) :]
                if not rel or rel.startswith("__MACOSX/"):
                    continue

                low = rel.lower()
                if "/" not in rel and low.endswith(".jar"):
                    dest = safe_resolve_child(content_folder, Path(rel).name)
                    extracted_mods += 1
                elif low.startswith(("mods/", "plugins/", "config/", "defaultconfigs/", "kubejs/", "scripts/")):
                    dest = safe_resolve_child(server_dir, rel)
                    if low.endswith(".jar"):
                        extracted_mods += 1
                    else:
                        extracted_other += 1
                elif low.endswith(".jar"):
                    dest = safe_resolve_child(content_folder, Path(rel).name)
                    extracted_mods += 1
                else:
                    continue

                written = safe_extract_zip_member(zf, m, dest, remaining)
                remaining -= written
                if progress_cb and (idx % 10 == 0 or idx == total):
                    progress_cb(10.0 + (idx / total) * 70.0, f"Extracting archive ({idx}/{total})...")

        return {
            "format": "custom_zip",
            "pack_name": zip_path.stem,
            "mods_extracted": extracted_mods,
            "configs_extracted": extracted_other,
        }

    res = await asyncio.to_thread(_extract)
    disabled_post: list[str] = []
    if filter_client_mods and loader != "paper":
        if progress_cb:
            progress_cb(84.0, "Scanning extracted mods and disabling client-only jars...")
        scan = await scan_mods_with_modrinth(server_dir, loader, auto_disable_client=True)
        disabled_post = scan["disabled_now"]

    res["skipped_client_only"] = len(disabled_post)
    res["skipped_client_names"] = disabled_post
    return res


async def install_uploaded_modpack(
    server_dir: Path,
    loader: str,
    archive_path: Path,
    filter_client_mods: bool = True,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    info = await asyncio.to_thread(inspect_modpack_archive, archive_path)
    fmt = info["format"]
    if fmt == "mrpack":
        return await install_mrpack_file(
            server_dir,
            archive_path,
            loader=loader,
            filter_client_mods=filter_client_mods,
            progress_cb=progress_cb,
        )
    if fmt == "curseforge":
        return await install_curseforge_zip(
            server_dir,
            archive_path,
            loader=loader,
            filter_client_mods=filter_client_mods,
            progress_cb=progress_cb,
        )
    return await install_custom_zip(
        server_dir,
        loader,
        archive_path,
        filter_client_mods=filter_client_mods,
        progress_cb=progress_cb,
    )


# ---------------------------------------------------------------------------
# CurseForge API v1 (Optional when API key configured in Settings)
# ---------------------------------------------------------------------------

async def search_curseforge(
    query: str = "",
    project_type: str = "mod",
    loader: str | None = None,
    mc_version: str | None = None,
    limit: int = 20,
    offset: int = 0,
) -> dict[str, Any]:
    api_key = (load_settings().get("curseforge_api_key") or "").strip()
    if not api_key:
        raise ValueError(
            "CurseForge API key is not configured. Add your free key from console.curseforge.com in Settings, "
            "or use the Modrinth browser (no API key required) / drag-and-drop CurseForge modpack ZIPs."
        )

    class_id = CURSEFORGE_CLASS_MODS
    if project_type == "modpack":
        class_id = CURSEFORGE_CLASS_MODPACKS
    elif project_type == "plugin":
        class_id = CURSEFORGE_CLASS_PLUGINS
    elif project_type == "world":
        class_id = CURSEFORGE_CLASS_WORLDS
    elif project_type == "datapack":
        class_id = CURSEFORGE_CLASS_DATAPACKS

    safe_page_size = max(1, min(50, limit))
    safe_index = max(0, min(10000 - safe_page_size, offset))
    params: dict[str, Any] = {
        "gameId": CURSEFORGE_MINECRAFT_GAME_ID,
        "classId": class_id,
        "searchFilter": query,
        "sortField": 2,
        "sortOrder": "desc",
        "pageSize": safe_page_size,
        "index": safe_index,
    }
    if mc_version:
        params["gameVersion"] = mc_version
    if loader and loader in CURSEFORGE_LOADER_MAP and project_type not in ("plugin", "datapack", "world"):
        params["modLoaderType"] = CURSEFORGE_LOADER_MAP[loader]

    headers = {"x-api-key": api_key, "User-Agent": USER_AGENT, "Accept": "application/json"}
    async with httpx.AsyncClient(timeout=20.0, headers=headers) as client:
        resp = await client.get(f"{CURSEFORGE_API}/mods/search", params=params)
        resp.raise_for_status()
        data = resp.json()

    raw_data = data.get("data", [])
    hits = []
    for m in raw_data:
        logo = (m.get("logo") or {}).get("thumbnailUrl") or (m.get("logo") or {}).get("url")
        authors = [a.get("name", "") for a in m.get("authors", [])]
        slug = m.get("slug", "")
        env = "client_only" if _normalize_id(slug) in KNOWN_CLIENT_ONLY_IDS else "unknown"
        hits.append(
            {
                "source": "curseforge",
                "id": str(m["id"]),
                "slug": slug,
                "title": m.get("name", ""),
                "description": m.get("summary", ""),
                "author": authors[0] if authors else "",
                "icon_url": logo,
                "downloads": m.get("downloadCount", 0),
                "categories": [c.get("name", "") for c in m.get("categories", [])],
                "project_type": project_type,
                "environment": env,
                "date_modified": m.get("dateModified", ""),
                "url": (m.get("links") or {}).get("websiteUrl", ""),
            }
        )
    pag = data.get("pagination", {})
    return {
        "hits": hits,
        "raw_count": len(raw_data),
        "total_hits": pag.get("totalCount", len(hits)),
        "offset": pag.get("index", safe_index),
        "limit": pag.get("pageSize", safe_page_size),
    }


async def install_curseforge_mod(
    server_dir: Path,
    loader: str,
    mc_version: str,
    mod_id: int,
    file_id: int | None = None,
    project_type: str = "mod",
    filter_client_mods: bool = True,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    api_key = (load_settings().get("curseforge_api_key") or "").strip()
    if not api_key:
        raise ValueError("CurseForge API key is required in Settings.")

    headers = {"x-api-key": api_key, "User-Agent": USER_AGENT, "Accept": "application/json"}
    is_datapack = project_type == "datapack"
    is_world = project_type == "world"
    if is_datapack:
        from .server_properties import read_server_properties

        props, _ = read_server_properties(server_dir)
        level_name = (props.get("level-name", "world") or "world").strip()
        folder = safe_resolve_child(server_dir, f"{level_name}/datapacks")
        folder.mkdir(parents=True, exist_ok=True)
    else:
        level_name = "world"
        folder = get_content_folder(server_dir, loader)

    async with httpx.AsyncClient(timeout=90.0, follow_redirects=True, headers=headers) as client:
        if file_id:
            resp = await client.get(f"{CURSEFORGE_API}/mods/{mod_id}/files/{file_id}")
            resp.raise_for_status()
            finfo = resp.json()["data"]
        else:
            params: dict[str, Any] = {"gameVersion": mc_version, "pageSize": 10}
            if loader in CURSEFORGE_LOADER_MAP and not is_datapack and not is_world:
                params["modLoaderType"] = CURSEFORGE_LOADER_MAP[loader]
            resp = await client.get(f"{CURSEFORGE_API}/mods/{mod_id}/files", params=params)
            resp.raise_for_status()
            files = resp.json().get("data", [])
            if not files and (is_datapack or is_world):
                resp2 = await client.get(f"{CURSEFORGE_API}/mods/{mod_id}/files", params={"pageSize": 10})
                if resp2.status_code == 200:
                    files = resp2.json().get("data", [])
            if not files:
                raise RuntimeError(f"No compatible CurseForge files found for MC {mc_version} / {loader}")
            finfo = files[0]

        fname = Path(finfo.get("fileName") or f"cf-{mod_id}.jar").name
        dl_url = finfo.get("downloadUrl")
        if not dl_url:
            fid = str(finfo["id"])
            dl_url = f"https://edge.forgecdn.net/files/{fid[:4]}/{int(fid[4:])}/{fname}"
        safe_url = validate_download_url(dl_url)

        if is_world and fname.lower().endswith(".zip"):
            from .file_world_manager import install_uploaded_world_zip

            tmp_zip = server_dir / f".tmp_world_{fname}"
            if progress_cb:
                progress_cb(12.0, f"Downloading CurseForge world {fname}...")
            async with client.stream("GET", safe_url, headers={"User-Agent": USER_AGENT}) as r:
                r.raise_for_status()
                with tmp_zip.open("wb") as fh:
                    async for chunk in r.aiter_bytes(131072):
                        fh.write(chunk)
            try:
                return await install_uploaded_world_zip(server_dir, tmp_zip, progress_cb=progress_cb)
            finally:
                tmp_zip.unlink(missing_ok=True)

        if is_datapack:
            dest = safe_resolve_child(folder, fname)
            if progress_cb:
                progress_cb(30.0, f"Downloading datapack {fname}...")
            async with client.stream("GET", safe_url, headers={"User-Agent": USER_AGENT}) as r:
                r.raise_for_status()
                with dest.open("wb") as fh:
                    async for chunk in r.aiter_bytes(131072):
                        fh.write(chunk)
            return {"installed": [fname], "datapack": True, "folder": f"{level_name}/datapacks"}

        if fname.lower().endswith(".zip"):
            tmp_zip = server_dir / f".tmp_{fname}"
            if progress_cb:
                progress_cb(10.0, f"Downloading CurseForge modpack {fname}...")
            async with client.stream("GET", safe_url, headers={"User-Agent": USER_AGENT}) as r:
                r.raise_for_status()
                with tmp_zip.open("wb") as fh:
                    async for chunk in r.aiter_bytes(131072):
                        fh.write(chunk)
            try:
                return await install_curseforge_zip(
                    server_dir,
                    tmp_zip,
                    loader=loader,
                    filter_client_mods=filter_client_mods,
                    progress_cb=progress_cb,
                )
            finally:
                tmp_zip.unlink(missing_ok=True)

        dest = safe_resolve_child(folder, fname)
        if progress_cb:
            progress_cb(30.0, f"Downloading {fname}...")
        async with client.stream("GET", safe_url, headers={"User-Agent": USER_AGENT}) as r:
            r.raise_for_status()
            with dest.open("wb") as fh:
                async for chunk in r.aiter_bytes(131072):
                    fh.write(chunk)

    return {
        "installed": [fname],
        "primary": _inspect_jar_metadata(dest, sides_cache=_load_sides_cache(server_dir)),
    }
