# Website Audit: findings, baseline and plan

Scope: functional bugs, load speed, rendering, API/DB efficiency, responsiveness, error handling. The model is a placeholder (to be replaced), so model quality is out of scope.

## Baseline (backend only, `127.0.0.1`, no database, no FIRMS key, measured before any fix)
| Endpoint | Result |
|---|---|
| `/health`, `/alerts`, `/gis/map-data`, `/encroachment/status` | 2-30 ms |
| `/api/v1/heatmap` | 3 ms, but **0 points** |
| `/api/v1/heatmap-image.png` | 126 ms, 2.5 KB (blank) |
| `/api/v1/predict` | **10.4 s** first call, then 1.1-2.4 s every call |
| `/api/v1/region-analysis/kukrail` | 2.2 s |
| `/api/v1/model-info` | 0.75 s |

Notes: `localhost` added ~200 ms per request versus `127.0.0.1`. Database routes could not be measured without Postgres. The frontend was not built or profiled yet (Phase 0).

## Phase 0 measurements (post-recovery, 2026-12-11, source unchanged since the original audit)
Setup: `npm run build` + `next start` on `localhost:3000`, backend on `127.0.0.1:8000` with no database and no FIRMS key, built-in browser pane, warm local machine. Numbers are single runs, not averages.

**Build:** succeeds (compile ~5-7 s, TypeScript ~10 s, 16 static pages). Static JS in `.next/static`: **2,051 KB across 33 files**; largest chunks 655 KB, 228 KB, 148 KB, 147 KB, 137 KB. Per-route first-load size is not printed by this Next version.

**Backend re-run (compare with the original baseline above; same code, so differences are noise):**
| Endpoint | Original | Post-recovery |
|---|---|---|
| `/health` | 2 ms | 3 ms |
| `/api/v1/heatmap` | 3 ms, 0 points | 87 ms, **still 0 points** |
| `/api/v1/heatmap-image.png` | 126 ms | 133 ms |
| `/api/v1/predict` | 10.4 s cold, 1.1-2.4 s warm | 2.1 s, then 1.2 s (not cached) |
| `/api/v1/region-analysis/kukrail` | 2.2 s | 2.2 s |
| `/api/v1/model-info` | 750 ms (cold) | 62 ms (warm) |

**Page load (browser Performance API, desktop):**
| Page | TTFB | FCP = LCP | Requests | JS (KB) | Total (KB) |
|---|---|---|---|---|---|
| `/` | 11 ms | 452 / 500 ms | 80 | 341 | 378 |
| `/forest-ops` | 21 ms | 356 ms | 250 (188 map tiles) | 370 | 408 |
| `/monitoring` | 8 ms | 308 ms | 52 | 297 | 328 |
| `/gis-portal` | 6 ms | **1,372 ms** | 150 (92 map tiles) | 349 | 387 |
Load times are good on localhost; they exclude real network latency and cold caches. `/gis-portal` is the slowest to first paint.

**Viewport checks (screenshots; `innerWidth` read as 1003 under emulation, so scripted overflow checks were not valid and were discarded):**
- 375 px, `/`: top navigation is cut off (no menu button; "Monitoring" and later links unreachable); the reserve list, layers and legend panels cover most of the map. Map tiles show an "API KEY REQUIRED" watermark (a basemap needs a key).
- 375 px, `/forest-ops`: the 360 px sidebar fills the screen, so the map is not visible; nav cut off.
- 768 px, `/forest-ops`: usable (sidebar plus map).
- 768 px, `/monitoring`: layout fits but a horizontal scrollbar appears; zone and history areas are empty because no database was connected.
- 1280 px was not separately checked beyond the desktop runs above.

**Confirmed by measurement:** finding 1 (heatmap has 0 points and a blank image) and findings 3 and 13 (uncached 1-2 s calls). Finding 14 (responsiveness) is confirmed at 375 px.

**Unavailable:**
- Lighthouse scores: not installed; installing it would download packages, so it was not done. The Performance API figures above stand in; they are not Lighthouse scores and have no throttling.
- Database-backed routes and queries (`gis`, `monitoring`, `admin`, `deforestation`, `auth`) and `EXPLAIN` results: no Postgres available.
- Real-network and mobile-throttled timings, and `/deforestation`, `/encroachment`, `/model-explanation`, `/region-analysis` load times (not measured).

## Findings
| # | Sev | Problem and root cause | Files | Fix |
|---|---|---|---|---|
| 1 | Critical | Home heatmap is empty. `MODEL_AVAILABLE` was hard-coded `False`; the synthetic fallback has a seasonal factor of 0 in December, so all points are dropped. | `backend/routers/heatmap.py` | Use the predictor with fallback; add a seasonal floor. |
| 2 | Critical | Weather API failure silently returns fake 30 C / 40% / 5 m/s shown as real. | `wildfire_engine/weather/client.py`, `wildfire_engine/inference/predictor.py` | Mark `degraded`, expose `weather_degraded`, show a UI banner. |
| 3 | High | `/predict` does a live weather call per click, no cache, no warm-up. | `backend/routers/predict.py`, `predictor.py` | TTL cache by rounded lat/lon, model warm-up at startup, reuse HTTP session. |
| 4 | High | `/heatmap` re-filters every point with shapely on every request. | `heatmap.py` | Serve the cached list; use prepared geometry. |
| 5 | High | Heatmap refresh holds a lock and fetches weather chunks one by one. | `heatmap.py` | Compute outside the lock, fetch chunks concurrently. |
| 6 | High | `scan-all` runs satellite scans inline and blocks. | `backend/routers/monitoring.py` | Background task plus status endpoint. |
| 7 | High | Frontend fetches lack `res.ok`/catch; no error boundary. | `frontend/src/app/monitoring/page.tsx`, other pages, `frontend/src/app/` | `fetchJson()` helper, `app/error.tsx`, visible error states. |
| 8 | High | `query()` returns `[]` on DB failure, hiding outages. | `backend/services/database.py` and routers | `query_strict()` raising `DatabaseUnavailable`, routers return 503. |
| 9 | Medium | Very large client pages (forest-ops 39 KB, deforestation 23 KB, gis-portal 21 KB). | `frontend/src/app/*/page.tsx` | Split; lazy-load maps and charts with `next/dynamic`. |
| 10 | Medium | About 20 components call `fetch` directly, bypassing React Query. | `frontend/src/components/**`, `src/hooks/` | Move into hooks. |
| 11 | Medium | Polling continues in background tabs. | `src/hooks/useAlerts.ts`, `useFirms.ts`, `useHeatmap.ts` | `refetchIntervalInBackground: false`. |
| 12 | Medium | Alert de-duplication is O(n^2); no spatial index. | `backend/services/geo_fence.py` | Key set, `STRtree`. |
| 13 | Medium | `region-analysis` takes 2.2 s (uncached live weather). | `backend/routers/region_analysis.py` | Shared TTL cache. |
| 14 | Medium | Only 7 of about 60 TSX files use breakpoints. | map pages and panels | Verify at 375/768 px, then fix layouts. |
| 15 | Medium | Default API URL uses `localhost`. | `frontend/src/lib/constants.ts` | Default to `127.0.0.1` in dev. |
| 16 | Low | sklearn pickle version warning; index React keys; no gzip. | `predictor.py`, components, `backend/main.py` | Ignore until model swap; add `GZipMiddleware`. |

## Phases and acceptance criteria
| Phase | Work | Acceptance criteria |
|---|---|---|
| 0 Measure | `npm run build`, Lighthouse (mobile and desktop) on `/`, `/forest-ops`, `/gis-portal`, `/monitoring`; viewport checks at 375/768/1280; optional throw-away Postgres with `EXPLAIN`. | Baseline numbers recorded in this file. |
| 1 Correctness | Items 1, 2, 7, 8. | `/heatmap` returns more than 0 points in every month; a weather failure shows a visible warning; stopping the backend shows an error state, not a blank page; DB outage returns 503. |
| 2 Backend speed | Items 3, 4, 5, 13, gzip. | `/predict` warm under 150 ms and cold under 2 s; `/heatmap` under 20 ms; region-analysis cached under 300 ms. |
| 3 Background and data | Items 6, 12, indexes. | `scan-all` returns immediately with a job id; no request over 5 s; `EXPLAIN` shows index use on `monitoring_scans` and `zones`. |
| 4 Frontend load | Items 9, 10, 11, 15. | Smaller first-load JS than the Phase 0 build; LCP under 2.5 s on `/`; no direct `fetch` left in map components. |
| 5 Responsive | Items 14, 16. | No horizontal scroll and usable panels at 375 and 768 px. |

Each phase ends by re-running the baseline table and `npm run lint` / `npm run build`.

## Status
**Final validation and B1/B2 fix, 2026-12-12.** See `FINAL_TEST_REPORT.md`. Found that the heatmap's weather requests used up Open-Meteo's free limits, so the heatmap showed fallback-weather risk as real (B1), and the point popup showed the heatmap value instead of the model's (B2). Fixed: paced weather fetch, 3 h refresh, cool-down after a 429, `weather_degraded`/`source` on `/heatmap`, real-weather heatmap kept up to 6 h, home banner, popup uses `/predict`. Note: this replaces item 5's 4-thread weather fetch with paced chunks (first heatmap after start takes ~2.5 min). Uncommitted.

**Phase 5 (Responsive) implemented, 2026-12-12; both criteria pass on the pages measured. Uncommitted; all five phases now done except the open blockers below.**
Changes (item 14): `Navbar.tsx` (hamburger menu below 1024 px, links no longer cut off); `ForestFilter.tsx` (narrower, scrolls, max 45% height on phones); `TopRisksPanel.tsx` and `Legend.tsx` (hidden below 768 px); `forest-ops/page.tsx` and `gis-portal/page.tsx` (sidebar is an overlay on phones, closed by default, with a toggle; narrower right-hand info panels); `deforestation/page.tsx` and `gis/page.tsx` (detail panel `w-full max-w-*`, 2-column stat grid on phones); `monitoring/page.tsx` (single-column below 1024 px, smaller padding); new `src/hooks/useIsMobile.ts`. Item 16: gzip was added in Phase 2; the sklearn pickle warning is left until the model swap (as planned); index React keys not changed.

| Acceptance criterion | Result |
|---|---|
| No horizontal scroll at 375 px | **Pass**: `scrollWidth` = 375 on `/`, forest-ops, gis-portal, monitoring, deforestation, encroachment, region-analysis, model-explanation, research. |
| No horizontal scroll at 768 px | **Pass**: no overflow on `/`, forest-ops, gis-portal, monitoring, deforestation, encroachment, region-analysis (the monitoring scrollbar seen in Phase 0 is gone). |
| Usable panels at 375 and 768 px | **Mostly pass**: nav reachable, sidebars toggle, monitoring and 768 px layouts fit. See caveats for 375 px. |
`tsc` clean, `npm run build` succeeds, lint 37 errors (unchanged) / 45 warnings (+1).

**Blockers / caveats**
- At 375 px the right-hand info panels on forest-ops and gis-portal still cover much of the map; the home reserve list is tall. Usable but not polished; a collapsible info panel would fix it.
- Pages with data (zones, history, alerts, charts) were checked without a backend, so layouts of filled tables/charts at 375 px were not seen. `/gis` and `/admin` were not checked.
- Basemap tiles show an "API KEY REQUIRED" watermark (key not configured), unrelated to layout.

**Phase 4 (Frontend load) implemented, 2026-12-12; all three criteria pass on the measured metric (see caveat). Uncommitted; no other phase started.**
Changes: new `frontend/src/hooks/useQueryFetch.ts` (map components load data through React Query: cached, de-duplicated; no direct `fetch` left in the 10 map components, item 10); `refetchIntervalInBackground: false` in `useAlerts`, `useFirms`, `useHeatmap` (item 11); `constants.ts` default API URL `127.0.0.1` in dev (item 15); item 9 (smaller first load): framer-motion switched to `LazyMotion` + `m` (`domAnimation` in `Providers.tsx`, `domMax` only on `/encroachment`, which uses `layoutId`), and `PredictionModal` on `/` loaded with `next/dynamic`. Map components were already dynamic. The 20-40 KB pages were not split.

Metric: gzipped size of the script tags in each route's prerendered HTML (the browser's resource count is inflated by link prefetch of other routes, so it was not used for this).
| Route | Before (gz) | After (gz) |
|---|---|---|
| `/` | 247 KB | **234 KB** |
| `/forest-ops` | 256 KB | 250 KB |
| `/gis-portal` | 247 KB | 241 KB |
| `/deforestation` | 243 KB | 237 KB |
| `/monitoring` | 241 KB | 235 KB |

| Acceptance criterion | Result |
|---|---|
| No direct `fetch` left in map components | Pass (other components such as `Chatbot`, `AuthProvider`, `TopRisksPanel` still use `fetch`). |
| Smaller first-load JS | Pass: 5% smaller on `/` (247 -> 234 KB gz), 2-3% on others. Note: "before" was measured on this phase's own earlier build, because Phase 0 did not record this metric. |
| LCP under 2.5 s on `/` | Pass: 380-424 ms (localhost, single runs, backend off; one stray run read 1,376 ms). |
`tsc` clean, `npm run build` succeeds, lint 37 errors (unchanged) / 44 warnings (was 38; 6 are `exhaustive-deps` for the stable `qf` callback). `/` and `/encroachment` render in the browser.

**Blockers / caveats**
- Savings are small: most first-load weight is the React/Next runtime. Larger cuts would need splitting the big pages or replacing libraries.
- Map pages were not exercised with a live backend, and animation behaviour was only checked by eye on `/` and `/encroachment` rendering, not every panel.
- Map loader data is now cached for 5 minutes per browser session.

**Phase 3 (Background and data) implemented, 2026-12-12; one criterion could not be measured (see blockers). Uncommitted; no other phase started.**
Changes: `backend/routers/monitoring.py` (`POST /scan-all` now returns 202 with a `job_id` and runs in a background thread; new `GET /scan-all/{job_id}` for progress and the result in the old response shape; last 50 jobs kept in memory), `backend/services/geo_fence.py` (shapely `STRtree` zone lookup, first matching zone in file order as before; alert de-duplication through a key set instead of a scan per detection), `backend/services/database.py` (new indexes `idx_scan_zone_date` on `monitoring_scans(zone_id, created_at DESC)` and `idx_zones_type` on `zones(type)`; the existing `idx_zones_geom`, `idx_scan_zone`, `idx_scan_date` were already present).

| Acceptance criterion | Result |
|---|---|
| `scan-all` returns immediately with a job id | **Pass**: 202 in 21 ms with `job_id`; poll returns `done`; unknown job returns 404. Ran against no database, so the job scanned 0 zones; real scan duration was not measured. |
| No request over 5 s | **Pass** on the 7 endpoints re-timed: slowest 397 ms (region-analysis cold), `/predict` 213 ms, `/heatmap` 5 ms. Database-backed routes not measurable here. |
| `EXPLAIN` shows index use on `monitoring_scans` and `zones` | **Not measured** (blocker below). |
Also: STRtree lookup matched the old linear scan on 20,004 test points (0 mismatches, 4 zones in the data file, 0.32 s vs 1.14 s).

**Blockers / caveats**
- A local PostgreSQL 17 service is running on port 5432, but no `DATABASE_URL` or credentials for it exist in the project and I did not guess any. `EXPLAIN` and the new indexes were therefore not run against a real database. Provide a local or throw-away `DATABASE_URL` (with PostGIS) to close this; the indexes are created automatically on the next connected start (`CREATE INDEX IF NOT EXISTS`, so a connected start on any real database, including Neon, will create them).
- `POST /scan-all` response shape changed (job id instead of results); nothing in the frontend calls it.
- Alerts are now also de-duplicated within one check cycle (previously only against earlier cycles).
- Job state is in memory: lost on restart and not shared between server processes.

Phase 1 complete (see below). **Phase 2 (Backend speed) implemented and validated, 2026-12-11. Uncommitted; no other phase started.**

Phase 2 changes: new `backend/services/ttl_cache.py`; `backend/routers/predict.py` (10-min cache by 0.1 deg cell, never caches degraded weather, 5-min backoff after a model failure); `backend/routers/region_analysis.py` (5-min per-region cache wrapper; existing logic untouched); `backend/routers/heatmap.py` (shapely prepared geometry, no per-request re-filtering, refresh computed outside the lock); `wildfire_engine/inference/predictor.py` (heatmap weather chunks fetched by 4 threads); `wildfire_engine/weather/client.py` (reused HTTP session); `backend/main.py` (GZip middleware, background model/polygon warm-up).

| Acceptance criterion | Before (Phase 0) | After | Result |
|---|---|---|---|
| `/heatmap` under 20 ms | 87 ms (0 points) | **4-11 ms**, 1,075 points | Pass |
| `/predict` warm under 150 ms | 1.1-2.4 s | **1-2 ms** (cache or fallback) | Pass |
| `/predict` cold under 2 s | 10.4 s (first call) | **~210-220 ms** with the fallback path; with a 1 s fake model: 1,001 ms first call, 0 ms repeats, same 0.1 deg cell also 0 ms | Pass (real model not measurable, see blockers) |
| region-analysis cached under 300 ms | 2.2 s | cold **404 ms**, cached **1 ms** | Pass (cached); cold slightly above, fallback path |
| gzip | none | `Content-Encoding: gzip` when requested | Pass |
Backend import and server start verified. No frontend change, so no frontend build was needed.

**Model update (2026-12-12, user-approved):** the parent repo's `models/v2/xgboost_v2.pkl` (9 features, 1.3 MB) is now the served v2 model (`wildfire_engine/inference/predictor.py` wraps a bare estimator into the bundle; override with env `WILDFIRE_V2_MODEL`). `pyarrow` and `loguru` were installed into `WILDFIRE_WEB/venv` and added to `backend/requirements.txt`. Real-model results with live weather: `/heatmap` 1,102 points (40 ms first call), `/predict` cold 229 ms then 2 ms cached (`model_version: v2-9f`, `weather_degraded: false`), region-analysis cold 421 ms then 2 ms. This removes the `lightgbm` blocker below for `/predict` and `/heatmap`; the 217 MB `production_model.pkl` remains unusable without `lightgbm`. Docker/Render images do not contain the parent `models/v2` or `data/v2`, so they still use the legacy fallback.

**xgboost_v2 everywhere (2026-12-12):** the model and the v2 grid are copied into `WILDFIRE_WEB/models/v2/xgboost_v2.pkl` and `data/v2/india_spatial_grid_v2.parquet` (the parent repo is untouched and stays as a fallback path). `predictor.py` falls back to identical in-app feature math when the parent `src/` is absent (verified equal to `src.features.shared_features` on 500 random rows), so Docker/Render builds can use the model; `.gitignore` now tracks only `xgboost_v2.pkl` under `models/v2/`. `model_info.py`, `.env.example` and `CLAUDE.md` updated. Not yet verified: an actual Docker build, and `pyarrow` is in `backend/requirements.txt` while `loguru` is no longer needed by the app (harmless).
During the final check the live weather API (Open-Meteo) returned "Hourly API request limit exceeded" because of repeated test runs, and `/predict` correctly reported `weather_degraded: true`. This is the first end-to-end proof of the degraded-weather flag from Phase 1; real-weather timings above were taken before the limit was hit.

**Blockers / caveats**
- `lightgbm` is missing from the venv, so the real model never loads here. Cold `/predict` and region-analysis numbers therefore measure the synthetic fallback; the cache was proven with a slow fake predictor, not the real model or the live weather API.
- Concurrent heatmap weather fetch could not be timed against the live model path (same reason); the code path runs only when the predictor loads.
- Weather results are cached up to 10 minutes per ~11 km cell, so `/predict` shows slightly older weather; this is the intended trade-off.
- Phase 1 status and results below are unchanged except for the correction noted there.

### Phase 1
**Phase 1 (Correctness) implemented and validated, 2026-12-11. Uncommitted; no other phase started.**
Changes: `backend/routers/heatmap.py` (model flag from env `HEATMAP_USE_MODEL`, seasonal floor, correct predictor import), `backend/routers/predict.py` (correct predictor import), `wildfire_engine/weather/client.py` (`degraded` flag), `wildfire_engine/inference/predictor.py` (`weather_degraded` field only), `backend/services/database.py` (`query_strict`, `DatabaseUnavailable`), `backend/routers/gis.py` and `monitoring.py` (503 on DB failure), new `frontend/src/lib/fetchJson.ts` and `frontend/src/app/error.tsx`, `frontend/src/app/monitoring/page.tsx` (error banner), `frontend/src/components/overlays/PredictionModal.tsx` (degraded-weather notice).

| Acceptance criterion | Result |
|---|---|
| `/heatmap` returns more than 0 points in every month | Before: 0 points (December). After: **1,075 points** in December. Other months not run; the seasonal floor of 0.25 keeps all months above the cutoff by construction. |
| Weather failure shows a visible warning | Unit-verified: failed weather returns `degraded: true` (single and batch); modal shows an amber notice when `weather_degraded` is true. Not seen end to end (see blockers). |
| Backend stopped shows an error state, not a blank page | **Pass**: monitoring page shows "Could not load some data: Cannot reach the server". |
| DB outage returns 503 | **Pass**: `/gis/map-data` and `/monitoring/history` return 503; page shows "Database unavailable". |
Also: `tsc --noEmit` clean and `npm run build` succeeds.

**Blockers / notes**
- Correction (found in Phase 2): `wildfire_engine/inference/__init__.py` already exports the predictor *object*, so the old `from wildfire_engine.inference import predictor` import was equivalent and not a bug. The synthetic fallback seen at baseline was caused by `No module named 'lightgbm'` in this venv (the real model cannot load here). The import change in `heatmap.py`/`predict.py` is harmless but was not a fix. Installing lightgbm was not done (model is a placeholder), so the live model path and weather notice cannot be seen end to end here.
- Other routes still use `query()`, which returns `[]` on DB failure; converting them belongs to later phases.
- `error.tsx` is in place but was not triggered by a real render error.
