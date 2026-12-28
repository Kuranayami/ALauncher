import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Square,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { api } from '../api';
import type { RemoteShareStatus } from '../types';
import { SpringToggle } from './badges';

interface RemoteSharePanelProps {
  status: RemoteShareStatus | null;
  isDesktopApp: boolean;
  isRemoteSession: boolean;
  onStatusChange: (next: RemoteShareStatus) => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function RemoteSharePanel({
  status,
  isDesktopApp,
  isRemoteSession,
  onStatusChange,
  onTasksStarted,
  onNotify,
}: RemoteSharePanelProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [preferredSafeMode, setPreferredSafeMode] = useState(true);
  const [friendUrl, setFriendUrl] = useState('');
  const [openingFriend, setOpeningFriend] = useState(false);

  const installed = Boolean(status?.installed);
  const running = Boolean(status?.running);
  const safeMode = running ? (status?.safe_mode ?? true) : preferredSafeMode;

  const copyVal = (key: string, val: string, label: string) => {
    navigator.clipboard.writeText(val).catch(() => {});
    setCopied(key);
    onNotify(`Copied ${label}`, 'success');
    window.setTimeout(() => setCopied((cur) => (cur === key ? null : cur)), 1800);
  };

  const handleInstall = async () => {
    setBusy('install');
    try {
      await api.installCloudflared();
      onTasksStarted();
      onNotify('Downloading official SHA-256 verified Cloudflare Tunnel...', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleStart = async () => {
    setBusy('start');
    try {
      const next = await api.startRemoteShare(safeMode);
      onStatusChange(next);
      onNotify(
        next.invite_url
          ? 'Remote control link is LIVE! Send it only to trusted friends.'
          : 'Starting Cloudflare Quick Tunnel...',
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
      const next = await api.stopRemoteShare();
      onStatusChange(next);
      onNotify('Remote control link closed & all friend sessions disconnected', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleRotate = async () => {
    setBusy('rotate');
    try {
      const next = await api.rotateRemoteToken();
      onStatusChange(next);
      onNotify('Generated a fresh invite link & disconnected previous sessions', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleToggleSafeMode = async () => {
    if (!running) {
      setPreferredSafeMode((prev) => !prev);
      return;
    }
    setBusy('safe');
    try {
      const next = await api.setRemoteSafeMode(!safeMode);
      onStatusChange(next);
      onNotify(
        next.safe_mode
          ? 'Safe Co-Admin ON (blocks deletes, resets & backup overwrites)'
          : 'Full Co-Admin ON (trusted friends can delete & restore)',
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleOpenFriendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = friendUrl.trim();
    if (!raw) return;
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      onNotify('Paste the full https://...trycloudflare.com/?invite=... link from your friend.', 'error');
      return;
    }
    if (parsed.protocol !== 'https:' || !parsed.hostname.endsWith('.trycloudflare.com')) {
      onNotify('Only official https://*.trycloudflare.com links are allowed for security.', 'error');
      return;
    }

    setOpeningFriend(true);
    try {
      if (isDesktopApp && window.pywebview?.api?.open_remote_url) {
        await window.pywebview.api.open_remote_url(raw);
      } else {
        window.location.href = raw;
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
      setOpeningFriend(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* 1. Host Section: Share THIS PC's ALauncher Control Panel */}
      {!isRemoteSession && (
        <div className="surface rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-base font-bold text-[var(--text-primary)]">
                  Share Control Link (Cloudflare Quick Tunnel)
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                    running && status?.public_url
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : running
                      ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                      : 'bg-[var(--bg-chip)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      running && status?.public_url
                        ? 'bg-emerald-400 animate-pulse'
                        : running
                        ? 'bg-amber-400 animate-pulse'
                        : 'bg-[var(--text-muted)]'
                    }`}
                  />
                  {running && status?.public_url ? 'Live HTTPS' : running ? 'Connecting...' : 'Offline'}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Free, instant HTTPS link powered by <strong>Cloudflare Quick Tunnel</strong> — no account or port forwarding needed. Your friend gets a secret invite link to start/stop your server, watch the console, and manage mods from their browser or ALauncher app.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {!installed ? (
                <button
                  type="button"
                  disabled={busy === 'install'}
                  onClick={handleInstall}
                  className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {busy === 'install' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>Install Cloudflare Tunnel</span>
                </button>
              ) : !running ? (
                <button
                  type="button"
                  disabled={busy === 'start'}
                  onClick={handleStart}
                  className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {busy === 'start' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Play className="w-4 h-4 fill-current" />
                  )}
                  <span>Start Share Link</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={busy === 'rotate'}
                    onClick={handleRotate}
                    title="Generate a fresh secret link and kick all currently connected friends"
                    className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busy === 'rotate' ? 'animate-spin' : ''}`} />
                    <span>Rotate Link</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy === 'stop'}
                    onClick={handleStop}
                    className="btn-danger inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    <Square className="w-3.5 h-3.5 fill-current" />
                    <span>Stop Sharing</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {status?.last_error && (
            <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{status.last_error}</span>
            </div>
          )}

          {/* Live Invite Link Box */}
          {running && status?.invite_url && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="p-4 rounded-xl bg-emerald-500/[0.08] border border-emerald-500/30 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5" />
                  Secret Invite Link (send only to trusted friends)
                </span>
                <span className="text-[11px] font-mono text-[var(--text-muted)]">
                  Auto-revokes when stopped
                </span>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <code className="flex-1 min-w-0 px-3 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] truncate">
                  {status.invite_url}
                </code>
                <button
                  type="button"
                  onClick={() => copyVal('invite', status.invite_url!, 'secret invite link')}
                  className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer"
                >
                  {copied === 'invite' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied === 'invite' ? 'Copied!' : 'Copy Link'}</span>
                </button>
              </div>
            </motion.div>
          )}

          {/* Safe Co-Admin Toggle + Active Sessions */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
            <div className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  Safe Co-Admin Mode
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                  Blocks deleting servers, wiping worlds/backups, host shutdown, and reading API keys.
                </p>
              </div>
              <SpringToggle
                checked={safeMode}
                onChange={handleToggleSafeMode}
                title={
                  running
                    ? 'Toggle Safe Co-Admin restrictions live'
                    : 'Choose default Safe Co-Admin mode before starting'
                }
              />
            </div>

            <div className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)]">
              <div className="flex items-center justify-between text-xs font-bold text-[var(--text-primary)] mb-1">
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 accent-text" />
                  Connected Friends ({status?.sessions.length ?? 0})
                </span>
              </div>
              {!running || !status?.sessions.length ? (
                <p className="text-[11px] text-[var(--text-muted)]">
                  No friends connected right now.
                </p>
              ) : (
                <div className="space-y-1 max-h-24 overflow-y-auto">
                  {status.sessions.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between text-[11px] font-mono text-[var(--text-secondary)]"
                    >
                      <span>{s.ip_masked}</span>
                      <span className="truncate max-w-[160px] text-[var(--text-muted)]">
                        {new Date(s.created_at).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)] flex items-start gap-2.5 leading-relaxed">
            <Lock className="w-4 h-4 accent-text shrink-0 mt-0.5" />
            <div>
              <strong>Why Cloudflare Quick Tunnel instead of playit.gg for the website?</strong>{' '}
              <code className="font-mono">playit.gg</code>&apos;s free tier is designed for Minecraft game ports (TCP <code className="font-mono">25565</code> / UDP <code className="font-mono">19132</code>). Cloudflare Quick Tunnels give you a free encrypted <strong>HTTPS + WebSocket</strong> URL with zero account setup — and ALauncher locks it behind a secret invite token, rate limiting, and host-only safeguards.
            </div>
          </div>
        </div>
      )}

      {/* 2. Friend Section: Open a Friend's Shared ALauncher Link */}
      <form onSubmit={handleOpenFriendLink} className="surface rounded-2xl p-5 space-y-3.5">
        <div>
          <h3 className="font-display text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
            <ExternalLink className="w-4 h-4 accent-text" />
            Open a Friend&apos;s Shared ALauncher
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Friend hosting the server? Paste their <code className="font-mono">https://...trycloudflare.com/?invite=...</code> link below to control their server right inside your {isDesktopApp ? 'ALauncher desktop app' : 'browser'}.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="url"
            required
            value={friendUrl}
            onChange={(e) => setFriendUrl(e.target.value)}
            placeholder="https://example-words.trycloudflare.com/?invite=..."
            className="input-field flex-1 px-3.5 py-2.5 rounded-xl text-xs font-mono"
          />
          <button
            type="submit"
            disabled={openingFriend || !friendUrl.trim()}
            className="btn-primary inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold shrink-0 cursor-pointer"
          >
            {openingFriend ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ArrowRight className="w-3.5 h-3.5" />
            )}
            <span>{isDesktopApp ? 'Open in Desktop App' : 'Open Remote Panel'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
