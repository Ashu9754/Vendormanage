-- CreateEnum
CREATE TYPE "MappingAction" AS ENUM ('CREATED', 'CHANGED', 'DEACTIVATED', 'REACTIVATED');

-- CreateEnum
CREATE TYPE "ReportType" AS ENUM ('INITIAL_WORK', 'QC', 'REWORK', 'FINAL_APPROVAL', 'PAYMENT', 'FINAL_SETTLEMENT');

-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('UPLOADED', 'VALIDATING', 'PROCESSING', 'PARTIALLY_SUCCESSFUL', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "ReportRowStatus" AS ENUM ('PENDING', 'SUCCESS', 'UPDATED', 'DUPLICATE', 'UNMAPPED', 'FAILED');

-- CreateEnum
CREATE TYPE "WorkUnit" AS ENUM ('HOURS', 'UNITS');

-- CreateEnum
CREATE TYPE "WorkStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'QC_PENDING', 'APPROVED', 'PARTIALLY_APPROVED', 'REWORK_REQUIRED', 'REWORK_SUBMITTED', 'REWORK_APPROVED', 'REJECTED', 'FINAL_APPROVED', 'PAYMENT_PENDING', 'PAYMENT_PROCESSING', 'PAID', 'ON_HOLD', 'ADJUSTED');

-- CreateTable
CREATE TABLE "ExternalIdMappingHistory" (
    "id" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "languageId" TEXT NOT NULL,
    "platformId" TEXT,
    "action" "MappingAction" NOT NULL,
    "previousExternalId" TEXT,
    "externalCandidateId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceRef" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExternalIdMappingHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportFile" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "content" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportFile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientReport" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "reportType" "ReportType" NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "supersedesId" TEXT,
    "projectId" TEXT,
    "periodStart" DATE,
    "periodEnd" DATE,
    "title" TEXT,
    "sourceFormat" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "extractionMethod" TEXT NOT NULL,
    "extractionWarnings" TEXT[],
    "fileId" TEXT NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'UPLOADED',
    "headers" TEXT[],
    "columnMapping" JSONB,
    "templateId" TEXT,
    "defaultUnit" "WorkUnit" NOT NULL DEFAULT 'HOURS',
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "updatedCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateCount" INTEGER NOT NULL DEFAULT 0,
    "unmappedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "pendingCount" INTEGER NOT NULL DEFAULT 0,
    "validationSummary" JSONB,
    "validatedAt" TIMESTAMP(3),
    "payoutSummary" JSONB,
    "lastError" TEXT,
    "uploadedById" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientReportRow" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "data" JSONB NOT NULL,
    "status" "ReportRowStatus" NOT NULL DEFAULT 'PENDING',
    "errors" JSONB,
    "workRecordId" TEXT,
    "assignmentId" TEXT,
    "runId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "editedAt" TIMESTAMP(3),
    "editedById" TEXT,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientReportRow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientReportRun" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "kind" "ImportRunKind" NOT NULL,
    "status" "ImportRunStatus" NOT NULL DEFAULT 'QUEUED',
    "rowCount" INTEGER NOT NULL DEFAULT 0,
    "successCount" INTEGER NOT NULL DEFAULT 0,
    "updatedCount" INTEGER NOT NULL DEFAULT 0,
    "duplicateCount" INTEGER NOT NULL DEFAULT 0,
    "unmappedCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "triggeredById" TEXT NOT NULL,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ClientReportRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportMappingTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "clientId" TEXT,
    "platformId" TEXT,
    "reportType" "ReportType",
    "mapping" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReportMappingTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkRecord" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "vendorId" TEXT,
    "languageId" TEXT NOT NULL,
    "workTypeId" TEXT NOT NULL,
    "workDate" DATE NOT NULL,
    "taskRef" TEXT NOT NULL DEFAULT '',
    "unit" "WorkUnit" NOT NULL DEFAULT 'HOURS',
    "submittedQty" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "approvedQty" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "rejectedQty" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "reworkQty" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "finalApprovedQty" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "clientAmount" DECIMAL(14,2),
    "status" "WorkStatus" NOT NULL DEFAULT 'SUBMITTED',
    "qcRemarks" TEXT,
    "approvalDate" DATE,
    "reportRefs" JSONB NOT NULL DEFAULT '{}',
    "eligibleQty" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "candidatePayout" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "vendorPayout" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "clientBillable" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "payoutCalculatedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkRecordRevision" (
    "id" TEXT NOT NULL,
    "workRecordId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "reportId" TEXT,
    "reportRowId" TEXT,
    "before" JSONB,
    "after" JSONB NOT NULL,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkRecordRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkStatusHistory" (
    "id" TEXT NOT NULL,
    "workRecordId" TEXT NOT NULL,
    "fromStatus" "WorkStatus",
    "toStatus" "WorkStatus" NOT NULL,
    "action" TEXT NOT NULL,
    "remarks" TEXT,
    "quantity" DECIMAL(12,2),
    "reportId" TEXT,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkStatusHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExternalIdMappingHistory_assignmentId_idx" ON "ExternalIdMappingHistory"("assignmentId");

-- CreateIndex
CREATE INDEX "ExternalIdMappingHistory_projectId_externalCandidateId_idx" ON "ExternalIdMappingHistory"("projectId", "externalCandidateId");

-- CreateIndex
CREATE INDEX "ExternalIdMappingHistory_createdAt_idx" ON "ExternalIdMappingHistory"("createdAt");

-- CreateIndex
CREATE INDEX "ReportFile_sha256_idx" ON "ReportFile"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "ClientReport_code_key" ON "ClientReport"("code");

-- CreateIndex
CREATE UNIQUE INDEX "ClientReport_supersedesId_key" ON "ClientReport"("supersedesId");

-- CreateIndex
CREATE UNIQUE INDEX "ClientReport_fileId_key" ON "ClientReport"("fileId");

-- CreateIndex
CREATE INDEX "ClientReport_projectId_reportType_idx" ON "ClientReport"("projectId", "reportType");

-- CreateIndex
CREATE INDEX "ClientReport_status_idx" ON "ClientReport"("status");

-- CreateIndex
CREATE INDEX "ClientReport_createdAt_idx" ON "ClientReport"("createdAt");

-- CreateIndex
CREATE INDEX "ClientReportRow_reportId_status_idx" ON "ClientReportRow"("reportId", "status");

-- CreateIndex
CREATE INDEX "ClientReportRow_runId_status_idx" ON "ClientReportRow"("runId", "status");

-- CreateIndex
CREATE INDEX "ClientReportRow_status_idx" ON "ClientReportRow"("status");

-- CreateIndex
CREATE UNIQUE INDEX "ClientReportRow_reportId_rowNumber_key" ON "ClientReportRow"("reportId", "rowNumber");

-- CreateIndex
CREATE INDEX "ClientReportRun_reportId_idx" ON "ClientReportRun"("reportId");

-- CreateIndex
CREATE UNIQUE INDEX "ReportMappingTemplate_name_key" ON "ReportMappingTemplate"("name");

-- CreateIndex
CREATE UNIQUE INDEX "WorkRecord_code_key" ON "WorkRecord"("code");

-- CreateIndex
CREATE INDEX "WorkRecord_projectId_status_idx" ON "WorkRecord"("projectId", "status");

-- CreateIndex
CREATE INDEX "WorkRecord_candidateId_idx" ON "WorkRecord"("candidateId");

-- CreateIndex
CREATE INDEX "WorkRecord_vendorId_idx" ON "WorkRecord"("vendorId");

-- CreateIndex
CREATE INDEX "WorkRecord_languageId_idx" ON "WorkRecord"("languageId");

-- CreateIndex
CREATE INDEX "WorkRecord_workTypeId_idx" ON "WorkRecord"("workTypeId");

-- CreateIndex
CREATE INDEX "WorkRecord_workDate_idx" ON "WorkRecord"("workDate");

-- CreateIndex
CREATE INDEX "WorkRecord_status_idx" ON "WorkRecord"("status");

-- CreateIndex
CREATE UNIQUE INDEX "WorkRecord_assignmentId_workDate_taskRef_key" ON "WorkRecord"("assignmentId", "workDate", "taskRef");

-- CreateIndex
CREATE INDEX "WorkRecordRevision_workRecordId_createdAt_idx" ON "WorkRecordRevision"("workRecordId", "createdAt");

-- CreateIndex
CREATE INDEX "WorkRecordRevision_reportId_idx" ON "WorkRecordRevision"("reportId");

-- CreateIndex
CREATE INDEX "WorkStatusHistory_workRecordId_createdAt_idx" ON "WorkStatusHistory"("workRecordId", "createdAt");

-- AddForeignKey
ALTER TABLE "ExternalIdMappingHistory" ADD CONSTRAINT "ExternalIdMappingHistory_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "CandidateAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExternalIdMappingHistory" ADD CONSTRAINT "ExternalIdMappingHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReport" ADD CONSTRAINT "ClientReport_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "ReportFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReport" ADD CONSTRAINT "ClientReport_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReport" ADD CONSTRAINT "ClientReport_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReport" ADD CONSTRAINT "ClientReport_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "ReportMappingTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReport" ADD CONSTRAINT "ClientReport_supersedesId_fkey" FOREIGN KEY ("supersedesId") REFERENCES "ClientReport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReportRow" ADD CONSTRAINT "ClientReportRow_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ClientReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReportRow" ADD CONSTRAINT "ClientReportRow_workRecordId_fkey" FOREIGN KEY ("workRecordId") REFERENCES "WorkRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReportRow" ADD CONSTRAINT "ClientReportRow_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ClientReportRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReportRun" ADD CONSTRAINT "ClientReportRun_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ClientReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientReportRun" ADD CONSTRAINT "ClientReportRun_triggeredById_fkey" FOREIGN KEY ("triggeredById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportMappingTemplate" ADD CONSTRAINT "ReportMappingTemplate_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportMappingTemplate" ADD CONSTRAINT "ReportMappingTemplate_platformId_fkey" FOREIGN KEY ("platformId") REFERENCES "Platform"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportMappingTemplate" ADD CONSTRAINT "ReportMappingTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkRecord" ADD CONSTRAINT "WorkRecord_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "CandidateAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkRecord" ADD CONSTRAINT "WorkRecord_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkRecord" ADD CONSTRAINT "WorkRecord_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkRecord" ADD CONSTRAINT "WorkRecord_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkRecord" ADD CONSTRAINT "WorkRecord_languageId_fkey" FOREIGN KEY ("languageId") REFERENCES "Language"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkRecord" ADD CONSTRAINT "WorkRecord_workTypeId_fkey" FOREIGN KEY ("workTypeId") REFERENCES "WorkType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkRecordRevision" ADD CONSTRAINT "WorkRecordRevision_workRecordId_fkey" FOREIGN KEY ("workRecordId") REFERENCES "WorkRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkRecordRevision" ADD CONSTRAINT "WorkRecordRevision_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ClientReport"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkRecordRevision" ADD CONSTRAINT "WorkRecordRevision_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkStatusHistory" ADD CONSTRAINT "WorkStatusHistory_workRecordId_fkey" FOREIGN KEY ("workRecordId") REFERENCES "WorkRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkStatusHistory" ADD CONSTRAINT "WorkStatusHistory_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "ClientReport"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkStatusHistory" ADD CONSTRAINT "WorkStatusHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ═══════════════════════════════════════════════════════════════════════
-- Hand-written: permanent IDs, immutability, append-only history, checks
-- ═══════════════════════════════════════════════════════════════════════
CREATE SEQUENCE IF NOT EXISTS report_code_seq START 1 INCREMENT 1 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS work_code_seq   START 1 INCREMENT 1 NO CYCLE;

CREATE OR REPLACE FUNCTION tsb_next_code(kind TEXT)
RETURNS TEXT LANGUAGE plpgsql VOLATILE AS $$
BEGIN
  CASE kind
    WHEN 'candidate'  THEN RETURN tsb_format_code('CAND-',    nextval('candidate_code_seq'),  4);
    WHEN 'vendor'     THEN RETURN tsb_format_code('VND-',     nextval('vendor_code_seq'),     4);
    WHEN 'project'    THEN RETURN tsb_format_code('TSB-PRJ-', nextval('project_code_seq'),    4);
    WHEN 'assignment' THEN RETURN tsb_format_code('ASN-',     nextval('assignment_code_seq'), 5);
    WHEN 'import'     THEN RETURN tsb_format_code('IMP-',     nextval('import_code_seq'),     5);
    WHEN 'report'     THEN RETURN tsb_format_code('RPT-',     nextval('report_code_seq'),     5);
    WHEN 'work'       THEN RETURN tsb_format_code('WRK-',     nextval('work_code_seq'),       6);
    ELSE RAISE EXCEPTION 'Unknown code kind: %', kind;
  END CASE;
END
$$;

CREATE TRIGGER report_code_immutable BEFORE UPDATE OF code ON "ClientReport" FOR EACH ROW EXECUTE FUNCTION tsb_prevent_code_change();
CREATE TRIGGER work_code_immutable   BEFORE UPDATE OF code ON "WorkRecord"   FOR EACH ROW EXECUTE FUNCTION tsb_prevent_code_change();
ALTER TABLE "ClientReport" ADD CONSTRAINT report_code_format CHECK (code ~ '^RPT-[0-9]{5,}$');
ALTER TABLE "WorkRecord"   ADD CONSTRAINT work_code_format   CHECK (code ~ '^WRK-[0-9]{6,}$');

-- Original files and history tables can never be modified or deleted row-by-row.
CREATE OR REPLACE FUNCTION tsb_append_only()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; rows cannot be %', TG_TABLE_NAME, lower(TG_OP) USING ERRCODE = 'check_violation';
END
$$;
CREATE TRIGGER report_file_immutable       BEFORE UPDATE OR DELETE ON "ReportFile"               FOR EACH ROW EXECUTE FUNCTION tsb_append_only();
CREATE TRIGGER mapping_history_append_only BEFORE UPDATE OR DELETE ON "ExternalIdMappingHistory" FOR EACH ROW EXECUTE FUNCTION tsb_append_only();
CREATE TRIGGER work_revision_append_only   BEFORE UPDATE OR DELETE ON "WorkRecordRevision"       FOR EACH ROW EXECUTE FUNCTION tsb_append_only();
CREATE TRIGGER work_status_append_only     BEFORE UPDATE OR DELETE ON "WorkStatusHistory"        FOR EACH ROW EXECUTE FUNCTION tsb_append_only();

ALTER TABLE "WorkRecord" ADD CONSTRAINT work_quantities_nonnegative CHECK (
  "submittedQty" >= 0 AND "approvedQty" >= 0 AND "rejectedQty" >= 0 AND "reworkQty" >= 0 AND "finalApprovedQty" >= 0
  AND "eligibleQty" >= 0 AND "candidatePayout" >= 0 AND "vendorPayout" >= 0 AND "clientBillable" >= 0);
ALTER TABLE "ClientReport" ADD CONSTRAINT report_period_order CHECK ("periodEnd" IS NULL OR "periodStart" IS NULL OR "periodEnd" >= "periodStart");
ALTER TABLE "ClientReport" ADD CONSTRAINT report_version_positive CHECK (version >= 1);

-- Mapping history starts with every existing assignment's current mapping.
INSERT INTO "ExternalIdMappingHistory" (id, "assignmentId", "projectId", "candidateId", "languageId", "platformId", action, "externalCandidateId", source, "createdAt")
SELECT 'mig-' || a.id, a.id, a."projectId", a."candidateId", a."languageId", a."platformId", 'CREATED', a."externalCandidateId", 'migration', a."createdAt"
FROM "CandidateAssignment" a;
