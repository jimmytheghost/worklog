import { localDateForInstant } from "@agent-dashboard/domain";
import type BetterSqlite3 from "better-sqlite3";

// Longer periods can include sleep, interrupted collection or a missing scan.
const MAX_INTERVAL_MS = 15 * 60_000;
const adapterName = "codex-thread-counters";

export interface ThreadReading {
  sessionId: string;
  startedAt: string;
  tokens?: number;
  role: "primary" | "subagent" | "unknown";
  repositoryId?: string;
  repositoryConflict?: boolean;
  repositoryUnresolved?: boolean;
  latestMinute?: string;
}

type Baseline = {
  sessionId: string;
  startedAt: string;
  tokens: number | null;
  repositoryId: string | null;
  conflict: number;
};

type Delta = {
  sessionId: string;
  previousAt: string;
  observedAt: string;
  tokens: number;
  role: ThreadReading["role"];
};

// Each complete index scan has one observation timestamp. Advancing the cursor
// rather than rewriting every unchanged counter keeps idle syncs constant-size.
export function recordThreadScan(
  db: BetterSqlite3.Database,
  sourceId: string,
  observedAt: string,
  readings: readonly ThreadReading[],
): void {
  db.transaction(() => {
    const previous = db.prepare<[string, string], { updated_at: string; cursor_json: string }>(
      "SELECT updated_at, cursor_json FROM sync_cursors WHERE source_id = ? AND adapter_name = ?",
    ).get(sourceId, adapterName);
    const account = db.prepare<[], { source_id: string }>(
      "SELECT source_id FROM codex_account_state ORDER BY observed_at DESC LIMIT 1",
    ).get()?.source_id ?? null;
    const cursor = JSON.stringify({ account });
    const elapsed = previous ? Date.parse(observedAt) - Date.parse(previous.updated_at) : Infinity;
    if (elapsed <= 0) return;

    const remaining = new Map(db.prepare<[], Baseline>(`
      SELECT session_id AS sessionId, started_at AS startedAt, tokens, repository_id AS repositoryId,
        repository_conflict AS conflict FROM codex_thread_baselines
    `).all().map(row => [row.sessionId, row]));
    const write = db.prepare(`
      INSERT INTO codex_thread_baselines(session_id, started_at, tokens, repository_id, repository_conflict)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET
      started_at = excluded.started_at, tokens = excluded.tokens, repository_id = excluded.repository_id,
      repository_conflict = excluded.repository_conflict
    `);
    const increase = db.prepare(`
      INSERT INTO codex_thread_deltas(observed_at, session_id, previous_at, tokens, role)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING
    `);
    for (const row of readings) {
      const prior = remaining.get(row.sessionId);
      remaining.delete(row.sessionId);
      const tokens = row.tokens != null && Number.isSafeInteger(row.tokens) && row.tokens >= 0 ? row.tokens : null;
      const repositoryId = row.repositoryId ?? prior?.repositoryId ?? null;
      // 1 blocks conflicting identities. 2 defers publication until GitHub resolves a slug.
      const conflict = row.repositoryConflict || prior?.conflict === 1 || (prior?.repositoryId && prior.repositoryId !== repositoryId)
        ? 1 : row.repositoryUnresolved || (prior?.conflict === 2 && !row.repositoryId) ? 2 : 0;
      if (prior?.startedAt === row.startedAt && prior.tokens === tokens
        && prior.repositoryId === repositoryId && prior.conflict === conflict) continue;
      if (previous && previous.cursor_json === cursor && elapsed <= MAX_INTERVAL_MS
        && (!row.latestMinute || row.latestMinute.slice(0, 16) < previous.updated_at.slice(0, 16))
        && prior?.startedAt === row.startedAt && prior.tokens !== null && tokens !== null && tokens > prior.tokens) {
        increase.run(observedAt, row.sessionId, previous.updated_at, tokens - prior.tokens, row.role);
      }
      write.run(row.sessionId, row.startedAt, tokens, repositoryId, conflict);
    }
    // A missing thread must re-establish its baseline, even on a quick return.
    const invalidate = db.prepare("UPDATE codex_thread_baselines SET tokens = NULL WHERE session_id = ?");
    for (const row of remaining.values()) if (row.tokens !== null) invalidate.run(row.sessionId);
    db.prepare(`
      INSERT INTO sync_cursors(source_id, adapter_name, cursor_json, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(source_id, adapter_name) DO UPDATE SET cursor_json=excluded.cursor_json, updated_at=excluded.updated_at
    `).run(sourceId, adapterName, cursor, observedAt);
  })();
}

export function* threadDeltas(
  db: BetterSqlite3.Database,
  range: { start: string; end: string; timeZone: string; repositoryIds?: readonly string[] | undefined },
) {
  const filter = range.repositoryIds === undefined ? "" : `AND session_id IN (
    SELECT session_id FROM normalized_events WHERE event_type='codex.session.started'
    AND repository_id IN (SELECT value FROM json_each(@repos)))`;
  const rows = db.prepare<{ start: string; end: string; repos: string | null }, Delta>(`
    SELECT session_id AS sessionId, previous_at AS previousAt, observed_at AS observedAt, tokens, role
    FROM codex_thread_deltas WHERE observed_at >= @start AND observed_at < @end AND previous_at >= @start ${filter}
    ORDER BY observed_at
  `).iterate({ start: range.start, end: range.end, repos: JSON.stringify(range.repositoryIds) ?? null });
  for (const row of rows) {
    // An interval spanning midnight cannot be assigned to either reporting day.
    const localDate = localDateForInstant(row.observedAt, range.timeZone);
    if (localDate === localDateForInstant(row.previousAt, range.timeZone)) yield { ...row, localDate };
  }
}
