import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Power, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { ConfirmModal } from './components/ConfirmModal';
import {
  ContentHubFiltersPanel,
  type ContentHubFilterState,
  ContentHubView,
} from './components/ContentHubView';
import { CreateServerModal } from './components/CreateServerModal';
import { ExportServerModal } from './components/ExportServerModal';
import { HomeView } from './components/HomeView';
import { type ActivePage, IconRail } from './components/IconRail';
import { ImportServerModal } from './components/ImportServerModal';
import { JavaManagerView } from './components/JavaManagerView';
import { JobToastBar } from './components/JobToastBar';
import { LibraryView } from './components/LibraryView';
import { PlayitView } from './components/PlayitView';
import { RemoteAuthGate } from './components/RemoteAuthGate';
import { RightPanel } from './components/RightPanel';
import { ServerDetailView } from './components/ServerDetailView';
import { SettingsView } from './components/SettingsView';
import { TopBar } from './components/TopBar';
import { WindowResizeHandles } from './components/WindowResizeHandles';
import { applyThemeToDom, getStoredTheme, normalizeThemeId, THEME_MAP, type ThemeId } from './themes';
import type {
  BackgroundTask,
  BrowseHit,
  GlobalSettings,
  LoaderType,
  PlayitStatus,
  RemoteShareSession,
  RemoteShareStatus,
  ServerRecord,
  ServerRuntimeStatus,
  SystemInfo,
} from './types';

interface ToastNotice {
  id: number;
  message: string;
  type: 'success' | 'error';
}

const DEFAULT_HUB_FILTERS: ContentHubFilterState = {
  source: 'modrinth',
  contentType: 'modpack',
  targetServerId: '',
  loader: '',
  mcVersion: '',
  categories: [],
  serverOnly: true,
};

export default function App() {
  const [activePage, setActivePage] = useState<ActivePage>('home');
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeId>(() => getStoredTheme());
  const [isDesktopApp, setIsDesktopApp] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      (window.location.search.includes('desktop=1') || Boolean(window.pywebview))
  );
  const [isMaximized, setIsMaximized] = useState(false);
  const [desktopSharedWithWeb, setDesktopSharedWithWeb] = useState(false);

  useEffect(() => {
    const syncDesktopMode = () => {
      setIsDesktopApp(true);
      window.pywebview?.api
        ?.get_mode?.()
        .then((mode) => {
          if (mode?.platform === 'linux') {
            document.documentElement.dataset.platform = 'linux';
          }
          if (typeof mode?.maximized === 'boolean') setIsMaximized(mode.maximized);
          if (typeof mode?.shared_with_website === 'boolean') {
            setDesktopSharedWithWeb(mode.shared_with_website);
          }
        })
        .catch(() => {});
    };
    if (window.pywebview) syncDesktopMode();
    window.addEventListener('pywebviewready', syncDesktopMode);
    return () => window.removeEventListener('pywebviewready', syncDesktopMode);
  }, []);

  const [hubFilters, setHubFilters] = useState<ContentHubFilterState>(DEFAULT_HUB_FILTERS);
  const [pendingFeaturedPack, setPendingFeaturedPack] = useState<BrowseHit | null>(null);
  const [pendingSearchQuery, setPendingSearchQuery] = useState<string | null>(null);

  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [settings, setSettings] = useState<GlobalSettings | null>(null);
  const [servers, setServers] = useState<ServerRecord[]>([]);
  const [playitStatus, setPlayitStatus] = useState<PlayitStatus | null>(null);
  const [remoteSession, setRemoteSession] = useState<RemoteShareSession | null>(null);
  const [remoteAuthChecked, setRemoteAuthChecked] = useState(false);
  const [remoteStatus, setRemoteStatus] = useState<RemoteShareStatus | null>(null);
  const [tasks, setTasks] = useState<BackgroundTask[]>([]);
  const [dismissedTasks, setDismissedTasks] = useState<Set<string>>(new Set());
  const [notices, setNotices] = useState<ToastNotice[]>([]);

  const isRemoteSession = Boolean(remoteSession?.is_remote);
  const isRemoteAuthed = !isRemoteSession || Boolean(remoteSession?.authenticated);

  const [createOpen, setCreateOpen] = useState(false);
  const [createLoaderPreset, setCreateLoaderPreset] = useState<LoaderType | undefined>(undefined);
  const [createImportMode, setCreateImportMode] = useState(false);
  const [importServerOpen, setImportServerOpen] = useState(false);
  const [exportServerTarget, setExportServerTarget] = useState<ServerRecord | null>(null);
  const [confirmShutdownOpen, setConfirmShutdownOpen] = useState(false);
  const [isShutDown, setIsShutDown] = useState(false);

  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    const id = Date.now() + Math.random();
    setNotices((prev) => [...prev.slice(-3), { id, message, type }]);
    window.setTimeout(() => {
      setNotices((prev) => prev.filter((n) => n.id !== id));
    }, 4500);
  }, []);

  const handleChangeTheme = useCallback(
    (nextTheme: ThemeId) => {
      const safe = normalizeThemeId(nextTheme);
      setTheme(safe);
      applyThemeToDom(safe);
      window.pywebview?.api?.set_titlebar_theme?.(THEME_MAP[safe].mode).catch(() => {});
      if (!isRemoteSession) {
        api.updateSettings({ theme: safe }).catch(() => {});
      }
      notify(`Theme switched to ${THEME_MAP[safe].name}`, 'success');
    },
    [isRemoteSession, notify]
  );

  const handleReturnLocal = useCallback(() => {
    window.pywebview?.api?.return_to_local?.().catch((err) => {
      notify((err as Error).message, 'error');
    });
  }, [notify]);

  const handleLogoutRemote = useCallback(async () => {
    try {
      await api.logoutRemote();
    } catch {
      // Clear local auth view regardless
    }
    setRemoteSession((prev) =>
      prev
        ? { ...prev, authenticated: false }
        : { is_remote: true, authenticated: false, safe_mode: true, public_host: null }
    );
  }, []);

  const handleOpenWebBrowser = useCallback(async () => {
    try {
      if (window.pywebview?.api?.open_in_browser) {
        await window.pywebview.api.open_in_browser();
      } else {
        await api.openInBrowser();
      }
      notify('Opened connected ALauncher website in your browser', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  }, [notify]);

  const handleMinimizeWindow = useCallback(() => {
    window.pywebview?.api?.minimize_window?.().catch(() => {});
  }, []);

  const handleToggleMaximize = useCallback(async () => {
    try {
      const next = await window.pywebview?.api?.toggle_maximize?.();
      if (typeof next === 'boolean') setIsMaximized(next);
    } catch {
      // ignore outside desktop bridge
    }
  }, []);

  const handleStartDrag = useCallback((relX: number) => {
    window.pywebview?.api
      ?.start_drag?.(relX)
      .then((wasMaximized) => {
        if (wasMaximized) setIsMaximized(false);
      })
      .catch(() => {});
  }, []);

  const refreshCore = useCallback(async () => {
    try {
      const [sys, srvList, tList, pStatus, rStatus] = await Promise.all([
        api.getSystemInfo(),
        api.listServers(),
        api.listTasks(),
        api.getPlayitStatus().catch(() => null),
        isRemoteSession ? Promise.resolve(null) : api.getRemoteStatus().catch(() => null),
      ]);
      setSystemInfo(sys);
      setServers(srvList);
      setTasks(tList);
      if (pStatus) setPlayitStatus(pStatus);
      if (rStatus) setRemoteStatus(rStatus);
    } catch {
      // Backend restarting or remote session expired
    }
  }, [isRemoteSession]);

  useEffect(() => {
    let active = true;
    api
      .getRemoteSession()
      .then((sess) => {
        if (!active) return;
        setRemoteSession(sess);
        setRemoteAuthChecked(true);
      })
      .catch(() => {
        if (!active) return;
        const looksRemote =
          typeof window !== 'undefined' &&
          window.location.hostname.toLowerCase().endsWith('.trycloudflare.com');
        setRemoteSession({
          is_remote: looksRemote,
          authenticated: !looksRemote,
          safe_mode: looksRemote,
          public_host: looksRemote ? window.location.hostname : null,
        });
        setRemoteAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!remoteAuthChecked || !isRemoteAuthed) return;
    refreshCore();
    if (isRemoteSession) return;
    api
      .getSettings()
      .then((s) => {
        setSettings(s);
        if (s.theme) {
          const safe = normalizeThemeId(s.theme);
          setTheme(safe);
          applyThemeToDom(safe);
          window.pywebview?.api?.set_titlebar_theme?.(THEME_MAP[safe].mode).catch(() => {});
        }
      })
      .catch(() => {});
  }, [isRemoteAuthed, isRemoteSession, refreshCore, remoteAuthChecked]);

  const hasActiveTasks =
    tasks.some((t) => t.status === 'running' || t.status === 'queued') ||
    Boolean(playitStatus?.claim?.active) ||
    Boolean(remoteStatus?.phase === 'starting');
  useEffect(() => {
    if (isShutDown || !remoteAuthChecked || !isRemoteAuthed) return;
    const interval = window.setInterval(refreshCore, hasActiveTasks ? 1500 : 4000);
    return () => window.clearInterval(interval);
  }, [hasActiveTasks, isRemoteAuthed, isShutDown, refreshCore, remoteAuthChecked]);

  const handleConfirmShutdown = async () => {
    setConfirmShutdownOpen(false);
    try {
      await api.shutdownApp();
      setIsShutDown(true);
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const openCreateModal = (presetLoader?: LoaderType, importMode = false) => {
    setCreateLoaderPreset(presetLoader);
    setCreateImportMode(importMode);
    setCreateOpen(true);
  };

  const handleSelectServer = (id: string) => {
    setSelectedServerId(id);
    setActivePage('server');
  };

  const handleServerReady = (srv: ServerRecord, label: string) => {
    setServers((prev) => [srv, ...prev.filter((s) => s.id !== srv.id)]);
    setSelectedServerId(srv.id);
    setActivePage('server');
    refreshCore();
    notify(label, 'success');
  };

  const handleStatusUpdate = useCallback((serverId: string, status: ServerRuntimeStatus) => {
    setServers((prev) =>
      prev.map((s) => (s.id === serverId ? { ...s, runtime: status } : s))
    );
  }, []);

  const handleStartServer = async (id: string) => {
    try {
      const st = await api.startServer(id);
      handleStatusUpdate(id, st);
      notify('Starting server...', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleStopServer = async (id: string) => {
    try {
      const st = await api.stopServer(id, false);
      handleStatusUpdate(id, st);
      notify('Stopping server...', 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const handleQuickDownloadJava = async (major: number) => {
    try {
      await api.downloadJava(major);
      refreshCore();
      notify(`Downloading portable Java ${major}...`, 'success');
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  };

  const runningCount = servers.filter(
    (s) => s.runtime.status === 'running' || s.runtime.status === 'starting'
  ).length;

  const handleCloseDesktopWindow = useCallback(() => {
    // In remote mode, closing the window never tries to shut down the friend's host backend.
    if (isRemoteSession) {
      window.pywebview?.api?.close_window?.().catch(() => {});
      return;
    }
    // If attached to an already-running website, just close the desktop window and keep servers running.
    // If desktop owns the backend and servers are live, confirm before stopping them.
    if (!desktopSharedWithWeb && runningCount > 0) {
      setConfirmShutdownOpen(true);
      return;
    }
    if (window.pywebview?.api?.close_window) {
      window.pywebview.api.close_window().catch(() => {});
    } else {
      setConfirmShutdownOpen(true);
    }
  }, [desktopSharedWithWeb, isRemoteSession, runningCount]);

  if (remoteAuthChecked && isRemoteSession && !remoteSession?.authenticated) {
    const initialErr =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('remote_error')
        : null;
    return (
      <RemoteAuthGate
        publicHost={remoteSession?.public_host ?? null}
        initialError={initialErr}
        isDesktopApp={isDesktopApp}
        onAuthenticated={() => {
          window.history.replaceState({}, '', '/');
          setRemoteSession((prev) =>
            prev
              ? { ...prev, authenticated: true }
              : { is_remote: true, authenticated: true, safe_mode: true, public_host: null }
          );
        }}
        onReturnLocal={handleReturnLocal}
      />
    );
  }

  const selectedServer = servers.find((s) => s.id === selectedServerId) || null;
  const viewKey = activePage === 'server' && selectedServer ? `server-${selectedServer.id}` : activePage;

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col launcher-frame text-[var(--text-primary)] theme-adapt-surface">
      {/* Frameless Desktop Resize Edges (inactive when maximized or in browser) */}
      <WindowResizeHandles enabled={isDesktopApp && !isMaximized} />

      {/* Integrated Glowing Title Bar (replaces Windows native chrome in Desktop App) */}
      <TopBar
        theme={theme}
        javaCount={systemInfo?.java_count ?? 0}
        runningCount={runningCount}
        isDesktopApp={isDesktopApp}
        isMaximized={isMaximized}
        isRemoteSession={isRemoteSession}
        remoteHost={remoteSession?.public_host}
        onReturnLocal={handleReturnLocal}
        onLogoutRemote={handleLogoutRemote}
        onChangeTheme={handleChangeTheme}
        onOpenImport={() => setImportServerOpen(true)}
        onOpenJava={() => setActivePage('java')}
        onOpenWebBrowser={handleOpenWebBrowser}
        onRequestShutdown={() => setConfirmShutdownOpen(true)}
        onMinimize={handleMinimizeWindow}
        onToggleMaximize={handleToggleMaximize}
        onCloseWindow={handleCloseDesktopWindow}
        onStartDrag={handleStartDrag}
      />

      {/* 3-Pane Desktop Shell: IconRail + Main Rounded Stage + Right Context Panel */}
      <div className="flex-1 min-h-0 flex gap-2.5 pt-2 pr-2.5 pb-2.5">
        {/* Left Slim 64px Icon Rail */}
        <IconRail
          activePage={activePage}
          selectedServerId={selectedServerId}
          servers={servers}
          javaMissing={Boolean(systemInfo && systemInfo.java_count === 0)}
          playitOnline={Boolean(playitStatus?.running && playitStatus?.phase === 'running')}
          onSelectPage={(p) => setActivePage(p)}
          onSelectServer={handleSelectServer}
          onOpenCreate={() => openCreateModal()}
        />

        {/* Center Main Rounded Stage */}
        <main className="flex-1 min-w-0 launcher-stage rounded-2xl overflow-y-auto px-5 sm:px-7 py-6">
          <div className="w-full max-w-[1200px] mx-auto">
            <AnimatePresence mode="wait">
              <motion.div
                key={viewKey}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                {activePage === 'home' && (
                  <HomeView
                    systemInfo={systemInfo}
                    servers={servers}
                    onOpenLibrary={() => setActivePage('library')}
                    onOpenBrowse={(type) => {
                      if (type) setHubFilters((prev) => ({ ...prev, contentType: type }));
                      setActivePage('browse');
                    }}
                    onOpenCreate={openCreateModal}
                    onOpenImportServer={() => setImportServerOpen(true)}
                    onOpenJava={() => setActivePage('java')}
                    onQuickDownloadJava={handleQuickDownloadJava}
                    onSelectServer={handleSelectServer}
                    onStartServer={handleStartServer}
                    onStopServer={handleStopServer}
                    onInstallFeaturedPack={(hit) => {
                      setHubFilters((prev) => ({ ...prev, contentType: 'modpack', source: 'modrinth' }));
                      setPendingFeaturedPack(hit);
                      setActivePage('browse');
                    }}
                  />
                )}

                {activePage === 'browse' && (
                  <ContentHubView
                    filters={hubFilters}
                    servers={servers}
                    curseforgeConfigured={Boolean(systemInfo?.curseforge_configured)}
                    onChangeFilters={(patch) => setHubFilters((prev) => ({ ...prev, ...patch }))}
                    onOpenSettings={() => setActivePage('settings')}
                    onServerCreated={(srv) =>
                      handleServerReady(srv, `Creating modpack server "${srv.name}"...`)
                    }
                    onTasksStarted={refreshCore}
                    onNotify={notify}
                    externalInstallPack={pendingFeaturedPack}
                    onClearExternalPack={() => setPendingFeaturedPack(null)}
                    externalSearchQuery={pendingSearchQuery}
                    onClearExternalQuery={() => setPendingSearchQuery(null)}
                  />
                )}

                {activePage === 'library' && (
                  <LibraryView
                    servers={servers}
                    onSelectServer={handleSelectServer}
                    onOpenCreate={(importPack) => openCreateModal(undefined, Boolean(importPack))}
                    onOpenImportServer={() => setImportServerOpen(true)}
                    onOpenExportServer={(srv) => setExportServerTarget(srv)}
                    onStartServer={handleStartServer}
                    onStopServer={handleStopServer}
                  />
                )}

                {activePage === 'playit' && (
                  <PlayitView
                    status={playitStatus}
                    remoteStatus={remoteStatus}
                    isDesktopApp={isDesktopApp}
                    isRemoteSession={isRemoteSession}
                    servers={servers}
                    onStatusChange={setPlayitStatus}
                    onRemoteStatusChange={setRemoteStatus}
                    onSelectServer={handleSelectServer}
                    onStartServer={handleStartServer}
                    onTasksStarted={refreshCore}
                    onNotify={notify}
                  />
                )}

                {activePage === 'server' && selectedServer && (
                  <ServerDetailView
                    server={selectedServer}
                    javaInstallations={systemInfo?.java_installations || []}
                    playitStatus={playitStatus}
                    onBack={() => setActivePage('library')}
                    onOpenPlayit={() => setActivePage('playit')}
                    onServerUpdated={(updated) => {
                      setServers((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
                    }}
                    onStatusUpdate={handleStatusUpdate}
                    onDeleted={(id) => {
                      setServers((prev) => prev.filter((s) => s.id !== id));
                      setSelectedServerId(null);
                      setActivePage('library');
                    }}
                    onBrowseForServer={(srv, initialQuery, contentType) => {
                      const resolvedType =
                        contentType ||
                        (srv.loader === 'paper' || srv.loader === 'crossplay' ? 'plugin' : 'mod');
                      setHubFilters((prev) => ({
                        ...prev,
                        source:
                          resolvedType === 'datapack' || resolvedType === 'world'
                            ? 'modrinth'
                            : prev.source,
                        targetServerId: srv.id,
                        contentType: resolvedType,
                      }));
                      if (initialQuery) setPendingSearchQuery(initialQuery);
                      setActivePage('browse');
                    }}
                    onOpenExportServer={(srv) => setExportServerTarget(srv)}
                    onTasksStarted={refreshCore}
                    onNotify={notify}
                  />
                )}

                {activePage === 'server' && !selectedServer && (
                  <LibraryView
                    servers={servers}
                    onSelectServer={handleSelectServer}
                    onOpenCreate={(importPack) => openCreateModal(undefined, Boolean(importPack))}
                    onOpenImportServer={() => setImportServerOpen(true)}
                    onOpenExportServer={(srv) => setExportServerTarget(srv)}
                    onStartServer={handleStartServer}
                    onStopServer={handleStopServer}
                  />
                )}

                {activePage === 'java' && (
                  <JavaManagerView
                    onTasksStarted={refreshCore}
                    onJavaChanged={refreshCore}
                    onNotify={notify}
                  />
                )}

                {activePage === 'settings' && (
                  <SettingsView
                    settings={settings}
                    systemInfo={systemInfo}
                    theme={theme}
                    onChangeTheme={handleChangeTheme}
                    onSettingsSaved={(s) => {
                      setSettings(s);
                      refreshCore();
                    }}
                    onNotify={notify}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </main>

        {/* Right Contextual Panel: Filters on Content Hub, System & Activity elsewhere! */}
        {activePage === 'browse' ? (
          <ContentHubFiltersPanel
            filters={hubFilters}
            servers={servers}
            curseforgeConfigured={Boolean(systemInfo?.curseforge_configured)}
            onChange={(patch) => setHubFilters((prev) => ({ ...prev, ...patch }))}
            onReset={() =>
              setHubFilters((prev) => ({
                ...prev,
                loader: '',
                mcVersion: '',
                categories: [],
              }))
            }
            onOpenSettings={() => setActivePage('settings')}
          />
        ) : (
          <RightPanel
            systemInfo={systemInfo}
            servers={servers}
            playitStatus={playitStatus}
            onRefresh={refreshCore}
            onSelectServer={handleSelectServer}
            onStopServer={handleStopServer}
            onOpenImportServer={() => setImportServerOpen(true)}
            onOpenBrowse={() => setActivePage('browse')}
            onOpenPlayit={() => setActivePage('playit')}
            onOpenJava={() => setActivePage('java')}
            onOpenSettings={() => setActivePage('settings')}
          />
        )}
      </div>

      {/* Modals */}
      <CreateServerModal
        open={createOpen}
        initialLoader={createLoaderPreset}
        initialImportMode={createImportMode}
        settings={settings}
        onClose={() => setCreateOpen(false)}
        onCreated={(srv) => handleServerReady(srv, `Creating server "${srv.name}"...`)}
      />

      <ImportServerModal
        open={importServerOpen}
        onClose={() => setImportServerOpen(false)}
        onImported={(srv, taskId) =>
          handleServerReady(srv, taskId ? `Importing "${srv.name}"...` : `Linked "${srv.name}"`)
        }
      />

      <ExportServerModal
        server={exportServerTarget}
        onClose={() => setExportServerTarget(null)}
        onTasksStarted={refreshCore}
        onNotify={notify}
      />

      <ConfirmModal
        open={confirmShutdownOpen}
        title={isDesktopApp ? 'Shut down ALauncher?' : 'Stop ALauncher Website?'}
        description={
          runningCount > 0
            ? `You currently have ${runningCount} running Minecraft server${runningCount === 1 ? '' : 's'}. ALauncher will save worlds, stop all servers and playit.gg tunnels, and cleanly shut down http://127.0.0.1:8765.`
            : 'This cleanly stops the local ALauncher server (http://127.0.0.1:8765) and any active playit.gg tunnel. You can start it again anytime using start-alauncher.bat or ALauncher.exe.'
        }
        confirmLabel={isDesktopApp ? 'Shut Down' : 'Stop Website'}
        tone="danger"
        onConfirm={handleConfirmShutdown}
        onCancel={() => setConfirmShutdownOpen(false)}
      />

      {/* Stopped / Shut Down Overlay */}
      <AnimatePresence>
        {isShutDown && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-xl flex items-center justify-center p-4"
          >
            <div className="modal-surface rounded-2xl p-8 max-w-md w-full text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-rose-400 flex items-center justify-center mx-auto">
                <Power className="w-6 h-6" />
              </div>
              <h2 className="font-display text-xl font-bold text-[var(--text-primary)]">
                ALauncher Stopped
              </h2>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                All servers, tunnels, and the local website (<code className="font-mono">127.0.0.1:8765</code>) have shut down cleanly. You can safely close this browser tab now.
              </p>
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsShutDown(false);
                    refreshCore();
                  }}
                  className="btn-secondary inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reconnect (if restarted)</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom-Center Floating Notifications (never overlaps Filters header or TopBar) */}
      <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 space-y-2 max-w-sm pointer-events-none">
        <AnimatePresence>
          {notices.map((n) => (
            <motion.div
              key={n.id}
              initial={{ opacity: 0, y: 14, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 460, damping: 32 }}
              className={`pointer-events-auto px-4 py-2.5 rounded-xl border backdrop-blur-xl shadow-2xl text-xs font-semibold flex items-center gap-2.5 whitespace-nowrap ${
                n.type === 'error'
                  ? 'bg-rose-950/95 border-rose-500/40 text-rose-200'
                  : 'modal-surface text-[var(--text-primary)]'
              }`}
            >
              {n.type === 'error' ? (
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 accent-text shrink-0" />
              )}
              <span>{n.message}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Background Job Progress */}
      <JobToastBar
        tasks={tasks}
        dismissedIds={dismissedTasks}
        onDismiss={(id) => setDismissedTasks((prev) => new Set(prev).add(id))}
      />
    </div>
  );
}
