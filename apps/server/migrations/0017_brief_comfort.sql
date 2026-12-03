-- Phase 10 (plan 10-02, decisions G9, G13, G16, G18, G20, G28): the storage of the brief comforts
-- (versions, send lists, action tracking, read once, templates). No column holds a brief, a title,
-- an action, a member address or a template wording: the text lives only inside the Vault-sealed
-- message and held request. The one clear-text label is send_list.name, the owner's own name for
-- their list (G13), stored like a contact's chosen name, shown only to its owner and never in a
-- log, an e-mail, a tool answer or a recipient's page. Everything else is a closed flag, an
-- identifier, a counter or a date.
--
--   1. send_list and send_list_member: named lists of the owner's contacts. The member references
--      contact(id) (a contact row of the owner, UNIQUE since 0004), so a contact that is deleted
--      leaves every list with it and a deleted account takes its lists; a contact that is only
--      blocked or removed stays a member and is excluded at send time (F4).
--   2. message gains ten columns, none with a foreign key: version_of, version_no, superseded_at
--      (a version chain, G9), read_once (G18), template (G1), list_send_id (the id of the held
--      request that fanned out to a list, G17), action_count, actions_done (a bitmask),
--      progress_shared_at, progress_updated_at (G20). The three that must exist on every row carry
--      a default (read_once, action_count, actions_done), so every message written before this
--      migration keeps the behaviour it had.
--   3. message_version_idx: the partial index the latest-open-version predicate reads (G10).
--   4. pending_send rebuilt, on the pattern of 0014. SQLite cannot relax a CHECK, and two CHECKs
--      of the live table forbid what this phase holds: canon_v IN (1, 2, 3) (0016) refuses a brief
--      with actions (canon_v 4), and the exactly-one-of recipient / invitee CHECK (0014) refuses a
--      held send to a list. The new table is the one of 0016 as built (the 0014 table, plus
--      reply_to_id of 0015 and canon_v of 0016, every column, type, constraint and foreign key
--      kept) with canon_v IN (1, 2, 3, 4), the new columns list_id, supersedes_id, read_once and
--      template, and the CHECK that exactly one of recipient_id, invitee_hmac and list_id is set
--      (the contact id still travels with the recipient). Every row is copied as it is; the three
--      indexes of 0014 are recreated under their names and pending_send_list_dedupe is added (one
--      open request per user, list and text, the pending_send_dedupe pattern; a partial UNIQUE
--      index treats NULLs as distinct, so the list rows need their own). Nothing references this
--      table (proved in plans 06-01 and 10-02), and the foreign keys of the table itself are
--      deferred for the copy (PRAGMA foreign_keys cannot be switched off in a D1 migration), the
--      pattern of 0010, 0014 and 0016. The rebuild is replayed on a populated scratch copy in
--      phase10-interfaces.test.ts to prove rows, indexes, foreign keys and STRICT survive.
--
-- Plan 10-09 (W4) adds two columns to the rebuilt table before it ever reaches production (0017 is
-- local until the phase ships): sent_count and not_sent_count, the counts of a confirmed list send, so
-- that the reloaded result can say how many members received nothing without keeping any member.
--
-- No notification kind is added (G35), so notification is not rebuilt.

PRAGMA defer_foreign_keys = true;

CREATE TABLE send_list (
  id TEXT PRIMARY KEY CHECK (length(id) = 25 AND substr(id, 1, 3) = 'ls_'),
  -- The owner; a list goes with the account.
  owner_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  -- The owner's own label (1 to 60 characters, one line): the only clear-text column of the phase.
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  -- The name as compared: NFC, lower-case, spaces collapsed. Two lists of one owner never share it.
  name_key TEXT NOT NULL CHECK (length(name_key) >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (owner_id, name_key)
) STRICT;

CREATE TABLE send_list_member (
  list_id TEXT NOT NULL REFERENCES send_list(id) ON DELETE CASCADE,
  -- A contact row of the list's owner (never a user id: the list is a set of the owner's contacts).
  contact_id TEXT NOT NULL REFERENCES contact(id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (list_id, contact_id)
) STRICT;

-- The cascade from a deleted contact row reads this side of the key.
CREATE INDEX send_list_member_contact_idx ON send_list_member(contact_id);

ALTER TABLE message ADD COLUMN version_of TEXT
  CHECK (version_of IS NULL OR (length(version_of) = 26 AND substr(version_of, 1, 4) = 'msg_'));

ALTER TABLE message ADD COLUMN version_no INTEGER
  CHECK (version_no IS NULL OR version_no >= 2);

ALTER TABLE message ADD COLUMN superseded_at INTEGER;

ALTER TABLE message ADD COLUMN read_once INTEGER NOT NULL DEFAULT 0
  CHECK (read_once IN (0, 1));

ALTER TABLE message ADD COLUMN template TEXT
  CHECK (template IS NULL OR template IN ('passation', 'freelance', 'integration'));

ALTER TABLE message ADD COLUMN list_send_id TEXT
  CHECK (list_send_id IS NULL OR (length(list_send_id) = 32 AND list_send_id NOT GLOB '*[^0-9a-f]*'));

ALTER TABLE message ADD COLUMN action_count INTEGER NOT NULL DEFAULT 0
  CHECK (action_count BETWEEN 0 AND 10);

ALTER TABLE message ADD COLUMN actions_done INTEGER NOT NULL DEFAULT 0
  CHECK (actions_done >= 0);

ALTER TABLE message ADD COLUMN progress_shared_at INTEGER;

ALTER TABLE message ADD COLUMN progress_updated_at INTEGER;

CREATE INDEX message_version_idx ON message(version_of) WHERE version_of IS NOT NULL;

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
  reply_to_id TEXT
    CHECK (reply_to_id IS NULL OR (length(reply_to_id) = 26 AND substr(reply_to_id, 1, 4) = 'msg_')),
  canon_v INTEGER CHECK (canon_v IS NULL OR canon_v IN (1, 2, 3, 4)),
  -- The list a held list send targets: set when neither a recipient nor an invitee is.
  list_id TEXT CHECK (list_id IS NULL OR (length(list_id) = 25 AND substr(list_id, 1, 3) = 'ls_')),
  -- The previous version a held new version replaces.
  supersedes_id TEXT
    CHECK (supersedes_id IS NULL OR (length(supersedes_id) = 26 AND substr(supersedes_id, 1, 4) = 'msg_')),
  read_once INTEGER NOT NULL DEFAULT 0 CHECK (read_once IN (0, 1)),
  template TEXT CHECK (template IS NULL OR template IN ('passation', 'freelance', 'integration')),
  -- The outcome of a confirmed list send (plan 10-09, W4): how many members got a message and how many
  -- did not. Counts only: no member, no address, no list name. NULL until the fan-out has ended.
  sent_count INTEGER CHECK (sent_count IS NULL OR sent_count >= 0),
  not_sent_count INTEGER CHECK (not_sent_count IS NULL OR not_sent_count >= 0),
  CHECK (((recipient_id IS NOT NULL) + (invitee_hmac IS NOT NULL) + (list_id IS NOT NULL)) = 1),
  CHECK ((recipient_id IS NULL) = (recipient_contact_id IS NULL))
) STRICT;

INSERT INTO pending_send_v2
  (id, user_id, recipient_id, recipient_contact_id, content_sha256, size_chars, idem_key,
   ciphertext, wrap_ref, wrap, created_at, expires_at, status, decided_at, message_id,
   source_sender_id, invitee_hmac, reply_to_id, canon_v)
SELECT id, user_id, recipient_id, recipient_contact_id, content_sha256, size_chars, idem_key,
       ciphertext, wrap_ref, wrap, created_at, expires_at, status, decided_at, message_id,
       source_sender_id, invitee_hmac, reply_to_id, canon_v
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

-- The same for a held list send: one open request per user, list and text.
CREATE UNIQUE INDEX pending_send_list_dedupe
  ON pending_send(user_id, list_id, content_sha256)
  WHERE status = 'pending' AND list_id IS NOT NULL;
