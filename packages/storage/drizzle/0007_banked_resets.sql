-- Private account evidence. NULL means the provider supplied no usable count.
CREATE TABLE codex_banked_reset_history (
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  observed_at TEXT NOT NULL,
  through_at TEXT NOT NULL CHECK (through_at >= observed_at),
  available_count INTEGER CHECK (available_count IS NULL OR
    (typeof(available_count) = 'integer' AND available_count BETWEEN 0 AND 9007199254740991)),
  previous_start TEXT CHECK (previous_start < observed_at),
  -- Only for a user-confirmed allowance reading between recovered snapshots.
  confirmed_at TEXT CHECK (confirmed_at IS NULL OR
    (previous_start IS NOT NULL AND previous_start < confirmed_at AND confirmed_at <= observed_at)),
  PRIMARY KEY (source_id, observed_at)
) WITHOUT ROWID;
--> statement-breakpoint
-- Seed the last real reading so the first refresh after upgrading can see a drop.
INSERT INTO codex_banked_reset_history (source_id, observed_at, through_at, available_count)
SELECT source_id, strftime('%Y-%m-%dT%H:%M:%fZ', observed_at), strftime('%Y-%m-%dT%H:%M:%fZ', observed_at),
  CASE WHEN json_valid(payload_json) THEN
    CASE WHEN json_type(payload_json, '$.bankedResetCount') = 'integer'
      AND json_extract(payload_json, '$.bankedResetCount') BETWEEN 0 AND 9007199254740991
      THEN json_extract(payload_json, '$.bankedResetCount') END
  END
FROM codex_account_state WHERE strftime('%Y-%m-%dT%H:%M:%fZ', observed_at) IS NOT NULL;
