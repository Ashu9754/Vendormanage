#!/usr/bin/env bash
# First-time setup of the TSB portal on a fresh Ubuntu 22.04/24.04 VPS (e.g. Hostinger KVM 2).
# Run as root:
#   curl -fsSLO https://raw.githubusercontent.com/Ashu9754/Vendormanage/main/deploy/vps-setup.sh
#   less vps-setup.sh            # read it first
#   DOMAIN=portal.techskillboost.com ACME_EMAIL=you@example.com ADMIN_EMAIL=you@example.com bash vps-setup.sh
#
# PROXY=caddy (default): TSB alone on the server; a Caddy container serves HTTPS on 80/443.
# PROXY=nginx: the server already runs Nginx on 80/443 (e.g. shared with GharSaathi). TSB then
#   listens on 127.0.0.1:${WEB_PORT:-3100}, and this script adds an Nginx site plus a Certbot certificate.
#
# What it does: installs Docker (from Ubuntu's packages) if missing, opens only SSH/80/443 in the
# firewall, writes /opt/tsb-portal with generated strong passwords, starts Postgres, Redis, the app,
# the worker and Caddy (HTTPS), creates the first Super Admin, and schedules nightly backups.
# Safe to re-run: existing settings and data are kept.
set -euo pipefail

REPO_RAW="${REPO_RAW:-https://raw.githubusercontent.com/Ashu9754/Vendormanage/main}"
APP_DIR="${APP_DIR:-/opt/tsb-portal}"
DOMAIN="${DOMAIN:-}"
ACME_EMAIL="${ACME_EMAIL:-}"
ADMIN_EMAIL="${ADMIN_EMAIL:-}"
PROXY="${PROXY:-caddy}"
WEB_PORT="${WEB_PORT:-3100}"
case "$PROXY" in caddy|nginx) ;; *) echo "PROXY must be caddy or nginx"; exit 1 ;; esac

[ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo -i)."; exit 1; }
ask() {
  local var=$1 prompt=$2 value
  if [ -z "${!var}" ]; then read -rp "$prompt: " value; printf -v "$var" '%s' "$value"; fi
  [ -n "${!var}" ] || { echo "$var is required"; exit 1; }
}
ask DOMAIN "Portal domain (e.g. portal.techskillboost.com)"
ask ACME_EMAIL "Email for HTTPS certificate notices"
ask ADMIN_EMAIL "Email of the first Super Admin"

echo "==> Docker"
if ! command -v docker >/dev/null || ! docker compose version >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y docker.io docker-compose-v2
  systemctl enable --now docker
fi
docker --version; docker compose version

echo "==> Swap (2 GB safety net for small plans such as KVM 1)"
if [ -z "$(swapon --show --noheadings)" ] && [ ! -f /swapfile ]; then
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  sysctl -q vm.swappiness=10 && echo 'vm.swappiness=10' > /etc/sysctl.d/99-tsb-swap.conf
fi
swapon --show || true

echo "==> Firewall (SSH, HTTP, HTTPS only)"
if command -v ufw >/dev/null; then
  ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw allow 443/udp >/dev/null
  ufw --force enable >/dev/null; ufw status | head -8
fi

echo "==> SSH: keys only"
# sshd keeps the FIRST value it reads, and Hostinger's 50-cloud-init.conf turns passwords on, so this file
# must sort before it. Only applied when root already has a key, so nobody is locked out.
if [ -s /root/.ssh/authorized_keys ] && [ -d /etc/ssh/sshd_config.d ]; then
  printf '%s\n' "PasswordAuthentication no" "KbdInteractiveAuthentication no" "PermitRootLogin prohibit-password" \
    "X11Forwarding no" "MaxAuthTries 3" "LoginGraceTime 30" > /etc/ssh/sshd_config.d/01-tsb-hardening.conf
  sshd -t && systemctl reload ssh || true
else
  echo "    skipped: add an SSH key for root first, then re-run to turn password logins off"
fi

echo "==> Automatic security updates"
apt-get install -y unattended-upgrades >/dev/null && dpkg-reconfigure -f noninteractive unattended-upgrades >/dev/null || true

echo "==> Files in $APP_DIR"
mkdir -p "$APP_DIR/deploy" "$APP_DIR/backups"
chmod 700 "$APP_DIR/backups"
cd "$APP_DIR"
curl -fsSL "$REPO_RAW/docker-compose.prod.yml" -o docker-compose.prod.yml
for f in Caddyfile nginx-tsb-portal.conf backup.sh update.sh; do curl -fsSL "$REPO_RAW/deploy/$f" -o "deploy/$f"; done
chmod +x deploy/*.sh

SEED_PASSWORD=""
if [ ! -f .env.production ]; then
  gen() { openssl rand -hex 24; }
  PROFILES=""; if [ "$PROXY" = caddy ]; then PROFILES=caddy; fi
  PG_PW=$(gen); REDIS_PW=$(gen); SEED_PASSWORD="Tsb-$(openssl rand -hex 8)!"
  cat > .env.production <<ENV
DOMAIN=$DOMAIN
ACME_EMAIL=$ACME_EMAIL
TAG=latest
IMAGE_PREFIX=ghcr.io/ashu9754/vendormanage
COMPOSE_PROFILES=$PROFILES
WEB_PORT=$WEB_PORT
POSTGRES_USER=tsb
POSTGRES_PASSWORD=$PG_PW
REDIS_PASSWORD=$REDIS_PW
DATABASE_URL=postgresql://tsb:$PG_PW@postgres:5432/tsb_portal?schema=public
REDIS_URL=redis://:$REDIS_PW@redis:6379/0
APP_URL=https://$DOMAIN
# Email: fill in your SMTP provider, then run: docker compose -f docker-compose.prod.yml --env-file .env.production up -d web worker
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASS=
SMTP_FROM=TSB Portal <no-reply@${DOMAIN#*.}>
SEED_SUPERADMIN_EMAIL=$ADMIN_EMAIL
SEED_SUPERADMIN_PASSWORD=$SEED_PASSWORD
LOG_LEVEL=info
ENV
  chmod 600 .env.production
  echo "Created .env.production with generated passwords (readable by root only)."
else
  echo "Keeping the existing .env.production."
fi

DC="docker compose -f docker-compose.prod.yml --env-file .env.production"
echo "==> Images"; $DC pull
echo "==> Database and Redis"; $DC up -d postgres redis
echo "==> Migrations"; $DC run --rm migrate
if [ -n "$SEED_PASSWORD" ]; then
  echo "==> First Super Admin and reference data"; $DC run --rm worker npx prisma db seed
  sed -i 's/^SEED_SUPERADMIN_PASSWORD=.*/SEED_SUPERADMIN_PASSWORD=/' .env.production
fi
echo "==> App and worker"; $DC up -d web worker
if [ "$PROXY" = caddy ]; then
  echo "==> HTTPS (Caddy)"; $DC up -d caddy
else
  echo "==> HTTPS (host Nginx + Certbot)"
  command -v nginx >/dev/null || apt-get install -y nginx
  command -v certbot >/dev/null || apt-get install -y certbot python3-certbot-nginx
  sed -e "s/__DOMAIN__/$DOMAIN/g" -e "s/__WEB_PORT__/$WEB_PORT/g" deploy/nginx-tsb-portal.conf > "/etc/nginx/sites-available/tsb-portal.conf"
  ln -sf /etc/nginx/sites-available/tsb-portal.conf /etc/nginx/sites-enabled/tsb-portal.conf
  nginx -t && systemctl reload nginx
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos -m "$ACME_EMAIL" --redirect || echo "Certbot failed: check that DNS for $DOMAIN points here, then run: certbot --nginx -d $DOMAIN"
fi

echo "==> Nightly backup at 02:30 (keeps 14 days in $APP_DIR/backups)"
# `crontab -l` fails when root has no crontab yet, and `grep -v` fails when nothing is left: neither may
# stop the script under `set -euo pipefail` (it would skip the cron and the one-time password below).
( { crontab -l 2>/dev/null || true; } | { grep -v 'tsb-portal/deploy/backup.sh' || true; }; echo "30 2 * * * $APP_DIR/deploy/backup.sh >> $APP_DIR/backups/backup.log 2>&1" ) | crontab -

echo "==> Waiting for the app"
for _ in $(seq 1 60); do
  if $DC exec -T web node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then ok=1; break; fi
  sleep 3
done
[ "${ok:-0}" = 1 ] && echo "App is ready." || { echo "App did not become ready; check: $DC logs web"; exit 1; }

echo
echo "Done. Open https://$DOMAIN (HTTPS works once DNS for $DOMAIN points at this server)."
if [ -n "$SEED_PASSWORD" ]; then
  echo "Super Admin: $ADMIN_EMAIL"
  echo "Temporary password (shown once, not stored on disk): $SEED_PASSWORD"
  echo "Sign in and change it straight away: My Profile -> Change password."
fi
