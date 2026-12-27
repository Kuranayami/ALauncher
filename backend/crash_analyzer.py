from __future__ import annotations

import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# JVM bytecode class file major version -> required Java version
_CLASS_VERSION_TO_JAVA: dict[int, int] = {
    52: 8,
    55: 11,
    60: 16,
    61: 17,
    65: 21,
    69: 25,
}


def list_crash_reports(server_dir: Path, limit: int = 10) -> list[dict[str, Any]]:
    crash_dir = server_dir / "crash-reports"
    if not crash_dir.exists() or not crash_dir.is_dir():
        return []
    files = [p for p in crash_dir.glob("*.txt") if p.is_file()]
    files.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    out: list[dict[str, Any]] = []
    for f in files[:limit]:
        st = f.stat()
        out.append(
            {
                "filename": f.name,
                "path": f"crash-reports/{f.name}",
                "size_bytes": st.st_size,
                "modified_at": datetime.fromtimestamp(st.st_mtime, tz=timezone.utc).isoformat(),
            }
        )
    return out


def _read_tail(path: Path, max_bytes: int = 120_000) -> str:
    if not path.exists() or not path.is_file():
        return ""
    try:
        size = path.stat().st_size
        with path.open("rb") as fh:
            if size > max_bytes:
                fh.seek(size - max_bytes)
            return fh.read().decode("utf-8", errors="replace")
    except Exception:
        return ""


def analyze_server_crashes(
    server_dir: Path,
    recent_console_logs: list[dict[str, Any]] | None = None,
    loader: str = "vanilla",
) -> dict[str, Any]:
    """Inspect latest crash report, latest.log, and console buffer to diagnose common Minecraft server failures."""
    reports = list_crash_reports(server_dir, limit=8)
    corpus_parts: list[str] = []

    if reports:
        latest_crash = server_dir / reports[0]["path"]
        corpus_parts.append(_read_tail(latest_crash, max_bytes=80_000))

    latest_log = server_dir / "logs" / "latest.log"
    if latest_log.exists():
        corpus_parts.append(_read_tail(latest_log, max_bytes=90_000))

    if recent_console_logs:
        corpus_parts.append("\n".join(str(x.get("line", "")) for x in recent_console_logs[-300:]))

    text = "\n".join(p for p in corpus_parts if p)
    findings: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    def _add(
        fid: str,
        severity: str,
        title: str,
        summary: str,
        evidence: str = "",
        fix_action: str | None = None,
        fix_label: str | None = None,
        fix_payload: dict[str, Any] | None = None,
    ) -> None:
        if fid in seen_ids:
            return
        seen_ids.add(fid)
        findings.append(
            {
                "id": fid,
                "severity": severity,  # error | warn | info
                "title": title,
                "summary": summary,
                "evidence": evidence[:280].strip(),
                "fix_action": fix_action,
                "fix_label": fix_label,
                "fix_payload": fix_payload or {},
            }
        )

    if not text.strip():
        return {
            "status": "no_logs",
            "crash_reports": reports,
            "findings": [],
            "analyzed_at": datetime.now(timezone.utc).isoformat(),
        }

    # 1. Client-only mod crash on dedicated server
    m_client = re.search(
        r"(NoClassDefFoundError:\s*net/minecraft/client/[^\s\r\n]+|"
        r"Attempted to load class net/minecraft/client/[^\r\n]+|"
        r"InvalidDistException[^\r\n]*|"
        r"RuntimeSideException[^\r\n]*|"
        r"Cannot load class net\.minecraft\.client\.[^\r\n]+|"
        r"invalid dist DEDICATED_SERVER[^\r\n]*|"
        r"environment type SERVER[^\r\n]*)",
        text,
        re.IGNORECASE,
    )
    if m_client:
        _add(
            "client_only_mod",
            "error",
            "Client-Only Mod Crashed Dedicated Server",
            "A rendering, HUD, or shader mod built only for the Minecraft client tried to load on your server.",
            evidence=m_client.group(0),
            fix_action="filter_client_mods",
            fix_label="Scan & Disable Client-Only Mods",
        )

    # 2. Missing mod dependency (Fabric / Forge / NeoForge)
    dep_matches: list[str] = []
    for pat in (
        r"requires\s+(?:any\s+version\s+of\s+|version\s+[^\s]+\s+of\s+)?(?:mod\s+)?['\"{]?([a-zA-Z0-9_-]{2,40})['\"}]?",
        r"Missing or unsupported mandatory dependencies:[\s\S]{0,160}?Mod ID:\s*'([a-zA-Z0-9_-]{2,40})'",
        r"Could not find required mod:\s*[^\r\n]*requires\s*\{([a-zA-Z0-9_-]{2,40})",
        r"Mod\s+([a-zA-Z0-9_-]{2,40})\s+requires\s+([a-zA-Z0-9_-]{2,40})",
    ):
        for mm in re.finditer(pat, text, re.IGNORECASE):
            dep = mm.group(mm.lastindex or 1)
            if dep.lower() not in ("minecraft", "java", "fabricloader", "forge", "neoforge"):
                if dep not in dep_matches:
                    dep_matches.append(dep)
    if dep_matches:
        top_dep = dep_matches[0]
        all_deps = ", ".join(dep_matches[:5])
        _add(
            "missing_dependency",
            "error",
            f"Missing Required Mod Dependency: {top_dep}",
            f"One or more installed mods require missing library mod(s): {all_deps}. Install them from Content Hub and restart.",
            evidence=f"Required mod(s): {all_deps}",
            fix_action="browse_mod",
            fix_label=f"Search '{top_dep}' in Content Hub",
            fix_payload={"query": top_dep},
        )

    # 3. Wrong Java version (UnsupportedClassVersionError)
    m_java = re.search(
        r"UnsupportedClassVersionError[^\r\n]*class file version\s+(\d+)\.0[^\r\n]*|"
        r"compiled by a more recent version of the Java Runtime \(class file version (\d+)\.0\)",
        text,
    )
    if m_java:
        raw_cf = next((g for g in m_java.groups() if g and g.isdigit()), None)
        req_java = _CLASS_VERSION_TO_JAVA.get(int(raw_cf), 21) if raw_cf else 21
        _add(
            "wrong_java_version",
            "error",
            f"Java {req_java} Required",
            f"This server or one of its mods was compiled for Java {req_java} (class file version {raw_cf or 'newer'}). Install Java {req_java} and select it in Server Properties.",
            evidence=m_java.group(0),
            fix_action="install_java",
            fix_label=f"Install Portable Java {req_java}",
            fix_payload={"major_version": req_java},
        )

    # 4. Port already in use
    m_port = re.search(
        r"(FAILED TO BIND TO PORT[^\r\n]*|Address already in use[^\r\n]*|Perhaps a server is already running on that port[^\r\n]*)",
        text,
        re.IGNORECASE,
    )
    if m_port:
        _add(
            "port_in_use",
            "error",
            "Server Port Already in Use",
            "Another Minecraft server or program is already listening on this port. Stop the other server or pick a different port (e.g. 25566) in Properties.",
            evidence=m_port.group(0),
            fix_action="open_properties",
            fix_label="Open Properties Tab",
        )

    # 5. Out of Memory
    m_oom = re.search(
        r"(java\.lang\.OutOfMemoryError[^\r\n]*|GC overhead limit exceeded[^\r\n]*)",
        text,
        re.IGNORECASE,
    )
    if m_oom:
        _add(
            "out_of_memory",
            "error",
            "Server Ran Out of Memory (RAM)",
            "The JVM exhausted its Max RAM limit. Increase Max RAM in Properties (e.g. 6 GB–8 GB for heavy modpacks) and restart.",
            evidence=m_oom.group(0),
            fix_action="open_properties",
            fix_label="Increase RAM in Properties",
        )

    # 6. EULA not accepted
    m_eula = re.search(r"You need to agree to the EULA[^\r\n]*", text, re.IGNORECASE)
    if m_eula:
        _add(
            "eula_required",
            "error",
            "Minecraft EULA Not Accepted",
            "Mojang's EULA must be accepted before the server can boot.",
            evidence=m_eula.group(0),
            fix_action="accept_eula",
            fix_label="Accept EULA Now",
        )

    # 7. Duplicate mods
    m_dup = re.search(
        r"(Duplicate mods found[^\r\n]*|Found duplicate mod[^\r\n]*|Mod ID '[^']+' is provided by multiple mods[^\r\n]*)",
        text,
        re.IGNORECASE,
    )
    if m_dup:
        _add(
            "duplicate_mods",
            "error",
            "Duplicate Mod Files Detected",
            "Two versions of the same mod are installed in your mods/plugins folder. Remove the older duplicate in the Mods tab.",
            evidence=m_dup.group(0),
            fix_action="open_mods",
            fix_label="Open Mods Tab",
        )

    # 8. Watchdog tick hang
    m_hang = re.search(
        r"(A single server tick took [\d.]+ seconds[^\r\n]*|ServerHangWatchdog[^\r\n]*)",
        text,
        re.IGNORECASE,
    )
    if m_hang:
        _add(
            "watchdog_hang",
            "warn",
            "Server Watchdog Timeout (Slow Tick)",
            "A single world tick took over 60 seconds (common on heavy modpacks during worldgen). Try setting max-tick-time=-1 in Properties or allocating more RAM.",
            evidence=m_hang.group(0),
            fix_action="open_properties",
            fix_label="Tune max-tick-time in Properties",
        )

    # 9. Mixin / Loader mismatch
    m_mixin = re.search(
        r"(MixinApplyError[^\r\n]*|MixinTransformerError[^\r\n]*|Incompatible mod set![^\r\n]*)",
        text,
        re.IGNORECASE,
    )
    if m_mixin and "missing_dependency" not in seen_ids and "client_only_mod" not in seen_ids:
        _add(
            "mod_conflict",
            "error",
            "Mod Version or Mixin Conflict",
            "A mod failed to patch the game (usually caused by a mod built for a different Minecraft version or two mods editing the same feature). Check for mod updates or disable recently added mods.",
            evidence=m_mixin.group(0),
            fix_action="open_mods",
            fix_label="Review Installed Mods",
        )

    # 10. World lock / corrupted chunk
    m_lock = re.search(
        r"(Failed to check session lock[^\r\n]*|session\.lock[^\r\n]*already locked[^\r\n]*)",
        text,
        re.IGNORECASE,
    )
    if m_lock:
        _add(
            "world_locked",
            "error",
            "World Folder Locked (session.lock)",
            "Another Java process is still holding your world's session.lock file. Stop any stray server process before restarting.",
            evidence=m_lock.group(0),
        )

    status = "issues_found" if findings else "healthy"
    return {
        "status": status,
        "loader": loader,
        "crash_reports": reports,
        "findings": findings,
        "analyzed_at": datetime.now(timezone.utc).isoformat(),
    }
