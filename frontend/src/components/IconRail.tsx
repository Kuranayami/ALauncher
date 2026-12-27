import { motion } from 'framer-motion';
import {
  Archive,
  Box,
  Coffee,
  Globe,
  LayoutGrid,
  Plus,
  Settings,
} from 'lucide-react';
import type { ServerRecord } from '../types';
import { EngineEmblem } from './EngineArt';

export type ActivePage = 'home' | 'browse' | 'library' | 'playit' | 'server' | 'java' | 'settings';

interface IconRailProps {
  activePage: ActivePage;
  selectedServerId: string | null;
  servers: ServerRecord[];
  javaMissing: boolean;
  playitOnline: boolean;
  onSelectPage: (page: ActivePage) => void;
  onSelectServer: (id: string) => void;
  onOpenCreate: () => void;
}

export function IconRail({
  activePage,
  selectedServerId,
  servers,
  javaMissing,
  playitOnline,
  onSelectPage,
  onSelectServer,
  onOpenCreate,
}: IconRailProps) {
  const navButtons: Array<{
    id: ActivePage;
    label: string;
    icon: typeof LayoutGrid;
    dotWarn?: boolean;
    dotLive?: boolean;
  }> = [
    { id: 'home', label: 'Home', icon: LayoutGrid },
    { id: 'browse', label: 'Content Hub', icon: Box },
    { id: 'library', label: 'Library (Servers)', icon: Archive },
    { id: 'playit', label: 'Play with Friends (playit.gg)', icon: Globe, dotLive: playitOnline },
    { id: 'java', label: 'Java Runtimes', icon: Coffee, dotWarn: javaMissing },
  ];

  return (
    <aside className="w-[64px] shrink-0 flex flex-col items-center py-2.5 gap-2 select-none">
      {/* Brand Avatar Tile */}
      <motion.button
        type="button"
        whileHover={{ scale: 1.05 }}
        whileTap={{ scale: 0.94 }}
        onClick={() => onSelectPage('home')}
        title="ALauncher Home"
        className="w-10 h-10 rounded-xl flex items-center justify-center mb-1 cursor-pointer transition"
        style={{
          background: 'linear-gradient(135deg, var(--accent) 0%, var(--accent-strong) 100%)',
          boxShadow: '0 6px 18px -4px rgba(var(--accent-rgb), 0.55)',
          color: 'var(--accent-ink)',
        }}
      >
        <svg viewBox="0 0 28 28" className="w-5 h-5" fill="none">
          <path
            d="M14 3L24 8.75V19.25L14 25L4 19.25V8.75L14 3Z"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M9.6 18.2L14 9.2L18.4 18.2M11.3 15.4H16.7"
            stroke="currentColor"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </motion.button>

      {/* Primary Icon Stack */}
      <nav className="flex flex-col items-center gap-1.5">
        {navButtons.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={item.label}
              onClick={() => onSelectPage(item.id)}
              className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer group ${
                isActive
                  ? 'text-[var(--accent-ink)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {isActive && (
                <motion.div
                  layoutId="rail-active-square"
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  className="absolute inset-0 rounded-xl"
                  style={{
                    background: 'linear-gradient(180deg, var(--accent) 0%, var(--accent-strong) 100%)',
                    boxShadow: '0 6px 18px -4px rgba(var(--accent-rgb), 0.65)',
                  }}
                />
              )}
              <Icon className="relative z-10 w-[19px] h-[19px]" />
              {item.dotLive && !isActive && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[var(--bg-frame)]" />
              )}
              {item.dotWarn && !isActive && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400 ring-2 ring-[var(--bg-frame)]" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Divider + Quick Create (+) */}
      <div className="w-7 h-px bg-[var(--border-subtle)] my-1" />

      <motion.button
        type="button"
        whileHover={{ scale: 1.07 }}
        whileTap={{ scale: 0.93 }}
        onClick={onOpenCreate}
        title="New Server Instance"
        className="w-10 h-10 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
      >
        <Plus className="w-5 h-5" />
      </motion.button>

      {/* Pinned Server Instance Icons */}
      <div className="flex-1 w-full flex flex-col items-center gap-2 overflow-y-auto py-1 px-2">
        {servers.map((srv) => {
          const isSelected = activePage === 'server' && selectedServerId === srv.id;
          const isLive = srv.runtime.status === 'running' || srv.runtime.status === 'starting';
          return (
            <motion.button
              key={srv.id}
              type="button"
              whileHover={{ scale: 1.08 }}
              whileTap={{ scale: 0.94 }}
              onClick={() => onSelectServer(srv.id)}
              title={`${srv.name} (${srv.loader} ${srv.mc_version}) — ${srv.runtime.status}`}
              className={`relative rounded-xl p-0.5 transition cursor-pointer ${
                isSelected
                  ? 'ring-2 ring-[var(--accent)]'
                  : isLive
                  ? 'ring-2 ring-[#22c55e]'
                  : 'opacity-80 hover:opacity-100'
              }`}
            >
              <EngineEmblem loader={srv.loader} size="sm" />
              {isLive && (
                <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-[#22c55e] ring-2 ring-[var(--bg-frame)]" />
              )}
            </motion.button>
          );
        })}
      </div>

      {/* Bottom Settings Icon */}
      <button
        type="button"
        title="Settings"
        onClick={() => onSelectPage('settings')}
        className={`relative w-10 h-10 rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
          activePage === 'settings'
            ? 'text-[var(--accent-ink)]'
            : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
        }`}
      >
        {activePage === 'settings' && (
          <motion.div
            layoutId="rail-active-square"
            transition={{ type: 'spring', stiffness: 460, damping: 32 }}
            className="absolute inset-0 rounded-xl"
            style={{
              background: 'linear-gradient(180deg, var(--accent) 0%, var(--accent-strong) 100%)',
              boxShadow: '0 6px 18px -4px rgba(var(--accent-rgb), 0.65)',
            }}
          />
        )}
        <Settings className="relative z-10 w-[19px] h-[19px]" />
      </button>
    </aside>
  );
}
