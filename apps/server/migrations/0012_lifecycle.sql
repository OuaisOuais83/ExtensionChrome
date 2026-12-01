-- Phase 5 (plan 05-01): contact status time, silenced claims, purge and generation indexes; no
-- plaintext column, no name, no e-mail.
--
-- Numbered 0012: the plans of phase 5 said 0011, which the inserted phase 04.1 took
-- (0011_notifications) before phase 5 started.
--
--   contact.status_at                  epoch ms of the last status change (UI-SPEC D51). Nullable
--                                      because SQLite cannot add a NOT NULL column without a
--                                      default; every phase-5 status write sets it, and a row that
--                                      predates this migration (or is created by a confirmation)
--                                      carries created_at until its status changes.
--   contact_invitation.silenced_at     a claim by a blocked person, recorded but never shown to the
--                                      blocker (UI-SPEC D44 b). NULL for every other claim.
--   message_purge_idx                  the hourly erasure finds messages that still hold bytes.
--   message_generation_idx             the recall generation counts a sender's messages to one
--                                      recipient with one content hash (a resend after a recall).
--   contact_invitation_state_idx       the hourly run closes claims past their expiry.

ALTER TABLE contact ADD COLUMN status_at INTEGER;

UPDATE contact SET status_at = created_at WHERE status_at IS NULL;

ALTER TABLE contact_invitation ADD COLUMN silenced_at INTEGER;

CREATE INDEX message_purge_idx ON message(state, expires_at) WHERE ciphertext IS NOT NULL;

CREATE INDEX message_generation_idx
  ON message(sender_id, recipient_id, content_sha256, created_at);

CREATE INDEX contact_invitation_state_idx ON contact_invitation(state, expires_at);
