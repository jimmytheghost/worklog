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

export function utcInstant(value: string | null): string | undefined {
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
  previousObservedAt?: string,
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
    INSERT INTO codex_allowance_history(source_id, observed_at, duration_minutes, remaining_percent, resets_at, through_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(source_id, observed_at, duration_minutes) DO NOTHING
  `);
  db.transaction(() => {
    // Keep both real endpoint readings. Split before the chart's 35-minute
    // disconnect threshold. Never compact old rows or bridge an account switch.
    if (previousObservedAt && previousObservedAt < observedAt) {
      const prior = db.prepare<[string, string], AllowanceWindow & { start: string; end: string | null }>(`
        SELECT observed_at AS start, through_at AS end, duration_minutes AS durationMinutes,
          remaining_percent AS remainingPercent, resets_at AS resetsAt
        FROM codex_allowance_history WHERE source_id = ?
          AND observed_at = (SELECT MAX(observed_at) FROM codex_allowance_history WHERE source_id = ?)
      `).all(sourceId, sourceId);
      const start = prior[0]?.start;
      if (start && Date.parse(observedAt) - Date.parse(start) < 35 * 60_000
        && prior.length === windows.length && prior.every(row =>
          row.end === previousObservedAt && windows.some(window =>
            row.durationMinutes === window.durationMinutes && row.remainingPercent === window.remainingPercent
            && row.resetsAt === window.resetsAt))) {
        db.prepare("UPDATE codex_allowance_history SET through_at = ? WHERE source_id = ? AND observed_at = ?")
          .run(observedAt, sourceId, start);
        return;
      }
    }
    for (const window of windows) {
      insert.run(sourceId, observedAt, window.durationMinutes, window.remainingPercent, window.resetsAt, observedAt);
    }
  })();
}

export function readAllowance(db: BetterSqlite3.Database, sourceId: string): AllowanceObservation[] {
  const rows = db.prepare<{ sourceId: string }, AllowanceWindow & { observedAt: string }>(`
    SELECT observed_at AS observedAt, duration_minutes AS durationMinutes,
      remaining_percent AS remainingPercent, resets_at AS resetsAt
    FROM codex_allowance_history WHERE source_id = @sourceId
    UNION ALL
    SELECT through_at, duration_minutes, remaining_percent, resets_at
    FROM codex_allowance_history WHERE source_id = @sourceId AND through_at > observed_at
    ORDER BY observedAt, durationMinutes
  `).iterate({ sourceId });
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
