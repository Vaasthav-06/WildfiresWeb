# Production Readiness Report

Date: 16 Dec 2026. Covers the audit (`PRODUCTION_AUDIT.md`), the fixes (`IMPLEMENTATION_PLAN.md`), the measurements (`TEST_REPORT.md`) and the server plan (`DEPLOYMENT_GUIDE.md`, `INFRASTRUCTURE_REQUIREMENTS.md`). Rule kept throughout: the current site (Vercel + Render + Neon) works unchanged by default; the institute server is switched on by settings only.

## 00. Update of 30 Dec 2026 (read this first)
**Verdict: ready to install on the institute server.** The whole installation was rehearsed from an empty folder: install, crowd, breakdowns, updates, database move (`TEST_REPORT.md` section 10). One command does it: `deploy/server/scripts/deploy.sh` (`DEPLOYMENT_GUIDE.md` section B).

| Still open, outside the code | Who |
|---|---|
| Server, subdomain, and the answers of `DEPLOYMENT_GUIDE.md` B1 | institute IT |
| India map outline, non-commercial use of Open-Meteo, Esri map terms | institute |
| First start with the real address and certificate, then a look at all pages | on the server |

New: supported Nginx and Node versions; answers and files saved by Nginx; the site can use the institute's own certificate or stand behind its web server; watchdog; the server can make the daily map itself; containers that cannot change their own files. Known limits: one backend process; long explanations in English only; the existing service keys stay in use (owner's choice, 27 Dec 2026).

## 0. Update of 27 Dec 2026 (the sections below are from 16 Dec)
**Verdict: the software is ready to install on the institute server. The public launch is NOT READY** until the open points below are closed; none of them can be solved in the code.

| Before the launch | Who |
|---|---|
| New keys: NASA FIRMS, Copernicus, Neon password, JWT secret | owner |
| Server, subdomain, DNS; then the first real certificate and one check of all pages | institute IT |
| Decisions: India map outline, non-commercial use of Open-Meteo, Esri map terms | institute |
| Someone reads the Hindi labels (`frontend/src/lib/hindi.ts`) | owner |

**Fixed in this round**
- *Data:* Corbett and Simlipal were scored about 21-22 km outside the parks; fire counts "in India" included neighbouring countries; "All Zones Clear" was shown when NASA was down; old alerts stayed listed; service failures were called "too cloudy"; fixed weather rules were shown as the model's reasons; the vegetation report called too few years "stable".
- *Reliability:* a hanging database or NASA server froze the whole site; now only the pages that need it say so.
- *Pages:* Reserve Risk Analysis rebuilt (map click, water layer and labels work, Kukrail added); phone layout of the main map; admin page (delete asks first, real status, errors shown); main labels in Hindi.
- *Server:* five faults that would have stopped or damaged the deployment (`TEST_REPORT.md` section 8). C4 (Docker never run) and H5 (CSP never tried) are closed.

**Known limits:** one backend process; the heatmap depends on a personal GitHub repository and is hidden when older than 12 h; the chatbot and place search are switched off and on no page; long explanations are in English only; no uptime monitor yet.

### Added later on 27 Dec 2026: page-by-page check
Every number of the 8 pages was traced to its source (`TEST_REPORT.md` section 9). Main corrections: the risk model now gets the weather hour and vegetation month it was trained on; "forest loss" counts only former forest; the hidden page with invented zones is closed; limits for Copernicus and Open-Meteo hold for the whole server. **The live site keeps the old behaviour until this code is on `main`;** afterwards start the `heatmap` job once by hand on GitHub.

## 1. Verdict
| Target | Decision |
|---|---|
| Today's hosting (Vercel + Render + Neon) with these changes | **Go.** Next.js was updated to 16.5.2 (owner-approved). All changes keep today's defaults; nothing has been pushed yet. |
| Institute server | **No-Go today, Conditional Go** once the four blockers in §5 are closed. The code and files are ready; the Docker stack has never been built (no Docker on this machine). |

## 2. Score (out of 100)
| Area | Weight | Before | After | What changed / what is missing |
|---|---|---|---|---|
| Security | 20 | 6 | 16 | rate limits, login lockout, satellite budget, no forgeable default secret, token types, input limits, tooltip escaping, security headers, docs off in production, Next.js 16.5.2. Missing: key rotation, CSP not yet tried in a browser. |
| Data authenticity | 15 | 11 | 13 | risk labels match the map, Open-Meteo/FIRMS credits, missing fire power shown as "not reported", honest wording. Open: official map boundary, Esri terms. |
| Reliability | 15 | 8 | 13 | DB pool waits and recovers dead connections (0 errors at 100 users), 503 instead of hidden empty data, `/ready`, worker switch. |
| Performance | 10 | 7 | 9 | p95 4.3 s → 0.62 s at 100 users; 42 → 173 requests/s at 50 users; FIRMS 3× faster. Not measured on the server. |
| Deployment configuration | 15 | 3 | 9 | server Dockerfiles, compose, Nginx, certificates, backups, move scripts, same-address API build. Never built or run. |
| Monitoring and logs | 10 | 2 | 6 | `/ready`, JSON logs, log rotation, monitoring checklist. No uptime monitor set up yet. |
| Testing | 10 | 2 | 7 | 27 backend tests (incl. FIRMS-missing, weather-blocked, zone shapes), load tests, restart test, XSS check, layout checks. No Docker, cross-browser or server tests. |
| Documentation | 5 | 2 | 5 | audit, plan, deployment guide, requirements, test report, this report. |
| **Total** | 100 | **41** | **78** | |

## 3. Issue status (IDs from `PRODUCTION_AUDIT.md`)
| ID | Status | Checked by |
|---|---|---|
| C1 satellite quota open to anyone | **Fixed**: per-visitor limit (20/h), daily server budget (`SAT_DAILY_BUDGET` 300), max 2 at once, `scan-all` and `monitoring/encroachment` admin-only | unit tests (budget, admin) |
| C2 no rate limiting | **Fixed** in the app (login, refresh, chat, reports, predict, satellite) and in Nginx zones | unit tests; Nginx untested |
| C3 API URL broken in production build | **Fixed**: empty `NEXT_PUBLIC_API_URL` = same address; build argument in `Dockerfile.frontend` | build + bundle check |
| C4 Docker setup not ready | **Done, not verified** (`deploy/server/`) | compose file parses; no Docker here |
| C5 public default JWT secret | **Fixed** | unit tests |
| H1 chatbot never worked | **Fixed** (`RAG_ENABLED=1`; off by default for Render's 512 MB) | live answer test, +338 MB measured |
| H2 missing/unpinned packages | **Fixed for the server** (`requirements.server.txt`, pinned, pandas listed, catboost dropped). Render's `backend/requirements.txt` left as it is. | – |
| H3 DB pool fails under load | **Fixed** | load tests, idle-reconnect test |
| H4 DB outage hidden | **Fixed** (login, gis, monitoring, admin, auth users → 503) | unit tests |
| H5 headers / docs | **Fixed** (backend, Next, Nginx); CSP untested | header checks |
| H6 map boundary | **Open**: institute decision | – |
| H7 service terms | **Partly**: Open-Meteo CC BY credit and FIRMS credit added; Esri terms unverified; non-commercial use to be confirmed | browser check |
| H8 personal accounts | **Partly**: heatmap address is a setting; DB move scripted (pending); keys still personal | – |
| H9 leaked keys | **Open**: owner rotates keys (steps in `DEPLOYMENT_GUIDE.md` §G) | – |
| H10 tooltip XSS | **Fixed** in 9 map components (unused `GeoFenceMap.tsx` unchanged) | browser: names still display |
| M1 token types / silent logout | **Fixed** (type claim; frontend refreshes every 12 min) | API flow test; UI timer not observed |
| M2 input checks | **Fixed**, including zone outline shape (valid Polygon/MultiPolygon in degrees, max 50,000 points) | unit tests |
| M3 workers in one process | **Fixed**: `RUN_BACKGROUND_WORKERS`, one process documented | – |
| M4 risk labels differ | **Fixed** | unit test + browser (33.1% = Low) |
| M5 repeated Sentinel logins | **Fixed** (5 min pause after a failed login) | code only |
| M6 FRP 0 / first FIRMS lock | FRP **fixed** (`frp_reported`, "not reported"); lock kept on purpose (one NASA download at start-up instead of many) | – |
| M7 PDFs rebuilt each time | **Fixed** (5 min cache) | code only |
| M8 no readiness check | **Fixed** (`/ready`) | live + unit test |
| M9 logs | **Fixed** (`LOG_FORMAT=json`, Docker rotation) | not run in Docker |
| M10 memory unknown | **Measured** (see `INFRASTRUCTURE_REQUIREMENTS.md`); encroachment analysis peak still unmeasured | – |
| M11 fixed risk_level endpoint | **Contained** (admin-only, not deleted) | unit test |
| M12 wording | **Fixed** | – |
| M13 no tests | **Partly** (27 backend tests; no frontend test suite) | – |
| M14 CORS | **Fixed** (only used methods/headers) | – |
| L1 unused code, L2 hidden pages | **Open** (deletion needs approval; note: `/forest-ops` *is* the Reserve Risk Analysis page, reached through `/region-analysis`) | – |
| L3 Google Fonts | **Fixed**: Inter served by the site (next/font); 0 requests to Google per page (was 2) | browser check |
| L4 layout and duplicate heatmap call | **Fixed**: menu button below 1280 px (links overflowed and hid under the logo at 1024 px); reserve info panels closed by default on phones; `/gis` layer box below the header on phones. Heatmap: 1 request per load (no longer doubled) | browser checks at 375/1024/1280 px |
| New: NDVI Change page stayed broken after a server restart | **Fixed**: retries every 30 s and recovers without a reload | restart test |
| L5 `ecdsa` advisory | note only | – |
| L6 CSV quoting | **Fixed** | – |
| New: Next.js 16.2.10 advisories | **Fixed**: upgraded to 16.5.2 | build, tsc, lint, `npm audit`, page check |

## 4. Data authenticity
- Live fires: NASA FIRMS area API (VIIRS NOAA-20/21, S-NPP, MODIS), with download time; missing fire power no longer shown as 0.
- Fire risk: model output from live Open-Meteo weather; shown as "pending/unavailable" when no live weather; the map now credits Open-Meteo and says the layer is modelled.
- Risk bands: one set of 8 bands everywhere (map, legend, Reserve Risk Analysis).
- NDVI pages: Sentinel-2 measurements; unchanged.
- Model metrics: the research repo's stored results; unchanged. No model, dataset or research result was modified.
- Open: official India boundary on maps (institute decision).

## 5. Blockers before the institute server goes live
1. **Build and run the stack once** (`DEPLOYMENT_GUIDE.md` §B) and record the results in `TEST_REPORT.md` (image sizes, CSP check, Nginx limits, response times through HTTPS).
2. **Rotate keys** (FIRMS, Sentinel Hub, Neon password, JWT secret) and update Render too.
3. **Institute decisions**: official map boundary; confirmation that use of the Open-Meteo free tier is non-commercial (otherwise a paid plan); Esri basemap terms or an Esri key.
4. **VM, subdomain and DNS** from the IT team.

Done since the first version of this report: Next.js security update 16.2.10 → 16.5.2 (`TEST_REPORT.md` §6).

Pending by plan (not a blocker for the first start): moving the database from Neon to PostGIS on the server (scripted, `DEPLOYMENT_GUIDE.md` §C), expected around 31 Dec 2026 – 5 Jan 2027.

## 6. Remaining limitations
- One backend process: in-memory limits, caches and scan jobs reset on restart and are not shared between processes.
- Per-visitor limits on Render depend on Render's `X-Forwarded-For` format (not checked).
- The heatmap still depends on a personal GitHub repository and GitHub Actions.
- 32 existing lint errors (type annotations and hook rules); no frontend automated tests.
