import { motion } from 'framer-motion';
import {
  ArrowUpRight,
  Box,
  Check,
  Coffee,
  Copy,
  Cpu,
  FolderInput,
  Globe,
  HardDrive,
  RefreshCw,
  Server,
  Settings,
  Square,
} from 'lucide-react';
import { useState } from 'react';
import type { PlayitStatus, ServerRecord, SystemInfo } from '../types';
import { EngineEmblem } from './EngineArt';
import { StatusDot } from './badges';

interface RightPanelProps {
  systemInfo: SystemInfo | null;
  servers: ServerRecord[];
  playitStatus: PlayitStatus | null;
  onRefresh: () => void;
  onSelectServer: (id: string) => void;
  onStopServer: (id: string) => void;
  onOpenImportServer: () => void;
  onOpenBrowse: () => void;
  onOpenPlayit: () => void;
  onOpenJava: () => void;
  onOpenSettings: () => void;
}

/** Contextual Right Panel for Home, Library, Workspace, Java & Settings */
export function RightPanel({
  systemInfo,
  servers,
  playitStatus,
  onRefresh,
  onSelectServer,
  onStopServer,
  onOpenImportServer,
  onOpenBrowse,
  onOpenPlayit,
  onOpenJava,
  onOpenSettings,
}: RightPanelProps) {
  const [copiedAddr, setCopiedAddr] = useState(false);
  const host = systemInfo?.host;
  const runningServers = servers.filter(
    (s) => s.runtime.status === 'running' || s.runtime.status === 'starting'
  );
  const primaryTunnel = playitStatus?.running
    ? playitStatus.tunnels.find((t) => !t.is_disabled) || null
    : null;

  const handleCopyPublic = (e: React.MouseEvent, addr: string) => {
    e.stopPropagation();
    navigator.clipboard.writeText(addr).catch(() => {});
    setCopiedAddr(true);
    window.setTimeout(() => setCopiedAddr(false), 1600);
  };

  return (
    <aside className="hidden xl:flex w-[272px] shrink-0 launcher-stage rounded-2xl flex-col justify-between overflow-hidden">
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Top Section: Active Servers / Status */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <span className="inline-flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
              <Server className="w-3.5 h-3.5 accent-text" />
              Active Servers
            </span>
            <button
              type="button"
              onClick={onRefresh}
              title="Refresh stats"
              className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>

          {runningServers.length === 0 ? (
            <div className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] text-xs text-[var(--text-muted)] leading-relaxed">
              No servers running right now. Start one from Home or Library.
            </div>
          ) : (
            <div className="space-y-2">
              {runningServers.map((srv) => (
                <div
                  key={srv.id}
                  onClick={() => onSelectServer(srv.id)}
                  className="p-2.5 rounded-xl bg-[var(--bg-chip)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] flex items-center justify-between gap-2 cursor-pointer transition"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <EngineEmblem loader={srv.loader} size="sm" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[var(--text-primary)] truncate">
                        {srv.name}
                      </div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)] flex items-center gap-1.5">
                        <StatusDot status={srv.runtime.status} />
                        <span>{Math.round(srv.runtime.ram_mb)} MB</span>
                        <span>·</span>
                        <span>{srv.runtime.player_count} online</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onStopServer(srv.id);
                    }}
                    title="Stop server"
                    className="btn-danger p-1.5 rounded-lg shrink-0 cursor-pointer"
                  >
                    <Square className="w-3 h-3 fill-current" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Host Telemetry */}
        {host && (
          <div className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Host Machine
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <Cpu className="w-3 h-3 accent-text" /> CPU
                </span>
                <span className="font-mono text-[var(--text-primary)]">
                  {host.cpu_percent.toFixed(0)}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-black/25 overflow-hidden">
                <motion.div
                  className="h-full rounded-full accent-bar"
                  animate={{ width: `${Math.min(100, host.cpu_percent)}%` }}
                  transition={{ duration: 0.5 }}
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="inline-flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <HardDrive className="w-3 h-3 accent-text" /> RAM
                </span>
                <span className="font-mono text-[var(--text-primary)]">
                  {host.ram_used_gb}/{host.ram_total_gb} GB
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-black/25 overflow-hidden">
                <motion.div
                  className="h-full rounded-full accent-bar"
                  animate={{ width: `${Math.min(100, host.ram_percent)}%` }}
                  transition={{ duration: 0.5 }}
                />
              </div>
            </div>

            <div className="pt-1 flex items-center justify-between text-[11px] text-[var(--text-muted)] font-mono">
              <span>Disk Free</span>
              <span className="text-[var(--text-primary)]">{host.disk_free_gb} GB</span>
            </div>
          </div>
        )}

        {/* Play with Friends (playit.gg) Card */}
        <motion.div
          whileHover={{ y: -2 }}
          onClick={onOpenPlayit}
          className={`w-full text-left p-4 rounded-xl bg-[var(--bg-chip)] hover:bg-[var(--bg-hover)] border transition group cursor-pointer ${
            primaryTunnel
              ? 'border-emerald-500/35'
              : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
          }`}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 font-display text-sm font-bold text-[var(--text-primary)]">
              <Globe className={`w-4 h-4 ${primaryTunnel ? 'text-emerald-400' : 'accent-text'}`} />
              playit.gg
            </span>
            {primaryTunnel ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Live
              </span>
            ) : (
              <span className="w-6 h-6 rounded-lg bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition">
                <ArrowUpRight className="w-3.5 h-3.5" />
              </span>
            )}
          </div>
          {primaryTunnel ? (
            <div className="mt-2.5 flex items-center justify-between gap-2 p-2 rounded-lg bg-[var(--bg-input)] border border-[var(--border-subtle)]">
              <span className="font-mono text-[11px] text-[var(--text-primary)] truncate">
                {primaryTunnel.display_address}
              </span>
              <button
                type="button"
                title="Copy public address for friends"
                onClick={(e) => handleCopyPublic(e, primaryTunnel.display_address)}
                className="shrink-0 p-1 rounded hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {copiedAddr ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
            </div>
          ) : (
            <p className="text-[11px] text-[var(--text-secondary)] mt-2 leading-relaxed">
              Share a public address with friends—no port forwarding and your IP stays private.
            </p>
          )}
        </motion.div>

        {/* Import Server Highlight Card */}
        <motion.button
          type="button"
          whileHover={{ y: -2 }}
          onClick={onOpenImportServer}
          className="w-full text-left p-4 rounded-xl bg-[var(--bg-chip)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[var(--border-strong)] transition group cursor-pointer"
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 font-display text-sm font-bold text-[var(--text-primary)]">
              <FolderInput className="w-4 h-4 accent-text" />
              Import Server
            </span>
            <span className="w-6 h-6 rounded-lg bg-[var(--bg-hover)] flex items-center justify-center text-[var(--text-muted)] group-hover:text-[var(--text-primary)] transition">
              <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)] mt-2 leading-relaxed">
            Already have a world or modded folder on this PC? Link it in-place or restore an exported .zip in seconds.
          </p>
        </motion.button>
      </div>

      {/* Bottom Quick-Link Icon Strip */}
      <div className="px-4 py-3 border-t border-[var(--border-subtle)] flex items-center justify-around text-[var(--text-muted)]">
        <button
          type="button"
          onClick={onOpenBrowse}
          title="Content Hub"
          className="p-1.5 rounded-lg hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
        >
          <Box className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onOpenPlayit}
          title="Play with Friends (playit.gg)"
          className="p-1.5 rounded-lg hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
        >
          <Globe className={`w-4 h-4 ${primaryTunnel ? 'text-emerald-400' : ''}`} />
        </button>
        <button
          type="button"
          onClick={onOpenImportServer}
          title="Import Server"
          className="p-1.5 rounded-lg hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
        >
          <FolderInput className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onOpenJava}
          title="Java Runtimes"
          className="p-1.5 rounded-lg hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
        >
          <Coffee className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          title="Settings"
          className="p-1.5 rounded-lg hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
        >
          <Settings className="w-4 h-4" />
        </button>
      </div>
    </aside>
  );
}
