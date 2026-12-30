# shellcheck shell=bash disable=SC2034
# Shared by the scripts in this folder (not run on its own). Moves to the WILDFIRE_WEB folder and defines helpers.
cd "$(dirname "${BASH_SOURCE[0]}")/../../.." || exit 1
ENV_FILE=deploy/server/.env.server
PROJECT=wildfire   # the name in docker-compose.yml

# Value of one setting in .env.server (empty when missing).
val() { { grep -E "^$1=" "$ENV_FILE" 2>/dev/null || true; } | tail -n1 | cut -d= -f2- | tr -d '\r' | sed 's/[[:space:]]*$//'; }

set_val() {   # set_val NAME VALUE
  local tmp; tmp="$(mktemp)"
  NAME="$1" VALUE="$2" awk 'BEGIN{n=ENVIRON["NAME"];v=ENVIRON["VALUE"]} index($0,n"=")==1{print n"="v;done=1;next} {print} END{if(!done)print n"="v}' "$ENV_FILE" > "$tmp"
  cat "$tmp" > "$ENV_FILE"; rm -f "$tmp"   # written into the same file, so its permissions stay
}

compose() {
  local profile=()
  case "$(val DATABASE_URL)" in *@db:*) profile=(--profile postgis) ;; esac   # the database runs on this server
  NGINX_CONF_VERSION="$(cat deploy/server/nginx/*.template | sha1sum | cut -c1-12)" \
    docker compose -f deploy/server/docker-compose.yml --env-file "$ENV_FILE" "${profile[@]}" "$@"
}

need_env_file() { [ -f "$ENV_FILE" ] || { echo "First run: bash deploy/server/scripts/deploy.sh setup"; exit 1; }; }
