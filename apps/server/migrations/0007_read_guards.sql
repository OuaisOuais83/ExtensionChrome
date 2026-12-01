-- Phase 4: read taint and held sends; no plaintext column.
--
-- read_taint: one row per user. A user who has just been given the text of a received message
-- (open_message) is "tainted" until tainted_until; every send asked in that window is held. The
-- row slides forward on each read and is written BEFORE any content leaves the server.
--
-- pending_send: a send held for the human decision on the web. The payload (the six brief
-- fields) exists only as Vault ciphertext under the subject "pnd_" + id; ciphertext, wrap and
-- wrap_ref are set to NULL at decision or expiry. No grant id is stored (data minimisation).
-- Times are epoch milliseconds, like the earlier migrations.

CREATE TABLE read_taint (
  user_id TEXT PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  tainted_until INTEGER NOT NULL,
  set_at INTEGER NOT NULL,
  source_sender_id TEXT
) STRICT;

CREATE TABLE pending_send (
  id TEXT PRIMARY KEY CHECK (length(id) = 32 AND id NOT GLOB '*[^0-9a-f]*'),
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  recipient_contact_id TEXT NOT NULL,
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
  source_sender_id TEXT
) STRICT;

-- One open request per user, recipient and text: a model that asks twice gets the same request.
CREATE UNIQUE INDEX pending_send_dedupe
  ON pending_send(user_id, recipient_id, content_sha256) WHERE status = 'pending';

CREATE INDEX pending_send_user ON pending_send(user_id, status, created_at);
