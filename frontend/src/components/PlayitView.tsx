import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  Network,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Terminal,
  Unlink,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { api, formatBytes } from '../api';
import type { PlayitStatus, RemoteShareStatus, ServerRecord } from '../types';
import { ConfirmModal } from './ConfirmModal';
import { EngineEmblem } from './EngineArt';
import { RemoteSharePanel } from './RemoteSharePanel';
import { TailscalePanel } from './TailscalePanel';

interface PlayitViewProps {
  status: PlayitStatus | null;
  remoteStatus: RemoteShareStatus | null;
  isDesktopApp: boolean;
  isRemoteSession: boolean;
  servers: ServerRecord[];
  onStatusChange: (next: PlayitStatus) => void;
  onRemoteStatusChange: (next: RemoteShareStatus) => void;
  onServerUpdated?: (srv: ServerRecord) => void;
  onSelectServer: (id: string) => void;
  onStartServer: (id: string) => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function PlayitView({
  status,
  remoteStatus,
  isDesktopApp,
  isRemoteSession,
  servers,
  onStatusChange,
  onRemoteStatusChange,
  onServerUpdated,
  onSelectServer,
  onStartServer,
  onTasksStarted,
  onNotify,
}: PlayitViewProps) {
  const [subTab, setSubTab] = useState<'game' | 'share' | 'tailscale'>('game');
  const [busy, setBusy] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);

  const installed = Boolean(status?.installed);
  const running = Boolean(status?.running);
  const phase = status?.phase || 'offline';
  const tunnels = status?.tunnels || [];
  const claim = status?.claim;
  const needsClaim =
    running && (phase === 'waiting_for_secret' || phase === 'has_invalid_secret' || Boolean(claim?.active));

  const copyText = (key: string, text: string, label: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    onNotify(`Copied ${label} to clipboard`, 'success');
    window.setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  };

  const handleInstall = async () => {
    setBusy('install');
    try {
      await api.installPlayit();
      onTasksStarted();
      onNotify('Downloading official SHA-256 verified playit.gg agent...', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleStart = async () => {
    setBusy('start');
    try {
      const next = await api.startPlayit();
      onStatusChange(next);
      onNotify(
        next.claim?.url
          ? 'Tunnel agent started — open the claim link to connect playit.gg!'
          : 'playit.gg tunnel agent started!',
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleStop = async () => {
    setBusy('stop');
    try {
      const next = await api.stopPlayit();
      onStatusChange(next);
      onNotify('playit.gg tunnel stopped', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleClaim = async () => {
    setBusy('claim');
    try {
      const next = await api.claimPlayit();
      onStatusChange(next);
      onNotify('Generated new playit.gg claim link', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleOpenDashboard = async () => {
    setBusy('dash');
    try {
      const res = await api.getPlayitLoginUrl();
      window.open(res.login_url, '_blank', 'noopener,noreferrer');
    } catch {
      window.open('https://playit.gg/account/tunnels', '_blank', 'noopener,noreferrer');
    } finally {
      setBusy(null);
    }
  };

  const handleConfirmReset = async () => {
    setConfirmReset(false);
    setBusy('reset');
    try {
      const next = await api.resetPlayit();
      onStatusChange(next);
      onNotify('Unlinked playit.gg agent. You can claim a fresh agent anytime.', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const phaseBadge = () => {
    if (running && phase === 'running') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          Connected
        </span>
      );
    }
    if (needsClaim) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
          <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
          Waiting for Claim
        </span>
      );
    }
    if (running) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold accent-pill">
          <Loader2 className="w-3 h-3 animate-spin" />
          Connecting...
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-chip)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
        <span className="w-2 h-2 rounded-full bg-zinc-500" />
        Offline
      </span>
    );
  };

  const step1Done = installed;
  const step2Done = Boolean(status?.has_secret && (!running || phase === 'running'));
  const step3Done = running && tunnels.some((t) => !t.is_disabled);

  return (
    <div className="w-full space-y-6">
      {/* Mode Switcher: Game Tunnel (playit.gg) vs Share Control (Cloudflare) */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex p-1 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] text-xs font-semibold">
          <button
            type="button"
            onClick={() => setSubTab('game')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg transition cursor-pointer ${
              subTab === 'game'
                ? 'accent-pill'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Game Tunnel (playit.gg)</span>
            {running && phase === 'running' && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('share')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg transition cursor-pointer ${
              subTab === 'share'
                ? 'accent-pill'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Share Control (Cloudflare)</span>
            {remoteStatus?.running && remoteStatus?.public_url && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('tailscale')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg transition cursor-pointer ${
              subTab === 'tailscale'
                ? 'accent-pill'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Network className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Tailscale (Optional)</span>
            {servers.some((s) => s.connection_methods?.tailscale_enabled) && (
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            )}
          </button>
        </div>
      </div>

      {subTab === 'share' ? (
        <RemoteSharePanel
          status={remoteStatus}
          isDesktopApp={isDesktopApp}
          isRemoteSession={isRemoteSession}
          onStatusChange={onRemoteStatusChange}
          onTasksStarted={onTasksStarted}
          onNotify={onNotify}
        />
      ) : subTab === 'tailscale' ? (
        <TailscalePanel
          servers={servers}
          playitStatus={status}
          onServerUpdated={(updated) => onServerUpdated?.(updated)}
          onSwitchToPlayitTab={() => setSubTab('game')}
          onTasksStarted={onTasksStarted}
          onNotify={onNotify}
        />
      ) : (
        <>
          {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
              Play with Friends
            </h1>
            {phaseBadge()}
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Share a public join address via <strong>playit.gg</strong> — no router port forwarding and your home IP stays hidden.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!installed ? (
            <button
              type="button"
              disabled={busy === 'install'}
              onClick={handleInstall}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              {busy === 'install' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>Install playit.gg Agent</span>
            </button>
          ) : !running ? (
            <button
              type="button"
              disabled={busy === 'start'}
              onClick={handleStart}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              {busy === 'start' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current" />
              )}
              <span>Start Tunnel</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy === 'dash'}
                onClick={handleOpenDashboard}
                className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
              >
                {busy === 'dash' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ExternalLink className="w-3.5 h-3.5 accent-text" />
                )}
                <span>Manage Tunnels</span>
              </button>
              <button
                type="button"
                disabled={busy === 'stop'}
                onClick={handleStop}
                className="btn-danger inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Stop Tunnel</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* 3-Step Visual Progress Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {[
          {
            num: '1',
            title: 'Install Agent',
            desc: installed
              ? `Official playitd ${status?.installed_version || ''} ready`
              : '1-click SHA-256 verified download (~8 MB)',
            done: step1Done,
          },
          {
            num: '2',
            title: 'Link playit.gg Account',
            desc: step2Done
              ? 'Agent claimed and saved securely in data/playit/'
              : 'Click the claim link in your browser to pair',
            done: step2Done,
          },
          {
            num: '3',
            title: 'Send Address to Friends',
            desc: step3Done
              ? `${tunnels.filter((t) => !t.is_disabled).length} public tunnel${tunnels.length === 1 ? '' : 's'} active`
              : 'Add a Minecraft Java tunnel on port 25565',
            done: step3Done,
          },
        ].map((step) => (
          <div
            key={step.num}
            className={`surface rounded-xl p-4 flex items-start gap-3 ${
              step.done ? 'border-emerald-500/30' : ''
            }`}
          >
            <div
              className={`w-7 h-7 rounded-lg shrink-0 flex items-center justify-center text-xs font-bold ${
                step.done
                  ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/35'
                  : 'accent-pill'
              }`}
            >
              {step.done ? <Check className="w-3.5 h-3.5 stroke-[2.5]" /> : step.num}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[var(--text-primary)]">{step.title}</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                {step.desc}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Error / Notices Banner */}
      {status?.last_error && (
        <div className="p-3.5 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs text-rose-300 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
          <span>{status.last_error}</span>
        </div>
      )}

      {status?.notices && status.notices.length > 0 && (
        <div className="space-y-2">
          {status.notices.map((n, idx) => (
            <div
              key={idx}
              className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-[var(--text-primary)] flex flex-wrap items-center justify-between gap-2"
            >
              <span>{n.message}</span>
              {n.resolve_link && (
                <a
                  href={n.resolve_link}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 accent-text font-semibold hover:underline"
                >
                  Open link <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Claim Flow Card (shown when agent needs linking) */}
      {needsClaim && (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="surface rounded-2xl p-6 space-y-4 border-[var(--accent)]/40"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-bold accent-text uppercase tracking-wider">
                <Link2 className="w-3.5 h-3.5" />
                Step 2 — Pair with playit.gg
              </div>
              <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
                Claim this agent in your browser
              </h2>
              <p className="text-xs text-[var(--text-secondary)] max-w-xl leading-relaxed">
                Click the button below to open playit.gg, sign in (or continue as guest), and click{' '}
                <strong>Add Agent</strong>. Once approved, ALauncher connects automatically—then create a{' '}
                <strong>Minecraft Java</strong> tunnel pointing to port <code className="font-mono">25565</code>.
              </p>
            </div>

            <button
              type="button"
              disabled={busy === 'claim'}
              onClick={handleClaim}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy === 'claim' ? 'animate-spin' : ''}`} />
              <span>New Claim Link</span>
            </button>
          </div>

          {claim?.url ? (
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <a
                href={claim.url}
                target="_blank"
                rel="noreferrer"
                className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Open playit.gg Claim Page</span>
              </a>

              <button
                type="button"
                onClick={() => copyText('claim-url', claim.url!, 'claim URL')}
                className="btn-secondary inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-mono cursor-pointer"
              >
                <span>{claim.url}</span>
                {copiedKey === 'claim-url' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[var(--text-muted)]" />
                )}
              </button>

              <span className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] ml-auto">
                <Loader2 className="w-3.5 h-3.5 animate-spin accent-text" />
                {claim.status === 'waiting_for_approval'
                  ? 'Waiting for you to click Approve in browser...'
                  : claim.status === 'exchanging'
                  ? 'Approved! Connecting tunnel...'
                  : 'Waiting for you to open the claim link...'}
              </span>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleClaim}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
              Generate Claim Link
            </button>
          )}

          {claim?.error && (
            <div className="text-xs text-rose-400 font-medium">{claim.error}</div>
          )}
        </motion.div>
      )}

      {/* Active Public Tunnels Section */}
      {running && phase === 'running' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                Your Public Friend Addresses ({tunnels.length})
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Send any address below to your friends — they paste it straight into Minecraft Multiplayer → Direct Connection.
              </p>
            </div>
            <button
              type="button"
              onClick={handleOpenDashboard}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
            >
              <ExternalLink className="w-3.5 h-3.5 accent-text" />
              <span>Add / Edit Tunnel on playit.gg</span>
            </button>
          </div>

          {tunnels.length === 0 ? (
            <div className="surface rounded-2xl p-8 text-center space-y-3">
              <Globe className="w-9 h-9 accent-text mx-auto" />
              <div className="font-display text-base font-bold text-[var(--text-primary)]">
                Agent connected — create your Minecraft tunnel!
              </div>
              <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
                Open your playit.gg dashboard, click <strong>Add Tunnel</strong>, choose{' '}
                <strong>Minecraft Java</strong> (local port <code className="font-mono">25565</code>), and your public{' '}
                <code className="font-mono">.joinmc.link</code> address will appear right here automatically.
              </p>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleOpenDashboard}
                  className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                >
                  <ExternalLink className="w-4 h-4" />
                  <span>Create Minecraft Tunnel on playit.gg</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {tunnels.map((t) => {
                const matchedServer =
                  t.local_port != null
                    ? servers.find(
                        (s) =>
                          s.port === t.local_port ||
                          (s.crossplay?.enabled && (s.crossplay.bedrock_port || 19132) === t.local_port)
                      ) || null
                    : null;
                const isBedrockTunnel = Boolean(
                  matchedServer?.crossplay?.enabled &&
                    t.local_port === (matchedServer.crossplay.bedrock_port || 19132)
                );
                const srvLive =
                  matchedServer &&
                  (matchedServer.runtime.status === 'running' ||
                    matchedServer.runtime.status === 'starting');
                return (
                  <motion.div
                    key={t.id || t.display_address}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="surface rounded-2xl p-5 space-y-4 relative overflow-hidden"
                  >
                    <div className="absolute inset-x-0 top-0 h-[2px] accent-bar" />
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                          {isBedrockTunnel
                            ? 'Public Bedrock Crossplay Address (UDP)'
                            : 'Public Minecraft Address'}
                        </div>
                        <div className="font-mono text-base sm:text-lg font-bold text-[var(--text-primary)] mt-1 break-all">
                          {t.display_address}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          copyText(t.display_address, t.display_address, 'server address')
                        }
                        className="btn-primary shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
                      >
                        {copiedKey === t.display_address ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied!</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--border-subtle)] text-xs">
                      <span className="font-mono text-[var(--text-muted)]">
                        Forwards → <strong className="text-[var(--text-secondary)]">{t.destination || '127.0.0.1:25565'}</strong>
                      </span>

                      {matchedServer ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onSelectServer(matchedServer.id)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--bg-chip)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                          >
                            <EngineEmblem loader={matchedServer.loader} size="sm" />
                            <span>{matchedServer.name}</span>
                            <span
                              className={`w-2 h-2 rounded-full ${
                                srvLive ? 'bg-emerald-400' : 'bg-zinc-500'
                              }`}
                            />
                          </button>
                          {!srvLive && (
                            <button
                              type="button"
                              onClick={() => onStartServer(matchedServer.id)}
                              className="btn-secondary px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                            >
                              Start Server
                            </button>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-[var(--text-muted)]">
                          Start any server on port {t.local_port || 25565}
                        </span>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )}

          {/* Live Telemetry Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="surface rounded-xl p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                <Users className="w-3 h-3 accent-text" /> Active TCP
              </div>
              <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-1">
                {status?.stats?.active_tcp ?? 0}
              </div>
            </div>
            <div className="surface rounded-xl p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                <Activity className="w-3 h-3 accent-text" /> Traffic In
              </div>
              <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-1">
                {formatBytes(status?.stats?.bytes_in ?? 0)}
              </div>
            </div>
            <div className="surface rounded-xl p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
                <Activity className="w-3 h-3 accent-text" /> Traffic Out
              </div>
              <div className="font-mono text-lg font-bold text-[var(--text-primary)] mt-1">
                {formatBytes(status?.stats?.bytes_out ?? 0)}
              </div>
            </div>
            <div className="surface rounded-xl p-3.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Agent Version
              </div>
              <div className="font-mono text-sm font-bold text-[var(--text-primary)] mt-1.5 truncate">
                {status?.installed_version || 'playitd'}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Not Installed / Stopped Explainer */}
      {(!installed || !running) && !needsClaim && (
        <div className="surface rounded-2xl p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
          <div className="space-y-2 max-w-xl">
            <div className="inline-flex items-center gap-2 text-xs font-bold accent-text">
              <Globe className="w-4 h-4" />
              Zero Port-Forwarding Multiplayer
            </div>
            <h2 className="font-display text-lg font-bold text-[var(--text-primary)]">
              {installed
                ? 'Ready to go online with friends'
                : 'Host for friends in 60 seconds with playit.gg'}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {installed
                ? 'Click Start Tunnel to connect to playit.gg and show your shareable Minecraft join address right inside ALauncher.'
                : 'ALauncher downloads the official signed playit.gg agent straight from GitHub Releases, verifies its SHA-256 checksum, and runs it safely inside data/playit/. Your friends only need the generated .joinmc.link address — they do not need to install playit.gg!'}
            </p>
          </div>
          {!installed ? (
            <button
              type="button"
              disabled={busy === 'install'}
              onClick={handleInstall}
              className="btn-primary shrink-0 inline-flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-bold cursor-pointer"
            >
              {busy === 'install' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>Install playit.gg Agent</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy === 'start'}
              onClick={handleStart}
              className="btn-primary shrink-0 inline-flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-bold cursor-pointer"
            >
              {busy === 'start' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
              <span>Start playit.gg Tunnel</span>
            </button>
          )}
        </div>
      )}

      {/* Safety & Privacy Note + Unlink Control */}
      <div className="surface rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3 max-w-2xl">
          <div className="p-2 rounded-xl accent-pill shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-[var(--text-primary)]">
              Safe &amp; Private by Design
            </div>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
              playit.gg hides your home IP address and only forwards the Minecraft port you configure (TCP{' '}
              <code className="font-mono">25565</code> for Java, and UDP{' '}
              <code className="font-mono">19132</code> if you enabled <strong>Java + Bedrock Crossplay</strong>).
              Your ALauncher control panel (<code className="font-mono">127.0.0.1:8765</code>) is never exposed.
              For extra safety, enable <strong>Whitelist</strong> and keep <strong>Online Mode</strong> turned on in Server Properties.
            </p>
          </div>
        </div>

        {status?.has_secret && (
          <button
            type="button"
            disabled={busy === 'reset'}
            onClick={() => setConfirmReset(true)}
            className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-400 hover:border-rose-500/40 cursor-pointer"
          >
            <Unlink className="w-3.5 h-3.5" />
            <span>Unlink Agent</span>
          </button>
        )}
      </div>

      {/* Collapsible Diagnostic Log */}
      {status && status.logs.length > 0 && (
        <div className="surface rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 accent-text" />
              Tunnel Activity Log ({status.logs.length})
            </span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${showLogs ? 'rotate-180' : ''}`}
            />
          </button>
          <AnimatePresence initial={false}>
            {showLogs && (
              <motion.div
                initial={{ height: 0 }}
                animate={{ height: 'auto' }}
                exit={{ height: 0 }}
                className="overflow-hidden border-t border-[var(--border-subtle)]"
              >
                <div className="p-3 bg-[var(--bg-inset)] max-h-52 overflow-y-auto font-mono text-[11px] space-y-1">
                  {status.logs.map((entry, idx) => (
                    <div key={idx} className="flex gap-2">
                      <span className="text-[var(--text-muted)] shrink-0">[{entry.ts}]</span>
                      <span
                        className={
                          entry.level === 'error'
                            ? 'text-rose-400'
                            : entry.level === 'warn'
                            ? 'text-amber-300'
                            : entry.level === 'system'
                            ? 'accent-text'
                            : 'text-[var(--text-secondary)]'
                        }
                      >
                        {entry.message}
                      </span>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      <ConfirmModal
        open={confirmReset}
        title="Unlink playit.gg agent?"
        description="This removes your local playit.toml secret so you can pair with a different playit.gg account or create a fresh agent."
        confirmLabel="Unlink Agent"
        tone="warning"
        onConfirm={handleConfirmReset}
        onCancel={() => setConfirmReset(false)}
      />
        </>
      )}
    </div>
  );
}
