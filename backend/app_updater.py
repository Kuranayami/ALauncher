from __future__ import annotations

import asyncio
import hashlib
import os
import platform
import re
import shutil
import subprocess
import sys
import tarfile
import time
from pathlib import Path
from typing import Any, Callable

import httpx

from .config import (
    APP_VERSION,
    DATA_DIR,
    IS_FROZEN,
    ROOT_DIR,
    USER_AGENT,
    ensure_dirs,
)
from .security import (
    MAX_ARCHIVE_FILES,
    MAX_RUNTIME_UNCOMPRESSED_BYTES,
    clean_subprocess_env,
    validate_download_url,
)

ProgressCb = Callable[[float, str], None]

GITHUB_REPO = "Kuranayami/ALauncher"
GITHUB_LATEST_RELEASE_API = f"https://api.github.com/repos/{GITHUB_REPO}/releases/latest"
RELEASES_PAGE_URL = f"https://github.com/{GITHUB_REPO}/releases/latest"
OFFICIAL_WEBSITE_URL = "https://kuralauncher.ai.studio/"
UPDATES_DIR = DATA_DIR / "updates"

_VERSION_NUMS_RE = re.compile(r"\d+")


def parse_version_tuple(raw: str) -> tuple[int, ...]:
    """Parse version tags like 'v1.2.1' or '1.2.0' into a comparable integer tuple."""
    nums = [int(n) for n in _VERSION_NUMS_RE.findall(str(raw or ""))]
    return tuple(nums[:4]) if nums else (0, 0, 0)


def is_newer_version(latest: str, current: str = APP_VERSION) -> bool:
    a = parse_version_tuple(latest)
    b = parse_version_tuple(current)
    max_len = max(len(a), len(b))
    a_pad = a + (0,) * (max_len - len(a))
    b_pad = b + (0,) * (max_len - len(b))
    return a_pad > b_pad


def detect_install_mode() -> str:
    """Return 'windows_exe', 'linux_bundle', 'git_source', or 'source'."""
    sys_name = platform.system().lower()
    if IS_FROZEN:
        if sys_name == "windows":
            return "windows_exe"
        if sys_name == "linux":
            return "linux_bundle"
        return "packaged"
    if (ROOT_DIR / ".git").exists():
        return "git_source"
    return "source"


def select_release_asset(assets: list[dict[str, Any]], mode: str) -> dict[str, Any] | None:
    """Pick the matching official GitHub Release asset for the current platform."""
    if mode == "windows_exe":
        for a in assets:
            name = str(a.get("name") or "")
            if name.lower() == "alauncher.exe":
                return a
        for a in assets:
            name = str(a.get("name") or "").lower()
            if name.endswith(".exe") and "alauncher" in name:
                return a
    elif mode == "linux_bundle":
        for a in assets:
            name = str(a.get("name") or "").lower()
            if "linux" in name and name.endswith(".tar.gz"):
                return a
    return None


def _extract_sha256_digest(asset: dict[str, Any]) -> str:
    raw = str(asset.get("digest") or "").strip().lower()
    if raw.startswith("sha256:") and len(raw) == 7 + 64:
        return raw[7:]
    return ""


async def check_for_app_update() -> dict[str, Any]:
    """Query official GitHub Releases API to see if a newer ALauncher version is available."""
    mode = detect_install_mode()
    current = APP_VERSION

    try:
        async with httpx.AsyncClient(
            timeout=12.0,
            follow_redirects=True,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "application/vnd.github+json",
            },
        ) as client:
            resp = await client.get(GITHUB_LATEST_RELEASE_API)
            resp.raise_for_status()
            rel = resp.json()
    except Exception as exc:
        return {
            "checked": False,
            "error": f"Could not reach GitHub Releases: {exc}",
            "current_version": current,
            "latest_version": current,
            "update_available": False,
            "install_mode": mode,
            "can_auto_update": mode in ("windows_exe", "linux_bundle", "git_source"),
            "release_url": RELEASES_PAGE_URL,
            "website_url": OFFICIAL_WEBSITE_URL,
        }

    tag = str(rel.get("tag_name") or "").strip()
    latest = tag.lstrip("vV") or current
    available = is_newer_version(latest, current)
    assets = rel.get("assets") if isinstance(rel.get("assets"), list) else []
    asset = select_release_asset(assets, mode)

    # Note: If release was just tagged, GitHub Actions may still be building the EXE/tar.gz for ~2-3 minutes
    asset_ready = bool(asset) if mode in ("windows_exe", "linux_bundle") else True

    return {
        "checked": True,
        "error": None,
        "current_version": current,
        "latest_version": latest,
        "tag_name": tag or f"v{latest}",
        "release_name": str(rel.get("name") or f"ALauncher v{latest}"),
        "release_notes": str(rel.get("body") or "")[:4000],
        "published_at": str(rel.get("published_at") or ""),
        "release_url": str(rel.get("html_url") or RELEASES_PAGE_URL),
        "website_url": OFFICIAL_WEBSITE_URL,
        "update_available": available,
        "install_mode": mode,
        "can_auto_update": mode in ("windows_exe", "linux_bundle", "git_source") and asset_ready,
        "asset_ready": asset_ready,
        "asset_name": str(asset.get("name") or "") if asset else "",
        "asset_size": int(asset.get("size") or 0) if asset else 0,
        "asset_url": str(asset.get("browser_download_url") or "") if asset else "",
        "asset_sha256": _extract_sha256_digest(asset) if asset else "",
    }


async def _download_release_asset(
    url: str,
    dest: Path,
    *,
    expected_size: int = 0,
    expected_sha256: str = "",
    progress_cb: ProgressCb | None = None,
) -> Path:
    validate_download_url(url)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    sha = hashlib.sha256()
    downloaded = 0

    try:
        async with httpx.AsyncClient(
            timeout=180.0,
            follow_redirects=True,
            headers={"User-Agent": USER_AGENT},
        ) as client:
            async with client.stream("GET", url) as resp:
                resp.raise_for_status()
                validate_download_url(str(resp.url))
                total = int(resp.headers.get("content-length") or expected_size or 0)
                with tmp.open("wb") as fh:
                    async for chunk in resp.aiter_bytes(65536):
                        downloaded += len(chunk)
                        if downloaded > 500 * 1024 * 1024:
                            raise RuntimeError("Update file exceeded 500 MB safety cap.")
                        sha.update(chunk)
                        fh.write(chunk)
                        if progress_cb and total > 0:
                            pct = 10.0 + 72.0 * min(1.0, downloaded / total)
                            mb_done = downloaded / (1024 * 1024)
                            mb_tot = total / (1024 * 1024)
                            progress_cb(pct, f"Downloading update ({mb_done:.1f} / {mb_tot:.1f} MB)...")

        if expected_size > 0 and downloaded != expected_size:
            raise RuntimeError(
                f"Downloaded file size mismatch ({downloaded} vs expected {expected_size} bytes)."
            )
        if expected_sha256 and sha.hexdigest().lower() != expected_sha256.lower():
            raise RuntimeError("SHA-256 verification failed for downloaded update binary.")

        os.replace(tmp, dest)
        return dest
    except Exception:
        tmp.unlink(missing_ok=True)
        raise


def _safe_extract_tar_gz(archive_path: Path, dest_dir: Path) -> None:
    dest_resolved = dest_dir.resolve()
    dest_dir.mkdir(parents=True, exist_ok=True)
    file_count = 0
    total_bytes = 0

    with tarfile.open(archive_path, "r:gz") as tf:
        for member in tf.getmembers():
            file_count += 1
            if file_count > MAX_ARCHIVE_FILES:
                raise RuntimeError("Update archive contains too many files.")
            if member.issym() or member.islnk():
                # Skip symlinks or verify strictly internal
                link_target = Path(member.linkname)
                if link_target.is_absolute() or ".." in link_target.parts:
                    raise RuntimeError(f"Unsafe symlink in update archive: {member.name}")
            name = member.name.replace("\\", "/").lstrip("/")
            if not name or ".." in Path(name).parts:
                raise RuntimeError(f"Unsafe path in update archive: {member.name}")
            target = (dest_dir / name).resolve()
            if target != dest_resolved and dest_resolved not in target.parents:
                raise RuntimeError(f"Path traversal blocked in update archive: {member.name}")
            if member.isfile():
                total_bytes += int(member.size or 0)
                if total_bytes > MAX_RUNTIME_UNCOMPRESSED_BYTES:
                    raise RuntimeError("Update archive exceeds safe uncompressed size limit.")
        tf.extractall(dest_dir, filter="data" if sys.version_info >= (3, 12) else None)


def _schedule_windows_exe_swap(
    new_exe: Path,
    target_exe: Path,
    pid: int,
    relaunch_args: list[str],
    *,
    parent_pid: int | None = None,
    relaunch: bool = True,
) -> Path:
    """Write and launch a hidden PowerShell script that waits for all target EXE processes to exit, swaps cleanly, and relaunches."""
    UPDATES_DIR.mkdir(parents=True, exist_ok=True)
    script_path = UPDATES_DIR / "apply-update.ps1"
    log_path = UPDATES_DIR / "last-update.log"
    args_literal = ", ".join("'" + a.replace("'", "''") + "'" for a in relaunch_args)
    arg_expr = f"@({args_literal})" if relaunch_args else "@()"
    ppid_val = int(parent_pid) if parent_pid and parent_pid > 0 else 0
    relaunch_flag = "$true" if relaunch else "$false"
    ps_src = f"""$ErrorActionPreference = 'Stop'
$targetPid = {int(pid)}
$parentPid = {ppid_val}
$newExe = '{str(new_exe).replace("'", "''")}'
$targetExe = '{str(target_exe).replace("'", "''")}'
$backupExe = "$targetExe.old"
$logFile = '{str(log_path).replace("'", "''")}'
$doRelaunch = {relaunch_flag}

function Write-Log([string]$msg) {{
  try {{
    Add-Content -Path $logFile -Value ("[" + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + "] " + $msg) -ErrorAction SilentlyContinue
  }} catch {{}}
}}

Write-Log "Updater started (pid=$targetPid, parentPid=$parentPid, target=$targetExe)"

# 1. Wait for Python child PID + PyInstaller bootloader parent PID + any process executing $targetExe
$targetNorm = $targetExe.ToLowerInvariant()
for ($i = 0; $i -lt 60; $i++) {{
  $childAlive = $null -ne (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)
  $parentAlive = $false
  if ($parentPid -gt 0) {{
    $pp = Get-Process -Id $parentPid -ErrorAction SilentlyContinue
    if ($pp -and $pp.Path -and $pp.Path.ToLowerInvariant() -eq $targetNorm) {{
      $parentAlive = $true
    }}
  }}
  $sameExeAlive = $false
  try {{
    $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object {{ $_.Path -and $_.Path.ToLowerInvariant() -eq $targetNorm }}
    if ($procs) {{ $sameExeAlive = $true }}
  }} catch {{}}

  if (-not $childAlive -and -not $parentAlive -and -not $sameExeAlive) {{ break }}
  Start-Sleep -Milliseconds 350
}}
Start-Sleep -Milliseconds 500

# 2. Swap EXE cleanly with retries (handles OneDrive / Defender transient locks)
$expectedLen = (Get-Item -LiteralPath $newExe).Length
$swapped = $false
for ($try = 0; $try -lt 30; $try++) {{
  try {{
    if (Test-Path -LiteralPath $backupExe) {{
      Remove-Item -LiteralPath $backupExe -Force -ErrorAction SilentlyContinue
    }}
    if (Test-Path -LiteralPath $targetExe) {{
      Move-Item -LiteralPath $targetExe -Destination $backupExe -Force
    }}
    Copy-Item -LiteralPath $newExe -Destination $targetExe -Force
    $actualLen = (Get-Item -LiteralPath $targetExe).Length
    if ($actualLen -eq $expectedLen) {{
      $swapped = $true
      Write-Log "Swap succeeded on attempt $($try + 1) ($actualLen bytes)"
      break
    }}
  }} catch {{
    Write-Log "Swap attempt $($try + 1) retrying: $($_.Exception.Message)"
    Start-Sleep -Milliseconds 400
  }}
}}

if ($swapped) {{
  Remove-Item -LiteralPath $backupExe -Force -ErrorAction SilentlyContinue
  Remove-Item -LiteralPath $newExe -Force -ErrorAction SilentlyContinue
  if ($doRelaunch) {{
    $launchArgs = {arg_expr}
    Write-Log "Relaunching $targetExe"
    if ($launchArgs.Count -gt 0) {{
      Start-Process -FilePath $targetExe -ArgumentList $launchArgs -WorkingDirectory (Split-Path -Parent $targetExe)
    }} else {{
      Start-Process -FilePath $targetExe -WorkingDirectory (Split-Path -Parent $targetExe)
    }}
  }}
}} else {{
  Write-Log "Swap failed after retries; restoring backup if present"
  if ((Test-Path -LiteralPath $backupExe) -and (-not (Test-Path -LiteralPath $targetExe))) {{
    Move-Item -LiteralPath $backupExe -Destination $targetExe -Force -ErrorAction SilentlyContinue
  }}
}}
"""
    script_path.write_text(ps_src, encoding="utf-8")

    # IMPORTANT: Never combine CREATE_NO_WINDOW (0x08000000) with DETACHED_PROCESS (0x00000008);
    # on Windows those flags conflict and cause powershell.exe to exit immediately before running!
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0) | getattr(
        subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200
    )
    subprocess.Popen(
        [
            "powershell.exe",
            "-NoProfile",
            "-ExecutionPolicy",
            "Bypass",
            "-WindowStyle",
            "Hidden",
            "-File",
            str(script_path),
        ],
        cwd=str(UPDATES_DIR),
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        creationflags=creationflags,
        env=clean_subprocess_env(),
        close_fds=True,
    )
    return script_path


def _schedule_linux_bundle_swap(extracted_root: Path, install_dir: Path, pid: int) -> Path:
    """Write and launch a detached POSIX shell script that updates the Linux bundle and relaunches ./ALauncher."""
    script_path = UPDATES_DIR / "apply-update.sh"
    src_str = str(extracted_root).replace("'", "'\"'\"'")
    dst_str = str(install_dir).replace("'", "'\"'\"'")
    sh_src = f"""#!/usr/bin/env bash
set -e
TARGET_PID={pid}
SRC='{src_str}'
DST='{dst_str}'
for i in $(seq 1 45); do
  if ! kill -0 "$TARGET_PID" 2>/dev/null; then break; fi
  sleep 0.35
done
sleep 0.4
cp -a "$SRC"/. "$DST"/
chmod +x "$DST/ALauncher" 2>/dev/null || true
cd "$DST"
nohup "$DST/ALauncher" >/dev/null 2>&1 &
"""
    script_path.write_text(sh_src, encoding="utf-8", newline="\n")
    os.chmod(script_path, 0o700)
    subprocess.Popen(
        ["/bin/bash", str(script_path)],
        cwd=str(UPDATES_DIR),
        start_new_session=True,
        env=clean_subprocess_env(),
        close_fds=True,
    )
    return script_path


async def apply_app_update(
    *,
    progress_cb: ProgressCb | None = None,
    trigger_shutdown_cb: Callable[[], None] | None = None,
) -> dict[str, Any]:
    """
    Download, verify, and apply the latest ALauncher release in 1 click:
      - Windows EXE (`ALauncher.exe`): downloads verified binary, swaps cleanly on exit, and relaunches.
      - Linux x64 bundle: downloads & verifies `.tar.gz`, extracts safely, swaps cleanly, and relaunches.
      - Git checkout (local website): runs `git pull --ff-only`, installs Python deps, rebuilds frontend UI.
    """
    ensure_dirs()
    UPDATES_DIR.mkdir(parents=True, exist_ok=True)

    if progress_cb:
        progress_cb(5.0, "Checking latest official release on GitHub...")

    info = await check_for_app_update()
    if info.get("error"):
        raise RuntimeError(str(info["error"]))

    latest = str(info["latest_version"])
    mode = str(info["install_mode"])

    # 1. Windows Packaged EXE Self-Update
    if mode == "windows_exe":
        asset_url = str(info.get("asset_url") or "")
        if not asset_url:
            raise RuntimeError(
                f"ALauncher v{latest} was just published and GitHub Actions is still building ALauncher.exe (usually takes ~2 minutes). Try again in a moment."
            )
        target_exe = Path(sys.executable).resolve()
        staged_exe = UPDATES_DIR / f"ALauncher-{latest}.exe"
        await _download_release_asset(
            asset_url,
            staged_exe,
            expected_size=int(info.get("asset_size") or 0),
            expected_sha256=str(info.get("asset_sha256") or ""),
            progress_cb=progress_cb,
        )
        # Verify Windows PE header ("MZ")
        with staged_exe.open("rb") as fh:
            magic = fh.read(2)
        if magic != b"MZ":
            staged_exe.unlink(missing_ok=True)
            raise RuntimeError("Downloaded file is not a valid Windows executable.")

        if progress_cb:
            progress_cb(92.0, f"Verified ALauncher v{latest}! Scheduling seamless restart...")

        relaunch_args = [a for a in sys.argv[1:] if a in ("--web",)]
        _schedule_windows_exe_swap(
            staged_exe,
            target_exe,
            os.getpid(),
            relaunch_args,
            parent_pid=os.getppid(),
        )

        if progress_cb:
            progress_cb(100.0, f"Restarting into ALauncher v{latest}...")

        if trigger_shutdown_cb:
            trigger_shutdown_cb()

        return {
            "updated": True,
            "restarting": True,
            "mode": mode,
            "from_version": APP_VERSION,
            "to_version": latest,
            "message": f"ALauncher v{latest} verified! Closing and reopening automatically...",
        }

    # 2. Linux Packaged Bundle Self-Update
    if mode == "linux_bundle":
        asset_url = str(info.get("asset_url") or "")
        if not asset_url:
            raise RuntimeError(
                f"ALauncher v{latest} Linux build is still compiling on GitHub Actions. Try again in a couple minutes."
            )
        install_dir = Path(sys.executable).resolve().parent
        staged_tar = UPDATES_DIR / f"ALauncher-Linux-x64-{latest}.tar.gz"
        await _download_release_asset(
            asset_url,
            staged_tar,
            expected_size=int(info.get("asset_size") or 0),
            expected_sha256=str(info.get("asset_sha256") or ""),
            progress_cb=progress_cb,
        )
        stage_dir = UPDATES_DIR / f"extract-{latest}-{int(time.time())}"
        if progress_cb:
            progress_cb(86.0, "Extracting verified Linux release...")
        await asyncio.to_thread(_safe_extract_tar_gz, staged_tar, stage_dir)

        # Unwrap top-level ALauncher-Linux-x64 folder if present
        inner = stage_dir / "ALauncher-Linux-x64"
        source_root = inner if inner.is_dir() else stage_dir
        if not (source_root / "ALauncher").exists():
            raise RuntimeError("Linux release archive is missing the ALauncher executable.")

        if progress_cb:
            progress_cb(95.0, f"Applying ALauncher v{latest} & restarting...")
        _schedule_linux_bundle_swap(source_root, install_dir, os.getpid())

        if trigger_shutdown_cb:
            trigger_shutdown_cb()

        return {
            "updated": True,
            "restarting": True,
            "mode": mode,
            "from_version": APP_VERSION,
            "to_version": latest,
            "message": f"ALauncher v{latest} verified! Restarting into the new version...",
        }

    # 3. Git Checkout / Local Website Mode
    if mode == "git_source":
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)

        def _run(cmd: list[str], cwd: Path, timeout: int = 180) -> tuple[int, str, str]:
            proc = subprocess.run(
                cmd,
                cwd=str(cwd),
                capture_output=True,
                text=True,
                timeout=timeout,
                creationflags=creationflags,
                env=clean_subprocess_env(),
            )
            return proc.returncode, proc.stdout or "", proc.stderr or ""

        if progress_cb:
            progress_cb(20.0, "Pulling latest code from GitHub (git pull --ff-only)...")
        rc, _, err = await asyncio.to_thread(_run, ["git", "pull", "--ff-only", "origin", "main"], ROOT_DIR, 60)
        if rc != 0:
            raise RuntimeError(
                f"git pull could not fast-forward cleanly ({err.strip() or 'local changes present'}). Download the latest release from GitHub or resolve local git changes."
            )

        if progress_cb:
            progress_cb(45.0, "Updating Python dependencies...")
        req_file = ROOT_DIR / "requirements.txt"
        if req_file.exists():
            await asyncio.to_thread(
                _run,
                [sys.executable, "-m", "pip", "install", "-q", "-r", str(req_file)],
                ROOT_DIR,
                180,
            )

        frontend_dir = ROOT_DIR / "frontend"
        npm_bin = shutil.which("npm.cmd") if platform.system().lower() == "windows" else shutil.which("npm")
        if frontend_dir.exists() and npm_bin:
            if progress_cb:
                progress_cb(70.0, "Rebuilding web UI (npm run build)...")
            rc_b, _, err_b = await asyncio.to_thread(_run, [npm_bin, "run", "build"], frontend_dir, 180)
            if rc_b != 0:
                raise RuntimeError(f"Frontend rebuild failed: {err_b.strip()[:300]}")

        if progress_cb:
            progress_cb(100.0, f"Updated to ALauncher v{latest}! Restart ALauncher to apply backend changes.")

        return {
            "updated": True,
            "restarting": False,
            "needs_manual_restart": True,
            "mode": mode,
            "from_version": APP_VERSION,
            "to_version": latest,
            "message": f"Updated to ALauncher v{latest}! Restart ALauncher (or refresh browser) to use the new version.",
        }

    raise RuntimeError(
        "Automatic in-app update is available for ALauncher.exe, Linux builds, and Git checkouts. Download the latest build from kuralauncher.ai.studio."
    )
