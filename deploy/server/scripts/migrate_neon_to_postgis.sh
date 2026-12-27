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

# Restore as the app role, so it owns the tables it uses.
$COMPOSE exec -T db sh -c "pg_restore --no-owner --no-privileges --role=wildfire_app -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\"" < "backups/neon_$STAMP.dump" || \
  echo "pg_restore reported warnings (an existing postgis extension is expected); check the counts below."

$COMPOSE exec -T db sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "select (select count(*) from users) users, (select count(*) from zones) zones, (select count(*) from vegetation_history) vegetation, (select count(*) from monitoring_scans) scans;"'
echo
echo "Compare the counts with Neon (16 Dec 2026: users 1, zones 56, vegetation 28, scans 15; scans grow with use)."
echo "Then set DATABASE_URL=postgresql://wildfire_app:<password>@db:5432/wildfire in .env.server and restart the backend."
