#!/usr/bin/env bash
# Installs and updates the site on the institute server. Run from anywhere:
#   bash deploy/server/scripts/deploy.sh setup      once: makes the settings file (.env.server)
#   bash deploy/server/scripts/deploy.sh check      looks for problems, changes nothing
#   bash deploy/server/scripts/deploy.sh            installs or updates: check, build, start, test.
#                                                   If the new version fails its test, the previous one is started again.
#   bash deploy/server/scripts/deploy.sh rollback   goes back to the previous version
#   bash deploy/server/scripts/deploy.sh cron       adds the nightly backup and the watchdog to this user's crontab
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
PROBLEMS=0
ok()   { echo "  ok       $*"; }
warn() { echo "  warning  $*"; }
bad()  { echo "  PROBLEM  $*"; PROBLEMS=$((PROBLEMS + 1)); }

setup() {
  [ ! -f "$ENV_FILE" ] || { echo "$ENV_FILE already exists; edit it instead."; exit 1; }
  read -r -p "Address of the site, without https:// (e.g. wildfire.institute.ac.in): " domain
  [ -n "$domain" ] || { echo "Stopped: no address given."; exit 1; }
  cp deploy/server/.env.server.example "$ENV_FILE"; chmod 600 "$ENV_FILE"
  set_val DOMAIN "$domain"
  set_val ALLOWED_ORIGINS "https://$domain"
  set_val JWT_SECRET "$(head -c 48 /dev/urandom | base64 | tr -d '\n=+/')"
  echo "Written: $ENV_FILE (a new login secret was made)."
  echo "Now open it and fill in: DATABASE_URL, FIRMS_API_KEY, SENTINEL_HUB_CLIENT_ID, SENTINEL_HUB_CLIENT_SECRET."
  echo "Then run: bash deploy/server/scripts/deploy.sh check"
}

reach() { timeout 10 bash -c "exec 3<>/dev/tcp/$1/$2" 2>/dev/null; }

check() {
  need_env_file
  echo "Settings"
  local domain site tls_cert; domain="$(val DOMAIN)"; site="$(val NGINX_SITE)"; site="${site:-https}"; tls_cert="$(val TLS_CERT)"
  case "$domain" in ""|*example*) bad "DOMAIN is not set" ;; *) ok "address: $domain ($site)" ;; esac
  case ",$(val ALLOWED_ORIGINS)," in *",https://$domain,"*) ok "ALLOWED_ORIGINS holds https://$domain" ;; *) bad "ALLOWED_ORIGINS must hold https://$domain" ;; esac
  [ "$(val JWT_SECRET | tr -d '\n' | wc -c)" -ge 32 ] && ok "JWT_SECRET is long enough" || bad "JWT_SECRET needs at least 32 characters"
  [ "$(val APP_ENV)" = production ] || bad "APP_ENV must be production"
  for k in DATABASE_URL FIRMS_API_KEY SENTINEL_HUB_CLIENT_ID SENTINEL_HUB_CLIENT_SECRET HEATMAP_SNAPSHOT_URL; do
    [ -n "$(val $k)" ] && ok "$k is set" || warn "$k is empty: the pages that need it will say 'not available'"
  done
  [ -f "deploy/server/nginx/$site.conf.template" ] && [ "$site" != 00-common ] || bad "NGINX_SITE must be https or behind-proxy"
  [ "$(stat -c %a "$ENV_FILE")" = 600 ] || warn "other users of this server can read $ENV_FILE; run: chmod 600 $ENV_FILE"

  echo "This server"
  docker info >/dev/null 2>&1 && ok "Docker works" || { bad "Docker is not installed, not running, or this user may not use it"; return; }
  docker compose version >/dev/null 2>&1 && ok "Docker Compose $(docker compose version --short)" || bad "the Docker Compose plugin is missing"
  compose config --quiet && ok "docker-compose.yml and the settings fit together" || bad "Docker Compose refuses the settings (see the line above)"
  local free mem; free=$(df -Pm "$(docker info -f '{{.DockerRootDir}}' 2>/dev/null || echo /)" 2>/dev/null | awk 'NR==2{print int($4/1024)}'); free=${free:-$(df -Pm / | awk 'NR==2{print int($4/1024)}')}
  [ "$free" -ge 10 ] && ok "free disk space: $free GB" || bad "only $free GB of disk space free; at least 10 GB are needed to build"
  mem=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo)
  [ "$mem" -ge 3500 ] && ok "memory: $mem MB" || warn "only $mem MB of memory; 4 GB or more is advised"
  if [ -z "$(docker ps -q --filter "label=com.docker.compose.project=$PROJECT" --filter label=com.docker.compose.service=nginx)" ]; then
    for p in "$(val HTTP_PORT)" "$(val HTTPS_PORT)"; do
      p="${p##*:}"; [ -n "$p" ] || continue
      if [ -n "$(ss -Hltn "sport = :$p" 2>/dev/null)" ]; then bad "port $p is already used by another program (sudo ss -ltnp 'sport = :$p'); see section B7 of the guide"; else ok "port $p is free"; fi
    done
  fi

  echo "Certificate"
  if [ "$site" = behind-proxy ]; then
    ok "handled by the institute's web server"
    [ "$(val TRUSTED_PROXY)" != 127.0.0.1 ] && [ -n "$(val TRUSTED_PROXY)" ] || bad "TRUSTED_PROXY must be the address of the institute's web server; otherwise all visitors share one limit"
  elif [ -n "$tls_cert" ]; then
    local c="deploy/server/certs/${tls_cert##*/}" k; k="$(val TLS_KEY)"; k="deploy/server/certs/${k##*/}"
    if [ ! -r "$c" ] || [ ! -r "$k" ]; then bad "certificate files not found: $c and $k"
    elif ! openssl x509 -in "$c" -noout -checkend 604800 >/dev/null; then bad "the certificate has expired or ends within 7 days"
    elif [ "$(openssl x509 -in "$c" -noout -pubkey | sha1sum)" != "$(openssl pkey -in "$k" -pubout 2>/dev/null | sha1sum)" ]; then bad "the private key does not belong to the certificate"
    elif [[ "$(openssl x509 -in "$c" -noout -checkhost "$domain")" != *"does match"* ]]; then bad "the certificate is not for $domain"
    else ok "the institute's certificate, valid until $(openssl x509 -in "$c" -noout -enddate | cut -d= -f2)"; fi
  else
    getent hosts "$domain" >/dev/null && ok "DNS: $domain -> $(getent hosts "$domain" | awk '{print $1}' | sort -u | tr '\n' ' ')" || bad "DNS does not know $domain yet; Let's Encrypt cannot give a certificate"
    ok "Let's Encrypt; port 80 must be open from the internet"
  fi

  echo "Outside services this server must reach"
  local h
  for h in firms.modaps.eosdis.nasa.gov api.open-meteo.com identity.dataspace.copernicus.eu sh.dataspace.copernicus.eu raw.githubusercontent.com; do
    reach "$h" 443 && ok "$h" || warn "$h cannot be reached: ask the IT team to allow HTTPS (443) to it"
  done
  for h in registry-1.docker.io pypi.org registry.npmjs.org fonts.googleapis.com; do
    reach "$h" 443 && ok "$h (only for building)" || bad "$h cannot be reached; it is needed to build"
  done
  h="$(val DATABASE_URL | sed -nE 's#^[a-z]+://([^@/]*@)?([^:/?]+)(:([0-9]+))?.*#\2 \4#p')"
  if [ -n "$h" ] && [ "${h%% *}" != db ]; then
    local port="${h#* }"; reach "${h%% *}" "${port:-5432}" && ok "database server" || bad "the database server cannot be reached on port ${port:-5432}: ask the IT team to allow it"
  fi
  echo
}

wait_healthy() {   # wait_healthy SERVICE SECONDS
  local id state i
  for ((i = 0; i < $2; i += 2)); do
    id="$(compose ps -q "$1")"; state="$(docker inspect -f '{{.State.Health.Status}}' "$id" 2>/dev/null || echo missing)"
    [ "$state" = healthy ] && { echo "  $1 is healthy"; return 0; }
    [ "$(docker inspect -f '{{.RestartCount}}' "$id" 2>/dev/null || echo 0)" -lt 3 ] || break   # it crashes again and again
    sleep 2
  done
  echo "  $1 did not become healthy; its last lines:"; compose logs --tail 25 "$1"; return 1
}

start() { compose up -d --no-build && wait_healthy backend 120 && wait_healthy frontend 90 && wait_healthy nginx 90; }

go_back_to() {
  echo "Starting the previous version ($1) again."
  set_val IMAGE_TAG "$1"; start
}

install() {
  check
  [ "$PROBLEMS" -eq 0 ] || { echo "$PROBLEMS problem(s) above. Nothing was changed."; exit 1; }
  local previous new; previous="$(val IMAGE_TAG)"
  new="$(git rev-parse --short HEAD 2>/dev/null || echo build)"
  { git diff --quiet HEAD && [ -n "$new" ]; } 2>/dev/null && [ "$new" != "$previous" ] || new="$new-$(date +%m%d%H%M)"
  echo "Building version $new (5 to 15 minutes the first time). The running site is not touched."
  set_val IMAGE_TAG "$new"
  if ! compose build; then set_val IMAGE_TAG "$previous"; echo "The build failed. The running site was not changed."; exit 1; fi
  # Start the new backend once on the side, with the real settings. A version that cannot start is found here, before the switch.
  if ! compose run --rm --no-deps -T --entrypoint python backend -W ignore -c "import backend.main" </dev/null; then
    set_val IMAGE_TAG "$previous"; echo "The new version does not start (see above). The running site was not changed."; exit 1
  fi

  local site; site="$(val NGINX_SITE)"
  if [ "${site:-https}" = https ] && [ -z "$(val TLS_CERT)" ] && ! compose run --rm --no-deps --entrypoint sh certbot -c "test -f /etc/letsencrypt/live/$(val DOMAIN)/fullchain.pem" 2>/dev/null; then
    local email; read -r -p "E-mail address for Let's Encrypt (it warns there about certificate problems): " email
    bash deploy/server/scripts/init_letsencrypt.sh "$email"
  fi

  echo "Starting"
  if start && bash deploy/server/scripts/check_site.sh; then
    echo; echo "Version $new is running."
    if docker image inspect "wildfire-backend:$previous" >/dev/null 2>&1 && [ "$previous" != "$new" ]; then echo "$previous" > deploy/server/.previous_version; fi
    clean_up "$new" "$previous"
  else
    echo; echo "The new version did not pass."
    if docker image inspect "wildfire-backend:$previous" "wildfire-frontend:$previous" >/dev/null 2>&1; then go_back_to "$previous"; else echo "There is no previous version to go back to. See: section F of DEPLOYMENT_GUIDE.md"; fi
    exit 1
  fi
}

clean_up() {   # keep the running and the previous version; older ones only fill the disk
  docker image ls --format '{{.Repository}}:{{.Tag}}' | grep -E '^wildfire-(backend|frontend):' | grep -vE ":($1|${2:-none})\$" | while read -r old; do docker image rm "$old" >/dev/null 2>&1 && echo "Removed the old image $old"; done || true
}

cron() {
  local here; here="$(pwd)"
  { crontab -l 2>/dev/null | grep -v "$here/deploy/server/scripts/" || true
    echo "30 2 * * * bash $here/deploy/server/scripts/backup_db.sh >> \$HOME/wildfire_backup.log 2>&1"
    echo "*/2 * * * * bash $here/deploy/server/scripts/watchdog.sh >> \$HOME/wildfire_watchdog.log 2>&1"
  } | crontab -
  echo "Added: a database backup every night at 02:30 and the watchdog every 2 minutes. See them with: crontab -l"
}

case "${1:-install}" in
  setup) setup ;;
  check) check; [ "$PROBLEMS" -eq 0 ] && echo "No problems found." || { echo "$PROBLEMS problem(s) found."; exit 1; } ;;
  install) install ;;
  rollback) need_env_file; [ -s deploy/server/.previous_version ] || { echo "No previous version is known."; exit 1; }
            go_back_to "$(cat deploy/server/.previous_version)" && bash deploy/server/scripts/check_site.sh ;;
  cron) cron ;;
  *) sed -n '2,9p' "${BASH_SOURCE[0]}"; exit 1 ;;
esac
