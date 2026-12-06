-- Rate cards stay append-only, except while an unused DRAFT project is being deleted
-- (the delete transaction sets tsb.allow_rate_delete; payout lines still block via FK).
CREATE OR REPLACE FUNCTION tsb_rate_no_delete() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('tsb.allow_rate_delete', true) = 'on'
     AND EXISTS (SELECT 1 FROM "Project" p WHERE p.id = OLD."projectId" AND p.status = 'DRAFT') THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'RateCard is append-only; retire the card instead of deleting it' USING ERRCODE = 'check_violation';
END $$;
DROP TRIGGER IF EXISTS rate_card_no_delete ON "RateCard";
CREATE TRIGGER rate_card_no_delete BEFORE DELETE ON "RateCard" FOR EACH ROW EXECUTE FUNCTION tsb_rate_no_delete();
