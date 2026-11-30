-- Credit ledger (plan 03-03, CRED-01). Append-only: phase 3 writes only kind 'send' with delta -1,
-- one row per created message (ref_id = the message id), in the same D1 batch as the message.
-- Nothing is ever blocked for lack of balance: the counter is visible, payment is milestone 2.
--
-- No foreign key to "user" on purpose: deleting an account must neither be blocked by nor cascade
-- into the ledger. The orphan rows are removed afterwards by the account erasure (the guard in
-- 0006 allows a delete once the owning user row is gone).
-- UNIQUE (kind, ref_id) makes the ledger insert idempotent: a repeated send adds nothing.

CREATE TABLE credit_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('send', 'grant', 'purchase', 'refund', 'adjustment')),
  delta INTEGER NOT NULL CHECK (delta <> 0),
  ref_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (kind, ref_id)
) STRICT;

CREATE INDEX credit_ledger_user_kind_idx ON credit_ledger(user_id, kind);
