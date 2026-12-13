import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import { CodexCollector } from "../src/collector.js";

const start = Date.parse("2026-07-10T06:00:00Z") / 1000;
const at = (second: number) => new Date((start + second) * 1000).toISOString();
const header = (id: string, second: number, parent?: string, fork?: string) => ({
  type: "session_meta", payload: { id, timestamp: at(second), parent_thread_id: parent, forked_from_id: fork },
});
const marker = (type: string, second: number, id = "private-turn") => ({
  type: type === "turn_context" ? type : "event_msg", timestamp: at(second), payload: { type, turn_id: id },
});
const tick = (second: number, total: number, last = total, cached = 0) => {
  const vector = (n: number) => ({ total_tokens: n, input_tokens: n, cached_input_tokens: cached,
    cache_write_input_tokens: 0, output_tokens: 0, reasoning_output_tokens: 0 });
  return { type: "event_msg", timestamp: at(second), payload: { type: "token_count",
    info: { total_token_usage: vector(total), last_token_usage: vector(last) } } };
};
const roots: string[] = [];
afterEach(() => { for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "worklog-recovery-"));
  roots.push(root);
  const sessions = join(root, "sessions", "2026", "07", "10");
  mkdirSync(sessions, { recursive: true });
  const state = join(root, "state_1.sqlite");
  const history = join(root, "thread_history_1.sqlite");
  new Database(state).exec(`CREATE TABLE threads (
    id TEXT PRIMARY KEY, rollout_path TEXT, created_at INTEGER, updated_at INTEGER, cwd TEXT, tokens_used INTEGER
  )`).close();
  new Database(history).exec(`CREATE TABLE thread_turns (
    thread_id TEXT, turn_id TEXT, rollout_ordinal INTEGER, rollout_end_ordinal INTEGER,
    started_at INTEGER, completed_at INTEGER, status TEXT
  )`).close();
  const write = (id: string, rows: unknown[], second: number, total?: number) => {
    const path = join(sessions, `rollout-2026-07-10T00-00-${String(second).padStart(2, "0")}-${id}.jsonl`);
    writeFileSync(path + ".zst", zstdCompressSync(rows.map(row => JSON.stringify(row)).join("\n") + "\n"));
    if (total !== undefined) {
      const db = new Database(state);
      db.prepare("INSERT OR REPLACE INTO threads VALUES (?,?,?,?,?,?)")
        .run(id, path, start + second, start + 99, "", total);
      db.close();
    }
  };
  const turn = (id: string, first: number, last: number) => {
    const db = new Database(history);
    db.prepare("INSERT INTO thread_turns VALUES (?,?,?,?,?,?,?)")
      .run(id, "private-turn", first, last, start + 2, start + 8, "completed");
    db.close();
  };
  const collector = new CodexCollector({ codexRoot: root });
  const collect = async (id: string) => {
    const result = await collector.collect();
    expect(JSON.stringify(result)).not.toContain("private-turn");
    return result.tokenBuckets!.filter(row => row.sessionId === id);
  };
  return { write, turn, collect, history, collector };
}

describe("verified counter corrections", () => {
  it("recovers child counters only inside independently verified turns, even from a warm cache", async () => {
    const f = fixture();
    f.write("child", [header("child", 1, "parent", "parent"), header("parent", 0),
      marker("task_started", 2), marker("turn_context", 3), tick(4, 10), tick(5, 10),
      tick(6, 17, 7), tick(7, 4, 2), marker("task_complete", 8)], 1, 4);
    expect(await f.collect("child")).toEqual([]);
    f.turn("child", 2, 8);
    expect(await f.collect("child")).toEqual([
      { sessionId: "child", instant: at(0), tokens: 19, partial: true, corrected: true },
    ]);
    const result = await f.collector.collect();
    expect(result.coverage.rolloutFilesRead).toBe(0);
    expect(result.events.some(e => e.eventType === "codex.usage.recorded")).toBe(false);
    new Database(f.history).exec("UPDATE thread_turns SET rollout_end_ordinal=7").close();
    expect(await f.collect("child")).toEqual([]);
  });

  it.each(["wrong owner", "shifted", "foreign context", "different total", "no context", "baseline", "repeated evidence"])(
    "leaves a child unclaimed for %s", async reason => {
      const f = fixture();
      f.write("child", [header("child", 1, "parent", "parent"), header("parent", 0), marker("task_started", 2),
        reason === "no context" ? {} : marker("turn_context", 3, reason === "foreign context" ? "other" : undefined),
        tick(4, 10, reason === "baseline" ? 1 : 10), marker("task_complete", 8)], 1, reason === "different total" ? 12 : 10);
      if (reason === "repeated evidence") f.write("other", [header("other", 0), tick(3, 10)], 0, 10);
      f.turn(reason === "wrong owner" ? "other" : "child", reason === "shifted" ? 1 : 2, 5);
      expect(await f.collect("child")).toEqual([]);
    });

  it("merges an independently indexed predecessor into the same minute exactly once", async () => {
    const f = fixture();
    f.write("thread", [header("thread", 15), tick(16, 24, 4)], 15, 24);
    f.write("thread", [header("thread", 1), marker("task_started", 2), marker("turn_context", 3),
      tick(4, 20), marker("task_complete", 8)], 1);
    f.turn("thread", 1, 4);
    const first = await f.collect("thread");
    expect(first).toEqual([{ sessionId: "thread", instant: at(0), tokens: 24, partial: true, corrected: true }]);
    expect(await f.collect("thread")).toEqual(first);
    new Database(f.history).exec("UPDATE thread_turns SET thread_id='someone-else'").close();
    expect((await f.collect("thread")).map(row => row.tokens)).toEqual([4]);
  });

  it("excludes a contiguous copied prefix and retains independent work in the same minute", async () => {
    const f = fixture();
    f.write("parent", [header("parent", 0), tick(2, 11), tick(4, 18, 7)], 0, 18);
    f.write("child", [header("child", 12, undefined, "parent"), tick(13, 11), tick(13, 18, 7),
      tick(20, 21, 3), tick(61, 28, 7)], 12, 28);
    expect(await f.collect("child")).toEqual([
      { sessionId: "child", instant: at(0), tokens: 3, corrected: true, partial: true },
      { sessionId: "child", instant: at(60), tokens: 7, partial: false },
    ]);
    f.write("parent", [header("parent", 0), tick(2, 11, 11, 1), tick(4, 18, 7)], 0, 18);
    expect((await f.collect("child")).map(row => row.tokens)).toEqual([21, 7]);
  });

  it("requires a sibling's own prior turn and represents a copied-only minute as unknown", async () => {
    const f = fixture();
    f.write("prior", [header("prior", 0, "parent"), tick(3, 11), tick(4, 18, 7)], 0, 18);
    f.write("child", [header("child", 12, "parent"), marker("turn_context", 12),
      tick(13, 18, 7), tick(62, 23, 5)], 12, 23);
    expect((await f.collect("child")).map(r => r.tokens)).toEqual([7, 5]);
    f.turn("prior", 1, 5);
    expect(await f.collect("child")).toEqual([
      { sessionId: "child", instant: at(0), tokens: null, partial: true, corrected: true },
      { sessionId: "child", instant: at(60), tokens: 5, partial: false },
    ]);
  });

  it("keeps counters when the matching parent's readings predate its indexed start", async () => {
    const f = fixture();
    f.write("parent", [header("parent", 0), tick(2, 11), tick(4, 18, 7)], 7, 18);
    f.write("child", [header("child", 12, "parent", "parent"), tick(13, 11), tick(13, 18, 7),
      tick(20, 21, 3)], 12, 21);
    expect(await f.collect("parent")).toEqual([]);
    expect((await f.collect("child")).map(r => r.tokens)).toEqual([21]);
  });

  it("preserves an independent zero after a copied prefix", async () => {
    const f = fixture();
    f.write("parent", [header("parent", 0), tick(2, 11), tick(4, 18, 7)], 0, 18);
    f.write("child", [header("child", 12, "parent", "parent"), tick(13, 11), tick(13, 18, 7),
      tick(20, 18, 0)], 12, 18);
    expect((await f.collect("child")).map(r => r.tokens)).toEqual([0]);
  });

  it("does not merge an earlier archive with a reset or a gap", async () => {
    const f = fixture();
    f.write("thread", [header("thread", 15), tick(16, 24, 4)], 15, 24);
    f.turn("thread", 1, 5);
    for (const reading of [tick(6, 2), tick(6, 33, 9)]) {
      f.write("thread", [header("thread", 1), marker("task_started", 2), marker("turn_context", 3),
        tick(4, 20), reading, marker("task_complete", 8)], 1);
      expect((await f.collect("thread")).map(row => row.tokens)).toEqual([4]);
    }
  });
});
