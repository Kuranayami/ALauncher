from __future__ import annotations

import asyncio
import os
import platform
import re
import shutil
import subprocess
import tarfile
import zipfile
from pathlib import Path
from typing import Any, Callable

import httpx

from .config import RUNTIMES_DIR, USER_AGENT, ensure_dirs, safe_resolve_child
from .security import (
    MAX_ARCHIVE_FILES,
    MAX_RUNTIME_UNCOMPRESSED_BYTES,
    clean_subprocess_env,
    safe_extract_zip_member,
    validate_download_url,
    validate_java_executable_path,
    verify_file_hash,
)

IS_WINDOWS = platform.system() == "Windows"
JAVA_BIN_NAME = "java.exe" if IS_WINDOWS else "java"


def _adoptium_platform() -> tuple[str, str]:
    sys_name = platform.system().lower()
    if sys_name == "windows":
        os_name = "windows"
    elif sys_name == "darwin":
        os_name = "mac"
    else:
        os_name = "linux"

    machine = platform.machine().lower()
    if machine in ("arm64", "aarch64"):
        arch = "aarch64"
    else:
        arch = "x64"
    return os_name, arch

SUPPORTED_ADOPTIUM_MAJORS = [25, 21, 17, 8]

JAVA_RECOMMENDATIONS = [
    {
        "major": 25,
        "label": "Java 25 (Temurin LTS)",
        "recommended_for": "Minecraft 26.1+ (2026+ releases)",
    },
    {
        "major": 21,
        "label": "Java 21 (Temurin LTS)",
        "recommended_for": "Minecraft 1.20.5 – 1.21.11",
    },
    {
        "major": 17,
        "label": "Java 17 (Temurin LTS)",
        "recommended_for": "Minecraft 1.17 – 1.20.4",
    },
    {
        "major": 8,
        "label": "Java 8 (Temurin LTS)",
        "recommended_for": "Minecraft 1.16.5 and older (legacy Forge)",
    },
]


def parse_java_major(version_output: str) -> tuple[int | None, str]:
    """Extract major version and raw version string from `java -version` stderr/stdout."""
    m = re.search(r'version\s+"([^"]+)"', version_output)
    raw = m.group(1) if m else ""
    if not raw:
        m2 = re.search(r"openjdk\s+(\d+[\.\d_+]*)", version_output, re.IGNORECASE)
        raw = m2.group(1) if m2 else ""
    if not raw:
        return None, "unknown"
    parts = raw.replace("_", ".").split(".")
    try:
        first = int(re.sub(r"\D.*", "", parts[0]))
        if first == 1 and len(parts) > 1:
            return int(re.sub(r"\D.*", "", parts[1])), raw
        return first, raw
    except Exception:
        return None, raw


def probe_java_executable(java_exe: Path, source: str = "system") -> dict[str, Any] | None:
    if not java_exe.exists() or not java_exe.is_file():
        return None
    try:
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = subprocess.run(
            [str(java_exe), "-version"],
            capture_output=True,
            text=True,
            timeout=5,
            creationflags=creationflags,
            env=clean_subprocess_env(),
        )
        out = (proc.stderr or "") + "\n" + (proc.stdout or "")
        major, raw_ver = parse_java_major(out)
        if major is None:
            return None
        vendor = "OpenJDK"
        low = out.lower()
        if "temurin" in low or "adoptium" in low:
            vendor = "Eclipse Temurin"
        elif "microsoft" in low:
            vendor = "Microsoft OpenJDK"
        elif "zulu" in low:
            vendor = "Azul Zulu"
        elif "corretto" in low:
            vendor = "Amazon Corretto"
        elif "graal" in low:
            vendor = "GraalVM"
        elif "hotspot" in low and "oracle" in low:
            vendor = "Oracle Java"
        return {
            "path": str(java_exe.resolve()),
            "major": major,
            "version": raw_ver,
            "vendor": vendor,
            "source": source,
        }
    except Exception:
        return None


def detect_java_installations() -> list[dict[str, Any]]:
    """Scan managed ALauncher portable runtimes plus common OS Java directories."""
    ensure_dirs()
    candidates: list[tuple[Path, str]] = []

    # 1. Managed ALauncher portable runtimes
    if RUNTIMES_DIR.exists():
        for exe in RUNTIMES_DIR.rglob(JAVA_BIN_NAME):
            if exe.parent.name.lower() == "bin":
                candidates.append((exe, "managed"))

    # 2. PATH & JAVA_HOME
    path_java = shutil.which("java")
    if path_java:
        candidates.append((Path(path_java), "system"))
    java_home = os.environ.get("JAVA_HOME")
    if java_home:
        candidates.append((Path(java_home) / "bin" / JAVA_BIN_NAME, "system"))

    # 3. Common OS JDK/JRE folders
    roots: list[Path] = []
    if IS_WINDOWS:
        roots.extend(
            [
                Path(r"C:\Program Files\Java"),
                Path(r"C:\Program Files\Eclipse Adoptium"),
                Path(r"C:\Program Files\AdoptOpenJDK"),
                Path(r"C:\Program Files\Microsoft"),
                Path(r"C:\Program Files\Zulu"),
                Path(r"C:\Program Files\BellSoft"),
                Path(r"C:\Program Files\Amazon Corretto"),
                Path(r"C:\Program Files (x86)\Java"),
            ]
        )
        local_app = os.environ.get("LOCALAPPDATA")
        if local_app:
            roots.append(
                Path(local_app)
                / "Packages"
                / "Microsoft.4297127D64EC6_8wekyb3d8bbwe"
                / "LocalCache"
                / "Local"
                / "runtime"
            )
        prog_files_x86 = os.environ.get("PROGRAMFILES(X86)")
        if prog_files_x86:
            roots.append(Path(prog_files_x86) / "Minecraft Launcher" / "runtime")
    elif platform.system() == "Darwin":
        roots.extend(
            [
                Path("/Library/Java/JavaVirtualMachines"),
                Path.home() / "Library" / "Java" / "JavaVirtualMachines",
            ]
        )
    else:
        roots.extend(
            [
                Path("/usr/lib/jvm"),
                Path("/usr/lib64/jvm"),
                Path("/usr/java"),
                Path("/opt"),
                Path.home() / ".sdkman" / "candidates" / "java",
                Path.home() / ".local" / "share" / "jdk",
            ]
        )

    for root in roots:
        if not root.exists():
            continue
        is_mc_runtime_root = root.name.lower() == "runtime"
        is_generic_opt = root == Path("/opt")
        try:
            for item in root.iterdir():
                if not item.is_dir():
                    continue
                if is_generic_opt:
                    low_name = item.name.lower()
                    if not any(
                        tok in low_name
                        for tok in ("java", "jdk", "jre", "temurin", "zulu", "graal", "corretto", "adoptium", "bellsoft", "openjdk")
                    ):
                        continue
                for rel_bin in (
                    item / "bin" / JAVA_BIN_NAME,
                    item / "Contents" / "Home" / "bin" / JAVA_BIN_NAME,
                ):
                    if rel_bin.exists():
                        candidates.append((rel_bin, "system"))
                # Only recurse inside Minecraft Launcher runtime/ folders (never crawl /opt or /usr/lib/jvm!)
                if is_mc_runtime_root:
                    for nested in item.glob(f"*/**/bin/{JAVA_BIN_NAME}"):
                        candidates.append((nested, "minecraft"))
        except Exception:
            continue

    seen: set[str] = set()
    results: list[dict[str, Any]] = []
    for exe, source in candidates:
        try:
            resolved = str(exe.resolve())
            key = resolved.lower() if IS_WINDOWS else resolved
        except Exception:
            continue
        if key in seen:
            continue
        seen.add(key)
        info = probe_java_executable(exe, source=source)
        if info:
            results.append(info)

    results.sort(key=lambda r: (0 if r["source"] == "managed" else 1, -r["major"], r["path"]))
    return results


def required_java_for_mc(mc_version: str, mojang_major: int | None = None) -> int:
    if mojang_major in (8, 16, 17, 21, 25):
        return 17 if mojang_major == 16 else mojang_major
    v = mc_version.strip()
    m = re.match(r"^(\d+)\.(\d+)(?:\.(\d+))?", v)
    if not m:
        return 21
    major, minor, patch = int(m.group(1)), int(m.group(2)), int(m.group(3) or 0)
    if major >= 26:
        return 25
    if major == 1:
        if minor >= 21 or (minor == 20 and patch >= 5):
            return 21
        if minor >= 17:
            return 17
        return 8
    return 21


def pick_best_java(required_major: int, preferred_path: str | None = None) -> dict[str, Any] | None:
    if preferred_path:
        try:
            safe_java = validate_java_executable_path(preferred_path)
        except ValueError:
            safe_java = None
        if safe_java:
            info = probe_java_executable(Path(safe_java), source="custom")
            if info:
                return info

    installs = detect_java_installations()
    if not installs:
        return None

    # Exact match first
    for inst in installs:
        if inst["major"] == required_major:
            return inst

    # For legacy MC (Java 8), do NOT blindly use Java 21 if 8 isn't found — return None so caller knows to install Java 8
    if required_major <= 8:
        return None

    # For modern MC (17/21/25), newer LTS often works if exact not present (e.g. 21 for 17)
    higher = [i for i in installs if i["major"] > required_major]
    if higher:
        higher.sort(key=lambda i: i["major"])
        return higher[0]
    return None


async def download_adoptium_jre(
    major_version: int,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    """Download, verify (SHA-256), and extract a portable Eclipse Temurin JRE for this OS/arch."""
    if major_version not in SUPPORTED_ADOPTIUM_MAJORS:
        raise ValueError(
            f"Unsupported Java version {major_version}. Supported: {SUPPORTED_ADOPTIUM_MAJORS}"
        )

    ensure_dirs()
    os_name, arch = _adoptium_platform()
    if progress_cb:
        progress_cb(3.0, f"Fetching Adoptium Temurin Java {major_version} ({os_name}/{arch})...")

    api_url = (
        f"https://api.adoptium.net/v3/assets/latest/{major_version}/hotspot"
        f"?architecture={arch}&image_type=jre&os={os_name}"
    )
    headers = {"User-Agent": USER_AGENT}
    async with httpx.AsyncClient(timeout=60.0, follow_redirects=True, headers=headers) as client:
        resp = await client.get(api_url)
        resp.raise_for_status()
        assets = resp.json()
        if not assets:
            # Fallback to JDK if JRE unavailable
            resp = await client.get(
                f"https://api.adoptium.net/v3/assets/latest/{major_version}/hotspot"
                f"?architecture={arch}&image_type=jdk&os={os_name}"
            )
            resp.raise_for_status()
            assets = resp.json()
        if not assets:
            raise RuntimeError(f"No Adoptium {os_name}/{arch} build found for Java {major_version}")

        asset = assets[0]
        pkg = asset["binary"]["package"]
        dl_url = validate_download_url(pkg["link"])
        expected_sha256 = pkg.get("checksum")
        pkg_name = str(pkg.get("name") or "").lower()
        is_tar = pkg_name.endswith(".tar.gz") or pkg_name.endswith(".tgz")
        total_size = int(pkg.get("size") or 0)
        semver = asset.get("version", {}).get("semver", str(major_version))

        tmp_archive = RUNTIMES_DIR / f"temurin-{major_version}.{'tar.gz' if is_tar else 'zip'}.tmp"
        if progress_cb:
            progress_cb(6.0, f"Downloading Temurin {semver}...")

        downloaded = 0
        async with client.stream("GET", dl_url) as stream:
            stream.raise_for_status()
            if not total_size:
                total_size = int(stream.headers.get("content-length") or 0)
            with tmp_archive.open("wb") as fh:
                async for chunk in stream.aiter_bytes(chunk_size=131072):
                    fh.write(chunk)
                    downloaded += len(chunk)
                    if progress_cb and total_size > 0:
                        pct = 6.0 + (downloaded / total_size) * 72.0
                        mb_done = downloaded / (1024 * 1024)
                        mb_tot = total_size / (1024 * 1024)
                        progress_cb(
                            pct,
                            f"Downloading Temurin {semver} ({mb_done:.1f} / {mb_tot:.1f} MB)...",
                        )

    if expected_sha256:
        if progress_cb:
            progress_cb(80.0, f"Verifying SHA-256 checksum for Temurin {semver}...")
        await asyncio.to_thread(verify_file_hash, tmp_archive, expected_sha256, "sha256")

    if progress_cb:
        progress_cb(83.0, f"Extracting portable Java {major_version}...")

    target_dir = RUNTIMES_DIR / f"temurin-{major_version}"
    staging_dir = RUNTIMES_DIR / f"temurin-{major_version}-staging"

    def _extract() -> Path:
        if staging_dir.exists():
            shutil.rmtree(staging_dir, ignore_errors=True)
        staging_dir.mkdir(parents=True, exist_ok=True)
        remaining = MAX_RUNTIME_UNCOMPRESSED_BYTES
        if is_tar:
            with tarfile.open(tmp_archive, "r:gz") as tf:
                members = tf.getmembers()
                if len(members) > MAX_ARCHIVE_FILES:
                    raise ValueError("Runtime archive contains too many entries.")
                for member in members:
                    if member.issym() or member.islnk():
                        continue
                    dest = safe_resolve_child(staging_dir, member.name)
                    if member.isdir():
                        dest.mkdir(parents=True, exist_ok=True)
                    elif member.isfile():
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        src = tf.extractfile(member)
                        if src is None:
                            continue
                        with src, dest.open("wb") as dst:
                            while True:
                                chunk = src.read(65536)
                                if not chunk:
                                    break
                                remaining -= len(chunk)
                                if remaining < 0:
                                    raise ValueError("Runtime archive exceeded safe extraction limit.")
                                dst.write(chunk)
                        if member.mode:
                            try:
                                os.chmod(dest, member.mode & 0o755)
                            except OSError:
                                pass
        else:
            with zipfile.ZipFile(tmp_archive, "r") as zf:
                members = zf.infolist()
                if len(members) > MAX_ARCHIVE_FILES:
                    raise ValueError("Runtime archive contains too many entries.")
                for member in members:
                    dest = safe_resolve_child(staging_dir, member.filename)
                    if member.is_dir():
                        dest.mkdir(parents=True, exist_ok=True)
                    else:
                        written = safe_extract_zip_member(zf, member, dest, remaining)
                        remaining -= written
        tmp_archive.unlink(missing_ok=True)
        if target_dir.exists():
            shutil.rmtree(target_dir, ignore_errors=True)
        staging_dir.rename(target_dir)
        for exe in target_dir.rglob(JAVA_BIN_NAME):
            if exe.parent.name.lower() == "bin":
                if not IS_WINDOWS:
                    try:
                        os.chmod(exe, 0o755)
                    except OSError:
                        pass
                return exe
        raise RuntimeError(f"Extracted archive did not contain bin/{JAVA_BIN_NAME}")

    java_exe = await asyncio.to_thread(_extract)
    if progress_cb:
        progress_cb(96.0, "Verifying Java binary...")

    info = await asyncio.to_thread(probe_java_executable, java_exe, "managed")
    if not info:
        raise RuntimeError(f"Downloaded Java binary failed verification: {java_exe}")
    return info


async def ensure_java_for_version(
    required_major: int,
    preferred_path: str | None = None,
    auto_download: bool = True,
    progress_cb: Callable[[float, str], None] | None = None,
) -> dict[str, Any]:
    existing = await asyncio.to_thread(pick_best_java, required_major, preferred_path)
    if existing:
        return existing
    if not auto_download:
        raise RuntimeError(
            f"Java {required_major} is required but not installed. "
            f"Install Java {required_major} from the Java Runtimes tab."
        )
    # Map any non-LTS required major to closest supported Adoptium LTS
    dl_major = required_major
    if dl_major not in SUPPORTED_ADOPTIUM_MAJORS:
        if dl_major >= 22:
            dl_major = 25
        elif dl_major >= 18:
            dl_major = 21
        elif dl_major >= 9:
            dl_major = 17
        else:
            dl_major = 8
    return await download_adoptium_jre(dl_major, progress_cb=progress_cb)
