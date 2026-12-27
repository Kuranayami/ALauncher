import { motion } from 'framer-motion';
import { Check, Copy, Monitor, Server as ServerIcon, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import type { LoaderType, ModEnvironment, ServerStatus } from '../types';
import { EngineEmblem } from './EngineArt';

export const LOADER_META: Record<
  LoaderType,
  {
    label: string;
    short: string;
    tagline: string;
    dotColor: string;
    accentLine: string;
    badgeClass: string;
  }
> = {
  vanilla: {
    label: 'Vanilla',
    short: 'VN',
    tagline: 'Pure official Mojang Minecraft server',
    dotColor: 'bg-[#34d399]',
    accentLine: 'from-[#34d399] to-[#16a34a]',
    badgeClass: 'bg-[#22c55e]/15 text-[#86efac] border-[#34d399]/30',
  },
  fabric: {
    label: 'Fabric',
    short: 'FB',
    tagline: 'Ultra-fast lightweight modern mod loader',
    dotColor: 'bg-[#f5c26b]',
    accentLine: 'from-[#fbbf24] to-[#d97706]',
    badgeClass: 'bg-[#f59e0b]/15 text-[#fde68a] border-[#fbbf24]/30',
  },
  forge: {
    label: 'Forge',
    short: 'FG',
    tagline: 'Classic mod & CurseForge modpack engine',
    dotColor: 'bg-[#818cf8]',
    accentLine: 'from-[#818cf8] to-[#4f46e5]',
    badgeClass: 'bg-[#6366f1]/15 text-[#c7d2fe] border-[#818cf8]/30',
  },
  neoforge: {
    label: 'NeoForge',
    short: 'NF',
    tagline: 'Next-gen Forge fork for MC 1.20.4 – 26.x',
    dotColor: 'bg-[#fb923c]',
    accentLine: 'from-[#fb923c] to-[#ea580c]',
    badgeClass: 'bg-[#f97316]/15 text-[#fed7aa] border-[#fb923c]/30',
  },
  paper: {
    label: 'Paper',
    short: 'PP',
    tagline: 'High-TPS server for Spigot & Paper plugins',
    dotColor: 'bg-[#38bdf8]',
    accentLine: 'from-[#38bdf8] to-[#0284c7]',
    badgeClass: 'bg-[#0ea5e9]/15 text-[#bae6fd] border-[#38bdf8]/30',
  },
  crossplay: {
    label: 'Crossplay',
    short: 'CP',
    tagline: 'Java + Bedrock together (Paper + GeyserMC + Floodgate)',
    dotColor: 'bg-[#2dd4bf]',
    accentLine: 'from-[#2dd4bf] to-[#0ea5e9]',
    badgeClass: 'bg-[#14b8a6]/15 text-[#99f6e4] border-[#2dd4bf]/35',
  },
};

export function LoaderMonogram({
  loader,
  size = 'md',
}: {
  loader: LoaderType;
  size?: 'sm' | 'md' | 'lg';
}) {
  return <EngineEmblem loader={loader} size={size} />;
}

export function LoaderBadge({ loader }: { loader: LoaderType | string }) {
  const meta = LOADER_META[loader as LoaderType] || {
    label: loader,
    dotColor: 'bg-zinc-400',
    badgeClass: 'bg-white/[0.06] text-zinc-200 border-white/10',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${meta.badgeClass}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotColor}`} />
      {meta.label}
    </span>
  );
}

export function StatusDot({
  status,
  installStatus,
}: {
  status: ServerStatus;
  installStatus?: 'installing' | 'ready' | 'error';
}) {
  if (installStatus === 'installing') {
    return (
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="animate-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[#38bdf8]" />
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#38bdf8]" />
      </span>
    );
  }
  if (installStatus === 'error' || status === 'crashed') {
    return (
      <span className="inline-flex rounded-full h-2.5 w-2.5 bg-[#f43f5e] shadow-[0_0_10px_rgba(244,63,94,0.8)] shrink-0" />
    );
  }
  if (status === 'running') {
    return (
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="animate-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[#22c55e]" />
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#34d399] shadow-[0_0_10px_rgba(52,211,153,0.9)]" />
      </span>
    );
  }
  if (status === 'starting' || status === 'stopping') {
    return (
      <span className="relative flex h-2.5 w-2.5 shrink-0">
        <span className="animate-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[#fbbf24]" />
        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#fbbf24]" />
      </span>
    );
  }
  return <span className="inline-flex rounded-full h-2.5 w-2.5 bg-[#464e61] shrink-0" />;
}

export function StatusPill({
  status,
  installStatus,
}: {
  status: ServerStatus;
  installStatus?: 'installing' | 'ready' | 'error';
}) {
  let label = 'Offline';
  let cls = 'bg-white/[0.04] text-[#98a2b3] border-white/[0.09]';

  if (installStatus === 'installing') {
    label = 'Installing';
    cls = 'bg-[#0ea5e9]/15 text-[#7dd3fc] border-[#38bdf8]/30';
  } else if (installStatus === 'error') {
    label = 'Install failed';
    cls = 'bg-[#f43f5e]/15 text-[#fda4af] border-[#f43f5e]/30';
  } else if (status === 'running') {
    label = 'Online';
    cls = 'bg-[#22c55e]/15 text-[#86efac] border-[#34d399]/35';
  } else if (status === 'starting') {
    label = 'Starting';
    cls = 'bg-[#f59e0b]/15 text-[#fde68a] border-[#fbbf24]/30';
  } else if (status === 'stopping') {
    label = 'Stopping';
    cls = 'bg-[#f59e0b]/15 text-[#fde68a] border-[#fbbf24]/30';
  } else if (status === 'crashed') {
    label = 'Crashed';
    cls = 'bg-[#f43f5e]/15 text-[#fda4af] border-[#f43f5e]/30';
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${cls}`}
    >
      <StatusDot status={status} installStatus={installStatus} />
      {label}
    </span>
  );
}

export function CopyAddressChip({ port }: { port: number }) {
  const [copied, setCopied] = useState(false);
  const addr = `localhost:${port}`;
  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(addr).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.96 }}
      onClick={handleCopy}
      title="Copy server address"
      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[var(--bg-input)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] hover:border-[var(--accent)]/50 text-[11px] font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
    >
      <span>{addr}</span>
      {copied ? (
        <Check className="w-3 h-3 accent-text" />
      ) : (
        <Copy className="w-3 h-3 text-[var(--text-muted)]" />
      )}
    </motion.button>
  );
}

export function ModSideBadge({
  environment,
  reason,
}: {
  environment?: ModEnvironment;
  reason?: string;
}) {
  if (environment === 'client_only') {
    return (
      <span
        title={reason || 'Client-only mod — disable on dedicated servers to prevent crashes'}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#f43f5e]/15 text-[#fda4af] border border-[#f43f5e]/35"
      >
        <Monitor className="w-2.5 h-2.5" />
        Client-only
      </span>
    );
  }
  if (environment === 'server_only') {
    return (
      <span
        title={reason || 'Server-only mod'}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#0ea5e9]/15 text-[#7dd3fc] border border-[#38bdf8]/30"
      >
        <ServerIcon className="w-2.5 h-2.5" />
        Server-only
      </span>
    );
  }
  if (environment === 'both') {
    return (
      <span
        title={reason || 'Server-compatible mod'}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#22c55e]/12 text-[#86efac] border border-[#34d399]/25"
      >
        <ShieldCheck className="w-2.5 h-2.5" />
        Server OK
      </span>
    );
  }
  return null;
}

export function SpringToggle({
  checked,
  onChange,
  title,
}: {
  checked: boolean;
  onChange: () => void;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      title={title}
      onClick={onChange}
      style={
        checked
          ? {
              backgroundColor: 'var(--accent)',
              borderColor: 'rgba(var(--accent-rgb), 0.6)',
              boxShadow: '0 0 14px -2px rgba(var(--accent-rgb), 0.65)',
            }
          : undefined
      }
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors duration-200 cursor-pointer border ${
        checked ? '' : 'bg-[#2a3040]/70 border-[var(--border-subtle)]'
      }`}
    >
      <motion.span
        initial={false}
        animate={{ x: checked ? 20 : 0 }}
        transition={{ type: 'spring', stiffness: 560, damping: 32 }}
        className="h-[18px] w-[18px] rounded-full bg-white shadow-md block"
      />
    </button>
  );
}
