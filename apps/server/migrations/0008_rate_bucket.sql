-- Phase 4: the counter behind every cap (held requests now, sends and tool calls in 04-08).
--
-- One row per (key, window): fixed UTC windows (research assumption A9), one atomic statement per
-- admission (INSERT ... ON CONFLICT DO UPDATE ... WHERE count < limit RETURNING count). Keys carry
-- an internal user or grant id and a bucket name only, never a name, an e-mail or any content.
-- Windows older than two days are deleted by the hourly maintenance. Times are epoch milliseconds.

CREATE TABLE rate_bucket (
  key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL CHECK (count >= 0),
  PRIMARY KEY (key, window_start)
) STRICT;

CREATE INDEX rate_bucket_window ON rate_bucket(window_start);
