from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field

LoaderType = Literal["vanilla", "fabric", "forge", "neoforge", "paper", "crossplay"]
JvmPreset = Literal["default", "aikar", "g1gc", "custom"]


class CreateServerRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    loader: LoaderType
    mc_version: str = Field(..., min_length=1, max_length=32)
    loader_version: str | None = None
    min_ram_mb: int = Field(1024, ge=256, le=65536)
    max_ram_mb: int = Field(4096, ge=512, le=65536)
    port: int = Field(25565, ge=1024, le=65535)
    motd: str = "A Minecraft Server powered by ALauncher"
    accept_eula: bool = True
    java_path: str | None = None
    jvm_preset: JvmPreset = "aikar"
    custom_jvm_args: str = ""
    auto_download_java: bool = True
    crossplay: bool = False
    bedrock_port: int = Field(19132, ge=1024, le=65535)


class CrossplayToggleRequest(BaseModel):
    bedrock_port: int = Field(19132, ge=1024, le=65535)


class UpdateServerConfigRequest(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=64)
    min_ram_mb: int | None = Field(None, ge=256, le=65536)
    max_ram_mb: int | None = Field(None, ge=512, le=65536)
    java_path: str | None = None
    jvm_preset: JvmPreset | None = None
    custom_jvm_args: str | None = None
    eula_accepted: bool | None = None


class CommandRequest(BaseModel):
    command: str = Field(..., min_length=1, max_length=1000)


class PropertiesUpdateRequest(BaseModel):
    properties: dict[str, str] | None = None
    raw_text: str | None = None


class ModrinthInstallRequest(BaseModel):
    project_id: str
    version_id: str | None = None
    project_type: Literal["mod", "modpack", "plugin", "datapack", "world"] = "mod"


class CreateServerFromModpackRequest(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    source: Literal["modrinth", "curseforge"] = "modrinth"
    project_id: str
    version_id: str | None = None
    min_ram_mb: int = Field(2048, ge=512, le=65536)
    max_ram_mb: int = Field(4096, ge=1024, le=65536)
    port: int = Field(25565, ge=1024, le=65535)
    accept_eula: bool = True
    filter_client_mods: bool = True


class ModSideScanRequest(BaseModel):
    auto_disable_client: bool = False


class ModClientFilterActionRequest(BaseModel):
    action: Literal["disable", "delete"] = "disable"


class CurseForgeInstallRequest(BaseModel):
    mod_id: int
    file_id: int | None = None
    project_type: Literal["mod", "modpack", "plugin", "datapack", "world"] = "mod"


class PlayerActionRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    reason: str = "Banned by operator"
    level: int = Field(4, ge=1, le=4)
    ip: str | None = None


class BackupCreateRequest(BaseModel):
    label: str | None = Field(None, max_length=64)


class JavaDownloadRequest(BaseModel):
    major_version: int = Field(..., description="8, 17, 21, or 25")


class InspectFolderRequest(BaseModel):
    folder_path: str = Field(..., min_length=1)


class ImportFolderRequest(BaseModel):
    folder_path: str = Field(..., min_length=1)
    name: str = Field(..., min_length=1, max_length=64)
    loader: LoaderType
    mc_version: str = Field(..., min_length=1, max_length=32)
    loader_version: str | None = None
    mode: Literal["copy", "link"] = "copy"
    min_ram_mb: int = Field(1024, ge=256, le=65536)
    max_ram_mb: int = Field(4096, ge=512, le=65536)
    port: int = Field(25565, ge=1024, le=65535)
    accept_eula: bool = True
    install_loader_if_missing: bool = False


class ExportServerRequest(BaseModel):
    include_worlds: bool = True
    include_mods: bool = True
    include_backups: bool = False
    include_logs: bool = False


class SettingsUpdateRequest(BaseModel):
    curseforge_api_key: str | None = None
    clear_curseforge_key: bool = False
    discord_webhook_url: str | None = None
    clear_discord_webhook: bool = False
    discord_notify_start: bool | None = None
    discord_notify_stop: bool | None = None
    discord_notify_crash: bool | None = None
    discord_notify_players: bool | None = None
    default_min_ram_mb: int | None = Field(None, ge=256, le=65536)
    default_max_ram_mb: int | None = Field(None, ge=512, le=65536)
    default_port: int | None = Field(None, ge=1024, le=65535)
    default_jvm_preset: JvmPreset | None = None
    auto_accept_eula: bool | None = None
    auto_download_java: bool | None = None
    close_to_tray: bool | None = None
    theme: Literal["violet", "emerald", "nether", "end", "ocean", "daylight"] | None = None
    public_directory_url: str | None = None


class AutomationConfigRequest(BaseModel):
    auto_restart_on_crash: bool = False
    max_crash_restarts: int = Field(3, ge=1, le=20)
    crash_window_minutes: int = Field(10, ge=1, le=120)
    scheduled_backup_enabled: bool = False
    backup_interval_hours: int = Field(6, ge=1, le=168)
    backup_keep_last: int = Field(5, ge=1, le=50)
    scheduled_restart_enabled: bool = False
    restart_interval_hours: int = Field(12, ge=1, le=168)
    restart_warn_seconds: int = Field(60, ge=10, le=300)


class FileWriteRequest(BaseModel):
    path: str = Field(..., min_length=1, max_length=500)
    content: str


class WorldResetRequest(BaseModel):
    dimension: Literal["overworld", "nether", "end"]


class ModUpdateApplyRequest(BaseModel):
    filenames: list[str] | None = None


class EngineUpdateRequest(BaseModel):
    create_backup_first: bool = True


class DiscordTestRequest(BaseModel):
    webhook_url: str | None = None


class RemoteShareStartRequest(BaseModel):
    safe_mode: bool = True


class RemoteSafeModeRequest(BaseModel):
    safe_mode: bool = True


class RemoteAuthRequest(BaseModel):
    token: str = Field(..., min_length=1, max_length=512)


class ClientPackExportRequest(BaseModel):
    client_loader: Literal["fabric", "neoforge", "forge"] | None = None
    include_custom_overrides: bool = False


class ResourcePackInspectRequest(BaseModel):
    url: str = Field(..., min_length=1, max_length=2048)


class ResourcePackConfigRequest(BaseModel):
    url: str = Field("", max_length=2048)
    sha1: str = Field("", max_length=64)
    require_resource_pack: bool = False
    prompt: str = Field("", max_length=500)


class ServerVisibilityRequest(BaseModel):
    visibility: Literal["private", "public"]
    description: str | None = Field(None, max_length=180)
    custom_address: str | None = Field(None, max_length=255)
    publish_via: Literal["auto", "playit", "tailscale"] = "auto"
    tailscale_domain: str | None = Field(None, max_length=255)
    tailscale_invite_url: str | None = Field(None, max_length=512)


class PublicServerJoinRequest(BaseModel):
    id: str = Field(..., min_length=1, max_length=80)
    name: str = Field(..., min_length=1, max_length=64)
    address: str = Field(..., min_length=1, max_length=255)
    mc_version: str = Field(..., min_length=1, max_length=32)
    loader: str = Field("vanilla", max_length=24)
    loader_version: str = Field("", max_length=48)
    client_mods: list[dict[str, Any]] = Field(default_factory=list)
    resource_pack: dict[str, Any] | None = None
    launch_after: bool = True


class ServerConnectionMethodsRequest(BaseModel):
    playit_enabled: bool | None = None
    tailscale_enabled: bool | None = None
    tailscale_domain: str | None = Field(None, max_length=255)
    tailscale_invite_url: str | None = Field(None, max_length=512)
    clear_tailscale_invite: bool = False


class TailscaleDiagnoseRequest(BaseModel):
    domain: str = Field(..., min_length=1, max_length=255)
    port: int = Field(25565, ge=1024, le=65535)


class TailscaleOpenInviteRequest(BaseModel):
    server_id: str | None = Field(None, max_length=64)
    invite_url: str | None = Field(None, max_length=512)


class TailscaleAutoSetupRequest(BaseModel):
    server_id: str | None = Field(None, max_length=64)
    apply_all: bool = False
    enable_tailscale: bool = True


class TaskSnapshot(BaseModel):
    id: str
    title: str
    kind: str
    status: Literal["queued", "running", "completed", "failed"]
    progress: float = 0.0
    message: str = ""
    server_id: str | None = None
    result: Any = None
    error: str | None = None
    created_at: str
    updated_at: str
