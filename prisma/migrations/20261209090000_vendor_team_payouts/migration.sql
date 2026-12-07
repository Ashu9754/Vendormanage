-- Vendor team payouts: TSB pays the vendor for its candidates' work; the vendor sets what it
-- pays each candidate (teamRate) and records those payments (TeamPayment).
ALTER TABLE "CandidateAssignment" ADD COLUMN "teamRate" DECIMAL(12,2), ADD COLUMN "teamRateUpdatedAt" TIMESTAMP(3);
ALTER TABLE "CandidateAssignment" ADD CONSTRAINT "CandidateAssignment_teamRate_check" CHECK ("teamRate" IS NULL OR "teamRate" >= 0);
ALTER TABLE "WorkRecord" ADD COLUMN "teamPayout" DECIMAL(14,2) NOT NULL DEFAULT 0;

CREATE TABLE "TeamPayment" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'INR',
    "paidOn" DATE NOT NULL,
    "method" TEXT,
    "reference" TEXT,
    "note" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    CONSTRAINT "TeamPayment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TeamPayment_amount_check" CHECK ("amount" > 0)
);
CREATE INDEX "TeamPayment_vendorId_paidOn_idx" ON "TeamPayment"("vendorId", "paidOn");
CREATE INDEX "TeamPayment_candidateId_idx" ON "TeamPayment"("candidateId");
ALTER TABLE "TeamPayment" ADD CONSTRAINT "TeamPayment_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TeamPayment" ADD CONSTRAINT "TeamPayment_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Candidate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TeamPayment" ADD CONSTRAINT "TeamPayment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
