# Deployment Guide

Two ways to run the same code:

| | Today (free hosting) | Institute server |
|---|---|---|
| Frontend | Vercel (`frontend/`) | `frontend` container |
| Backend | Render (`deploy/Dockerfile`, `deploy/render.yaml`) | `backend` container (`deploy/server/Dockerfile.backend`) |
| Database | Neon | Neon first, then PostGIS container |
| HTTPS | Vercel / Render | Nginx + Let's Encrypt |
| Settings | Vercel/Render dashboards | `deploy/server/.env.server` |

Nothing in the code has to change to switch: only settings. Every new setting has a default that keeps today's behaviour (see `backend/settings.py`).

---

## A. Today's hosting (no action needed)
Everything keeps working with the existing Vercel and Render settings. Two recommended settings on Render:
- `JWT_SECRET` (64 random characters). Without it the server now uses a random secret per start (safe, but admins must log in again after each restart).
- Leave `RAG_ENABLED` unset: the chatbot needs about 340 MB more memory than the 512 MB free instance can spare.

---

## B. Institute server: first deployment

### B1. What to ask the institute IT team for
1. A Linux VM sized as in `INFRASTRUCTURE_REQUIREMENTS.md` (recommended 4 vCPU, 8 GB RAM, 80 GB SSD).
2. The subdomain, with a DNS `A` record pointing to the VM's public address.
3. Inbound 80 and 443 open to everyone; 22 only from the institute network.
4. Outbound HTTPS to the hosts listed in `INFRASTRUCTURE_REQUIREMENTS.md` §4.
5. Answers to: official map boundary (Survey of India) and non-commercial use of Open-Meteo (see `PRODUCTION_READINESS_REPORT.md`).

### B2. Prepare the server (once)
```bash
# Docker Engine + Compose plugin (Ubuntu): https://docs.docker.com/engine/install/ubuntu/
sudo usermod -aG docker $USER          # log out and in again
sudo mkdir -p /srv/wildfire && sudo chown $USER /srv/wildfire
cd /srv/wildfire
git clone <repository URL> WILDFIRE_WEB
cd WILDFIRE_WEB
```
Everything the pages need is in git. The 2 GB of satellite images and the `lc_rf_*.joblib` files are **not** needed on the server: the Land Cover Change page uses ready-made files.

### B3. Settings
```bash
cp deploy/server/.env.server.example deploy/server/.env.server   # never write a comment behind a value in this file
chmod 600 deploy/server/.env.server
nano deploy/server/.env.server
```
Fill in at least: `DOMAIN`, `ALLOWED_ORIGINS=https://<DOMAIN>`, `JWT_SECRET` (new, 64 characters), `DATABASE_URL` (Neon for now), `FIRMS_API_KEY`, `SENTINEL_HUB_CLIENT_ID/SECRET`. **Rotate the keys first** (new FIRMS key, new Sentinel Hub client, new Neon password), because old keys were once in git history.

### B4. Build and start
```bash
export COMPOSE="docker compose -f deploy/server/docker-compose.yml --env-file deploy/server/.env.server"
$COMPOSE build                        # 5-15 minutes the first time (images: about 1.7 GB + 0.5 GB)
bash deploy/server/scripts/init_letsencrypt.sh it-contact@institute.ac.in   # first certificate
$COMPOSE up -d
$COMPOSE ps                           # all services "healthy" / "running"
```

### B5. Check
```bash
curl -s https://<DOMAIN>/health                      # {"status":"ok",...}
$COMPOSE exec backend python -c "import urllib.request;print(urllib.request.urlopen('http://127.0.0.1:8000/ready').read().decode())"
curl -sI https://<DOMAIN>/ | grep -i -E "strict-transport|content-security|x-frame"
```
Then open every page in a browser (Fire Risk Map, Reserve Fire Alerts, NDVI Change, NDVI Trend, Land Cover Change, Reserve Risk Analysis, Model Metrics, Research Paper), and `/login`. If a page part is blocked, the browser console names the blocked host: add it to the CSP line in `deploy/server/nginx/wildfire.conf.template` and run `$COMPOSE restart nginx`.

### B6. Scheduled jobs (host crontab: `crontab -e`)
```cron
# database backup every night at 02:30, kept 14 days
30 2 * * * cd /srv/wildfire/WILDFIRE_WEB && bash deploy/server/scripts/backup_db.sh >> /srv/wildfire/backup.log 2>&1
# reload Nginx weekly so renewed certificates are used
0 4 * * 1 cd /srv/wildfire/WILDFIRE_WEB && docker compose -f deploy/server/docker-compose.yml --env-file deploy/server/.env.server exec -T nginx nginx -s reload
```
Copy `/srv/wildfire/backups` to a second place (institute backup storage) at least weekly.

---

## C. Moving the database from Neon to the server (pending task, deployment day)
Do this only after the site runs well on the server with Neon, and with the owner's go-ahead.
1. Add `POSTGRES_PASSWORD` (admin, new) to `.env.server`.
2. Run (Neon is only read):
   ```bash
   NEON_DATABASE_URL='<current Neon URL>' APP_DB_PASSWORD='<new app password>' \
     bash deploy/server/scripts/migrate_neon_to_postgis.sh
   ```
3. Compare the row counts it prints with Neon.
4. In `.env.server` set `DATABASE_URL=postgresql://wildfire_app:<app password>@db:5432/wildfire`.
5. `$COMPOSE --profile postgis up -d` and check `/ready` (`"database": {"ok": true}`).
6. Run `backup_db.sh` once by hand and confirm the file.
7. Keep Neon unchanged for two weeks as a fallback, then decide whether to delete it.

Rollback: put the Neon URL back in `DATABASE_URL` and `$COMPOSE up -d backend`.

---

## D. Updates and rollback
```bash
cd /srv/wildfire/WILDFIRE_WEB && git pull
sed -i 's/^IMAGE_TAG=.*/IMAGE_TAG=2027-01-20/' deploy/server/.env.server   # new tag, keep the old images
$COMPOSE build && $COMPOSE up -d
```
Rollback: set `IMAGE_TAG` back to the previous tag, `git checkout <previous commit>`, `$COMPOSE up -d` (no rebuild needed while the old images exist). Remove old images only after a week: `docker image prune`.

## E. Restore from a backup
```bash
TARGET_DATABASE_URL='postgresql://wildfire_admin:<password>@db:5432/wildfire' \
  bash deploy/server/scripts/restore_db.sh /srv/wildfire/backups/wildfire_<time>.dump
```
Test a restore once after the move (into a scratch database) so the backups are known to work.

## F. Logs and monitoring
- Logs: `$COMPOSE logs -f backend` (JSON lines with `LOG_FORMAT=json`). Docker keeps at most 5 × 10 MB per container.
- Health for an uptime monitor: `https://<DOMAIN>/health` (every 1–5 min). Detailed state: `/ready` (reachable only from inside the institute network or the server).
- Watch: heatmap age (`/ready` → `heatmap.age_seconds`, normally under 7 h), FIRMS age (under 30 min), `satellite.used_today` against the budget, disk use (`df -h`, `docker system df`).

## G. Switch-over checklist (today's hosting → institute server)
| # | Step | Setting / action |
|---|---|---|
| 1 | Server ready, DNS points to it | IT team |
| 2 | Keys rotated | new `FIRMS_API_KEY`, Sentinel Hub client, Neon password, `JWT_SECRET`; put the new values in Render and the local `.env` too, or today's site stops getting data |
| 3 | `.env.server` filled | `DOMAIN`, `ALLOWED_ORIGINS`, `APP_ENV=production`, `LOG_FORMAT=json`, `NEXT_PUBLIC_API_URL=` (empty) |
| 4 | Check that the pages show data: open the site, "Check a point", Reserve Fire Alerts, one NDVI scan | §B5 |
| 5 | Build, certificate, start, checks | §B4, §B5 |
| 6 | Backups scheduled | §B6 |
| 7 | Database moved (later) | §C |
| 8 | Old hosting | keep Vercel/Render running until the server has run a week; then point users to the new address |
Switching back at any time = use the Vercel address again (it keeps working unchanged).

## H. Launch day checklist
1. `$COMPOSE config --quiet` prints nothing.
2. `$COMPOSE ps`: backend and frontend "healthy".
3. `/ready` (B5): database `ok`, model `loaded`, heatmap `age_seconds` under 43,200, firms `configured` and fetched.
4. All eight pages on a computer and a phone; switch to Hindi and back.
5. "Check a point"; one NDVI Change scan; one PDF; sign in and out at `/login`.
6. From a second place in the campus network: no "Too many requests". (If all campus users share one address, raise the `RATE_...` values in `.env.server`.)
7. `backup_db.sh` once by hand; it must print "Backup written".
8. Uptime monitor on `/health`.

**If something is wrong:** the old site at Vercel keeps working and is the quickest way back. For a bad update use §D (previous `IMAGE_TAG`); for a bad database move put the Neon address back in `DATABASE_URL` and run `$COMPOSE up -d backend`. Nothing is deleted in Neon by any script here.

The chatbot is off. To switch it on later: `INSTALL_RAG=1` and `RAG_ENABLED=1`, rebuild, and first fix its risk names and advice (`backend/rag/response_builder.py` uses other bands than the map); no page shows it at present.
