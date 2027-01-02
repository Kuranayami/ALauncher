from __future__ import annotations

import asyncio
import os
import platform
import shutil
import signal
import subprocess
import sys
import tempfile
import webbrowser
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

import httpx
from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles

from .app_updater import apply_app_update, check_for_app_update
from .automation import automation_manager, get_server_automation
from .config import (
    APP_VERSION,
    DATA_DIR,
    EXPORTS_DIR,
    FRONTEND_DIST_DIR,
    IS_FROZEN,
    SERVERS_DIR,
    USER_AGENT,
    delete_server_record,
    ensure_dirs,
    get_server_dir,
    get_server_record,
    load_servers_registry,
    load_settings,
    safe_resolve_child,
    save_settings,
    slugify_server_id,
    upsert_server_record,
)
from .client_pack import analyze_client_pack, build_client_mrpack
from .crash_analyzer import analyze_server_crashes
from .crossplay_manager import (
    detect_crossplay_state,
    install_crossplay_addons,
    is_crossplay_supported,
    remove_crossplay_addons,
)
from .discord_alerts import send_discord_alert, validate_discord_webhook_url
from .file_world_manager import (
    MAX_ICON_BYTES,
    apply_resource_pack_config,
    delete_datapack,
    delete_server_file_entry,
    delete_server_icon,
    get_resource_pack_config,
    get_worlds_and_datapacks,
    inspect_and_hash_resource_pack_url,
    install_uploaded_world_zip,
    list_server_files,
    read_server_text_file,
    reset_world_dimension,
    validate_and_save_server_icon,
    write_server_text_file,
)
from .java_manager import (
    JAVA_RECOMMENDATIONS,
    detect_java_installations,
    download_adoptium_jre,
    required_java_for_mc,
)
from .loaders import (
    detect_launch_spec,
    install_server_loader,
    list_loader_builds,
    list_mc_versions,
)
from .mod_manager import (
    MODRINTH_API,
    delete_mod,
    filter_client_mods_bulk,
    get_content_folder,
    get_modrinth_versions,
    inspect_modpack_archive,
    install_curseforge_mod,
    install_modrinth_mod,
    install_mrpack_file,
    install_uploaded_modpack,
    list_installed_mods,
    scan_mods_with_modrinth,
    search_curseforge,
    search_modrinth,
    toggle_mod,
)
from .models import (
    AutomationConfigRequest,
    BackupCreateRequest,
    ClientPackExportRequest,
    CommandRequest,
    CreateServerFromModpackRequest,
    CreateServerRequest,
    CrossplayToggleRequest,
    CurseForgeInstallRequest,
    DiscordTestRequest,
    EngineUpdateRequest,
    ExportServerRequest,
    FileWriteRequest,
    ImportFolderRequest,
    InspectFolderRequest,
    JavaDownloadRequest,
    ModClientFilterActionRequest,
    ModrinthInstallRequest,
    ModSideScanRequest,
    ModUpdateApplyRequest,
    PlayerActionRequest,
    PropertiesUpdateRequest,
    PublicServerJoinRequest,
    RemoteAuthRequest,
    RemoteSafeModeRequest,
    RemoteShareStartRequest,
    ResourcePackConfigRequest,
    ResourcePackInspectRequest,
    ServerConnectionMethodsRequest,
    ServerVisibilityRequest,
    SettingsUpdateRequest,
    TailscaleAutoSetupRequest,
    TailscaleDiagnoseRequest,
    TailscaleOpenInviteRequest,
    UpdateServerConfigRequest,
    WorldResetRequest,
)
from .public_directory import (
    heartbeat_all_public_servers,
    list_public_servers,
    set_server_visibility,
    validate_registry_url,
)
from .sklauncher_bridge import (
    build_mrpack_from_listing,
    detect_sklauncher,
    install_server_to_sklauncher,
)
from .tailscale_manager import (
    tailscale_manager,
    validate_tailscale_domain,
    validate_tailscale_invite_url,
)
from .remote_share import (
    REMOTE_SESSION_COOKIE,
    SESSION_TTL_SECONDS,
    install_cloudflared,
    is_cloudflare_or_proxied_request,
    is_remote_request_blocked_route,
    remote_share_manager,
)
from .server_transfer import (
    copy_server_directory,
    export_server_archive,
    extract_server_zip,
    inspect_server_directory,
    inspect_server_zip,
    list_server_exports,
    open_native_folder_dialog,
)
from .players_backups import (
    add_op,
    add_whitelist,
    ban_ip,
    ban_player,
    create_world_backup,
    delete_backup,
    get_players_state,
    list_backups,
    remove_op,
    remove_whitelist,
    restore_world_backup,
    unban_ip,
    unban_player,
)
from .playit_manager import install_playit_agent, playit_manager
from .process_manager import process_manager
from .security import (
    MAX_UPLOAD_MOD_BYTES,
    MAX_UPLOAD_SERVER_ZIP_BYTES,
    allow_remote_binding,
    clean_subprocess_env,
    is_loopback_host,
    is_trusted_origin,
    mask_secret_preview,
    open_external_url,
    sanitize_single_line,
    save_upload_with_limit,
    validate_download_url,
    validate_ip_address,
    validate_java_executable_path,
    validate_mc_username,
    validate_safe_server_directory,
    validate_url_segment,
    verify_file_hash,
)
from .server_properties import (
    DEFAULT_SERVER_PROPERTIES,
    PROPERTIES_SCHEMA,
    read_eula,
    read_server_properties,
    write_eula,
    write_server_properties,
)
from .tasks import task_manager
from .updater import (
    apply_mod_updates,
    check_engine_update,
    check_mod_updates,
    update_server_engine,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_dirs()
    automation_manager.start()

    async def _public_heartbeat_loop() -> None:
        while True:
            try:
                await asyncio.sleep(45)
                await heartbeat_all_public_servers()
            except asyncio.CancelledError:
                break
            except Exception:
                pass

    hb_task = asyncio.create_task(_public_heartbeat_loop())
    yield
    hb_task.cancel()
    try:
        await hb_task
    except asyncio.CancelledError:
        pass
    await automation_manager.stop()
    await remote_share_manager.stop()
    await playit_manager.stop()
    await process_manager.stop_all()


app = FastAPI(
    title="ALauncher API",
    version="1.3.2",
    description="Local Minecraft Server Launcher supporting Vanilla, Fabric, Forge, NeoForge, Paper, custom mods & modpacks.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$",
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept"],
)


@app.middleware("http")
async def security_guard_middleware(request: Request, call_next):
    """Enforce loopback-only Host/Origin checks OR authenticated Cloudflare Quick Tunnel co-admin access."""
    host = request.headers.get("host")
    is_remote = is_cloudflare_or_proxied_request(request.headers)
    request.state.is_remote = is_remote

    if is_remote:
        # 1. Remote sharing must be actively started by the host AND match the exact live tunnel host
        if not remote_share_manager.is_running() or not remote_share_manager.is_valid_remote_host(host):
            return JSONResponse(
                status_code=403,
                content={"detail": "Remote sharing is offline or invalid tunnel host."},
            )

        # 2. Strict Origin / Sec-Fetch-Site anti-CSRF check against the live HTTPS tunnel domain
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            origin = request.headers.get("origin")
            if origin and not remote_share_manager.is_valid_remote_origin(origin):
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Blocked cross-origin request over remote tunnel."},
                )
            sec_fetch_site = (request.headers.get("sec-fetch-site") or "").lower()
            if sec_fetch_site == "cross-site":
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Blocked cross-site request."},
                )

        path = request.url.path
        client_ip = (
            request.headers.get("cf-connecting-ip")
            or request.headers.get("x-forwarded-for", "").split(",")[0].strip()
            or (request.client.host if request.client else "remote")
        )

        # 3. Seamless ?invite=<token> redemption -> sets HttpOnly Secure cookie & strips token from URL bar
        if request.method == "GET" and path == "/" and "invite" in request.query_params:
            tok = request.query_params.get("invite", "")
            sid, err = remote_share_manager.redeem_invite_token(
                tok, client_ip, request.headers.get("user-agent", "")
            )
            if sid:
                resp = RedirectResponse(url="/", status_code=302)
                resp.set_cookie(
                    key=REMOTE_SESSION_COOKIE,
                    value=sid,
                    max_age=SESSION_TTL_SECONDS,
                    httponly=True,
                    secure=True,
                    samesite="lax",
                    path="/",
                )
                return resp
            return RedirectResponse(url="/?remote_error=invalid_invite", status_code=302)

        # 4. Enforce session cookie on all /api/* routes except public health/auth/session checks
        public_remote_api = {
            "/api/health",
            "/api/remote/session",
            "/api/remote/auth",
            "/api/remote/logout",
        }
        if path.startswith("/api/") and path.rstrip("/") not in public_remote_api:
            sid = request.cookies.get(REMOTE_SESSION_COOKIE)
            if not remote_share_manager.validate_session(sid):
                return JSONResponse(
                    status_code=401,
                    content={"detail": "Remote session required. Open your friend's invite link to sign in."},
                )
            # 5. Enforce host-only & Safe Co-Admin permission guardrails
            blocked_reason = is_remote_request_blocked_route(
                request.method, path, remote_share_manager.safe_mode
            )
            if blocked_reason:
                return JSONResponse(status_code=403, content={"detail": blocked_reason})

    elif not allow_remote_binding():
        if not is_loopback_host(host):
            return JSONResponse(
                status_code=403,
                content={"detail": "Blocked non-loopback Host header (DNS rebinding protection)."},
            )
        if request.method in ("POST", "PUT", "PATCH", "DELETE"):
            origin = request.headers.get("origin")
            if origin and not is_trusted_origin(origin):
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Blocked cross-origin state-changing request."},
                )
            sec_fetch_site = (request.headers.get("sec-fetch-site") or "").lower()
            if sec_fetch_site == "cross-site":
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Blocked cross-site request."},
                )

    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Cross-Origin-Resource-Policy", "same-origin")
    return response


def _require_server(server_id: str) -> tuple[dict[str, Any], Path]:
    try:
        record = get_server_record(server_id)
        if not record:
            raise HTTPException(status_code=404, detail=f"Server '{server_id}' not found")
        return record, get_server_dir(server_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


def _format_connection_methods(record: dict[str, Any], port: int) -> dict[str, Any]:
    raw_cm = record.get("connection_methods")
    cm = raw_cm if isinstance(raw_cm, dict) else {}
    playit_enabled = bool(cm.get("playit_enabled", True))
    tailscale_enabled = bool(cm.get("tailscale_enabled", False))
    domain = str(cm.get("tailscale_domain") or "").strip().rstrip(".").lower()
    raw_invite = str(cm.get("tailscale_invite_url") or "").strip()
    updated_at = str(cm.get("tailscale_invite_updated_at") or "").strip()
    days_old = 0
    if updated_at:
        try:
            dt = datetime.fromisoformat(updated_at.replace("Z", "+00:00"))
            days_old = max(0, int((datetime.now(timezone.utc) - dt).total_seconds() // 86400))
        except Exception:
            days_old = 0
    return {
        "playit_enabled": playit_enabled,
        "tailscale_enabled": tailscale_enabled,
        "tailscale_domain": domain,
        "tailscale_address": f"{domain}:{port}" if domain else "",
        "has_tailscale_invite": bool(raw_invite),
        "tailscale_invite_updated_at": updated_at,
        "tailscale_invite_days_old": days_old,
        "tailscale_invite_possibly_expired": bool(raw_invite and days_old >= 30),
    }


def _enrich_server(server_id: str, record: dict[str, Any]) -> dict[str, Any]:
    server_dir = get_server_dir(server_id)
    rt = process_manager.get_status(server_id)
    props, _ = read_server_properties(server_dir)
    eula = read_eula(server_dir)
    content_dir = server_dir / ("plugins" if record.get("loader") in ("paper", "crossplay") else "mods")
    mod_count = 0
    if content_dir.exists():
        mod_count = sum(
            1
            for p in content_dir.iterdir()
            if p.is_file() and (p.name.lower().endswith(".jar") or p.name.lower().endswith(".jar.disabled"))
        )
    backup_count = len(list_backups(server_dir))
    crossplay = detect_crossplay_state(server_dir, str(record.get("loader") or "vanilla"), record)
    port_num = int(props.get("server-port", record.get("port", 25565)) or 25565)
    safe_record = {
        k: v
        for k, v in record.items()
        if k not in ("public_owner_token", "connection_methods")
    }
    return {
        **safe_record,
        "id": server_id,
        "path": str(server_dir),
        "eula_accepted": eula,
        "port": port_num,
        "motd": props.get("motd", record.get("motd", "")),
        "max_players": int(props.get("max-players", 20) or 20),
        "mod_count": mod_count,
        "backup_count": backup_count,
        "linked": bool(record.get("custom_path")),
        "has_icon": (server_dir / "server-icon.png").exists(),
        "visibility": str(record.get("visibility") or "private"),
        "public_address": str(record.get("public_address") or ""),
        "public_description": str(record.get("public_description") or ""),
        "connection_methods": _format_connection_methods(record, port_num),
        "crossplay": crossplay,
        "automation": get_server_automation(record),
        "runtime": rt,
    }


# ---------------------------------------------------------------------------
# System, Settings & Background Tasks
# ---------------------------------------------------------------------------

@app.get("/api/health")
async def api_health() -> dict[str, Any]:
    return {
        "ok": True,
        "app_name": "ALauncher",
        "version": APP_VERSION,
        "packaged": IS_FROZEN,
        "data_dir": str(DATA_DIR.resolve()),
    }


@app.get("/api/system/info")
async def api_system_info() -> dict[str, Any]:
    javas = await asyncio.to_thread(detect_java_installations)
    settings = load_settings()
    reg = load_servers_registry()
    return {
        "app_name": "ALauncher",
        "version": APP_VERSION,
        "packaged": IS_FROZEN,
        "web_url": "http://127.0.0.1:8765",
        "data_dir": str(DATA_DIR.resolve()),
        "host": process_manager.get_host_stats(),
        "java_count": len(javas),
        "java_installations": javas,
        "server_count": len(reg),
        "curseforge_configured": bool((settings.get("curseforge_api_key") or "").strip()),
    }


_external_shutdown_hook: Callable[[], None] | None = None
_desktop_show_hook: Callable[[], bool] | None = None


def register_shutdown_hook(hook: Callable[[], None] | None) -> None:
    """Allows desktop wrapper (ALauncher.exe) to hook graceful exit when triggered from UI."""
    global _external_shutdown_hook
    _external_shutdown_hook = hook


def register_show_window_hook(hook: Callable[[], bool] | None) -> None:
    """Allows desktop wrapper (ALauncher.exe) to restore its tray-hidden window when relaunched."""
    global _desktop_show_hook
    _desktop_show_hook = hook


@app.post("/api/desktop/show")
async def api_desktop_show_window() -> dict[str, Any]:
    if _desktop_show_hook is None:
        return {"shown": False}
    try:
        shown = bool(_desktop_show_hook())
        return {"shown": shown}
    except Exception:
        return {"shown": False}


@app.post("/api/system/open-browser")
async def api_open_browser(request: Request) -> dict[str, Any]:
    host = request.headers.get("host") or "127.0.0.1:8765"
    url = f"http://{host}/"
    try:
        await asyncio.to_thread(open_external_url, url)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not open browser: {exc}")
    return {"opened": url}


@app.post("/api/system/shutdown")
async def api_shutdown_system() -> dict[str, Any]:
    """Gracefully stop all Minecraft servers, playit.gg, scheduler, and shut down ALauncher."""

    async def _graceful_exit() -> None:
        await asyncio.sleep(0.35)
        try:
            await automation_manager.stop()
        except Exception:
            pass
        try:
            await remote_share_manager.stop()
        except Exception:
            pass
        try:
            await playit_manager.stop()
        except Exception:
            pass
        try:
            await process_manager.stop_all()
        except Exception:
            pass

        if _external_shutdown_hook is not None:
            try:
                _external_shutdown_hook()
                return
            except Exception:
                pass

        try:
            signal.raise_signal(signal.SIGINT)
        except Exception:
            pass
        await asyncio.sleep(2.5)
        os._exit(0)

    asyncio.create_task(_graceful_exit())
    return {"shutting_down": True}


@app.post("/api/system/pick-folder")
async def api_pick_folder() -> dict[str, Any]:
    try:
        chosen = await asyncio.to_thread(open_native_folder_dialog)
        return {"path": chosen, "error": None}
    except RuntimeError as exc:
        return {"path": None, "error": str(exc)}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not open folder picker: {exc}")


@app.get("/api/settings")
async def api_get_settings() -> dict[str, Any]:
    settings = load_settings()
    raw_key = (settings.get("curseforge_api_key") or "").strip()
    raw_wh = (settings.get("discord_webhook_url") or "").strip()
    masked = dict(settings)
    masked["curseforge_api_key"] = ""
    masked["has_curseforge_key"] = bool(raw_key)
    masked["curseforge_key_preview"] = mask_secret_preview(raw_key)
    masked["discord_webhook_url"] = ""
    masked["has_discord_webhook"] = bool(raw_wh)
    masked["discord_webhook_preview"] = mask_secret_preview(raw_wh)
    return masked


@app.put("/api/settings")
async def api_update_settings(req: SettingsUpdateRequest) -> dict[str, Any]:
    current = load_settings()
    updates = req.model_dump(exclude_none=True)
    clear_key = bool(updates.pop("clear_curseforge_key", False))
    incoming_key = updates.pop("curseforge_api_key", None)
    if clear_key:
        current["curseforge_api_key"] = ""
    elif incoming_key is not None and incoming_key.strip():
        current["curseforge_api_key"] = incoming_key.strip()

    clear_wh = bool(updates.pop("clear_discord_webhook", False))
    incoming_wh = updates.pop("discord_webhook_url", None)
    if clear_wh:
        current["discord_webhook_url"] = ""
    elif incoming_wh is not None and incoming_wh.strip():
        try:
            current["discord_webhook_url"] = validate_discord_webhook_url(incoming_wh)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    incoming_dir_url = updates.pop("public_directory_url", None)
    if incoming_dir_url is not None:
        try:
            current["public_directory_url"] = validate_registry_url(incoming_dir_url)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    current.update(updates)
    saved = save_settings(current)
    raw_key = (saved.get("curseforge_api_key") or "").strip()
    raw_wh = (saved.get("discord_webhook_url") or "").strip()
    resp = dict(saved)
    resp["curseforge_api_key"] = ""
    resp["has_curseforge_key"] = bool(raw_key)
    resp["curseforge_key_preview"] = mask_secret_preview(raw_key)
    resp["discord_webhook_url"] = ""
    resp["has_discord_webhook"] = bool(raw_wh)
    resp["discord_webhook_preview"] = mask_secret_preview(raw_wh)
    return resp


@app.post("/api/settings/test-discord")
async def api_test_discord(req: DiscordTestRequest) -> dict[str, Any]:
    override = (req.webhook_url or "").strip() or None
    if override:
        try:
            override = validate_discord_webhook_url(override)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    else:
        saved = (load_settings().get("discord_webhook_url") or "").strip()
        if not saved:
            raise HTTPException(status_code=400, detail="Paste or save a Discord webhook URL first.")
    try:
        ok = await send_discord_alert(
            "ALauncher Test Alert",
            "Discord webhook integration is connected and working!",
            color=0x7C5CFF,
            override_url=override or (load_settings().get("discord_webhook_url") or "").strip(),
        )
        return {"sent": ok}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Discord webhook test failed: {exc}")


@app.get("/api/tasks")
async def api_list_tasks() -> list[dict[str, Any]]:
    return task_manager.list_all()


@app.get("/api/tasks/{task_id}")
async def api_get_task(task_id: str) -> dict[str, Any]:
    t = task_manager.get(task_id)
    if not t:
        raise HTTPException(status_code=404, detail="Task not found")
    return t


# ---------------------------------------------------------------------------
# Java Runtimes
# ---------------------------------------------------------------------------

@app.get("/api/java")
async def api_list_java() -> dict[str, Any]:
    installs = await asyncio.to_thread(detect_java_installations)
    installed_majors = {j["major"] for j in installs}
    recs = [{**r, "installed": r["major"] in installed_majors} for r in JAVA_RECOMMENDATIONS]
    return {
        "installations": installs,
        "recommendations": recs,
    }


@app.post("/api/java/download")
async def api_download_java(req: JavaDownloadRequest) -> dict[str, Any]:
    if req.major_version not in (8, 17, 21, 25):
        raise HTTPException(status_code=400, detail="Supported Adoptium versions: 8, 17, 21, 25")

    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        return await download_adoptium_jre(req.major_version, progress_cb=_cb)

    task_id = task_manager.spawn(
        title=f"Install Portable Java {req.major_version}",
        kind="java_download",
        coro_factory=_job,
    )
    return {"task_id": task_id, "major_version": req.major_version}


# ---------------------------------------------------------------------------
# Play with Friends (playit.gg Tunnel Integration)
# ---------------------------------------------------------------------------

@app.get("/api/playit/status")
async def api_playit_status() -> dict[str, Any]:
    return playit_manager.get_status()


@app.post("/api/playit/install")
async def api_playit_install() -> dict[str, Any]:
    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        return await install_playit_agent(progress_cb=_cb)

    task_id = task_manager.spawn(
        title="Install playit.gg Tunnel Agent",
        kind="playit_install",
        coro_factory=_job,
    )
    return {"task_id": task_id}


@app.post("/api/playit/start")
async def api_playit_start() -> dict[str, Any]:
    try:
        return await playit_manager.start()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/playit/stop")
async def api_playit_stop() -> dict[str, Any]:
    return await playit_manager.stop()


@app.post("/api/playit/claim")
async def api_playit_claim() -> dict[str, Any]:
    try:
        return await playit_manager.start_claim()
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/playit/login-url")
async def api_playit_login_url() -> dict[str, Any]:
    try:
        url = await playit_manager.get_login_url()
        return {"login_url": url}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/playit/reset")
async def api_playit_reset() -> dict[str, Any]:
    return await playit_manager.reset_secret()


# ---------------------------------------------------------------------------
# Remote Co-Admin Share Link (Cloudflare Quick Tunnel — Zero Port Forwarding)
# ---------------------------------------------------------------------------

def _extract_invite_token(raw_value: str) -> str:
    clean = (raw_value or "").strip()
    if "invite=" in clean:
        from urllib.parse import parse_qs, urlparse

        parsed = urlparse(clean)
        vals = parse_qs(parsed.query).get("invite")
        if vals:
            return vals[0].strip()
    return clean


@app.get("/api/remote/session")
async def api_remote_session(request: Request) -> dict[str, Any]:
    is_remote = bool(getattr(request.state, "is_remote", False))
    if not is_remote:
        return {
            "is_remote": False,
            "authenticated": True,
            "safe_mode": False,
            "public_host": None,
        }
    sid = request.cookies.get(REMOTE_SESSION_COOKIE)
    authed = remote_share_manager.validate_session(sid)
    return {
        "is_remote": True,
        "authenticated": authed,
        "safe_mode": remote_share_manager.safe_mode,
        "public_host": remote_share_manager.public_host,
    }


@app.post("/api/remote/auth")
async def api_remote_auth(request: Request, req: RemoteAuthRequest) -> JSONResponse:
    token = _extract_invite_token(req.token)
    client_ip = (
        request.headers.get("cf-connecting-ip")
        or request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        or (request.client.host if request.client else "remote")
    )
    sid, err = remote_share_manager.redeem_invite_token(
        token, client_ip, request.headers.get("user-agent", "")
    )
    if not sid:
        return JSONResponse(status_code=403, content={"detail": err or "Invalid invite token."})
    resp = JSONResponse(
        content={
            "authenticated": True,
            "safe_mode": remote_share_manager.safe_mode,
            "public_host": remote_share_manager.public_host,
        }
    )
    resp.set_cookie(
        key=REMOTE_SESSION_COOKIE,
        value=sid,
        max_age=SESSION_TTL_SECONDS,
        httponly=True,
        secure=bool(getattr(request.state, "is_remote", False)),
        samesite="lax",
        path="/",
    )
    return resp


@app.post("/api/remote/logout")
async def api_remote_logout(request: Request) -> JSONResponse:
    sid = request.cookies.get(REMOTE_SESSION_COOKIE)
    remote_share_manager.revoke_session(sid)
    resp = JSONResponse(content={"authenticated": False})
    resp.delete_cookie(key=REMOTE_SESSION_COOKIE, path="/")
    return resp


@app.get("/api/remote/status")
async def api_remote_status() -> dict[str, Any]:
    return remote_share_manager.get_status()


@app.post("/api/remote/install")
async def api_remote_install() -> dict[str, Any]:
    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        return await install_cloudflared(progress_cb=_cb)

    task_id = task_manager.spawn(
        title="Install Cloudflare Tunnel (cloudflared)",
        kind="cloudflared_install",
        coro_factory=_job,
    )
    return {"task_id": task_id}


@app.post("/api/remote/start")
async def api_remote_start(request: Request, req: RemoteShareStartRequest) -> dict[str, Any]:
    try:
        port = request.url.port or 8765
        return await remote_share_manager.start(port=port, safe_mode=req.safe_mode)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/remote/stop")
async def api_remote_stop() -> dict[str, Any]:
    return await remote_share_manager.stop()


@app.post("/api/remote/rotate")
async def api_remote_rotate() -> dict[str, Any]:
    return remote_share_manager.rotate_token_and_revoke_all()


@app.put("/api/remote/safe-mode")
async def api_remote_safe_mode(req: RemoteSafeModeRequest) -> dict[str, Any]:
    return remote_share_manager.set_safe_mode(req.safe_mode)


# ---------------------------------------------------------------------------
# Loaders & Versions Catalog
# ---------------------------------------------------------------------------

@app.get("/api/loaders/{loader}/versions")
async def api_loader_versions(
    loader: str,
    snapshots: bool = Query(False),
) -> list[dict[str, Any]]:
    try:
        return await list_mc_versions(loader, include_snapshots=snapshots)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch {loader} versions: {exc}")


@app.get("/api/loaders/{loader}/builds/{mc_version}")
async def api_loader_builds(loader: str, mc_version: str) -> list[dict[str, Any]]:
    try:
        return await list_loader_builds(loader, mc_version)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to fetch {loader} builds: {exc}")


# ---------------------------------------------------------------------------
# Servers CRUD & Provisioning
# ---------------------------------------------------------------------------

@app.get("/api/servers")
async def api_list_servers() -> list[dict[str, Any]]:
    reg = load_servers_registry()
    servers = [_enrich_server(sid, rec) for sid, rec in reg.items()]
    servers.sort(key=lambda s: s.get("created_at", ""), reverse=True)
    return servers


@app.get("/api/servers/{server_id}")
async def api_get_server(server_id: str) -> dict[str, Any]:
    record, _ = _require_server(server_id)
    return _enrich_server(server_id, record)


@app.post("/api/servers")
async def api_create_server(req: CreateServerRequest) -> dict[str, Any]:
    try:
        validate_url_segment(req.mc_version, "mc_version")
        if req.loader_version:
            validate_url_segment(req.loader_version, "loader_version")
        validated_java = validate_java_executable_path(req.java_path)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    server_id = slugify_server_id(req.name)
    server_dir = get_server_dir(server_id)
    now = datetime.now(timezone.utc).isoformat()
    req_java = required_java_for_mc(req.mc_version)
    want_crossplay = (req.loader == "crossplay") or (req.crossplay and is_crossplay_supported(req.loader))

    record: dict[str, Any] = {
        "id": server_id,
        "name": req.name.strip(),
        "loader": req.loader,
        "mc_version": req.mc_version,
        "loader_version": req.loader_version,
        "required_java": req_java,
        "min_ram_mb": req.min_ram_mb,
        "max_ram_mb": req.max_ram_mb,
        "port": req.port,
        "bedrock_port": req.bedrock_port,
        "crossplay_enabled": want_crossplay,
        "motd": sanitize_single_line(req.motd, 256),
        "java_path": validated_java,
        "jvm_preset": req.jvm_preset,
        "custom_jvm_args": sanitize_single_line(req.custom_jvm_args, 1000),
        "install_status": "installing",
        "install_error": None,
        "launch_spec": None,
        "created_at": now,
    }
    upsert_server_record(server_id, record)

    # Pre-create eula.txt & server.properties immediately
    write_eula(server_dir, req.accept_eula)
    initial_props = dict(DEFAULT_SERVER_PROPERTIES)
    initial_props["server-port"] = str(req.port)
    initial_props["motd"] = req.motd
    write_server_properties(server_dir, properties=initial_props)

    async def _install_job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            scaled = pct * 0.72 if want_crossplay else pct
            task_manager.update(task_id, progress=scaled, message=msg)

        try:
            res = await install_server_loader(
                server_dir=server_dir,
                loader=req.loader,
                mc_version=req.mc_version,
                loader_version=req.loader_version,
                java_path=req.java_path,
                auto_download_java=req.auto_download_java,
                progress_cb=_cb,
            )
            crossplay_res = None
            if want_crossplay:
                def _cp_cb(pct: float, msg: str) -> None:
                    task_manager.update(task_id, progress=72.0 + pct * 0.26, message=msg)

                crossplay_res = await install_crossplay_addons(
                    server_dir=server_dir,
                    loader=req.loader,
                    mc_version=req.mc_version,
                    bedrock_port=req.bedrock_port,
                    progress_cb=_cp_cb,
                )
            updated = get_server_record(server_id) or record
            updated["loader_version"] = res["loader_version"]
            updated["required_java"] = res["required_java"]
            if res.get("java_path"):
                updated["java_path"] = res["java_path"]
            updated["launch_spec"] = res["launch_spec"]
            updated["crossplay_enabled"] = want_crossplay
            updated["install_status"] = "ready"
            updated["install_error"] = None
            upsert_server_record(server_id, updated)
            return {"server_id": server_id, **res, "crossplay": crossplay_res}
        except Exception as exc:
            updated = get_server_record(server_id) or record
            updated["install_status"] = "error"
            updated["install_error"] = str(exc)
            upsert_server_record(server_id, updated)
            raise

    task_id = task_manager.spawn(
        title=f"Create {req.name} ({req.loader.title()} {req.mc_version})",
        kind="server_create",
        coro_factory=_install_job,
        server_id=server_id,
    )
    return {
        "server": _enrich_server(server_id, record),
        "task_id": task_id,
    }


@app.post("/api/modpacks/inspect")
async def api_inspect_modpack(file: UploadFile = File(...)) -> dict[str, Any]:
    suffix = Path(file.filename or "pack.zip").suffix.lower()
    if suffix not in (".mrpack", ".zip"):
        raise HTTPException(status_code=400, detail="Only .mrpack and .zip archives can be inspected.")
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp_path = Path(tmp.name)
    try:
        await asyncio.to_thread(save_upload_with_limit, file, tmp_path, MAX_UPLOAD_MOD_BYTES)
        info = await asyncio.to_thread(inspect_modpack_archive, tmp_path)
        return info
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not inspect modpack archive: {exc}")
    finally:
        tmp_path.unlink(missing_ok=True)


@app.post("/api/servers/from-modpack")
async def api_create_server_from_modpack(req: CreateServerFromModpackRequest) -> dict[str, Any]:
    """Create a fully configured server directly from a Modrinth modpack project."""
    if req.source != "modrinth":
        raise HTTPException(status_code=400, detail="Direct creation currently supports Modrinth modpacks; for CurseForge upload the .zip pack.")

    versions = await get_modrinth_versions(req.project_id)
    if not versions:
        raise HTTPException(status_code=404, detail="No downloadable versions found for this Modrinth modpack.")
    chosen = versions[0]
    if req.version_id:
        for v in versions:
            if v["id"] == req.version_id:
                chosen = v
                break

    file_info = chosen.get("file")
    if not file_info or not file_info.get("url"):
        raise HTTPException(status_code=400, detail="Modpack version has no downloadable .mrpack file.")

    server_id = slugify_server_id(req.name)
    server_dir = get_server_dir(server_id)
    now = datetime.now(timezone.utc).isoformat()
    initial_loader = "fabric"
    for ldr in chosen.get("loaders", []):
        if ldr in ("fabric", "forge", "neoforge"):
            initial_loader = ldr
            break
    initial_mc = (chosen.get("game_versions") or ["1.21.4"])[0]

    record: dict[str, Any] = {
        "id": server_id,
        "name": req.name.strip(),
        "loader": initial_loader,
        "mc_version": initial_mc,
        "loader_version": None,
        "required_java": required_java_for_mc(initial_mc),
        "min_ram_mb": req.min_ram_mb,
        "max_ram_mb": req.max_ram_mb,
        "port": req.port,
        "motd": f"{req.name} — Modpack Server powered by ALauncher",
        "java_path": None,
        "jvm_preset": "aikar",
        "custom_jvm_args": "",
        "install_status": "installing",
        "install_error": None,
        "launch_spec": None,
        "modpack_name": req.name.strip(),
        "created_at": now,
    }
    upsert_server_record(server_id, record)
    write_eula(server_dir, req.accept_eula)
    props = dict(DEFAULT_SERVER_PROPERTIES)
    props["server-port"] = str(req.port)
    props["motd"] = record["motd"]
    write_server_properties(server_dir, properties=props)

    async def _pack_job(task_id: str) -> Any:
        tmp_pack = server_dir / ".download_pack.mrpack"
        try:
            safe_pack_url = validate_download_url(str(file_info["url"]))
            pack_hashes = file_info.get("hashes") or {}
            task_manager.update(task_id, progress=5.0, message="Downloading .mrpack archive...")
            async with httpx.AsyncClient(
                timeout=120.0, follow_redirects=True, headers={"User-Agent": USER_AGENT}
            ) as client:
                async with client.stream("GET", safe_pack_url) as r:
                    r.raise_for_status()
                    with tmp_pack.open("wb") as fh:
                        async for chunk in r.aiter_bytes(131072):
                            fh.write(chunk)
            if pack_hashes.get("sha512"):
                await asyncio.to_thread(verify_file_hash, tmp_pack, pack_hashes["sha512"], "sha512")
            elif pack_hashes.get("sha1"):
                await asyncio.to_thread(verify_file_hash, tmp_pack, pack_hashes["sha1"], "sha1")

            meta = await asyncio.to_thread(inspect_modpack_archive, tmp_pack)
            mc_ver = meta.get("mc_version") or initial_mc
            loader = meta.get("loader") or initial_loader
            if loader not in ("vanilla", "fabric", "forge", "neoforge", "paper"):
                loader = "fabric"
            loader_ver = meta.get("loader_version")

            rec = get_server_record(server_id) or record
            rec["mc_version"] = mc_ver
            rec["loader"] = loader
            rec["loader_version"] = loader_ver
            rec["required_java"] = required_java_for_mc(mc_ver)
            upsert_server_record(server_id, rec)

            def _loader_cb(pct: float, msg: str) -> None:
                task_manager.update(task_id, progress=10.0 + pct * 0.4, message=msg)

            loader_res = await install_server_loader(
                server_dir=server_dir,
                loader=loader,
                mc_version=mc_ver,
                loader_version=loader_ver,
                auto_download_java=True,
                progress_cb=_loader_cb,
            )

            def _pack_cb(pct: float, msg: str) -> None:
                task_manager.update(task_id, progress=50.0 + pct * 0.48, message=msg)

            pack_res = await install_mrpack_file(
                server_dir,
                tmp_pack,
                loader=loader,
                filter_client_mods=req.filter_client_mods,
                progress_cb=_pack_cb,
            )

            skipped_n = int(pack_res.get("skipped_client_only") or 0)
            dl_n = int(pack_res.get("downloaded") or 0)
            task_manager.update(
                task_id,
                progress=99.0,
                message=(
                    f"Ready! Installed {dl_n} server mods (filtered {skipped_n} client-only)."
                    if req.filter_client_mods
                    else f"Ready! Installed {dl_n} modpack files."
                ),
            )

            rec = get_server_record(server_id) or record
            rec["loader_version"] = loader_res["loader_version"]
            rec["required_java"] = loader_res["required_java"]
            if loader_res.get("java_path"):
                rec["java_path"] = loader_res["java_path"]
            rec["launch_spec"] = loader_res["launch_spec"]
            rec["install_status"] = "ready"
            rec["install_error"] = None
            upsert_server_record(server_id, rec)
            return {"server_id": server_id, "loader": loader_res, "modpack": pack_res}
        except Exception as exc:
            rec = get_server_record(server_id) or record
            rec["install_status"] = "error"
            rec["install_error"] = str(exc)
            upsert_server_record(server_id, rec)
            raise
        finally:
            tmp_pack.unlink(missing_ok=True)

    task_id = task_manager.spawn(
        title=f"Create Modpack Server: {req.name}",
        kind="modpack_server_create",
        coro_factory=_pack_job,
        server_id=server_id,
    )
    return {"server": _enrich_server(server_id, record), "task_id": task_id}


@app.post("/api/servers/from-upload")
async def api_create_server_from_upload(
    file: UploadFile = File(...),
    name: str = Form(...),
    mc_version: str = Form(""),
    loader: str = Form(""),
    loader_version: str = Form(""),
    min_ram_mb: int = Form(2048),
    max_ram_mb: int = Form(4096),
    port: int = Form(25565),
    accept_eula: bool = Form(True),
    filter_client_mods: bool = Form(True),
) -> dict[str, Any]:
    """Create a new server directly from an uploaded .mrpack or CurseForge/custom .zip modpack."""
    suffix = Path(file.filename or "modpack.zip").suffix.lower()
    if suffix not in (".mrpack", ".zip"):
        raise HTTPException(status_code=400, detail="Please upload a .mrpack or .zip modpack archive.")

    server_id = slugify_server_id(name)
    server_dir = get_server_dir(server_id)
    server_dir.mkdir(parents=True, exist_ok=True)
    uploaded_path = server_dir / f".uploaded_pack{suffix}"
    try:
        await asyncio.to_thread(save_upload_with_limit, file, uploaded_path, MAX_UPLOAD_MOD_BYTES)
    except ValueError as exc:
        shutil.rmtree(server_dir, ignore_errors=True)
        raise HTTPException(status_code=413, detail=str(exc))

    try:
        meta = await asyncio.to_thread(inspect_modpack_archive, uploaded_path)
    except Exception as exc:
        uploaded_path.unlink(missing_ok=True)
        shutil.rmtree(server_dir, ignore_errors=True)
        raise HTTPException(status_code=400, detail=f"Invalid archive: {exc}")

    final_mc = (mc_version or meta.get("mc_version") or "").strip()
    final_loader = (loader or meta.get("loader") or "").strip().lower()
    final_lver = (loader_version or meta.get("loader_version") or "").strip() or None

    if not final_mc or final_loader not in ("vanilla", "fabric", "forge", "neoforge", "paper"):
        uploaded_path.unlink(missing_ok=True)
        shutil.rmtree(server_dir, ignore_errors=True)
        raise HTTPException(
            status_code=400,
            detail="Could not auto-detect Minecraft version and loader from this ZIP. Please specify them.",
        )

    now = datetime.now(timezone.utc).isoformat()
    record: dict[str, Any] = {
        "id": server_id,
        "name": name.strip(),
        "loader": final_loader,
        "mc_version": final_mc,
        "loader_version": final_lver,
        "required_java": required_java_for_mc(final_mc),
        "min_ram_mb": min_ram_mb,
        "max_ram_mb": max_ram_mb,
        "port": port,
        "motd": f"{name.strip()} — Modpack Server powered by ALauncher",
        "java_path": None,
        "jvm_preset": "aikar",
        "custom_jvm_args": "",
        "install_status": "installing",
        "install_error": None,
        "launch_spec": None,
        "modpack_name": meta.get("name") or name.strip(),
        "created_at": now,
    }
    upsert_server_record(server_id, record)
    write_eula(server_dir, accept_eula)
    props = dict(DEFAULT_SERVER_PROPERTIES)
    props["server-port"] = str(port)
    props["motd"] = record["motd"]
    write_server_properties(server_dir, properties=props)

    async def _job(task_id: str) -> Any:
        try:
            def _lcb(pct: float, msg: str) -> None:
                task_manager.update(task_id, progress=pct * 0.5, message=msg)

            loader_res = await install_server_loader(
                server_dir=server_dir,
                loader=final_loader,
                mc_version=final_mc,
                loader_version=final_lver,
                auto_download_java=True,
                progress_cb=_lcb,
            )

            def _pcb(pct: float, msg: str) -> None:
                task_manager.update(task_id, progress=50.0 + pct * 0.48, message=msg)

            pack_res = await install_uploaded_modpack(
                server_dir,
                final_loader,
                uploaded_path,
                filter_client_mods=filter_client_mods,
                progress_cb=_pcb,
            )

            skipped_n = int(pack_res.get("skipped_client_only") or 0)
            task_manager.update(
                task_id,
                progress=99.0,
                message=(
                    f"Ready! Modpack installed (filtered {skipped_n} client-only mods)."
                    if filter_client_mods
                    else "Ready! Modpack installed."
                ),
            )

            rec = get_server_record(server_id) or record
            rec["loader_version"] = loader_res["loader_version"]
            rec["required_java"] = loader_res["required_java"]
            if loader_res.get("java_path"):
                rec["java_path"] = loader_res["java_path"]
            rec["launch_spec"] = loader_res["launch_spec"]
            rec["install_status"] = "ready"
            rec["install_error"] = None
            upsert_server_record(server_id, rec)
            return {"server_id": server_id, "loader": loader_res, "modpack": pack_res}
        except Exception as exc:
            rec = get_server_record(server_id) or record
            rec["install_status"] = "error"
            rec["install_error"] = str(exc)
            upsert_server_record(server_id, rec)
            raise
        finally:
            uploaded_path.unlink(missing_ok=True)

    task_id = task_manager.spawn(
        title=f"Import Modpack Server: {name.strip()}",
        kind="modpack_upload_create",
        coro_factory=_job,
        server_id=server_id,
    )
    return {"server": _enrich_server(server_id, record), "task_id": task_id}


@app.patch("/api/servers/{server_id}")
async def api_update_server(server_id: str, req: UpdateServerConfigRequest) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    updates = req.model_dump(exclude_none=True)
    if "java_path" in updates:
        try:
            updates["java_path"] = validate_java_executable_path(updates["java_path"])
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    if "custom_jvm_args" in updates:
        updates["custom_jvm_args"] = sanitize_single_line(updates["custom_jvm_args"], 1000)
    eula = updates.pop("eula_accepted", None)
    if eula is not None:
        write_eula(server_dir, bool(eula))
    record.update(updates)
    upsert_server_record(server_id, record)
    return _enrich_server(server_id, record)


@app.delete("/api/servers/{server_id}")
async def api_delete_server(
    server_id: str,
    delete_files: bool | None = Query(None),
) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    is_linked = bool(record.get("custom_path"))
    should_delete_files = (not is_linked) if delete_files is None else bool(delete_files)
    if should_delete_files and server_dir.exists():
        try:
            validate_safe_server_directory(server_dir, for_deletion=True)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
    if process_manager.is_running(server_id):
        await process_manager.stop_server(server_id, force=True)
        await asyncio.sleep(0.5)
    delete_server_record(server_id)
    if should_delete_files and server_dir.exists():
        if not is_linked or delete_files is True:
            await asyncio.to_thread(shutil.rmtree, server_dir, True)
    return {"deleted": server_id, "files_removed": should_delete_files}


# ---------------------------------------------------------------------------
# Import Existing Server (Local Folder or .zip) & Export Server (.zip)
# ---------------------------------------------------------------------------

@app.post("/api/servers/import/inspect-folder")
async def api_inspect_server_folder(req: InspectFolderRequest) -> dict[str, Any]:
    try:
        folder = validate_safe_server_directory(Path(req.folder_path.strip().strip('"')))
        return await asyncio.to_thread(inspect_server_directory, folder)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not inspect server folder: {exc}")


@app.post("/api/servers/import/folder")
async def api_import_server_folder(req: ImportFolderRequest) -> dict[str, Any]:
    try:
        src_dir = validate_safe_server_directory(Path(req.folder_path.strip().strip('"')))
        validate_url_segment(req.mc_version, "mc_version")
        if req.loader_version:
            validate_url_segment(req.loader_version, "loader_version")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not src_dir.exists() or not src_dir.is_dir():
        raise HTTPException(status_code=404, detail=f"Folder does not exist: {src_dir}")

    info = await asyncio.to_thread(inspect_server_directory, src_dir)
    server_id = slugify_server_id(req.name)
    now = datetime.now(timezone.utc).isoformat()
    req_java = required_java_for_mc(req.mc_version)

    is_link = req.mode == "link"
    target_dir = src_dir if is_link else (SERVERS_DIR / server_id).resolve()

    record: dict[str, Any] = {
        "id": server_id,
        "name": req.name.strip(),
        "loader": req.loader,
        "mc_version": req.mc_version,
        "loader_version": req.loader_version or info.get("loader_version"),
        "required_java": req_java,
        "min_ram_mb": req.min_ram_mb,
        "max_ram_mb": req.max_ram_mb,
        "port": req.port,
        "motd": info.get("motd") or req.name.strip(),
        "java_path": None,
        "jvm_preset": info.get("jvm_preset") or "aikar",
        "custom_jvm_args": info.get("custom_jvm_args") or "",
        "custom_path": str(src_dir) if is_link else None,
        "install_status": "ready" if (is_link and info.get("has_launchable")) else "installing",
        "install_error": None,
        "launch_spec": info.get("launch_spec"),
        "imported_from": str(src_dir),
        "created_at": now,
    }
    upsert_server_record(server_id, record)

    # Link mode without loader install is instant!
    if is_link and (info.get("has_launchable") or not req.install_loader_if_missing):
        if req.accept_eula and not read_eula(target_dir):
            write_eula(target_dir, True)
        if not (target_dir / "server.properties").exists():
            props = dict(DEFAULT_SERVER_PROPERTIES)
            props["server-port"] = str(req.port)
            props["motd"] = record["motd"]
            write_server_properties(target_dir, properties=props)
        record["install_status"] = "ready"
        upsert_server_record(server_id, record)
        return {"server": _enrich_server(server_id, record), "task_id": None}

    async def _import_job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        try:
            if not is_link:
                await copy_server_directory(src_dir, target_dir, progress_cb=_cb)

            if req.accept_eula and not read_eula(target_dir):
                write_eula(target_dir, True)
            if not (target_dir / "server.properties").exists():
                props = dict(DEFAULT_SERVER_PROPERTIES)
                props["server-port"] = str(req.port)
                props["motd"] = record["motd"]
                write_server_properties(target_dir, properties=props)

            launch_spec = None
            try:
                launch_spec = detect_launch_spec(target_dir, req.loader)
            except Exception:
                launch_spec = None

            updated = get_server_record(server_id) or record
            if not launch_spec and req.install_loader_if_missing:
                def _lcb(pct: float, msg: str) -> None:
                    task_manager.update(task_id, progress=75.0 + pct * 0.24, message=msg)

                res = await install_server_loader(
                    server_dir=target_dir,
                    loader=req.loader,
                    mc_version=req.mc_version,
                    loader_version=req.loader_version,
                    auto_download_java=True,
                    progress_cb=_lcb,
                )
                launch_spec = res["launch_spec"]
                updated["loader_version"] = res["loader_version"]
                updated["required_java"] = res["required_java"]
                if res.get("java_path"):
                    updated["java_path"] = res["java_path"]

            updated["launch_spec"] = launch_spec
            updated["install_status"] = "ready"
            updated["install_error"] = None
            upsert_server_record(server_id, updated)
            return {"server_id": server_id, "launch_spec": launch_spec}
        except Exception as exc:
            updated = get_server_record(server_id) or record
            updated["install_status"] = "error"
            updated["install_error"] = str(exc)
            upsert_server_record(server_id, updated)
            raise

    task_id = task_manager.spawn(
        title=f"Import Server: {req.name.strip()}",
        kind="server_import",
        coro_factory=_import_job,
        server_id=server_id,
    )
    return {"server": _enrich_server(server_id, record), "task_id": task_id}


@app.post("/api/servers/import/inspect-zip")
async def api_inspect_server_zip(file: UploadFile = File(...)) -> dict[str, Any]:
    suffix = Path(file.filename or "server.zip").suffix.lower()
    if suffix != ".zip":
        raise HTTPException(status_code=400, detail="Please select a .zip server archive.")
    with tempfile.NamedTemporaryFile(delete=False, suffix=".zip") as tmp:
        tmp_path = Path(tmp.name)
    try:
        await asyncio.to_thread(save_upload_with_limit, file, tmp_path, MAX_UPLOAD_SERVER_ZIP_BYTES)
        info = await asyncio.to_thread(inspect_server_zip, tmp_path)
        if not info.get("has_alauncher_manifest"):
            info["name"] = Path(file.filename or "Imported Server").stem
        return info
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not inspect ZIP archive: {exc}")
    finally:
        tmp_path.unlink(missing_ok=True)


@app.post("/api/servers/import/zip")
async def api_import_server_zip(
    file: UploadFile = File(...),
    name: str = Form(...),
    loader: str = Form("vanilla"),
    mc_version: str = Form("1.21.4"),
    loader_version: str = Form(""),
    min_ram_mb: int = Form(1024),
    max_ram_mb: int = Form(4096),
    port: int = Form(25565),
    accept_eula: bool = Form(True),
    install_loader_if_missing: bool = Form(True),
) -> dict[str, Any]:
    if loader not in ("vanilla", "fabric", "forge", "neoforge", "paper", "crossplay"):
        raise HTTPException(status_code=400, detail=f"Invalid loader: {loader}")
    try:
        validate_url_segment(mc_version, "mc_version")
        if loader_version.strip():
            validate_url_segment(loader_version, "loader_version")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    suffix = Path(file.filename or "server.zip").suffix.lower()
    if suffix != ".zip":
        raise HTTPException(status_code=400, detail="Only .zip server archives are supported here.")

    server_id = slugify_server_id(name)
    target_dir = (SERVERS_DIR / server_id).resolve()
    target_dir.mkdir(parents=True, exist_ok=True)
    tmp_zip = target_dir / ".import_server.zip"
    try:
        await asyncio.to_thread(save_upload_with_limit, file, tmp_zip, MAX_UPLOAD_SERVER_ZIP_BYTES)
    except ValueError as exc:
        shutil.rmtree(target_dir, ignore_errors=True)
        raise HTTPException(status_code=413, detail=str(exc))

    now = datetime.now(timezone.utc).isoformat()
    record: dict[str, Any] = {
        "id": server_id,
        "name": name.strip(),
        "loader": loader,
        "mc_version": mc_version.strip(),
        "loader_version": loader_version.strip() or None,
        "required_java": required_java_for_mc(mc_version.strip()),
        "min_ram_mb": min_ram_mb,
        "max_ram_mb": max_ram_mb,
        "port": port,
        "motd": f"{name.strip()} (Imported)",
        "java_path": None,
        "jvm_preset": "aikar",
        "custom_jvm_args": "",
        "install_status": "installing",
        "install_error": None,
        "launch_spec": None,
        "imported_from": file.filename or "archive.zip",
        "created_at": now,
    }
    upsert_server_record(server_id, record)

    async def _zip_job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        try:
            await extract_server_zip(tmp_zip, target_dir, progress_cb=_cb)
            if accept_eula and not read_eula(target_dir):
                write_eula(target_dir, True)
            if not (target_dir / "server.properties").exists():
                props = dict(DEFAULT_SERVER_PROPERTIES)
                props["server-port"] = str(port)
                props["motd"] = record["motd"]
                write_server_properties(target_dir, properties=props)

            props, _ = read_server_properties(target_dir)
            updated = get_server_record(server_id) or record
            updated["motd"] = props.get("motd", updated["motd"])
            if props.get("server-port", "").isdigit():
                updated["port"] = int(props["server-port"])

            launch_spec = None
            try:
                launch_spec = detect_launch_spec(target_dir, loader)
            except Exception:
                launch_spec = None

            if not launch_spec and install_loader_if_missing:
                def _lcb(pct: float, msg: str) -> None:
                    task_manager.update(task_id, progress=75.0 + pct * 0.24, message=msg)

                res = await install_server_loader(
                    server_dir=target_dir,
                    loader=loader,
                    mc_version=mc_version.strip(),
                    loader_version=loader_version.strip() or None,
                    auto_download_java=True,
                    progress_cb=_lcb,
                )
                launch_spec = res["launch_spec"]
                updated["loader_version"] = res["loader_version"]
                updated["required_java"] = res["required_java"]
                if res.get("java_path"):
                    updated["java_path"] = res["java_path"]

            updated["launch_spec"] = launch_spec
            updated["install_status"] = "ready"
            updated["install_error"] = None
            upsert_server_record(server_id, updated)
            return {"server_id": server_id, "launch_spec": launch_spec}
        except Exception as exc:
            updated = get_server_record(server_id) or record
            updated["install_status"] = "error"
            updated["install_error"] = str(exc)
            upsert_server_record(server_id, updated)
            raise
        finally:
            tmp_zip.unlink(missing_ok=True)

    task_id = task_manager.spawn(
        title=f"Import ZIP Server: {name.strip()}",
        kind="server_import",
        coro_factory=_zip_job,
        server_id=server_id,
    )
    return {"server": _enrich_server(server_id, record), "task_id": task_id}


@app.get("/api/servers/{server_id}/exports")
async def api_list_exports(server_id: str) -> list[dict[str, Any]]:
    _require_server(server_id)
    return list_server_exports(server_id)


@app.post("/api/servers/{server_id}/export")
async def api_export_server(server_id: str, req: ExportServerRequest) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)

    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        if process_manager.is_running(server_id):
            task_manager.update(task_id, progress=3.0, message="Saving world chunks (save-all)...")
            try:
                await process_manager.send_command(server_id, "save-all")
                await asyncio.sleep(1.2)
            except Exception:
                pass
        return await export_server_archive(
            server_id=server_id,
            record=record,
            server_dir=server_dir,
            include_worlds=req.include_worlds,
            include_mods=req.include_mods,
            include_backups=req.include_backups,
            include_logs=req.include_logs,
            progress_cb=_cb,
        )

    task_id = task_manager.spawn(
        title=f"Export Server: {record['name']}",
        kind="server_export",
        coro_factory=_job,
        server_id=server_id,
    )
    return {"task_id": task_id}


@app.get("/api/servers/{server_id}/exports/{filename}")
async def api_download_export(server_id: str, filename: str) -> FileResponse:
    _require_server(server_id)
    try:
        path = safe_resolve_child(EXPORTS_DIR, filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not path.name.startswith(f"{server_id}_") or not path.exists():
        raise HTTPException(status_code=404, detail="Export archive not found")
    return FileResponse(path=str(path), filename=path.name, media_type="application/zip")


@app.delete("/api/servers/{server_id}/exports/{filename}")
async def api_delete_export(server_id: str, filename: str) -> dict[str, Any]:
    _require_server(server_id)
    try:
        path = safe_resolve_child(EXPORTS_DIR, filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not path.name.startswith(f"{server_id}_") or not path.exists():
        raise HTTPException(status_code=404, detail="Export archive not found")
    path.unlink()
    return {"deleted": filename}


@app.post("/api/servers/{server_id}/open-folder")
async def api_open_server_folder(server_id: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    server_dir.mkdir(parents=True, exist_ok=True)
    resolved = str(server_dir.resolve())
    sys_name = platform.system()
    try:
        if sys_name == "Windows":
            subprocess.Popen(["explorer.exe", resolved])
        elif sys_name == "Darwin":
            subprocess.Popen(["open", resolved], start_new_session=True)
        else:
            subprocess.Popen(
                ["xdg-open", resolved],
                env=clean_subprocess_env(),
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not open file manager: {exc}")
    return {"opened": resolved}


# ---------------------------------------------------------------------------
# Process Control & Live WebSocket Console
# ---------------------------------------------------------------------------

@app.post("/api/servers/{server_id}/start")
async def api_start_server(server_id: str) -> dict[str, Any]:
    record, _ = _require_server(server_id)
    if record.get("install_status") == "installing":
        raise HTTPException(status_code=409, detail="Server is still installing. Please wait until installation finishes.")
    try:
        return await process_manager.start_server(server_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/servers/{server_id}/stop")
async def api_stop_server(server_id: str, force: bool = Query(False)) -> dict[str, Any]:
    _require_server(server_id)
    return await process_manager.stop_server(server_id, force=force)


@app.post("/api/servers/{server_id}/restart")
async def api_restart_server(server_id: str) -> dict[str, Any]:
    _require_server(server_id)
    try:
        return await process_manager.restart_server(server_id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/servers/{server_id}/command")
async def api_send_command(server_id: str, req: CommandRequest) -> dict[str, Any]:
    _require_server(server_id)
    try:
        await process_manager.send_command(server_id, req.command)
        return {"sent": req.command}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/servers/{server_id}/logs")
async def api_get_logs(server_id: str, limit: int = Query(400, ge=10, le=1500)) -> dict[str, Any]:
    _require_server(server_id)
    return {
        "status": process_manager.get_status(server_id),
        "logs": process_manager.get_logs(server_id, limit=limit),
    }


@app.websocket("/ws/servers/{server_id}/console")
async def ws_server_console(ws: WebSocket, server_id: str) -> None:
    is_remote = is_cloudflare_or_proxied_request(ws.headers)
    host = ws.headers.get("host")
    origin = ws.headers.get("origin")
    if is_remote:
        sid = ws.cookies.get(REMOTE_SESSION_COOKIE)
        if (
            not remote_share_manager.is_running()
            or not remote_share_manager.is_valid_remote_host(host)
            or not remote_share_manager.is_valid_remote_origin(origin)
            or not remote_share_manager.validate_session(sid)
        ):
            await ws.close(code=1008, reason="Unauthorized remote WebSocket")
            return
    elif not allow_remote_binding():
        if not is_loopback_host(host) or (origin and not is_trusted_origin(origin)):
            await ws.close(code=1008, reason="Cross-origin WebSocket rejected")
            return
    await ws.accept()
    try:
        record = get_server_record(server_id)
    except ValueError:
        record = None
    if not record:
        await ws.send_json({"type": "error", "message": "Server not found"})
        await ws.close()
        return

    await process_manager.subscribe(server_id, ws)
    try:
        while True:
            msg = await ws.receive_json()
            if isinstance(msg, dict) and msg.get("type") == "command":
                cmd = str(msg.get("command") or "").strip()
                if cmd:
                    try:
                        await process_manager.send_command(server_id, cmd)
                    except Exception as exc:
                        await ws.send_json({"type": "error", "message": str(exc)})
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        process_manager.unsubscribe(server_id, ws)


# ---------------------------------------------------------------------------
# server.properties & EULA
# ---------------------------------------------------------------------------

@app.get("/api/servers/{server_id}/properties")
async def api_get_properties(server_id: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    props, raw = read_server_properties(server_dir)
    return {
        "properties": props,
        "raw_text": raw,
        "schema": PROPERTIES_SCHEMA,
        "eula_accepted": read_eula(server_dir),
    }


@app.put("/api/servers/{server_id}/properties")
async def api_update_properties(server_id: str, req: PropertiesUpdateRequest) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    props, raw = write_server_properties(
        server_dir, properties=req.properties, raw_text=req.raw_text
    )
    # Sync key fields into server registry for quick dashboard view
    if "server-port" in props:
        try:
            record["port"] = int(props["server-port"])
        except ValueError:
            pass
    if "motd" in props:
        record["motd"] = props["motd"]
    upsert_server_record(server_id, record)
    return {
        "properties": props,
        "raw_text": raw,
        "schema": PROPERTIES_SCHEMA,
        "eula_accepted": read_eula(server_dir),
    }


# ---------------------------------------------------------------------------
# Mods & Modpacks Management
# ---------------------------------------------------------------------------

@app.post("/api/servers/{server_id}/crossplay/enable")
async def api_enable_crossplay(server_id: str, req: CrossplayToggleRequest) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    loader = str(record.get("loader") or "vanilla")
    if not is_crossplay_supported(loader):
        raise HTTPException(
            status_code=400,
            detail=f"Java + Bedrock crossplay is supported on Crossplay, Paper, Fabric, and NeoForge servers (not {loader.title()}).",
        )

    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        res = await install_crossplay_addons(
            server_dir=server_dir,
            loader=loader,
            mc_version=str(record.get("mc_version") or "1.21.4"),
            bedrock_port=req.bedrock_port,
            progress_cb=_cb,
        )
        updated = get_server_record(server_id) or record
        updated["crossplay_enabled"] = True
        updated["bedrock_port"] = req.bedrock_port
        upsert_server_record(server_id, updated)
        return res

    task_id = task_manager.spawn(
        title=f"Enable Bedrock Crossplay: {record['name']}",
        kind="crossplay_enable",
        coro_factory=_job,
        server_id=server_id,
    )
    return {"task_id": task_id}


@app.post("/api/servers/{server_id}/crossplay/disable")
async def api_disable_crossplay(server_id: str) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    loader = str(record.get("loader") or "vanilla")
    res = await asyncio.to_thread(remove_crossplay_addons, server_dir, loader)
    record["crossplay_enabled"] = False
    upsert_server_record(server_id, record)
    return {"server": _enrich_server(server_id, record), **res}


@app.get("/api/servers/{server_id}/mods")
async def api_list_mods(server_id: str) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    mods = await asyncio.to_thread(list_installed_mods, server_dir, record["loader"])
    client_only_enabled = sum(1 for m in mods if m["enabled"] and m.get("environment") == "client_only")
    client_only_total = sum(1 for m in mods if m.get("environment") == "client_only")
    server_only_total = sum(1 for m in mods if m.get("environment") == "server_only")
    return {
        "folder": "plugins" if record["loader"] in ("paper", "crossplay") else "mods",
        "loader": record["loader"],
        "mc_version": record["mc_version"],
        "items": mods,
        "summary": {
            "total": len(mods),
            "enabled": sum(1 for m in mods if m["enabled"]),
            "client_only_total": client_only_total,
            "client_only_enabled": client_only_enabled,
            "server_only_total": server_only_total,
        },
    }


@app.post("/api/servers/{server_id}/mods/scan-sides")
async def api_scan_mod_sides(server_id: str, req: ModSideScanRequest) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    return await scan_mods_with_modrinth(
        server_dir,
        record["loader"],
        auto_disable_client=req.auto_disable_client,
    )


@app.post("/api/servers/{server_id}/mods/filter-client")
async def api_filter_client_mods(
    server_id: str, req: ModClientFilterActionRequest
) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    return await asyncio.to_thread(
        filter_client_mods_bulk, server_dir, record["loader"], req.action
    )


@app.post("/api/servers/{server_id}/mods/upload")
async def api_upload_mods(
    server_id: str,
    files: list[UploadFile] = File(...),
    filter_client_mods: bool = Form(True),
) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    loader = record["loader"]
    content_dir = get_content_folder(server_dir, loader)
    uploaded_jars: list[str] = []
    auto_disabled_client: list[str] = []
    modpack_tasks: list[str] = []

    for uf in files:
        fname = Path(uf.filename or "upload.jar").name
        low = fname.lower()
        if low.endswith(".jar"):
            dest = safe_resolve_child(content_dir, fname)
            try:
                await asyncio.to_thread(save_upload_with_limit, uf, dest, MAX_UPLOAD_MOD_BYTES)
            except ValueError as exc:
                raise HTTPException(status_code=413, detail=str(exc))
            uploaded_jars.append(fname)
            if filter_client_mods and loader not in ("paper", "crossplay"):
                from .mod_manager import _inspect_jar_metadata
                m_info = await asyncio.to_thread(_inspect_jar_metadata, dest)
                if m_info.get("environment") == "client_only":
                    toggle_mod(server_dir, loader, dest.name)
                    auto_disabled_client.append(m_info.get("name") or fname)
        elif low.endswith(".mrpack") or low.endswith(".zip"):
            tmp_pack = server_dir / f".upload_{datetime.now().strftime('%H%M%S%f')}_{fname}"
            try:
                await asyncio.to_thread(save_upload_with_limit, uf, tmp_pack, MAX_UPLOAD_MOD_BYTES)
            except ValueError as exc:
                raise HTTPException(status_code=413, detail=str(exc))

            async def _pack_job(
                task_id: str,
                pack_path: Path = tmp_pack,
                do_filter: bool = filter_client_mods,
            ) -> Any:
                def _cb(pct: float, msg: str) -> None:
                    task_manager.update(task_id, progress=pct, message=msg)

                try:
                    return await install_uploaded_modpack(
                        server_dir,
                        loader,
                        pack_path,
                        filter_client_mods=do_filter,
                        progress_cb=_cb,
                    )
                finally:
                    pack_path.unlink(missing_ok=True)

            tid = task_manager.spawn(
                title=f"Install Modpack: {fname}",
                kind="modpack_install",
                coro_factory=_pack_job,
                server_id=server_id,
            )
            modpack_tasks.append(tid)
        else:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported file type '{fname}'. Upload .jar mods or .mrpack / .zip modpacks.",
            )

    mods = await asyncio.to_thread(list_installed_mods, server_dir, loader)
    return {
        "uploaded_jars": uploaded_jars,
        "auto_disabled_client": auto_disabled_client,
        "modpack_task_ids": modpack_tasks,
        "items": mods,
    }


@app.post("/api/servers/{server_id}/mods/{filename}/toggle")
async def api_toggle_mod(server_id: str, filename: str) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    try:
        return toggle_mod(server_dir, record["loader"], filename)
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.delete("/api/servers/{server_id}/mods/{filename}")
async def api_delete_mod(server_id: str, filename: str) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    try:
        delete_mod(server_dir, record["loader"], filename)
        return {"deleted": filename}
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc))


@app.post("/api/servers/{server_id}/mods/install-modrinth")
async def api_install_modrinth(server_id: str, req: ModrinthInstallRequest) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)

    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        return await install_modrinth_mod(
            server_dir=server_dir,
            loader=record["loader"],
            mc_version=record["mc_version"],
            project_id=req.project_id,
            version_id=req.version_id,
            project_type=req.project_type,
            progress_cb=_cb,
        )

    task_id = task_manager.spawn(
        title=f"Install Modrinth {req.project_type} ({req.project_id})",
        kind="mod_install",
        coro_factory=_job,
        server_id=server_id,
    )
    return {"task_id": task_id}


@app.post("/api/servers/{server_id}/mods/install-curseforge")
async def api_install_curseforge(server_id: str, req: CurseForgeInstallRequest) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    if req.project_type == "world" and process_manager.is_running(server_id):
        raise HTTPException(
            status_code=409,
            detail="Stop the server before installing a replacement world.",
        )

    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        return await install_curseforge_mod(
            server_dir=server_dir,
            loader=record["loader"],
            mc_version=record["mc_version"],
            mod_id=req.mod_id,
            file_id=req.file_id,
            project_type=req.project_type,
            progress_cb=_cb,
        )

    task_id = task_manager.spawn(
        title=f"Install CurseForge item #{req.mod_id}",
        kind="mod_install",
        coro_factory=_job,
        server_id=server_id,
    )
    return {"task_id": task_id}


# ---------------------------------------------------------------------------
# Modrinth & CurseForge Discovery Browser
# ---------------------------------------------------------------------------

@app.get("/api/browse/modrinth")
async def api_browse_modrinth(
    q: str = Query(""),
    type: str = Query("mod"),
    loader: str | None = Query(None),
    mc_version: str | None = Query(None),
    sort: str = Query("downloads"),
    server_only: bool = Query(False),
    categories: str | None = Query(None),
    limit: int = Query(20, ge=1, le=50),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    try:
        cat_list = [c.strip() for c in categories.split(",") if c.strip()] if categories else None
        return await search_modrinth(
            query=q,
            project_type=type,
            loader=loader or None,
            mc_version=mc_version or None,
            sort=sort,
            server_only=server_only,
            categories=cat_list,
            limit=limit,
            offset=offset,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Modrinth search failed: {exc}")


@app.get("/api/browse/modrinth/{project_id}/versions")
async def api_browse_modrinth_versions(
    project_id: str,
    loader: str | None = Query(None),
    mc_version: str | None = Query(None),
) -> list[dict[str, Any]]:
    try:
        return await get_modrinth_versions(project_id, loader=loader or None, mc_version=mc_version or None)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Failed to load versions: {exc}")


@app.get("/api/browse/curseforge")
async def api_browse_curseforge(
    q: str = Query(""),
    type: str = Query("mod"),
    loader: str | None = Query(None),
    mc_version: str | None = Query(None),
    limit: int = Query(20, ge=1, le=50),
    offset: int = Query(0, ge=0),
) -> dict[str, Any]:
    try:
        return await search_curseforge(
            query=q,
            project_type=type,
            loader=loader or None,
            mc_version=mc_version or None,
            limit=limit,
            offset=offset,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"CurseForge search failed: {exc}")


# ---------------------------------------------------------------------------
# Player Management
# ---------------------------------------------------------------------------

@app.get("/api/servers/{server_id}/players")
async def api_get_players(server_id: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    rt = process_manager.get_status(server_id)
    return get_players_state(server_dir, online_players=rt["online_players"])


@app.post("/api/servers/{server_id}/players/op")
async def api_add_op(server_id: str, req: PlayerActionRequest) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        uname = validate_mc_username(req.username)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    ops = await add_op(server_dir, uname, level=req.level)
    if process_manager.is_running(server_id):
        try:
            await process_manager.send_command(server_id, f"op {uname}")
        except Exception:
            pass
    return {"ops": ops}


@app.delete("/api/servers/{server_id}/players/op/{username}")
async def api_remove_op(server_id: str, username: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        uname = validate_mc_username(username)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    ops = remove_op(server_dir, uname)
    if process_manager.is_running(server_id):
        try:
            await process_manager.send_command(server_id, f"deop {uname}")
        except Exception:
            pass
    return {"ops": ops}


@app.post("/api/servers/{server_id}/players/whitelist")
async def api_add_whitelist(server_id: str, req: PlayerActionRequest) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        uname = validate_mc_username(req.username)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    wl = await add_whitelist(server_dir, uname)
    if process_manager.is_running(server_id):
        try:
            await process_manager.send_command(server_id, f"whitelist add {uname}")
            await process_manager.send_command(server_id, "whitelist reload")
        except Exception:
            pass
    return {"whitelist": wl}


@app.delete("/api/servers/{server_id}/players/whitelist/{username}")
async def api_remove_whitelist(server_id: str, username: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        uname = validate_mc_username(username)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    wl = remove_whitelist(server_dir, uname)
    if process_manager.is_running(server_id):
        try:
            await process_manager.send_command(server_id, f"whitelist remove {uname}")
            await process_manager.send_command(server_id, "whitelist reload")
        except Exception:
            pass
    return {"whitelist": wl}


@app.post("/api/servers/{server_id}/players/ban")
async def api_ban_player(server_id: str, req: PlayerActionRequest) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        uname = validate_mc_username(req.username)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    reason = sanitize_single_line(req.reason, 200) or "Banned by operator"
    bans = await ban_player(server_dir, uname, reason=reason)
    if process_manager.is_running(server_id):
        try:
            await process_manager.send_command(server_id, f"ban {uname} {reason}")
        except Exception:
            pass
    return {"banned_players": bans}


@app.delete("/api/servers/{server_id}/players/ban/{username}")
async def api_unban_player(server_id: str, username: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        uname = validate_mc_username(username)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    bans = unban_player(server_dir, uname)
    if process_manager.is_running(server_id):
        try:
            await process_manager.send_command(server_id, f"pardon {uname}")
        except Exception:
            pass
    return {"banned_players": bans}


@app.post("/api/servers/{server_id}/players/ban-ip")
async def api_ban_ip(server_id: str, req: PlayerActionRequest) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        ip_val = validate_ip_address(req.ip or req.username)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    reason = sanitize_single_line(req.reason, 200) or "Banned by operator"
    bans = ban_ip(server_dir, ip_val, reason=reason)
    if process_manager.is_running(server_id):
        try:
            await process_manager.send_command(server_id, f"ban-ip {ip_val} {reason}")
        except Exception:
            pass
    return {"banned_ips": bans}


@app.delete("/api/servers/{server_id}/players/ban-ip/{ip}")
async def api_unban_ip(server_id: str, ip: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        ip_val = validate_ip_address(ip)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    bans = unban_ip(server_dir, ip_val)
    if process_manager.is_running(server_id):
        try:
            await process_manager.send_command(server_id, f"pardon-ip {ip_val}")
        except Exception:
            pass
    return {"banned_ips": bans}


@app.post("/api/servers/{server_id}/players/kick")
async def api_kick_player(server_id: str, req: PlayerActionRequest) -> dict[str, Any]:
    _require_server(server_id)
    try:
        uname = validate_mc_username(req.username)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not process_manager.is_running(server_id):
        raise HTTPException(status_code=400, detail="Server must be running to kick a player.")
    reason = sanitize_single_line(req.reason, 200) or "Kicked by operator"
    await process_manager.send_command(server_id, f"kick {uname} {reason}")
    return {"kicked": uname}


# ---------------------------------------------------------------------------
# World Backups
# ---------------------------------------------------------------------------

@app.get("/api/servers/{server_id}/backups")
async def api_list_backups(server_id: str) -> list[dict[str, Any]]:
    _, server_dir = _require_server(server_id)
    return list_backups(server_dir)


@app.post("/api/servers/{server_id}/backups")
async def api_create_backup(server_id: str, req: BackupCreateRequest) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)

    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        if process_manager.is_running(server_id):
            task_manager.update(task_id, progress=3.0, message="Flushing world chunks (save-all)...")
            try:
                await process_manager.send_command(server_id, "save-all")
                await asyncio.sleep(1.5)
            except Exception:
                pass
        return await create_world_backup(server_dir, label=req.label, progress_cb=_cb)

    task_id = task_manager.spawn(
        title=f"Backup World: {record['name']}",
        kind="backup_create",
        coro_factory=_job,
        server_id=server_id,
    )
    return {"task_id": task_id}


@app.post("/api/servers/{server_id}/backups/{filename}/restore")
async def api_restore_backup(server_id: str, filename: str) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    if process_manager.is_running(server_id):
        raise HTTPException(
            status_code=409,
            detail="Stop the server before restoring a world backup.",
        )

    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        return await restore_world_backup(server_dir, filename, progress_cb=_cb)

    task_id = task_manager.spawn(
        title=f"Restore Backup ({record['name']})",
        kind="backup_restore",
        coro_factory=_job,
        server_id=server_id,
    )
    return {"task_id": task_id}


@app.get("/api/servers/{server_id}/backups/{filename}/download")
async def api_download_backup(server_id: str, filename: str) -> FileResponse:
    _, server_dir = _require_server(server_id)
    try:
        path = safe_resolve_child(server_dir / "backups", filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if not path.exists():
        raise HTTPException(status_code=404, detail="Backup file not found")
    return FileResponse(path=str(path), filename=path.name, media_type="application/zip")


@app.delete("/api/servers/{server_id}/backups/{filename}")
async def api_delete_backup(server_id: str, filename: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        delete_backup(server_dir, filename)
        return {"deleted": filename}
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc))


# ---------------------------------------------------------------------------
# Automation (Crash Auto-Restart, Scheduled Backups & Scheduled Restarts)
# ---------------------------------------------------------------------------

@app.get("/api/servers/{server_id}/automation")
async def api_get_automation(server_id: str) -> dict[str, Any]:
    record, _ = _require_server(server_id)
    return {
        "automation": get_server_automation(record),
        "last_auto_backup_at": record.get("last_auto_backup_at"),
    }


@app.put("/api/servers/{server_id}/automation")
async def api_update_automation(server_id: str, req: AutomationConfigRequest) -> dict[str, Any]:
    record, _ = _require_server(server_id)
    record["automation"] = req.model_dump()
    upsert_server_record(server_id, record)
    return {
        "automation": get_server_automation(record),
        "server": _enrich_server(server_id, record),
    }


# ---------------------------------------------------------------------------
# Smart Crash & Log Diagnostics
# ---------------------------------------------------------------------------

@app.get("/api/servers/{server_id}/diagnostics")
async def api_server_diagnostics(server_id: str) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    logs = process_manager.get_logs(server_id, limit=300)
    return await asyncio.to_thread(
        analyze_server_crashes,
        server_dir,
        logs,
        str(record.get("loader") or "vanilla"),
    )


# ---------------------------------------------------------------------------
# Safe Scoped Config & File Manager
# ---------------------------------------------------------------------------

@app.get("/api/servers/{server_id}/files")
async def api_list_files(server_id: str, path: str = Query("")) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        return await asyncio.to_thread(list_server_files, server_dir, path)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.get("/api/servers/{server_id}/files/content")
async def api_read_file_content(server_id: str, path: str = Query(...)) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        return await asyncio.to_thread(read_server_text_file, server_dir, path)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.put("/api/servers/{server_id}/files/content")
async def api_write_file_content(server_id: str, req: FileWriteRequest) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        return await asyncio.to_thread(write_server_text_file, server_dir, req.path, req.content)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/servers/{server_id}/files")
async def api_delete_file_entry(server_id: str, path: str = Query(...)) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        await asyncio.to_thread(delete_server_file_entry, server_dir, path)
        return {"deleted": path}
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ---------------------------------------------------------------------------
# Server Icon (`server-icon.png`)
# ---------------------------------------------------------------------------

@app.get("/api/servers/{server_id}/icon")
async def api_get_server_icon(server_id: str) -> FileResponse:
    _, server_dir = _require_server(server_id)
    icon_path = server_dir / "server-icon.png"
    if not icon_path.exists():
        raise HTTPException(status_code=404, detail="No custom server-icon.png set")
    return FileResponse(path=str(icon_path), media_type="image/png")


@app.post("/api/servers/{server_id}/icon")
async def api_upload_server_icon(server_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    raw = await file.read(MAX_ICON_BYTES + 1)
    if len(raw) > MAX_ICON_BYTES:
        raise HTTPException(status_code=413, detail="Server icon exceeds 512 KB limit.")
    try:
        return await asyncio.to_thread(validate_and_save_server_icon, server_dir, raw)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.delete("/api/servers/{server_id}/icon")
async def api_delete_server_icon(server_id: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    await asyncio.to_thread(delete_server_icon, server_dir)
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Worlds & Datapacks Manager
# ---------------------------------------------------------------------------

@app.get("/api/servers/{server_id}/worlds")
async def api_get_worlds(server_id: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    return await asyncio.to_thread(get_worlds_and_datapacks, server_dir)


@app.post("/api/servers/{server_id}/worlds/reset")
async def api_reset_world(server_id: str, req: WorldResetRequest) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    if process_manager.is_running(server_id):
        raise HTTPException(status_code=409, detail="Stop the server before resetting a world dimension.")
    try:
        return await asyncio.to_thread(reset_world_dimension, server_dir, req.dimension)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/servers/{server_id}/worlds/upload")
async def api_upload_world(server_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    if process_manager.is_running(server_id):
        raise HTTPException(status_code=409, detail="Stop the server before uploading a replacement world.")
    suffix = Path(file.filename or "world.zip").suffix.lower()
    if suffix != ".zip":
        raise HTTPException(status_code=400, detail="Please upload a .zip world archive.")
    tmp_zip = server_dir / f".upload_world_{datetime.now().strftime('%H%M%S%f')}.zip"
    try:
        await asyncio.to_thread(save_upload_with_limit, file, tmp_zip, MAX_UPLOAD_SERVER_ZIP_BYTES)
    except ValueError as exc:
        raise HTTPException(status_code=413, detail=str(exc))

    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        try:
            return await install_uploaded_world_zip(server_dir, tmp_zip, progress_cb=_cb)
        finally:
            tmp_zip.unlink(missing_ok=True)

    task_id = task_manager.spawn(
        title=f"Upload World: {record['name']}",
        kind="world_upload",
        coro_factory=_job,
        server_id=server_id,
    )
    return {"task_id": task_id}


@app.post("/api/servers/{server_id}/datapacks/upload")
async def api_upload_datapacks(
    server_id: str,
    files: list[UploadFile] = File(...),
) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    props, _ = read_server_properties(server_dir)
    level_name = (props.get("level-name", "world") or "world").strip()
    dp_dir = safe_resolve_child(server_dir, f"{level_name}/datapacks")
    dp_dir.mkdir(parents=True, exist_ok=True)
    saved: list[str] = []
    for uf in files:
        fname = Path(uf.filename or "datapack.zip").name
        if not fname.lower().endswith(".zip"):
            raise HTTPException(status_code=400, detail=f"Datapacks must be .zip files (got '{fname}').")
        dest = safe_resolve_child(dp_dir, fname)
        try:
            await asyncio.to_thread(save_upload_with_limit, uf, dest, MAX_UPLOAD_MOD_BYTES)
        except ValueError as exc:
            raise HTTPException(status_code=413, detail=str(exc))
        saved.append(fname)
    return {"uploaded": saved, **(await asyncio.to_thread(get_worlds_and_datapacks, server_dir))}


@app.delete("/api/servers/{server_id}/datapacks/{filename}")
async def api_delete_datapack(server_id: str, filename: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        await asyncio.to_thread(delete_datapack, server_dir, filename)
        return {"deleted": filename}
    except (FileNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=404, detail=str(exc))


# ---------------------------------------------------------------------------
# Friend Client Modpack (.mrpack) Generator & Server Resource Pack Manager
# ---------------------------------------------------------------------------

@app.get("/api/servers/{server_id}/client-pack/preview")
async def api_preview_client_pack(
    server_id: str,
    client_loader: str | None = Query(None),
) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    try:
        return await analyze_client_pack(
            server_dir=server_dir,
            server_name=str(record.get("name") or server_id),
            server_loader=str(record.get("loader") or "vanilla"),
            mc_version=str(record.get("mc_version") or "1.21.4"),
            client_loader=client_loader or None,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to scan client mods: {exc}")


@app.post("/api/servers/{server_id}/client-pack/export")
async def api_export_client_pack(
    server_id: str, req: ClientPackExportRequest
) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    try:
        return await build_client_mrpack(
            server_id=server_id,
            server_dir=server_dir,
            server_name=str(record.get("name") or server_id),
            server_loader=str(record.get("loader") or "vanilla"),
            mc_version=str(record.get("mc_version") or "1.21.4"),
            client_loader=req.client_loader,
            include_custom_overrides=req.include_custom_overrides,
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to build friend .mrpack: {exc}")


@app.get("/api/servers/{server_id}/client-pack/download/{filename}")
async def api_download_client_pack(server_id: str, filename: str):
    _require_server(server_id)
    try:
        path = safe_resolve_child(EXPORTS_DIR, filename)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if (
        not path.name.startswith(f"{server_id}_client_")
        or not path.name.endswith(".mrpack")
        or not path.exists()
    ):
        raise HTTPException(status_code=404, detail="Client modpack archive not found")
    return FileResponse(
        path=str(path),
        filename=path.name,
        media_type="application/x-modrinth-modpack+zip",
    )


@app.get("/api/servers/{server_id}/resource-pack")
async def api_get_resource_pack(server_id: str) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    return await asyncio.to_thread(get_resource_pack_config, server_dir)


@app.post("/api/servers/{server_id}/resource-pack/inspect")
async def api_inspect_resource_pack(
    server_id: str, req: ResourcePackInspectRequest
) -> dict[str, Any]:
    _require_server(server_id)
    try:
        return await inspect_and_hash_resource_pack_url(req.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not fetch resource pack: {exc}")


@app.put("/api/servers/{server_id}/resource-pack")
async def api_save_resource_pack(
    server_id: str, req: ResourcePackConfigRequest
) -> dict[str, Any]:
    _, server_dir = _require_server(server_id)
    try:
        return await asyncio.to_thread(
            apply_resource_pack_config,
            server_dir,
            req.url,
            req.sha1,
            req.require_resource_pack,
            req.prompt,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ---------------------------------------------------------------------------
# 1-Click Mod & Engine Updater
# ---------------------------------------------------------------------------

@app.get("/api/servers/{server_id}/mods/check-updates")
async def api_check_mod_updates(server_id: str) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    return await check_mod_updates(
        server_dir,
        str(record.get("loader") or "vanilla"),
        str(record.get("mc_version") or ""),
    )


@app.post("/api/servers/{server_id}/mods/apply-updates")
async def api_apply_mod_updates(server_id: str, req: ModUpdateApplyRequest) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)

    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        return await apply_mod_updates(
            server_dir,
            str(record.get("loader") or "vanilla"),
            str(record.get("mc_version") or ""),
            filenames=req.filenames,
            progress_cb=_cb,
        )

    task_id = task_manager.spawn(
        title=f"Update Mods: {record['name']}",
        kind="mod_update",
        coro_factory=_job,
        server_id=server_id,
    )
    return {"task_id": task_id}


@app.get("/api/servers/{server_id}/engine/check-update")
async def api_check_engine_update(server_id: str) -> dict[str, Any]:
    record, _ = _require_server(server_id)
    try:
        return await check_engine_update(record)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not check engine updates: {exc}")


@app.post("/api/servers/{server_id}/engine/update")
async def api_update_engine(server_id: str, req: EngineUpdateRequest) -> dict[str, Any]:
    record, server_dir = _require_server(server_id)
    if process_manager.is_running(server_id):
        raise HTTPException(status_code=409, detail="Stop the server before updating the server engine.")

    async def _job(task_id: str) -> Any:
        def _cb(pct: float, msg: str) -> None:
            task_manager.update(task_id, progress=pct, message=msg)

        res = await update_server_engine(
            server_dir,
            record,
            create_backup_first=req.create_backup_first,
            progress_cb=_cb,
        )
        updated = get_server_record(server_id) or record
        updated["loader_version"] = res["loader_version"]
        updated["required_java"] = res["required_java"]
        if res.get("java_path"):
            updated["java_path"] = res["java_path"]
        updated["launch_spec"] = res["launch_spec"]
        upsert_server_record(server_id, updated)
        return res

    task_id = task_manager.spawn(
        title=f"Update Engine: {record['name']}",
        kind="engine_update",
        coro_factory=_job,
        server_id=server_id,
    )
    return {"task_id": task_id}


# ---------------------------------------------------------------------------
# Public / Private Server Directory & SKlauncher 4.0 Integration
# ---------------------------------------------------------------------------

@app.get("/api/sklauncher/status")
async def api_sklauncher_status() -> dict[str, Any]:
    return await asyncio.to_thread(detect_sklauncher)


@app.get("/api/public-servers")
async def api_list_public_servers() -> dict[str, Any]:
    data = await list_public_servers()
    sk = await asyncio.to_thread(detect_sklauncher)
    return {**data, "sklauncher": sk}


@app.post("/api/servers/{server_id}/visibility")
async def api_set_server_visibility(
    server_id: str, req: ServerVisibilityRequest
) -> dict[str, Any]:
    _require_server(server_id)
    try:
        res = await set_server_visibility(
            server_id,
            req.visibility,
            description=req.description,
            custom_address=req.custom_address,
            publish_via=req.publish_via,
            tailscale_domain=req.tailscale_domain,
            tailscale_invite_url=req.tailscale_invite_url,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to update server visibility: {exc}")

    updated_rec = get_server_record(server_id)
    if updated_rec:
        res["server"] = _enrich_server(server_id, updated_rec)
    return res


@app.post("/api/public-servers/join-sklauncher")
async def api_join_public_server_sklauncher(req: PublicServerJoinRequest) -> dict[str, Any]:
    listing = req.model_dump()

    async def _job(tid: str) -> dict[str, Any]:
        def _cb(p: float, m: str) -> None:
            task_manager.update(tid, progress=p, message=m)

        return await install_server_to_sklauncher(
            listing,
            launch_after=req.launch_after,
            progress_cb=_cb,
        )

    task_id = task_manager.spawn(
        title=f"Install & Join {req.name} in SKlauncher",
        kind="sklauncher_join",
        coro_factory=_job,
    )
    return {"task_id": task_id}


@app.post("/api/public-servers/download-mrpack")
async def api_download_public_server_mrpack(req: PublicServerJoinRequest):
    from fastapi.responses import Response

    raw_bytes, filename = build_mrpack_from_listing(req.model_dump())
    return Response(
        content=raw_bytes,
        media_type="application/x-modrinth-modpack+zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------------------
# Per-Server Connection Methods (playit.gg / Tailscale) & Tailscale Manager
# ---------------------------------------------------------------------------

@app.put("/api/servers/{server_id}/connection-methods")
async def api_update_server_connection_methods(
    server_id: str, req: ServerConnectionMethodsRequest
) -> dict[str, Any]:
    record, _ = _require_server(server_id)
    cm = dict(record.get("connection_methods") or {})
    if "playit_enabled" not in cm:
        cm["playit_enabled"] = True
    if "tailscale_enabled" not in cm:
        cm["tailscale_enabled"] = False

    if req.playit_enabled is not None:
        cm["playit_enabled"] = bool(req.playit_enabled)
    if req.tailscale_enabled is not None:
        cm["tailscale_enabled"] = bool(req.tailscale_enabled)

    if req.tailscale_domain is not None:
        try:
            cm["tailscale_domain"] = validate_tailscale_domain(req.tailscale_domain)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    if req.clear_tailscale_invite:
        cm["tailscale_invite_url"] = ""
        cm["tailscale_invite_updated_at"] = ""
    elif req.tailscale_invite_url is not None and req.tailscale_invite_url.strip():
        try:
            cm["tailscale_invite_url"] = validate_tailscale_invite_url(req.tailscale_invite_url)
            cm["tailscale_invite_updated_at"] = (
                datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
            )
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))

    record["connection_methods"] = cm
    upsert_server_record(server_id, record)
    enriched = _enrich_server(server_id, record)
    return {"connection_methods": enriched["connection_methods"], "server": enriched}


@app.get("/api/servers/{server_id}/connection-methods/invite")
async def api_get_server_tailscale_invite(server_id: str) -> dict[str, Any]:
    """Return the server's reusable Tailscale share link only on explicit join/setup request (never logged)."""
    record, _ = _require_server(server_id)
    cm = record.get("connection_methods") or {}
    raw_invite = str(cm.get("tailscale_invite_url") or "").strip()
    updated_at = str(cm.get("tailscale_invite_updated_at") or "").strip()
    days_old = 0
    if updated_at:
        try:
            dt = datetime.fromisoformat(updated_at.replace("Z", "+00:00"))
            days_old = max(0, int((datetime.now(timezone.utc) - dt).total_seconds() // 86400))
        except Exception:
            days_old = 0
    return {
        "has_invite": bool(raw_invite),
        "invite_url": raw_invite,
        "updated_at": updated_at,
        "days_old": days_old,
        "possibly_expired": bool(raw_invite and days_old >= 30),
    }


@app.get("/api/tailscale/status")
async def api_tailscale_status() -> dict[str, Any]:
    return await asyncio.to_thread(tailscale_manager.get_status)


@app.post("/api/tailscale/install")
async def api_tailscale_install() -> dict[str, Any]:
    async def _job(tid: str) -> dict[str, Any]:
        def _cb(p: float, m: str) -> None:
            task_manager.update(tid, progress=p, message=m)

        return await tailscale_manager.install_client(progress_cb=_cb)

    task_id = task_manager.spawn(
        title="Install Official Tailscale Client",
        kind="tailscale_install",
        coro_factory=_job,
    )
    return {"task_id": task_id}


@app.post("/api/tailscale/login")
async def api_tailscale_login() -> dict[str, Any]:
    try:
        return await tailscale_manager.trigger_browser_login()
    except FileNotFoundError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Could not start Tailscale login: {exc}")


@app.post("/api/tailscale/open-invite")
async def api_tailscale_open_invite(req: TailscaleOpenInviteRequest) -> dict[str, Any]:
    raw_invite = (req.invite_url or "").strip()
    if not raw_invite and req.server_id:
        record, _ = _require_server(req.server_id)
        cm = record.get("connection_methods") or {}
        raw_invite = str(cm.get("tailscale_invite_url") or "").strip()
    if not raw_invite:
        raise HTTPException(
            status_code=400,
            detail="This server does not have a Tailscale share link saved yet. Ask the server owner to add a reusable Tailscale invite link.",
        )
    try:
        return await asyncio.to_thread(tailscale_manager.open_share_link, raw_invite)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@app.post("/api/tailscale/diagnose")
async def api_tailscale_diagnose(req: TailscaleDiagnoseRequest) -> dict[str, Any]:
    try:
        return await tailscale_manager.diagnose_connection(req.domain, req.port)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


def _auto_fill_tailscale_for_servers(
    domain: str,
    *,
    server_id: str | None = None,
    apply_all: bool = False,
    enable_tailscale: bool = True,
) -> list[dict[str, Any]]:
    """Auto-fill full `.ts.net` domain and enable Tailscale on one or all servers while preserving playit.gg & invite links."""
    clean_domain = validate_tailscale_domain(domain)
    if not clean_domain:
        return []
    index = load_servers_registry()
    target_ids: list[str]
    if apply_all or not server_id:
        target_ids = list(index.keys())
    else:
        target_ids = [server_id] if server_id in index else []

    updated: list[dict[str, Any]] = []
    for sid in target_ids:
        rec = dict(index[sid])
        cm = dict(rec.get("connection_methods") or {})
        cm.setdefault("playit_enabled", True)
        if enable_tailscale:
            cm["tailscale_enabled"] = True
        cm["tailscale_domain"] = clean_domain
        rec["connection_methods"] = cm
        upsert_server_record(sid, rec)
        updated.append(_enrich_server(sid, rec))
    return updated


@app.post("/api/tailscale/auto-setup")
async def api_tailscale_auto_setup(req: TailscaleAutoSetupRequest) -> dict[str, Any]:
    """Scan PC -> auto-download & install Tailscale if missing -> browser sign-in -> auto-fill & save server settings."""
    async def _job(tid: str) -> dict[str, Any]:
        def _cb(p: float, m: str) -> None:
            task_manager.update(tid, progress=p, message=m)

        def _on_ready(st: dict[str, Any]) -> dict[str, Any]:
            dns = str(st.get("self_dns_name") or "").strip()
            if not dns:
                return {"updated_count": 0, "updated_server_ids": []}
            updated = _auto_fill_tailscale_for_servers(
                dns,
                server_id=req.server_id,
                apply_all=req.apply_all,
                enable_tailscale=req.enable_tailscale,
            )
            return {
                "updated_count": len(updated),
                "updated_server_ids": [s["id"] for s in updated],
                "domain": dns,
            }

        return await tailscale_manager.auto_setup(progress_cb=_cb, on_ready_cb=_on_ready)

    task_id = task_manager.spawn(
        title="Auto-Setup Tailscale",
        kind="tailscale_auto_setup",
        coro_factory=_job,
    )
    return {"task_id": task_id}


@app.post("/api/tailscale/auto-fill")
async def api_tailscale_auto_fill(req: TailscaleAutoSetupRequest) -> dict[str, Any]:
    """Immediately scan Tailscale and auto-fill `.ts.net` + enable Tailscale if Tailscale is already connected."""
    status = await asyncio.to_thread(tailscale_manager.get_status)
    dns = str(status.get("self_dns_name") or "").strip()
    if not status.get("installed"):
        raise HTTPException(
            status_code=400,
            detail="Tailscale is not installed on this PC yet. Click Auto-Setup Tailscale to install it automatically.",
        )
    if not status.get("logged_in"):
        raise HTTPException(
            status_code=400,
            detail="Tailscale is installed but not signed in yet. Click Auto-Setup & Sign In to finish setup.",
        )
    if not dns:
        raise HTTPException(
            status_code=400,
            detail="Tailscale is connected, but no full .ts.net MagicDNS domain was detected. Make sure MagicDNS is enabled in your Tailscale DNS settings.",
        )

    updated = _auto_fill_tailscale_for_servers(
        dns,
        server_id=req.server_id,
        apply_all=req.apply_all,
        enable_tailscale=req.enable_tailscale,
    )
    return {
        "ready": True,
        "domain": dns,
        "status": status,
        "updated_servers": updated,
    }


@app.post("/api/tailscale/open-share-console")
async def api_tailscale_open_share_console() -> dict[str, Any]:
    return await asyncio.to_thread(tailscale_manager.open_share_console)


# ---------------------------------------------------------------------------
# 1-Click In-App Self-Updater (Windows EXE, Linux Bundle & Git Source)
# ---------------------------------------------------------------------------

@app.get("/api/app/update/check")
async def api_check_app_update() -> dict[str, Any]:
    return await check_for_app_update()


@app.post("/api/app/update/apply")
async def api_apply_app_update() -> dict[str, Any]:
    async def _graceful_restart_exit() -> None:
        await asyncio.sleep(0.9)
        try:
            await automation_manager.stop()
        except Exception:
            pass
        try:
            await remote_share_manager.stop()
        except Exception:
            pass
        try:
            await playit_manager.stop()
        except Exception:
            pass
        try:
            await process_manager.stop_all()
        except Exception:
            pass
        if _external_shutdown_hook is not None:
            try:
                _external_shutdown_hook()
                return
            except Exception:
                pass
        try:
            signal.raise_signal(signal.SIGINT)
        except Exception:
            pass
        await asyncio.sleep(2.0)
        os._exit(0)

    def _trigger_shutdown() -> None:
        asyncio.create_task(_graceful_restart_exit())

    async def _job(tid: str) -> dict[str, Any]:
        def _cb(p: float, m: str) -> None:
            task_manager.update(tid, progress=p, message=m)

        return await apply_app_update(
            progress_cb=_cb,
            trigger_shutdown_cb=_trigger_shutdown,
        )

    task_id = task_manager.spawn(
        title="Update ALauncher",
        kind="app_update",
        coro_factory=_job,
    )
    return {"task_id": task_id}


# ---------------------------------------------------------------------------
# Frontend SPA Static Hosting
# ---------------------------------------------------------------------------

if (FRONTEND_DIST_DIR / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIST_DIR / "assets")), name="assets")


@app.get("/{full_path:path}")
async def serve_spa(full_path: str):
    if full_path.startswith("api/") or full_path.startswith("ws/"):
        raise HTTPException(status_code=404, detail="API endpoint not found")
    if FRONTEND_DIST_DIR.exists():
        candidate = (FRONTEND_DIST_DIR / full_path).resolve()
        if (
            full_path
            and FRONTEND_DIST_DIR.resolve() in candidate.parents
            and candidate.is_file()
        ):
            return FileResponse(str(candidate))
        index_html = FRONTEND_DIST_DIR / "index.html"
        if index_html.exists():
            return FileResponse(str(index_html), headers={"Cache-Control": "no-cache"})
    return {
        "name": "ALauncher API",
        "status": "running",
        "message": "Frontend bundle not built yet. Run `npm run build` in frontend/.",
    }
