# Deployment guide

The portal runs as three processes built from one `Dockerfile`:

| Target    | What it runs                                    | Scale                     |
|-----------|-------------------------------------------------|---------------------------|
| `web`     | Next.js standalone server (`node server.js`)    | 1..n behind a TLS proxy   |
| `worker`  | BullMQ import/report worker + email dispatcher  | 1..n (jobs are claimed with `SKIP LOCKED`, safe in parallel) |
| `migrate` | `prisma migrate deploy` (one-shot)              | once per release, before `web`/`worker` |

Dependencies: PostgreSQL 16 (with the `pg_trgm` extension available) and Redis 7.

## Quick start: Hostinger VPS (recommended)

This is the path chosen for TSB: a Hostinger VPS running everything with Docker. **KVM 1** (1 vCPU, 4 GB RAM, 50 GB disk) is enough to start for a small team (the setup script adds 2 GB swap as a safety net). Move to **KVM 2** (2 vCPU, 8 GB) when imports or exports start to slow the portal for others; Hostinger upgrades a VPS in place. The marketing site `techskillboost.com` stays on the existing Business Web Hosting plan; the portal runs on its own subdomain, `portal.techskillboost.com`.

**1. Buy and set up the VPS (in hPanel)**
- VPS → KVM 2. Choose **Ubuntu 24.04** (plain, or "Ubuntu 24.04 with Docker") and a data centre close to users (India, if offered).
- Set a strong root password, and preferably add your SSH public key.
- Note the VPS's public IPv4 address.

**2. Point the subdomain at the VPS**
- hPanel → Domains → techskillboost.com → DNS: add an **A record** with name `portal` pointing at the VPS IPv4 address (TTL 300). This doesn't touch the existing website.
- Check it from your computer: `nslookup portal.techskillboost.com` should show the VPS IP.

**3. Run the setup script on the VPS** (SSH in as root, e.g. hPanel's browser terminal or `ssh root@<ip>`):

```bash
curl -fsSLO https://raw.githubusercontent.com/Ashu9754/Vendormanage/main/deploy/vps-setup.sh
less vps-setup.sh   # read what it does
DOMAIN=portal.techskillboost.com ACME_EMAIL=<your email> ADMIN_EMAIL=<super admin email> bash vps-setup.sh
```

The script:
- installs Docker if it's missing
- allows only SSH, 80 and 443 through the firewall, and turns on automatic security updates
- writes `/opt/tsb-portal/.env.production` with generated passwords (readable by root only)
- starts PostgreSQL, Redis, the app, the worker and Caddy, which fetches the HTTPS certificate by itself
- creates the first Super Admin and prints its one-time password
- schedules a nightly backup

It is safe to run again.

**4. Finish**
- Open https://portal.techskillboost.com, sign in as the Super Admin and change the password.
- Email: put your SMTP details (e.g. the Hostinger business mailbox: `smtp.hostinger.com`, port 465 or 587) into `/opt/tsb-portal/.env.production`, then run `docker compose -f docker-compose.prod.yml --env-file .env.production up -d web worker`.
- Copy `/opt/tsb-portal/backups` off the server regularly. A backup on the same disk doesn't survive losing the server.

**Releasing an update:** push to `main`, wait for CI to go green, then on the VPS run `/opt/tsb-portal/deploy/update.sh <commit-sha>`. It backs up, pulls, migrates, restarts and waits until the app is healthy. To roll back, run it again with the previous SHA.

## Shared server: TSB + GharSaathi on one Hostinger KVM 4

Both apps fit on one **KVM 4** (4 vCPU, 16 GB RAM, 200 GB disk). GharSaathi is sized for this plan: Postgres with 2 GB shared buffers, 8 API workers, ClamAV and Redis capped at 512 MB, together roughly 6–8 GB at peak. TSB idles at about 0.3 GB and peaks around 1.5 GB during big imports or exports. GharSaathi installs Nginx on the host for ports 80/443, so TSB runs behind that same Nginx instead of its own Caddy.

| | GharSaathi | TSB portal |
|---|---|---|
| Domains | its website + API domains | `portal.techskillboost.com` |
| Loopback ports | 3000 (web), 18080 (API) | 3100 (web) |
| Folder | `/opt/gharsaathi` | `/opt/tsb-portal` |
| Database / Redis | its own containers | its own containers (separate, not shared) |
| HTTPS | host Nginx + Certbot | same host Nginx + Certbot |

Order on a fresh VPS:
1. Set up **GharSaathi first** with its `SINGLE_SERVER_DEPLOY.md`. Its `harden-server.sh` installs Docker, Nginx, Certbot, the firewall and fail2ban, and switches SSH to key-only.
2. Add the DNS A record `portal` → the VPS IP (hPanel → Domains → techskillboost.com → DNS).
3. Then TSB, as root:

```bash
curl -fsSLO https://raw.githubusercontent.com/Ashu9754/Vendormanage/main/deploy/vps-setup.sh
PROXY=nginx DOMAIN=portal.techskillboost.com ACME_EMAIL=<your email> ADMIN_EMAIL=<super admin email> bash vps-setup.sh
```

With `PROXY=nginx` the script doesn't start Caddy. It adds `/etc/nginx/sites-available/tsb-portal.conf` (from `deploy/nginx-tsb-portal.conf`), gets the certificate with Certbot and reloads Nginx, without touching GharSaathi's sites. Updates use `/opt/tsb-portal/deploy/update.sh <sha>`, same as before.

## 1. Environment variables

Validated at start-up by `src/lib/env.ts`. In production an invalid value stops the process with the variable **names** only (values are never printed).

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | yes | `postgresql://user:pass@host:5432/tsb_portal?schema=public`. Must not use the dev password in production. Add `&connection_limit=10` per web instance as needed. |
| `APP_URL` | yes | Public base URL, `https://…` in production. Used in emails (reset links) and as an allowed `Origin` for state-changing requests. |
| `REDIS_URL` | yes (prod) | `redis://:password@host:6379/0` (or `rediss://`). Durable import queue and shared rate limits. |
| `IMPORT_WORKER_EMBEDDED` | no | `true` runs the worker and email dispatcher inside the web process (dev / single instance). Use `false` with separate `worker` containers. |
| `IMPORT_WORKER_CONCURRENCY` | no | Jobs per worker process (default 2). |
| `IMPORT_QUEUE_DRIVER` | no | `inline` only for tests. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | no | Outgoing email. Without `SMTP_HOST` email notifications are marked SKIPPED (in-app notifications still work) and password-reset links are logged in dev only. `SMTP_FROM` is required when `SMTP_HOST` is set. |
| `LOG_LEVEL` | no | `debug` / `info` (default) / `warn` / `error`. |
| `SERVICE_NAME` | no | Label in structured logs (`web`, `worker`). |
| `SEED_SUPERADMIN_EMAIL`, `SEED_SUPERADMIN_PASSWORD` | first install only | Used by `npm run db:seed` to create the first Super Admin. Remove afterwards and change the password at first login. |

Keep secrets in the platform's secret store or in `.env.production` with `chmod 600`; `.env*` files are git- and docker-ignored.

## 2. First install

On the server (Docker + Docker Compose installed), with only `docker-compose.prod.yml` and your `.env.production` (copied from `.env.production.example`):

```powershell
# If the GitHub packages are private: docker login ghcr.io -u <github-user>  (a token with read:packages)
docker compose -f docker-compose.prod.yml --env-file .env.production pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d postgres redis
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm migrate
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm worker npx prisma db seed
docker compose -f docker-compose.prod.yml --env-file .env.production up -d web worker
```

Then open `APP_URL`, sign in as the seeded Super Admin, change the password, and remove `SEED_SUPERADMIN_*` from `.env.production`.

### Releasing an update

Every green push to `main` publishes `ghcr.io/ashu9754/vendormanage-{web,worker,migrate}` tagged with the commit SHA and `latest`. To deploy a release, back up first (section 5), then:

```powershell
# set TAG=<commit sha> in .env.production (pinning a SHA makes rollback a one-line change)
docker compose -f docker-compose.prod.yml --env-file .env.production pull
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm migrate
docker compose -f docker-compose.prod.yml --env-file .env.production up -d web worker
```

Put a reverse proxy (nginx, Caddy, a cloud load balancer) in front of `web` for TLS. It must forward `Host` (or `X-Forwarded-Host`) unchanged, because the CSRF check compares it with the request `Origin`. Request bodies up to 10 MB must be allowed (upload limit).

## 3. Migration workflow

* Migrations live in `prisma/migrations/*` and are **forward-only**. Several contain hand-written SQL (sequences, ID triggers, append-only triggers, CHECK constraints, trigram indexes) that `prisma migrate dev` would not produce, so never regenerate or squash them.
* New migration: change `schema.prisma`, create `prisma/migrations/<timestamp>_<name>/migration.sql` with `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`, review it, add any SQL-only objects, and run `npx prisma migrate deploy` locally and in CI.
* Release order: **back up → migrate → deploy web/worker**. Migrations must stay backward-compatible with the previous app version (add columns as nullable or with defaults; drop only in a later release) so a rollback of the app never needs a schema rollback.
* `/api/health/ready` returns 503 while a migration is failed or unfinished.

## 4. Health checks and monitoring

| Endpoint | Use | Response |
|---|---|---|
| `GET /api/health` | liveness | `200 {"status":"ok"}`. No dependencies are checked. |
| `GET /api/health/ready` | readiness / load-balancer | `200` when the DB, migrations and Redis (if configured) are healthy, else `503` with which check failed. |
| Dashboard → System health (Super Admin) | operators | DB latency, Redis, queue counts, stuck jobs (>15 min), email backlog/failures, last migration, SMTP status. |

Logs are one JSON object per line on stdout (`level`, `msg`, `time`, `service`, context). Passwords, tokens, cookies, bank and UPI details, transaction references and credentials inside URLs are redacted by `src/lib/logger.ts`. Every unhandled server error is logged by `onRequestError` (`src/instrumentation.ts`) and `errorResponse`. Ship stdout to your log platform and alert on `"level":"error"`, on readiness failures and on `failedEmails` / `stuckJobs` > 0.

## 5. Backups and recovery

All business data **and the original uploaded client reports** (`ReportFile.content`, byte-for-byte with SHA-256) live in PostgreSQL, so a database backup is a complete backup. Redis holds only queue state: jobs are rebuilt from the database (`AssignmentImportRun` / `ClientReport` status) and can be retried from the UI.

* **Nightly logical backup** (keep 30 days, copy off-host and encrypt at rest):
  ```powershell
  docker compose -f docker-compose.prod.yml exec -T postgres pg_dump -U $env:POSTGRES_USER -d tsb_portal -Fc -f /backups/tsb_portal_$(Get-Date -Format yyyyMMdd_HHmm).dump
  ```
* **Point-in-time recovery**: on a managed database enable automated backups + PITR (7–35 days). Self-hosted: WAL archiving (`archive_mode=on`, e.g. pgBackRest or WAL-G).
* **Restore** into an empty database, then start the app (migrations are already in the dump):
  ```powershell
  docker compose -f docker-compose.prod.yml exec -T postgres pg_restore -U $env:POSTGRES_USER -d tsb_portal --clean --if-exists /backups/<file>.dump
  ```
* **Test a restore monthly** into a scratch database and run `npm run finance:verify` against it (read-only; exits 1 if any stored payout or payable differs from the recalculation).
* Financial and audit history is append-only (DB triggers). Never "fix" data by deleting rows: use adjustments and reversals.

## 6. File storage

Uploaded spreadsheets and documents are parsed in memory (10 MB limit) and the originals are stored in PostgreSQL (`ReportFile`). No shared disk is needed, so web and worker containers are stateless. If storage grows significantly, move `ReportFile.content` to S3-compatible object storage, keeping the `sha256` column for integrity checks. That change is not implemented.

## 7. Queue and worker deployment

* Run `worker` containers with `IMPORT_WORKER_EMBEDDED=false` on `web`. Each worker also runs the email dispatcher (every 30 s). Several dispatchers are safe because rows are claimed with `FOR UPDATE SKIP LOCKED`.
* Workers shut down gracefully on SIGTERM (they finish the current row transaction). Rows already committed are never redone: every row is idempotent.
* A job that crashes mid-way is resumable: re-queue it from the import page ("Retry failed rows" / re-process report).

## 8. CI/CD

`.github/workflows/ci.yml` runs on every push and pull request with Postgres, Redis and Mailpit services, in this order: `prisma migrate deploy`, lint, typecheck, the full test suite, and a production build. On a push to `main` that passes, it builds the `web`, `worker` and `migrate` images and publishes them to GitHub Container Registry, tagged with the commit SHA and `latest`. Deploy only SHAs whose CI run is green.

## 9. Rollback

1. App rollback: set `TAG` back to the previous green commit SHA, then `pull` and `up -d web worker`. Schema changes are backward-compatible (section 3), so no DB action is needed.
2. Bad migration: fix forward with a new migration. If data was damaged, restore the pre-release backup (or PITR to just before the release) into a new database, verify, and switch `DATABASE_URL`.
3. Financial corrections after a rollback: run `npm run finance:verify`, then `npm run finance:recalc` if it reports differences. It records revisions and RECALCULATION adjustments and never rewrites paid history.

## 10. Production checklist

- [ ] `APP_URL` is https and the proxy terminates TLS (HSTS is sent in production).
- [ ] Strong unique passwords for Postgres, Redis and the first Super Admin. Seed variables removed after the first login.
- [ ] `/api/health/ready` is wired to the load balancer.
- [ ] Nightly backups are running and a restore has been tested.
- [ ] SMTP configured, or email notifications are accepted as in-app only.
- [ ] Log shipping and error alerts are configured.
- [ ] At least one `worker` is running (`IMPORT_WORKER_EMBEDDED=false` on web).
