import assert from "node:assert/strict";
import test from "node:test";
import { dashboardFeeds } from "./dashboard/feeds.js";
import { deviceTotals } from "../src/device-view.js";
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
