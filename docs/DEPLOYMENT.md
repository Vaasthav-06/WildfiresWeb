# Deployment (current free hosting)

For the institute server see `../DEPLOYMENT_GUIDE.md` (step by step, settings, backups, rollback) and `../INFRASTRUCTURE_REQUIREMENTS.md`.

## Current setup
| Part | Where | Configured by |
|---|---|---|
| Frontend | Vercel, root directory `frontend` | Vercel dashboard: `NEXT_PUBLIC_API_URL` = the Render backend URL (fixed at build time) |
| Backend | Render web service `wildfiresweb`, Docker (`deploy/Dockerfile`) | `deploy/render.yaml` + Render dashboard secrets |
| Database | Neon PostgreSQL + PostGIS | `DATABASE_URL` on Render |
| Heatmap | GitHub Actions (`.github/workflows/heatmap.yml`), 4 times a day, `heatmap-data` branch | `HEATMAP_SNAPSHOT_URL` (set in `deploy/Dockerfile`) |

Render environment variables: `ALLOWED_ORIGINS` (the Vercel address), `FIRMS_API_KEY`, `DATABASE_URL`, `JWT_SECRET` (set it: without it a random secret is used per start), `SENTINEL_HUB_CLIENT_ID/SECRET`. Leave `RAG_ENABLED` unset on the free 512 MB instance. All other options in `../.env.example` are optional and default to the current behaviour.

## Local development
```powershell
powershell scripts\dev\start_backend.ps1          # backend on :8000 (loads .env)
cd frontend; npm install; npm run dev             # frontend on :3000
```
Backend tests: `venv\Scripts\python.exe -m unittest discover -s backend/tests -t .`

## Checklist after a deploy
- `https://wildfiresweb.onrender.com/health` returns `{"status":"ok"}`; `/ready` shows database, model, heatmap and FIRMS state.
- The Vercel site loads the heatmap, satellite fires and the reserve pages without console errors.
- `ALLOWED_ORIGINS` on Render matches the Vercel address exactly.

## Troubleshooting
- **"Failed to fetch"**: `NEXT_PUBLIC_API_URL` on Vercel does not match the Render URL (rebuild after changing it), or CORS origins differ.
- **Slow first request**: the free Render instance sleeps when idle; the first call wakes it (30–60 s).
- **No active fires**: `FIRMS_API_KEY` missing or invalid (see `/ready`).
- **429 "Too many ..."**: a rate limit was reached; limits are set by the `RATE_*` variables.
