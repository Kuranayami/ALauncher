import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Check,
  ChevronDown,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  Link2,
  Loader2,
  LogIn,
  Network,
  RefreshCw,
  Save,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type {
  PlayitStatus,
  ServerRecord,
  TailscaleDiagnoseResult,
  TailscaleStatus,
} from '../types';
import { CustomSelect } from './CustomSelect';
import {
  TailscaleJoinWizardModal,
  type TailscaleJoinTarget,
} from './TailscaleJoinWizardModal';
import { SpringToggle } from './badges';

interface TailscalePanelProps {
  servers: ServerRecord[];
  playitStatus: PlayitStatus | null;
  onServerUpdated: (srv: ServerRecord) => void;
  onSwitchToPlayitTab: () => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function TailscalePanel({
  servers,
  playitStatus,
  onServerUpdated,
  onSwitchToPlayitTab,
  onTasksStarted,
  onNotify,
}: TailscalePanelProps) {
  const [tsStatus, setTsStatus] = useState<TailscaleStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [showLogs, setShowLogs] = useState(false);

  const [selectedServerId, setSelectedServerId] = useState<string>(() => servers[0]?.id || '');
  const selectedServer = servers.find((s) => s.id === selectedServerId) || servers[0] || null;

  const [playitEnabled, setPlayitEnabled] = useState(true);
  const [tailscaleEnabled, setTailscaleEnabled] = useState(false);
  const [domainInput, setDomainInput] = useState('');
  const [inviteInput, setInviteInput] = useState('');
  const [showInvite, setShowInvite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [diag, setDiag] = useState<TailscaleDiagnoseResult | null>(null);
  const [wizardTarget, setWizardTarget] = useState<TailscaleJoinTarget | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [autoSetupActive, setAutoSetupActive] = useState(false);
  const [autoSetupMessage, setAutoSetupMessage] = useState('');
  const [awaitingClipboardShare, setAwaitingClipboardShare] = useState(false);
  const autoFilledServersRef = useRef<Set<string>>(new Set());

  const applyAutoFill = useCallback(
    async (opts: { serverId?: string | null; applyAll?: boolean; quiet?: boolean } = {}) => {
      try {
        const res = await api.autoFillTailscale({
          server_id: opts.serverId ?? selectedServer?.id ?? null,
          apply_all: Boolean(opts.applyAll),
          enable_tailscale: true,
        });
        setTsStatus(res.status);
        for (const srv of res.updated_servers) {
          autoFilledServersRef.current.add(srv.id);
          onServerUpdated(srv);
        }
        if (res.domain) {
          setDomainInput(res.domain);
          setTailscaleEnabled(true);
        }
        if (!opts.quiet) {
          const count = res.updated_servers.length;
          onNotify(
            count > 1
              ? `Auto-filled ${res.domain} and enabled Tailscale on all ${count} servers!`
              : `Auto-filled ${res.domain} and enabled Tailscale!`,
            'success'
          );
        }
        return true;
      } catch (err) {
        if (!opts.quiet) {
          onNotify((err as Error).message, 'error');
        }
        return false;
      }
    },
    [onNotify, onServerUpdated, selectedServer?.id]
  );

  const loadStatus = useCallback(
    async (silent = false) => {
      if (!silent) setLoadingStatus(true);
      try {
        const st = await api.getTailscaleStatus();
        setTsStatus(st);
        return st;
      } catch {
        return null;
      } finally {
        if (!silent) setLoadingStatus(false);
      }
    },
    []
  );

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!selectedServer && servers.length > 0) {
      setSelectedServerId(servers[0].id);
    }
  }, [selectedServer, servers]);

  useEffect(() => {
    if (!selectedServer) return;
    const cm = selectedServer.connection_methods;
    setPlayitEnabled(cm?.playit_enabled ?? true);
    setTailscaleEnabled(cm?.tailscale_enabled ?? false);
    setDomainInput(cm?.tailscale_domain || '');
    setInviteInput('');
    setDiag(null);
  }, [selectedServer?.id, selectedServer?.connection_methods?.tailscale_domain, selectedServer?.connection_methods?.playit_enabled, selectedServer?.connection_methods?.tailscale_enabled]);

  // Whenever Tailscale is signed in with a full .ts.net domain and the selected server has no domain yet,
  // automatically fill & save Per-Server Connection Settings once so the owner doesn't have to type it manually.
  useEffect(() => {
    if (!selectedServer || !tsStatus?.logged_in || !tsStatus.self_dns_name) return;
    const existingDomain = (selectedServer.connection_methods?.tailscale_domain || '').trim();
    if (existingDomain || autoFilledServersRef.current.has(selectedServer.id)) return;
    autoFilledServersRef.current.add(selectedServer.id);
    applyAutoFill({ serverId: selectedServer.id, applyAll: false, quiet: false });
  }, [
    selectedServer?.id,
    selectedServer?.connection_methods?.tailscale_domain,
    tsStatus?.logged_in,
    tsStatus?.self_dns_name,
    applyAutoFill,
  ]);

  // While Auto-Setup is running (installing Tailscale or waiting for browser sign-in), poll every 2.5s
  // and immediately auto-fill & save all settings as soon as Tailscale reports ready!
  useEffect(() => {
    if (!autoSetupActive) return;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      if (cancelled) return;
      const st = await loadStatus(true);
      if (!st || cancelled) return;
      if (!st.installed) {
        setAutoSetupMessage(
          'Downloading & installing official Tailscale client... Approve the one-time Windows UAC prompt if shown.'
        );
      } else if (!st.logged_in) {
        setAutoSetupMessage(
          'Tailscale is installed! Finish signing in inside your browser — ALauncher will auto-fill your settings the moment you connect.'
        );
      } else if (st.self_dns_name) {
        setAutoSetupActive(false);
        setAutoSetupMessage('');
        await applyAutoFill({
          serverId: selectedServer?.id ?? null,
          applyAll: servers.length > 1,
          quiet: false,
        });
      } else {
        setAutoSetupMessage(
          'Signed into Tailscale! Waiting for MagicDNS .ts.net domain...'
        );
      }
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [autoSetupActive, loadStatus, applyAutoFill, selectedServer?.id, servers.length]);

  const saveShareLinkDirect = useCallback(
    async (rawLink: string) => {
      if (!selectedServer) return false;
      const trimmed = rawLink.trim();
      if (!trimmed.startsWith('https://login.tailscale.com/')) {
        return false;
      }
      setSaving(true);
      try {
        const res = await api.updateServerConnectionMethods(selectedServer.id, {
          playit_enabled: playitEnabled,
          tailscale_enabled: true,
          tailscale_domain: (domainInput.trim() || tsStatus?.self_dns_name || '').trim(),
          tailscale_invite_url: trimmed,
        });
        onServerUpdated(res.server);
        setTailscaleEnabled(true);
        if (res.server.connection_methods?.tailscale_domain) {
          setDomainInput(res.server.connection_methods.tailscale_domain);
        }
        setInviteInput('');
        setAwaitingClipboardShare(false);
        onNotify(
          `Captured & saved Tailscale share link for "${selectedServer.name}"!`,
          'success'
        );
        return true;
      } catch (err) {
        onNotify((err as Error).message, 'error');
        return false;
      } finally {
        setSaving(false);
      }
    },
    [
      selectedServer,
      playitEnabled,
      domainInput,
      tsStatus?.self_dns_name,
      onServerUpdated,
      onNotify,
    ]
  );

  // Auto-capture Tailscale share link from clipboard when user returns from the Tailscale Share page
  useEffect(() => {
    if (!awaitingClipboardShare) return;
    const onFocus = async () => {
      try {
        const clip = (await navigator.clipboard.readText()).trim();
        if (clip.startsWith('https://login.tailscale.com/')) {
          await saveShareLinkDirect(clip);
        }
      } catch {
        // Clipboard permission may require an explicit click on "Paste & Save"
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [awaitingClipboardShare, saveShareLinkDirect]);

  const handleAutoSetup = async () => {
    setBusy('autosetup');
    try {
      const current = await loadStatus(true);
      // Fast path: already installed & signed in with MagicDNS domain -> auto-fill immediately!
      if (current?.installed && current?.logged_in && current?.self_dns_name) {
        await applyAutoFill({
          serverId: selectedServer?.id ?? null,
          applyAll: false,
          quiet: false,
        });
        return;
      }

      await api.autoSetupTailscale({
        server_id: selectedServer?.id ?? null,
        apply_all: servers.length > 1,
        enable_tailscale: true,
      });
      onTasksStarted();
      setAutoSetupActive(true);
      setAutoSetupMessage(
        current?.installed
          ? 'Opening browser for one-time Tailscale sign-in... ALauncher will auto-fill your server settings as soon as you connect.'
          : 'Downloading official Tailscale client — approve the one-time Windows UAC prompt, then sign in once in your browser.'
      );
      onNotify(
        current?.installed
          ? 'Auto-Setup started! Finish signing into Tailscale in your browser — ALauncher will fill everything automatically.'
          : 'Auto-Setup started! Downloading Tailscale — Windows will ask once for administrator approval.',
        'success'
      );
    } catch (err) {
      setAutoSetupActive(false);
      setAutoSetupMessage('');
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handleOpenShareConsole = async () => {
    setBusy('share_console');
    try {
      await api.openTailscaleShareConsole();
      setAwaitingClipboardShare(true);
      onNotify(
        'Opened your Tailscale machine page! Click Share → Copy invite link, then switch back (or click Paste & Save).',
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const handlePasteAndSaveInvite = async () => {
    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip.startsWith('https://login.tailscale.com/')) {
        onNotify(
          'Clipboard does not contain a https://login.tailscale.com/... share link yet. Click "Get Share Link" to copy one from Tailscale.',
          'error'
        );
        return;
      }
      await saveShareLinkDirect(clip);
    } catch {
      onNotify(
        'Could not read clipboard automatically — paste the link into the box with Ctrl+V to auto-save.',
        'error'
      );
    }
  };

  const handleSaveServerMethods = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedServer) return;
    setSaving(true);
    try {
      const res = await api.updateServerConnectionMethods(selectedServer.id, {
        playit_enabled: playitEnabled,
        tailscale_enabled: tailscaleEnabled,
        tailscale_domain: domainInput.trim(),
        tailscale_invite_url: inviteInput.trim() || undefined,
      });
      onServerUpdated(res.server);
      setInviteInput('');
      onNotify(`Saved connection methods for "${selectedServer.name}".`, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleClearInvite = async () => {
    if (!selectedServer) return;
    setSaving(true);
    try {
      const res = await api.updateServerConnectionMethods(selectedServer.id, {
        clear_tailscale_invite: true,
      });
      onServerUpdated(res.server);
      setInviteInput('');
      onNotify(`Removed saved Tailscale share link for "${selectedServer.name}".`, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDiagnose = async () => {
    if (!selectedServer || !domainInput.trim()) {
      onNotify('Enter a full .ts.net domain name first.', 'error');
      return;
    }
    setBusy('diag');
    try {
      const res = await api.diagnoseTailscale(domainInput.trim(), selectedServer.port);
      setDiag(res);
      await loadStatus(true);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const cm = selectedServer?.connection_methods;
  const installed = Boolean(tsStatus?.installed);
  const loggedIn = Boolean(tsStatus?.logged_in);
  const step1Done = installed;
  const step2Done = loggedIn && Boolean(cm?.has_tailscale_invite);
  const step3Done = Boolean(cm?.tailscale_domain && cm?.tailscale_domain.endsWith('.ts.net'));

  const matchedPlayitAddr =
    playitStatus?.running
      ? playitStatus.tunnels.find((t) => !t.is_disabled && t.local_port === selectedServer?.port)
          ?.display_address ||
        playitStatus.tunnels.find((t) => !t.is_disabled)?.display_address ||
        ''
      : '';

  const openWizardForSelected = () => {
    if (!selectedServer) return;
    setWizardTarget({
      serverId: selectedServer.id,
      serverName: selectedServer.name,
      port: selectedServer.port,
      playitEnabled: cm?.playit_enabled ?? true,
      playitAddress: matchedPlayitAddr || selectedServer.public_address || '',
      tailscaleDomain: cm?.tailscale_domain || domainInput.trim(),
      tailscaleAddress:
        cm?.tailscale_address ||
        (domainInput.trim() ? `${domainInput.trim()}:${selectedServer.port}` : ''),
      hasInvite: Boolean(cm?.has_tailscale_invite),
      invitePossiblyExpired: Boolean(cm?.tailscale_invite_possibly_expired),
    });
  };

  return (
    <div className="space-y-6">
      {/* Header (mirrors PlayitView header) */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
              Tailscale (Optional)
            </h1>
            {loggedIn ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                <span className="w-2 h-2 rounded-full bg-emerald-400" aria-hidden="true" />
                Signed In
              </span>
            ) : installed ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-200 border border-amber-500/35">
                {tsStatus?.have_node_key ||
                tsStatus?.backend_state === 'NoState' ||
                tsStatus?.backend_state === 'Stopped'
                  ? 'Installed · App Closed'
                  : 'Needs Sign-In'}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-chip)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                Not Installed
              </span>
            )}
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Optional direct peer-to-peer connection for <strong>trusted groups</strong> — runs alongside playit.gg on the same Minecraft ports without router port forwarding.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!installed ? (
            <button
              type="button"
              disabled={busy === 'autosetup' || autoSetupActive}
              onClick={handleAutoSetup}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              {busy === 'autosetup' || autoSetupActive ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{autoSetupActive ? 'Setting Up Tailscale...' : 'Auto-Setup Tailscale'}</span>
            </button>
          ) : !loggedIn ? (
            <button
              type="button"
              disabled={busy === 'autosetup' || autoSetupActive}
              onClick={handleAutoSetup}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              {busy === 'autosetup' || autoSetupActive ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>
                {autoSetupActive
                  ? 'Connecting Tailscale...'
                  : tsStatus?.have_node_key ||
                      tsStatus?.backend_state === 'NoState' ||
                      tsStatus?.backend_state === 'Stopped'
                    ? 'Open & Connect Tailscale'
                    : 'Auto-Setup & Sign In'}
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy === 'autosetup' || !selectedServer}
              onClick={() =>
                applyAutoFill({ serverId: selectedServer?.id ?? null, applyAll: false })
              }
              className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Auto-Fill &amp; Save</span>
            </button>
          )}

          {loggedIn && servers.length > 1 && (
            <button
              type="button"
              disabled={busy === 'autosetup'}
              onClick={() => applyAutoFill({ applyAll: true })}
              className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
              <span>Auto-Fill All ({servers.length})</span>
            </button>
          )}

          <a
            href={tsStatus?.download_page_url || 'https://tailscale.com/download/windows'}
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold"
          >
            <ExternalLink className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
            <span>Official Download</span>
          </a>

          <button
            type="button"
            disabled={loadingStatus}
            onClick={() => loadStatus()}
            className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Re-check</span>
          </button>
        </div>
      </div>

      {/* Live Auto-Setup Progress Banner */}
      {autoSetupActive && (
        <div className="p-4 rounded-2xl bg-emerald-500/12 border border-emerald-500/35 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Loader2 className="w-5 h-5 text-emerald-400 animate-spin shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-[var(--text-primary)]">
                Auto-Setup in Progress — Monitoring Tailscale
              </div>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                {autoSetupMessage}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setAutoSetupActive(false);
              setAutoSetupMessage('');
            }}
            className="btn-secondary px-3 py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer"
          >
            Stop Waiting
          </button>
        </div>
      )}

      {/* 3-Step Visual Progress Bar (reuses PlayitView pattern) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {[
          {
            num: '1',
            title: 'Check & Install Tailscale',
            desc: installed
              ? `Tailscale ${tsStatus?.version || ''} detected on this PC`
              : 'Downloads official Windows 10+ client (1-time admin prompt)',
            done: step1Done,
          },
          {
            num: '2',
            title: 'Sign In & Share Link',
            desc: step2Done
              ? 'Signed in & reusable invite link saved (masked)'
              : 'One-time browser sign-in & open/save server share link',
            done: step2Done,
          },
          {
            num: '3',
            title: 'Save Full .ts.net Domain',
            desc: step3Done
              ? `${cm?.tailscale_domain}:${selectedServer?.port}`
              : 'Confirm full MagicDNS .ts.net domain (required on v1.4+)',
            done: step3Done,
          },
        ].map((step) => (
          <div
            key={step.num}
            className={`surface rounded-xl p-4 flex items-start gap-3 ${
              step.done ? 'border-emerald-500/35' : ''
            }`}
          >
            <div
              className={`w-7 h-7 rounded-lg shrink-0 flex items-center justify-center text-xs font-bold ${
                step.done
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                  : 'accent-pill'
              }`}
            >
              {step.done ? <Check className="w-3.5 h-3.5 stroke-[2.5]" aria-hidden="true" /> : step.num}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-[var(--text-primary)]">{step.title}</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug truncate">
                {step.desc}
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Main Action Card — Per-Server Connection Mode & Tailscale Configuration */}
      <form onSubmit={handleSaveServerMethods} className="surface rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
              Per-Server Connection Settings
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Choose playit.gg only (default), Tailscale only, or both side by side for any created or imported server.
            </p>
          </div>

          {servers.length > 0 && (
            <div className="min-w-[230px]">
              <CustomSelect
                value={selectedServer?.id || ''}
                onChange={setSelectedServerId}
                ariaLabel="Select server to configure"
                options={servers.map((s) => ({
                  value: s.id,
                  label: `${s.name} (:${s.port})`,
                }))}
                className="w-full px-3 py-2 rounded-xl text-xs"
              />
            </div>
          )}
        </div>

        {!selectedServer ? (
          <div className="p-5 rounded-xl border border-dashed border-[var(--border-subtle)] text-center text-xs text-[var(--text-muted)]">
            Create or import a Minecraft server first to configure its playit.gg and Tailscale options.
          </div>
        ) : (
          <>
            {/* Independent playit.gg & Tailscale toggles */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              <div className="p-4 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                    <span>Enable playit.gg (Recommended Public Default)</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                    Hides your real home IP. Best for public or untrusted players.
                  </p>
                </div>
                <SpringToggle checked={playitEnabled} onChange={() => setPlayitEnabled((v) => !v)} />
              </div>

              <div className="p-4 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Network className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                    <span>Enable Tailscale (Trusted Groups)</span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5 leading-snug">
                    Optional lower-ping P2P route. Only enable for people you trust with your physical IP.
                  </p>
                </div>
                <SpringToggle
                  checked={tailscaleEnabled}
                  onChange={() => setTailscaleEnabled((v) => !v)}
                />
              </div>
            </div>

            {!playitEnabled && !tailscaleEnabled && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/35 text-xs text-amber-200 flex items-center gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                <span>
                  Both playit.gg and Tailscale are turned off for this server — only local <code className="font-mono">localhost:{selectedServer.port}</code> connections will be available.
                </span>
              </div>
            )}

            {/* Full .ts.net Domain Name */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="ts-panel-domain"
                  className="text-xs font-semibold text-[var(--text-primary)]"
                >
                  Server&apos;s Full Tailscale MagicDNS Domain (<code className="font-mono">.ts.net</code>)
                </label>
                {tsStatus?.self_dns_name && (
                  <button
                    type="button"
                    onClick={() => setDomainInput(tsStatus.self_dns_name)}
                    className="text-xs font-semibold accent-text hover:underline cursor-pointer"
                  >
                    Auto-fill host: {tsStatus.self_dns_name}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="ts-panel-domain"
                  type="text"
                  value={domainInput}
                  onChange={(e) => setDomainInput(e.target.value)}
                  placeholder="my-pc.tail1234.ts.net"
                  className="input-field flex-1 min-w-[220px] px-3.5 py-2.5 rounded-xl text-xs font-mono"
                />
                <span className="px-3 py-2.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-secondary)]">
                  :{selectedServer.port}
                </span>
                {domainInput.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      const addr = `${domainInput.trim().replace(/\.$/, '')}:${selectedServer.port}`;
                      navigator.clipboard.writeText(addr).catch(() => {});
                      setCopiedAddr(true);
                      onNotify(`Copied ${addr}`, 'success');
                      window.setTimeout(() => setCopiedAddr(false), 1800);
                    }}
                    aria-label="Copy full Tailscale domain and port"
                    className="btn-secondary p-2.5 rounded-xl cursor-pointer"
                  >
                    {copiedAddr ? (
                      <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    ) : (
                      <Copy className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                )}
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Shared machines over MagicDNS require the full <code className="font-mono">.ts.net</code> domain on Tailscale v1.4 or later — short machine names or bare IPs are rejected.
              </p>
            </div>

            {/* Reusable Invite Link (treated like a password!) */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor="ts-panel-invite"
                  className="text-xs font-semibold text-[var(--text-primary)]"
                >
                  Reusable Tailscale Share Link (treated like a password — never logged)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy === 'share_console'}
                    onClick={handleOpenShareConsole}
                    className="btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                  >
                    <ExternalLink className="w-3 h-3 accent-text" aria-hidden="true" />
                    <span>Get Share Link</span>
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handlePasteAndSaveInvite}
                    className="btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                  >
                    <ClipboardPaste className="w-3 h-3 accent-text" aria-hidden="true" />
                    <span>Paste &amp; Save</span>
                  </button>
                  {cm?.has_tailscale_invite && (
                    <>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                          cm.tailscale_invite_possibly_expired
                            ? 'bg-rose-500/15 text-rose-300 border border-rose-500/35'
                            : 'accent-pill'
                        }`}
                      >
                        {cm.tailscale_invite_possibly_expired
                          ? `Saved (${cm.tailscale_invite_days_old}d old — may be expired!)`
                          : `Saved (${cm.tailscale_invite_days_old}d old · up to 1,000 uses)`}
                      </span>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={handleClearInvite}
                        aria-label="Remove saved Tailscale share link"
                        className="btn-danger inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
              {awaitingClipboardShare && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-200 flex items-center justify-between gap-2">
                  <span>
                    In Tailscale Admin, click <strong>Share → Generate &amp; copy invite link</strong>. When you switch back here (or click <strong>Paste &amp; Save</strong>), ALauncher saves it automatically!
                  </span>
                  <button
                    type="button"
                    onClick={() => setAwaitingClipboardShare(false)}
                    className="text-[11px] underline text-[var(--text-secondary)] cursor-pointer shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}
              <div className="relative">
                <input
                  id="ts-panel-invite"
                  type={showInvite ? 'text' : 'password'}
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text').trim();
                    if (pasted.startsWith('https://login.tailscale.com/')) {
                      e.preventDefault();
                      saveShareLinkDirect(pasted);
                    }
                  }}
                  placeholder={
                    cm?.has_tailscale_invite
                      ? 'Leave blank to keep saved share link, or paste a fresh https://login.tailscale.com/... link to replace it'
                      : 'Click "Get Share Link" above or paste https://login.tailscale.com/admin/invite/... (auto-saves on paste)'
                  }
                  className="input-field w-full pr-10 px-3.5 py-2.5 rounded-xl text-xs font-mono"
                />
                <button
                  type="button"
                  onClick={() => setShowInvite((v) => !v)}
                  aria-label={showInvite ? 'Hide share link' : 'Show share link'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showInvite ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Reusable link-based invites work up to <strong>1,000 times</strong>; unused links (both single-use and reusable) <strong>expire after 30 days</strong>. Replace per server here anytime.
              </p>
            </div>

            {/* Action Buttons Row */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy === 'diag' || !domainInput.trim()}
                  onClick={handleDiagnose}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  {busy === 'diag' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Activity className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                  )}
                  <span>Check Direct vs Relay &amp; NAT</span>
                </button>

                <button
                  type="button"
                  onClick={openWizardForSelected}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                  <span>Open Guided Player Join Flow</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="btn-primary inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Save Connection Settings</span>
              </button>
            </div>

            {diag && (
              <div
                className={`p-4 rounded-xl border text-xs space-y-1.5 ${
                  diag.tcp_reachable
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-[var(--text-primary)]'
                    : 'bg-amber-500/10 border-amber-500/35 text-[var(--text-primary)]'
                }`}
              >
                <div className="font-bold flex flex-wrap items-center gap-2">
                  <span>{diag.tcp_reachable ? 'Reachable via Tailscale' : 'Connection Check Notice'}</span>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--bg-chip)] border border-[var(--border-subtle)]">
                    Mode: {diag.connection_mode}
                    {diag.relay_name ? ` (${diag.relay_name})` : ''}
                  </span>
                  {diag.hard_nat !== null && (
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--bg-chip)] border border-[var(--border-subtle)]">
                      MappingVariesByDestIP: {String(diag.hard_nat)}
                    </span>
                  )}
                </div>
                <p className="text-[var(--text-secondary)] leading-relaxed">{diag.summary}</p>
              </div>
            )}
          </>
        )}
      </form>

      {/* Safe & Private by Design Card (All 4 User-Facing Warnings + Owner Setup Checklist) */}
      <div className="surface rounded-2xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl accent-pill shrink-0">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="space-y-3 text-xs leading-relaxed">
            <div>
              <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
                Safe &amp; Private by Design — Tailscale Privacy, NAT &amp; Owner Rules
              </h2>
              <p className="text-[var(--text-secondary)] mt-0.5">
                Keep <strong>playit.gg</strong> enabled for untrusted public players (hides your home IP), and enable <strong>Tailscale</strong> only for trusted groups. Your local ALauncher control panel (<code className="font-mono">127.0.0.1:8765</code>) always stays strictly private and unexposed.
              </p>
            </div>

            {/* 4 Required User-Facing Notices */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-[11.5px] text-[var(--text-secondary)]">
              <div className="p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-1">
                <strong className="text-[var(--text-primary)] block">Identity &amp; Physical IP Exposure</strong>
                Accepting a Tailscale share exposes the player&apos;s email address and profile avatar to the server owner so invites can be confirmed, and connecting exposes physical machine IP addresses required to establish peer connections. Only accept if you trust the server owner and treat invite links like passwords — never share them publicly.
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-1">
                <strong className="text-[var(--text-primary)] block">Lower Ping Is Not Guaranteed</strong>
                If symmetric or hard NAT, double NAT, strict firewalls, or CGNAT prevent a direct UDP peer-to-peer link, Tailscale falls back to a peer relay (if configured) or a DERP relay server, so latency may end up similar to playit.gg.
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-1">
                <strong className="text-[var(--text-primary)] block">Recipient Tailnet Stays Protected</strong>
                Tailscale quarantines shared machines by default, keeping acceptance secure without exposing the recipient&apos;s own network. Node sharing lets an owner share a single machine with external guests without counting them against the free Personal plan&apos;s limit of up to 6 users and unlimited user devices — visible only to the individual recipient.
              </div>
              <div className="p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-1">
                <strong className="text-[var(--text-primary)] block">One-Time Setup &amp; Invite Limits</strong>
                Windows asks once for administrator approval to install the network driver, and players only sign into their free Tailscale account once. Reusable invite links work up to <strong>1,000 times</strong>, and unused links (both single-use and reusable) <strong>expire after 30 days</strong>.
              </div>
            </div>

            {/* Concise Owner Setup Checklist */}
            <div className="p-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] space-y-2">
              <div className="text-xs font-bold text-[var(--text-primary)]">
                Server Owner Tailscale Setup Checklist
              </div>
              <ul className="space-y-1.5 text-[11.5px] text-[var(--text-secondary)] list-disc pl-4">
                <li>
                  You must be an <strong>Owner, Admin, or IT admin</strong> of your tailnet to share a machine (note: sharing strips tags, groups, and subnet details).
                </li>
                <li>
                  Keep <strong>MagicDNS enabled</strong> so full <code className="font-mono">.ts.net</code> domain names resolve for shared players.
                </li>
                <li>
                  Restrict shared players with <strong>Tailscale ACLs</strong> so they can reach <strong>only</strong> Minecraft game ports (TCP <code className="font-mono">25565</code>, plus UDP <code className="font-mono">19132</code> only when Bedrock crossplay is enabled) — never expose <code className="font-mono">127.0.0.1:8765</code> or other Windows services.
                </li>
                <li>
                  Keep <strong>router port forwarding disabled</strong> — playit.gg and Tailscale run side by side against the same Minecraft ports without conflicting.
                </li>
                <li>
                  If ping stays high, run <code className="font-mono">tailscale status</code> (direct vs relayed) and <code className="font-mono">tailscale netcheck</code> (check <code className="font-mono">MappingVariesByDestIP</code> for hard/symmetric NAT).
                </li>
                <li>
                  Revoke access anytime from the <strong>Tailscale Share dialog</strong>, and never share or log your reusable invite link.
                </li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible Tunnel Activity Log (Invite links are strictly redacted!) */}
      {tsStatus && tsStatus.logs.length > 0 && (
        <div className="surface rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowLogs((v) => !v)}
            aria-expanded={showLogs}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Terminal className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
              Tunnel Activity Log ({tsStatus.logs.length}) — invite links never logged
            </span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${showLogs ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>
          <AnimatePresence initial={false}>
            {showLogs && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="border-t border-[var(--border-subtle)]"
              >
                <div className="p-3 bg-[var(--bg-input)] max-h-52 overflow-y-auto font-mono text-[11px] space-y-1">
                  {tsStatus.logs.map((entry, idx) => (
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

      {/* Guided 5-Step Player Join Wizard */}
      <TailscaleJoinWizardModal
        target={wizardTarget}
        onClose={() => setWizardTarget(null)}
        onSwitchToPlayit={() => onSwitchToPlayitTab()}
        onServerUpdated={onServerUpdated}
        onTasksStarted={onTasksStarted}
        onNotify={onNotify}
      />
    </div>
  );
}
