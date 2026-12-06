# TSB Portal — Work, Project, Candidate, Vendor & Finance Management

Foundation release of the TSB Technologies management portal. It covers authentication, role-based access, candidates, vendors, projects and assignments, permanent IDs, notifications and an audit log.

## Stack

| Layer | Choice |
|---|---|
| App | Next.js 16 (App Router), React 19, TypeScript |
| UI | Tailwind CSS v4. Design tokens are in `src/app/globals.css`; the rules are in [docs/DESIGN.md](docs/DESIGN.md) |
| API | Next.js route handlers (`src/app/api/**`) on top of a framework-free service layer (`src/lib/services/**`) |
| Database | PostgreSQL 16 with the Prisma 6 ORM |
| Validation | Zod 4 (`src/lib/validation/**`), shared by the API and the forms |
| Auth | In-app: bcrypt passwords, opaque session tokens stored hashed in Postgres, httpOnly cookie |
| Tests | Vitest unit tests plus integration tests against a real Postgres test database |

> **Why not Supabase Auth?** The brief allowed "Supabase Auth or existing authentication system". This was a new project with no Supabase project available, so auth is self-contained and runs on any Postgres. The service layer keeps auth in one place (`src/lib/services/auth.ts` and `src/lib/auth/*`), so it can be swapped for Supabase Auth later.

## Architecture

```
src/
  app/
    (auth)/              login, register, forgot/reset password
    (app)/               authenticated shell: dashboard, candidates, vendors, projects, users, settings, audit, profile
    api/                 JSON route handlers (thin: parse, call a service, map errors)
  components/            ui/ primitives, layout/ (sidebar, topbar), forms/
  lib/
    services/            business logic + authorization (no Next.js imports, so it's directly testable)
    validation/          Zod schemas
    auth/                crypto helpers, session cookie helpers
    rbac.ts              roles, permission matrix, permission-based navigation
    ids.ts               permanent ID allocation (Postgres sequences)
    audit.ts, notify.ts, mailer.ts, rate-limit.ts
prisma/
  schema.prisma          data model
  migrations/            SQL migrations (include hand-written sequences/triggers/checks)
  seed.ts                reference data + first Super Admin (idempotent, no demo records)
tests/
  unit/                  ID formatting, permissions, validation
  integration/           auth, RBAC scoping, IDs under concurrency, projects/assignments
docs/API.md              API reference
```

**Authorization runs on the server, in the service layer.** Every service function receives the authenticated `Actor` and enforces three things: the role permission, the row scope (vendor, candidate and PM see only their own records) and field visibility (bank details, rate masking). Pages and API routes call the same services, so the UI can't show what the API would refuse.

### Permanent IDs

| Entity | Format | Sequence |
|---|---|---|
| Candidate | `CAND-0001` | `candidate_code_seq` |
| Vendor | `VND-0001` | `vendor_code_seq` |
| Project | `TSB-PRJ-0001` | `project_code_seq` |
| Assignment | `ASN-00001` | `assignment_code_seq` |

- The server allocates IDs with `SELECT tsb_next_code(kind)` inside the creating transaction. Postgres sequences are safe under concurrency and never hand out the same value twice, even after a rollback, so IDs are **never reused**.
- The numbers grow past the padding width (`CAND-10000`) instead of being truncated.
- **Immutable:** no API schema accepts `code`, and a `BEFORE UPDATE OF code` trigger rejects changes at the database level.
- `UNIQUE` and `CHECK` (format regex) constraints sit on every code column.
- Records are soft-deleted (candidates, vendors) or archived (projects) so their IDs stay traceable. Only unused draft projects can be hard-deleted, and their ID is still never reissued.

## Bulk Assignment Engine (Phase 2)

Navigation: **Bulk Assignment**, available to Admins and Project Managers.

1. **Upload.** CSV, XLS or XLSX by drag-and-drop, with a downloadable template.
2. **Detect and map columns.** Columns are matched by name automatically and can be changed by hand.
3. **Validate.** A preview shows what each row will do (create, update, duplicate or invalid), with counts per column.
4. **Confirm.** The import is queued, and progress updates live.
5. **Review.** Open the results, download the error report or failed records, fix failed rows, and retry only the selected ones. Every run is kept in the retry history.

```
upload → AssignmentImport (IMP-xxxxx) + AssignmentImportRow (raw cells)
validate → dry run through assignment-core (no writes)
confirm → AssignmentImportRun (INITIAL) → BullMQ job run-<id> → worker:
            for each PENDING row: own transaction { lock row → validate → write assignment → record outcome }
retry   → AssignmentImportRun (RETRY) over FAILED rows only
```

- **One rule set.** `src/lib/services/assignment-core.ts` holds the validation and write logic, shared by the single-assignment form and the worker.
- **Queue.** BullMQ on Redis (`REDIS_URL`). Run the worker inside the web server (`IMPORT_WORKER_EMBEDDED=true`, the dev default) or as separate processes with `npm run worker` (recommended in production, and you can run several). Without `REDIS_URL`, runs execute in-process. They are still processed for real, but they don't survive a restart.
- **Idempotent.** One assignment per (project, candidate, language, work type), and one assignment per external ID within a project. Both are database `UNIQUE` constraints. Re-uploading a file yields duplicates, never new rows. Existing assignments are changed only when the import uses **Create or update** mode.

## Client reports, external IDs, work and QC (Phase 3)

- **Report Import Center** (`/reports`):
  - **Formats.** CSV, XLS and XLSX (exact cells). DOCX: the largest table is used. DOC: text. PDF: the table is rebuilt from text positions. Google Sheets: a share-link export.
  - **Mapping.** Columns are mapped dynamically, with saved and editable templates. Every step is previewed before you confirm.
  - **Processing.** Rows are processed independently by the BullMQ worker. Failed and unmapped rows can be edited and retried.
  - **History.** Each report gets a permanent `RPT-xxxxx` ID and a version. The original file is stored byte-for-byte and can never be modified.
- **External IDs** (`/external-ids`):
  - **Mappings.** A mapping is (platform, project, external ID) → candidate, assignment and language. It is stored on the assignment and scoped per project. External IDs never replace TSB Candidate IDs.
  - **History.** Every change is kept in an append-only mapping history.
  - **Unmapped queue.** Unknown IDs wait in the queue. Admins link them, create an assignment, or dismiss them. **Nothing is ever auto-mapped.**
- **Work & QC** (`/work`):
  - **Work records** (`WRK-xxxxxx`) cover one assignment × date × task. They hold submitted, approved, rejected, rework and final approved quantities, QC remarks, the approval date and report references.
  - **QC workflow.** 15 statuses with strict transitions. Every change has a status history and a revision showing previous and current values.
  - **Payouts.** Eligible payouts are recalculated in the same transaction as each change.
  - **Summaries.** Breakdowns by project, candidate, vendor, language, work type and status, filterable by date range. A snapshot also appears on the dashboard.

Rules and API: see [docs/API.md](docs/API.md#phase-3-client-reports-external-ids-work-and-qc).

## Finance (Phase 4)

Navigation: **Finance**, available to the Finance Team and Admins only.

- **Rate Management.** Effective-dated rate cards per project, language, work type, assignment and recipient (candidate, vendor or client), in 11 unit types. A card is never edited: a new card replaces it from a date. Overlapping cards are blocked by an exclusion constraint.
- **Automatic payouts.** Calculated from final-approved work only, with exact decimal arithmetic. Each work item gets one immutable, versioned payout line per recipient. Candidate and vendor payouts are always separate records.
- **Payment Management.** Generate payables, then approve or hold them, and record partial payments. Overpayment and duplicate transactions are prevented by row locks, unique references, idempotency keys and DB CHECK constraints.
- **Adjustments.** Rework, rejected work, advances, deductions, corrections, refunds and recalculations, each with maker-checker approval.
- **Batches.** One recipient type per batch, a second approver, per-item payment recording, and a statement export (CSV, XLSX or PDF).
- **Recalculation.** If final approval or a rate changes after money was approved or paid, the payable is not touched. A recalculation adjustment is raised for approval instead.
- **Dashboard and seven reports.** Exportable as CSV, XLSX or PDF.

After deploying, run `npm run finance:recalc` once to create payout lines for existing work.

## Dashboards, search, notifications, reports and operations (Phase 5)

- **Role dashboards.** Super Admin (adds system health and recent audit events), Admin (revenue, candidate and vendor payables, margin, unmapped IDs, failed imports, 30-day bulk summary), Project Manager (their projects), Finance, Vendor (team, own payables and payment history) and Candidate (assignments with external IDs, earned, paid, pending, history).
- **Global search.** In the top bar and on `/search`. Covers candidate, vendor, project, assignment and work IDs, external platform IDs, task IDs and names, with filters for project, client, vendor, language, work type, status, payment status, date range and project manager. Results are limited to what the user may see.
- **Notifications.** In-app, plus email through an outbox and dispatcher for 14 events. Each user picks per event under **My Profile → Notifications**. Recipients come only from the record itself (its candidate, vendor, project managers or uploader).
- **Reports & Exports.** 17 live reports (work by candidate, vendor, project, language and date; approved, rework, rejected and final-approval lists; bulk assignments; import errors; finance reports) in CSV, XLSX or PDF, scoped by role.
- **Operations.** Environment validation at start-up, `/api/health` and `/api/health/ready`, structured redacted JSON logs, CSRF origin check, security headers, Redis-backed rate limits, trigram search indexes, and `npm run finance:verify` (read-only financial consistency check).

Production: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) · Security: [docs/SECURITY.md](docs/SECURITY.md) · Schema: [docs/SCHEMA.md](docs/SCHEMA.md) · Tests: [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md) · Feature report and known issues: [docs/FINAL_REPORT.md](docs/FINAL_REPORT.md)

## Roles

| Capability | Super Admin | Admin | Project Manager | Finance | Vendor | Candidate |
|---|---|---|---|---|---|---|
| Manage internal users | ✔ (all roles) | ✔ (PM, Finance) | | | | |
| Approve, deactivate or restrict candidates and vendors | ✔ | ✔ | | | | |
| View all candidates and vendors | ✔ | ✔ | ✔ (no bank details) | ✔ (with bank details) | own team | self |
| Create candidates | ✔ | ✔ | | | own team (pending approval) | |
| Create projects | ✔ | ✔ | ✔ | | | |
| Edit projects and manage assignments | all | all | projects they manage | | | |
| View projects | all | all | projects they manage | all (all rates) | assigned (no client rate) | assigned (own rate only) |
| Master data, audit log | ✔ | ✔ | | | | |

Accounts are `PENDING` until approved: they can sign in and read, but not write. `RESTRICTED` accounts are read-only. `INACTIVE` accounts can't sign in, and their sessions are revoked.

## Getting started

Prerequisites: Node 24 and Docker.

```bash
# 1. Services: PostgreSQL (+ the test database), Redis and Mailpit
docker compose -f docker-compose.dev.yml up -d

# 2. Install & configure
npm install
cp .env.example .env        # works as-is with the services above; change SEED_SUPERADMIN_PASSWORD

# 3. Migrate & seed (languages, work types, first Super Admin)
npm run db:deploy           # applies the checked-in migrations (see "Changing the database" below)
npm run db:seed

# 4. Run
npm run dev                 # http://localhost:3000 (keep APP_URL in .env in sync with the port)
npm test                    # unit + integration tests against tsb_portal_test, Redis and Mailpit
```

Every email the app sends in development lands in Mailpit at http://localhost:8026.

### Changing the database

Migrations are forward-only and several contain hand-written SQL (ID sequences, append-only triggers, CHECK constraints, trigram indexes), so don't regenerate or squash them. To change the schema: edit `prisma/schema.prisma`, write `prisma/migrations/<timestamp>_<name>/migration.sql` (start from `npx prisma migrate diff --from-schema-datasource prisma/schema.prisma --to-schema-datamodel prisma/schema.prisma --script`, and delete any `DROP INDEX … _trgm_idx` lines it suggests), then run `npm run db:deploy` and `npm test`. Prisma's settings live in `prisma.config.ts`.

Sign in with `SEED_SUPERADMIN_EMAIL` / `SEED_SUPERADMIN_PASSWORD`. **Change that password straight away** (My Profile → Change password). Then add clients and platforms under **Master Data**, and create staff under **Users**.

### Email

Password reset, account setup and notification emails go through SMTP when `SMTP_HOST` is set (Mailpit in development). Notification emails are queued in the database and sent by the dispatcher in the worker, which retries 3 times. When `SMTP_HOST` isn't set:

- In development, the email is written to the server log. Admin screens show the one-time setup link so it can be shared by hand. The UI always says the email was **not** sent.
- In production, nothing is sent and an error is logged. Configure SMTP before going live.

### Redis (bulk imports)

```bash
docker run -d --name tsb-redis -p 6380:6379 -v tsb_redisdata:/data redis:7-alpine redis-server --appendonly yes --maxmemory-policy noeviction
```

Set `REDIS_URL="redis://localhost:6380"` in `.env`. BullMQ needs `maxmemory-policy noeviction`.

### Scripts

| Script | Purpose |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run worker` | Standalone bulk-import worker (BullMQ). Set `IMPORT_WORKER_EMBEDDED=false` on the web servers when you use it |
| `npm run typecheck` | `tsc --noEmit` (run `npx next typegen` first on a fresh clone) |
| `npm run lint` | ESLint |
| `npm test` | Vitest. Uses `.env.test` (`tsb_portal_test` database) and applies migrations with `prisma migrate deploy` |
| `npm run db:migrate` / `db:deploy` / `db:seed` / `db:studio` | Prisma |
| `npm run finance:recalc` | Recalculate payout lines for all work (writes revisions and adjustments; never rewrites paid history) |
| `npm run finance:verify` | Read-only: compare every stored payout and payable with a fresh recalculation; exits 1 on any difference |
| `npx dotenv -e .env -- npx tsx scripts/qa-design-user.ts <email> <password>` | Local databases only: creates or resets an Admin used for visual checks (see docs/DESIGN.md) |

The tests refuse to run unless `DATABASE_URL` contains `_test`. The bulk-import tests also run one import through the real BullMQ queue when `TEST_REDIS_URL` is set (`.env.test` uses Redis DB 1). Each integration file truncates the test database's tables.
