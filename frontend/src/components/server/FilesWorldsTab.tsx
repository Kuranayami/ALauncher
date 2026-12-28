import {
  ArrowLeft,
  CheckCircle2,
  Compass,
  FileArchive,
  FileCode2,
  Folder,
  Globe2,
  Loader2,
  Package,
  Palette,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, formatBytes } from '../../api';
import type {
  ResourcePackInspectResult,
  ServerFileEntry,
  ServerRecord,
  WorldsAndDatapacksState,
} from '../../types';
import { ConfirmModal } from '../ConfirmModal';
import { SpringToggle } from '../badges';

interface FilesWorldsTabProps {
  server: ServerRecord;
  initialFilePath?: string | null;
  initialSection?: 'files' | 'worlds';
  focusDatapacksToken?: number;
  onBrowseContent?: (type: 'world' | 'datapack') => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const QUICK_DIRS = [
  { label: 'Root', path: '' },
  { label: 'config/', path: 'config' },
  { label: 'logs/', path: 'logs' },
  { label: 'crash-reports/', path: 'crash-reports' },
  { label: 'kubejs/', path: 'kubejs' },
];

export function FilesWorldsTab({
  server,
  initialFilePath,
  initialSection = 'files',
  focusDatapacksToken = 0,
  onBrowseContent,
  onTasksStarted,
  onNotify,
}: FilesWorldsTabProps) {
  const [section, setSection] = useState<'files' | 'worlds'>(initialSection);
  const [dpDragActive, setDpDragActive] = useState(false);

  // File Explorer & Editor State
  const [curPath, setCurPath] = useState('');
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<ServerFileEntry[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(true);
  const [openFile, setOpenFile] = useState<{ path: string; name: string; content: string } | null>(null);
  const [draft, setDraft] = useState('');
  const [loadingContent, setLoadingContent] = useState(false);
  const [savingFile, setSavingFile] = useState(false);
  const [pendingDeletePath, setPendingDeletePath] = useState<string | null>(null);

  // Worlds & Datapacks State
  const [worlds, setWorlds] = useState<WorldsAndDatapacksState | null>(null);
  const [loadingWorlds, setLoadingWorlds] = useState(false);
  const [uploadingWorld, setUploadingWorld] = useState(false);
  const [uploadingDp, setUploadingDp] = useState(false);
  const [pendingResetDim, setPendingResetDim] = useState<'overworld' | 'nether' | 'end' | null>(null);
  const [pendingDeleteDp, setPendingDeleteDp] = useState<string | null>(null);

  // Server Resource Pack Auto-Prompt State
  const [rpUrl, setRpUrl] = useState('');
  const [rpSha1, setRpSha1] = useState('');
  const [rpRequired, setRpRequired] = useState(false);
  const [rpPrompt, setRpPrompt] = useState('');
  const [rpInspecting, setRpInspecting] = useState(false);
  const [rpSaving, setRpSaving] = useState(false);
  const [rpInspectInfo, setRpInspectInfo] = useState<ResourcePackInspectResult | null>(null);

  const worldInputRef = useRef<HTMLInputElement>(null);
  const dpInputRef = useRef<HTMLInputElement>(null);
  const datapacksCardRef = useRef<HTMLDivElement>(null);

  const isRunning = server.runtime.status === 'running' || server.runtime.status === 'starting';

  const loadDirectory = useCallback(
    async (path: string) => {
      setLoadingFiles(true);
      try {
        const res = await api.listFiles(server.id, path);
        setCurPath(res.path);
        setParentPath(res.parent);
        setEntries(res.entries);
      } catch (err) {
        if (path !== '') {
          // Folder might not exist yet (e.g. crash-reports/)
          onNotify(`Folder '${path}' does not exist yet`, 'error');
        } else {
          onNotify((err as Error).message, 'error');
        }
      } finally {
        setLoadingFiles(false);
      }
    },
    [server.id, onNotify]
  );

  const loadWorlds = useCallback(async () => {
    setLoadingWorlds(true);
    try {
      const [data, rp] = await Promise.all([
        api.getWorlds(server.id),
        api.getResourcePack(server.id).catch(() => null),
      ]);
      setWorlds(data);
      if (rp) {
        setRpUrl(rp.url || '');
        setRpSha1(rp.sha1 || '');
        setRpRequired(Boolean(rp.require_resource_pack));
        setRpPrompt(rp.prompt || '');
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLoadingWorlds(false);
    }
  }, [server.id, onNotify]);

  const handleInspectResourcePack = async () => {
    if (!rpUrl.trim()) return;
    setRpInspecting(true);
    setRpInspectInfo(null);
    try {
      const info = await api.inspectResourcePack(server.id, rpUrl.trim());
      setRpSha1(info.sha1);
      setRpInspectInfo(info);
      onNotify(
        info.has_pack_mcmeta
          ? `Verified resource pack (${formatBytes(info.size_bytes)}) & computed SHA-1!`
          : `Computed SHA-1 (${formatBytes(info.size_bytes)}), but pack.mcmeta was not at ZIP root.`,
        info.has_pack_mcmeta ? 'success' : 'error'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setRpInspecting(false);
    }
  };

  const handleSaveResourcePack = async (clear = false) => {
    setRpSaving(true);
    try {
      const saved = await api.saveResourcePack(
        server.id,
        clear
          ? { url: '', sha1: '', require_resource_pack: false, prompt: '' }
          : {
              url: rpUrl.trim(),
              sha1: rpSha1.trim(),
              require_resource_pack: rpRequired,
              prompt: rpPrompt.trim(),
            }
      );
      setRpUrl(saved.url);
      setRpSha1(saved.sha1);
      setRpRequired(saved.require_resource_pack);
      setRpPrompt(saved.prompt);
      if (clear) setRpInspectInfo(null);
      onNotify(
        clear
          ? 'Cleared server resource pack from server.properties'
          : 'Saved Server Resource Pack! Restart server to auto-prompt players on join.',
        'success'
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setRpSaving(false);
    }
  };

  const handleOpenFile = useCallback(
    async (filePath: string) => {
      setLoadingContent(true);
      try {
        const res = await api.readFileContent(server.id, filePath);
        setOpenFile({ path: res.path, name: res.name, content: res.content });
        setDraft(res.content);
      } catch (err) {
        onNotify((err as Error).message, 'error');
      } finally {
        setLoadingContent(false);
      }
    },
    [server.id, onNotify]
  );

  useEffect(() => {
    loadDirectory('');
    loadWorlds();
  }, [loadDirectory, loadWorlds]);

  useEffect(() => {
    if (initialFilePath) {
      setSection('files');
      handleOpenFile(initialFilePath);
    }
  }, [initialFilePath, handleOpenFile]);

  useEffect(() => {
    if (focusDatapacksToken > 0) {
      setSection('worlds');
      loadWorlds();
      window.setTimeout(() => {
        datapacksCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    }
  }, [focusDatapacksToken, loadWorlds]);

  const handleSaveFile = async () => {
    if (!openFile) return;
    setSavingFile(true);
    try {
      await api.writeFileContent(server.id, openFile.path, draft);
      setOpenFile({ ...openFile, content: draft });
      onNotify(`Saved ${openFile.path}`, 'success');
      loadDirectory(curPath);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingFile(false);
    }
  };

  const handleConfirmDeleteFile = async () => {
    if (!pendingDeletePath) return;
    const p = pendingDeletePath;
    setPendingDeletePath(null);
    try {
      await api.deleteFileEntry(server.id, p);
      if (openFile?.path === p) setOpenFile(null);
      onNotify(`Deleted ${p}`, 'success');
      loadDirectory(curPath);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleWorldUpload = async (file: File) => {
    setUploadingWorld(true);
    try {
      await api.uploadWorldZip(server.id, file);
      onTasksStarted();
      onNotify(`Uploading & extracting custom world '${file.name}'...`, 'success');
      window.setTimeout(loadWorlds, 3500);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setUploadingWorld(false);
    }
  };

  const handleConfirmResetDim = async () => {
    if (!pendingResetDim) return;
    const dim = pendingResetDim;
    setPendingResetDim(null);
    try {
      await api.resetWorldDimension(server.id, dim);
      onNotify(`Reset ${dim} dimension — Minecraft will regenerate it on next start`, 'success');
      loadWorlds();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const handleUploadDatapacks = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (!arr.length) return;
    setUploadingDp(true);
    try {
      const res = await api.uploadDatapacks(server.id, arr);
      setWorlds({ level_name: res.level_name, dimensions: res.dimensions, datapacks: res.datapacks });
      onNotify(`Added ${res.uploaded.length} datapack(s). Run /reload or restart server.`, 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setUploadingDp(false);
    }
  };

  const handleConfirmDeleteDp = async () => {
    if (!pendingDeleteDp) return;
    const fname = pendingDeleteDp;
    setPendingDeleteDp(null);
    try {
      await api.deleteDatapack(server.id, fname);
      onNotify(`Removed datapack ${fname}`, 'success');
      loadWorlds();
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const dirty = openFile !== null && draft !== openFile.content;

  return (
    <div className="space-y-4">
      {/* Sub-mode Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] text-xs font-semibold">
          <button
            type="button"
            onClick={() => setSection('files')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg transition cursor-pointer ${
              section === 'files'
                ? 'accent-pill'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <FileCode2 className="w-3.5 h-3.5" />
            Config &amp; File Editor
          </button>
          <button
            type="button"
            onClick={() => {
              setSection('worlds');
              loadWorlds();
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg transition cursor-pointer ${
              section === 'worlds'
                ? 'accent-pill'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <Globe2 className="w-3.5 h-3.5" />
            Worlds &amp; Datapacks
          </button>
        </div>

        {section === 'files' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_DIRS.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => loadDirectory(q.path)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-mono border transition cursor-pointer ${
                  curPath === q.path
                    ? 'accent-pill'
                    : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)]'
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {section === 'files' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left File Browser */}
          <div className="lg:col-span-5 surface rounded-2xl overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 bg-[var(--bg-inset)]/50">
              <div className="flex items-center gap-2 min-w-0">
                {parentPath !== null && (
                  <button
                    type="button"
                    onClick={() => loadDirectory(parentPath)}
                    title="Up one folder"
                    className="p-1 rounded-md hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                )}
                <span className="font-mono text-xs text-[var(--text-primary)] truncate">
                  /{curPath}
                </span>
              </div>
              <button
                type="button"
                onClick={() => loadDirectory(curPath)}
                className="p-1 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <div className="max-h-[470px] overflow-y-auto divide-y divide-[var(--border-subtle)]">
              {loadingFiles ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                  <Loader2 className="w-4 h-4 animate-spin accent-text" />
                  <span>Loading files...</span>
                </div>
              ) : entries.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--text-muted)]">
                  Empty folder
                </div>
              ) : (
                entries.map((item) => {
                  const selected = openFile?.path === item.path;
                  return (
                    <div
                      key={item.path}
                      onClick={() => {
                        if (item.is_dir) loadDirectory(item.path);
                        else if (item.editable) handleOpenFile(item.path);
                      }}
                      className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs transition ${
                        item.is_dir || item.editable ? 'cursor-pointer hover:bg-[var(--bg-hover)]' : 'opacity-65'
                      } ${selected ? 'bg-[rgba(var(--accent-rgb),0.12)]' : ''}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {item.is_dir ? (
                          <Folder className="w-4 h-4 accent-text shrink-0" />
                        ) : (
                          <FileCode2
                            className={`w-4 h-4 shrink-0 ${
                              item.editable ? 'text-[var(--text-secondary)]' : 'text-[var(--text-muted)]'
                            }`}
                          />
                        )}
                        <span className="font-mono truncate text-[var(--text-primary)]">
                          {item.name}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!item.is_dir && (
                          <span className="text-[10px] font-mono text-[var(--text-muted)]">
                            {formatBytes(item.size_bytes)}
                          </span>
                        )}
                        <button
                          type="button"
                          title={`Delete ${item.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDeletePath(item.path);
                          }}
                          className="p-1 rounded text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Code / Config Editor */}
          <div className="lg:col-span-7 surface rounded-2xl overflow-hidden flex flex-col">
            <div className="px-4 py-2.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 bg-[var(--bg-inset)]/50">
              <div className="min-w-0">
                <div className="font-mono text-xs font-semibold text-[var(--text-primary)] truncate">
                  {openFile ? openFile.path : 'Select a config, JSON, YAML, TOML, or log file'}
                </div>
                {dirty && (
                  <span className="text-[10px] text-amber-400 font-semibold">Unsaved changes</span>
                )}
              </div>
              {openFile && (
                <button
                  type="button"
                  disabled={savingFile || !dirty}
                  onClick={handleSaveFile}
                  className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                >
                  {savingFile ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  <span>Save File</span>
                </button>
              )}
            </div>

            {loadingContent ? (
              <div className="h-[460px] flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="w-4 h-4 animate-spin accent-text" />
                <span>Opening file...</span>
              </div>
            ) : openFile ? (
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                    e.preventDefault();
                    if (dirty) handleSaveFile();
                  }
                }}
                spellCheck={false}
                className="w-full h-[460px] p-4 bg-[var(--bg-inset)] text-xs font-mono text-[var(--text-primary)] leading-relaxed focus:outline-none resize-none"
              />
            ) : (
              <div className="h-[460px] flex flex-col items-center justify-center text-center px-6 text-xs text-[var(--text-muted)] space-y-2">
                <FileCode2 className="w-8 h-8 opacity-40" />
                <p className="text-[var(--text-secondary)] font-semibold">
                  Safe In-App Config Editor
                </p>
                <p className="max-w-sm leading-relaxed">
                  Click any <code className="font-mono">.toml</code>, <code className="font-mono">.yml</code>,{' '}
                  <code className="font-mono">.json</code>, <code className="font-mono">.cfg</code>, or{' '}
                  <code className="font-mono">.log</code> file on the left to inspect or edit it directly inside ALauncher.
                </p>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Dimensions & Custom World Upload */}
          <div className="surface rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  World Dimensions ({worlds?.level_name || 'world'})
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Upload a custom adventure/SMP world <code className="font-mono">.zip</code> or reset the Nether/End cleanly.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={worldInputRef}
                  type="file"
                  accept=".zip"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleWorldUpload(f);
                    e.target.value = '';
                  }}
                />
                {onBrowseContent && (
                  <button
                    type="button"
                    onClick={() => onBrowseContent('world')}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5 accent-text" />
                    <span>Browse Worlds</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isRunning || uploadingWorld}
                  onClick={() => worldInputRef.current?.click()}
                  title={isRunning ? 'Stop the server first' : 'Replace world from a .zip file'}
                  className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {uploadingWorld ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>Upload World (.zip)</span>
                </button>
              </div>
            </div>

            {isRunning && (
              <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                Stop the server before uploading a custom world or resetting dimensions.
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {(worlds?.dimensions || []).map((dim) => (
                <div
                  key={dim.id}
                  className="p-4 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-[var(--text-primary)]">{dim.label}</span>
                      <span
                        className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${
                          dim.exists
                            ? 'accent-pill'
                            : 'bg-[var(--bg-input)] text-[var(--text-muted)]'
                        }`}
                      >
                        {dim.exists ? formatBytes(dim.size_bytes) : 'Not generated'}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)] mt-1 truncate">
                      {dim.path}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isRunning || !dim.exists}
                    onClick={() => setPendingResetDim(dim.id)}
                    className="btn-secondary w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-rose-400 hover:border-rose-500/40 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset {dim.label}</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Datapacks Manager */}
          <div
            ref={datapacksCardRef}
            onDragOver={(e) => {
              e.preventDefault();
              setDpDragActive(true);
            }}
            onDragLeave={() => setDpDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDpDragActive(false);
              if (e.dataTransfer.files?.length) handleUploadDatapacks(e.dataTransfer.files);
            }}
            className={`surface rounded-2xl p-5 space-y-4 transition ${
              dpDragActive ? 'ring-2 ring-[var(--accent)]' : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
                  World Datapacks ({worlds?.datapacks.length ?? 0})
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Drag &amp; drop or upload <code className="font-mono">.zip</code> files into{' '}
                  <code className="font-mono">{worlds?.level_name || 'world'}/datapacks/</code>. Works on Vanilla, Fabric, Forge, Paper &amp; Crossplay!
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={dpInputRef}
                  type="file"
                  multiple
                  accept=".zip"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) handleUploadDatapacks(e.target.files);
                    e.target.value = '';
                  }}
                />
                {onBrowseContent && (
                  <button
                    type="button"
                    onClick={() => onBrowseContent('datapack')}
                    className="btn-secondary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5 accent-text" />
                    <span>Browse Datapacks</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={uploadingDp}
                  onClick={() => dpInputRef.current?.click()}
                  className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {uploadingDp ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileArchive className="w-3.5 h-3.5" />
                  )}
                  <span>Add Datapack (.zip)</span>
                </button>
              </div>
            </div>

            {loadingWorlds ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
                <Loader2 className="w-4 h-4 animate-spin accent-text" />
                <span>Scanning world datapacks...</span>
              </div>
            ) : !worlds || worlds.datapacks.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                <Package className="w-7 h-7 mx-auto mb-2 opacity-40" />
                No datapacks installed yet. Upload Vanilla Tweaks or Modrinth datapack <code className="font-mono">.zip</code> files above.
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-xl overflow-hidden">
                {worlds.datapacks.map((dp) => (
                  <div
                    key={dp.filename}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 bg-[var(--bg-chip)]/50"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-semibold text-[var(--text-primary)] truncate">
                        {dp.filename}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)]">
                        {formatBytes(dp.size_bytes)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteDp(dp.filename)}
                      className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Server Resource Pack Auto-Prompt (Auto-downloads to players on join!) */}
          <div className="surface rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <Palette className="w-4 h-4 accent-text" />
                  Server Resource Pack (Auto-Download on Join)
                </h3>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Minecraft automatically prompts &amp; downloads custom textures, sounds, and models for every player when they join.
                </p>
              </div>
              {rpUrl.trim() && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  <CheckCircle2 className="w-3 h-3" />
                  Configured
                </span>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                  Direct HTTPS Resource Pack <code className="font-mono">.zip</code> URL
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={rpUrl}
                    onChange={(e) => setRpUrl(e.target.value)}
                    placeholder="https://cdn.modrinth.com/data/.../my-pack.zip"
                    className="input-field flex-1 px-3 py-2 rounded-xl text-xs font-mono"
                  />
                  <button
                    type="button"
                    disabled={rpInspecting || !rpUrl.trim()}
                    onClick={handleInspectResourcePack}
                    className="btn-secondary inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    {rpInspecting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin accent-text" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5 accent-text" />
                    )}
                    <span>Verify &amp; Hash SHA-1</span>
                  </button>
                </div>
              </div>

              {rpInspectInfo && (
                <div className="p-3 rounded-xl bg-emerald-500/[0.08] border border-emerald-500/30 text-xs text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {rpInspectInfo.has_pack_mcmeta ? 'Valid Minecraft resource pack' : 'ZIP downloaded (pack.mcmeta missing at root)'}
                    {rpInspectInfo.pack_format ? ` · format ${rpInspectInfo.pack_format}` : ''} ·{' '}
                    {formatBytes(rpInspectInfo.size_bytes)}
                    {rpInspectInfo.description ? ` — ${rpInspectInfo.description}` : ''}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                    SHA-1 Hash (<code className="font-mono">resource-pack-sha1</code>)
                  </label>
                  <input
                    type="text"
                    value={rpSha1}
                    onChange={(e) => setRpSha1(e.target.value)}
                    placeholder="Auto-filled by Verify & Hash SHA-1"
                    className="input-field w-full px-3 py-2 rounded-xl text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--text-secondary)] mb-1">
                    Join Prompt Message (optional)
                  </label>
                  <input
                    type="text"
                    value={rpPrompt}
                    onChange={(e) => setRpPrompt(e.target.value)}
                    placeholder="Download our server's custom textures!"
                    className="input-field w-full px-3 py-2 rounded-xl text-xs"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex items-center gap-2.5">
                  <SpringToggle
                    checked={rpRequired}
                    onChange={() => setRpRequired((v) => !v)}
                  />
                  <div>
                    <div className="text-xs font-semibold text-[var(--text-primary)]">
                      Require Resource Pack on Join
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Disconnect players who decline the automatic download
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {rpUrl.trim() && (
                    <button
                      type="button"
                      disabled={rpSaving}
                      onClick={() => handleSaveResourcePack(true)}
                      className="btn-danger px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={rpSaving || !rpUrl.trim()}
                    onClick={() => handleSaveResourcePack(false)}
                    className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    {rpSaving ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>Apply to Server</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDeletePath)}
        title="Delete file or folder?"
        description={`Permanently delete "${pendingDeletePath || ''}" from this server?`}
        confirmLabel="Delete"
        tone="danger"
        onConfirm={handleConfirmDeleteFile}
        onCancel={() => setPendingDeletePath(null)}
      />

      <ConfirmModal
        open={Boolean(pendingResetDim)}
        title={`Reset ${pendingResetDim || ''} dimension?`}
        description="This permanently deletes that dimension folder so Minecraft regenerates a fresh terrain on next boot. Create a Backup first if you might want it back!"
        confirmLabel="Reset Dimension"
        tone="danger"
        onConfirm={handleConfirmResetDim}
        onCancel={() => setPendingResetDim(null)}
      />

      <ConfirmModal
        open={Boolean(pendingDeleteDp)}
        title={`Remove datapack "${pendingDeleteDp || ''}"?`}
        description="Removes the datapack archive from your world's datapacks/ folder."
        confirmLabel="Remove"
        tone="danger"
        onConfirm={handleConfirmDeleteDp}
        onCancel={() => setPendingDeleteDp(null)}
      />
    </div>
  );
}
