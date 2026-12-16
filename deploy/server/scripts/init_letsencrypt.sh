#!/usr/bin/env bash
# First HTTPS certificate for $DOMAIN (run once, from the WILDFIRE_WEB folder, after DNS points here).
# Usage: deploy/server/scripts/init_letsencrypt.sh admin@institute.ac.in
set -euo pipefail
EMAIL="${1:?give the contact e-mail for Let's Encrypt}"
COMPOSE="docker compose -f deploy/server/docker-compose.yml --env-file deploy/server/.env.server"
DOMAIN="$(grep -E '^DOMAIN=' deploy/server/.env.server | cut -d= -f2 | awk '{print $1}')"
[ -n "$DOMAIN" ] || { echo "DOMAIN is empty in deploy/server/.env.server"; exit 1; }

# 1. A temporary self-signed certificate so Nginx can start.
$COMPOSE run --rm --entrypoint sh certbot -c "mkdir -p /etc/letsencrypt/live/$DOMAIN && \
  openssl req -x509 -nodes -newkey rsa:2048 -days 1 -subj /CN=localhost \
  -keyout /etc/letsencrypt/live/$DOMAIN/privkey.pem -out /etc/letsencrypt/live/$DOMAIN/fullchain.pem"
$COMPOSE up -d nginx

# 2. Replace it with a real one (HTTP-01 check through /.well-known/acme-challenge/).
$COMPOSE run --rm --entrypoint sh certbot -c "rm -rf /etc/letsencrypt/live/$DOMAIN /etc/letsencrypt/archive/$DOMAIN /etc/letsencrypt/renewal/$DOMAIN.conf"
$COMPOSE run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/certbot \
  -d "$DOMAIN" --email "$EMAIL" --agree-tos --no-eff-email
$COMPOSE exec nginx nginx -s reload
echo "Certificate installed for $DOMAIN."
