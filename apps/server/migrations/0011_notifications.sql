-- Phase 04.1 (plan 04.1-01): reminders in Claude and browser notifications, without e-mail.
--
-- Three additions, nothing else:
--   message.reminded_at  the anti-nag stamp of the count line shown in Claude (NULL = never
--                        signalled); the line is shown at most once per 24 hours per message
--   reminder_pref        one row per user, only when the user changed the default (default = on)
--   push_subscription    one browser per row, for the browser notification of a new message
--
-- No plaintext content column and no chosen name anywhere. A push subscription is personal data:
-- it is deleted on unsubscribe, on a 404 or 410 from the push service, by the hourly purge of
-- long-failing rows and with the account (ON DELETE CASCADE). Times are epoch milliseconds.

ALTER TABLE message ADD COLUMN reminded_at INTEGER;

CREATE TABLE reminder_pref (
  user_id TEXT PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  updated_at INTEGER NOT NULL,
  updated_via TEXT NOT NULL CHECK (updated_via IN ('claude', 'web'))
) STRICT;

CREATE TABLE push_subscription (
  id TEXT PRIMARY KEY CHECK (length(id) = 26 AND substr(id, 1, 4) = 'psh_'),
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE CHECK (
    length(endpoint) <= 1024 AND substr(endpoint, 1, 8) = 'https://'
  ),
  -- 65-byte uncompressed P-256 point and 16-byte secret, base64url without padding.
  p256dh TEXT NOT NULL CHECK (length(p256dh) = 87),
  auth TEXT NOT NULL CHECK (length(auth) = 22),
  service TEXT NOT NULL CHECK (service IN ('google', 'mozilla', 'apple', 'microsoft')),
  created_at INTEGER NOT NULL,
  -- PushSubscription.expirationTime, usually NULL.
  expires_at INTEGER,
  last_success_at INTEGER,
  last_failure_at INTEGER,
  failure_count INTEGER NOT NULL DEFAULT 0 CHECK (failure_count >= 0)
) STRICT;

CREATE INDEX push_subscription_user_idx ON push_subscription(user_id);
