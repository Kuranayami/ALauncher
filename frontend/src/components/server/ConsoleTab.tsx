import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDownToLine,
  FileText,
  Loader2,
  Search,
  Send,
  ShieldCheck,
  Stethoscope,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, consoleWsUrl, formatUptime } from '../../api';
import type {
  ConsoleLogEntry,
  CrashFinding,
  DiagnosticsResult,
  ServerRecord,
  ServerRuntimeStatus,
} from '../../types';

interface ConsoleTabProps {
  server: ServerRecord;
  onStatusUpdate: (status: ServerRuntimeStatus) => void;
  onOpenTab: (tab: 'mods' | 'properties' | 'files') => void;
  onOpenCrashFile: (path: string) => void;
  onBrowseModQuery: (query: string) => void;
  onServerUpdated: (srv: ServerRecord) => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const QUICK_COMMANDS = [
  'list',
  'save-all',
  'time set day',
  'time set night',
  'weather clear',
  'gamerule keepInventory true',
  'gamemode creative @a',
  'gamemode survival @a',
];

const COMMAND_TEMPLATES = [
  { label: '/gamemode creative …', fill: 'gamemode creative ' },
  { label: '/gamemode survival …', fill: 'gamemode survival ' },
  { label: '/tp …', fill: 'tp ' },
  { label: '/kill …', fill: 'kill ' },
  { label: '/give …', fill: 'give ' },
  { label: '/op …', fill: 'op ' },
];

export function ConsoleTab({
  server,
  onStatusUpdate,
  onOpenTab,
  onOpenCrashFile,
  onBrowseModQuery,
  onServerUpdated,
  onTasksStarted,
  onNotify,
}: ConsoleTabProps) {
  const [logs, setLogs] = useState<ConsoleLogEntry[]>([]);
  const [connected, setConnected] = useState(false);
  const [command, setCommand] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIdx, setHistIdx] = useState(-1);
  const [filterText, setFilterText] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const cmdInputRef = useRef<HTMLInputElement>(null);
  const [diag, setDiag] = useState<DiagnosticsResult | null>(null);
  const [diagOpen, setDiagOpen] = useState(false);
  const [diagLoading, setDiagLoading] = useState(false);
  const [fixingId, setFixingId] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const logBoxRef = useRef<HTMLDivElement>(null);
  const onStatusUpdateRef = useRef(onStatusUpdate);
  onStatusUpdateRef.current = onStatusUpdate;

  const runDiagnostics = useCallback(
    async (silent = false) => {
      setDiagLoading(true);
      try {
        const res = await api.getDiagnostics(server.id);
        setDiag(res);
        setDiagOpen(true);
        if (!silent && res.findings.length === 0) {
          onNotify('No crash issues detected in recent logs!', 'success');
        }
      } catch (err) {
        if (!silent) onNotify((err as Error).message, 'error');
      } finally {
        setDiagLoading(false);
      }
    },
    [server.id, onNotify]
  );

  // Auto-analyze crashes when server enters crashed state
  useEffect(() => {
    if (server.runtime.status === 'crashed') {
      runDiagnostics(true);
    }
  }, [server.runtime.status, runDiagnostics]);

  const handleFixAction = async (finding: CrashFinding) => {
    if (!finding.fix_action) return;
    setFixingId(finding.id);
    try {
      if (finding.fix_action === 'filter_client_mods') {
        const res = await api.scanModSides(server.id, true);
        onNotify(
          res.disabled_now.length > 0
            ? `Disabled ${res.disabled_now.length} client-only mod(s): ${res.disabled_now.slice(0, 3).join(', ')}`
            : 'Scanned all mods — check Mods tab to disable any custom client mod.',
          'success'
        );
      } else if (finding.fix_action === 'install_java') {
        const maj = Number(finding.fix_payload?.major_version || 21);
        await api.downloadJava(maj);
        onTasksStarted();
        onNotify(`Downloading portable Java ${maj}...`, 'success');
      } else if (finding.fix_action === 'accept_eula') {
        const updated = await api.updateServer(server.id, { eula_accepted: true });
        onServerUpdated(updated);
        onNotify('Accepted Mojang EULA — ready to start!', 'success');
      } else if (finding.fix_action === 'browse_mod') {
        onBrowseModQuery(String(finding.fix_payload?.query || ''));
      } else if (finding.fix_action === 'open_properties') {
        onOpenTab('properties');
      } else if (finding.fix_action === 'open_mods') {
        onOpenTab('mods');
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setFixingId(null);
    }
  };

  useEffect(() => {
    let active = true;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (!active) return;
      const ws = new WebSocket(consoleWsUrl(server.id));
      wsRef.current = ws;

      ws.onopen = () => {
        if (active) setConnected(true);
      };

      ws.onmessage = (ev) => {
        if (!active) return;
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === 'snapshot') {
            setLogs(msg.logs || []);
            if (msg.status) onStatusUpdateRef.current(msg.status);
          } else if (msg.type === 'log' && msg.data) {
            setLogs((prev) => {
              const next = [...prev, msg.data as ConsoleLogEntry];
              return next.length > 1500 ? next.slice(-1500) : next;
            });
          } else if (msg.type === 'status' && msg.data) {
            onStatusUpdateRef.current(msg.data as ServerRuntimeStatus);
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (!active) return;
        setConnected(false);
        reconnectTimer = window.setTimeout(connect, 2500);
      };
    };

    connect();
    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [server.id]);

  useEffect(() => {
    if (autoScroll && logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [logs, autoScroll]);

  const sendCmd = (rawCmd: string) => {
    const clean = rawCmd.trim();
    if (!clean) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'command', command: clean }));
    }
    setHistory((prev) => [clean, ...prev.slice(0, 49)]);
    setHistIdx(-1);
    setCommand('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (history.length > 0) {
        const nextIdx = Math.min(histIdx + 1, history.length - 1);
        setHistIdx(nextIdx);
        setCommand(history[nextIdx]);
      }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (histIdx > 0) {
        const nextIdx = histIdx - 1;
        setHistIdx(nextIdx);
        setCommand(history[nextIdx]);
      } else {
        setHistIdx(-1);
        setCommand('');
      }
    }
  };

  const rt = server.runtime;
  const isLive = rt.status === 'running' || rt.status === 'starting';
  const ramPct = server.max_ram_mb > 0 ? Math.min(100, (rt.ram_mb / server.max_ram_mb) * 100) : 0;

  const filteredLogs = filterText.trim()
    ? logs.filter((l) => l.line.toLowerCase().includes(filterText.trim().toLowerCase()))
    : logs;

  const lineClass = (level: ConsoleLogEntry['level']) => {
    switch (level) {
      case 'error':
        return 'text-[#fda4af]';
      case 'warn':
        return 'text-[#fde68a]';
      case 'system':
        return 'text-[#7dd3fc]';
      case 'success':
        return 'text-[#86efac]';
      default:
        return 'text-[#dce2ec]';
    }
  };

  return (
    <div className="space-y-4">
      {/* Smart Crash Analyzer Panel */}
      {diagOpen && diag && (
        <div className="surface rounded-2xl p-4 space-y-3 border-[var(--accent)]/35">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
              <Stethoscope className="w-4 h-4 accent-text" />
              <span>Smart Crash &amp; Log Diagnostics</span>
              <span className="text-[11px] font-normal text-[var(--text-muted)]">
                ({diag.findings.length} issue{diag.findings.length === 1 ? '' : 's'} found)
              </span>
            </div>
            <div className="flex items-center gap-2">
              {diag.crash_reports.length > 0 && (
                <button
                  type="button"
                  onClick={() => onOpenCrashFile(diag.crash_reports[0].path)}
                  className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                >
                  <FileText className="w-3 h-3 accent-text" />
                  <span>Open Latest Crash Report</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setDiagOpen(false)}
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {diag.findings.length === 0 ? (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-300 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>
                {diag.status === 'no_logs'
                  ? 'No logs or crash reports exist yet. Start the server once to generate logs.'
                  : 'No known crash patterns detected in latest.log or crash reports!'}
              </span>
            </div>
          ) : (
            <div className="space-y-2.5">
              {diag.findings.map((f) => (
                <div
                  key={f.id}
                  className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    f.severity === 'error'
                      ? 'bg-rose-500/10 border-rose-500/35'
                      : 'bg-amber-500/10 border-amber-500/35'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
                      <AlertTriangle
                        className={`w-3.5 h-3.5 shrink-0 ${
                          f.severity === 'error' ? 'text-rose-400' : 'text-amber-400'
                        }`}
                      />
                      <span>{f.title}</span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{f.summary}</p>
                    {f.evidence && (
                      <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                        {f.evidence}
                      </div>
                    )}
                  </div>
                  {f.fix_action && f.fix_label && (
                    <button
                      type="button"
                      disabled={fixingId === f.id}
                      onClick={() => handleFixAction(f)}
                      className="btn-primary shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {fixingId === f.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Wrench className="w-3.5 h-3.5" />
                      )}
                      <span>{f.fix_label}</span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="surface rounded-2xl overflow-hidden flex flex-col">
      {/* Live Telemetry Strip + Controls */}
      <div className="px-4 py-3 border-b border-white/[0.07] bg-white/[0.02] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-mono">
          <span className="inline-flex items-center gap-2 text-white font-sans font-bold">
            <span className="relative flex h-2 w-2">
              {connected && (
                <span className="animate-pulse-ring absolute inline-flex h-full w-full rounded-full bg-[#34d399]" />
              )}
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  connected ? 'bg-[#34d399]' : 'bg-[#fbbf24]'
                }`}
              />
            </span>
            Live Console
          </span>

          <div className="flex items-center gap-2">
            <span className="text-[#8c95a6]">
              RAM{' '}
              <strong className="text-white font-semibold">
                {isLive ? `${Math.round(rt.ram_mb)}` : '0'}
              </strong>
              /{server.max_ram_mb} MB
            </span>
            <div className="w-16 h-1.5 rounded-full bg-white/[0.08] overflow-hidden hidden sm:block">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-[#22c55e] to-[#34d399]"
                animate={{ width: `${ramPct}%` }}
                transition={{ duration: 0.45 }}
              />
            </div>
          </div>

          <span className="text-[#8c95a6]">
            CPU{' '}
            <strong className="text-white font-semibold">
              {isLive ? `${rt.cpu_percent.toFixed(1)}%` : '0%'}
            </strong>
          </span>
          <span className="text-[#8c95a6]">
            Players{' '}
            <strong className="text-white font-semibold">
              {rt.player_count}/{server.max_players}
            </strong>
          </span>
          <span className="text-[#8c95a6]">
            {isLive ? `Up ${formatUptime(rt.uptime_seconds)}` : `Java ${server.required_java}`}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={diagLoading}
            onClick={() => runDiagnostics(false)}
            title="Analyze crash reports & logs"
            className="btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
          >
            {diagLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin accent-text" />
            ) : (
              <Stethoscope className="w-3.5 h-3.5 accent-text" />
            )}
            <span className="hidden sm:inline">Diagnose</span>
          </button>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#5e6678] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filter output..."
              className="input-field pl-8 pr-2.5 py-1.5 w-40 rounded-lg text-xs"
            />
          </div>
          <button
            type="button"
            onClick={() => setAutoScroll((v) => !v)}
            title="Auto-scroll console"
            className={`p-1.5 rounded-lg border text-xs cursor-pointer transition ${
              autoScroll
                ? 'bg-[#22c55e]/15 border-[#34d399]/35 text-[#86efac]'
                : 'bg-white/[0.04] border-white/10 text-[#8c95a6]'
            }`}
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setLogs([])}
            title="Clear console view"
            className="btn-secondary p-1.5 rounded-lg text-[#98a2b3] hover:text-white cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Terminal Output */}
      <div
        ref={logBoxRef}
        className="h-[460px] overflow-y-auto px-4 py-3.5 bg-[#080a0f] font-mono text-[12px] leading-[1.65] space-y-0.5 select-text"
      >
        {filteredLogs.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-[#5e6678] text-center">
            <div className="w-12 h-12 rounded-2xl bg-white/[0.03] border border-white/[0.07] flex items-center justify-center mb-3">
              <Terminal className="w-5 h-5 text-[#6c7589]" />
            </div>
            <p className="text-sm font-sans font-semibold text-[#c5ccd9]">
              {isLive ? 'Waiting for server output...' : 'Server is offline'}
            </p>
            <p className="text-xs font-sans text-[#6c7589] mt-1">
              Click Start Server above to boot {server.name} and watch live logs here.
            </p>
          </div>
        ) : (
          filteredLogs.map((entry, idx) => (
            <div key={idx} className="flex gap-2.5 hover:bg-white/[0.025] px-1.5 py-0.5 rounded">
              <span className="text-[#4a5263] shrink-0 select-none">{entry.ts}</span>
              <span className={`break-all whitespace-pre-wrap ${lineClass(entry.level)}`}>
                {entry.line}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Quick Commands & Templates */}
      <div className="px-4 py-2 border-t border-white/[0.06] bg-[#10131b] space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#6c7589] mr-1">Run:</span>
          {QUICK_COMMANDS.map((cmd) => (
            <motion.button
              key={cmd}
              type="button"
              whileTap={{ scale: 0.95 }}
              disabled={!isLive}
              onClick={() => sendCmd(cmd)}
              className="px-2.5 py-1 rounded-lg bg-white/[0.04] hover:bg-[#22c55e]/15 hover:text-[#86efac] border border-white/[0.08] text-[11px] font-mono text-[#b8c0ce] disabled:opacity-40 transition cursor-pointer"
            >
              /{cmd}
            </motion.button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[#6c7589] mr-1">Fill:</span>
          {COMMAND_TEMPLATES.map((tpl) => (
            <button
              key={tpl.label}
              type="button"
              disabled={!isLive}
              onClick={() => {
                setCommand(tpl.fill);
                cmdInputRef.current?.focus();
              }}
              className="px-2 py-0.5 rounded-md bg-white/[0.03] hover:bg-[rgba(var(--accent-rgb),0.18)] hover:text-[var(--accent-light)] border border-white/[0.07] text-[10px] font-mono text-[#98a2b3] disabled:opacity-40 transition cursor-pointer"
            >
              {tpl.label}
            </button>
          ))}
        </div>
      </div>

      {/* Stdin Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendCmd(command);
        }}
        className="px-4 py-3 border-t border-white/[0.07] bg-[#0d1017] flex items-center gap-2.5"
      >
        <span className="font-mono text-[#34d399] font-bold text-sm">&gt;</span>
        <input
          ref={cmdInputRef}
          type="text"
          value={command}
          onChange={(e) => setCommand(e.target.value)}
          onKeyDown={handleKeyDown}
          disabled={!isLive}
          placeholder={
            isLive
              ? 'Type a server command (e.g. op Steve, gamemode creative @a)...'
              : 'Start the server to run commands'
          }
          className="flex-1 bg-transparent text-xs font-mono text-white placeholder:text-[#5e6678] focus:outline-none disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={!isLive || !command.trim()}
          className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
        >
          <Send className="w-3 h-3" />
          <span>Send</span>
        </button>
      </form>
      </div>
    </div>
  );
}
