import { motion } from 'framer-motion';
import {
  Archive,
  Check,
  Copy,
  Download,
  FolderInput,
  Globe,
  LayoutGrid,
  Link2,
  List,
  Loader2,
  Network,
  Package,
  Play,
  Plus,
  Search,
  Square,
  Upload,
} from 'lucide-react';
import { useState } from 'react';
import { api, formatUptime } from '../api';
import type { PlayitStatus, ServerRecord } from '../types';
import { CustomSelect } from './CustomSelect';
import { EngineEmblem } from './EngineArt';
import {
  TailscaleJoinWizardModal,
  type TailscaleJoinTarget,
} from './TailscaleJoinWizardModal';
import { CopyAddressChip, LoaderBadge, StatusPill } from './badges';

interface LibraryViewProps {
  servers: ServerRecord[];
  playitStatus?: PlayitStatus | null;
  onSelectServer: (id: string) => void;
  onServerUpdated?: (srv: ServerRecord) => void;
  onOpenCreate: (importModpack?: boolean) => void;
  onOpenImportServer: () => void;
  onOpenExportServer: (server: ServerRecord) => void;
  onOpenPlayit?: () => void;
  onStartServer: (id: string) => void;
  onStopServer: (id: string) => void;
  onTasksStarted?: () => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}

export function LibraryView({
  servers,
  playitStatus,
  onSelectServer,
  onServerUpdated,
  onOpenCreate,
  onOpenImportServer,
  onOpenExportServer,
  onOpenPlayit,
  onStartServer,
  onStopServer,
  onTasksStarted,
  onNotify,
}: LibraryViewProps) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'name' | 'running'>('recent');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [tsWizardTarget, setTsWizardTarget] = useState<TailscaleJoinTarget | null>(null);

  const notify = (msg: string, type: 'success' | 'error' = 'success') => {
    onNotify?.(msg, type);
  };

  const getPlayitAddressFor = (srv: ServerRecord): string => {
    if (playitStatus?.running) {
      const matched =
        playitStatus.tunnels.find((t) => !t.is_disabled && t.local_port === srv.port) ||
        playitStatus.tunnels.find((t) => !t.is_disabled);
      if (matched?.display_address) return matched.display_address;
    }
    return srv.public_address || '';
  };

  const copyAddr = (key: string, text: string, label: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    notify(`Copied ${label}: ${text}`, 'success');
    window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1800);
  };

  const toggleMethod = async (
    srv: ServerRecord,
    method: 'playit' | 'tailscale',
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    const cm = srv.connection_methods;
    const curPlayit = cm?.playit_enabled ?? true;
    const curTs = cm?.tailscale_enabled ?? false;
    const key = `${srv.id}-${method}`;
    setBusyKey(key);
    try {
      const payload =
        method === 'playit' ? { playit_enabled: !curPlayit } : { tailscale_enabled: !curTs };
      const res = await api.updateServerConnectionMethods(srv.id, payload);
      onServerUpdated?.(res.server);
      const turnedOn = method === 'playit' ? !curPlayit : !curTs;
      notify(
        `${method === 'playit' ? 'playit.gg' : 'Tailscale'} ${
          turnedOn ? 'enabled' : 'disabled'
        } for "${srv.name}"`,
        'success'
      );
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setBusyKey(null);
    }
  };

  const openTailscaleWizard = (srv: ServerRecord, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const cm = srv.connection_methods;
    setTsWizardTarget({
      serverId: srv.id,
      serverName: srv.name,
      port: srv.port,
      playitEnabled: cm?.playit_enabled ?? true,
      playitAddress: getPlayitAddressFor(srv),
      tailscaleDomain: cm?.tailscale_domain || '',
      tailscaleAddress: cm?.tailscale_address || '',
      hasInvite: Boolean(cm?.has_tailscale_invite),
      invitePossiblyExpired: Boolean(cm?.tailscale_invite_possibly_expired),
    });
  };

  const filtered = servers
    .filter((s) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        s.name.toLowerCase().includes(q) ||
        s.loader.toLowerCase().includes(q) ||
        s.mc_version.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'running') {
        const aRun = a.runtime.status === 'running' ? 0 : 1;
        const bRun = b.runtime.status === 'running' ? 0 : 1;
        return aRun - bRun;
      }
      return b.created_at.localeCompare(a.created_at);
    });

  return (
    <div className="w-full space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Library
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Manage your Minecraft server instances and per-server playit.gg / Tailscale connection methods
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenImportServer}
            className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Import</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenCreate(false)}
            className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" />
            <span>New Server</span>
          </button>
        </div>
      </div>

      {/* Full-width Search Bar */}
      <div className="relative">
        <Search
          className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2"
          aria-hidden="true"
        />
        <label htmlFor="library-search-input" className="visually-hidden">
          Search servers by name, loader, or version
        </label>
        <input
          id="library-search-input"
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search servers by name, loader, or version..."
          className="input-field w-full pl-10 pr-4 py-2.5 rounded-xl text-sm"
        />
      </div>

      {/* Count + Sort + Grid/List Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-semibold text-[var(--text-primary)]">
          Servers{' '}
          <span className="text-[var(--text-muted)] font-normal">({filtered.length} found)</span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onOpenCreate(true)}
            className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
            <span>From Modpack</span>
          </button>

          <CustomSelect
            value={sortBy}
            onChange={(v) => setSortBy(v as 'recent' | 'name' | 'running')}
            ariaLabel="Sort servers"
            options={[
              { value: 'recent', label: 'Recently Created' },
              { value: 'running', label: 'Running First' },
              { value: 'name', label: 'Name (A–Z)' },
            ]}
            className="px-3 py-1.5 rounded-lg text-xs min-w-[148px]"
          />

          <div
            role="group"
            aria-label="Server library layout"
            className="inline-flex p-0.5 rounded-lg bg-[var(--bg-chip)] border border-[var(--border-subtle)]"
          >
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              aria-pressed={viewMode === 'grid'}
              className={`p-1.5 rounded-md cursor-pointer ${
                viewMode === 'grid'
                  ? 'accent-pill'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              aria-pressed={viewMode === 'list'}
              className={`p-1.5 rounded-md cursor-pointer ${
                viewMode === 'list'
                  ? 'accent-pill'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <List className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* Empty State or Server Grid/List */}
      {filtered.length === 0 ? (
        <div className="surface rounded-2xl py-16 px-6 text-center space-y-3">
          <Archive className="w-9 h-9 text-[var(--text-muted)] mx-auto" aria-hidden="true" />
          <div className="font-display text-base font-bold text-[var(--text-primary)]">
            {servers.length === 0 ? 'No servers in your library yet' : 'No matching servers'}
          </div>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            Create a brand new Vanilla, Fabric, Forge, NeoForge, or Paper server, or import an existing folder from your PC.
          </p>
          <div className="pt-2 flex items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => onOpenCreate(false)}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              New Server
            </button>
            <button
              type="button"
              onClick={onOpenImportServer}
              className="btn-secondary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
              Import Existing
            </button>
          </div>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((srv, idx) => {
            const isLive = srv.runtime.status === 'running' || srv.runtime.status === 'starting';
            const isInstalling = srv.install_status === 'installing';
            const cm = srv.connection_methods;
            const playitOn = cm?.playit_enabled ?? true;
            const tsOn = cm?.tailscale_enabled ?? false;
            const playitAddr = getPlayitAddressFor(srv);
            const tsAddr = cm?.tailscale_address || '';

            return (
              <motion.div
                key={srv.id}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: idx * 0.04 }}
                onClick={() => onSelectServer(srv.id)}
                className="surface-interactive rounded-2xl p-4 flex flex-col justify-between gap-4 cursor-pointer"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <EngineEmblem loader={srv.loader} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <h3 className="font-display text-[15px] font-bold text-[var(--text-primary)] truncate">
                            {srv.name}
                          </h3>
                          {srv.linked && (
                            <span title={`Linked: ${srv.path}`} className="text-[var(--text-muted)]">
                              <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                          {isLive
                            ? `Up ${formatUptime(srv.runtime.uptime_seconds)}`
                            : `${(srv.max_ram_mb / 1024).toFixed(1)} GB · Java ${srv.required_java}`}
                        </div>
                      </div>
                    </div>
                    <StatusPill status={srv.runtime.status} installStatus={srv.install_status} />
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <LoaderBadge loader={srv.loader} />
                    {srv.crossplay?.enabled && srv.loader !== 'crossplay' && (
                      <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-teal-500/15 text-teal-300 border border-teal-400/30">
                        + Bedrock
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-[var(--bg-chip)] text-[var(--text-primary)] border border-[var(--border-subtle)]">
                      {srv.mc_version}
                    </span>
                    <CopyAddressChip port={srv.port} />
                  </div>

                  {/* Owner Per-Server Connection Toggles (playit.gg & Tailscale independently!) */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="p-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        Player Connections
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyKey === `${srv.id}-playit`}
                          aria-pressed={playitOn}
                          onClick={(e) => toggleMethod(srv, 'playit', e)}
                          title="Toggle playit.gg for this server"
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                            playitOn
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                              : 'bg-[var(--bg-chip)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {busyKey === `${srv.id}-playit` ? (
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <Globe className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>playit.gg</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === `${srv.id}-tailscale`}
                          aria-pressed={tsOn}
                          onClick={(e) => toggleMethod(srv, 'tailscale', e)}
                          title="Toggle optional Tailscale for this server"
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                            tsOn
                              ? 'accent-pill'
                              : 'bg-[var(--bg-chip)] text-[var(--text-muted)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          {busyKey === `${srv.id}-tailscale` ? (
                            <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          ) : (
                            <Network className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>Tailscale</span>
                        </button>
                      </div>
                    </div>

                    {/* Player-Facing Join Rows (Side-by-Side / Separate — never overwrite each other!) */}
                    <div className="space-y-1.5">
                      {playitOn && (
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <Globe className="w-3 h-3 text-emerald-400 shrink-0" aria-hidden="true" />
                            {playitAddr ? (
                              <code className="font-mono text-[var(--text-primary)] truncate">
                                {playitAddr}
                              </code>
                            ) : (
                              <span className="text-[var(--text-muted)] truncate">
                                playit.gg (recommended default)
                              </span>
                            )}
                          </span>
                          {playitAddr ? (
                            <button
                              type="button"
                              onClick={() => copyAddr(`${srv.id}-p`, playitAddr, 'playit.gg address')}
                              className="text-emerald-300 hover:underline font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                            >
                              {copiedKey === `${srv.id}-p` ? (
                                <Check className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <Copy className="w-3 h-3" aria-hidden="true" />
                              )}
                              <span>{copiedKey === `${srv.id}-p` ? 'Copied' : 'Copy'}</span>
                            </button>
                          ) : (
                            onOpenPlayit && (
                              <button
                                type="button"
                                onClick={() => onOpenPlayit()}
                                className="accent-text hover:underline font-semibold shrink-0 cursor-pointer"
                              >
                                Start Tunnel
                              </button>
                            )
                          )}
                        </div>
                      )}

                      {tsOn && (
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <Network className="w-3 h-3 accent-text shrink-0" aria-hidden="true" />
                            {tsAddr ? (
                              <code className="font-mono text-[var(--text-primary)] truncate">
                                {tsAddr}
                              </code>
                            ) : (
                              <span className="text-amber-300 truncate">
                                Tailscale (.ts.net not set)
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => openTailscaleWizard(srv, e)}
                            className="accent-text hover:underline font-semibold shrink-0 cursor-pointer"
                          >
                            Connect via Tailscale
                          </button>
                        </div>
                      )}

                      {!playitOn && !tsOn && (
                        <div className="text-[11px] text-[var(--text-muted)]">
                          Local only (<code className="font-mono">localhost:{srv.port}</code>)
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-[var(--text-muted)] inline-flex items-center gap-1">
                    <Package className="w-3 h-3" aria-hidden="true" />
                    {srv.mod_count}{' '}
                    {srv.loader === 'paper' || srv.loader === 'crossplay' ? 'plugins' : 'mods'}
                  </span>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={`Export ${srv.name}`}
                      title="Export server"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenExportServer(srv);
                      }}
                      className="btn-secondary p-1.5 rounded-lg cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    {isLive ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onStopServer(srv.id);
                        }}
                        className="btn-danger inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                      >
                        <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                        Stop
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isInstalling}
                        onClick={(e) => {
                          e.stopPropagation();
                          onStartServer(srv.id);
                        }}
                        className="btn-primary inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                      >
                        <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                        Start
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </div>
      ) : (
        <div className="surface rounded-2xl divide-y divide-[var(--border-subtle)] overflow-hidden">
          {filtered.map((srv) => {
            const isLive = srv.runtime.status === 'running' || srv.runtime.status === 'starting';
            const cm = srv.connection_methods;
            const playitOn = cm?.playit_enabled ?? true;
            const tsOn = cm?.tailscale_enabled ?? false;
            return (
              <div
                key={srv.id}
                onClick={() => onSelectServer(srv.id)}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[var(--bg-hover)] transition cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <EngineEmblem loader={srv.loader} size="sm" />
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                      {srv.name}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)]">
                      {srv.loader} {srv.mc_version} · :{srv.port} · {srv.mod_count} mods
                      {playitOn ? ' · playit.gg' : ''}
                      {tsOn ? ` · Tailscale (${cm?.tailscale_domain || 'setup'})` : ''}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {tsOn && (
                    <button
                      type="button"
                      onClick={(e) => openTailscaleWizard(srv, e)}
                      className="btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      Connect via Tailscale
                    </button>
                  )}
                  <StatusPill status={srv.runtime.status} installStatus={srv.install_status} />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      isLive ? onStopServer(srv.id) : onStartServer(srv.id);
                    }}
                    className={`${
                      isLive ? 'btn-danger' : 'btn-primary'
                    } px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer`}
                  >
                    {isLive ? 'Stop' : 'Start'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Guided 5-Step Tailscale Join Modal */}
      <TailscaleJoinWizardModal
        target={tsWizardTarget}
        onClose={() => setTsWizardTarget(null)}
        onSwitchToPlayit={(addr) => {
          if (addr) {
            copyAddr('switch-playit', addr, 'playit.gg address');
          } else {
            onOpenPlayit?.();
          }
        }}
        onServerUpdated={onServerUpdated}
        onTasksStarted={() => onTasksStarted?.()}
        onNotify={notify}
      />
    </div>
  );
}
