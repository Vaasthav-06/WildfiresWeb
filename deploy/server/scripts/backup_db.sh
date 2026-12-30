#!/usr/bin/env bash
# Nightly database backup (works for Neon or the local PostGIS container): a compressed pg_dump file,
# kept for $KEEP_DAYS days. Run every night by cron (deploy.sh cron adds it).
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
BACKUP_DIR="${BACKUP_DIR:-/srv/wildfire/backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
DATABASE_URL="$(val DATABASE_URL)"
[ -n "$DATABASE_URL" ] || { echo "DATABASE_URL is empty in $ENV_FILE"; exit 1; }
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/wildfire_$STAMP.dump"
# Joins the compose network so the "db" host name works after the move; Neon is reached over the internet.
NET="$(docker network ls --format '{{.Name}}' | grep -x "${PROJECT}_default" || true)"
# Only the "public" schema: that is where the site's tables are. (The PostGIS image adds helper tables in other schemas
# that the site's own database user may not read.) The file gets its final name only when it is complete and readable.
PART="$(basename "$OUT").partial"
trap 'rm -f "$BACKUP_DIR/$PART"; echo "BACKUP FAILED: no new backup was written"' ERR
docker run --rm ${NET:+--network "$NET"} -e DATABASE_URL="$DATABASE_URL" -v "$BACKUP_DIR:/backup" postgres:18-alpine \
  sh -c 'pg_dump --format=custom --schema=public --no-owner --no-privileges --dbname="$DATABASE_URL" --file="/backup/'"$PART"'" \
    && pg_restore --list "/backup/'"$PART"'" | grep -q "TABLE DATA public zones"'
mv "$BACKUP_DIR/$PART" "$OUT"
find "$BACKUP_DIR" -name 'wildfire_*.dump' -mtime +"$KEEP_DAYS" -delete
echo "Backup written: $OUT ($(du -h "$OUT" | cut -f1))"
