-- CreateEnum
CREATE TYPE "RecipientType" AS ENUM ('CANDIDATE', 'VENDOR', 'CLIENT');

-- CreateEnum
CREATE TYPE "RateUnit" AS ENUM ('PER_HOUR', 'PER_APPROVED_HOUR', 'PER_TASK', 'PER_IMAGE', 'PER_VIDEO', 'PER_PAGE', 'PER_PAIR_HOUR', 'PER_APPROVED_UNIT', 'FIXED_AMOUNT', 'PERCENTAGE', 'OTHER');

-- CreateEnum
CREATE TYPE "RateStatus" AS ENUM ('ACTIVE', 'RETIRED');

-- CreateEnum
CREATE TYPE "PayoutLineStatus" AS ENUM ('CALCULATED', 'INCLUDED', 'PENDING_ADJUSTMENT', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "PayableStatus" AS ENUM ('PENDING', 'APPROVED', 'PROCESSING', 'PARTIALLY_PAID', 'PAID', 'ON_HOLD', 'ADJUSTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('BANK_TRANSFER', 'UPI', 'CHEQUE', 'CASH', 'OTHER');

-- CreateEnum
CREATE TYPE "AdjustmentType" AS ENUM ('REWORK', 'REJECTED_WORK', 'ADVANCE', 'DEDUCTION', 'CORRECTION', 'REFUND', 'OTHER', 'RECALCULATION');

-- CreateEnum
CREATE TYPE "AdjustmentStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('DRAFT', 'APPROVED', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BatchItemStatus" AS ENUM ('PLANNED', 'PAID', 'REMOVED');

-- CreateTable
CREATE TABLE "RateCard" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "recipientType" "RecipientType" NOT NULL,
    "unit" "RateUnit" NOT NULL,
    "unitLabel" TEXT,
    "amount" DECIMAL(14,4) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "projectId" TEXT NOT NULL,
    "languageId" TEXT,
    "workTypeId" TEXT,
    "assignmentId" TEXT,
    "effectiveFrom" DATE NOT NULL,
    "effectiveTo" DATE,
    "status" "RateStatus" NOT NULL DEFAULT 'ACTIVE',
    "source" TEXT NOT NULL DEFAULT 'manual',
    "notes" TEXT,
    "replacesId" TEXT,
    "createdById" TEXT,
    "retiredById" TEXT,
    "retiredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RateCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayoutLine" (
    "id" TEXT NOT NULL,
    "workRecordId" TEXT NOT NULL,
    "recipientType" "RecipientType" NOT NULL,
    "candidateId" TEXT NOT NULL,
    "vendorId" TEXT,
    "projectId" TEXT NOT NULL,
    "assignmentId" TEXT NOT NULL,
    "languageId" TEXT NOT NULL,
    "workTypeId" TEXT NOT NULL,
    "workDate" DATE NOT NULL,
    "quantity" DECIMAL(12,2) NOT NULL,
    "rateCardId" TEXT,
    "unit" "RateUnit",
    "rate" DECIMAL(14,4),
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "issue" TEXT,
    "status" "PayoutLineStatus" NOT NULL DEFAULT 'CALCULATED',
    "version" INTEGER NOT NULL DEFAULT 1,
    "supersedesId" TEXT,
    "payableId" TEXT,
    "adjustmentId" TEXT,
    "reason" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayoutLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payable" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "recipientType" "RecipientType" NOT NULL,
    "candidateId" TEXT,
    "vendorId" TEXT,
    "projectId" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "periodStart" DATE,
    "periodEnd" DATE,
    "grossAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "adjustmentsTotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "deductionsTotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "advancesTotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "finalPayable" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "paidAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "pendingAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" "PayableStatus" NOT NULL DEFAULT 'PENDING',
    "heldFromStatus" "PayableStatus",
    "remarks" TEXT,
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayableRevision" (
    "id" TEXT NOT NULL,
    "payableId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB NOT NULL,
    "actorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PayableRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentTransaction" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "payableId" TEXT NOT NULL,
    "recipientType" "RecipientType" NOT NULL,
    "candidateId" TEXT,
    "vendorId" TEXT,
    "projectId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paymentDate" DATE NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "transactionReference" TEXT,
    "idempotencyKey" TEXT,
    "batchId" TEXT,
    "remarks" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Adjustment" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" "AdjustmentType" NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "reason" TEXT NOT NULL,
    "adjustmentDate" DATE NOT NULL,
    "projectId" TEXT NOT NULL,
    "recipientType" "RecipientType" NOT NULL,
    "candidateId" TEXT,
    "vendorId" TEXT,
    "payableId" TEXT,
    "workRecordId" TEXT,
    "status" "AdjustmentStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
    "createdById" TEXT,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Adjustment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentBatch" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "recipientType" "RecipientType" NOT NULL,
    "status" "BatchStatus" NOT NULL DEFAULT 'DRAFT',
    "totalAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "paidAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentBatchItem" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "payableId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "status" "BatchItemStatus" NOT NULL DEFAULT 'PLANNED',
    "transactionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentBatchItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RateCard_code_key" ON "RateCard"("code");

-- CreateIndex
CREATE INDEX "RateCard_projectId_recipientType_status_idx" ON "RateCard"("projectId", "recipientType", "status");

-- CreateIndex
CREATE INDEX "RateCard_assignmentId_idx" ON "RateCard"("assignmentId");

-- CreateIndex
CREATE INDEX "PayoutLine_workRecordId_recipientType_idx" ON "PayoutLine"("workRecordId", "recipientType");

-- CreateIndex
CREATE INDEX "PayoutLine_payableId_idx" ON "PayoutLine"("payableId");

-- CreateIndex
CREATE INDEX "PayoutLine_projectId_recipientType_status_idx" ON "PayoutLine"("projectId", "recipientType", "status");

-- CreateIndex
CREATE INDEX "PayoutLine_candidateId_idx" ON "PayoutLine"("candidateId");

-- CreateIndex
CREATE INDEX "PayoutLine_vendorId_idx" ON "PayoutLine"("vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "Payable_code_key" ON "Payable"("code");

-- CreateIndex
CREATE INDEX "Payable_recipientType_status_idx" ON "Payable"("recipientType", "status");

-- CreateIndex
CREATE INDEX "Payable_candidateId_idx" ON "Payable"("candidateId");

-- CreateIndex
CREATE INDEX "Payable_vendorId_idx" ON "Payable"("vendorId");

-- CreateIndex
CREATE INDEX "Payable_projectId_idx" ON "Payable"("projectId");

-- CreateIndex
CREATE INDEX "PayableRevision_payableId_createdAt_idx" ON "PayableRevision"("payableId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTransaction_code_key" ON "PaymentTransaction"("code");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTransaction_idempotencyKey_key" ON "PaymentTransaction"("idempotencyKey");

-- CreateIndex
CREATE INDEX "PaymentTransaction_payableId_idx" ON "PaymentTransaction"("payableId");

-- CreateIndex
CREATE INDEX "PaymentTransaction_paymentDate_idx" ON "PaymentTransaction"("paymentDate");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentTransaction_method_transactionReference_key" ON "PaymentTransaction"("method", "transactionReference");

-- CreateIndex
CREATE UNIQUE INDEX "Adjustment_code_key" ON "Adjustment"("code");

-- CreateIndex
CREATE INDEX "Adjustment_status_idx" ON "Adjustment"("status");

-- CreateIndex
CREATE INDEX "Adjustment_projectId_recipientType_idx" ON "Adjustment"("projectId", "recipientType");

-- CreateIndex
CREATE INDEX "Adjustment_payableId_idx" ON "Adjustment"("payableId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentBatch_code_key" ON "PaymentBatch"("code");

-- CreateIndex
CREATE INDEX "PaymentBatch_status_idx" ON "PaymentBatch"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentBatchItem_transactionId_key" ON "PaymentBatchItem"("transactionId");

-- CreateIndex
CREATE INDEX "PaymentBatchItem_batchId_idx" ON "PaymentBatchItem"("batchId");

-- CreateIndex
CREATE INDEX "PaymentBatchItem_payableId_idx" ON "PaymentBatchItem"("payableId");

-- AddForeignKey
ALTER TABLE "RateCard" ADD CONSTRAINT "RateCard_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RateCard" ADD CONSTRAINT "RateCard_languageId_fkey" FOREIGN KEY ("languageId") REFERENCES "Language"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RateCard" ADD CONSTRAINT "RateCard_workTypeId_fkey" FOREIGN KEY ("workTypeId") REFERENCES "WorkType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RateCard" ADD CONSTRAINT "RateCard_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "CandidateAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RateCard" ADD CONSTRAINT "RateCard_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RateCard" ADD CONSTRAINT "RateCard_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "RateCard"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutLine" ADD CONSTRAINT "PayoutLine_workRecordId_fkey" FOREIGN KEY ("workRecordId") REFERENCES "WorkRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutLine" ADD CONSTRAINT "PayoutLine_rateCardId_fkey" FOREIGN KEY ("rateCardId") REFERENCES "RateCard"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutLine" ADD CONSTRAINT "PayoutLine_payableId_fkey" FOREIGN KEY ("payableId") REFERENCES "Payable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayoutLine" ADD CONSTRAINT "PayoutLine_adjustmentId_fkey" FOREIGN KEY ("adjustmentId") REFERENCES "Adjustment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payable" ADD CONSTRAINT "Payable_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payable" ADD CONSTRAINT "Payable_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payable" ADD CONSTRAINT "Payable_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payable" ADD CONSTRAINT "Payable_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payable" ADD CONSTRAINT "Payable_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PayableRevision" ADD CONSTRAINT "PayableRevision_payableId_fkey" FOREIGN KEY ("payableId") REFERENCES "Payable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_payableId_fkey" FOREIGN KEY ("payableId") REFERENCES "Payable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "PaymentBatch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT "PaymentTransaction_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_payableId_fkey" FOREIGN KEY ("payableId") REFERENCES "Payable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_workRecordId_fkey" FOREIGN KEY ("workRecordId") REFERENCES "WorkRecord"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Adjustment" ADD CONSTRAINT "Adjustment_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentBatch" ADD CONSTRAINT "PaymentBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentBatch" ADD CONSTRAINT "PaymentBatch_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentBatchItem" ADD CONSTRAINT "PaymentBatchItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "PaymentBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentBatchItem" ADD CONSTRAINT "PaymentBatchItem_payableId_fkey" FOREIGN KEY ("payableId") REFERENCES "Payable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ═══════════════════════════════════════════════════════════════════════
-- Hand-written finance safeguards
-- ═══════════════════════════════════════════════════════════════════════
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE SEQUENCE IF NOT EXISTS rate_code_seq    START 1;
CREATE SEQUENCE IF NOT EXISTS payable_code_seq START 1;
CREATE SEQUENCE IF NOT EXISTS txn_code_seq     START 1;
CREATE SEQUENCE IF NOT EXISTS adj_code_seq     START 1;
CREATE SEQUENCE IF NOT EXISTS batch_code_seq   START 1;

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
    WHEN 'rate'       THEN RETURN tsb_format_code('RATE-',    nextval('rate_code_seq'),       5);
    WHEN 'payable'    THEN RETURN tsb_format_code('PAY-',     nextval('payable_code_seq'),    5);
    WHEN 'txn'        THEN RETURN tsb_format_code('TXN-',     nextval('txn_code_seq'),        6);
    WHEN 'adjustment' THEN RETURN tsb_format_code('ADJ-',     nextval('adj_code_seq'),        5);
    WHEN 'batch'      THEN RETURN tsb_format_code('BAT-',     nextval('batch_code_seq'),      5);
    ELSE RAISE EXCEPTION 'Unknown code kind: %', kind;
  END CASE;
END
$$;

CREATE TRIGGER rate_code_immutable    BEFORE UPDATE OF code ON "RateCard"           FOR EACH ROW EXECUTE FUNCTION tsb_prevent_code_change();
CREATE TRIGGER payable_code_immutable BEFORE UPDATE OF code ON "Payable"            FOR EACH ROW EXECUTE FUNCTION tsb_prevent_code_change();
CREATE TRIGGER txn_code_immutable     BEFORE UPDATE OF code ON "PaymentTransaction" FOR EACH ROW EXECUTE FUNCTION tsb_prevent_code_change();
CREATE TRIGGER adj_code_immutable     BEFORE UPDATE OF code ON "Adjustment"         FOR EACH ROW EXECUTE FUNCTION tsb_prevent_code_change();
CREATE TRIGGER batch_code_immutable   BEFORE UPDATE OF code ON "PaymentBatch"       FOR EACH ROW EXECUTE FUNCTION tsb_prevent_code_change();

-- Rates: valid values and no overlapping ACTIVE cards for the same scope.
ALTER TABLE "RateCard" ADD CONSTRAINT rate_amount_nonnegative CHECK (amount >= 0);
ALTER TABLE "RateCard" ADD CONSTRAINT rate_percentage_max CHECK (unit <> 'PERCENTAGE' OR amount <= 100);
ALTER TABLE "RateCard" ADD CONSTRAINT rate_other_needs_label CHECK (unit <> 'OTHER' OR length(btrim(coalesce("unitLabel", ''))) > 0);
ALTER TABLE "RateCard" ADD CONSTRAINT rate_dates_order CHECK ("effectiveTo" IS NULL OR "effectiveTo" >= "effectiveFrom");
ALTER TABLE "RateCard" ADD CONSTRAINT rate_no_overlap EXCLUDE USING gist (
  "projectId" WITH =, "recipientType" WITH =,
  (coalesce("languageId", '')) WITH =, (coalesce("workTypeId", '')) WITH =, (coalesce("assignmentId", '')) WITH =,
  daterange("effectiveFrom", "effectiveTo", '[]') WITH &&
) WHERE (status = 'ACTIVE');
-- Amount, unit, scope and start date of a rate card never change (create a new card instead).
CREATE OR REPLACE FUNCTION tsb_rate_immutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.amount IS DISTINCT FROM OLD.amount OR NEW.unit IS DISTINCT FROM OLD.unit OR NEW."recipientType" IS DISTINCT FROM OLD."recipientType"
     OR NEW."projectId" IS DISTINCT FROM OLD."projectId" OR NEW."languageId" IS DISTINCT FROM OLD."languageId" OR NEW."workTypeId" IS DISTINCT FROM OLD."workTypeId"
     OR NEW."assignmentId" IS DISTINCT FROM OLD."assignmentId" OR NEW."effectiveFrom" IS DISTINCT FROM OLD."effectiveFrom" THEN
    RAISE EXCEPTION 'Rate card % is immutable; create a new rate card with a new effective date', OLD.code USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER rate_card_immutable BEFORE UPDATE ON "RateCard" FOR EACH ROW EXECUTE FUNCTION tsb_rate_immutable();
CREATE TRIGGER rate_card_no_delete BEFORE DELETE ON "RateCard" FOR EACH ROW EXECUTE FUNCTION tsb_append_only();

-- Payout lines: amounts are immutable; at most one live line per work record × recipient.
CREATE OR REPLACE FUNCTION tsb_line_immutable() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.amount IS DISTINCT FROM OLD.amount OR NEW.quantity IS DISTINCT FROM OLD.quantity OR NEW.rate IS DISTINCT FROM OLD.rate
     OR NEW."workRecordId" IS DISTINCT FROM OLD."workRecordId" OR NEW."recipientType" IS DISTINCT FROM OLD."recipientType" THEN
    RAISE EXCEPTION 'Payout line amounts are immutable; recalculation creates a new version' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payout_line_immutable BEFORE UPDATE ON "PayoutLine" FOR EACH ROW EXECUTE FUNCTION tsb_line_immutable();
CREATE TRIGGER payout_line_no_delete BEFORE DELETE ON "PayoutLine" FOR EACH ROW EXECUTE FUNCTION tsb_append_only();
CREATE UNIQUE INDEX payout_line_one_live ON "PayoutLine" ("workRecordId", "recipientType") WHERE status IN ('CALCULATED', 'INCLUDED');
ALTER TABLE "PayoutLine" ADD CONSTRAINT payout_line_nonnegative CHECK (amount >= 0 AND quantity >= 0);
ALTER TABLE "PayoutLine" ADD CONSTRAINT payout_line_recipient CHECK ("recipientType" <> 'VENDOR' OR "vendorId" IS NOT NULL);

-- Payables: one recipient only, consistent arithmetic, never overpaid.
ALTER TABLE "Payable" ADD CONSTRAINT payable_single_recipient CHECK (
  ("recipientType" = 'CANDIDATE' AND "candidateId" IS NOT NULL AND "vendorId" IS NULL) OR
  ("recipientType" = 'VENDOR' AND "vendorId" IS NOT NULL AND "candidateId" IS NULL));
ALTER TABLE "Payable" ADD CONSTRAINT payable_arithmetic CHECK (
  "finalPayable" = "grossAmount" + "adjustmentsTotal" - "deductionsTotal" - "advancesTotal"
  AND "pendingAmount" = "finalPayable" - "paidAmount");
ALTER TABLE "Payable" ADD CONSTRAINT payable_no_overpayment CHECK ("paidAmount" >= 0 AND "paidAmount" <= GREATEST("finalPayable", 0));
ALTER TABLE "Payable" ADD CONSTRAINT payable_totals_sign CHECK ("grossAmount" >= 0 AND "deductionsTotal" >= 0 AND "advancesTotal" >= 0);
CREATE TRIGGER payable_revision_append_only BEFORE UPDATE OR DELETE ON "PayableRevision" FOR EACH ROW EXECUTE FUNCTION tsb_append_only();
CREATE TRIGGER payable_no_delete BEFORE DELETE ON "Payable" FOR EACH ROW EXECUTE FUNCTION tsb_append_only();

-- Payment transactions: positive, single recipient, append-only.
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT txn_amount_positive CHECK (amount > 0);
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT txn_single_recipient CHECK (("candidateId" IS NULL) <> ("vendorId" IS NULL));
ALTER TABLE "PaymentTransaction" ADD CONSTRAINT txn_reference_not_blank CHECK ("transactionReference" IS NULL OR length(btrim("transactionReference")) > 0);
CREATE TRIGGER payment_txn_append_only BEFORE UPDATE OR DELETE ON "PaymentTransaction" FOR EACH ROW EXECUTE FUNCTION tsb_append_only();

ALTER TABLE "Adjustment" ADD CONSTRAINT adjustment_nonzero CHECK (amount <> 0);
ALTER TABLE "Adjustment" ADD CONSTRAINT adjustment_single_recipient CHECK (("candidateId" IS NULL) <> ("vendorId" IS NULL));
ALTER TABLE "Adjustment" ADD CONSTRAINT adjustment_maker_checker CHECK ("approvedById" IS NULL OR "approvedById" <> "createdById" OR "createdById" IS NULL);
CREATE TRIGGER adjustment_no_delete BEFORE DELETE ON "Adjustment" FOR EACH ROW EXECUTE FUNCTION tsb_append_only();

ALTER TABLE "PaymentBatchItem" ADD CONSTRAINT batch_item_positive CHECK (amount > 0);
CREATE UNIQUE INDEX batch_item_one_open ON "PaymentBatchItem" ("payableId") WHERE status = 'PLANNED';
ALTER TABLE "PaymentBatch" ADD CONSTRAINT batch_maker_checker CHECK ("approvedById" IS NULL OR "approvedById" <> "createdById");
ALTER TABLE "PaymentBatch" ADD CONSTRAINT batch_not_client CHECK ("recipientType" <> 'CLIENT');

-- ── Data: move existing project and assignment rates into rate cards (per approved hour) ──
INSERT INTO "RateCard" (id, code, "recipientType", unit, amount, currency, "projectId", "effectiveFrom", source, notes)
SELECT 'mig-' || r.k || '-' || p.id, tsb_next_code('rate'), r.k::"RecipientType", 'PER_APPROVED_HOUR', r.v, p.currency, p.id,
       COALESCE(p."startDate", DATE '2000-01-01'), 'migration', 'Created from the project''s default rate'
FROM "Project" p
CROSS JOIN LATERAL (VALUES ('CANDIDATE', p."candidateRate"), ('VENDOR', p."vendorRate"), ('CLIENT', p."clientBillingRate")) AS r(k, v);

INSERT INTO "RateCard" (id, code, "recipientType", unit, amount, currency, "projectId", "languageId", "workTypeId", "assignmentId", "effectiveFrom", source, notes)
SELECT 'mig-' || r.k || '-' || a.id, tsb_next_code('rate'), r.k::"RecipientType", 'PER_APPROVED_HOUR', r.v, p.currency, a."projectId", a."languageId", a."workTypeId", a.id,
       a."assignmentDate", 'migration', 'Created from the assignment''s rate override'
FROM "CandidateAssignment" a JOIN "Project" p ON p.id = a."projectId"
CROSS JOIN LATERAL (VALUES ('CANDIDATE', a."candidateRate"), ('VENDOR', a."vendorRate"), ('CLIENT', a."clientBillingRate")) AS r(k, v)
WHERE r.v IS NOT NULL;
