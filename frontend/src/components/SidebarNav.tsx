import {
  Archive,
  Coffee,
  Compass,
  Cpu,
  ExternalLink,
  Globe,
  HardDrive,
  Home,
  MemoryStick,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Radio,
  Scale,
  Settings,
} from 'lucide-react';
import type { PlayitStatus, ServerRecord, SystemInfo } from '../types';
import { EngineEmblem } from './EngineArt';

export type ActivePage =
  | 'home'
  | 'library'
  | 'public'
  | 'browse'
  | 'playit'
  | 'server'
  | 'java'
  | 'settings'
  | 'legal';

interface SidebarNavProps {
  activePage: ActivePage;
  selectedServerId: string | null;
  servers: ServerRecord[];
  systemInfo: SystemInfo | null;
  playitStatus: PlayitStatus | null;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelectPage: (page: ActivePage) => void;
  onSelectServer: (id: string) => void;
  onOpenCreate: () => void;
}

export function SidebarNav({
  activePage,
  selectedServerId,
  servers,
  systemInfo,
  playitStatus,
  collapsed,
  onToggleCollapse,
  onSelectPage,
  onSelectServer,
  onOpenCreate,
}: SidebarNavProps) {
  const javaMissing = Boolean(systemInfo && systemInfo.java_count === 0);
  const playitOnline = Boolean(playitStatus?.running && playitStatus?.phase === 'running');
  const host = systemInfo?.host;

  const navItems: Array<{
    id: ActivePage;
    label: string;
    icon: typeof Home;
    badgeText?: string;
    statusLabel?: { text: string; tone: 'amber' | 'green' };
  }> = [
    { id: 'home', label: 'Dashboard', icon: Home },
    {
      id: 'library',
      label: 'Servers',
      icon: Archive,
      badgeText: servers.length > 0 ? String(servers.length) : undefined,
    },
    {
      id: 'public',
      label: 'Public Servers',
      icon: Radio,
      statusLabel: servers.some((s) => s.visibility === 'public')
        ? { text: 'Live', tone: 'green' }
        : undefined,
    },
    { id: 'browse', label: 'Discover', icon: Compass },
    {
      id: 'playit',
      label: 'Multiplayer',
      icon: Globe,
      statusLabel: playitOnline ? { text: 'Live', tone: 'green' } : undefined,
    },
    {
      id: 'java',
      label: 'Java Runtimes',
      icon: Coffee,
      statusLabel: javaMissing ? { text: 'Setup', tone: 'amber' } : undefined,
    },
  ];

  return (
    <aside
      aria-label="Workspace sidebar"
      className={`sidebar-shell shrink-0 flex flex-col justify-between overflow-hidden transition-[width] duration-200 select-none ${
        collapsed ? 'w-[68px]' : 'w-[240px]'
      }`}
    >
      {/* Top Primary Navigation + Pinned Servers */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* Workspace Header / Collapse Toggle */}
        <div
          className={`px-3 pt-3 pb-2 flex items-center ${
            collapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          {!collapsed && (
            <span className="px-2 text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
              Navigation
            </span>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Primary Navigation Links */}
        <nav aria-label="Primary" className="px-2.5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectPage(item.id)}
                aria-current={isActive ? 'page' : undefined}
                aria-label={collapsed ? item.label : undefined}
                title={collapsed ? item.label : undefined}
                className={`relative w-full flex items-center gap-2.5 rounded-xl text-left transition cursor-pointer ${
                  collapsed ? 'justify-center h-10 px-0' : 'px-3 py-2.5'
                } ${
                  isActive
                    ? 'bg-[rgba(var(--accent-rgb),0.15)] text-[var(--text-primary)] font-semibold'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] font-medium'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r-full bg-[var(--accent)]"
                  />
                )}
                <Icon
                  className={`w-[18px] h-[18px] shrink-0 ${isActive ? 'accent-text' : ''}`}
                  aria-hidden="true"
                />
                {!collapsed && (
                  <span className="text-[13px] truncate flex-1">{item.label}</span>
                )}
                {!collapsed && item.badgeText && (
                  <span className="px-1.5 py-0.5 rounded-md text-[11px] font-mono font-semibold bg-[var(--bg-chip)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                    {item.badgeText}
                  </span>
                )}
                {item.statusLabel && !collapsed && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[11px] font-semibold shrink-0 ${
                      item.statusLabel.tone === 'amber'
                        ? 'titlebar-warn-btn'
                        : 'bg-emerald-500/18 text-emerald-300 border border-emerald-500/35'
                    }`}
                  >
                    {item.statusLabel.text}
                  </span>
                )}
                {item.statusLabel && collapsed && (
                  <span
                    aria-hidden="true"
                    className={`absolute top-2 right-2 w-2 h-2 rounded-full ${
                      item.statusLabel.tone === 'amber' ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Pinned Servers Quick List */}
        <div className="mt-4 pt-3 border-t border-[var(--border-subtle)] flex-1 min-h-0 flex flex-col overflow-hidden">
          <div
            className={`px-3 pb-2 flex items-center ${
              collapsed ? 'justify-center' : 'justify-between'
            }`}
          >
            {!collapsed && (
              <span className="px-1.5 text-[10px] font-bold uppercase tracking-widest text-[var(--text-muted)]">
                My Servers
              </span>
            )}
            <button
              type="button"
              onClick={onOpenCreate}
              aria-label="Create new server"
              title="Create new server"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold accent-pill hover:brightness-110 transition cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              {!collapsed && <span>New</span>}
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 space-y-1 pb-2">
            {servers.length === 0 ? (
              !collapsed && (
                <div className="px-3 py-3 rounded-xl border border-dashed border-[var(--border-subtle)] text-[11px] text-[var(--text-muted)] leading-relaxed">
                  No servers yet. Click <strong>New</strong> above to create one.
                </div>
              )
            ) : (
              servers.map((srv) => {
                const isSelected = activePage === 'server' && selectedServerId === srv.id;
                const isLive =
                  srv.runtime.status === 'running' || srv.runtime.status === 'starting';
                return (
                  <button
                    key={srv.id}
                    type="button"
                    onClick={() => onSelectServer(srv.id)}
                    aria-current={isSelected ? 'page' : undefined}
                    aria-label={`${srv.name} (${srv.loader} ${srv.mc_version}, ${
                      isLive ? 'online' : 'offline'
                    })`}
                    title={`${srv.name} (${srv.loader} ${srv.mc_version})`}
                    className={`relative w-full flex items-center gap-2.5 rounded-xl text-left transition cursor-pointer ${
                      collapsed ? 'justify-center p-1.5' : 'px-2.5 py-2'
                    } ${
                      isSelected
                        ? 'bg-[rgba(var(--accent-rgb),0.15)] text-[var(--text-primary)]'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <EngineEmblem loader={srv.loader} size="sm" />
                      <span
                        aria-hidden="true"
                        className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[var(--bg-sidebar)] ${
                          isLive ? 'bg-emerald-400' : 'bg-slate-500'
                        }`}
                      />
                    </div>
                    {!collapsed && (
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1.5">
                          <span className="text-xs font-semibold text-[var(--text-primary)] truncate">
                            {srv.name}
                          </span>
                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              isLive ? 'text-emerald-400' : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {isLive ? 'Live' : 'Off'}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                          {srv.loader} · {srv.mc_version}
                        </div>
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Bottom Compact Host Telemetry + Utility Nav */}
      <div className="shrink-0 border-t border-[var(--border-subtle)] p-2.5 space-y-2">
        {/* Compact Host Telemetry (only when expanded) */}
        {!collapsed && host && (
          <div className="px-3 py-2.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-1.5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <span>Host Machine</span>
              {playitOnline && (
                <span className="text-emerald-400 font-mono normal-case">playit live</span>
              )}
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono">
              <div className="flex items-center gap-1 text-[var(--text-secondary)]" title="CPU Usage">
                <Cpu className="w-3 h-3 accent-text shrink-0" aria-hidden="true" />
                <span>{Math.round(host.cpu_percent)}%</span>
              </div>
              <div className="flex items-center gap-1 text-[var(--text-secondary)]" title="Host RAM Used">
                <MemoryStick className="w-3 h-3 accent-text shrink-0" aria-hidden="true" />
                <span>{host.ram_used_gb.toFixed(0)}G</span>
              </div>
              <div className="flex items-center gap-1 text-[var(--text-secondary)]" title="Disk Free">
                <HardDrive className="w-3 h-3 accent-text shrink-0" aria-hidden="true" />
                <span>{Math.round(host.disk_free_gb)}G</span>
              </div>
            </div>
          </div>
        )}

        {/* Utility Links: Settings + Legal & About */}
        <nav aria-label="Secondary" className="space-y-1">
          <button
            type="button"
            onClick={() => onSelectPage('settings')}
            aria-current={activePage === 'settings' ? 'page' : undefined}
            aria-label={collapsed ? 'Settings' : undefined}
            title={collapsed ? 'Settings' : undefined}
            className={`w-full flex items-center gap-2.5 rounded-xl transition cursor-pointer ${
              collapsed ? 'justify-center h-9 px-0' : 'px-3 py-2'
            } ${
              activePage === 'settings'
                ? 'bg-[rgba(var(--accent-rgb),0.15)] text-[var(--text-primary)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span className="text-xs font-medium">Settings</span>}
          </button>

          <button
            type="button"
            onClick={() => onSelectPage('legal')}
            aria-current={activePage === 'legal' ? 'page' : undefined}
            aria-label={collapsed ? 'Legal, Privacy & About' : undefined}
            title={collapsed ? 'Legal, Privacy & About' : undefined}
            className={`w-full flex items-center gap-2.5 rounded-xl transition cursor-pointer ${
              collapsed ? 'justify-center h-9 px-0' : 'px-3 py-2'
            } ${
              activePage === 'legal'
                ? 'bg-[rgba(var(--accent-rgb),0.15)] text-[var(--text-primary)] font-semibold'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
            }`}
          >
            <Scale className="w-4 h-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span className="text-xs font-medium">Legal &amp; About</span>}
          </button>
        </nav>

        {/* Official Website & Non-Affiliation Micro Footer */}
        {!collapsed && (
          <footer className="px-2 pt-2 border-t border-[var(--border-subtle)] space-y-1">
            <a
              href="https://kuralauncher.ai.studio/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-semibold accent-text hover:underline"
            >
              <span>kuralauncher.ai.studio</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
            <p className="text-[11px] font-medium text-[var(--text-muted)] leading-snug">
              Not an official Minecraft product.
            </p>
          </footer>
        )}
      </div>
    </aside>
  );
}
