import {
  CheckCircle2,
  Copy,
  FileArchive,
  FolderOpen,
  FolderSearch,
  Link2,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api, formatBytes } from '../api';
import type { LoaderType, ServerInspectResult, ServerRecord } from '../types';
import { LOADER_META, LoaderBadge } from './badges';
import { CustomSelect } from './CustomSelect';
import { ModalShell } from './ModalShell';

interface ImportServerModalProps {
  open: boolean;
  onClose: () => void;
  onImported: (server: ServerRecord, taskId: string | null) => void;
}

const LOADERS: LoaderType[] = ['vanilla', 'fabric', 'forge', 'neoforge', 'paper'];

export function ImportServerModal({ open, onClose, onImported }: ImportServerModalProps) {
  const [sourceTab, setSourceTab] = useState<'folder' | 'zip'>('folder');

  // Folder mode
  const [folderPath, setFolderPath] = useState('');
  const [pickingFolder, setPickingFolder] = useState(false);
  const [importMode, setImportMode] = useState<'copy' | 'link'>('copy');

  // ZIP mode
  const [zipFile, setZipFile] = useState<File | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // Shared inspection + overrides
  const [inspecting, setInspecting] = useState(false);
  const [info, setInfo] = useState<ServerInspectResult | null>(null);
  const [name, setName] = useState('');
  const [loader, setLoader] = useState<LoaderType>('vanilla');
  const [mcVersion, setMcVersion] = useState('1.21.4');
  const [loaderVersion, setLoaderVersion] = useState('');
  const [maxRam, setMaxRam] = useState(4096);
  const [port, setPort] = useState(25565);
  const [acceptEula, setAcceptEula] = useState(true);
  const [installMissingLoader, setInstallMissingLoader] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
  }, [open]);

  const applyInspection = (res: ServerInspectResult) => {
    setInfo(res);
    setName(res.name || 'Imported Server');
    setLoader(res.loader || 'vanilla');
    setMcVersion(res.mc_version || '1.21.4');
    setLoaderVersion(res.loader_version || '');
    setMaxRam(res.max_ram_mb || 4096);
    setPort(res.port || 25565);
    setAcceptEula(res.eula_accepted ?? true);
    setInstallMissingLoader(!res.has_launchable);
  };

  const inspectFolder = async (pathStr: string) => {
    const clean = pathStr.trim();
    if (!clean) return;
    setInspecting(true);
    setError(null);
    try {
      const res = await api.inspectServerFolder(clean);
      applyInspection(res);
    } catch (err) {
      setError((err as Error).message);
      setInfo(null);
    } finally {
      setInspecting(false);
    }
  };

  const handleBrowseFolder = async () => {
    setPickingFolder(true);
    setError(null);
    try {
      // On Linux desktop app, native GTK3 FileChooserDialog runs directly inside the app window process
      const res = window.pywebview?.api?.pick_folder
        ? await window.pywebview.api.pick_folder()
        : await api.pickFolder();
      if (res?.error) {
        setError(res.error);
        return;
      }
      if (res?.path) {
        setFolderPath(res.path);
        await inspectFolder(res.path);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setPickingFolder(false);
    }
  };

  const handlePickZip = async (file: File) => {
    setZipFile(file);
    setInspecting(true);
    setError(null);
    try {
      const res = await api.inspectServerZip(file);
      applyInspection(res);
    } catch (err) {
      setError((err as Error).message);
      setInfo(null);
    } finally {
      setInspecting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (sourceTab === 'folder') {
        if (!folderPath.trim()) {
          setError('Select or paste the path to your existing server folder.');
          setSubmitting(false);
          return;
        }
        const res = await api.importServerFolder({
          folder_path: folderPath.trim(),
          name: name.trim() || 'Imported Server',
          loader,
          mc_version: mcVersion.trim() || '1.21.4',
          loader_version: loaderVersion.trim() || null,
          mode: importMode,
          min_ram_mb: Math.min(1024, maxRam),
          max_ram_mb: maxRam,
          port,
          accept_eula: acceptEula,
          install_loader_if_missing: installMissingLoader,
        });
        onImported(res.server, res.task_id);
      } else {
        if (!zipFile) {
          setError('Choose a server .zip archive first.');
          setSubmitting(false);
          return;
        }
        const fd = new FormData();
        fd.append('file', zipFile);
        fd.append('name', name.trim() || zipFile.name.replace(/\.zip$/i, ''));
        fd.append('loader', loader);
        fd.append('mc_version', mcVersion.trim() || '1.21.4');
        fd.append('loader_version', loaderVersion.trim());
        fd.append('min_ram_mb', String(Math.min(1024, maxRam)));
        fd.append('max_ram_mb', String(maxRam));
        fd.append('port', String(port));
        fd.append('accept_eula', String(acceptEula));
        fd.append('install_loader_if_missing', String(installMissingLoader));
        const res = await api.importServerZip(fd);
        onImported(res.server, res.task_id);
      }
      setInfo(null);
      setFolderPath('');
      setZipFile(null);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell open={open} onClose={onClose} maxWidth="max-w-xl">
      <div className="flex flex-col max-h-[88vh] overflow-hidden">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-[var(--border-subtle)]">
          <div>
            <h2 className="font-display text-[17px] font-bold text-[var(--text-primary)]">
              Import Existing Server
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Bring in a server folder from your PC or an exported server .zip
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

        {/* Source Switcher */}
        <div className="shrink-0 px-5 pt-4">
          <div className="grid grid-cols-2 p-1 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={() => {
                setSourceTab('folder');
                setInfo(null);
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                sourceTab === 'folder'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5 accent-text" />
              <span>Local folder</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSourceTab('zip');
                setInfo(null);
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                sourceTab === 'zip'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <FileArchive className="w-3.5 h-3.5 text-sky-400" />
              <span>Server .zip archive</span>
            </button>
          </div>
        </div>

        {error && (
          <div className="mx-5 mt-4 p-3 rounded-lg bg-[#e05252]/10 border border-[#e05252]/30 text-xs text-[#f39393]">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {sourceTab === 'folder' ? (
            <div>
              <label className="block text-xs font-medium text-[#b5bac4] mb-1.5">
                Server folder path
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={folderPath}
                  onChange={(e) => setFolderPath(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      inspectFolder(folderPath);
                    }
                  }}
                  placeholder="C:\Users\you\Desktop\MyServer or /home/you/MyServer"
                  className="input-field flex-1 px-3 py-2 rounded-lg text-xs font-mono"
                />
                <button
                  type="button"
                  disabled={pickingFolder}
                  onClick={handleBrowseFolder}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium shrink-0 cursor-pointer"
                >
                  {pickingFolder ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FolderSearch className="w-3.5 h-3.5" />
                  )}
                  <span>Browse</span>
                </button>
                <button
                  type="button"
                  disabled={inspecting || !folderPath.trim()}
                  onClick={() => inspectFolder(folderPath)}
                  className="btn-secondary px-3 py-2 rounded-lg text-xs font-medium shrink-0 cursor-pointer"
                >
                  {inspecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Inspect'}
                </button>
              </div>
              <p className="text-[11px] text-[#6e7480] mt-1.5">
                Works with any Vanilla, Fabric, Forge, NeoForge, Paper, or Spigot server folder.
              </p>
            </div>
          ) : (
            <div
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const f = e.dataTransfer.files?.[0];
                if (f) handlePickZip(f);
              }}
              className="p-6 rounded-xl border border-dashed border-[#343944] hover:border-[#26b562]/60 bg-[#111214] text-center cursor-pointer transition"
            >
              <input
                ref={fileRef}
                type="file"
                accept=".zip"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handlePickZip(f);
                }}
              />
              {inspecting ? (
                <div className="flex flex-col items-center gap-2 text-[#969ba6]">
                  <Loader2 className="w-6 h-6 animate-spin text-[#26b562]" />
                  <span className="text-xs">Scanning server archive...</span>
                </div>
              ) : zipFile ? (
                <div className="flex flex-col items-center gap-1">
                  <CheckCircle2 className="w-6 h-6 text-[#26b562]" />
                  <div className="text-sm font-semibold text-white">{zipFile.name}</div>
                  <div className="text-xs text-[#8a8f98] font-mono">{formatBytes(zipFile.size)}</div>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-1.5">
                  <Upload className="w-5 h-5 text-[#8a8f98]" />
                  <div className="text-sm font-medium text-white">Drop a server .zip archive here</div>
                  <div className="text-xs text-[#6e7480]">
                    Supports ALauncher exports and standard zipped Minecraft server folders
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Auto-detected summary */}
          {info && (
            <div className="p-3.5 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 accent-text shrink-0" />
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {info.has_alauncher_manifest
                      ? 'ALauncher export detected'
                      : 'Server contents detected'}
                  </span>
                </div>
                <LoaderBadge loader={info.loader} />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono text-[var(--text-secondary)] pt-1">
                <div>
                  <span className="text-[var(--text-muted)] block font-sans">Size</span>
                  {formatBytes(info.size_bytes)}
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block font-sans">World</span>
                  {info.has_world ? info.level_name : 'None yet'}
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block font-sans">
                    {info.plugins_count > 0 ? 'Plugins' : 'Mods'}
                  </span>
                  {info.plugins_count > 0 ? info.plugins_count : info.mods_count} files
                </div>
                <div>
                  <span className="text-[var(--text-muted)] block font-sans">Server Jar</span>
                  {info.has_launchable ? 'Found' : 'Missing'}
                </div>
              </div>
            </div>
          )}

          {/* Copy vs Link option for Folder mode */}
          {sourceTab === 'folder' && info && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setImportMode('copy')}
                style={
                  importMode === 'copy'
                    ? {
                        backgroundColor: 'rgba(var(--accent-rgb), 0.13)',
                        borderColor: 'rgba(var(--accent-rgb), 0.55)',
                      }
                    : undefined
                }
                className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                  importMode === 'copy'
                    ? 'text-[var(--text-primary)]'
                    : 'bg-[var(--bg-chip)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Copy className="w-3.5 h-3.5 accent-text" />
                  <span>Copy into ALauncher</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-1">
                  Duplicates files into ALauncher so your original stays untouched.
                </p>
              </button>
              <button
                type="button"
                onClick={() => setImportMode('link')}
                style={
                  importMode === 'link'
                    ? {
                        backgroundColor: 'rgba(var(--accent-rgb), 0.13)',
                        borderColor: 'rgba(var(--accent-rgb), 0.55)',
                      }
                    : undefined
                }
                className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                  importMode === 'link'
                    ? 'text-[var(--text-primary)]'
                    : 'bg-[var(--bg-chip)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Link2 className="w-3.5 h-3.5 accent-text" />
                  <span>Link existing folder</span>
                </div>
                <p className="text-[11px] text-[var(--text-muted)] mt-1">
                  Instant import with zero extra disk usage — runs directly in place.
                </p>
              </button>
            </div>
          )}

          {/* Editable configuration once inspected */}
          {info && (
            <div className="space-y-3.5 pt-1">
              <div>
                <label className="block text-xs font-medium text-[#b5bac4] mb-1">Server name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="input-field w-full px-3 py-2 rounded-lg text-sm"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs text-[#969ba6] mb-1">Engine</label>
                  <CustomSelect
                    value={loader}
                    onChange={(val) => setLoader(val as LoaderType)}
                    options={LOADERS.map((l) => ({ value: l, label: LOADER_META[l].label }))}
                    className="w-full px-2.5 py-2 rounded-lg text-xs"
                    ariaLabel="Server engine"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#969ba6] mb-1">MC version</label>
                  <input
                    type="text"
                    required
                    value={mcVersion}
                    onChange={(e) => setMcVersion(e.target.value)}
                    className="input-field w-full px-2.5 py-2 rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#969ba6] mb-1">Port</label>
                  <input
                    type="number"
                    min={1024}
                    max={65535}
                    value={port}
                    onChange={(e) => setPort(Number(e.target.value))}
                    className="input-field w-full px-2.5 py-2 rounded-lg text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="flex justify-between text-xs text-[#969ba6] mb-1">
                  <span>Max memory</span>
                  <span className="font-mono text-[#eceef2]">{(maxRam / 1024).toFixed(1)} GB</span>
                </label>
                <input
                  type="range"
                  min={1024}
                  max={16384}
                  step={512}
                  value={maxRam}
                  onChange={(e) => setMaxRam(Number(e.target.value))}
                  className="w-full accent-range"
                />
              </div>

              <div className="space-y-2 text-xs text-[#b5bac4]">
                {!info.has_launchable && (
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={installMissingLoader}
                      onChange={(e) => setInstallMissingLoader(e.target.checked)}
                      className="accent-[#26b562]"
                    />
                    <span>No server jar found — download {LOADER_META[loader].label} {mcVersion} automatically</span>
                  </label>
                )}
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptEula}
                    onChange={(e) => setAcceptEula(e.target.checked)}
                    className="accent-[#26b562]"
                  />
                  <span>Ensure Mojang EULA is accepted in eula.txt</span>
                </label>
              </div>
            </div>
          )}

          </div>
          {/* Footer */}
          <div className="shrink-0 flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--bg-chip)]">
            <button
              type="button"
              onClick={onClose}
              className="btn-secondary px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !info}
              className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {sourceTab === 'folder' && importMode === 'link'
                  ? 'Link server'
                  : 'Import server'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </ModalShell>
  );
}
