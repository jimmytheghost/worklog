import assert from "node:assert/strict";
import test from "node:test";

import { accountSeries, recentObservations, tokenHeadline, withAccountDays } from "../src/account-tokens.js";
import { selectRange } from "../src/date-ranges.js";
import { buildMetricSeries, metricSummary, seriesCsv } from "../src/metric-series.js";
import { historyRows } from "../src/work-history.js";
import { tokenRecap } from "../src/week-recap.js";
import { heatmapValue } from "../src/heatmap-metrics.js";

const observedAt = "2026-12-04T01:00:00.000Z";
const now = Date.parse(observedAt);
const dates = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"];
const [start, middle, zero, end] = dates;
const local = dates.map((date, i) => ({
  date, tokens: [40, 22, 30, 7][i], tokensKnowledge: "partial", partialMetrics: ["tokens", "agents"],
  agents: 1, subagents: 0, staleMetrics: ["tokens", "agents"],
}));
const report = {
  observedAt, lifetimeTokens: 100, daily: [{date: zero, tokens: 0}, {date: start, tokens: 100}],
  peakDailyTokens: 100, currentStreakDays: 0, longestStreakDays: 2,
};
const account = accountSeries(report, now);
const merged = withAccountDays(local, account);
const range = (days, a = start, b = end) => selectRange([], days, {start: a, end: b}, end);

test("lifetime and daily account records stay independent from local and rolling observations", () => {
  const all = range(merged);
  assert.deepEqual(tokenHeadline(all, account, "all"), {value: 100, label: "Lifetime", partial: false, stale: false});
  assert.equal(tokenHeadline(all, account, "custom").partial, true);
  assert.equal(tokenHeadline(range(merged, middle, middle), account, "today").value, null);
  assert.equal(tokenHeadline(range(merged, zero, zero), account, "today").value, 0);
  assert.equal(tokenHeadline(range(local, start, start), null, "custom").value, 40);
  assert.equal(tokenHeadline(range(local, start, start), account, "24h").label, "Observed");
  assert.deepEqual(merged.map(d => d.tokens), [100, null, 0, null]);
  assert.deepEqual(local.map(d => d.tokens), [40, 22, 30, 7]);
  assert.deepEqual(merged[0].partialMetrics, ["agents"]);
  assert.deepEqual(merged[0].staleMetrics, ["agents"]);
  assert.equal(account.streak, 0);
  assert.equal(account.last, zero);
  assert.deepEqual(recentObservations(local, account, {start, end}), {start: end, end, tokens: 7, partial: true, stale: true});
  assert.equal(recentObservations(local, account, {start, end: zero}), null);
});

test("corrections replace the whole provider response and replays never add overlapping readings", () => {
  const next = accountSeries({...report, lifetimeTokens: 105, daily: [{date: start, tokens: 105}]}, now);
  const once = withAccountDays(merged, next);
  const twice = withAccountDays(once, next);
  assert.deepEqual(twice, once);
  assert.deepEqual(twice.map(d => d.tokens), [105, null, null, null]);
  assert.equal(tokenHeadline(range(twice), next, "all").value, 105);
  const switched = accountSeries({observedAt, lifetimeTokens: 9, daily: null}, now);
  const blank = range(withAccountDays(local, switched));
  assert.equal(blank.tokens, null);
  assert.equal(tokenHeadline(blank, switched, "all").value, 9);
  assert.equal(tokenHeadline(blank, switched, "30").value, null);
});

test("legacy reports remain local and malformed or repeated dates cannot invent daily observations", () => {
  for (const legacy of [null, {}, undefined, {observedAt, daily: []}, {...report, observedAt: "bad"}]) {
    assert.equal(accountSeries(legacy, now), null);
    assert.equal(withAccountDays(local, accountSeries(legacy, now)), local);
  }
  const mixed = accountSeries({...report, lifetimeTokens: null, daily: [
    ...report.daily, {date: start, tokens: 100}, {date: middle, tokens: -4},
    {date: "2026-11-31", tokens: 999}, {date: end, tokens: "123"}, null,
  ]}, now + 35 * 60_000);
  assert.equal(mixed.last, zero);
  assert.equal(mixed.stale, true);
  assert.equal(mixed.daily.has("2026-11-31"), false);
  const points = withAccountDays(local, mixed);
  assert.deepEqual(points.map(d => d.tokens), [null, null, 0, null]);
  assert.equal(tokenHeadline(range(points), mixed, "all").value, 0);
  const daily = buildMetricSeries({days: points}, "tokens", {start, end, group: "day"});
  assert.equal(daily.some(point => point.stale), true);
});

test("Daily totals, heatmap, week, history, grouped chart and exported dates agree on account observations", () => {
  const daily = buildMetricSeries({days: merged}, "tokens", {start, end, group: "day"});
  const stats = metricSummary(daily, "tokens");
  assert.equal(stats.total, 100);
  assert.equal(stats.average, 50);
  assert.equal(daily.some(point => point.stale), false);
  assert.equal(heatmapValue(merged[1], "tokens"), null);
  assert.equal(heatmapValue(merged[0], "tokens"), 100);
  assert.equal(heatmapValue(merged[0], "all"), 1);
  assert.equal(tokenRecap(merged, start, end).tokens, 100);
  const rows = historyRows(range(merged));
  assert.match(rows.at(-1).subject, /^Account tokens 100/);
  const points = buildMetricSeries({days: merged}, "tokens", {start, end, group: "month"});
  assert.deepEqual(points.map(p => p.value), [100, 0]);
  assert.equal(points[1].partial, true);
  assert.equal(points[0].stale, undefined);
  const csv = seriesCsv(points, "tokens", undefined, "account");
  assert.match(csv, /tokens,quality,source/);
  assert.match(csv, /2026-12-01,2026-12-03,0,partial,account/);
  assert.match(seriesCsv(points, "tokens", undefined, "local"), /partial,local/);
  assert.throws(() => seriesCsv(points, "tokens", undefined, "=private"), /Unknown token source/);
});
