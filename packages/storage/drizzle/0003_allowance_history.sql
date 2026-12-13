CREATE TABLE codex_allowance_history (
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  observed_at TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL,
  remaining_percent REAL NOT NULL,
  resets_at TEXT NOT NULL,
  PRIMARY KEY (source_id, observed_at, duration_minutes)
) WITHOUT ROWID;
