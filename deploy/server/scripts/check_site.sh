#!/usr/bin/env bash
# Tests the running site from this server: pages, data, security settings. Changes nothing.
#   bash deploy/server/scripts/check_site.sh
# It connects to this machine directly, so it also works before the DNS entry exists. A service outside (NASA,
# weather, database) that does not answer gives a warning, not a failure: the site itself is fine then.
set -u   # no "pipefail": "grep -q" stops reading early, which would then count as a failure now and then
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
need_env_file
DOMAIN="$(val DOMAIN)"; FAILED=0
if [ "$(val NGINX_SITE)" = behind-proxy ]; then
  P="$(val HTTP_PORT)"; case "$P" in *:*) ;; *) P="127.0.0.1:${P:-80}" ;; esac
  BASE="http://$P"; CURL=(curl -sS -m 30 -H "Host: $DOMAIN" -H "X-Forwarded-Proto: https")
else
  P="$(val HTTPS_PORT)"; P="${P:-443}"; IP=127.0.0.1; case "$P" in *:*) IP="${P%:*}"; P="${P##*:}" ;; esac
  BASE="https://$DOMAIN:$P"; CURL=(curl -sS -m 30 -k --resolve "$DOMAIN:$P:$IP")   # the certificate is checked separately below
fi
ok()   { echo "  ok       $*"; }
warn() { echo "  warning  $*"; }
bad()  { echo "  FAILED   $*"; FAILED=$((FAILED + 1)); }
get()  { "${CURL[@]}" "$BASE$1" 2>/dev/null; }
code() { "${CURL[@]}" -o /dev/null -w '%{http_code}' "$BASE$1" 2>/dev/null; }

# Right after an update Nginx needs a moment to notice the new containers: wait for them at most 30 seconds.
for i in $(seq 15); do [ "$(code /health)" = 200 ] && [ "$(code /login)" = 200 ] && break; sleep 2; done

echo "Pages"
for p in / /gis-portal /monitoring /deforestation /encroachment /forest-ops /model-explanation /login; do
  t="$("${CURL[@]}" -o /dev/null -w '%{http_code} %{time_total}' "$BASE$p" 2>/dev/null)"
  [ "${t%% *}" = 200 ] && ok "$p (${t#* } s)" || bad "$p answered ${t%% *}"
done
js="$(get / | grep -oE '/_next/static/[^"]+\.js' | head -n1)"
[ -n "$js" ] && [ "$(code "$js")" = 200 ] && ok "scripts load" || bad "scripts do not load"
[ "$(code /landcover/regions.json)" = 200 ] && ok "land cover files" || bad "land cover files are missing"

echo "Data"
[ "$(code /health)" = 200 ] && ok "backend answers" || bad "the backend does not answer"
get /api/v1/model-info | grep -q '"feature_importance":\[{' && ok "risk model is loaded" || bad "the risk model is not loaded"
get /api/v1/geofence/fences | grep -q '"corbett"' && ok "reserve outlines" || bad "reserve outlines are missing"
for i in 1 2 3 4 5 6; do map="$(get /api/v1/heatmap)"; grep -q '"source":"model"' <<<"$map" && break; sleep 3; done
grep -q '"source":"model"' <<<"$map" && ok "fire risk map, weather of $(grep -oE '"weather_time":"[^"]+"' <<<"$map" | cut -d'"' -f4)" || warn "no fire risk map yet"
get /api/v1/firms | grep -q '"available":true' && ok "NASA fires" || warn "NASA fires are not available"
[ "$(code '/api/v1/predict?lat=22.5&lon=78.5')" = 200 ] && ok "weather for 'Check a point'" || warn "the weather service does not answer this server (the visitor's browser asks it instead)"
get /api/v1/deforestation/zones | grep -q '"yearly"' && ok "database" || warn "the database does not answer or holds no reserves"

echo "Security"
head="$("${CURL[@]}" -D - -o /dev/null "$BASE/" 2>/dev/null | tr -d '\r')"
for h in strict-transport-security content-security-policy x-frame-options x-content-type-options; do grep -qi "^$h:" <<<"$head" && ok "$h" || bad "the header $h is missing"; done
[ "$(code /docs)" = 404 ] && [ "$(code /openapi.json)" = 404 ] && ok "API documentation is off" || bad "the API documentation is public"
[ "$(code /api/v1/admin/stats)" = 401 ] && ok "admin data needs a login" || bad "admin data is open"
if [ "$(val NGINX_SITE)" != behind-proxy ]; then
  if end="$(echo | openssl s_client -connect "$IP:$P" -servername "$DOMAIN" 2>/dev/null | openssl x509 -noout -enddate 2>/dev/null)"; then
    days=$(( ($(date -d "${end#*=}" +%s) - $(date +%s)) / 86400 ))
    [ "$days" -ge 14 ] && ok "certificate valid for $days more days" || warn "the certificate ends in $days days"
  else bad "no certificate"; fi
fi
[ "$FAILED" -eq 0 ] && echo "The site works." || echo "$FAILED test(s) failed."
exit $((FAILED > 0))
