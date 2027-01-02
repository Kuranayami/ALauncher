# ALauncher Public Server Directory (Free Cloudflare Worker)

This tiny, zero-dependency Cloudflare Worker powers the live **Public Servers** list shared across:
- **ALauncher Desktop App** (`ALauncher.exe` & Linux binary)
- **ALauncher Local Website** (`http://127.0.0.1:8765`)
- **Your Official Download Website** (`https://kuralauncher.ai.studio/`)

It runs on **Cloudflare Workers Free Tier** (100,000 requests/day) with automatic 150-second KV expiry so offline servers disappear automatically.

## Deploy in 3 Commands

```bash
cd directory-worker
npm install
npx wrangler login
npx wrangler kv namespace create SERVERS_KV
```

Copy the returned `id` into `wrangler.jsonc` (`REPLACE_WITH_YOUR_KV_NAMESPACE_ID`), then run:

```bash
npx wrangler deploy
```

Wrangler will print your live URL, e.g.:
`https://alauncher-public-directory.<your-subdomain>.workers.dev`

Paste that URL into **ALauncher → Settings → Public Server Directory URL** (or set it as the default in `backend/config.py`)!

## Embed Live Public Servers on `kuralauncher.ai.studio`

Because CORS is enabled, your website can fetch live public servers directly in JavaScript:

```js
const res = await fetch('https://alauncher-public-directory.<your-subdomain>.workers.dev/api/servers');
const { servers } = await res.json();
// Each server has: name, motd, address (e.g. analyzing-polo.tun.ply.gg),
// loader, mc_version, online_players, max_players, client_mods[], resource_pack
```
