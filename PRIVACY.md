# Privacy & Local Storage Policy — ALauncher

**Official Website:** [https://kuralauncher.ai.studio/](https://kuralauncher.ai.studio/)  
**Source Repository:** [https://github.com/Kuranayami/ALauncher](https://github.com/Kuranayami/ALauncher)

## 1. Local-First Design (Zero Telemetry)
ALauncher runs entirely on your own device (`127.0.0.1`). It does **not** require an account, does **not** include analytics or advertising trackers, and does **not** transmit personal data, usage metrics, or crash reports to the developer.

## 2. Only Necessary Local Data
All Minecraft server files, worlds, mods, logs, and optional user-provided credentials (such as a CurseForge API key or Discord webhook URL) are stored strictly on your local disk inside the `data/` directory. Saved secrets are never echoed back in plaintext over HTTP.

## 3. Cookies & Browser Storage
ALauncher uses **no** tracking, advertising, or third-party cookies. Only strictly necessary local browser storage is used:
- `localStorage` (`alauncher_theme`, `alauncher_sidebar_collapsed`): saves your chosen visual theme and sidebar collapse state on this device.
- `alauncher_remote_session` (`HttpOnly; Secure; SameSite=Lax` cookie): created **only** if you explicitly enable and sign into an opt-in Remote Co-Admin Cloudflare Quick Tunnel session.

## 4. Optional Third-Party Services
Network connections are initiated only when you explicitly request an action that talks to an external provider:
- **Mojang / Piston Meta** — Minecraft version metadata & official Vanilla server JAR downloads.
- **Fabric, Forge, NeoForge, PaperMC** — server loader downloads and version metadata.
- **Eclipse Adoptium (Temurin)** — optional portable Java runtime downloads (SHA-256 verified).
- **GeyserMC** — optional Geyser & Floodgate downloads for Java + Bedrock Crossplay.
- **Modrinth & CurseForge** — browsing and downloading modpacks, mods, plugins, datapacks, and worlds.
- **playit.gg & Cloudflare Quick Tunnels** — optional tunneling when explicitly started in Multiplayer.
- **Discord Webhooks** — optional server alerts if you configure a webhook URL in Settings.

## 5. Non-Affiliation Disclaimer
**NOT AN OFFICIAL MINECRAFT PRODUCT. NOT APPROVED BY OR ASSOCIATED WITH MOJANG OR MICROSOFT.**  
Minecraft is a trademark of Mojang Synergies AB / Microsoft Corporation. All other third-party names and trademarks belong to their respective owners.
