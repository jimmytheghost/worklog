import assert from "node:assert/strict";
import test from "node:test";
import { allowanceCycleRows, allowanceLabels, allowanceScale, allowanceSeries, projectStats, sunoCycleRows, sunoLabels, sunoSeries } from "../src/ai-view.js";

const range = { start: "2026-12-01", end: "2026-12-04" };
const zone = "America/Denver";

test("allowance chart spans the readings, keeping flat values and both limits visible", () => {
  const ticks = (...values) => allowanceScale(values.map(remainingPercent => ({ remainingPercent })));
  assert.deepEqual(ticks(0), [0, 1, 2]);
  assert.deepEqual(ticks(100, 100), [98, 99, 100]);
  assert.deepEqual(ticks(87.5, 87.5), [87, 88, 89]);
  assert.deepEqual(ticks(92, 90, 86), [86, 89, 92]);
  assert.deepEqual(ticks(0, 37.2, 100), [0, 50, 100]);
});

test("project AI totals keep each recording device's contribution and avoid turning unknown tokens into zero", () => {
  const known = { localDate: "2026-12-01", agents: 1, subagents: 2, tokens: 120, tokensKnowledge: "complete" };
  const second = { ...known, agents: 0, subagents: 3, tokens: 50 };
  assert.deepEqual(projectStats({ aiDays: [known, second] }),
    { tokens: 170, agents: 1, subagents: 5, partialMetrics: [], staleMetrics: [] });
  const unknown = { ...second, tokens: null, tokensKnowledge: "unknown" };
  assert.deepEqual(projectStats({ aiDays: [known, unknown], aiStaleMetrics: ["agents"] }),
    { tokens: 120, agents: 1, subagents: 5, partialMetrics: ["tokens"], staleMetrics: ["agents"] });
  assert.equal(projectStats({ aiDays: [unknown] }).tokens, null);
  assert.equal(projectStats({ aiDays: [] }), null);
});

test("project quality belongs to the measured counter, including a measured zero", () => {
  const row = { agents: 1, subagents: 0, tokens: 150, tokensKnowledge: "complete" };
  assert.deepEqual(projectStats({
    aiDays: [row], aiPartialMetrics: ["agents", "subagents", "pushes"], aiStaleMetrics: ["commits"],
  }), { agents: 1, subagents: 0, tokens: 150, partialMetrics: ["agents", "subagents"], staleMetrics: [] });
  assert.deepEqual(projectStats({ aiDays: [{ ...row, tokensKnowledge: "partial", staleMetrics: ["tokens"] }] }),
    { agents: 1, subagents: 0, tokens: 150, partialMetrics: ["tokens"], staleMetrics: ["tokens"] });
  assert.deepEqual(projectStats({ aiDays: [{ ...row, agents: null }], aiPartialMetrics: ["agents"] }).partialMetrics, []);
});

test("a static allowance becomes historical on reset or after 35 minutes without a feed change", () => {
  const time = Date.parse("2026-12-01T07:15:00Z");
  const reset = time + 6 * 60_000;
  const point = { time, reset };
  const current = allowanceLabels(point, true, zone, reset - 1);
  assert.equal(current.caption, "remaining");
  assert.match(current.reset, /^Resets Dec 1.*12:21.*AM · today$/);
  const expired = allowanceLabels(point, true, zone, reset);
  assert.equal(expired.caption, "at reading");
  assert.match(expired.reset, /^Reset Dec 1.*12:21.*AM$/);
  assert.equal(allowanceLabels(point, false, zone, time).caption, "at reading");
  assert.equal(allowanceLabels(point, true, zone, time - 1).caption, "at reading");
  const weekly = { time, reset: time + 10080 * 60_000 };
  assert.match(allowanceLabels(weekly, true, zone, time + 35 * 60_000 - 1).reset, / · in 7 days$/);
  const stale = allowanceLabels(weekly, true, zone, time + 35 * 60_000);
  assert.equal(stale.caption, "at reading");
  assert.doesNotMatch(stale.reset, / · /);
  assert.doesNotMatch(allowanceLabels(weekly, false, zone, time).reset, / · /);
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

const credit = (time, remaining, other = {}) => ({
  scope: "monthly", observedAt: "2026-12-01T" + time + ":00Z", allowance: 2500, remaining,
  estimatedResetDate: "2026-12-11", ...other,
});
const now = Date.parse("2026-12-01T09:00:00Z");

test("Suno starts with one actual reading and never fabricates a monthly scale", () => {
  const latest = credit("09:00", 2460);
  const single = sunoSeries(undefined, latest, range, zone, now);
  assert.equal(single.length, 1);
  assert.equal(single[0].remainingPercent, 98.4);
  assert.equal(single[0].connected, false);
  const prior = sunoSeries([credit("08:55", 1500)], credit("09:00", 4000, { scope: "balance" }), range, zone, now);
  assert.deepEqual(prior.map(p => [p.remainingPercent, p.latest]), [[60, false]]);
  for (const report of [null, credit("09:01", 2000), credit("09:00", 2501),
    credit("09:00", 100, { scope: "balance" }), credit("09:00", 100, { allowance: null })]) {
    assert.deepEqual(sunoSeries([latest], report, range, zone, now), []);
  }
});

test("Suno deduplicates the live reading and breaks lines at gaps, increases, resets and allowance changes", () => {
  const history = [
    credit("06:59", 2500), credit("07:00", 2500), credit("07:02", 2500), credit("07:03", 1500),
    credit("07:05", 2400), credit("07:40", 2400), credit("07:42", 2200, { allowance: 3000 }),
    credit("07:45", 1000, { allowance: 3000, estimatedResetDate: "2027-01-11" }),
    credit("07:47", 0, { scope: "balance" }), credit("07:48", 1000, { allowance: 3000, estimatedResetDate: "2027-01-11" }),
    credit("08:00", 1000), credit("08:05", 900), credit("08:10", 500),
  ];
  const latest = credit("08:05", 0);
  const points = sunoSeries(history.reverse(), latest, range, zone, now);
  assert.deepEqual(points.map(p => p.connected), [false, true, true, false, false, false, false, false, false, true]);
  assert.equal(points.at(-1).remainingPercent, 0);
  assert.equal(points.at(-1).latest, true);
  const subset = sunoSeries(history, latest, { startAt: credit("07:02").observedAt, endAt: credit("07:05").observedAt }, zone, now);
  assert.deepEqual(subset.map(p => [p.remainingPercent, p.latest]), [[100, false], [60, false]]);
});

test("Only the latest Suno reading counts down and estimates never expire credits", () => {
  const points = sunoSeries([credit("08:59", 50)], credit("09:00", 25), range, zone, now);
  assert.deepEqual(sunoLabels(points[0], zone, now), { caption: "at reading", reset: "Est. reset Dec 11" });
  assert.deepEqual(sunoLabels(points[1], zone, now), { caption: "remaining", reset: "Est. reset Dec 11 · in 10 days" });
  assert.equal(sunoLabels(points[1], zone, now + 35 * 60_000).caption, "stale reading");
  const official = credit("09:00", 25, { resetsAt: "2026-12-01T09:10:00Z" });
  const [point] = sunoSeries([], official, range, zone, now);
  assert.deepEqual(sunoLabels(point, zone, now + 10 * 60_000), { caption: "at reading", reset: "Reset Dec 1, 2:10 AM" });
});

test("OpenAI boosts require a rise across the prior reset for the same window", () => {
  const refill = { ...hourly, remainingPercent: 100, resetsAt: "2026-12-01T09:00:00Z" };
  const compare = (time, next) => allowanceSeries([
    sample("07:15", hourly), sample(time, next),
  ], range, zone).get(next.durationMinutes);
  const points = compare("08:00", refill);
  assert.deepEqual(points.map(p => [p.boost, p.connected]), [[false, false], [true, false]]);
  assert.equal(compare("07:55", hourly).at(-1).boost, false); // Gap only.
  assert.equal(compare("07:55", refill).at(-1).boost, false); // Reset time corrected early.
  assert.equal(compare("08:01", { ...refill, remainingPercent: 89 }).at(-1).boost, false);
  assert.equal(compare("08:01", { ...weekly, remainingPercent: 100 }).at(-1).boost, false);
});

test("Suno boosts require comparable monthly balances across a reported reset", () => {
  const before = credit("07:15", 0, { resetsAt: "2026-12-01T08:00:00Z" });
  const after = credit("08:01", 2400, { resetsAt: "2027-01-01T08:00:00Z" });
  const compare = (next, history = [before]) => sunoSeries(history, next, range, zone, now);
  assert.deepEqual(compare(after).map(p => [p.boost, p.connected]), [[false, false], [true, false]]);
  assert.equal(compare({ ...after, remaining: 0 }).at(-1).boost, false);
  assert.equal(compare({ ...after, allowance: 5000 }).at(-1).boost, false);
  assert.equal(compare({ ...after, observedAt: credit("07:55").observedAt }).at(-1).boost, false);
  assert.equal(compare(after, [before, credit("07:45", 20, { scope: "balance" })]).at(-1).boost, false);
});

test("Suno estimated resets require an observed increase and the local reset date", () => {
  const estimated = (at, remaining, estimatedResetDate = "2026-12-11") =>
    credit("00:00", remaining, { observedAt: "2026-12-" + at + ":00Z", estimatedResetDate });
  const compare = (a, b) => sunoSeries([a], b, { start: "2026-12-10", end: "2026-12-12" }, zone,
    Date.parse(b.observedAt)).at(-1).boost;
  const before = estimated("11T06:50", 100);
  assert.equal(compare(before, estimated("11T06:59", 2500)), false); // Still Dec 10 in Denver.
  assert.equal(compare(before, estimated("11T07:00", 2500)), true);
  assert.equal(compare(estimated("11T07:10", 50), estimated("11T07:15", 2490)), true);
  assert.equal(compare(before, estimated("12T07:05", 100, "2027-01-11")), false);
  assert.equal(compare(before, estimated("12T07:05", 2400, "2027-01-11")), true);
});

test("an early full refill starts a new OpenAI window between readings", () => {
  const previous = sample("07:15", { ...weekly, remainingPercent: 79 });
  const next = sample("07:20", { ...weekly, remainingPercent: 100, resetsAt: "2026-12-08T07:19:59Z" });
  const points = allowanceSeries([previous, next], range, zone).get(10080);
  assert.equal(points[1].boost, true);
  assert.equal(points[1].connected, false);
  assert.deepEqual(allowanceCycleRows(points, zone).map(row => row.used), [0, 21]);
});

test("a near-full weekly balance revision keeps the original refill and all observations", () => {
  const fresh = { ...weekly, remainingPercent: 100, resetsAt: "2026-12-08T07:10:00Z" };
  const revised = { ...fresh, resetsAt: "2026-12-08T08:20:00Z" };
  const history = [
    sample("07:05", { ...weekly, remainingPercent: 12 }), sample("07:12", fresh),
    sample("07:45", { ...fresh, remainingPercent: 99 }), sample("08:18", { ...fresh, remainingPercent: 98 }),
    sample("08:23", revised), sample("08:28", { ...revised, remainingPercent: 97 }),
  ];
  const points = allowanceSeries(history, range, zone).get(10080);
  assert.deepEqual(points.map(p => p.boost), [false, true, false, false, false, false]);
  assert.deepEqual(points.map(p => p.remainingPercent), [12, 100, 99, 98, 100, 97]);
  assert.equal(points[4].reset, Date.parse(revised.resetsAt));
  assert.equal(points[4].connected, false);
  assert.deepEqual(allowanceCycleRows(points, zone).map(r => [r.used, r.readings]), [[3, 5], [88, 1]]);

  // Filtering out the original refill must not turn the revision into one.
  const clipped = allowanceSeries(history, { startAt: "2026-12-01T08:00Z", endAt: "2026-12-01T09:00Z" }, zone);
  assert.equal(clipped.get(10080).some(p => p.boost), false);
});

test("a returned weekly deadline cannot earn another marker after a stale reading", () => {
  const fresh = { ...weekly, remainingPercent: 99, resetsAt: "2026-12-08T07:10:00Z" };
  const points = allowanceSeries([
    sample("07:05", weekly), sample("07:10", fresh), sample("07:15", weekly), sample("07:20", fresh),
  ], range, zone).get(10080);
  assert.deepEqual(points.map(p => p.boost), [false, true, false, false]);
  assert.equal(allowanceCycleRows(points, zone).length, 2);
});

test("distinct weekly refills still count after substantial use, a later start or a scheduled reset", () => {
  const prior = { ...weekly, remainingPercent: 98, resetsAt: "2026-12-08T07:00:00Z" };
  const full = { ...weekly, remainingPercent: 100, resetsAt: "2026-12-08T08:00:00Z" };
  const boost = (before, after, time = "08:00") => allowanceSeries([
    sample("07:55", before), sample(time, after),
  ], range, zone).get(10080).at(-1).boost;
  assert.equal(boost(prior, { ...full, resetsAt: "2026-12-08T09:00:00Z" }, "09:00"), false);
  assert.equal(boost({ ...prior, remainingPercent: 60 }, full), true);
  assert.equal(boost(prior, { ...full, resetsAt: "2026-12-08T14:00:00Z" }, "14:01"), true);
  assert.equal(boost({ ...prior, resetsAt: "2026-12-01T08:00:00Z" }, full), true);
});

test("a small rise after a scheduled reset or in a shorter window still counts", () => {
  const before = { ...hourly, remainingPercent: 99 };
  for (const [time, reset] of [["07:50", "08:50"], ["08:00", "09:00"]]) {
    const after = { ...hourly, remainingPercent: 100, resetsAt: "2026-12-01T" + reset + ":00Z" };
    const points = allowanceSeries([sample("07:45", before), sample(time, after)], range, zone).get(60);
    assert.equal(points.at(-1).boost, true);
  }
});

test("a delayed weekly refill marks the first full reading once, even at the chart edge", () => {
  const first = { ...weekly, remainingPercent: 100, resetsAt: "2026-12-08T07:10:00Z" };
  const prior = { ...first, remainingPercent: 86 };
  const next = { ...first, resetsAt: "2026-12-08T19:50:00Z" };
  const history = [
    sample("07:05", { ...weekly, remainingPercent: 79 }), sample("07:10", first),
    sample("19:54", prior), sample("19:59", prior), sample("20:04", next),
  ];
  const points = allowanceSeries(history, range, zone).get(10080);
  assert.deepEqual(points.map(p => p.boost), [false, true, false, false, true]);
  assert.equal(points.at(-1).connected, false);
  const repeated = allowanceSeries([...history, sample("20:09", next)], range, zone).get(10080);
  assert.equal(repeated.at(-1).boost, false);
  assert.deepEqual(allowanceCycleRows(repeated, zone).map(row => [row.used, row.readings]), [[0, 2], [14, 3], [21, 1]]);
});

test("an early weekly refill first observed at 99% starts one cycle, including after a reporting delay", () => {
  const prior = { ...weekly, remainingPercent: 86 };
  const next = { ...weekly, remainingPercent: 99, resetsAt: "2026-12-08T07:15:00Z" };
  for (const time of ["07:10", "07:20"]) {
    const history = [sample(time, prior), sample("07:25", next)];
    const points = allowanceSeries(history, range, zone).get(10080);
    assert.equal(points.at(-1).boost, true);
    assert.equal(points.at(-1).connected, false);
    assert.deepEqual(allowanceCycleRows(points, zone).map(row => row.used), [1, 14]);
    const later = sample("07:30", { ...next, remainingPercent: 100 });
    const extended = allowanceSeries([...history, later], range, zone).get(10080);
    assert.deepEqual(extended.map(p => p.boost), [false, true, false]);
    assert.equal(allowanceCycleRows(extended, zone).length, 2);
  }
});

test("a delayed weekly refill requires a fresh window and an increase", () => {
  const prior = sample("07:30", { ...weekly, remainingPercent: 86 });
  const boost = (time, remainingPercent) => allowanceSeries([
    prior, sample(time, { ...weekly, remainingPercent, resetsAt: "2026-12-08T07:00:00Z" }),
  ], range, zone).get(10080).at(-1).boost;
  assert.equal(boost("07:34", 86), false);
  assert.equal(boost("07:34", 99), true);
  assert.equal(boost("07:34", 100), true);
  assert.equal(boost("07:35", 99), false);
  assert.equal(boost("07:35", 100), false);
});

test("OpenAI usage shows the last percentage per observed window without adding gaps or deadline corrections", () => {
  const points = allowanceSeries([
    sample("07:00", hourly),
    sample("07:45", { ...hourly, resetsAt: "2026-12-01T08:10:00Z", remainingPercent: 85.5 }),
    sample("08:10", { ...hourly, resetsAt: "2026-12-01T09:10:00Z", remainingPercent: 0 }),
  ], range, zone).get(60);
  assert.deepEqual(allowanceCycleRows(points, zone), [
    { dates: "Dec 1, 2026", readings: 1, allowance: 100, used: 100, remaining: 0 },
    { dates: "Dec 1, 2026", readings: 2, allowance: 100, used: 14.5, remaining: 85.5 },
  ]);
});

test("monthly credit rows use the last shared check per cycle in the selected Denver dates", () => {
  const first = credit("07:01", 1500, { resetsAt: "2026-12-03T07:00:00Z" });
  const exhausted = { ...first, observedAt: "2026-12-03T06:59:00Z", remaining: 0, monthlyUsed: 2700 };
  const latest = credit("08:00", 2500, { observedAt: "2026-12-03T07:00:00Z", resetsAt: "2027-01-03T07:00:00Z" });
  const history = [first, exhausted, latest, latest];
  const rows = bounds => sunoCycleRows(sunoSeries(history, latest, bounds, zone, Date.parse(latest.observedAt)), zone);
  const [fresh, prior] = rows(range);
  assert.deepEqual(fresh, { dates: "Dec 3, 2026", readings: 1, allowance: 2500, used: 0, remaining: 2500 });
  assert.match(prior.dates, /^Dec 1\s*–\s*2, 2026$/u);
  assert.equal(prior.readings, 2);
  assert.equal(prior.used, 2500);
  assert.equal(prior.remaining, 0);
  assert.deepEqual(rows({ start: "2026-12-01", end: "2026-12-01" }), [
    { dates: "Dec 1, 2026", readings: 1, allowance: 2500, used: 1000, remaining: 1500 },
  ]);
  assert.deepEqual(rows({ start: "2026-12-04", end: "2026-12-04" }), []);
});

test("a refill on an estimated day stays in one new cycle when the estimate advances", () => {
  const at = (date, n, target) => credit("12:00", n, {
    observedAt: date+"T12:00:00Z", estimatedResetDate: target,
  });
  const prior = at("2026-12-10", 100, "2026-12-11");
  const boost = at("2026-12-11", 2500, "2026-12-11");
  const latest = at("2026-12-12", 2450, "2027-01-11");
  const bounds = {start:"2026-12-10",end:"2026-12-12"};
  const points = sunoSeries([prior, boost], latest, bounds, zone, Date.parse(latest.observedAt));
  assert.deepEqual(points.map(p => p.boost), [false,true,false]);
  assert.deepEqual(sunoCycleRows(points,zone).map(row=>row.used), [50,2400]);
});
