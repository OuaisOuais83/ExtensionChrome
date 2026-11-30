-- D1 mirror of the OAuth grants held in OAUTH_KV (plan 02-07). KV is eventually consistent and
-- cannot say when a Claude was last seen; D1 is strongly consistent, so a revocation written here
-- stops /mcp and the refresh at once, before KV propagates. The label of a grant (application
-- name, surface) stays in the KV grant metadata, its single source: this table holds only what
-- KV cannot give. Times are epoch milliseconds, like image_probe. No token, no e-mail, no name.
CREATE TABLE connector_grant (
  grant_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  revoked_at INTEGER
) STRICT;

CREATE INDEX connector_grant_user_idx ON connector_grant(user_id);
