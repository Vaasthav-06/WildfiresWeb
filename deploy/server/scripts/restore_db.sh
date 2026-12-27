#!/usr/bin/env bash
# Restore a backup made by backup_db.sh into the database in TARGET_DATABASE_URL.
# This replaces the tables in the target. It asks before doing anything.
# Usage: TARGET_DATABASE_URL=postgresql://... deploy/server/scripts/restore_db.sh /srv/wildfire/backups/wildfire_X.dump
set -euo pipefail
DUMP="${1:?give the .dump file}"
: "${TARGET_DATABASE_URL:?set TARGET_DATABASE_URL}"
read -r -p "Replace the tables in the target database with $(basename "$DUMP")? Type YES: " ok
[ "$ok" = "YES" ] || { echo "Stopped."; exit 1; }
NET="$(docker network ls --format '{{.Name}}' | grep -E '_default$' | grep -i server | head -n1 || true)"
docker run --rm -i ${NET:+--network "$NET"} -e TARGET_DATABASE_URL="$TARGET_DATABASE_URL" \
  -v "$(cd "$(dirname "$DUMP")" && pwd):/backup:ro" postgres:18-alpine \
  sh -c 'psql "$TARGET_DATABASE_URL" -qc "CREATE EXTENSION IF NOT EXISTS postgis" && pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$TARGET_DATABASE_URL" "/backup/'"$(basename "$DUMP")"'"' \
  || echo "Messages about the public schema, PostGIS or spatial_ref_sys are expected; anything else is not."
echo "Rows now in the database (compare with the source):"
docker run --rm ${NET:+--network "$NET"} -e TARGET_DATABASE_URL="$TARGET_DATABASE_URL" postgres:18-alpine \
  sh -c 'psql "$TARGET_DATABASE_URL" -c "select (select count(*) from users) users, (select count(*) from zones) zones, (select count(*) from vegetation_history) vegetation, (select count(*) from monitoring_scans) scans"'
