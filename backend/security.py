from __future__ import annotations

import hashlib
import ipaddress
import os
import platform
import re
import shutil
import stat
import subprocess
import webbrowser
import zipfile
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from fastapi import UploadFile

from .config import DATA_DIR, ROOT_DIR, SERVERS_DIR, safe_resolve_child

# Official trusted HTTPS hosts for automated modpack / loader / runtime downloads.
TRUSTED_DOWNLOAD_HOSTS: frozenset[str] = frozenset(
    {
        "cdn.modrinth.com",
        "cdn-raw.modrinth.com",
        "api.modrinth.com",
        "github.com",
        "raw.githubusercontent.com",
        "objects.githubusercontent.com",
        "release-assets.githubusercontent.com",
        "gitlab.com",
        "edge.forgecdn.net",
        "mediafilez.forgecdn.net",
        "media.forgecdn.net",
        "maven.fabricmc.net",
        "meta.fabricmc.net",
        "maven.minecraftforge.net",
        "files.minecraftforge.net",
        "maven.neoforged.net",
        "libraries.minecraft.net",
        "piston-data.mojang.com",
        "piston-meta.mojang.com",
        "launchermeta.mojang.com",
        "fill.papermc.io",
        "fill-data.papermc.io",
        "api.papermc.io",
        "download.geysermc.org",
        "api.adoptium.net",
        "github-releases.githubusercontent.com",
        "pkgs.tailscale.com",
    }
)

# Zip extraction safety defaults (mitigates zip-bomb disk exhaustion)
MAX_MODPACK_UNCOMPRESSED_BYTES = 2 * 1024 * 1024 * 1024  # 2 GB
MAX_SERVER_ZIP_UNCOMPRESSED_BYTES = 10 * 1024 * 1024 * 1024  # 10 GB
MAX_RUNTIME_UNCOMPRESSED_BYTES = 1500 * 1024 * 1024  # 1.5 GB
MAX_ARCHIVE_FILES = 60_000
MAX_UPLOAD_MOD_BYTES = 512 * 1024 * 1024  # 512 MB per uploaded mod/modpack
MAX_UPLOAD_SERVER_ZIP_BYTES = 6 * 1024 * 1024 * 1024  # 6 GB for full server ZIP import

_SAFE_SEGMENT_RE = re.compile(r"^[A-Za-z0-9._+-]{1,128}$")
_MC_USERNAME_RE = re.compile(r"^\.?[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}$")
_LOOPBACK_HOST_RE = re.compile(
    r"^(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$", re.IGNORECASE
)
_LOOPBACK_ORIGIN_RE = re.compile(
    r"^https?://(localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$", re.IGNORECASE
)
_BAT_UNSAFE_RE = re.compile(r'[\r\n&|<>^%!"`;$]')


# ---------------------------------------------------------------------------
# Localhost / Anti-DNS-Rebinding / Anti-CSRF / Anti-CSWSH Checks
# ---------------------------------------------------------------------------

def allow_remote_binding() -> bool:
    """Opt-in escape hatch only if user explicitly sets ALAUNCHER_ALLOW_REMOTE=1."""
    return os.environ.get("ALAUNCHER_ALLOW_REMOTE", "").strip().lower() in ("1", "true", "yes")


def clean_subprocess_env() -> dict[str, str]:
    """Return an environment safe for external binaries (prevents PyInstaller LD_LIBRARY_PATH crashes on Linux)."""
    env = os.environ.copy()
    if platform.system() == "Linux" and os.environ.get("LD_LIBRARY_PATH"):
        orig = env.get("LD_LIBRARY_PATH_ORIG")
        if orig:
            env["LD_LIBRARY_PATH"] = orig
        elif "_MEI" in env.get("LD_LIBRARY_PATH", ""):
            env.pop("LD_LIBRARY_PATH", None)
    return env


def open_external_url(url: str) -> None:
    """Open a URL in the user's default browser without leaking PyInstaller Linux library paths."""
    if platform.system() == "Linux":
        env = clean_subprocess_env()
        for cmd in (["xdg-open", url], ["gio", "open", url]):
            if shutil.which(cmd[0]):
                subprocess.Popen(
                    cmd,
                    env=env,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    start_new_session=True,
                )
                return
    webbrowser.open(url)


def is_loopback_host(host_header: str | None) -> bool:
    if not host_header:
        return False
    return bool(_LOOPBACK_HOST_RE.fullmatch(host_header.strip()))


def is_trusted_origin(origin_header: str | None) -> bool:
    if not origin_header:
        return True
    return bool(_LOOPBACK_ORIGIN_RE.fullmatch(origin_header.strip()))


# ---------------------------------------------------------------------------
# Input & Path Validation
# ---------------------------------------------------------------------------

def validate_url_segment(value: str, label: str = "identifier") -> str:
    clean = value.strip()
    if not clean or ".." in clean or not _SAFE_SEGMENT_RE.fullmatch(clean):
        raise ValueError(f"Invalid {label}: {value!r}")
    return clean


def validate_mc_username(username: str) -> str:
    clean = username.strip()
    if not clean or ".." in clean or not _MC_USERNAME_RE.fullmatch(clean):
        raise ValueError(
            "Invalid Minecraft username. Use 1-32 letters, numbers, underscores, hyphens, or a Floodgate leading dot."
        )
    return clean


def validate_ip_address(raw_ip: str) -> str:
    clean = raw_ip.strip()
    try:
        return str(ipaddress.ip_address(clean))
    except ValueError as exc:
        raise ValueError(f"Invalid IP address: {raw_ip!r}") from exc


def sanitize_single_line(text: str, max_len: int = 1000) -> str:
    """Strip CR/LF/NUL bytes so single console inputs cannot inject additional commands."""
    cleaned = text.replace("\x00", "").replace("\r", " ").replace("\n", " ").strip()
    return cleaned[:max_len]


def sanitize_bat_title(name: str) -> str:
    cleaned = _BAT_UNSAFE_RE.sub("", name or "Minecraft Server").strip()
    return (cleaned or "Minecraft Server")[:64]


def validate_java_executable_path(path_str: str | None) -> str | None:
    """Ensure user-provided java_path points strictly to a real java/javaw binary."""
    if path_str is None:
        return None
    clean = path_str.strip().strip('"')
    if not clean:
        return None
    candidate = Path(clean).expanduser()
    if not candidate.exists() or not candidate.is_file():
        raise ValueError(f"Java executable not found: {clean}")
    allowed_names = {"java.exe", "javaw.exe", "java"}
    if candidate.name.lower() not in allowed_names:
        raise ValueError(
            "Custom Java path must point directly to a 'java' or 'java.exe' executable."
        )
    return str(candidate.resolve())


def validate_launch_spec(server_dir: Path, launch_spec: dict[str, Any] | None) -> dict[str, Any]:
    """Validate that launch_spec cannot escape server_dir or inject shell arguments."""
    if not isinstance(launch_spec, dict):
        raise ValueError("Invalid launch_spec metadata")
    mode = launch_spec.get("mode")
    target = str(launch_spec.get("target") or "").strip()
    if mode not in ("jar", "args_file"):
        raise ValueError(f"Unsupported launch mode: {mode!r}")
    if not target or any(c in target for c in ("\r", "\n", "\x00", "&", "|", ";", "`", "$")):
        raise ValueError("Unsafe launch target path")
    resolved = safe_resolve_child(server_dir, target)
    if mode == "jar" and resolved.suffix.lower() != ".jar":
        raise ValueError("JAR launch target must end with .jar")
    if mode == "args_file" and resolved.suffix.lower() != ".txt":
        raise ValueError("Args file launch target must end with .txt")
    rel = resolved.relative_to(server_dir.resolve()).as_posix()
    return {"mode": mode, "target": rel}


def validate_safe_server_directory(folder: Path, *, for_deletion: bool = False) -> Path:
    """Block filesystem roots, OS directories, user home, and ALauncher's own app folders."""
    resolved = folder.expanduser().resolve()
    # Filesystem root (e.g. C:\ or /)
    if resolved == resolved.parent:
        raise ValueError("Refusing to operate on a filesystem root directory.")

    protected: set[Path] = {
        Path.home().resolve(),
        ROOT_DIR.resolve(),
        DATA_DIR.resolve(),
        SERVERS_DIR.resolve(),
    }

    # Common OS/system directories (Windows + POSIX)
    env_dirs = [
        os.environ.get("SystemRoot"),
        os.environ.get("WINDIR"),
        os.environ.get("ProgramFiles"),
        os.environ.get("ProgramFiles(x86)"),
        os.environ.get("ProgramData"),
        os.environ.get("USERPROFILE"),
    ]
    for raw in env_dirs:
        if raw:
            try:
                protected.add(Path(raw).resolve())
            except Exception:
                pass

    for posix_sys in ("/bin", "/sbin", "/usr", "/etc", "/var", "/lib", "/System", "/Library", "/Applications"):
        p = Path(posix_sys)
        if p.exists():
            try:
                protected.add(p.resolve())
            except Exception:
                pass

    for p in protected:
        if resolved == p:
            raise ValueError(f"Protected directory cannot be used as a server folder: {resolved}")
        # Prevent linking/deleting a parent of ALauncher itself
        if resolved in ROOT_DIR.resolve().parents:
            raise ValueError("Refusing to use a parent directory of ALauncher as a server folder.")

    # Never allow linking/deleting inside system folders like C:\Windows\...
    win_root = os.environ.get("SystemRoot")
    if win_root:
        try:
            wr = Path(win_root).resolve()
            if wr in resolved.parents:
                raise ValueError("Refusing to operate inside the Windows system directory.")
        except ValueError:
            raise
        except Exception:
            pass

    if for_deletion:
        # Extra safeguard: never delete any direct parent of the user's home folder
        home = Path.home().resolve()
        if resolved in home.parents:
            raise ValueError("Refusing to delete a parent of the user home directory.")

    return resolved


# ---------------------------------------------------------------------------
# SSRF & Cryptographic Hash Verification
# ---------------------------------------------------------------------------

def _is_private_or_local_ip(hostname: str) -> bool:
    low = hostname.lower().strip("[]")
    if low in ("localhost", "localhost.localdomain") or low.endswith(".local"):
        return True
    try:
        ip = ipaddress.ip_address(low)
        return (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        )
    except ValueError:
        return False


def validate_download_url(
    url: str,
    *,
    allowed_hosts: frozenset[str] | set[str] | None = TRUSTED_DOWNLOAD_HOSTS,
) -> str:
    """Validate an external download URL against SSRF and enforce HTTPS + host allowlist."""
    parsed = urlparse(url.strip())
    if parsed.scheme != "https":
        raise ValueError(f"Blocked non-HTTPS download URL: {url}")
    host = (parsed.hostname or "").lower()
    if not host or _is_private_or_local_ip(host):
        raise ValueError(f"Blocked download URL pointing to private/local host: {host!r}")
    if allowed_hosts is not None:
        if host not in allowed_hosts and not any(host.endswith(f".{h}") for h in allowed_hosts):
            raise ValueError(f"Blocked untrusted download host: {host}")
    return url.strip()


def compute_file_hash(path: Path, algorithm: str = "sha256") -> str:
    h = hashlib.new(algorithm)
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(131072), b""):
            h.update(chunk)
    return h.hexdigest().lower()


def verify_file_hash(path: Path, expected_hex: str | None, algorithm: str = "sha256") -> None:
    if not expected_hex:
        return
    expected = expected_hex.strip().lower()
    actual = compute_file_hash(path, algorithm=algorithm)
    if actual != expected:
        path.unlink(missing_ok=True)
        raise RuntimeError(
            f"Integrity check failed for {path.name} ({algorithm} mismatch). "
            "The downloaded file was removed for safety."
        )


# ---------------------------------------------------------------------------
# Zip Bomb, Symlink & Upload Size Protections
# ---------------------------------------------------------------------------

def is_zip_symlink(member: zipfile.ZipInfo) -> bool:
    unix_mode = member.external_attr >> 16
    return stat.S_ISLNK(unix_mode)


def safe_extract_zip_member(
    zf: zipfile.ZipFile,
    member: zipfile.ZipInfo,
    dest: Path,
    remaining_bytes: int,
) -> int:
    """Extract a single ZIP member safely, blocking symlinks and enforcing real byte caps."""
    if is_zip_symlink(member):
        raise ValueError(f"Blocked symbolic link entry in archive: {member.filename}")
    dest.parent.mkdir(parents=True, exist_ok=True)
    written = 0
    with zf.open(member, "r") as src, dest.open("wb") as dst:
        while True:
            chunk = src.read(65536)
            if not chunk:
                break
            written += len(chunk)
            if written > remaining_bytes:
                dst.close()
                dest.unlink(missing_ok=True)
                raise ValueError("Archive exceeds maximum safe uncompressed size limit (possible zip bomb).")
            dst.write(chunk)
    return written


def save_upload_with_limit(upload: UploadFile, dest: Path, max_bytes: int) -> int:
    """Stream an UploadFile to disk while enforcing a strict maximum byte size."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    written = 0
    with dest.open("wb") as fh:
        while True:
            chunk = upload.file.read(131072)
            if not chunk:
                break
            written += len(chunk)
            if written > max_bytes:
                fh.close()
                dest.unlink(missing_ok=True)
                raise ValueError(
                    f"Uploaded file exceeds maximum allowed size ({max_bytes // (1024 * 1024)} MB)."
                )
            fh.write(chunk)
    return written


def mask_secret_preview(secret: str | None) -> str:
    clean = (secret or "").strip()
    if not clean:
        return ""
    if len(clean) <= 6:
        return "••••••"
    return f"••••••{clean[-4:]}"
