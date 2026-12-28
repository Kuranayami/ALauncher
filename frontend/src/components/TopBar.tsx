import { AnimatePresence, motion } from 'framer-motion';
import {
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
  javaCount: number;
  runningCount: number;
  isDesktopApp: boolean;
  isMaximized: boolean;
  isRemoteSession?: boolean;
  remoteHost?: string | null;
  onReturnLocal?: () => void;
  onLogoutRemote?: () => void;
  onChangeTheme: (theme: ThemeId) => void;
  onOpenImport: () => void;
  onOpenJava: () => void;
  onOpenWebBrowser: () => void;
  onRequestShutdown: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onCloseWindow: () => void;
  onStartDrag: (relX: number) => void;
}

/** Crisp geometric outline mark matching ALauncher's hexagon-A identity on the integrated title bar */
function ALauncherOutlineMark() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0 opacity-95"
      aria-hidden="true"
    >
      <path
        d="M12 2.4L20.3 7.2V16.8L12 21.6L3.7 16.8V7.2L12 2.4Z"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M8.5 16L12 7.6L15.5 16M9.75 13.5H14.25"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Crisp native-style Windows 11 Maximize / Restore vector glyphs */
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
  javaCount,
  runningCount,
  isDesktopApp,
  isMaximized,
  isRemoteSession = false,
  remoteHost,
  onReturnLocal,
  onLogoutRemote,
  onChangeTheme,
  onOpenImport,
  onOpenJava,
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
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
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
    <header className="h-[42px] shrink-0 pl-3.5 pr-2 flex items-center justify-between select-none launcher-titlebar relative z-30">
      {/* Left Branding + Center Draggable Caption Region */}
      <div
        onMouseDown={handleDragMouseDown}
        onDoubleClick={handleDragDoubleClick}
        className="flex-1 min-w-0 h-full flex items-center gap-2.5 pr-3"
      >
        <div className="flex items-center gap-2 shrink-0">
          <ALauncherOutlineMark />
          <span className="font-display text-[13px] font-semibold tracking-tight text-[var(--titlebar-text)]">
            ALauncher
          </span>
          <span className="text-[12px] font-medium text-[var(--titlebar-text-muted)]">1.1.1</span>
        </div>

        {runningCount > 0 && (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono bg-[#22c55e]/20 text-[#86efac] border border-[#22c55e]/35 shrink-0">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4ade80] animate-pulse" />
            {runningCount} live
          </span>
        )}
        {isRemoteSession && (
          <span
            title={remoteHost || 'Connected to friend’s shared ALauncher'}
            className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-400/20 text-amber-100 border border-amber-300/40 shrink-0"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-pulse" />
            Remote Co-Admin
          </span>
        )}
      </div>

      {/* Right Translucent Action Pills + Native-Style Frameless Window Controls */}
      <div className="flex items-center gap-1.5 shrink-0">
        {isRemoteSession && isDesktopApp && onReturnLocal && (
          <button
            type="button"
            onClick={onReturnLocal}
            title="Switch back to your own local ALauncher"
            className="titlebar-pill inline-flex items-center gap-1.5 px-2.5 h-[28px] rounded-lg text-[11.5px] font-semibold cursor-pointer"
          >
            <span>My Local App</span>
          </button>
        )}

        {isDesktopApp && !isRemoteSession && (
          <button
            type="button"
            onClick={onOpenWebBrowser}
            title="Open the connected ALauncher website (http://127.0.0.1:8765) in your browser"
            className="titlebar-pill inline-flex items-center gap-1.5 px-2.5 h-[28px] rounded-lg text-[11.5px] font-semibold cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5 opacity-90" />
            <span className="hidden sm:inline">Open Web</span>
          </button>
        )}

        {!isRemoteSession && (
          <button
            type="button"
            onClick={onOpenImport}
            title="Import an existing Minecraft server folder or ZIP"
            className="titlebar-pill inline-flex items-center gap-1.5 px-2.5 h-[28px] rounded-lg text-[11.5px] font-semibold cursor-pointer"
          >
            <FolderInput className="w-3.5 h-3.5 opacity-90" />
            <span className="hidden sm:inline">Import Server</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenJava}
          title="Manage Java runtimes"
          className={`inline-flex items-center gap-1.5 px-2.5 h-[28px] rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
            javaCount === 0
              ? 'bg-amber-400/20 text-amber-200 border border-amber-300/40 hover:bg-amber-400/30'
              : 'titlebar-pill'
          }`}
        >
          <Coffee className="w-3.5 h-3.5 opacity-90" />
          <span className="hidden sm:inline">
            {javaCount === 0 ? 'Install Java' : `Java (${javaCount})`}
          </span>
        </button>

        {/* Theme Popover Pill */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setThemeOpen((v) => !v)}
            className="titlebar-pill inline-flex items-center gap-1.5 px-2.5 h-[28px] rounded-lg text-[11.5px] font-semibold cursor-pointer"
            title={`Theme: ${currentTheme.name}`}
          >
            <Palette className="w-3.5 h-3.5 opacity-90" />
            <span className="hidden lg:inline">{currentTheme.name}</span>
          </button>

          <AnimatePresence>
            {themeOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.96 }}
                transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                className="absolute right-0 top-full mt-2 w-56 z-50 rounded-xl modal-surface p-1.5 space-y-0.5 shadow-2xl"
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
                      onClick={() => {
                        onChangeTheme(t.id);
                        setThemeOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left transition cursor-pointer ${
                        active
                          ? 'bg-[rgba(var(--accent-rgb),0.15)] text-[var(--text-primary)]'
                          : 'hover:bg-[var(--bg-hover)] text-[var(--text-secondary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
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
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: t.accentHex }}
                      />
                    </button>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Website Mode: Stop Website (or Sign Out if remote) | Desktop Mode: Native-style Minimize / Maximize / Close */}
        {!isDesktopApp ? (
          isRemoteSession && onLogoutRemote ? (
            <button
              type="button"
              onClick={onLogoutRemote}
              title="Sign out of this remote ALauncher session"
              className="titlebar-stop-btn inline-flex items-center gap-1.5 px-2.5 h-[28px] rounded-lg text-[11.5px] font-semibold cursor-pointer ml-0.5"
            >
              <Power className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Disconnect</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onRequestShutdown}
              title="Stop all servers and shut down the ALauncher website"
              className="titlebar-stop-btn inline-flex items-center gap-1.5 px-2.5 h-[28px] rounded-lg text-[11.5px] font-semibold cursor-pointer ml-0.5"
            >
              <Power className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Stop Website</span>
            </button>
          )
        ) : (
          <div className="flex items-center gap-1 ml-2">
            <button
              type="button"
              onClick={onMinimize}
              aria-label="Minimize window"
              title="Minimize"
              className="titlebar-winbtn w-8 h-7 rounded-md flex items-center justify-center cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" strokeWidth={1.65} />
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
              aria-label="Close ALauncher"
              title="Close"
              className="titlebar-winbtn titlebar-winbtn-close w-8 h-7 rounded-md flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" strokeWidth={1.65} />
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
