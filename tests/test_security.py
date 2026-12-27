from __future__ import annotations

import io
import os
import stat
import struct
import tempfile
import unittest
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from backend.config import safe_resolve_child
from backend.crash_analyzer import analyze_server_crashes
from backend.discord_alerts import validate_discord_webhook_url
from backend.file_world_manager import (
    delete_server_file_entry,
    list_server_files,
    read_server_text_file,
    validate_and_save_server_icon,
    write_server_text_file,
)
from backend.main import app
from backend.security import (
    safe_extract_zip_member,
    sanitize_bat_title,
    sanitize_single_line,
    validate_download_url,
    validate_ip_address,
    validate_java_executable_path,
    validate_launch_spec,
    validate_mc_username,
    validate_safe_server_directory,
    validate_url_segment,
)


def _make_minimal_png(width: int, height: int) -> bytes:
    """Build a minimal syntactically valid PNG header + IHDR chunk for icon validation tests."""
    sig = b"\x89PNG\r\n\x1a\n"
    ihdr_data = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    ihdr = struct.pack(">I", len(ihdr_data)) + b"IHDR" + ihdr_data + b"\x00\x00\x00\x00"
    iend = struct.pack(">I", 0) + b"IEND" + b"\xae\x42\x60\x82"
    return sig + ihdr + iend


class SecurityAndFeatureTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def test_dns_rebinding_and_security_headers(self) -> None:
        r_bad = self.client.get("/api/system/info", headers={"Host": "evil.example"})
        self.assertEqual(r_bad.status_code, 403)

        r_ok = self.client.get("/api/system/info", headers={"Host": "127.0.0.1:8765"})
        self.assertEqual(r_ok.status_code, 200)
        self.assertEqual(r_ok.headers.get("x-content-type-options"), "nosniff")
        self.assertEqual(r_ok.headers.get("x-frame-options"), "DENY")
        self.assertEqual(r_ok.headers.get("referrer-policy"), "no-referrer")
        self.assertEqual(r_ok.headers.get("cross-origin-resource-policy"), "same-origin")

    def test_csrf_and_cross_site_websocket_blocked(self) -> None:
        r1 = self.client.post(
            "/api/servers/import/inspect-folder",
            json={"folder_path": "/tmp"},
            headers={"Host": "127.0.0.1:8765", "Origin": "https://attacker.example"},
        )
        self.assertEqual(r1.status_code, 403)

        r2 = self.client.post(
            "/api/servers/import/inspect-folder",
            json={"folder_path": "/tmp"},
            headers={"Host": "127.0.0.1:8765", "Sec-Fetch-Site": "cross-site"},
        )
        self.assertEqual(r2.status_code, 403)

        r3 = self.client.post(
            "/api/system/shutdown",
            headers={"Host": "127.0.0.1:8765", "Origin": "https://attacker.example"},
        )
        self.assertEqual(r3.status_code, 403)

        rejected = False
        try:
            with self.client.websocket_connect(
                "/ws/servers/nonexistent/console",
                headers={"Host": "127.0.0.1:8765", "Origin": "https://attacker.example"},
            ):
                pass
        except Exception:
            rejected = True
        self.assertTrue(rejected, "Cross-origin WebSocket should be rejected")

    def test_settings_mask_secrets(self) -> None:
        r = self.client.get("/api/settings", headers={"Host": "127.0.0.1:8765"})
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertEqual(body.get("curseforge_api_key"), "")
        self.assertEqual(body.get("discord_webhook_url"), "")

    def test_protected_directories_blocked(self) -> None:
        root_dir = Path("C:\\") if os.name == "nt" else Path("/")
        for bad in (root_dir, Path.home(), Path.cwd()):
            with self.assertRaises(ValueError):
                validate_safe_server_directory(bad)
            with self.assertRaises(ValueError):
                validate_safe_server_directory(bad, for_deletion=True)

    def test_ssrf_download_and_discord_webhook_allowlists(self) -> None:
        for bad_url in (
            "http://cdn.modrinth.com/mod.jar",
            "https://127.0.0.1:8765/api/settings",
            "https://169.254.169.254/latest/meta-data",
            "https://evil.example/payload.jar",
        ):
            with self.assertRaises(ValueError):
                validate_download_url(bad_url)

        self.assertTrue(validate_download_url("https://cdn.modrinth.com/data/a/mod.jar").startswith("https://"))
        self.assertTrue(validate_download_url("https://download.geysermc.org/v2/projects/geyser").startswith("https://"))

        for bad_wh in (
            "http://discord.com/api/webhooks/123456789012345678/abcdef123456789012345678",
            "https://evil.example/api/webhooks/123456789012345678/abcdef123456789012345678",
            "https://127.0.0.1/api/webhooks/123456789012345678/abcdef123456789012345678",
        ):
            with self.assertRaises(ValueError):
                validate_discord_webhook_url(bad_wh)

        good_wh = "https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"
        self.assertEqual(validate_discord_webhook_url(good_wh), good_wh)

    def test_path_traversal_zip_symlink_and_zip_bomb(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            with self.assertRaises(ValueError):
                safe_resolve_child(base, "../escape.txt")
            with self.assertRaises(ValueError):
                safe_resolve_child(base, "C:/Windows/win.ini")
            with self.assertRaises(ValueError):
                validate_launch_spec(base, {"mode": "jar", "target": "../evil.jar"})
            with self.assertRaises(ValueError):
                validate_launch_spec(base, {"mode": "jar", "target": "run.bat"})
            self.assertEqual(
                validate_launch_spec(base, {"mode": "jar", "target": "server.jar"}),
                {"mode": "jar", "target": "server.jar"},
            )

            buf = io.BytesIO()
            with zipfile.ZipFile(buf, "w") as zf:
                sym = zipfile.ZipInfo("link.txt")
                sym.external_attr = (stat.S_IFLNK | 0o777) << 16
                zf.writestr(sym, "/etc/passwd")
                zf.writestr("big.txt", "A" * 2048)
            buf.seek(0)
            with zipfile.ZipFile(buf, "r") as zf:
                with self.assertRaises(ValueError):
                    safe_extract_zip_member(zf, zf.getinfo("link.txt"), base / "link.txt", 10_000)
                with self.assertRaises(ValueError):
                    safe_extract_zip_member(zf, zf.getinfo("big.txt"), base / "big.txt", 512)

    def test_input_sanitization_and_java_validation(self) -> None:
        self.assertNotIn("&", sanitize_bat_title("SMP & calc.exe %PATH%\r\nwhoami"))
        self.assertNotIn("%", sanitize_bat_title("SMP & calc.exe %PATH%\r\nwhoami"))
        self.assertNotIn("\n", sanitize_single_line("say hi\nop evil"))

        with self.assertRaises(ValueError):
            validate_mc_username("Steve\nop evil")
        self.assertEqual(validate_mc_username("Notch_123"), "Notch_123")

        with self.assertRaises(ValueError):
            validate_ip_address("1.2.3.4\nop evil")
        self.assertEqual(validate_ip_address("192.168.1.5"), "192.168.1.5")

        with self.assertRaises(ValueError):
            validate_url_segment("../../etc/passwd")

        with tempfile.TemporaryDirectory() as td:
            fake_exe = Path(td) / "cmd.exe"
            fake_exe.write_bytes(b"test")
            with self.assertRaises(ValueError):
                validate_java_executable_path(str(fake_exe))

    def test_file_editor_icon_validation_and_crash_analyzer(self) -> None:
        with tempfile.TemporaryDirectory() as td:
            srv = Path(td)
            # Scoped config file write/read/list + protected deletion
            write_server_text_file(srv, "config/demo.toml", "enabled = true\n")
            listing = list_server_files(srv, "config")
            self.assertEqual(len(listing["entries"]), 1)
            self.assertEqual(read_server_text_file(srv, "config/demo.toml")["content"], "enabled = true\n")

            with self.assertRaises(ValueError):
                read_server_text_file(srv, "../outside.txt")
            with self.assertRaises(ValueError):
                write_server_text_file(srv, "mods/evil.jar", "not-text")
            (srv / "server.jar").write_bytes(b"jar")
            with self.assertRaises(ValueError):
                delete_server_file_entry(srv, "server.jar")

            # Strict 64x64 PNG validation for server-icon.png
            with self.assertRaises(ValueError):
                validate_and_save_server_icon(srv, b"not-a-png")
            with self.assertRaises(ValueError):
                validate_and_save_server_icon(srv, _make_minimal_png(128, 128))
            saved = validate_and_save_server_icon(srv, _make_minimal_png(64, 64))
            self.assertEqual(saved["width"], 64)
            self.assertEqual(saved["height"], 64)

            # Crash analyzer recognizes client-only mod, Java version & port conflict
            logs = [
                {"line": "java.lang.NoClassDefFoundError: net/minecraft/client/gui/screens/Screen"},
                {"line": "UnsupportedClassVersionError: compiled by a more recent version (class file version 65.0)"},
                {"line": "**** FAILED TO BIND TO PORT! Address already in use"},
            ]
            diag = analyze_server_crashes(srv, recent_console_logs=logs, loader="fabric")
            ids = {f["id"] for f in diag["findings"]}
            self.assertIn("client_only_mod", ids)
            self.assertIn("wrong_java_version", ids)
            self.assertIn("port_in_use", ids)


if __name__ == "__main__":
    unittest.main()
