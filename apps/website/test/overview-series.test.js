import assert from "node:assert/strict";
import test from "node:test";
import { selectRange } from "../src/date-ranges.js";
import { buildOverviewSeries, overviewInterval, overviewSelection } from "../src/overview-series.js";

const start = "2026-11-01", end = "2026-11-02";
const month = { month: "2026-11", projects: [{ name: "Alpha", activity: [
  { date: start, kind: "commit" }, { date: end, kind: "commit" }, { date: end, kind: "commit" },
  { date: start, kind: "push" }, { date: end, kind: "push" }, { date: end, kind: "push" },
] }] };
const days = [
  { date: start, commits: 1, pushes: 1, agents: 0, subagents: 0, tokens: 1_000_000_000, tokensKnowledge: "complete" },
  { date: end, commits: 2, pushes: 2, agents: 4, subagents: 0, tokens: 500_000_000, tokensKnowledge: "complete" },
];
const values = points => points.map(point => point.value);

test("toggling lines preserves metric order and keeps Overall independent of the mix", () => {
  const bounds = { start, end };
  const series = buildOverviewSeries(selectRange([month], days, bounds, end), bounds, "day");
  const enabled = new Set();
  assert.deepEqual(overviewSelection(series, enabled), { visible: [], singleMetric: null, missing: true });
  enabled.add("overall");
  assert.deepEqual(overviewSelection(series, enabled), { visible: ["overall"], singleMetric: null, missing: false });
  enabled.add("agents").add("commits");
  assert.deepEqual(overviewSelection(series, enabled), {
    visible: ["commits", "agents", "overall"], singleMetric: null, missing: false,
  });
  enabled.delete("overall");
  assert.deepEqual(overviewSelection(series, enabled), {
    visible: ["commits", "agents"], singleMetric: null, missing: false,
  });
  assert.deepEqual(values(series.overall), [50, 75]);
});

test("only enabled lines determine whether there is data, including measured zeroes", () => {
  const bounds = { start, end };
  const gaps = days.map(day => ({ ...day, tokens: null, tokensKnowledge: "unknown" }));
  const series = buildOverviewSeries(selectRange([month], gaps, bounds, end), bounds, "day");
  assert.deepEqual(overviewSelection(series, new Set(["tokens"])), {
    visible: ["tokens"], singleMetric: "tokens", missing: true,
  });
  assert.deepEqual(overviewSelection(series, new Set(["tokens", "commits"])), {
    visible: ["commits", "tokens"], singleMetric: null, missing: false,
  });
  assert.deepEqual(values(series.subagents), [0, 0]);
  assert.deepEqual(overviewSelection(series, new Set(["subagents"])), {
    visible: ["subagents"], singleMetric: "subagents", missing: false,
  });
});

test("overall weights each metric equally at its own scale, including measured all-zero series", () => {
  const bounds = { start, end };
  const selected = selectRange([month], days, bounds, end);
  const series = buildOverviewSeries(selected, bounds, "day");
  assert.deepEqual(values(series.overall), [50, 75]);
  assert.deepEqual(values(series.tokens), [1_000_000_000, 500_000_000]);
  assert.deepEqual(series.overall.map(point => point.partial), [false, false]);
  const monthly = buildOverviewSeries(selected, bounds, "month");
  assert.deepEqual(values(monthly.projects), [1]);
  assert.deepEqual(values(monthly.commits), [3]);
});

test("overall excludes unknowns, preserves gaps and zeroes, and reports partial and stale evidence", () => {
  const bounds = { start, end: "2026-11-05" };
  const selected = selectRange([month], [
    days[0], { ...days[1], tokensKnowledge: "partial", staleMetrics: ["tokens"] },
    { date: "2026-11-03", agents: 2 }, { date: "2026-11-04", agents: 0 },
  ], bounds, bounds.end);
  const { overall } = buildOverviewSeries(selected, bounds, "day");
  assert.deepEqual(values(overall), [50, 75, 50, 0, null]);
  assert.equal(overall[1].partial, true);
  assert.equal(overall[1].stale, true);
  assert.equal(overall[2].partial, true);
});

test("legacy monthly tokens stay out of clipped months and aligned daily or weekly buckets", () => {
  const bounds = { start, end };
  const months = [{ ...month, tokens: 900 }];
  const selected = selectRange(months, [], bounds, end);
  assert.deepEqual(values(buildOverviewSeries(selected, bounds, "month").tokens), [900]);
  for (const group of ["day", "week"]) {
    const series = buildOverviewSeries(selected, bounds, group);
    for (const points of Object.values(series)) assert.deepEqual(points.map(p => p.date), [start, end]);
    assert.deepEqual(values(series.tokens), [null, null]);
  }
  const clipped = selectRange(months, [], bounds, "2026-11-03");
  assert.deepEqual(values(buildOverviewSeries(clipped, bounds, "month").tokens), [null]);
});

test("rolling 24h uses exact window totals once, even when the interval spans two dates", () => {
  const bounds = { start, end, mode: "today" };
  const selected = {
    projectCount: 1, totals: { commits: 3, pushes: 2, agents: 1, subagents: 0 },
    tokens: 51, partialMetrics: ["tokens"], stale: true, days,
  };
  const series = buildOverviewSeries(selected, bounds, "day");
  assert.deepEqual(values(series.commits), [3]);
  assert.deepEqual(values(series.tokens), [51]);
  assert.equal(series.overall[0].partial, true);
  assert.equal(series.overall[0].stale, true);
});

test("monthly local tokens never force a standalone Git trend to use month buckets", () => {
  const bounds = { start, end };
  const legacy = days.map(({tokens, tokensKnowledge, ...day}) => day);
  const selected = selectRange([{...month, tokens: 900}], legacy, bounds, end);
  const visible = new Set(["commits", "tokens"]);
  assert.deepEqual(overviewInterval(selected, bounds, visible, "day"), {group: "month", locked: true});
  visible.delete("tokens");
  const interval = overviewInterval(selected, bounds, visible, "day");
  assert.deepEqual(interval, {group: "day", locked: false});
  const series = buildOverviewSeries(selected, bounds, interval.group);
  assert.deepEqual(values(series.commits), [1, 2]);
  assert.deepEqual(values(series.tokens), [null, null]);
  visible.add("tokens");
  assert.deepEqual(overviewInterval(selected, bounds, visible, "week"), {group: "month", locked: true});
  assert.deepEqual(overviewInterval(selectRange([month], days, bounds, end), bounds, visible, "week"),
    {group: "week", locked: false});
});

test("a single calendar day and a rolling window have one interval", () => {
  for (const bounds of [{ start, end: start }, { start, end, mode: "today" }]) {
    assert.deepEqual(overviewInterval({tokens: 4}, bounds, new Set(["tokens"]), "month"),
      {group: "day", locked: true});
  }
});
