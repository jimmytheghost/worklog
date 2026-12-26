import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CodexAccountUsageSnapshot, CodexRateLimitWindow } from "@agent-dashboard/domain";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readAllowance, recordAllowance } from "../src/allowance-history.js";
import { openStorage, type Storage } from "../src/index.js";

const first = "2026-12-01T14:00:00.000Z";
const reset = "2026-12-01T15:00:00.000Z";
const window: CodexRateLimitWindow = { usedPercent: 22.5, windowDurationMinutes: 300, resetsAt: reset };

function snapshot(primary: CodexRateLimitWindow = window, observedAt = first): CodexAccountUsageSnapshot {
  return {
    sourceInstanceId: "synthetic-source", observedAt, planType: "test-plan",
    bankedResetCount: 9, credits: { balance: "123", hasCredits: true, unlimited: false },
    tokenUsage: {
      lifetimeTokens: 9000, peakDailyTokens: 123, longestRunningTurnSeconds: null,
      currentStreakDays: null, longestStreakDays: null, daily: null,
    },
    rateLimits: [{
      limitId: "codex", limitName: null, planType: null, primary,
      secondary: null, credits: null, individualLimit: null,
      spendControlReached: null, rateLimitReachedType: null,
    }],
  };
}

describe("official Codex allowance observations", () => {
  let storage: Storage;
  beforeEach(() => {
    storage = openStorage({ filename: ":memory:" });
    for (const id of ["one", "two"]) storage.upsertSource({ id, system: "codex_account", immutableSourceId: id });
  });
  afterEach(() => storage.close());

  it("groups windows by observation, deduplicates replay, and projects only numeric windows and times", () => {
    const data = snapshot();
    data.rateLimits[0]!.secondary = { windowDurationMinutes: 10080, usedPercent: 100, resetsAt: reset };
    data.rateLimits.push({ ...data.rateLimits[0]!, limitId: "another-model" });
    recordAllowance(storage.sqlite, "one", data);
    recordAllowance(storage.sqlite, "one", data);
    expect(readAllowance(storage.sqlite, "one")).toEqual([{ observedAt: first, windows: [
      { durationMinutes: 300, remainingPercent: 77.5, resetsAt: reset },
      { durationMinutes: 10080, remainingPercent: 0, resetsAt: reset },
    ] }]);
  });

  it("preserves gaps, resets and full allowance in time order without combining sources", () => {
    const after = "2026-12-01T16:10:00.000Z", next = "2026-12-01T20:00:00.000Z";
    recordAllowance(storage.sqlite, "one", snapshot({ ...window, usedPercent: 0, resetsAt: next }, after));
    recordAllowance(storage.sqlite, "two", snapshot({ ...window, usedPercent: 75 }));
    recordAllowance(storage.sqlite, "one", snapshot());
    expect(readAllowance(storage.sqlite, "one")).toEqual([
      { observedAt: first, windows: [{ durationMinutes: 300, remainingPercent: 77.5, resetsAt: reset }] },
      { observedAt: after, windows: [{ durationMinutes: 300, remainingPercent: 100, resetsAt: next }] },
    ]);
    expect(readAllowance(storage.sqlite, "two")[0]?.windows[0]?.remainingPercent).toBe(25);
  });

  it("shows a fresh series when returning to a previous account", () => {
    const second = "2026-12-01T14:15:00.000Z", third = "2026-12-01T14:30:00.000Z";
    storage.upsertCodexAccountUsage("one", snapshot());
    storage.upsertCodexAccountUsage("two", { ...snapshot(window, second), sourceInstanceId: "synthetic-other" });
    expect(storage.queryAllowanceHistory().map(row => row.observedAt)).toEqual([second]);
    storage.upsertCodexAccountUsage("one", snapshot(window, third));
    expect(storage.queryAllowanceHistory().map(row => row.observedAt)).toEqual([third]);
    expect(readAllowance(storage.sqlite, "one").map(row => row.observedAt)).toEqual([first, third]);
  });

  it("keeps endpoints of an uninterrupted flat run and preserves gaps, changes and resets", () => {
    const at = (time: string) => `2026-12-01T${time}:00.000Z`;
    const same = { ...window, resetsAt: at("21:00") };
    for (const time of ["14:00", "14:05", "14:10", "14:30", "14:35", "15:11"]) {
      storage.upsertCodexAccountUsage("one", snapshot(same, at(time)));
    }
    storage.upsertCodexAccountUsage("one", snapshot({ ...same, usedPercent: 30 }, at("15:12")));
    storage.upsertCodexAccountUsage("one", snapshot({ ...same, usedPercent: 30, resetsAt: at("22:00") }, at("15:14")));
    expect(storage.sqlite.prepare("SELECT COUNT(*) FROM codex_allowance_history").pluck().get()).toBe(5);
    expect(storage.queryAllowanceHistory().map(row => row.observedAt)).toEqual(
      ["14:00", "14:30", "14:35", "15:11", "15:12", "15:14"].map(at),
    );
  });

  it("rejects a late or replayed account response without changing the current window or series", () => {
    const second = "2026-12-01T14:15:00.000Z";
    storage.upsertCodexAccountUsage("one", snapshot(window, second));
    storage.upsertCodexAccountUsage("one", snapshot({ ...window, usedPercent: 100 }, second));
    storage.upsertCodexAccountUsage("one", snapshot());
    storage.upsertCodexAccountUsage("two", snapshot());
    expect(storage.getCodexAccountUsage()).toEqual(snapshot(window, second));
    expect(storage.queryAllowanceHistory()).toEqual([{ observedAt: second, windows: [
      { durationMinutes: 300, remainingPercent: 77.5, resetsAt: reset },
    ] }]);
  });

  it("ignores missing, non-default or ambiguous buckets and conflicting series", () => {
    const data = snapshot();
    const bucket = data.rateLimits[0]!;
    for (const rateLimits of [[], [{ ...bucket, limitId: "other" }], [bucket, bucket],
      [{ ...bucket, secondary: { ...window, usedPercent: 1 } }]]) {
      recordAllowance(storage.sqlite, "one", { ...data, rateLimits });
    }
    expect(readAllowance(storage.sqlite, "one")).toEqual([]);
  });

  it("skips invalid counters, expired windows and malformed dates while retaining a valid sibling", () => {
    for (const overrides of [
      { usedPercent: -1 }, { usedPercent: 101 }, { usedPercent: NaN },
      { windowDurationMinutes: null }, { windowDurationMinutes: 2.5 }, { windowDurationMinutes: 0 },
      { resetsAt: null }, { resetsAt: first }, { resetsAt: "2026-12-01T13:00:00Z" },
      { resetsAt: "2027-02-30T21:00:00.000Z" }, { resetsAt: "invalid" },
    ]) recordAllowance(storage.sqlite, "one", snapshot({ ...window, ...overrides }));
    recordAllowance(storage.sqlite, "one", snapshot(window, "invalid"));
    expect(readAllowance(storage.sqlite, "one")).toEqual([]);
    const data = snapshot({ ...window, resetsAt: null });
    data.rateLimits[0]!.secondary = window;
    recordAllowance(storage.sqlite, "one", data);
    expect(readAllowance(storage.sqlite, "one")[0]?.windows).toHaveLength(1);
  });
});

describe("banked reset evidence", () => {
  const at = (minute: number) => new Date(Date.parse(first) + minute * 60_000).toISOString();
  const reading = (minute: number, count: number | null, usedPercent = 10, deadline = 60) => ({
    ...snapshot({ ...window, usedPercent, resetsAt: at(deadline) }, at(minute)), bankedResetCount: count,
  });
  let storage: Storage;
  beforeEach(() => {
    storage = openStorage({ filename: ":memory:" });
    for (const id of ["one", "two"]) storage.upsertSource({ id, system: "codex_account", immutableSourceId: id });
  });
  afterEach(() => storage.close());

  const markers = () => storage.queryAllowanceHistory()
    .filter(row => row.windows.some(w => w.bankedResetUsed)).map(row => row.observedAt);
  const counts = () => storage.sqlite.prepare(
    "SELECT available_count FROM codex_banked_reset_history ORDER BY observed_at",
  ).pluck().all();

  it("keeps real count observations across compacted endpoints, zero, grants, replay and corrections", () => {
    for (const sample of [reading(0, 0), reading(5, 1), reading(10, 1), reading(15, 0, 1), reading(15, 1),
      reading(5, 0), reading(20, 0, 1), reading(25, 0, 2), reading(30, 0, 0, 90)]) {
      storage.upsertCodexAccountUsage("one", sample);
    }
    expect(counts()).toEqual([0, 1, 0]);
    expect(markers()).toEqual([at(15)]);
    expect(storage.queryAllowanceHistory().map(row => row.observedAt))
      .toEqual([0, 10, 15, 20, 25, 30].map(at));
    expect(JSON.stringify(storage.queryAllowanceHistory())).not.toMatch(/available_count|bankedResetCount|confirmed_at/);
  });

  it("keeps unknown counts distinct from zero and never moves a spend to a later rise", () => {
    for (const sample of [reading(0, 1), reading(5, null), reading(10, 0, 0), reading(15, 1),
      reading(20, 0), reading(25, 0, 0), reading(30, -1), reading(35, 1.5), reading(40, 2 ** 53)]) {
      storage.upsertCodexAccountUsage("one", sample);
    }
    expect(counts()).toEqual([1, null, 0, 1, 0, null]);
    expect(markers()).toEqual([]);
  });

  it("requires adjacent valid readings of the same account and duration", () => {
    storage.upsertCodexAccountUsage("one", reading(0, 1));
    storage.upsertCodexAccountUsage("two", reading(5, 1));
    storage.upsertCodexAccountUsage("one", reading(10, 0, 0));
    storage.upsertCodexAccountUsage("one", reading(15, 1));
    storage.upsertCodexAccountUsage("one", { ...reading(20, 1), rateLimits: [] });
    storage.upsertCodexAccountUsage("one", reading(25, 0, 0));
    expect(counts()).toEqual([1, 1, 0, 1, 0]);
    expect(markers()).toEqual([]);
    expect(readAllowance(storage.sqlite, "one").flatMap(row => row.windows).some(w => w.bankedResetUsed)).toBe(false);
  });

  it("separates scheduled gains from a banked reset on another window", () => {
    for (const sample of [reading(0, 1), reading(60, 0, 0, 360)]) {
      sample.rateLimits[0]!.secondary = { ...window, windowDurationMinutes: 10080,
        usedPercent: sample.bankedResetCount ? 2 : 0, resetsAt: at(10000) };
      storage.upsertCodexAccountUsage("one", sample);
    }
    expect(storage.queryAllowanceHistory().at(-1)?.windows.map(w => w.bankedResetUsed)).toEqual([undefined, true]);
  });

  it("only associates a recovered drop with the user-confirmed reading in its interval", () => {
    for (const sample of [reading(0, 1), reading(5, null, 0), reading(10, null, 2), reading(15, 0, 0)]) {
      storage.upsertCodexAccountUsage("one", sample);
    }
    expect(markers()).toEqual([]);
    const confirm = storage.sqlite.prepare(`
      UPDATE codex_banked_reset_history SET previous_start = ?, confirmed_at = ? WHERE observed_at = ?
    `);
    expect(() => confirm.run(at(0), at(20), at(15))).toThrow();
    confirm.run(at(0), at(5), at(15));
    expect(markers()).toEqual([at(5)]);
    expect(readAllowance(storage.sqlite, "one", at(0)).some(r => r.windows[0]?.bankedResetUsed)).toBe(false);
    confirm.run(at(0), at(10), at(15));
    expect(markers()).toEqual([]);
  });

  it("seeds only the saved snapshot on upgrade and preserves the first real drop after restart", () => {
    const dir = mkdtempSync(join(tmpdir(), "worklog-bank-test-"));
    try {
      const filename = join(dir, "test.sqlite");
      const migrationsFolder = join(dir, "previous");
      cpSync(new URL("../drizzle", import.meta.url), migrationsFolder, { recursive: true });
      const journal = join(migrationsFolder, "meta", "_journal.json");
      const prior = JSON.parse(readFileSync(journal, "utf8"));
      prior.entries = prior.entries.filter((entry: { idx: number }) => entry.idx < 7);
      writeFileSync(journal, JSON.stringify(prior));
      storage.close();
      storage = openStorage({ filename, migrationsFolder });
      storage.upsertSource({ id: "one", system: "codex_account", immutableSourceId: "one" });
      storage.sqlite.prepare("INSERT INTO codex_account_state VALUES (?, ?, ?, ?)")
        .run("one", first, JSON.stringify(reading(0, 1)), first);
      storage.sqlite.prepare("INSERT INTO codex_allowance_history VALUES (?, ?, ?, ?, ?, ?)")
        .run("one", first, 300, 90, reset, first);
      storage.close();
      storage = openStorage({ filename });
      expect(counts()).toEqual([1]);
      storage.upsertCodexAccountUsage("one", reading(5, 0, 0));
      storage.close();
      storage = openStorage({ filename });
      expect(counts()).toEqual([1, 0]);
      expect(markers()).toEqual([at(5)]);
    } finally {
      storage.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
