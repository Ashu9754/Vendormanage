-- External candidate IDs are optional on assignments: the admin gives one when known.
-- Several assignments in a project may have none (NULLs never collide in the unique index);
-- the existing "not blank" check still rejects an empty string.
ALTER TABLE "CandidateAssignment" ALTER COLUMN "externalCandidateId" DROP NOT NULL;
