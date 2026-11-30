-- Tables of phase 3 (plan 03-01): contacts by invitation, messages, their wrapped keys and the
-- notification outbox. Times are epoch milliseconds, like the earlier migrations. Identifiers
-- carry a prefix and 22 base64url characters (inv_, ct_, msg_).
--
-- No column holds a brief, a title, a name chosen by a third party or an e-mail address: the
-- brief lives only in message.ciphertext (AES-256-GCM, a fresh key per message, plan 03-01).
-- message_key.kind has no closed list on purpose: grant and device wraps arrive later as rows,
-- not migrations. The message states of phases 4 and 5 are already allowed.

CREATE TABLE contact_invitation (
  id TEXT PRIMARY KEY CHECK (length(id) = 26 AND substr(id, 1, 4) = 'inv_'),
  inviter_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  state TEXT NOT NULL CHECK (
    state IN ('open', 'claimed', 'confirmed', 'declined', 'rejected', 'revoked', 'expired')
  ),
  invitee_id TEXT REFERENCES "user"("id") ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  displayed_at INTEGER,
  claimed_at INTEGER,
  resolved_at INTEGER,
  CHECK (invitee_id IS NULL OR inviter_id <> invitee_id)
) STRICT;

CREATE INDEX contact_invitation_inviter_idx ON contact_invitation(inviter_id, created_at);

CREATE TABLE contact (
  id TEXT NOT NULL UNIQUE CHECK (length(id) = 25 AND substr(id, 1, 3) = 'ct_'),
  owner_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  contact_user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('active', 'blocked', 'removed')),
  invitation_id TEXT REFERENCES contact_invitation(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, contact_user_id),
  CHECK (owner_id <> contact_user_id)
) STRICT;

CREATE TABLE message (
  id TEXT PRIMARY KEY CHECK (length(id) = 26 AND substr(id, 1, 4) = 'msg_'),
  sender_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  idem_key TEXT NOT NULL,
  state TEXT NOT NULL CHECK (
    state IN ('delivered', 'accepted', 'refused', 'read', 'recalled', 'expired')
  ),
  content_sha256 TEXT NOT NULL CHECK (length(content_sha256) = 64),
  size_chars INTEGER NOT NULL CHECK (size_chars > 0),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  canon_v INTEGER NOT NULL,
  -- NULL once purged (phase 5).
  ciphertext BLOB,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  accepted_at INTEGER,
  refused_at INTEGER,
  read_at INTEGER,
  recalled_at INTEGER,
  purged_at INTEGER,
  accepted_via TEXT CHECK (accepted_via IN ('web')),
  CHECK (sender_id <> recipient_id),
  UNIQUE (sender_id, idem_key)
) STRICT;

CREATE INDEX message_recipient_idx ON message(recipient_id, created_at);
CREATE INDEX message_sender_idx ON message(sender_id, created_at);

CREATE TABLE message_key (
  message_id TEXT NOT NULL REFERENCES message(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (length(kind) BETWEEN 1 AND 16),
  key_ref TEXT NOT NULL CHECK (length(key_ref) BETWEEN 1 AND 16),
  wrapped BLOB NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, kind, key_ref)
) STRICT;

CREATE INDEX message_key_ref_idx ON message_key(kind, key_ref);

-- The recipient's e-mail address is read from "user" when the mail is sent, never copied here.
CREATE TABLE notification (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('message_received', 'contact_request', 'contact_confirmed')),
  ref_id TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  actor_id TEXT REFERENCES "user"("id") ON DELETE SET NULL,
  state TEXT NOT NULL CHECK (state IN ('pending', 'sending', 'sent', 'failed', 'suppressed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  sent_at INTEGER,
  error_class TEXT,
  UNIQUE (kind, ref_id)
) STRICT;

CREATE INDEX notification_pair_idx ON notification(user_id, actor_id, created_at);
