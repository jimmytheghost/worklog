import assert from "node:assert/strict";
import test from "node:test";
import { buildMetricSeries, metricSummary, rollingDateRange, seriesCsv } from "../src/metric-series.js";

const day = (date, commits, pushes = commits) => ({ date, commits, pushes, agents: commits, subagents: commits });
const options = { start: "2026-11-01", end: "2026-11-03", group: "day" };

test("daily series preserves observed zero, unavailable values, and absent dates", () => {
  const points = buildMetricSeries({ days: [day("2026-11-01", 0), day("2026-11-03", null)] }, "commits", options);
  assert.deepEqual(points.map(({ value, partial }) => ({ value, partial })), [
    { value: 0, partial: false }, { value: null, partial: false }, { value: null, partial: false },
  ]);
  assert.equal(metricSummary(points, "commits").total, 0);
  assert.equal(metricSummary(points, "commits").missing, 2);
});

test("weekly buckets start Monday and clip to selected range", () => {
  const points = buildMetricSeries({ days: [day("2026-11-01", 2), day("2026-11-02", 3)] }, "commits", { ...options, group: "week" });
  assert.deepEqual(points.map(({ date, endDate, value, partial }) => ({ date, endDate, value, partial })), [
    { date: "2026-11-01", endDate: "2026-11-01", value: 2, partial: false },
    { date: "2026-11-02", endDate: "2026-11-03", value: 3, partial: true },
  ]);
});

test("monthly aggregation distinguishes partial sums and wholly missing months", () => {
  const points = buildMetricSeries({ days: [day("2026-10-31", 4), day("2026-11-01", 0)] }, "agents", {
    start: "2026-10-31", end: "2026-12-01", group: "month",
  });
  assert.deepEqual(points.map(({ value, partial }) => ({ value, partial })), [
    { value: 4, partial: false }, { value: 0, partial: true }, { value: null, partial: false },
  ]);
  const summary = metricSummary(points, "agents");
  assert.equal(summary.total, 4);
  assert.equal(summary.average, 2);
  assert.equal(summary.peak.date, "2026-10-31");
  assert.equal(summary.partial, 1);
});

test("project buckets and range totals count distinct names", () => {
  const months = [{ month: "2026-11", projects: [
    { name: "Alpha", activity: [{ date: "2026-11-01", kind: "commit" }, { date: "2026-11-02", kind: "push" }] },
    { name: "Beta", activity: [{ date: "2026-11-02", kind: "commit" }] },
  ] }];
  const source = { months, days: [day("2026-11-01", 1), day("2026-11-02", 1), day("2026-11-03", 0)] };
  const daily = buildMetricSeries(source, "projects", options);
  assert.deepEqual(daily.map(({ value }) => value), [1, 2, 0]);
  assert.equal(metricSummary(daily, "projects").total, 2);
  const monthly = buildMetricSeries(source, "projects", { ...options, group: "month" });
  assert.equal(monthly[0].value, 2);
  assert.deepEqual(monthly[0].projects, ["Alpha", "Beta"]);
});

test("project counts preserve unavailable and partially observed GitHub coverage", () => {
  const points = buildMetricSeries({ days: [day("2026-11-01", null), day("2026-11-02", 0, null)] }, "projects", options);
  assert.deepEqual(points.map(({ value, partial }) => ({ value, partial })), [
    { value: null, partial: false }, { value: 0, partial: true }, { value: null, partial: false },
  ]);
});

test("project event establishes observed activity even without day coverage", () => {
  const points = buildMetricSeries({ months: [{ projects: [{ name: "Alpha", activity: [{ date: "2026-11-01", kind: "commit" }] }] }] }, "projects", options);
  assert.equal(points[0].value, 1);
  assert.equal(points[0].partial, true);
});

test("tokens use monthly observations and preserve missing months and zero", () => {
  const source = { months: [{ month: "2026-09", tokens: 150 }, { month: "2026-11", tokens: 0 }] };
  const points = buildMetricSeries(source, "tokens", { start: "2026-09-01", end: "2026-11-17", group: "month" });
  assert.deepEqual(points.map(({ value }) => value), [150, null, 0]);
  assert.equal(points[2].endDate, "2026-11-17");
  assert.equal(points[2].partial, false);
  assert.equal(metricSummary(points, "tokens").total, 150);
  assert.throws(() => buildMetricSeries(source, "tokens", options), /monthly only/);
});

test("entirely unavailable and empty series have no fabricated total, average, or peak", () => {
  for (const points of [[], buildMetricSeries({}, "pushes", options)]) {
    const summary = metricSummary(points, "pushes");
    assert.equal(summary.total, null);
    assert.equal(summary.average, null);
    assert.equal(summary.peak, null);
    assert.equal(summary.available, 0);
  }
});

test("CSV exports metric amounts with explicit quality and empty unavailable values", () => {
  const points = buildMetricSeries({ days: [day("2026-11-01", 0), day("2026-11-03", 4)] }, "commits", { ...options, group: "week" });
  assert.equal(seriesCsv(points, "commits"), "date,end_date,commits,quality\r\n2026-11-01,2026-11-01,0,available\r\n2026-11-02,2026-11-03,4,partial\r\n");
  assert.match(seriesCsv(buildMetricSeries({}, "agents", options), "agents"), /2026-11-01,2026-11-01,,unavailable/);
  assert.throws(() => seriesCsv([], "=malicious"), /Unknown metric/);
});

test("date validation rejects malformed and impossible dates; reversed ranges are empty", () => {
  for (const start of ["2026-02-30", "2026-13-01", "x", null]) {
    assert.throws(() => buildMetricSeries({}, "commits", { ...options, start }), /calendar date/);
  }
  assert.deepEqual(buildMetricSeries({}, "commits", { ...options, start: "2026-12-01" }), []);
});

test("rolling 30 days includes the latest date and crosses months, years, and leap days", () => {
  for (const [end, start] of [["2026-11-17", "2026-10-19"], ["2027-01-10", "2026-12-12"], ["2024-03-01", "2024-02-01"]]) {
    assert.deepEqual(rollingDateRange(end), { start, end });
    const points = buildMetricSeries({}, "commits", { ...rollingDateRange(end), group: "day" });
    assert.equal(points.length, 30);
    assert.equal(points.at(-1).date, end);
  }
  assert.throws(() => rollingDateRange("2026-02-30"), /calendar date/);
  assert.throws(() => rollingDateRange("2026-11-17", 0), /positive day count/);
});

test("a rolling token view keeps full-month source intervals instead of implying prorated usage", () => {
  const points = buildMetricSeries({ months: [{ month: "2026-10", tokens: 100 }, { month: "2026-11", tokens: 200 }] }, "tokens", {
    ...rollingDateRange("2026-11-17"), group: "month",
  });
  assert.deepEqual(points.map(({ date, endDate, value }) => ({ date, endDate, value })), [
    { date: "2026-10-01", endDate: "2026-10-31", value: 100 },
    { date: "2026-11-01", endDate: "2026-11-17", value: 200 },
  ]);
  assert.match(seriesCsv(points, "tokens"), /2026-10-01,2026-10-31,100,available/);
});

test("Today partial-source flags survive chart aggregation", () => {
  const points = buildMetricSeries({ days: [{ ...day("2026-11-01", 3), partialMetrics: ["commits"] }] }, "commits", {
    start: "2026-11-01", end: "2026-11-01", group: "day",
  });
  assert.equal(points[0].value, 3);
  assert.equal(points[0].partial, true);
});

test("Today CSV preserves exact UTC window boundaries across reporting dates", () => {
  const window = { startAt: "2026-11-17T05:45:00.000Z", endAt: "2026-11-18T05:45:00.000Z" };
  const points = [{ date: "2026-11-17", endDate: "2026-11-17", value: 7, partial: false }];
  assert.equal(seriesCsv(points, "tokens", window), "window_start,window_end,date,end_date,tokens,quality\r\n2026-11-17T05:45:00.000Z,2026-11-18T05:45:00.000Z,2026-11-17,2026-11-17,7,available\r\n");
  assert.throws(() => seriesCsv(points, "tokens", { ...window, startAt: "=unsafe" }), /24-hour UTC window/);
});

test("daily token series respects selected dates and partial and missing observations", () => {
  const days = [
    {date: "2026-11-01", tokens: 1000, tokensKnowledge: "complete"},
    {date: "2026-11-02", tokens: 30, tokensKnowledge: "partial", partialMetrics: ["tokens"]},
    {date: "2026-11-03", tokens: 0, tokensKnowledge: "complete"},
  ];
  const range = {start: "2026-11-02", end: "2026-11-04"};
  const points = buildMetricSeries({days}, "tokens", range);
  assert.deepEqual(points.map(p => [p.value, p.partial]), [[30,true],[0,false],[null,false]]);
  const [week] = buildMetricSeries({days}, "tokens", {...range, group:"week"});
  assert.equal(week.value, 30);
  assert.equal(week.partial, true);
  assert.match(seriesCsv(points, "tokens"), /2026-11-02,2026-11-02,30,partial/);
});

test("projects include AI-only activity, deduplicate Git matches and exclude unattributed rows from the list and CSV", () => {
  const ai = (localDate, tokens) => ({localDate, tokens, agents: 1, subagents: 0, tokensKnowledge: "complete"});
  const source = {months: [{projects: [
    {name: "Example/Clock", activity: [{date: options.start, kind: "push"}], aiDays: [ai(options.start, 120)]},
    {name: "Example/Bell", aiDays: [ai(options.start, 30), ai(options.end, 20)]},
    {name: "Unattributed", aiDays: [ai(options.start, 25)]},
  ]}], days: [day(options.start, 1), day(options.end, 0)]};
  const points = buildMetricSeries(source, "projects", options);
  assert.deepEqual(points.map(point => point.value), [2, null, 1]);
  assert.equal(metricSummary(points, "projects").total, 2);
  assert.doesNotMatch(seriesCsv(points, "projects"), /Example|Unattributed/);
});

test("stale and partial are independent and numeric zeros remain in exported observations", () => {
  const days = [
    {date: options.start, tokens: 0, tokensKnowledge: "partial", staleMetrics: ["tokens"]},
    {date: "2026-11-02", tokens: 25, tokensKnowledge: "complete"},
    {date: options.end, tokens: null, tokensKnowledge: "unknown", staleMetrics: ["tokens"]},
  ];
  const points = buildMetricSeries({days}, "tokens", options);
  assert.equal(metricSummary(points, "tokens").average, 12.5);
  assert.equal(seriesCsv(points, "tokens"), [
    "date,end_date,tokens,quality,stale",
    "2026-11-01,2026-11-01,0,partial,true",
    "2026-11-02,2026-11-02,25,available,false",
    "2026-11-03,2026-11-03,,unavailable,true", "",
  ].join("\r\n"));
  const [month] = buildMetricSeries({days}, "tokens", {...options, group: "month"});
  assert.deepEqual([month.value, month.partial, month.stale], [25, true, true]);
  assert.doesNotMatch(seriesCsv(buildMetricSeries({days}, "commits", options), "commits"), /stale/);
});

test("legacy monthly token quality survives a stale partial device report", () => {
  const months = [{month: "2026-11", tokens: 300, tokensKnowledge: "partial", stale: true}];
  const [point] = buildMetricSeries({months}, "tokens", {...options, group: "month"});
  assert.deepEqual([point.value, point.partial, point.stale], [300, true, true]);
});
