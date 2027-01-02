import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { api, formatBytes } from '../api';
import type { AppUpdateInfo, BackgroundTask } from '../types';
import { ModalShell } from './ModalShell';

interface AppUpdateModalProps {
  open: boolean;
  updateInfo: AppUpdateInfo | null;
  checking: boolean;
  runningServersCount: number;
  activeUpdateTask: BackgroundTask | null;
  onClose: () => void;
  onRecheck: () => Promise<void>;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function AppUpdateModal({
  open,
  updateInfo,
  checking,
  runningServersCount,
  activeUpdateTask,
  onClose,
  onRecheck,
  onTasksStarted,
  onNotify,
}: AppUpdateModalProps) {
  const [starting, setStarting] = useState(false);

  const isRunningTask =
    activeUpdateTask?.status === 'running' || activeUpdateTask?.status === 'queued';
  const taskFailed = activeUpdateTask?.status === 'failed';
  const taskDone = activeUpdateTask?.status === 'completed';

  const handleApplyUpdate = async () => {
    setStarting(true);
    try {
      await api.applyAppUpdate();
      onTasksStarted();
      onNotify(
        `Downloading & applying ALauncher v${updateInfo?.latest_version || ''}...`,
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setStarting(false);
    }
  };

  const modeLabel =
    updateInfo?.install_mode === 'windows_exe'
      ? 'Windows 11 App (ALauncher.exe)'
      : updateInfo?.install_mode === 'linux_bundle'
      ? 'Linux x64 Desktop App'
      : updateInfo?.install_mode === 'git_source'
      ? 'Local Website (Git Sync + UI Rebuild)'
      : 'Manual Download';

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      maxWidth="max-w-lg"
      ariaLabelledBy="app-update-modal-title"
    >
      <div className="flex flex-col max-h-[86vh] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl accent-pill flex items-center justify-center shrink-0">
              <ArrowUpCircle className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1
                id="app-update-modal-title"
                className="font-display text-base font-bold text-[var(--text-primary)] truncate"
              >
                ALauncher Software Update
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                Current version:{' '}
                <code className="font-mono text-[var(--text-primary)]">
                  v{updateInfo?.current_version || '1.3.0'}
                </code>{' '}
                · {modeLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close update dialog"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {checking && !updateInfo ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
              <Loader2 className="w-4 h-4 animate-spin accent-text" aria-hidden="true" />
              <span>Checking GitHub Releases for updates...</span>
            </div>
          ) : updateInfo?.error ? (
            <div
              role="alert"
              className="p-4 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs text-rose-200 space-y-2"
            >
              <div className="font-bold">Could not check for updates right now</div>
              <p>{updateInfo.error}</p>
            </div>
          ) : updateInfo?.update_available ? (
            <>
              <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/35 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>New Update Available!</span>
                  </div>
                  <div className="font-display text-lg font-bold text-[var(--text-primary)] font-mono">
                    v{updateInfo.current_version} → v{updateInfo.latest_version}
                  </div>
                </div>
                {updateInfo.asset_size ? (
                  <span className="px-2.5 py-1 rounded-lg text-xs font-mono bg-[var(--bg-chip)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    {updateInfo.asset_name} · {formatBytes(updateInfo.asset_size)}
                  </span>
                ) : null}
              </div>

              {runningServersCount > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-xs text-amber-200 flex items-start gap-2.5 leading-relaxed">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    You have <strong>{runningServersCount} running Minecraft server{runningServersCount === 1 ? '' : 's'}</strong>. Clicking Update will cleanly save worlds, stop servers, swap in the new ALauncher version, and relaunch automatically. All your worlds, mods, and settings stay intact.
                  </span>
                </div>
              )}

              {!updateInfo.asset_ready &&
                (updateInfo.install_mode === 'windows_exe' ||
                  updateInfo.install_mode === 'linux_bundle') && (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200 leading-relaxed">
                    <strong>Build in progress:</strong> Release <code className="font-mono">v{updateInfo.latest_version}</code> was just published and GitHub Actions is still finishing the binary upload (~2 minutes). Click <strong>Check Again</strong> shortly.
                  </div>
                )}

              {updateInfo.release_notes && (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    What&apos;s New in v{updateInfo.latest_version}
                  </div>
                  <div className="p-3.5 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] max-h-44 overflow-y-auto text-xs text-[var(--text-secondary)] whitespace-pre-wrap leading-relaxed font-sans">
                    {updateInfo.release_notes}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="p-5 rounded-2xl surface text-center space-y-2">
              <CheckCircle2 className="w-8 h-8 text-emerald-400 mx-auto" aria-hidden="true" />
              <div className="font-display text-base font-bold text-[var(--text-primary)]">
                You&apos;re up to date!
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                ALauncher <code className="font-mono text-[var(--text-primary)]">v{updateInfo?.current_version || '1.3.0'}</code> is the latest official release.
              </p>
            </div>
          )}

          {/* Live Update Task Progress */}
          {activeUpdateTask && (
            <div
              className={`p-3.5 rounded-xl border text-xs space-y-2 ${
                taskFailed
                  ? 'bg-rose-500/12 border-rose-500/35 text-rose-200'
                  : taskDone
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
                  : 'surface text-[var(--text-primary)]'
              }`}
            >
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span className="inline-flex items-center gap-2">
                  {isRunningTask && (
                    <Loader2 className="w-3.5 h-3.5 animate-spin accent-text" aria-hidden="true" />
                  )}
                  <span>{activeUpdateTask.message || activeUpdateTask.title}</span>
                </span>
                <span className="font-mono text-[11px]">
                  {Math.round((activeUpdateTask.progress || 0) * 100)}%
                </span>
              </div>
              {isRunningTask && (
                <div className="h-1.5 rounded-full bg-[var(--bg-chip)] overflow-hidden">
                  <div
                    className="h-full rounded-full accent-bar transition-[width] duration-200"
                    style={{ width: `${Math.max(8, Math.round((activeUpdateTask.progress || 0) * 100))}%` }}
                  />
                </div>
              )}
              {taskFailed && activeUpdateTask.error && (
                <p className="text-[11.5px] text-rose-200">{activeUpdateTask.error}</p>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={checking || isRunningTask}
              onClick={onRecheck}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Check Again</span>
            </button>
            <a
              href={updateInfo?.release_url || 'https://github.com/Kuranayami/ALauncher/releases/latest'}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold"
            >
              <span>Release Page</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          </div>

          {updateInfo?.update_available && updateInfo.can_auto_update ? (
            <button
              type="button"
              disabled={starting || isRunningTask}
              onClick={handleApplyUpdate}
              className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              {starting || isRunningTask ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="w-4 h-4" aria-hidden="true" />
              )}
              <span>
                {isRunningTask
                  ? 'Updating...'
                  : `Update to v${updateInfo.latest_version} Now`}
              </span>
            </button>
          ) : updateInfo?.update_available ? (
            <a
              href={updateInfo.website_url || 'https://kuralauncher.ai.studio/'}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download v{updateInfo.latest_version}</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Close
            </button>
          )}
        </div>
      </div>
    </ModalShell>
  );
}
