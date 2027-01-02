import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Link2,
  Loader2,
  LogIn,
  Network,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type {
  PublicServerListing,
  ServerRecord,
  SklauncherStatus,
  TailscaleDiagnoseResult,
  TailscaleInviteInfo,
  TailscaleStatus,
} from '../types';
import { ModalShell } from './ModalShell';

const SETUP_STORAGE_KEY = 'alauncher_tailscale_setup_done_v1';

export function isTailscaleSetupComplete(serverId: string): boolean {
  try {
    const raw = localStorage.getItem(SETUP_STORAGE_KEY);
    if (!raw) return false;
    const map = JSON.parse(raw);
    return Boolean(map && map[serverId]);
  } catch {
    return false;
  }
}

export function markTailscaleSetupComplete(serverId: string, done = true): void {
  try {
    const raw = localStorage.getItem(SETUP_STORAGE_KEY);
    const map = raw ? JSON.parse(raw) : {};
    map[serverId] = done;
    localStorage.setItem(SETUP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export interface TailscaleJoinTarget {
  serverId: string;
  serverName: string;
  port: number;
  playitEnabled: boolean;
  playitAddress?: string;
  tailscaleDomain: string;
  tailscaleAddress: string;
  hasInvite: boolean;
  inviteUrl?: string;
  invitePossiblyExpired?: boolean;
  publicListing?: PublicServerListing;
}

interface TailscaleJoinWizardModalProps {
  target: TailscaleJoinTarget | null;
  onClose: () => void;
  onSwitchToPlayit?: (playitAddress?: string) => void;
  onServerUpdated?: (srv: ServerRecord) => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

type WizardStep = 1 | 2 | 3 | 4 | 5;

export function TailscaleJoinWizardModal({
  target,
  onClose,
  onSwitchToPlayit,
  onServerUpdated,
  onTasksStarted,
  onNotify,
}: TailscaleJoinWizardModalProps) {
  const [alreadySetup, setAlreadySetup] = useState(false);
  const [step, setStep] = useState<WizardStep>(1);
  const [consentChecked, setConsentChecked] = useState(false);

  const [tsStatus, setTsStatus] = useState<TailscaleStatus | null>(null);
  const [checking, setChecking] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);

  const [loggingIn, setLoggingIn] = useState(false);
  const [loginWaitTimedOut, setLoginWaitTimedOut] = useState(false);

  const [inviteInfo, setInviteInfo] = useState<TailscaleInviteInfo | null>(null);
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteAutoOpened, setInviteAutoOpened] = useState(false);
  const [inviteExpiredHelp, setInviteExpiredHelp] = useState(false);

  const [domainInput, setDomainInput] = useState('');
  const [savingDomain, setSavingDomain] = useState(false);
  const [domainError, setDomainError] = useState<string | null>(null);

  const [diag, setDiag] = useState<TailscaleDiagnoseResult | null>(null);
  const [diagnosing, setDiagnosing] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [skStatus, setSkStatus] = useState<SklauncherStatus | null>(null);
  const [launchingSk, setLaunchingSk] = useState(false);
  const [skLaunched, setSkLaunched] = useState(false);
  const [downloadingPack, setDownloadingPack] = useState(false);

  const refreshTsStatus = useCallback(async () => {
    setChecking(true);
    try {
      const st = await api.getTailscaleStatus();
      setTsStatus(st);
      return st;
    } catch {
      return null;
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!target) return;
    const done = isTailscaleSetupComplete(target.serverId);
    setAlreadySetup(done);
    setStep(1);
    setConsentChecked(false);
    setInstallError(null);
    setLoginWaitTimedOut(false);
    setInviteInfo(
      target.inviteUrl
        ? {
            has_invite: true,
            invite_url: target.inviteUrl,
            updated_at: '',
            days_old: 0,
            possibly_expired: Boolean(target.invitePossiblyExpired),
          }
        : null
    );
    setInviteAutoOpened(false);
    setInviteExpiredHelp(Boolean(target.invitePossiblyExpired));
    setDomainInput(target.tailscaleDomain || '');
    setDomainError(null);
    setDiag(null);
    setSkLaunched(false);
    refreshTsStatus();
    api
      .getSklauncherStatus()
      .then((s) => setSkStatus(s))
      .catch(() => {});
  }, [target, refreshTsStatus]);

  const copyText = (key: string, text: string, label: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    onNotify(`Copied ${label}`, 'success');
    window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 2000);
  };

  // Step 4: Automatically copy reusable share link to clipboard AND open in default browser
  const enterStep4AndOpenInvite = useCallback(async () => {
    if (!target) return;
    setStep(4);
    setInviteLoading(true);
    try {
      let urlToOpen = (target.inviteUrl || '').trim();
      let info: TailscaleInviteInfo;
      if (urlToOpen) {
        info = {
          has_invite: true,
          invite_url: urlToOpen,
          updated_at: '',
          days_old: 0,
          possibly_expired: Boolean(target.invitePossiblyExpired),
        };
      } else {
        info = await api.getServerTailscaleInvite(target.serverId);
        urlToOpen = info.invite_url || '';
      }
      setInviteInfo(info);
      setInviteExpiredHelp(Boolean(info.possibly_expired));
      if (info.has_invite && urlToOpen) {
        try {
          await navigator.clipboard.writeText(urlToOpen);
        } catch {
          // backup Copy button stays visible
        }
        try {
          await api.openTailscaleInvite(target.serverId, urlToOpen);
          setInviteAutoOpened(true);
          onNotify(
            'Opened Tailscale share link in your browser — click Accept on Tailscale, then return here!',
            'success'
          );
        } catch {
          setInviteAutoOpened(false);
        }
      }
    } catch {
      setInviteInfo({
        has_invite: false,
        invite_url: '',
        updated_at: '',
        days_old: 0,
        possibly_expired: false,
      });
    } finally {
      setInviteLoading(false);
    }
  }, [target, onNotify]);

  // Step 1 -> Smart jump: if Tailscale is already installed & signed in, go straight to Share Link (Step 4)!
  // Otherwise go to Step 2 (One-Click Auto-Setup) or Step 3 (Browser Sign-In).
  const handleConfirmConsent = async () => {
    if (!consentChecked) return;
    const st = await refreshTsStatus();
    if (st?.installed && st?.logged_in) {
      await enterStep4AndOpenInvite();
      return;
    }
    if (st?.installed && !st?.logged_in) {
      setStep(3);
      return;
    }
    setStep(2);
  };

  // Step 2: 1-Click Automatic Tailscale Setup (Downloads + Installs + Opens Sign-In!)
  const handleInstallTailscale = async () => {
    setInstalling(true);
    setInstallError(null);
    try {
      await api.autoSetupTailscale({
        server_id: null,
        apply_all: false,
        enable_tailscale: false,
      });
      onTasksStarted();
      onNotify(
        'Auto-Setup started! Downloading official Tailscale installer (approve the 1-time UAC prompt) and opening browser sign-in...',
        'success'
      );
      // Poll until installed (and signed in if user completes browser login quickly!)
      let tries = 0;
      const poll = window.setInterval(async () => {
        tries += 1;
        const st = await refreshTsStatus();
        if (st?.installed && st?.logged_in) {
          window.clearInterval(poll);
          setInstalling(false);
          onNotify('Tailscale installed and signed in! Opening server invitation link...', 'success');
          await enterStep4AndOpenInvite();
        } else if (st?.installed && tries >= 4) {
          window.clearInterval(poll);
          setInstalling(false);
          setStep(3);
        } else if (tries >= 20) {
          window.clearInterval(poll);
          setInstalling(false);
          setInstallError(
            'Tailscale is not detected yet. Finish the installer (or approve the Windows administrator prompt), or use the official download page below and click Re-check.'
          );
        }
      }, 3000);
    } catch (err) {
      setInstalling(false);
      setInstallError((err as Error).message);
    }
  };

  // Step 3: One-Time Browser Sign-In
  const handleBrowserLogin = async () => {
    setLoggingIn(true);
    setLoginWaitTimedOut(false);
    try {
      const res = await api.loginTailscale();
      setTsStatus(res.status);
      if (res.logged_in) {
        onNotify('Signed into Tailscale! Opening server share link...', 'success');
        setLoggingIn(false);
        await enterStep4AndOpenInvite();
        return;
      }
      onNotify('Browser opened for one-time Tailscale sign-in.', 'success');
      let checks = 0;
      const poll = window.setInterval(async () => {
        checks += 1;
        const st = await refreshTsStatus();
        if (st?.logged_in) {
          window.clearInterval(poll);
          setLoggingIn(false);
          onNotify('Tailscale sign-in confirmed! Opening server share link...', 'success');
          await enterStep4AndOpenInvite();
        } else if (checks >= 12) {
          window.clearInterval(poll);
          setLoggingIn(false);
          setLoginWaitTimedOut(true);
        }
      }, 3000);
    } catch (err) {
      setLoggingIn(false);
      setLoginWaitTimedOut(true);
      onNotify((err as Error).message, 'error');
    }
  };

  // Launch SKlauncher 4.0 with dedicated instance + required client mods + Tailscale address!
  const handleLaunchSklauncherTailscale = async () => {
    if (!target || !target.publicListing) return;
    const tsAddr = (
      domainInput.trim()
        ? `${domainInput.trim().replace(/\.$/, '')}:${target.port}`
        : target.tailscaleAddress
    ).trim();
    if (!tsAddr) {
      onNotify('Tailscale .ts.net address is missing.', 'error');
      return;
    }
    setLaunchingSk(true);
    try {
      const listingForTs: PublicServerListing = {
        ...target.publicListing,
        address: tsAddr,
      };
      await api.joinPublicServerSklauncher(listingForTs, true);
      onTasksStarted();
      try {
        await navigator.clipboard.writeText(tsAddr);
      } catch {
        // ignore clipboard error
      }
      setSkLaunched(true);
      onNotify(
        `Creating "${target.serverName}" instance in SKlauncher (${target.publicListing.mod_count} mods) & copied ${tsAddr} to clipboard!`,
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLaunchingSk(false);
    }
  };

  const handleDownloadTailscaleMrpack = async () => {
    if (!target?.publicListing) return;
    setDownloadingPack(true);
    try {
      await api.downloadPublicServerMrpack(target.publicListing);
      onNotify(`Downloaded ${target.serverName} client .mrpack!`, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setDownloadingPack(false);
    }
  };

  // Step 5: Save & verify full .ts.net domain + port
  const handleSaveAndCheckDomain = async () => {
    if (!target) return;
    const clean = domainInput.trim();
    if (!clean) {
      setDomainError(
        'Enter the server’s full Tailscale domain ending in .ts.net (for example, my-pc.tail1234.ts.net).'
      );
      return;
    }
    setDomainError(null);
    setSavingDomain(true);
    try {
      const saved = await api.updateServerConnectionMethods(target.serverId, {
        tailscale_domain: clean,
      });
      if (onServerUpdated && saved.server) onServerUpdated(saved.server);
      const savedDomain = saved.connection_methods.tailscale_domain || clean;
      setDomainInput(savedDomain);
      setDiagnosing(true);
      const result = await api.diagnoseTailscale(savedDomain, target.port);
      setDiag(result);
    } catch (err) {
      setDomainError((err as Error).message);
    } finally {
      setSavingDomain(false);
      setDiagnosing(false);
    }
  };

  const handleRunQuickDiagnose = async () => {
    if (!target || !domainInput.trim()) return;
    setDiagnosing(true);
    setDomainError(null);
    try {
      const result = await api.diagnoseTailscale(domainInput.trim(), target.port);
      setDiag(result);
    } catch (err) {
      setDomainError((err as Error).message);
    } finally {
      setDiagnosing(false);
    }
  };

  const handleFinishSetup = () => {
    if (!target) return;
    const fullAddr = domainInput.trim()
      ? `${domainInput.trim().replace(/\.$/, '')}:${target.port}`
      : target.tailscaleAddress;
    markTailscaleSetupComplete(target.serverId, true);
    setAlreadySetup(true);
    if (fullAddr) {
      copyText('final-addr', fullAddr, 'Tailscale server address');
    }
  };

  if (!target) return null;

  const fullAddress = domainInput.trim()
    ? `${domainInput.trim().replace(/\.$/, '')}:${target.port}`
    : target.tailscaleAddress;

  return (
    <ModalShell
      open={Boolean(target)}
      onClose={onClose}
      maxWidth="max-w-2xl"
      ariaLabelledBy="ts-wizard-title"
    >
      <div className="flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl accent-pill flex items-center justify-center shrink-0">
              <Network className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1
                id="ts-wizard-title"
                className="font-display text-base font-bold text-[var(--text-primary)] truncate"
              >
                {alreadySetup
                  ? `Connect via Tailscale — ${target.serverName}`
                  : `Tailscale One-Time Setup — ${target.serverName}`}
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                {alreadySetup
                  ? 'One-time setup complete — 1-click Tailscale join ready'
                  : `Step ${step} of 5 · Guided optional peer connection`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Tailscale setup dialog"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* ==============================================================
              FAST PATH: Ready to Play via Tailscale (SKlauncher + Mods + Copy-Paste)
              ============================================================== */}
          {alreadySetup ? (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/35 flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="text-xs space-y-1">
                  <div className="font-bold text-[var(--text-primary)]">
                    Tailscale is ready for {target.serverName}!
                  </div>
                  <p className="text-[var(--text-secondary)]">
                    Launch directly in SKlauncher (auto-creates instance &amp; downloads client mods), then copy &amp; paste the Tailscale server address into Minecraft to join.
                  </p>
                </div>
              </div>

              {/* 1-Click SKlauncher Instance + Client Mods Auto-Installer */}
              {target.publicListing && (
                <div className="p-4 rounded-2xl surface space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 accent-text" aria-hidden="true" />
                      <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
                        Launch in SKlauncher 4.0 (Auto-Install Mods)
                      </h2>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                        skStatus?.installed
                          ? 'bg-emerald-500/18 text-emerald-300 border-emerald-500/35'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                      }`}
                    >
                      {skStatus?.installed ? 'SKlauncher Detected' : 'SKlauncher Not Found'}
                    </span>
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {skStatus?.installed
                      ? `Creates a dedicated "${target.serverName}" instance in SKlauncher${
                          target.publicListing.mod_count > 0
                            ? `, automatically downloads all ${target.publicListing.mod_count} required client mod${
                                target.publicListing.mod_count === 1 ? '' : 's'
                              }`
                            : ''
                        }${
                          target.publicListing.resource_pack ? ' + resource pack' : ''
                        }, saves ${fullAddress} to Multiplayer, and opens SKlauncher!`
                      : 'SKlauncher 4.0 was not found on this PC. Copy the Tailscale address below into any Minecraft launcher (or download the .mrpack for Modrinth App / Prism Launcher).'}
                  </p>

                  {skLaunched && (
                    <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-xs text-emerald-200">
                      <strong>SKlauncher setup started!</strong> Your Tailscale address{' '}
                      <code className="font-mono text-[var(--text-primary)]">{fullAddress}</code>{' '}
                      is copied to your clipboard — in Minecraft, open <strong>Multiplayer → Direct Connection</strong> and paste (<kbd className="px-1 py-0.5 rounded bg-[var(--bg-chip)] font-mono text-[10px]">Ctrl+V</kbd>) to join!
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {skStatus?.installed && (
                      <button
                        type="button"
                        disabled={launchingSk || !fullAddress}
                        onClick={handleLaunchSklauncherTailscale}
                        className="btn-primary flex-1 min-w-[220px] inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                      >
                        {launchingSk ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="w-4 h-4" aria-hidden="true" />
                        )}
                        <span>
                          Open SKlauncher &amp; Install{' '}
                          {target.publicListing.mod_count > 0
                            ? `${target.publicListing.mod_count} Client Mods`
                            : 'Server Profile'}
                        </span>
                      </button>
                    )}

                    {target.publicListing.mod_count > 0 && (
                      <button
                        type="button"
                        disabled={downloadingPack}
                        onClick={handleDownloadTailscaleMrpack}
                        className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        {downloadingPack ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Download className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                        )}
                        <span>Download .mrpack ({target.publicListing.mod_count} mods)</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Copyable Tailscale Address + Clear 3-Step Join Instructions */}
              <div className="p-4 rounded-2xl surface space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Tailscale Minecraft Server Address (.ts.net)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="flex-1 min-w-[200px] px-3.5 py-2.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-primary)] select-all truncate">
                    {fullAddress || 'Not saved yet — click Re-run setup'}
                  </code>
                  {fullAddress && (
                    <button
                      type="button"
                      onClick={() => copyText('quick-ts', fullAddress, 'Tailscale server address')}
                      className="btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {copiedKey === 'quick-ts' ? (
                        <>
                          <Check className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Copy Tailscale Address</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Clear Copy-Paste Join Instructions */}
                <ol className="p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-1.5 text-[11px] text-[var(--text-secondary)] list-decimal list-inside leading-relaxed">
                  <li>
                    Click <strong className="text-[var(--text-primary)]">Copy Tailscale Address</strong> above (make sure Tailscale is running on your PC).
                  </li>
                  <li>
                    Launch the <strong className="text-[var(--text-primary)]">{target.serverName}</strong> instance in SKlauncher (or your Minecraft launcher) and click <strong className="text-[var(--text-primary)]">Multiplayer → Direct Connection</strong> (or <strong className="text-[var(--text-primary)]">Add Server</strong>).
                  </li>
                  <li>
                    Paste (<code className="font-mono text-[var(--text-primary)]">Ctrl+V</code>) <code className="font-mono text-[var(--text-primary)]">{fullAddress}</code> into Server Address and click <strong className="text-[var(--text-primary)]">Join Server</strong>!
                  </li>
                </ol>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {(target.hasInvite || target.inviteUrl) && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.openTailscaleInvite(target.serverId, target.inviteUrl || null);
                          onNotify('Opened Tailscale invitation link in your browser.', 'success');
                        } catch (err) {
                          onNotify((err as Error).message, 'error');
                        }
                      }}
                      className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                      <span>Open Invite Link Again</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={diagnosing || !domainInput.trim()}
                    onClick={handleRunQuickDiagnose}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    {diagnosing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Activity className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                    )}
                    <span>Test Connection (Direct vs Relay)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAlreadySetup(false);
                      setStep(1);
                    }}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Re-run Setup</span>
                  </button>

                  {target.playitEnabled && onSwitchToPlayit && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSwitchToPlayit(target.playitAddress);
                      }}
                      className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer ml-auto"
                    >
                      <Globe className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                      <span>Switch to playit.gg</span>
                    </button>
                  )}
                </div>
              </div>

              {diag && (
                <div
                  className={`p-3.5 rounded-xl border text-xs space-y-1.5 ${
                    diag.tcp_reachable
                      ? 'bg-emerald-500/10 border-emerald-500/35 text-[var(--text-primary)]'
                      : 'bg-amber-500/10 border-amber-500/35 text-[var(--text-primary)]'
                  }`}
                >
                  <div className="font-bold flex items-center gap-2">
                    <span>{diag.tcp_reachable ? 'Connection Verified' : 'Could Not Reach Server'}</span>
                    {diag.connection_mode === 'direct' && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] bg-emerald-500/20 text-emerald-300">
                        Direct P2P
                      </span>
                    )}
                    {diag.connection_mode === 'relay' && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] bg-amber-500/20 text-amber-200">
                        DERP Relayed ({diag.relay_name || 'relay'})
                      </span>
                    )}
                  </div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">{diag.summary}</p>
                  {diag.hard_nat && (
                    <p className="text-amber-200">
                      Hard / symmetric NAT detected (<code className="font-mono">MappingVariesByDestIP</code>). Latency may be similar to playit.gg.
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* 5-Step Indicator */}
              <ol className="grid grid-cols-5 gap-1.5 text-[11px]">
                {[
                  { n: 1, label: '1. Consent' },
                  { n: 2, label: '2. Install' },
                  { n: 3, label: '3. Sign In' },
                  { n: 4, label: '4. Accept' },
                  { n: 5, label: '5. Confirm' },
                ].map((s) => (
                  <li
                    key={s.n}
                    className={`px-2 py-1.5 rounded-lg text-center font-semibold border ${
                      step === s.n
                        ? 'accent-pill'
                        : step > s.n
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                        : 'bg-[var(--bg-chip)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                    }`}
                  >
                    {s.label}
                  </li>
                ))}
              </ol>

              {/* ==========================================================
                  STEP 1: Mandatory Warnings & Explicit Consent Screen
                  ========================================================== */}
              {step === 1 && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/35 space-y-2.5 text-xs">
                    <div className="flex items-center gap-2 font-bold text-sm text-[var(--text-primary)]">
                      <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                      <span>Read Before Connecting via Tailscale</span>
                    </div>

                    <ul className="space-y-2.5 text-[var(--text-secondary)] leading-relaxed">
                      <li>
                        <strong className="text-[var(--text-primary)]">1. Identity &amp; IP exposure:</strong>{' '}
                        Accepting a Tailscale share exposes your <strong>email address and profile avatar</strong> to the server owner so invites can be confirmed, and connecting exposes <strong>physical machine IP addresses</strong> because they are required to establish peer connections. Only accept if you trust the server owner, and treat the invite link like a password rather than sharing it publicly.
                      </li>
                      <li>
                        <strong className="text-[var(--text-primary)]">2. Lower ping is not guaranteed:</strong>{' '}
                        If symmetric or hard NAT, double NAT, strict firewalls, or CGNAT prevent a direct UDP peer-to-peer link, Tailscale falls back to a peer relay (if configured) or a DERP relay server, so latency may end up similar to playit.gg.
                      </li>
                      <li>
                        <strong className="text-[var(--text-primary)]">3. Your own tailnet stays protected:</strong>{' '}
                        Tailscale quarantines shared machines by default, keeping acceptance secure without exposing your own network.
                      </li>
                      <li>
                        <strong className="text-[var(--text-primary)]">4. One-time install &amp; sign-in:</strong>{' '}
                        Windows will ask <strong>once</strong> for administrator approval to install the Tailscale network driver, and you only need to sign into your free Tailscale account once.
                      </li>
                    </ul>
                  </div>

                  <label className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-start gap-3 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={consentChecked}
                      onChange={(e) => setConsentChecked(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-range shrink-0"
                    />
                    <span className="text-[var(--text-primary)] font-semibold leading-snug">
                      I understand these privacy, IP, NAT, and administrator-approval notices, and I trust the owner of {target.serverName}.
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-[var(--border-subtle)]">
                    {target.playitEnabled && onSwitchToPlayit ? (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onSwitchToPlayit(target.playitAddress);
                        }}
                        className="btn-secondary inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                      >
                        <Globe className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                        <span>Use playit.gg Instead (Hides IP)</span>
                      </button>
                    ) : (
                      <div className="flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={onClose}
                          className="btn-secondary px-4 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <span className="text-[11px] text-[var(--text-muted)]">
                          Prefer not to use Tailscale? Ask the server owner to enable playit.gg.
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={!consentChecked}
                      onClick={handleConfirmConsent}
                      className="btn-primary inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                      <span>I Understand — Continue</span>
                    </button>
                  </div>
                </div>
              )}

              {/* ==========================================================
                  STEP 2: Check & Install Official Tailscale Client
                  ========================================================== */}
              {step === 2 && (
                <div className="space-y-4">
                  <div className="surface rounded-2xl p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
                        Step 2 — Check &amp; Install Tailscale (Windows 10 or later)
                      </h2>
                      {tsStatus?.installed ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/18 text-emerald-300 border border-emerald-500/35">
                          Installed {tsStatus.version ? `(${tsStatus.version})` : ''}
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-200 border border-amber-500/35">
                          Not Installed
                        </span>
                      )}
                    </div>

                    {tsStatus?.installed ? (
                      <p className="text-xs text-[var(--text-secondary)]">
                        Tailscale is already installed on your PC. Click <strong>Next: Browser Sign-In</strong> to continue!
                      </p>
                    ) : (
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        Tailscale was not found on this PC. Click below to download and install the official Windows client from <code className="font-mono">pkgs.tailscale.com</code>.{' '}
                        <strong className="text-[var(--text-primary)]">
                          Windows will ask once for administrator approval
                        </strong>{' '}
                        to install the virtual network driver.
                      </p>
                    )}

                    {installError && (
                      <div
                        role="alert"
                        className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/35 text-xs text-amber-200 flex items-start gap-2"
                      >
                        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" aria-hidden="true" />
                        <span>{installError}</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      {!tsStatus?.installed && (
                        <button
                          type="button"
                          disabled={installing}
                          onClick={handleInstallTailscale}
                          className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                        >
                          {installing ? (
                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Download className="w-4 h-4" aria-hidden="true" />
                          )}
                          <span>Download &amp; Install Official Tailscale</span>
                        </button>
                      )}

                      <a
                        href={tsStatus?.download_page_url || 'https://tailscale.com/download/windows'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold"
                      >
                        <ExternalLink className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                        <span>Official Download Page</span>
                      </a>

                      <button
                        type="button"
                        disabled={checking}
                        onClick={() => refreshTsStatus()}
                        className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
                        <span>Re-check</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={() => setStep(1)}
                      className="btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      disabled={!tsStatus?.installed}
                      onClick={() => setStep(3)}
                      className="btn-primary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      Next: Browser Sign-In
                    </button>
                  </div>
                </div>
              )}

              {/* ==========================================================
                  STEP 3: One-Time Browser Sign-In
                  ========================================================== */}
              {step === 3 && (
                <div className="space-y-4">
                  <div className="surface rounded-2xl p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
                        Step 3 — One-Time Free Tailscale Sign-In
                      </h2>
                      {tsStatus?.logged_in ? (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/18 text-emerald-300 border border-emerald-500/35">
                          Signed In
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-200 border border-amber-500/35">
                          Waiting for Sign-In
                        </span>
                      )}
                    </div>

                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Sign in once in your browser with your own free Tailscale account. Accepting a shared machine requires being the{' '}
                      <strong className="text-[var(--text-primary)]">
                        Owner, Admin, or IT admin
                      </strong>{' '}
                      of your own personal tailnet (which is automatic when you create your own free personal account).
                    </p>

                    {loginWaitTimedOut && !tsStatus?.logged_in && (
                      <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200">
                        Still waiting for Tailscale login to finish. Complete sign-in in your browser, then click <strong>Retry Check</strong> — or click <strong>Manual Continue</strong> if you already signed in via the system tray.
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      {!tsStatus?.logged_in && (
                        <button
                          type="button"
                          disabled={loggingIn}
                          onClick={handleBrowserLogin}
                          className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                        >
                          {loggingIn ? (
                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <LogIn className="w-4 h-4" aria-hidden="true" />
                          )}
                          <span>{loggingIn ? 'Waiting for Browser Sign-In...' : 'Sign In in Browser'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={checking}
                        onClick={() => refreshTsStatus()}
                        className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
                        <span>Retry Check</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Back
                    </button>
                    <div className="flex items-center gap-2">
                      {!tsStatus?.logged_in && (
                        <button
                          type="button"
                          onClick={enterStep4AndOpenInvite}
                          className="btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                        >
                          Manual Continue
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={enterStep4AndOpenInvite}
                        className="btn-primary px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                      >
                        Next: Open Share Link
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ==========================================================
                  STEP 4: Auto-Copy & Open Server's Reusable Share Link
                  ========================================================== */}
              {step === 4 && (
                <div className="space-y-4">
                  <div className="surface rounded-2xl p-5 space-y-3">
                    <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
                      Step 4 — Accept Server&apos;s Tailscale Share Link
                    </h2>

                    {inviteLoading ? (
                      <div className="py-4 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                        <Loader2 className="w-4 h-4 animate-spin accent-text" aria-hidden="true" />
                        <span>Preparing server share link...</span>
                      </div>
                    ) : inviteInfo?.has_invite ? (
                      <>
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          {inviteAutoOpened
                            ? 'ALauncher copied the share link to your clipboard and opened it in your default browser. Click Accept on Tailscale, then return here.'
                            : 'Click Open Share Link in Browser below (or Copy Share Link) and click Accept on Tailscale.'}{' '}
                          <strong className="text-[var(--text-primary)]">
                            Treat this invite link like a password — do not post it publicly.
                          </strong>
                        </p>

                        <div className="flex flex-wrap items-center gap-2.5 pt-1">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await api.openTailscaleInvite(
                                  target.serverId,
                                  inviteInfo.invite_url || target.inviteUrl || null
                                );
                                onNotify('Opened Tailscale share link in browser.', 'success');
                              } catch (err) {
                                onNotify((err as Error).message, 'error');
                              }
                            }}
                            className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
                          >
                            <ExternalLink className="w-4 h-4" aria-hidden="true" />
                            <span>Open Share Link in Browser</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              copyText('invite-link', inviteInfo.invite_url, 'Tailscale share link')
                            }
                            className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                          >
                            {copiedKey === 'invite-link' ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                                <span>Copied Link!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Copy Share Link</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => setInviteExpiredHelp((v) => !v)}
                            className="text-xs font-semibold accent-text hover:underline cursor-pointer ml-auto"
                          >
                            Link expired?
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200 leading-relaxed">
                        <strong className="block text-[var(--text-primary)]">
                          No share link saved for this server yet
                        </strong>
                        Ask the server owner to paste their reusable Tailscale share link in{' '}
                        <strong>Multiplayer → Tailscale (Optional)</strong>, or paste it in your browser directly and click Accept before continuing.
                      </div>
                    )}

                    {inviteExpiredHelp && (
                      <div
                        role="alert"
                        className="p-3.5 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs text-rose-200 leading-relaxed"
                      >
                        <strong>Invite link expired?</strong> Unused Tailscale invite links (both single-use and reusable) expire after <strong>30 days</strong>, and reusable links can be used up to 1,000 times. Ask the server owner to generate and save a fresh reusable share link in ALauncher.
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={() => setStep(3)}
                      className="btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (domainInput.trim().toLowerCase().endsWith('.ts.net')) {
                          handleFinishSetup();
                        } else {
                          setStep(5);
                        }
                      }}
                      className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {domainInput.trim().toLowerCase().endsWith('.ts.net')
                          ? 'I Accepted — Launch in SKlauncher / Join'
                          : 'I Clicked Accept — Confirm Domain'}
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* ==========================================================
                  STEP 5: Save & Confirm Full .ts.net Domain Name (+ Port)
                  ========================================================== */}
              {step === 5 && (
                <div className="space-y-4">
                  <div className="surface rounded-2xl p-5 space-y-3.5">
                    <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
                      Step 5 — Save &amp; Confirm Full <code className="font-mono">.ts.net</code> Address
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                      Shared machines over MagicDNS require the{' '}
                      <strong className="text-[var(--text-primary)]">
                        full domain name ending in <code className="font-mono">.ts.net</code>
                      </strong>{' '}
                      on Tailscale v1.4 or later (rather than a short machine name or bare IP address), paired with game port <code className="font-mono">{target.port}</code>.
                    </p>

                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor="wizard-ts-domain" className="visually-hidden">
                        Full Tailscale .ts.net domain name
                      </label>
                      <input
                        id="wizard-ts-domain"
                        type="text"
                        value={domainInput}
                        onChange={(e) => {
                          setDomainInput(e.target.value);
                          setDomainError(null);
                        }}
                        placeholder="host-pc.tail1234.ts.net"
                        className="input-field flex-1 min-w-[220px] px-3.5 py-2.5 rounded-xl text-xs font-mono"
                      />
                      <span className="px-3 py-2.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] text-xs font-mono text-[var(--text-secondary)]">
                        :{target.port}
                      </span>
                      <button
                        type="button"
                        disabled={savingDomain || diagnosing}
                        onClick={handleSaveAndCheckDomain}
                        className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold cursor-pointer"
                      >
                        {savingDomain || diagnosing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Activity className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                        )}
                        <span>Save &amp; Test Reachability</span>
                      </button>
                    </div>

                    {domainError && (
                      <div role="alert" className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs text-rose-200">
                        {domainError}
                      </div>
                    )}

                    {diag && (
                      <div
                        className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                          diag.tcp_reachable
                            ? 'bg-emerald-500/10 border-emerald-500/35 text-[var(--text-primary)]'
                            : 'bg-amber-500/10 border-amber-500/35 text-[var(--text-primary)]'
                        }`}
                      >
                        <div className="font-bold flex flex-wrap items-center gap-2">
                          <span>{diag.tcp_reachable ? 'Tailscale Address Verified!' : 'Could Not Reach .ts.net Server Yet'}</span>
                          {diag.connection_mode === 'direct' && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] bg-emerald-500/20 text-emerald-300">
                              Direct P2P
                            </span>
                          )}
                          {diag.connection_mode === 'relay' && (
                            <span className="px-2 py-0.5 rounded-full text-[11px] bg-amber-500/20 text-amber-200">
                              DERP Relayed
                            </span>
                          )}
                        </div>
                        <p className="text-[var(--text-secondary)] leading-relaxed">{diag.summary}</p>
                        {!diag.tcp_reachable && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={handleSaveAndCheckDomain}
                              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" aria-hidden="true" />
                              <span>Retry Connection</span>
                            </button>
                            {target.playitEnabled && onSwitchToPlayit && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onSwitchToPlayit(target.playitAddress);
                                }}
                                className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                              >
                                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Switch Back to playit.gg</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={() => setStep(4)}
                      className="btn-secondary px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Back
                    </button>

                    <div className="flex flex-wrap items-center gap-2">
                      {target.playitEnabled && onSwitchToPlayit && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onSwitchToPlayit(target.playitAddress);
                          }}
                          className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                        >
                          <Globe className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
                          <span>Switch to playit.gg</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={!domainInput.trim().toLowerCase().endsWith('.ts.net')}
                        onClick={handleFinishSetup}
                        className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Finish Setup &amp; Copy Address</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
