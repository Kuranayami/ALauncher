import { motion } from 'framer-motion';
import { ArrowUpCircle, Bell, Check, ExternalLink, Eye, EyeOff, Globe, Loader2, Palette, RefreshCw, Save, Scale, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api';
import { THEMES, type ThemeId } from '../themes';
import type { AppUpdateInfo, GlobalSettings, JvmPreset, SystemInfo } from '../types';
import { SpringToggle } from './badges';
import { CustomSelect } from './CustomSelect';

interface SettingsViewProps {
  settings: GlobalSettings | null;
  systemInfo: SystemInfo | null;
  theme: ThemeId;
  updateInfo?: AppUpdateInfo | null;
  checkingUpdate?: boolean;
  onChangeTheme: (theme: ThemeId) => void;
  onSettingsSaved: (s: GlobalSettings) => void;
  onCheckUpdate?: () => void;
  onOpenUpdateModal?: () => void;
  onOpenLegal?: () => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export function SettingsView({
  settings,
  systemInfo,
  theme,
  updateInfo,
  checkingUpdate = false,
  onChangeTheme,
  onSettingsSaved,
  onCheckUpdate,
  onOpenUpdateModal,
  onOpenLegal,
  onNotify,
}: SettingsViewProps) {
  const [cfKey, setCfKey] = useState('');
  const [clearCfKey, setClearCfKey] = useState(false);
  const [showKey, setShowKey] = useState(false);

  const [discordUrl, setDiscordUrl] = useState('');
  const [clearDiscord, setClearDiscord] = useState(false);
  const [showDiscord, setShowDiscord] = useState(false);
  const [notifyStart, setNotifyStart] = useState(settings?.discord_notify_start ?? true);
  const [notifyStop, setNotifyStop] = useState(settings?.discord_notify_stop ?? true);
  const [notifyCrash, setNotifyCrash] = useState(settings?.discord_notify_crash ?? true);
  const [notifyPlayers, setNotifyPlayers] = useState(settings?.discord_notify_players ?? false);
  const [testingDiscord, setTestingDiscord] = useState(false);
  const [defaultMinRam, setDefaultMinRam] = useState(settings?.default_min_ram_mb || 1024);
  const [defaultMaxRam, setDefaultMaxRam] = useState(settings?.default_max_ram_mb || 4096);
  const [defaultPort, setDefaultPort] = useState(settings?.default_port || 25565);
  const [defaultPreset, setDefaultPreset] = useState<JvmPreset>(
    settings?.default_jvm_preset || 'aikar'
  );
  const [autoEula, setAutoEula] = useState(settings?.auto_accept_eula ?? true);
  const [autoJava, setAutoJava] = useState(settings?.auto_download_java ?? true);
  const [closeToTray, setCloseToTray] = useState(settings?.close_to_tray ?? true);
  const [publicDirectoryUrl, setPublicDirectoryUrl] = useState(
    settings?.public_directory_url || ''
  );
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setCfKey('');
    setClearCfKey(false);
    setDiscordUrl('');
    setClearDiscord(false);
    setNotifyStart(settings.discord_notify_start ?? true);
    setNotifyStop(settings.discord_notify_stop ?? true);
    setNotifyCrash(settings.discord_notify_crash ?? true);
    setNotifyPlayers(settings.discord_notify_players ?? false);
    setDefaultMinRam(settings.default_min_ram_mb);
    setDefaultMaxRam(settings.default_max_ram_mb);
    setDefaultPort(settings.default_port);
    setDefaultPreset(settings.default_jvm_preset);
    setAutoEula(settings.auto_accept_eula);
    setAutoJava(settings.auto_download_java);
    setCloseToTray(settings.close_to_tray ?? true);
    setPublicDirectoryUrl(settings.public_directory_url || '');
  }, [settings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await api.updateSettings({
        curseforge_api_key: cfKey.trim() || undefined,
        clear_curseforge_key: clearCfKey,
        discord_webhook_url: discordUrl.trim() || undefined,
        clear_discord_webhook: clearDiscord,
        discord_notify_start: notifyStart,
        discord_notify_stop: notifyStop,
        discord_notify_crash: notifyCrash,
        discord_notify_players: notifyPlayers,
        default_min_ram_mb: Math.min(defaultMinRam, defaultMaxRam),
        default_max_ram_mb: defaultMaxRam,
        default_port: defaultPort,
        default_jvm_preset: defaultPreset,
        auto_accept_eula: autoEula,
        auto_download_java: autoJava,
        close_to_tray: closeToTray,
        theme,
        public_directory_url: publicDirectoryUrl.trim(),
      });
      setCfKey('');
      setClearCfKey(false);
      setDiscordUrl('');
      setClearDiscord(false);
      onSettingsSaved(saved);
      onNotify('Settings saved', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestDiscord = async () => {
    setTestingDiscord(true);
    try {
      await api.testDiscordWebhook(discordUrl.trim() || undefined);
      onNotify('Test alert sent to your Discord channel!', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setTestingDiscord(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6 max-w-4xl">
      <div className="flex items-end justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--text-primary)] tracking-tight">
            Settings
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            Customize ALauncher&apos;s theme, server defaults, and optional CurseForge API integration.
          </p>
        </div>
        <button
          type="submit"
          disabled={saving}
          className="btn-primary inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
          <span>Save Settings</span>
        </button>
      </div>

      {/* Visual Theme Gallery */}
      <div className="surface rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl accent-pill">
            <Palette className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
              Appearance &amp; Theme
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Pick a Minecraft-inspired dark atmosphere or switch to Overworld Daylight.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {THEMES.map((t) => {
            const active = t.id === theme;
            return (
              <motion.button
                key={t.id}
                type="button"
                whileHover={{ y: -3 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => onChangeTheme(t.id)}
                className={`relative rounded-xl p-3 text-left border transition cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] ring-2 ring-[rgba(var(--accent-rgb),0.28)]'
                    : 'border-[var(--border-subtle)] hover:border-[var(--border-strong)]'
                }`}
                style={{ backgroundColor: t.swatches[1] }}
              >
                {/* Mini launcher mockup preview */}
                <div
                  className="h-16 rounded-lg border border-black/15 p-2 flex gap-1.5 overflow-hidden relative"
                  style={{ backgroundColor: t.swatches[0] }}
                >
                  <div
                    className="w-6 rounded h-full opacity-90"
                    style={{ backgroundColor: t.swatches[1] }}
                  />
                  <div className="flex-1 space-y-1.5">
                    <div
                      className="h-2.5 w-14 rounded-full"
                      style={{ backgroundColor: t.accentHex }}
                    />
                    <div
                      className="h-2 w-full rounded opacity-30"
                      style={{ backgroundColor: t.mode === 'light' ? '#334155' : '#94a3b8' }}
                    />
                    <div className="flex gap-1">
                      <div
                        className="h-4 flex-1 rounded"
                        style={{ backgroundColor: t.swatches[1] }}
                      />
                      <div
                        className="h-4 flex-1 rounded"
                        style={{ backgroundColor: t.swatches[1] }}
                      />
                    </div>
                  </div>
                  {active && (
                    <motion.div
                      initial={{ scale: 0 }}
                      animate={{ scale: 1 }}
                      className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full flex items-center justify-center shadow"
                      style={{ backgroundColor: t.accentHex }}
                    >
                      <Check
                        className="w-3 h-3 stroke-[3]"
                        style={{ color: t.mode === 'light' ? '#ffffff' : '#06120c' }}
                      />
                    </motion.div>
                  )}
                </div>

                <div className="mt-2.5">
                  <div
                    className="text-xs font-bold truncate"
                    style={{ color: t.mode === 'light' ? '#0f172a' : '#f8fafc' }}
                  >
                    {t.name}
                  </div>
                  <div
                    className="text-[10px] mt-0.5 line-clamp-2 leading-snug"
                    style={{ color: t.mode === 'light' ? '#475569' : '#94a3b8' }}
                  >
                    {t.subtitle}
                  </div>
                </div>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Discord Webhook Alerts */}
      <div className="surface rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl accent-pill">
              <Bell className="w-4 h-4" />
            </div>
            <div>
              <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
                Discord Webhook Alerts (optional)
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Post live server start (with your playit.gg join address!), crash, and player alerts to Discord.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {settings?.has_discord_webhook && !clearDiscord && (
              <>
                <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono accent-pill">
                  Saved ({settings.discord_webhook_preview || '••••••'})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setClearDiscord(true);
                    setDiscordUrl('');
                  }}
                  className="btn-danger px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
                >
                  Remove
                </button>
              </>
            )}
            <button
              type="button"
              disabled={testingDiscord || (!discordUrl.trim() && (!settings?.has_discord_webhook || clearDiscord))}
              onClick={handleTestDiscord}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
            >
              {testingDiscord ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5 accent-text" />}
              <span>Send Test</span>
            </button>
          </div>
        </div>

        <div className="relative">
          <input
            type={showDiscord ? 'text' : 'password'}
            value={discordUrl}
            onChange={(e) => {
              setDiscordUrl(e.target.value);
              if (e.target.value) setClearDiscord(false);
            }}
            placeholder={
              settings?.has_discord_webhook && !clearDiscord
                ? 'Leave blank to keep saved webhook, or paste a new Discord webhook URL'
                : 'https://discord.com/api/webhooks/...'
            }
            className="input-field w-full pr-10 px-3.5 py-2.5 rounded-xl text-xs font-mono"
          />
          <button
            type="button"
            onClick={() => setShowDiscord((v) => !v)}
            aria-label={showDiscord ? 'Hide Discord webhook URL' : 'Show Discord webhook URL'}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {showDiscord ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {[
            { label: 'Server Online', desc: 'Includes live playit.gg address', val: notifyStart, set: setNotifyStart },
            { label: 'Server Crashed', desc: 'Includes exit code & diagnosis', val: notifyCrash, set: setNotifyCrash },
            { label: 'Server Stopped', desc: 'Clean shutdown notice', val: notifyStop, set: setNotifyStop },
            { label: 'Player Join / Leave', desc: 'Announce players joining', val: notifyPlayers, set: setNotifyPlayers },
          ].map((opt) => (
            <div
              key={opt.label}
              className="p-3 rounded-xl bg-[var(--bg-chip)] border border-[var(--border-subtle)] flex items-center justify-between gap-3"
            >
              <div>
                <div className="text-xs font-semibold text-[var(--text-primary)]">{opt.label}</div>
                <div className="text-[11px] text-[var(--text-muted)]">{opt.desc}</div>
              </div>
              <SpringToggle checked={opt.val} onChange={() => opt.set(!opt.val)} />
            </div>
          ))}
        </div>
      </div>

      {/* Software Updates (1-Click In-App Updater) */}
      <div className="surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2 rounded-xl accent-pill shrink-0">
            <ArrowUpCircle className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
                Software Updates
              </h2>
              <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-[var(--bg-chip)] border border-[var(--border-subtle)] text-[var(--text-secondary)]">
                v{systemInfo?.version || '1.3.2'}
              </span>
              {updateInfo?.update_available && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/18 text-emerald-300 border border-emerald-500/35">
                  v{updateInfo.latest_version} available
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {updateInfo?.update_available
                ? `ALauncher v${updateInfo.latest_version} is ready to install in 1 click without losing any servers or worlds.`
                : 'Check GitHub Releases and update ALauncher in 1 click whenever a new release is published.'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onCheckUpdate && (
            <button
              type="button"
              disabled={checkingUpdate}
              onClick={onCheckUpdate}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Check for Updates</span>
            </button>
          )}
          {onOpenUpdateModal && (
            <button
              type="button"
              onClick={onOpenUpdateModal}
              className={`${
                updateInfo?.update_available ? 'btn-primary' : 'btn-secondary'
              } inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer`}
            >
              <ArrowUpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {updateInfo?.update_available
                  ? `Update to v${updateInfo.latest_version}`
                  : 'Open Updater'}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Public Server Directory Registry (Cloudflare Worker) */}
      <div className="surface rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl accent-pill">
            <Globe className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
              Public Server Directory URL (Cloudflare Worker)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Paste your deployed free Cloudflare Worker URL (<code className="font-mono">directory-worker/</code>) so all ALauncher users and{' '}
              <strong className="text-[var(--text-primary)]">kuralauncher.ai.studio</strong> share the same live Public Servers list.
            </p>
          </div>
        </div>
        <div>
          <label htmlFor="public-directory-url" className="visually-hidden">
            Public Server Directory URL
          </label>
          <input
            id="public-directory-url"
            type="url"
            value={publicDirectoryUrl}
            onChange={(e) => setPublicDirectoryUrl(e.target.value)}
            placeholder="https://alauncher-public-directory.your-subdomain.workers.dev"
            className="input-field w-full px-3.5 py-2.5 rounded-xl text-xs font-mono"
          />
        </div>
      </div>

      {/* CurseForge API */}
      <div className="surface rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
              CurseForge API key (optional)
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Enables CurseForge live search and automatic mod downloads for CurseForge modpack ZIPs. Stored locally in data/config.json and never echoed back over HTTP.
            </p>
          </div>
          {settings?.has_curseforge_key && !clearCfKey && (
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg text-[11px] font-mono accent-pill">
                Saved ({settings.curseforge_key_preview || '••••••'})
              </span>
              <button
                type="button"
                onClick={() => {
                  setClearCfKey(true);
                  setCfKey('');
                }}
                className="btn-danger px-2.5 py-1 rounded-lg text-[11px] font-semibold cursor-pointer"
              >
                Remove key
              </button>
            </div>
          )}
        </div>
        <div className="relative">
          <input
            type={showKey ? 'text' : 'password'}
            value={cfKey}
            onChange={(e) => {
              setCfKey(e.target.value);
              if (e.target.value) setClearCfKey(false);
            }}
            placeholder={
              settings?.has_curseforge_key && !clearCfKey
                ? 'Leave blank to keep saved key, or paste a new key to replace it'
                : 'Paste API key from console.curseforge.com'
            }
            className="input-field w-full pr-10 px-3.5 py-2.5 rounded-xl text-xs font-mono"
          />
          <button
            type="button"
            onClick={() => setShowKey((v) => !v)}
            aria-label={showKey ? 'Hide CurseForge API key' : 'Show CurseForge API key'}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {showKey ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
          </button>
        </div>
        {clearCfKey && (
          <p className="text-[11px] text-rose-400">
            Click <strong>Save Settings</strong> to remove your stored CurseForge API key.
          </p>
        )}
        <p className="text-[11px] text-[var(--text-muted)]">
          Get a free key at{' '}
          <a
            href="https://console.curseforge.com/"
            target="_blank"
            rel="noopener noreferrer"
            className="accent-text underline"
          >
            console.curseforge.com
          </a>
          . Modrinth works without any key.
        </p>
      </div>

      {/* Defaults */}
      <div className="surface rounded-2xl p-5 space-y-4">
        <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
          New server defaults
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="flex justify-between text-xs text-[var(--text-secondary)] mb-1.5">
              <span>Min RAM</span>
              <span className="font-mono text-[var(--text-primary)]">
                {(defaultMinRam / 1024).toFixed(1)} GB
              </span>
            </label>
            <input
              type="range"
              min={512}
              max={16384}
              step={512}
              value={defaultMinRam}
              onChange={(e) => setDefaultMinRam(Number(e.target.value))}
              className="w-full accent-range"
            />
          </div>
          <div>
            <label className="flex justify-between text-xs text-[var(--text-secondary)] mb-1.5">
              <span>Max RAM</span>
              <span className="font-mono text-[var(--text-primary)]">
                {(defaultMaxRam / 1024).toFixed(1)} GB
              </span>
            </label>
            <input
              type="range"
              min={1024}
              max={16384}
              step={512}
              value={defaultMaxRam}
              onChange={(e) => setDefaultMaxRam(Number(e.target.value))}
              className="w-full accent-range"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">Default port</label>
            <input
              type="number"
              min={1024}
              max={65535}
              value={defaultPort}
              onChange={(e) => setDefaultPort(Number(e.target.value))}
              className="input-field w-full px-3 py-2 rounded-xl text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-secondary)] mb-1">JVM flags</label>
            <CustomSelect
              value={defaultPreset}
              onChange={(v) => setDefaultPreset(v as JvmPreset)}
              ariaLabel="Default JVM flags"
              options={[
                { value: 'aikar', label: "Aikar's flags" },
                { value: 'g1gc', label: 'Balanced G1GC' },
                { value: 'default', label: 'Defaults' },
              ]}
              className="w-full px-3 py-2 rounded-xl text-xs"
            />
          </div>
        </div>

        <div className="pt-3 space-y-3 border-t border-[var(--border-subtle)]">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Pre-check Mojang EULA
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Automatically accept eula.txt when creating servers
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoEula}
              onChange={(e) => setAutoEula(e.target.checked)}
              className="w-4 h-4 accent-range"
            />
          </label>
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Auto-download portable Java
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Fetch matching Eclipse Temurin JRE automatically when needed
              </div>
            </div>
            <input
              type="checkbox"
              checked={autoJava}
              onChange={(e) => setAutoJava(e.target.checked)}
              className="w-4 h-4 accent-range"
            />
          </label>
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                Run in background when closing window (System Tray)
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Clicking X hides ALauncher to the system tray so running Minecraft servers &amp; tunnels never stop accidentally. Click the tray icon (or reopen ALauncher) to bring it back, or right-click tray → Quit.
              </div>
            </div>
            <input
              type="checkbox"
              checked={closeToTray}
              onChange={(e) => setCloseToTray(e.target.checked)}
              className="w-4 h-4 accent-range"
            />
          </label>
          {typeof window !== 'undefined' && Boolean(window.pywebview?.api?.quit_app) && (
            <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
              <div className="text-[11px] text-[var(--text-muted)]">
                Need to completely exit ALauncher and stop all running Minecraft servers?
              </div>
              <button
                type="button"
                onClick={() => {
                  window.pywebview?.api?.quit_app?.();
                }}
                className="btn-danger px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
              >
                Quit ALauncher Completely
              </button>
            </div>
          )}
        </div>
      </div>

      {systemInfo && (
        <div className="surface rounded-2xl p-5 space-y-1.5">
          <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">Storage</h2>
          <div className="text-xs text-[var(--text-secondary)] font-mono space-y-1">
            <div>Data folder: {systemInfo.data_dir}</div>
            <div>
              Disk free: {systemInfo.host.disk_free_gb} / {systemInfo.host.disk_total_gb} GB
            </div>
          </div>
        </div>
      )}

      <div className="surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display text-sm font-bold text-[var(--text-primary)]">
            Legal, Privacy &amp; Official Website
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            &copy; Kuranayami &middot; All rights reserved &middot; Not an official Minecraft product.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://kuralauncher.ai.studio/"
            target="_blank"
            rel="noopener noreferrer"
            className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold"
          >
            <span>kuralauncher.ai.studio</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
          {onOpenLegal && (
            <button
              type="button"
              onClick={onOpenLegal}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer"
            >
              <Scale className="w-3.5 h-3.5 accent-text" aria-hidden="true" />
              <span>Privacy, Terms &amp; Disclaimers</span>
            </button>
          )}
        </div>
      </div>
    </form>
  );
}
