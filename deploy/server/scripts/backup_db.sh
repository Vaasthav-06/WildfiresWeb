#!/usr/bin/env bash
# Nightly database backup (works for Neon or the local PostGIS container): a compressed pg_dump file,
# kept for $KEEP_DAYS days. Run from the WILDFIRE_WEB folder; schedule with cron (see DEPLOYMENT_GUIDE.md).
set -euo pipefail
BACKUP_DIR="${BACKUP_DIR:-/srv/wildfire/backups}"
KEEP_DAYS="${KEEP_DAYS:-14}"
ENV_FILE="deploy/server/.env.server"
DATABASE_URL="$(grep -E '^DATABASE_URL=' "$ENV_FILE" | cut -d= -f2- | awk '{print $1}')"
[ -n "$DATABASE_URL" ] || { echo "DATABASE_URL is empty in $ENV_FILE"; exit 1; }
mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUT="$BACKUP_DIR/wildfire_$STAMP.dump"
# Joins the compose network so the "db" host name works after the move; Neon is reached over the internet.
NET="$(docker network ls --format '{{.Name}}' | grep -E '_default$' | grep -i server | head -n1 || true)"
docker run --rm ${NET:+--network "$NET"} -e DATABASE_URL="$DATABASE_URL" -v "$BACKUP_DIR:/backup" postgres:18-alpine \
  sh -c 'pg_dump --format=custom --no-owner --no-privileges --dbname="$DATABASE_URL" --file="/backup/'"$(basename "$OUT")"'"'
find "$BACKUP_DIR" -name 'wildfire_*.dump' -mtime +"$KEEP_DAYS" -delete
echo "Backup written: $OUT ($(du -h "$OUT" | cut -f1))"
