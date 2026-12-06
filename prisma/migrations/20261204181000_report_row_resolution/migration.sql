-- DropIndex
DROP INDEX "ClientReportRow_status_idx";

-- AlterTable
ALTER TABLE "ClientReportRow" ADD COLUMN     "externalCandidateId" TEXT,
ADD COLUMN     "platformId" TEXT,
ADD COLUMN     "projectId" TEXT;

-- CreateIndex
CREATE INDEX "ClientReportRow_status_projectId_externalCandidateId_idx" ON "ClientReportRow"("status", "projectId", "externalCandidateId");

