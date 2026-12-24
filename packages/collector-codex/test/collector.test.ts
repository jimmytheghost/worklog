import { appendFileSync, copyFileSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, toNamespacedPath } from "node:path";
import { mkdtemp } from "node:fs/promises";
import { zstdCompressSync } from "node:zlib";

import { parseNormalizedEvent } from "@agent-dashboard/domain";
import BetterSqlite3 from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import {
  CodexCollector,
  isPrivacySafeCodexEvent,
} from "../src/index.js";
import { readCodexIndex } from "../src/sqlite.js";
import { readRolloutMetadata } from "../src/rollout.js";

const FIXTURES = new URL("./fixtures/", import.meta.url);
const NOW = new Date("2026-08-31T12:00:00Z");
const createdRoots: string[] = [];

interface FixtureRoot {
  root: string;
  stateDatabase: string;
  historyDatabase: string;
}

async function fixtureRoot(): Promise<FixtureRoot> {
  const root = await mkdtemp(join(tmpdir(), "agent-dashboard-codex-fixture-"));
  createdRoots.push(root);
  mkdirSync(join(root, "sessions"));
  const stateDatabase = join(root, "state_5.sqlite");
  const historyDatabase = join(root, "thread_history_1.sqlite");
  const state = new BetterSqlite3(stateDatabase);
  state.exec(readFileSync(new URL("state-v1.sql", FIXTURES), "utf8"));
  const primaryRollout = join(root, "sessions", "rollout-primary.jsonl");
  const childRollout = join(root, "sessions", "rollout-child.jsonl");
  const missingRollout = join(root, "sessions", "rollout-missing.jsonl");
  copyFileSync(new URL("rollout-primary.jsonl", FIXTURES), primaryRollout);
  copyFileSync(new URL("rollout-child.jsonl", FIXTURES), childRollout);
  copyFileSync(new URL("rollout-missing-counters.jsonl", FIXTURES), missingRollout);
  const insertThread = state.prepare(
    `INSERT INTO threads
      (id, rollout_path, created_at, updated_at, cwd, model, reasoning_effort, agent_role, title, first_user_message, preview, tokens_used)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  insertThread.run(
    "session-primary",
    primaryRollout,
    1788051600,
    1788051840,
    "/fixture/workspace-primary",
    "gpt-fixture",
    "high",
    "primary",
    "",
    "",
    "",
    27,
  );
  insertThread.run(
    "session-child",
    childRollout,
    1788055200,
    1788055260,
    "/fixture/workspace-child",
    "gpt-fixture",
    "medium",
    "worker",
    "",
    "",
    "",
    0,
  );
  insertThread.run(
    "session-missing",
    missingRollout,
    1788058800,
    1788058860,
    "/fixture/workspace-missing",
    null,
    "future-effort",
    null,
    "",
    "",
    "",
    11,
  );
  state
    .prepare(
      "INSERT INTO thread_spawn_edges (parent_thread_id, child_thread_id, status) VALUES (?, ?, ?)",
    )
    .run("session-primary", "session-child", "open");
  state.close();

  const history = new BetterSqlite3(historyDatabase);
  history.exec(readFileSync(new URL("history-v1.sql", FIXTURES), "utf8"));
  history
    .prepare(
      "INSERT INTO thread_turns (thread_id, turn_id, rollout_ordinal, status, started_at, completed_at, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .run("session-primary", "turn-1", 1, "completed", 1788051600, 1788051840, 240000);
  history
    .prepare(
      "INSERT INTO thread_turns (thread_id, turn_id, rollout_ordinal, status, started_at, completed_at, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .run("session-child", "turn-2", 1, "completed", 1788055200, 1788055260, 60000);
  history.close();
  return { root, stateDatabase, historyDatabase };
}

afterEach(async () => {
  const { rm } = await import("node:fs/promises");
  await Promise.all(createdRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("CodexCollector", () => {
  it("recovers archived rollouts once, caches them, and prefers a restored plain file", async () => {
    const fixture = await fixtureRoot();
    const path = join(fixture.root, "sessions", "rollout-primary.jsonl");
    const db = new BetterSqlite3(fixture.stateDatabase);
    // Windows can index a local file using an extended-length drive path.
    db.prepare("UPDATE threads SET rollout_path = ? WHERE id = 'session-primary'").run(toNamespacedPath(path));
    db.close();
    const collector = new CodexCollector({ codexRoot: fixture.root, now: () => NOW });
    const plain = await collector.collect();
    expect(plain.tokenBuckets?.filter(row => row.sessionId === "session-primary").map(row => row.tokens))
      .toEqual([14, 13]);
    const original = readFileSync(path);
    writeFileSync(path + ".zst", zstdCompressSync(original));
    unlinkSync(path);
    const archived = await collector.collect();
    expect(archived.events).toEqual(plain.events);
    expect(archived.tokenBuckets).toEqual(plain.tokenBuckets);
    expect(archived.warnings).toEqual(plain.warnings);
    expect(archived.coverage.rolloutFilesRead).toBe(1);
    expect(JSON.stringify(archived)).not.toContain("FORBIDDEN_FIXTURE_CONTENT");
    const replay = await collector.collect();
    expect(replay.coverage.rolloutFilesRead).toBe(0);
    expect(replay.tokenBuckets).toEqual(plain.tokenBuckets);

    writeFileSync(path, original.toString().split("\n").slice(0, 2).join("\n") + "\n");
    const restored = await collector.collect();
    expect(restored.tokenBuckets?.filter(row => row.sessionId === "session-primary").map(row => row.tokens))
      .toEqual([14]);
  });

  it("reads explicitly indexed archives and rejects compressed siblings outside the root", async () => {
    const fixture = await fixtureRoot();
    const outside = await fixtureRoot();
    const path = join(fixture.root, "sessions", "rollout-primary.jsonl");
    const other = join(outside.root, "sessions", "rollout-child.jsonl");
    for (const file of [path, other]) {
      writeFileSync(file + ".zst", zstdCompressSync(readFileSync(file)));
      unlinkSync(file);
    }
    const db = new BetterSqlite3(fixture.stateDatabase);
    const update = db.prepare("UPDATE threads SET rollout_path = ? WHERE id = ?");
    update.run(path + ".zst", "session-primary");
    update.run(toNamespacedPath(other), "session-child");
    db.close();
    const result = await new CodexCollector({ codexRoot: fixture.root, now: () => NOW }).collect();
    expect(result.tokenBuckets?.filter(row => row.sessionId === "session-primary").map(row => row.tokens))
      .toEqual([14, 13]);
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: "rollout_outside_root", sessionId: "session-child",
    }));
  });

  it("requires an archived thread and exact basename for a moved compressed rollout", async () => {
    const fixture = await fixtureRoot();
    const path = join(fixture.root, "sessions", "rollout-primary.jsonl");
    const moved = join(fixture.root, "archived_sessions");
    mkdirSync(moved);
    const compressed = zstdCompressSync(readFileSync(path));
    unlinkSync(path);
    writeFileSync(join(moved, "rollout-earlier-primary.jsonl.zst"), compressed);
    const collector = new CodexCollector({ codexRoot: fixture.root, now: () => NOW });
    const tokens = async () => (await collector.collect()).tokenBuckets
      ?.filter(row => row.sessionId === "session-primary").map(row => row.tokens);
    const db = new BetterSqlite3(fixture.stateDatabase);
    db.exec("ALTER TABLE threads ADD COLUMN archived INTEGER DEFAULT 1");
    expect(await tokens()).toEqual([]);
    db.exec("UPDATE threads SET archived = 0");
    writeFileSync(join(moved, "rollout-primary.jsonl.zst"), compressed);
    expect(await tokens()).toEqual([]);
    db.exec("UPDATE threads SET archived = 1");
    db.close();
    expect(await tokens()).toEqual([14, 13]);
  });

  it.each(["corrupt", "truncated", "missingChecksum", "badChecksum", "concatenated", "mismatched"] as const)(
    "isolates a %s archive without importing an unverified prefix", async (kind) => {
      const fixture = await fixtureRoot();
      const path = join(fixture.root, "sessions", "rollout-primary.jsonl");
      const compressed = zstdCompressSync(readFileSync(path));
      const checksummed = Buffer.from(compressed);
      checksummed[4] = checksummed[4]! | 4;
      const invalid = {
        missingChecksum: checksummed,
        badChecksum: Buffer.concat([checksummed, Buffer.alloc(4)]),
        corrupt: Buffer.concat([compressed.subarray(0, 7), Buffer.from([255, 255, 255])]),
        truncated: compressed.subarray(0, -1),
        concatenated: Buffer.concat([compressed, compressed]),
        mismatched: zstdCompressSync(readFileSync(join(fixture.root, "sessions", "rollout-child.jsonl"))),
      };
      writeFileSync(path + ".zst", invalid[kind]);
      unlinkSync(path);
      const result = await new CodexCollector({ codexRoot: fixture.root, now: () => NOW }).collect();
      expect(result.warnings).toContainEqual({
        code: "rollout_unreadable", sessionId: "session-primary", message: "Rollout metadata could not be read",
      });
      expect(result.tokenBuckets?.some(row => row.sessionId === "session-primary")).toBe(false);
      expect(result.tokenBuckets?.some(row => row.sessionId === "session-missing")).toBe(true);
      expect(JSON.stringify(result)).not.toContain("FORBIDDEN_FIXTURE_CONTENT");
    },
  );

  it("excludes inherited session activity, lifecycle, parents, and cumulative snapshots", async () => {
    const fixture = await fixtureRoot();
    const path = join(fixture.root, "sessions", "replayed.jsonl");
    const meta = (id: string, parent_thread_id?: string) => ({
      type: "session_meta", payload: {id, parent_thread_id},
    });
    const usage = (timestamp: string, total: number) => ({timestamp, type: "event_msg", payload: {
      type: "token_count", info: {total_token_usage: {
        input_tokens: total, cached_input_tokens: 0, cache_write_input_tokens: 0,
        output_tokens: 0, reasoning_output_tokens: 0, total_tokens: total,
      }},
    }});
    writeFileSync(path, [
      meta("inherited", "inherited-parent"),
      usage("2026-11-26T06:59:00Z", 900),
      meta("current"),
      usage("2026-11-26T07:00:00Z", 10),
      meta("inherited", "another-parent"),
      usage("2026-11-27T07:00:00Z", 1000),
      {timestamp: "2026-11-27T07:01:00Z", type: "event_msg", payload: {type: "task_complete"}},
    ].map(record => JSON.stringify(record)).join("\n") + "\n");
    const result = await readRolloutMetadata(path, "current", "2026-11-26T07:00:00.000Z");
    expect(result.tokenBuckets).toEqual([{instant: "2026-11-26T07:00:00.000Z", tokens: 10, partial: false}]);
    expect(result.activityMinutes).toEqual(["2026-11-26T07:00:00.000Z"]);
    expect(result.latestTokenObservation).toMatchObject({observedAt: "2026-11-26T07:00:00.000Z", totalTokens: 10});
    expect(result.parentSessionId).toBeUndefined();
    expect(result.terminalStatus).toBeUndefined();
  });

  it("backfills increases once across midnight, preserving gaps and resets", async () => {
    const fixture = await fixtureRoot();
    const path = join(fixture.root, "sessions", "rollout-primary.jsonl");
    const instants = ["06:59:01", "07:00:10", "07:00:20", "07:01:00", "07:02:00", "07:03:00"];
    const totals = [80_000, 95_000, 95_000, null, 100_000, 20];
    for (const [i, total] of totals.entries()) {
      const timestamp = `2026-08-31T${instants[i]}Z`;
      const info = total === null ? null : {total_token_usage: {total_tokens: total}, last_token_usage: {total_tokens: 10}};
      appendFileSync(path, JSON.stringify({timestamp, type:"event_msg", payload:{type:"token_count", info}}) + "\n");
    }
    const result = await new CodexCollector({codexRoot: fixture.root, now: () => NOW}).collect();
    const buckets = result.tokenBuckets!.filter(row => row.sessionId === "session-primary" && row.instant >= "2026-08-31");
    expect(buckets.slice(1).map(({tokens,partial}) => [tokens,partial])).toEqual([
      [15000, false], [null, true], [10, true], [10, true],
    ]);
  });

  it("normalizes strict metadata while excluding all private content fields", async () => {
    const fixture = await fixtureRoot();
    const before = statSync(fixture.stateDatabase);
    const result = await new CodexCollector({ codexRoot: fixture.root, now: () => NOW }).collect();
    const after = statSync(fixture.stateDatabase);

    expect(result.coverage).toMatchObject({
      source: "codex_local_experimental",
      supported: false,
      completeness: "partial",
      threadsObserved: 3,
    });
    expect(result.sessions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceSessionId: "session-primary",
          model: "gpt-fixture",
          reasoningEffort: "high",
          agentRole: "primary",
          status: "completed",
        }),
        expect.objectContaining({
          sourceSessionId: "session-child",
          reasoningEffort: "medium",
          agentRole: "subagent",
          parentSessionId: "session-primary",
        }),
        expect.objectContaining({
          sourceSessionId: "session-missing",
          reasoningEffort: "unknown",
        }),
      ]),
    );
    expect(result.events.every(isPrivacySafeCodexEvent)).toBe(true);
    expect(result.events.every((event) => parseNormalizedEvent(event) !== undefined)).toBe(true);
    expect(JSON.stringify(result)).not.toContain("FORBIDDEN_FIXTURE_CONTENT");
    expect(JSON.stringify(result)).not.toContain("workspace-primary");
    expect(after.size).toBe(before.size);
    expect(after.mtimeMs).toBe(before.mtimeMs);
  });

  it("reads a thread baseline and normalized origin even without the rollout or checkout", async () => {
    const fixture = await fixtureRoot();
    unlinkSync(join(fixture.root, "sessions", "rollout-primary.jsonl"));
    const db = new BetterSqlite3(fixture.stateDatabase);
    db.exec("ALTER TABLE threads ADD COLUMN git_origin_url TEXT");
    const set = db.prepare("UPDATE threads SET git_origin_url = ?, tokens_used = ? WHERE id = ?");
    set.run("git@github.com:example/work.git", 945, "session-primary");
    set.run("https://FORBIDDEN_FIXTURE_CONTENT@github.com/example/work", -5, "session-child");
    set.run("https://github.com/example/work?secret=FORBIDDEN_FIXTURE_CONTENT", 0, "session-missing");
    db.close();
    const result = await new CodexCollector({ codexRoot: fixture.root, now: () => NOW }).collect();
    expect(result.sessions[0]).toMatchObject({ indexedTokens: 945, repositorySlug: "example/work" });
    expect(result.sessions[1]?.indexedTokens).toBeUndefined();
    expect(result.sessions[2]?.indexedTokens).toBe(0);
    for (const session of result.sessions.slice(1)) {
      expect(session.repositoryConflict).toBe(true);
      expect(session.repositorySlug).toBeUndefined();
    }
    expect(JSON.stringify(result)).not.toMatch(/FORBIDDEN_FIXTURE_CONTENT|github.com/);
    expect(result.events.some(event => event.sessionId === "session-primary"
      && event.eventType === "codex.usage.recorded")).toBe(false);
  });

  it("can observe structured counters when the optional session file column is gone", async () => {
    const fixture = await fixtureRoot();
    const db = new BetterSqlite3(fixture.stateDatabase);
    db.exec("ALTER TABLE threads DROP COLUMN rollout_path");
    db.close();
    const result = await new CodexCollector({ codexRoot: fixture.root, now: () => NOW }).collect();
    expect(result.sessions.map(row => row.indexedTokens)).toEqual([27, 0, 11]);
    expect(result.tokenBuckets).toEqual([]);
    expect(result.coverage.rolloutFilesRead).toBe(0);
    expect(result.events.some(row => row.eventType === "codex.session.activity_observed")).toBe(true);
  });

  it("suppresses conflicting repository hints and works without the optional columns", async () => {
    const fixture = await fixtureRoot();
    const db = new BetterSqlite3(fixture.stateDatabase);
    db.exec("ALTER TABLE threads DROP COLUMN tokens_used");
    const legacy = readCodexIndex(fixture.stateDatabase);
    expect(legacy.threads[0]?.indexedTokens).toBeUndefined();
    const checkout = join(fixture.root, "repo");
    mkdirSync(join(checkout, ".git", "objects"), { recursive: true });
    mkdirSync(join(checkout, ".git", "refs"));
    writeFileSync(join(checkout, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(checkout, ".git", "config"), '[remote "origin"]\nurl = https://github.com/example/public.git\n');
    db.exec("ALTER TABLE threads ADD COLUMN git_origin_url TEXT");
    db.prepare("UPDATE threads SET cwd = ?, git_origin_url = ? WHERE id = ?")
      .run(checkout, "git@github.com:example/private.git", "session-primary");
    db.close();
    const result = await new CodexCollector({ codexRoot: fixture.root, now: () => NOW }).collect();
    expect(result.sessions[0]?.repositoryConflict).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/example\/(public|private)/);
  });

  it("reuses unchanged metadata, rereads edits, and invalidates missing files", async () => {
    const fixture = await fixtureRoot();
    const collector = new CodexCollector({ codexRoot: fixture.root, now: () => NOW });
    const first = await collector.collect();
    expect(first.coverage.rolloutFilesRead).toBe(3);
    const unchanged = await collector.collect();
    expect(unchanged.coverage.rolloutFilesRead).toBe(0);
    expect(unchanged.events).toEqual(first.events);
    expect(unchanged.warnings).toEqual(first.warnings);

    const path = join(fixture.root, "sessions", "rollout-primary.jsonl");
    appendFileSync(path, '\n{"timestamp":"2026-08-30T01:05:00Z","type":"event_msg","payload":{"type":"token_count","info":null}}\n');
    const changed = await collector.collect();
    expect(changed.coverage.rolloutFilesRead).toBe(1);
    expect(changed.events.find((event) => event.eventType === "codex.usage.recorded" && event.sessionId === "session-primary")?.payload).toMatchObject({ countersAvailable: false });

    unlinkSync(path);
    const missing = await collector.collect();
    expect(missing.warnings).toContainEqual(expect.objectContaining({ code: "rollout_missing", sessionId: "session-primary" }));
    expect(missing.events.some((event) => event.eventType === "codex.usage.recorded" && event.sessionId === "session-primary")).toBe(false);
    copyFileSync(new URL("rollout-primary.jsonl", FIXTURES), path);
    const restored = await collector.collect();
    expect(restored.coverage.rolloutFilesRead).toBe(1);
    expect(restored.events).toEqual(first.events);
  });

  it("recovers an indexed spawned agent and keeps observed activity on later dates", async () => {
    const fixture = await fixtureRoot();
    const state = new BetterSqlite3(fixture.stateDatabase);
    state.exec("ALTER TABLE threads ADD COLUMN source TEXT; DELETE FROM thread_spawn_edges;");
    state.prepare("UPDATE threads SET source = ? WHERE id = ?")
      .run('{"subagent":{"thread_spawn":{"parent_thread_id":"session-primary"}}}', "session-child");
    state.prepare("UPDATE threads SET source = ? WHERE id = ?")
      .run('{"subagent":{"other":"FORBIDDEN_FIXTURE_CONTENT"}}', "session-missing");
    state.close();
    unlinkSync(join(fixture.root, "sessions", "rollout-child.jsonl"));
    appendFileSync(join(fixture.root, "sessions", "rollout-primary.jsonl"),
      '\n{"timestamp":"2026-08-31T10:00:34Z","type":"event_msg","payload":{"type":"task_started","prompt":"FORBIDDEN_FIXTURE_CONTENT"}}\n');
    const result = await new CodexCollector({ codexRoot: fixture.root, now: () => NOW }).collect();
    const activity = result.events.filter((event) => event.eventType === "codex.session.activity_observed");
    expect(activity).toEqual(expect.arrayContaining([
      expect.objectContaining({ sessionId: "session-child", payload: { sourceSessionId: "session-child", agentRole: "subagent" } }),
      expect.objectContaining({ sessionId: "session-primary", occurredAt: "2026-08-31T10:00:00.000Z" }),
    ]));
    expect(activity.some((event) => event.sessionId === "session-missing")).toBe(false);
    expect(JSON.stringify(result)).not.toContain("FORBIDDEN_FIXTURE_CONTENT");
  });

  it("selects only the latest cumulative token snapshot for a session", async () => {
    const fixture = await fixtureRoot();
    const result = await new CodexCollector({ codexRoot: fixture.root, now: () => NOW }).collect();
    const usage = result.events.filter(
      (event) =>
        event.eventType === "codex.usage.recorded" && event.sessionId === "session-primary",
    );

    expect(usage).toHaveLength(1);
    expect(usage[0]?.payload).toEqual({
      counterKind: "cumulative",
      sourceSessionId: "session-primary",
      countersAvailable: true,
      inputTokens: 20,
      cachedTokens: 5,
      cacheWriteTokens: 2,
      outputTokens: 7,
      reasoningTokens: 3,
      totalTokens: 27,
      bucketStart: "2026-08-30T01:00:00.000Z",
      bucketEnd: "2026-08-30T01:03:00.000Z",
    });
  });

  it("emits counters-unavailable instead of preserving stale values or manufacturing zeroes", async () => {
    const fixture = await fixtureRoot();
    const result = await new CodexCollector({ codexRoot: fixture.root, now: () => NOW }).collect();

    const usage = result.events.find(
      (event) =>
        event.eventType === "codex.usage.recorded" && event.sessionId === "session-missing",
    );
    expect(usage?.payload).toEqual({
      counterKind: "cumulative",
      sourceSessionId: "session-missing",
      countersAvailable: false,
      bucketStart: "2026-08-30T03:00:00.000Z",
      bucketEnd: "2026-08-30T03:01:00.000Z",
    });
    expect(result.coverage.sessionsMissingCounters).toBe(1);
    expect(result.warnings).toContainEqual({
      code: "missing_counters",
      sessionId: "session-missing",
      message: "Cumulative token counters are incomplete and marked unavailable",
    });
  });

  it.each([false, true])("keeps interrupted null usage unknown without a sync warning (archive=%s)", async archive => {
    const fixture = await fixtureRoot();
    const path = join(fixture.root, "sessions", "rollout-child.jsonl");
    const header = readFileSync(path, "utf8").split("\n")[0]!;
    const event = (type: string, fields = {}) => JSON.stringify({
      timestamp: "2026-08-30T02:01:00.123Z", type: "event_msg", payload: { type, ...fields },
    });
    const write = (rows: string[]) => {
      const data = [header, ...rows, event("turn_aborted")].join("\n");
      writeFileSync(archive ? path + ".zst" : path, archive ? zstdCompressSync(data) : data);
    };
    if (archive) unlinkSync(path);
    const empty = event("token_count", { info: null });
    write([empty]);
    const db = new BetterSqlite3(fixture.stateDatabase);
    const history = new BetterSqlite3(fixture.historyDatabase);
    const collector = new CodexCollector({ codexRoot: fixture.root, now: () => NOW });
    try {
      // A different session's incomplete counters still need attention.
      history.exec("UPDATE thread_turns SET status='interrupted' WHERE thread_id='session-child'");
      const mixed = await collector.collect();
      expect(mixed.warnings.map(w => w.sessionId)).toEqual(["session-missing"]);
      db.exec("DELETE FROM threads WHERE id='session-missing'");
      const result = await collector.collect();
      expect(result.warnings).toEqual([]);
      expect(result.coverage).toMatchObject({ sessionsMissingCounters: 1, completeness: "partial" });
      expect(result.tokenBuckets).toContainEqual({
        sessionId: "session-child", instant: "2026-08-30T02:01:00.000Z", tokens: null, partial: true,
      });
      expect(result.events).toContainEqual(expect.objectContaining({
        sessionId: "session-child", eventType: "codex.usage.recorded",
        payload: expect.objectContaining({ countersAvailable: false }),
      }));

      const expectWarning = async () => expect((await collector.collect()).warnings).toEqual([
        expect.objectContaining({ sessionId: "session-child", code: "missing_counters" }),
      ]);
      // Recheck the current index even when the rollout itself is cached.
      history.exec("UPDATE thread_turns SET status='completed' WHERE thread_id='session-child'");
      await expectWarning();
      history.exec("UPDATE thread_turns SET status='interrupted', completed_at=1788055261 WHERE thread_id='session-child'");
      await expectWarning();
      history.exec("UPDATE thread_turns SET completed_at=1788055260 WHERE thread_id='session-child'");
      db.exec("UPDATE threads SET tokens_used=12 WHERE id='session-child'");
      await expectWarning();
      db.exec("UPDATE threads SET tokens_used=0 WHERE id='session-child'");
      const incomplete = event("token_count", { info: { total_token_usage: { total_tokens: 12 } } });
      write([incomplete]);
      await expectWarning();
      write([incomplete, empty]);
      await expectWarning();
      write([event("token_count")]);
      await expectWarning();
    } finally {
      history.close();
      db.close();
    }
  });

  it("supersedes a complete counter snapshot when a later sync observes incomplete counters", async () => {
    const fixture = await fixtureRoot();
    const collector = new CodexCollector({ codexRoot: fixture.root, now: () => NOW });
    const first = await collector.collect();
    const firstUsage = first.events.find(
      (event) =>
        event.eventType === "codex.usage.recorded" && event.sessionId === "session-primary",
    );
    expect(firstUsage?.payload).toMatchObject({ countersAvailable: true, totalTokens: 27 });

    appendFileSync(
      join(fixture.root, "sessions", "rollout-primary.jsonl"),
      '\n{"timestamp":"2026-08-30T01:05:00Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"input_tokens":30,"total_tokens":30}}}}\n',
    );
    const second = await collector.collect();
    const secondUsage = second.events.find(
      (event) =>
        event.eventType === "codex.usage.recorded" && event.sessionId === "session-primary",
    );

    expect(secondUsage?.eventId).not.toBe(firstUsage?.eventId);
    expect(secondUsage?.payload).toEqual({
      counterKind: "cumulative",
      sourceSessionId: "session-primary",
      countersAvailable: false,
      bucketStart: "2026-08-30T01:00:00.000Z",
      bucketEnd: "2026-08-30T01:05:00.000Z",
    });
  });

  it("emits a newer active state observation when a completed session is reopened", async () => {
    const fixture = await fixtureRoot();
    const collector = new CodexCollector({ codexRoot: fixture.root, now: () => NOW });
    const first = await collector.collect();
    const completedState = first.events.find(
      (event) =>
        event.eventType === "codex.session.state_observed" && event.sessionId === "session-primary",
    );
    expect(completedState?.payload).toMatchObject({ status: "completed" });
    const unchanged = await collector.collect();
    const unchangedState = unchanged.events.find(
      (event) =>
        event.eventType === "codex.session.state_observed" && event.sessionId === "session-primary",
    );
    expect(unchangedState?.eventId).toBe(completedState?.eventId);

    const reopenedAt = Math.floor(Date.parse("2026-08-31T11:00:00Z") / 1_000);
    const state = new BetterSqlite3(fixture.stateDatabase);
    state.prepare("UPDATE threads SET updated_at = ? WHERE id = ?").run(reopenedAt, "session-primary");
    state.close();
    const history = new BetterSqlite3(fixture.historyDatabase);
    history
      .prepare(
        "INSERT INTO thread_turns (thread_id, turn_id, rollout_ordinal, status, started_at, completed_at, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?)",
      )
      .run("session-primary", "turn-reopened", 2, "running", reopenedAt, null, null);
    history.close();
    appendFileSync(
      join(fixture.root, "sessions", "rollout-primary.jsonl"),
      '\n{"timestamp":"2026-08-31T11:00:00Z","type":"event_msg","payload":{"type":"task_started","started_at":"2026-08-31T11:00:00Z"}}\n',
    );

    const second = await collector.collect();
    const activeState = second.events.find(
      (event) =>
        event.eventType === "codex.session.state_observed" && event.sessionId === "session-primary",
    );
    expect(activeState?.eventId).not.toBe(completedState?.eventId);
    expect(activeState).toMatchObject({
      occurredAt: "2026-08-31T11:00:00.000Z",
      payload: { sourceSessionId: "session-primary", status: "active" },
    });
    expect(
      second.events.some(
        (event) =>
          event.eventType === "codex.session.completed" && event.sessionId === "session-primary",
      ),
    ).toBe(false);
  });

  it("marks an indexed open edge stale when its child is terminal", async () => {
    const fixture = await fixtureRoot();
    const result = await new CodexCollector({ codexRoot: fixture.root, now: () => NOW }).collect();

    expect(result.edges).toEqual([
      {
        parentSessionId: "session-primary",
        childSessionId: "session-child",
        reportedStatus: "open",
        resolvedStatus: "stale",
        reason: "Indexed edge is open but the child session is terminal",
      },
    ]);
  });

  it("rejects required-column schema drift with a sanitized error", async () => {
    const root = await mkdtemp(join(tmpdir(), "agent-dashboard-codex-drift-"));
    createdRoots.push(root);
    const filename = join(root, "state_99.sqlite");
    const database = new BetterSqlite3(filename);
    database.exec("CREATE TABLE threads (id TEXT PRIMARY KEY, created_at INTEGER, updated_at INTEGER, cwd TEXT)");
    database.close();

    await expect(new CodexCollector({ codexRoot: root, now: () => NOW }).collect()).rejects.toMatchObject({
      name: "CodexCollectorError",
      code: "unsupported_schema",
      message: "Unsupported Codex thread index schema; missing rollout_path",
    });
  });

  it("tolerates additive schema drift and fingerprints the detected format", async () => {
    const fixture = await fixtureRoot();
    const database = new BetterSqlite3(fixture.stateDatabase);
    database.exec("ALTER TABLE threads ADD COLUMN future_metadata TEXT");
    database.close();
    const baseline = readCodexIndex(fixture.stateDatabase, fixture.historyDatabase);
    expect(baseline.stateSchema.tables.threads).toContain("future_metadata");

    const result = await new CodexCollector({ codexRoot: fixture.root, now: () => NOW }).collect();
    expect(result.schemaFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(result.sourceFormatVersion).toMatch(/^codex-local-experimental-v1\.[0-9a-f]{16}$/);
  });
});
