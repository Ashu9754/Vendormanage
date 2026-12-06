#!/usr/bin/env bash
# Nightly PostgreSQL backup (custom format, restorable with pg_restore). Keeps 14 days.
# Copy the backups off the server too (e.g. rclone to Google Drive or S3): a backup on the
# same disk does not survive losing the server.
set -euo pipefail
# Dumps hold personal and bank data: readable by root only.
umask 077
APP_DIR="${APP_DIR:-/opt/tsb-portal}"
KEEP_DAYS="${KEEP_DAYS:-14}"
cd "$APP_DIR"
mkdir -p backups && chmod 700 backups
DC="docker compose -f docker-compose.prod.yml --env-file .env.production"
file="tsb_portal_$(date +%Y%m%d_%H%M).dump"
$DC exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d tsb_portal -Fc' > "backups/$file.partial"
mv "backups/$file.partial" "backups/$file"
find backups -name 'tsb_portal_*.dump' -mtime +"$KEEP_DAYS" -delete
echo "$(date -Is) backup ok: backups/$file ($(du -h "backups/$file" | cut -f1))"
