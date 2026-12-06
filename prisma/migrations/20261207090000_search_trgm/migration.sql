-- Global search uses case-insensitive substring matching (ILIKE '%q%') on names,
-- IDs and external IDs. Trigram GIN indexes make those lookups index-assisted at
-- scale. Declared in SQL only (Prisma's schema has no portable syntax for them);
-- see docs/SCHEMA.md "Indexes managed outside schema.prisma".
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "Candidate_fullName_trgm_idx" ON "Candidate" USING gin ("fullName" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Candidate_email_trgm_idx" ON "Candidate" USING gin ("email" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Vendor_name_trgm_idx" ON "Vendor" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Project_name_trgm_idx" ON "Project" USING gin ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "CandidateAssignment_externalCandidateId_trgm_idx" ON "CandidateAssignment" USING gin ("externalCandidateId" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "WorkRecord_taskRef_trgm_idx" ON "WorkRecord" USING gin ("taskRef" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Candidate_code_trgm_idx" ON "Candidate" USING gin ("code" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Vendor_code_trgm_idx" ON "Vendor" USING gin ("code" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "Project_code_trgm_idx" ON "Project" USING gin ("code" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "CandidateAssignment_code_trgm_idx" ON "CandidateAssignment" USING gin ("code" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "WorkRecord_code_trgm_idx" ON "WorkRecord" USING gin ("code" gin_trgm_ops);
