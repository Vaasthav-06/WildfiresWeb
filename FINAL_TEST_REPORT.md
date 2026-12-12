# Final Test Report: website optimisation (Phases 0-5)

Date: 2026-12-12. Branch `website-optimization`, uncommitted work (66 changed files). No source code was changed for this test.

**Setup:** production build (`npm run build` + `next start`, port 3000) and backend (`uvicorn`, `127.0.0.1:8000`) from `WILDFIRE_WEB/venv`. No database (`DATABASE_URL` not set), no FIRMS key, no Sentinel Hub key. Browser: the app's built-in browser pane. All numbers are single runs on a warm local machine unless stated.

## 0. Update: B1, B2 (and B5) fixed, 2026-12-12
After this report was first written, B1 and B2 were fixed and re-tested (see section 9). Tables below are updated where the result changed; the original measurements are kept for comparison. Section 10 records the final check: **no critical or high-severity bug is open**, and the work is now committed (`da4413b`).

## 1. Short verdict
- **Speed work (Phases 2-4): works.** Big wins are real: heatmap 3-6 ms, cached prediction 3 ms, region analysis cached 3 ms, `/gis-portal` first paint 1,372 -> 316 ms.
- **Correctness (Phase 1): passes.** The false-"Extreme" heatmap problem (B1), the wrong popup number (B2) and the endless spinner on `/model-explanation` (B3, section 11) are now fixed. B4 (database outage hidden on some routes) is still open.
- **Deployment: not ready for production yet.** Fine for a demo or staging. See section 8.

## 2. Phase status
| Phase | Status | Why |
|---|---|---|
| 0 Measure (baseline) | **PASS** | Baseline exists in `WEBSITE_AUDIT.md`; all numbers re-measured below. |
| 1 Correctness | **PASS** (was FAIL until B3 was fixed, section 11) | Heatmap > 0 points: pass. DB outage 503: pass on the converted routes. Weather-failure warning: **now pass** (heatmap banner and popup notice both seen live, section 9). Backend-down error state: **now pass** on `/model-explanation` (message and "Try again" button, section 11). |
| 2 Backend speed | **PASS** | All targets met with the real model and live weather (one browser click took 2.34 s because the weather service itself was slow). |
| 3 Background and data | **PASS, 1 item NOT TESTED** | `scan-all` returns in 4 ms with a job id; no request over 5 s. `EXPLAIN` index check not tested (no database). |
| 4 Frontend load | **PASS** (Lighthouse NOT TESTED) | Smaller first-load JS, LCP 396 ms on `/`, no direct `fetch` in map components. |
| 5 Responsive | **PASS with minor issues** | No sideways scroll at 375, 768, 1280 px on any page tested; some panels crowd the map on phones. |

## 3. Automated checks
| Check | Result |
|---|---|
| Automated tests | **None exist** in this repo (no test files for backend or frontend). |
| `npm run lint` | 37 errors, 45 warnings (same as after Phase 5). Errors: 25 `no-explicit-any`, 12 React hooks/render rules. Not a build blocker. |
| `tsc --noEmit` | Clean. |
| `npm run build` | **Succeeds** (compile 5.4 s, TypeScript 8.3 s, 16 static pages, 19 s total). |
| Backend compile (`compileall backend wildfire_engine`) | Clean. |
| `pip check` | No broken requirements. |

## 4. Before and after metrics

**Backend (127.0.0.1, no database)**
| Endpoint | Original baseline | Phase 0 | Now | Target |
|---|---|---|---|---|
| `/api/v1/heatmap` | 3 ms, **0 points** | 87 ms, 0 points | **3.5-6 ms, 1,065-1,102 points** | < 20 ms: PASS |
| `/api/v1/heatmap-image.png` | 126 ms, blank | 133 ms | 3.5 ms, 211 KB (has data) | - |
| `/api/v1/predict` cold (new place) | 10.4 s | 2.1 s | **212-217 ms** (live weather); 2,337 ms once in browser (slow weather service) | < 2 s: PASS (one outlier) |
| `/api/v1/predict` warm (same place) | 1.1-2.4 s | 1.2 s | **3 ms** | < 150 ms: PASS |
| `/api/v1/predict` while weather is blocked | - | - | 204-298 ms **every** call (not cached, see B5) | - |
| `/api/v1/region-analysis/kukrail` | 2.2 s | 2.2 s | cold 406-727 ms, **cached 3 ms** | cached < 300 ms: PASS |
| `/api/v1/model-info` | 750 ms | 62 ms | 54 ms cold, 7 ms warm | - |
| `/health`, alerts, firms, encroachment/status | 2-30 ms | 3 ms | 3-30 ms | - |
| `POST /monitoring/scan-all` | blocking | - | **202 in 4 ms**, job `done`, unknown id 404 | returns at once: PASS |
| 30 mixed requests at once (heatmap, predict, region) | - | - | all 200, slowest 262 ms, 1.06 s wall | no request > 5 s: PASS |
| gzip | none | none | `Content-Encoding: gzip` | PASS |

**Frontend build**
| Metric | Phase 0 | After Phase 4 | Now |
|---|---|---|---|
| Static JS total | 2,051 KB / 33 files | - | 2,145 KB / 39 files (more, smaller chunks from lazy loading) |
| Largest chunk | 655 KB | - | 639 KB |
| First-load JS `/` (gzip) | 247 KB | 234 KB | **234 KB** |
| `/forest-ops`, `/gis-portal`, `/monitoring`, `/deforestation` (gzip) | 256 / 247 / 241 / 243 KB | 250 / 241 / 235 / 237 KB | **250 / 241 / 235 / 237 KB** |

**Page load (browser Performance API, localhost, desktop; not Lighthouse)**
| Page | Phase 0 FCP / LCP | Now FCP / LCP | Requests then / now |
|---|---|---|---|
| `/` | 452 / 500 ms | **312 / 396 ms** | 80 / 83 |
| `/forest-ops` | 356 ms | **328 ms** | 250 / 250 |
| `/monitoring` | 308 ms | 308 ms | 52 / 55 |
| `/gis-portal` | **1,372 ms** | **316 ms** | 150 / 250 (more map tiles) |
| `/deforestation`, `/encroachment`, `/model-explanation`, `/research` | not measured | LCP 380, 352, 644, 328 ms | - |

## 5. The 16 original audit issues
| # | Issue | Status | Evidence |
|---|---|---|---|
| 1 | Empty heatmap | **Resolved** | 1,065-1,102 points; image 211 KB with data. (But see new bug B1.) |
| 2 | Fake weather shown as real | **Resolved** (after fix) | `/predict` and now `/heatmap` report `weather_degraded`; the home page shows a banner and the popup an amber notice (both seen live during a real Open-Meteo block). A real-weather heatmap is kept instead of a fallback one for up to 6 h. |
| 3 | `/predict` slow, no cache | **Resolved** | 217 ms cold, 3 ms cached; 14-27 ms while weather is blocked (B5 fixed). |
| 4 | Heatmap re-filtered per request | **Resolved** | 3.5-6 ms. |
| 5 | Heatmap refresh holds lock | **Resolved, changed** | Still computed outside the lock (4-11 ms during 30 parallel requests). The 4-thread parallel weather fetch was replaced by paced chunks (B1 fix), so a refresh now takes ~2.5 min in the background instead of ~4 s; requests are unaffected. |
| 6 | `scan-all` blocks | **Resolved** | 202 + job id in 4 ms; status endpoint works. |
| 7 | No frontend error handling | **Partly resolved** | `/monitoring` shows "Cannot reach the server" / "Database unavailable". `/model-explanation` now shows an error message (B3 fixed); `/gis` silently shows "0 zones" on a 503 (B4). `error.tsx` was not triggered by a real render error. |
| 8 | DB failure returns `[]` | **Partly resolved** | `/gis/map-data`, `/monitoring/history` give 503. Login, `scan-all`, `/gis/pois`, `/deforestation/map-data` still hide the outage (B4). |
| 9 | Very large client pages | **Partly resolved** | First-load JS down 2-5%; large pages were not split. |
| 10 | Components bypass React Query | **Partly resolved** | 0 direct `fetch` in map components. Still direct in 10 files: 7 pages plus `AuthProvider`, `Chatbot`, `TopRisksPanel`. |
| 11 | Polling in background tabs | **Resolved (code only)** | `refetchIntervalInBackground: false` in `useAlerts`, `useFirms`, `useHeatmap`. Not measured in a hidden tab. |
| 12 | O(n^2) alert de-dup, no spatial index | **Resolved (not re-run live)** | Code present (STRtree, key set); the geo-fence worker did not run here (no FIRMS key). |
| 13 | region-analysis 2.2 s | **Resolved** | Cached 3 ms; cold 406-727 ms. |
| 14 | Responsiveness | **Resolved, minor issues** | No sideways scroll on 11 pages at 375 px, 7 at 768 px, 5 at 1280 px. Phone menu opens and navigates. Minor layout issues B7, B8. |
| 15 | `localhost` default API URL | **Partly resolved** | Dev default is `127.0.0.1`; the production default and `frontend/.env.local` still use `localhost:8000` (backend CORS allows only `http://localhost:3000`). |
| 16 | Pickle warning, index keys, gzip | **Partly resolved** | gzip done. Index React keys not changed; pickle warning left until model swap (as planned). |

Summary (after the B1/B2 fix): 9 resolved, 7 partly resolved, 0 unresolved.

## 6. Remaining bugs
| ID | Severity | Bug | How to reproduce |
|---|---|---|---|
| B1 | ~~High~~ **FIXED** | **Heatmap shows false high risk when the weather service blocks us, with no warning.** The heatmap asks Open-Meteo for weather at ~1,100 places every 5 minutes. That is roughly 13,000 places an hour, which is likely above the free tier's hourly limit, so the service starts answering HTTP 429 "Hourly API request limit exceeded" (seen twice today). The heatmap then uses the fixed fallback weather (30 C, 40 %, 5 m/s) for every point and is shown as real. Measured: with blocked weather the median heatmap risk was **82.6 %** (almost all "Extreme"); after a clean refresh it was **35.8 %**. At 25.0 N, 77.1 E the blocked heatmap said 93.3 % while live `/predict` said 44.3 %. Right after a successful refresh `/predict` also returned `weather_degraded: true`, which fits the refresh itself using up the limit. | Start the backend when Open-Meteo returns 429 (or run several refreshes). `GET /api/v1/heatmap`: nearly all points 83-94 %. Compare with `GET /api/v1/predict?lat=25.0&lon=77.1` once weather works. Fix ideas: refresh less often, cache weather per cell, mark the heatmap `degraded` and show a banner. |
| B2 | ~~Medium-High~~ **FIXED** | **Point popup shows the heatmap value, not the model's prediction for the clicked point.** The popup shows the nearest heatmap point's risk ("Extreme — matches heatmap overlay") next to the live weather from `/predict`. Combined with B1 this is badly misleading. | `/` -> Predict Mode -> click near 22.51 N, 79.06 E. Popup said **87.6 % Extreme**; the `/predict` response for the same point said **17.9 %** (live weather). Code: `PredictionModal.tsx` uses `findNearest(...)` on heatmap points. |
| B3 | ~~Medium~~ **FIXED** | `/model-explanation` shows an endless spinner when the backend is down. | Stop the backend, open `/model-explanation`, wait 15 s: spinner, no message. |
| B4 | Medium | Database outage is still hidden on some routes. Login says "Invalid email or password" (401) instead of "service unavailable"; `scan-all` reports `done` with 0 zones; `/gis/pois` and `/deforestation/map-data` return `[]` with 200; `/gis` page shows "0 zones" with no message even though `/gis/map-data` returned 503. | Run backend with no `DATABASE_URL`; `POST /api/v1/auth/login` with any email; open `/gis`. |
| B5 | ~~Low-Medium~~ **FIXED** | When weather is failing, every `/predict` call hits the weather service again (not cached, no back-off), costing 200 ms to 2+ s per click and adding to the rate-limit problem. | While Open-Meteo returns 429, call the same `/predict` URL twice: both ~210-300 ms, both `weather_degraded: true`. |
| B6 | Low | Home page requests `/api/v1/heatmap` twice on load. | Open `/`, look at network requests. |
| B7 | Low | At 1024 px the nav links wrap onto 2-3 lines ("GIS & Geo-Fencing") and the link strip scrolls sideways by 10 px. Hamburger menu only starts below 1024 px. | Set viewport to 1024 x 768, open `/`. |
| B8 | Low | At 375 px: the right-hand info panels on `/forest-ops` cover most of the map; on `/gis` the "Layer Manager" box sits on top of the header text. | Set viewport to 375 px, open those pages. |
| B9 | Low | Lint: 37 errors, 45 warnings. | `npm run lint` in `frontend/`. |
| B11 | ~~High~~ **FIXED (section 14)** | **Satellite scans never used satellite data.** Sentinel sign-in works, but `_fetch_ndvi_stats` in `satellite_provider.py` (1) uses a time range one second short of a year with a 1-year block, so Sentinel returns no data, and (2) uses `resx/resy = 20` in degrees (about 25 km per pixel), which Sentinel rejects. Scans fall back to the vegetation table, which is empty (404) or, if seeded, made-up. Section 13. | `POST /api/v1/monitoring/scan {"zone_id":33,"before_year":2019,"after_year":2025}` gives 404; log says "stats failed ... 200". |
| B10 | Low | Map tiles show an "API KEY REQUIRED" watermark (basemap key not set). | Open any map page. |

## 7. What could not be tested
| Item | Reason |
|---|---|
| Lighthouse scores (mobile and desktop) | Lighthouse is not installed; installing it was not done. Performance API numbers are used instead (no throttling). |
| Database routes with real data, `EXPLAIN` index use | **Partly done (section 10):** a real Neon database is now connected; tables, indexes and login work. The tables are still empty (no zones seeded), so filled pages and `EXPLAIN` were not checked. |
| Geo-fence and FIRMS workers, active-fire layer with data | **Now tested (section 13):** 1,145 live detections, geo-fence worker loaded 4 reserves. Map layer not checked in the browser. |
| Satellite scans | **Now tested and working (sections 13, 14):** real Sentinel-2 NDVI for all 4 reserves. |
| Chatbot answers | RAG index not loaded; the canned "unavailable" answer is returned (works as designed). |
| Docker / Render build | Not run. |
| Real network, slow phones | Only localhost measured. |
| `error.tsx` page | No way to trigger a real render error without changing code. |
| Background-tab polling | Checked in code only. |

## 8. Deployment readiness
**Verdict: NOT READY for production. READY for a demo or staging.**

Must fix before production:
1. ~~B1 and B2~~ fixed (section 9).
2. ~~Connect a real database once~~ done, login works (section 10). Still to do: seed zones, then check the database pages with data and the indexes with `EXPLAIN`.
3. ~~Commit the changed files~~ done (`da4413b`, section 10). Still to do: verify a Docker build (Docker is not installed on this machine).

Should fix soon: B4, production API URL/CORS (issue 15), and the new note N1 below. Nice to have: B6-B10.

## 9. Fix for B1, B2 and B5 (2026-12-12)
**Root cause of B1 (confirmed live):** Open-Meteo's free tier counts every location. One heatmap refresh asks for ~1,100 places. Sent all at once, it used up the **per-minute** limit (seen: "Minutely API request limit exceeded"), which then blocked `/predict` for users. Refreshing every 5 minutes also goes far past the **daily** limit (seen later today: "Daily ... limit exceeded" after many test restarts).

**What changed**
| File | Change |
|---|---|
| `wildfire_engine/weather/client.py` | After a failure the client stops calling the API for a while and returns fallback weather (marked `degraded`) at once: 65 s for the per-minute limit, 15 min for the hourly limit (`WEATHER_COOLDOWN_SECONDS`), 1 h for the daily limit, 60 s for timeouts/connection errors. |
| `wildfire_engine/inference/predictor.py` | Heatmap weather is fetched in chunks of 200 with a 30 s pause (`HEATMAP_WEATHER_CHUNK`, `HEATMAP_WEATHER_PAUSE_SECONDS`), about 400 places a minute. It records how many points used fallback weather. |
| `backend/routers/heatmap.py` | Refresh every 3 h (`HEATMAP_REFRESH_SECONDS`, ~8,800 places a day), retry after 15 min if weather failed. A heatmap built on real weather is kept instead of a fallback one for up to 6 h. Response adds `weather_degraded` and `source` (`model`, `synthetic`, `pending`). Placeholder or fallback responses are sent with `Cache-Control: no-store`. |
| `backend/routers/tile_route.py` | The heatmap image no longer builds the heatmap inside a request (it would now take minutes); it serves a 60 s placeholder until the first build is done. |
| `frontend/src/components/overlays/PredictionModal.tsx` | **B2:** the popup shows the model's prediction for the clicked point (`/predict`), with the nearest heatmap cell as a small note. Shows an error if the prediction fails. |
| `frontend/src/components/overlays/HeatmapNotice.tsx` (new), `src/app/page.tsx` | Amber banner on the home map when the heatmap uses fallback weather, is still loading, or the model is unavailable. |
| `frontend/src/hooks/useHeatmap.ts`, `src/components/map/MapView.tsx` | Re-check every 20 s while the heatmap is loading; the map image reloads itself when a new heatmap is built (no page reload needed). |

**Re-test results (real backend, real Open-Meteo, production build)**
| Check | Before fix | After fix |
|---|---|---|
| Simulated 429: further HTTP calls | one per request | **1 call, then none** during the cool-down; blocked call 0.002 ms |
| Simulated: refresh with fallback weather after a good one | replaced good data | **good data kept**; after 6 h the fallback data is shown **with** `weather_degraded: true` |
| Live heatmap vs `/predict` at 25.0 N, 77.1 E | 93.3 % vs 44.3 % | **44.3 % vs 44.3 %**; 23.5 N, 71.1 E: 63.3 vs 63.3; 9.0 N, 76.6 E: 80.4 vs 79.3 (weather minutes apart) |
| Heatmap median risk | 82.6 % (fallback weather) | 35.2 % (real weather) |
| `/predict` right after a heatmap refresh | blocked (`weather_degraded: true`) | **live weather** (no 429 during or after a paced build) |
| Popup at 22.39 N, 79.24 E | heatmap value (87.6 % elsewhere vs model 17.9 %) | **11.5 % = model 11.51 %** |
| `/predict` while weather is blocked | 204-298 ms every call | **14-27 ms** |
| Banner while first heatmap builds | none | "still loading" banner, then switched by itself to the real state (~2 min, no reload) |
| Banner and popup during a real daily-limit block | none | **both shown** ("Live weather is unavailable...") |
| 375 px layout with banner | - | banner readable, no sideways scroll |
| `/heatmap` speed | 3.5-6 ms | 3.6-4.9 ms |
| `tsc`, `npm run build`, lint | clean / ok / 37 errors 45 warnings | clean / ok / **37 errors 45 warnings (unchanged)** |

**Notes and limits**
- **N1 (Medium):** while weather is blocked, the model still scores the fixed fallback weather (30 C, 40 %, 5 m/s), which is hot and dry for December, so flagged values read high (e.g. 81.8 % in the popup). They are now clearly labelled as estimates; a better fallback (for example, the last real weather per cell) would make them closer to reality.
- First heatmap after a server start now takes ~2.5 min; until then the map shows a labelled rough estimate.
- The daily limit was used up by today's many test restarts. Normal use (one start, a refresh every 3 h) is estimated at ~8,800 places a day plus user clicks. This estimate uses Open-Meteo's published free-tier limits (about 600/minute, 5,000/hour, 10,000/day); a paid key or self-hosting removes the limit.
- `/predict` failed-weather results are still not cached (by design); the cool-down makes them fast instead.

## 10. Final check of critical and high-priority items (2026-12-12)
**Scope:** fix only confirmed critical and high-severity failures. No new features, no re-run of tests that already passed.

**What was open at the start of this check**
| Item | Severity | Status |
|---|---|---|
| B1 false "Extreme" heatmap | High | Already fixed and re-tested live (section 9). Nothing more to do. |
| B2 popup shows heatmap value | Medium-High | Already fixed and re-tested live (section 9). Nothing more to do. |
| Commit the work (section 8, item 3) | Must fix | **Done**: commit `da4413b` contains all section 9 files (`client.py`, `predictor.py`, `heatmap.py`, `tile_route.py`, `PredictionModal.tsx`, `HeatmapNotice.tsx`, `useHeatmap.ts`, `MapView.tsx`). Working tree is clean. |
| Docker build (section 8, item 3) | Must fix | **NOT TESTED**: Docker is not installed on this machine. |
| Real database check (section 8, item 2) | Must fix | **NOT TESTED**: no `DATABASE_URL` available. Needs a real database, not a code change. |

No code was changed in this check: no critical or high bug was still open.

**Regression check on the committed code** (the earlier tests ran on uncommitted files)
| Check | Result |
|---|---|
| Backend compile (`compileall backend wildfire_engine`) | Clean |
| Backend app import (`import backend.main`) | Loads, routes registered |
| `tsc --noEmit` (frontend) | Clean |

**Still open (all Medium or Low, so left for later on purpose):** B4 (database outage hidden on some routes), N1 (fallback weather reads high), issue 15 (production API URL/CORS), B6-B10.

**Verdict unchanged:** ready for a demo or staging; not ready for production until the database and Docker checks are done and B4 is fixed. (B3 was fixed afterwards, see section 11.)

## 11. Fix for B3 (2026-12-12)
**Cause:** `/model-explanation` loaded `/api/v1/model-info` with a plain `fetch` and no error handling. When the request failed, the page kept waiting for data and showed the spinner forever.

**Change** (`frontend/src/app/model-explanation/page.tsx` only): the page now uses the existing `fetchJson` helper (15 s timeout). If loading fails, it shows "Could not load model information", the reason (for example "Cannot reach the server") and a **Try again** button. Nothing else on the page changed.

**Re-test (production build, `next build` + `next start`, built-in browser)**
| Check | Before | After |
|---|---|---|
| Backend stopped, open `/model-explanation` | endless spinner | **error message and "Try again" button**, shown at once |
| Start backend, press "Try again" | - | **page loads** (metrics, leaderboard) without a page reload |
| Backend running, normal page load | loads | **loads** (leaderboard shown, no new console errors) |
| `tsc --noEmit` | clean | **clean** |
| `npm run build` | succeeds | **succeeds** |
| `npm run lint` | 37 errors, 45 warnings | **37 errors, 45 warnings (unchanged, none new)** |

**Note:** the first "Try again" was refused and the second one worked. The frontend calls `localhost:8000` while the backend listened on `127.0.0.1` only. This is the known issue 15 (production API URL), not part of B3.

**Phase 1 is now PASS.** Verdict: still ready for a demo or staging; for production, the database and Docker checks and B4 remain.

## 12. Real database connected (Neon, 2026-12-12)
**Setup:** Neon project `Wildfire-Predictor`, branch `production` (`br-fancy-recipe-bi53qxdp`), Postgres 18, Singapore region, free plan. `DATABASE_URL` and a new `JWT_SECRET` were added to `WILDFIRE_WEB/.env` (git-ignored). No code was changed.

| Check | Result |
|---|---|
| Backend start | "Database schema initialized", "Connected to NeonDB Postgres" |
| Tables made by the app | **PASS:** 7 app tables (`users`, `zones`, `zone_hierarchy`, `points_of_interest`, `vegetation_history`, `monitoring_scans`, `alerts_history`) plus PostGIS 3.6.4 |
| Indexes | **PASS (exist):** 23, including the new `idx_scan_zone_date`, `idx_alerts_date`, and map indexes `idx_zones_geom`, `idx_poi_geom`, `idx_alerts_geom`. `EXPLAIN` not run: the tables are empty, so the result would mean nothing. |
| Login, correct password | **PASS:** 200 in 710 ms, role `admin` |
| Login, wrong password | **PASS:** 401 "Invalid email or password" |
| `/auth/me` with / without token | **PASS:** 200 / 401 |
| `/auth/refresh`, `/auth/users` (admin) | **PASS:** 200 / 200 |
| `/gis/map-data`, `/gis/pois`, `/monitoring/history`, `/deforestation/map-data` | **PASS:** 200 (was 503 without a database), 165-175 ms each, all `[]` because nothing is seeded yet |

**Test account:** one admin, `test-admin@wildfire.local`, was created for this test. Its password is only in `.env` (`TEST_ADMIN_PASSWORD`). Deactivate or delete it before real users arrive.

**Still open:** the database is empty. Seeding zones (`backend/services/seed_zones.py`, `seed_vegetation.py`) is needed before the GIS, monitoring and deforestation pages show anything. The page checks with data and `EXPLAIN` come after that.

**Security note (S1):** `backend/services/seed_zones.py` and `seed_vegetation.py` have an **old Neon connection string with its password written in the code** (a different database, `ep-cool-sound-...`). It is in git history, so treat it as leaked: reset that password in Neon or delete that old database, and remove the line from the file.

## 13. Zones seeded, FIRMS and Sentinel keys added (2026-12-12)
**Done:** `seed_zones.py` was run once against the new Neon database (checked before running that it pointed at the new database, not the old one written in the file). `FIRMS_API_KEY`, `SENTINEL_HUB_CLIENT_ID` and `SENTINEL_HUB_CLIENT_SECRET` were added to `.env`. `seed_vegetation.py` was **not** run: it writes made-up NDVI history.

| Check | Result |
|---|---|
| Zones in database | **PASS:** 56 zones (4 reserves, each with buffer, core, eco-sensitive area, beats, compartments) |
| `/gis/map-data` | **PASS:** 200, 56 zones, 315 ms |
| `/gis/zones/1` | **PASS:** Corbett National Park with 3 child zones |
| `EXPLAIN` of a point-in-zone query | **PASS:** uses `idx_zones_geom` (map index) |
| FIRMS worker | **PASS:** "FIRMS updated: 1145 detections"; `/firms` 200 in 19 ms |
| Geo-fence worker | **PASS:** "Loaded 4 geo-fence zones"; 0 alerts so far |
| Sentinel sign-in | **PASS:** "Sentinel Hub (CDSE) authenticated successfully"; `/monitoring/provider` says available |
| Satellite scan of a zone | **FAIL (B11):** 404 "No vegetation data". The statistics request returns empty data. |
| B11 fix tested outside the app (no code changed) | With a full-year time range and pixel size 0.0005 degrees (about 50 m) plus a cloud mask, Sentinel returned real values for Jyotikuchi: median NDVI 0.256 (2019) and 0.255 (2025). |
| `/deforestation/map-data`, `/monitoring/history` | 200, empty (no scans and no vegetation data yet) |
| Weather | Still blocked by Open-Meteo's daily limit (429) during this test; heatmap used fallback weather and is labelled as such. |

**Note:** `POST /monitoring/scan` needs no login, so anyone who can reach the API can start satellite scans (which use Sentinel quota) and write to the database. Worth protecting before production.

## 14. Fix for B11: satellite scans (2026-12-12)
**Cause:** three mistakes in `_fetch_ndvi_stats` (`backend/services/satellite_provider.py`):
1. The time range ended one second before the year was over, so the 1-year block did not fit and Sentinel returned no data.
2. Pixel size was 20 in **degrees** (about 25 km), which Sentinel rejects (limit 1.5 km).
3. The answer was read from the wrong place (`stats.default.percentiles["50"]`; the real path is `stats.percentiles["50.0"]`), so even a good answer was thrown away.

**What changed**
| File | Change |
|---|---|
| `backend/services/satellite_provider.py` | Full-year time range; pixel size about 50 m (coarser only for very large zones, max 2,000 pixels a side); clouds, cloud shadows and cirrus left out of the median; reads the median from the right place; clearer log messages; timeout 30 -> 120 s. |
| `backend/routers/monitoring.py` | `scan-all` default start year 2005 -> 2019. |
| `frontend/src/app/monitoring/page.tsx` | Default "Baseline" year 2005 -> 2019 (Sentinel-2 has no images before 2017, so the old default always failed). |

**Re-test results (real Sentinel-2, real Neon database)**
| Check | Before | After |
|---|---|---|
| Scan Jyotikuchi 2019 -> 2025 | 404 "No vegetation data" | **200 in 6.0 s**, NDVI 0.256 -> 0.255, `stable`, source `sentinel-2` |
| Scan Similipal (largest zone) 2019 -> 2025 | 404 | **200 in 7.5 s**, NDVI 0.514 -> 0.360, `significant` |
| `scan-all` with the new default years | 4 zones, 0 results | **done: 4 of 4 from `sentinel-2`**: Corbett 0.739 -> 0.729 (none), Similipal 0.514 -> 0.360 (significant), Jyotikuchi 0.256 -> 0.255 (none), Laisong 0.603 -> 0.354 (critical) |
| Scan with 2005 as start | 404 | still 404 (expected: no Sentinel-2 images in 2005); log now says so clearly |
| Scans saved to `monitoring_scans` | 0 | saved (visible in `/monitoring/history`) |
| `tsc --noEmit` / full lint | clean / 37 errors 45 warnings | clean / **37 errors 45 warnings (unchanged)** |

**Caution about the numbers:** each value is the median of all clear images in that year. If one year has mostly dry-season images and the other mostly wet-season images, the change can look big without real forest loss. The large drops for Similipal and Laisong should be checked (for example, by comparing the same months each year) before anyone acts on them. The `/monitoring` page was not opened in the browser after this fix.

## 15. Same-season satellite comparison (2026-12-12)
**Problem found after the B11 fix:** the request used Sentinel's default "newest image per pixel" mode. So each value came from about one image (late in the year), and cloudy pixels were simply dropped. The large drops in section 14 (Similipal -0.15, Laisong -0.25) were mostly caused by this, not by forest loss.

**What changed** (`backend/services/satellite_provider.py` only)
- Each year now uses the **same months**: October-December (after the monsoon, leaves still on, fewer clouds). This can be changed with `SENTINEL_SEASON_MONTHS` (for example `11-12`).
- For each pixel: **median NDVI of all clear images** in those months (all images are used; clouds, cloud shadows and cirrus are skipped). The zone value is the median of those pixel values.
- Pixel size about 100 m (was 50 m), which keeps the Sentinel quota use low.
- Scans are labelled `sentinel-2 (median, months 10-12)`.

**Re-test (`scan-all`, 2019 vs 2025, real Sentinel-2)**: done in 51 s, every pixel had at least one clear image (100 %).
| Reserve | Section 14 (single image) | Now (same months, median) |
|---|---|---|
| Corbett | 0.739 -> 0.729, none | 0.774 -> 0.786 (+0.012), none, stable |
| Similipal | 0.514 -> 0.360, **significant** | 0.524 -> 0.545 (+0.021), minor, improving |
| Jyotikuchi | 0.256 -> 0.255, none | 0.588 -> 0.573 (-0.015), none, stable |
| Laisong | 0.603 -> 0.354, **critical** | 0.658 -> 0.609 (-0.050), minor, declining |
| Start year 2005 | 404 | 404 (no Sentinel-2 images; expected) |

**Cleaned up:** the 6 test scans from the old method (`data_source = 'sentinel-2'`, ids 1-6, made during testing today) were deleted with the user's approval. `/monitoring/history` now shows only the 4 same-season scans. Laisong's -0.05 decline is small but may be worth a closer look.

## 16. Real data only (2026-12-12)
**Goal:** nothing made up or estimated is shown. When real data is missing, the site says so.

**Fake data removed**
| Where | Before | Now |
|---|---|---|
| Weather failure | fixed 30 C / 40 % / 5 m/s | "not available" (HTTP 503) |
| Heatmap and prediction | formula-based "synthetic" values | real model + live weather only; last real heatmap kept on disk (max 6 h) |
| Region analysis | hand-set risk, "confidence" score | real prediction; confidence removed |
| Deforestation "draw area" | random 21-year series | 404 "No measured data" |
| Satellite monitoring | demo provider, random change polygons, formula "confidence" | Sentinel-2 values only |
| Vegetation seeder | random numbers | Sentinel-2 yearly values |
| Model Metrics and Research pages | figures matching no result file (90.14 % accuracy) | `results/v2` figures (83.10 %, ROC-AUC 91.09 %), importances read from the served model |
| PDF reports | fixed "findings", trend from NDVI level | measured values only, trend from change |
| Map files | hand-drawn boundaries, zones, roads | OpenStreetMap (`scripts/data/fetch_real_geodata.py`); elevation from SRTM, fire months from FIRMS |
| Beats, compartments, ranges | unsourced numbers | removed from Forest Ops and the GIS Portal (the GIS Portal was missed at first and fixed afterwards) |
| Chatbot knowledge text | old areas, a 21-feature model description, unsourced figures | sourced areas and fire months, the real 9 inputs; unsourced figures removed |

**Real-data bugs found while testing**
- Wind speed was km/h but shown and fed to the model as m/s. Fixed (`wind_speed_unit=ms`). Earlier risk values in this report were affected.
- Neon dropped idle connections, giving 500 errors. Queries now retry once.

**Limits**
- Official boundaries exist in OpenStreetMap only for Corbett and Similipal. Jyotikuchi, Laisong and Kukrail are labelled "study area" rectangles.
- Encroachment maps use satellite image files, but land-cover classes are unvalidated model estimates and the source of the training labels was not confirmed.
- The chatbot currently answers "unavailable" on this machine (`backend/rag/index/metadata.pkl` is missing). Run `backend/rag/build_index.py` to rebuild it from the corrected text.
- Fire risk values are model estimates from live weather, not measurements.

**Database updated (approved by the user):** the 4 reserve rows in Neon `zones` now hold the real names, shapes and areas, with unsourced metadata replaced (old values: `data/backup_2026-12-12/zones.json`, git-ignored). `vegetation_history` has 28 Sentinel-2 rows (4 areas, 2019-2025). Deforestation and Monitoring now list the 4 areas. Old placeholder zones and old scans remain in the database, hidden. Scan History is empty until new scans are run.

**Tested:** `tsc` and `next build` pass; heatmap 1,072 points with 0 missing; predict, region analysis, model info, FIRMS and both PDF reports return 200; home, popup, Model Metrics, GIS portal and Forest Ops checked in the browser.

## 17. Monitoring page: any dates, evidence, speed (2026-12-12)

**What changed**
- **Any period can be compared.** Two modes: "Same months, two years" (type any year from 2015 to today, pick the months) and "Any dates" (type or pick four dates). Rules, checked on the page and again on the server: from 23 Jun 2015 (first Sentinel-2 images) to today, each period at most 366 days. A season that is not over yet stops at today, with a note.
- **Evidence for every number.** For each period the page shows a satellite NDVI picture of the zone (made from the same images), the median, 10th-90th range and average NDVI, the green share, the number of images and days used, how much of the zone was measured, a link that opens the same area and dates in the official Copernicus Browser, and the full list of image IDs with date and cloud %. A "Download evidence (JSON)" button saves all of it. Source links: Sentinel-2 data page, Statistical API page, Copernicus Browser.
- **Warnings instead of silent errors.** Different months in the two periods, or a period with images from fewer than 6 days, show a plain warning. A cloudy period gives a clear message (before: nothing happened on failure). The old text "modeled NDVI values" is gone.
- **Scan History** shows the exact dates and NDVI before and after for each saved scan.

**Speed**
| Step | Before | After |
|---|---|---|
| `/monitoring/provider` (page load) | 2.1 s (new login every call) | 0.2 s (login token reused) |
| New scan | requests one after another | 4 requests at once (~7-11 s) |
| Same scan again | full re-measure (~7-11 s) | 0.5-2.5 s (stored in `data/cache/monitoring/`, git-ignored) |
| NDVI picture again | - | 0.4 s (first time ~5 s) |
Periods ending in the last 7 days are not stored, as ESA can still add images.

**Checked (real requests)**
- Laisong, Oct-Dec 2020 vs 2022: -0.055 NDVI, green share -6.5 points, same as the scan stored earlier (method unchanged for year mode).
- Corbett, typed year 2017 vs 2025 (Oct-Dec): +0.013, no clear change; 34 and 48 images.
- Simlipal, 1 Feb-30 Apr 2016 vs 2024: +0.106 (significant, greener); 2016 had images from only 3 days, so the few-images warning shows.
- Jyotikuchi, 1 Oct-12 Dec 2025 vs 2026 (season not over): works.
- Wrong dates (before 2015, period over 366 days) are refused with a plain message; a 3-day monsoon period returns "no clear images".
- `tsc`, `eslint` on the page and `next build` pass. Checked in the browser at 1440 px.

**Limits**
- A change in greenness can come from fire, cutting, drought, harvest or a dry year; the page says that it changed, not why.
- "Green area lost" = drop in green share × zone area, so it can show some hectares even when the median rises slightly.
- Every Run Detection saves a row in Neon `monitoring_scans` (as before); testing added 7 rows.
