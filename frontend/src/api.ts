import type {
  AppUpdateInfo,
  BackgroundTask,
  BackupEntry,
  BrowseHit,
  ClientPackExportResult,
  ClientPackPreview,
  DiagnosticsResult,
  EngineUpdateInfo,
  GlobalSettings,
  JavaInstallation,
  JavaRecommendation,
  LoaderBuildItem,
  LoaderType,
  LoaderVersionItem,
  ModItem,
  ModpackInspectResult,
  ModrinthVersion,
  ModUpdateEntry,
  PlayersState,
  PlayitStatus,
  PropertiesPayload,
  PublicServerListing,
  PublicServersResponse,
  RemoteShareSession,
  RemoteShareStatus,
  ResourcePackConfig,
  ResourcePackInspectResult,
  ServerAutomationConfig,
  ServerConnectionMethods,
  ServerExportEntry,
  ServerFileEntry,
  ServerInspectResult,
  ServerRecord,
  ServerRuntimeStatus,
  ServerVisibilityResponse,
  SklauncherStatus,
  SystemInfo,
  TailscaleDiagnoseResult,
  TailscaleInviteInfo,
  TailscaleStatus,
  WorldsAndDatapacksState,
} from './types';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      ...(options?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(options?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const err = await res.json();
      msg = err.detail || err.message || msg;
    } catch {
      const txt = await res.text().catch(() => '');
      if (txt) msg = txt;
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // System & Settings
  getSystemInfo: () => request<SystemInfo>('/api/system/info'),
  openInBrowser: () => request<{ opened: string }>('/api/system/open-browser', { method: 'POST' }),
  shutdownApp: () => request<{ shutting_down: boolean }>('/api/system/shutdown', { method: 'POST' }),
  pickFolder: () =>
    request<{ path: string | null; error?: string | null }>('/api/system/pick-folder', {
      method: 'POST',
    }),
  getSettings: () => request<GlobalSettings>('/api/settings'),
  updateSettings: (payload: Partial<GlobalSettings>) =>
    request<GlobalSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(payload) }),
  testDiscordWebhook: (webhook_url?: string) =>
    request<{ sent: boolean }>('/api/settings/test-discord', {
      method: 'POST',
      body: JSON.stringify({ webhook_url: webhook_url || null }),
    }),
  listTasks: () => request<BackgroundTask[]>('/api/tasks'),

  // Java
  getJava: () =>
    request<{ installations: JavaInstallation[]; recommendations: JavaRecommendation[] }>('/api/java'),
  downloadJava: (major_version: number) =>
    request<{ task_id: string; major_version: number }>('/api/java/download', {
      method: 'POST',
      body: JSON.stringify({ major_version }),
    }),

  // Play with Friends (playit.gg)
  getPlayitStatus: () => request<PlayitStatus>('/api/playit/status'),
  installPlayit: () => request<{ task_id: string }>('/api/playit/install', { method: 'POST' }),
  startPlayit: () => request<PlayitStatus>('/api/playit/start', { method: 'POST' }),
  stopPlayit: () => request<PlayitStatus>('/api/playit/stop', { method: 'POST' }),
  claimPlayit: () => request<PlayitStatus>('/api/playit/claim', { method: 'POST' }),
  getPlayitLoginUrl: () =>
    request<{ login_url: string }>('/api/playit/login-url', { method: 'POST' }),
  resetPlayit: () => request<PlayitStatus>('/api/playit/reset', { method: 'POST' }),

  // Loaders
  getLoaderVersions: (loader: LoaderType, snapshots = false) =>
    request<LoaderVersionItem[]>(`/api/loaders/${loader}/versions?snapshots=${snapshots}`),
  getLoaderBuilds: (loader: LoaderType, mcVersion: string) =>
    request<LoaderBuildItem[]>(`/api/loaders/${loader}/builds/${encodeURIComponent(mcVersion)}`),

  // Servers
  listServers: () => request<ServerRecord[]>('/api/servers'),
  getServer: (id: string) => request<ServerRecord>(`/api/servers/${id}`),
  createServer: (payload: {
    name: string;
    loader: LoaderType;
    mc_version: string;
    loader_version?: string | null;
    min_ram_mb: number;
    max_ram_mb: number;
    port: number;
    motd: string;
    accept_eula: boolean;
    java_path?: string | null;
    jvm_preset: string;
    custom_jvm_args?: string;
    auto_download_java: boolean;
    crossplay?: boolean;
    bedrock_port?: number;
  }) =>
    request<{ server: ServerRecord; task_id: string }>('/api/servers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  enableCrossplay: (id: string, bedrock_port = 19132) =>
    request<{ task_id: string }>(`/api/servers/${id}/crossplay/enable`, {
      method: 'POST',
      body: JSON.stringify({ bedrock_port }),
    }),
  disableCrossplay: (id: string) =>
    request<{ server: ServerRecord; removed: string[] }>(`/api/servers/${id}/crossplay/disable`, {
      method: 'POST',
    }),
  createServerFromModpack: (payload: {
    name: string;
    source: 'modrinth' | 'curseforge';
    project_id: string;
    version_id?: string | null;
    min_ram_mb: number;
    max_ram_mb: number;
    port: number;
    accept_eula: boolean;
    filter_client_mods?: boolean;
  }) =>
    request<{ server: ServerRecord; task_id: string }>('/api/servers/from-modpack', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  inspectModpack: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<ModpackInspectResult>('/api/modpacks/inspect', { method: 'POST', body: fd });
  },
  createServerFromUpload: (fd: FormData) =>
    request<{ server: ServerRecord; task_id: string }>('/api/servers/from-upload', {
      method: 'POST',
      body: fd,
    }),
  updateServer: (id: string, payload: Record<string, unknown>) =>
    request<ServerRecord>(`/api/servers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteServer: (id: string, deleteFiles?: boolean) => {
    const qs = deleteFiles === undefined ? '' : `?delete_files=${deleteFiles}`;
    return request<{ deleted: string; files_removed: boolean }>(`/api/servers/${id}${qs}`, {
      method: 'DELETE',
    });
  },
  openServerFolder: (id: string) =>
    request<{ opened: string }>(`/api/servers/${id}/open-folder`, { method: 'POST' }),

  // Import & Export Existing Servers
  inspectServerFolder: (folder_path: string) =>
    request<ServerInspectResult>('/api/servers/import/inspect-folder', {
      method: 'POST',
      body: JSON.stringify({ folder_path }),
    }),
  importServerFolder: (payload: {
    folder_path: string;
    name: string;
    loader: LoaderType;
    mc_version: string;
    loader_version?: string | null;
    mode: 'copy' | 'link';
    min_ram_mb: number;
    max_ram_mb: number;
    port: number;
    accept_eula: boolean;
    install_loader_if_missing: boolean;
  }) =>
    request<{ server: ServerRecord; task_id: string | null }>('/api/servers/import/folder', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  inspectServerZip: (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<ServerInspectResult>('/api/servers/import/inspect-zip', {
      method: 'POST',
      body: fd,
    });
  },
  importServerZip: (fd: FormData) =>
    request<{ server: ServerRecord; task_id: string }>('/api/servers/import/zip', {
      method: 'POST',
      body: fd,
    }),
  listExports: (id: string) => request<ServerExportEntry[]>(`/api/servers/${id}/exports`),
  exportServer: (
    id: string,
    payload: {
      include_worlds: boolean;
      include_mods: boolean;
      include_backups: boolean;
      include_logs: boolean;
    }
  ) =>
    request<{ task_id: string }>(`/api/servers/${id}/export`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteExport: (id: string, filename: string) =>
    request<{ deleted: string }>(`/api/servers/${id}/exports/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    }),

  // Lifecycle
  startServer: (id: string) =>
    request<ServerRuntimeStatus>(`/api/servers/${id}/start`, { method: 'POST' }),
  stopServer: (id: string, force = false) =>
    request<ServerRuntimeStatus>(`/api/servers/${id}/stop?force=${force}`, { method: 'POST' }),
  restartServer: (id: string) =>
    request<ServerRuntimeStatus>(`/api/servers/${id}/restart`, { method: 'POST' }),
  sendCommand: (id: string, command: string) =>
    request<{ sent: string }>(`/api/servers/${id}/command`, {
      method: 'POST',
      body: JSON.stringify({ command }),
    }),

  // Properties
  getProperties: (id: string) => request<PropertiesPayload>(`/api/servers/${id}/properties`),
  updateProperties: (id: string, payload: { properties?: Record<string, string>; raw_text?: string }) =>
    request<PropertiesPayload>(`/api/servers/${id}/properties`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Mods & Modpacks
  listMods: (id: string) =>
    request<{
      folder: string;
      loader: string;
      mc_version: string;
      items: ModItem[];
      summary?: {
        total: number;
        enabled: number;
        client_only_total: number;
        client_only_enabled: number;
        server_only_total: number;
      };
    }>(`/api/servers/${id}/mods`),
  scanModSides: (id: string, auto_disable_client = false) =>
    request<{
      scanned_total: number;
      modrinth_matched: number;
      client_only_total: number;
      enabled_client_only: number;
      disabled_now: string[];
      items: ModItem[];
    }>(`/api/servers/${id}/mods/scan-sides`, {
      method: 'POST',
      body: JSON.stringify({ auto_disable_client }),
    }),
  filterClientMods: (id: string, action: 'disable' | 'delete' = 'disable') =>
    request<{
      action: string;
      affected_count: number;
      affected_names: string[];
      items: ModItem[];
    }>(`/api/servers/${id}/mods/filter-client`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
  uploadMods: (id: string, files: File[], filterClientMods = true) => {
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    fd.append('filter_client_mods', String(filterClientMods));
    return request<{
      uploaded_jars: string[];
      auto_disabled_client: string[];
      modpack_task_ids: string[];
      items: ModItem[];
    }>(`/api/servers/${id}/mods/upload`, { method: 'POST', body: fd });
  },
  toggleMod: (id: string, filename: string) =>
    request<ModItem>(`/api/servers/${id}/mods/${encodeURIComponent(filename)}/toggle`, {
      method: 'POST',
    }),
  deleteMod: (id: string, filename: string) =>
    request<{ deleted: string }>(`/api/servers/${id}/mods/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    }),
  installModrinth: (
    id: string,
    payload: { project_id: string; version_id?: string | null; project_type?: string }
  ) =>
    request<{ task_id: string }>(`/api/servers/${id}/mods/install-modrinth`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  installCurseForge: (
    id: string,
    payload: { mod_id: number; file_id?: number | null; project_type?: string }
  ) =>
    request<{ task_id: string }>(`/api/servers/${id}/mods/install-curseforge`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Browse
  browseModrinth: (params: {
    q?: string;
    type?: string;
    loader?: string;
    mc_version?: string;
    sort?: string;
    server_only?: boolean;
    categories?: string[];
    limit?: number;
    offset?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.type) sp.set('type', params.type);
    if (params.loader) sp.set('loader', params.loader);
    if (params.mc_version) sp.set('mc_version', params.mc_version);
    if (params.sort) sp.set('sort', params.sort);
    if (params.server_only) sp.set('server_only', 'true');
    if (params.categories && params.categories.length > 0) {
      sp.set('categories', params.categories.join(','));
    }
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return request<{
      hits: BrowseHit[];
      raw_count?: number;
      total_hits: number;
      offset: number;
      limit: number;
    }>(`/api/browse/modrinth?${sp.toString()}`);
  },
  getModrinthVersions: (projectId: string, loader?: string, mcVersion?: string) => {
    const sp = new URLSearchParams();
    if (loader) sp.set('loader', loader);
    if (mcVersion) sp.set('mc_version', mcVersion);
    return request<ModrinthVersion[]>(
      `/api/browse/modrinth/${encodeURIComponent(projectId)}/versions?${sp.toString()}`
    );
  },
  browseCurseForge: (params: {
    q?: string;
    type?: string;
    loader?: string;
    mc_version?: string;
    limit?: number;
    offset?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params.q) sp.set('q', params.q);
    if (params.type) sp.set('type', params.type);
    if (params.loader) sp.set('loader', params.loader);
    if (params.mc_version) sp.set('mc_version', params.mc_version);
    if (params.limit) sp.set('limit', String(params.limit));
    if (params.offset) sp.set('offset', String(params.offset));
    return request<{
      hits: BrowseHit[];
      raw_count?: number;
      total_hits: number;
      offset: number;
      limit: number;
    }>(`/api/browse/curseforge?${sp.toString()}`);
  },

  // Players
  getPlayers: (id: string) => request<PlayersState>(`/api/servers/${id}/players`),
  addOp: (id: string, username: string, level = 4) =>
    request(`/api/servers/${id}/players/op`, {
      method: 'POST',
      body: JSON.stringify({ username, level }),
    }),
  removeOp: (id: string, username: string) =>
    request(`/api/servers/${id}/players/op/${encodeURIComponent(username)}`, { method: 'DELETE' }),
  addWhitelist: (id: string, username: string) =>
    request(`/api/servers/${id}/players/whitelist`, {
      method: 'POST',
      body: JSON.stringify({ username }),
    }),
  removeWhitelist: (id: string, username: string) =>
    request(`/api/servers/${id}/players/whitelist/${encodeURIComponent(username)}`, {
      method: 'DELETE',
    }),
  banPlayer: (id: string, username: string, reason = 'Banned by operator') =>
    request(`/api/servers/${id}/players/ban`, {
      method: 'POST',
      body: JSON.stringify({ username, reason }),
    }),
  unbanPlayer: (id: string, username: string) =>
    request(`/api/servers/${id}/players/ban/${encodeURIComponent(username)}`, { method: 'DELETE' }),
  banIp: (id: string, ip: string, reason = 'Banned by operator') =>
    request(`/api/servers/${id}/players/ban-ip`, {
      method: 'POST',
      body: JSON.stringify({ username: ip, ip, reason }),
    }),
  unbanIp: (id: string, ip: string) =>
    request(`/api/servers/${id}/players/ban-ip/${encodeURIComponent(ip)}`, { method: 'DELETE' }),
  kickPlayer: (id: string, username: string, reason = 'Kicked by operator') =>
    request(`/api/servers/${id}/players/kick`, {
      method: 'POST',
      body: JSON.stringify({ username, reason }),
    }),

  // Backups
  listBackups: (id: string) => request<BackupEntry[]>(`/api/servers/${id}/backups`),
  createBackup: (id: string, label?: string) =>
    request<{ task_id: string }>(`/api/servers/${id}/backups`, {
      method: 'POST',
      body: JSON.stringify({ label: label || null }),
    }),
  restoreBackup: (id: string, filename: string) =>
    request<{ task_id: string }>(
      `/api/servers/${id}/backups/${encodeURIComponent(filename)}/restore`,
      { method: 'POST' }
    ),
  deleteBackup: (id: string, filename: string) =>
    request<{ deleted: string }>(`/api/servers/${id}/backups/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    }),

  // Automation & Crash Diagnostics
  getAutomation: (id: string) =>
    request<{ automation: ServerAutomationConfig; last_auto_backup_at?: string | null }>(
      `/api/servers/${id}/automation`
    ),
  updateAutomation: (id: string, payload: ServerAutomationConfig) =>
    request<{ automation: ServerAutomationConfig; server: ServerRecord }>(
      `/api/servers/${id}/automation`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  getDiagnostics: (id: string) => request<DiagnosticsResult>(`/api/servers/${id}/diagnostics`),

  // Config & File Manager
  listFiles: (id: string, path = '') =>
    request<{ path: string; parent: string | null; entries: ServerFileEntry[] }>(
      `/api/servers/${id}/files?path=${encodeURIComponent(path)}`
    ),
  readFileContent: (id: string, path: string) =>
    request<{ path: string; name: string; size_bytes: number; content: string; modified_at: string }>(
      `/api/servers/${id}/files/content?path=${encodeURIComponent(path)}`
    ),
  writeFileContent: (id: string, path: string, content: string) =>
    request<{ path: string; name: string; size_bytes: number; modified_at: string }>(
      `/api/servers/${id}/files/content`,
      { method: 'PUT', body: JSON.stringify({ path, content }) }
    ),
  deleteFileEntry: (id: string, path: string) =>
    request<{ deleted: string }>(`/api/servers/${id}/files?path=${encodeURIComponent(path)}`, {
      method: 'DELETE',
    }),

  // Server Icon (64x64 server-icon.png)
  uploadServerIcon: (id: string, file: Blob) => {
    const fd = new FormData();
    fd.append('file', file, 'server-icon.png');
    return request<{ saved: boolean; size_bytes: number; width: number; height: number }>(
      `/api/servers/${id}/icon`,
      { method: 'POST', body: fd }
    );
  },
  deleteServerIcon: (id: string) =>
    request<{ deleted: boolean }>(`/api/servers/${id}/icon`, { method: 'DELETE' }),

  // Worlds & Datapacks
  getWorlds: (id: string) => request<WorldsAndDatapacksState>(`/api/servers/${id}/worlds`),
  resetWorldDimension: (id: string, dimension: 'overworld' | 'nether' | 'end') =>
    request<{ dimension: string; removed: string[] }>(`/api/servers/${id}/worlds/reset`, {
      method: 'POST',
      body: JSON.stringify({ dimension }),
    }),
  uploadWorldZip: (id: string, file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return request<{ task_id: string }>(`/api/servers/${id}/worlds/upload`, {
      method: 'POST',
      body: fd,
    });
  },
  uploadDatapacks: (id: string, files: File[]) => {
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f));
    return request<WorldsAndDatapacksState & { uploaded: string[] }>(
      `/api/servers/${id}/datapacks/upload`,
      { method: 'POST', body: fd }
    );
  },
  deleteDatapack: (id: string, filename: string) =>
    request<{ deleted: string }>(`/api/servers/${id}/datapacks/${encodeURIComponent(filename)}`, {
      method: 'DELETE',
    }),

  // 1-Click Mod & Engine Updates
  checkModUpdates: (id: string) =>
    request<{ checked: number; updates: ModUpdateEntry[] }>(
      `/api/servers/${id}/mods/check-updates`
    ),
  applyModUpdates: (id: string, filenames?: string[]) =>
    request<{ task_id: string }>(`/api/servers/${id}/mods/apply-updates`, {
      method: 'POST',
      body: JSON.stringify({ filenames: filenames || null }),
    }),
  checkEngineUpdate: (id: string) =>
    request<EngineUpdateInfo>(`/api/servers/${id}/engine/check-update`),
  updateEngine: (id: string, create_backup_first = true) =>
    request<{ task_id: string }>(`/api/servers/${id}/engine/update`, {
      method: 'POST',
      body: JSON.stringify({ create_backup_first }),
    }),

  // Remote Co-Admin Share Link (Cloudflare Quick Tunnel)
  getRemoteSession: () => request<RemoteShareSession>('/api/remote/session'),
  authRemote: (token: string) =>
    request<{ authenticated: boolean; safe_mode: boolean; public_host: string | null }>(
      '/api/remote/auth',
      { method: 'POST', body: JSON.stringify({ token }) }
    ),
  logoutRemote: () =>
    request<{ authenticated: boolean }>('/api/remote/logout', { method: 'POST' }),
  getRemoteStatus: () => request<RemoteShareStatus>('/api/remote/status'),
  installCloudflared: () => request<{ task_id: string }>('/api/remote/install', { method: 'POST' }),
  startRemoteShare: (safe_mode = true) =>
    request<RemoteShareStatus>('/api/remote/start', {
      method: 'POST',
      body: JSON.stringify({ safe_mode }),
    }),
  stopRemoteShare: () => request<RemoteShareStatus>('/api/remote/stop', { method: 'POST' }),
  rotateRemoteToken: () => request<RemoteShareStatus>('/api/remote/rotate', { method: 'POST' }),
  setRemoteSafeMode: (safe_mode: boolean) =>
    request<RemoteShareStatus>('/api/remote/safe-mode', {
      method: 'PUT',
      body: JSON.stringify({ safe_mode }),
    }),

  // Friend Client Pack (.mrpack) & Server Resource Pack Auto-Prompt
  previewClientPack: (id: string, clientLoader?: 'fabric' | 'neoforge' | 'forge') => {
    const qs = clientLoader ? `?client_loader=${encodeURIComponent(clientLoader)}` : '';
    return request<ClientPackPreview>(`/api/servers/${id}/client-pack/preview${qs}`);
  },
  exportClientPack: (
    id: string,
    payload: {
      client_loader?: 'fabric' | 'neoforge' | 'forge';
      include_custom_overrides?: boolean;
    }
  ) =>
    request<ClientPackExportResult>(`/api/servers/${id}/client-pack/export`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getResourcePack: (id: string) =>
    request<ResourcePackConfig>(`/api/servers/${id}/resource-pack`),
  inspectResourcePack: (id: string, url: string) =>
    request<ResourcePackInspectResult>(`/api/servers/${id}/resource-pack/inspect`, {
      method: 'POST',
      body: JSON.stringify({ url }),
    }),
  saveResourcePack: (id: string, payload: ResourcePackConfig) =>
    request<ResourcePackConfig>(`/api/servers/${id}/resource-pack`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  // Public / Private Server Dashboard & SKlauncher 4.0 Integration
  getSklauncherStatus: () => request<SklauncherStatus>('/api/sklauncher/status'),
  listPublicServers: () => request<PublicServersResponse>('/api/public-servers'),
  setServerVisibility: (
    id: string,
    payload: {
      visibility: 'private' | 'public';
      description?: string;
      custom_address?: string;
      publish_via?: 'auto' | 'playit' | 'tailscale';
      tailscale_domain?: string;
      tailscale_invite_url?: string;
    }
  ) =>
    request<ServerVisibilityResponse>(`/api/servers/${id}/visibility`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  joinPublicServerSklauncher: (listing: PublicServerListing, launchAfter = true) =>
    request<{ task_id: string }>('/api/public-servers/join-sklauncher', {
      method: 'POST',
      body: JSON.stringify({
        id: listing.id,
        name: listing.name,
        address: listing.address,
        mc_version: listing.mc_version,
        loader: listing.loader,
        loader_version: listing.loader_version || '',
        client_mods: listing.client_mods || [],
        resource_pack: listing.resource_pack || null,
        launch_after: launchAfter,
      }),
    }),
  downloadPublicServerMrpack: async (listing: PublicServerListing) => {
    const res = await fetch('/api/public-servers/download-mrpack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: listing.id,
        name: listing.name,
        address: listing.address,
        mc_version: listing.mc_version,
        loader: listing.loader,
        loader_version: listing.loader_version || '',
        client_mods: listing.client_mods || [],
        resource_pack: listing.resource_pack || null,
        launch_after: false,
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeName =
      listing.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'server';
    a.download = `${safeName}-client.mrpack`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Per-Server Connection Methods (playit.gg / Tailscale) & Tailscale Manager
  updateServerConnectionMethods: (
    id: string,
    payload: {
      playit_enabled?: boolean;
      tailscale_enabled?: boolean;
      tailscale_domain?: string;
      tailscale_invite_url?: string;
      clear_tailscale_invite?: boolean;
    }
  ) =>
    request<{ connection_methods: ServerConnectionMethods; server: ServerRecord }>(
      `/api/servers/${id}/connection-methods`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  getServerTailscaleInvite: (id: string) =>
    request<TailscaleInviteInfo>(`/api/servers/${id}/connection-methods/invite`),
  getTailscaleStatus: () => request<TailscaleStatus>('/api/tailscale/status'),
  installTailscale: () => request<{ task_id: string }>('/api/tailscale/install', { method: 'POST' }),
  loginTailscale: () =>
    request<{
      logged_in: boolean;
      auth_url: string;
      opened_browser: boolean;
      status: TailscaleStatus;
    }>('/api/tailscale/login', { method: 'POST' }),
  openTailscaleInvite: (server_id?: string | null, invite_url?: string | null) =>
    request<{ opened: boolean }>('/api/tailscale/open-invite', {
      method: 'POST',
      body: JSON.stringify({
        server_id: server_id || null,
        invite_url: invite_url || null,
      }),
    }),
  diagnoseTailscale: (domain: string, port: number) =>
    request<TailscaleDiagnoseResult>('/api/tailscale/diagnose', {
      method: 'POST',
      body: JSON.stringify({ domain, port }),
    }),
  autoSetupTailscale: (payload: {
    server_id?: string | null;
    apply_all?: boolean;
    enable_tailscale?: boolean;
  }) =>
    request<{ task_id: string }>('/api/tailscale/auto-setup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  autoFillTailscale: (payload: {
    server_id?: string | null;
    apply_all?: boolean;
    enable_tailscale?: boolean;
  }) =>
    request<{
      ready: boolean;
      domain: string;
      status: TailscaleStatus;
      updated_servers: ServerRecord[];
    }>('/api/tailscale/auto-fill', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  openTailscaleShareConsole: () =>
    request<{ opened: boolean; url: string }>('/api/tailscale/open-share-console', {
      method: 'POST',
    }),

  // 1-Click In-App Self-Updater
  checkAppUpdate: () => request<AppUpdateInfo>('/api/app/update/check'),
  applyAppUpdate: () => request<{ task_id: string }>('/api/app/update/apply', { method: 'POST' }),
};

export function consoleWsUrl(serverId: string): string {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${window.location.host}/ws/servers/${encodeURIComponent(serverId)}/console`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatUptime(seconds: number): string {
  if (!seconds || seconds <= 0) return '0s';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

export function formatCompactNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}
