import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import BetterSqlite3 from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";

import { readCodexIndex } from "../src/sqlite.js";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture(sql: string) {
  const root = mkdtempSync(join(tmpdir(), "codex-turn-index-"));
  roots.push(root);
  const state = join(root, "state.sqlite");
  const history = join(root, "history.sqlite");
  new BetterSqlite3(state).exec(readFileSync(new URL("./fixtures/state-v1.sql", import.meta.url), "utf8")).close();
  new BetterSqlite3(history).exec(sql).close();
  return { state, history };
}

const schema = `CREATE TABLE thread_turns (
  thread_id TEXT, turn_id TEXT, rollout_ordinal INTEGER, rollout_end_ordinal INTEGER,
  started_at INTEGER, completed_at INTEGER, status TEXT, error_json TEXT
);`;

describe("private turn evidence", () => {
  it("retains earlier closed turns in source units and keeps the latest activity separate", () => {
    const { state, history } = fixture(schema + `
      INSERT INTO thread_turns VALUES
        ('child','first',0,4,100,100,'completed','FORBIDDEN'),
        ('child','second',5,9,110,115,'interrupted','FORBIDDEN'),
        ('child','pending',10,NULL,120,NULL,'running','FORBIDDEN');
    `);
    const index = readCodexIndex(state, history);
    expect(index.turnEvidence).toEqual(new Map([
      ["first", { threadId: "child", startOrdinal: 0, endOrdinal: 4, startedAt: 100, completedAt: 100, status: "completed" }],
      ["second", { threadId: "child", startOrdinal: 5, endOrdinal: 9, startedAt: 110, completedAt: 115, status: "interrupted" }],
    ]));
    expect(index.latestTurns).toEqual([{ threadId: "child", startedAt: "1970-01-01T00:02:00.000Z", status: "running" }]);
    expect(index.turnActivity.get("child")).toHaveLength(5);
  });

  it("discards every appearance of an ambiguous ID even across threads or malformed rows", () => {
    const { state, history } = fixture(schema + `
      INSERT INTO thread_turns VALUES
        ('child','duplicate',0,4,100,101,'completed',NULL),
        ('other','duplicate',1,5,101,102,'completed',NULL),
        ('child','duplicate',6,8,103,104,'interrupted',NULL),
        (NULL,'bad-first',0,NULL,100,NULL,'running',NULL),
        ('child','bad-first',9,12,105,106,'completed',NULL),
        ('child','bad-last',13,16,107,108,'completed',NULL),
        ('other','bad-last',17,NULL,109,NULL,'running',NULL);
    `);
    expect(readCodexIndex(state, history).turnEvidence.size).toBe(0);
  });

  it("excludes invalid identifiers, bounds, times and statuses", () => {
    const { state, history } = fixture(schema + `
      INSERT INTO thread_turns VALUES
        ('child',' ',1,5,100,101,'completed',NULL),
        ('','empty-thread',1,5,100,101,'completed',NULL),
        ('child','negative',-1,5,100,101,'completed',NULL),
        ('child','reversed',5,4,100,101,'completed',NULL),
        ('child','fraction',5,6.1,100,101,'completed',NULL),
        ('child','missing-end',5,NULL,100,101,'completed',NULL),
        ('child','missing-start',5,9,NULL,101,'completed',NULL),
        ('child','earlier-end',5,9,100,99,'completed',NULL),
        ('child','unknown',5,9,100,101,'new-status',NULL);
    `);
    expect(readCodexIndex(state, history).turnEvidence.size).toBe(0);
  });

  it("supports missing history or a legacy schema without the end ordinal", () => {
    const { state, history } = fixture(`
      CREATE TABLE thread_turns (thread_id TEXT, turn_id TEXT, rollout_ordinal INTEGER, started_at INTEGER, status TEXT);
      INSERT INTO thread_turns VALUES ('child','legacy',0,100,'completed');
    `);
    expect(readCodexIndex(state).turnEvidence.size).toBe(0);
    const index = readCodexIndex(state, history);
    expect(index.turnEvidence.size).toBe(0);
    expect(index.turnActivity.get("child")).toEqual(["1970-01-01T00:01:40.000Z"]);
    expect(index.latestTurns).toHaveLength(1);
  });
});
