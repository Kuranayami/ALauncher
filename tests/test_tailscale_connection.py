from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.main import app
from backend.remote_share import is_remote_request_blocked_route
from backend.tailscale_manager import (
    TailscaleManager,
    redact_tailscale_secrets,
    validate_tailscale_domain,
    validate_tailscale_invite_url,
)


class TailscaleAndPerServerConnectionTests(unittest.TestCase):
    def test_validate_tailscale_domain_enforces_full_ts_net(self):
        self.assertEqual(
            validate_tailscale_domain("My-Host.Tail1234.ts.net."),
            "my-host.tail1234.ts.net",
        )
        self.assertEqual(
            validate_tailscale_domain("my-pc.tail9a8b.ts.net:25565"),
            "my-pc.tail9a8b.ts.net",
        )
        self.assertEqual(validate_tailscale_domain(""), "")

        # Short machine name rejected
        with self.assertRaises(ValueError):
            validate_tailscale_domain("my-pc")
        # Bare Tailscale CGNAT IP rejected
        with self.assertRaises(ValueError):
            validate_tailscale_domain("100.64.0.12")
        # Non-ts.net domain rejected
        with self.assertRaises(ValueError):
            validate_tailscale_domain("example.com")

    def test_validate_tailscale_invite_url_strict_host(self):
        valid = "https://login.tailscale.com/admin/invite/abcDEF123456"
        self.assertEqual(validate_tailscale_invite_url(valid), valid)
        self.assertEqual(validate_tailscale_invite_url(""), "")

        with self.assertRaises(ValueError):
            validate_tailscale_invite_url("http://login.tailscale.com/admin/invite/abc")
        with self.assertRaises(ValueError):
            validate_tailscale_invite_url("https://evil.example.com/admin/invite/abc")

    def test_activity_log_never_records_invite_links_or_keys(self):
        mgr = TailscaleManager()
        secret_url = "https://login.tailscale.com/admin/invite/SUPERSECRET999"
        secret_key = "tskey-auth-k1234567890ABCDEF"
        mgr._log("info", f"Tried opening {secret_url} with {secret_key}")

        self.assertEqual(len(mgr._logs), 1)
        logged = mgr._logs[0]["message"]
        self.assertNotIn("SUPERSECRET999", logged)
        self.assertNotIn("tskey-auth", logged)
        self.assertIn("[redacted-tailscale-link]", logged)
        self.assertNotIn("SUPERSECRET999", redact_tailscale_secrets(secret_url))

    def test_remote_coadmin_blocks_host_tailscale_actions(self):
        self.assertIsNotNone(is_remote_request_blocked_route("POST", "/api/tailscale/install", True))
        self.assertIsNotNone(is_remote_request_blocked_route("POST", "/api/tailscale/login", False))
        self.assertIsNotNone(
            is_remote_request_blocked_route("POST", "/api/tailscale/open-invite", True)
        )
        self.assertIsNotNone(
            is_remote_request_blocked_route("POST", "/api/tailscale/auto-setup", True)
        )
        self.assertIsNotNone(
            is_remote_request_blocked_route("POST", "/api/tailscale/auto-fill", False)
        )
        self.assertIsNotNone(
            is_remote_request_blocked_route("POST", "/api/tailscale/open-share-console", True)
        )

    def test_per_server_connection_methods_crud_and_secret_masking(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            srv_dir = tmp_path / "servers" / "test-smp"
            srv_dir.mkdir(parents=True)
            (srv_dir / "server.properties").write_text("server-port=25565\n", encoding="utf-8")
            (srv_dir / "eula.txt").write_text("eula=true\n", encoding="utf-8")
            idx_file = tmp_path / "servers.json"
            idx_file.write_text(
                json.dumps(
                    {
                        "test-smp": {
                            "id": "test-smp",
                            "name": "Test SMP",
                            "loader": "paper",
                            "mc_version": "1.21.4",
                            "port": 25565,
                            "created_at": "2027-01-02T10:00:00Z",
                        }
                    }
                ),
                encoding="utf-8",
            )

            with (
                patch("backend.config.SERVERS_INDEX_FILE", idx_file),
                patch("backend.config.SERVERS_DIR", tmp_path / "servers"),
                patch("backend.config.DATA_DIR", tmp_path),
            ):
                client = TestClient(app, base_url="http://127.0.0.1:8765")

                # 1. Default: playit.gg only
                r0 = client.get("/api/servers/test-smp")
                self.assertEqual(r0.status_code, 200)
                cm0 = r0.json()["connection_methods"]
                self.assertTrue(cm0["playit_enabled"])
                self.assertFalse(cm0["tailscale_enabled"])
                self.assertFalse(cm0["has_tailscale_invite"])

                # 2. Enable both + save .ts.net domain & reusable invite link
                secret_invite = "https://login.tailscale.com/admin/invite/REUSABLE777"
                r1 = client.put(
                    "/api/servers/test-smp/connection-methods",
                    json={
                        "playit_enabled": True,
                        "tailscale_enabled": True,
                        "tailscale_domain": "host-pc.tail5678.ts.net",
                        "tailscale_invite_url": secret_invite,
                    },
                )
                self.assertEqual(r1.status_code, 200)
                cm1 = r1.json()["connection_methods"]
                self.assertTrue(cm1["playit_enabled"])
                self.assertTrue(cm1["tailscale_enabled"])
                self.assertEqual(cm1["tailscale_domain"], "host-pc.tail5678.ts.net")
                self.assertEqual(cm1["tailscale_address"], "host-pc.tail5678.ts.net:25565")
                self.assertTrue(cm1["has_tailscale_invite"])
                # Raw invite link MUST NOT appear in server payload!
                self.assertNotIn("REUSABLE777", r1.text)

                # 3. Dedicated invite fetch returns it on explicit wizard Step 4 request
                r_inv = client.get("/api/servers/test-smp/connection-methods/invite")
                self.assertEqual(r_inv.status_code, 200)
                self.assertEqual(r_inv.json()["invite_url"], secret_invite)

                # 4. Toggle to Tailscale only
                r2 = client.put(
                    "/api/servers/test-smp/connection-methods",
                    json={"playit_enabled": False, "tailscale_enabled": True},
                )
                self.assertEqual(r2.status_code, 200)
                self.assertFalse(r2.json()["connection_methods"]["playit_enabled"])
                self.assertTrue(r2.json()["connection_methods"]["tailscale_enabled"])

                # 5. Reject bare IP for .ts.net domain
                r_bad = client.put(
                    "/api/servers/test-smp/connection-methods",
                    json={"tailscale_domain": "100.64.1.5"},
                )
                self.assertEqual(r_bad.status_code, 400)

    def test_auto_fill_tailscale_populates_server_settings(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            srv_dir = tmp_path / "servers" / "auto-smp"
            srv_dir.mkdir(parents=True)
            (srv_dir / "server.properties").write_text("server-port=25565\n", encoding="utf-8")
            (srv_dir / "eula.txt").write_text("eula=true\n", encoding="utf-8")
            idx_file = tmp_path / "servers.json"
            idx_file.write_text(
                json.dumps(
                    {
                        "auto-smp": {
                            "id": "auto-smp",
                            "name": "Auto SMP",
                            "loader": "paper",
                            "mc_version": "1.21.4",
                            "port": 25565,
                            "created_at": "2027-01-02T10:00:00Z",
                        }
                    }
                ),
                encoding="utf-8",
            )

            fake_status = {
                "installed": True,
                "version": "1.106.6",
                "logged_in": True,
                "self_dns_name": "gaming-pc.tail9999.ts.net",
                "self_ip": "100.90.10.20",
                "share_console_url": "https://login.tailscale.com/admin/machines/100.90.10.20",
                "magic_dns_enabled": True,
            }

            with (
                patch("backend.config.SERVERS_INDEX_FILE", idx_file),
                patch("backend.config.SERVERS_DIR", tmp_path / "servers"),
                patch("backend.config.DATA_DIR", tmp_path),
                patch("backend.main.tailscale_manager.get_status", return_value=fake_status),
            ):
                client = TestClient(app, base_url="http://127.0.0.1:8765")
                r = client.post(
                    "/api/tailscale/auto-fill",
                    json={"server_id": "auto-smp", "apply_all": False, "enable_tailscale": True},
                )
                self.assertEqual(r.status_code, 200)
                data = r.json()
                self.assertTrue(data["ready"])
                self.assertEqual(data["domain"], "gaming-pc.tail9999.ts.net")
                self.assertEqual(len(data["updated_servers"]), 1)
                cm = data["updated_servers"][0]["connection_methods"]
                self.assertTrue(cm["playit_enabled"])
                self.assertTrue(cm["tailscale_enabled"])
                self.assertEqual(cm["tailscale_domain"], "gaming-pc.tail9999.ts.net")
                self.assertEqual(cm["tailscale_address"], "gaming-pc.tail9999.ts.net:25565")

    def test_go_public_with_tailscale_only_without_playit(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            srv_dir = tmp_path / "servers" / "ts-pub"
            srv_dir.mkdir(parents=True)
            (srv_dir / "server.properties").write_text("server-port=25565\n", encoding="utf-8")
            (srv_dir / "eula.txt").write_text("eula=true\n", encoding="utf-8")
            idx_file = tmp_path / "servers.json"
            idx_file.write_text(
                json.dumps(
                    {
                        "ts-pub": {
                            "id": "ts-pub",
                            "name": "TS Public SMP",
                            "loader": "paper",
                            "mc_version": "1.21.4",
                            "port": 25565,
                            "created_at": "2027-01-02T10:00:00Z",
                        }
                    }
                ),
                encoding="utf-8",
            )

            invite = "https://login.tailscale.com/admin/invite/PUBINVITE123"
            with (
                patch("backend.config.SERVERS_INDEX_FILE", idx_file),
                patch("backend.config.SERVERS_DIR", tmp_path / "servers"),
                patch("backend.config.DATA_DIR", tmp_path),
                patch("backend.public_directory.pick_live_playit_addresses", return_value=("", "")),
                patch(
                    "backend.public_directory.publish_heartbeat_to_registry",
                    return_value={"published_remote": False, "reason": "test_mock"},
                ),
            ):
                client = TestClient(app, base_url="http://127.0.0.1:8765")
                r = client.post(
                    "/api/servers/ts-pub/visibility",
                    json={
                        "visibility": "public",
                        "publish_via": "tailscale",
                        "tailscale_domain": "host-pc.tail4321.ts.net",
                        "tailscale_invite_url": invite,
                    },
                )
                self.assertEqual(r.status_code, 200)
                body = r.json()
                self.assertEqual(body["visibility"], "public")
                self.assertFalse(body["needs_playit"])
                listing = body["listing"]
                self.assertEqual(listing["address"], "host-pc.tail4321.ts.net:25565")
                self.assertTrue(listing["tailscale_enabled"])
                self.assertFalse(listing["playit_enabled"])
                self.assertEqual(listing["tailscale_invite_url"], invite)


if __name__ == "__main__":
    unittest.main()
