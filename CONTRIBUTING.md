# Contributing & Licensing Notice

**ALauncher** is proprietary software owned by **Kuranayami** (Copyright © 2026–2027 Kuranayami, **All Rights Reserved** — see [LICENSE](LICENSE)).

Bug reports and feature suggestions via GitHub Issues are welcome. Copying, modifying, rebranding, or republishing ALauncher or its code as your own software is not permitted without prior written permission from Kuranayami.

## Local Development Setup

```bash
# 1. Backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt

# 2. Frontend
cd frontend
npm install
npm run build
cd ..

# 3. Start local server
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8765
```

For hot-reload frontend development, run `npm run dev` inside `frontend/` alongside the FastAPI backend.

## Running Verification Tests

Before opening a pull request, make sure both backend security tests and the frontend build pass:

```bash
python -m compileall -q backend
python -m unittest discover -s tests -v
cd frontend && npm run build
```

## Security Guidelines for PRs

- Never relax loopback Host/Origin checks or CORS restrictions in `backend/main.py`.
- All new external downloads must pass `validate_download_url()` and verify upstream SHA-256 / SHA-512 / SHA-1 checksums when provided.
- All archive extractions and file operations must go through `safe_resolve_child()` and `safe_extract_zip_member()`.
- Never expose user secrets (`curseforge_api_key`, `discord_webhook_url`, `playit.toml`) over HTTP responses.
