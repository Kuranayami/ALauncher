import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  Package,
  Share2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, formatBytes } from '../../api';
import type { ClientPackPreview, ServerRecord } from '../../types';
import { ModalShell } from '../ModalShell';
import { SpringToggle } from '../badges';

interface FriendClientPackModalProps {
  open: boolean;
  server: ServerRecord;
  onClose: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const CLIENT_LOADERS: Array<{ id: 'fabric' | 'neoforge' | 'forge'; label: string }> = [
  { id: 'fabric', label: 'Fabric' },
  { id: 'neoforge', label: 'NeoForge' },
  { id: 'forge', label: 'Forge' },
];

export function FriendClientPackModal({
  open,
  server,
  onClose,
  onNotify,
}: FriendClientPackModalProps) {
  const defaultLoader: 'fabric' | 'neoforge' | 'forge' =
    server.loader === 'forge' || server.loader === 'neoforge' || server.loader === 'fabric'
      ? server.loader
      : 'fabric';

  const [clientLoader, setClientLoader] = useState<'fabric' | 'neoforge' | 'forge'>(defaultLoader);
  const [includeOverrides, setIncludeOverrides] = useState(true);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [preview, setPreview] = useState<ClientPackPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadPreview = useCallback(
    async (loaderChoice: 'fabric' | 'neoforge' | 'forge') => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.previewClientPack(server.id, loaderChoice);
        setPreview(res);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [server.id]
  );

  useEffect(() => {
    if (!open) return;
    setClientLoader(defaultLoader);
    loadPreview(defaultLoader);
  }, [open, defaultLoader, loadPreview]);

  const handleSwitchLoader = (next: 'fabric' | 'neoforge' | 'forge') => {
    setClientLoader(next);
    loadPreview(next);
  };

  const handleExportMrpack = async () => {
    setExporting(true);
    try {
      const res = await api.exportClientPack(server.id, {
        client_loader: clientLoader,
        include_custom_overrides: includeOverrides,
      });
      // Trigger direct browser/desktop download of the .mrpack file
      const a = document.createElement('a');
      a.href = res.download_url;
      a.download = res.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      onNotify(
        `Exported ${res.filename} (${res.included_count} Modrinth mod(s)${
          res.bundled_overrides ? ` + ${res.bundled_overrides} custom jar(s)` : ''
        })`,
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleCopyGuide = () => {
    if (!preview?.share_text) return;
    navigator.clipboard.writeText(preview.share_text).catch(() => {});
    setCopied(true);
    onNotify('Copied friend mod list & setup instructions!', 'success');
    window.setTimeout(() => setCopied(false), 1800);
  };

  const canBundleAny = Boolean(preview?.manual_mods.some((m) => m.can_bundle_override));

  return (
    <ModalShell open={open} onClose={onClose} maxWidth="max-w-2xl">
      <div className="flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl accent-pill flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-[var(--text-primary)]">
                Export Friend Client Pack (.mrpack)
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Send 1 file to Java friends — imports directly into Modrinth App, Prism Launcher, or compatible .mrpack launchers
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export friend client pack dialog"
            className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Client Loader Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)]">
            <div>
              <div className="text-xs font-bold text-[var(--text-primary)]">
                Friend&apos;s Client Loader (MC {server.mc_version})
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                {server.loader === 'paper' || server.loader === 'crossplay'
                  ? 'Paper/Crossplay servers work best with Fabric on Java clients (Bedrock players need nothing).'
                  : `Matches your ${server.loader} server automatically.`}
              </div>
            </div>
            <div className="inline-flex p-1 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)]">
              {CLIENT_LOADERS.map((ldr) => (
                <button
                  key={ldr.id}
                  type="button"
                  disabled={loading}
                  onClick={() => handleSwitchLoader(ldr.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    clientLoader === ldr.id
                      ? 'accent-pill'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {ldr.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/35 text-xs text-rose-200 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-[var(--text-secondary)]">
              <Loader2 className="w-6 h-6 animate-spin accent-text" />
              <span>Matching your server&apos;s mods/plugins with Modrinth client builds...</span>
            </div>
          ) : preview ? (
            <div className="space-y-4">
              {/* Included Client Mods */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-[var(--text-primary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    Included Client Mods ({preview.included_mods.length})
                  </span>
                  <span className="text-[11px] font-mono text-[var(--text-muted)]">
                    {preview.loader_dependency_key} {preview.loader_version}
                  </span>
                </div>

                {preview.included_mods.length === 0 ? (
                  <div className="p-4 rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] text-center">
                    No Modrinth client mods required! Friends can join with vanilla Minecraft.
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
                    {preview.included_mods.map((m) => (
                      <div
                        key={m.project_id}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-[var(--bg-chip)]/60"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {m.icon_url ? (
                            <img
                              src={m.icon_url}
                              alt=""
                              className="w-8 h-8 rounded-lg object-cover border border-[var(--border-subtle)] shrink-0"
                            />
                          ) : (
                            <div className="w-8 h-8 rounded-lg bg-[var(--bg-input)] flex items-center justify-center shrink-0">
                              <Package className="w-4 h-4 text-[var(--text-muted)]" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[var(--text-primary)] truncate flex items-center gap-2">
                              <span>{m.name}</span>
                              <span className="text-[10px] font-mono text-[var(--text-muted)]">
                                {m.version_number}
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                              {m.filename} · {formatBytes(m.size_bytes)}
                            </div>
                          </div>
                        </div>
                        <a
                          href={m.project_url}
                          target="_blank"
                          rel="noreferrer"
                          title="View on Modrinth"
                          className="btn-secondary p-1.5 rounded-lg shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Skipped Server-Only Plugins/Mods */}
              {preview.skipped_server_only.length > 0 && (
                <div className="p-3.5 rounded-xl bg-emerald-500/[0.06] border border-emerald-500/25 space-y-2">
                  <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Automatically Skipped — Server-Only ({preview.skipped_server_only.length})
                  </div>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Friends don&apos;t need to install these; they run 100% on your server:
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {preview.skipped_server_only.map((s) => (
                      <span
                        key={s.filename}
                        title={s.reason}
                        className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--bg-input)] border border-[var(--border-subtle)] text-[var(--text-secondary)]"
                      >
                        {s.name}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Manual / Custom Mods */}
              {preview.manual_mods.length > 0 && (
                <div className="p-3.5 rounded-xl bg-amber-500/[0.07] border border-amber-500/30 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Custom / Unmatched Mods ({preview.manual_mods.length})
                    </span>
                    {canBundleAny && (
                      <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                        <span>Bundle inside .mrpack overrides</span>
                        <SpringToggle
                          checked={includeOverrides}
                          onChange={() => setIncludeOverrides((v) => !v)}
                        />
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    {preview.manual_mods.map((mm) => (
                      <div
                        key={mm.filename}
                        className="text-[11px] text-[var(--text-secondary)] flex items-center justify-between gap-2"
                      >
                        <span className="font-mono truncate">
                          {mm.name} ({mm.filename})
                        </span>
                        <span className="text-[var(--text-muted)] shrink-0">{mm.reason}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-chip)] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            disabled={!preview || loading}
            onClick={handleCopyGuide}
            className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copied ? 'Copied!' : 'Copy Mod List'}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Close
            </button>
            <button
              type="button"
              disabled={loading || exporting || !preview}
              onClick={handleExportMrpack}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>Download .mrpack for Friends</span>
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
}
