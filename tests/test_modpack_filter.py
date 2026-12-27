from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import AsyncMock, patch

from backend.mod_manager import (
    _inspect_jar_metadata,
    inspect_modpack_archive,
    install_mrpack_file,
    list_installed_mods,
    search_modrinth,
)


def _make_jar(path: Path, entries: dict[str, str]) -> Path:
    with zipfile.ZipFile(path, "w") as zf:
        for name, content in entries.items():
            zf.writestr(name, content)
    return path


class ModpackClientFilterTests(unittest.TestCase):
    def test_fabric_client_only_depends_and_mixins(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)

            # 1. Fabric mod with environment="*" but depends on sodium -> client_only
            dep_jar = _make_jar(
                root / "custom-visual-addon-1.0.jar",
                {
                    "fabric.mod.json": json.dumps(
                        {
                            "schemaVersion": 1,
                            "id": "customvisualaddon",
                            "version": "1.0.0",
                            "name": "Custom Visual Addon",
                            "environment": "*",
                            "depends": {"fabricloader": ">=0.15.0", "sodium": ">=0.5.0"},
                        }
                    )
                },
            )
            meta1 = _inspect_jar_metadata(dep_jar)
            self.assertEqual(meta1["environment"], "client_only")
            self.assertIn("sodium", meta1["environment_reason"].lower())

            # 2. Pure client-mixin Fabric mod with no entrypoints -> client_only
            mx_jar = _make_jar(
                root / "mystery-hud-tweak.jar",
                {
                    "fabric.mod.json": json.dumps(
                        {
                            "schemaVersion": 1,
                            "id": "mysteryhudtweak",
                            "version": "1.2.0",
                            "name": "Mystery HUD Tweak",
                            "environment": "*",
                            "mixins": ["mysteryhud.mixins.json"],
                        }
                    ),
                    "mysteryhud.mixins.json": json.dumps(
                        {"required": True, "client": ["InGameHudMixin"]}
                    ),
                },
            )
            meta2 = _inspect_jar_metadata(mx_jar)
            self.assertEqual(meta2["environment"], "client_only")
            self.assertIn("client-only mixins", meta2["environment_reason"].lower())

            # 3. Universal dual-side Fabric mod (Lithium-like) -> must stay "both"
            univ_jar = _make_jar(
                root / "cobble-mechanics-2.0.jar",
                {
                    "fabric.mod.json": json.dumps(
                        {
                            "schemaVersion": 1,
                            "id": "cobblemechanics",
                            "version": "2.0.0",
                            "name": "Cobble Mechanics",
                            "environment": "*",
                            "entrypoints": {
                                "main": ["com.example.Main"],
                                "client": ["com.example.Client"],
                            },
                            "mixins": ["cobble.mixins.json"],
                        }
                    ),
                    "cobble.mixins.json": json.dumps(
                        {"mixins": ["ServerTickMixin"], "client": ["HudMixin"]}
                    ),
                },
            )
            meta3 = _inspect_jar_metadata(univ_jar)
            self.assertEqual(meta3["environment"], "both")

    def test_forge_neoforge_client_only_detection(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)

            # 1. NeoForge mod requiring embeddium -> client_only
            nf_jar = _make_jar(
                root / "shader-helper-neoforge.jar",
                {
                    "META-INF/neoforge.mods.toml": """
modLoader="javafml"
loaderVersion="[4,)"
[[mods]]
modId="shaderhelper"
version="1.0.0"
displayName="Shader Helper"
[[dependencies.shaderhelper]]
modId="embeddium"
type="required"
side="BOTH"
"""
                },
            )
            meta1 = _inspect_jar_metadata(nf_jar)
            self.assertEqual(meta1["environment"], "client_only")
            self.assertIn("embeddium", meta1["environment_reason"].lower())

            # 2. Forge mod with explicit clientSideOnly=true -> client_only
            fg_jar = _make_jar(
                root / "fancy-camera-forge.jar",
                {
                    "META-INF/mods.toml": """
modLoader="javafml"
clientSideOnly=true
[[mods]]
modId="fancycamera"
version="1.0.0"
displayName="Fancy Camera"
"""
                },
            )
            meta2 = _inspect_jar_metadata(fg_jar)
            self.assertEqual(meta2["environment"], "client_only")

    def test_mrpack_inspect_and_override_filtering(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            pack_path = root / "sample.mrpack"
            server_dir = root / "srv"
            server_dir.mkdir()

            # Build two synthetic jars inside overrides/mods/ (one client-only, one universal)
            client_override = _make_jar(
                root / "unmarked-client.jar",
                {
                    "fabric.mod.json": json.dumps(
                        {
                            "schemaVersion": 1,
                            "id": "unmarkedclient",
                            "version": "1.0",
                            "name": "Unmarked Client Mod",
                            "environment": "client",
                        }
                    )
                },
            )
            server_override = _make_jar(
                root / "real-server-mod.jar",
                {
                    "fabric.mod.json": json.dumps(
                        {
                            "schemaVersion": 1,
                            "id": "realservermod",
                            "version": "1.0",
                            "name": "Real Server Mod",
                            "environment": "*",
                            "entrypoints": {"main": ["com.example.ServerMod"]},
                        }
                    )
                },
            )

            mr_index = {
                "formatVersion": 1,
                "game": "minecraft",
                "versionId": "1.0.0",
                "name": "Sample SMP Pack",
                "dependencies": {"minecraft": "1.21.1", "fabric-loader": "0.16.9"},
                "files": [
                    {
                        "path": "mods/sodium-fabric-0.6.0.jar",
                        "hashes": {"sha1": "1111"},
                        "env": {"client": "required", "server": "unsupported"},
                        "downloads": ["https://cdn.modrinth.com/data/AANobbMI/versions/x/sodium.jar"],
                    },
                    {
                        "path": "mods/iris-1.8.0.jar",
                        "hashes": {"sha1": "2222"},
                        "env": {"client": "required", "server": "optional"},
                        "downloads": ["https://cdn.modrinth.com/data/YL57xq9U/versions/x/iris.jar"],
                    },
                    {
                        "path": "shaderpacks/Complementary.zip",
                        "hashes": {"sha1": "3333"},
                        "env": {"client": "optional", "server": "optional"},
                        "downloads": ["https://cdn.modrinth.com/data/HVnmMxH1/versions/x/comp.zip"],
                    },
                    {
                        "path": "resourcepacks/FreshAnimations.zip",
                        "hashes": {"sha1": "4444"},
                        "env": {"client": "optional", "server": "optional"},
                        "downloads": ["https://cdn.modrinth.com/data/50dA9Sha/versions/x/fresh.zip"],
                    },
                ],
            }

            with zipfile.ZipFile(pack_path, "w") as zf:
                zf.writestr("modrinth.index.json", json.dumps(mr_index))
                zf.write(client_override, "overrides/mods/unmarked-client.jar")
                zf.write(server_override, "overrides/mods/real-server-mod.jar")
                zf.writestr("overrides/shaderpacks/LocalShader.zip", "shader-bytes")
                zf.writestr("overrides/resourcepacks/LocalRP.zip", "rp-bytes")
                zf.writestr("overrides/options.txt", "fov:1.0\n")
                zf.writestr("overrides/config/server_gameplay.json", '{"enabled": true}')

            info = inspect_modpack_archive(pack_path)
            self.assertEqual(info["format"], "mrpack")
            self.assertEqual(info["client_only_count"], 4)
            self.assertEqual(info["server_files_count"], 0)

            # Run install_mrpack_file with mocked Modrinth network lookup (all 4 index entries filtered pre-download)
            with patch(
                "backend.mod_manager.scan_mods_with_modrinth",
                new=AsyncMock(
                    side_effect=lambda sd, ldr, auto_disable_client=False, progress_cb=None: {
                        "disabled_now": [
                            m["name"]
                            for m in list_installed_mods(sd, ldr)
                            if m["environment"] == "client_only"
                        ]
                    }
                ),
            ):
                # Also verify actual local override filter via filter_client_mods_bulk / real scan behavior
                res = asyncio.run(
                    install_mrpack_file(server_dir, pack_path, loader="fabric", filter_client_mods=True)
                )

            self.assertEqual(res["downloaded"], 0)
            self.assertGreaterEqual(res["skipped_client_only"], 5)
            # Client-only assets in overrides must NOT be extracted
            self.assertFalse((server_dir / "shaderpacks").exists())
            self.assertFalse((server_dir / "resourcepacks").exists())
            self.assertFalse((server_dir / "options.txt").exists())
            # Server config & real server mod MUST be preserved
            self.assertTrue((server_dir / "config" / "server_gameplay.json").exists())
            self.assertTrue((server_dir / "mods" / "real-server-mod.jar").exists())

    def test_modrinth_search_modpack_server_only_facet(self) -> None:
        captured_params: dict[str, str] = {}

        class _FakeResp:
            def raise_for_status(self) -> None:
                return None

            def json(self) -> dict:
                return {
                    "hits": [
                        {
                            "project_id": "clientpack1",
                            "slug": "sodium-plus",
                            "title": "Sodium Plus",
                            "project_type": "modpack",
                            "client_side": "required",
                            "server_side": "unsupported",
                        },
                        {
                            "project_id": "serverpack1",
                            "slug": "cobblemon-official",
                            "title": "Cobblemon Official",
                            "project_type": "modpack",
                            "client_side": "required",
                            "server_side": "required",
                        },
                    ],
                    "total_hits": 2,
                    "offset": 0,
                    "limit": 20,
                }

        class _FakeClient:
            async def __aenter__(self):
                return self

            async def __aexit__(self, *args):
                return False

            async def get(self, url, params=None):
                if params:
                    captured_params.update(params)
                return _FakeResp()

        with patch("backend.mod_manager.httpx.AsyncClient", return_value=_FakeClient()):
            res = asyncio.run(
                search_modrinth(query="", project_type="modpack", server_only=True, limit=24, offset=24)
            )

        facets = json.loads(captured_params["facets"])
        self.assertIn(["project_type:modpack"], facets)
        self.assertIn(["server_side:required", "server_side:optional"], facets)
        self.assertEqual(captured_params["offset"], 24)
        self.assertEqual(res["raw_count"], 2)
        # Ensure stale server_side=unsupported hits are also strictly dropped
        self.assertEqual([h["title"] for h in res["hits"]], ["Cobblemon Official"])


if __name__ == "__main__":
    unittest.main()
