import { AnimatePresence, motion } from 'framer-motion';
import {
  CheckCircle2,
  ChevronDown,
  FileArchive,
  Loader2,
  PackagePlus,
  Plus,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type {
  GlobalSettings,
  JvmPreset,
  LoaderBuildItem,
  LoaderType,
  LoaderVersionItem,
  ModpackInspectResult,
  ServerRecord,
} from '../types';
import { EngineEmblem } from './EngineArt';
import { CustomSelect } from './CustomSelect';
import { ModalShell } from './ModalShell';
import { LOADER_META, SpringToggle } from './badges';

interface CreateServerModalProps {
  open: boolean;
  initialLoader?: LoaderType;
  initialImportMode?: boolean;
  settings: GlobalSettings | null;
  onClose: () => void;
  onCreated: (server: ServerRecord, taskId: string) => void;
}

const LOADERS: LoaderType[] = ['vanilla', 'fabric', 'forge', 'neoforge', 'paper', 'crossplay'];
const CROSSPLAY_LOADERS: LoaderType[] = ['crossplay', 'paper', 'fabric', 'neoforge'];
const RAM_PRESETS = [2048, 4096, 6144, 8192];

/** Compact New Server & Modpack Import Modal */
export function CreateServerModal({
  open,
  initialLoader,
  initialImportMode = false,
  settings,
  onClose,
  onCreated,
}: CreateServerModalProps) {
  const [mode, setMode] = useState<'custom' | 'modpack'>(initialImportMode ? 'modpack' : 'custom');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [name, setName] = useState('');
  const [loader, setLoader] = useState<LoaderType>(initialLoader || 'vanilla');
  const [includeSnapshots, setIncludeSnapshots] = useState(false);
  const [versions, setVersions] = useState<LoaderVersionItem[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);
  const [mcVersion, setMcVersion] = useState('');

  const [builds, setBuilds] = useState<LoaderBuildItem[]>([]);
  const [loadingBuilds, setLoadingBuilds] = useState(false);
  const [loaderVersion, setLoaderVersion] = useState('');

  const [minRam, setMinRam] = useState(settings?.default_min_ram_mb || 1024);
  const [maxRam, setMaxRam] = useState(settings?.default_max_ram_mb || 4096);
  const [port, setPort] = useState(settings?.default_port || 25565);
  const [motd, setMotd] = useState('A Minecraft Server');
  const [jvmPreset, setJvmPreset] = useState<JvmPreset>(settings?.default_jvm_preset || 'aikar');
  const [acceptEula, setAcceptEula] = useState(settings?.auto_accept_eula ?? true);
  const [autoDownloadJava, setAutoDownloadJava] = useState(settings?.auto_download_java ?? true);
  const [crossplay, setCrossplay] = useState(false);
  const [bedrockPort, setBedrockPort] = useState(19132);

  // Modpack upload state
  const [packFile, setPackFile] = useState<File | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [packInfo, setPackInfo] = useState<ModpackInspectResult | null>(null);
  const [packName, setPackName] = useState('');
  const [packLoader, setPackLoader] = useState<LoaderType>('fabric');
  const [packMcVersion, setPackMcVersion] = useState('1.21.4');
  const [packLoaderVer, setPackLoaderVer] = useState('');
  const [filterClientMods, setFilterClientMods] = useState(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setMode(initialImportMode ? 'modpack' : 'custom');
    if (initialLoader) {
      setLoader(initialLoader);
      setCrossplay(initialLoader === 'crossplay');
    } else {
      setCrossplay(false);
    }
    setBedrockPort(19132);
    setShowAdvanced(false);
    setError(null);
    if (settings) {
      setMinRam(settings.default_min_ram_mb);
      setMaxRam(settings.default_max_ram_mb);
      setPort(settings.default_port);
      setJvmPreset(settings.default_jvm_preset);
      setAcceptEula(settings.auto_accept_eula);
      setAutoDownloadJava(settings.auto_download_java);
    }
  }, [open, initialLoader, initialImportMode, settings]);

  useEffect(() => {
    if (!open || mode !== 'custom') return;
    let cancelled = false;
    setLoadingVersions(true);
    setError(null);
    api
      .getLoaderVersions(loader, includeSnapshots)
      .then((list) => {
        if (cancelled) return;
        setVersions(list);
        if (list.length > 0) {
          const preferred = list.find((v) => v.id === '1.21.4') || list[0];
          setMcVersion(preferred.id);
        } else {
          setMcVersion('');
        }
      })
      .catch((e: Error) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoadingVersions(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, mode, loader, includeSnapshots]);

  useEffect(() => {
    if (!open || mode !== 'custom' || !mcVersion) return;
    let cancelled = false;
    setLoadingBuilds(true);
    api
      .getLoaderBuilds(loader, mcVersion)
      .then((list) => {
        if (cancelled) return;
        setBuilds(list);
        const rec = list.find((b) => b.recommended) || list[0];
        setLoaderVersion(rec ? rec.id : '');
      })
      .catch(() => {
        if (!cancelled) {
          setBuilds([]);
          setLoaderVersion('');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingBuilds(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, mode, loader, mcVersion]);

  const handlePickPackFile = async (file: File) => {
    setPackFile(file);
    setInspecting(true);
    setError(null);
    try {
      const info = await api.inspectModpack(file);
      setPackInfo(info);
      setPackName(info.name || file.name.replace(/\.(mrpack|zip)$/i, ''));
      if (info.loader) setPackLoader(info.loader);
      if (info.mc_version) setPackMcVersion(info.mc_version);
      setPackLoaderVer(info.loader_version || '');
    } catch (e) {
      setError((e as Error).message);
      setPackInfo(null);
    } finally {
      setInspecting(false);
    }
  };

  const handleSubmitCustom = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = name.trim() || `${LOADER_META[loader].label} ${mcVersion}`;
    if (!mcVersion) {
      setError('Select a Minecraft version first.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.createServer({
        name: finalName,
        loader,
        mc_version: mcVersion,
        loader_version: loaderVersion || null,
        min_ram_mb: Math.min(minRam, maxRam),
        max_ram_mb: maxRam,
        port,
        motd,
        accept_eula: acceptEula,
        jvm_preset: jvmPreset,
        auto_download_java: autoDownloadJava,
        crossplay: loader === 'crossplay' || (crossplay && CROSSPLAY_LOADERS.includes(loader)),
        bedrock_port: bedrockPort,
      });
      setName('');
      onCreated(res.server, res.task_id);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitModpack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!packFile) {
      setError('Select a .mrpack or .zip modpack file first.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('file', packFile);
      fd.append('name', packName.trim() || packFile.name.replace(/\.(mrpack|zip)$/i, ''));
      fd.append('mc_version', packMcVersion.trim());
      fd.append('loader', packLoader);
      fd.append('loader_version', packLoaderVer.trim());
      fd.append('min_ram_mb', String(Math.min(minRam, maxRam)));
      fd.append('max_ram_mb', String(maxRam));
      fd.append('port', String(port));
      fd.append('accept_eula', String(acceptEula));
      fd.append('filter_client_mods', String(filterClientMods));
      const res = await api.createServerFromUpload(fd);
      setPackFile(null);
      setPackInfo(null);
      onCreated(res.server, res.task_id);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      maxWidth="max-w-[560px]"
      ariaLabelledBy="create-server-dialog-title"
    >
      <div className="flex flex-col max-h-[88vh] overflow-hidden">
        {/* Clean Minimal Header */}
        <div className="shrink-0 flex items-center justify-between px-6 pt-5 pb-3">
          <div className="flex items-center gap-3">
            <h1
              id="create-server-dialog-title"
              className="font-display text-[17px] font-bold text-[var(--text-primary)]"
            >
              {mode === 'custom' ? 'New Server' : 'Import Modpack'}
            </h1>
            <button
              type="button"
              onClick={() => {
                setMode((m) => (m === 'custom' ? 'modpack' : 'custom'));
                setError(null);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--bg-chip)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-subtle)] transition cursor-pointer"
            >
              <PackagePlus className="w-3 h-3 accent-text" />
              <span>{mode === 'custom' ? 'From Modpack (.mrpack / .zip)' : 'Custom Server'}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close new server dialog"
            className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div className="mx-6 mb-2 p-2.5 rounded-lg bg-rose-500/12 border border-rose-500/35 text-xs text-rose-300">
            {error}
          </div>
        )}

        {mode === 'custom' ? (
          <form onSubmit={handleSubmitCustom} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 overflow-y-auto px-6 py-3 space-y-5">
              {/* 2-Column Top: Icon Box Left + Name & Version Right */}
              <div className="flex flex-col sm:flex-row gap-4">
                <div className="shrink-0">
                  <div className="text-xs font-semibold text-[var(--text-secondary)] mb-2">Icon</div>
                  <motion.div
                    key={loader}
                    initial={{ scale: 0.9, opacity: 0.6 }}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                    className="w-[88px] h-[88px] rounded-xl bg-[var(--bg-input)] border border-[var(--border-subtle)] flex items-center justify-center"
                  >
                    <EngineEmblem loader={loader} size="lg" />
                  </motion.div>
                </div>

                <div className="flex-1 space-y-3.5 min-w-0">
                  <div>
                    <label className="block text-xs font-semibold text-[var(--text-secondary)] mb-1.5">
                      Server Name
                    </label>
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Enter name or leave empty for auto"
                      className="input-field w-full px-3.5 py-2.5 rounded-xl text-xs"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label className="text-xs font-semibold text-[var(--text-secondary)]">
                        Minecraft Version
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-[var(--text-muted)]">Show snapshots</span>
                        <SpringToggle
                          checked={includeSnapshots}
                          onChange={() => setIncludeSnapshots((v) => !v)}
                        />
                      </div>
                    </div>
                    <CustomSelect
                      value={mcVersion}
                      onChange={setMcVersion}
                      disabled={loadingVersions}
                      mono
                      ariaLabel="Minecraft version"
                      placeholder={
                        loadingVersions
                          ? 'Loading Minecraft versions...'
                          : 'No versions available'
                      }
                      options={
                        loadingVersions
                          ? []
                          : versions.slice(0, 120).map((v) => ({
                              value: v.id,
                              label: `${v.id}${!v.stable ? ' (snapshot)' : ''}`,
                            }))
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl text-xs"
                    />
                  </div>
                </div>
              </div>

              {/* Mod Loader Pill Row */}
              <div>
                <div className="text-xs font-semibold text-[var(--text-secondary)] mb-2">
                  Server Software / Mod Loader
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {LOADERS.map((ldr) => {
                    const active = loader === ldr;
                    return (
                      <motion.button
                        key={ldr}
                        type="button"
                        whileTap={{ scale: 0.96 }}
                        onClick={() => {
                          setLoader(ldr);
                          if (ldr === 'crossplay') setCrossplay(true);
                          else if (!CROSSPLAY_LOADERS.includes(ldr)) setCrossplay(false);
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                          active
                            ? 'accent-pill'
                            : 'bg-[var(--bg-chip)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${LOADER_META[ldr].dotColor}`}
                        />
                        <span>{LOADER_META[ldr].label}</span>
                      </motion.button>
                    );
                  })}
                </div>

                {/* Java + Bedrock Crossplay Panel */}
                {CROSSPLAY_LOADERS.includes(loader) ? (
                  <div className="mt-3 p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-[#2dd4bf]" />
                        <span>Java + Bedrock Crossplay</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-300 border border-teal-400/30">
                          GeyserMC + Floodgate
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                        {loader === 'crossplay'
                          ? `Paper + GeyserMC + Floodgate auto-installed (Bedrock UDP :${bedrockPort})`
                          : `Allow Phone, Xbox, PS, Switch & Windows Bedrock friends on UDP :${bedrockPort}`}
                      </p>
                    </div>
                    {loader === 'crossplay' ? (
                      <span className="shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold bg-teal-500/20 text-teal-300 border border-teal-400/35">
                        Included
                      </span>
                    ) : (
                      <SpringToggle
                        checked={crossplay}
                        onChange={() => setCrossplay((v) => !v)}
                        title="Install GeyserMC + Floodgate for Bedrock crossplay"
                      />
                    )}
                  </div>
                ) : (
                  <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                    Want Bedrock + Java crossplay? Choose{' '}
                    <button
                      type="button"
                      onClick={() => {
                        setLoader('crossplay');
                        setCrossplay(true);
                      }}
                      className="accent-text font-semibold hover:underline cursor-pointer"
                    >
                      Crossplay
                    </button>
                    , Paper, Fabric, or NeoForge.
                  </p>
                )}
              </div>

              {/* Compact Collapsible Advanced Settings (Keeps Modal Ultra-Clean!) */}
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-chip)] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowAdvanced((v) => !v)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition cursor-pointer"
                >
                  <span className="font-semibold">
                    Advanced settings{' '}
                    <span className="font-mono font-normal text-[11px] text-[var(--text-muted)] ml-1.5">
                      {(maxRam / 1024).toFixed(1)} GB · :{port} · {jvmPreset}
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform ${showAdvanced ? 'rotate-180' : ''}`}
                  />
                </button>

                <AnimatePresence initial={false}>
                  {showAdvanced && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className="px-3.5 pb-4 pt-2 border-t border-[var(--border-subtle)] space-y-3.5">
                        {/* RAM Presets + Slider */}
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="text-[11px] text-[var(--text-secondary)]">
                              Max RAM:{' '}
                              <strong className="font-mono accent-text">
                                {(maxRam / 1024).toFixed(1)} GB
                              </strong>
                            </span>
                            <div className="flex gap-1">
                              {RAM_PRESETS.map((mb) => (
                                <button
                                  key={mb}
                                  type="button"
                                  onClick={() => {
                                    setMaxRam(mb);
                                    if (minRam > mb) setMinRam(mb);
                                  }}
                                  className={`px-2 py-0.5 rounded text-[10px] font-mono border cursor-pointer ${
                                    maxRam === mb
                                      ? 'accent-pill'
                                      : 'bg-[var(--bg-input)] text-[var(--text-muted)] border-[var(--border-subtle)]'
                                  }`}
                                >
                                  {mb / 1024}G
                                </button>
                              ))}
                            </div>
                          </div>
                          <input
                            type="range"
                            min={1024}
                            max={16384}
                            step={512}
                            value={maxRam}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              setMaxRam(v);
                              if (minRam > v) setMinRam(v);
                            }}
                            className="w-full accent-range"
                          />
                        </div>

                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                          <div>
                            <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                              Java Port (TCP)
                            </label>
                            <input
                              type="number"
                              min={1024}
                              max={65535}
                              value={port}
                              onChange={(e) => setPort(Number(e.target.value))}
                              className="input-field w-full px-2.5 py-1.5 rounded-lg text-xs font-mono"
                            />
                          </div>
                          {(loader === 'crossplay' || crossplay) && (
                            <div>
                              <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                                Bedrock Port (UDP)
                              </label>
                              <input
                                type="number"
                                min={1024}
                                max={65535}
                                value={bedrockPort}
                                onChange={(e) => setBedrockPort(Number(e.target.value))}
                                className="input-field w-full px-2.5 py-1.5 rounded-lg text-xs font-mono"
                              />
                            </div>
                          )}
                          <div>
                            <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                              {LOADER_META[loader].label} Build
                            </label>
                            <CustomSelect
                              value={loaderVersion}
                              onChange={setLoaderVersion}
                              disabled={loadingBuilds || builds.length === 0}
                              mono
                              ariaLabel={`${LOADER_META[loader].label} build`}
                              placeholder="Latest"
                              options={
                                builds.length === 0
                                  ? [{ value: '', label: 'Latest' }]
                                  : builds.map((b) => ({ value: b.id, label: b.label }))
                              }
                              className="w-full px-2 py-1.5 rounded-lg text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                              JVM Flags
                            </label>
                            <CustomSelect
                              value={jvmPreset}
                              onChange={(v) => setJvmPreset(v as JvmPreset)}
                              ariaLabel="JVM flags"
                              options={[
                                { value: 'aikar', label: "Aikar's" },
                                { value: 'g1gc', label: 'G1GC' },
                                { value: 'default', label: 'Default' },
                              ]}
                              className="w-full px-2 py-1.5 rounded-lg text-xs"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                            MOTD
                          </label>
                          <input
                            type="text"
                            value={motd}
                            onChange={(e) => setMotd(e.target.value)}
                            className="input-field w-full px-2.5 py-1.5 rounded-lg text-xs"
                          />
                        </div>

                        <label className="flex items-center justify-between text-xs text-[var(--text-secondary)] cursor-pointer">
                          <span>Auto-download matching portable Java if missing</span>
                          <input
                            type="checkbox"
                            checked={autoDownloadJava}
                            onChange={(e) => setAutoDownloadJava(e.target.checked)}
                            className="accent-range"
                          />
                        </label>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

            {/* Clean Bottom Row (Matches Image 3's toggle on left + Cancel & Create on right!) */}
            <div className="shrink-0 flex items-center justify-between gap-3 px-6 py-4 border-t border-[var(--border-subtle)]">
              <div className="flex items-center gap-2.5">
                <SpringToggle checked={acceptEula} onChange={() => setAcceptEula((v) => !v)} />
                <span className="text-xs text-[var(--text-secondary)]">
                  Accept{' '}
                  <a
                    href="https://aka.ms/MinecraftEULA"
                    target="_blank"
                    rel="noreferrer"
                    className="underline text-[var(--text-primary)]"
                  >
                    EULA
                  </a>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !mcVersion}
                  className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  )}
                  <span>Create Server</span>
                </button>
              </div>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSubmitModpack} className="flex flex-col flex-1 min-h-0">
            <div className="flex-1 overflow-y-auto px-6 py-3 space-y-4">
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const f = e.dataTransfer.files?.[0];
                  if (f) handlePickPackFile(f);
                }}
                className="p-6 rounded-xl border border-dashed border-[var(--border-strong)] hover:border-[var(--accent)] bg-[var(--bg-chip)] text-center cursor-pointer transition"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".mrpack,.zip"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handlePickPackFile(f);
                  }}
                />
                {inspecting ? (
                  <div className="flex flex-col items-center gap-2 text-[var(--text-secondary)]">
                    <Loader2 className="w-6 h-6 animate-spin accent-text" />
                    <span className="text-xs">Reading modpack manifest...</span>
                  </div>
                ) : packFile ? (
                  <div className="flex flex-col items-center gap-1.5">
                    <CheckCircle2 className="w-6 h-6 accent-text" />
                    <div className="text-sm font-bold text-[var(--text-primary)]">
                      {packFile.name}
                    </div>
                    {packInfo && (
                      <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-semibold mt-1">
                        <span className="px-2 py-0.5 rounded-full accent-pill">
                          {packInfo.server_files_count ?? packInfo.file_count} server-ready
                        </span>
                        {(packInfo.client_only_count ?? 0) > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-400 border border-rose-500/30">
                            {packInfo.client_only_count} client-only (skipped)
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1.5">
                    <Upload className="w-5 h-5 accent-text" />
                    <div className="text-sm font-semibold text-[var(--text-primary)]">
                      Drop a .mrpack or CurseForge .zip
                    </div>
                    <p className="text-xs text-[var(--text-muted)]">
                      Auto-detects MC version, loader, and filters client-only mods
                    </p>
                  </div>
                )}
              </div>

              {packFile && (
                <div className="space-y-3.5">
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="col-span-2">
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Server Name
                      </label>
                      <input
                        type="text"
                        required
                        value={packName}
                        onChange={(e) => setPackName(e.target.value)}
                        className="input-field w-full px-3 py-2 rounded-xl text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-secondary)] mb-1">
                        Port
                      </label>
                      <input
                        type="number"
                        value={port}
                        onChange={(e) => setPort(Number(e.target.value))}
                        className="input-field w-full px-2.5 py-2 rounded-xl text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                        Loader
                      </label>
                      <CustomSelect
                        value={packLoader}
                        onChange={(v) => setPackLoader(v as LoaderType)}
                        ariaLabel="Modpack loader"
                        options={LOADERS.map((l) => ({ value: l, label: LOADER_META[l].label }))}
                        className="w-full px-2.5 py-2 rounded-xl text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                        MC Version
                      </label>
                      <input
                        type="text"
                        required
                        value={packMcVersion}
                        onChange={(e) => setPackMcVersion(e.target.value)}
                        className="input-field w-full px-2.5 py-2 rounded-xl text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--text-muted)] mb-1">
                        Max RAM
                      </label>
                      <CustomSelect
                        value={String(maxRam)}
                        onChange={(v) => setMaxRam(Number(v))}
                        mono
                        ariaLabel="Modpack max RAM"
                        options={[2048, 4096, 6144, 8192, 12288].map((mb) => ({
                          value: String(mb),
                          label: `${mb / 1024} GB`,
                        }))}
                        className="w-full px-2.5 py-2 rounded-xl text-xs"
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl accent-pill flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      <span>Filter out client-only mods automatically</span>
                    </div>
                    <SpringToggle
                      checked={filterClientMods}
                      onChange={() => setFilterClientMods((v) => !v)}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="shrink-0 flex items-center justify-end gap-2 px-6 py-4 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || !packFile || inspecting}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <FileArchive className="w-3.5 h-3.5" />
                )}
                <span>Build Modpack Server</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </ModalShell>
  );
}
