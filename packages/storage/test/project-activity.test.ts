import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { openStorage, type Storage, type ProjectInput } from "../src/index.js";

const before = "2026-11-18T06:59:00.000Z";
const midnight = "2026-11-18T07:00:00.000Z";
const after = "2026-11-18T07:01:00.000Z";
const range = { start: before, end: "2026-11-19T07:00:00.000Z", timeZone: "America/Denver" };
let storage: Storage;
let sequence: number;

function project(id: string, name: string, visibility: ProjectInput["visibility"]) {
  storage.upsertProject({ id, name, owner: "example", immutableSourceId: id, sourceId: "github", visibility });
}

beforeEach(() => {
  storage = openStorage({ filename: ":memory:" });
  sequence = 0;
  storage.upsertSource({ id: "github", system: "github", immutableSourceId: "synthetic" });
  project("public-id", "ai-only", "public");
  project("private-id", "secret-name", "private");
});

afterEach(() => storage.close());

function activity(sessionId: string, occurredAt: string, repositoryId?: string, agentRole = "primary") {
  const eventId = `event-${++sequence}`;
  return {
    eventId, eventType: "codex.session.activity_observed", schemaVersion: 1,
    entityType: "codex_session", entityId: sessionId, sessionId, repositoryId,
    occurredAt, occurredAtSource: "derived", observedAt: occurredAt,
    sourceSystem: "codex_local", sourceAccountId: "local", sourceRecordId: eventId,
    adapterName: "codex-local", adapterVersion: "1.0.0", idempotencyKey: eventId,
    attribution: "codex", confidence: "confirmed", completeness: "partial",
    payload: { sourceSessionId: sessionId, agentRole },
  };
}

function bucket(sessionId: string, instant: string, tokens: number | null, partial = false) {
  return { sessionId, instant, tokens, partial };
}

describe("daily project activity", () => {
  it("reconciles AI-only and unattributed activity across midnight, role corrections and replays", () => {
    const events = [
      activity("resumed", before, "public-id"),
      activity("resumed", midnight),
      activity("resumed", after),
      activity("child", midnight, "public-id"),
      activity("child", after, "public-id", "subagent"),
      activity("other", midnight, "private-id"),
    ];
    const observations = [
      bucket("resumed", before, 0), bucket("resumed", midnight, 70), bucket("resumed", after, 40),
      bucket("child", after, 10), bucket("other", after, 30),
    ];
    for (let pass = 0; pass < 2; pass++) {
      storage.insertEvents(events);
      storage.upsertTokenBuckets(observations);
      const rows = storage.queryDailyProjectActivity(range);
      expect(rows).toEqual([
        { localDate: "2026-11-17", name: "example/ai-only", agents: 1, subagents: 0, tokens: 0, tokensKnowledge: "complete" },
        { localDate: "2026-11-18", name: null, agents: 1, subagents: 0, tokens: 30, tokensKnowledge: "complete" },
        { localDate: "2026-11-18", name: "example/ai-only", agents: 1, subagents: 1, tokens: 120, tokensKnowledge: "complete" },
      ]);
      expect(storage.queryDailyProjectActivity({ ...range, start: midnight })).toEqual(rows.slice(1));
      const [first, second] = storage.queryDailyCodexAgentActivity(range);
      expect(first).toMatchObject({ agents: 1, subagents: 0 });
      expect(second).toMatchObject({ agents: 2, subagents: 1 });
      expect(storage.queryDailyObservedTokens(range).map(day => day.tokens)).toEqual([0, 150]);
    }
  });

  it("combines hidden, conflicting, unknown and missing associations in one anonymous row", () => {
    project("internal", "internal-name", "internal");
    project("unknown", "unknown-name", "unknown");
    project("duplicate", "AI-only", "private");
    storage.insertEvents([
      activity("same-name", midnight, "public-id"),
      activity("missing", midnight),
      activity("ambiguous", midnight, "public-id"),
      activity("ambiguous", after, "private-id"),
      activity("unknown-link", midnight, "unknown"),
      activity("internal-link", midnight, "internal"),
    ]);
    storage.upsertTokenBuckets([bucket("ambiguous", after, 5), bucket("unlinked", midnight, 3)]);
    const expected = [{ localDate: "2026-11-18", name: null, agents: 5, subagents: 0, tokens: 8, tokensKnowledge: "partial" }];
    expect(storage.queryDailyProjectActivity(range)).toEqual(expected);
    project("duplicate", "renamed", "private");
    const rows = storage.queryDailyProjectActivity(range);
    expect(rows[0]).toEqual({ ...expected[0], agents: 4 });
    expect(rows[1]).toEqual({
      localDate: "2026-11-18", name: "example/ai-only", agents: 1, subagents: 0, tokens: null, tokensKnowledge: "unknown",
    });
  });

  it("keeps a former public link anonymous after conflicting thread evidence", () => {
    storage.upsertSource({ id: "local", system: "codex_local", immutableSourceId: "synthetic" });
    storage.insertEvents([activity("conflict", midnight, "public-id")]);
    const thread = { sessionId: "conflict", startedAt: before, role: "primary" as const };
    storage.recordThreadIndex("local", midnight, [{ ...thread, tokens: 10, repositoryId: "public-id" }]);
    expect(storage.queryDailyProjectActivity(range)[0]?.name).toBe("example/ai-only");
    storage.recordThreadIndex("local", after, [{ ...thread, tokens: 26, repositoryConflict: true }]);
    expect(storage.queryDailyProjectActivity(range)).toEqual([
      { localDate: "2026-11-18", name: null, agents: 1, subagents: 0, tokens: 16, tokensKnowledge: "partial" },
    ]);
    storage.recordThreadIndex("local", "2026-11-18T07:02:00.000Z", [
      { ...thread, tokens: 26, repositoryId: "public-id" },
    ]);
    expect(storage.queryDailyProjectActivity(range)[0]?.name).toBeNull();
  });

  it("uses same-day legacy differences only when minutes are missing and preserves null evidence", () => {
    const checkpoint = (instant: string, totalTokens: number) => ({
      ...activity("legacy", instant, "public-id"),
      eventType: "codex.usage.recorded",
      payload: {
        counterKind: "cumulative", sourceSessionId: "legacy", totalTokens, inputTokens: totalTokens,
        outputTokens: 0, reasoningTokens: 0, cachedTokens: 0, cacheWriteTokens: 0, bucketStart: before, bucketEnd: instant,
      },
    });
    storage.insertEvents([checkpoint(before, 20), checkpoint(midnight, 50), checkpoint(after, 75)]);
    const projectDay = { name: "example/ai-only", agents: 0, subagents: 0 };
    expect(storage.queryDailyProjectActivity(range)).toEqual([
      { ...projectDay, localDate: "2026-11-17", tokens: null, tokensKnowledge: "unknown" },
      { ...projectDay, localDate: "2026-11-18", tokens: 25, tokensKnowledge: "partial" },
    ]);
    storage.upsertTokenBuckets([bucket("legacy", midnight, 12), bucket("legacy", after, null, true)]);
    expect(storage.queryDailyProjectActivity(range)[1]).toEqual({
      ...projectDay, localDate: "2026-11-18", tokens: 12, tokensKnowledge: "partial",
    });
    expect(storage.queryDailyObservedTokens(range)[1]).toMatchObject({ tokens: 12, tokensKnowledge: "partial" });
  });
});
