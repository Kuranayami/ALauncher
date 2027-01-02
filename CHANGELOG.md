# Changelog

All notable changes to **ALauncher** are documented in this file.

## [v1.3.4] — Global Live Public Server Directory Built-In

### Added
- **Global Public Server Directory Enabled Out of the Box**:
  - Connected ALauncher by default to the live Cloudflare Edge directory (`https://alauncher-public-directory.kuralauncher.workers.dev`) so every ALauncher user worldwide — and [kuralauncher.ai.studio](https://kuralauncher.ai.studio/) — shares the same live **Public Servers** list automatically without any manual configuration.
  - Existing installations seamlessly upgrade from Local Showcase Mode to the live Global Directory on update.

## [v1.3.3] — Tailscale App Auto-Open, Centered Modal Width Fix & Progress Bar Polish

### Fixed
- **Installed Tailscale App Auto-Open (`tailscale-ipn.exe`)**:
  - ALauncher now detects when Tailscale is already installed on Windows (`tailscale-ipn.exe`) and launches the app directly to reconnect existing accounts without opening an unnecessary browser sign-in page; it only downloads & installs Tailscale in the background when Tailscale is not installed.
- **Centered Modal Dialog Width**:
  - Fixed a CSS specificity override on `dialog.alauncher-dialog` that caused modals (`Connect via Tailscale`, `Go Public`, `Software Update`, etc.) to stretch across the full screen width instead of staying neatly centered (`544px`–`704px`).
- **Task & Updater Progress Bar Percentage**:
  - Fixed `0–1` vs `0–100` progress scaling in `tailscale_manager.py`, `app_updater.py`, and `AppUpdateModal.tsx` so progress bars smoothly fill from `5%` to `100%` instead of stalling at `1%`.

## [v1.3.2] — Run in Background (System Tray) & Windows Self-Updater Fix

### Added
- **Run in Background on Close (Native System Tray)**:
  - Clicking **`X`** (or pressing `Alt+F4`) now hides ALauncher cleanly to your Windows System Tray instead of killing your running Minecraft servers and tunnels!
  - Left-click the tray icon — or double-click `ALauncher.exe` again — to instantly bring the window back without spawning a duplicate.
  - Right-click the tray icon to **Open ALauncher**, **Open in Browser (`127.0.0.1:8765`)**, or **Quit ALauncher (Stop All Servers)**.
  - Configurable in **Settings → Run in background when closing window (System Tray)** (enabled by default, with a **Quit ALauncher Completely** button).

### Fixed
- **Windows `ALauncher.exe` Self-Updater Swap & Auto-Relaunch**:
  - Removed the conflicting `DETACHED_PROCESS` flag when spawning hidden `powershell.exe` (combining `CREATE_NO_WINDOW` with `DETACHED_PROCESS` caused Windows to exit `powershell.exe` before running `apply-update.ps1`).
  - Updated `apply-update.ps1` to wait for **both** the PyInstaller Python child process and the PyInstaller bootloader parent process (plus any process holding `ALauncher.exe`), retry up to 30 times against OneDrive / Defender transient file locks, verify the copied file size before cleanup, write diagnostics to `data/updates/last-update.log`, and relaunch automatically.
  - Added a live automated Windows PowerShell swap regression test in `tests/test_app_updater.py`.

## [v1.3.1] — 1-Click Tailscale Auto-Setup, Tailscale Public Servers & SKlauncher Auto-Join

### Added
- **1-Click Tailscale Auto-Setup & Auto-Fill (`Multiplayer → Tailscale`)**:
  - Automatically scans your PC for Tailscale; clicking **`Auto-Setup Tailscale`** / **`Auto-Setup & Sign In`** downloads and installs the official client if missing, launches one-time browser sign-in, polls live until connected, and automatically enables Tailscale & saves your full `.ts.net` MagicDNS domain to your servers.
  - Added **`Get Share Link`** (opens your exact machine page in Tailscale Admin) and **`Paste & Save`** (plus automatic clipboard capture on return / paste) to save reusable share links in seconds.
- **Publish Public Servers via playit.gg, Tailscale, OR Both**:
  - Toggling a server to **Public** now supports **playit.gg**, **Tailscale (`.ts.net` + Reusable Share Link)**, or **both side by side** in both the local directory and the Cloudflare Worker (`directory-worker/`).
- **End-to-End Tailscale Join → Accept Invite → SKlauncher + Mods + Copy-Paste Flow**:
  - Players clicking **Connect / Join via Tailscale** get 1-click Tailscale auto-setup if missing, jump straight to the owner's reusable share link on `login.tailscale.com` to accept once set up, and on subsequent joins go straight into **SKlauncher 4.0** (auto-creating a dedicated instance, downloading required client mods & resource pack, and showing copy-paste instructions with the full `.ts.net:port` address).

## [v1.3.0] — Per-Server playit.gg + Tailscale Dual Connection & 1-Click Self-Updater

### Added
- **1-Click In-App Self-Updater (`TopBar Update` button + `Settings → Software Updates`)**:
  - Automatically checks official GitHub Releases (`Kuranayami/ALauncher`) on startup and highlights an emerald **`Update vX.Y.Z`** button whenever a newer release is available.
  - Supports **Windows Desktop (`ALauncher.exe`)** (SHA-256 + `MZ` PE header verification, graceful server shutdown, clean hidden swap & automatic relaunch preserving `data/`), **Linux Bundle (`ALauncher-Linux-x64.tar.gz`)**, and **Local Website (`git` checkout)** modes.
  - Blocked for remote co-admin links so remote friends cannot restart or overwrite the host's software.
- **Per-Server Connection Methods (`playit.gg` + Optional `Tailscale`)**:
  - Server owners can independently toggle **playit.gg** (default public tunnel) and **Tailscale** (optional direct peer connection for trusted players) on every created or imported server — playit.gg only, Tailscale only, or both side by side against the same Minecraft ports (TCP `25565` + UDP `19132` for Bedrock crossplay) while keeping `127.0.0.1:8765` strictly local.
  - Added the **`Tailscale (Optional)`** tab inside **Multiplayer (Play with Friends)** with the 3-step setup flow, owner security checklist, Tailscale privacy & NAT/DERP notices, and redacted Tunnel Activity Log (reusable invite links are never logged).
  - Added a **guided 5-step first-time Tailscale Join Wizard** (consent & IP/identity warning → automatic Windows client install with UAC notice → one-time browser sign-in → auto-copy & open reusable share link → confirm full `.ts.net` MagicDNS domain), turning future joins into 1 click.

### Fixed
- Added `Cache-Control: no-cache` on `index.html` so browsers immediately load the latest UI bundle after every update.

## [v1.2.0] — Control Studio Redesign, Public Server Dashboard & SKlauncher 4.0 Auto-Join

### Added
- **Original Control Studio Redesign & Emerald Slate Theme**: Brand-new 2-pane collapsible labeled navigation sidebar, full-width workspace, clean architectural TopBar, Bento Dashboard, horizontal Discover filter bar, WCAG AA contrast across all 5 themes, native HTML `<dialog>` modals, slashed zeros in monospace, `svh` full-screen sizing, hue-tinted layered shadows, and perceptual `oklab` eased gradients.
- **Public / Private Server Dashboard (`Public Servers` tab)**:
  - Toggle any server between **Private** and **Public** (prompts to start/open **playit.gg** first so hosts never expose their home IP).
  - Includes a ready-to-deploy **Cloudflare Worker Public Directory** (`directory-worker/`) with CORS enabled so both ALauncher users and [kuralauncher.ai.studio](https://kuralauncher.ai.studio/) share the live public server list.
- **SKlauncher 4.0 Auto-Join Connector + Manual Address Copy**:
  - Automatically detects SKlauncher 4.0 on Windows & Linux, creates/updates an isolated server instance, downloads verified client mods & resource pack, writes Minecraft's NBT `servers.dat` with the live playit.gg address, registers `instances.json` (with `.bak` backup), and launches SKlauncher.
  - Includes a dedicated **"Don't have SKlauncher? Copy Minecraft Server Address"** fallback button + `.mrpack` download for Modrinth App / Prism Launcher users.
- **Legal, Privacy & Disclaimers (`Legal & About` + `PRIVACY.md`)**: Local-first privacy policy, strictly-necessary storage/cookie notice, Mojang/Microsoft non-affiliation disclaimer, accessibility statement, and links to [kuralauncher.ai.studio](https://kuralauncher.ai.studio/).
- **Proprietary License (All Rights Reserved)**: Replaced MIT license with Kuranayami's All Rights Reserved license protecting ALauncher from unauthorized copying or republishing.

## [v1.1.2] — Friend Client Pack (`.mrpack`) & Server Resource Pack Auto-Prompt

### Added
- **1-Click Export Friend Client Pack (`.mrpack`)** in **Mods / Plugins** (`Friend Client Pack` button):
  - Scans enabled server mods & plugins via Modrinth SHA-1 hashes + companion plugin matching (`Simple Voice Chat`, `Emotecraft`, `Plasmo Voice`, `Figura`, `Distant Horizons`, `Vivecraft`), skips server-only plugins (`Geyser`, `floodgate`, `AxtonsEmotes`, etc.), resolves matching **Fabric / NeoForge / Forge** client builds for your MC version, and exports a standard **`.mrpack`** archive + copyable **Mod List** ready for Modrinth App, Prism Launcher, or SKlauncher.
- **Server Resource Pack (Auto-Download on Join)** in **Files & Worlds → Worlds & Datapacks**:
  - Validates public `https://` resource pack `.zip` URLs (per-redirect SSRF protection + 250 MB cap), inspects `pack.mcmeta`, computes exact **`resource-pack-sha1`**, and saves `resource-pack`, `resource-pack-sha1`, `require-resource-pack`, and `resource-pack-prompt` directly into `server.properties`.

## [v1.1.1] — Paper 26.x / Bedrock Player Monitoring Fix & Built-In Commands

### Added
- **Built-In Server & Player Commands** in **Players** & **Console** tabs:
  - Per-player 1-click **Creative / Survival / Spectator / Adventure**, **Heal**, inline **TP** (to another online player or `x y z`), inline **Give** (preset items + count), **Kill**, **OP**, **Kick**, and **Ban**, plus a **Bedrock** badge for Floodgate players and a **`Sync (/list)`** button.
  - Full **Built-In Server & Player Commands** panel supporting `@a`, `@p`, any online player, or custom username (Gamemodes, **Heal & Feed**, **Speed + Night Vision**, **Clear Inv**, **Kill**, **TP**, **Give Item**, and **World controls**: Day/Night, Weather, Difficulty, Keep Inventory ON/OFF, Save All).
  - Expanded **Live Console** quick bar with **`Run:`** 1-click commands and **`Fill:`** command templates (`/gamemode creative …`, `/tp …`, `/kill …`, `/give …`, `/op …`).

### Fixed
- **Player Monitoring on Paper 26.x & GeyserMC / Floodgate**: Stripped ANSI escape codes (`\x1b[...]`) and Minecraft `§` codes from server stdout, added support for Paper 26.x `System chat:` join/leave lines, Floodgate `.BedrockName` usernames, IPv4 + bracketed IPv6 entity logins, and live `/list` player sync.
- **UTF-8 BOM Resilience**: Read `config.json` and `servers.json` with `utf-8-sig` so Windows BOM files never load empty.

## [v1.1.0] — Remote Co-Admin (Cloudflare Quick Tunnel) & Linux Fixes

### Added
- **Worlds & Datapacks in Content Hub + `+ Worlds / Datapacks` Button**: Browse and 1-click install **Datapacks** & **Worlds** directly inside **Content Hub** (Modrinth datapacks & world-gen packs with zero API key + CurseForge datapacks & adventure/survival worlds), and jump straight there from the server header **`+ Worlds / Datapacks`** pill or **`Browse Worlds` / `Browse Datapacks`** buttons inside **Files & Worlds**.
- **Custom Theme-Aware Dropdowns (`CustomSelect`)**: Replaced all 15 native `<select>` elements with a portal-rendered, keyboard-accessible dropdown styled to match every theme (prevents WebKit2GTK cream `□□□□` popup menus on Linux).
- **Share Control (Cloudflare Quick Tunnel)** inside **Play with Friends**: Host can install the SHA-256 verified official `cloudflared` binary in 1 click and generate an encrypted, temporary **`https://*.trycloudflare.com`** invite link (no Cloudflare account or port forwarding required).
- **Friend Remote Access (Browser or Desktop App)**: Friends can paste a host's invite link directly into **Open a Friend's Shared ALauncher** to manage the server inside their own desktop app (`ALauncher.exe` / Linux app) or browser, with a dedicated `RemoteAuthGate`, `Remote Co-Admin` title bar pill, and 1-click **My Local App** / **Disconnect** switch.
- **Hardened Remote Security & Safe Co-Admin Mode**: Opt-in (OFF by default on startup), constant-time secret invite token validation (`hmac.compare_digest`), IP rate-limiting (10 failed attempts / 5 min), `HttpOnly; Secure; SameSite=Lax` session cookie (`alauncher_remote_session`, 12h TTL), `?invite=` query-string stripping via `302` redirect, proxy header anti-spoofing (`CF-Connecting-IP` / `CF-Ray` / `X-Forwarded-For`), strict remote Origin/WebSocket CSRF checks, host-only endpoint blocking (shutdown, settings/secrets, local folder pickers/imports, playit reset/login, remote link management), and **Safe Co-Admin Mode** (ON by default, blocking deletes, world resets, and backup restores/deletes).
- **Live Session Control**: Connected Friends list, **Rotate Link** (instant token regeneration + disconnect all friends), and automatic tunnel shutdown on app/server exit.

### Fixed (Linux / Xfce / WebKit2GTK)
- **Blank / Invisible Text & `□□□□` Tofu Boxes**: Removed `ui-monospace` from CSS and added crisp native Linux system font stacks (`DejaVu Sans` / `Liberation Sans` / `Noto Sans` & `DejaVu Sans Mono` / `Liberation Mono` / `Noto Sans Mono`) when running on Linux, plus `WEBKIT_DISABLE_DMABUF_RENDERER=1` before GTK/WebKit2 initialization.
- **Import Server `Browse` Folder Picker on Linux**: Added native in-process GTK 3 `Gtk.FileChooserDialog` (`DesktopBridge.pick_folder()`) inside the Linux desktop app, scrubbed PyInstaller's `LD_LIBRARY_PATH` (`clean_subprocess_env()`) for `zenity`, `kdialog`, `yad`, `xdg-open`, `java`, `playitd`, and `cloudflared`, and added helpful fallback errors if no Linux picker tool is installed.
- **Linux PyInstaller TLS Certificates & Java Discovery**: Bundled `certifi` CA certificates in `ALauncher.spec` (sets `SSL_CERT_FILE`/`REQUESTS_CA_BUNDLE` if needed on minimal Linux distros), added `gi.repository.GdkPixbuf` hidden import, and expanded Linux Java discovery (`/usr/lib64/jvm`, `/opt`, SDKMAN, `~/.local/share/jdk`).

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
