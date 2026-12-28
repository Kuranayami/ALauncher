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
    apply_resource_pack_config,
    delete_server_file_entry,
    get_resource_pack_config,
    list_server_files,
    read_server_text_file,
    validate_and_save_server_icon,
    validate_resource_pack_url,
    write_server_text_file,
)
from backend.main import app
from backend.process_manager import parse_player_log_event, strip_console_formatting
from backend.remote_share import (
    REMOTE_SESSION_COOKIE,
    RemoteShareManager,
    is_cloudflare_or_proxied_request,
    is_remote_request_blocked_route,
    remote_share_manager,
    validate_friend_invite_url,
)
from backend.security import (
    clean_subprocess_env,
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
        self.assertEqual(validate_mc_username(".itsurboynelvin"), ".itsurboynelvin")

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

    def test_remote_url_validation_and_proxy_detection(self) -> None:
        good = "https://cool-server-123.trycloudflare.com/?invite=abc123"
        self.assertEqual(validate_friend_invite_url(good), good)
        for bad in (
            "",
            "http://cool-server-123.trycloudflare.com/?invite=abc",
            "https://evil.example/?invite=abc",
            "https://trycloudflare.com.evil.example/?invite=abc",
            "javascript:alert(1)",
        ):
            with self.assertRaises(ValueError):
                validate_friend_invite_url(bad)

        self.assertTrue(is_cloudflare_or_proxied_request({"host": "abc.trycloudflare.com"}))
        self.assertTrue(
            is_cloudflare_or_proxied_request({"host": "127.0.0.1:8765", "cf-connecting-ip": "1.2.3.4"})
        )
        self.assertTrue(
            is_cloudflare_or_proxied_request({"host": "127.0.0.1:8765", "x-forwarded-for": "1.2.3.4"})
        )
        self.assertFalse(is_cloudflare_or_proxied_request({"host": "127.0.0.1:8765"}))

    def test_remote_share_middleware_auth_and_permissions(self) -> None:
        # 1. When offline, any proxied request is blocked (403) even with spoofed Host: 127.0.0.1
        r_offline = self.client.get(
            "/api/system/info",
            headers={"Host": "127.0.0.1:8765", "CF-Connecting-IP": "1.2.3.4"},
        )
        self.assertEqual(r_offline.status_code, 403)

        # Simulate an active Cloudflare Quick Tunnel session safely without spawning cloudflared
        orig_is_running = remote_share_manager.is_running
        orig_host = remote_share_manager._public_host
        orig_url = remote_share_manager._public_url
        orig_token = remote_share_manager._invite_token
        orig_safe = remote_share_manager._safe_mode
        orig_sessions = dict(remote_share_manager._sessions)
        orig_failures = dict(remote_share_manager._auth_failures)

        try:
            remote_share_manager.is_running = lambda: True  # type: ignore[method-assign]
            remote_share_manager._public_host = "demo-room.trycloudflare.com"
            remote_share_manager._public_url = "https://demo-room.trycloudflare.com"
            remote_share_manager._invite_token = "secret-invite-token-xyz"
            remote_share_manager._safe_mode = True
            remote_share_manager._sessions = {}
            remote_share_manager._auth_failures = {}

            remote_headers = {
                "Host": "demo-room.trycloudflare.com",
                "CF-Connecting-IP": "203.0.113.10",
            }

            # 2. Host spoofing over Cloudflare proxy still fails
            r_spoof = self.client.get(
                "/api/servers",
                headers={"Host": "127.0.0.1:8765", "CF-Connecting-IP": "203.0.113.10"},
            )
            self.assertEqual(r_spoof.status_code, 403)

            # 3. Unauthenticated remote API call -> 401
            r_unauth = self.client.get("/api/servers", headers=remote_headers)
            self.assertEqual(r_unauth.status_code, 401)

            # 4. Invalid ?invite= redirects and strips query param
            r_bad_invite = self.client.get(
                "/?invite=wrong",
                headers=remote_headers,
                follow_redirects=False,
            )
            self.assertEqual(r_bad_invite.status_code, 302)
            self.assertEqual(r_bad_invite.headers.get("location"), "/?remote_error=invalid_invite")

            # 5. Valid ?invite= sets HttpOnly + Secure + SameSite=Lax cookie and redirects to /
            r_ok_invite = self.client.get(
                "/?invite=secret-invite-token-xyz",
                headers=remote_headers,
                follow_redirects=False,
            )
            self.assertEqual(r_ok_invite.status_code, 302)
            self.assertEqual(r_ok_invite.headers.get("location"), "/")
            set_cookie = r_ok_invite.headers.get("set-cookie", "")
            self.assertIn(f"{REMOTE_SESSION_COOKIE}=", set_cookie)
            self.assertIn("HttpOnly", set_cookie)
            self.assertIn("Secure", set_cookie)
            self.assertIn("samesite=lax", set_cookie.lower())

            cookie_val = r_ok_invite.cookies.get(REMOTE_SESSION_COOKIE)
            self.assertTrue(cookie_val)
            authed_headers = {**remote_headers, "Cookie": f"{REMOTE_SESSION_COOKIE}={cookie_val}"}

            # 6. Cross-origin state-changing request over remote tunnel is blocked
            r_csrf = self.client.post(
                "/api/servers/demo/start",
                headers={**authed_headers, "Origin": "https://evil.example"},
            )
            self.assertEqual(r_csrf.status_code, 403)

            # 7. Allowed read endpoint succeeds with valid cookie
            r_session = self.client.get("/api/remote/session", headers=authed_headers)
            self.assertEqual(r_session.status_code, 200)
            self.assertTrue(r_session.json().get("is_remote"))
            self.assertTrue(r_session.json().get("authenticated"))

            r_list = self.client.get("/api/servers", headers=authed_headers)
            self.assertEqual(r_list.status_code, 200)

            # 8. Host-only endpoints always blocked even when authenticated
            for path, method in (
                ("/api/system/shutdown", "POST"),
                ("/api/settings", "GET"),
                ("/api/servers/import/folder", "POST"),
                ("/api/remote/status", "GET"),
            ):
                r_blk = self.client.request(method, path, headers=authed_headers)
                self.assertEqual(r_blk.status_code, 403, f"Expected 403 for {method} {path}")

            # 9. Safe Co-Admin blocks destructive routes when ON, allows past middleware when OFF
            for path, method in (
                ("/api/servers/test-srv", "DELETE"),
                ("/api/servers/test-srv/files", "DELETE"),
                ("/api/servers/test-srv/worlds/reset", "POST"),
                ("/api/servers/test-srv/backups/b.zip/restore", "POST"),
            ):
                self.assertIsNotNone(is_remote_request_blocked_route(method, path, safe_mode=True))
                self.assertIsNone(is_remote_request_blocked_route(method, path, safe_mode=False))

            # 10. Rate limit triggers after repeated bad invites
            mgr = RemoteShareManager()
            mgr.is_running = lambda: True  # type: ignore[method-assign]
            mgr._invite_token = "real-token"
            for _ in range(10):
                sid, err = mgr.redeem_invite_token("bad", "198.51.100.7", "UA")
                self.assertIsNone(sid)
                self.assertIsNotNone(err)
            sid, err = mgr.redeem_invite_token("real-token", "198.51.100.7", "UA")
            self.assertIsNone(sid)
            self.assertIn("Too many invalid attempts", err or "")
        finally:
            remote_share_manager.is_running = orig_is_running  # type: ignore[method-assign]
            remote_share_manager._public_host = orig_host
            remote_share_manager._public_url = orig_url
            remote_share_manager._invite_token = orig_token
            remote_share_manager._safe_mode = orig_safe
            remote_share_manager._sessions = orig_sessions
            remote_share_manager._auth_failures = orig_failures

    def test_clean_subprocess_env_scrubs_pyinstaller_linux_ld_path(self) -> None:
        from unittest import mock

        with mock.patch("backend.security.platform.system", return_value="Linux"):
            with mock.patch.dict(
                os.environ,
                {"LD_LIBRARY_PATH": "/tmp/_MEIabc123", "PATH": "/usr/bin"},
                clear=True,
            ):
                env = clean_subprocess_env()
                self.assertNotIn("LD_LIBRARY_PATH", env)

            with mock.patch.dict(
                os.environ,
                {
                    "LD_LIBRARY_PATH": "/tmp/_MEIabc123",
                    "LD_LIBRARY_PATH_ORIG": "/usr/lib/custom",
                },
                clear=True,
            ):
                env2 = clean_subprocess_env()
                self.assertEqual(env2.get("LD_LIBRARY_PATH"), "/usr/lib/custom")

    def test_player_monitoring_ansi_paper26_and_floodgate(self) -> None:
        # Exact Paper 26.3 + Floodgate / GeyserMC console lines with ANSI color codes
        line_bedrock_join = "[19:30:24 INFO]: System chat: \x1b[38;5;11m.itsurboynelvin joined the game\x1b[0m"
        clean_bj = strip_console_formatting(line_bedrock_join)
        self.assertNotIn("\x1b", clean_bj)
        self.assertEqual(parse_player_log_event(clean_bj), ("join", ".itsurboynelvin"))

        line_java_join = "[19:31:08 INFO]: System chat: \x1b[38;5;11mBanea joined the game\x1b[0m"
        self.assertEqual(
            parse_player_log_event(strip_console_formatting(line_java_join)),
            ("join", "Banea"),
        )

        line_entity = "[19:31:08 INFO]: Banea[/112.204.102.149:53772] logged in with entity id 270 at ([minecraft:overworld]0, 64, 0)"
        self.assertEqual(parse_player_log_event(line_entity), ("join", "Banea"))

        line_entity_ipv6 = "[19:30:24 INFO]: .itsurboynelvin[/[2001:4451:8784:6e00:e854:7fff:fed2:b990]:0] logged in with entity id 12 at ([minecraft:overworld]511.5, 81.0, 1870.5)"
        self.assertEqual(parse_player_log_event(line_entity_ipv6), ("join", ".itsurboynelvin"))

        line_lost = "[19:31:20 INFO]: .itsurboynelvin lost connection: Disconnected"
        self.assertEqual(parse_player_log_event(line_lost), ("leave", ".itsurboynelvin"))

        line_left = "[19:31:20 INFO]: System chat: \x1b[38;5;11m.itsurboynelvin left the game\x1b[0m"
        self.assertEqual(
            parse_player_log_event(strip_console_formatting(line_left)),
            ("leave", ".itsurboynelvin"),
        )

        # /list sync parsing (online players & empty)
        line_list = "[19:32:00 INFO]: There are 2 of a max of 10 players online: .itsurboynelvin, Banea"
        self.assertEqual(parse_player_log_event(line_list), ("sync", {".itsurboynelvin", "Banea"}))

        line_empty = "[19:33:00 INFO]: There are 0 of a max of 10 players online:"
        self.assertEqual(parse_player_log_event(line_empty), ("sync", set()))

    def test_resource_pack_url_ssrf_and_properties_config(self) -> None:
        for bad_url in (
            "http://example.com/pack.zip",
            "https://127.0.0.1/pack.zip",
            "https://192.168.1.5/pack.zip",
            "https://169.254.169.254/latest/meta-data",
            "file:///etc/passwd",
        ):
            with self.assertRaises(ValueError):
                validate_resource_pack_url(bad_url)

        good_url = "https://cdn.modrinth.com/data/demo/versions/v1/pack.zip"
        self.assertEqual(validate_resource_pack_url(good_url), good_url)

        with tempfile.TemporaryDirectory() as td:
            srv = Path(td)
            sha1 = "a" * 40
            saved = apply_resource_pack_config(
                srv, good_url, sha1=sha1, require_resource_pack=True, prompt="Enjoy our textures!"
            )
            self.assertEqual(saved["url"], good_url)
            self.assertEqual(saved["sha1"], sha1)
            self.assertTrue(saved["require_resource_pack"])
            self.assertEqual(saved["prompt"], "Enjoy our textures!")

            with self.assertRaises(ValueError):
                apply_resource_pack_config(srv, good_url, sha1="not-a-valid-sha1")

            cleared = apply_resource_pack_config(srv, "", sha1="", require_resource_pack=False, prompt="")
            self.assertEqual(cleared["url"], "")
            self.assertEqual(cleared["sha1"], "")
            self.assertFalse(cleared["require_resource_pack"])
            self.assertEqual(get_resource_pack_config(srv)["url"], "")


if __name__ == "__main__":
    unittest.main()
