# Changelog

All notable changes to **ALauncher** are documented in this file.

## [v1.0.2] — Native Linux (Xfce / GTK / WebKit2) Desktop App

### Added
- **Downloadable Linux x64 Desktop App (`ALauncher-Linux-x64.tar.gz`)**: Standalone native Linux binary powered by `pywebview` + GTK 3 / WebKit2GTK with frameless custom title bar, native GTK/Xfwm4 window dragging, edge resizing, and maximize/restore support tailored for **Xfce** (and GNOME/KDE/Cinnamon).
- **Xfce Applications Menu Shortcut (`install-desktop-shortcut.sh`)**: 1-command installer that adds **ALauncher** with its icon to your Linux Applications menu (`~/.local/share/applications/alauncher.desktop`).
- **Automated Linux GitHub Actions Release Build (`build-linux.yml`)**: Compiles, smoke-tests, and attaches `ALauncher-Linux-x64.tar.gz` alongside `ALauncher.exe` on every release.
- **Local Linux Builder (`build-linux.sh`) & LF Line Endings (`.gitattributes`)**: Prevents CRLF script issues on Linux checkouts.

## [v1.0.1] — Content Hub Pagination & Properties/Console Stability Fix

### Added
- **Content Hub "Load More" Pagination**: Load additional pages (`+24` at a time) across **Modpacks**, **Mods**, and **Plugins** on both Modrinth and CurseForge (Grid & List views), with live item counters, deduplication, stale-request cancellation, `raw_count` backend support, and a **Back to top** button.

### Fixed
- **Properties Tab Scroll Jump & Unsaved Edit Reset**: Background 4-second server polling no longer reloads `server.properties`, jumps the scroll position, or resets unsaved toggles and RAM sliders (`loadedServerIdRef`).
- **Live Console WebSocket Stability**: Stabilized the status callback reference (`onStatusUpdateRef`) in `ConsoleTab` so live console WebSockets no longer disconnect and reconnect every 4 seconds during background polling.
- **Theme Accent Consistency**: Replaced hardcoded green sliders, tab underlines, and dark-only cards in `PropertiesTab`, `PlayersTab`, and `BackupsTab` with theme CSS variables across all 5 themes, and synced `MotdIconDesigner` icon state on server switches.

## [v1.0.0] — Initial Public Release

### Highlights
- **Native Windows 11 Desktop App (`ALauncher.exe`) + Connected Local Website**: Frameless custom glowing title bar with Windows 11 rounded corners, native dragging/resizing, taskbar-safe maximize, and 100% live data sync with `http://127.0.0.1:8765`.
- **Silent Windowless Launch**: Both `ALauncher.exe` and `start-alauncher.bat` (`pythonw.exe`) run completely without persistent terminal windows; stop everything cleanly via the **Stop Website** button or window close.
- **Multi-Engine Provisioning + Java & Bedrock Crossplay**: Vanilla, Fabric, Forge, NeoForge, Paper, and 1-click **Crossplay** (SHA-256 verified **GeyserMC + Floodgate** on Bedrock UDP `19132`).
- **5-Layer Modpack & Mod Client-Side Filter**: Hides client-only mods and modpacks in Content Hub and Home, pre-verifies `.mrpack` / CurseForge mods via Modrinth SHA-1 & CurseForge tags before downloading, skips client shaders/resourcepacks, and inspects Fabric/Forge/NeoForge manifests, dependencies, and client-only mixins so modpack servers boot without client-mod crashes.
- **Built-in Play with Friends (`playit.gg`)**: 1-click download and SHA-256 verification of the official `playitd` daemon, guided browser claim pairing, live `.joinmc.link` copy chips, and Bedrock UDP support with zero router port forwarding.
- **Full Server Management Suite**: Live WebSocket Console, Smart Crash Analyzer with 1-click fixes, Automation Scheduler (crash auto-restart with loop guard, scheduled backups & restarts), 1-click Mod & Engine Updater, safe Config File Editor, Worlds & Datapacks manager, MOTD Designer + 64×64 `server-icon.png` uploader, Import/Export existing servers, Discord Webhook alerts, Portable Adoptium Java installer, and 5 built-in themes.
- **Localhost-Hardened Security**: Loopback Host/Origin/WebSocket guards, HTTPS + domain allowlists, SHA-256/SHA-512/SHA-1 verification, Zip-Slip & decompression bomb limits, protected OS folder checks, and masked API/webhook secrets.
