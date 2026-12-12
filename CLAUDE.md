# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

`WILDFIRE_WEB/` is the web app of the wildfire research project. It is a **nested git repo** inside `C:\dev\wildfire_v2` (the parent repo has its own `CLAUDE.md` for the research code; its rule "never retrain or regenerate results" applies here too). Windows, PowerShell. No test suite and no Python linter exist in this repo.

## Commands
Backend (run from `WILDFIRE_WEB/`, always with `PYTHONPATH=.`; use this folder's `venv`, the parent venv lacks `python-jose`):
```
powershell scripts\dev\start_backend.ps1                     # loads .env, uvicorn --reload on :8000
$env:PYTHONPATH="."; venv\Scripts\python.exe -m uvicorn backend.main:app --port 8000
venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```
Frontend (`cd frontend`): `npm install`, `npm run dev` (:3000), `npm run build`, `npm run lint`. **Read `frontend/AGENTS.md` first**: this Next.js 16 / React 19 differs from older versions; check `frontend/node_modules/next/dist/docs/` before writing Next code.
Docker (context is the repo root, so run it with the file path): `docker compose -f deploy/docker-compose.yml up --build`. Render uses `deploy/render.yaml` -> `deploy/Dockerfile`.
Imagery tools (rarely needed, need Earth Engine, `scripts/imagery/requirements-earthengine.txt`): `python scripts/imagery/<script>.py`; see `docs/IMAGERY_PIPELINE.md`.
Region data (rarely needed; reads SRTM/FIRMS from the parent repo's `data/raw`, calls OpenStreetMap Overpass): `venv\Scripts\python.exe scripts/data/fetch_real_geodata.py` rewrites `frontend/public/gis/*`, `data/regions.json` (read by `routers/region_analysis.py`) and `frontend/src/lib/regions.data.json` (imported by `lib/regions.ts`).
Running the production build locally: after `npm run build`, copy `public` and `.next/static` into `.next/standalone`, then `node .next/standalone/server.js`. `NEXT_PUBLIC_API_URL` is baked in at build time, so set it before building if the backend is not on :8000.

## Architecture
- **Frontend -> backend:** pages in `frontend/src/app/*` call the API through `api(path)` in `frontend/src/lib/constants.ts` (base URL = `NEXT_PUBLIC_API_URL`, default `http://localhost:8000`); data fetching lives in `src/hooks/*` (React Query). Maps use Leaflet/deck.gl in `src/components/map|encroachment|gis-portal|region-analysis`. Auth/language state: `components/auth/*Provider.tsx`.
- **Backend:** `backend/main.py` loads `.env`, adds the repo root **and its parent** to `sys.path` (so imports are `backend.*`, `wildfire_engine.*`, and parent `src.*`), then registers every router in `backend/routers/` explicitly. Adding a router file does nothing until it is imported and `include_router`'d there. Routers are thin; logic is in `backend/services/` (firms, geo_fence, encroachment, rf_classifier, report_service, satellite_provider, water_mask, seed_*). Protected routes use `middleware/auth_middleware.get_current_user` (JWT Bearer).
- **Startup workers (lifespan):** heatmap worker always starts; FIRMS and geo-fence workers start only if `FIRMS_API_KEY` is set. `get_pool()` tolerates a missing `DATABASE_URL` (logs a warning, runs without DB).
- **Database:** PostgreSQL via a `psycopg2` pool; every table is created with `CREATE TABLE IF NOT EXISTS` inside `backend/services/database.py` (no migration tool).
- **Prediction engine:** `wildfire_engine/inference/predictor.py` serves `xgboost_v2.pkl` (9 features, from the parent repo's v2 run) + `india_spatial_grid_v2.parquet`, copies kept in `WILDFIRE_WEB/models/v2` and `data/v2` (parent copies are the fallback; `WILDFIRE_V2_MODEL` overrides the file name); otherwise falls back to the legacy 14-feature `models/wildfire_ensemble.pkl`. The model is a placeholder that will be replaced later, so do not spend effort on model loading or deployment parity for now. Risk tiers and India bounds are in `wildfire_engine/config/settings.py`. Weather comes from `wildfire_engine/weather/client.py`.
- **Chatbot:** `routers/chat.py` -> `backend/rag/` (retriever, FAISS index in `rag/index/`, `knowledge/*.json`). It degrades to a canned answer when the embedding model/index is not loaded (low-memory free tier).
- **Monitoring (`/monitoring`):** `routers/monitoring.py` -> `services/satellite_provider.py`, which calls Copernicus Sentinel Hub (Statistical, Catalog and Process APIs) live for median Sentinel-2 NDVI of a zone over any two date periods (from 2015-06-23, max 366 days each). Results and NDVI PNGs for periods that ended more than 7 days ago are cached on disk in `data/cache/monitoring/` (bump `_CACHE_VERSION` if the method changes). Each `POST /scan` also saves a row to the `monitoring_scans` table.
- **Encroachment (`/encroachment`):** `routers/encroachment.py` -> `services/encroachment.py` (analysis) and `services/encroachment_tiles.py` (map tiles). Reads the yearly 5-band index GeoTIFFs in `data/imagery/` (only the boundary from `frontend/public/gis/boundaries/` plus a 1 km ring), classifies land cover with `models/lc_rf_<region>.joblib`, and caches each year pair as JSON + class maps in `data/cache/encroachment/` (bump `ALGO_VERSION` when the method changes). Startup warms the first/last-year pair of every region in a background thread.
- **Real data only:** every number the site shows must come from a real, cited source (Sentinel-2, FIRMS, OpenStreetMap, SRTM, Open-Meteo, the research repo's stored results). Do not add made-up, random or "demo" values; if data is missing, show that it is missing. `routers/model_info.py` reads metrics from `data/v2/model_metrics.json`.
- **Naming trap:** `routers/tiles.py` holds heatmap image helpers (imported by `heatmap.py`); `routers/tile_route.py` is the actual tile route.
- **Static data:** `frontend/public/gis/*.geojson` (reserve boundaries, from `scripts/imagery/fetch_boundaries.py`), `frontend/public/research.md` (rendered by the `/research` page, do not delete), `data/imagery/*` (2 GB, git-ignored GeoTIFFs plus small `*_wc_samples.npz`), `models/lc_rf_*.joblib` (per-reserve land-cover RF classifiers, git-ignored).

## Config and gotchas
- Env vars (see `.env.example`): `ALLOWED_ORIGINS` (comma list, CORS), `FIRMS_API_KEY`, `DATABASE_URL`, `JWT_SECRET`, `SENTINEL_HUB_CLIENT_ID/SECRET`, `PORT`. `MODEL_PATH` in `.env.example` is not read by any code. `.env` is git-ignored; keys were once committed to history and should be treated as leaked.
- `.gitignore` excludes `models/` and `*.pkl` except `models/wildfire_ensemble.pkl`; `.dockerignore` excludes `*.md`.
- Frontend `next.config.mjs` uses `output: "standalone"` and strips `console.*` (except error/warn) in production.
- Paper/report material was moved to `docs/archive/` and is not part of the app; `docs/DESIGN.md` is the UI spec.
