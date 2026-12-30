# Infrastructure Requirements (institute server)

Last updated 30 Dec 2026 (newest measurements: section 10). The numbers come from measurements on the development machine (Windows, 16 logical CPUs, 15 GB RAM) with the real data, the real model and the live Neon database. Values marked **(estimate)** were not measured and must be checked on the server (see "Still to measure").

## 1. What runs on the server
| Part | Container | Notes |
|---|---|---|
| Web pages | `frontend` (Next.js 16, Node 24) | prerendered pages, no server-side data fetching |
| API | `backend` (FastAPI, Python 3.12, one process) | model, heatmap reader, FIRMS feed, encroachment rasters, chatbot |
| Reverse proxy | `nginx` | HTTPS, security headers, rate limits, `/api` → backend |
| Certificates | `certbot` | Let's Encrypt renewal |
| Database | Neon (cloud) **now** → `db` (PostgreSQL 18 + PostGIS 3.6) **after the move** | PostGIS is required |

## 2. Measured resource use
| Item | Measured | How |
|---|---|---|
| Backend memory, app + model loaded | 330 MB | offline import, Windows working set |
| Backend memory, running (DB, FIRMS, heatmap loaded) | 391 MB | after start-up warm-up |
| Backend memory after 600 requests at 100 users at once | 413–434 MB | load test |
| Chatbot (sentence-transformers + FAISS) extra | **+338 MB** | `RAG_ENABLED=1`, model and index loaded, one answer |
| Frontend (Node standalone) memory | 98 MB | after loading all 8 pages |
| Backend throughput, cached endpoints | 173–182 requests/s, p95 0.36–0.62 s at 50–100 users at once, 0 errors | one uvicorn process, localhost |
| Database-heavy endpoint, no cache, 50 users at once | 32–33 requests/s, p95 1.6–1.8 s, 0 errors | limited by the Neon round trip (~240 ms per query) and 10 pooled connections |
| Database size | 16 MB (users 1, zones 56, vegetation rows 28, scans 15) | Neon, 16 Dec 2026 |
| Imagery GeoTIFFs (`data/imagery`) | 2.07 GB, 5 reserves | folder size |
| Analysis cache (`data/cache`) | 63 MB, grows with each new year pair and satellite picture | folder size |
| Models | 42 MB (`xgboost_v2.pkl` 1.3 MB, legacy 7.5 MB, `lc_rf_*.joblib` 33 MB) | folder size |
| Static map / land-cover files in the frontend | 76 MB | folder size |

## 3. Recommended server
Assumption for sizing: up to **100 visitors active at the same time**, each causing about one API request every 5 s (≈20 requests/s). That is about one ninth of the measured capacity of one backend process on cached endpoints.

| | Minimum | Recommended | Why |
|---|---|---|---|
| CPU | 2 vCPU | 4 vCPU | backend is one Python process (mostly one core); the second core serves Nginx, Node and PostGIS. Building the images on the server uses all cores for a few minutes. |
| RAM | 4 GB | 8 GB | container limits: backend 2 GB (measured peak with chatbot ≈ 0.8 GB, the rest is room for encroachment analyses), frontend 0.5 GB, PostGIS 1 GB, Nginx/certbot 0.25 GB, plus the OS. A Next.js build on the server needs 1–2 GB **(estimate)**. |
| Disk (SSD) | 40 GB | 80 GB | data 2.2 GB, cache growth, Docker images (backend with CPU torch ≈ 2–3 GB, frontend ≈ 0.3 GB, **estimates**), one older image set for rollback, logs capped at 50 MB per container, 14 days of database backups (a few MB each), and room for more imagery (16 reserve-year composites today: 5 MB to 701 MB each, 130 MB on average). |
| OS | Ubuntu 24.04 LTS (or any Linux with Docker Engine 24+ and Compose v2) | | |

Without the chatbot (`RAG_ENABLED=0`) the backend needs about 340 MB less.

## 4. Network
| Direction | Port / host | Purpose |
|---|---|---|
| In | 443/tcp | the website (HTTPS) |
| In | 80/tcp | Let's Encrypt checks and redirect to HTTPS |
| In | 22/tcp | administration, only from the institute network |
| Out | `firms.modaps.eosdis.nasa.gov` | live fires (4 requests every 15 min) |
| Out | `api.open-meteo.com` | weather for "Check a point" and reserve analysis |
| Out | `identity.dataspace.copernicus.eu`, `sh.dataspace.copernicus.eu` | Sentinel-2 measurements |
| Out | `raw.githubusercontent.com` | heatmap file (every 10 min); if it does not arrive, the server makes the map itself from Open-Meteo |
| Out | Neon host (`*.neon.tech`, port 5432) | database, **until the move** |
| Out | `acme-v02.api.letsencrypt.org` | certificates |
| Out (build only) | Docker Hub, PyPI, `download.pytorch.org`, npm registry, `huggingface.co`, `fonts.googleapis.com`/`fonts.gstatic.com` (the frontend build downloads the Inter font once) | building the images |
| Visitors' browsers | `server.arcgisonline.com`, `gibs.earthdata.nasa.gov`, `api.open-meteo.com` | map tiles, weather fallback (allowed in the CSP); the font is served by the site |

Ports 3000, 8000 and 5432 are never opened to the outside; they stay inside the Docker network.

## 5. DNS
One `A` record (and `AAAA` if the server has IPv6) for the subdomain, pointing to the server's public address. Managed by the institute's IT team.

## 6. Storage and volumes
| Volume | Contents | Back up? |
|---|---|---|
| `IMAGERY_DIR` (bind mount, read-only) | GeoTIFF composites | yes, once (they only change when new imagery is added) |
| `backend-cache` | computed analyses, satellite pictures | no (rebuilt automatically) |
| `pgdata` | PostGIS database (after the move) | yes, nightly (`backup_db.sh`) |
| `certbot-conf` | certificates | optional (re-issued automatically) |

## 7. Outside service limits (checked on the providers' pages, 16 Dec 2026)
| Service | Limit | Use by this site |
|---|---|---|
| NASA FIRMS | 5,000 transactions / 10 min per key | 4 requests / 15 min, the same for any number of visitors |
| Open-Meteo (free) | 10,000 calls/day, 5,000/hour, 600/min, per IP; **non-commercial only; CC BY 4.0 credit** | one call per 0.1° cell per 10 min (cached); the heatmap is built elsewhere |
| Copernicus Sentinel Hub (free) | about 10,000 processing units and 10,000 requests per month (**not fully verified**) | capped by `SAT_DAILY_BUDGET` (300 calls/day) and per-visitor limits |
| Esri World Imagery | terms **not verified** | map background in visitors' browsers |

## 8. Still to measure on the server
- Real image sizes after `docker compose build`.
- Memory while a new encroachment year pair is analysed (not measured).
- Response times with Nginx and TLS in front, from a computer on another network.
- PostGIS container memory after the move.

## 9. Measured in Docker (27 Dec 2026, Ubuntu 24.04 in WSL)
Images: backend 1.66 GB (without the chatbot), frontend 452 MB. Memory: backend 193 MB at start and 407 MB after load, frontend 50 MB, Nginx 20 MB, PostGIS 86 MB. The satellite images (2.07 GB) are not needed on the server. The minimum server of section 3 (2 vCPU, 4 GB RAM, 40 GB disk) is enough for a small number of users.

## 10. Measured with a crowd (30 Dec 2026, same Docker setup)
500 visitors arriving within 5 seconds from one address get pages in 20 ms (p95) without an error, with the default limits (Nginx 1, frontend 1, backend 2 processor cores). At 1,000 Nginx reaches its processor limit and the limit per address refuses about 4 % of the requests; raise `NGINX_CPUS` to 2 if such crowds are expected. Highest memory: backend 361 MB, Nginx 83 MB, PostGIS 79 MB, frontend 66 MB. The network between the server and the visitors was not part of this test.
