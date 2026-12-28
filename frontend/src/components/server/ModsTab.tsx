import {
  AlertTriangle,
  ArrowUpCircle,
  Compass,
  FileArchive,
  Loader2,
  Package,
  RefreshCw,
  ScanSearch,
  Search,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, formatBytes } from '../../api';
import type { ModItem, ModUpdateEntry, ServerRecord } from '../../types';
import { LoaderBadge, ModSideBadge, SpringToggle } from '../badges';
import { ConfirmModal } from '../ConfirmModal';
import { FriendClientPackModal } from './FriendClientPackModal';

interface ModsTabProps {
  server: ServerRecord;
  onBrowseForServer: () => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type SideFilter = 'all' | 'server_ready' | 'client_only' | 'server_only';

export function ModsTab({ server, onBrowseForServer, onTasksStarted, onNotify }: ModsTabProps) {
  const [mods, setMods] = useState<ModItem[]>([]);
  const [folder, setFolder] = useState(
    server.loader === 'paper' || server.loader === 'crossplay' ? 'plugins' : 'mods'
  );
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [filteringBulk, setFilteringBulk] = useState(false);
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updatingMods, setUpdatingMods] = useState(false);
  const [availableUpdates, setAvailableUpdates] = useState<ModUpdateEntry[]>([]);
  const [dragActive, setDragActive] = useState(false);
  const [autoFilterUpload, setAutoFilterUpload] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [sideFilter, setSideFilter] = useState<SideFilter>('all');
  const [pendingDelete, setPendingDelete] = useState<ModItem | null>(null);
  const [confirmDeleteClientAll, setConfirmDeleteClientAll] = useState(false);
  const [clientPackOpen, setClientPackOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadMods = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.listMods(server.id);
      setMods(data.items);
      setFolder(data.folder);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [server.id, onNotify]);

  useEffect(() => {
    loadMods();
  }, [loadMods]);

  const handleFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;
    setUploading(true);
    try {
      const res = await api.uploadMods(server.id, files, autoFilterUpload);
      setMods(res.items);
      if (res.modpack_task_ids.length > 0) {
        onTasksStarted();
        onNotify(
          autoFilterUpload
            ? `Installing modpack(s) with automatic client-only mod filtering...`
            : `Installing ${res.modpack_task_ids.length} modpack archive(s)...`,
          'success'
        );
      }
      if (res.auto_disabled_client && res.auto_disabled_client.length > 0) {
        onNotify(
          `Auto-disabled ${res.auto_disabled_client.length} client-only mod(s): ${res.auto_disabled_client.slice(0, 3).join(', ')}`,
          'success'
        );
      } else if (res.uploaded_jars.length > 0) {
        onNotify(`Added ${res.uploaded_jars.length} file(s) to ${folder}/`, 'success');
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleDeepScan = async (autoDisable: boolean) => {
    setScanning(true);
    try {
      const res = await api.scanModSides(server.id, autoDisable);
      setMods(res.items);
      if (res.disabled_now.length > 0) {
        onNotify(
          `Deep scan disabled ${res.disabled_now.length} client-only mod(s) (${res.modrinth_matched} verified via Modrinth)`,
          'success'
        );
      } else if (res.enabled_client_only > 0) {
        onNotify(
          `Found ${res.enabled_client_only} enabled client-only mod(s). Click "Disable all client-only" to prevent crashes.`,
          'error'
        );
      } else {
        onNotify(
          `All ${res.scanned_total} mods scanned (${res.modrinth_matched} matched on Modrinth) — no enabled client-only mods found!`,
          'success'
        );
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleBulkClientAction = async (action: 'disable' | 'delete') => {
    setFilteringBulk(true);
    setConfirmDeleteClientAll(false);
    try {
      const res = await api.filterClientMods(server.id, action);
      setMods(res.items);
      onNotify(
        action === 'delete'
          ? `Deleted ${res.affected_count} client-only mod(s)`
          : `Disabled ${res.affected_count} client-only mod(s) — server is safe to launch`,
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setFilteringBulk(false);
    }
  };

  const handleToggle = async (mod: ModItem) => {
    try {
      const updated = await api.toggleMod(server.id, mod.filename);
      setMods((prev) => prev.map((m) => (m.filename === mod.filename ? updated : m)));
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    const mod = pendingDelete;
    setPendingDelete(null);
    try {
      await api.deleteMod(server.id, mod.filename);
      setMods((prev) => prev.filter((m) => m.filename !== mod.filename));
      onNotify(`Removed ${mod.name}`, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const clientOnlyAll = mods.filter((m) => m.environment === 'client_only');
  const clientOnlyEnabled = clientOnlyAll.filter((m) => m.enabled);
  const serverOnlyAll = mods.filter((m) => m.environment === 'server_only');
  const serverReadyAll = mods.filter((m) => m.environment !== 'client_only');

  const filtered = mods.filter((m) => {
    if (statusFilter === 'enabled' && !m.enabled) return false;
    if (statusFilter === 'disabled' && m.enabled) return false;
    if (sideFilter === 'client_only' && m.environment !== 'client_only') return false;
    if (sideFilter === 'server_only' && m.environment !== 'server_only') return false;
    if (sideFilter === 'server_ready' && m.environment === 'client_only') return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        m.name.toLowerCase().includes(q) ||
        m.display_filename.toLowerCase().includes(q) ||
        (m.mod_id || '').toLowerCase().includes(q) ||
        m.authors.some((a) => a.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const handleCheckModUpdates = async () => {
    setCheckingUpdates(true);
    try {
      const res = await api.checkModUpdates(server.id);
      setAvailableUpdates(res.updates);
      if (res.updates.length > 0) {
        onNotify(`Found ${res.updates.length} Modrinth update(s) for MC ${server.mc_version}`, 'success');
      } else {
        onNotify(`Checked ${res.checked} active file(s) — everything is up to date!`, 'success');
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleApplyModUpdates = async (filenames?: string[]) => {
    setUpdatingMods(true);
    try {
      await api.applyModUpdates(server.id, filenames);
      onTasksStarted();
      onNotify(
        filenames
          ? `Updating ${filenames.length} mod(s) from Modrinth...`
          : `Updating all ${availableUpdates.length} outdated mod(s) from Modrinth...`,
        'success'
      );
      if (filenames) {
        setAvailableUpdates((prev) => prev.filter((u) => !filenames.includes(u.current_filename)));
      } else {
        setAvailableUpdates([]);
      }
      window.setTimeout(loadMods, 3500);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setUpdatingMods(false);
    }
  };

  const updatesByFile = new Map(availableUpdates.map((u) => [u.current_filename, u]));
  const isPluginServer = server.loader === 'paper' || server.loader === 'crossplay';
  const enabledCount = mods.filter((m) => m.enabled).length;
  const contentLabel = isPluginServer ? 'Plugins' : 'Mods';

  return (
    <div className="space-y-4">
      {server.loader === 'vanilla' && (
        <div className="p-3.5 rounded-xl bg-[#292012] border border-[#f59e0b]/35 text-xs text-[#fde68a]">
          This is a <strong>Vanilla</strong> server. Create a <strong>Fabric</strong>, <strong>Forge</strong>, <strong>NeoForge</strong>, or <strong>Paper</strong> server to load custom mods or plugins.
        </div>
      )}

      {/* Client-Only Crash Protection Banner */}
      {clientOnlyEnabled.length > 0 && server.loader !== 'paper' && (
        <div className="rounded-2xl p-4 bg-gradient-to-r from-[#2c1219] via-[#221319] to-[#1a161e] border border-[#f43f5e]/40 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-[#f43f5e]/20 text-[#fb7185] shrink-0">
              <ShieldAlert className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#fecdd3]">
                {clientOnlyEnabled.length} client-only mod{clientOnlyEnabled.length === 1 ? '' : 's'} enabled — may crash the server
              </div>
              <p className="text-xs text-[#d6b3bc] mt-0.5">
                Detected: {clientOnlyEnabled.slice(0, 5).map((m) => m.name).join(', ')}
                {clientOnlyEnabled.length > 5 ? ` +${clientOnlyEnabled.length - 5} more` : ''}.
                Client rendering/HUD mods cannot run on dedicated servers.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={filteringBulk}
              onClick={() => handleBulkClientAction('disable')}
              className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              {filteringBulk ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
              <span>Disable all client-only</span>
            </button>
            <button
              type="button"
              disabled={filteringBulk}
              onClick={() => setConfirmDeleteClientAll(true)}
              className="btn-danger inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          </div>
        </div>
      )}

      {/* Available Mod Updates Banner */}
      {availableUpdates.length > 0 && (
        <div className="rounded-2xl p-4 accent-pill flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs">
            <ArrowUpCircle className="w-4 h-4 shrink-0" />
            <span>
              <strong>{availableUpdates.length}</strong> {contentLabel.toLowerCase()} update
              {availableUpdates.length === 1 ? '' : 's'} available on Modrinth for MC {server.mc_version}.
            </span>
          </div>
          <button
            type="button"
            disabled={updatingMods}
            onClick={() => handleApplyModUpdates()}
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            {updatingMods ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ArrowUpCircle className="w-3.5 h-3.5" />
            )}
            <span>Update All ({availableUpdates.length})</span>
          </button>
        </div>
      )}

      {/* Upload Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          if (e.dataTransfer.files?.length) handleFiles(e.dataTransfer.files);
        }}
        className={`rounded-2xl p-4 border border-dashed transition space-y-3 ${
          dragActive
            ? 'border-[#34d399] bg-[#22c55e]/10'
            : 'border-white/15 bg-white/[0.02] hover:border-white/25'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".jar,.mrpack,.zip"
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) handleFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-white/[0.06] text-[#34d399]">
              {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
            </div>
            <div>
              <div className="text-sm font-bold text-white">
                Drop .jar {contentLabel.toLowerCase()} or .mrpack / .zip modpacks here
              </div>
              <p className="text-xs text-[#8c95a6] mt-0.5">
                Supports custom mods, Modrinth .mrpack, CurseForge ZIPs, and zipped mod folders.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={mods.length === 0}
              onClick={() => setClientPackOpen(true)}
              title="Generate a 1-click .mrpack client modpack & mod list to send to friends"
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5 accent-text" />
              <span>Friend Client Pack</span>
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <FileArchive className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>Upload files</span>
            </button>
            <button
              type="button"
              onClick={onBrowseForServer}
              className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>Browse online</span>
            </button>
          </div>
        </div>

        {server.loader !== 'paper' && (
          <div className="pt-2.5 border-t border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="inline-flex items-center gap-2 text-[#b8c0ce] cursor-pointer">
              <input
                type="checkbox"
                checked={autoFilterUpload}
                onChange={(e) => setAutoFilterUpload(e.target.checked)}
                className="accent-[#22c55e]"
              />
              <span>Auto-filter &amp; disable client-only mods when uploading mods or modpacks</span>
            </label>

            <button
              type="button"
              disabled={scanning || mods.length === 0}
              onClick={() => handleDeepScan(true)}
              title="Verify every .jar SHA1 hash against Modrinth and auto-disable any client-only mods"
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
            >
              {scanning ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#34d399]" />
              ) : (
                <ScanSearch className="w-3.5 h-3.5 text-[#34d399]" />
              )}
              <span>Deep Scan &amp; Filter Client Mods</span>
            </button>
          </div>
        )}
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#5e6678] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${mods.length} ${contentLabel.toLowerCase()}...`}
              className="input-field pl-8 pr-3 py-1.5 w-52 rounded-xl text-xs"
            />
          </div>

          {/* Side Filter Pills */}
          {server.loader !== 'paper' && (
            <div className="inline-flex p-0.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-xs">
              {(
                [
                  { id: 'all', label: `All (${mods.length})` },
                  { id: 'server_ready', label: `Server-ready (${serverReadyAll.length})` },
                  { id: 'server_only', label: `Server-only (${serverOnlyAll.length})` },
                  { id: 'client_only', label: `Client-only (${clientOnlyAll.length})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSideFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
                    sideFilter === tab.id
                      ? tab.id === 'client_only'
                        ? 'bg-[#f43f5e]/20 text-[#fda4af]'
                        : 'bg-white/[0.1] text-white'
                      : 'text-[#8c95a6] hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          )}

          {/* Status Filter Pills */}
          <div className="inline-flex p-0.5 rounded-xl bg-white/[0.03] border border-white/[0.08] text-xs">
            {(['all', 'enabled', 'disabled'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-lg font-medium capitalize transition cursor-pointer ${
                  statusFilter === st ? 'bg-white/[0.1] text-white' : 'text-[#8c95a6] hover:text-white'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-[#8c95a6]">
          <button
            type="button"
            disabled={checkingUpdates || mods.length === 0}
            onClick={handleCheckModUpdates}
            className="btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
          >
            {checkingUpdates ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin accent-text" />
            ) : (
              <ArrowUpCircle className="w-3.5 h-3.5 accent-text" />
            )}
            <span>Check Updates</span>
          </button>
          <span className="font-mono">
            {enabledCount}/{mods.length} active
          </span>
          <button
            type="button"
            onClick={loadMods}
            className="btn-secondary p-1.5 rounded-lg cursor-pointer"
            title="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Mods List */}
      <div className="surface rounded-2xl overflow-hidden">
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-[#8c95a6] text-xs">
            <Loader2 className="w-4 h-4 animate-spin text-[#34d399]" />
            <span>Inspecting {folder}/ manifests...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center">
            <Package className="w-7 h-7 text-[#4a5263] mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#c5ccd9]">
              {mods.length === 0 ? `No ${contentLabel.toLowerCase()} installed` : 'No matching mods'}
            </p>
            <p className="text-xs text-[#6c7589] mt-1">
              {mods.length === 0
                ? 'Drop .jar files or a modpack above, or browse Modrinth & CurseForge.'
                : 'Try switching your side or status filter.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/[0.06]">
            {filtered.map((mod) => {
              const isRisky = mod.enabled && mod.environment === 'client_only';
              return (
                <div
                  key={mod.filename}
                  className={`px-4 py-3.5 flex items-center justify-between gap-4 hover:bg-white/[0.025] transition ${
                    !mod.enabled ? 'opacity-55' : ''
                  } ${isRisky ? 'bg-[#f43f5e]/[0.05]' : ''}`}
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {isRisky && (
                        <AlertTriangle
                          className="w-3.5 h-3.5 text-[#fb7185] shrink-0"
                          aria-label="Client-only mod enabled"
                        />
                      )}
                      <span className="text-sm font-semibold text-white truncate">{mod.name}</span>
                      <span className="text-[11px] font-mono text-[#98a2b3]">v{mod.version}</span>
                      {mod.loader !== 'unknown' && <LoaderBadge loader={mod.loader} />}
                      <ModSideBadge
                        environment={mod.environment}
                        reason={mod.environment_reason}
                      />
                      {!mod.enabled && (
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded-md bg-white/[0.06] text-[#8c95a6]">
                          Disabled
                        </span>
                      )}
                    </div>
                    {mod.description && (
                      <p className="text-xs text-[#8c95a6] mt-0.5 line-clamp-1">{mod.description}</p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#6c7589] font-mono">
                      <span>{mod.display_filename}</span>
                      <span>·</span>
                      <span>{formatBytes(mod.size_bytes)}</span>
                      {mod.environment_reason && mod.environment === 'client_only' && (
                        <>
                          <span>·</span>
                          <span className="font-sans text-[#fda4af]/85">{mod.environment_reason}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    {updatesByFile.has(mod.filename) && (
                      <button
                        type="button"
                        disabled={updatingMods}
                        onClick={() => handleApplyModUpdates([mod.filename])}
                        className="btn-primary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer"
                      >
                        <ArrowUpCircle className="w-3 h-3" />
                        <span>→ {updatesByFile.get(mod.filename)?.latest_version}</span>
                      </button>
                    )}
                    <SpringToggle
                      checked={mod.enabled}
                      onChange={() => handleToggle(mod)}
                      title={mod.enabled ? 'Disable mod' : 'Enable mod'}
                    />
                    <button
                      type="button"
                      onClick={() => setPendingDelete(mod)}
                      title="Delete"
                      className="p-1.5 rounded-lg text-[#737c8e] hover:text-[#fda4af] hover:bg-[#f43f5e]/12 transition cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title={`Remove "${pendingDelete?.name || ''}"?`}
        description={`This deletes ${pendingDelete?.display_filename || 'this file'} from ${folder}/.`}
        confirmLabel="Remove"
        tone="danger"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmModal
        open={confirmDeleteClientAll}
        title={`Delete ${clientOnlyAll.length} client-only mod(s)?`}
        description="This permanently removes all detected client-only .jar files from mods/. You can also choose Disable instead to keep them archived as .jar.disabled."
        confirmLabel="Delete all client-only"
        tone="danger"
        onConfirm={() => handleBulkClientAction('delete')}
        onCancel={() => setConfirmDeleteClientAll(false)}
      />

      <FriendClientPackModal
        open={clientPackOpen}
        server={server}
        onClose={() => setClientPackOpen(false)}
        onNotify={onNotify}
      />
    </div>
  );
}
