import assert from "node:assert/strict";
import test from "node:test";
import { dashboardFeeds } from "./dashboard/feeds.js";
import { deviceSeries, deviceTotals } from "../src/device-view.js";
import { deviceSources, unassigned } from "../src/scope.js";

const bounds = { start: "2026-11-16", end: "2026-11-19" };
const options = { bounds, project: "", timeZone: "America/Denver", now: Date.parse("2026-12-01T07:20:00Z") };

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
