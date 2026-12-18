import assert from "node:assert/strict";
import test from "node:test";
import { sunoRemaining } from "../src/suno-remaining.js";

const observedAt = "2026-12-01T20:00:00Z";
const seen = Date.parse(observedAt);
const monthly = { scope: "monthly", remaining: 650, allowance: 2500, observedAt, resetsAt: "2026-12-08T21:30:00Z" };

test("monthly Suno readings preserve zero, full and partial balances and optional fields", () => {
  for (const remaining of [0, 650, 2500]) {
    assert.deepEqual(sunoRemaining({ ...monthly, remaining, privateField: "ignored" }, seen), {
      remaining, allowance: 2500, monthly: true, observedAt, resetsAt: monthly.resetsAt, stale: false, expired: false,
    });
  }
  assert.deepEqual(sunoRemaining({ scope: "monthly", remaining: 40, observedAt }, seen), {
    remaining: 40, allowance: null, monthly: true, observedAt, resetsAt: null, stale: false, expired: false,
  });
});

test("a combined balance never inherits a monthly allowance or reset", () => {
  assert.deepEqual(sunoRemaining({ ...monthly, scope: "balance", remaining: 3000 }, seen), {
    remaining: 3000, allowance: null, monthly: false, observedAt, resetsAt: null, stale: false, expired: false,
  });
});

test("an open page ages the source reading and stops claiming current credits at reset", () => {
  assert.equal(sunoRemaining(monthly, seen + 35 * 60_000 - 1).stale, false);
  assert.equal(sunoRemaining(monthly, seen + 35 * 60_000).stale, true);
  const reset = seen + 60_000;
  const ending = { ...monthly, resetsAt: new Date(reset).toISOString() };
  assert.equal(sunoRemaining(ending, reset - 1).expired, false);
  const previous = sunoRemaining(ending, reset);
  assert.equal(previous.expired, true);
  assert.equal(previous.remaining, 650);
});

test("missing, future and inconsistent readings cannot imply a balance", () => {
  assert.equal(sunoRemaining(undefined, seen), null);
  assert.equal(sunoRemaining(monthly, seen - 1), null);
  for (const change of [
    { scope: "unknown" }, { observedAt: null }, { observedAt: "2026-12-01" }, { resetsAt: "bad date" }, { resetsAt: observedAt },
    { remaining: null }, { remaining: "0" }, { remaining: -1 }, { remaining: 1.5 }, { remaining: 2501 },
    { allowance: 0, remaining: 0 }, { allowance: 2500.5 }, { allowance: "2500" },
  ]) assert.equal(sunoRemaining({ ...monthly, ...change }, seen), null);
});
