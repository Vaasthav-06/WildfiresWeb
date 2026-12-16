# Test Report: production readiness work (16 Dec 2026)

All results below were measured on 16 Dec 2026 on the development machine (Windows 11, 16 logical CPUs, 15 GB RAM, Python 3.12, Node 24). Setup: backend on `127.0.0.1:8000` with the live Neon database, FIRMS and Sentinel keys, heatmap read from the GitHub snapshot (no grid weather calls). Single runs, not averages. Outside services were not stress-tested. Earlier results are in `WEBSITE_AUDIT.md` and `FINAL_TEST_REPORT.md`.

## 1. Automated checks
| Check | Result |
|---|---|
| Backend tests `venv\Scripts\python.exe -m unittest discover -s backend/tests -t .` | **24 tests, all pass** (offline: no database, no outside services) |
| What they cover | production refuses a missing `JWT_SECRET`; random secret otherwise; API docs off in production; refresh token rejected as access token and vice versa; token signed with the old public default rejected; login answers 503 when the database is down; lockout after 5 failed logins; admin routes need login (incl. `scan-all`, `monitoring/encroachment`); unknown user role rejected; chat length cap (1,000) and rate limit (429 + `Retry-After`); honest chat text when the chatbot is off; `/predict` coordinate range; report language; tile `z/x/y` range; per-visitor limiter; 6 public database routes answer 503 (not empty data) when the database is down; `/ready` without a database; DB pool replaces dead connections, does not reuse stale ones, and waits instead of failing; daily satellite budget; reserve-analysis labels equal the 8 map bands; security headers |
| `npx tsc --noEmit` | clean |
| `npm run lint` | 32 errors, 24 warnings **before and after** (no new problems; existing ones are `no-explicit-any` and React hook rules) |
| `npm run build` (today's mode, `NEXT_PUBLIC_API_URL` from `.env.local`) | succeeds, 16 pages |
| `npm run build` with `NEXT_PUBLIC_API_URL=""` (server mode) | succeeds; the bundle contains `"".trim()...` as the API base, so calls go to `/api/...` on the same address |
| Shell scripts (`bash -n`) | 4/4 syntax OK |
| `deploy/server/docker-compose.yml` | parses (5 services); **not run** (no Docker here) |

## 2. Speed before and after
### Single requests (ms; first / second / third call)
| Endpoint | Before | After |
|---|---|---|
| `/api/v1/heatmap` | 27 / 12 / 11 | 12 / 11 / 11 |
| `/api/v1/model-info` | 555 / 29 / 11 | 74 / 31 / 34 |
| `/api/v1/predict` (live weather, then cached) | 1,496 / 5 / 3 | 1,395 / 5 / 3 |
| `/api/v1/region-analysis/kukrail` | 282 / 4 / 3 | 289 / 4 / 3 |
| `/api/v1/firms` (~1,000 detections) | 143 / 129 / 116 | **58 / 40 / 39 / 38** (JSON encoded once per data update) |
| `/api/v1/gis/map-data` (Neon) | 292 / 270 / 280 | 271 / **25 / 4** (2-minute cache) |
| `/api/v1/monitoring/history` (Neon, not cached) | 298 / 236 / 240 | 285 / 240 / 256 |
| `/api/v1/deforestation/zones` | 476 / 5 / 4 | 498 / 6 / 28 |
Other endpoints (`/health`, fences, fires, alerts, encroachment regions, search, limits) stayed within 2–64 ms. The first `/predict` and region-analysis call waits for Open-Meteo; that time is outside the app.

### Many users at once (6 cached endpoints mixed: heatmap, model-info, gis/map-data, deforestation/zones, fences, health)
| Users at once | Requests | Errors before | Errors after | p95 before | p95 after | Requests/s before | after |
|---|---|---|---|---|---|---|---|
| 10 | 60 | 0 | 0 | 3,963 ms | 965 ms | 13.6 | 44.7 |
| 50 | 300 | **27 (503)** | **0** | 4,254 ms | 362 ms | 42.0 | 173.2 |
| 100 | 600 | **58 (503)** | **0** | 4,314 ms | 621 ms | 55.8 | 181.7 |
Cause of the old errors (seen in the log): `connection pool exhausted`. Cause of the old ~4 s waits: connections beyond the first two were closed after each request, so busy moments reopened TLS connections to Neon in Singapore.

Database endpoint with no cache (`/monitoring/history`), 50 users at once, 200 requests: **0 errors**, p50 1.33–1.35 s, p95 1.6–1.8 s (requests now wait for one of the 10 connections). Not measured before the change on this endpoint alone.

### Memory
| Process | Measured |
|---|---|
| Backend after start-up | 391 MB; 413–434 MB after the load tests |
| Chatbot extra (`RAG_ENABLED=1`) | +338 MB |
| Frontend (Node standalone, all pages loaded) | 98 MB |

## 3. Functional checks with the real services
| Check | Result |
|---|---|
| All 16 API endpoints in the speed table | 200 after the changes |
| `/ready` | `ready`: database ok, model loaded, heatmap 1,115 points, FIRMS fetched 28 s before, satellite budget 0/300, chatbot off |
| Login flow (test admin from `.env`) after the DB pool sat idle 3 min | login 200; `/me` with access token 200; `/me` with refresh token 401; refresh 200; refresh with access token 401; admin stats 200; wrong password 401 |
| Bug found and fixed during testing | after the load test Neon closed the 10 idle connections and login got 503 (all 3 retries took dead connections). Fix: idle connections older than 2 min are not reused, and one dead connection clears the idle list. Re-tested: pass. |
| Chatbot with `RAG_ENABLED=1` | answers from the knowledge file ("Explain Risk", 2 sources); index rebuilt from `wildfire_knowledge.json` (20 documents) with tracked `metadata.json` |
| Dashboard in the browser (dev frontend + local backend) | heatmap drawn; attribution shows Open-Meteo (CC BY 4.0) and NASA FIRMS credit |
| Reserve Risk Analysis (Corbett) | score 33.1% now labelled **Low** in the card and header (8 map bands; before: "Moderate"); weather panel shows the Open-Meteo credit; tooltips show names normally after escaping |
| Production frontend (standalone), 8 pages | all 200; headers `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` present |
| Backend headers | `nosniff`, `DENY`, `strict-origin-when-cross-origin` on every response; HSTS only with `APP_ENV=production` |

## 4. Security scan
`npm audit --omit=dev`: 42 advisories (3 critical, 25 high, 14 moderate).
- **next 16.2.10**: several critical/high advisories (remote code execution in image optimization, SSRF, cache poisoning). **Upgraded to 16.5.2** (with `eslint-config-next` 16.5.2) after owner approval; see §6. After the upgrade: **38 advisories (2 critical, 22 high, 14 moderate), none in `next`**. The 2 critical ones (`cross-spawn`, `proxy-addr`) come only through `eslint` and the `shadcn` CLI, not through the served pages.
- `shadcn` (a code-generator CLI listed under `dependencies`) pulls in MCP SDK, hono, express parts (`proxy-addr`, `body-parser`, `cross-spawn`...). They are not part of the pages served to visitors; moving `shadcn` to `devDependencies` removes them from production installs.
- `deck.gl` chain (`@loaders.gl/*`, `image-size`, `fflate`): fix needs a major version change; the app does not load untrusted 3D/zip files, so the risk is low. Not changed.
- Python: `pip-audit` was **not run** (installing it needs approval). Known note: `ecdsa` (used by `python-jose`) has an advisory that does not affect HS256 tokens.

## 5. Not tested (and why)
| Item | Reason |
|---|---|
| Docker builds, compose stack, Nginx config, CSP, certificate script | Docker is not installed on this machine. First run must be on the institute VM (or after installing Docker Desktop). |
| Render/Vercel deployment of the new code | nothing was pushed or deployed. |
| Per-visitor limits behind Render's proxy | Render's `X-Forwarded-For` format was not checked; the daily satellite budget and login lockout per e-mail work regardless. |
| New satellite scan through the budget/limits on the live service | avoided: it spends Copernicus quota and writes to the live database. Covered by unit tests. |
| Database move scripts | must not run before deployment day. |
| Other browsers (Firefox, Safari), real phones | only the built-in Chromium browser pane was available. |
| Load from another network, through TLS | needs the server. |

## 6. Next.js security update (16 Dec 2026, owner-approved)
| Check | Result |
|---|---|
| `npm install --save-exact next@16.5.2 eslint-config-next@16.5.2` | installed; no removed experimental flag is used in `next.config.mjs` (checked against the 16.x upgrade guide) |
| `npm run build` | succeeds on Next.js 16.5.2 (Turbopack), 16 pages |
| `npx tsc --noEmit` | clean |
| `npm run lint` | 32 errors, 24 warnings (unchanged) |
| `npm audit --omit=dev` | 38 advisories, 2 critical (dev tools only), no `next` advisory left |
| Pages on the dev server with the local backend | `/`, `/gis-portal`, `/monitoring`, `/deforestation`, `/encroachment`, `/forest-ops`, `/model-explanation`, `/research`, `/login` all 200; dashboard heatmap and top-risk panel drawn; Reserve Risk Analysis card shows 31.8% "Low" |
| Side effect | `next dev` 16.5.2 rewrites `frontend/AGENTS.md` with its own agent-rules block (expected; keep it with the commit) |

