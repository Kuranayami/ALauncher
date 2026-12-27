import {
  Archive,
  Download,
  Loader2,
  Package,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, formatBytes } from '../api';
import type { ServerExportEntry, ServerRecord } from '../types';
import { ModalShell } from './ModalShell';

interface ExportServerModalProps {
  server: ServerRecord | null;
  onClose: () => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function ExportServerModal({
  server,
  onClose,
  onTasksStarted,
  onNotify,
}: ExportServerModalProps) {
  const [includeWorlds, setIncludeWorlds] = useState(true);
  const [includeMods, setIncludeMods] = useState(true);
  const [includeBackups, setIncludeBackups] = useState(false);
  const [includeLogs, setIncludeLogs] = useState(false);

  const [exportsList, setExportsList] = useState<ServerExportEntry[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [exporting, setExporting] = useState(false);

  const loadExports = useCallback(async () => {
    if (!server) return;
    setLoadingList(true);
    try {
      const list = await api.listExports(server.id);
      setExportsList(list);
    } catch {
      // ignore
    } finally {
      setLoadingList(false);
    }
  }, [server]);

  useEffect(() => {
    if (server) loadExports();
  }, [server, loadExports]);

  const handleExport = async () => {
    if (!server) return;
    setExporting(true);
    try {
      await api.exportServer(server.id, {
        include_worlds: includeWorlds,
        include_mods: includeMods,
        include_backups: includeBackups,
        include_logs: includeLogs,
      });
      onTasksStarted();
      onNotify(`Packaging "${server.name}" into a portable .zip...`, 'success');
      setTimeout(loadExports, 2000);
      setTimeout(loadExports, 5000);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteExport = async (filename: string) => {
    if (!server) return;
    try {
      await api.deleteExport(server.id, filename);
      setExportsList((prev) => prev.filter((e) => e.filename !== filename));
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  return (
    <ModalShell open={Boolean(server)} onClose={onClose} maxWidth="max-w-lg">
      {server && (
      <div className="flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
          <div>
            <h2 className="font-display text-[17px] font-bold text-[var(--text-primary)]">
              Export {server.name}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Creates a portable .zip with ALauncher metadata and a standalone start script
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Presets */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setIncludeWorlds(true);
                setIncludeMods(true);
                setIncludeBackups(false);
                setIncludeLogs(false);
              }}
              style={
                includeWorlds && includeMods && !includeBackups
                  ? {
                      backgroundColor: 'rgba(var(--accent-rgb), 0.13)',
                      borderColor: 'rgba(var(--accent-rgb), 0.55)',
                    }
                  : undefined
              }
              className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                includeWorlds && includeMods && !includeBackups
                  ? 'text-[var(--text-primary)]'
                  : 'bg-[var(--bg-chip)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Archive className="w-3.5 h-3.5 accent-text" />
                <span>Full server</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                Worlds, mods/plugins, configs, properties, and players.
              </p>
            </button>
            <button
              type="button"
              onClick={() => {
                setIncludeWorlds(false);
                setIncludeMods(true);
                setIncludeBackups(false);
                setIncludeLogs(false);
              }}
              style={
                !includeWorlds && includeMods
                  ? {
                      backgroundColor: 'rgba(var(--accent-rgb), 0.13)',
                      borderColor: 'rgba(var(--accent-rgb), 0.55)',
                    }
                  : undefined
              }
              className={`p-3.5 rounded-xl border text-left transition cursor-pointer ${
                !includeWorlds && includeMods
                  ? 'text-[var(--text-primary)]'
                  : 'bg-[var(--bg-chip)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold">
                <Package className="w-3.5 h-3.5 accent-text" />
                <span>Setup template</span>
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-1">
                Engine, mods, and configs only — lightweight for sharing.
              </p>
            </button>
          </div>

          {/* Granular Checkboxes */}
          <div className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-2.5 text-xs">
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[var(--text-primary)]">Include world folders (Overworld, Nether, End)</span>
              <input
                type="checkbox"
                checked={includeWorlds}
                onChange={(e) => setIncludeWorlds(e.target.checked)}
                className="accent-range"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[var(--text-primary)]">
                Include {server.loader === 'paper' || server.loader === 'crossplay' ? 'plugins/' : 'mods/'} folder ({server.mod_count} files)
              </span>
              <input
                type="checkbox"
                checked={includeMods}
                onChange={(e) => setIncludeMods(e.target.checked)}
                className="accent-range"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[var(--text-secondary)]">Include existing backups/ ({server.backup_count})</span>
              <input
                type="checkbox"
                checked={includeBackups}
                onChange={(e) => setIncludeBackups(e.target.checked)}
                className="accent-range"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span className="text-[var(--text-secondary)]">Include logs &amp; crash reports</span>
              <input
                type="checkbox"
                checked={includeLogs}
                onChange={(e) => setIncludeLogs(e.target.checked)}
                className="accent-range"
              />
            </label>
          </div>

          <button
            type="button"
            disabled={exporting}
            onClick={handleExport}
            className="w-full btn-primary inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold cursor-pointer"
          >
            {exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            <span>Generate export .zip</span>
          </button>

          {/* Previous Exports */}
          <div className="pt-2 border-t border-[#24272d]">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold text-[#b5bac4]">
                Ready downloads ({exportsList.length})
              </span>
              <button
                type="button"
                onClick={loadExports}
                className="text-xs text-[#7c828e] hover:text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${loadingList ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {exportsList.length === 0 ? (
              <div className="py-5 text-center text-xs text-[#656b76] rounded-lg bg-[#111214] border border-[#22252b]">
                No export archives generated for this server yet.
              </div>
            ) : (
              <div className="divide-y divide-[#22252b] rounded-lg bg-[#111214] border border-[#24272d] overflow-hidden">
                {exportsList.map((exp) => (
                  <div
                    key={exp.filename}
                    className="px-3 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono text-[#eceef2] truncate">{exp.filename}</div>
                      <div className="text-[11px] text-[#767c88]">
                        {formatBytes(exp.size_bytes)} · {new Date(exp.created_at).toLocaleString()}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={`/api/servers/${encodeURIComponent(server.id)}/exports/${encodeURIComponent(exp.filename)}`}
                        className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-medium"
                      >
                        <Download className="w-3 h-3" />
                        <span>Download</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleDeleteExport(exp.filename)}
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
        </div>
      </div>
      )}
    </ModalShell>
  );
}
