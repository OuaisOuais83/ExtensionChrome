-- Spike instrument: counts how often a probe image is fetched, by origin class only.
CREATE TABLE image_probe (
  probe_id TEXT PRIMARY KEY CHECK (length(probe_id) = 32),
  created_at INTEGER NOT NULL,
  hits_anthropic INTEGER NOT NULL DEFAULT 0,
  hits_other INTEGER NOT NULL DEFAULT 0,
  first_hit_at INTEGER,
  last_hit_at INTEGER
) STRICT;
