# Security Policy

## Security Architecture & Threat Model

**ALauncher** is designed as a **localhost-only control panel** (`127.0.0.1:8765`) for hosting and managing Minecraft servers on your own computer.

> **IMPORTANT**: Never expose ALauncher's web dashboard port (`8765`) directly to the public internet or forward port `8765` on your router.
> To let friends join your Minecraft server, only forward or tunnel the **Minecraft game port** (default `25565`) — keep port `8765` strictly local.

### Built-in Security Protections

1. **Loopback Isolation, Anti-DNS-Rebinding & Anti-CSRF / WebSocket Hijacking**
   - The server binds to `127.0.0.1:8765` by default.
   - All HTTP requests validate the `Host` header against loopback addresses (`127.0.0.1`, `localhost`, `[::1]`) to block DNS rebinding attacks.
   - State-changing HTTP requests (`POST`, `PUT`, `PATCH`, `DELETE`) and WebSocket console connections validate `Origin` and `Sec-Fetch-Site` headers, blocking malicious websites in other browser tabs from sending commands to ALauncher.
   - Standard security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Resource-Policy: same-origin`) are added to every response.

2. **Safe Archive Extraction & Filesystem Boundaries**
   - Every uploaded `.zip`, `.mrpack`, world backup, and runtime archive is extracted through `safe_resolve_child` + `safe_extract_zip_member`, blocking **Zip Slip** (`../` path traversal), Windows drive-letter escapes, archive **symbolic links**, and **decompression bombs** (file count and streamed uncompressed byte limits).
   - Server deletion and folder linking explicitly block filesystem roots, OS system directories, user home directories, and ALauncher's own application directory.
   - Imported `alauncher.server.json` manifests have their `launch_spec` validated strictly inside the target server directory, and exported `start-server.bat` files sanitize titles and launch targets to prevent batch command injection.

3. **SSRF Protection & Cryptographic Download Verification**
   - External downloads (`.mrpack` files, mods, official loaders, GeyserMC/Floodgate crossplay addons, and Eclipse Temurin runtimes) require `https://`, block private/loopback IPs, and validate hosts against an allowlist of official Minecraft/modding domains (`piston-data.mojang.com`, `cdn.modrinth.com`, `fill-data.papermc.io`, `download.geysermc.org`, `api.adoptium.net`, `edge.forgecdn.net`, `github.com`, etc.).
   - Cryptographic checksums are verified automatically where provided by upstream APIs: **SHA-256** for Adoptium Temurin JREs, official `playit.gg` agent binaries (`playitd`), GeyserMC / Floodgate jars, and PaperMC builds, **SHA-1** for Mojang Vanilla server jars, and **SHA-512 / SHA-1** for Modrinth mods and `.mrpack` modpack entries.
   - The embedded `playit.gg` tunnel secret (`data/playit/playit.toml`) stays strictly inside the gitignored `data/` folder and is never exposed over ALauncher's HTTP API.

4. **Command & Secret Hygiene**
   - Minecraft server processes are launched directly via `create_subprocess_exec` (no shell interpolation), and user-supplied `java_path` values must point strictly to an existing `java` / `java.exe` / `javaw.exe` executable.
   - Console commands, player names (`[A-Za-z0-9_]{1,32}`), and IP addresses are validated and stripped of CR/LF/NUL characters to prevent multi-command injection.
   - Optional CurseForge API keys and Discord webhook URLs are stored locally in `data/config.json` (excluded from Git via `.gitignore`) and are **never echoed back in plaintext** over `/api/settings`. Discord webhooks are strictly validated against official `https://discord.com/api/webhooks/...` URLs to prevent SSRF.
   - Uploaded `server-icon.png` files are strictly validated for PNG magic bytes, exact `64×64` IHDR dimensions, and a 512 KB cap; the in-app config file editor is strictly confined inside each server folder with protected core files (`server.jar`, `server.properties`, `eula.txt`) blocked from deletion.

## Safe Hosting Checklist for Users

- Keep **`online-mode=true`** in Server Properties so Mojang authenticates every player joining your server.
- Enable **Whitelist** (`white-list=true` + `enforce-whitelist=true`) for private SMPs with friends.
- Only install `.jar` mods and `.mrpack` / `.zip` modpacks from trusted sources (such as Modrinth or CurseForge), since Minecraft mods execute Java code inside the server JVM.
- Keep `data/config.json` private — never share it if you added a CurseForge API key.

## Reporting a Vulnerability

If you discover a security vulnerability in ALauncher, please do **not** open a public issue with exploit details. Instead, use GitHub's **Private Vulnerability Reporting** (Security tab -> *Report a vulnerability*) or contact the repository maintainer directly with reproduction steps so it can be patched promptly.
