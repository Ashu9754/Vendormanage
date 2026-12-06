-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('UPLOADED', 'VALIDATING', 'PROCESSING', 'PARTIALLY_SUCCESSFUL', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ImportMode" AS ENUM ('CREATE', 'UPSERT');

-- CreateEnum
CREATE TYPE "ImportRowStatus" AS ENUM ('PENDING', 'SUCCESS', 'UPDATED', 'DUPLICATE', 'FAILED');

-- CreateEnum
CREATE TYPE "ImportRunKind" AS ENUM ('INITIAL', 'RETRY', 'RESUME');

-- CreateEnum
CREATE TYPE "ImportRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED');

-- DropIndex
DROP INDEX "CandidateAssignment_projectId_candidateId_key";

-- AlterTable: add new assignment columns as nullable first so existing rows can be backfilled.
ALTER TABLE "CandidateAssignment"
ADD COLUMN "assignmentDate" DATE NOT NULL DEFAULT CURRENT_DATE,
ADD COLUMN "candidateRate" DECIMAL(12,2),
ADD COLUMN "clientBillingRate" DECIMAL(12,2),
ADD COLUMN "externalCandidateId" TEXT,
ADD COLUMN "importId" TEXT,
ADD COLUMN "languageId" TEXT,
ADD COLUMN "platformId" TEXT,
ADD COLUMN "vendorRate" DECIMAL(12,2),
ADD COLUMN "workTypeId" TEXT;

-- Backfill Phase-1 assignments (which had no language/work type/external ID):
-- language & work type = the project's first (alphabetical) one, platform = the project's platform,
-- external ID = a clearly-marked placeholder that admins should replace.
UPDATE "CandidateAssignment" a SET
  "assignmentDate" = a."createdAt"::date,
  "platformId" = p."platformId",
  "externalCandidateId" = 'LEGACY-' || a.code,
  "languageId" = (SELECT pl."languageId" FROM "ProjectLanguage" pl JOIN "Language" l ON l.id = pl."languageId"
                  WHERE pl."projectId" = a."projectId" ORDER BY l.name LIMIT 1),
  "workTypeId" = (SELECT pw."workTypeId" FROM "ProjectWorkType" pw JOIN "WorkType" w ON w.id = pw."workTypeId"
                  WHERE pw."projectId" = a."projectId" ORDER BY w.name LIMIT 1)
FROM "Project" p WHERE p.id = a."projectId";

ALTER TABLE "CandidateAssignment"
ALTER COLUMN "externalCandidateId" SET NOT NULL,
ALTER COLUMN "languageId" SET NOT NULL,
ALTER COLUMN "workTypeId" SET NOT NULL;

-- CreateTable
CREATE TABLE "AssignmentImport" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "projectId" TEXT,
    "fileName" TEXT NOT NULL,
    "fileType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "mode" "ImportMode" NOT NULL DEFAULT 'CREATE',
    "status" "ImportStatus" NOT NULL DEFAULT 'UPLOADED',
    "headers" TEXT[],
    "columnMapping" JSONB,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "updatedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateCount" INTEGER NOT NULL DEFAULT 0,
    "pendingCount" INTEGER NOT NULL DEFAULT 0,
    "validationSummary" JSONB,
    "validatedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "uploadedById" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssignmentImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssignmentImportRow" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "data" JSONB NOT NULL,
    "status" "ImportRowStatus" NOT NULL DEFAULT 'PENDING',
    "errors" JSONB,
    "assignmentId" TEXT,
    "runId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "editedAt" TIMESTAMP(3),
    "editedById" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AssignmentImportRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssignmentImportRun" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "kind" "ImportRunKind" NOT NULL,
    "status" "ImportRunStatus" NOT NULL DEFAULT 'QUEUED',
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "updatedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateCount" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "triggeredById" TEXT NOT NULL,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AssignmentImportRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AssignmentImport_code_key" ON "AssignmentImport"("code");

-- CreateIndex
CREATE INDEX "AssignmentImport_uploadedById_idx" ON "AssignmentImport"("uploadedById");

-- CreateIndex
CREATE INDEX "AssignmentImport_projectId_idx" ON "AssignmentImport"("projectId");

-- CreateIndex
CREATE INDEX "AssignmentImport_status_idx" ON "AssignmentImport"("status");

-- CreateIndex
CREATE INDEX "AssignmentImport_createdAt_idx" ON "AssignmentImport"("createdAt");

-- CreateIndex
CREATE INDEX "AssignmentImportRow_importId_status_idx" ON "AssignmentImportRow"("importId", "status");

-- CreateIndex
CREATE INDEX "AssignmentImportRow_runId_status_idx" ON "AssignmentImportRow"("runId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AssignmentImportRow_importId_rowNumber_key" ON "AssignmentImportRow"("importId", "rowNumber");

-- CreateIndex
CREATE INDEX "AssignmentImportRun_importId_idx" ON "AssignmentImportRun"("importId");

-- CreateIndex
CREATE INDEX "CandidateAssignment_platformId_externalCandidateId_idx" ON "CandidateAssignment"("platformId", "externalCandidateId");

-- CreateIndex
CREATE INDEX "CandidateAssignment_importId_idx" ON "CandidateAssignment"("importId");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateAssignment_projectId_candidateId_languageId_workTy_key" ON "CandidateAssignment"("projectId", "candidateId", "languageId", "workTypeId");

-- CreateIndex
CREATE UNIQUE INDEX "CandidateAssignment_projectId_externalCandidateId_key" ON "CandidateAssignment"("projectId", "externalCandidateId");

-- AddForeignKey
ALTER TABLE "CandidateAssignment" ADD CONSTRAINT "CandidateAssignment_languageId_fkey" FOREIGN KEY ("languageId") REFERENCES "Language"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateAssignment" ADD CONSTRAINT "CandidateAssignment_workTypeId_fkey" FOREIGN KEY ("workTypeId") REFERENCES "WorkType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateAssignment" ADD CONSTRAINT "CandidateAssignment_platformId_fkey" FOREIGN KEY ("platformId") REFERENCES "Platform"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CandidateAssignment" ADD CONSTRAINT "CandidateAssignment_importId_fkey" FOREIGN KEY ("importId") REFERENCES "AssignmentImport"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentImport" ADD CONSTRAINT "AssignmentImport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentImport" ADD CONSTRAINT "AssignmentImport_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentImportRow" ADD CONSTRAINT "AssignmentImportRow_importId_fkey" FOREIGN KEY ("importId") REFERENCES "AssignmentImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentImportRow" ADD CONSTRAINT "AssignmentImportRow_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "CandidateAssignment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentImportRow" ADD CONSTRAINT "AssignmentImportRow_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AssignmentImportRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentImportRun" ADD CONSTRAINT "AssignmentImportRun_importId_fkey" FOREIGN KEY ("importId") REFERENCES "AssignmentImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssignmentImportRun" ADD CONSTRAINT "AssignmentImportRun_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ═══════════════════════════════════════════════════════════════════════
-- Hand-written: import IDs (IMP-00001), immutability and business checks
-- ═══════════════════════════════════════════════════════════════════════
CREATE SEQUENCE IF NOT EXISTS import_code_seq START 1 INCREMENT 1 NO CYCLE;

CREATE OR REPLACE FUNCTION tsb_next_code(kind TEXT)
RETURNS TEXT LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  CASE kind
    WHEN 'candidate'  THEN RETURN tsb_format_code('CAND-',    nextval('candidate_code_seq'),  4);
    WHEN 'vendor'     THEN RETURN tsb_format_code('VND-',     nextval('vendor_code_seq'),     4);
    WHEN 'project'    THEN RETURN tsb_format_code('TSB-PRJ-', nextval('project_code_seq'),    4);
    WHEN 'assignment' THEN RETURN tsb_format_code('ASN-',     nextval('assignment_code_seq'), 5);
    WHEN 'import'     THEN RETURN tsb_format_code('IMP-',     nextval('import_code_seq'),     5);
    ELSE RAISE EXCEPTION 'Unknown code kind: %', kind;
  END CASE;
END
$$;

CREATE TRIGGER import_code_immutable BEFORE UPDATE OF code ON "AssignmentImport" FOR EACH ROW EXECUTE FUNCTION tsb_prevent_code_change();
ALTER TABLE "AssignmentImport" ADD CONSTRAINT import_code_format CHECK (code ~ '^IMP-[0-9]{5,}$');

ALTER TABLE "CandidateAssignment" ADD CONSTRAINT assignment_external_id_not_blank CHECK (length(btrim("externalCandidateId")) > 0);
ALTER TABLE "CandidateAssignment" ADD CONSTRAINT assignment_rates_nonnegative CHECK (
  ("candidateRate" IS NULL OR "candidateRate" >= 0) AND ("vendorRate" IS NULL OR "vendorRate" >= 0) AND ("clientBillingRate" IS NULL OR "clientBillingRate" >= 0));
ALTER TABLE "CandidateAssignment" ADD CONSTRAINT assignment_dates_order CHECK ("endDate" IS NULL OR "startDate" IS NULL OR "endDate" >= "startDate");
