-- PROJECT_START §5.6, plus:
--   sources.failed_at    when the current failure began (health, §5.8)
--   sources.retry_until  back-off after 429/503 (storage rule 7)
--   stories.search_for   outlets that allow home-page links only (Giants.com); stories.url keeps the article link as the key
-- migrate.ts creates schema_migrations itself.
CREATE TABLE IF NOT EXISTS sources (
  name TEXT PRIMARY KEY,
  body TEXT,
  hash TEXT,
  etag TEXT,
  last_modified TEXT,
  ok INTEGER NOT NULL DEFAULT 1,
  error TEXT,
  changed_at TEXT,
  failed_at TEXT,
  retry_until TEXT
);

CREATE TABLE IF NOT EXISTS clusters (
  id TEXT PRIMARY KEY,
  lead_story_id TEXT NOT NULL,
  topic TEXT NOT NULL,
  heat TEXT,
  outlet_count INTEGER NOT NULL,
  first_published_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS clusters_by_update ON clusters (updated_at DESC);

CREATE TABLE IF NOT EXISTS stories (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  title TEXT NOT NULL,
  outlet TEXT NOT NULL,
  published_at TEXT NOT NULL,
  first_seen_at TEXT NOT NULL,
  cluster_id TEXT NOT NULL REFERENCES clusters (id),
  player_ids TEXT NOT NULL DEFAULT '[]',
  video INTEGER NOT NULL DEFAULT 0,
  search_for TEXT
);
CREATE INDEX IF NOT EXISTS stories_by_time ON stories (published_at DESC);
CREATE INDEX IF NOT EXISTS stories_by_cluster ON stories (cluster_id);

CREATE VIRTUAL TABLE IF NOT EXISTS stories_fts USING fts5(title, story_id UNINDEXED);

CREATE TABLE IF NOT EXISTS roster_moves (
  id TEXT PRIMARY KEY,
  player_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  detail TEXT,
  seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS roster_moves_by_time ON roster_moves (seen_at DESC);

CREATE TABLE IF NOT EXISTS snapshot (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  body TEXT NOT NULL,
  etag TEXT NOT NULL,
  generated_at TEXT NOT NULL
);
