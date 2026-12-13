import type { CodexAccountUsageSnapshot } from "@agent-dashboard/domain";
import type BetterSqlite3 from "better-sqlite3";

interface AllowanceWindow {
  durationMinutes: number;
  remainingPercent: number;
  resetsAt: string;
}

interface AllowanceObservation {
  observedAt: string;
  windows: AllowanceWindow[];
}

function utcInstant(value: string | null): string | undefined {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return;
  const instant = Date.parse(value);
  if (!Number.isFinite(instant)) return;
  const iso = new Date(instant).toISOString();
  if (iso === value || iso.replace(".000Z", "Z") === value) return iso;
}

// Called only for a successful account sync. Evaluate resets at observation time:
// an expired sample stays valid history but can never supply the live gauge.
export function recordAllowance(
  db: BetterSqlite3.Database,
  sourceId: string,
  snapshot: CodexAccountUsageSnapshot,
): void {
  const observedAt = utcInstant(snapshot.observedAt);
  if (!observedAt || !Array.isArray(snapshot.rateLimits)) return;
  const buckets = snapshot.rateLimits.filter(bucket => bucket?.limitId === "codex");
  const bucket = buckets[0];
  if (!bucket || buckets.length !== 1) return;

  const windows: AllowanceWindow[] = [];
  for (const window of [bucket.primary, bucket.secondary]) {
    if (!window) continue;
    const { windowDurationMinutes: durationMinutes, usedPercent } = window;
    const resetsAt = utcInstant(window.resetsAt);
    if (!durationMinutes || !Number.isSafeInteger(durationMinutes) || durationMinutes <= 0
      || !Number.isFinite(usedPercent) || usedPercent < 0 || usedPercent > 100
      || !resetsAt || resetsAt <= observedAt) continue;
    // A duration identifies one series. Overlapping values would be ambiguous.
    if (windows.some(other => other.durationMinutes === durationMinutes)) return;
    windows.push({ durationMinutes, remainingPercent: 100 - usedPercent, resetsAt });
  }
  if (!windows.length) return;
  const insert = db.prepare(`
    INSERT INTO codex_allowance_history(source_id, observed_at, duration_minutes, remaining_percent, resets_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(source_id, observed_at, duration_minutes) DO NOTHING
  `);
  db.transaction(() => {
    for (const window of windows) {
      insert.run(sourceId, observedAt, window.durationMinutes, window.remainingPercent, window.resetsAt);
    }
  })();
}

export function readAllowance(db: BetterSqlite3.Database, sourceId: string): AllowanceObservation[] {
  const rows = db.prepare<[string], AllowanceWindow & { observedAt: string }>(`
    SELECT observed_at AS observedAt, duration_minutes AS durationMinutes,
      remaining_percent AS remainingPercent, resets_at AS resetsAt
    FROM codex_allowance_history WHERE source_id = ?
    ORDER BY observed_at, duration_minutes
  `).iterate(sourceId);
  const samples: AllowanceObservation[] = [];
  for (const { observedAt, durationMinutes, remainingPercent, resetsAt } of rows) {
    let sample = samples.at(-1);
    if (sample?.observedAt !== observedAt) {
      sample = { observedAt, windows: [] };
      samples.push(sample);
    }
    sample.windows.push({ durationMinutes, remainingPercent, resetsAt });
  }
  return samples;
}
