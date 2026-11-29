import assert from "node:assert/strict";
import test from "node:test";
import { usageRemaining, windowLabel } from "../src/usage-remaining.js";

const now = Date.parse("2026-11-29T21:00:00Z");
const window = { durationMinutes: 10080, remainingPercent: 95, resetsAt: "2026-12-01T23:45:15Z" };
const report = { observedAt: "2026-11-29T20:55:00Z", windows: [window] };

test("real remaining values preserve exhausted zero and full allowance without adding accounts", () => {
  for (const remainingPercent of [0, 0.5, 95, 100]) {
    const windows = [{ ...window, remainingPercent }];
    assert.deepEqual(usageRemaining({ ...report, windows }, now), windows);
  }
  assert.deepEqual(usageRemaining(report, now), [window]);
});

test("missing, stale, future, expired and malformed reports cannot imply an allowance", () => {
  for (const value of [null, {}, { ...report, observedAt: "invalid" },
    { ...report, observedAt: "2026-11-29T20:25:00Z" },
    { ...report, observedAt: "2026-11-29T21:00:01Z" }]) {
    assert.deepEqual(usageRemaining(value, now), []);
  }
  for (const invalid of [null, { ...window, remainingPercent: -1 }, { ...window, remainingPercent: 101 },
    { ...window, remainingPercent: "95" }, { ...window, remainingPercent: NaN },
    { ...window, durationMinutes: null }, { ...window, resetsAt: null },
    { ...window, resetsAt: "2026-11-29T21:00:00Z" }]) {
    assert.deepEqual(usageRemaining({ ...report, windows: [invalid] }, now), []);
  }
  // A page left open must expire without assuming the account refilled at reset.
  assert.deepEqual(usageRemaining(report, now + 35 * 60_000), []);
});

test("window labels use reported durations rather than assumed five-hour and weekly windows", () => {
  assert.equal(windowLabel(300), "5-hour");
  assert.equal(windowLabel(10080), "Weekly");
  assert.equal(windowLabel(1440), "1-day");
  assert.equal(windowLabel(30), "30-minute");
});
