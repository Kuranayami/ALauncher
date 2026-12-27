import { motion } from 'framer-motion';
import { Check, Download, Loader2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import type { JavaInstallation, JavaRecommendation } from '../types';

interface JavaManagerViewProps {
  onTasksStarted: () => void;
  onJavaChanged: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function JavaManagerView({
  onTasksStarted,
  onJavaChanged,
  onNotify,
}: JavaManagerViewProps) {
  const [installs, setInstalls] = useState<JavaInstallation[]>([]);
  const [recs, setRecs] = useState<JavaRecommendation[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingMajor, setDownloadingMajor] = useState<number | null>(null);

  const loadJava = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getJava();
      setInstalls(data.installations);
      setRecs(data.recommendations);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadJava();
  }, [loadJava]);

  const handleDownload = async (major: number) => {
    setDownloadingMajor(major);
    try {
      await api.downloadJava(major);
      onTasksStarted();
      onNotify(`Downloading portable Eclipse Temurin Java ${major}...`, 'success');
      setTimeout(() => {
        loadJava();
        onJavaChanged();
      }, 4000);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setDownloadingMajor(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Java Runtimes
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Detected system installations and one-click portable Eclipse Temurin JREs.
          </p>
        </div>
        <button
          type="button"
          onClick={loadJava}
          className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Rescan</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {recs.map((rec, idx) => (
          <motion.div
            key={rec.major}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: idx * 0.04, type: 'spring', stiffness: 360, damping: 28 }}
            whileHover={{ y: -2 }}
            className={`surface rounded-xl p-4 flex flex-col justify-between gap-4 relative overflow-hidden ${
              rec.installed ? 'border-emerald-500/35' : ''
            }`}
          >
            {rec.installed && (
              <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-400 to-green-500" />
            )}
            <div>
              <div className="flex items-center justify-between">
                <span className="text-base font-bold font-mono text-[var(--text-primary)]">
                  Java {rec.major}
                </span>
                {rec.installed ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    <Check className="w-3 h-3" /> Installed
                  </span>
                ) : (
                  <span className="text-[11px] text-[var(--text-muted)]">Not installed</span>
                )}
              </div>
              <div className="text-xs text-[var(--text-secondary)] mt-1 font-medium">
                {rec.label}
              </div>
              <div className="text-[11px] text-[var(--text-muted)] mt-1 leading-relaxed">
                {rec.recommended_for}
              </div>
            </div>

            <button
              type="button"
              disabled={downloadingMajor === rec.major}
              onClick={() => handleDownload(rec.major)}
              className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold cursor-pointer ${
                rec.installed ? 'btn-secondary' : 'btn-primary'
              }`}
            >
              {downloadingMajor === rec.major ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>{rec.installed ? 'Reinstall' : `Download Java ${rec.major}`}</span>
            </button>
          </motion.div>
        ))}
      </div>

      <div className="surface rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[var(--border-subtle)]">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Detected on this PC ({installs.length})
          </h2>
        </div>

        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-[var(--text-secondary)] text-xs">
            <Loader2 className="w-4 h-4 animate-spin accent-text" />
            <span>Scanning...</span>
          </div>
        ) : installs.length === 0 ? (
          <div className="py-10 text-center text-xs text-[var(--text-muted)]">
            No Java installations found yet. Download Java 21 above to get started.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {installs.map((j) => (
              <div key={j.path} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold font-mono text-[var(--text-primary)]">
                      Java {j.major}
                    </span>
                    <span className="text-xs font-mono text-[var(--text-secondary)]">{j.version}</span>
                    <span className="text-xs text-[var(--text-muted)]">{j.vendor}</span>
                    <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-[var(--bg-chip)] text-[var(--text-secondary)] border border-[var(--border-subtle)]">
                      {j.source === 'managed' ? 'Portable' : j.source}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-[var(--text-muted)] mt-0.5 truncate">
                    {j.path}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
