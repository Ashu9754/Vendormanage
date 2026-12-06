# Test results

Run: `npm test` (Vitest, real PostgreSQL 16 test database `tsb_portal_test`, Redis for the queue and rate-limit tests, and Mailpit for email), 2026-12-06.

**15 test files, 99 tests: 99 passed, 0 failed, 0 skipped.** Type-check (`tsc --noEmit`), lint (`eslint`) and the production build (inside the Docker image) also pass.

Integration tests run against the database with no mocks: they call the same service functions the API routes use, then assert on the rows actually stored. `e2e.db.test.ts` runs the whole business workflow and ends with an independent recalculation of every payout and payable (`verifyFinance`).

| File | Tests |
|---|---|
| `tests/integration/access.db.test.ts` | 9 |
| `tests/integration/auth.db.test.ts` | 7 |
| `tests/integration/e2e.db.test.ts` | 11 |
| `tests/integration/email.db.test.ts` | 3 |
| `tests/integration/finance.db.test.ts` | 10 |
| `tests/integration/ids.db.test.ts` | 5 |
| `tests/integration/imports.db.test.ts` | 11 |
| `tests/integration/projects.db.test.ts` | 6 |
| `tests/integration/rate-limit.test.ts` | 5 |
| `tests/integration/reports.db.test.ts` | 10 |
| `tests/unit/extract.test.ts` | 5 |
| `tests/unit/ids.test.ts` | 2 |
| `tests/unit/production.test.ts` | 6 |
| `tests/unit/rbac.test.ts` | 4 |
| `tests/unit/validation.test.ts` | 5 |

## Every test

```
✓ tests/integration/imports.db.test.ts > bulk assignment engine (database) > imports 1,000 rows (500 candidates × Hindi & English) and persists every assignment
✓ tests/integration/imports.db.test.ts > bulk assignment engine (database) > re-uploading the same file creates nothing (idempotent duplicates)
✓ tests/integration/imports.db.test.ts > bulk assignment engine (database) > processes rows independently: valid rows persist while invalid rows fail with precise errors
✓ tests/integration/imports.db.test.ts > bulk assignment engine (database) > retries only edited/selected failed rows and never re-processes successful ones
✓ tests/integration/imports.db.test.ts > bulk assignment engine (database) > only updates an existing assignment when the import is explicitly in update mode
✓ tests/integration/imports.db.test.ts > bulk assignment engine (database) > concurrent imports of overlapping rows never create duplicates
✓ tests/integration/imports.db.test.ts > bulk assignment engine (database) > a run picked up by two workers at once processes each row exactly once
✓ tests/integration/imports.db.test.ts > bulk assignment engine (database) > rejects bad files and blocks double confirmation
✓ tests/integration/imports.db.test.ts > bulk assignment engine (database) > reads XLSX and legacy XLS files, including real date cells and header detection
✓ tests/integration/imports.db.test.ts > bulk assignment engine (database) > individual assignment supports several languages per candidate on one project
✓ tests/integration/imports.db.test.ts > bulk import through BullMQ + Redis > processes an import via the real queue and worker
✓ tests/integration/reports.db.test.ts > client reports, external IDs, work & QC (database) > records external-ID mapping history and keeps IDs scoped per project
✓ tests/integration/reports.db.test.ts > client reports, external IDs, work & QC (database) > imports a CSV initial work report: auto-maps client columns, isolates bad rows, queues unknown IDs without guessing
✓ tests/integration/reports.db.test.ts > client reports, external IDs, work & QC (database) > blocks re-uploading the identical file
✓ tests/integration/reports.db.test.ts > client reports, external IDs, work & QC (database) > applies an XLSX QC report via a saved, reusable mapping template with value normalisation
✓ tests/integration/reports.db.test.ts > client reports, external IDs, work & QC (database) > never silently overwrites: a second QC report for the same work must be a declared new version
✓ tests/integration/reports.db.test.ts > client reports, external IDs, work & QC (database) > resolves unmapped IDs only by explicit admin action and re-processes just those rows
✓ tests/integration/reports.db.test.ts > client reports, external IDs, work & QC (database) > edits a failed row and retries only that row
✓ tests/integration/reports.db.test.ts > client reports, external IDs, work & QC (database) > enforces the QC workflow with full rework history and payout recalculation
✓ tests/integration/reports.db.test.ts > client reports, external IDs, work & QC (database) > imports PDF and DOCX reports through the same pipeline
✓ tests/integration/reports.db.test.ts > client reports, external IDs, work & QC (database) > processes a 500-row report with partial success and summarises work by project, candidate and vendor
✓ tests/integration/finance.db.test.ts > finance: rates, payouts, payments, adjustments, batches (database) > calculates payouts from final-approved work only: Hindi 5 h × ₹600 + Bengali 6 h × ₹650 = ₹6,900
✓ tests/integration/finance.db.test.ts > finance: rates, payouts, payments, adjustments, batches (database) > keeps candidate and vendor payouts in separate financial records
✓ tests/integration/finance.db.test.ts > finance: rates, payouts, payments, adjustments, batches (database) > resolves the most specific rate by effective date and preserves rate history
✓ tests/integration/finance.db.test.ts > finance: rates, payouts, payments, adjustments, batches (database) > uses exact decimal arithmetic (half-up to paise, no floating point)
✓ tests/integration/finance.db.test.ts > finance: rates, payouts, payments, adjustments, batches (database) > supports partial payments (₹10,000 payable → ₹6,000 paid → ₹4,000 pending) and blocks overpayment
✓ tests/integration/finance.db.test.ts > finance: rates, payouts, payments, adjustments, batches (database) > rejects duplicate transactions and makes retries idempotent, even under concurrency
✓ tests/integration/finance.db.test.ts > finance: rates, payouts, payments, adjustments, batches (database) > recalculates when final approval changes: unpaid totals update with history; paid amounts are never rewritten
✓ tests/integration/finance.db.test.ts > finance: rates, payouts, payments, adjustments, batches (database) > runs payment batches: one recipient type, maker-checker approval, payments, statement-ready totals
✓ tests/integration/finance.db.test.ts > finance: rates, payouts, payments, adjustments, batches (database) > restricts finance to Finance/Admin and reports dashboard totals that match the database
✓ tests/integration/finance.db.test.ts > finance: rates, payouts, payments, adjustments, batches (database) > generates every finance report from database records and exports CSV, XLSX and PDF
✓ tests/integration/e2e.db.test.ts > end-to-end business workflow (database) > 1. candidate self-registers, gets a permanent ID, and is approved
✓ tests/integration/e2e.db.test.ts > end-to-end business workflow (database) > 2. vendor partner and a vendor candidate are created
✓ tests/integration/e2e.db.test.ts > end-to-end business workflow (database) > 3. project is created with a manager and rates; the manager is notified
✓ tests/integration/e2e.db.test.ts > end-to-end business workflow (database) > 4. bulk assignment: valid rows persist with ASN IDs and external IDs; the bad row fails alone
✓ tests/integration/e2e.db.test.ts > end-to-end business workflow (database) > 5. initial client report creates work; an unknown external ID is queued, not guessed
✓ tests/integration/e2e.db.test.ts > end-to-end business workflow (database) > 6. admin resolves the unmapped ID; only that row is re-processed
✓ tests/integration/e2e.db.test.ts > end-to-end business workflow (database) > 7. QC report approves work; rework cycle and final approval run through QC actions
✓ tests/integration/e2e.db.test.ts > end-to-end business workflow (database) > 8. payouts are calculated from final-approved quantities and project rates
✓ tests/integration/e2e.db.test.ts > end-to-end business workflow (database) > 9. payables are generated and approved (maker-checker); partial and full payments settle them
✓ tests/integration/e2e.db.test.ts > end-to-end business workflow (database) > 10. reports, dashboards and search agree with the database and respect roles
✓ tests/integration/e2e.db.test.ts > end-to-end business workflow (database) > 11. independent verification: every stored payout and payable matches a full recalculation
✓ tests/integration/ids.db.test.ts > permanent ID generation (database) > allocates unique, ordered IDs under concurrency
✓ tests/integration/ids.db.test.ts > permanent ID generation (database) > never reuses an ID after a rolled-back transaction
✓ tests/integration/ids.db.test.ts > permanent ID generation (database) > creates 20 candidates concurrently with distinct CAND codes
✓ tests/integration/ids.db.test.ts > permanent ID generation (database) > rejects any attempt to modify a permanent ID at the database level
✓ tests/integration/ids.db.test.ts > permanent ID generation (database) > enforces ID format and uniqueness constraints
✓ tests/integration/auth.db.test.ts > authentication (database) > registers a candidate as pending with a CAND ID and a session
✓ tests/integration/auth.db.test.ts > authentication (database) > rejects duplicate registration emails
✓ tests/integration/auth.db.test.ts > authentication (database) > registers a vendor with a VND ID
✓ tests/integration/auth.db.test.ts > authentication (database) > logs in with correct credentials and rejects wrong ones
✓ tests/integration/auth.db.test.ts > authentication (database) > blocks login for deactivated accounts and revokes their sessions
✓ tests/integration/auth.db.test.ts > authentication (database) > resets a password with a single-use token and revokes sessions
✓ tests/integration/auth.db.test.ts > authentication (database) > does not reveal whether an email exists on forgot-password
✓ tests/integration/projects.db.test.ts > projects & assignments (database) > creates a project with TSB-PRJ ID, multiple languages and managers
✓ tests/integration/projects.db.test.ts > projects & assignments (database) > rejects invalid managers and unknown references
✓ tests/integration/projects.db.test.ts > projects & assignments (database) > follows the status lifecycle
✓ tests/integration/projects.db.test.ts > projects & assignments (database) > assigns candidates with ASN IDs and enforces assignment rules
✓ tests/integration/projects.db.test.ts > projects & assignments (database) > only deletes unused drafts
✓ tests/integration/projects.db.test.ts > projects & assignments (database) > writes audit log entries for changes
✓ tests/integration/access.db.test.ts > role-based access control (database) > vendors see only their own team and their own vendor record
✓ tests/integration/access.db.test.ts > role-based access control (database) > candidates can read only their own profile and cannot list vendors
✓ tests/integration/access.db.test.ts > role-based access control (database) > hides bank details from PMs and vendors but shows them to finance and the owner
✓ tests/integration/access.db.test.ts > role-based access control (database) > PMs see only projects they manage
✓ tests/integration/access.db.test.ts > role-based access control (database) > masks rates by role
✓ tests/integration/access.db.test.ts > role-based access control (database) > unassigned candidates and vendors cannot see the project
✓ tests/integration/access.db.test.ts > role-based access control (database) > blocks unauthorised writes
✓ tests/integration/access.db.test.ts > role-based access control (database) > enforces role hierarchy for user management
✓ tests/integration/access.db.test.ts > role-based access control (database) > vendors add candidates to their own team only, pending approval
✓ tests/integration/email.db.test.ts > notification email delivery (SMTP, database) > sends queued emails once, records SENT, and honours the user's email preference
✓ tests/integration/email.db.test.ts > notification email delivery (SMTP, database) > retries a failed send and gives up after three attempts
✓ tests/integration/email.db.test.ts > notification email delivery (SMTP, database) > recovers a stuck send only after its claim is 10 minutes old
✓ tests/unit/extract.test.ts > report extraction > detects formats from file signatures, not just extensions
✓ tests/unit/extract.test.ts > report extraction > extracts the table from a DOCX and ignores surrounding paragraphs
✓ tests/unit/extract.test.ts > report extraction > rebuilds table columns from PDF text positions
✓ tests/unit/extract.test.ts > report extraction > splits text tables on tabs, pipes and wide spaces
✓ tests/unit/extract.test.ts > report extraction > skips report titles above the table header in spreadsheets
✓ tests/integration/rate-limit.test.ts > rate limiter (memory) > allows exactly the limit, then answers 429
✓ tests/integration/rate-limit.test.ts > rate limiter (memory) > starts a new window after it expires
✓ tests/integration/rate-limit.test.ts > rate limiter (memory) > keeps separate counters per key and can be reset
✓ tests/integration/rate-limit.test.ts > rate limiter (memory) > still limits (per process) when Redis fails, instead of letting everything through
✓ tests/integration/rate-limit.test.ts > rate limiter (Redis, shared across instances) > counts across two separate connections, like two app servers
✓ tests/unit/validation.test.ts > validation > normalises candidate input
✓ tests/unit/validation.test.ts > validation > rejects bad mobile, IFSC and missing languages
✓ tests/unit/validation.test.ts > validation > validates GSTIN format
✓ tests/unit/validation.test.ts > validation > enforces password strength
✓ tests/unit/validation.test.ts > validation > rejects end date before start date and negative rates
✓ tests/unit/production.test.ts > environment validation > accepts a valid production configuration
✓ tests/unit/production.test.ts > environment validation > names the bad variables without printing values
✓ tests/unit/production.test.ts > environment validation > rejects the development database password in production
✓ tests/unit/production.test.ts > log redaction > masks secrets, bank details and URL credentials
✓ tests/unit/production.test.ts > CSRF proxy > blocks cross-site state-changing requests
✓ tests/unit/production.test.ts > CSRF proxy > allows same-origin and safe requests
✓ tests/unit/rbac.test.ts > permissions > restricts bank details to admin and finance
✓ tests/unit/rbac.test.ts > permissions > lets PMs create projects but not finance
✓ tests/unit/rbac.test.ts > permissions > only super admins manage admins
✓ tests/unit/rbac.test.ts > permissions > builds navigation from permissions
✓ tests/unit/ids.test.ts > formatCode > formats each entity with its prefix and padding
✓ tests/unit/ids.test.ts > formatCode > grows past the pad width instead of truncating
```

## Other verification

* **Docker images** (`web`, `worker`, `migrate`) built and smoke-tested against a fresh database:
  - the migrate image applies all migrations
  - the worker image seeds the first Super Admin, and the worker starts ready
  - in the web container, `/api/health/ready` reports the database, migrations and Redis as OK
  - security headers including HSTS are present, a cross-site POST gets 403, and production refuses the development database password
* **Email**: real SMTP delivery through the outbox into Mailpit. Exactly one send with two dispatchers running at once, email preferences honoured, retries stop after 3 attempts, and stuck sends are recovered only after their claim is 10 minutes old.
* **Rate limiting**: memory and Redis modes. One counter is shared across two connections, and limits keep working when Redis fails. After a dev-server restart the first requests are counted in Redis immediately.
* **UI** (after the Ink Navy / Pearl / Coral redesign): 30 signed-in pages measured at 1280px and about a dozen key pages at 375px, plus the sign-in and registration pages, all with no horizontal overflow, clipped text, uneven card rows or misaligned controls. Text contrast is at least WCAG AA (body 15.2:1, muted 6.4:1, hints 5.0:1, coral links 5.1:1).
* **Performance** (test DB, 100,000 candidates): global-search candidate query about 80 ms; deep page (offset 50,000) about 35 ms.
* **Financial verification on the development database**: `npm run finance:verify` checked 18 work records and 1 payable, with no differences.

## Not covered

* The CI workflow has not run on GitHub (the repository has not been pushed). The same steps pass locally.
