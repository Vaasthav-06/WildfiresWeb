#!/usr/bin/env bash
# First HTTPS certificate for $DOMAIN from Let's Encrypt (run once; deploy.sh calls it when no certificate exists).
# DNS must point here and port 80 must be open from the internet.
# Usage: bash deploy/server/scripts/init_letsencrypt.sh admin@institute.ac.in
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
EMAIL="${1:?give the contact e-mail for the certificate}"
DOMAIN="$(val DOMAIN)"
[ -n "$DOMAIN" ] || { echo "DOMAIN is empty in $ENV_FILE"; exit 1; }
LIVE="/etc/letsencrypt/live/$DOMAIN"

temporary_certificate() {   # self-signed, only so that Nginx can start
  compose run --rm --no-deps --entrypoint sh certbot -c "mkdir -p $LIVE && openssl req -x509 -nodes -newkey rsa:2048 -days 7 \
    -subj /CN=localhost -keyout $LIVE/privkey.pem -out $LIVE/fullchain.pem 2>/dev/null"
}

temporary_certificate
compose up -d --no-build
sleep 5

# A rehearsal first: it does not count against the limit of failed tries, and the site keeps its temporary certificate.
ASK=(certonly --webroot -w /var/www/certbot -d "$DOMAIN" --email "$EMAIL" --agree-tos --no-eff-email --non-interactive)
if ! compose run --rm --no-deps --entrypoint certbot certbot "${ASK[@]}" --dry-run; then
  # Without a certificate deploy.sh asks for a real one again at the next run.
  compose run --rm --no-deps --entrypoint rm certbot -rf "$LIVE"
  echo "Let's Encrypt could not reach http://$DOMAIN/ from the internet. Check the DNS entry and that port 80 is open, then run deploy.sh again."
  echo "If the server is only reachable inside the institute, ask the IT team for a certificate instead (TLS_CERT in $ENV_FILE)."
  exit 1
fi
compose run --rm --no-deps --entrypoint rm certbot -rf "$LIVE" "/etc/letsencrypt/archive/$DOMAIN" "/etc/letsencrypt/renewal/$DOMAIN.conf"
if ! compose run --rm --no-deps --entrypoint certbot certbot "${ASK[@]}"; then
  echo "The certificate was refused although the rehearsal worked. Wait an hour and run deploy.sh again."; exit 1
fi
compose exec nginx nginx -s reload
echo "Certificate installed for $DOMAIN. It renews itself."
