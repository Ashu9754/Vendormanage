# Security audit summary

Reviewed at the end of Phase 5 against the code in this repository. Each control lists where it is enforced and how it is tested.

| Area | Control | Where | Verified by |
|---|---|---|---|
| Authentication | bcrypt password hashes; random session tokens stored only as SHA-256 hashes; `httpOnly`, `SameSite=Lax` cookie, `Secure` in production; sessions revoked on password change/reset and deactivation | `src/lib/auth/*`, `src/lib/services/auth.ts` | `auth.db.test.ts` |
| Brute force | Login, registration, password reset, search and exports are rate-limited (shared across instances through Redis; in-memory fallback) | `src/lib/rate-limit.ts` | Code review only: no automated test |
| Authorisation | Every service function checks the role permission (`assertCan`) and applies a record scope (candidate, vendor, project, work, assignment). Pages and APIs call the same services | `src/lib/rbac.ts`, `src/lib/services/*` | `access.db.test.ts`, `e2e.db.test.ts` (vendor and candidate scope, 403 on finance reports) |
| Financial data | Finance pages, APIs and reports need `finance:view`. Bank details need `candidate:read_bank`. Vendors never see client billing or other vendors' data. Candidates see only their own payouts | services + `finance/layout.tsx` | `finance.db.test.ts`, `access.db.test.ts`, `e2e.db.test.ts` |
| Sensitive fields in logs and audit | The audit log redacts password hashes, tokens, bank account and IFSC codes, UPI IDs and transaction references (payments are audited with the last 4 characters only). The application logger redacts the same, plus cookies, authorization headers and credentials inside URLs | `src/lib/audit.ts`, `src/lib/logger.ts` | `production.test.ts`, `e2e.db.test.ts` step 9 |
| CSRF | SameSite cookie, plus `src/proxy.ts`: state-changing `/api/*` requests with a cross-site `Origin` or `Sec-Fetch-Site` are rejected with 403 | `src/proxy.ts` | `production.test.ts`; manual check (cross-site POST → 403) |
| Security headers | CSP (`default-src 'self'`, no third-party origins, `frame-ancestors 'none'`, `object-src 'none'`), X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, COOP; HSTS in production; `Cache-Control: no-store` on APIs and exports | `next.config.ts` | Checked in the browser (headers present, no CSP violations) |
| Input validation | zod schemas on every input; Prisma parameterised queries (raw SQL uses tagged templates only); IDs never accepted for permanent codes | `src/lib/validation/*` | unit and integration tests |
| Uploads | 10 MB cap before parsing; row cap; files parsed in memory and never executed or served back as HTML; originals stored in the DB with SHA-256; duplicate files refused | `src/lib/imports/parse-file.ts`, `src/lib/reports/extract.ts` | `imports.db.test.ts`, `reports.db.test.ts` |
| SSRF | Google Sheets import fetches only `https://docs.google.com/spreadsheets/d/…`, follows at most 5 redirects within an allow-list of Google hosts, with a timeout and size cap | `src/lib/reports/extract.ts` | `extract.test.ts` |
| Data integrity | Permanent IDs come from DB sequences and are protected by triggers. Financial and history tables are append-only (DB triggers). CHECK constraints prevent overpayment, arithmetic drift and payables with two recipients. Maker-checker on payable approval and adjustments; idempotency keys on payments | migrations | `finance.db.test.ts`, `ids.db.test.ts`, `e2e.db.test.ts` step 11 |
| Notifications | Recipients are chosen from the record's own relations (its candidate, vendor user, project managers, uploader, staff roles), so no one is notified about records they cannot see | `src/lib/notify.ts` + callers | `e2e.db.test.ts` |
| Secrets | No secrets in source. `.env*` are git- and docker-ignored. Environment validation reports variable names only. Images contain no secrets | `src/lib/env.ts`, `.dockerignore` | `production.test.ts` |
| Dependencies | `npm audit --omit=dev --audit-level=high` runs in CI and fails the build on any high or critical issue. On 2026-12-06 it found 4 high issues, all through the Prisma CLI's config loader (`effect` ReDoS, GHSA-7589-6fvf-x4pw; `deepmerge-ts` stack exhaustion, GHSA-ggr8-5vv4-36mx). They were fixed without a Prisma major upgrade by pinning patched versions in `package.json` `overrides` | `.github/workflows/ci.yml`, `package.json` | `npm audit`: 0 vulnerabilities |

## Review of 2026-12-06 (after go-live)

End-to-end review of authentication, sessions, CSRF, headers, every service's record scope (spot-checked by signing in as Super Admin, Project Manager, Vendor and Candidate and calling other roles' APIs), uploads, exports and the live server. Findings and fixes:

| Finding | Risk | Fix | Test |
|---|---|---|---|
| Rate limits used the **first** `X-Forwarded-For` entry, which the client controls: rotating it gave unlimited login guesses | High | `clientIp()` uses `X-Real-IP`, which Nginx and Caddy now overwrite with the peer address; Nginx also replaces `X-Forwarded-For` instead of appending | `production.test.ts` |
| Login was limited only per address + email, so many addresses could each guess 10 times | Medium | Extra limits: 30 per account and 50 per address per 15 minutes | `auth.db.test.ts` |
| Forgot-password could flood one mailbox from many addresses; change-password had no limit | Low | 3 reset emails per account per hour; 10 change-password attempts per user per 15 minutes | code review |
| An Admin could trigger set-password emails for Admins and Super Admins | Low | Same role rule as editing users | `auth.db.test.ts` |
| `GET /api/reference` gave vendors and candidates TSB's full client list with client contacts | Medium | Staff get everything; others only languages and work types | `auth.db.test.ts` |
| Passwords longer than 72 bytes were silently cut by bcrypt | Low | Rejected with a clear message | `validation.test.ts` |
| Full bank account numbers were on screen by default | Low | Masked, with a Show button | manual |
| Nginx sent its version in the `Server` header | Info | `server_tokens off` | `curl -I` |

## Residual risks and recommendations

1. `script-src` allows `'unsafe-inline'`, which Next.js needs for its inline bootstrap without per-request nonces. Moving to nonce-based CSP would mean rendering every page per request with a nonce. Low risk while no user content is rendered as HTML (React escapes all output).
2. No multi-factor authentication. Recommended for Super Admin and Finance accounts before go-live.
3. Bank details are encrypted only by the database's at-rest encryption, with no application-level field encryption. Recommended: managed Postgres with storage encryption, or pgcrypto or KMS field encryption if policy requires it.
4. An account lockout policy only rate-limits; it does not lock accounts after N failures.
5. Container image scanning (e.g. Trivy or GitHub's Dependabot for Docker) is not set up yet. When upgrading to Prisma 7, remove the `effect` / `deepmerge-ts` overrides.
