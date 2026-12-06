# Database schema

Source of truth: `prisma/schema.prisma` (39 models) plus the SQL in `prisma/migrations/` (8 migrations, applied with `prisma migrate deploy`). PostgreSQL 16.

## Models by area

| Area | Models |
|---|---|
| Identity and access | `User`, `Session` (token hash only), `PasswordResetToken`, `AuditLog` |
| Master data | `Language`, `WorkType`, `Client`, `Platform` |
| People | `Candidate` (CAND-0001), `CandidateLanguage`, `Vendor` (VND-0001) |
| Projects | `Project` (TSB-PRJ-0001), `ProjectManager`, `ProjectLanguage`, `ProjectWorkType`, `VendorAssignment` |
| Assignments | `CandidateAssignment` (ASN-00001, unique per project + candidate + language + work type; unique external ID per project), `ExternalIdMappingHistory` |
| Bulk imports | `AssignmentImport` (IMP-00001), `AssignmentImportRow`, `AssignmentImportRun` |
| Client reports | `ReportFile` (original bytes + SHA-256), `ClientReport` (RPT-00001, versioned), `ClientReportRow`, `ClientReportRun`, `ReportMappingTemplate` |
| Work and QC | `WorkRecord` (WRK-000001), `WorkRecordRevision`, `WorkStatusHistory` |
| Finance | `RateCard` (RATE-…), `PayoutLine` (versioned), `Payable` (PAY-00001), `PayableRevision`, `PaymentTransaction` (TXN-000001), `Adjustment` (ADJ-…), `PaymentBatch` (BAT-…), `PaymentBatchItem` |
| Notifications | `Notification` (in-app + email outbox state), `NotificationPreference` |

## Migrations

| Migration | Contents |
|---|---|
| `20261203182633_init` | Core tables, ID sequences, `tsb_next_code()`, ID immutability triggers and format CHECKs |
| `20261204120000_bulk_assignments` | Import tables, assignment idempotency and external-ID uniqueness |
| `20261204180000_reports_work_qc` | Report and work tables; append-only triggers on files, revisions, status and mapping history |
| `20261204181000_report_row_resolution` | Unmapped-row resolution fields |
| `20261205090000_finance` | Rates, payout lines, payables, transactions, adjustments, batches; immutability and append-only triggers; CHECKs `payable_no_overpayment`, `payable_arithmetic`, `payable_single_recipient`; unique (method, transaction reference) |
| `20261205091000_rate_delete_for_drafts` | Rate cards deletable only with their DRAFT project (session flag) |
| `20261206090000_notifications_perf` | Email outbox fields, notification preferences, work/assignment performance indexes |
| `20261207090000_search_trgm` | `pg_trgm` and trigram GIN indexes for global search |

## Database-enforced rules (not visible in `schema.prisma`)

* **Permanent IDs**: sequences plus `tsb_next_code(kind)`. Triggers reject any change to `code`; CHECK constraints enforce the format. Sequences are never reset, so IDs are never reused.
* **Append-only history**: `ReportFile`, `ExternalIdMappingHistory`, `WorkRecordRevision`, `WorkStatusHistory`, `PaymentTransaction` and `PayableRevision` reject UPDATE and DELETE. `PayoutLine`, `Payable` and `Adjustment` reject DELETE.
* **Rate cards** are immutable once created (a new card supersedes the old one).
* **Money**: `Decimal(14,2)` everywhere (rates `Decimal(14,4)`); payable arithmetic and no-overpayment are CHECK constraints.

## Indexes managed outside `schema.prisma`

Trigram GIN indexes (`*_trgm_idx`) on candidate name, email and code; vendor name and code; project name and code; assignment code and external ID; work record code and task reference. Prisma does not model them. If a future `prisma migrate diff` proposes dropping them, remove those statements from the generated SQL.
