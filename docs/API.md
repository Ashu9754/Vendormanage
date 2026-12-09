# TSB Portal — API reference

All endpoints are Next.js route handlers under `/api`. Requests and responses are JSON.

## Conventions

**Authentication.** Session cookie `tsb_session` (httpOnly, `SameSite=Lax`, `Secure` in production), set by login/registration. Sessions are stored hashed (SHA-256) in the `Session` table, last 7 days, and slide forward at most once a day. Every endpoint except those marked **Public** returns `401` without a valid session.

**Authorization.** Checked on the server in the service layer (`src/lib/services/*`), in three layers:

1. **Role permission.** The `PERMISSIONS` matrix in `src/lib/rbac.ts`. A failure returns `403`.
2. **Row scope.** A Vendor sees only its own team and projects; a Candidate only their own record and assignments; a Project Manager only the projects they manage. A record outside your scope returns `404`, so its existence isn't revealed.
3. **Field visibility.** Bank details are returned only to Admin, Finance, the record's owner and, for a vendor's team member, that vendor (it pays them); otherwise `bank: null`. Rates are masked by role: a Candidate paid by TSB sees only `candidateRate`; a Vendor sees `vendorRate`; a vendor's candidate sees neither project rate (their pay is the vendor's team rate); other staff see `candidateRate` and `vendorRate` but not `clientBillingRate`. On a vendor team member's assignment `candidateRate` is the vendor's `teamRate` for the vendor and that candidate, and `null` for TSB staff (`rateSetByVendor: true`). The client billing rate, client billable amounts, client revenue and margin are returned only to the Super Admin (`billing:view`); anyone else gets `null`, a `clientBillingRate` they send is ignored (new projects start at 0), and a client rate in a bulk import row is refused. Hidden values are returned as `null`.

Accounts with status `PENDING` or `RESTRICTED` can read but not write. Writes return `403`. `INACTIVE` accounts can't sign in, and their sessions are revoked.

**Errors.** Every error has this shape:

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Full name is required", "fieldErrors": { "fullName": ["Full name is required"] } } }
```

| Status | `code` | When |
|---|---|---|
| 400 | `VALIDATION_ERROR`, `BAD_JSON` | Zod validation failed, a business rule was broken, or the body isn't JSON |
| 401 | `UNAUTHORIZED` | No session or an expired session, or wrong credentials |
| 403 | `FORBIDDEN` | Your role or account status doesn't allow the action |
| 404 | `NOT_FOUND` | The record doesn't exist or is outside your scope |
| 409 | `CONFLICT` | A unique value is already taken (email, GSTIN, name) |
| 429 | `RATE_LIMITED` | Too many login, reset or registration attempts |
| 500 | `INTERNAL` | Unexpected error (logged on the server) |

**Lists.** List endpoints accept `page` (default 1), `pageSize` (default 20, max 100) and `q` (free-text search). They return:

```json
{ "items": [...], "total": 42, "page": 1, "pageSize": 20, "pageCount": 3 }
```

**Permanent IDs.** The server allocates `code` values (`CAND-0001`, `VND-0001`, `TSB-PRJ-0001`, `ASN-00001`) from PostgreSQL sequences. No request body accepts them. A database trigger rejects any update to them, and they are never reissued.

**Mail results.** Endpoints that create accounts return `mail: { delivered: boolean, devLink?: string }`. When SMTP isn't configured, `delivered` is `false`. Outside production, `devLink` then carries the one-time setup link so an admin can pass it on by hand.

---

## Auth

| Method & path | Access | Body | Response |
|---|---|---|---|
| `POST /api/auth/login` | Public | `{ email, password }` | `{ user: { id, role, status, name } }` and sets the cookie. Rate limit: 10 per 15 min per IP+email |
| `POST /api/auth/logout` | Public | — | `{ ok: true }`, deletes the session and clears the cookie |
| `GET /api/auth/me` | Any | — | `{ user: Actor }` |
| `POST /api/auth/register/candidate` | Public | Candidate fields (see below) plus `password` | `201 { code }`. Creates a `PENDING` account and signs it in. Admins are notified |
| `POST /api/auth/register/vendor` | Public | Vendor fields plus `password` | `201 { code }`, same as above |
| `POST /api/auth/forgot-password` | Public | `{ email }` | `{ emailConfigured }`. The response is the same whether or not the account exists. Rate limit: 5 per 15 min per IP |
| `POST /api/auth/reset-password` | Public | `{ token, password, confirmPassword }` | `{ ok }`. The token works once and lasts 1 h (72 h for account setup links). All of the user's sessions are revoked |
| `POST /api/auth/change-password` | Any | `{ currentPassword, password, confirmPassword }` | `{ ok }`. Signs out the user's other sessions |
| `GET /api/public/registration-options` | Public | — | `{ languages: [{id,name}], vendors: [{id,code,name}] }`, only for active vendors |

Passwords need at least 8 characters, including a letter and a number. They are hashed with bcrypt (cost 12).

## Candidates

| Method & path | Access | Notes |
|---|---|---|
| `GET /api/candidates` | Admin, PM, Finance (all); Vendor (own team); Candidate (self) | Filters: `q`, `status`, `vendorId`, `languageId`, `state` |
| `POST /api/candidates` | Admin, Vendor | Admin creates an `ACTIVE` candidate. A Vendor also creates an `ACTIVE` candidate (no approval; admins are notified), and `vendorId` is forced to the Vendor's own. A login account is created and `mail` is returned. Response is `201 { candidate, mail }` |
| `GET /api/candidates/:id` | Within scope | — |
| `PATCH /api/candidates/:id` | Admin (all fields); the Candidate on their own record (not `email` or `vendorId`) | Partial update. Unknown or forbidden fields are dropped |
| `DELETE /api/candidates/:id` | Super Admin | Soft delete: the account is disabled and the record and ID are kept. Refused while assignments are still open |
| `POST /api/candidates/:id/status` | Admin | `{ action: approve\|reject\|activate\|deactivate\|restrict, reason? }`. Moves are validated against the current status. The candidate is notified |

Candidate fields: `fullName`, `email`, `mobile` (10–15 digits), `state`, `city`, `languageIds[]` (at least 1), `skills[]`, `experienceYears` (0–60), `vendorId?`, `bankAccountName?`, `bankAccountNumber?` (9–18 digits), `bankIfsc?` (format `ABCD0123456`), `bankName?`, `upiId?`.

## Vendors

| Method & path | Access | Notes |
|---|---|---|
| `GET /api/vendors` | Admin, PM, Finance (all); Vendor (self) | Filters: `q`, `status` |
| `POST /api/vendors` | Admin | Creates an `ACTIVE` vendor plus a login account. Response is `201 { vendor, mail }` |
| `GET /api/vendors/:id` | Within scope | Includes `teamSize` and `activeProjects` |
| `PATCH /api/vendors/:id` | Admin (all fields); the Vendor on itself (contact, mobile, address and bank details only) | — |
| `DELETE /api/vendors/:id` | Super Admin | Soft delete. Refused while project assignments are still open. Team members become direct candidates |
| `POST /api/vendors/:id/status` | Admin | `{ action: approve\|reject\|activate\|deactivate\|suspend }` |
| `POST /api/vendors/:id/team` | Admin | `{ candidateId, action: add\|remove }`. Links or unlinks an existing candidate |

Vendor fields: `name`, `email`, `contactPerson`, `mobile`, `address`, `gstin?` (15-character GSTIN format, unique), `bankAccountName?`, `bankAccountNumber?`, `bankIfsc?`, `bankName?`.

## Projects & assignments

| Method & path | Access | Notes |
|---|---|---|
| `GET /api/projects` | Admin and Finance (all); PM (projects they manage); Vendor and Candidate (assigned, non-draft only) | Filters: `q`, `status`, `clientId` |
| `POST /api/projects` | Admin, PM | A PM is always added as a manager. `status` must be `DRAFT` or `ACTIVE`. Response is `201` with the project detail |
| `GET /api/projects/:id` | Within scope | Detail: managers, languages, work types, vendor and candidate assignments (filtered by role), `canEdit`, `canManageAssignments` |
| `PATCH /api/projects/:id` | Admin; a PM on a project they manage | Partial update. Archived projects can't be edited |
| `DELETE /api/projects/:id` | Super Admin | Only for `DRAFT` projects with no assignments. Otherwise cancel or archive the project |
| `POST /api/projects/:id/status` | Admin; managing PM (only an admin can archive) | `{ status }`. Allowed moves: Draft→Active/Cancelled/Archived; Active→On hold/Completed/Cancelled; On hold→Active/Cancelled; Completed→Active/Archived; Cancelled→Archived. Archived is final |
| `POST /api/projects/:id/vendors` | Admin; managing PM | `{ vendorId }`. The vendor must be active. Re-assigning a removed vendor reactivates the assignment |
| `PATCH /api/projects/:id/vendors/:assignmentId` | Admin; managing PM | `{ status: ASSIGNED\|ACTIVE\|COMPLETED\|REMOVED }`. A vendor can't be removed while its candidates are still assigned |
| `POST /api/projects/:id/candidates` | Admin; managing PM | Creates one assignment (see below). Response `201` with the assignment |
| `PATCH /api/projects/:id/candidates/:assignmentId` | Admin; managing PM | `{ status }`. Notifies the candidate |

`GET /api/projects/:id` accepts `page` and `q` (searches assignment ID, external ID, candidate ID or name). Assignments come back 50 per page, together with `assignmentTotal` and `assignmentPageCount`.

**Assignments (Phase 2).** One assignment covers one candidate × language × work type on a project, so a candidate can hold several assignments on the same project (for example Hindi → ASN-00001 → HIN-78291 and Bengali → ASN-00002 → BEN-82341). Body:

| Field | Required | Notes |
|---|---|---|
| `candidateId` | yes | The candidate must be `ACTIVE`. If they belong to a vendor, that vendor must already be on the project |
| `languageId`, `workTypeId` | yes | Must be one of the project's languages and work types |
| `externalCandidateId` | no | The candidate's ID on the external platform, stored exactly as given (up to 64 characters, no line breaks). Leave it empty when unknown; add it later from External IDs. Client reports can only match work to an assignment that has one. In bulk import the column is optional too, and so is Project ID when a default project is chosen |
| `platformId` | no | Defaults to the project's platform. A platform is required one way or the other |
| `assignmentDate` | no | `YYYY-MM-DD`. Defaults to today |
| `startDate`, `endDate` | no | `YYYY-MM-DD` |
| `candidateRate`, `vendorRate`, `clientBillingRate` | no | Per-assignment overrides. Left empty, the project's rates apply. Responses return the effective rate, masked by role as for projects |

The same rules run here and in bulk import (`src/lib/services/assignment-core.ts`):

- **Unique per scope.** One assignment per (project, candidate, language, work type), enforced by a database `UNIQUE` constraint. Re-adding a removed assignment reactivates it and keeps its ASN ID.
- **One assignment per external ID.** An external ID maps to exactly one assignment within a project (`UNIQUE (projectId, externalCandidateId)`); any number of assignments may have none. A blank external ID never clears one already set.
- **One candidate per external ID per platform.** On a given platform, an external ID can't belong to a different candidate in any project. This is the "incorrectly mapped" check.

Project fields: `name`, `clientId`, `platformId?`, `category`, `description?`, `instructions?`, `languageIds[]` (at least 1), `workTypeIds[]` (at least 1), `startDate?`, `endDate?` (`YYYY-MM-DD`; the end date can't be before the start date), `currency` (3 letters, default `INR`), `candidateRate`, `vendorRate`, `clientBillingRate` (≥ 0, 2 decimal places), `managerIds[]` (at least 1, all active PM or Admin users; the first one is the primary manager).

Assignments can't be changed on Completed, Cancelled or Archived projects.

## Users (internal staff)

| Method & path | Access | Notes |
|---|---|---|
| `GET /api/users` | Admin, Super Admin | Filters: `q`, `role` |
| `POST /api/users` | Admin (can create PM and Finance users), Super Admin (can also create Admin and Super Admin users) | `{ name, email, role }`. The account must be set up through the emailed link. Response is `201 { user, mail }` |
| `PATCH /api/users/:id` | Same role rules | `{ name?, role?, status?: ACTIVE\|INACTIVE\|RESTRICTED }`. You can't change your own role or status. The last active Super Admin is protected. A role change or deactivation revokes the user's sessions |
| `POST /api/users/:id/setup-link` | Admin, Super Admin | Issues a new account setup link. Response is `{ mail }` |

## Master data

| Method & path | Access | Notes |
|---|---|---|
| `GET /api/reference` | Any signed-in user | `{ clients, platforms, languages, workTypes }` |
| `POST /api/reference` | Super Admin | `{ kind: client\|platform\|language\|workType, name, code?, contactName?, contactEmail?, website? }` |
| `PATCH /api/reference/:kind/:id` | Super Admin | `{ isActive }`, for `client` and `platform` only |

## Notifications, audit, dashboard

| Method & path | Access | Notes |
|---|---|---|
| `GET /api/notifications` | Any | `{ items (latest 20), unread }` |
| `POST /api/notifications/read` | Any | `{ ids? }`. Without `ids`, marks everything read |
| `GET /api/audit` | Super Admin | Filters: `q`, `entityType`, `entityId`. Password hashes, tokens and bank account numbers are redacted |
| `GET /api/dashboard` | Any | Role-specific statistics |

## Bulk assignment imports (Phase 2)

Access: Admin and Super Admin (all imports), Project Manager (their own imports, and only rows for projects they manage). Import IDs (`IMP-00001`) are permanent and come from a sequence, like the other IDs.

**Lifecycle:**

1. `UPLOADED`: the file is uploaded and parsed.
2. `VALIDATING` → `UPLOADED`: columns are mapped and the validation preview runs.
3. `PROCESSING`: you confirm, and the import is queued.
4. `COMPLETED`, `PARTIALLY_SUCCESSFUL` or `FAILED`: the worker has finished.
5. Retries move a finished import back to `PROCESSING`.

| Method & path | Notes |
|---|---|
| `GET /api/imports/template?format=csv\|xlsx` | Template file. The XLSX version adds an Instructions sheet listing valid languages, work types and platforms |
| `POST /api/imports` | `multipart/form-data`: `file` (.csv/.xls/.xlsx, up to 10 MB / 10,000 rows; the extension **and** the file signature are checked), `mode` (`CREATE` \| `UPSERT`), `projectId` (optional default project). Rows are stored with their original cells. Returns `201 { import, headers, mapping, preview }`, where `mapping` comes from automatic column detection |
| `GET /api/imports` | Import history. Filters: `q`, `status`, `page` |
| `GET /api/imports/:id` | Import detail: totals (`total`, `success`, `updated`, `failed`, `duplicate`, `pending`, `processed`), the run history (`runs[]`), `validationSummary`, and `canResume` |
| `POST /api/imports/:id/validate` | `{ mapping: { field: header\|null }, mode, projectId? }`. Maps every row in a single SQL statement, then dry-runs validation against the current database and the earlier rows in the same file. Returns `{ total, willCreate, willUpdate, duplicates, invalid, errorsByField, issues[≤200], preview[25] }`. Writes no assignments. `409` if the import has already started |
| `POST /api/imports/:id/confirm` | Queues the INITIAL run. A conditional status transition means a double click or second tab gets `409` |
| `GET /api/imports/:id/rows?status=&q=&page=` | Paginated rows with current `data`, `raw` cells, `errors[]` and the assignment created |
| `PATCH /api/imports/:id/rows/:rowId` | `{ data: { candidateCode?, projectCode?, externalCandidateId?, language?, workType?, … } }`. Failed rows only. Re-validates straight away and returns `{ errors, readyToRetry }`. Nothing is written until you retry |
| `POST /api/imports/:id/retry` | `{ rowIds? }`. Moves only `FAILED` rows (all of them, or the selected ones) into a new RETRY run. Successful rows are never re-processed |
| `POST /api/imports/:id/resume` | For an import whose worker died or whose queue lost the job (`canResume`). Moves `PENDING` rows into a new RESUME run |
| `GET /api/imports/:id/report?status=FAILED\|ALL\|SUCCESS\|UPDATED\|DUPLICATE&format=csv\|xlsx` | Error report or result download: row number, current values, result, assignment ID and errors. Cells are protected against formula injection |

Row fields: `projectCode` (TSB-PRJ-…), `candidateCode` (CAND-…), `externalCandidateId`, `language` (name or ISO code), `workType`, `vendorCode?` (if given, must be the candidate's vendor), `platform?`, `assignmentDate?` (YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY or an Excel date), `status?` (Assigned/Active/Completed), and the optional rate overrides.

**What happens to each row:**

| Situation | `CREATE` mode | `UPSERT` mode |
|---|---|---|
| New (project, candidate, language, work type) | `SUCCESS`, a new ASN is created | `SUCCESS` |
| Exists with the same external ID and platform | `DUPLICATE`, nothing changes | `UPDATED` if the status, date or rates differ, otherwise `DUPLICATE` |
| Exists with a different external ID | `FAILED` ("use Update existing mode") | `UPDATED` |
| External ID already used by another assignment or candidate | `FAILED` | `FAILED` |
| Any validation error | `FAILED` with every error listed | `FAILED` |

**Processing guarantees:**

- Every row runs in its own database transaction. It takes a row lock (`FOR UPDATE SKIP LOCKED` on the row, and only if it is still `PENDING`), validates, writes the assignment and records the row's outcome. One failing row never rolls back another.
- If two imports create the same assignment at the same moment, the database unique constraints reject the second insert. The row is then re-evaluated once and recorded as `DUPLICATE`.
- Jobs are BullMQ jobs with `jobId = run-<runId>`, so the same run can't be queued twice. Each job gets 3 attempts with exponential backoff. If an infrastructure error (such as the database being down) aborts a run, the rows already processed are kept and the rest stay `PENDING` for the retry or Resume.

## Phase 3: client reports, external IDs, work and QC

### Client Report Import Center

Access: Admin and Super Admin can see every report. Project Managers see reports for the projects they manage. Finance can read reports.

The import runs these steps:

1. Upload the file.
2. Detect the format from the file signature, not the extension alone.
3. Extract the table.
4. Detect the columns, using a template if one is chosen, otherwise synonyms.
5. Map the columns.
6. Validate the IDs: an exact (project, external ID) lookup, never fuzzy.
7. Check for duplicates.
8. Validate the values.
9. Show the preview.
10. Wait for confirmation.
11. Process each row in its own transaction.
12. Update the work records, keeping previous and current values.
13. Recalculate eligible payouts.

| Method & path | Notes |
|---|---|
| `POST /api/reports` | `multipart/form-data`. Send `file` (CSV, XLS, XLSX, PDF, DOC or DOCX, up to 10 MB) **or** `googleSheetUrl` (a docs.google.com link shared as "anyone with the link"). Other fields: `reportType` (`INITIAL_WORK`, `QC`, `REWORK`, `FINAL_APPROVAL`, `PAYMENT` or `FINAL_SETTLEMENT`), `projectId?`, `periodStart?`, `periodEnd?`, `title?`, `supersedesId?` (upload as a new version), `templateId?`, `defaultUnit?`. The original file is stored byte-for-byte with its SHA-256. Uploading an identical file a second time returns `409`. Returns `201 { report, templateSuggestions }` |
| `GET /api/reports` | Filters: `q`, `reportType`, `status`, `projectId` |
| `GET /api/reports/:id` | Report detail: totals, extraction method and warnings, the version chain, runs, `payoutSummary` and `canResume` |
| `POST /api/reports/:id/reextract` | Re-runs extraction on the stored original. Only works on reports that haven't been confirmed |
| `POST /api/reports/:id/validate` | Body: `{ mapping, projectId?, periodEnd?, saveTemplate?: { name, overwriteId? } }`. A dry run that writes nothing. Returns `{ willCreate, willUpdate, duplicates, unmapped, invalid, unmappedIds, issues, preview }` |
| `POST /api/reports/:id/confirm` | Queues the import (BullMQ job `report-<runId>`). Confirming twice returns `409` |
| `GET /api/reports/:id/rows?status=&page=` | Row statuses: `PENDING`, `SUCCESS`, `UPDATED`, `DUPLICATE`, `UNMAPPED`, `FAILED` |
| `PATCH /api/reports/:id/rows/:rowId` | Edits a failed or unmapped row and re-validates it. Body: `{ data }` |
| `POST /api/reports/:id/retry` | Body: `{ rowIds?, includeUnmapped? }`. Retries failed (and optionally unmapped) rows only |
| `POST /api/reports/:id/resume` | Recovers a stalled run |
| `GET /api/reports/:id/file` | Downloads the original uploaded file |
| `GET /api/reports/:id/results?status=&format=csv\|xlsx` | Downloads the error report or results |
| `GET/POST /api/report-templates`, `PATCH/DELETE /api/report-templates/:id` | Mapping templates. Body: `{ name, clientId?, platformId?, reportType?, mapping: { field: "Client column" } }` |

Report fields: `externalCandidateId` (required), `projectCode`, `platform`, `language`, `workDate` (defaults to the report period end), `taskRef`, `unit`, `submittedQty`, `approvedQty`, `rejectedQty`, `reworkQty`, `finalApprovedQty`, `clientAmount`, `status`, `qcRemarks`, `approvalDate`. Quantities can be written as `7.5`, `7:30` or `7,5`. Client status wording is normalised: "QC Passed" or "Accepted" become `APPROVED`, "Sent back for rework" becomes `REWORK_REQUIRED`, and so on.

**Rules that keep history intact:**

- **One work record per work item.** A work record is identified by (assignment, work date, task reference). Two rows in the same report for the same work item are rejected.
- **No silent overwrites.** If another report *of the same type* has already set a work record, the row fails unless this report is a declared **new version** of that report (`supersedesId`). Older versions stay, along with their files.
- **Settled work is locked.** Reports cannot change records that are `PAYMENT_PROCESSING` or `PAID`. Change those with an adjustment instead.
- **Every change is recorded.** Each change writes a `WorkRecordRevision` (previous and current values) and, when the status moves, a `WorkStatusHistory` entry. These tables, the original files and the mapping history are append-only; database triggers reject UPDATE and DELETE.

### External IDs

| Method & path | Notes |
|---|---|
| `GET /api/external-ids` | Live mappings: platform, project, external ID, TSB candidate, assignment and language. Filters: `projectId`, `status`, `q` |
| `GET /api/external-ids/history` | Append-only mapping history (CREATED, CHANGED, DEACTIVATED, REACTIVATED, with the source and its reference). Filter: `assignmentId` |
| `GET /api/external-ids/unmapped` | Unmapped report rows grouped by (project, platform, external ID) |
| `POST /api/external-ids/resolve` | `{ action: "link", assignmentId, confirmReplace? }`, `{ action: "create", candidateId, languageId, workTypeId }` or `{ action: "dismiss", reason }`, together with `projectId`, `externalCandidateId` and `platformId?`. Waiting rows are re-queued only after this explicit decision. Replacing an assignment's existing external ID requires `confirmReplace` |

### Work and QC

| Method & path | Notes |
|---|---|
| `GET /api/work` | Filters: `projectId`, `candidateId` (ID or code), `vendorId`, `languageId`, `workTypeId`, `status`, `from`, `to`, `q`. Scoped by role; money fields are masked as for projects |
| `GET /api/work/summary?group=project\|candidate\|vendor\|language\|workType\|status` | Totals plus a breakdown for the same filters |
| `GET /api/work/:id` | The record with its status history, revisions, report references and `allowedActions` |
| `POST /api/work/:id/actions` | Body: `{ action, quantity?, remarks?, finalApprovedQty?, clientAmount? }` |

QC actions:

| Action | Moves the record to |
|---|---|
| `review` | `UNDER_REVIEW` |
| `qc_pending` | `QC_PENDING` |
| `approve` | `APPROVED` |
| `partial_approve` | `PARTIALLY_APPROVED` |
| `reject` | `REJECTED` |
| `require_rework` | `REWORK_REQUIRED` |
| `submit_rework` | `REWORK_SUBMITTED` |
| `approve_rework` | `REWORK_APPROVED` |
| `final_approve` | `FINAL_APPROVED` |
| `hold` | `ON_HOLD` |
| `resume` | The status before the hold |
| `payment_pending`, `payment_processing`, `paid` | The matching payment status (Finance or Super Admin) |
| `adjust` | `ADJUSTED` (Admin only) |

`reject`, `require_rework`, `hold`, `adjust` and `partial_approve` need remarks. Transitions are checked against `QC_TRANSITIONS` in `src/lib/work/statuses.ts`. A candidate can submit rework on their own records.

**Eligible payout:**

- Work in `FINAL_APPROVED`, `PAYMENT_PENDING`, `PAYMENT_PROCESSING`, `PAID` or `ADJUSTED` is eligible. The eligible quantity is the final approved quantity.
- Candidate payout = eligible quantity × candidate rate. Vendor payout = eligible quantity × vendor rate.
- Client billable = the client's reported amount, or eligible quantity × billing rate.
- Each rate is the assignment's override, otherwise the project's rate.
- Payouts are recalculated on every change, and for the whole project whenever its rates change.

## Phase 4: Finance (Finance Team and Super Admin; Admin can read)

Creating, approving, paying, adjusting and rate changes need the Finance Team or the Super Admin. Admins can read every finance page, payable and report but cannot act. Every endpoint below returns `403` for any other role. The money rules:

- **Decimals only.** Amounts are calculated with `Prisma.Decimal` (decimal.js) and stored as `DECIMAL(14,2)`. Rates are `DECIMAL(14,4)`. Each payout line is rounded half-up to the paisa. JavaScript numbers are never used for money.
- **Separate recipients.** Candidate and vendor money are separate payables, transactions and batches. The database enforces this (`payable_single_recipient`, `txn_single_recipient`, `batch_not_client`).
- **Consistent totals.** For every payable, `finalPayable = gross + adjustments − deductions − advances` and `pending = final − paid`. Both are CHECK constraints, and `paid ≤ final` (`payable_no_overpayment`) is one too.
- **Immutable records.** Payment transactions, payable revisions and rate cards can't be changed after the fact. Payout-line amounts can't be edited.
- **Two people.** The approver of an adjustment or batch must be a different person from its creator (maker-checker), enforced by the service and by CHECK constraints.

### Rates

Rates are set by project, language, work type, assignment, recipient type (`CANDIDATE`, `VENDOR` or `CLIENT`) and effective date.

Units: per hour, per approved hour, per task, per image, per video, per page, per pair hour, per approved unit, fixed amount, percentage, and other (with a custom label).

| Method & path | Notes |
|---|---|
| `GET /api/finance/rates` | Filters: `projectId`, `recipientType`, `status` (`CURRENT`, `ACTIVE` or `RETIRED`) |
| `POST /api/finance/rates` | Body: `{ recipientType, unit, unitLabel?, amount, projectId, languageId?, workTypeId?, assignmentId?, effectiveFrom, effectiveTo?, notes? }`. Creates a new card and closes the previous card for the same scope the day before. Other overlaps return `409` (enforced by a Postgres exclusion constraint). Affected work is recalculated |
| `POST /api/finance/rates/:id/retire` | Retires the card, which stays in history, and recalculates affected work |

Which rate applies: the most specific ACTIVE card covering the work date. An assignment card beats one for a language plus work type, which beats a project default. Ties go to the later effective date. Editing a project's three rates, or an assignment's rate overrides, creates cards with source `project_default` or `assignment_override`. Rates are never stored on candidate profiles.

### How payouts are calculated

Only work whose status is `FINAL_APPROVED`, `PAYMENT_PENDING`, `PAYMENT_PROCESSING`, `PAID` or `ADJUSTED` earns money:

| Rate unit | Amount |
|---|---|
| Hourly or per-unit rates | `finalApprovedQty × rate`. The rate's unit must match the work's unit (hours or units); otherwise the line is flagged and not paid |
| `FIXED_AMOUNT` | The rate, once per work record |
| `PERCENTAGE` | `rate% ×` the client amount |

The engine writes one immutable `PayoutLine` per work record and recipient, in the same transaction as the change that triggered it (a report import, a QC action, or a rate change). When the inputs change:

| Where the line is | What happens |
|---|---|
| Not yet on a payable | The old line is superseded and a new version is written |
| On a `PENDING` payable | The old line is superseded and the payable's totals are recomputed, with a `PayableRevision` showing previous and current values |
| On an approved, processing or paid payable | The payable is **not touched**. A `RECALCULATION` adjustment for the difference is raised for approval, and the new line is kept as `PENDING_ADJUSTMENT` |

Lines with no matching rate carry an `issue` and are never included in payables. After deploying, run `npm run finance:recalc` to backfill lines for existing work.

### Payment Management (payables)

| Method & path | Notes |
|---|---|
| `POST /api/finance/payables/generate` | Body: `{ projectId, recipientType?, periodEnd? }`. Collects eligible, rate-resolved lines and approved adjustments not yet applied into PENDING payables (Payment ID `PAY-00001`), one per recipient per project. Returns `{ payables, linesMissingRates }` |
| `GET /api/finance/payables` | Filters: `status` (one status, or `OPEN`), `recipientType`, `projectId`, `candidateId`, `vendorId`, `q`. Also returns sums |
| `GET /api/finance/payables/:id` | The payable with its work lines (assignment, language, rate card), adjustments, transactions and revisions, plus masked bank details |
| `POST /api/finance/payables/:id/actions` | Body: `{ action: approve\|hold\|release\|cancel, remarks? }`. `hold` and `cancel` need remarks. `cancel` only works before any payment, and releases the lines so they can be regenerated |
| `POST /api/finance/payables/:id/payments` | Body: `{ amount, paymentDate, method, transactionReference?, idempotencyKey?, remarks? }`. Partial payments are allowed. The amount must be ≤ pending (row lock plus DB check), otherwise `400`. A reference is required for bank transfer, UPI and cheque. (method, reference) is unique, so a duplicate returns `409`. Replaying an `idempotencyKey` returns the original transaction (`duplicate: true`) |
| `GET /api/finance/transactions` | Payment history |

Payable statuses: `PENDING` → `APPROVED` → `PROCESSING` (in an approved batch) → `PARTIALLY_PAID` → `PAID`. A payable can also be `ON_HOLD`, `ADJUSTED` (an approved adjustment changed it after approval) or `CANCELLED`.

### Adjustments

| Method & path | Notes |
|---|---|
| `POST /api/finance/adjustments` | Body: `{ type, amount (positive), direction?, reason, adjustmentDate, projectId, recipientType, candidateId\|vendorId, payableId? }`. The type sets the sign: `REWORK` adds; `REJECTED_WORK`, `ADVANCE`, `DEDUCTION` and `REFUND` subtract; `CORRECTION` and `OTHER` need a `direction`. Created as `PENDING_APPROVAL` |
| `POST /api/finance/adjustments/:id/decision` | Body: `{ decision: approve\|reject, note? }`. The decider must not be the creator. An approved adjustment goes onto the target payable, or the recipient's open payable, or else the next one generated. Approval is refused if it would leave a payable overpaid |
| `GET /api/finance/adjustments` | Filters: `status`, `type`, `projectId` |

### Batches

| Method & path | Notes |
|---|---|
| `POST /api/finance/batches` | Body: `{ name, recipientType, payableIds }`. Only approved payables with something pending, all of one recipient type. A payable can be in only one open batch (partial unique index) |
| `POST /api/finance/batches/:id/actions` | Body: `{ action: approve\|cancel\|remove_item, itemId? }`. The approver must not be the creator. Approval moves the payables to `PROCESSING` |
| `POST /api/finance/batches/:id/payments` | Body: `{ paymentDate, method, items: [{ itemId, transactionReference }] }`. Each item becomes its own transaction, with idempotency key `batch-item-<id>`. The batch completes when every item is paid |
| `GET /api/finance/batches`, `GET /api/finance/batches/:id` | List batches; batch detail |

### Dashboard and reports

- `GET /api/finance/dashboard` returns candidate and vendor payable, total paid, pending, on hold, eligible earnings not yet on a payable, lines missing rates, batches, a project-wise summary (client billable, costs, margin) and an adjustment summary.
- `GET /api/finance/reports/:type?format=json|csv|xlsx|pdf&projectId=&from=&to=&batchId=` returns one of these reports: `candidate-payouts`, `vendor-payouts`, `project-financials`, `pending-payments`, `payment-history`, `adjustments` or `batch` (the batch statement).
  - Bank accounts and payment references are masked to their last 4 characters.
  - PDFs use a Latin-1 font, so characters from other scripts show as "?" in PDFs only; CSV and XLSX keep them.

## Vendor team payouts (Vendor only)

TSB pays a vendor for its candidates' work (vendor rate × final-approved work, through Finance). It never pays a vendor's candidate directly: on vendor work the candidate payout line is zero and no candidate payable is created. What the vendor pays each team member is the vendor's decision, and **no TSB role, the Super Admin included, can read or change it** (403).

| Method | Path | Who | Body / notes |
| --- | --- | --- | --- |
| GET | `/api/team-payouts` | Vendor | Team ledger (earned, paid, pending per member), assignments with `teamRate`, last 100 payments |
| POST | `/api/team-payouts/rates/:assignmentId` | Vendor | `{ teamRate: number \| null }` — money per final-approved unit on one of its members' assignments. Recalculates that assignment's work (`teamPayout`) |
| POST | `/api/team-payouts/payments` | Vendor | `{ candidateId, amount > 0, paidOn (YYYY-MM-DD, not future), method?, reference?, note? }` — the member is notified |
| POST | `/api/team-payouts/payments/:id/void` | Vendor | `{ reason }` — a mistaken entry stays listed but no longer counts as paid |
| GET | `/api/earnings` | Candidate | A vendor's candidate: their vendor, rates, totals and payments. `{ vendor: null }` for candidates TSB pays directly |

- Earned = Σ `teamPayout` = `teamRate` × eligible (final-approved) quantity on the vendor's work; pending = earned − non-voided payments. A rate change applies to all of that assignment's work.
- In `/work`, vendors and their candidates see `candidatePayout` = TSB payout + team payout; TSB roles see `null` on vendor work.
- Vendors also manage their own team: edit a member's profile (not the vendor link), deactivate an active or pending member and reactivate one that is inactive. Restrictions set by TSB are not the vendor's to lift.

## Phase 5: dashboards, search, notifications, reports, operations

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/dashboard` | any signed-in user | Role-specific payload (`kind`: `admin` incl. `superAdmin` health and audit, `pm`, `finance`, `vendor`, `candidate`). Admin figures are cached for 30 s. |
| GET | `/api/search?q=&projectId=&clientId=&vendorId=&languageId=&workTypeId=&managerId=&status=&paymentStatus=&from=&to=&limit=` | any signed-in user | Grouped results (candidates, vendors, projects, assignments and external IDs, work records and task IDs, payments for Finance and Admin), each limited to the caller's scope. Rate limit: 120 per minute per user. |
| GET / PUT | `/api/notifications/preferences` | any signed-in user | `{ preferences: [{ event, inApp, email }] }`. Events: `candidate.registered`, `account.status`, `assignment.created`, `assignment.updated`, `work.approved`, `work.rework_required`, `work.rejected`, `work.final_approved`, `payment.processing`, `payment.completed`, `import.completed`, `import.partial_failure`, `mapping.required`, `project.manager_assigned`. |
| GET | `/api/analytics/{type}?format=json\|csv\|xlsx\|pdf&projectId=&vendorId=&languageId=&workTypeId=&from=&to=` | by report group (below) | Exports are rate-limited to 30 per minute per user and sent as `Cache-Control: no-store` attachments. |
| GET | `/api/health` | public | Liveness: `{ status: "ok" }`. |
| GET | `/api/health/ready` | public | Readiness: DB, migrations and Redis. Returns 200 or 503 with which check failed (no secrets). |

Report types (`/analytics` in the UI):

* **Work**: everyone except candidates, scoped like `/work`. Vendors see their own candidates and never client billing.
  `candidate-work`, `vendor-work`, `project-work`, `language-work`, `date-work`
* **QC**: same scope. `approved-work`, `rework`, `rejected-work`, `final-approval`
* **Imports**: Admin sees all; a Project Manager sees their own uploads and their projects' reports. `bulk-assignments`, `import-errors`
* **Finance**: Finance and Admin only. `candidate-payouts`, `vendor-payouts`, `pending-payments`, `payment-history`, `project-financials`, `adjustments`

All state-changing `/api/*` requests must be same-origin. A cross-site `Origin` or `Sec-Fetch-Site` gets `403 FORBIDDEN` (`src/proxy.ts`).
