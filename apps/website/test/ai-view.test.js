import assert from "node:assert/strict";
import test from "node:test";
import { agentRatios, allowanceSeries, comparisonDates, dailyStats, projectStats } from "../src/ai-view.js";

const range = { start: "2026-12-01", end: "2026-12-04" };
const zone = "America/Denver";

test("recent averages exclude the open date and filtered baselines exclude the selection", () => {
  const bounds = { start: "2024-03-01", end: "2024-03-04" };
  assert.deepEqual(comparisonDates(bounds, "2024-01-01", true, 7), { start: "2024-02-26", end: "2024-03-03" });
  assert.deepEqual(comparisonDates(bounds, "2024-01-01", false, 7), { start: "2024-01-01", end: "2024-02-29" });
  assert.equal(comparisonDates(bounds, bounds.start, false, 7), null);
});

test("agent ratios match readings per device and date and count shared dates once", () => {
  const first = { months: [{
    month: "2026-12",
    agentDays: [
      { localDate: range.start, agents: 2, subagents: 1 },
      { localDate: "2026-12-02", agents: 3, subagents: 3 },
    ],
    tokenDays: [{ localDate: range.start, tokens: 180, tokensKnowledge: "partial" }],
  }] };
  const second = { months: [{
    month: "2026-12",
    agentDays: [
      { localDate: range.start, agents: 1, subagents: 1 },
      { localDate: "2026-12-03", agents: 2, subagents: 0 },
      { localDate: range.end, agents: 0, subagents: 2 },
    ],
    tokenDays: [
      { localDate: range.start, tokens: 120, tokensKnowledge: "complete" },
      { localDate: "2026-12-02", tokens: 900, tokensKnowledge: "complete" },
      { localDate: "2026-12-03", tokens: 600, tokensKnowledge: "unknown" },
      { localDate: range.end, tokens: 500, tokensKnowledge: "complete" },
    ],
  }] };
  const ratios = agentRatios([first, second], range, "");
  assert.equal(ratios.tokensPerAgent, 300 / 3);
  assert.equal(ratios.tokenDays, 1);
  assert.equal(ratios.subagentsPerAgent, 7 / 8);
  assert.equal(ratios.subagentShare, 7 / 15);
  assert.equal(ratios.agentDays, 4);
  const subagentsOnly = agentRatios([second], { start: range.end, end: range.end }, "");
  assert.equal(subagentsOnly.tokensPerAgent, null);
  assert.equal(subagentsOnly.subagentsPerAgent, null);
  assert.equal(subagentsOnly.subagentShare, 1);
});

test("project and date filters preserve measured zeroes and unavailable denominators", () => {
  const row = { name: "example/clock", localDate: range.start, agents: 2, subagents: 0, tokens: 0, tokensKnowledge: "complete" };
  const source = { months: [{ month: "2026-12", projectDays: [
    row,
    { ...row, name: "example/timer", tokens: 100, subagents: 2 },
    { ...row, localDate: "2026-12-05", tokens: 90, subagents: 1 },
  ] }] };
  const zero = agentRatios([source], range, row.name);
  assert.equal(zero.tokensPerAgent, 0);
  assert.equal(zero.subagentsPerAgent, 0);
  assert.equal(zero.subagentShare, 0);
  const missing = agentRatios([source], range, "example/absent");
  assert.equal(missing.tokensPerAgent, null);
  assert.equal(missing.subagentsPerAgent, null);
  assert.equal(missing.subagentShare, null);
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
