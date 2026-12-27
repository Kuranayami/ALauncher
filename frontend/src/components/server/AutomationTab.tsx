import { Archive, Clock, Loader2, RefreshCw, Save, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../api';
import type { ServerAutomationConfig, ServerRecord } from '../../types';
import { SpringToggle } from '../badges';

interface AutomationTabProps {
  server: ServerRecord;
  onServerUpdated: (srv: ServerRecord) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const DEFAULT_CFG: ServerAutomationConfig = {
  auto_restart_on_crash: false,
  max_crash_restarts: 3,
  crash_window_minutes: 10,
  scheduled_backup_enabled: false,
  backup_interval_hours: 6,
  backup_keep_last: 5,
  scheduled_restart_enabled: false,
  restart_interval_hours: 12,
  restart_warn_seconds: 60,
};

export function AutomationTab({ server, onServerUpdated, onNotify }: AutomationTabProps) {
  const [cfg, setCfg] = useState<ServerAutomationConfig>(server.automation || DEFAULT_CFG);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getAutomation(server.id);
      setCfg(data.automation);
      setLastBackupAt(data.last_auto_backup_at || null);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [server.id, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateAutomation(server.id, cfg);
      setCfg(res.automation);
      onServerUpdated(res.server);
      onNotify('Automation schedule saved', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="surface rounded-2xl py-12 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
        <Loader2 className="w-4 h-4 animate-spin accent-text" />
        <span>Loading automation rules...</span>
      </div>
    );
  }

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold text-[var(--text-primary)]">
            Server Automation &amp; Watchdog
          </h3>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Keep your server online automatically with crash recovery, scheduled world backups, and timed restarts.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>Save Automation</span>
        </button>
      </div>

      {/* 1. Crash Auto-Restart */}
      <div className="surface rounded-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl accent-pill shrink-0">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-[var(--text-primary)]">
                Auto-Restart on Crash
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Automatically restarts {server.name} 5 seconds after an unexpected crash, with crash-loop protection so broken mods don&apos;t spin endlessly.
              </p>
            </div>
          </div>
          <SpringToggle
            checked={cfg.auto_restart_on_crash}
            onChange={() =>
              setCfg((prev) => ({ ...prev, auto_restart_on_crash: !prev.auto_restart_on_crash }))
            }
          />
        </div>

        {cfg.auto_restart_on_crash && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[var(--border-subtle)]">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Max restart attempts before pausing
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={cfg.max_crash_restarts}
                onChange={(e) =>
                  setCfg((prev) => ({ ...prev, max_crash_restarts: Number(e.target.value) || 3 }))
                }
                className="input-field w-full px-3 py-2 rounded-xl text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Crash-loop window (minutes)
              </label>
              <input
                type="number"
                min={1}
                max={120}
                value={cfg.crash_window_minutes}
                onChange={(e) =>
                  setCfg((prev) => ({
                    ...prev,
                    crash_window_minutes: Number(e.target.value) || 10,
                  }))
                }
                className="input-field w-full px-3 py-2 rounded-xl text-xs font-mono"
              />
            </div>
          </div>
        )}
      </div>

      {/* 2. Scheduled Auto-Backups */}
      <div className="surface rounded-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl accent-pill shrink-0">
              <Archive className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-[var(--text-primary)]">
                Scheduled World Backups
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Automatically flushes chunks (<code className="font-mono">save-all</code>), archives your world, and prunes old auto-backups to keep disk usage bounded.
              </p>
              {lastBackupAt && (
                <div className="text-[11px] font-mono text-[var(--text-muted)] mt-1">
                  Last auto-backup: {new Date(lastBackupAt).toLocaleString()}
                </div>
              )}
            </div>
          </div>
          <SpringToggle
            checked={cfg.scheduled_backup_enabled}
            onChange={() =>
              setCfg((prev) => ({
                ...prev,
                scheduled_backup_enabled: !prev.scheduled_backup_enabled,
              }))
            }
          />
        </div>

        {cfg.scheduled_backup_enabled && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[var(--border-subtle)]">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Backup every (hours)
              </label>
              <input
                type="number"
                min={1}
                max={168}
                value={cfg.backup_interval_hours}
                onChange={(e) =>
                  setCfg((prev) => ({
                    ...prev,
                    backup_interval_hours: Number(e.target.value) || 6,
                  }))
                }
                className="input-field w-full px-3 py-2 rounded-xl text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Keep last N auto-backups
              </label>
              <input
                type="number"
                min={1}
                max={50}
                value={cfg.backup_keep_last}
                onChange={(e) =>
                  setCfg((prev) => ({ ...prev, backup_keep_last: Number(e.target.value) || 5 }))
                }
                className="input-field w-full px-3 py-2 rounded-xl text-xs font-mono"
              />
            </div>
          </div>
        )}
      </div>

      {/* 3. Scheduled Safe Restarts */}
      <div className="surface rounded-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl accent-pill shrink-0">
              <RefreshCw className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-bold text-[var(--text-primary)]">
                Scheduled Safe Restarts
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                Periodically restarts long-running modded servers to clear memory leaks, broadcasting an in-game countdown warning first.
              </p>
            </div>
          </div>
          <SpringToggle
            checked={cfg.scheduled_restart_enabled}
            onChange={() =>
              setCfg((prev) => ({
                ...prev,
                scheduled_restart_enabled: !prev.scheduled_restart_enabled,
              }))
            }
          />
        </div>

        {cfg.scheduled_restart_enabled && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-[var(--border-subtle)]">
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                Restart after uptime (hours)
              </label>
              <input
                type="number"
                min={1}
                max={168}
                value={cfg.restart_interval_hours}
                onChange={(e) =>
                  setCfg((prev) => ({
                    ...prev,
                    restart_interval_hours: Number(e.target.value) || 12,
                  }))
                }
                className="input-field w-full px-3 py-2 rounded-xl text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                In-game warning countdown (seconds)
              </label>
              <input
                type="number"
                min={10}
                max={300}
                value={cfg.restart_warn_seconds}
                onChange={(e) =>
                  setCfg((prev) => ({
                    ...prev,
                    restart_warn_seconds: Number(e.target.value) || 60,
                  }))
                }
                className="input-field w-full px-3 py-2 rounded-xl text-xs font-mono"
              />
            </div>
          </div>
        )}
      </div>

      <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5 px-1">
        <Clock className="w-3.5 h-3.5" />
        <span>
          Scheduled tasks run while ALauncher stays open. Configure Discord crash/start alerts in global Settings.
        </span>
      </div>
    </form>
  );
}
