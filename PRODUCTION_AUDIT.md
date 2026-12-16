# Production Audit: Wildfire website (WILDFIRE_WEB)

Audit date: 16 Dec 2026. Scope: backend, frontend, database, outside services, deployment files. The status of each issue after the fixes is in `PRODUCTION_READINESS_REPORT.md` §3; measurements are in `TEST_REPORT.md`.

Severity: **Critical** = must fix before going live; **High** = serious risk or broken feature; **Medium** = should fix; **Low** = nice to have.

## 1. Issues found (Phase 1)

### Critical (must fix before going live)
| ID | Problem | Where | Fix |
|---|---|---|---|
| C1 | Anyone can use up the free satellite quota and fill the database. `POST /monitoring/scan`, `POST /monitoring/scan-all` (starts a new thread on every call, no limit), `GET /monitoring/encroachment/{id}`, `GET /monitoring/ndvi-image` and `POST /deforestation/analyze-area` need no login and call Copernicus Sentinel Hub. The free tier allows about 10,000 processing units and 10,000 requests a month (to be confirmed, see §3). | `routers/monitoring.py`, `routers/deforestation.py` | Limit per IP and a daily budget for the whole server. `scan-all` for admins only. At most 2 scans at a time (as `analyze-area` already does). |
| C2 | There is no rate limiting anywhere: unlimited login attempts, `/chat` messages of any length, and a new PDF built on every `/reports` call. | whole API | Nginx `limit_req` by route group, plus a small in-app limiter and lockout for `/auth/login`. No new package. |
| C3 | The frontend calls `http://localhost:8000` in production unless `NEXT_PUBLIC_API_URL` is set **at build time**. `docker-compose.yml` sets it only when the container runs, which does nothing, and `frontend/Dockerfile` has no build argument for it. On the subdomain every API call would fail. | `frontend/src/lib/constants.ts`, `frontend/Dockerfile`, `deploy/docker-compose.yml` | Serve the API on the same address (`https://<subdomain>/api/...` through Nginx). Allow an empty base URL. Add `ARG NEXT_PUBLIC_API_URL`. |
| C4 | The Docker setup is not ready and has never been built. `.dockerignore` does not exclude `venv/` (2.1 GB) or `data/cache/`. The 2.07 GB of imagery GeoTIFFs and `models/lc_rf_*.joblib` are git-ignored, so a build from git has no encroachment data. The compose file has no database, no volumes, no secrets and no resource limits. The frontend image uses Node 20, which reached end of life in April 2026. | `deploy/*`, `.dockerignore`, `frontend/Dockerfile` | New production compose file (Nginx, frontend, backend, PostGIS, named volumes, health checks, limits, restart policy). Imagery mounted as a volume. Node 22 LTS. |
| C5 | If `JWT_SECRET` is missing, the code silently uses a public default string, so anyone could create an admin token. The compose file and `render.yaml` as written do not pass the secret through. | `services/auth_service.py` | Refuse to start in production without a strong secret (32+ characters). |

### High
| ID | Problem | Where | Fix |
|---|---|---|---|
| H1 | **The chatbot never works.** `chat.py` reads the retriever's `_model`/`_index` at import time, when they are always `None` (`preload()` is never called). `metadata.pkl` is git-ignored, so it is never deployed. Every answer is the canned "free tier" message. Meanwhile the image installs torch, sentence-transformers and catboost (several GB). | `routers/chat.py`, `rag/retriever.py`, `deploy/Dockerfile` | Decided: see `IMPLEMENTATION_PLAN.md` (Decisions). |
| H2 | Packages the app needs are not all listed. `pandas` is missing from `requirements.txt` and works only because catboost, which the app does not use, pulls it in. `xgboost` and `faiss` are installed by hand in the Dockerfile. Every version is open-ended (`>=`), so two builds can differ. | `backend/requirements.txt`, `deploy/Dockerfile` | A pinned `requirements.txt` with only the packages the app uses (taken from the working venv). |
| H3 | Database pool: when all 10 connections are busy, a request fails at once with `PoolError` instead of waiting (the API runs up to 40 request threads). `execute()` does not retry dropped connections. There is no query or connect timeout. | `services/database.py` | Wait for a connection (with a time limit), retry once on a dropped connection, `statement_timeout`/`connect_timeout`. |
| H4 | Database outages are still hidden (old B4): login answers 401 "wrong password", and `/gis/pois`, `/gis/zones/{id}`, `/monitoring/zone/{id}`, CSV export and the admin lists answer `[]` with status 200. | `auth_service.py`, `gis.py`, `monitoring.py`, `admin.py` | Use `query_strict` and answer 503. |
| H5 | No security headers (HSTS, CSP, X-Frame-Options, nosniff, Referrer-Policy). FastAPI's `/docs` and `/openapi.json` are public. | `backend/main.py`, `next.config.mjs`, Nginx | Headers in Nginx and Next. Turn the docs pages off in production through an env setting. |
| H6 | **Map boundaries.** The India outline (Natural Earth 1:10m) and Esri's boundary labels are not the official Survey of India boundary. On an Indian institute's official subdomain this may break national mapping rules. | maps, `india_ne10m_mainland.geojson` | The institute must decide. This is a go-live blocker, not a code fix (it would also touch the paper's domain, so it is not changed here). |
| H7 | Terms of outside services: Open-Meteo's free tier is **non-commercial only and requires CC BY 4.0 attribution** (verified). Esri World Imagery terms could not be verified, and an "API KEY REQUIRED" watermark was seen earlier. FIRMS citation terms are not stated. | maps, footer | Add attribution lines. The institute confirms non-commercial use. Possibly an Esri key. |
| H8 | The live site depends on personal accounts: the heatmap file comes from a personal GitHub repo (`raw.githubusercontent.com`, built by personal Actions), the database is on a personal Neon project (Singapore), and the API keys are personal. | `deploy/Dockerfile`, `.env` | Decided: see `IMPLEMENTATION_PLAN.md` (Decisions). |
| H9 | `CLAUDE.md` says keys were once committed to git history. `.env` also holds an admin test password. | secrets | Rotate the FIRMS, Sentinel Hub, database and JWT secrets before going live (done by the owner; steps in `DEPLOYMENT_GUIDE.md`). |
| H10 | Possible stored XSS: about 20 Leaflet `bindTooltip`/`bindPopup` calls put names into HTML without escaping (OSM names, database zone names, admin input). Only `VegetationMap.tsx` escapes them. | `components/**` (e.g. `GISZoneMap.tsx`, `AlertMarkerLayer.tsx`, `GisMap.tsx`, `ChangeMap.tsx`) | Reuse its `escapeHtml` helper in every tooltip. The look stays the same. |

### Medium
| ID | Problem | Fix |
|---|---|---|
| M1 | Access and refresh tokens look the same (no `type` claim), so the 7-day refresh token also works as an access token. The frontend never refreshes, so admins are logged out without notice after 15 minutes. | Add a `type` claim and check it. Refresh silently in `AuthProvider.tsx`. |
| M2 | Inputs are not checked: `/predict` lat/lon have no range, `/chat` message length has no cap, the encroachment tile `z/x/y` values have no range (fills the cache), admin `PUT` takes any `dict` (role not checked), zone GeoJSON is not checked, report `lang` accepts anything. | Pydantic limits and Literal types. |
| M3 | The background workers (heatmap, FIRMS, geo-fence, encroachment warm-up) and the caches live inside the one process. Running several uvicorn workers would duplicate them. Scan jobs are lost on restart. | Run one worker on purpose (documented). Add an env switch for the workers. |
| M4 | **Risk labels do not match.** `/region-analysis` uses 5 bands (Low <20, Moderate <40, High <65 …) while the map and `settings.RISK_TIERS` use 8, so 30% shows as "Moderate" on one page and "Low" on another. | Take the label from `RISK_TIERS`. |
| M5 | When the Sentinel login fails, every `/monitoring/provider` call tries again (up to 15 s, holding a lock). | Remember the failure for a few minutes. |
| M6 | The first FIRMS download holds a lock for up to 45 s while other requests wait. A missing FRP value is shown as `0`. | Send "loading" without waiting. Show a missing FRP as "not reported". |
| M7 | PDF reports are built again on every request. | Cache each PDF for a few minutes. |
| M8 | `/health` always says ok. There is no readiness check (database, model, heatmap age, FIRMS age). | Keep `/health` as the "is it running" check. Add `/ready` with details (no secrets). |
| M9 | Logs are plain text with no request info and no rotation (Docker keeps logs forever by default). | Access-log format and Docker log-size limits. |
| M10 | Memory use was never measured: the tile cache holds 2,000 PNGs, rasters stay open, models load at start. | Measure in Phase 4. Shrink the cache if needed. |
| M11 | `/monitoring/encroachment/{id}` returns fixed "risk_level" values (85/60/30) that look like measured scores. No page calls it. | Remove it (needs owner approval). |
| M12 | The site description says "Real-time wildfire prediction" although the model is a placeholder. The chatbot text mentions "free tier". | Honest wording, same layout. |
| M13 | No automated tests. Lint shows 37 errors. | Basic API tests (§5). |
| M14 | CORS allows every method and header with credentials. `render.yaml` lists old Vercel and Render addresses. | Only the methods and headers in use, only the subdomain. |

### Low
L1: Unused code: `ZoneOverlay.tsx`, `NDVIMap.tsx`, `GeoFenceMap.tsx` (they call admin-only APIs), the unused monitoring scheduler, the `get_user_by_id(0)` leftover, the unused env var `MODEL_PATH`, the catboost install. Removal only with owner approval. · L2: Old pages `/gis` and `/geo-fencing` are public but not linked (correction after the audit: `/forest-ops` is the live Reserve Risk Analysis page, reached through the `/region-analysis` redirect). · L3: Google Fonts loads from a CSS `@import` (outside dependency that blocks drawing); `next/font` would host it locally. · L4: Old B6 (heatmap fetched twice), B7/B8 (layout at 1024/375 px). · L5: The `ecdsa` package used by `python-jose` has a known advisory; it is not used with HS256 (note only, no upgrade). · L6: The monitoring CSV is built with f-strings and no quoting; use the `csv` module.

### Data authenticity (checked in code)
- OK: live fires come from the NASA FIRMS area API (VIIRS NOAA-20/21, S-NPP, MODIS), with `fetched_at` shown. The heatmap carries `generated_at`/`source` and a "pending/unavailable" state, so weather is never invented (`WeatherUnavailable`). NDVI pages come from Sentinel-2. Model metrics come from the parent repo's `model_metrics.json`. Nothing in the frontend source uses `Math.random`.
- To fix: M4, M11, M12, FRP shown as 0 (M6), attribution (H7).
- To check page by page in Phase 4: each page states its source and last-updated time, and cached data is labelled.

---

## 2. Corrections to the stated deployment details
| Item | Stated requirement | Measured / found |
|---|---|---|
| Geospatial data | ~2.2 GB | `data/imagery` GeoTIFFs **2.07 GB**, **not in git**, so they must be copied to the server by hand. Plus the growing analysis cache `data/cache` (63 MB now) and 76 MB of static map/land-cover files built into the frontend. Models 42 MB (`lc_rf_*.joblib` also not in git). |
| Database | PostgreSQL on the server | Today it is **Neon cloud (Singapore)**. **PostGIS is required, not optional**: the code uses `ST_AsGeoJSON`, `ST_Intersects`, `ST_SimplifyPreserveTopology` and `ST_GeomFromGeoJSON`. The data is small (a few reserves, yearly NDVI, scans, users). |
| Heatmap | (not mentioned) | Built 4 times a day by GitHub Actions on a personal repo and downloaded from `raw.githubusercontent.com`. |
| Outbound internet | "required external APIs" | Server: `firms.modaps.eosdis.nasa.gov`, `api.open-meteo.com`, `identity.dataspace.copernicus.eu`, `sh.dataspace.copernicus.eu`, `raw.githubusercontent.com` (heatmap), `huggingface.co` (only at build time, only if the chatbot is kept). Visitors' browsers: `server.arcgisonline.com`, `fonts.googleapis.com`, `api.open-meteo.com` (weather fallback). |
| Ports | — | Inbound 80/443 (and 22 for admins only). 3000/8000/5432 stay inside Docker. |
| Hardware | — | Not given yet. It will come from measured memory and CPU (Phase 4) plus a stated traffic assumption, not from a guess. Known floor today: about 2.5 GB of data, plus images and logs. |

## 3. Outside service limits (checked on the provider's pages, 16 Dec 2026)
| Service | Limit | Status |
|---|---|---|
| NASA FIRMS | 5,000 transactions per 10 min per MAP_KEY. Area API: 1–5 days. | Verified. The app uses 4 requests every 15 min, shared by all visitors, so the number of users does not matter. |
| Open-Meteo (free) | <10,000 calls a day, 5,000 an hour, 600 a minute. **Non-commercial only. CC BY 4.0 attribution.** Limits are counted per IP. | Verified. How a multi-location call is counted is **not stated**. On the server, `/predict` is cached per 0.1° cell for 10 min. The heatmap is built elsewhere (GitHub). |
| Copernicus Sentinel Hub (free) | about 10,000 PU and 10,000 requests a month, 300 a minute | **Not fully verified** (page cut off). Must be confirmed before setting the daily budget in C1. |
| Esri World Imagery | key / commercial terms / attribution | **Not verified.** |


## 4. Readiness score at audit time (out of 100)
| Area | Weight | Now | Why |
|---|---|---|---|
| Security | 20 | 6 | no rate limits, open quota endpoints, default secret, no headers, XSS risk |
| Data authenticity | 15 | 11 | real sources, but label mismatch, attribution, boundary question |
| Reliability | 15 | 8 | good caches and fallbacks; pool, hidden DB errors, shallow health check |
| Performance | 10 | 7 | earlier phases done; not tested under load |
| Deployment config | 15 | 3 | API URL broken in prod, compose not usable, never built |
| Monitoring and logs | 10 | 2 | plain logs, no readiness, no rotation |
| Testing | 10 | 2 | no automated tests |
| Documentation | 5 | 2 | deployment guide out of date |
| **Total** | 100 | **41** | **No-Go today** |

