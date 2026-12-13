-- Presence protects this session-minute against a later, less complete scan.
-- A NULL original_partial means there was no previous minute row.
CREATE TABLE codex_token_corrections (
  session_id TEXT NOT NULL,
  instant TEXT NOT NULL,
  original_tokens INTEGER,
  original_partial INTEGER,
  PRIMARY KEY (instant, session_id)
) WITHOUT ROWID;
