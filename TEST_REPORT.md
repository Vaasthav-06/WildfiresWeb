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


## 7. Remaining plan items (16 Dec 2026)
| Check | Result |
|---|---|
| Backend tests | **27, all pass** (new: FIRMS key missing → `/firms` empty with no time, `/geofence/fires` 503, `/ready` shows it; weather service blocked → `/predict` and region analysis 503 "Live weather is unavailable", the browser's own readings still give a prediction and are not cached; zone outline must be a valid Polygon/MultiPolygon in degrees) |
| Self-hosted font (`next/font`) | production build: **0 requests to Google per page** (was 2: font CSS + font file); Inter loaded from the site (`Inter 100 900` plus a size-matched fallback); fonts total 224 KB in `.next/static/media`. Load-time gain not measured (the browser pane runs in the background, so paint timings were not recorded). |
| Heatmap requested twice (old B6) | **not reproduced**: one `/api/v1/heatmap` and one `/api/v1/alerts` request per page load on the production build; no change needed |
| Menu at 1024 px | before: link row overflowed by 129 px, first link under the logo, scrollbar. After: menu button below 1280 px; at 1280 px all 8 links on one row, 0 px overflow, 31 px clear of the logo; no page overflow at 1024 px |
| Phones (375 px) | Reserve Risk Analysis: info panels closed by default (map visible), arrow button opens them; `/gis`: layer box moved below the header |
| XSS with an HTML name | escape helper turns `<img onerror=...><script>` into text (node test); in the browser the unescaped string **ran code**, the escaped one created no elements. A scan of every `bindTooltip`/`bindPopup` shows only numbers or fixed texts left unescaped (plus the unused `GeoFenceMap.tsx`); the fire confidence and distance values were also wrapped |
| JSON logs (`LOG_FORMAT=json`) | each line is valid JSON with `time`, `level`, `logger`, `message`, and `exception` when there is a traceback |
| Backend stopped while the site is open | dashboard: "Could not load the fire risk map. Check that the server is running." (or the last heatmap for up to 5 min from the browser cache, with its time); "Fires inside reserves: Not available"; NDVI Change: "Could not load some data: Cannot reach the server. Trying again every 30 seconds." |
| Backend started again | NDVI Change recovered **without a reload** within 30 s (before this change it stayed broken until the page was reloaded) |
| Build / types / lint | build succeeds, `tsc` clean, lint 32 errors / 24 warnings (unchanged) |

## 8. Second round (27 Dec 2026): correct data, outages, pages, Docker
Unless a line says "real service", NASA, Copernicus, Open-Meteo and GitHub were replaced by local stand-ins (`backend/tests/mock_server.py`) and the database was a throwaway PostGIS container.

### Automated checks on the final code
| Check | Result |
|---|---|
| Backend tests | **55, all pass** (28 new, most in `backend/tests/test_reliability.py`) |
| Browser tests (`npm run test:e2e`, Microsoft Edge, production build) | **42, all pass**: 8 pages at 375, 768 and 1366 px, menu and back/forward, Hindi, 11 feature tests, 4 outage tests |
| `tsc`, `npm run build` | clean, succeeds |
| `npm run lint` | 22 errors, 16 warnings (before: 32 and 24); the rest are older ones, mostly in the unused `RegionMap.tsx` |
| `npm audit --omit=dev` | 41 advisories (2 critical, 23 high); **not re-examined this round**, see section 4 |

### Speed (development machine, one run each; "before" = the code of 16 Dec)
| Measurement | Before | After |
|---|---|---|
| 5 users: p50 / p95, errors | 7.4 / 26.5 ms, 0 | 7.7 / 30.6 ms, 0 |
| 10 users | 13.4 / 38.9 ms, 0 | 12.0 / 31.9 ms, 0 |
| 25 users | 57.5 / 132.6 ms, 0 (219 requests/s) | 49.9 / 106.5 ms, 0 (237 requests/s) |
| Backend memory after the load | 400 MB | 382 MB |
| Risk map while the **database hangs** (45 visitors) | no answer within 60 s | 0.02 s typical, 0.05 s worst |
| Risk map while **NASA hangs** (45 visitors) | no answer within 60 s | 0.02 s typical, one wait of 8 s |
| Zooming the risk map: total time frozen / worst frame | 924 ms / 283 ms | 50-116 ms / 50 ms |
| Page load, cold (local) | 143-201 ms | 153-203 ms (no real change) |
| JavaScript per page | 297-399 KB | about 35 KB more on most pages; cause not looked into |

### Server stack in Docker (Ubuntu 24.04 in WSL, self-signed certificate, fresh-clone copy of the files)
| Check | Result |
|---|---|
| Build | backend 1.66 GB, frontend 452 MB |
| Start | all healthy, first answer after 3-4 s; HTTP goes to HTTPS; API docs off |
| All pages under the security policy (CSP) | no violations, 336 map tiles loaded, login works |
| Backend replaced (new address), restarted, process killed | answers again after 1-3 s without touching Nginx |
| Database stopped | database pages 503 at once, other pages work; recovers by itself after about 9 s |
| Internet cut off, backend restarted | site and ready-made pages work; "check a point" answers 503 (first time after 10 s) |
| Load through HTTPS, 25 users at a normal pace | p50 12 ms, p95 223 ms (live weather calls included); the only errors were 503 from the fire feed, because the test had no NASA key |
| Memory | backend 193 MB at start, 407 MB after load; frontend 50 MB; Nginx 20 MB |
| Backup, restore, Neon to PostGIS move | rehearsed with test databases, row counts equal |

### Deployment faults found only by running it (all fixed)
1. Compose refused to start without a PostGIS password although Neon was used.
2. In `.env.server.example` the comment after the empty `NEXT_PUBLIC_API_URL` was read as its value, so **no page got any data**. The same would have turned the comment behind an empty `JWT_SECRET` into the secret.
3. The database move was cut off by PostgreSQL's first start.
4. After the move the nightly backup failed and left a broken file.
5. A new Nginx rule made `/gis` redirect without end (made and fixed in this round).

### Real services (one small check)
NASA FIRMS answered (4 feeds); 962 fires in India in 24 h on both pages. Open-Meteo answered. Copernicus accepted the keys of the development computer (login only, no measurement). The load tests on the Docker stack also sent a few hundred "check a point" calls to the real Open-Meteo, which was not intended (free limit: 10,000 a day).

### Not tested
A real certificate and domain, the institute's network and server, other browsers and real phones, a real Copernicus measurement, sending any of this to Vercel or Render, the image with the chatbot (`INSTALL_RAG=1`), and the Hindi wording (needs a Hindi reader).

## 9. Page-by-page check of data and functions (27 Dec 2026)

### Data against its source
| Page | Check | Result |
|---|---|---|
| Fire Risk Map | Model file on the paper's 2024-2025 test | ROC-AUC 0.8190, same as the paper |
| Fire Risk Map | Four days of NASA fires, 226 fire cells, three weather hours | 0.699 with 5:30 PM the day before (now used), 0.674 with 12:30 PM, 0.586 with 6:30 AM |
| Reserve Fire Alerts | All fires in mainland India, 24 h (970) and 5 days (8,488), against NASA's files | equal |
| NDVI Trend | 12 of 28 yearly values measured again | equal |
| Land Cover Change | One result per reserve computed again; classifiers fitted again on the ESA WorldCover samples | equal |
| Reserve facts | Fires, elevation, areas | fires corrected: Corbett 1,005, Jyotikuchi 560 (non-vegetation heat spots removed) |
| Model Metrics, Research Paper | Rebuilt from the result files; compared with the final paper | equal; Kukrail figures replaced by those of the final paper |

### Automated checks on the final code
84 backend tests and 50 browser tests pass; type check clean; `npm audit --omit=dev`: 0 (was 41); lint: 22 errors, all in older files.

### Load (stand-in services, shared computer, before the last limit fixes)
5 / 10 / 25 / 50 users: slowest p95 54 / 51 / 293 / 427 ms, 0 errors. No memory leak in 6 rounds through all pages.

### Not tested
A new real Copernicus comparison, real phones, other browsers, the new GitHub job on GitHub, the rebuilt Docker images with the updated packages, database pages under load.

## 10. Server rehearsal (30 Dec 2026)
The server setup was installed from an empty folder in Docker (Ubuntu 24.04 in WSL, development computer) with the new `deploy.sh`, a self-signed certificate and test data. The install used the real NASA FIRMS, Open-Meteo and GitHub; the crowd and breakdown tests used stand-ins.

### Automated checks
| Check | Result |
|---|---|
| Backend tests | **96, all pass** (12 new, most in `backend/tests/test_server_setup.py`) |
| Browser tests on the production build | **47, all pass** |
| The same feature and page tests through the server's Nginx (HTTPS, security policy, saved answers) | 43, all pass (3 needed `https://localhost`, because the test program cannot look up `wildfire.localhost`) |
| Security policy on 9 pages | nothing blocked, no failed request; pages ready after 59 to 724 ms |
| Packages | npm: 14 weaknesses in developer tools, now 0 (the site's own packages: 0 before and after). Python: `python-jose` replaced by PyJWT. Left: one advisory for `pillow` without a fix, in a function the site does not use |
| 613 requests with odd or hostile input | one fault: an absurd year gave error 500; fixed. No private file, API page or error detail can be read |

### A crowd from one address (all visitors within 5 seconds, then 2 to 6 seconds between pages)
Slowest 5 % of requests (p95), Nginx, frontend and backend with the processor limits of the server:

| | 200 visitors before | 200 after | 500 after | 1,000 after |
|---|---|---|---|---|
| Page | 7,034 ms | 6 ms | 20 ms | 1,094 ms |
| Scripts | 9,284 ms | 3 ms | 4 ms | 695 ms |
| Map files | 283 ms | 2 ms | 2 ms | 506 ms |
| Data | 64 ms | 6 ms | 6 ms | 601 ms |
| Refused or failed | 0 | 0 | 0 | 1,551 of 34,958 (limit per address) |

Cause of the old waits: the page server compressed the same files again for every visitor. Nginx now keeps them, and keeps answers that are the same for everybody for 30 seconds. In the "after" runs 1 in 4 visitors to the map checks a point (before: every one), so whole-page times are not compared. "Check a point" can do about 58 a second.

### Breakdowns
| What was broken | Result |
|---|---|
| Backend killed | back after 4.8 s; the map kept working from saved answers |
| Backend frozen | found after 104 s, the watchdog restarted it, back 4.3 s later |
| Frontend stopped | visitors see "The site is starting again" |
| Database stopped | database pages say so at once, others work; back by itself after 9.6 s |
| All parts restarted | back after 2.9 s |
| GitHub does not deliver the daily map | the server built it itself (1,115 of 1,115 places, stand-in weather) |

### Updates, database move, other web server
| Test | Result |
|---|---|
| Normal update with a visitor on the site | about 4 s with some errors (9 s when the Nginx files change too) |
| Update with a version that cannot start | found before the switch: 0 errors for the visitor |
| Going back by hand | works |
| Move from an outside database to the server's own, repeated a second time | row counts equal; refuses to overwrite a database in use |
| Backup and restore into an empty database | row counts equal |
| Behind another web server (guide B7) | works; two visitors have separate limits |

### Faults found by the rehearsal and fixed
1. Nginx 1.28 gets no security fixes since April 2026: now 1.30. Node 22 ends in April 2027: now 24.
2. After an update Nginx used the old container's address for up to 10 seconds, so the site test could fail for a good version.
3. The certificate was read again only through a job somebody had to set up; now Nginx does it twice a day.
4. A failed Let's Encrypt try left the server without any certificate.
5. Page files allowed shared caches to keep them for a year; a proxy could have shown an old version after an update.

### Not tested
A real domain with a Let's Encrypt certificate, the institute's network, a network that needs a proxy (guide B8), real phones, a real Copernicus measurement on the server.
