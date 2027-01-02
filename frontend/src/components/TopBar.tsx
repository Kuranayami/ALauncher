import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUpCircle,
  Check,
  Coffee,
  ExternalLink,
  FolderInput,
  Minus,
  Palette,
  Power,
  X,
} from 'lucide-react';
import { type MouseEvent as ReactMouseEvent, useEffect, useRef, useState } from 'react';
import { THEME_MAP, THEMES, type ThemeId } from '../themes';

interface TopBarProps {
  theme: ThemeId;
  appVersion?: string;
  pageLabel: string;
  javaCount: number;
  runningCount: number;
  updateAvailable?: boolean;
  latestVersion?: string;
  isDesktopApp: boolean;
  isMaximized: boolean;
  isRemoteSession?: boolean;
  remoteHost?: string | null;
  onReturnLocal?: () => void;
  onLogoutRemote?: () => void;
  onChangeTheme: (theme: ThemeId) => void;
  onOpenImport: () => void;
  onOpenJava: () => void;
  onOpenUpdate?: () => void;
  onOpenWebBrowser: () => void;
  onRequestShutdown: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onCloseWindow: () => void;
  onStartDrag: (relX: number) => void;
}

/** Original ALauncher geometric server-stack emblem */
function ALauncherStudioMark() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      aria-hidden="true"
    >
      <rect
        x="2"
        y="2"
        width="20"
        height="20"
        rx="6"
        fill="rgba(var(--accent-rgb), 0.18)"
        stroke="var(--accent)"
        strokeWidth="1.5"
      />
      <path
        d="M12 6.2L17.2 9.2V14.8L12 17.8L6.8 14.8V9.2L12 6.2Z"
        stroke="var(--accent-light)"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M9.6 14.2L12 9.2L14.4 14.2M10.5 12.6H13.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Native-style Maximize / Restore vector glyphs */
function MaximizeIcon({ restored }: { restored: boolean }) {
  if (restored) {
    return (
      <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
        <path
          d="M3.5 3.5V1.8C3.5 1.36 3.86 1 4.3 1H10.2C10.64 1 11 1.36 11 1.8V7.7C11 8.14 10.64 8.5 10.2 8.5H8.5"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinecap="round"
        />
        <rect
          x="1"
          y="3.5"
          width="7.5"
          height="7.5"
          rx="1.1"
          stroke="currentColor"
          strokeWidth="1.25"
        />
      </svg>
    );
  }
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <rect
        x="1.5"
        y="1.5"
        width="9"
        height="9"
        rx="1.2"
        stroke="currentColor"
        strokeWidth="1.25"
      />
    </svg>
  );
}

export function TopBar({
  theme,
  appVersion = '1.3.2',
  pageLabel,
  javaCount,
  runningCount,
  updateAvailable = false,
  latestVersion,
  isDesktopApp,
  isMaximized,
  isRemoteSession = false,
  remoteHost,
  onReturnLocal,
  onLogoutRemote,
  onChangeTheme,
  onOpenImport,
  onOpenJava,
  onOpenUpdate,
  onOpenWebBrowser,
  onRequestShutdown,
  onMinimize,
  onToggleMaximize,
  onCloseWindow,
  onStartDrag,
}: TopBarProps) {
  const [themeOpen, setThemeOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const currentTheme = THEME_MAP[theme] || THEMES[0];

  useEffect(() => {
    if (!themeOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setThemeOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setThemeOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [themeOpen]);

  const handleDragMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!isDesktopApp || e.button !== 0 || e.detail !== 1) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let triggered = false;

    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', cleanup);
    };

    const onMove = (ev: MouseEvent) => {
      if (triggered) return;
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) >= 4) {
        triggered = true;
        cleanup();
        const relX = ev.clientX / Math.max(window.innerWidth, 1);
        onStartDrag(relX);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', cleanup);
  };

  const handleDragDoubleClick = () => {
    if (!isDesktopApp) return;
    onToggleMaximize();
  };

  return (
    <header className="h-[46px] shrink-0 pl-3.5 pr-2.5 flex items-center justify-between select-none launcher-titlebar relative z-30">
      {/* Left Brand + Current View Breadcrumb + Draggable Caption Region */}
      <div
        onMouseDown={handleDragMouseDown}
        onDoubleClick={handleDragDoubleClick}
        className="flex-1 min-w-0 h-full flex items-center gap-2.5 pr-3"
      >
        <div className="flex items-center gap-2 shrink-0">
          <ALauncherStudioMark />
          <span className="font-display text-[13.5px] font-bold tracking-tight text-[var(--titlebar-text)]">
            ALauncher
          </span>
          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-mono bg-[var(--titlebar-pill-bg)] text-[var(--titlebar-text-muted)] border border-[var(--titlebar-pill-border)]">
            v{appVersion}
          </span>
        </div>

        <span
          aria-hidden="true"
          className="hidden sm:inline text-[var(--titlebar-text-muted)] opacity-50"
        >
          /
        </span>
        <span className="hidden sm:inline text-xs font-medium text-[var(--titlebar-text-muted)] truncate">
          {pageLabel}
        </span>

        {runningCount > 0 && (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            {runningCount} live
          </span>
        )}
        {isRemoteSession && (
          <span
            title={remoteHost || 'Connected to friend’s shared ALauncher'}
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-amber-400/20 text-amber-200 border border-amber-300/40 shrink-0"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-300" aria-hidden="true" />
            Remote Co-Admin
          </span>
        )}
      </div>

      {/* Right Utility Controls + Native-Style Frameless Window Buttons */}
      <div className="flex items-center gap-1.5 shrink-0">
        {isRemoteSession && isDesktopApp && onReturnLocal && (
          <button
            type="button"
            onClick={onReturnLocal}
            className="titlebar-pill inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-lg text-xs font-semibold cursor-pointer"
          >
            <span>My Local App</span>
          </button>
        )}

        {isDesktopApp && !isRemoteSession && (
          <button
            type="button"
            onClick={onOpenWebBrowser}
            aria-label="Open connected local website in browser"
            title="Open http://127.0.0.1:8765 in your browser"
            className="titlebar-pill inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-lg text-xs font-semibold cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5 opacity-90" aria-hidden="true" />
            <span className="hidden md:inline">Open Web</span>
          </button>
        )}

        {!isRemoteSession && onOpenUpdate && (
          <button
            type="button"
            onClick={onOpenUpdate}
            aria-label={
              updateAvailable && latestVersion
                ? `Update available: ALauncher v${latestVersion}`
                : 'Check for ALauncher updates'
            }
            title={
              updateAvailable && latestVersion
                ? `New update available: v${latestVersion} — click to update in 1 click`
                : 'Check for ALauncher updates'
            }
            className={`inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-lg text-xs font-semibold transition cursor-pointer ${
              updateAvailable ? 'btn-primary' : 'titlebar-pill'
            }`}
          >
            <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">
              {updateAvailable && latestVersion ? `Update v${latestVersion}` : 'Update'}
            </span>
          </button>
        )}

        {!isRemoteSession && (
          <button
            type="button"
            onClick={onOpenImport}
            aria-label="Import existing Minecraft server"
            title="Import an existing server folder or ZIP"
            className="titlebar-pill inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-lg text-xs font-semibold cursor-pointer"
          >
            <FolderInput className="w-3.5 h-3.5 opacity-90" aria-hidden="true" />
            <span className="hidden sm:inline">Import</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenJava}
          aria-label={javaCount === 0 ? 'Install Java runtime' : `Manage Java runtimes (${javaCount} detected)`}
          className={`inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-lg text-xs font-semibold transition cursor-pointer ${
            javaCount === 0 ? 'titlebar-warn-btn' : 'titlebar-pill'
          }`}
        >
          <Coffee className="w-3.5 h-3.5 opacity-90" aria-hidden="true" />
          <span className="hidden sm:inline">
            {javaCount === 0 ? 'Install Java' : `Java (${javaCount})`}
          </span>
        </button>

        {/* Theme Switcher Popover */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setThemeOpen((v) => !v)}
            aria-expanded={themeOpen}
            aria-haspopup="menu"
            aria-label={`Change theme, current: ${currentTheme.name}`}
            className="titlebar-pill inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-lg text-xs font-semibold cursor-pointer"
          >
            <Palette className="w-3.5 h-3.5 opacity-90" aria-hidden="true" />
            <span className="hidden lg:inline">{currentTheme.name}</span>
          </button>

          <AnimatePresence>
            {themeOpen && (
              <motion.div
                role="menu"
                aria-label="Theme selection"
                initial={{ opacity: 0, y: 6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.96 }}
                transition={{ duration: 0.14 }}
                className="absolute right-0 top-full mt-2 w-60 z-50 rounded-xl modal-surface p-1.5 space-y-0.5 shadow-2xl"
              >
                <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Theme
                </div>
                {THEMES.map((t) => {
                  const active = t.id === theme;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        onChangeTheme(t.id);
                        setThemeOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition cursor-pointer ${
                        active
                          ? 'bg-[rgba(var(--accent-rgb),0.16)] text-[var(--text-primary)]'
                          : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className="w-5 h-5 rounded-md border border-white/15 flex items-center justify-center shrink-0"
                          style={{
                            background: `linear-gradient(135deg, ${t.swatches[0]}, ${t.swatches[2]})`,
                          }}
                        >
                          {active && <Check className="w-3 h-3 text-white" />}
                        </span>
                        <span className="text-xs font-semibold truncate text-[var(--text-primary)]">
                          {t.name}
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: t.accentHex }}
                      />
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Website Mode: Stop Website / Disconnect | Desktop Mode: Minimize / Maximize / Close */}
        {!isDesktopApp ? (
          isRemoteSession && onLogoutRemote ? (
            <button
              type="button"
              onClick={onLogoutRemote}
              aria-label="Disconnect remote session"
              className="titlebar-stop-btn inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-lg text-xs font-semibold cursor-pointer ml-0.5"
            >
              <Power className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Disconnect</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onRequestShutdown}
              aria-label="Stop ALauncher website and all running servers"
              className="titlebar-stop-btn inline-flex items-center gap-1.5 px-2.5 h-[30px] rounded-lg text-xs font-semibold cursor-pointer ml-0.5"
            >
              <Power className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Stop Website</span>
            </button>
          )
        ) : (
          <div className="flex items-center gap-1 ml-1.5">
            <button
              type="button"
              onClick={onMinimize}
              aria-label="Minimize window"
              title="Minimize"
              className="titlebar-winbtn w-8 h-7 rounded-md flex items-center justify-center cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" strokeWidth={1.65} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onToggleMaximize}
              aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
              title={isMaximized ? 'Restore' : 'Maximize'}
              className="titlebar-winbtn w-8 h-7 rounded-md flex items-center justify-center cursor-pointer"
            >
              <MaximizeIcon restored={isMaximized} />
            </button>
            <button
              type="button"
              onClick={onCloseWindow}
              aria-label="Hide ALauncher to system tray"
              title="Hide to system tray (keeps servers running)"
              className="titlebar-winbtn titlebar-winbtn-close w-8 h-7 rounded-md flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.65} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
