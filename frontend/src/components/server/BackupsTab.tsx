import {
  Archive,
  Download,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, formatBytes } from '../../api';
import type { BackupEntry, ServerRecord } from '../../types';
import { ConfirmModal } from '../ConfirmModal';

interface BackupsTabProps {
  server: ServerRecord;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function BackupsTab({ server, onTasksStarted, onNotify }: BackupsTabProps) {
  const [backups, setBackups] = useState<BackupEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [label, setLabel] = useState('');
  const [creating, setCreating] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{
    kind: 'restore' | 'delete';
    backup: BackupEntry;
  } | null>(null);

  const loadBackups = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.listBackups(server.id);
      setBackups(list);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [server.id, onNotify]);

  useEffect(() => {
    loadBackups();
  }, [loadBackups]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await api.createBackup(server.id, label.trim() || undefined);
      setLabel('');
      onTasksStarted();
      onNotify('Creating world backup...', 'success');
      setTimeout(loadBackups, 2000);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleExecuteConfirm = async () => {
    if (!confirmAction) return;
    const { kind, backup } = confirmAction;
    setConfirmAction(null);
    if (kind === 'restore') {
      try {
        await api.restoreBackup(server.id, backup.filename);
        onTasksStarted();
        onNotify(`Restoring ${backup.filename}...`, 'success');
      } catch (err) {
        onNotify((err as Error).message, 'error');
      }
    } else {
      try {
        await api.deleteBackup(server.id, backup.filename);
        setBackups((prev) => prev.filter((x) => x.filename !== backup.filename));
        onNotify('Backup deleted', 'success');
      } catch (err) {
        onNotify((err as Error).message, 'error');
      }
    }
  };

  const isRunning = server.runtime.status === 'running' || server.runtime.status === 'starting';

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleCreate}
        className="surface rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div>
          <h3 className="text-sm font-semibold text-white">World backups</h3>
          <p className="text-xs text-[#8a8f98] mt-0.5">
            Compressed ZIP snapshots stored inside <code className="text-[#c5cad3]">backups/</code>.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Label (optional)"
            className="input-field px-3 py-1.5 rounded-lg text-xs w-44"
          />
          <button
            type="submit"
            disabled={creating}
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer shrink-0"
          >
            {creating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            <span>Backup world</span>
          </button>
          <button
            type="button"
            onClick={loadBackups}
            className="btn-secondary p-1.5 rounded-lg cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </form>

      <div className="surface rounded-xl overflow-hidden">
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-[var(--text-muted)] text-xs">
            <Loader2 className="w-4 h-4 animate-spin accent-text" />
            <span>Loading backups...</span>
          </div>
        ) : backups.length === 0 ? (
          <div className="py-12 text-center">
            <Archive className="w-7 h-7 text-[#4a4f5a] mx-auto mb-2" />
            <p className="text-sm font-medium text-[#c5cad3]">No backups yet</p>
            <p className="text-xs text-[#6e7480] mt-1">
              Start the server once to generate the world, then take a snapshot here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#22252b]">
            {backups.map((b) => (
              <div
                key={b.filename}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-[#1a1d22]"
              >
                <div>
                  <div className="text-xs font-mono font-medium text-white">{b.filename}</div>
                  <div className="text-[11px] text-[#7c828e] mt-0.5">
                    {formatBytes(b.size_bytes)} · {new Date(b.created_at).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <a
                    href={`/api/servers/${encodeURIComponent(server.id)}/backups/${encodeURIComponent(b.filename)}/download`}
                    className="btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Download</span>
                  </a>
                  <button
                    type="button"
                    disabled={isRunning}
                    title={isRunning ? 'Stop server before restoring' : 'Restore'}
                    onClick={() => setConfirmAction({ kind: 'restore', backup: b })}
                    className="btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#f0be7a] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAction({ kind: 'delete', backup: b })}
                    className="p-1.5 rounded-md text-[#6e7480] hover:text-[#f08383] hover:bg-[#e05252]/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={confirmAction?.kind === 'restore' ? 'Restore world backup?' : 'Delete backup?'}
        description={
          confirmAction?.kind === 'restore'
            ? `Restore "${confirmAction.backup.filename}"? This replaces the current world folders with this snapshot.`
            : `Delete "${confirmAction?.backup.filename || ''}" permanently?`
        }
        confirmLabel={confirmAction?.kind === 'restore' ? 'Restore' : 'Delete'}
        tone={confirmAction?.kind === 'restore' ? 'warning' : 'danger'}
        onConfirm={handleExecuteConfirm}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
