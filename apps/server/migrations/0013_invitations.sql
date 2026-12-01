-- Phase 6 (plan 06-01): invitations that hold a sealed brief for someone who has no account yet.
-- The invited address exists only as a keyed HMAC and a masked hint; no clear address, raw link
-- token or raw code is ever stored. Times are epoch milliseconds, like the earlier migrations.
--
-- Numbered 0013: the plans of phase 6 said 0012, which phase 5 took (0012_lifecycle) after the
-- inserted phase 04.1 took 0011 (0011_notifications). The later pending_send rebuild of plan 06-09
-- is 0014 (the plans said 0013).
--
-- brief_invitation
--   id                 32 lowercase hexadecimal characters (random), never derived from a secret.
--   message_id         the pre-derived id of the message the brief becomes at the sender's
--                      confirmation (msg_ + 22). The held brief is sealed under it (content AAD and
--                      one kms wrap on this row, like a held send); the message row is inserted at
--                      the confirmation only. No foreign key: the message does not exist yet.
--   invitee_hmac       HMAC-SHA-256 (hex, 64) of the normalised invited address under a key derived
--                      from INVITATION_SECRET. NULLed at confirmation (decision P19).
--   invitee_hint       first character + '***@' + domain. Never the full local part.
--   token_hash         SHA-256 (hex, 64) of the 40-hex link token. The token is re-derivable only
--                      with INVITATION_SECRET and is never stored.
--   code_hash          SHA-256 (hex, 64) of the backup code, same rule.
--   state              the eight stored states of UI-SPEC D74. reported and sender_declined are
--                      stored apart from revoked (only the sender's own retire).
--   inert              1 for an invitation created for a suppressed address or past the per-invitee
--                      cap: it holds no ciphertext and can never be claimed (decision P6).
--   ciphertext, wrap_ref, wrap
--                      the sealed brief and its one key wrap; NULL once erased (every closing
--                      action sets them to NULL in its own batch, decision P9).
--   request_id         the phase-3 contact_invitation row born at the claim (decision P11).
--   claimed_by         the account that proved control of the address.

CREATE TABLE brief_invitation (
  id TEXT PRIMARY KEY CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
  sender_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  message_id TEXT NOT NULL UNIQUE CHECK (length(message_id) = 26 AND substr(message_id, 1, 4) = 'msg_'),
  invitee_hmac TEXT CHECK (invitee_hmac IS NULL OR length(invitee_hmac) = 64),
  invitee_hint TEXT CHECK (invitee_hint IS NULL OR length(invitee_hint) <= 260),
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  code_hash TEXT NOT NULL UNIQUE CHECK (length(code_hash) = 64),
  link_epoch INTEGER NOT NULL DEFAULT 0,
  state TEXT NOT NULL CHECK (
    state IN ('pending', 'claimed', 'confirmed', 'declined', 'reported', 'sender_declined',
              'revoked', 'expired')
  ),
  inert INTEGER NOT NULL DEFAULT 0 CHECK (inert IN (0, 1)),
  content_sha256 TEXT NOT NULL CHECK (length(content_sha256) = 64),
  size_chars INTEGER NOT NULL CHECK (size_chars > 0),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  canon_v INTEGER NOT NULL,
  ciphertext BLOB,
  wrap_ref TEXT,
  wrap BLOB,
  otp_sends INTEGER NOT NULL DEFAULT 0,
  request_id TEXT UNIQUE REFERENCES contact_invitation(id) ON DELETE SET NULL,
  claimed_by TEXT REFERENCES "user"("id") ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  claimed_at INTEGER,
  resolved_at INTEGER,
  erased_at INTEGER,
  CHECK (claimed_by IS NULL OR claimed_by <> sender_id)
) STRICT;

CREATE INDEX brief_invitation_sender_created ON brief_invitation(sender_id, created_at);

CREATE INDEX brief_invitation_invitee_created
  ON brief_invitation(invitee_hmac, created_at) WHERE invitee_hmac IS NOT NULL;

-- One open (pending or claimed) invitation per sender and invited address: the race backstop of
-- decision P20. A row whose hmac was NULLed at confirmation leaves the index (NULLs are distinct).
CREATE UNIQUE INDEX brief_invitation_open_pair
  ON brief_invitation(sender_id, invitee_hmac) WHERE state IN ('pending', 'claimed');

CREATE INDEX brief_invitation_state_expires ON brief_invitation(state, expires_at);

CREATE INDEX brief_invitation_created ON brief_invitation(created_at);

-- An address whose owner asked, after proving control of it, not to be invited again. Only the
-- HMAC is kept, until the person withdraws in writing.
CREATE TABLE invitation_suppression (
  invitee_hmac TEXT PRIMARY KEY CHECK (length(invitee_hmac) = 64),
  created_at INTEGER NOT NULL
) STRICT;

-- One report per invitation. No foreign key to brief_invitation: the 90-day record outlives the
-- 21-day purge of the invitation row. Holds an id, a sender and an enum, never a text.
CREATE TABLE invitation_report (
  invitation_id TEXT PRIMARY KEY CHECK (length(invitation_id) = 32),
  sender_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  reason TEXT NOT NULL CHECK (reason IN ('inconnu', 'spam', 'phishing', 'autre')),
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX invitation_report_sender ON invitation_report(sender_id, created_at);
