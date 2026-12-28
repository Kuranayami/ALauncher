from __future__ import annotations

from pathlib import Path
from typing import Any

# Default server.properties values for fresh servers
DEFAULT_SERVER_PROPERTIES: dict[str, str] = {
    "motd": "A Minecraft Server powered by ALauncher",
    "server-port": "25565",
    "server-ip": "",
    "gamemode": "survival",
    "difficulty": "normal",
    "hardcore": "false",
    "force-gamemode": "false",
    "max-players": "20",
    "online-mode": "true",
    "white-list": "false",
    "enforce-whitelist": "false",
    "pvp": "true",
    "allow-flight": "false",
    "allow-nether": "true",
    "enable-command-block": "false",
    "spawn-protection": "16",
    "spawn-monsters": "true",
    "spawn-animals": "true",
    "spawn-npcs": "true",
    "generate-structures": "true",
    "level-name": "world",
    "level-seed": "",
    "level-type": "minecraft:normal",
    "view-distance": "10",
    "simulation-distance": "10",
    "max-tick-time": "60000",
    "max-world-size": "29999984",
    "network-compression-threshold": "256",
    "enable-status": "true",
    "enable-rcon": "false",
    "rcon.port": "25575",
    "rcon.password": "",
    "enable-query": "false",
    "query.port": "25565",
    "resource-pack": "",
    "resource-pack-sha1": "",
    "resource-pack-prompt": "",
    "require-resource-pack": "false",
    "player-idle-timeout": "0",
    "op-permission-level": "4",
}

PROPERTIES_SCHEMA: list[dict[str, Any]] = [
    # General & Gameplay
    {"key": "motd", "label": "Server MOTD", "category": "General", "type": "text", "description": "Message shown in the Minecraft multiplayer server list."},
    {"key": "max-players", "label": "Max Players", "category": "General", "type": "number", "min": 1, "max": 1000, "description": "Maximum concurrent players allowed."},
    {"key": "gamemode", "label": "Default Gamemode", "category": "General", "type": "select", "options": ["survival", "creative", "adventure", "spectator"], "description": "Default game mode for new players."},
    {"key": "difficulty", "label": "Difficulty", "category": "General", "type": "select", "options": ["peaceful", "easy", "normal", "hard"], "description": "World difficulty level."},
    {"key": "hardcore", "label": "Hardcore Mode", "category": "General", "type": "boolean", "description": "Players are set to spectator mode on death."},
    {"key": "force-gamemode", "label": "Force Gamemode", "category": "General", "type": "boolean", "description": "Reset players to default gamemode when joining."},
    {"key": "pvp", "label": "Enable PvP", "category": "General", "type": "boolean", "description": "Allow players to damage each other."},
    {"key": "allow-flight", "label": "Allow Flight", "category": "General", "type": "boolean", "description": "Allow flight in survival (useful for modded jetpacks/elytra)."},
    {"key": "enable-command-block", "label": "Command Blocks", "category": "General", "type": "boolean", "description": "Enable command blocks in the world."},

    # World
    {"key": "level-name", "label": "World Folder Name", "category": "World", "type": "text", "description": "Directory name for the primary world save."},
    {"key": "level-seed", "label": "World Seed", "category": "World", "type": "text", "description": "Custom seed used when generating a new world."},
    {"key": "level-type", "label": "Level Type", "category": "World", "type": "select", "options": ["minecraft:normal", "minecraft:flat", "minecraft:large_biomes", "minecraft:amplified", "minecraft:single_biome_surface"], "description": "World generator preset."},
    {"key": "allow-nether", "label": "Allow Nether", "category": "World", "type": "boolean", "description": "Enable travel to the Nether dimension."},
    {"key": "generate-structures", "label": "Generate Structures", "category": "World", "type": "boolean", "description": "Generate villages, temples, fortresses, etc."},
    {"key": "spawn-monsters", "label": "Spawn Monsters", "category": "World", "type": "boolean", "description": "Enable hostile mob spawning."},
    {"key": "spawn-animals", "label": "Spawn Animals", "category": "World", "type": "boolean", "description": "Enable passive animal spawning."},
    {"key": "spawn-npcs", "label": "Spawn Villagers", "category": "World", "type": "boolean", "description": "Enable villager spawning."},
    {"key": "spawn-protection", "label": "Spawn Protection Radius", "category": "World", "type": "number", "min": 0, "max": 256, "description": "Block radius around spawn protected from non-ops."},

    # Network & Performance
    {"key": "server-port", "label": "Server Port", "category": "Network & Performance", "type": "number", "min": 1024, "max": 65535, "description": "TCP/UDP port Minecraft listens on (default 25565)."},
    {"key": "server-ip", "label": "Bind IP Address", "category": "Network & Performance", "type": "text", "description": "Leave empty to listen on all interfaces."},
    {"key": "view-distance", "label": "View Distance (chunks)", "category": "Network & Performance", "type": "number", "min": 3, "max": 32, "description": "Chunk radius sent to clients."},
    {"key": "simulation-distance", "label": "Simulation Distance (chunks)", "category": "Network & Performance", "type": "number", "min": 3, "max": 32, "description": "Chunk radius where entities & blocks tick."},
    {"key": "network-compression-threshold", "label": "Compression Threshold", "category": "Network & Performance", "type": "number", "min": -1, "max": 4096, "description": "Packet byte threshold for compression (256 default)."},
    {"key": "max-tick-time", "label": "Max Tick Time (ms)", "category": "Network & Performance", "type": "number", "min": -1, "max": 600000, "description": "Watchdog timeout in ms (-1 disables watchdog for heavy modpacks)."},
    {"key": "player-idle-timeout", "label": "Idle Kick Timeout (min)", "category": "Network & Performance", "type": "number", "min": 0, "max": 1440, "description": "Kick idle players after N minutes (0 disables)."},

    # Security & Access
    {"key": "online-mode", "label": "Online Mode (Mojang Auth)", "category": "Security", "type": "boolean", "description": "Verify players against official Minecraft accounts."},
    {"key": "white-list", "label": "Enable Whitelist", "category": "Security", "type": "boolean", "description": "Only allow players on whitelist.json to join."},
    {"key": "enforce-whitelist", "label": "Enforce Whitelist", "category": "Security", "type": "boolean", "description": "Kick online players not on whitelist when reloaded."},
    {"key": "op-permission-level", "label": "OP Permission Level", "category": "Security", "type": "number", "min": 1, "max": 4, "description": "Default permission tier (1-4) for server operators."},
    {"key": "enable-status", "label": "Show Online Status", "category": "Security", "type": "boolean", "description": "Respond to server list ping queries."},
    {"key": "resource-pack", "label": "Resource Pack URL", "category": "Security", "type": "text", "description": "Optional ZIP URL prompted to players on join."},
    {"key": "require-resource-pack", "label": "Require Resource Pack", "category": "Security", "type": "boolean", "description": "Disconnect players who decline the server resource pack."},
]


def read_eula(server_dir: Path) -> bool:
    eula_file = server_dir / "eula.txt"
    if not eula_file.exists():
        return False
    try:
        for line in eula_file.read_text(encoding="utf-8", errors="replace").splitlines():
            clean = line.strip().lower()
            if clean.startswith("eula="):
                return clean.split("=", 1)[1].strip() == "true"
    except Exception:
        return False
    return False


def write_eula(server_dir: Path, accepted: bool) -> None:
    server_dir.mkdir(parents=True, exist_ok=True)
    eula_file = server_dir / "eula.txt"
    content = (
        "# By changing the setting below to TRUE you are indicating your agreement to Mojang's EULA\n"
        "# (https://aka.ms/MinecraftEULA).\n"
        f"eula={'true' if accepted else 'false'}\n"
    )
    eula_file.write_text(content, encoding="utf-8")


def parse_server_properties(text: str) -> dict[str, str]:
    props: dict[str, str] = {}
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or line.startswith("!"):
            continue
        if "=" in line:
            k, v = line.split("=", 1)
            props[k.strip()] = v.strip()
        elif ":" in line:
            k, v = line.split(":", 1)
            props[k.strip()] = v.strip()
    return props


def serialize_server_properties(props: dict[str, str]) -> str:
    lines = ["# Minecraft server properties (managed by ALauncher)"]
    for k, v in props.items():
        clean_k = str(k).strip()
        if not clean_k:
            continue
        lines.append(f"{clean_k}={v}")
    return "\n".join(lines) + "\n"


def read_server_properties(server_dir: Path) -> tuple[dict[str, str], str]:
    prop_file = server_dir / "server.properties"
    if not prop_file.exists():
        raw = serialize_server_properties(DEFAULT_SERVER_PROPERTIES)
        return dict(DEFAULT_SERVER_PROPERTIES), raw
    raw = prop_file.read_text(encoding="utf-8", errors="replace")
    parsed = parse_server_properties(raw)
    merged = dict(DEFAULT_SERVER_PROPERTIES)
    merged.update(parsed)
    return merged, raw


def write_server_properties(
    server_dir: Path,
    properties: dict[str, str] | None = None,
    raw_text: str | None = None,
) -> tuple[dict[str, str], str]:
    server_dir.mkdir(parents=True, exist_ok=True)
    prop_file = server_dir / "server.properties"
    if raw_text is not None:
        prop_file.write_text(raw_text, encoding="utf-8")
        return read_server_properties(server_dir)
    if properties is not None:
        existing, _ = read_server_properties(server_dir)
        existing.update({str(k): str(v) for k, v in properties.items()})
        serialized = serialize_server_properties(existing)
        prop_file.write_text(serialized, encoding="utf-8")
        return existing, serialized
    return read_server_properties(server_dir)
