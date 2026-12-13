import assert from "node:assert/strict";
import test from "node:test";
import { allowanceSeries, dailyStats, projectStats, usageTracks } from "../src/ai-view.js";

const range = { start: "2026-12-01", end: "2026-12-04" };
const zone = "America/Denver";

test("daily tracks align legacy token gaps with measured agent zeroes and missing dates", () => {
  const empty = usageTracks([], range, "day");
  assert.deepEqual(empty.tokens.map(p => p.value), [null, null, null, null]);
  const tracks = usageTracks([{ date: range.start, agents: 0, subagents: 2 }], range, "day");
  for (const key of ["tokens", "agents", "subagents"]) {
    assert.deepEqual(tracks[key].map(p => p.date), ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
  }
  assert.deepEqual(tracks.tokens.map(p => p.value), [null, null, null, null]);
  assert.deepEqual(tracks.agents.map(p => p.value), [0, null, null, null]);
  assert.deepEqual(tracks.subagents.map(p => p.value), [2, null, null, null]);
});

test("weekly and monthly tracks clip to the same selection and retain each metric's coverage", () => {
  const bounds = { start: "2026-11-28", end: "2026-12-01" };
  const days = [
    { date: "2026-11-27", tokens: 99, tokensKnowledge: "complete" },
    { date: "2026-11-28", tokens: 0, tokensKnowledge: "complete", agents: 1 },
    { date: "2026-11-30", tokens: 8, tokensKnowledge: "complete", agents: 2, staleMetrics: ["agents"] },
    { date: "2026-12-01", tokens: 4, tokensKnowledge: "partial", agents: 3, subagents: 1 },
    { date: "2026-12-02", tokens: 99, tokensKnowledge: "complete" },
  ];
  const week = usageTracks(days, bounds, "week");
  const month = usageTracks(days, bounds, "month");
  for (const key of ["tokens", "agents", "subagents"]) {
    const intervals = points => points.map(p => [p.date, p.endDate]);
    assert.deepEqual(intervals(week[key]), [[bounds.start, "2026-11-29"], ["2026-11-30", bounds.end]]);
    assert.deepEqual(intervals(month[key]), [[bounds.start, "2026-11-30"], [bounds.end, bounds.end]]);
  }
  assert.deepEqual(week.tokens.map(p => [p.value, p.partial, !!p.stale]), [[0, true, false], [12, true, false]]);
  assert.deepEqual(week.agents.map(p => [p.value, p.partial, !!p.stale]), [[1, true, false], [5, false, true]]);
  assert.deepEqual(week.subagents.map(p => p.value), [null, 1]);
  assert.deepEqual(month.tokens.map(p => p.value), [8, 4]);
});

test("daily summaries retain measured zero, gaps, partial and stale, with the same denominator as the chart", () => {
  const rows = [
    { date: "2026-11-30", tokens: 170, tokensKnowledge: "complete" },
    { date: "2026-12-01", tokens: 0, tokensKnowledge: "complete" },
    { date: "2026-12-02", tokens: 120, tokensKnowledge: "partial", staleMetrics: ["tokens"] },
    { date: "2026-12-03", tokens: null, tokensKnowledge: "unknown" },
  ];
  const tokenStats = dailyStats(rows, "tokens", range);
  assert.equal(tokenStats.total, 120);
  assert.equal(tokenStats.average, 60);
  assert.equal(tokenStats.available, 2);
  assert.equal(tokenStats.missing, 2);
  assert.equal(tokenStats.peak.date, "2026-12-02");
  assert.equal(tokenStats.partial, 1);
  assert.equal(tokenStats.stale, true);
  const agents = dailyStats(rows, "agents", range);
  assert.equal(agents.peak, null);
  assert.equal(agents.average, null);
  assert.equal(agents.stale, false);
  assert.equal(dailyStats([{ date: "2026-12-01", agents: 3 }], "tokens", range).total, null);
});

test("project AI totals keep each recording device's contribution and avoid turning unknown tokens into zero", () => {
  const known = { localDate: "2026-12-01", agents: 1, subagents: 2, tokens: 120, tokensKnowledge: "complete" };
  const second = { ...known, agents: 0, subagents: 3, tokens: 50 };
  assert.deepEqual(projectStats({ aiDays: [known, second] }),
    { tokens: 170, agents: 1, subagents: 5, partial: false, stale: false });
  const unknown = { ...second, tokens: null, tokensKnowledge: "unknown" };
  assert.deepEqual(projectStats({ aiDays: [known, unknown], aiStale: true }),
    { tokens: 120, agents: 1, subagents: 5, partial: true, stale: true });
  assert.equal(projectStats({ aiDays: [unknown] }).tokens, null);
  assert.equal(projectStats({ aiDays: [] }), null);
});

const hourly = { durationMinutes: 60, remainingPercent: 90, resetsAt: "2026-12-01T08:00:00Z" };
const weekly = { durationMinutes: 10080, remainingPercent: 0, resetsAt: "2026-12-05T08:00:00Z" };
const sample = (time, ...windows) => ({ observedAt: "2026-12-01T" + time + ":00Z", windows });

test("allowance history uses Denver dates, keeps one expired historical sample, and does not smooth missing readings", () => {
  const reports = [
    sample("06:59", hourly),
    sample("07:00", hourly, weekly),
    sample("07:05", hourly),
    sample("07:10", weekly),
    sample("07:15", hourly, weekly),
    sample("07:20", { ...hourly, resetsAt: "2026-12-01T08:20:00Z" }),
    sample("07:55", { ...hourly, resetsAt: "2026-12-01T08:20:00Z" }),
    sample("07:55", { ...hourly, resetsAt: "2026-12-01T08:20:00Z" }),
  ];
  const result = allowanceSeries(reports.reverse(), range, zone);
  assert.deepEqual(result.get(60).map(p => p.connected), [false, true, false, false, false]);
  assert.deepEqual(result.get(10080).map(p => p.connected), [false, false, true]);
  assert.equal(result.get(10080)[0].remainingPercent, 0);
  const single = allowanceSeries(reports, { startAt: "2026-12-01T07:00:00Z", endAt: "2026-12-01T07:05:00Z" }, zone);
  assert.equal(single.get(60).length, 1);
  assert.equal(single.get(60)[0].remainingPercent, 90);
});

test("invalid or duplicate allowance windows do not produce readings", () => {
  assert.equal(allowanceSeries(undefined, range, zone).size, 0);
  assert.equal(allowanceSeries([
    sample("07:00", weekly, weekly),
    sample("07:05", { ...weekly, remainingPercent: 101 }),
    sample("08:00", hourly),
    { observedAt: "invalid", windows: [weekly] },
  ], range, zone).size, 0);
});
