import { AnimatePresence, motion } from 'framer-motion';
import {
  Archive,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FolderCode,
  FolderOpen,
  Globe,
  Link2,
  Loader2,
  Lock,
  Network,
  Package,
  Play,
  Radio,
  RotateCw,
  Save,
  Settings2,
  Skull,
  Sliders,
  Smartphone,
  Square,
  Terminal,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import type { JavaInstallation, PlayitStatus, ServerRecord, ServerRuntimeStatus } from '../types';
import { EngineEmblem } from './EngineArt';
import { CopyAddressChip, LOADER_META, LoaderBadge, SpringToggle, StatusPill } from './badges';
import type { HubContentType } from './ContentHubView';
import { ConfirmModal } from './ConfirmModal';
import { ModalShell } from './ModalShell';
import {
  TailscaleJoinWizardModal,
  type TailscaleJoinTarget,
} from './TailscaleJoinWizardModal';
import { AutomationTab } from './server/AutomationTab';
import { BackupsTab } from './server/BackupsTab';
import { ConsoleTab } from './server/ConsoleTab';
import { FilesWorldsTab } from './server/FilesWorldsTab';
import { ModsTab } from './server/ModsTab';
import { PlayersTab } from './server/PlayersTab';
import { PropertiesTab } from './server/PropertiesTab';

interface ServerDetailViewProps {
  server: ServerRecord;
  javaInstallations: JavaInstallation[];
  playitStatus: PlayitStatus | null;
  onBack: () => void;
  onOpenPlayit: () => void;
  onOpenPublicServers?: () => void;
  onServerUpdated: (srv: ServerRecord) => void;
  onStatusUpdate: (serverId: string, status: ServerRuntimeStatus) => void;
  onDeleted: (serverId: string) => void;
  onBrowseForServer: (
    server: ServerRecord,
    initialQuery?: string,
    contentType?: HubContentType
  ) => void;
  onOpenExportServer: (server: ServerRecord) => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type DetailTab = 'console' | 'mods' | 'properties' | 'files' | 'players' | 'backups' | 'automation';

export function ServerDetailView({
  server,
  javaInstallations,
  playitStatus,
  onBack,
  onOpenPlayit,
  onOpenPublicServers,
  onServerUpdated,
  onStatusUpdate,
  onDeleted,
  onBrowseForServer,
  onOpenExportServer,
  onTasksStarted,
  onNotify,
}: ServerDetailViewProps) {
  const [tab, setTab] = useState<DetailTab>('console');
  const [initialFileToOpen, setInitialFileToOpen] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [crossplayBusy, setCrossplayBusy] = useState(false);
  const [visibilityBusy, setVisibilityBusy] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [copiedPublic, setCopiedPublic] = useState(false);
  const [copiedTs, setCopiedTs] = useState(false);

  // Per-server Connection Settings modal (playit.gg / Tailscale independent toggles)
  const [connModalOpen, setConnModalOpen] = useState(false);
  const [cmPlayit, setCmPlayit] = useState(true);
  const [cmTailscale, setCmTailscale] = useState(false);
  const [cmTsDomain, setCmTsDomain] = useState('');
  const [cmTsInvite, setCmTsInvite] = useState('');
  const [cmShowInvite, setCmShowInvite] = useState(false);
  const [cmSaving, setCmSaving] = useState(false);
  const [tsWizardTarget, setTsWizardTarget] = useState<TailscaleJoinTarget | null>(null);

  const cm = server.connection_methods;
  const playitEnabled = cm?.playit_enabled ?? true;
  const tailscaleEnabled = cm?.tailscale_enabled ?? false;
  const tailscaleAddr = cm?.tailscale_address || '';

  const openConnModal = () => {
    setCmPlayit(cm?.playit_enabled ?? true);
    setCmTailscale(cm?.tailscale_enabled ?? false);
    setCmTsDomain(cm?.tailscale_domain || '');
    setCmTsInvite('');
    setCmShowInvite(false);
    setConnModalOpen(true);
  };

  const handleSaveConnSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setCmSaving(true);
    try {
      const res = await api.updateServerConnectionMethods(server.id, {
        playit_enabled: cmPlayit,
        tailscale_enabled: cmTailscale,
        tailscale_domain: cmTsDomain.trim(),
        tailscale_invite_url: cmTsInvite.trim() || undefined,
      });
      onServerUpdated(res.server);
      setConnModalOpen(false);
      onNotify(`Saved connection settings for "${server.name}"`, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCmSaving(false);
    }
  };

  const openTailscaleWizard = () => {
    setTsWizardTarget({
      serverId: server.id,
      serverName: server.name,
      port: server.port,
      playitEnabled,
      playitAddress: matchedTunnel?.display_address || server.public_address || '',
      tailscaleDomain: cm?.tailscale_domain || '',
      tailscaleAddress: tailscaleAddr,
      hasInvite: Boolean(cm?.has_tailscale_invite),
      invitePossiblyExpired: Boolean(cm?.tailscale_invite_possibly_expired),
    });
  };

  const isPublicServer = server.visibility === 'public';

  const handleToggleVisibility = async () => {
    setVisibilityBusy(true);
    try {
      const next = isPublicServer ? 'private' : 'public';
      const res = await api.setServerVisibility(server.id, { visibility: next });
      if (res.needs_playit) {
        onNotify(
          'Open playit.gg tunnel first to make this server Public — opening Public Server Dashboard...',
          'error'
        );
        if (onOpenPublicServers) {
          onOpenPublicServers();
        } else {
          onOpenPlayit();
        }
        return;
      }
      if (res.server) onServerUpdated(res.server);
      onNotify(
        next === 'public'
          ? `"${server.name}" is now Public on the Server Dashboard!`
          : `"${server.name}" is now Private.`,
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setVisibilityBusy(false);
    }
  };

  const crossplay = server.crossplay;
  const crossplaySupported = Boolean(
    crossplay?.supported ?? ['crossplay', 'paper', 'fabric', 'neoforge'].includes(server.loader)
  );
  const crossplayEnabled = Boolean(crossplay?.enabled);
  const bedrockPort = crossplay?.bedrock_port || server.bedrock_port || 19132;

  const matchedTunnel = playitStatus?.running
    ? playitStatus.tunnels.find((t) => !t.is_disabled && t.local_port === server.port) ||
      playitStatus.tunnels.find((t) => !t.is_disabled) ||
      null
    : null;

  const handleToggleCrossplay = async () => {
    setCrossplayBusy(true);
    try {
      if (crossplayEnabled) {
        const res = await api.disableCrossplay(server.id);
        onServerUpdated(res.server);
        onNotify('Removed GeyserMC & Floodgate (Java + Bedrock crossplay disabled)', 'success');
      } else {
        await api.enableCrossplay(server.id, bedrockPort);
        onTasksStarted();
        onNotify(
          `Installing official GeyserMC + Floodgate for Bedrock crossplay (UDP :${bedrockPort})...`,
          'success'
        );
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCrossplayBusy(false);
    }
  };

  const rt = server.runtime;
  const isLive = rt.status === 'running' || rt.status === 'starting';
  const isStopping = rt.status === 'stopping';
  const isInstalling = server.install_status === 'installing';
  const meta = LOADER_META[server.loader];

  const runAction = async (fn: () => Promise<ServerRuntimeStatus>, successMsg: string) => {
    setActionBusy(true);
    try {
      const nextStatus = await fn();
      onStatusUpdate(server.id, nextStatus);
      onNotify(successMsg, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmDelete = async (deleteFiles?: boolean) => {
    setConfirmDeleteOpen(false);
    try {
      const res = await api.deleteServer(server.id, deleteFiles);
      onDeleted(server.id);
      onNotify(
        res.files_removed
          ? `Deleted "${server.name}" and its files`
          : `Unlinked "${server.name}" from ALauncher (original files kept)`,
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const tabs: Array<{ id: DetailTab; label: string; icon: typeof Terminal; badge?: number }> = [
    { id: 'console', label: 'Console', icon: Terminal },
    {
      id: 'mods',
      label: server.loader === 'paper' || server.loader === 'crossplay' ? 'Plugins' : 'Mods',
      icon: Package,
      badge: server.mod_count,
    },
    { id: 'properties', label: 'Properties', icon: Sliders },
    { id: 'files', label: 'Files & Worlds', icon: FolderCode },
    { id: 'players', label: 'Players', icon: Users, badge: rt.player_count || undefined },
    { id: 'backups', label: 'Backups', icon: Archive, badge: server.backup_count || undefined },
    { id: 'automation', label: 'Automation', icon: Clock },
  ];

  return (
    <div className="space-y-5">
      {/* Back breadcrumb */}
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition group cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5 group-hover:-translate-x-0.5 transition-transform" />
        <span>Back to Library</span>
      </button>

      {/* Rich Server Header Card */}
      <div className="relative overflow-hidden surface rounded-2xl px-5 pt-5 pb-0">
        <div
          className={`absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r ${meta.accentLine}`}
        />

        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 pb-5">
          <div className="flex items-start gap-4 min-w-0">
            <EngineEmblem loader={server.loader} size="lg" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)] truncate">
                  {server.name}
                </h1>
                <StatusPill status={rt.status} installStatus={server.install_status} />
                {server.linked && (
                  <span
                    title={`Linked external folder: ${server.path}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-[var(--bg-chip)] text-[var(--text-secondary)] border border-[var(--border-subtle)]"
                  >
                    <Link2 className="w-3 h-3" />
                    Linked
                  </span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <LoaderBadge loader={server.loader} />
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-[var(--bg-chip)] text-[var(--text-primary)] border border-[var(--border-subtle)]">
                  MC {server.mc_version}
                  {server.loader_version && server.loader !== 'vanilla'
                    ? ` · ${server.loader_version}`
                    : ''}
                </span>
                <CopyAddressChip port={server.port} />
                {crossplaySupported && (
                  <button
                    type="button"
                    disabled={crossplayBusy || isInstalling}
                    onClick={handleToggleCrossplay}
                    title={
                      crossplayEnabled
                        ? `Bedrock crossplay active on UDP :${bedrockPort} (${crossplay?.geyser_installed ? 'Geyser' : ''}${crossplay?.floodgate_installed ? ' + Floodgate' : ''}). Click to disable.`
                        : 'Install official GeyserMC + Floodgate so Bedrock players (Phone, Xbox, PS, Switch) can join'
                    }
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                      crossplayEnabled
                        ? 'bg-teal-500/15 text-teal-300 border-teal-400/35 hover:bg-teal-500/20'
                        : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                    }`}
                  >
                    {crossplayBusy ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Smartphone className="w-3 h-3" />
                    )}
                    <span>
                      {crossplayEnabled ? `Bedrock UDP :${bedrockPort}` : '+ Add Bedrock Crossplay'}
                    </span>
                  </button>
                )}
                {playitEnabled &&
                  (matchedTunnel ? (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(matchedTunnel.display_address).catch(() => {});
                        setCopiedPublic(true);
                        onNotify(`Copied playit.gg address: ${matchedTunnel.display_address}`, 'success');
                        window.setTimeout(() => setCopiedPublic(false), 1800);
                      }}
                      title="Copy public playit.gg address (recommended public default)"
                      className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-emerald-500/15 text-emerald-400 border border-emerald-500/35 hover:bg-emerald-500/20 transition cursor-pointer"
                    >
                      <Globe className="w-3 h-3" aria-hidden="true" />
                      <span>{matchedTunnel.display_address}</span>
                      {copiedPublic ? (
                        <Check className="w-3 h-3" aria-hidden="true" />
                      ) : (
                        <Copy className="w-3 h-3" aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={onOpenPlayit}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold accent-pill hover:opacity-90 transition cursor-pointer"
                    >
                      <Globe className="w-3 h-3" aria-hidden="true" />
                      <span>playit.gg Tunnel</span>
                    </button>
                  ))}
                {tailscaleEnabled && (
                  <div className="inline-flex items-center gap-1">
                    {tailscaleAddr && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(tailscaleAddr).catch(() => {});
                          setCopiedTs(true);
                          onNotify(`Copied Tailscale address: ${tailscaleAddr}`, 'success');
                          window.setTimeout(() => setCopiedTs(false), 1800);
                        }}
                        title="Copy full Tailscale MagicDNS .ts.net address"
                        className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-[var(--bg-chip)] text-[var(--text-primary)] border border-[var(--border-strong)] hover:border-[var(--accent)] transition cursor-pointer"
                      >
                        <Network className="w-3 h-3 accent-text" aria-hidden="true" />
                        <span>{tailscaleAddr}</span>
                        {copiedTs ? (
                          <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                        ) : (
                          <Copy className="w-3 h-3 text-[var(--text-muted)]" aria-hidden="true" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={openTailscaleWizard}
                      className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold accent-pill hover:opacity-90 transition cursor-pointer"
                    >
                      <Network className="w-3 h-3" aria-hidden="true" />
                      <span>Connect via Tailscale</span>
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  onClick={openConnModal}
                  title="Configure playit.gg and Tailscale connection methods for this server"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-chip)] text-[var(--text-secondary)] border border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition cursor-pointer"
                >
                  <Settings2 className="w-3 h-3 accent-text" aria-hidden="true" />
                  <span>Connection</span>
                </button>
                <button
                  type="button"
                  disabled={visibilityBusy}
                  onClick={handleToggleVisibility}
                  title={
                    isPublicServer
                      ? 'Server is Public on the Server Dashboard — click to switch to Private'
                      : 'Server is Private — click to make Public via playit.gg'
                  }
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border transition cursor-pointer ${
                    isPublicServer
                      ? 'bg-emerald-500/18 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25'
                      : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {visibilityBusy ? (
                    <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                  ) : isPublicServer ? (
                    <Radio className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <Lock className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>{isPublicServer ? 'Public' : 'Private'}</span>
                </button>
                <span className="text-xs font-mono text-[var(--text-muted)]">
                  {(server.max_ram_mb / 1024).toFixed(1)} GB RAM
                </span>
                <button
                  type="button"
                  onClick={() => onBrowseForServer(server, undefined, 'datapack')}
                  title="Browse & 1-click install Datapacks & Worlds in Content Hub for this server"
                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--bg-chip)] text-[var(--text-primary)] border border-[var(--border-strong)] hover:border-[var(--accent)] hover:text-[var(--accent-light)] transition cursor-pointer"
                >
                  <Package className="w-3 h-3 accent-text" />
                  <span>+ Worlds / Datapacks</span>
                </button>
              </div>
              {server.install_error && (
                <div className="mt-2 text-xs text-[#fda4af] bg-[#f43f5e]/12 border border-[#f43f5e]/30 rounded-xl px-3 py-2">
                  Install error: {server.install_error}
                </div>
              )}
            </div>
          </div>

          {/* Power & Utility Actions */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!isLive && !isStopping ? (
              <button
                type="button"
                disabled={actionBusy || isInstalling}
                onClick={() => runAction(() => api.startServer(server.id), `Starting ${server.name}...`)}
                className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{isInstalling ? 'Installing...' : 'Start Server'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => runAction(() => api.restartServer(server.id), `Restarting ${server.name}...`)}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <RotateCw className="w-3.5 h-3.5 text-[#fbbf24]" />
                  <span>Restart</span>
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => runAction(() => api.stopServer(server.id, false), `Stopping ${server.name}...`)}
                  className="btn-danger inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>Stop</span>
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  title="Force kill process"
                  onClick={() => runAction(() => api.stopServer(server.id, true), `Force killed ${server.name}`)}
                  className="btn-danger p-2.5 rounded-xl cursor-pointer"
                >
                  <Skull className="w-3.5 h-3.5" />
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => onOpenExportServer(server)}
              className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#38bdf8]" />
              <span>Export</span>
            </button>

            <button
              type="button"
              onClick={() => api.openServerFolder(server.id).catch(() => {})}
              title="Open server folder in Explorer"
              className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#a3acb9]" />
              <span className="hidden sm:inline">Folder</span>
            </button>

            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              title={server.linked ? 'Remove / unlink server' : 'Delete server'}
              className="btn-secondary p-2.5 rounded-xl text-[#8c95a6] hover:text-[#fda4af] hover:border-[#f43f5e]/40 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Animated Sliding Underline Tabs */}
        <div className="border-t border-[var(--border-subtle)] -mx-5 px-5 flex items-center gap-1 overflow-x-auto bg-[var(--bg-inset)]/40">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`relative inline-flex items-center gap-2 px-4 py-3 text-[13px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${active ? 'accent-text' : 'text-[var(--text-muted)]'}`} />
                <span>{t.label}</span>
                {typeof t.badge === 'number' && (
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                      active
                        ? 'accent-pill'
                        : 'bg-[var(--bg-chip)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
                {active && (
                  <motion.div
                    layoutId="server-tab-underline"
                    transition={{ type: 'spring', stiffness: 480, damping: 35 }}
                    className="absolute inset-x-2 bottom-0 h-[2.5px] rounded-full accent-bar"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Animated Tab Panel Transition */}
      <AnimatePresence mode="wait">
        <motion.div
          key={tab}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
        >
          {tab === 'console' && (
            <ConsoleTab
              server={server}
              onStatusUpdate={(st) => onStatusUpdate(server.id, st)}
              onOpenTab={(next) => setTab(next)}
              onOpenCrashFile={(path) => {
                setInitialFileToOpen(path);
                setTab('files');
              }}
              onBrowseModQuery={(q) => onBrowseForServer(server, q)}
              onServerUpdated={onServerUpdated}
              onTasksStarted={onTasksStarted}
              onNotify={onNotify}
            />
          )}
          {tab === 'mods' && (
            <ModsTab
              server={server}
              onBrowseForServer={() => onBrowseForServer(server)}
              onTasksStarted={onTasksStarted}
              onNotify={onNotify}
            />
          )}
          {tab === 'properties' && (
            <PropertiesTab
              server={server}
              javaInstallations={javaInstallations}
              onServerUpdated={onServerUpdated}
              onTasksStarted={onTasksStarted}
              onNotify={onNotify}
            />
          )}
          {tab === 'files' && (
            <FilesWorldsTab
              server={server}
              initialFilePath={initialFileToOpen}
              onBrowseContent={(type) => onBrowseForServer(server, undefined, type)}
              onTasksStarted={onTasksStarted}
              onNotify={onNotify}
            />
          )}
          {tab === 'players' && <PlayersTab server={server} onNotify={onNotify} />}
          {tab === 'backups' && (
            <BackupsTab server={server} onTasksStarted={onTasksStarted} onNotify={onNotify} />
          )}
          {tab === 'automation' && (
            <AutomationTab
              server={server}
              onServerUpdated={onServerUpdated}
              onNotify={onNotify}
            />
          )}
        </motion.div>
      </AnimatePresence>

      <ConfirmModal
        open={confirmDeleteOpen}
        title={server.linked ? `Unlink "${server.name}"?` : `Delete "${server.name}"?`}
        description={
          server.linked
            ? `This server is linked to "${server.path}".\nUnlinking removes it from ALauncher while keeping your files intact on disk.`
            : 'This permanently deletes the server folder, world saves, mods, and backups. This cannot be undone.'
        }
        confirmLabel={server.linked ? 'Unlink (keep files)' : 'Delete server'}
        secondaryLabel={server.linked ? 'Delete files too' : undefined}
        tone={server.linked ? 'warning' : 'danger'}
        onConfirm={() => handleConfirmDelete(server.linked ? false : true)}
        onSecondary={server.linked ? () => handleConfirmDelete(true) : undefined}
        onCancel={() => setConfirmDeleteOpen(false)}
      />

      {/* Per-Server Connection Settings Modal */}
      <ModalShell
        open={connModalOpen}
        onClose={() => setConnModalOpen(false)}
        maxWidth="max-w-lg"
        ariaLabelledBy="conn-methods-title"
      >
        <form onSubmit={handleSaveConnSettings} className="p-6 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1
                id="conn-methods-title"
                className="font-display text-base font-bold text-[var(--text-primary)]"
              >
                Connection Methods — {server.name}
              </h1>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Enable playit.gg only, Tailscale only, or both side-by-side on TCP :{server.port}
                {crossplayEnabled ? ` + Bedrock UDP :${bedrockPort}` : ''}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setConnModalOpen(false)}
              aria-label="Close connection settings dialog"
              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-2.5">
            <div className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  playit.gg (Recommended Public Default)
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Hides your real home IP. Safe for public or untrusted players.
                </div>
              </div>
              <SpringToggle checked={cmPlayit} onChange={() => setCmPlayit((v) => !v)} />
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[var(--text-primary)]">
                  Tailscale (Optional — Trusted Groups Only)
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Exposes physical IPs for P2P. Enable only for trusted players.
                </div>
              </div>
              <SpringToggle checked={cmTailscale} onChange={() => setCmTailscale((v) => !v)} />
            </div>
          </div>

          {cmTailscale && (
            <div className="space-y-3 pt-1">
              <div>
                <label htmlFor="srv-ts-domain" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Full Tailscale MagicDNS Domain (<code className="font-mono">.ts.net</code>)
                </label>
                <input
                  id="srv-ts-domain"
                  type="text"
                  value={cmTsDomain}
                  onChange={(e) => setCmTsDomain(e.target.value)}
                  placeholder="my-pc.tail1234.ts.net"
                  className="input-field w-full px-3 py-2 rounded-xl text-xs font-mono"
                />
              </div>
              <div>
                <label htmlFor="srv-ts-invite" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                  Reusable Tailscale Share Link (treated like a password — never logged)
                </label>
                <div className="relative">
                  <input
                    id="srv-ts-invite"
                    type={cmShowInvite ? 'text' : 'password'}
                    value={cmTsInvite}
                    onChange={(e) => setCmTsInvite(e.target.value)}
                    placeholder={
                      cm?.has_tailscale_invite
                        ? 'Saved — leave blank to keep, or paste a fresh link to replace'
                        : 'https://login.tailscale.com/admin/invite/...'
                    }
                    className="input-field w-full pr-9 px-3 py-2 rounded-xl text-xs font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setCmShowInvite((v) => !v)}
                    aria-label={cmShowInvite ? 'Hide share link' : 'Show share link'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {cmShowInvite ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-1">
                  Up to 1,000 uses; unused links expire after 30 days.
                </p>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => setConnModalOpen(false)}
              className="btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={cmSaving}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              {cmSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Save Settings</span>
            </button>
          </div>
        </form>
      </ModalShell>

      {/* Guided 5-Step Tailscale Join Modal */}
      <TailscaleJoinWizardModal
        target={tsWizardTarget}
        onClose={() => setTsWizardTarget(null)}
        onSwitchToPlayit={(addr) => {
          if (addr) {
            navigator.clipboard.writeText(addr).catch(() => {});
            onNotify(`Switched to playit.gg — copied ${addr}`, 'success');
          } else {
            onOpenPlayit();
          }
        }}
        onServerUpdated={onServerUpdated}
        onTasksStarted={onTasksStarted}
        onNotify={onNotify}
      />
    </div>
  );
}
