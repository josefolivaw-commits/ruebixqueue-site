-- Schema for the The First Operator high-score table (D1).
-- Apply with:  npx wrangler d1 execute ruebixqueue-scores --remote --file=./schema.sql

CREATE TABLE IF NOT EXISTS scores (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,          -- three characters, as the game stores them
  score      INTEGER NOT NULL,
  chapter    TEXT    NOT NULL,          -- CH1..CH4 or END
  ip_hash    TEXT,                      -- salted hash, for rate limiting only
  created_at INTEGER NOT NULL           -- unix seconds
);

-- The read the game makes on every load.
CREATE INDEX IF NOT EXISTS scores_rank ON scores (score DESC, created_at ASC);

-- The rate-limit lookup on submit.
CREATE INDEX IF NOT EXISTS scores_ip ON scores (ip_hash, created_at);
