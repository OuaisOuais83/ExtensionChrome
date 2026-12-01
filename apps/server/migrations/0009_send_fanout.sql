-- Phase 4 (plan 04-08): distinct recipients per sender per UTC day.
--
-- One row per (sender, UTC day, recipient). `day` is the epoch milliseconds of the start of the UTC
-- day, like the windows of rate_bucket. A new recipient is admitted by one conditional INSERT
-- (below the cap), a recipient already present is always admitted. Rows older than two days are
-- deleted by the hourly maintenance together with the rate buckets. Identifiers are internal user
-- ids only: no e-mail, name or content.

CREATE TABLE send_fanout (
  sender TEXT NOT NULL,
  day INTEGER NOT NULL,
  recipient TEXT NOT NULL,
  PRIMARY KEY (sender, day, recipient)
) STRICT;
