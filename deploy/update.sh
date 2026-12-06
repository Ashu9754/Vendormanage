#!/usr/bin/env bash
# Deploy a release: back up, pull the images for TAG, migrate, restart app and worker.
#   ./deploy/update.sh <commit-sha>      # a green CI build (recommended: pin a SHA)
#   ./deploy/update.sh latest
# Roll back by running it again with the previous SHA (migrations are backward-compatible).
set -euo pipefail
APP_DIR="${APP_DIR:-/opt/tsb-portal}"
TAG="${1:?usage: update.sh <commit-sha|latest>}"
cd "$APP_DIR"
DC="docker compose -f docker-compose.prod.yml --env-file .env.production"
echo "==> Backup before release"; ./deploy/backup.sh
sed -i "s/^TAG=.*/TAG=$TAG/" .env.production
echo "==> Pull $TAG"; $DC pull migrate web worker
echo "==> Migrate"; $DC run --rm migrate
echo "==> Restart"; $DC up -d web worker
if grep -q '^COMPOSE_PROFILES=.*caddy' .env.production; then $DC up -d caddy; fi
for _ in $(seq 1 40); do
  if $DC exec -T web node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then echo "Release $TAG is live."; exit 0; fi
  sleep 3
done
echo "The app is not ready after the update. Check: $DC logs web --tail 100"; exit 1
