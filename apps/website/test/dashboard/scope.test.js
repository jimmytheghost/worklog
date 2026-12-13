import test from "node:test";
import assert from "node:assert/strict";
import { dashboardFeeds } from "./feeds.js";
import { dashboardScope, unassigned } from "../../src/scope.js";
import { selectRange } from "../../src/date-ranges.js";
import { buildMetricSeries, metricSummary } from "../../src/metric-series.js";

const date = "2026-11-16", bounds = {start: date, end: date};
const day = (name, tokens) => ({localDate:date, name, tokens, tokensKnowledge:"complete", agents:1, subagents:0});
test("shared Git stays fixed while attributed and unattributed daily subtotals reconcile", () => {
  const {primary, secondary} = dashboardFeeds({legacy:true});
  const name = "example/clock";
  primary.months[0].projectDays = [day(name,120),{...day(null,30),agents:0,subagents:1}];
  const windows = secondary.devices["windows-pc"].months[0];
  const scope = (project="", device="") => dashboardScope(primary, Object.entries(secondary.devices),device,project);
  assert.deepEqual(scope(name).tokenDays.get(date), {tokens:120, tokensKnowledge:"partial"});
  windows.projectDays = [day(name,50)];
  windows.tokenDays = [{localDate:date,tokens:50,tokensKnowledge:"complete"}];
  assert.equal(scope().tokenDays.get(date).tokens,200);
  assert.equal(scope(name).tokenDays.get(date).tokens,170);
  assert.equal(scope(unassigned).tokenDays.get(date).tokens,30);
  assert.equal(scope(name,"windows-pc").tokenDays.get(date).tokens,50);
  for (const device of ["", "primary", "windows-pc"]) {
    const project = scope(name,device).months[0].projects[0];
    assert.deepEqual([project.commits,project.pushes],[3,1]);
  }
});

test("AI-only activity respects the selected dates and preserves quality in the range and chart", () => {
  const {primary} = dashboardFeeds();
  primary.months[0].projectDays = [day("example/solo",120),{...day("example/solo",10),localDate:"2026-11-17"}];
  const scope = dashboardScope(primary, [],"primary","example/solo");
  const days = [{ date, commits:0, pushes:0, agents:1, subagents:0, tokens:120, tokensKnowledge:"complete", partialMetrics:["agents","pushes"] }];
  const selected = selectRange(scope.months, days, bounds, date);
  assert.deepEqual(selected.partialMetrics.sort(), ["agents","projects","pushes"]);
  assert.equal(selected.months[0].projects[0].aiDays.length,1);
  assert.equal(metricSummary(buildMetricSeries(selected,"projects",bounds),"projects").total,1);
  assert.equal(scope.months[0].projects[0].activity.length,0);
});
