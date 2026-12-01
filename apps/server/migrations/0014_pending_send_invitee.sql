-- Phase 6 (plan 06-09, decisions P4, P15): a held send may target an invitation. The invited
-- address exists only inside the Vault-sealed payload and, beside it, as the keyed HMAC
-- (invitee_hmac); no plaintext column holds it.
--
-- Numbered 0014: the plan said 0013, which 0013_invitations (plan 06-01) took.
--
-- Table rebuild because SQLite cannot relax a NOT NULL: the new table is the one of migration 0007
-- (same columns, types, constraints and foreign keys) except that recipient_id and
-- recipient_contact_id become nullable, plus invitee_hmac and two checks: exactly one of
-- recipient_id and invitee_hmac is set, and the contact id travels with the recipient. Every row is
-- copied as it is; both indexes of 0007 are recreated under their names and the invitation dedupe
-- index is added. Nothing references this table (proved in plan 06-01), and the foreign keys of the
-- table itself are deferred for the copy, the pattern of 0010_notification_send_pending.sql
-- (PRAGMA foreign_keys cannot be switched off in a D1 migration). The migration applies the same
-- way on a database at 0012 (production: 0013 and this one run together at deploy) and at 0013.

PRAGMA defer_foreign_keys = true;

CREATE TABLE pending_send_v2 (
  id TEXT PRIMARY KEY CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  recipient_id TEXT REFERENCES "user"("id") ON DELETE CASCADE,
  recipient_contact_id TEXT,
  content_sha256 TEXT NOT NULL CHECK (length(content_sha256) = 64),
  size_chars INTEGER NOT NULL CHECK (size_chars > 0),
  idem_key TEXT,
  -- NULL once the request is decided or expired.
  ciphertext BLOB,
  wrap_ref TEXT,
  wrap BLOB,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'refused', 'expired')),
  decided_at INTEGER,
  message_id TEXT,
  source_sender_id TEXT,
  invitee_hmac TEXT CHECK (invitee_hmac IS NULL OR length(invitee_hmac) = 64),
  CHECK ((recipient_id IS NULL) <> (invitee_hmac IS NULL)),
  CHECK ((recipient_id IS NULL) = (recipient_contact_id IS NULL))
) STRICT;

INSERT INTO pending_send_v2
  (id, user_id, recipient_id, recipient_contact_id, content_sha256, size_chars, idem_key,
   ciphertext, wrap_ref, wrap, created_at, expires_at, status, decided_at, message_id,
   source_sender_id)
SELECT id, user_id, recipient_id, recipient_contact_id, content_sha256, size_chars, idem_key,
       ciphertext, wrap_ref, wrap, created_at, expires_at, status, decided_at, message_id,
       source_sender_id
  FROM pending_send;

DROP TABLE pending_send;

ALTER TABLE pending_send_v2 RENAME TO pending_send;

-- One open request per user, recipient and text: a model that asks twice gets the same request.
CREATE UNIQUE INDEX pending_send_dedupe
  ON pending_send(user_id, recipient_id, content_sha256) WHERE status = 'pending';

CREATE INDEX pending_send_user ON pending_send(user_id, status, created_at);

-- The same for a held invitation: one open request per user, invited address and text.
CREATE UNIQUE INDEX pending_send_invite_dedupe
  ON pending_send(user_id, invitee_hmac, content_sha256)
  WHERE status = 'pending' AND invitee_hmac IS NOT NULL;
