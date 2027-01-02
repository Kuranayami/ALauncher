import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Archive,
  Compass,
  Cpu,
  Download,
  ExternalLink,
  FolderInput,
  Globe,
  HardDrive,
  MemoryStick,
  Play,
  Plus,
  Scale,
  Server,
  Square,
  User,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, formatCompactNumber } from '../api';
import type { ThemeId } from '../themes';
import type { BrowseHit, LoaderType, PlayitStatus, ServerRecord, SystemInfo } from '../types';
import { EngineEmblem, HeroVoxelArt } from './EngineArt';
import { LOADER_META, StatusDot } from './badges';

interface HomeViewProps {
  theme: ThemeId;
  systemInfo: SystemInfo | null;
  servers: ServerRecord[];
  playitStatus: PlayitStatus | null;
  onOpenLibrary: () => void;
  onOpenBrowse: (initialType?: 'mod' | 'modpack' | 'plugin') => void;
  onOpenCreate: (presetLoader?: LoaderType, importTab?: boolean) => void;
  onOpenImportServer: () => void;
  onOpenJava: () => void;
  onOpenPlayit: () => void;
  onOpenLegal: () => void;
  onQuickDownloadJava: (major: number) => void;
  onSelectServer: (id: string) => void;
  onStartServer: (id: string) => void;
  onStopServer: (id: string) => void;
  onInstallFeaturedPack: (hit: BrowseHit) => void;
}

const ENGINE_LIST: Array<{ loader: LoaderType; tag: string }> = [
  { loader: 'vanilla', tag: 'Official' },
  { loader: 'fabric', tag: 'Fast Mods' },
  { loader: 'forge', tag: 'Modpacks' },
  { loader: 'neoforge', tag: 'Modern' },
  { loader: 'paper', tag: 'Plugins' },
  { loader: 'crossplay', tag: 'Java + Bedrock' },
];

export function HomeView({
  theme,
  systemInfo,
  servers,
  playitStatus,
  onOpenLibrary,
  onOpenBrowse,
  onOpenCreate,
  onOpenImportServer,
  onOpenJava,
  onOpenPlayit,
  onOpenLegal,
  onQuickDownloadJava,
  onSelectServer,
  onStartServer,
  onStopServer,
  onInstallFeaturedPack,
}: HomeViewProps) {
  const [featured, setFeatured] = useState<BrowseHit[]>([]);

  useEffect(() => {
    let active = true;
    api
      .browseModrinth({ type: 'modpack', sort: 'downloads', server_only: true, limit: 6 })
      .then((res) => {
        if (!active) return;
        const withBanner = res.hits.filter((h) => Boolean(h.banner_url));
        const picked = [...withBanner, ...res.hits.filter((h) => !h.banner_url)].slice(0, 4);
        setFeatured(picked);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const runningCount = servers.filter(
    (s) => s.runtime.status === 'running' || s.runtime.status === 'starting'
  ).length;
  const host = systemInfo?.host;
  const playitOnline = Boolean(playitStatus?.running && playitStatus?.phase === 'running');
  const ramPct = host ? Math.min(100, Math.round(host.ram_percent)) : 0;
  const cpuPct = host ? Math.min(100, Math.round(host.cpu_percent)) : 0;

  return (
    <div className="space-y-6">
      {/* Studio Command Hero */}
      <section className="studio-hero rounded-2xl p-5 sm:p-6 flex items-center justify-between gap-6 overflow-hidden">
        <div className="space-y-3.5 max-w-2xl">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-[11px] font-semibold accent-pill">
            <Server className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Local-First Server Control Studio</span>
          </div>

          <div>
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[var(--text-primary)] tracking-tight">
              Host &amp; manage your Minecraft servers
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1.5 leading-relaxed">
              Create Vanilla, Fabric, Forge, NeoForge, Paper, or Bedrock Crossplay servers with automatic client-mod filtering, portable Java, and built-in playit.gg tunneling.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onOpenCreate()}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              <Plus className="w-4 h-4 stroke-[2.5]" aria-hidden="true" />
              <span>Create Server</span>
            </button>
            <button
              type="button"
              onClick={onOpenImportServer}
              className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <FolderInput className="w-4 h-4 accent-text" aria-hidden="true" />
              <span>Import Existing</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenBrowse('modpack')}
              className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <Compass className="w-4 h-4 accent-text" aria-hidden="true" />
              <span>Discover Modpacks</span>
            </button>
          </div>
        </div>

        <HeroVoxelArt theme={theme} />
      </section>

      {/* Missing Java Notice */}
      {systemInfo && systemInfo.java_count === 0 && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl bg-amber-500/12 border border-amber-500/35 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 text-xs text-[var(--text-primary)]">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span>
              <strong>Java runtime not detected.</strong> Install portable Eclipse Temurin Java 21 in one click to start servers.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onQuickDownloadJava(21)}
              className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Install Java 21</span>
            </button>
            <button
              type="button"
              onClick={onOpenJava}
              className="btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            >
              All Java Versions
            </button>
          </div>
        </div>
      )}

      {/* 4-Column Horizontal Studio KPI Strip */}
      <section aria-label="Live host metrics" className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="surface rounded-xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-semibold">Servers</span>
            <Archive className="w-4 h-4 accent-text" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between">
            <span className="font-display text-2xl font-bold font-mono text-[var(--text-primary)]">
              {runningCount} / {servers.length}
            </span>
            <button
              type="button"
              onClick={onOpenLibrary}
              className="text-xs font-semibold accent-text hover:underline cursor-pointer"
            >
              Manage
            </button>
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {runningCount > 0 ? `${runningCount} server${runningCount === 1 ? '' : 's'} currently online` : 'All servers stopped'}
          </div>
        </div>

        <div className="surface rounded-xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-semibold">Host Memory</span>
            <MemoryStick className="w-4 h-4 accent-text" aria-hidden="true" />
          </div>
          <div className="font-display text-2xl font-bold font-mono text-[var(--text-primary)]">
            {host ? `${host.ram_used_gb} / ${host.ram_total_gb} GB` : '—'}
          </div>
          <div className="space-y-1">
            <div className="h-1.5 rounded-full bg-[var(--bg-chip)] overflow-hidden">
              <div
                className="h-full rounded-full accent-bar transition-[width] duration-300"
                style={{ width: `${ramPct}%` }}
              />
            </div>
            <div className="text-[11px] font-mono text-[var(--text-muted)]">{ramPct}% allocated</div>
          </div>
        </div>

        <div className="surface rounded-xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-semibold">CPU &amp; Storage</span>
            <Cpu className="w-4 h-4 accent-text" aria-hidden="true" />
          </div>
          <div className="flex items-baseline gap-3">
            <span className="font-display text-2xl font-bold font-mono text-[var(--text-primary)]">
              {host ? `${cpuPct}%` : '—'}
            </span>
            <span className="text-xs font-mono text-[var(--text-muted)] inline-flex items-center gap-1">
              <HardDrive className="w-3.5 h-3.5" aria-hidden="true" />
              {host ? `${host.disk_free_gb} GB free` : '—'}
            </span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">
            {host ? `${host.cpu_cores} logical threads available` : 'Checking host...'}
          </div>
        </div>

        <div className="surface rounded-xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
            <span className="font-semibold">Multiplayer Tunnel</span>
            <Globe className="w-4 h-4 accent-text" aria-hidden="true" />
          </div>
          <div className="flex items-baseline justify-between">
            <span
              className={`font-display text-lg font-bold ${
                playitOnline ? 'text-emerald-400' : 'text-[var(--text-primary)]'
              }`}
            >
              {playitOnline ? 'playit.gg Live' : 'Offline'}
            </span>
            <button
              type="button"
              onClick={onOpenPlayit}
              className="text-xs font-semibold accent-text hover:underline cursor-pointer"
            >
              Configure
            </button>
          </div>
          <div className="text-[11px] font-medium text-[var(--text-muted)] truncate font-mono">
            {playitOnline && playitStatus?.tunnels?.[0]?.display_address
              ? playitStatus.tunnels[0].display_address
              : systemInfo?.java_count === 0
              ? 'Java setup required'
              : `${systemInfo?.java_count ?? 0} Java runtime${systemInfo?.java_count === 1 ? '' : 's'} ready`}
          </div>
        </div>
      </section>

      {/* Main 2-Column Studio Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Your Servers + Quick Engine Provisioning */}
        <section className="xl:col-span-7 space-y-5">
          {servers.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                  Your Servers
                </h2>
                <button
                  type="button"
                  onClick={onOpenLibrary}
                  className="text-xs font-semibold accent-text hover:underline cursor-pointer"
                >
                  Open full library →
                </button>
              </div>

              <div className="space-y-2.5">
                {servers.slice(0, 5).map((srv) => {
                  const isLive =
                    srv.runtime.status === 'running' || srv.runtime.status === 'starting';
                  return (
                    <div
                      key={srv.id}
                      onClick={() => onSelectServer(srv.id)}
                      className="surface-interactive rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <EngineEmblem loader={srv.loader} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-bold text-[var(--text-primary)] truncate">
                              {srv.name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider accent-pill">
                              {srv.loader}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs font-mono text-[var(--text-muted)]">
                            <StatusDot
                              status={srv.runtime.status}
                              installStatus={srv.install_status}
                            />
                            <span>MC {srv.mc_version}</span>
                            <span>·</span>
                            <span>:{srv.port}</span>
                            <span>·</span>
                            <span>
                              {srv.mod_count}{' '}
                              {srv.loader === 'paper' || srv.loader === 'crossplay'
                                ? 'plugins'
                                : 'mods'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isLive ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStopServer(srv.id);
                            }}
                            aria-label={`Stop ${srv.name}`}
                            className="btn-danger inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                            <span>Stop</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStartServer(srv.id);
                            }}
                            aria-label={`Start ${srv.name}`}
                            className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            <Play className="w-3 h-3 fill-current" aria-hidden="true" />
                            <span>Start</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Quick-Create Server Engines Grid */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                Quick-Create by Server Engine
              </h2>
              <button
                type="button"
                onClick={() => onOpenCreate(undefined, true)}
                className="text-xs font-semibold accent-text hover:underline cursor-pointer"
              >
                Import .mrpack / ZIP →
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {ENGINE_LIST.map((item) => {
                const meta = LOADER_META[item.loader];
                return (
                  <button
                    key={item.loader}
                    type="button"
                    onClick={() => onOpenCreate(item.loader)}
                    className="surface-interactive rounded-xl p-3.5 text-left flex items-start gap-3 cursor-pointer group"
                  >
                    <EngineEmblem loader={item.loader} size="sm" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-[var(--text-primary)] group-hover:text-[var(--accent-light)] transition-colors">
                          {meta.label}
                        </span>
                        <span className="text-[10.5px] font-semibold accent-text">{item.tag}</span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] line-clamp-2 leading-snug mt-0.5">
                        {meta.tagline}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Right: Featured Server-Safe Modpacks */}
        <section className="xl:col-span-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
              Featured Server-Safe Modpacks
            </h2>
            <button
              type="button"
              onClick={() => onOpenBrowse('modpack')}
              className="text-xs font-semibold accent-text hover:underline cursor-pointer"
            >
              Browse all →
            </button>
          </div>

          <div className="space-y-2.5">
            {featured.length === 0
              ? [0, 1, 2, 3].map((n) => (
                  <div key={n} className="h-[88px] rounded-xl surface animate-pulse" />
                ))
              : featured.map((hit, idx) => (
                  <motion.div
                    key={hit.id}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: idx * 0.04 }}
                    onClick={() => onInstallFeaturedPack(hit)}
                    className="surface-interactive rounded-xl p-3 flex items-center gap-3.5 cursor-pointer group"
                  >
                    <div className="relative w-14 h-14 rounded-xl overflow-hidden studio-mesh-bg border border-[var(--border-subtle)] shrink-0 flex items-center justify-center">
                      {hit.icon_url ? (
                        <img
                          src={hit.icon_url}
                          alt=""
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Compass className="w-5 h-5 text-[var(--text-muted)]" aria-hidden="true" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-xs font-bold text-[var(--text-primary)] group-hover:text-[var(--accent-light)] transition-colors truncate">
                          {hit.title}
                        </h3>
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono text-[var(--text-muted)] shrink-0">
                          <Download className="w-3 h-3" aria-hidden="true" />
                          {formatCompactNumber(hit.downloads)}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] line-clamp-2 mt-0.5 leading-snug">
                        {hit.description}
                      </p>
                      <div className="mt-1 flex items-center gap-2 text-[10.5px] text-[var(--text-muted)]">
                        <span className="inline-flex items-center gap-1 truncate">
                          <User className="w-3 h-3" aria-hidden="true" />
                          {hit.author}
                        </span>
                        <span>·</span>
                        <span className="text-emerald-400 font-medium">Modrinth</span>
                      </div>
                    </div>
                  </motion.div>
                ))}
          </div>
        </section>
      </div>

      {/* Clean Studio Footer with Official Website & Non-Affiliation Disclaimer */}
      <footer className="pt-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3 text-[11px] text-[var(--text-muted)]">
        <p>
          &copy; Kuranayami &middot; All rights reserved. Not an official Minecraft product &mdash; not approved by or associated with Mojang or Microsoft.
        </p>
        <div className="flex items-center gap-3 shrink-0">
          <a
            href="https://kuralauncher.ai.studio/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold accent-text hover:underline"
          >
            <span>kuralauncher.ai.studio</span>
            <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={onOpenLegal}
            className="inline-flex items-center gap-1 font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline cursor-pointer"
          >
            <Scale className="w-3 h-3" aria-hidden="true" />
            <span>Privacy &amp; Legal</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
