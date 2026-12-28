import { ArrowUpCircle, Code, Loader2, RefreshCw, Save } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import type {
  EngineUpdateInfo,
  JavaInstallation,
  JvmPreset,
  PropertiesPayload,
  ServerRecord,
} from '../../types';
import { SpringToggle } from '../badges';
import { CustomSelect } from '../CustomSelect';
import { MotdIconDesigner } from './MotdIconDesigner';

interface PropertiesTabProps {
  server: ServerRecord;
  javaInstallations: JavaInstallation[];
  onServerUpdated: (srv: ServerRecord) => void;
  onTasksStarted: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function PropertiesTab({
  server,
  javaInstallations,
  onServerUpdated,
  onTasksStarted,
  onNotify,
}: PropertiesTabProps) {
  const [payload, setPayload] = useState<PropertiesPayload | null>(null);
  const [propsState, setPropsState] = useState<Record<string, string>>({});
  const [rawText, setRawText] = useState('');
  const [rawMode, setRawMode] = useState(false);
  const [activeCategory, setActiveCategory] = useState('General');
  const [loading, setLoading] = useState(true);
  const [savingProps, setSavingProps] = useState(false);
  const [engineUpdate, setEngineUpdate] = useState<EngineUpdateInfo | null>(null);
  const [checkingEngine, setCheckingEngine] = useState(false);
  const [updatingEngine, setUpdatingEngine] = useState(false);

  const [eulaAccepted, setEulaAccepted] = useState(server.eula_accepted);
  const [minRam, setMinRam] = useState(server.min_ram_mb);
  const [maxRam, setMaxRam] = useState(server.max_ram_mb);
  const [jvmPreset, setJvmPreset] = useState<JvmPreset>(server.jvm_preset);
  const [customJvmArgs, setCustomJvmArgs] = useState(server.custom_jvm_args || '');
  const [javaPath, setJavaPath] = useState(server.java_path || '');
  const [savingJvm, setSavingJvm] = useState(false);

  const loadedServerIdRef = useRef<string | null>(null);

  const loadProperties = useCallback(async (serverId: string) => {
    setLoading(true);
    try {
      const data = await api.getProperties(serverId);
      setPayload(data);
      setPropsState(data.properties);
      setRawText(data.raw_text);
      setEulaAccepted(data.eula_accepted);
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  // Only load properties & sync JVM inputs when switching servers — NEVER reset user edits on 4s background polls!
  useEffect(() => {
    if (loadedServerIdRef.current === server.id) return;
    loadedServerIdRef.current = server.id;
    loadProperties(server.id);
    setMinRam(server.min_ram_mb);
    setMaxRam(server.max_ram_mb);
    setJvmPreset(server.jvm_preset);
    setCustomJvmArgs(server.custom_jvm_args || '');
    setJavaPath(server.java_path || '');
    setEulaAccepted(server.eula_accepted);
  }, [
    loadProperties,
    server.id,
    server.min_ram_mb,
    server.max_ram_mb,
    server.jvm_preset,
    server.custom_jvm_args,
    server.java_path,
    server.eula_accepted,
  ]);

  const handleSaveJvm = async () => {
    setSavingJvm(true);
    try {
      const updated = await api.updateServer(server.id, {
        min_ram_mb: Math.min(minRam, maxRam),
        max_ram_mb: maxRam,
        jvm_preset: jvmPreset,
        custom_jvm_args: customJvmArgs,
        java_path: javaPath || null,
        eula_accepted: eulaAccepted,
      });
      onServerUpdated(updated);
      onNotify('Saved runtime settings', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingJvm(false);
    }
  };

  const handleSaveProperties = async () => {
    setSavingProps(true);
    try {
      const saved = await api.updateProperties(
        server.id,
        rawMode ? { raw_text: rawText } : { properties: propsState }
      );
      setPayload(saved);
      setPropsState(saved.properties);
      setRawText(saved.raw_text);
      onNotify('Saved server.properties (restart to apply)', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSavingProps(false);
    }
  };

  const handleCheckEngine = async () => {
    setCheckingEngine(true);
    try {
      const info = await api.checkEngineUpdate(server.id);
      setEngineUpdate(info);
      if (info.update_available) {
        onNotify(
          `Newer ${info.loader} build available for MC ${info.mc_version}: ${info.latest_build}`,
          'success'
        );
      } else {
        onNotify(`${info.loader} (${info.current_build || info.mc_version}) is up to date!`, 'success');
      }
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setCheckingEngine(false);
    }
  };

  const handleApplyEngineUpdate = async () => {
    setUpdatingEngine(true);
    try {
      await api.updateEngine(server.id, true);
      onTasksStarted();
      setEngineUpdate(null);
      onNotify('Updating server engine (with automatic pre-update world backup)...', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setUpdatingEngine(false);
    }
  };

  const isLive = server.runtime.status === 'running' || server.runtime.status === 'starting';

  const categories = payload
    ? Array.from(new Set(payload.schema.map((f) => f.category)))
    : ['General', 'World', 'Network & Performance', 'Security'];

  return (
    <div className="space-y-5">
      {/* Live MOTD Designer & 64x64 server-icon.png Uploader */}
      <MotdIconDesigner
        server={server}
        motd={propsState['motd'] ?? server.motd ?? ''}
        onChangeMotd={(next) =>
          setPropsState((prev) => ({
            ...prev,
            motd: next,
          }))
        }
        onIconChanged={() => onServerUpdated({ ...server, has_icon: true })}
        onNotify={onNotify}
      />

      {/* Runtime & Memory */}
      <div className="surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-bold text-[var(--text-primary)]">
              Runtime, memory, engine updates &amp; EULA
            </h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Java executable, memory allocation, JVM flags, engine build, and eula.txt
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {server.loader !== 'vanilla' && (
              <button
                type="button"
                disabled={checkingEngine}
                onClick={handleCheckEngine}
                className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingEngine ? 'animate-spin' : ''}`} />
                <span>Check Engine Update</span>
              </button>
            )}
            <button
              type="button"
              disabled={savingJvm}
              onClick={handleSaveJvm}
              className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
            >
              {savingJvm ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save runtime</span>
            </button>
          </div>
        </div>

        {engineUpdate?.update_available && (
          <div className="p-3 rounded-xl accent-pill flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <strong>Engine update available:</strong> {engineUpdate.loader}{' '}
              <code className="font-mono">{engineUpdate.current_build || 'current'}</code> →{' '}
              <code className="font-mono font-bold">{engineUpdate.latest_build}</code> (MC {engineUpdate.mc_version})
            </div>
            <button
              type="button"
              disabled={updatingEngine || isLive}
              onClick={handleApplyEngineUpdate}
              title={isLive ? 'Stop server before updating engine' : 'Create backup & update engine'}
              className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
            >
              {updatingEngine ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ArrowUpCircle className="w-3.5 h-3.5" />
              )}
              <span>{isLive ? 'Stop Server to Update' : 'Backup & Update Engine'}</span>
            </button>
          </div>
        )}

        <div className="p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Mojang Server EULA (eula.txt)
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">Required to start the server</div>
          </div>
          <SpringToggle
            checked={eulaAccepted}
            onChange={() => setEulaAccepted((v) => !v)}
            title="Toggle Mojang EULA"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="flex justify-between text-xs text-[var(--text-secondary)] mb-1.5">
              <span>Min memory (-Xms)</span>
              <span className="font-mono text-[var(--text-primary)]">{(minRam / 1024).toFixed(1)} GB</span>
            </label>
            <input
              type="range"
              min={512}
              max={16384}
              step={512}
              value={minRam}
              onChange={(e) => {
                const v = Number(e.target.value);
                setMinRam(v);
                if (v > maxRam) setMaxRam(v);
              }}
              className="w-full accent-range"
            />
          </div>
          <div>
            <label className="flex justify-between text-xs text-[var(--text-secondary)] mb-1.5">
              <span>Max memory (-Xmx)</span>
              <span className="font-mono text-[var(--text-primary)]">{(maxRam / 1024).toFixed(1)} GB</span>
            </label>
            <input
              type="range"
              min={1024}
              max={16384}
              step={512}
              value={maxRam}
              onChange={(e) => {
                const v = Number(e.target.value);
                setMaxRam(v);
                if (v < minRam) setMinRam(v);
              }}
              className="w-full accent-range"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">
              Java runtime (needs Java {server.required_java})
            </label>
            <CustomSelect
              value={javaPath}
              onChange={setJavaPath}
              mono
              ariaLabel="Java runtime"
              options={[
                { value: '', label: `Auto-select best Java ${server.required_java}` },
                ...javaInstallations.map((j) => ({
                  value: j.path,
                  label: `Java ${j.major} (${j.version} — ${j.vendor}) [${j.source}]`,
                })),
              ]}
              className="w-full px-3 py-2 rounded-lg text-xs"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">JVM flags preset</label>
            <CustomSelect
              value={jvmPreset}
              onChange={(v) => setJvmPreset(v as JvmPreset)}
              ariaLabel="JVM flags preset"
              options={[
                { value: 'aikar', label: "Aikar's flags (recommended)" },
                { value: 'g1gc', label: 'Balanced G1GC' },
                { value: 'default', label: 'Standard defaults' },
                { value: 'custom', label: 'Custom only' },
              ]}
              className="w-full px-3 py-2 rounded-lg text-xs"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs text-[var(--text-secondary)] mb-1">Extra JVM arguments</label>
          <input
            type="text"
            value={customJvmArgs}
            onChange={(e) => setCustomJvmArgs(e.target.value)}
            placeholder="-Dfml.ignoreInvalidMinecraftCertificates=true"
            className="input-field w-full px-3 py-2 rounded-lg text-xs font-mono"
          />
        </div>
      </div>

      {/* server.properties */}
      <div className="surface rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)] font-mono">server.properties</h3>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">Gameplay, world, performance, and access controls</p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setRawMode((v) => !v)}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer"
            >
              <Code className="w-3.5 h-3.5" />
              <span>{rawMode ? 'Visual view' : 'Raw text'}</span>
            </button>
            <button
              type="button"
              disabled={savingProps}
              onClick={handleSaveProperties}
              className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
            >
              {savingProps ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Save properties</span>
            </button>
          </div>
        </div>

        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-[var(--text-muted)] text-xs">
            <Loader2 className="w-4 h-4 animate-spin accent-text" />
            <span>Loading server.properties...</span>
          </div>
        ) : rawMode ? (
          <div className="p-4">
            <textarea
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              rows={20}
              spellCheck={false}
              className="input-field w-full p-3.5 rounded-lg font-mono text-xs leading-relaxed"
            />
          </div>
        ) : (
          <div>
            <div className="px-5 pt-2 border-b border-[var(--border-subtle)] flex flex-wrap gap-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setActiveCategory(cat)}
                  className={`px-3 py-2 text-xs font-medium border-b-2 -mb-px transition cursor-pointer ${
                    activeCategory === cat
                      ? 'border-[var(--accent)] text-[var(--text-primary)]'
                      : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
              {payload?.schema
                .filter((f) => f.category === activeCategory)
                .map((field) => {
                  const val = propsState[field.key] ?? '';
                  if (field.type === 'boolean') {
                    const checked = val.toLowerCase() === 'true';
                    return (
                      <div
                        key={field.key}
                        className="p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-xs font-semibold text-[var(--text-primary)]">{field.label}</div>
                          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{field.description}</div>
                        </div>
                        <SpringToggle
                          checked={checked}
                          onChange={() =>
                            setPropsState((prev) => ({
                              ...prev,
                              [field.key]: checked ? 'false' : 'true',
                            }))
                          }
                        />
                      </div>
                    );
                  }
                  if (field.type === 'select') {
                    return (
                      <div
                        key={field.key}
                        className="p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)]"
                      >
                        <label className="block text-xs font-semibold text-[var(--text-primary)]">{field.label}</label>
                        <p className="text-[11px] text-[var(--text-muted)] mb-2">{field.description}</p>
                        <CustomSelect
                          value={val}
                          onChange={(nextVal) =>
                            setPropsState((prev) => ({ ...prev, [field.key]: nextVal }))
                          }
                          ariaLabel={field.label}
                          options={(field.options || []).map((opt) => ({
                            value: opt,
                            label: opt,
                          }))}
                          className="w-full px-2.5 py-1.5 rounded-lg text-xs"
                        />
                      </div>
                    );
                  }
                  return (
                    <div
                      key={field.key}
                      className="p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)]"
                    >
                      <label className="block text-xs font-semibold text-[var(--text-primary)]">{field.label}</label>
                      <p className="text-[11px] text-[var(--text-muted)] mb-2">{field.description}</p>
                      <input
                        type={field.type === 'number' ? 'number' : 'text'}
                        min={field.min}
                        max={field.max}
                        value={val}
                        onChange={(e) =>
                          setPropsState((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="input-field w-full px-2.5 py-1.5 rounded-lg text-xs font-mono"
                      />
                    </div>
                  );
                })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
