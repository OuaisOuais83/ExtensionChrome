-- Phase 8 (plan 08-01, decisions C3, C4): the thread of a reply; no plaintext column, no name, no
-- e-mail. Nullable columns, no table rebuild, no foreign key (a parent erased with its account
-- leaves a reply whose link reads as unavailable).
--
-- reply_to_id: the id of the message this message answers (NULL for a brief).
-- thread_id: the id of the root of the thread (NULL for a root message; a reply to a reply
-- carries the root's id, not its parent's).
-- pending_send.reply_to_id: the same link on a held reply, so that the confirmation page can name
-- the message it answers without opening anything.
-- Every existing row keeps NULL in all three columns: nothing is rewritten.

ALTER TABLE message ADD COLUMN reply_to_id TEXT
  CHECK (reply_to_id IS NULL OR (length(reply_to_id) = 26 AND substr(reply_to_id, 1, 4) = 'msg_'));

ALTER TABLE message ADD COLUMN thread_id TEXT
  CHECK (thread_id IS NULL OR (length(thread_id) = 26 AND substr(thread_id, 1, 4) = 'msg_'));

ALTER TABLE pending_send ADD COLUMN reply_to_id TEXT
  CHECK (reply_to_id IS NULL OR (length(reply_to_id) = 26 AND substr(reply_to_id, 1, 4) = 'msg_'));

CREATE INDEX message_thread_idx ON message(thread_id) WHERE thread_id IS NOT NULL;
