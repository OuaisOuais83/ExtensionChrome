-- Phase 4 (plan 04-09, decision R17): the fourth notification kind, send_pending.
--
-- Table rebuild because SQLite cannot alter a CHECK constraint: the new table is the one of
-- migration 0004 (same columns, types, defaults, constraints and foreign keys) with 'send_pending'
-- added to the kind list. Every row is copied as it is and the index keeps its name; no row is
-- changed. Nothing references this table, and the foreign keys are deferred for the copy.

PRAGMA defer_foreign_keys = true;

CREATE TABLE notification_new (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (
    kind IN ('message_received', 'contact_request', 'contact_confirmed', 'send_pending')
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
