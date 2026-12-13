import assert from "node:assert/strict";
import test from "node:test";
import { activeDays, compareMetric, previousRange } from "../src/comparison.js";

const prior = (start, end, selection, today = "2026-12-12", earliest = "2023-01-01") =>
  previousRange({ start, end }, selection, today, earliest);

test("calendar month selection includes all of the previous month, even across leap days and January", () => {
  assert.deepEqual(prior("2024-03-01", "2024-03-31", "2024-03"),
    { start: "2024-02-01", end: "2024-02-29", open: false });
  assert.deepEqual(prior("2026-02-01", "2026-02-28", "2026-02"),
    { start: "2026-01-01", end: "2026-01-31", open: false });
  assert.deepEqual(prior("2026-01-01", "2026-01-31", "2026-01"),
    { start: "2025-12-01", end: "2025-12-31", open: false });
});

test("rolling and custom comparisons use equal calendar lengths across daylight saving transitions", () => {
  assert.deepEqual(prior("2026-03-06", "2026-03-12", "7"),
    { start: "2026-02-27", end: "2026-03-05", open: false });
  assert.deepEqual(prior("2026-11-01", "2026-11-30", "custom"),
    { start: "2026-10-02", end: "2026-10-31", open: false });
  assert.deepEqual(prior("2026-12-12", "2026-12-12", "today"),
    { start: "2026-12-11", end: "2026-12-11", open: true });
});

test("month in progress uses matching day numbers or declines an unavailable baseline", () => {
  assert.deepEqual(prior("2026-12-01", "2026-12-12", "2026-12"),
    { start: "2026-11-01", end: "2026-11-12", open: true });
  assert.equal(prior("2026-03-01", "2026-03-30", "2026-03", "2026-03-30"), null);
});

test("no fabricated baseline for All, rolling 24 hours, invalid dates, or truncated history", () => {
  for (const mode of ["all", "24h"]) assert.equal(prior("2026-06-01", "2026-06-30", mode), null);
  assert.equal(prior("2026-06-01", "2026-06-30", "2026-06", "2026-12-12", "2026-05-08"), null);
  assert.equal(prior("2026-02-29", "2026-03-01", "custom"), null);
  assert.equal(prior("2026-03-01", "2026-02-28", "custom"), null);
});

test("percentage changes require both closed and fully measured intervals and a positive baseline", () => {
  assert.equal(compareMetric(4, 0), "+4");
  assert.equal(compareMetric(10, 8), "+2 · +25%");
  assert.equal(compareMetric(0, 8), "−8 · −100%");
  assert.equal(compareMetric(8, 8), "No change");
  assert.equal(compareMetric(4, null), "Prior unavailable");
  assert.equal(compareMetric(null, 4), "Prior 4");
  assert.equal(compareMetric(4, 8, { partial: true }), "Prior 8");
  assert.equal(compareMetric(8, 4, { open: true }), "Prior 4");
});

test("active Git days distinguish missing, measured zero and overlap and exclude AI-only activity", () => {
  assert.equal(activeDays([]), null);
  assert.equal(activeDays([{ date: "2026-12-04", tokens: null }]), null);
  assert.equal(activeDays([{ date: "2026-12-04", tokens: 3, commits: 0, pushes: 0 }]), 0);
  assert.equal(activeDays([
    { date: "2026-12-04", tokens: 15 },
    { date: "2026-12-05", agents: 1, pushes: 4 },
    { date: "2026-12-05", commits: 9 },
    { date: "2026-12-06", subagents: 1 },
    { date: "2026-12-07", agents: 0, commits: 2 },
  ]), 2);
});
