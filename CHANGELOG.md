# Changelog

All notable changes to **ALauncher** are documented in this file.

## [v1.0.0] — Initial Public Release

### Highlights
- **Native Windows 11 Desktop App (`ALauncher.exe`) + Connected Local Website**: Frameless custom glowing title bar with Windows 11 rounded corners, native dragging/resizing, taskbar-safe maximize, and 100% live data sync with `http://127.0.0.1:8765`.
- **Silent Windowless Launch**: Both `ALauncher.exe` and `start-alauncher.bat` (`pythonw.exe`) run completely without persistent terminal windows; stop everything cleanly via the **Stop Website** button or window close.
- **Multi-Engine Provisioning + Java & Bedrock Crossplay**: Vanilla, Fabric, Forge, NeoForge, Paper, and 1-click **Crossplay** (SHA-256 verified **GeyserMC + Floodgate** on Bedrock UDP `19132`).
- **5-Layer Modpack & Mod Client-Side Filter**: Hides client-only mods and modpacks in Content Hub and Home, pre-verifies `.mrpack` / CurseForge mods via Modrinth SHA-1 & CurseForge tags before downloading, skips client shaders/resourcepacks, and inspects Fabric/Forge/NeoForge manifests, dependencies, and client-only mixins so modpack servers boot without client-mod crashes.
- **Built-in Play with Friends (`playit.gg`)**: 1-click download and SHA-256 verification of the official `playitd` daemon, guided browser claim pairing, live `.joinmc.link` copy chips, and Bedrock UDP support with zero router port forwarding.
- **Full Server Management Suite**: Live WebSocket Console, Smart Crash Analyzer with 1-click fixes, Automation Scheduler (crash auto-restart with loop guard, scheduled backups & restarts), 1-click Mod & Engine Updater, safe Config File Editor, Worlds & Datapacks manager, MOTD Designer + 64×64 `server-icon.png` uploader, Import/Export existing servers, Discord Webhook alerts, Portable Adoptium Java installer, and 5 built-in themes.
- **Localhost-Hardened Security**: Loopback Host/Origin/WebSocket guards, HTTPS + domain allowlists, SHA-256/SHA-512/SHA-1 verification, Zip-Slip & decompression bomb limits, protected OS folder checks, and masked API/webhook secrets.
