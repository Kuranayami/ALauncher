from __future__ import annotations

import argparse
import ctypes
import os
import platform
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path
from typing import Any

# Ensure project root is importable when running from source
if not getattr(sys, "frozen", False):
    _ROOT = Path(__file__).resolve().parent.parent
    if str(_ROOT) not in sys.path:
        sys.path.insert(0, str(_ROOT))


MIN_WINDOW_WIDTH = 1024
MIN_WINDOW_HEIGHT = 680


class _RECT(ctypes.Structure):
    _fields_ = [
        ("left", ctypes.c_long),
        ("top", ctypes.c_long),
        ("right", ctypes.c_long),
        ("bottom", ctypes.c_long),
    ]


class _POINT(ctypes.Structure):
    _fields_ = [
        ("x", ctypes.c_long),
        ("y", ctypes.c_long),
    ]


class _MONITORINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_uint),
        ("rcMonitor", _RECT),
        ("rcWork", _RECT),
        ("dwFlags", ctypes.c_uint),
    ]


def _ensure_safe_stdio() -> None:
    """In PyInstaller --noconsole mode on Windows, sys.stdout/stderr can be None; guard against it."""
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")


def _configure_linux_runtime_env() -> None:
    """Apply WebKit2GTK stability flags & bundled CA certs before importing GTK/WebKit on Linux."""
    if platform.system() != "Linux":
        return
    # Avoid blank/invisible WebKit2GTK layers on Xfce, Intel/AMD/NVIDIA & VM GPUs caused by DMA-BUF bugs
    os.environ.setdefault("WEBKIT_DISABLE_DMABUF_RENDERER", "1")
    # Ensure HTTPS requests (Mojang, Paper, Modrinth, GitHub, Adoptium, Cloudflare) have valid CA certs
    try:
        import certifi

        ca_bundle = certifi.where()
        if ca_bundle and Path(ca_bundle).is_file():
            existing_ssl = os.environ.get("SSL_CERT_FILE", "")
            if not existing_ssl or not Path(existing_ssl).is_file():
                os.environ["SSL_CERT_FILE"] = ca_bundle
            existing_req = os.environ.get("REQUESTS_CA_BUNDLE", "")
            if not existing_req or not Path(existing_req).is_file():
                os.environ["REQUESTS_CA_BUNDLE"] = ca_bundle
    except Exception:
        pass


def _enable_windows_dpi_and_app_id() -> None:
    if platform.system() != "Windows":
        return
    try:
        ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID("ALauncher.Desktop.1.0")
    except Exception:
        pass
    try:
        # PROCESS_PER_MONITOR_DPI_AWARE = 2
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


def _configure_win32_sigs() -> Any:
    user32 = ctypes.windll.user32
    user32.MonitorFromWindow.argtypes = [ctypes.c_void_p, ctypes.c_uint]
    user32.MonitorFromWindow.restype = ctypes.c_void_p
    user32.GetMonitorInfoW.argtypes = [ctypes.c_void_p, ctypes.POINTER(_MONITORINFO)]
    user32.GetMonitorInfoW.restype = ctypes.c_int
    user32.GetWindowRect.argtypes = [ctypes.c_void_p, ctypes.POINTER(_RECT)]
    user32.GetWindowRect.restype = ctypes.c_int
    user32.GetCursorPos.argtypes = [ctypes.POINTER(_POINT)]
    user32.GetCursorPos.restype = ctypes.c_int
    user32.SetWindowPos.argtypes = [
        ctypes.c_void_p,
        ctypes.c_void_p,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_uint,
    ]
    user32.SetWindowPos.restype = ctypes.c_int
    user32.SendMessageW.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_ssize_t]
    user32.SendMessageW.restype = ctypes.c_ssize_t
    user32.ReleaseCapture.argtypes = []
    user32.ReleaseCapture.restype = ctypes.c_int
    try:
        user32.GetDpiForWindow.argtypes = [ctypes.c_void_p]
        user32.GetDpiForWindow.restype = ctypes.c_uint
    except Exception:
        pass
    return user32


def _apply_win11_frameless_style(hwnd: int, mode: str = "dark", maximized: bool = False) -> None:
    """Apply Windows 11 rounded corners, immersive dark mode, taskbar minimize support, and subtle border."""
    if platform.system() != "Windows" or not hwnd:
        return
    try:
        # Ensure WS_MINIMIZEBOX (0x00020000) is set so clicking the taskbar icon minimizes/restores cleanly
        user32 = ctypes.windll.user32
        GWL_STYLE = -16
        WS_MINIMIZEBOX = 0x00020000
        style = user32.GetWindowLongW(ctypes.c_void_p(hwnd), GWL_STYLE)
        if style and not (style & WS_MINIMIZEBOX):
            user32.SetWindowLongW(ctypes.c_void_p(hwnd), GWL_STYLE, style | WS_MINIMIZEBOX)
    except Exception:
        pass
    try:
        dwmapi = ctypes.windll.dwmapi
        is_dark = 0 if mode == "light" else 1

        # DWMWA_USE_IMMERSIVE_DARK_MODE = 20
        val_dark = ctypes.c_int(is_dark)
        dwmapi.DwmSetWindowAttribute(
            ctypes.c_void_p(hwnd),
            ctypes.c_int(20),
            ctypes.byref(val_dark),
            ctypes.sizeof(val_dark),
        )

        # DWMWA_WINDOW_CORNER_PREFERENCE = 33
        # DWMWCP_DONOTROUND = 1 (when maximized), DWMWCP_ROUND = 2 (when normal)
        corner_pref = ctypes.c_int(1 if maximized else 2)
        dwmapi.DwmSetWindowAttribute(
            ctypes.c_void_p(hwnd),
            ctypes.c_int(33),
            ctypes.byref(corner_pref),
            ctypes.sizeof(corner_pref),
        )

        # DWMWA_BORDER_COLOR = 34 (COLORREF = 0x00BBGGRR)
        # Subtle obsidian-indigo edge in dark mode (#2e2b4a -> 0x004A2B2E), soft slate in daylight
        # Use DWMWA_COLOR_NONE (0xFFFFFFFE) when maximized so edge-to-edge fits cleanly.
        if maximized:
            border_color = ctypes.c_uint(0xFFFFFFFE)
        else:
            border_color = ctypes.c_uint(0x00DFD2C8 if mode == "light" else 0x004A2B2E)
        dwmapi.DwmSetWindowAttribute(
            ctypes.c_void_p(hwnd),
            ctypes.c_int(34),
            ctypes.byref(border_color),
            ctypes.sizeof(border_color),
        )
    except Exception:
        pass


def _get_window_dpi_scale(hwnd: int) -> float:
    if platform.system() != "Windows" or not hwnd:
        return 1.0
    try:
        user32 = _configure_win32_sigs()
        dpi = int(user32.GetDpiForWindow(ctypes.c_void_p(hwnd)))
        if dpi >= 96:
            return dpi / 96.0
    except Exception:
        pass
    return 1.0


def _get_monitor_work_area(hwnd: int) -> tuple[int, int, int, int] | None:
    """Return (x, y, width, height) of the monitor's usable Work Area (excluding the Windows taskbar)."""
    if platform.system() != "Windows" or not hwnd:
        return None
    try:
        user32 = _configure_win32_sigs()
        MONITOR_DEFAULTTONEAREST = 2
        hmon = user32.MonitorFromWindow(ctypes.c_void_p(hwnd), MONITOR_DEFAULTTONEAREST)
        if not hmon:
            return None
        mi = _MONITORINFO()
        mi.cbSize = ctypes.sizeof(_MONITORINFO)
        if not user32.GetMonitorInfoW(hmon, ctypes.byref(mi)):
            return None
        rc = mi.rcWork
        return (rc.left, rc.top, rc.right - rc.left, rc.bottom - rc.top)
    except Exception:
        return None


def _get_window_rect(hwnd: int) -> tuple[int, int, int, int] | None:
    if platform.system() != "Windows" or not hwnd:
        return None
    try:
        user32 = _configure_win32_sigs()
        rc = _RECT()
        if not user32.GetWindowRect(ctypes.c_void_p(hwnd), ctypes.byref(rc)):
            return None
        return (rc.left, rc.top, rc.right - rc.left, rc.bottom - rc.top)
    except Exception:
        return None


def _get_cursor_pos() -> tuple[int, int] | None:
    if platform.system() != "Windows":
        return None
    try:
        user32 = _configure_win32_sigs()
        pt = _POINT()
        if user32.GetCursorPos(ctypes.byref(pt)):
            return (pt.x, pt.y)
    except Exception:
        pass
    return None


def _set_window_bounds(hwnd: int, x: int, y: int, width: int, height: int) -> None:
    if platform.system() != "Windows" or not hwnd:
        return
    try:
        user32 = _configure_win32_sigs()
        SWP_NOZORDER = 0x0004
        SWP_NOACTIVATE = 0x0010
        user32.SetWindowPos(
            ctypes.c_void_p(hwnd),
            None,
            int(x),
            int(y),
            int(width),
            int(height),
            SWP_NOZORDER | SWP_NOACTIVATE,
        )
    except Exception:
        pass


def _find_window_hwnd(window: Any, title: str) -> int:
    if platform.system() != "Windows":
        return 0
    try:
        native = getattr(window, "native", None)
        if native is not None and hasattr(native, "Handle"):
            return int(native.Handle.ToInt64())
    except Exception:
        pass
    try:
        hwnd = ctypes.windll.user32.FindWindowW(None, title)
        return int(hwnd or 0)
    except Exception:
        return 0


def _apply_win32_window_icon(hwnd: int, ico_path: Path) -> None:
    if platform.system() != "Windows" or not hwnd or not ico_path.exists():
        return
    try:
        IMAGE_ICON = 1
        LR_LOADFROMFILE = 0x00000010
        WM_SETICON = 0x0080
        ICON_SMALL = 0
        ICON_BIG = 1
        user32 = ctypes.windll.user32
        hicon_big = user32.LoadImageW(None, str(ico_path), IMAGE_ICON, 32, 32, LR_LOADFROMFILE)
        hicon_small = user32.LoadImageW(None, str(ico_path), IMAGE_ICON, 16, 16, LR_LOADFROMFILE)
        if hicon_big:
            user32.SendMessageW(ctypes.c_void_p(hwnd), WM_SETICON, ICON_BIG, hicon_big)
        if hicon_small:
            user32.SendMessageW(ctypes.c_void_p(hwnd), WM_SETICON, ICON_SMALL, hicon_small)
    except Exception:
        pass


def _is_backend_healthy(host: str, port: int, timeout: float = 0.6) -> bool:
    url = f"http://{host}:{port}/api/health"
    try:
        req = urllib.request.Request(url, headers={"Host": f"{host}:{port}"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status == 200
    except Exception:
        return False


def _try_show_existing_desktop(host: str, port: int, timeout: float = 1.0) -> bool:
    """If ALauncher.exe is already running hidden in the system tray, ask it to pop back up."""
    url = f"http://{host}:{port}/api/desktop/show"
    try:
        req = urllib.request.Request(
            url,
            data=b"{}",
            method="POST",
            headers={
                "Host": f"{host}:{port}",
                "Content-Type": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status == 200:
                import json

                payload = json.loads(resp.read().decode("utf-8", errors="replace"))
                return bool(payload.get("shown"))
    except Exception:
        pass
    return False


class EmbeddedBackend:
    """Runs ALauncher's FastAPI + Uvicorn server in a background thread when not already running."""

    def __init__(self, host: str = "127.0.0.1", port: int = 8765) -> None:
        self.host = host
        self.port = port
        self.owns_backend = False
        self._server: Any = None
        self._thread: threading.Thread | None = None
        self._startup_error: BaseException | None = None

    def ensure_running(self, timeout: float = 15.0) -> bool:
        # 1. If the user already has the ALauncher website/backend running, connect straight to it!
        if _is_backend_healthy(self.host, self.port, timeout=0.6):
            self.owns_backend = False
            return True

        # 2. Otherwise start the embedded FastAPI backend so BOTH Desktop App & Web URL work live!
        import uvicorn
        from backend.main import app, register_shutdown_hook

        config = uvicorn.Config(
            app=app,
            host=self.host,
            port=self.port,
            log_config=None,
            access_log=False,
        )
        self._server = uvicorn.Server(config)
        # Prevent uvicorn from trying to register OS signals inside a non-main thread
        self._server.install_signal_handlers = lambda: None

        def _trigger_exit() -> None:
            try:
                self._server.should_exit = True
            except Exception:
                pass
            try:
                import webview

                for win in list(webview.windows):
                    win.destroy()
            except Exception:
                pass

        register_shutdown_hook(_trigger_exit)

        def _run() -> None:
            try:
                self._server.run()
            except BaseException as exc:
                self._startup_error = exc

        self._thread = threading.Thread(target=_run, name="alauncher-backend", daemon=True)
        self._thread.start()
        self.owns_backend = True

        deadline = time.time() + timeout
        while time.time() < deadline:
            if self._startup_error is not None:
                raise RuntimeError(f"Failed to start embedded backend: {self._startup_error}")
            if _is_backend_healthy(self.host, self.port, timeout=0.4):
                return True
            time.sleep(0.15)
        raise RuntimeError(f"ALauncher backend did not become ready on http://{self.host}:{self.port} within {timeout}s.")

    def stop(self) -> None:
        if not self.owns_backend or self._server is None:
            return
        try:
            self._server.should_exit = True
        except Exception:
            pass
        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=8.0)


class DesktopBridge:
    """JS <-> Python bridge exposed to the web UI via window.pywebview.api."""

    def __init__(self, base_url: str, owns_backend: bool, title: str, initial_mode: str = "dark") -> None:
        self._base_url = base_url
        self._owns_backend = owns_backend
        self._title = title
        self._mode = initial_mode
        self._window: Any = None
        self._hwnd: int = 0
        self._is_maximized: bool = False
        self._restore_bounds: tuple[int, int, int, int] | None = None
        self._resize_session: dict[str, Any] | None = None
        self._allow_real_close: bool = False
        self._tray_icon: Any = None
        self._tray_balloon_shown: bool = False
        self._on_quit_cb: Any = None

    def attach_window(self, window: Any) -> None:
        self._window = window

    def set_quit_callback(self, cb: Any) -> None:
        self._on_quit_cb = cb

    def _should_close_to_tray(self) -> bool:
        if self._allow_real_close:
            return False
        try:
            from backend.config import load_settings

            return bool(load_settings().get("close_to_tray", True))
        except Exception:
            return True

    def setup_tray(self, ico_path: Path) -> None:
        """Create a native Windows system tray icon (WinForms NotifyIcon) so closing hides to background safely."""
        if platform.system() != "Windows":
            return

        def _init_winforms_tray() -> None:
            if self._tray_icon is not None:
                return
            try:
                import clr

                clr.AddReference("System.Windows.Forms")
                clr.AddReference("System.Drawing")
                from System.Drawing import Icon, SystemIcons
                from System.Windows.Forms import (
                    ContextMenuStrip,
                    MouseButtons,
                    NotifyIcon,
                    ToolStripMenuItem,
                    ToolStripSeparator,
                )

                tray = NotifyIcon()
                try:
                    tray.Icon = Icon(str(ico_path)) if ico_path.exists() else SystemIcons.Application
                except Exception:
                    tray.Icon = SystemIcons.Application
                tray.Text = "ALauncher — Minecraft Server Launcher"

                menu = ContextMenuStrip()

                open_item = ToolStripMenuItem("Open ALauncher")
                open_item.Click += lambda _s, _e: self.show_window()
                menu.Items.Add(open_item)

                web_item = ToolStripMenuItem("Open in Browser (127.0.0.1:8765)")
                web_item.Click += lambda _s, _e: self.open_in_browser()
                menu.Items.Add(web_item)

                menu.Items.Add(ToolStripSeparator())

                quit_item = ToolStripMenuItem("Quit ALauncher (Stop All Servers)")
                quit_item.Click += lambda _s, _e: self.quit_app()
                menu.Items.Add(quit_item)

                tray.ContextMenuStrip = menu

                def _on_mouse_click(_sender: Any, args: Any) -> None:
                    try:
                        if args.Button == MouseButtons.Left:
                            self.show_window()
                    except Exception:
                        self.show_window()

                tray.MouseClick += _on_mouse_click
                tray.DoubleClick += lambda _s, _e: self.show_window()
                tray.Visible = True
                self._tray_icon = tray
            except Exception:
                self._tray_icon = None

        self._run_on_ui_thread(_init_winforms_tray)

    def _dispose_tray(self) -> None:
        tray = self._tray_icon
        if tray is None:
            return
        self._tray_icon = None

        def _cleanup() -> None:
            try:
                tray.Visible = False
                tray.Dispose()
            except Exception:
                pass

        self._run_on_ui_thread(_cleanup)

    def show_window(self) -> bool:
        """Restore and bring ALauncher window back from the system tray / background."""
        if self._window is None:
            return False
        if platform.system() == "Windows":
            def _restore_win() -> None:
                try:
                    import clr

                    clr.AddReference("System.Windows.Forms")
                    from System.Windows.Forms import FormWindowState

                    native = getattr(self._window, "native", None)
                    if native is not None:
                        native.Show()
                        if native.WindowState == FormWindowState.Minimized:
                            native.WindowState = FormWindowState.Normal
                        native.ShowInTaskbar = True
                        native.Activate()
                    else:
                        self._window.show()
                except Exception:
                    try:
                        self._window.show()
                    except Exception:
                        pass
                hwnd = self.refresh_hwnd()
                if hwnd:
                    try:
                        ctypes.windll.user32.ShowWindow(ctypes.c_void_p(hwnd), 9)  # SW_RESTORE
                        ctypes.windll.user32.SetForegroundWindow(ctypes.c_void_p(hwnd))
                    except Exception:
                        pass

            self._run_on_ui_thread(_restore_win)
            return True

        if platform.system() == "Linux":
            def _restore_gtk() -> None:
                try:
                    self._window.show()
                except Exception:
                    pass
                gtk_win = self._get_gtk_window()
                if gtk_win is not None:
                    try:
                        gtk_win.present()
                    except Exception:
                        pass

            self._run_on_gtk_thread(_restore_gtk)
            return True

        try:
            self._window.show()
            return True
        except Exception:
            return False

    def hide_to_tray(self) -> bool:
        """Hide window cleanly into background/system tray without stopping any Minecraft servers or tunnels."""
        if self._window is None:
            return False
        if platform.system() == "Windows":
            def _hide_win() -> None:
                try:
                    native = getattr(self._window, "native", None)
                    if native is not None:
                        native.Hide()
                    else:
                        self._window.hide()
                except Exception:
                    try:
                        self._window.hide()
                    except Exception:
                        pass
                if self._tray_icon is not None and not self._tray_balloon_shown:
                    self._tray_balloon_shown = True
                    try:
                        import clr

                        clr.AddReference("System.Windows.Forms")
                        from System.Windows.Forms import ToolTipIcon

                        self._tray_icon.ShowBalloonTip(
                            4000,
                            "ALauncher is running in the background",
                            "Your Minecraft servers & tunnels stay online. Click this icon to reopen, or right-click to Quit.",
                            ToolTipIcon.Info,
                        )
                    except Exception:
                        pass

            self._run_on_ui_thread(_hide_win)
            return True

        try:
            self._window.hide()
            return True
        except Exception:
            return False

    def quit_app(self) -> bool:
        """Explicitly quit ALauncher completely (used by Tray -> Quit, Settings -> Quit, and Self-Updater)."""
        self._allow_real_close = True
        self._dispose_tray()
        if self._on_quit_cb is not None:
            try:
                self._on_quit_cb()
            except Exception:
                pass
        if self._window is None:
            return False
        try:
            self._window.destroy()
            return True
        except Exception:
            return False

    def refresh_hwnd(self) -> int:
        if not self._hwnd and self._window is not None:
            self._hwnd = _find_window_hwnd(self._window, self._title)
        return self._hwnd

    def _run_on_ui_thread(self, fn: Any) -> bool:
        native = getattr(self._window, "native", None) if self._window is not None else None
        if native is None:
            return False
        try:
            import clr

            clr.AddReference("System")
            from System import Action

            native.BeginInvoke(Action(fn))
            return True
        except Exception:
            try:
                fn()
                return True
            except Exception:
                return False

    def _run_on_gtk_thread(self, fn: Any) -> bool:
        if platform.system() != "Linux":
            return False
        try:
            from gi.repository import GLib

            GLib.idle_add(lambda: (fn(), False)[1])
            return True
        except Exception:
            try:
                fn()
                return True
            except Exception:
                return False

    def _get_gtk_window(self) -> Any:
        if platform.system() != "Linux" or self._window is None:
            return None
        return getattr(self._window, "native", None)

    def _get_gtk_pointer_root(self, gtk_win: Any) -> tuple[int, int] | None:
        try:
            from gi.repository import Gdk

            display = gtk_win.get_display() if gtk_win else Gdk.Display.get_default()
            if display is None:
                return None
            seat = display.get_default_seat()
            pointer = seat.get_pointer() if seat else None
            if pointer is None:
                return None
            _screen, rx, ry = pointer.get_position()
            return (int(rx), int(ry))
        except Exception:
            return None

    def get_mode(self) -> dict[str, Any]:
        return {
            "desktop": True,
            "platform": platform.system().lower(),
            "web_url": self._base_url,
            "local_url": self._base_url,
            "shared_with_website": not self._owns_backend,
            "owns_backend": self._owns_backend,
            "maximized": self._is_maximized,
        }

    def open_remote_url(self, raw_url: str) -> dict[str, Any]:
        """Navigate the desktop app window to a friend's verified https://*.trycloudflare.com share link."""
        from backend.remote_share import validate_friend_invite_url

        safe_url = validate_friend_invite_url(raw_url)
        if self._window is None:
            raise RuntimeError("Desktop window not ready.")
        self._window.load_url(safe_url)
        return {"loaded": safe_url}

    def return_to_local(self) -> bool:
        """Switch the desktop app window back to the user's own local ALauncher backend."""
        if self._window is None:
            return False
        self._window.load_url(f"{self._base_url}/?desktop=1")
        return True

    def open_in_browser(self) -> bool:
        try:
            from backend.security import open_external_url

            open_external_url(self._base_url)
        except Exception:
            webbrowser.open(self._base_url)
        return True

    def pick_folder(self) -> dict[str, Any]:
        """Open a native folder picker directly (GTK3 FileChooserDialog on Linux, avoids PyInstaller zenity bugs)."""
        if platform.system() == "Linux":
            gtk_win = self._get_gtk_window()
            done = threading.Event()
            result: dict[str, Any] = {"path": None, "error": None}

            def _open_gtk_chooser() -> None:
                try:
                    import gi

                    gi.require_version("Gtk", "3.0")
                    from gi.repository import Gtk

                    dialog = Gtk.FileChooserDialog(
                        title="Select your existing Minecraft server folder",
                        parent=gtk_win,
                        action=Gtk.FileChooserAction.SELECT_FOLDER,
                    )
                    dialog.add_buttons(
                        Gtk.STOCK_CANCEL,
                        Gtk.ResponseType.CANCEL,
                        Gtk.STOCK_OPEN,
                        Gtk.ResponseType.OK,
                    )
                    dialog.set_modal(True)
                    dialog.set_keep_above(True)
                    dialog.set_current_folder(str(Path.home()))
                    response = dialog.run()
                    if response == Gtk.ResponseType.OK:
                        chosen = dialog.get_filename()
                        result["path"] = chosen if chosen else None
                    dialog.destroy()
                except Exception as exc:
                    result["error"] = str(exc)
                finally:
                    done.set()

            if self._run_on_gtk_thread(_open_gtk_chooser):
                done.wait(timeout=180.0)
                if not result["error"]:
                    return result

        # Fallback for Windows/macOS or if GTK dialog failed
        try:
            from backend.server_transfer import open_native_folder_dialog

            return {"path": open_native_folder_dialog(), "error": None}
        except Exception as exc:
            return {"path": None, "error": str(exc)}

    def set_titlebar_theme(self, mode: str) -> bool:
        self._mode = "light" if mode == "light" else "dark"
        if platform.system() == "Windows":
            hwnd = self.refresh_hwnd()
            if hwnd:
                _apply_win11_frameless_style(hwnd, self._mode, maximized=self._is_maximized)
                return True
        return False

    def minimize_window(self) -> bool:
        if self._window is None:
            return False
        try:
            self._window.minimize()
            return True
        except Exception:
            return False

    def is_maximized(self) -> bool:
        return self._is_maximized

    def toggle_maximize(self) -> bool:
        """Toggle between normal bounds and maximized (respecting Windows taskbar & Linux Xfce panels)."""
        if self._window is None:
            return self._is_maximized

        if platform.system() == "Linux":
            if not self._is_maximized:
                try:
                    self._window.maximize()
                    self._is_maximized = True
                except Exception:
                    pass
            else:
                try:
                    self._window.restore()
                    self._is_maximized = False
                except Exception:
                    pass
            return self._is_maximized

        hwnd = self.refresh_hwnd()
        if not hwnd:
            if not self._is_maximized:
                try:
                    self._window.maximize()
                    self._is_maximized = True
                except Exception:
                    pass
            else:
                try:
                    self._window.restore()
                    self._is_maximized = False
                except Exception:
                    pass
            return self._is_maximized

        if not self._is_maximized:
            current = _get_window_rect(hwnd)
            work = _get_monitor_work_area(hwnd)
            if current:
                self._restore_bounds = current
            if work:
                wx, wy, ww, wh = work
                _apply_win11_frameless_style(hwnd, self._mode, maximized=True)
                _set_window_bounds(hwnd, wx, wy, ww, wh)
                self._is_maximized = True
            else:
                try:
                    self._window.maximize()
                    self._is_maximized = True
                except Exception:
                    pass
        else:
            _apply_win11_frameless_style(hwnd, self._mode, maximized=False)
            if self._restore_bounds:
                rx, ry, rw, rh = self._restore_bounds
                _set_window_bounds(hwnd, rx, ry, rw, rh)
            else:
                try:
                    self._window.restore()
                except Exception:
                    pass
            self._is_maximized = False

        return self._is_maximized

    def start_drag(self, rel_x: float = 0.5) -> bool:
        """Initiate smooth native caption dragging on Windows (Win32) and Linux (GTK3 / Xfwm4)."""
        if platform.system() == "Linux":
            gtk_win = self._get_gtk_window()
            if gtk_win is None:
                return False
            was_maximized = self._is_maximized

            def _gtk_drag() -> None:
                try:
                    from gi.repository import Gdk

                    if self._is_maximized:
                        gtk_win.unmaximize()
                        self._is_maximized = False
                    pos = self._get_gtk_pointer_root(gtk_win)
                    if pos is None:
                        return
                    rx, ry = pos
                    gtk_win.begin_move_drag(1, rx, ry, Gdk.CURRENT_TIME)
                except Exception:
                    pass

            self._run_on_gtk_thread(_gtk_drag)
            return was_maximized

        hwnd = self.refresh_hwnd()
        if not hwnd or platform.system() != "Windows":
            return False

        was_maximized = self._is_maximized
        if was_maximized:
            cursor = _get_cursor_pos()
            bounds = self._restore_bounds
            _apply_win11_frameless_style(hwnd, self._mode, maximized=False)
            self._is_maximized = False
            if cursor and bounds:
                _, _, rw, rh = bounds
                clamped_rel = max(0.1, min(0.9, float(rel_x)))
                nx = int(cursor[0] - rw * clamped_rel)
                ny = int(cursor[1] - 20)
                _set_window_bounds(hwnd, nx, ny, rw, rh)

        def _native_drag() -> None:
            try:
                user32 = _configure_win32_sigs()
                WM_NCLBUTTONDOWN = 0x00A1
                HTCAPTION = 2
                user32.ReleaseCapture()
                user32.SendMessageW(ctypes.c_void_p(hwnd), WM_NCLBUTTONDOWN, HTCAPTION, 0)
            except Exception:
                pass

        self._run_on_ui_thread(_native_drag)
        return was_maximized

    def begin_resize(self, edge: str) -> bool:
        """Start edge/corner resizing on Windows (physical coords) or Linux (native GTK3)."""
        if self._is_maximized:
            return False

        if platform.system() == "Linux":
            gtk_win = self._get_gtk_window()
            if gtk_win is None:
                return False

            def _gtk_resize() -> None:
                try:
                    from gi.repository import Gdk

                    edge_map = {
                        "n": Gdk.WindowEdge.NORTH,
                        "s": Gdk.WindowEdge.SOUTH,
                        "w": Gdk.WindowEdge.WEST,
                        "e": Gdk.WindowEdge.EAST,
                        "nw": Gdk.WindowEdge.NORTH_WEST,
                        "ne": Gdk.WindowEdge.NORTH_EAST,
                        "sw": Gdk.WindowEdge.SOUTH_WEST,
                        "se": Gdk.WindowEdge.SOUTH_EAST,
                    }
                    gdk_edge = edge_map.get(edge)
                    pos = self._get_gtk_pointer_root(gtk_win)
                    if gdk_edge is not None and pos is not None:
                        gtk_win.begin_resize_drag(gdk_edge, 1, pos[0], pos[1], Gdk.CURRENT_TIME)
                except Exception:
                    pass

            return self._run_on_gtk_thread(_gtk_resize)

        if platform.system() != "Windows":
            return False
        hwnd = self.refresh_hwnd()
        if not hwnd:
            return False
        rect = _get_window_rect(hwnd)
        cursor = _get_cursor_pos()
        if not rect or not cursor:
            return False
        scale = _get_window_dpi_scale(hwnd)
        self._resize_session = {
            "edge": edge,
            "rect": rect,
            "cursor": cursor,
            "min_w": int(round(MIN_WINDOW_WIDTH * scale)),
            "min_h": int(round(MIN_WINDOW_HEIGHT * scale)),
        }
        return True

    def step_resize(self) -> bool:
        sess = self._resize_session
        if not sess or self._is_maximized:
            return False
        hwnd = self.refresh_hwnd()
        cursor = _get_cursor_pos()
        if not hwnd or not cursor:
            return False

        x, y, w, h = sess["rect"]
        sx, sy = sess["cursor"]
        dx = cursor[0] - sx
        dy = cursor[1] - sy
        edge = sess["edge"]
        min_w = sess["min_w"]
        min_h = sess["min_h"]

        nx, ny, nw, nh = x, y, w, h
        if "e" in edge:
            nw = max(min_w, w + dx)
        if "s" in edge:
            nh = max(min_h, h + dy)
        if "w" in edge:
            nw = max(min_w, w - dx)
            nx = x + (w - nw)
        if "n" in edge:
            nh = max(min_h, h - dy)
            ny = y + (h - nh)

        _set_window_bounds(hwnd, nx, ny, nw, nh)
        return True

    def end_resize(self) -> bool:
        self._resize_session = None
        return True

    def close_window(self) -> bool:
        if self._window is None:
            return False
        if self._should_close_to_tray():
            return self.hide_to_tray()
        return self.quit_app()


def _resolve_icon_path() -> Path:
    from backend.config import BUNDLE_DIR

    icon_name = "ALauncher.ico" if platform.system() == "Windows" else "icon.png"
    for candidate in (
        BUNDLE_DIR / "desktop" / icon_name,
        Path(__file__).resolve().parent / icon_name,
    ):
        if candidate.exists():
            return candidate
    return Path(__file__).resolve().parent / icon_name


def _run_smoke_test(host: str, port: int) -> int:
    backend = EmbeddedBackend(host=host, port=port)
    try:
        backend.ensure_running(timeout=15.0)
        from backend.config import DATA_DIR, FRONTEND_DIST_DIR, IS_FROZEN

        base = f"http://{host}:{port}"
        for path in ("/api/health", "/api/system/info", "/"):
            req = urllib.request.Request(f"{base}{path}", headers={"Host": f"{host}:{port}"})
            with urllib.request.urlopen(req, timeout=5.0) as resp:
                assert resp.status == 200, f"{path} returned {resp.status}"
                body = resp.read().decode("utf-8", errors="replace")
                assert "ALauncher" in body, f"{path} missing ALauncher content"

        print(
            f"DESKTOP_SMOKE_OK frozen={IS_FROZEN} owns_backend={backend.owns_backend} "
            f"data_dir={DATA_DIR} dist_exists={FRONTEND_DIST_DIR.exists()}"
        )
        return 0
    finally:
        backend.stop()


def main() -> int:
    _ensure_safe_stdio()
    _configure_linux_runtime_env()
    parser = argparse.ArgumentParser(description="ALauncher Desktop Application (Windows & Linux)")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Local port (default: 8765)")
    parser.add_argument("--data-dir", default="", help="Override ALauncher data directory")
    parser.add_argument(
        "--web",
        action="store_true",
        help="Run silently in the background without opening a desktop window and open the local website in your browser",
    )
    parser.add_argument(
        "--smoke-test",
        action="store_true",
        help="Verify embedded/shared backend and frontend bundle without opening GUI window",
    )
    args = parser.parse_args()

    if args.data_dir:
        os.environ["ALAUNCHER_DATA_DIR"] = args.data_dir

    if args.smoke_test:
        return _run_smoke_test(args.host, args.port)

    if args.web:
        base_url = f"http://{args.host}:{args.port}"
        if _is_backend_healthy(args.host, args.port, timeout=0.6):
            webbrowser.open(base_url)
            return 0
        backend = EmbeddedBackend(host=args.host, port=args.port)
        backend.ensure_running(timeout=15.0)
        webbrowser.open(base_url)
        try:
            while backend._thread and backend._thread.is_alive():
                time.sleep(0.5)
        except KeyboardInterrupt:
            pass
        finally:
            backend.stop()
        return 0

    _enable_windows_dpi_and_app_id()

    # If ALauncher Desktop is already running in the background tray, restore its window instead of opening a duplicate!
    if _is_backend_healthy(args.host, args.port, timeout=0.6):
        if _try_show_existing_desktop(args.host, args.port, timeout=1.0):
            return 0

    backend = EmbeddedBackend(host=args.host, port=args.port)
    backend.ensure_running(timeout=15.0)

    from backend.config import DATA_DIR, ensure_dirs, load_settings
    from backend.main import register_show_window_hook, register_shutdown_hook

    ensure_dirs()
    settings = load_settings()
    initial_mode = "light" if settings.get("theme") == "daylight" else "dark"

    import webview

    webview.settings["ALLOW_DOWNLOADS"] = True
    webview.settings["OPEN_EXTERNAL_LINKS_IN_BROWSER"] = True
    webview.settings["SHOW_DEFAULT_MENUS"] = False

    base_url = f"http://{args.host}:{args.port}"
    window_title = "ALauncher — Minecraft Server Launcher"
    bridge = DesktopBridge(
        base_url=base_url,
        owns_backend=backend.owns_backend,
        title=window_title,
        initial_mode=initial_mode,
    )
    ico_path = _resolve_icon_path()

    window = webview.create_window(
        title=window_title,
        url=f"{base_url}/?desktop=1",
        js_api=bridge,
        width=1380,
        height=860,
        min_size=(MIN_WINDOW_WIDTH, MIN_WINDOW_HEIGHT),
        resizable=True,
        frameless=True,
        easy_drag=False,
        shadow=True,
        background_color="#08080c" if initial_mode == "dark" else "#e9ecf3",
        text_select=True,
    )
    bridge.attach_window(window)

    def _on_quit_backend() -> None:
        try:
            if backend._server is not None:
                backend._server.should_exit = True
        except Exception:
            pass

    bridge.set_quit_callback(_on_quit_backend)

    # Register show-window & real-shutdown hooks so relaunching EXE restores from tray
    # and self-updater / explicit Quit always exit cleanly (never intercepted by tray!)
    register_show_window_hook(bridge.show_window)
    register_shutdown_hook(bridge.quit_app)

    def _on_closing() -> bool | None:
        if bridge._should_close_to_tray():
            bridge.hide_to_tray()
            return False
        bridge._dispose_tray()
        return True

    window.events.closing += _on_closing

    def _on_shown() -> None:
        if platform.system() == "Windows":
            hwnd = bridge.refresh_hwnd()
            if hwnd:
                _apply_win11_frameless_style(hwnd, initial_mode, maximized=False)
                _apply_win32_window_icon(hwnd, ico_path)
            bridge.setup_tray(ico_path)

    window.events.shown += _on_shown

    cache_dir = DATA_DIR / "webview_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)

    try:
        sys_name = platform.system()
        gui_backend = "edgechromium" if sys_name == "Windows" else ("gtk" if sys_name == "Linux" else None)
        webview.start(
            gui=gui_backend,
            debug=False,
            private_mode=False,
            storage_path=str(cache_dir),
            icon=str(ico_path) if ico_path.exists() else None,
        )
    finally:
        bridge._dispose_tray()
        backend.stop()

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
