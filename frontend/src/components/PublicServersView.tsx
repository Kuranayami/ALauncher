import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  Lock,
  Network,
  Package,
  Play,
  Radio,
  RefreshCw,
  Search,
  Server,
  Settings,
  Smartphone,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type {
  LoaderType,
  PlayitStatus,
  PublicServerListing,
  ServerRecord,
  SklauncherStatus,
} from '../types';
import { EngineEmblem } from './EngineArt';
import { ModalShell } from './ModalShell';
import {
  TailscaleJoinWizardModal,
  type TailscaleJoinTarget,
} from './TailscaleJoinWizardModal';

interface PublicServersViewProps {
  servers: ServerRecord[];
  playitStatus: PlayitStatus | null;
  onServerUpdated: (srv: ServerRecord) => void;
  onPlayitStatusChange: (st: PlayitStatus) => void;
  onOpenPlayit: () => void;
  onOpenSettings: () => void;
  onSelectServer: (id: string) => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type FilterMode = 'all' | 'online' | 'crossplay' | 'modded';

export function PublicServersView({
  servers,
  playitStatus,
  onServerUpdated,
  onPlayitStatusChange,
  onOpenPlayit,
  onOpenSettings,
  onSelectServer,
  onTasksStarted,
  onNotify,
}: PublicServersViewProps) {
  const [publicServers, setPublicServers] = useState<PublicServerListing[]>([]);
  const [skStatus, setSkStatus] = useState<SklauncherStatus | null>(null);
  const [registryConfigured, setRegistryConfigured] = useState(false);
  const [registryUrl, setRegistryUrl] = useState('');
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<FilterMode>('all');

  // Toggling Private / Public state
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [playitPromptServer, setPlayitPromptServer] = useState<ServerRecord | null>(null);
  const [startingPlayit, setStartingPlayit] = useState(false);
  const [customAddrInput, setCustomAddrInput] = useState('');
  const [tsPromptDomain, setTsPromptDomain] = useState('');
  const [tsPromptInvite, setTsPromptInvite] = useState('');
  const [tsPromptStatus, setTsPromptStatus] = useState<{
    installed: boolean;
    logged_in: boolean;
    self_dns_name: string;
  } | null>(null);
  const [autoSettingUpTs, setAutoSettingUpTs] = useState(false);

  // Join Server modal state
  const [joinTarget, setJoinTarget] = useState<PublicServerListing | null>(null);
  const [tsWizardTarget, setTsWizardTarget] = useState<TailscaleJoinTarget | null>(null);
  const [joiningSk, setJoiningSk] = useState(false);
  const [downloadingPack, setDownloadingPack] = useState(false);
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);

  const loadDirectory = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api.listPublicServers();
      setPublicServers(res.servers || []);
      setSkStatus(res.sklauncher || null);
      setRegistryConfigured(Boolean(res.registry_configured));
      setRegistryUrl(res.registry_url || '');
      setRemoteError(res.remote_error || null);
    } catch (err) {
      if (!silent) onNotify((err as Error).message, 'error');
    } finally {
      if (!silent) setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadDirectory();
    const timer = window.setInterval(() => loadDirectory(true), 15000);
    return () => window.clearInterval(timer);
  }, [loadDirectory]);

  const handleCopyAddress = async (address: string) => {
    try {
      await navigator.clipboard.writeText(address);
      setCopiedAddr(address);
      onNotify(`Copied Minecraft server address: ${address}`, 'success');
      window.setTimeout(() => setCopiedAddr((cur) => (cur === address ? null : cur)), 2500);
    } catch {
      onNotify(`Server address: ${address}`, 'success');
    }
  };

  const handleToggleVisibility = async (
    srv: ServerRecord,
    nextVisibility: 'private' | 'public',
    opts?: {
      customAddress?: string;
      publishVia?: 'auto' | 'playit' | 'tailscale';
      tailscaleDomain?: string;
      tailscaleInviteUrl?: string;
    }
  ) => {
    setTogglingId(srv.id);
    try {
      const res = await api.setServerVisibility(srv.id, {
        visibility: nextVisibility,
        custom_address: opts?.customAddress || undefined,
        publish_via: opts?.publishVia || 'auto',
        tailscale_domain: opts?.tailscaleDomain || undefined,
        tailscale_invite_url: opts?.tailscaleInviteUrl || undefined,
      });

      if (res.needs_playit || res.needs_tunnel) {
        // Ask owner to pick playit.gg OR Tailscale to go public!
        setPlayitPromptServer(srv);
        setCustomAddrInput(
          srv.public_address && !srv.public_address.includes('.ts.net') ? srv.public_address : ''
        );
        const detectedDns =
          srv.connection_methods?.tailscale_domain || res.tailscale_self_dns_name || '';
        setTsPromptDomain(detectedDns);
        setTsPromptInvite('');
        setTsPromptStatus({
          installed: Boolean(res.tailscale_installed),
          logged_in: Boolean(res.tailscale_logged_in),
          self_dns_name: String(res.tailscale_self_dns_name || ''),
        });
        return;
      }

      if (res.server) onServerUpdated(res.server);
      setPlayitPromptServer(null);
      await loadDirectory(true);

      if (nextVisibility === 'public') {
        const addr = res.listing?.address || srv.public_address || '';
        if (res.published_remote) {
          onNotify(`"${srv.name}" is now PUBLIC on the global directory (${addr})!`, 'success');
        } else {
          onNotify(
            `"${srv.name}" is now PUBLIC locally (${addr}). Add your Cloudflare Worker URL in Settings to share worldwide.`,
            'success'
          );
        }
      } else {
        onNotify(`"${srv.name}" is now Private.`, 'success');
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleAutoSetupTailscaleFromPrompt = async () => {
    if (!playitPromptServer) return;
    setAutoSettingUpTs(true);
    try {
      const st = await api.getTailscaleStatus();
      if (st.installed && st.logged_in && st.self_dns_name) {
        setTsPromptDomain(st.self_dns_name);
        setTsPromptStatus({
          installed: true,
          logged_in: true,
          self_dns_name: st.self_dns_name,
        });
        onNotify(`Detected Tailscale domain: ${st.self_dns_name}`, 'success');
        return;
      }
      await api.autoSetupTailscale({
        server_id: playitPromptServer.id,
        apply_all: false,
        enable_tailscale: true,
      });
      onTasksStarted();
      onNotify(
        st.installed
          ? 'Opened browser for Tailscale sign-in — click Refresh below once signed in.'
          : 'Downloading official Tailscale client (approve the 1-time UAC prompt) and signing in...',
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setAutoSettingUpTs(false);
    }
  };

  const handleStartPlayitFromPrompt = async () => {
    setStartingPlayit(true);
    try {
      const st = await api.startPlayit();
      onPlayitStatusChange(st);
      if (st.phase === 'waiting_for_secret' || !st.installed) {
        onNotify('Opening Multiplayer tab so you can finish pairing playit.gg...', 'success');
        setPlayitPromptServer(null);
        onOpenPlayit();
      } else if (st.tunnels?.some((t) => !t.is_disabled && t.display_address)) {
        onNotify('playit.gg tunnel is live! Publishing your server now...', 'success');
        if (playitPromptServer) {
          await handleToggleVisibility(playitPromptServer, 'public');
        }
      } else {
        onNotify('playit.gg is starting — open Multiplayer to view or claim your tunnel address.', 'success');
        setPlayitPromptServer(null);
        onOpenPlayit();
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setStartingPlayit(false);
    }
  };

  const handleJoinSklauncher = async (listing: PublicServerListing) => {
    setJoiningSk(true);
    try {
      await api.joinPublicServerSklauncher(listing, true);
      onTasksStarted();
      onNotify(
        `Setting up "${listing.name}" in SKlauncher 4.0 (installing ${listing.mod_count} mods${
          listing.resource_pack ? ' + resource pack' : ''
        } & adding ${listing.address})...`,
        'success'
      );
      setJoinTarget(null);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setJoiningSk(false);
    }
  };

  const handleDownloadMrpack = async (listing: PublicServerListing) => {
    setDownloadingPack(true);
    try {
      await api.downloadPublicServerMrpack(listing);
      onNotify(`Downloaded ${listing.name} client .mrpack!`, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setDownloadingPack(false);
    }
  };

  const filteredPublic = publicServers.filter((srv) => {
    if (filterMode === 'online' && !srv.online) return false;
    if (filterMode === 'crossplay' && !srv.crossplay) return false;
    if (filterMode === 'modded' && srv.mod_count === 0) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      srv.name.toLowerCase().includes(q) ||
      srv.motd.toLowerCase().includes(q) ||
      srv.address.toLowerCase().includes(q) ||
      srv.loader.toLowerCase().includes(q) ||
      srv.mc_version.toLowerCase().includes(q)
    );
  });

  const playitOnline = Boolean(playitStatus?.running && playitStatus?.phase === 'running');
  const liveTunnelAddr = playitStatus?.tunnels?.find((t) => !t.is_disabled && t.display_address)?.display_address || '';

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Public Server Dashboard
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
            Toggle your servers between Private and Public via playit.gg, or join community servers with 1-click SKlauncher mod auto-install.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* SKlauncher Detection Status Pill */}
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border ${
              skStatus?.installed
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)]'
            }`}
          >
            {skStatus?.installed ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>SKlauncher 4.0 Connected</span>
              </>
            ) : (
              <>
                <Globe className="w-3.5 h-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                <span>Manual IP Copy Ready</span>
              </>
            )}
          </span>

          <button
            type="button"
            onClick={() => loadDirectory()}
            aria-label="Refresh public servers"
            className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Registry Connection Notice (if Cloudflare Worker URL isn't configured yet) */}
      {!registryConfigured && (
        <div className="surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3 text-xs text-[var(--text-secondary)] max-w-3xl">
            <Radio className="w-4 h-4 accent-text shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <strong className="text-[var(--text-primary)] block">
                Local Showcase Mode — Connect your free Cloudflare Worker to share worldwide
              </strong>
              <span>
                Servers toggled to Public show up immediately here. To let every ALauncher user and{' '}
                <a
                  href="https://kuralauncher.ai.studio/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="accent-text underline"
                >
                  kuralauncher.ai.studio
                </a>{' '}
                see each other&apos;s live public servers, deploy <code className="font-mono">directory-worker/</code> and paste its URL in Settings.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSettings}
            className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold shrink-0 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
            <span>Configure Directory URL</span>
          </button>
        </div>
      )}

      {registryConfigured && (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="text-[var(--text-primary)] inline-flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
            <span>
              Connected to Global Directory:{' '}
              <code className="font-mono text-emerald-300">{registryUrl}</code>
            </span>
          </span>
          {remoteError && (
            <span className="text-amber-300 font-medium">Sync warning: {remoteError}</span>
          )}
        </div>
      )}

      {/* Section 1: Your Servers — Private / Public Visibility Controls */}
      <section aria-labelledby="your-visibility-heading" className="surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="your-visibility-heading"
              className="font-display text-base font-bold text-[var(--text-primary)]"
            >
              Your Servers — Visibility
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Choose which of your servers are Private (invite-only) or Public (listed for everyone with 1-click Join).
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenPlayit}
            className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
            <span>{playitOnline ? `playit.gg Live (${liveTunnelAddr})` : 'Open playit.gg Tunnel'}</span>
          </button>
        </div>

        {servers.length === 0 ? (
          <div className="p-5 rounded-xl border border-dashed border-[var(--border-subtle)] text-center text-xs text-[var(--text-muted)]">
            You haven&apos;t created or imported any local servers yet. Create a server from the sidebar to publish it here.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {servers.map((srv) => {
              const isPublic = srv.visibility === 'public';
              const isBusy = togglingId === srv.id;
              const isLive = srv.runtime.status === 'running' || srv.runtime.status === 'starting';
              return (
                <div
                  key={srv.id}
                  className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3"
                >
                  <div
                    onClick={() => onSelectServer(srv.id)}
                    className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                  >
                    <EngineEmblem loader={srv.loader} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                          {srv.name}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                            isLive
                              ? 'bg-emerald-500/18 text-emerald-300 border border-emerald-500/35'
                              : 'bg-[var(--bg-input)] text-[var(--text-muted)] border border-[var(--border-subtle)]'
                          }`}
                        >
                          {isLive ? 'Online' : 'Offline'}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)] truncate mt-0.5">
                        {srv.loader} · MC {srv.mc_version}
                        {isPublic && srv.public_address ? ` · ${srv.public_address}` : ''}
                      </div>
                    </div>
                  </div>

                  {/* Private / Public Segmented Toggle */}
                  <div
                    role="group"
                    aria-label={`Visibility for ${srv.name}`}
                    className="inline-flex p-0.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] shrink-0"
                  >
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={!isPublic}
                      onClick={() => isPublic && handleToggleVisibility(srv, 'private')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        !isPublic
                          ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Lock className="w-3 h-3" aria-hidden="true" />
                      <span>Private</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-pressed={isPublic}
                      onClick={() => !isPublic && handleToggleVisibility(srv, 'public')}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        isPublic
                          ? 'accent-pill'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {isBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <Globe className="w-3 h-3" aria-hidden="true" />
                      )}
                      <span>Public</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Live Public Servers Directory */}
      <section aria-labelledby="public-directory-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2
              id="public-directory-heading"
              className="font-display text-base font-bold text-[var(--text-primary)]"
            >
              Live Public Servers
            </h2>
            <span className="px-2 py-0.5 rounded-full text-xs font-mono accent-pill">
              {filteredPublic.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px]">
              <Search
                className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <label htmlFor="public-servers-search" className="visually-hidden">
                Search public servers
              </label>
              <input
                id="public-servers-search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search public servers..."
                className="input-field w-full pl-9 pr-3 py-1.5 rounded-xl text-xs"
              />
            </div>

            <div role="group" aria-label="Filter public servers" className="flex items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'online', label: 'Online' },
                  { id: 'crossplay', label: 'Crossplay' },
                  { id: 'modded', label: 'Modded' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={filterMode === f.id}
                  onClick={() => setFilterMode(f.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                    filterMode === f.id
                      ? 'accent-pill'
                      : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[0, 1, 2].map((n) => (
              <div key={n} className="h-[210px] rounded-2xl surface animate-pulse" />
            ))}
          </div>
        ) : filteredPublic.length === 0 ? (
          <div className="surface rounded-2xl py-14 px-6 text-center space-y-2.5">
            <Server className="w-8 h-8 text-[var(--text-muted)] mx-auto" aria-hidden="true" />
            <div className="font-display text-base font-bold text-[var(--text-primary)]">
              No public servers live right now
            </div>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              Toggle one of your servers to <strong>Public</strong> above (with playit.gg open) to publish it for friends and players to join in 1 click!
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredPublic.map((srv, idx) => {
              const safeLoader = (['vanilla', 'fabric', 'forge', 'neoforge', 'paper', 'crossplay'].includes(
                srv.loader
              )
                ? srv.loader
                : 'vanilla') as LoaderType;
              const isCopied = copiedAddr === srv.address;
              return (
                <motion.article
                  key={srv.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(idx * 0.03, 0.2) }}
                  className="surface-interactive rounded-2xl p-4 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <EngineEmblem loader={safeLoader} size="md" />
                        <div className="min-w-0">
                          <h3 className="font-display text-sm font-bold text-[var(--text-primary)] truncate">
                            {srv.name}
                          </h3>
                          <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5">
                            {srv.loader.toUpperCase()} · MC {srv.mc_version}
                          </div>
                        </div>
                      </div>

                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 border ${
                          srv.online
                            ? 'bg-emerald-500/18 text-emerald-300 border-emerald-500/35'
                            : 'bg-[var(--bg-chip)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                        }`}
                      >
                        {srv.online ? 'Online' : 'Standby'}
                      </span>
                    </div>

                    <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed min-h-[34px]">
                      {srv.motd}
                    </p>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--bg-chip)] text-[var(--text-primary)] border border-[var(--border-subtle)] font-mono">
                        <Users className="w-3 h-3 accent-text" aria-hidden="true" />
                        {srv.online_players}/{srv.max_players}
                      </span>
                      {srv.mod_count > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md accent-pill font-mono">
                          <Package className="w-3 h-3" aria-hidden="true" />
                          {srv.mod_count} mods
                        </span>
                      )}
                      {srv.resource_pack && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 border border-sky-500/35 font-semibold">
                          <Layers className="w-3 h-3" aria-hidden="true" />
                          Resource Pack
                        </span>
                      )}
                      {srv.crossplay && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-500/15 text-teal-300 border border-teal-500/35 font-semibold">
                          <Smartphone className="w-3 h-3" aria-hidden="true" />
                          Bedrock + Java
                        </span>
                      )}
                    </div>

                    {/* Player-Facing Addresses: Show playit.gg when enabled, Tailscale separately when enabled */}
                    <div className="space-y-1.5">
                      {(srv.playit_enabled ?? true) && (srv.playit_address || srv.address) && (
                        <div className="px-3 py-2 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                            <code className="text-xs font-mono text-[var(--text-primary)] truncate">
                              {srv.playit_address || srv.address}
                            </code>
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopyAddress(srv.playit_address || srv.address)}
                            aria-label={`Copy playit.gg address ${srv.playit_address || srv.address}`}
                            className="text-[var(--text-muted)] hover:text-[var(--text-primary)] p-1 rounded-md cursor-pointer shrink-0"
                          >
                            {isCopied ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      )}

                      {srv.tailscale_enabled && (
                        <div className="px-3 py-2 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <Network className="w-3.5 h-3.5 accent-text shrink-0" aria-hidden="true" />
                            <code className="text-xs font-mono text-[var(--text-primary)] truncate">
                              {srv.tailscale_address || 'Tailscale (.ts.net)'}
                            </code>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const localMatch = servers.find((s) => s.id === srv.local_server_id);
                              const portVal =
                                localMatch?.port ||
                                Number((srv.tailscale_address || '').split(':')[1]) ||
                                25565;
                              setTsWizardTarget({
                                serverId: srv.local_server_id || srv.id,
                                serverName: srv.name,
                                port: portVal,
                                playitEnabled: srv.playit_enabled ?? true,
                                playitAddress: srv.playit_address || srv.address,
                                tailscaleDomain:
                                  srv.tailscale_domain ||
                                  (srv.tailscale_address || '').split(':')[0] ||
                                  '',
                                tailscaleAddress: srv.tailscale_address || '',
                                hasInvite: Boolean(
                                  srv.tailscale_invite_url ||
                                    srv.has_tailscale_invite ||
                                    localMatch?.connection_methods?.has_tailscale_invite
                                ),
                                inviteUrl: srv.tailscale_invite_url || '',
                                invitePossiblyExpired: Boolean(
                                  localMatch?.connection_methods?.tailscale_invite_possibly_expired
                                ),
                                publicListing: srv,
                              });
                            }}
                            className="text-xs font-semibold accent-text hover:underline shrink-0 cursor-pointer"
                          >
                            Connect via Tailscale
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Primary Join CTA */}
                  <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {srv.is_local ? 'Your server' : 'Community server'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const playitOn = srv.playit_enabled ?? true;
                        if (!playitOn && srv.tailscale_enabled) {
                          const localMatch = servers.find((s) => s.id === srv.local_server_id);
                          const portVal =
                            localMatch?.port ||
                            Number((srv.tailscale_address || '').split(':')[1]) ||
                            25565;
                          setTsWizardTarget({
                            serverId: srv.local_server_id || srv.id,
                            serverName: srv.name,
                            port: portVal,
                            playitEnabled: false,
                            playitAddress: '',
                            tailscaleDomain:
                              srv.tailscale_domain ||
                              (srv.tailscale_address || '').split(':')[0] ||
                              '',
                            tailscaleAddress: srv.tailscale_address || srv.address,
                            hasInvite: Boolean(
                              srv.tailscale_invite_url ||
                                srv.has_tailscale_invite ||
                                localMatch?.connection_methods?.has_tailscale_invite
                            ),
                            inviteUrl: srv.tailscale_invite_url || '',
                            invitePossiblyExpired: Boolean(
                              localMatch?.connection_methods?.tailscale_invite_possibly_expired
                            ),
                            publicListing: srv,
                          });
                        } else {
                          setJoinTarget(srv);
                        }
                      }}
                      className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                      <span>
                        {!(srv.playit_enabled ?? true) && srv.tailscale_enabled
                          ? 'Join via Tailscale'
                          : 'Join Server'}
                      </span>
                    </button>
                  </div>
                </motion.article>
              );
            })}
          </div>
        )}
      </section>

      {/* Modal 1: Choose playit.gg OR Tailscale to Go Public */}
      <ModalShell
        open={Boolean(playitPromptServer)}
        onClose={() => setPlayitPromptServer(null)}
        maxWidth="max-w-xl"
        ariaLabelledBy="playit-public-title"
      >
        {playitPromptServer && (
          <div className="p-6 space-y-5 max-h-[88vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl accent-pill flex items-center justify-center shrink-0">
                  <Globe className="w-5 h-5" aria-hidden="true" />
                </div>
                <div>
                  <h1
                    id="playit-public-title"
                    className="font-display text-base font-bold text-[var(--text-primary)]"
                  >
                    Choose How Players Connect to Go Public
                  </h1>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                    Publish <strong className="text-[var(--text-primary)]">{playitPromptServer.name}</strong> using <strong>playit.gg</strong> (recommended for public) or <strong>Tailscale</strong> (trusted groups).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPlayitPromptServer(null)}
                aria-label="Close publish modal"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {/* Option 1: playit.gg (Recommended Public Default) */}
            <div className="p-4 rounded-2xl surface space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <span>Option 1: playit.gg Tunnel (Recommended for Public Players)</span>
                </div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                  Hides Home IP
                </span>
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                Friends and public players connect via a safe tunnel domain (like <code className="font-mono">analyzing-polo.tun.ply.gg</code>) without ever revealing your real IP address.
              </p>

              <div className="flex flex-wrap items-center gap-2">
                {playitStatus?.installed ? (
                  <button
                    type="button"
                    disabled={startingPlayit}
                    onClick={handleStartPlayitFromPrompt}
                    className="btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    {startingPlayit ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                    )}
                    <span>Start playit.gg Tunnel Now</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setPlayitPromptServer(null);
                      onOpenPlayit();
                    }}
                    className="btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Open Multiplayer &amp; Install playit.gg</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setPlayitPromptServer(null);
                    onOpenPlayit();
                  }}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Manage Tunnels</span>
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!customAddrInput.trim()) return;
                  handleToggleVisibility(playitPromptServer, 'public', {
                    customAddress: customAddrInput.trim(),
                    publishVia: 'playit',
                  });
                }}
                className="pt-2 border-t border-[var(--border-subtle)] flex gap-2"
              >
                <input
                  id="manual-public-address"
                  type="text"
                  value={customAddrInput}
                  onChange={(e) => setCustomAddrInput(e.target.value)}
                  placeholder="analyzing-polo.tun.ply.gg"
                  className="input-field flex-1 px-3 py-2 rounded-xl text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={!customAddrInput.trim() || togglingId === playitPromptServer.id}
                  className="btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Publish with Address
                </button>
              </form>
            </div>

            {/* Option 2: Tailscale (.ts.net + Reusable Share Link) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleToggleVisibility(playitPromptServer, 'public', {
                  publishVia: 'tailscale',
                  tailscaleDomain: tsPromptDomain.trim() || undefined,
                  tailscaleInviteUrl: tsPromptInvite.trim() || undefined,
                });
              }}
              className="p-4 rounded-2xl surface space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <Network className="w-4 h-4 accent-text" aria-hidden="true" />
                  <span>Option 2: Publish with Tailscale (Trusted Friends &amp; Groups)</span>
                </div>
                {tsPromptStatus?.logged_in ? (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                    Tailscale Ready
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={autoSettingUpTs}
                    onClick={handleAutoSetupTailscaleFromPrompt}
                    className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                  >
                    {autoSettingUpTs ? (
                      <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="w-3 h-3 accent-text" aria-hidden="true" />
                    )}
                    <span>Auto-Setup Tailscale</span>
                  </button>
                )}
              </div>

              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex items-start gap-2 text-[11px] text-[var(--text-secondary)] leading-snug">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  Anyone who accepts your Tailscale share link can see your physical IP address to build a peer connection. Use Tailscale for trusted groups, or keep playit.gg enabled for untrusted public players.
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={tsPromptDomain}
                    onChange={(e) => setTsPromptDomain(e.target.value)}
                    placeholder="your-pc.tail1234.ts.net"
                    className="input-field flex-1 px-3 py-2 rounded-xl text-xs font-mono"
                  />
                  <span className="px-2.5 py-2 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-secondary)]">
                    :{playitPromptServer.port}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={tsPromptInvite}
                    onChange={(e) => setTsPromptInvite(e.target.value)}
                    placeholder={
                      playitPromptServer.connection_methods?.has_tailscale_invite
                        ? 'Reusable share link already saved (leave blank to keep, or paste a new one)'
                        : 'Reusable share link: https://login.tailscale.com/admin/invite/...'
                    }
                    className="input-field flex-1 px-3 py-2 rounded-xl text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await api.openTailscaleShareConsole();
                        onNotify('Opened Tailscale machine page — click Share → Copy invite link!', 'success');
                      } catch (err) {
                        onNotify((err as Error).message, 'error');
                      }
                    }}
                    className="btn-secondary inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-[11px] font-semibold cursor-pointer shrink-0"
                  >
                    <ExternalLink className="w-3 h-3 accent-text" aria-hidden="true" />
                    <span>Get Link</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    const st = await api.getTailscaleStatus();
                    setTsPromptStatus({
                      installed: st.installed,
                      logged_in: st.logged_in,
                      self_dns_name: st.self_dns_name,
                    });
                    if (st.self_dns_name) setTsPromptDomain(st.self_dns_name);
                  }}
                  className="text-[11px] font-semibold accent-text hover:underline cursor-pointer"
                >
                  Re-check Tailscale
                </button>
                <button
                  type="submit"
                  disabled={
                    (!tsPromptDomain.trim() && !tsPromptStatus?.self_dns_name) ||
                    togglingId === playitPromptServer.id
                  }
                  className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  <Network className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Publish with Tailscale</span>
                </button>
              </div>
            </form>
          </div>
        )}
      </ModalShell>

      {/* Modal 2: Join Public Server (SKlauncher Auto-Install + Fallback Manual Address Copy) */}
      <ModalShell
        open={Boolean(joinTarget)}
        onClose={() => setJoinTarget(null)}
        maxWidth="max-w-xl"
        ariaLabelledBy="join-server-modal-title"
      >
        {joinTarget && (
          <div className="flex flex-col max-h-[86vh] overflow-hidden">
            <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <EngineEmblem
                  loader={
                    (['vanilla', 'fabric', 'forge', 'neoforge', 'paper', 'crossplay'].includes(
                      joinTarget.loader
                    )
                      ? joinTarget.loader
                      : 'vanilla') as LoaderType
                  }
                  size="md"
                />
                <div className="min-w-0">
                  <h1
                    id="join-server-modal-title"
                    className="font-display text-base font-bold text-[var(--text-primary)] truncate"
                  >
                    Join {joinTarget.name}
                  </h1>
                  <p className="text-xs font-mono text-[var(--text-secondary)]">
                    {joinTarget.loader.toUpperCase()} · MC {joinTarget.mc_version} · {joinTarget.address}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setJoinTarget(null)}
                aria-label="Close join server dialog"
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Optional Tailscale Route Banner when owner enabled Tailscale (alongside playit.gg or alone!) */}
              {joinTarget.tailscale_enabled && (
                <div className="p-4 rounded-2xl bg-[var(--bg-chip)] border border-[var(--border-strong)] flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-0.5">
                    <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                      <Network className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                      <span>
                        {(joinTarget.playit_enabled ?? true)
                          ? 'Optional: Connect via Tailscale (Trusted Players)'
                          : 'Tailscale Connection (Owner Enabled Tailscale Only)'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {joinTarget.tailscale_address
                        ? `MagicDNS: ${joinTarget.tailscale_address} — guided 1-time setup for trusted groups.`
                        : 'Guided 1-time Tailscale setup for trusted players who want to try for lower ping.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const localMatch = servers.find((s) => s.id === joinTarget.local_server_id);
                      const portVal =
                        localMatch?.port ||
                        Number((joinTarget.tailscale_address || '').split(':')[1]) ||
                        25565;
                      const chosen = joinTarget;
                      setJoinTarget(null);
                      setTsWizardTarget({
                        serverId: chosen.local_server_id || chosen.id,
                        serverName: chosen.name,
                        port: portVal,
                        playitEnabled: chosen.playit_enabled ?? true,
                        playitAddress: chosen.playit_address || chosen.address,
                        tailscaleDomain:
                          chosen.tailscale_domain ||
                          (chosen.tailscale_address || '').split(':')[0] ||
                          '',
                        tailscaleAddress: chosen.tailscale_address || '',
                        hasInvite: Boolean(
                          chosen.tailscale_invite_url ||
                            chosen.has_tailscale_invite ||
                            localMatch?.connection_methods?.has_tailscale_invite
                        ),
                        inviteUrl: chosen.tailscale_invite_url || '',
                        invitePossiblyExpired: Boolean(
                          localMatch?.connection_methods?.tailscale_invite_possibly_expired
                        ),
                        publicListing: chosen,
                      });
                    }}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer shrink-0"
                  >
                    <Network className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                    <span>Connect via Tailscale</span>
                  </button>
                </div>
              )}

              {/* Option A: SKlauncher 4.0 Automatic Mod + Resource Pack + Server Installer */}
              <div className="p-4 rounded-2xl surface space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 accent-text" aria-hidden="true" />
                    <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
                      1-Click Join via SKlauncher 4.0
                    </h2>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                      skStatus?.installed
                        ? 'bg-emerald-500/18 text-emerald-300 border-emerald-500/35'
                        : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                    }`}
                  >
                    {skStatus?.installed ? 'SKlauncher Detected' : 'SKlauncher Not Found'}
                  </span>
                </div>

                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {skStatus?.installed
                    ? `ALauncher will create/update a dedicated "${joinTarget.name}" instance in SKlauncher, ${
                        joinTarget.mod_count > 0
                          ? `auto-install all ${joinTarget.mod_count} required client mod${
                              joinTarget.mod_count === 1 ? '' : 's'
                            }`
                          : 'configure the matching Minecraft profile'
                      }${
                        joinTarget.resource_pack ? ' + server resource pack' : ''
                      }, pre-add ${joinTarget.address} to Multiplayer, and open SKlauncher!`
                    : 'SKlauncher 4.0 was not detected on this computer. Use the manual Copy Server Address button below (or download the .mrpack for Modrinth App / Prism Launcher).'}
                </p>

                {skStatus?.installed && skStatus.running && (
                  <div className="px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
                    <strong>Note:</strong> SKlauncher is currently open. After installation finishes, close and reopen SKlauncher so the new instance appears in your library.
                  </div>
                )}

                {skStatus?.installed && (
                  <button
                    type="button"
                    disabled={joiningSk}
                    onClick={() => handleJoinSklauncher(joinTarget)}
                    className="btn-primary w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    {joiningSk ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="w-4 h-4" aria-hidden="true" />
                    )}
                    <span>
                      Auto-Install {joinTarget.mod_count > 0 ? `${joinTarget.mod_count} Mods` : 'Profile'}
                      {joinTarget.resource_pack ? ' & Resource Pack' : ''} to SKlauncher
                    </span>
                  </button>
                )}
              </div>

              {/* Option B: Don't Have SKlauncher? Copy Minecraft Server Address Manually */}
              <div className="p-4 rounded-2xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-3">
                <div className="space-y-1">
                  <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
                    Don&apos;t have SKlauncher? Add Server Manually
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Copy the Minecraft server address below and paste it into <strong>Multiplayer → Add Server</strong> in any Minecraft launcher.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[200px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] font-mono text-xs text-[var(--text-primary)] select-all truncate">
                    {joinTarget.address}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyAddress(joinTarget.address)}
                    className={`${
                      skStatus?.installed ? 'btn-secondary' : 'btn-primary'
                    } inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer`}
                  >
                    {copiedAddr === joinTarget.address ? (
                      <>
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copied Address!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Copy Minecraft Server Address</span>
                      </>
                    )}
                  </button>
                </div>

                {joinTarget.bedrock_address && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                    <span className="text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-teal-400" aria-hidden="true" />
                      Bedrock address: <code className="font-mono text-[var(--text-primary)]">{joinTarget.bedrock_address}</code>
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyAddress(joinTarget.bedrock_address!)}
                      className="text-xs font-semibold accent-text hover:underline cursor-pointer"
                    >
                      Copy Bedrock
                    </button>
                  </div>
                )}

                {joinTarget.mod_count > 0 && (
                  <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      Using Modrinth App or Prism Launcher?
                    </span>
                    <button
                      type="button"
                      disabled={downloadingPack}
                      onClick={() => handleDownloadMrpack(joinTarget)}
                      className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                    >
                      {downloadingPack ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                      )}
                      <span>Download .mrpack ({joinTarget.mod_count} mods)</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Required Client Mods & Resource Pack Preview */}
              {(joinTarget.client_mods.length > 0 || joinTarget.resource_pack) && (
                <div className="space-y-2.5">
                  <div className="text-xs font-bold text-[var(--text-primary)]">
                    Included Content ({joinTarget.client_mods.length} client mod
                    {joinTarget.client_mods.length === 1 ? '' : 's'}
                    {joinTarget.resource_pack ? ' + 1 resource pack' : ''})
                  </div>

                  {joinTarget.resource_pack && (
                    <div className="px-3 py-2 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-2 text-sky-200 font-semibold">
                        <Layers className="w-3.5 h-3.5" aria-hidden="true" />
                        Server Resource Pack {joinTarget.resource_pack.required ? '(Required)' : '(Auto-Loaded)'}
                      </span>
                      <a
                        href={joinTarget.resource_pack.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs accent-text underline"
                      >
                        Direct link
                      </a>
                    </div>
                  )}

                  {joinTarget.client_mods.length > 0 && (
                    <div className="max-h-40 overflow-y-auto rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                      {joinTarget.client_mods.map((m) => (
                        <div
                          key={`${m.filename}-${m.version_id || ''}`}
                          className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-[var(--text-primary)] truncate">
                              {m.name}
                            </div>
                            <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                              {m.filename}
                            </div>
                          </div>
                          {m.version_number && (
                            <span className="text-[11px] font-mono text-[var(--text-muted)] shrink-0">
                              {m.version_number}
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </ModalShell>

      {/* Guided 5-Step Tailscale Join Modal */}
      <TailscaleJoinWizardModal
        target={tsWizardTarget}
        onClose={() => setTsWizardTarget(null)}
        onSwitchToPlayit={(addr) => {
          if (addr) handleCopyAddress(addr);
        }}
        onServerUpdated={onServerUpdated}
        onTasksStarted={onTasksStarted}
        onNotify={onNotify}
      />
    </div>
  );
}
