import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Download, Loader2, X } from 'lucide-react';
import type { BackgroundTask } from '../types';

interface JobToastBarProps {
  tasks: BackgroundTask[];
  dismissedIds: Set<string>;
  onDismiss: (id: string) => void;
}

export function JobToastBar({ tasks, dismissedIds, onDismiss }: JobToastBarProps) {
  const now = Date.now();
  const visible = tasks
    .filter((t) => {
      if (dismissedIds.has(t.id)) return false;
      if (t.status === 'completed' && t.kind !== 'server_export') {
        const age = now - Date.parse(t.updated_at);
        if (!Number.isNaN(age) && age > 10_000) return false;
      }
      if (t.status === 'completed' && t.kind === 'server_export') {
        const age = now - Date.parse(t.updated_at);
        if (!Number.isNaN(age) && age > 30_000) return false;
      }
      return true;
    })
    .slice(0, 4);

  return (
    <div className="fixed bottom-5 right-5 z-50 w-[370px] max-w-[calc(100vw-2rem)] space-y-2.5 pointer-events-none">
      <AnimatePresence>
        {visible.map((task) => {
          const isRunning = task.status === 'running' || task.status === 'queued';
          const isDone = task.status === 'completed';
          const isFail = task.status === 'failed';
          const exportResult =
            isDone && task.kind === 'server_export' && task.result && typeof task.result === 'object'
              ? (task.result as { download_url?: string; filename?: string })
              : null;

          return (
            <motion.div
              key={task.id}
              layout
              initial={{ opacity: 0, y: 18, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 24, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 420, damping: 32 }}
              className={`pointer-events-auto rounded-2xl p-3.5 border backdrop-blur-xl shadow-2xl ${
                isFail
                  ? 'bg-[#241218]/95 border-[#f43f5e]/40'
                  : 'bg-[#151923]/95 border-white/[0.12]'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {isRunning && <Loader2 className="w-4 h-4 text-[#34d399] animate-spin shrink-0" />}
                  {isDone && <CheckCircle2 className="w-4 h-4 text-[#34d399] shrink-0" />}
                  {isFail && <AlertCircle className="w-4 h-4 text-[#fb7185] shrink-0" />}
                  <div className="text-[13px] font-semibold text-white truncate">{task.title}</div>
                </div>
                {!isRunning && (
                  <button
                    type="button"
                    onClick={() => onDismiss(task.id)}
                    className="text-[#737c8e] hover:text-white p-0.5 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="mt-1 text-xs text-[#98a2b3] line-clamp-2">
                {task.error || task.message}
              </div>

              {exportResult?.download_url && (
                <a
                  href={exportResult.download_url}
                  className="mt-2.5 btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download {exportResult.filename}</span>
                </a>
              )}

              {isRunning && (
                <div className="mt-2.5 flex items-center gap-2.5">
                  <div className="flex-1 h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                    <motion.div
                      className="h-full rounded-full bg-gradient-to-r from-[#22c55e] to-[#34d399]"
                      animate={{ width: `${Math.max(5, task.progress)}%` }}
                      transition={{ duration: 0.35 }}
                    />
                  </div>
                  <span className="text-[11px] font-mono text-[#86efac] w-9 text-right">
                    {Math.round(task.progress)}%
                  </span>
                </div>
              )}
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
