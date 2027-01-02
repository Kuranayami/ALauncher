import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Power, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { AppUpdateModal } from './components/AppUpdateModal';
import { ConfirmModal } from './components/ConfirmModal';
import { type ContentHubFilterState, ContentHubView } from './components/ContentHubView';
import { CreateServerModal } from './components/CreateServerModal';
import { ExportServerModal } from './components/ExportServerModal';
import { HomeView } from './components/HomeView';
import { ImportServerModal } from './components/ImportServerModal';
import { JavaManagerView } from './components/JavaManagerView';
import { JobToastBar } from './components/JobToastBar';
import { LegalView } from './components/LegalView';
import { LibraryView } from './components/LibraryView';
import { PlayitView } from './components/PlayitView';
import { PublicServersView } from './components/PublicServersView';
import { RemoteAuthGate } from './components/RemoteAuthGate';
import { ServerDetailView } from './components/ServerDetailView';
import { SettingsView } from './components/SettingsView';
import { type ActivePage, SidebarNav } from './components/SidebarNav';
import { TopBar } from './components/TopBar';
import { WindowResizeHandles } from './components/WindowResizeHandles';
import { applyThemeToDom, getStoredTheme, normalizeThemeId, THEME_MAP, type ThemeId } from './themes';
import type {
  AppUpdateInfo,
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

const PAGE_LABELS: Record<ActivePage, string> = {
  home: 'Dashboard',
  library: 'Servers',
  public: 'Public Servers',
  browse: 'Discover Content',
  playit: 'Multiplayer & Remote',
  server: 'Server Console',
  java: 'Java Runtimes',
  settings: 'Settings',
  legal: 'Legal, Privacy & About',
};

export default function App() {
  const [activePage, setActivePage] = useState<ActivePage>('home');
  const [selectedServerId, setSelectedServerId] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeId>(() => getStoredTheme());
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('alauncher_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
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
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);

  const selectedServer = servers.find((s) => s.id === selectedServerId) || null;
  const pageLabel =
    activePage === 'server' && selectedServer
      ? selectedServer.name
      : PAGE_LABELS[activePage];

  // Dynamic SPA document title (WCAG 2.4.2)
  useEffect(() => {
    document.title = `${pageLabel} | ALauncher`;
  }, [pageLabel]);

  const handleToggleSidebar = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('alauncher_sidebar_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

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

  const handleCheckUpdate = useCallback(
    async (openModal = false, silent = false) => {
      if (isRemoteSession) return;
      if (openModal) setUpdateModalOpen(true);
      setCheckingUpdate(true);
      try {
        const info = await api.checkAppUpdate();
        setUpdateInfo(info);
        if (!silent) {
          if (info.error) {
            notify(info.error, 'error');
          } else if (info.update_available) {
            notify(`Update available: ALauncher v${info.latest_version}!`, 'success');
          } else {
            notify(`ALauncher v${info.current_version} is up to date.`, 'success');
          }
        }
      } catch (err) {
        if (!silent) notify((err as Error).message, 'error');
      } finally {
        setCheckingUpdate(false);
      }
    },
    [isRemoteSession, notify]
  );

  useEffect(() => {
    if (!remoteAuthChecked || !isRemoteAuthed || isRemoteSession) return;
    handleCheckUpdate(false, true);
  }, [handleCheckUpdate, isRemoteAuthed, isRemoteSession, remoteAuthChecked]);

  const activeUpdateTask =
    tasks.find((t) => t.kind === 'app_update') || null;

  const runningCount = servers.filter(
    (s) => s.runtime.status === 'running' || s.runtime.status === 'starting'
  ).length;

  const handleCloseDesktopWindow = useCallback(() => {
    if (isRemoteSession) {
      window.pywebview?.api?.close_window?.().catch(() => {});
      return;
    }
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
      <MotionConfig reducedMotion="user">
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
      </MotionConfig>
    );
  }

  const viewKey = activePage === 'server' && selectedServer ? `server-${selectedServer.id}` : activePage;

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-screen-safe w-screen overflow-hidden flex flex-col launcher-frame text-[var(--text-primary)] theme-adapt-surface">
        {/* Skip link for keyboard & screen-reader users (WCAG 2.4.1) */}
        <a href="#main-content" className="skip-link visually-hidden">
          Skip to main content
        </a>

        {/* Frameless Desktop Resize Edges */}
        <WindowResizeHandles enabled={isDesktopApp && !isMaximized} />

        {/* Architectural Top Bar */}
        <TopBar
          theme={theme}
          appVersion={systemInfo?.version || '1.3.1'}
          pageLabel={pageLabel}
          javaCount={systemInfo?.java_count ?? 0}
          runningCount={runningCount}
          updateAvailable={Boolean(updateInfo?.update_available)}
          latestVersion={updateInfo?.latest_version}
          isDesktopApp={isDesktopApp}
          isMaximized={isMaximized}
          isRemoteSession={isRemoteSession}
          remoteHost={remoteSession?.public_host}
          onReturnLocal={handleReturnLocal}
          onLogoutRemote={handleLogoutRemote}
          onChangeTheme={handleChangeTheme}
          onOpenImport={() => setImportServerOpen(true)}
          onOpenJava={() => setActivePage('java')}
          onOpenUpdate={() => handleCheckUpdate(true, true)}
          onOpenWebBrowser={handleOpenWebBrowser}
          onRequestShutdown={() => setConfirmShutdownOpen(true)}
          onMinimize={handleMinimizeWindow}
          onToggleMaximize={handleToggleMaximize}
          onCloseWindow={handleCloseDesktopWindow}
          onStartDrag={handleStartDrag}
        />

        {/* 2-Pane Control Studio Shell: Collapsible Labeled Sidebar + Full-Width Workspace */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <SidebarNav
            activePage={activePage}
            selectedServerId={selectedServerId}
            servers={servers}
            systemInfo={systemInfo}
            playitStatus={playitStatus}
            collapsed={sidebarCollapsed}
            onToggleCollapse={handleToggleSidebar}
            onSelectPage={(p) => setActivePage(p)}
            onSelectServer={handleSelectServer}
            onOpenCreate={() => openCreateModal()}
          />

          {/* Full-Width Main Workspace */}
          <main
            id="main-content"
            tabIndex={-1}
            className="flex-1 min-w-0 launcher-stage overflow-y-auto px-5 sm:px-7 py-6"
          >
            <div className="w-full max-w-[1320px] mx-auto">
              <AnimatePresence mode="wait">
                <motion.div
                  key={viewKey}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
                  className="isolate"
                >
                  {activePage === 'home' && (
                    <HomeView
                      theme={theme}
                      systemInfo={systemInfo}
                      servers={servers}
                      playitStatus={playitStatus}
                      onOpenLibrary={() => setActivePage('library')}
                      onOpenBrowse={(type) => {
                        if (type) setHubFilters((prev) => ({ ...prev, contentType: type }));
                        setActivePage('browse');
                      }}
                      onOpenCreate={openCreateModal}
                      onOpenImportServer={() => setImportServerOpen(true)}
                      onOpenJava={() => setActivePage('java')}
                      onOpenPlayit={() => setActivePage('playit')}
                      onOpenLegal={() => setActivePage('legal')}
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
                      playitStatus={playitStatus}
                      onSelectServer={handleSelectServer}
                      onServerUpdated={(updated) => {
                        setServers((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
                      }}
                      onOpenCreate={(importPack) => openCreateModal(undefined, Boolean(importPack))}
                      onOpenImportServer={() => setImportServerOpen(true)}
                      onOpenExportServer={(srv) => setExportServerTarget(srv)}
                      onOpenPlayit={() => setActivePage('playit')}
                      onStartServer={handleStartServer}
                      onStopServer={handleStopServer}
                      onTasksStarted={refreshCore}
                      onNotify={notify}
                    />
                  )}

                  {activePage === 'public' && (
                    <PublicServersView
                      servers={servers}
                      playitStatus={playitStatus}
                      onServerUpdated={(updated) => {
                        setServers((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
                      }}
                      onPlayitStatusChange={setPlayitStatus}
                      onOpenPlayit={() => setActivePage('playit')}
                      onOpenSettings={() => setActivePage('settings')}
                      onSelectServer={handleSelectServer}
                      onTasksStarted={refreshCore}
                      onNotify={notify}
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
                      onServerUpdated={(updated) => {
                        setServers((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
                      }}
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
                      onOpenPublicServers={() => setActivePage('public')}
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
                      playitStatus={playitStatus}
                      onSelectServer={handleSelectServer}
                      onServerUpdated={(updated) => {
                        setServers((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
                      }}
                      onOpenCreate={(importPack) => openCreateModal(undefined, Boolean(importPack))}
                      onOpenImportServer={() => setImportServerOpen(true)}
                      onOpenExportServer={(srv) => setExportServerTarget(srv)}
                      onOpenPlayit={() => setActivePage('playit')}
                      onStartServer={handleStartServer}
                      onStopServer={handleStopServer}
                      onTasksStarted={refreshCore}
                      onNotify={notify}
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
                      updateInfo={updateInfo}
                      checkingUpdate={checkingUpdate}
                      onChangeTheme={handleChangeTheme}
                      onSettingsSaved={(s) => {
                        setSettings(s);
                        refreshCore();
                      }}
                      onCheckUpdate={() => handleCheckUpdate(false, false)}
                      onOpenUpdateModal={() => handleCheckUpdate(true, true)}
                      onOpenLegal={() => setActivePage('legal')}
                      onNotify={notify}
                    />
                  )}

                  {activePage === 'legal' && <LegalView />}
                </motion.div>
              </AnimatePresence>
            </div>
          </main>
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

        <AppUpdateModal
          open={updateModalOpen}
          updateInfo={updateInfo}
          checking={checkingUpdate}
          runningServersCount={runningCount}
          activeUpdateTask={activeUpdateTask}
          onClose={() => setUpdateModalOpen(false)}
          onRecheck={() => handleCheckUpdate(false, false)}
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
              role="alertdialog"
              aria-modal="true"
              aria-labelledby="shutdown-heading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-xl flex items-center justify-center p-4"
            >
              <div className="modal-surface rounded-2xl p-8 max-w-md w-full text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/35 text-rose-400 flex items-center justify-center mx-auto">
                  <Power className="w-6 h-6" aria-hidden="true" />
                </div>
                <h2 id="shutdown-heading" className="font-display text-xl font-bold text-[var(--text-primary)]">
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
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Reconnect (if restarted)</span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bottom-Center Floating Notifications (Accessible Live Region) */}
        <div
          aria-live="polite"
          aria-atomic="false"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 space-y-2 w-max max-w-[min(92vw,32rem)] pointer-events-none"
        >
          <AnimatePresence>
            {notices.map((n) => (
              <motion.div
                key={n.id}
                role={n.type === 'error' ? 'alert' : 'status'}
                initial={{ opacity: 0, y: 14, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.96 }}
                transition={{ duration: 0.16 }}
                className={`pointer-events-auto px-4 py-2.5 rounded-xl border backdrop-blur-xl shadow-2xl text-xs font-semibold flex items-center gap-2.5 ${
                  n.type === 'error'
                    ? 'bg-rose-950/95 border-rose-500/45 text-rose-100'
                    : 'modal-surface text-[var(--text-primary)]'
                }`}
              >
                {n.type === 'error' ? (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 accent-text shrink-0" aria-hidden="true" />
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
    </MotionConfig>
  );
}
