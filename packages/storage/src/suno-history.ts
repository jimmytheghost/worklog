import type BetterSqlite3 from "better-sqlite3";

import { utcInstant } from "./allowance-history.js";
import type { SunoReading } from "./types.js";

function checkKey(key: string) {
  if (typeof key !== "string" || !/^[a-f0-9]{64}$/.test(key)) throw new RangeError("Invalid Suno history key");
}

function validDate(value: string) {
  return typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) &&
    utcInstant(value + "T00:00:00Z") !== undefined;
}

function count(value: number) {
  return Number.isSafeInteger(value) && value >= 0;
}

// Replaying a public projection may add a previously missing counter or a
// provider reset. It must never replace stronger evidence or publish a private row.
export function writeSuno(db: BetterSqlite3.Database, key: string, readings: readonly SunoReading[]) {
  checkKey(key);
  const insert = db.prepare(`
    INSERT INTO suno_credit_history
      (account_key, observed_at, remaining, allowance, monthly_used, resets_at, estimated_reset_date, shared)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_key, observed_at) DO UPDATE SET
      monthly_used = coalesce(monthly_used, excluded.monthly_used),
      resets_at = coalesce(resets_at, excluded.resets_at),
      estimated_reset_date = CASE WHEN coalesce(resets_at, excluded.resets_at) IS NULL
        THEN coalesce(estimated_reset_date, excluded.estimated_reset_date) END
    WHERE shared = excluded.shared AND remaining = excluded.remaining AND allowance IS excluded.allowance AND (
      (monthly_used IS NULL AND excluded.monthly_used IS NOT NULL) OR
      (resets_at IS NULL AND excluded.resets_at IS NOT NULL) OR
      (resets_at IS NULL AND estimated_reset_date IS NULL AND excluded.estimated_reset_date IS NOT NULL)
    )
  `);
  db.transaction(() => {
    for (const row of readings) {
      const { scope, remaining, allowance, monthlyUsed, estimatedResetDate, shared } = row;
      const observedAt = utcInstant(row.observedAt);
      const resetsAt = row.resetsAt === undefined ? undefined : utcInstant(row.resetsAt);
      if (!observedAt || !count(remaining) || typeof shared !== "boolean" ||
          (scope !== "monthly" && scope !== "balance") || (scope === "monthly") !== (allowance !== undefined) ||
          (allowance !== undefined && (!count(allowance) || !allowance || remaining > allowance)) ||
          (monthlyUsed !== undefined && !count(monthlyUsed)) ||
          (row.resetsAt !== undefined && (!resetsAt || resetsAt <= observedAt || scope !== "monthly")) ||
          (estimatedResetDate !== undefined && (!validDate(estimatedResetDate) || scope !== "monthly" || resetsAt))) {
        throw new RangeError("Invalid Suno observation");
      }
      insert.run(key, observedAt, remaining, allowance ?? null, monthlyUsed ?? null, resetsAt ?? null,
        estimatedResetDate ?? null, Number(shared));
    }
  })();
}

interface Row {
  observedAt: string;
  remaining: number;
  allowance: number | null;
  monthlyUsed: number | null;
  resetsAt: string | null;
  estimatedResetDate: string | null;
  shared: number;
}

function unchanged(a: Row, b: Row) {
  return a.remaining === b.remaining && a.allowance === b.allowance && a.monthlyUsed === b.monthlyUsed &&
    a.resetsAt === b.resetsAt && a.estimatedResetDate === b.estimatedResetDate;
}

// Keep every original locally. Only compact the shared projection, so late
// imports are replayable and neither changes nor private intervals disappear.
export function readSuno(db: BetterSqlite3.Database, key: string, sharedOnly: boolean): SunoReading[] {
  checkKey(key);
  const rows = db.prepare<[string], Row>(`
    SELECT observed_at AS observedAt, remaining, allowance, monthly_used AS monthlyUsed,
      resets_at AS resetsAt, estimated_reset_date AS estimatedResetDate, shared
    FROM suno_credit_history WHERE account_key = ? ORDER BY observed_at
  `).iterate(key);
  const result: SunoReading[] = [];
  let start: Row | undefined;
  for (const row of rows) {
    if (sharedOnly) {
      if (!row.shared) {
        start = undefined;
        continue;
      }
      if (start && unchanged(start, row) && Date.parse(row.observedAt) - Date.parse(start.observedAt) <= 15 * 60_000) {
        if (result.at(-1)?.observedAt !== start.observedAt) result.pop();
      } else start = row;
    }
    result.push({
      scope: row.allowance === null ? "balance" : "monthly",
      observedAt: row.observedAt, remaining: row.remaining, shared: Boolean(row.shared),
      ...(row.allowance === null ? {} : { allowance: row.allowance }),
      ...(row.monthlyUsed === null ? {} : { monthlyUsed: row.monthlyUsed }),
      ...(row.resetsAt === null ? {} : { resetsAt: row.resetsAt }),
      ...(row.estimatedResetDate === null ? {} : { estimatedResetDate: row.estimatedResetDate }),
    });
  }
  return result;
}

// Called only after the service verifies the identity of an isolated legacy connection.
export function rekeySunoHistory(db: BetterSqlite3.Database, from: string, to: string) {
  checkKey(from);
  checkKey(to);
  if (from === to) return;
  db.transaction(() => {
    const legacy = readSuno(db, from, false);
    if (!legacy.length) return;
    // Duplicate timestamps may differ in completeness after a partial import.
    // Fail closed on conflicting facts or sharing choices, preserving both sets.
    const conflict = db.prepare(`
      SELECT 1 FROM suno_credit_history a JOIN suno_credit_history b USING (observed_at)
      WHERE a.account_key = ? AND b.account_key = ? AND (
        a.shared <> b.shared OR a.remaining <> b.remaining OR a.allowance IS NOT b.allowance OR
        a.monthly_used <> b.monthly_used OR a.resets_at <> b.resets_at OR
        a.estimated_reset_date <> b.estimated_reset_date
      ) LIMIT 1
    `).get(from, to);
    if (conflict) throw new Error("Conflicting Suno observations");
    writeSuno(db, to, legacy);
    db.prepare("DELETE FROM suno_credit_history WHERE account_key = ?").run(from);
  })();
}
