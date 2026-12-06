-- Track when an email dispatcher claimed a notification, so stuck sends are
-- recovered by claim age (not creation age) and are never sent twice.
ALTER TABLE "Notification" ADD COLUMN "emailClaimedAt" TIMESTAMP(3);
