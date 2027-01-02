from __future__ import annotations

import io
import tarfile
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

from fastapi.testclient import TestClient

from backend.app_updater import (
    _extract_sha256_digest,
    _safe_extract_tar_gz,
    is_newer_version,
    parse_version_tuple,
    select_release_asset,
)
from backend.main import app
from backend.remote_share import is_remote_request_blocked_route


class AppUpdaterTests(unittest.TestCase):
    def test_version_parsing_and_comparison(self):
        self.assertEqual(parse_version_tuple("v1.2.1"), (1, 2, 1))
        self.assertEqual(parse_version_tuple("1.2.0"), (1, 2, 0))
        self.assertEqual(parse_version_tuple("v2.10.3-beta1"), (2, 10, 3, 1))

        self.assertTrue(is_newer_version("v1.2.1", "1.2.0"))
        self.assertTrue(is_newer_version("2.0.0", "1.9.9"))
        self.assertTrue(is_newer_version("1.2.0.1", "1.2.0"))
        self.assertFalse(is_newer_version("v1.2.0", "1.2.0"))
        self.assertFalse(is_newer_version("1.1.9", "1.2.0"))

    def test_select_release_asset_by_platform_mode(self):
        assets = [
            {
                "name": "ALauncher-Linux-x64.tar.gz",
                "size": 45_000_000,
                "browser_download_url": "https://github.com/Kuranayami/ALauncher/releases/download/v1.2.1/ALauncher-Linux-x64.tar.gz",
                "digest": "sha256:" + ("a" * 64),
            },
            {
                "name": "ALauncher.exe",
                "size": 52_000_000,
                "browser_download_url": "https://github.com/Kuranayami/ALauncher/releases/download/v1.2.1/ALauncher.exe",
                "digest": "sha256:" + ("b" * 64),
            },
        ]

        win = select_release_asset(assets, "windows_exe")
        self.assertIsNotNone(win)
        self.assertEqual(win["name"], "ALauncher.exe")
        self.assertEqual(_extract_sha256_digest(win), "b" * 64)

        lin = select_release_asset(assets, "linux_bundle")
        self.assertIsNotNone(lin)
        self.assertEqual(lin["name"], "ALauncher-Linux-x64.tar.gz")
        self.assertEqual(_extract_sha256_digest(lin), "a" * 64)

        self.assertIsNone(select_release_asset(assets, "git_source"))

    def test_safe_extract_tar_gz_blocks_traversal_and_extracts_valid(self):
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            tmp_path = Path(tmp)

            # 1. Valid archive succeeds
            good_tar = tmp_path / "good.tar.gz"
            with tarfile.open(good_tar, "w:gz") as tf:
                data = b"hello alauncher"
                info = tarfile.TarInfo("ALauncher/readme.txt")
                info.size = len(data)
                tf.addfile(info, io.BytesIO(data))

            good_out = tmp_path / "out_good"
            _safe_extract_tar_gz(good_tar, good_out)
            self.assertEqual((good_out / "ALauncher" / "readme.txt").read_bytes(), b"hello alauncher")

            # 2. Path traversal blocked
            bad_tar = tmp_path / "bad.tar.gz"
            with tarfile.open(bad_tar, "w:gz") as tf:
                data = b"pwned"
                info = tarfile.TarInfo("../evil.txt")
                info.size = len(data)
                tf.addfile(info, io.BytesIO(data))

            bad_out = tmp_path / "out_bad"
            with self.assertRaises(RuntimeError):
                _safe_extract_tar_gz(bad_tar, bad_out)
            self.assertFalse((tmp_path / "evil.txt").exists())

    def test_remote_coadmin_blocks_app_update_apply(self):
        self.assertIsNotNone(
            is_remote_request_blocked_route("POST", "/api/app/update/apply", True)
        )
        self.assertIsNotNone(
            is_remote_request_blocked_route("POST", "/api/app/update/apply", False)
        )

    def test_api_check_update_endpoint_parses_release(self):
        fake_release = {
            "tag_name": "v1.3.0",
            "name": "ALauncher v1.3.0 — Auto-Updater",
            "body": "## What's New\n- One-click self-updater",
            "published_at": "2027-01-03T12:00:00Z",
            "html_url": "https://github.com/Kuranayami/ALauncher/releases/tag/v1.3.0",
            "assets": [
                {
                    "name": "ALauncher.exe",
                    "size": 55_123_456,
                    "browser_download_url": "https://github.com/Kuranayami/ALauncher/releases/download/v1.3.0/ALauncher.exe",
                    "digest": "sha256:" + ("c" * 64),
                }
            ],
        }

        mock_resp = MagicMock()
        mock_resp.raise_for_status.return_value = None
        mock_resp.json.return_value = fake_release

        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client.__aenter__.return_value = mock_client
        mock_client.__aexit__.return_value = None

        with (
            patch("backend.app_updater.httpx.AsyncClient", return_value=mock_client),
            patch("backend.app_updater.detect_install_mode", return_value="windows_exe"),
            patch("backend.app_updater.APP_VERSION", "1.2.0"),
        ):
            client = TestClient(app, base_url="http://127.0.0.1:8765")
            r = client.get("/api/app/update/check")
            self.assertEqual(r.status_code, 200)
            body = r.json()
            self.assertTrue(body["checked"])
            self.assertTrue(body["update_available"])
            self.assertEqual(body["current_version"], "1.2.0")
            self.assertEqual(body["latest_version"], "1.3.0")
            self.assertEqual(body["asset_name"], "ALauncher.exe")
            self.assertEqual(body["asset_sha256"], "c" * 64)
            self.assertTrue(body["can_auto_update"])
            self.assertTrue(body["asset_ready"])

    def test_windows_exe_swap_script_actually_executes_and_replaces_file(self):
        import platform
        import subprocess
        import sys
        import time

        if platform.system().lower() != "windows":
            self.skipTest("Windows-only live PowerShell swap test")

        from backend import app_updater

        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
            tmp_path = Path(tmp)
            target_exe = tmp_path / "ALauncher.exe"
            staged_exe = tmp_path / "ALauncher-new.exe"
            target_exe.write_bytes(b"MZ-OLD-VERSION-1.3.0")
            staged_exe.write_bytes(b"MZ-NEW-VERSION-1.3.2-REPLACED")

            # Spawn a short-lived dummy process so the swap script actually waits for PID exit
            dummy = subprocess.Popen(
                [sys.executable, "-c", "import time; time.sleep(0.4)"],
                creationflags=subprocess.CREATE_NO_WINDOW,
            )

            with patch.object(app_updater, "UPDATES_DIR", tmp_path / "updates"):
                app_updater._schedule_windows_exe_swap(
                    staged_exe,
                    target_exe,
                    dummy.pid,
                    [],
                    parent_pid=0,
                    relaunch=False,
                )

            dummy.wait(timeout=5)
            # Wait up to 20s for PowerShell cold-start and file swap under load
            deadline = time.time() + 20.0
            while time.time() < deadline:
                if target_exe.exists() and target_exe.read_bytes() == b"MZ-NEW-VERSION-1.3.2-REPLACED":
                    break
                time.sleep(0.25)

            self.assertEqual(target_exe.read_bytes(), b"MZ-NEW-VERSION-1.3.2-REPLACED")
            self.assertFalse(staged_exe.exists())
            self.assertTrue((tmp_path / "updates" / "last-update.log").exists())


if __name__ == "__main__":
    unittest.main()
