export type LoaderType = 'vanilla' | 'fabric' | 'forge' | 'neoforge' | 'paper' | 'crossplay';
export type JvmPreset = 'default' | 'aikar' | 'g1gc' | 'custom';
export type ServerStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'crashed';
export type ModEnvironment = 'client_only' | 'server_only' | 'both' | 'unknown';

export interface ServerRuntimeStatus {
  status: ServerStatus;
  pid: number | null;
  uptime_seconds: number;
  cpu_percent: number;
  ram_mb: number;
  online_players: string[];
  player_count: number;
  exit_code: number | null;
}

export interface CrossplayState {
  supported: boolean;
  enabled: boolean;
  geyser_installed: boolean;
  floodgate_installed: boolean;
  geyser_file: string | null;
  floodgate_file: string | null;
  bedrock_port: number;
}

export interface ServerConnectionMethods {
  playit_enabled: boolean;
  tailscale_enabled: boolean;
  tailscale_domain: string;
  tailscale_address: string;
  has_tailscale_invite: boolean;
  tailscale_invite_updated_at: string;
  tailscale_invite_days_old: number;
  tailscale_invite_possibly_expired: boolean;
}

export interface TailscaleStatus {
  installed: boolean;
  version: string;
  executable: string | null;
  platform: string;
  windows_supported: boolean;
  backend_state: string;
  logged_in: boolean;
  have_node_key?: boolean;
  gui_running?: boolean;
  self_dns_name: string;
  self_ip?: string;
  self_hostname?: string;
  magic_dns_enabled: boolean;
  tailnet_name: string;
  auth_url: string;
  share_console_url?: string;
  direct_peers: number;
  relayed_peers: number;
  download_page_url: string;
  last_error: string | null;
  logs: Array<{ ts: string; level: string; message: string }>;
}

export interface TailscaleDiagnoseResult {
  domain: string;
  port: number;
  address: string;
  installed: boolean;
  logged_in: boolean;
  dns_resolved: boolean;
  resolved_ip: string;
  tcp_reachable: boolean;
  connection_mode: 'direct' | 'relay' | 'self' | 'unknown';
  relay_name: string;
  hard_nat: boolean | null;
  udp_ok: boolean | null;
  summary: string;
}

export interface TailscaleInviteInfo {
  has_invite: boolean;
  invite_url: string;
  updated_at: string;
  days_old: number;
  possibly_expired: boolean;
}

export interface AppUpdateInfo {
  checked: boolean;
  error: string | null;
  current_version: string;
  latest_version: string;
  tag_name?: string;
  release_name?: string;
  release_notes?: string;
  published_at?: string;
  release_url: string;
  website_url: string;
  update_available: boolean;
  install_mode: 'windows_exe' | 'linux_bundle' | 'git_source' | 'source' | 'packaged' | string;
  can_auto_update: boolean;
  asset_ready?: boolean;
  asset_name?: string;
  asset_size?: number;
  asset_url?: string;
  asset_sha256?: string;
}

export interface ServerRecord {
  id: string;
  name: string;
  loader: LoaderType;
  mc_version: string;
  loader_version: string | null;
  required_java: number;
  min_ram_mb: number;
  max_ram_mb: number;
  port: number;
  motd: string;
  max_players: number;
  java_path: string | null;
  jvm_preset: JvmPreset;
  custom_jvm_args: string;
  install_status: 'installing' | 'ready' | 'error';
  install_error: string | null;
  modpack_name?: string | null;
  eula_accepted: boolean;
  mod_count: number;
  backup_count: number;
  linked?: boolean;
  has_icon?: boolean;
  visibility?: 'private' | 'public';
  public_address?: string;
  public_description?: string;
  connection_methods?: ServerConnectionMethods;
  bedrock_port?: number;
  crossplay_enabled?: boolean;
  crossplay?: CrossplayState;
  automation?: ServerAutomationConfig;
  path: string;
  created_at: string;
  runtime: ServerRuntimeStatus;
}

export interface ServerAutomationConfig {
  auto_restart_on_crash: boolean;
  max_crash_restarts: number;
  crash_window_minutes: number;
  scheduled_backup_enabled: boolean;
  backup_interval_hours: number;
  backup_keep_last: number;
  scheduled_restart_enabled: boolean;
  restart_interval_hours: number;
  restart_warn_seconds: number;
}

export interface CrashFinding {
  id: string;
  severity: 'error' | 'warn' | 'info';
  title: string;
  summary: string;
  evidence: string;
  fix_action: string | null;
  fix_label: string | null;
  fix_payload: Record<string, unknown>;
}

export interface DiagnosticsResult {
  status: 'no_logs' | 'healthy' | 'issues_found';
  crash_reports: Array<{ filename: string; path: string; size_bytes: number; modified_at: string }>;
  findings: CrashFinding[];
  analyzed_at: string;
}

export interface ServerFileEntry {
  name: string;
  path: string;
  is_dir: boolean;
  size_bytes: number;
  editable: boolean;
  modified_at: string;
}

export interface WorldsAndDatapacksState {
  level_name: string;
  dimensions: Array<{
    id: 'overworld' | 'nether' | 'end';
    label: string;
    path: string;
    exists: boolean;
    size_bytes: number;
  }>;
  datapacks: Array<{
    filename: string;
    enabled: boolean;
    size_bytes: number;
    is_dir: boolean;
    modified_at: string;
  }>;
}

export interface ModUpdateEntry {
  current_filename: string;
  mod_name: string;
  current_version: string;
  latest_version: string;
  latest_filename: string;
  project_id?: string;
  version_id?: string;
  date_published?: string;
}

export interface EngineUpdateInfo {
  loader: LoaderType;
  mc_version: string;
  current_build: string;
  latest_build: string;
  latest_label?: string;
  update_available: boolean;
}

export interface HostStats {
  cpu_percent: number;
  cpu_cores: number;
  ram_used_gb: number;
  ram_total_gb: number;
  ram_percent: number;
  disk_free_gb: number;
  disk_total_gb: number;
  running_servers: number;
}

export interface JavaInstallation {
  path: string;
  major: number;
  version: string;
  vendor: string;
  source: 'managed' | 'system' | 'minecraft' | 'custom';
}

export interface JavaRecommendation {
  major: number;
  label: string;
  recommended_for: string;
  installed: boolean;
}

export interface SystemInfo {
  app_name: string;
  version: string;
  data_dir: string;
  host: HostStats;
  java_count: number;
  java_installations: JavaInstallation[];
  server_count: number;
  curseforge_configured: boolean;
}

export interface BackgroundTask {
  id: string;
  title: string;
  kind: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  progress: number;
  message: string;
  server_id: string | null;
  result: unknown;
  error: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConsoleLogEntry {
  ts: string;
  level: 'info' | 'warn' | 'error' | 'system' | 'success';
  line: string;
}

export interface ModItem {
  filename: string;
  display_filename: string;
  name: string;
  mod_id: string | null;
  version: string;
  description: string;
  authors: string[];
  loader: string;
  enabled: boolean;
  size_bytes: number;
  modified_at: string;
  environment?: ModEnvironment;
  environment_reason?: string;
  sha1?: string;
}

export interface PropertySchemaField {
  key: string;
  label: string;
  category: string;
  type: 'text' | 'number' | 'boolean' | 'select';
  options?: string[];
  min?: number;
  max?: number;
  description: string;
}

export interface PropertiesPayload {
  properties: Record<string, string>;
  raw_text: string;
  schema: PropertySchemaField[];
  eula_accepted: boolean;
}

export interface BrowseHit {
  source: 'modrinth' | 'curseforge';
  id: string;
  slug: string;
  title: string;
  description: string;
  author: string;
  icon_url: string | null;
  banner_url?: string | null;
  downloads: number;
  categories: string[];
  versions?: string[];
  project_type: string;
  server_side?: string;
  client_side?: string;
  environment?: ModEnvironment;
  date_modified: string;
  url: string;
}

export interface ModrinthVersion {
  id: string;
  name: string;
  version_number: string;
  version_type: string;
  loaders: string[];
  game_versions: string[];
  downloads: number;
  date_published: string;
  file: {
    url: string;
    filename: string;
    size: number;
    primary: boolean;
  } | null;
}

export interface PlayersState {
  online: string[];
  ops: Array<{ uuid: string; name: string; level: number; bypassesPlayerLimit?: boolean }>;
  whitelist: Array<{ uuid: string; name: string }>;
  banned_players: Array<{ uuid: string; name: string; created: string; reason: string; source: string }>;
  banned_ips: Array<{ ip: string; created: string; reason: string; source: string }>;
}

export interface BackupEntry {
  filename: string;
  size_bytes: number;
  created_at: string;
}

export interface PlayitTunnel {
  id: string;
  display_address: string;
  destination: string;
  local_port: number | null;
  is_disabled: boolean;
  disabled_reason?: string | null;
}

export interface PlayitStatus {
  installed: boolean;
  installed_version: string;
  running: boolean;
  phase:
    | 'offline'
    | 'starting'
    | 'waiting_for_secret'
    | 'running'
    | 'stopping'
    | 'has_invalid_secret'
    | 'disabled_over_limit'
    | 'error'
    | string;
  has_secret: boolean;
  account_status: string;
  agent_id: string;
  tunnels: PlayitTunnel[];
  pending_tunnels: Array<{ id: string; status_msg: string }>;
  notices: Array<{ priority: string; message: string; resolve_link?: string | null }>;
  stats: {
    bytes_in: number;
    bytes_out: number;
    active_tcp: number;
    active_udp: number;
  };
  last_error: string | null;
  claim: {
    active: boolean;
    url: string | null;
    status: string | null;
    error: string | null;
  };
  logs: Array<{ ts: string; level: string; message: string }>;
}

export interface GlobalSettings {
  curseforge_api_key: string;
  has_curseforge_key?: boolean;
  curseforge_key_preview?: string;
  clear_curseforge_key?: boolean;
  discord_webhook_url?: string;
  has_discord_webhook?: boolean;
  discord_webhook_preview?: string;
  clear_discord_webhook?: boolean;
  discord_notify_start?: boolean;
  discord_notify_stop?: boolean;
  discord_notify_crash?: boolean;
  discord_notify_players?: boolean;
  default_min_ram_mb: number;
  default_max_ram_mb: number;
  default_port: number;
  default_jvm_preset: JvmPreset;
  auto_accept_eula: boolean;
  auto_download_java: boolean;
  close_to_tray?: boolean;
  theme?: 'violet' | 'emerald' | 'nether' | 'end' | 'ocean' | 'daylight';
  public_directory_url?: string;
}

export interface LoaderVersionItem {
  id: string;
  stable: boolean;
  recommended?: string | null;
  latest?: string | null;
}

export interface LoaderBuildItem {
  id: string;
  label: string;
  recommended: boolean;
  stable?: boolean;
}

export interface ModpackInspectResult {
  format: 'mrpack' | 'curseforge' | 'custom_zip';
  name: string;
  version: string;
  mc_version: string | null;
  loader: LoaderType | null;
  loader_version: string | null;
  file_count: number;
  server_files_count?: number;
  client_only_count?: number;
  client_only_preview?: string[];
}

export interface ServerInspectResult {
  source_path?: string;
  has_alauncher_manifest: boolean;
  name: string;
  loader: LoaderType;
  mc_version: string;
  mc_version_detected: boolean;
  loader_version: string | null;
  required_java: number;
  min_ram_mb: number;
  max_ram_mb: number;
  jvm_preset: JvmPreset;
  custom_jvm_args: string;
  port: number;
  motd: string;
  eula_accepted?: boolean;
  has_server_properties?: boolean;
  has_world: boolean;
  level_name: string;
  mods_count: number;
  plugins_count: number;
  backup_count?: number;
  has_launchable: boolean;
  root_jars: string[];
  file_count?: number;
  size_bytes: number;
}

export interface ServerExportEntry {
  filename: string;
  size_bytes: number;
  created_at: string;
}

export interface ClientPackIncludedMod {
  project_id: string;
  slug: string;
  name: string;
  icon_url?: string | null;
  client_side: string;
  server_side: string;
  version_number: string;
  filename: string;
  url: string;
  size_bytes: number;
  project_url: string;
  exact_mc_match: boolean;
}

export interface ClientPackPreview {
  server_name: string;
  server_loader: string;
  mc_version: string;
  client_loader: 'fabric' | 'neoforge' | 'forge';
  loader_dependency_key: string;
  loader_version: string;
  included_mods: ClientPackIncludedMod[];
  skipped_server_only: Array<{ name: string; filename: string; reason: string }>;
  manual_mods: Array<{
    name: string;
    filename: string;
    reason: string;
    project_url?: string | null;
    can_bundle_override?: boolean;
  }>;
  share_text: string;
}

export interface ClientPackExportResult {
  filename: string;
  size_bytes: number;
  download_url: string;
  included_count: number;
  bundled_overrides: number;
  skipped_count: number;
  manual_count: number;
  share_text: string;
}

export interface ResourcePackConfig {
  url: string;
  sha1: string;
  require_resource_pack: boolean;
  prompt: string;
}

export interface ResourcePackInspectResult {
  url: string;
  resolved_url: string;
  sha1: string;
  size_bytes: number;
  has_pack_mcmeta: boolean;
  pack_format: number | null;
  description: string;
}

export interface SklauncherStatus {
  installed: boolean;
  data_dir: string | null;
  executable: string | null;
  instances_count: number;
  running: boolean;
  platform: string;
}

export interface PublicServerMod {
  name: string;
  filename: string;
  project_id?: string;
  version_id?: string;
  version_number?: string;
  download_url: string;
  sha1?: string;
  sha512?: string;
  size_bytes?: number;
  project_url?: string;
}

export interface PublicServerListing {
  id: string;
  local_server_id?: string;
  is_local?: boolean;
  name: string;
  motd: string;
  address: string;
  playit_enabled?: boolean;
  playit_address?: string;
  tailscale_enabled?: boolean;
  tailscale_domain?: string;
  tailscale_address?: string;
  tailscale_invite_url?: string;
  has_tailscale_invite?: boolean;
  bedrock_address?: string;
  loader: LoaderType | string;
  mc_version: string;
  loader_version?: string;
  crossplay?: boolean;
  online: boolean;
  online_players: number;
  max_players: number;
  client_mods: PublicServerMod[];
  mod_count: number;
  resource_pack: {
    url: string;
    sha1?: string;
    required?: boolean;
  } | null;
  updated_at: string;
}

export interface PublicServersResponse {
  servers: PublicServerListing[];
  registry_url: string;
  registry_configured: boolean;
  remote_error: string | null;
  sklauncher: SklauncherStatus;
}

export interface ServerVisibilityResponse {
  visibility: 'private' | 'public';
  needs_playit: boolean;
  needs_tunnel?: boolean;
  playit_installed?: boolean;
  playit_running?: boolean;
  playit_phase?: string;
  tailscale_installed?: boolean;
  tailscale_logged_in?: boolean;
  tailscale_self_dns_name?: string;
  message?: string;
  published_remote?: boolean;
  remote_error?: string | null;
  listing?: PublicServerListing;
  server?: ServerRecord;
}

export interface RemoteShareSession {
  is_remote: boolean;
  authenticated: boolean;
  safe_mode: boolean;
  public_host: string | null;
}

export interface RemoteShareStatus {
  installed: boolean;
  installed_version: string;
  running: boolean;
  phase: 'offline' | 'starting' | 'online' | 'error' | string;
  public_url: string | null;
  invite_url: string | null;
  invite_token: string | null;
  safe_mode: boolean;
  started_at: string | null;
  sessions: Array<{
    id: string;
    ip_masked: string;
    user_agent: string;
    created_at: string;
  }>;
  last_error: string | null;
  logs: Array<{ ts: string; level: string; message: string }>;
}

export interface PyWebviewDesktopApi {
  get_mode?: () => Promise<{
    desktop: boolean;
    platform?: string;
    web_url: string;
    local_url?: string;
    shared_with_website: boolean;
    owns_backend?: boolean;
    maximized?: boolean;
  }>;
  open_in_browser?: () => Promise<boolean>;
  pick_folder?: () => Promise<{ path: string | null; error?: string | null }>;
  open_remote_url?: (url: string) => Promise<{ loaded: string }>;
  return_to_local?: () => Promise<boolean>;
  set_titlebar_theme?: (mode: 'dark' | 'light') => Promise<boolean>;
  minimize_window?: () => Promise<boolean>;
  toggle_maximize?: () => Promise<boolean>;
  is_maximized?: () => Promise<boolean>;
  start_drag?: (relX?: number) => Promise<boolean>;
  begin_resize?: (edge: string) => Promise<boolean>;
  step_resize?: () => Promise<boolean>;
  end_resize?: () => Promise<boolean>;
  close_window?: () => Promise<boolean>;
  quit_app?: () => Promise<boolean>;
  show_window?: () => Promise<boolean>;
}

declare global {
  interface Window {
    pywebview?: {
      api?: PyWebviewDesktopApi;
    };
  }
}
