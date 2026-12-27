from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any

import httpx

from .config import USER_AGENT, load_settings

_DISCORD_WEBHOOK_RE = re.compile(
    r"^https://(?:(?:ptb|canary)\.)?discord(?:app)?\.com/api/webhooks/\d{15,25}/[A-Za-z0-9_-]{20,120}$"
)


def validate_discord_webhook_url(url: str | None) -> str:
    """Strictly validate Discord webhook URLs to prevent SSRF."""
    clean = (url or "").strip()
    if not clean:
        return ""
    if not _DISCORD_WEBHOOK_RE.fullmatch(clean):
        raise ValueError(
            "Invalid Discord webhook URL. Expected https://discord.com/api/webhooks/<id>/<token>."
        )
    return clean


async def send_discord_alert(
    title: str,
    description: str,
    *,
    color: int = 0x7C5CFF,
    fields: list[dict[str, Any]] | None = None,
    event_key: str | None = None,
    override_url: str | None = None,
) -> bool:
    """Send a clean embed notification to the configured Discord webhook (never raises into callers unless testing)."""
    settings = load_settings()
    if event_key and not settings.get(event_key, True):
        return False

    webhook_url = (override_url or settings.get("discord_webhook_url") or "").strip()
    if not webhook_url:
        return False

    try:
        safe_url = validate_discord_webhook_url(webhook_url)
    except ValueError:
        if override_url:
            raise
        return False

    embed: dict[str, Any] = {
        "title": title[:256],
        "description": description[:2000],
        "color": color,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "footer": {"text": "ALauncher Minecraft Server Manager"},
    }
    if fields:
        embed["fields"] = [
            {
                "name": str(f.get("name", ""))[:256],
                "value": str(f.get("value", ""))[:1024],
                "inline": bool(f.get("inline", True)),
            }
            for f in fields[:10]
        ]

    payload = {
        "username": "ALauncher",
        "embeds": [embed],
    }

    async with httpx.AsyncClient(timeout=10.0, headers={"User-Agent": USER_AGENT}) as client:
        resp = await client.post(safe_url, json=payload)
        if override_url:
            resp.raise_for_status()
        return 200 <= resp.status_code < 300
