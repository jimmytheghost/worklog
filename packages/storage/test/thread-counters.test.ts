import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openStorage, type Storage } from "../src/index.js";
import type { ThreadReading } from "../src/thread-counters.js";

const clock = (hhmm: string) => `2026-11-18T${hhmm}:00.000Z`;
const range = { start: clock("07:00"), end: clock("22:00"), timeZone: "America/Denver" };
const thread = (tokens: number): ThreadReading => ({
  sessionId: "example", startedAt: clock("01:20"), role: "primary", tokens,
});

describe("optional Codex thread index", () => {
  let store: Storage;
  beforeEach(() => {
    store = openStorage({ filename: ":memory:" });
    store.upsertSource({ id: "local", system: "codex_local", immutableSourceId: "synthetic" });
  });
  afterEach(() => store.close());

  const scan = (time: string, ...rows: ThreadReading[]) => store.recordThreadIndex("local", clock(time), rows);
  const deltaCount = () => store.sqlite.prepare("SELECT COUNT(*) FROM codex_thread_deltas").pluck().get();
  const changes = () => Number(store.sqlite.prepare("SELECT total_changes()").pluck().get());

  it("keeps one baseline per thread, records increases only and deduplicates replay and roles", () => {
    const child = { ...thread(2), sessionId: "worker", role: "subagent" as const };
    scan("10:00", thread(80), child);
    expect(store.queryDailyObservedTokens(range)).toEqual([]);
    const before = changes();
    scan("10:05", thread(80), child);
    expect(changes() - before).toBe(1); // only the shared scan cursor
    scan("10:10", thread(93), { ...child, tokens: 3 });
    scan("10:10", thread(93), { ...child, tokens: 3 });
    scan("10:08", thread(42), child);
    scan("10:11", thread(97), { ...child, tokens: 3 });
    expect(deltaCount()).toBe(3);
    expect(store.queryDailyObservedTokens(range)).toEqual([
      { localDate: "2026-11-18", tokens: 18, tokensKnowledge: "partial" },
    ]);
    expect(store.queryDailyProjectActivity(range)).toMatchObject([
      { name: null, agents: 1, subagents: 1, tokens: 18, tokensKnowledge: "partial" },
    ]);
    expect(store.queryDailyObservedTokens({ ...range, start: clock("10:06") })[0]?.tokens).toBe(4);
    expect(store.queryDailyObservedTokens({ ...range, repositoryIds: ["other"] })).toEqual([]);
  });

  it("does not assign an interval across Denver midnight, gaps, resets or missing observations", () => {
    scan("06:59", thread(10));
    scan("07:01", thread(30));
    scan("07:28", thread(110));
    scan("07:29", thread(0));
    scan("07:30", thread(-1));
    scan("07:31", thread(64));
    scan("07:32");
    scan("07:33", thread(91));
    const full = { ...range, start: clock("00:00") };
    expect(store.queryDailyObservedTokens(full)).toEqual([]);
    expect(store.queryDailyCodexAgentActivity(full)).toEqual([]);
    expect(store.queryDailyObservedTokens({ ...full, timeZone: "UTC" })[0]?.tokens).toBe(20);
    scan("07:34", thread(92));
    expect(store.queryDailyObservedTokens(range)[0]?.tokens).toBe(1);
  });

  it("isolates changes of account and skips index evidence already covered by an active rollout", () => {
    scan("10:00", thread(80));
    store.upsertSource({ id: "account", system: "codex_account", immutableSourceId: "synthetic" });
    store.sqlite.prepare("INSERT INTO codex_account_state VALUES (?, ?, ?, ?)").run(
      "account", clock("10:01"), "{}", clock("10:01"),
    );
    scan("10:02", thread(93));
    scan("10:05", { ...thread(190), latestMinute: clock("10:03") });
    expect(deltaCount()).toBe(0);
    scan("10:07", thread(200));
    expect(store.queryDailyObservedTokens(range)[0]?.tokens).toBe(10);
  });

  it("prefers recovered legacy then minute evidence instead of summing overlapping counters", () => {
    scan("10:00", thread(130));
    scan("10:10", thread(140));
    expect(store.queryHourlyCodexActivity(range).get(3)).toEqual({ tokens: 10, agents: 1, subagents: 0 });
    const checkpoint = (totalTokens: number, time: string) => ({
      eventId: time, eventType: "codex.usage.recorded", schemaVersion: 1,
      entityType: "codex_session", entityId: "example", sessionId: "example",
      occurredAt: clock(time), occurredAtSource: "derived", observedAt: clock(time),
      sourceSystem: "codex_local", sourceAccountId: "local", sourceRecordId: time,
      adapterName: "codex-local", adapterVersion: "1.0.0", idempotencyKey: time,
      attribution: "codex", confidence: "confirmed", completeness: "partial",
      payload: {
        counterKind: "cumulative", sourceSessionId: "example", totalTokens, inputTokens: totalTokens,
        outputTokens: 0, reasoningTokens: 0, cachedTokens: 0, cacheWriteTokens: 0,
        bucketStart: clock("10:00"), bucketEnd: clock(time),
      },
    });
    store.insertEvents([checkpoint(20, "10:02"), checkpoint(25, "10:05")]);
    expect(store.queryDailyObservedTokens(range)[0]?.tokens).toBe(5);
    expect(store.queryHourlyCodexActivity(range).get(3)?.tokens).toBe(5);
    store.upsertTokenBuckets([{ sessionId: "example", instant: clock("11:03"), tokens: 7, partial: false }]);
    expect(store.queryDailyObservedTokens(range)[0]?.tokens).toBe(7);
    const hours = store.queryHourlyCodexActivity(range);
    expect(hours.get(3)?.tokens).toBeNull();
    expect(hours.get(4)?.tokens).toBe(7);
  });
});
