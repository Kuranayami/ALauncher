export interface Env {
  SERVERS_KV: KVNamespace;
}

interface ClientModEntry {
  name: string;
  filename: string;
  project_id?: string;
  version_id?: string;
  version_number?: string;
  download_url: string;
  sha1?: string;
  sha512?: string;
  size_bytes?: number;
  project_url?: string;
}

interface ResourcePackEntry {
  url: string;
  sha1?: string;
  required?: boolean;
}

interface StoredListing {
  id: string;
  name: string;
  motd: string;
  address: string;
  playit_enabled?: boolean;
  playit_address?: string;
  tailscale_enabled?: boolean;
  tailscale_domain?: string;
  tailscale_address?: string;
  tailscale_invite_url?: string;
  has_tailscale_invite?: boolean;
  bedrock_address: string;
  loader: string;
  mc_version: string;
  loader_version: string;
  crossplay: boolean;
  online: boolean;
  online_players: number;
  max_players: number;
  client_mods: ClientModEntry[];
  mod_count: number;
  resource_pack: ResourcePackEntry | null;
  updated_at: string;
  owner_token_hash: string;
}

const MAX_BODY_BYTES = 64 * 1024;
const LISTING_TTL_SECONDS = 150;
const KEY_PREFIX = 'srv:';

const ALLOWED_MOD_HOSTS = new Set([
  'cdn.modrinth.com',
  'github.com',
  'objects.githubusercontent.com',
  'raw.githubusercontent.com',
  'files.forgecdn.net',
  'edge.forgecdn.net',
  'mediafilez.forgecdn.net',
]);

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, X-Owner-Token',
  'Access-Control-Max-Age': '86400',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function cleanText(raw: unknown, maxLen: number): string {
  return String(raw ?? '')
    .replace(/[\r\n\t\x00-\x1f]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function isSafePublicAddress(raw: string): boolean {
  if (!raw || raw.length > 255) return false;
  if (!/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/.test(raw)) return false;
  const host = raw.split(':')[0].toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    !host.includes('.')
  ) {
    return false;
  }
  // Block common private IPv4 ranges
  if (/^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) {
    return false;
  }
  return true;
}

function isSafeHttpsUrl(raw: string, allowedHosts?: Set<string>): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.local')) return false;
    if (/^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(host)) {
      return false;
    }
    if (allowedHosts && !allowedHosts.has(host)) return false;
    return true;
  } catch {
    return false;
  }
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function readBoundedJson(request: Request): Promise<Record<string, unknown>> {
  const contentLen = Number(request.headers.get('content-length') || '0');
  if (contentLen > MAX_BODY_BYTES) {
    throw new Error('Payload too large');
  }
  const reader = request.body?.getReader();
  if (!reader) {
    throw new Error('Missing request body');
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    received += value.byteLength;
    if (received > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Error('Payload too large');
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const parsed = JSON.parse(new TextDecoder().decode(merged));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Invalid JSON object');
  }
  return parsed as Record<string, unknown>;
}

function toPublicView(item: StoredListing): Omit<StoredListing, 'owner_token_hash'> {
  const { owner_token_hash: _hidden, ...rest } = item;
  return rest;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';

    if (request.method === 'GET' && (path === '/' || path === '/api/health')) {
      return jsonResponse({
        ok: true,
        service: 'alauncher-public-directory',
        website: 'https://kuralauncher.ai.studio/',
      });
    }

    // GET /api/servers — list all live public Minecraft servers
    if (request.method === 'GET' && path === '/api/servers') {
      try {
        const listed = await env.SERVERS_KV.list({ prefix: KEY_PREFIX, limit: 200 });
        const rawItems = await Promise.all(
          listed.keys.map((k) => env.SERVERS_KV.get<StoredListing>(k.name, 'json'))
        );
        const servers = rawItems
          .filter((item): item is StoredListing => Boolean(item && item.address))
          .map(toPublicView)
          .sort((a, b) => {
            if (a.online !== b.online) return a.online ? -1 : 1;
            if (b.online_players !== a.online_players) return b.online_players - a.online_players;
            return a.name.localeCompare(b.name);
          });
        return jsonResponse({ servers, count: servers.length });
      } catch (err) {
        console.error(JSON.stringify({ event: 'list_servers_error', message: String(err) }));
        return jsonResponse({ error: 'Failed to load public servers' }, 500);
      }
    }

    // POST /api/servers/heartbeat — publish or refresh a public server
    if (request.method === 'POST' && path === '/api/servers/heartbeat') {
      let body: Record<string, unknown>;
      try {
        body = await readBoundedJson(request);
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Invalid JSON' }, 400);
      }

      const id = cleanText(body.id, 64).toLowerCase();
      if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(id)) {
        return jsonResponse({ error: 'Invalid server id' }, 400);
      }

      const ownerToken = cleanText(body.owner_token, 128);
      if (ownerToken.length < 16) {
        return jsonResponse({ error: 'Missing owner_token' }, 400);
      }

      const address = cleanText(body.address, 255);
      if (!isSafePublicAddress(address)) {
        return jsonResponse(
          { error: 'Invalid or private server address. Use a public playit.gg tunnel address.' },
          400
        );
      }

      const bedrockAddress = cleanText(body.bedrock_address, 255);
      if (bedrockAddress && !isSafePublicAddress(bedrockAddress)) {
        return jsonResponse({ error: 'Invalid bedrock_address' }, 400);
      }

      const tokenHash = await sha256Hex(ownerToken);
      const kvKey = `${KEY_PREFIX}${id}`;
      const existing = await env.SERVERS_KV.get<StoredListing>(kvKey, 'json');
      if (existing && !constantTimeEqual(existing.owner_token_hash, tokenHash)) {
        return jsonResponse({ error: 'Forbidden: server id belongs to another host' }, 403);
      }

      // Sanitize client mods list (strictly allowlisted HTTPS download URLs)
      const rawMods = Array.isArray(body.client_mods) ? body.client_mods.slice(0, 120) : [];
      const clientMods: ClientModEntry[] = [];
      for (const m of rawMods) {
        if (!m || typeof m !== 'object') continue;
        const rec = m as Record<string, unknown>;
        const dlUrl = cleanText(rec.download_url, 512);
        if (!isSafeHttpsUrl(dlUrl, ALLOWED_MOD_HOSTS)) continue;
        clientMods.push({
          name: cleanText(rec.name || rec.filename, 100),
          filename: cleanText(rec.filename, 120),
          project_id: cleanText(rec.project_id, 32),
          version_id: cleanText(rec.version_id, 32),
          version_number: cleanText(rec.version_number, 40),
          download_url: dlUrl,
          sha1: cleanText(rec.sha1, 64),
          sha512: cleanText(rec.sha512, 128),
          size_bytes: Math.max(0, Math.min(250 * 1024 * 1024, Number(rec.size_bytes) || 0)),
          project_url: isSafeHttpsUrl(cleanText(rec.project_url, 256))
            ? cleanText(rec.project_url, 256)
            : '',
        });
      }

      // Sanitize optional resource pack
      let resourcePack: ResourcePackEntry | null = null;
      if (body.resource_pack && typeof body.resource_pack === 'object') {
        const rp = body.resource_pack as Record<string, unknown>;
        const rpUrl = cleanText(rp.url, 1024);
        if (rpUrl && isSafeHttpsUrl(rpUrl)) {
          resourcePack = {
            url: rpUrl,
            sha1: cleanText(rp.sha1, 64),
            required: Boolean(rp.required),
          };
        }
      }

      const playitEnabled = body.playit_enabled !== undefined ? Boolean(body.playit_enabled) : true;
      const playitAddress = cleanText(body.playit_address, 255);
      const tailscaleEnabled = Boolean(body.tailscale_enabled);
      const tailscaleDomain = cleanText(body.tailscale_domain, 255).toLowerCase();
      const tailscaleAddress = cleanText(body.tailscale_address, 255).toLowerCase();
      const rawTsInvite = cleanText(body.tailscale_invite_url, 512);
      const tailscaleInviteUrl =
        tailscaleEnabled && rawTsInvite && isSafeHttpsUrl(rawTsInvite, new Set(['login.tailscale.com']))
          ? rawTsInvite
          : '';

      const stored: StoredListing = {
        id,
        name: cleanText(body.name, 64) || 'ALauncher Server',
        motd: cleanText(body.motd, 180) || 'Minecraft Server powered by ALauncher',
        address,
        playit_enabled: playitEnabled,
        playit_address: playitAddress && isSafePublicAddress(playitAddress) ? playitAddress : '',
        tailscale_enabled: tailscaleEnabled,
        tailscale_domain: tailscaleDomain.endsWith('.ts.net') ? tailscaleDomain : '',
        tailscale_address:
          tailscaleAddress && isSafePublicAddress(tailscaleAddress) ? tailscaleAddress : '',
        tailscale_invite_url: tailscaleInviteUrl,
        has_tailscale_invite: Boolean(tailscaleInviteUrl),
        bedrock_address: bedrockAddress,
        loader: cleanText(body.loader, 24).toLowerCase() || 'vanilla',
        mc_version: cleanText(body.mc_version, 32) || '1.21.1',
        loader_version: cleanText(body.loader_version, 48),
        crossplay: Boolean(body.crossplay),
        online: Boolean(body.online),
        online_players: Math.max(0, Math.min(10000, Math.floor(Number(body.online_players) || 0))),
        max_players: Math.max(1, Math.min(10000, Math.floor(Number(body.max_players) || 20))),
        client_mods: clientMods,
        mod_count: clientMods.length,
        resource_pack: resourcePack,
        updated_at: new Date().toISOString(),
        owner_token_hash: tokenHash,
      };

      await env.SERVERS_KV.put(kvKey, JSON.stringify(stored), {
        expirationTtl: LISTING_TTL_SECONDS,
      });

      return jsonResponse({ ok: true, server: toPublicView(stored) });
    }

    // DELETE /api/servers/:id — unpublish server immediately
    if (request.method === 'DELETE' && path.startsWith('/api/servers/')) {
      const id = path.slice('/api/servers/'.length).trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9_-]{1,63}$/.test(id)) {
        return jsonResponse({ error: 'Invalid server id' }, 400);
      }
      const ownerToken = cleanText(request.headers.get('X-Owner-Token'), 128);
      if (ownerToken.length < 16) {
        return jsonResponse({ error: 'Missing X-Owner-Token header' }, 401);
      }
      const kvKey = `${KEY_PREFIX}${id}`;
      const existing = await env.SERVERS_KV.get<StoredListing>(kvKey, 'json');
      if (!existing) {
        return jsonResponse({ ok: true, deleted: false });
      }
      const tokenHash = await sha256Hex(ownerToken);
      if (!constantTimeEqual(existing.owner_token_hash, tokenHash)) {
        return jsonResponse({ error: 'Forbidden' }, 403);
      }
      await env.SERVERS_KV.delete(kvKey);
      return jsonResponse({ ok: true, deleted: true });
    }

    return jsonResponse({ error: 'Not found' }, 404);
  },
} satisfies ExportedHandler<Env>;
