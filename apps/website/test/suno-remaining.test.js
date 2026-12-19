import assert from "node:assert/strict";
import test from "node:test";
import { sunoRemaining, sunoResetLabel } from "../src/suno-remaining.js";

const observedAt = "2026-12-01T20:00:00Z";
const seen = Date.parse(observedAt);
const monthly = { scope: "monthly", remaining: 650, allowance: 2500, observedAt, resetsAt: "2026-12-08T21:30:00Z" };

test("monthly Suno readings preserve zero, full and partial balances and optional fields", () => {
  for (const remaining of [0, 650, 2500]) {
    assert.deepEqual(sunoRemaining({ ...monthly, remaining, privateField: "ignored" }, seen), {
      remaining, allowance: 2500, monthly: true, observedAt, resetsAt: monthly.resetsAt, estimatedResetDate: null, stale: false, expired: false,
    });
  }
  assert.deepEqual(sunoRemaining({ scope: "monthly", remaining: 40, observedAt }, seen), {
    remaining: 40, allowance: null, monthly: true, observedAt, resetsAt: null, estimatedResetDate: null, stale: false, expired: false,
  });
});

test("a combined balance never inherits a monthly allowance or reset", () => {
  assert.deepEqual(sunoRemaining({ ...monthly, scope: "balance", remaining: 3000, estimatedResetDate: "2026-12-04" }, seen), {
    remaining: 3000, allowance: null, monthly: false, observedAt, resetsAt: null, estimatedResetDate: null, stale: false, expired: false,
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

const zone = "America/Denver";
const estimate = { ...monthly, resetsAt: undefined, estimatedResetDate: "2027-01-11" };

test("estimated reset counts reporting dates across a new year and retains stale status", () => {
  const now = Date.parse("2026-12-19T06:59:00Z"); // Still December 18 in Denver.
  const reading = sunoRemaining(estimate, now);
  assert.equal(reading.stale, true);
  assert.equal(sunoResetLabel(reading, zone, now), "Est. reset Jan 11 · in 24 days");
  assert.equal(sunoResetLabel(reading, zone, now + 60_000), "Est. reset Jan 11 · in 23 days");
  assert.equal(sunoResetLabel(reading, zone, Date.parse("2027-01-11T06:59:00Z")), "Est. reset Jan 11 · tomorrow");
  assert.equal(sunoResetLabel(reading, zone, Date.parse("2027-01-11T07:00:00Z")), "Est. reset Jan 11 · today");
});

test("passing an estimate calls for a refresh without expiring a fresh balance", () => {
  const observedAt = "2027-01-12T06:59:00Z";
  const now = Date.parse(observedAt) + 60_000;
  const reading = sunoRemaining({ ...estimate, observedAt }, now);
  assert.equal(reading.stale, false);
  assert.equal(reading.expired, false);
  assert.equal(reading.remaining, 650);
  assert.match(sunoResetLabel(reading, zone, now), /date passed, refresh needed/);
});

test("both daylight-saving changes count a single calendar day", () => {
  for (const [today, tomorrow] of [["2027-03-14", "2027-03-15"], ["2027-11-07", "2027-11-08"]]) {
    const now = Date.parse(today + "T12:00:00Z");
    const reading = sunoRemaining({ ...estimate, estimatedResetDate: tomorrow }, now);
    assert.match(sunoResetLabel(reading, zone, now), / · tomorrow$/);
  }
});

test("provider reset takes precedence and invalid estimates are ignored", () => {
  const reading = sunoRemaining({ ...monthly, estimatedResetDate: estimate.estimatedResetDate }, seen);
  assert.equal(reading.estimatedResetDate, null);
  assert.match(sunoResetLabel(reading, zone, seen), /^Resets Dec 8.* · in 7 days$/);
  for (const estimatedResetDate of ["2027-02-29", "2027-01-11T00:00:00Z", "invalid", null]) {
    const unknown = sunoRemaining({ ...estimate, estimatedResetDate }, seen);
    assert.equal(sunoResetLabel(unknown, zone, seen), null);
  }
});
