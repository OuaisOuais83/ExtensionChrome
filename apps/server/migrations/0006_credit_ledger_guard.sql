-- Append-only guard of the credit ledger (plan 03-03, research Pattern 8).
-- Kept in its own file so it can be removed if the production D1 refuses triggers (research
-- A8: verified in local emulation only). The application rule stays the baseline protection:
-- no statement in the server code updates or deletes a ledger row (grep gate of plan 03-03).

CREATE TRIGGER credit_ledger_no_update
BEFORE UPDATE ON credit_ledger
BEGIN
  SELECT RAISE(ABORT, 'ledger_append_only');
END;

-- A row may be deleted only when its owner no longer exists (account erasure).
CREATE TRIGGER credit_ledger_no_delete
BEFORE DELETE ON credit_ledger
WHEN EXISTS (SELECT 1 FROM "user" WHERE "id" = OLD.user_id)
BEGIN
  SELECT RAISE(ABORT, 'ledger_append_only');
END;
