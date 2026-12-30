#!/usr/bin/env bash
# Run by cron every 2 minutes. Docker restarts a program that ends, but not one that hangs: a container that fails
# its health test 3 times in a row is only marked "unhealthy". This starts such a container again.
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/common.sh"
for id in $(docker ps -q --filter health=unhealthy --filter "label=com.docker.compose.project=$PROJECT"); do
  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $(docker inspect -f '{{.Name}}' "$id") did not answer; restarting it"
  docker restart "$id" >/dev/null
done
