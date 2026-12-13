CREATE TABLE codex_thread_baselines (
  session_id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  tokens INTEGER,
  repository_id TEXT,
  repository_conflict INTEGER NOT NULL
) WITHOUT ROWID;
--> statement-breakpoint
CREATE TABLE codex_thread_deltas (
  observed_at TEXT NOT NULL,
  session_id TEXT NOT NULL,
  previous_at TEXT NOT NULL,
  tokens INTEGER NOT NULL CHECK (tokens > 0),
  role TEXT NOT NULL,
  PRIMARY KEY (observed_at, session_id)
) WITHOUT ROWID;
--> statement-breakpoint
ALTER TABLE codex_allowance_history ADD COLUMN through_at TEXT;
