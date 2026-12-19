-- The private key is a digest. No provider identifiers or account payloads.
-- A NULL allowance denotes a combined balance, never a monthly percentage.
CREATE TABLE suno_credit_history (
  account_key TEXT NOT NULL CHECK (length(account_key) = 64 AND account_key NOT GLOB '*[^a-f0-9]*'),
  observed_at TEXT NOT NULL,
  remaining INTEGER NOT NULL CHECK (remaining >= 0),
  allowance INTEGER CHECK (allowance > 0 AND remaining <= allowance),
  monthly_used INTEGER CHECK (monthly_used >= 0),
  resets_at TEXT CHECK (allowance IS NOT NULL AND resets_at > observed_at OR resets_at IS NULL),
  estimated_reset_date TEXT CHECK (allowance IS NOT NULL AND resets_at IS NULL OR estimated_reset_date IS NULL),
  shared INTEGER NOT NULL CHECK (shared IN (0, 1)),
  PRIMARY KEY (account_key, observed_at)
) WITHOUT ROWID;
