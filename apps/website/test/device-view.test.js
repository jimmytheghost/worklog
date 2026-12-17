import assert from "node:assert/strict";
import test from "node:test";
import { dashboardFeeds } from "./dashboard/feeds.js";
import { deviceReports, deviceSeries, deviceTotals, reportState } from "../src/device-view.js";
import { deviceSources, unassigned } from "../src/scope.js";

const bounds = { start: "2026-11-16", end: "2026-11-19" };
const options = { bounds, project: "", timeZone: "America/Denver", now: Date.parse("2026-12-01T07:20:00Z") };

test("report freshness changes at 35 minutes and rejects missing, invalid or future times", () => {
  const { now } = options;
  assert.equal(reportState("2026-12-01T07:20:00Z", now), "Current");
  assert.equal(reportState("2026-12-01T06:45:00.001Z", now), "Current");
  assert.equal(reportState("2026-12-01T06:45:00Z", now), "Stale");
  for (const instant of [undefined, null, "invalid", "2026-12-01T07:20:00.001Z"]) {
    assert.equal(reportState(instant, now), "Unavailable");
  }
});

test("device reports keep independent Git and Codex timestamps in feed order", () => {
  const current = "2026-12-01T07:15:00Z";
  const old = "2026-12-01T06:30:00Z";
  const coverage = { commitsAt: current, pushesAt: old, agentsAt: "2026-12-01T07:18:00Z" };
  const devices = {
    "mac-mini": { syncedAt: old },
    "windows-pc": { git: { commitsAt: old, pushesAt: current }, generatedAt: current },
  };
  assert.deepEqual(deviceReports(coverage, Object.entries(devices), options.now), [
    { id: "primary", reports: [
      { key: "commits", instant: current, state: "Current" },
      { key: "pushes", instant: old, state: "Stale" },
      { key: "codex", instant: coverage.agentsAt, state: "Current" },
    ] },
    { id: "mac-mini", reports: [
      { key: "commits", instant: null, state: "Unavailable" },
      { key: "pushes", instant: null, state: "Unavailable" },
      { key: "codex", instant: old, state: "Stale" },
    ] },
    { id: "windows-pc", reports: [
      { key: "commits", instant: old, state: "Stale" },
      { key: "pushes", instant: current, state: "Current" },
      { key: "codex", instant: null, state: "Unavailable" },
    ] },
  ]);
});

test("absent Windows reports stay unavailable after other devices", () => {
  const { primary } = dashboardFeeds();
  const rows = deviceReports(primary.coverage, [["mac-mini", { syncedAt: primary.coverage.agentsAt }]], options.now);
  assert.deepEqual(rows.map(row => row.id), ["primary", "mac-mini", "windows-pc"]);
  assert.deepEqual(rows.at(-1).reports, ["commits", "pushes", "codex"].map(key =>
    ({ key, instant: null, state: "Unavailable" })));
});

test("devices use reporting dates, keep measured zero and expose partial coverage without assigning Git", () => {
  const {primary, secondary} = dashboardFeeds();
  const [mac, windows] = deviceSources(primary, Object.entries(secondary.devices));
  assert.deepEqual(deviceTotals(mac, options), {
    state: "Current", days: 4, measuredDays: 3, agents: 3, subagents: 1, tokens: 175,
    agentsPartial: false, tokensPartial: true,
  });
  const daily = deviceTotals(windows, { ...options, bounds: { start: "2026-11-17", end: "2026-11-17" } });
  assert.deepEqual(daily, {
    state: "Current", days: 1, measuredDays: 1, agents: 0, subagents: 0, tokens: 0,
    agentsPartial: false, tokensPartial: false,
  });
});

test("legacy, missing and stale devices do not gain invented daily tokens or agents", () => {
  const {primary, secondary} = dashboardFeeds({legacy: true, stale: true});
  const [, windows] = deviceSources(primary, Object.entries(secondary.devices));
  const [, absent] = deviceSources(primary, []);
  assert.deepEqual(deviceTotals(windows, options), {
    state: "Stale", days: 4, measuredDays: 0, agents: 1, subagents: 0, tokens: null,
    agentsPartial: true, tokensPartial: false,
  });
  assert.deepEqual(deviceTotals(absent, options), {
    state: "Unavailable", days: 4, measuredDays: 0, agents: null, subagents: null, tokens: null,
    agentsPartial: true, tokensPartial: false,
  });
});

test("a legacy device retains a monthly subtotal without allocating it to dates or projects", () => {
  const { primary, secondary } = dashboardFeeds({ legacy: true });
  const [, windows] = deviceSources(primary, Object.entries(secondary.devices));
  const month = { ...options, bounds: { start: "2026-11-01", end: "2026-11-30" } };
  const total = deviceTotals(windows, month);
  assert.equal(total.tokens, 50);
  assert.equal(total.monthlyOnly, true);
  assert.equal(total.measuredDays, 0);
  assert.equal(total.tokensPartial, true);
  assert.ok(deviceSeries(windows, month, "tokens").every(p => p.value === null));
  assert.equal(deviceTotals(windows, { ...month, project: unassigned }).tokens, null);
  assert.equal(deviceTotals(windows, { ...month, bounds: { ...month.bounds, end: "2026-11-29" } }).tokens, null);
  assert.equal(deviceTotals(windows, { ...month, bounds: { ...month.bounds, start: "2026-11-02" } }).tokens, null);
  const long = { ...month, bounds: { ...month.bounds, start: "2024-01-01" } };
  assert.deepEqual(deviceSeries(windows, long, "tokens").at(-1), { ...month.bounds, value: 50, partial: true });
  windows.months[0].tokens = 0;
  assert.equal(deviceTotals(windows, month).tokens, 0);
  windows.months[0].tokensKnowledge = "unknown";
  assert.equal(deviceTotals(windows, month).tokens, null);
});

test("current legacy month runs through today and never adds to a daily report", () => {
  const { primary, secondary } = dashboardFeeds({ legacy: true });
  const [, windows] = deviceSources(primary, Object.entries(secondary.devices));
  const now = Date.parse("2026-11-19T12:00:00Z");
  const current = { ...options, now, bounds: { start: "2026-11-01", end: "2026-11-19" } };
  assert.equal(deviceTotals(windows, current).tokens, 50);
  windows.months[0].tokenDays = [{ localDate: "2026-11-16", tokens: 7, tokensKnowledge: "complete" }];
  assert.equal(deviceTotals(windows, current).tokens, 7);
});

test("project-specific and unattributed counts reconcile per device with no invented allocation", () => {
  const {primary} = dashboardFeeds();
  const [mac] = deviceSources(primary, []);
  const scope = { ...options, bounds:{start:bounds.start, end:bounds.start} };
  const project = "example/clock";
  assert.equal(deviceTotals(mac, {...scope, project}).tokens, null);
  assert.equal(deviceTotals(mac, {...scope, project:unassigned}).tokens, 150);
  mac.months[0].projectDays = [
    {localDate:bounds.start, name:project, agents:1, subagents:1, tokens:120, tokensKnowledge:"complete"},
    {localDate:bounds.start, name:null, agents:0, subagents:0, tokens:30, tokensKnowledge:"partial"},
  ];
  assert.equal(deviceTotals(mac, {...scope, project}).tokens, 120);
  const unowned = deviceTotals(mac, {...scope, project:unassigned});
  assert.equal(unowned.tokens, 30);
  assert.equal(unowned.tokensPartial, true);
  assert.equal(unowned.agents, 0);
  assert.equal(deviceTotals(mac, {...scope, project:"another/project"}).agents, null);
});

test("Denver reporting midnight controls the last covered agent date", () => {
  const {primary} = dashboardFeeds();
  const [mac] = deviceSources(primary, []);
  const scope = { ...options, bounds:{start:"2026-11-20", end:"2026-11-20"} };
  mac.syncedAt = "2026-11-20T06:59:59.000Z";
  assert.equal(deviceTotals(mac, scope).agents, null);
  mac.syncedAt = "2026-11-20T07:00:00.000Z";
  assert.equal(deviceTotals(mac, scope).agents, 0);
});

test("device readings distinguish measured zero, a stale final day and missing data", () => {
  const {primary, secondary} = dashboardFeeds({stale: true});
  const [, windows] = deviceSources(primary, Object.entries(secondary.devices));
  const expected = [
    {start: "2026-11-16", end: "2026-11-16", value: 50, partial: false},
    {start: "2026-11-17", end: "2026-11-17", value: 0, partial: false},
    {start: "2026-11-18", end: "2026-11-18", value: 0, partial: true},
    {start: "2026-11-19", end: "2026-11-19", value: null, partial: false},
  ];
  assert.deepEqual(deviceSeries(windows, options, "tokens"), expected);
  assert.deepEqual(deviceSeries(windows, options, "agents"), [
    {...expected[0], value: 1}, ...expected.slice(1),
  ]);
});

test("device series keep only the selected project's observations and preserve their quality", () => {
  const {primary} = dashboardFeeds();
  const [mac] = deviceSources(primary, []);
  const project = "example/clock";
  mac.months[0].projectDays = [
    {localDate: bounds.start, name: project, subagents: 1, tokens: 120, tokensKnowledge: "complete"},
    {localDate: bounds.start, name: null, subagents: 0, tokens: 30, tokensKnowledge: "partial"},
  ];
  const scope = {...options, project, bounds: {start: bounds.start, end: "2026-11-17"}};
  const first = {start: bounds.start, end: bounds.start};
  const missing = {start: scope.bounds.end, end: scope.bounds.end, value: null, partial: false};
  assert.deepEqual(deviceSeries(mac, scope, "tokens"), [{...first, value: 120, partial: false}, missing]);
  assert.deepEqual(deviceSeries(mac, scope, "subagents"), [{...first, value: 1, partial: true}, missing]);
  assert.deepEqual(deviceSeries(mac, {...scope, project: unassigned}, "tokens"),
    [{...first, value: 30, partial: true}, missing]);
});

test("device series switch at 71 and 491 days and clamp Mondays and months to the selection", () => {
  const {primary} = dashboardFeeds();
  const [mac] = deviceSources(primary, []);
  const series = start => deviceSeries(mac, {...options, bounds: {start, end: bounds.end}}, "tokens");
  assert.equal(series("2026-09-11").length, 70);
  const weekly = series("2026-09-10");
  assert.equal(weekly.length, 11);
  assert.deepEqual(weekly[0], {start: "2026-09-10", end: "2026-09-13", value: null, partial: false});
  assert.deepEqual(weekly.at(-1), {start: "2026-11-16", end: bounds.end, value: 175, partial: true});
  assert.equal(series("2025-07-18").length, 71);
  const monthly = series("2025-07-17");
  assert.equal(monthly.length, 17);
  assert.deepEqual(monthly[0], {start: "2025-07-17", end: "2025-07-31", value: null, partial: false});
  assert.deepEqual(monthly.at(-1), {start: "2026-11-01", end: bounds.end, value: 175, partial: true});
});
