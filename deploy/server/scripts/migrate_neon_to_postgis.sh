#!/usr/bin/env bash
# PENDING TASK for deployment day: copy the live Neon database into the local PostGIS container.
# Do not run before the owner gives the go-ahead. Neon is only read; nothing is deleted there.
# Steps: 1) start the db service  2) create the PostGIS extension and the app role  3) dump Neon  4) restore here.
# Usage (from WILDFIRE_WEB):
#   NEON_DATABASE_URL=postgresql://...neon.tech/... APP_DB_PASSWORD=... deploy/server/scripts/migrate_neon_to_postgis.sh
set -euo pipefail
trap 'echo "STOPPED at line $LINENO: the move is NOT finished. Neon was not changed; keep DATABASE_URL as it is."' ERR
: "${NEON_DATABASE_URL:?set NEON_DATABASE_URL (the current DATABASE_URL)}"
: "${APP_DB_PASSWORD:?set APP_DB_PASSWORD for the wildfire_app role}"
COMPOSE="docker compose -f deploy/server/docker-compose.yml --env-file deploy/server/.env.server --profile postgis"
if grep -qE '^DATABASE_URL=.*@db:' deploy/server/.env.server; then
  echo "The site already uses the database on this server. Copying Neon over it would delete newer data. Stopped."; exit 1
fi
read -r -p "Copy Neon into the local PostGIS database now? Type YES: " ok
[ "$ok" = "YES" ] || { echo "Stopped."; exit 1; }

$COMPOSE up -d db
# Ask over TCP: during its very first start PostgreSQL runs a short set-up server that answers only on the local
# socket and is then stopped, which would cut the next commands off.
until $COMPOSE exec -T db pg_isready -q -h 127.0.0.1 </dev/null; do sleep 2; done

# PostGIS and a least-privilege role for the app (no superuser, no CREATE EXTENSION).
$COMPOSE exec -T db sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<SQL
CREATE EXTENSION IF NOT EXISTS postgis;
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'wildfire_app') THEN
    CREATE ROLE wildfire_app LOGIN;
  END IF;
END \$\$;
ALTER ROLE wildfire_app PASSWORD '${APP_DB_PASSWORD}';
GRANT CONNECT ON DATABASE wildfire TO wildfire_app;
GRANT USAGE, CREATE ON SCHEMA public TO wildfire_app;
SQL

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p backups
docker run --rm -e NEON_DATABASE_URL="$NEON_DATABASE_URL" -v "$PWD/backups:/backup" postgres:18-alpine \
  sh -c "pg_dump --format=custom --schema=public --no-owner --no-privileges --dbname=\"\$NEON_DATABASE_URL\" --file=/backup/neon_$STAMP.dump"
echo "Neon dump: backups/neon_$STAMP.dump"

# Restore as the app role, so it owns the tables it uses. "--clean" lets this script be run again after a first try.
$COMPOSE exec -T db sh -c "pg_restore --clean --if-exists --no-owner --no-privileges --role=wildfire_app -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\"" < "backups/neon_$STAMP.dump" || \
  echo "pg_restore reported warnings (an existing postgis extension is expected); check the counts below."

# The same count in both databases, one line each.
COUNT="select 'users '||(select count(*) from users)||', zones '||(select count(*) from zones)||', vegetation '||(select count(*) from vegetation_history)||', scans '||(select count(*) from monitoring_scans)"
OLD="$(docker run --rm -e NEON_DATABASE_URL="$NEON_DATABASE_URL" postgres:18-alpine sh -c "psql \"\$NEON_DATABASE_URL\" -Atc \"$COUNT\"")"
NEW="$($COMPOSE exec -T db sh -c "psql -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -Atc \"$COUNT\"" </dev/null)"
echo; echo "Neon:        $OLD"; echo "This server: $NEW"
if [ "$OLD" != "$NEW" ]; then
  echo "NOT EQUAL. Keep DATABASE_URL as it is (Neon was not changed). If only 'scans' differs, somebody used the site during the copy: run this again."
  exit 1
fi
echo "Equal. Now set in deploy/server/.env.server:"
echo "  DATABASE_URL=postgresql://wildfire_app:<the app password>@db:5432/wildfire"
echo "and run: bash deploy/server/scripts/deploy.sh"
