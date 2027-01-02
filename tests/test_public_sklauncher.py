from __future__ import annotations

import asyncio
import json
import tempfile
import unittest
import zipfile
from io import BytesIO
from pathlib import Path

from backend.public_directory import is_safe_public_address, validate_registry_url
from backend.remote_share import is_remote_request_blocked_route
from backend.sklauncher_bridge import (
    build_mrpack_from_listing,
    install_server_to_sklauncher,
    read_servers_dat,
    upsert_servers_dat,
)


class PublicDirectoryAndSklauncherTests(unittest.TestCase):
    def test_nbt_servers_dat_write_read_and_upsert(self):
        with tempfile.TemporaryDirectory() as tmp:
            inst = Path(tmp) / "inst"
            dat = upsert_servers_dat(inst, "My Survival SMP", "analyzing-polo.tun.ply.gg")
            self.assertTrue(dat.exists())
            entries = read_servers_dat(dat)
            self.assertEqual(len(entries), 1)
            self.assertEqual(entries[0]["name"], "My Survival SMP")
            self.assertEqual(entries[0]["ip"], "analyzing-polo.tun.ply.gg")
            self.assertEqual(entries[0]["acceptTextures"], 1)

            # Adding a second server preserves the first
            upsert_servers_dat(inst, "Second Server", "friends.joinmc.link")
            entries2 = read_servers_dat(dat)
            self.assertEqual(len(entries2), 2)
            self.assertEqual(entries2[0]["ip"], "friends.joinmc.link")
            self.assertEqual(entries2[1]["ip"], "analyzing-polo.tun.ply.gg")

            # Re-upserting existing IP updates name without duplicating
            upsert_servers_dat(inst, "Renamed SMP", "analyzing-polo.tun.ply.gg")
            entries3 = read_servers_dat(dat)
            self.assertEqual(len(entries3), 2)
            matched = [e for e in entries3 if e["ip"] == "analyzing-polo.tun.ply.gg"][0]
            self.assertEqual(matched["name"], "Renamed SMP")

    def test_install_server_to_sklauncher_isolated_dir(self):
        with tempfile.TemporaryDirectory() as tmp:
            fake_sk = Path(tmp) / ".sklauncher"
            fake_sk.mkdir()
            # Pre-existing instances.json
            (fake_sk / "instances.json").write_text(
                json.dumps(
                    {
                        "instances": [
                            {
                                "id": "latest-release",
                                "name": "Latest Release",
                                "type": "latest-release",
                            }
                        ],
                        "groups": [],
                    }
                ),
                encoding="utf-8",
            )

            listing = {
                "id": "demo-smp",
                "name": "Demo Public SMP",
                "address": "analyzing-polo.tun.ply.gg",
                "mc_version": "1.21.4",
                "loader": "vanilla",
                "loader_version": "",
                "client_mods": [],
                "resource_pack": None,
            }

            result = asyncio.run(
                install_server_to_sklauncher(
                    listing,
                    launch_after=False,
                    override_data_dir=fake_sk,
                    override_exe=None,
                )
            )
            self.assertEqual(result["instance_id"], "alauncher-demo-smp")
            self.assertEqual(result["game_type"], "vanilla")
            self.assertEqual(result["address"], "analyzing-polo.tun.ply.gg")

            # Verify backup + updated instances.json
            self.assertTrue((fake_sk / "instances.json.alauncher.bak").exists())
            updated = json.loads((fake_sk / "instances.json").read_text(encoding="utf-8"))
            ids = [i["id"] for i in updated["instances"]]
            self.assertIn("latest-release", ids)
            self.assertIn("alauncher-demo-smp", ids)

            # Verify servers.dat inside instance
            inst_dir = fake_sk / "instances" / "alauncher-demo-smp"
            servers = read_servers_dat(inst_dir / "servers.dat")
            self.assertEqual(len(servers), 1)
            self.assertEqual(servers[0]["ip"], "analyzing-polo.tun.ply.gg")

    def test_build_mrpack_from_listing(self):
        raw, fname = build_mrpack_from_listing(
            {
                "name": "Cobble SMP",
                "address": "analyzing-polo.tun.ply.gg",
                "mc_version": "1.21.1",
                "loader": "fabric",
                "loader_version": "0.16.10",
                "client_mods": [
                    {
                        "name": "Simple Voice Chat",
                        "filename": "voicechat.jar",
                        "download_url": "https://cdn.modrinth.com/data/9eGKb6K1/versions/abc/voicechat.jar",
                        "sha1": "a" * 40,
                        "size_bytes": 12345,
                    }
                ],
            }
        )
        self.assertTrue(fname.endswith(".mrpack"))
        with zipfile.ZipFile(BytesIO(raw)) as zf:
            idx = json.loads(zf.read("modrinth.index.json"))
            self.assertEqual(idx["dependencies"]["minecraft"], "1.21.1")
            self.assertEqual(idx["dependencies"]["fabric-loader"], "0.16.10")
            self.assertEqual(len(idx["files"]), 1)
            self.assertEqual(idx["files"][0]["path"], "mods/voicechat.jar")

    def test_public_address_and_registry_validation(self):
        self.assertTrue(is_safe_public_address("analyzing-polo.tun.ply.gg"))
        self.assertTrue(is_safe_public_address("play.myserver.net:25565"))
        self.assertFalse(is_safe_public_address("localhost:25565"))
        self.assertFalse(is_safe_public_address("127.0.0.1"))
        self.assertFalse(is_safe_public_address("192.168.1.25"))
        self.assertFalse(is_safe_public_address("10.0.0.8"))
        self.assertFalse(is_safe_public_address("notadomain"))

        self.assertEqual(
            validate_registry_url("https://alauncher-public-directory.workers.dev/"),
            "https://alauncher-public-directory.workers.dev",
        )
        self.assertEqual(validate_registry_url("http://127.0.0.1:8787"), "http://127.0.0.1:8787")
        with self.assertRaises(ValueError):
            validate_registry_url("http://example.com")

    def test_remote_coadmin_blocks_host_sklauncher_routes(self):
        self.assertIsNotNone(is_remote_request_blocked_route("GET", "/api/sklauncher/status", True))
        self.assertIsNotNone(
            is_remote_request_blocked_route("POST", "/api/public-servers/join-sklauncher", False)
        )


if __name__ == "__main__":
    unittest.main()
