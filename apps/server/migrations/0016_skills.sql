-- Phase 9 (plan 09-02, decision S8): sharing a skill. Four changes, none of which holds a plaintext
-- column, a skill name or an e-mail address: the text of a skill lives only inside the Vault-sealed
-- message and inside the sealed installed copy below.
--
--   1. skill_install: one row per skill a person installs from a received message. It keeps the
--      installed text as a sealed copy (ciphertext, wrap_ref, wrap), independent of the message
--      that carried it, because the message expires after 30 days and the installed text must not.
--      The sender never reads this table; the three dates removed_at, replaced_at, withdrawn_at
--      are what the hold, the page and the withdrawal notice read. No foreign key on message_id:
--      the install outlives the message it came from.
--   2. pending_send.canon_v: the canonical-form version (1 brief, 2 reply, 3 skill) of the payload
--      a held send holds, so a held skill opens as a skill only. NULL on every row written before
--      this migration (a brief, or a reply when reply_to_id is set, exactly as before).
--   3. notification: rebuilt to add the kind skill_withdrawn (the e-mail that tells a person the
--      sender withdrew a skill they had installed). SQLite cannot alter a CHECK constraint, so the
--      table is rebuilt as in 0010_notification_send_pending.sql: the new table is the one of 0010
--      (same columns, types, defaults, constraints, foreign keys) with the kind list extended;
--      every row is copied as it is; the foreign keys of the table itself are deferred for the copy
--      (PRAGMA foreign_keys cannot be switched off in a D1 migration); the index keeps its name
--      and definition and the two automatic indexes (the TEXT primary key and UNIQUE (kind,
--      ref_id)) come back with the table. Nothing references this table. No migration between
--      0010 and this one touched it (a test proves it), and the rebuild is applied to a populated
--      scratch copy in phase9-interfaces.test.ts to prove rows, indexes, UNIQUE, foreign keys and
--      STRICT survive.
--   4. message_skill_idx: the partial index of skill messages (canon_v = 3), read by the contact
--      and hold lookups of the phase.

PRAGMA defer_foreign_keys = true;

CREATE TABLE skill_install (
  id TEXT PRIMARY KEY CHECK (length(id) = 25 AND substr(id, 1, 3) = 'sk_'),
  -- The recipient who installed the skill; the install goes with the account.
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  -- The sender; NULL once their account is erased (the installed copy stays with its recipient).
  sender_id TEXT REFERENCES "user"("id") ON DELETE SET NULL,
  -- One install per message.
  message_id TEXT NOT NULL UNIQUE CHECK (length(message_id) = 26 AND substr(message_id, 1, 4) = 'msg_'),
  content_sha256 TEXT NOT NULL CHECK (length(content_sha256) = 64),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  -- The sealed installed copy: the three are all present or all NULL (NULL once purged).
  ciphertext BLOB,
  wrap_ref TEXT,
  wrap BLOB,
  installed_at INTEGER NOT NULL,
  -- The person marked the skill as removed from their Claude.
  removed_at INTEGER,
  -- A newer version of the same skill from the same sender was installed.
  replaced_at INTEGER,
  -- The sender withdrew the message after it was installed.
  withdrawn_at INTEGER,
  purged_at INTEGER,
  CHECK (
    (ciphertext IS NULL) = (wrap_ref IS NULL) AND (wrap_ref IS NULL) = (wrap IS NULL)
  ),
  CHECK (removed_at IS NULL OR replaced_at IS NULL)
) STRICT;

CREATE INDEX skill_install_active ON skill_install(user_id)
  WHERE removed_at IS NULL AND replaced_at IS NULL;

CREATE INDEX skill_install_sender ON skill_install(user_id, sender_id);

ALTER TABLE pending_send ADD COLUMN canon_v INTEGER
  CHECK (canon_v IS NULL OR canon_v IN (1, 2, 3));

CREATE TABLE notification_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (
    kind IN ('message_received', 'contact_request', 'contact_confirmed', 'send_pending', 'skill_withdrawn')
  ),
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

INSERT INTO notification_new
  (id, kind, ref_id, user_id, actor_id, state, attempts, created_at, sent_at, error_class)
SELECT id, kind, ref_id, user_id, actor_id, state, attempts, created_at, sent_at, error_class
  FROM notification;

DROP TABLE notification;

ALTER TABLE notification_new RENAME TO notification;

CREATE INDEX notification_pair_idx ON notification(user_id, actor_id, created_at);

CREATE INDEX message_skill_idx ON message(recipient_id, sender_id) WHERE canon_v = 3;
