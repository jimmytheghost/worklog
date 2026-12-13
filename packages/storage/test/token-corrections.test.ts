import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openStorage, type Storage } from "../src/index.js";

const instant = "2026-08-21T06:00:00.000Z";
const next = "2026-08-21T06:01:00.000Z";
const range = { start: instant, end: next, timeZone: "America/Denver" };
const original = { sessionId: "child", instant, tokens: 38, partial: false };
const correction = { ...original, corrected: true, tokens: 7, partial: true } as const;

describe("verified token minutes", () => {
  let directory: string;
  let filename: string;
  let store: Storage;
  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "worklog-corrections-"));
    filename = join(directory, "fixture.sqlite");
    store = openStorage({ filename });
  });
  afterEach(() => {
    store.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const changes = () => store.sqlite.prepare("SELECT total_changes()").pluck().get();
  const originals = () => store.sqlite.prepare(`
    SELECT session_id, original_tokens, original_partial FROM codex_token_corrections ORDER BY session_id
  `).all();

  it("preserves existing minutes on migration and the original value through repeated corrections", () => {
    const migrationsFolder = join(directory, "previous");
    cpSync(new URL("../drizzle", import.meta.url), migrationsFolder, { recursive: true });
    const journal = join(migrationsFolder, "meta", "_journal.json");
    const previous = JSON.parse(readFileSync(journal, "utf8"));
    previous.entries = previous.entries.filter((entry: { idx: number }) => entry.idx < 5);
    writeFileSync(journal, JSON.stringify(previous));
    const legacy = join(directory, "legacy.sqlite");
    store.close();
    store = openStorage({ filename: legacy, migrationsFolder });
    store.sqlite.prepare("INSERT INTO codex_token_minutes (session_id, instant, tokens, partial) VALUES (?, ?, ?, ?)")
      .run(original.sessionId, instant, original.tokens, 0);
    store.close();

    store = openStorage({ filename: legacy });
    expect(originals()).toEqual([]);
    expect(store.queryDailyObservedTokens(range)).toEqual([
      { localDate: "2026-08-21", tokens: 38, tokensKnowledge: "complete" },
    ]);
    store.upsertTokenBuckets([correction]);
    store.close();
    store = openStorage({ filename: legacy });
    const baseline = changes();
    store.upsertTokenBuckets([original, correction, original]);
    expect(changes()).toBe(baseline);
    expect(store.queryDailyObservedTokens(range)).toEqual([
      { localDate: "2026-08-21", tokens: 7, tokensKnowledge: "partial" },
    ]);
    expect(store.queryDailyProjectActivity(range)).toEqual([
      { localDate: "2026-08-21", name: null, agents: 0, subagents: 0, tokens: 7, tokensKnowledge: "partial" },
    ]);
    store.upsertTokenBuckets([{ ...correction, tokens: null }, original]);
    expect(store.queryDailyObservedTokens(range)[0]).toMatchObject({ tokens: null, tokensKnowledge: "unknown" });
    expect(originals()).toEqual([{ session_id: "child", original_tokens: 38, original_partial: 0 }]);
  });

  it("distinguishes absent, unknown and zero originals, and limits protection to the exact minute and session", () => {
    store.upsertTokenBuckets([
      { ...original, sessionId: "missing", tokens: null, partial: true },
      { ...original, sessionId: "zero", tokens: 0 },
    ]);
    store.upsertTokenBuckets(["child", "missing", "zero"].map(sessionId => ({ ...correction, sessionId })));
    store.upsertTokenBuckets([original, { ...original, sessionId: "other" }, { ...original, instant: next }]);
    store.upsertTokenBuckets([
      { ...original, sessionId: "other", tokens: 2 },
      { ...original, instant: next, tokens: 3 },
    ]);
    expect(originals()).toEqual([
      { session_id: "child", original_tokens: null, original_partial: null },
      { session_id: "missing", original_tokens: null, original_partial: 1 },
      { session_id: "zero", original_tokens: 0, original_partial: 0 },
    ]);
    expect(store.queryDailyObservedTokens(range)[0]?.tokens).toBe(23);
    expect(store.queryDailyObservedTokens({ ...range, end: "2026-08-21T06:02:00.000Z" })[0]?.tokens).toBe(26);
  });

  it("rolls back the original record and the correction together if the batch fails", () => {
    store.upsertTokenBuckets([original]);
    expect(() => store.upsertTokenBuckets([correction, { ...correction, instant: next, tokens: -1 }]))
      .toThrow(/Invalid token observation/);
    expect(originals()).toEqual([]);
    expect(store.queryDailyObservedTokens(range)[0]?.tokens).toBe(38);
    store.upsertTokenBuckets([{ ...original, tokens: 12 }]);
    expect(store.queryDailyObservedTokens(range)[0]?.tokens).toBe(12);
  });
});
