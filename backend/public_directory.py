from __future__ import annotations

import ipaddress
import re
import secrets
from datetime import datetime, timezone
from typing import Any
from urllib.parse import urlparse

import httpx

from .client_pack import analyze_client_pack
from .config import (
    USER_AGENT,
    get_server_dir,
    get_server_record,
    load_servers_registry,
    load_settings,
    upsert_server_record,
)
from .playit_manager import playit_manager
from .process_manager import process_manager
from .security import sanitize_single_line
from .server_properties import read_server_properties
from .tailscale_manager import (
    tailscale_manager,
    validate_tailscale_domain,
    validate_tailscale_invite_url,
)

_HOST_PORT_RE = re.compile(r"^[a-zA-Z0-9.-]+(?::\d{1,5})?$")


def is_safe_public_address(address: str) -> bool:
    """Reject loopback, LAN/RFC1918 IPs, and invalid hostnames so hosts never leak private IPs."""
    raw = (address or "").strip()
    if not raw or len(raw) > 255 or not _HOST_PORT_RE.fullmatch(raw):
        return False
    host = raw.split(":", 1)[0].lower()
    if host in {"localhost", "127.0.0.1", "0.0.0.0"} or host.endswith(".local"):
        return False
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved or ip.is_multicast:
            return False
    except ValueError:
        # Domain name — must contain at least one dot (e.g. analyzing-polo.tun.ply.gg)
        if "." not in host:
            return False
    return True


def validate_registry_url(raw_url: str) -> str:
    url = (raw_url or "").strip().rstrip("/")
    if not url:
        return ""
    parsed = urlparse(url)
    if parsed.scheme not in ("https", "http"):
        raise ValueError("Public Directory URL must use https:// (or http://127.0.0.1 for local dev).")
    host = (parsed.hostname or "").lower()
    if parsed.scheme == "http" and host not in ("127.0.0.1", "localhost"):
        raise ValueError("Public Directory URL must use HTTPS.")
    if not host:
        raise ValueError("Invalid Public Directory URL.")
    return url


def pick_live_playit_addresses(server_port: int, bedrock_port: int | None = None) -> tuple[str, str]:
    """Return (java_public_address, bedrock_public_address) from the active playit.gg tunnel."""
    st = playit_manager.get_status()
    if not st.get("running") or st.get("phase") != "running":
        return "", ""

    tunnels = [t for t in (st.get("tunnels") or []) if not t.get("is_disabled") and t.get("display_address")]
    if not tunnels:
        return "", ""

    java_addr = ""
    bedrock_addr = ""
    for t in tunnels:
        lport = t.get("local_port")
        addr = str(t.get("display_address") or "").strip()
        if lport == server_port and not java_addr:
            java_addr = addr
        elif bedrock_port and lport == bedrock_port and not bedrock_addr:
            bedrock_addr = addr

    if not java_addr:
        java_addr = str(tunnels[0].get("display_address") or "").strip()
    return java_addr, bedrock_addr


async def build_public_listing_payload(server_id: str, *, include_mods: bool = True) -> dict[str, Any]:
    record = get_server_record(server_id)
    if not record:
        raise ValueError(f"Server '{server_id}' not found")

    server_dir = get_server_dir(server_id)
    props, _ = read_server_properties(server_dir)
    runtime = process_manager.get_status(server_id)

    crossplay_cfg = record.get("crossplay") or {}
    bedrock_port = int(crossplay_cfg.get("bedrock_port") or 19132) if crossplay_cfg.get("enabled") else None
    server_port = int(props.get("server-port") or record.get("port") or 25565)
    live_java, live_bedrock = pick_live_playit_addresses(server_port, bedrock_port)

    cm = record.get("connection_methods") if isinstance(record.get("connection_methods"), dict) else {}
    playit_enabled = bool(cm.get("playit_enabled", True))
    tailscale_enabled = bool(cm.get("tailscale_enabled", False))
    ts_domain = str(cm.get("tailscale_domain") or "").strip().rstrip(".").lower()
    ts_address = f"{ts_domain}:{server_port}" if ts_domain else ""
    raw_ts_invite = str(cm.get("tailscale_invite_url") or "").strip()
    ts_invite_url = ""
    if tailscale_enabled and raw_ts_invite:
        try:
            ts_invite_url = validate_tailscale_invite_url(raw_ts_invite)
        except ValueError:
            ts_invite_url = ""

    saved_pub_addr = str(record.get("public_address") or "").strip()
    playit_address = (
        live_java
        or (saved_pub_addr if not saved_pub_addr.lower().split(":")[0].endswith(".ts.net") else "")
    ) if playit_enabled else ""
    address = playit_address or (ts_address if tailscale_enabled else "") or saved_pub_addr
    bedrock_address = (live_bedrock or str(record.get("public_bedrock_address") or "").strip()) if playit_enabled else ""

    max_players = 20
    try:
        max_players = int(props.get("max-players") or 20)
    except ValueError:
        max_players = 20

    motd = sanitize_single_line(
        str(record.get("public_description") or props.get("motd") or "Minecraft Server powered by ALauncher"),
        180,
    )

    client_mods: list[dict[str, Any]] = list(record.get("public_client_mods") or [])
    if include_mods:
        try:
            inspection = await analyze_client_pack(
                server_dir=server_dir,
                server_name=str(record.get("name") or server_id),
                server_loader=str(record.get("loader") or "vanilla"),
                mc_version=str(record.get("mc_version") or ""),
            )
            client_mods = [
                {
                    "name": m.get("name") or m.get("filename"),
                    "filename": m.get("filename"),
                    "project_id": m.get("project_id") or "",
                    "version_id": m.get("version_id") or "",
                    "version_number": m.get("version_number") or "",
                    "download_url": m.get("url") or "",
                    "sha1": (m.get("hashes") or {}).get("sha1") or "",
                    "sha512": (m.get("hashes") or {}).get("sha512") or "",
                    "size_bytes": int(m.get("size_bytes") or 0),
                    "project_url": m.get("project_url") or "",
                }
                for m in (inspection.get("included_mods") or [])
                if m.get("url")
            ]
        except Exception:
            pass

    rp_url = (props.get("resource-pack") or "").strip()
    rp_sha1 = (props.get("resource-pack-sha1") or "").strip()
    rp_required = str(props.get("require-resource-pack") or "false").lower() == "true"

    online_players = len(runtime.get("players") or [])
    is_online = runtime.get("status") in ("running", "starting")

    return {
        "id": str(record.get("public_listing_id") or f"srv-{server_id}"),
        "local_server_id": server_id,
        "name": sanitize_single_line(str(record.get("name") or server_id), 64),
        "motd": motd,
        "address": address,
        "playit_enabled": playit_enabled,
        "playit_address": playit_address,
        "tailscale_enabled": tailscale_enabled,
        "tailscale_domain": ts_domain if tailscale_enabled else "",
        "tailscale_address": ts_address if tailscale_enabled else "",
        "tailscale_invite_url": ts_invite_url if tailscale_enabled else "",
        "has_tailscale_invite": bool(ts_invite_url) if tailscale_enabled else False,
        "bedrock_address": bedrock_address,
        "loader": str(record.get("loader") or "vanilla"),
        "mc_version": str(record.get("mc_version") or ""),
        "loader_version": str(record.get("loader_version") or ""),
        "crossplay": bool(crossplay_cfg.get("enabled") or record.get("loader") == "crossplay"),
        "online": is_online,
        "online_players": online_players,
        "max_players": max_players,
        "client_mods": client_mods,
        "mod_count": len(client_mods),
        "resource_pack": {
            "url": rp_url,
            "sha1": rp_sha1,
            "required": rp_required,
        }
        if rp_url
        else None,
        "updated_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
    }


async def publish_heartbeat_to_registry(
    listing: dict[str, Any],
    owner_token: str,
    registry_url: str | None = None,
) -> dict[str, Any]:
    url = validate_registry_url(
        registry_url if registry_url is not None else str(load_settings().get("public_directory_url") or "")
    )
    if not url:
        return {"published_remote": False, "reason": "no_registry_url"}

    payload = {k: v for k, v in listing.items() if k != "local_server_id"}
    payload["owner_token"] = owner_token

    async with httpx.AsyncClient(timeout=12.0, headers={"User-Agent": USER_AGENT}) as client:
        resp = await client.post(f"{url}/api/servers/heartbeat", json=payload)
        resp.raise_for_status()
        return {"published_remote": True, "response": resp.json()}


async def unpublish_from_registry(
    listing_id: str,
    owner_token: str,
    registry_url: str | None = None,
) -> None:
    url = validate_registry_url(
        registry_url if registry_url is not None else str(load_settings().get("public_directory_url") or "")
    )
    if not url or not listing_id or not owner_token:
        return
    try:
        async with httpx.AsyncClient(timeout=10.0, headers={"User-Agent": USER_AGENT}) as client:
            await client.delete(
                f"{url}/api/servers/{listing_id}",
                headers={"X-Owner-Token": owner_token},
            )
    except Exception:
        pass


async def set_server_visibility(
    server_id: str,
    visibility: str,
    *,
    description: str | None = None,
    custom_address: str | None = None,
    publish_via: str = "auto",
    tailscale_domain: str | None = None,
    tailscale_invite_url: str | None = None,
) -> dict[str, Any]:
    record = get_server_record(server_id)
    if not record:
        raise ValueError(f"Server '{server_id}' not found")

    if visibility == "private":
        listing_id = str(record.get("public_listing_id") or "")
        owner_token = str(record.get("public_owner_token") or "")
        record["visibility"] = "private"
        upsert_server_record(server_id, record)
        if listing_id and owner_token:
            await unpublish_from_registry(listing_id, owner_token)
        return {
            "visibility": "private",
            "needs_playit": False,
            "needs_tunnel": False,
            "published_remote": False,
            "server": record,
        }

    # visibility == "public" — supports playit.gg, Tailscale (.ts.net), or both side by side!
    server_port = int(record.get("port") or 25565)
    crossplay_cfg = record.get("crossplay") or {}
    bedrock_port = int(crossplay_cfg.get("bedrock_port") or 19132) if crossplay_cfg.get("enabled") else None
    live_java, live_bedrock = pick_live_playit_addresses(server_port, bedrock_port)

    cm = dict(record.get("connection_methods") or {})
    cm.setdefault("playit_enabled", True)
    cm.setdefault("tailscale_enabled", False)

    # Apply any Tailscale fields submitted directly from the Go Public modal
    if tailscale_domain is not None and tailscale_domain.strip():
        cm["tailscale_domain"] = validate_tailscale_domain(tailscale_domain)
        cm["tailscale_enabled"] = True
    if tailscale_invite_url is not None and tailscale_invite_url.strip():
        cm["tailscale_invite_url"] = validate_tailscale_invite_url(tailscale_invite_url)
        cm["tailscale_invite_updated_at"] = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
        cm["tailscale_enabled"] = True

    if publish_via == "tailscale":
        cm["tailscale_enabled"] = True
        if not cm.get("tailscale_domain"):
            ts_st = tailscale_manager.get_status()
            if ts_st.get("logged_in") and ts_st.get("self_dns_name"):
                cm["tailscale_domain"] = str(ts_st["self_dns_name"]).strip().lower()
        # If playit isn't running, default to Tailscale-only when owner explicitly chose Publish via Tailscale
        if not live_java and not (custom_address or "").strip():
            cm["playit_enabled"] = False

    record["connection_methods"] = cm

    ts_domain = str(cm.get("tailscale_domain") or "").strip().rstrip(".").lower()
    ts_address = f"{ts_domain}:{server_port}" if (cm.get("tailscale_enabled") and ts_domain) else ""
    playit_candidate = (custom_address or "").strip() or (live_java if cm.get("playit_enabled", True) else "")

    if publish_via == "tailscale":
        chosen_address = ts_address
    else:
        chosen_address = playit_candidate or ts_address

    if not chosen_address:
        st = playit_manager.get_status()
        ts_st = tailscale_manager.get_status()
        return {
            "visibility": record.get("visibility", "private"),
            "needs_playit": True,
            "needs_tunnel": True,
            "playit_installed": bool(st.get("installed")),
            "playit_running": bool(st.get("running")),
            "playit_phase": st.get("phase", "offline"),
            "tailscale_installed": bool(ts_st.get("installed")),
            "tailscale_logged_in": bool(ts_st.get("logged_in")),
            "tailscale_self_dns_name": str(ts_st.get("self_dns_name") or ""),
            "message": "Start playit.gg (recommended for public players) or enable Tailscale (.ts.net + reusable share link) to publish your server.",
        }

    if not is_safe_public_address(chosen_address):
        raise ValueError(
            "Public address must be a valid public tunnel or .ts.net domain (like analyzing-polo.tun.ply.gg or host-pc.tail1234.ts.net:25565) — local or private LAN IPs are blocked for safety."
        )

    if not record.get("public_listing_id"):
        record["public_listing_id"] = f"{server_id}-{secrets.token_hex(4)}"
    if not record.get("public_owner_token"):
        record["public_owner_token"] = secrets.token_urlsafe(32)

    record["visibility"] = "public"
    record["public_address"] = chosen_address
    if live_bedrock:
        record["public_bedrock_address"] = live_bedrock
    if description is not None:
        record["public_description"] = sanitize_single_line(description, 180)
    upsert_server_record(server_id, record)

    listing = await build_public_listing_payload(server_id, include_mods=True)
    record["public_client_mods"] = listing.get("client_mods") or []
    upsert_server_record(server_id, record)

    remote_error: str | None = None
    published_remote = False
    try:
        pub = await publish_heartbeat_to_registry(listing, str(record["public_owner_token"]))
        published_remote = bool(pub.get("published_remote"))
    except Exception as exc:
        remote_error = str(exc)

    return {
        "visibility": "public",
        "needs_playit": False,
        "needs_tunnel": False,
        "published_remote": published_remote,
        "remote_error": remote_error,
        "listing": listing,
    }


async def list_public_servers() -> dict[str, Any]:
    """Combine live public servers from the Cloudflare Worker registry + locally published servers."""
    settings = load_settings()
    registry_url = str(settings.get("public_directory_url") or "").strip().rstrip("/")
    remote_servers: list[dict[str, Any]] = []
    remote_error: str | None = None

    if registry_url:
        try:
            async with httpx.AsyncClient(timeout=10.0, headers={"User-Agent": USER_AGENT}) as client:
                r = await client.get(f"{registry_url}/api/servers")
                r.raise_for_status()
                data = r.json()
                items = data.get("servers") if isinstance(data, dict) else data
                if isinstance(items, list):
                    remote_servers = [s for s in items if isinstance(s, dict) and s.get("address")]
        except Exception as exc:
            remote_error = str(exc)

    # Also build local public listings (so the host always sees their own public servers immediately!)
    by_id: dict[str, dict[str, Any]] = {}
    for srv in remote_servers:
        sid = str(srv.get("id") or "")
        if sid:
            entry = dict(srv)
            entry["is_local"] = False
            by_id[sid] = entry

    reg = load_servers_registry()
    for local_id, rec in reg.items():
        if rec.get("visibility") != "public":
            continue
        try:
            listing = await build_public_listing_payload(local_id, include_mods=False)
            if not listing.get("address"):
                continue
            listing["is_local"] = True
            by_id[listing["id"]] = listing
        except Exception:
            continue

    merged = sorted(
        by_id.values(),
        key=lambda s: (
            0 if s.get("online") else 1,
            -int(s.get("online_players") or 0),
            str(s.get("name") or "").lower(),
        ),
    )
    return {
        "servers": merged,
        "registry_url": registry_url,
        "registry_configured": bool(registry_url),
        "remote_error": remote_error,
    }


async def heartbeat_all_public_servers() -> None:
    """Periodic background heartbeat keeping public online servers live in the Cloudflare Worker."""
    settings = load_settings()
    registry_url = str(settings.get("public_directory_url") or "").strip()
    if not registry_url:
        return
    reg = load_servers_registry()
    for server_id, rec in reg.items():
        if rec.get("visibility") != "public":
            continue
        owner_token = str(rec.get("public_owner_token") or "")
        if not owner_token:
            continue
        try:
            listing = await build_public_listing_payload(server_id, include_mods=False)
            if listing.get("address") and is_safe_public_address(str(listing["address"])):
                await publish_heartbeat_to_registry(listing, owner_token, registry_url)
        except Exception:
            continue
