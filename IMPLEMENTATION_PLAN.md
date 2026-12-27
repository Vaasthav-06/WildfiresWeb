# Implementation Plan

Approved 16 Dec 2026. Issue IDs (C1, H3, ...) refer to `PRODUCTION_AUDIT.md`.

**Status (16 Dec 2026):** steps 1-6 implemented and tested locally (see `TEST_REPORT.md`, `PRODUCTION_READINESS_REPORT.md`). Step 7 done: `/api/v1/firms` 3x faster, self-hosted font, menu and phone layout fixes (the doubled heatmap request no longer occurs). Step 8 (removing unused code) waits for approval. Next.js upgraded 16.2.10 -> 16.5.2 (security, owner-approved). Nothing pushed or deployed.

## 0. Main rule: one codebase, two modes (owner instruction)
Every change keeps the **current site working exactly as today** (Vercel frontend + Render backend + Neon database). The institute server is turned on **only by changing settings** (environment variables and its own deploy files), not by editing code on deployment day.

- **Defaults = today's behaviour.** Every new option reads an environment variable. If the variable is not set, the code behaves as it does now. Vercel, Render and local runs need no change.
- **Server files live apart.** New folder `deploy/server/`: `Dockerfile.backend`, `Dockerfile.frontend`, `docker-compose.yml`, `nginx/wildfire.conf`, `.env.server.example`, `scripts/` (backup, restore, Neon→PostGIS move). The existing `deploy/Dockerfile`, `deploy/render.yaml`, `deploy/docker-compose.yml` and `frontend/Dockerfile` stay **untouched**, so the Render and Vercel builds cannot break. The only shared build file changed is the root `.dockerignore` (adding `venv/`, `data/cache/`, `docs/archive/`). That is safe because Render builds from git, where those folders do not exist.
- **Safe-everywhere fixes** apply in both modes because they change nothing a normal visitor sees: escaping in tooltips, token `type` check, 503 instead of hidden DB errors, DB pool waiting and retrying, input limits, the risk-label fix, `/ready`, generous rate limits.

| Setting (env var) | Today / Render / Vercel (default, unchanged) | Institute server (`.env.server.example`) |
|---|---|---|
| `NEXT_PUBLIC_API_URL` (build time) | Render URL on Vercel; `127.0.0.1:8000` locally | empty = same address (`https://<subdomain>/api` via Nginx) |
| `DATABASE_URL` | Neon | Neon at first; later `postgresql://…@db:5432/…` (PostGIS profile) |
| `ALLOWED_ORIGINS` | as now | `https://<subdomain>` only |
| `APP_ENV` | unset (= current behaviour) | `production`: API docs off, strict startup checks |
| `JWT_SECRET` | as now; **if missing**, a random per-process secret is used plus a warning (stops token forging without taking the site down) | required (start refuses without it) |
| `RAG_ENABLED` (chatbot) | `0`: Render free tier has 512 MB, and loading the model could crash it; shows an honest "not available here" message | `1`: model and index preloaded |
| `HEATMAP_SNAPSHOT_URL` | the current GitHub raw URL (Dockerfile default kept) | same, or an institute repo later |
| `RUN_BACKGROUND_WORKERS` | `1` | `1` (one backend process) |
| `RATE_LIMIT_*`, `SAT_DAILY_BUDGET` | generous defaults (normal use is never limited) | tuned values; Nginx also limits |
| `DB_POOL_MAX`, `DB_STATEMENT_TIMEOUT_MS` | 10 / 30000 | from measurements |
| `LOG_FORMAT` | `plain` | `json` (rotated by Docker) |

`DEPLOYMENT_GUIDE.md` will end with a **switch-over checklist**: which settings to change, in what order, and how to switch back.

## 4. Implementation plan (Phase 3, after approval, in this order)
Each step ends with a check (§5) before the issue is marked resolved. No change to the UI design, models, datasets or results.

1. **Security** (C2, C5, H5, H10, M1, M2, M14): `backend/main.py` (startup check, docs off in prod, CORS), `services/auth_service.py` + `routers/auth.py` + `middleware/auth_middleware.py` (token type, login lockout, 503 on DB failure), new small `backend/middleware/rate_limit.py` (in memory, no new package), input limits in the routers and `schemas/auth_schemas.py`, `escapeHtml` in the tooltip components, `AuthProvider.tsx` refresh. *Benefit:* closes brute force, token forging and XSS. *Risk:* low. Tooltips look the same.
2. **Quota protection** (C1, M5, M7): `routers/monitoring.py`, `routers/deforestation.py`, `services/satellite_provider.py`, `routers/reports.py`. *Risk:* visitors who hit a limit see a clear "try later" message.
3. **Reliability and database** (H3, H4, M3, M6, M8, M9, L6): `services/database.py`, `gis.py`, `admin.py`, `monitoring.py`, `services/geofence_live.py`, `services/firms.py`, `/ready` in `main.py`. *Risk:* low. The response shapes stay the same.
4. **Data integrity and attribution** (M4, M11, M12, H7 text): `routers/region_analysis.py` (reuse `RISK_TIERS`), `app/layout.tsx` metadata, attribution in the existing Leaflet attribution control and footer text, chatbot text. *Risk:* wording only.
5. **Chatbot** (H1): as decided (see Decisions below).
6. **Deployment** (C3, C4, H2, H8), all as **new files in `deploy/server/`** (existing Render/Vercel files untouched): `lib/constants.ts` (an explicitly empty `NEXT_PUBLIC_API_URL` means same address; an unset one behaves as today), `deploy/server/Dockerfile.frontend` (build arg, Node 22), `deploy/server/Dockerfile.backend` (new pinned `deploy/server/requirements.server.txt` with pandas, xgboost and faiss listed, no catboost, health check), root `.dockerignore`, `deploy/server/docker-compose.yml` (nginx, frontend, backend, optional postgis profile, imagery/cache volumes, `mem_limit`/`cpus`, `restart: unless-stopped`, log rotation), `deploy/server/nginx/wildfire.conf` (TLS, security headers and CSP, gzip, rate-limit zones, `/api` → backend, caching of static files), new `deploy/scripts/backup_db.sh` (nightly `pg_dump`, 14-day keep) and restore steps. Neon stays the live database for now. The PostGIS service sits behind a compose profile and `deploy/scripts/migrate_neon_to_postgis.sh` (`pg_dump`/`pg_restore`) is written but **not run** until deployment day and the owner's go-ahead. `render.yaml` and the old compose file stay for the free-tier demo.
   *Check that today's site is not broken:* after each step, run the backend locally with the current `.env` (Neon) and the frontend with today's settings, and confirm every page works as before. Run `npm run build` with `NEXT_PUBLIC_API_URL` unset and with it set. Nothing is pushed or deployed to Render/Vercel without owner approval.
7. **Small frontend speed-ups** (L3, L4), kept only if measured as better.
8. **Removing unused code** (L1, L2, M11), only approved files.

## 5. Checking (Phase 4) and documents (Phases 5–6)
- **Tests:** new `backend/tests/` (unittest + FastAPI TestClient; `httpx` only in a new `requirements-dev.txt`): auth (lockout, token type, missing secret), rate limits, 503 on database outage, input limits, `/ready`, risk labels. Plus `npm run build`, `tsc`, lint (no new errors).
- **Speed and load:** the same baseline table as `WEBSITE_AUDIT.md` before and after. A local load script (threads, localhost only) at 10/50/100 users at once on cached endpoints, measuring latency, errors, memory and CPU. Outside services are **not** stress-tested: they are cached or mocked.
- **Security:** `npm audit`, `pip-audit` (installing it needs owner approval), header check on the production build, XSS test with an HTML name, token-forging test.
- **Failure tests:** no database, FIRMS key removed, weather blocked (simulated), backend restart while the frontend runs.
- **Browsers and screen sizes:** the built-in browser at 375/768/1280 px. Other browsers cannot be tested here (stated in the report).
- **Docker:** **cannot run here (Docker is not installed).** Either Docker Desktop is installed locally or it is tested first on the institute VM. Until then the report will say it is untested.
- **Documents** in `WILDFIRE_WEB/`: `PRODUCTION_AUDIT.md`, `IMPLEMENTATION_PLAN.md`, `DEPLOYMENT_GUIDE.md` (DNS, TLS via certbot renewal, firewall, volumes, update/rollback by image tag, backup/restore), `INFRASTRUCTURE_REQUIREMENTS.md` (from measurements), `TEST_REPORT.md` (actual results only), `PRODUCTION_READINESS_REPORT.md` (scores, Go/No-Go). Update `docs/DEPLOYMENT.md` to point to the new guide, plus `CLAUDE.md`.

## Decisions (answered 16 Dec 2026)
- **Database:** stay on **Neon for now** so the live site keeps working. The move to PostgreSQL + PostGIS on the institute server comes **at deployment (about 15–20 days away, roughly 31 Dec 2026 – 5 Jan 2027)**. So in step 6: the production compose file uses an outside `DATABASE_URL` (Neon) by default, and the PostGIS service is ready but switched off (a compose `profile`). The migration and backup scripts are written but **not run**. The move is recorded as a pending task in `IMPLEMENTATION_PLAN.md`, `PRODUCTION_READINESS_REPORT.md`, `CLAUDE.md` and memory, so it is not forgotten.
- **Heatmap:** keep the GitHub Actions snapshot. `HEATMAP_SNAPSHOT_URL` becomes a normal setting (no longer fixed in the Dockerfile), so it can move to an institute-owned repo later.
- **Chatbot:** fix it. Read the retriever at call time and preload it at startup in a background thread. Ship the index metadata as a tracked JSON file instead of a git-ignored pickle (built by the existing `rag/build_index.py`, from `backend/knowledge/*.json` only). It turns on with `RAG_ENABLED=1` (the server). It stays off by default so the 512 MB Render instance is not put at risk, and in that case the message says honestly that chat is not available on this host. The server image keeps torch/sentence-transformers and drops catboost. Measure the extra memory in Phase 4. Add a length cap and a rate limit on `/chat`.
- **Satellite tools:** stay public, with a per-visitor limit and a daily budget for the whole server (set once the Copernicus quota is confirmed). `scan-all` becomes admin-only.
- **Still open, for the institute:** official map boundary (H6), non-commercial use under Open-Meteo's terms (H7), the subdomain name, the VM size on offer, and installing Docker somewhere for the build test.

## Pending at deployment time (do not forget)
- Move the database from Neon to PostgreSQL + PostGIS on the institute server (`deploy/server`, `postgis` profile, migration script). Run only with the owner's go-ahead. Expected around 31 Dec 2026 - 5 Jan 2027.
- Rotate FIRMS, Sentinel Hub, database and JWT secrets (H9).
- Institute answers: map boundary (H6), Open-Meteo non-commercial use (H7), subdomain, VM size.
