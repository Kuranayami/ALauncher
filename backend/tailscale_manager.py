from __future__ import annotations

import asyncio
import ipaddress
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import sys
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable
from urllib.parse import urlparse

import httpx

from .config import DATA_DIR, USER_AGENT, ensure_dirs
from .security import clean_subprocess_env, open_external_url, validate_download_url

ProgressCb = Callable[[float, str], None]

TAILSCALE_DIR = DATA_DIR / "tailscale"
TAILSCALE_WIN_INSTALLER_URL = "https://pkgs.tailscale.com/stable/tailscale-setup-latest.exe"
TAILSCALE_DOWNLOAD_PAGE_WIN = "https://tailscale.com/download/windows"
TAILSCALE_DOWNLOAD_PAGE_ALL = "https://tailscale.com/download"

# Strict MagicDNS FQDN pattern: <machine>.<tailnet>.ts.net (Tailscale v1.4+ requires full .ts.net domain for shared machines)
_TS_DOMAIN_RE = re.compile(
    r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+\.ts\.net$",
    re.IGNORECASE,
)

# Redact any Tailscale share/invite links or auth keys before logging anything!
_SECRET_PATTERNS = (
    re.compile(r"https?://login\.tailscale\.com/(?:admin/invite|a)/[^\s\"'<>]+", re.IGNORECASE),
    re.compile(r"\btskey-[A-Za-z0-9_-]{8,}\b"),
)


def redact_tailscale_secrets(message: str) -> str:
    """Guarantee Tailscale share/invite links and keys never appear in activity logs or debug output."""
    out = str(message or "")
    for pat in _SECRET_PATTERNS:
        out = pat.sub("[redacted-tailscale-link]", out)
    return out


def validate_tailscale_domain(raw_domain: str) -> str:
    """
    Validate a full Tailscale MagicDNS domain ending in `.ts.net`.
    Shared machines over MagicDNS require the full `.ts.net` domain on Tailscale v1.4+
    rather than a short machine name or bare IP address.
    """
    clean = (raw_domain or "").strip()
    if not clean:
        return ""
    # Strip scheme if user accidentally pasted https://
    if "://" in clean:
        parsed = urlparse(clean)
        clean = parsed.hostname or ""
    # Strip optional :port if user pasted domain:25565
    if ":" in clean and not clean.startswith("["):
        clean = clean.split(":", 1)[0]
    clean = clean.strip().rstrip(".").lower()

    # Reject bare IP addresses explicitly with helpful message
    try:
        ipaddress.ip_address(clean)
        raise ValueError(
            "Enter your full Tailscale MagicDNS domain ending in .ts.net (for example, my-pc.tail1234.ts.net) instead of a bare IP address. Shared machines over MagicDNS require the full .ts.net name on Tailscale v1.4 or later."
        )
    except ValueError as exc:
        if "full Tailscale MagicDNS domain" in str(exc):
            raise

    if not clean.endswith(".ts.net"):
        raise ValueError(
            "Use the full Tailscale domain ending in .ts.net (for example, my-pc.tail1234.ts.net), not a short machine name. Shared machines over MagicDNS require the full .ts.net domain on Tailscale v1.4 or later."
        )

    if not _TS_DOMAIN_RE.fullmatch(clean):
        raise ValueError(
            "Invalid Tailscale domain format. Expected a full MagicDNS name like my-pc.tail1234.ts.net."
        )
    return clean


def validate_tailscale_invite_url(raw_url: str) -> str:
    """
    Validate a reusable Tailscale share link. Only official HTTPS links on login.tailscale.com
    are accepted to prevent phishing or SSRF.
    """
    clean = (raw_url or "").strip()
    if not clean:
        return ""
    parsed = urlparse(clean)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or host != "login.tailscale.com":
        raise ValueError(
            "Tailscale share links must be official HTTPS links from https://login.tailscale.com/ (copied from the Tailscale Share dialog)."
        )
    if len(clean) > 512 or any(ch in clean for ch in ("\r", "\n", "\x00", " ")):
        raise ValueError("Invalid characters in Tailscale share link.")
    return clean


def _find_tailscale_executable() -> Path | None:
    which = shutil.which("tailscale")
    if which:
        return Path(which).resolve()
    if platform.system().lower() == "windows":
        candidates = [
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Tailscale" / "tailscale.exe",
            Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Tailscale" / "tailscale.exe",
            Path(os.environ.get("LOCALAPPDATA", "")) / "Tailscale" / "tailscale.exe",
        ]
        for c in candidates:
            if c.exists() and c.is_file():
                return c.resolve()
    elif platform.system().lower() == "darwin":
        mac_cli = Path("/Applications/Tailscale.app/Contents/MacOS/Tailscale")
        if mac_cli.exists():
            return mac_cli
    else:
        for p in (Path("/usr/bin/tailscale"), Path("/usr/local/bin/tailscale")):
            if p.exists():
                return p
    return None


def _find_tailscale_gui_executable() -> Path | None:
    """Locate the desktop Tailscale GUI app (`tailscale-ipn.exe` on Windows) so we can open it directly."""
    if platform.system().lower() == "windows":
        candidates = [
            Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Tailscale" / "tailscale-ipn.exe",
            Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Tailscale" / "tailscale-ipn.exe",
            Path(os.environ.get("LOCALAPPDATA", "")) / "Tailscale" / "tailscale-ipn.exe",
        ]
        cli = _find_tailscale_executable()
        if cli is not None:
            candidates.insert(0, cli.parent / "tailscale-ipn.exe")
        for c in candidates:
            if c.exists() and c.is_file():
                return c.resolve()
    elif platform.system().lower() == "darwin":
        mac_app = Path("/Applications/Tailscale.app")
        if mac_app.exists():
            return mac_app
    return None


def _is_tailscale_gui_running() -> bool:
    if platform.system().lower() != "windows":
        return False
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        proc = subprocess.run(
            ["tasklist", "/FI", "IMAGENAME eq tailscale-ipn.exe", "/NH"],
            capture_output=True,
            text=True,
            timeout=4.0,
            creationflags=creationflags,
            env=clean_subprocess_env(),
        )
        return "tailscale-ipn.exe" in (proc.stdout or "").lower()
    except Exception:
        return False


def _is_windows_10_or_later() -> bool:
    if platform.system().lower() != "windows":
        return False
    try:
        return sys.getwindowsversion().major >= 10
    except Exception:
        return True


def _run_cli(exe: Path, args: list[str], timeout: float = 8.0) -> tuple[int, str, str]:
    creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        proc = subprocess.run(
            [str(exe), *args],
            capture_output=True,
            text=True,
            timeout=timeout,
            creationflags=creationflags,
            env=clean_subprocess_env(),
        )
        return proc.returncode, proc.stdout or "", proc.stderr or ""
    except subprocess.TimeoutExpired:
        return -1, "", "Command timed out"
    except Exception as exc:
        return -1, "", str(exc)


class TailscaleManager:
    """Manages optional Tailscale client detection, installation, login, diagnostics & redacted activity logs."""

    def __init__(self) -> None:
        self._logs: deque[dict[str, str]] = deque(maxlen=150)

    def _log(self, level: str, message: str) -> None:
        ts = datetime.now().strftime("%H:%M:%S")
        safe_msg = redact_tailscale_secrets(message)
        self._logs.append({"ts": ts, "level": level, "message": safe_msg})

    def get_status(self) -> dict[str, Any]:
        sys_name = platform.system().lower()
        exe = _find_tailscale_executable()
        installed = exe is not None or _find_tailscale_gui_executable() is not None
        gui_running = _is_tailscale_gui_running()
        version = ""
        backend_state = "NotInstalled"
        logged_in = False
        have_node_key = False
        self_dns_name = ""
        self_ip = ""
        self_hostname = ""
        magic_dns_enabled = False
        tailnet_name = ""
        auth_url = ""
        direct_peers = 0
        relayed_peers = 0
        last_error: str | None = None

        if exe is not None:
            rc_v, out_v, _ = _run_cli(exe, ["version"], timeout=4.0)
            if rc_v == 0 and out_v.strip():
                version = out_v.strip().splitlines()[0].strip()

            rc_s, out_s, err_s = _run_cli(exe, ["status", "--json"], timeout=6.0)
            if out_s.strip().startswith("{"):
                try:
                    data = json.loads(out_s)
                    backend_state = str(data.get("BackendState") or "Unknown")
                    have_node_key = bool(data.get("HaveNodeKey"))
                    auth_url = str(data.get("AuthURL") or "")
                    self_node = data.get("Self") or {}
                    self_hostname = str(self_node.get("HostName") or "").strip()
                    ips = self_node.get("TailscaleIPs") or []
                    if isinstance(ips, list) and ips:
                        cand_ip = str(ips[0] or "").strip()
                        try:
                            ipaddress.ip_address(cand_ip)
                            self_ip = cand_ip
                        except ValueError:
                            self_ip = ""
                    raw_dns = str(self_node.get("DNSName") or "").strip().rstrip(".")
                    if raw_dns.lower().endswith(".ts.net"):
                        self_dns_name = raw_dns.lower()
                    tailnet = data.get("CurrentTailnet") or {}
                    magic_dns_enabled = bool(tailnet.get("MagicDNSEnabled"))
                    tailnet_name = str(tailnet.get("Name") or "")
                    logged_in = backend_state == "Running" and bool(self_node.get("ID"))

                    peers = data.get("Peer") or {}
                    if isinstance(peers, dict):
                        for p in peers.values():
                            if not isinstance(p, dict) or not p.get("Online"):
                                continue
                            if p.get("CurAddr"):
                                direct_peers += 1
                            elif p.get("Relay"):
                                relayed_peers += 1
                except Exception as exc:
                    last_error = f"Could not parse Tailscale status: {exc}"
            elif rc_s != 0:
                backend_state = "Stopped"
                clean_err = redact_tailscale_secrets(err_s.strip())
                if clean_err:
                    last_error = clean_err

        share_console_url = (
            f"https://login.tailscale.com/admin/machines/{self_ip}"
            if self_ip
            else "https://login.tailscale.com/admin/machines"
        )

        return {
            "installed": installed,
            "version": version,
            "executable": str(exe) if exe else None,
            "platform": sys_name,
            "windows_supported": _is_windows_10_or_later(),
            "backend_state": backend_state,
            "logged_in": logged_in,
            "have_node_key": have_node_key,
            "gui_running": gui_running,
            "self_dns_name": self_dns_name,
            "self_ip": self_ip,
            "self_hostname": self_hostname,
            "magic_dns_enabled": magic_dns_enabled,
            "tailnet_name": tailnet_name,
            "auth_url": auth_url if auth_url.startswith("https://login.tailscale.com/") else "",
            "share_console_url": share_console_url,
            "direct_peers": direct_peers,
            "relayed_peers": relayed_peers,
            "download_page_url": (
                TAILSCALE_DOWNLOAD_PAGE_WIN if sys_name == "windows" else TAILSCALE_DOWNLOAD_PAGE_ALL
            ),
            "last_error": last_error,
            "logs": list(self._logs),
        }

    async def install_client(self, progress_cb: ProgressCb | None = None) -> dict[str, Any]:
        """Download and run the official Tailscale Windows installer (requires 1-time UAC approval)."""
        sys_name = platform.system().lower()
        if sys_name != "windows":
            self._log("info", "Opening official Tailscale download page for non-Windows platform.")
            await asyncio.to_thread(open_external_url, TAILSCALE_DOWNLOAD_PAGE_ALL)
            return {
                "installed": _find_tailscale_executable() is not None,
                "manual_fallback": True,
                "download_page_url": TAILSCALE_DOWNLOAD_PAGE_ALL,
                "message": "Opened the official Tailscale download page. Complete installation and click Re-check.",
            }

        if not _is_windows_10_or_later():
            raise RuntimeError(
                "Tailscale for Windows requires Windows 10 or later. Use playit.gg instead."
            )

        ensure_dirs()
        TAILSCALE_DIR.mkdir(parents=True, exist_ok=True)
        installer_path = TAILSCALE_DIR / "tailscale-setup-latest.exe"

        validate_download_url(TAILSCALE_WIN_INSTALLER_URL)
        self._log("system", "Downloading official Tailscale Windows installer from pkgs.tailscale.com...")
        if progress_cb:
            progress_cb(15.0, "Downloading official Tailscale Windows installer...")

        tmp = installer_path.with_suffix(".exe.part")
        try:
            async with httpx.AsyncClient(
                timeout=90.0,
                follow_redirects=True,
                headers={"User-Agent": USER_AGENT},
            ) as client:
                async with client.stream("GET", TAILSCALE_WIN_INSTALLER_URL) as resp:
                    resp.raise_for_status()
                    validate_download_url(str(resp.url))
                    total = int(resp.headers.get("content-length") or 0)
                    done = 0
                    with tmp.open("wb") as fh:
                        async for chunk in resp.aiter_bytes(65536):
                            done += len(chunk)
                            if done > 200 * 1024 * 1024:
                                raise RuntimeError("Tailscale installer exceeded safety size limit.")
                            fh.write(chunk)
                            if progress_cb and total > 0:
                                progress_cb(15.0 + 55.0 * min(1.0, done / total), "Downloading official Tailscale installer...")
            os.replace(tmp, installer_path)
        except Exception as exc:
            tmp.unlink(missing_ok=True)
            self._log("error", f"Failed to download Tailscale installer: {exc}")
            raise RuntimeError(
                "Could not download the official Tailscale installer automatically. Open the official Tailscale download page and click Re-check once installed."
            )

        self._log(
            "system",
            "Launching Tailscale installer (Windows will ask once for administrator approval for the network driver)...",
        )
        if progress_cb:
            progress_cb(78.0, "Waiting for Windows administrator approval & Tailscale installation...")

        def _run_installer() -> int:
            # Launch the official signed Tailscale setup executable; Windows UAC prompts once cleanly.
            proc = subprocess.run(
                [str(installer_path)],
                cwd=str(TAILSCALE_DIR),
                env=clean_subprocess_env(),
                timeout=300,
            )
            return proc.returncode

        try:
            rc = await asyncio.to_thread(_run_installer)
        except subprocess.TimeoutExpired:
            self._log("warn", "Tailscale installer timed out while waiting for completion.")
            return {
                "installed": _find_tailscale_executable() is not None,
                "canceled_or_failed": True,
                "download_page_url": TAILSCALE_DOWNLOAD_PAGE_WIN,
                "message": "Installation did not finish in time. Finish the installer or download from tailscale.com, then click Re-check.",
            }
        except OSError as exc:
            # WinError 1223 = ERROR_CANCELLED (user clicked No on UAC prompt)
            canceled = getattr(exc, "winerror", None) == 1223
            self._log(
                "warn",
                "Windows administrator approval was canceled." if canceled else f"Installer could not launch: {exc}",
            )
            return {
                "installed": False,
                "canceled_or_failed": True,
                "download_page_url": TAILSCALE_DOWNLOAD_PAGE_WIN,
                "message": (
                    "Administrator approval was canceled. Tailscale needs one-time admin approval to install its network driver. Try again, open the official download page, or switch to playit.gg."
                    if canceled
                    else "Automatic installation could not start. Open the official Tailscale download page and click Re-check once installed."
                ),
            }

        now_installed = _find_tailscale_executable() is not None
        if progress_cb:
            progress_cb(100.0, "Tailscale installed!" if now_installed else "Installer exited — click Re-check.")

        if now_installed:
            self._log("system", "Official Tailscale Windows client installed successfully.")
            return {
                "installed": True,
                "canceled_or_failed": False,
                "download_page_url": TAILSCALE_DOWNLOAD_PAGE_WIN,
                "message": "Tailscale is installed and ready for one-time browser sign-in.",
            }

        self._log("warn", f"Tailscale installer exited (code {rc}) without completing installation.")
        return {
            "installed": False,
            "canceled_or_failed": True,
            "download_page_url": TAILSCALE_DOWNLOAD_PAGE_WIN,
            "message": "Automatic installation was canceled or did not complete. Use the official Tailscale download page and click Re-check once installed.",
        }

    def launch_tailscale_app(self) -> dict[str, Any]:
        """Launch the installed Tailscale desktop app (`tailscale-ipn.exe` on Windows) so it starts and reconnects cleanly."""
        sys_name = platform.system().lower()
        gui_exe = _find_tailscale_gui_executable()
        launched = False

        if sys_name == "windows" and gui_exe is not None:
            if not _is_tailscale_gui_running():
                try:
                    subprocess.Popen(
                        [str(gui_exe)],
                        cwd=str(gui_exe.parent),
                        stdin=subprocess.DEVNULL,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                        creationflags=getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x00000200),
                        env=clean_subprocess_env(),
                        close_fds=True,
                    )
                    launched = True
                    self._log("system", "Opened installed Tailscale app (tailscale-ipn.exe).")
                except Exception as exc:
                    self._log("warn", f"Could not launch tailscale-ipn.exe: {exc}")
            else:
                self._log("info", "Tailscale app (tailscale-ipn.exe) is already running.")
        elif sys_name == "darwin" and gui_exe is not None:
            try:
                subprocess.Popen(["open", "-a", str(gui_exe)], env=clean_subprocess_env())
                launched = True
            except Exception:
                pass
        return {"launched": launched, "gui_executable": str(gui_exe) if gui_exe else None}

    async def trigger_browser_login(self) -> dict[str, Any]:
        """Open Tailscale app if closed, reconnect if already signed in, or open browser login if needed."""
        exe = _find_tailscale_executable()
        if not exe:
            raise FileNotFoundError(
                "Tailscale is not installed yet. Complete Step 1 first or open the official download page."
            )

        status = await asyncio.to_thread(self.get_status)
        if status.get("logged_in"):
            self._log("info", "Tailscale is already signed in and connected.")
            return {"logged_in": True, "auth_url": "", "opened_browser": False, "status": status}

        # On Windows, if Tailscale GUI isn't open yet (BackendState == NoState), launch tailscale-ipn.exe first!
        if status.get("backend_state") in ("NoState", "Stopped", "Starting") or not status.get("gui_running"):
            await asyncio.to_thread(self.launch_tailscale_app)
            for _ in range(10):
                await asyncio.sleep(0.8)
                status = await asyncio.to_thread(self.get_status)
                if status.get("logged_in"):
                    self._log("system", "Tailscale app connected automatically!")
                    return {"logged_in": True, "auth_url": "", "opened_browser": False, "status": status}
                if status.get("backend_state") in ("NeedsLogin", "Stopped"):
                    break

        if status.get("backend_state") == "Stopped" and status.get("have_node_key"):
            self._log("system", "Reconnecting existing Tailscale account...")
            await asyncio.to_thread(_run_cli, exe, ["up", "--accept-dns=true"], 8.0)
            await asyncio.sleep(1.0)
            status = await asyncio.to_thread(self.get_status)
            if status.get("logged_in"):
                self._log("system", "Tailscale reconnected!")
                return {"logged_in": True, "auth_url": "", "opened_browser": False, "status": status}

        self._log("system", "Starting one-time Tailscale browser sign-in...")

        # If status already exposes an AuthURL, open it right away!
        auth_url = str(status.get("auth_url") or "")
        if not auth_url:
            # Launch `tailscale up --accept-dns=true` briefly to trigger interactive login / capture AuthURL
            def _kick_login() -> str:
                creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                try:
                    proc = subprocess.Popen(
                        [str(exe), "up", "--accept-dns=true"],
                        stdout=subprocess.PIPE,
                        stderr=subprocess.PIPE,
                        text=True,
                        creationflags=creationflags,
                        env=clean_subprocess_env(),
                    )
                    try:
                        out, err = proc.communicate(timeout=4.5)
                    except subprocess.TimeoutExpired:
                        return ""
                    combined = f"{out}\n{err}"
                    m = re.search(r"https://login\.tailscale\.com/[^\s\"'<>]+", combined)
                    return m.group(0) if m else ""
                except Exception:
                    return ""

            auth_url = await asyncio.to_thread(_kick_login)
            if not auth_url:
                refreshed = await asyncio.to_thread(self.get_status)
                if refreshed.get("logged_in"):
                    return {"logged_in": True, "auth_url": "", "opened_browser": False, "status": refreshed}
                auth_url = str(refreshed.get("auth_url") or "")

        opened = False
        if auth_url and auth_url.startswith("https://login.tailscale.com/"):
            await asyncio.to_thread(open_external_url, auth_url)
            opened = True
            self._log("system", "Opened Tailscale sign-in page in your browser.")
        else:
            # Fallback: open Tailscale login portal or desktop tray sign-in
            await asyncio.to_thread(open_external_url, "https://login.tailscale.com/start")
            opened = True
            self._log("info", "Opened Tailscale browser sign-in portal.")

        latest = await asyncio.to_thread(self.get_status)
        return {
            "logged_in": bool(latest.get("logged_in")),
            "auth_url": auth_url,
            "opened_browser": opened,
            "status": latest,
        }

    def open_share_link(self, invite_url: str) -> dict[str, Any]:
        """Validate and open a reusable Tailscale share link in the browser without EVER logging the link."""
        validated = validate_tailscale_invite_url(invite_url)
        open_external_url(validated)
        self._log(
            "system",
            "Opened server Tailscale share link in default browser (invite link redacted for security).",
        )
        return {"opened": True}

    def open_share_console(self) -> dict[str, Any]:
        """Open this machine's Tailscale Admin Console page so the owner can generate/copy a reusable share link."""
        status = self.get_status()
        url = str(status.get("share_console_url") or "https://login.tailscale.com/admin/machines")
        if not url.startswith("https://login.tailscale.com/"):
            url = "https://login.tailscale.com/admin/machines"
        open_external_url(url)
        self._log(
            "system",
            "Opened Tailscale machine Share page in default browser. Click Share → Copy invite link.",
        )
        return {"opened": True, "url": url}

    async def auto_setup(
        self,
        *,
        progress_cb: ProgressCb | None = None,
        on_ready_cb: Callable[[dict[str, Any]], dict[str, Any]] | None = None,
        login_wait_seconds: int = 180,
    ) -> dict[str, Any]:
        """
        One-click automatic Tailscale setup:
        1) Scans if Tailscale is installed on this PC.
        2) Automatically downloads & installs the official client if missing.
        3) Opens browser sign-in if not signed in yet, and waits until connected.
        4) Once Tailscale is running with a full `.ts.net` MagicDNS domain, auto-fills & saves server settings.
        """
        if progress_cb:
            progress_cb(8.0, "Scanning PC for Tailscale...")
        status = await asyncio.to_thread(self.get_status)

        # Step 1: Install automatically in background if NOT on this machine
        if not status.get("installed"):
            self._log("system", "Tailscale not detected — downloading & installing in the background...")
            install_res = await self.install_client(
                progress_cb=(
                    (lambda p, m: progress_cb(10.0 + (p / 100.0) * 42.0, m)) if progress_cb else None
                )
            )
            status = await asyncio.to_thread(self.get_status)
            if not status.get("installed"):
                return {
                    "ready": False,
                    "phase": "install_failed",
                    "installed": False,
                    "logged_in": False,
                    "status": status,
                    "message": str(
                        install_res.get("message")
                        or "Tailscale installation did not finish. Open the official download page and click Re-check."
                    ),
                }

        # Step 2: Tailscale IS installed -> open the Tailscale desktop app first!
        if not status.get("logged_in"):
            if progress_cb:
                progress_cb(35.0, "Tailscale detected! Opening Tailscale app...")
            await asyncio.to_thread(self.launch_tailscale_app)

            # Give tailscale-ipn.exe up to ~8s to start & automatically reconnect an existing account
            for tick in range(10):
                await asyncio.sleep(0.8)
                status = await asyncio.to_thread(self.get_status)
                if status.get("logged_in") and status.get("self_dns_name"):
                    break
                if status.get("backend_state") == "Stopped" and status.get("have_node_key"):
                    if progress_cb:
                        progress_cb(52.0, "Tailscale app opened — reconnecting your account...")
                    exe = _find_tailscale_executable()
                    if exe:
                        await asyncio.to_thread(_run_cli, exe, ["up", "--accept-dns=true"], 8.0)
                elif status.get("backend_state") == "NeedsLogin":
                    break
                elif progress_cb and tick == 3:
                    progress_cb(45.0, "Starting Tailscale service...")

        # Step 3: Only open browser sign-in if Tailscale actually needs login
        if not status.get("logged_in"):
            if progress_cb:
                progress_cb(58.0, "Opening browser for one-time Tailscale sign-in...")
            await self.trigger_browser_login()

            deadline = asyncio.get_running_loop().time() + max(10, login_wait_seconds)
            while asyncio.get_running_loop().time() < deadline:
                status = await asyncio.to_thread(self.get_status)
                if status.get("logged_in") and status.get("self_dns_name"):
                    break
                if status.get("logged_in") and not status.get("self_dns_name"):
                    if progress_cb:
                        progress_cb(85.0, "Signed in! Detecting full .ts.net MagicDNS domain...")
                else:
                    if progress_cb:
                        progress_cb(
                            68.0,
                            "Waiting for Tailscale sign-in... Finish signing in and ALauncher will auto-fill your server settings.",
                        )
                await asyncio.sleep(2.0)

        # Final check
        status = await asyncio.to_thread(self.get_status)
        if not status.get("logged_in"):
            self._log("warn", "Timed out waiting for browser sign-in. Click Auto-Setup again once signed in.")
            return {
                "ready": False,
                "phase": "awaiting_login",
                "installed": True,
                "logged_in": False,
                "status": status,
                "message": "Still waiting for Tailscale sign-in. Finish signing in inside your browser, then click Re-check or Auto-Fill.",
            }

        dns_name = str(status.get("self_dns_name") or "").strip()
        if not dns_name:
            self._log(
                "warn",
                "Tailscale is signed in, but MagicDNS did not return a .ts.net domain yet. Enable MagicDNS in Tailscale Admin Console.",
            )
            return {
                "ready": False,
                "phase": "magicdns_missing",
                "installed": True,
                "logged_in": True,
                "status": status,
                "message": "Tailscale is connected, but MagicDNS is disabled on your tailnet. Enable MagicDNS in Tailscale DNS settings, then click Auto-Fill.",
            }

        if progress_cb:
            progress_cb(92.0, f"Connected as {dns_name} — auto-filling server settings...")

        auto_filled: dict[str, Any] = {}
        if on_ready_cb is not None:
            auto_filled = on_ready_cb(status)

        self._log("system", f"Tailscale auto-setup complete! Detected {dns_name} and auto-filled server settings.")
        if progress_cb:
            progress_cb(100.0, f"Tailscale ready ({dns_name}) — settings auto-filled!")

        return {
            "ready": True,
            "phase": "ready",
            "installed": True,
            "logged_in": True,
            "self_dns_name": dns_name,
            "share_console_url": status.get("share_console_url", ""),
            "auto_filled": auto_filled,
            "status": status,
            "message": f"Tailscale is ready! Auto-filled {dns_name} and enabled Tailscale on your server.",
        }

    async def diagnose_connection(self, domain: str, port: int) -> dict[str, Any]:
        """
        Verify `.ts.net` DNS resolution, TCP reachability to the Minecraft port,
        direct vs DERP relay status via `tailscale status`, and NAT type (`MappingVariesByDestIP`) via `tailscale netcheck`.
        """
        clean_domain = validate_tailscale_domain(domain)
        status = await asyncio.to_thread(self.get_status)
        exe = _find_tailscale_executable()

        resolved_ip = ""
        dns_ok = False
        tcp_reachable = False
        connection_mode = "unknown"  # "direct" | "relay" | "self" | "unknown"
        relay_name = ""
        hard_nat: bool | None = None
        udp_ok: bool | None = None

        self._log("info", f"Testing Tailscale reachability for {clean_domain}:{port}...")

        def _probe_network() -> tuple[bool, str, bool]:
            try:
                infos = socket.getaddrinfo(clean_domain, port, type=socket.SOCK_STREAM)
                if not infos:
                    return False, "", False
                ip_str = str(infos[0][4][0])
                sock = socket.socket(infos[0][0], socket.SOCK_STREAM)
                sock.settimeout(3.0)
                try:
                    sock.connect((ip_str, port))
                    return True, ip_str, True
                except OSError:
                    return True, ip_str, False
                finally:
                    sock.close()
            except OSError:
                return False, "", False

        dns_ok, resolved_ip, tcp_reachable = await asyncio.to_thread(_probe_network)

        if exe is not None:
            # Check direct vs DERP relay for this target peer from `tailscale status --json`
            rc_s, out_s, _ = await asyncio.to_thread(_run_cli, exe, ["status", "--json"], 5.0)
            if rc_s == 0 and out_s.strip().startswith("{"):
                try:
                    st_data = json.loads(out_s)
                    self_dns = str((st_data.get("Self") or {}).get("DNSName") or "").strip().rstrip(".").lower()
                    if self_dns and self_dns == clean_domain:
                        connection_mode = "self"
                    else:
                        peers = st_data.get("Peer") or {}
                        for p in peers.values():
                            if not isinstance(p, dict):
                                continue
                            pdns = str(p.get("DNSName") or "").strip().rstrip(".").lower()
                            if pdns == clean_domain:
                                if p.get("CurAddr"):
                                    connection_mode = "direct"
                                elif p.get("Relay"):
                                    connection_mode = "relay"
                                    relay_name = str(p.get("Relay"))
                                break
                except Exception:
                    pass

            # Check NAT type (`MappingVariesByDestIP`) via `tailscale netcheck --format=json`
            rc_n, out_n, _ = await asyncio.to_thread(
                _run_cli, exe, ["netcheck", "--format=json"], 7.0
            )
            if rc_n == 0 and out_n.strip().startswith("{"):
                try:
                    nc = json.loads(out_n)
                    if "MappingVariesByDestIP" in nc:
                        hard_nat = bool(nc["MappingVariesByDestIP"])
                    if "UDP" in nc:
                        udp_ok = bool(nc["UDP"])
                except Exception:
                    pass

        if not status.get("installed"):
            summary = "Tailscale is not installed on this PC yet."
        elif not status.get("logged_in"):
            summary = "Tailscale is not signed in yet. Complete the one-time browser sign-in first."
        elif not dns_ok:
            summary = (
                f"Could not resolve {clean_domain}. Verify you clicked Accept on the server's share link and that MagicDNS is enabled on the host tailnet (or switch back to playit.gg)."
            )
        elif not tcp_reachable:
            summary = (
                f"Resolved {clean_domain} ({resolved_ip}), but Minecraft port {port} did not respond. Make sure the Minecraft server is running and the host's Tailscale ACL allows TCP {port}."
            )
        elif connection_mode == "direct":
            summary = f"Connected directly peer-to-peer to {clean_domain}:{port}!"
        elif connection_mode == "relay":
            summary = (
                f"Reachable at {clean_domain}:{port} via Tailscale DERP relay ({relay_name or 'relayed'}). Hard/symmetric NAT or firewall rules are preventing direct UDP P2P, so ping may be similar to playit.gg."
            )
        elif connection_mode == "self":
            summary = f"Host MagicDNS verified! {clean_domain}:{port} is listening locally on this machine."
        else:
            summary = f"Reachable at {clean_domain}:{port}!"

        self._log("info" if tcp_reachable else "warn", summary)

        return {
            "domain": clean_domain,
            "port": port,
            "address": f"{clean_domain}:{port}",
            "installed": bool(status.get("installed")),
            "logged_in": bool(status.get("logged_in")),
            "dns_resolved": dns_ok,
            "resolved_ip": resolved_ip,
            "tcp_reachable": tcp_reachable,
            "connection_mode": connection_mode,
            "relay_name": relay_name,
            "hard_nat": hard_nat,
            "udp_ok": udp_ok,
            "summary": summary,
        }


tailscale_manager = TailscaleManager()
