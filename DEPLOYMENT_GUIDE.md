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

One tool does the work: `deploy/server/scripts/deploy.sh`. It checks the server, builds, starts and tests the site. If a new version fails its test, it starts the previous one again.

### B1. What to ask the institute IT team
| # | Question | Why it matters |
|---|---|---|
| 1 | A Linux server (Ubuntu 24.04): 4 processor cores, 8 GB memory, 80 GB disk. Smallest that works: 2 cores, 4 GB, 40 GB | `INFRASTRUCTURE_REQUIREMENTS.md` |
| 2 | The subdomain, with a DNS entry pointing to the server | needed before the first start |
| 3 | **Do visitors reach the server directly, or through the institute's own web server?** | decides `NGINX_SITE`, see B3 |
| 4 | **Is port 80 open from the internet, or will they give a certificate?** | decides how HTTPS is set up, see B3 |
| 5 | May the server open connections to the addresses in `INFRASTRUCTURE_REQUIREMENTS.md` section 4? Does it need a proxy for that? | fires, weather, satellite data, database |
| 6 | Is port 5432 to the outside allowed? | only while the database is still at Neon; if not, do section C first |

Open to visitors: ports 80 and 443. Port 22 only from the institute network.

### B2. Prepare the server (once)
```bash
# Docker: https://docs.docker.com/engine/install/ubuntu/  (Docker Engine and the Compose plugin)
sudo systemctl enable --now docker      # the site then starts by itself after a reboot
sudo usermod -aG docker $USER           # log out and in again
sudo mkdir -p /srv/wildfire && sudo chown $USER /srv/wildfire && cd /srv/wildfire
git clone https://github.com/Vaasthav-06/WildfiresWeb.git WILDFIRE_WEB && cd WILDFIRE_WEB
```
Use `git clone`; do not copy the folder from your computer (it holds private files). Everything the pages need is in git.

### B3. Settings
```bash
bash deploy/server/scripts/deploy.sh setup      # asks for the address, makes the settings file and a new login secret
nano deploy/server/.env.server                  # never write a comment behind a value in this file
```
Fill in `DATABASE_URL`, `FIRMS_API_KEY`, `SENTINEL_HUB_CLIENT_ID` and `SENTINEL_HUB_CLIENT_SECRET` (the same values as in the local `.env`). Then choose how visitors reach the server:

| The IT team says | Set in `.env.server` |
|---|---|
| Visitors reach it directly, port 80 is open from the internet | nothing; the tool gets a free certificate from Let's Encrypt and renews it |
| Visitors reach it directly, and they give a certificate (also for a campus-only site) | put `fullchain.pem` and `privkey.pem` in `deploy/server/certs/`; `TLS_CERT=/etc/nginx/certs/fullchain.pem`, `TLS_KEY=/etc/nginx/certs/privkey.pem` |
| Visitors go through the institute's web server | `NGINX_SITE=behind-proxy` and section B7 |

### B4. Check, then install
```bash
bash deploy/server/scripts/deploy.sh check      # changes nothing; every line should say "ok"
bash deploy/server/scripts/deploy.sh            # 5 to 15 minutes the first time
```
The check names each problem in plain words: a missing setting, a used port, a blocked address, a wrong certificate. At the end the tool tests the pages, the data and the security settings and prints "The site works."

### B5. Look at it yourself
Open every page on a computer and a phone, and sign in at `/login`. The test can be repeated at any time:
```bash
bash deploy/server/scripts/check_site.sh
```

### B6. Night backup and watchdog (once)
```bash
bash deploy/server/scripts/deploy.sh cron
```
This adds two jobs: a database backup every night at 02:30 (kept 14 days in `/srv/wildfire/backups`) and a watchdog that restarts a part of the site that hangs (every 2 minutes). Copy the backups to a second place once a week. Certificates need no job.

### B7. Behind the institute's web server
The institute's web server handles HTTPS and forwards to this one over plain HTTP. In `.env.server`:

| Setting | Both on the same machine | On two machines |
|---|---|---|
| `NGINX_SITE` | `behind-proxy` | `behind-proxy` |
| `HTTP_PORT` | `127.0.0.1:8080` | `80` |
| `HTTPS_PORT` | `127.0.0.1:8443` (not used) | `127.0.0.1:8443` (not used) |
| `TRUSTED_PROXY` | `172.16.0.0/12` | the address of the institute's web server |

`TRUSTED_PROXY` matters: without it all visitors look like one, and they share one limit. On two machines the IT team should allow port 80 only from their web server.

For the IT team, Nginx:
```nginx
location / {
    proxy_pass http://127.0.0.1:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto https;
    proxy_read_timeout 300s;      # a live satellite measurement can take minutes
}
```
Apache (modules proxy, proxy_http, headers):
```apache
ProxyPreserveHost On
RequestHeader set X-Forwarded-Proto https
ProxyPass        / http://127.0.0.1:8080/ timeout=300
ProxyPassReverse / http://127.0.0.1:8080/
```

### B8. If the server needs a proxy to reach the internet
Ask the IT team for its address and tell Docker about it, once for downloads (`/etc/systemd/system/docker.service.d/proxy.conf`, see https://docs.docker.com/engine/daemon/proxy/) and once for building and running (`~/.docker/config.json`):
```json
{"proxies": {"default": {"httpProxy": "http://PROXY:PORT", "httpsProxy": "http://PROXY:PORT",
  "noProxy": "localhost,127.0.0.1,backend,frontend,db"}}}
```
`noProxy` is needed: the health tests inside the containers must not go through the proxy. A database at Neon does not work through such a proxy; do section C first. (This section was not tried; there was no such network to test with.)

---

## C. Moving the database from Neon to the server (pending task, deployment day)
Do this only after the site runs well on the server with Neon, and with the owner's go-ahead.
1. Add `POSTGRES_PASSWORD` (admin, new) to `.env.server`. Make both passwords with `openssl rand -hex 24` (letters and numbers only, so they are safe inside an address).
2. Run (Neon is only read):
   ```bash
   NEON_DATABASE_URL='<current Neon URL>' APP_DB_PASSWORD='<new app password>' \
     bash deploy/server/scripts/migrate_neon_to_postgis.sh
   ```
3. It counts the rows in both databases and must print "Equal". (Three `pg_restore` messages about the schema `public` and `spatial_ref_sys` are normal.)
4. In `.env.server` set `DATABASE_URL=postgresql://wildfire_app:<app password>@db:5432/wildfire`.
5. `bash deploy/server/scripts/deploy.sh` (it sees that the database is local and starts it too), then `check_site.sh` must say `ok database`.
6. Run `backup_db.sh` once by hand and confirm the file.
7. Keep Neon unchanged for two weeks as a fallback, then decide whether to delete it.

Going back: put the Neon address back in `DATABASE_URL` and run `deploy.sh` again.

---

## D. Updates and going back
```bash
cd /srv/wildfire/WILDFIRE_WEB && git pull && bash deploy/server/scripts/deploy.sh
```
The running site stays up while the new version is built. The change itself takes a few seconds; pages opened in that moment say "The site is starting again" and reload by themselves. If the new version fails its test, the previous one is started again.

Going back by hand: `bash deploy/server/scripts/deploy.sh rollback`. The tool keeps the running and the previous version and removes older ones.

## E. Restore from a backup
```bash
TARGET_DATABASE_URL='postgresql://wildfire_admin:<password>@db:5432/wildfire' \
  bash deploy/server/scripts/restore_db.sh /srv/wildfire/backups/wildfire_<time>.dump
```
Test a restore once after the move (into a scratch database) so the backups are known to work.

## F. Logs and monitoring
Short form for all commands below, from the `WILDFIRE_WEB` folder:
```bash
export COMPOSE="docker compose -f deploy/server/docker-compose.yml --env-file deploy/server/.env.server"
```
- State of the parts: `$COMPOSE ps` (all "healthy"). Logs: `$COMPOSE logs -f backend`. Docker keeps at most 5 files of 10 MB per part.
- Watchdog: `~/wildfire_watchdog.log` has a line for every restart. More than one a week is a reason to look at the backend's log.
- For an uptime monitor: `https://<DOMAIN>/health`, every 1 to 5 minutes. Details: `/ready` (only from inside the institute network).
- Look once a week at: free disk space (`df -h`), the newest file in `/srv/wildfire/backups`, and `check_site.sh`.
- Fire risk map: made once a day by a job on GitHub. If it has not arrived by 10:00 UTC (3:30 PM in India), the server makes the map itself (`HEATMAP_SELF_BUILD_AFTER_HOURS`).

## G. From today's hosting to the institute server
| # | Step | Where |
|---|---|---|
| 1 | Answers from the IT team | B1 |
| 2 | Server prepared, settings filled in, `deploy.sh check` without problems | B2 to B4 |
| 3 | Site installed, looked at on a computer and a phone | B4, B5 |
| 4 | Backup and watchdog switched on; one backup made by hand | B6 |
| 5 | Database moved to the server | C |
| 6 | Old hosting | leave Vercel and Render running until the server has run well for a week, then point people to the new address |

While both sites run, they share one Copernicus account (10,000 free units a month). Set `SAT_MONTHLY_UNITS=4500` on the server for that time.

## H. Launch day checklist
1. `deploy.sh check` and `check_site.sh`: no problem, no failure.
2. All seven pages on a computer and a phone; switch to Hindi and back.
3. "Check a point"; one NDVI Change comparison; one PDF; sign in and out at `/login`.
4. From a second place in the campus network: no "Too many requests". (If all campus users share one address, raise the `RATE_...` values in `.env.server`.)
5. `bash deploy/server/scripts/backup_db.sh` prints "Backup written".
6. Uptime monitor on `/health`.

**If something is wrong:** the old site at Vercel keeps working and is the quickest way back. For a bad update use section D; for a bad database move put the Neon address back in `DATABASE_URL` and run `deploy.sh`. Nothing is deleted in Neon by any script here.

The chatbot is off. To switch it on later: `INSTALL_RAG=1` and `RAG_ENABLED=1`, rebuild, and first fix its risk names and advice (`backend/rag/response_builder.py` uses other bands than the map); no page shows it at present.
