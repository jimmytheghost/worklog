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
