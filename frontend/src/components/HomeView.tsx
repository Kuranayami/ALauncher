import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Archive,
  Download,
  FolderInput,
  LayoutGrid,
  Play,
  Plus,
  Square,
  User,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { api, formatCompactNumber } from '../api';
import type { BrowseHit, LoaderType, ServerRecord, SystemInfo } from '../types';
import { EngineEmblem } from './EngineArt';
import { LOADER_META, StatusDot } from './badges';

interface HomeViewProps {
  systemInfo: SystemInfo | null;
  servers: ServerRecord[];
  onOpenLibrary: () => void;
  onOpenBrowse: (initialType?: 'mod' | 'modpack' | 'plugin') => void;
  onOpenCreate: (presetLoader?: LoaderType, importTab?: boolean) => void;
  onOpenImportServer: () => void;
  onOpenJava: () => void;
  onQuickDownloadJava: (major: number) => void;
  onSelectServer: (id: string) => void;
  onStartServer: (id: string) => void;
  onStopServer: (id: string) => void;
  onInstallFeaturedPack: (hit: BrowseHit) => void;
}

const ENGINE_LIST: Array<{ loader: LoaderType; tag: string }> = [
  { loader: 'vanilla', tag: 'OFFICIAL' },
  { loader: 'fabric', tag: 'FAST MODS' },
  { loader: 'forge', tag: 'MODPACKS' },
  { loader: 'neoforge', tag: 'MODERN' },
  { loader: 'paper', tag: 'PLUGINS' },
  { loader: 'crossplay', tag: 'JAVA + BEDROCK' },
];

export function HomeView({
  systemInfo,
  servers,
  onOpenLibrary,
  onOpenBrowse,
  onOpenCreate,
  onOpenImportServer,
  onOpenJava,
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
        // Prefer modpacks that have real gallery banners for the 3-card showcase!
        const withBanner = res.hits.filter((h) => Boolean(h.banner_url));
        const picked = [...withBanner, ...res.hits.filter((h) => !h.banner_url)].slice(0, 3);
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
  const diskUsedPct =
    host && host.disk_total_gb > 0
      ? Math.round(((host.disk_total_gb - host.disk_free_gb) / host.disk_total_gb) * 100)
      : 0;

  const resourceBars = [
    { label: 'CPU', pct: host ? Math.round(host.cpu_percent) : 0, text: host ? `${Math.round(host.cpu_percent)}%` : '—' },
    { label: 'RAM', pct: host ? Math.round(host.ram_percent) : 0, text: host ? `${host.ram_used_gb}G` : '—' },
    { label: 'Disk', pct: diskUsedPct, text: host ? `${diskUsedPct}%` : '—' },
    {
      label: 'Active',
      pct: servers.length > 0 ? Math.max(12, Math.round((runningCount / servers.length) * 100)) : 0,
      text: `${runningCount}/${servers.length}`,
    },
    {
      label: 'Java',
      pct: systemInfo && systemInfo.java_count > 0 ? Math.min(100, systemInfo.java_count * 35) : 0,
      text: systemInfo ? `${systemInfo.java_count}` : '0',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Greeting Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-[26px] font-bold text-[var(--text-primary)] tracking-tight">
            Welcome back to ALauncher
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-0.5">
            Launch, mod, and manage your local Minecraft servers
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenLibrary}
          className="btn-secondary inline-flex items-center gap-3 px-4 py-2.5 rounded-xl text-left cursor-pointer"
        >
          <Archive className="w-4 h-4 accent-text shrink-0" />
          <div className="leading-tight">
            <div className="text-xs font-bold text-[var(--text-primary)]">Browse Library</div>
            <div className="text-[11px] text-[var(--text-muted)]">
              Explore your {servers.length} server{servers.length === 1 ? '' : 's'}
            </div>
          </div>
        </button>
      </div>

      {/* Quick Launch Strip */}
      <div className="px-4 py-2.5 rounded-xl surface flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)] pr-2 border-r border-[var(--border-subtle)]">
          <LayoutGrid className="w-4 h-4 text-[var(--text-muted)]" />
          Quick Launch
        </span>

        {servers.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            {servers.slice(0, 8).map((srv) => {
              const live = srv.runtime.status === 'running' || srv.runtime.status === 'starting';
              return (
                <motion.button
                  key={srv.id}
                  type="button"
                  whileHover={{ scale: 1.07 }}
                  whileTap={{ scale: 0.94 }}
                  onClick={() => onSelectServer(srv.id)}
                  title={`${srv.name} (${srv.loader} ${srv.mc_version})`}
                  className={`relative rounded-xl p-0.5 transition cursor-pointer ${
                    live ? 'ring-2 ring-[#22c55e]' : 'hover:ring-2 hover:ring-[var(--accent)]'
                  }`}
                >
                  <EngineEmblem loader={srv.loader} size="sm" />
                </motion.button>
              );
            })}
            <button
              type="button"
              onClick={() => onOpenCreate()}
              title="New Server"
              className="w-9 h-9 rounded-xl border border-dashed border-[var(--border-strong)] hover:border-[var(--accent)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            {ENGINE_LIST.map((e) => (
              <motion.button
                key={e.loader}
                type="button"
                whileHover={{ scale: 1.06 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => onOpenCreate(e.loader)}
                title={`Create ${LOADER_META[e.loader].label} Server`}
                className="inline-flex items-center gap-2 pr-2.5 pl-1 py-1 rounded-xl bg-[var(--bg-chip)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] transition cursor-pointer"
              >
                <EngineEmblem loader={e.loader} size="sm" />
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {LOADER_META[e.loader].label}
                </span>
              </motion.button>
            ))}
            <button
              type="button"
              onClick={onOpenImportServer}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl accent-pill text-xs font-semibold cursor-pointer"
            >
              <FolderInput className="w-3.5 h-3.5" />
              <span>Import</span>
            </button>
          </div>
        )}
      </div>

      {/* Missing Java Notice (Compact) */}
      {systemInfo && systemInfo.java_count === 0 && (
        <div className="px-4 py-3 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[var(--text-primary)]">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>Java not detected.</strong> Install portable Eclipse Temurin Java 21 in one click to launch servers.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onQuickDownloadJava(21)}
              className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Install Java 21
            </button>
            <button
              type="button"
              onClick={onOpenJava}
              className="btn-secondary px-2.5 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            >
              All versions
            </button>
          </div>
        </div>
      )}

      {/* Explore Content Hub (3 Real Gallery Banner Cards — Matches Image 2!) */}
      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
            Explore Content Hub
          </h2>
          <button
            type="button"
            onClick={() => onOpenBrowse('modpack')}
            className="text-xs font-semibold accent-text hover:underline cursor-pointer"
          >
            View all modpacks →
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {featured.length === 0
            ? [0, 1, 2].map((n) => (
                <div
                  key={n}
                  className="h-[224px] rounded-xl surface animate-pulse"
                />
              ))
            : featured.map((hit, idx) => (
                <motion.div
                  key={hit.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.05 }}
                  onClick={() => onInstallFeaturedPack(hit)}
                  className="surface-interactive rounded-xl overflow-hidden flex flex-col cursor-pointer group"
                >
                  {/* 16:9 Gallery Banner */}
                  <div className="relative h-[112px] w-full overflow-hidden dot-matrix-bg">
                    {hit.banner_url && (
                      <img
                        src={hit.banner_url}
                        alt={hit.title}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />

                    {/* Top-right Modrinth badge */}
                    <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-black/70 backdrop-blur border border-white/15 flex items-center justify-center text-[10px] font-bold text-[#1bd96a]">
                      M
                    </span>

                    {/* Bottom-left overlapping icon */}
                    {hit.icon_url && (
                      <img
                        src={hit.icon_url}
                        alt=""
                        className="absolute bottom-2.5 left-3 w-11 h-11 rounded-lg object-cover border border-white/20 shadow-lg bg-black/60"
                      />
                    )}
                  </div>

                  {/* Body */}
                  <div className="p-3.5 flex-1 flex flex-col justify-between">
                    <div>
                      <h3 className="text-[13px] font-bold text-[var(--text-primary)] group-hover:text-[var(--accent-light)] transition-colors truncate">
                        {hit.title}
                      </h3>
                      <p className="text-[11px] text-[var(--text-secondary)] mt-1 line-clamp-2 leading-relaxed">
                        {hit.description}
                      </p>
                    </div>
                    <div className="mt-3 pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                      <span className="inline-flex items-center gap-1 truncate">
                        <User className="w-3 h-3" />
                        {hit.author}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono">
                        <Download className="w-3 h-3" />
                        {formatCompactNumber(hit.downloads)}
                      </span>
                    </div>
                  </div>
                </motion.div>
              ))}
        </div>
      </div>

      {/* Bottom 2-Column Split: Servers List + Resources Bar Chart (Matches Image 2!) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Servers / Engine Quick-Create List */}
        <div className="lg:col-span-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
              {servers.length > 0 ? 'Your Servers' : 'Server Engines'}
            </h2>
            <button
              type="button"
              onClick={() => onOpenCreate()}
              className="text-xs font-semibold accent-text hover:underline cursor-pointer"
            >
              + New server
            </button>
          </div>

          <div className="space-y-2">
            {servers.length > 0
              ? servers.slice(0, 5).map((srv, idx) => {
                  const isLive =
                    srv.runtime.status === 'running' || srv.runtime.status === 'starting';
                  return (
                    <div
                      key={srv.id}
                      onClick={() => onSelectServer(srv.id)}
                      className="surface-interactive rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <EngineEmblem loader={srv.loader} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-bold text-[var(--text-primary)] truncate">
                              {srv.name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider accent-pill">
                              {srv.loader}
                            </span>
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                            <StatusDot
                              status={srv.runtime.status}
                              installStatus={srv.install_status}
                            />
                            <span>{srv.mc_version}</span>
                            <span>·</span>
                            <span>:{srv.port}</span>
                            <span>·</span>
                            <span>{srv.mod_count} mods</span>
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
                            title="Stop server"
                            className="btn-danger p-1.5 rounded-lg cursor-pointer"
                          >
                            <Square className="w-3 h-3 fill-current" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStartServer(srv.id);
                            }}
                            title="Start server"
                            className="btn-primary p-1.5 rounded-lg cursor-pointer"
                          >
                            <Play className="w-3 h-3 fill-current" />
                          </button>
                        )}
                        <span className="text-[11px] font-mono text-[var(--text-muted)] w-5 text-right">
                          #{idx + 1}
                        </span>
                      </div>
                    </div>
                  );
                })
              : ENGINE_LIST.map((item, idx) => {
                  const meta = LOADER_META[item.loader];
                  return (
                    <div
                      key={item.loader}
                      onClick={() => onOpenCreate(item.loader)}
                      className="surface-interactive rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <EngineEmblem loader={item.loader} size="sm" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-bold text-[var(--text-primary)]">
                              {meta.label}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider accent-pill">
                              {item.tag}
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                            {meta.tagline}
                          </div>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-[var(--text-muted)] group-hover:text-[var(--accent)] transition">
                        #{idx + 1}
                      </span>
                    </div>
                  );
                })}
          </div>
        </div>

        {/* Right: Host & Server Resources Card (Matches Image 2's Vertical Bar Chart!) */}
        <div className="lg:col-span-7 flex flex-col">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
              System Resources
            </h2>
            <span className="text-xs font-mono text-[var(--text-muted)]">Live telemetry</span>
          </div>

          <div className="surface rounded-xl p-5 flex-1 flex flex-col justify-between">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-display text-3xl font-bold text-[var(--text-primary)] font-mono">
                  {host ? `${host.ram_used_gb} / ${host.ram_total_gb} GB` : '—'}
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5">
                  Host Memory · {host ? `${host.cpu_cores} logical threads` : 'Checking...'}
                </div>
              </div>
              <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono accent-pill">
                {runningCount} active
              </span>
            </div>

            {/* Tall Rounded Vertical Bar Chart */}
            <div className="mt-6 grid grid-cols-5 gap-4 items-end h-[132px] px-2">
              {resourceBars.map((bar, idx) => (
                <div key={bar.label} className="flex flex-col items-center h-full justify-end gap-2">
                  <span className="text-[10px] font-mono accent-text font-semibold">
                    {bar.text}
                  </span>
                  <div className="w-full max-w-[44px] h-[88px] rounded-lg bg-[var(--bg-chip)] flex items-end overflow-hidden p-0.5">
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: `${Math.max(8, Math.min(100, bar.pct))}%` }}
                      transition={{ delay: idx * 0.06, duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
                      className="w-full rounded-md"
                      style={{
                        background:
                          idx === 1
                            ? 'linear-gradient(180deg, var(--accent) 0%, var(--accent-strong) 100%)'
                            : 'rgba(var(--accent-rgb), 0.45)',
                      }}
                    />
                  </div>
                  <span className="text-[11px] text-[var(--text-muted)] font-medium">
                    {bar.label}
                  </span>
                </div>
              ))}
            </div>

            {/* Bottom 3-Metric Strip */}
            <div className="mt-5 pt-4 border-t border-[var(--border-subtle)] grid grid-cols-3 gap-4">
              <div>
                <div className="text-sm font-bold font-mono text-[var(--text-primary)]">
                  {host ? `${host.disk_free_gb} GB` : '—'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">Disk Free</div>
              </div>
              <div>
                <div className="text-sm font-bold font-mono text-[var(--text-primary)]">
                  {systemInfo ? systemInfo.java_count : '—'} Ready
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">Java Runtimes</div>
              </div>
              <div>
                <div className="text-sm font-bold font-mono text-[var(--text-primary)]">
                  {servers.reduce((a, s) => a + s.mod_count, 0)} Mods
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">Across Servers</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
