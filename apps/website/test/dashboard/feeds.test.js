import assert from "node:assert/strict";
import test from "node:test";
import { mergeGitHubHistory } from "../../src/github-history.js";
import { mergeTokenDays, tokenDaySources, selectRange } from "../../src/date-ranges.js";
import { tokenRecap, weekOf } from "../../src/week-recap.js";
import { dashboardFeeds } from "./feeds.js";

function observations({primary, secondary}, staleDay) {
  const devices = Object.entries(secondary.devices);
  const git = mergeGitHubHistory([primary.months, ...devices.map(([, d]) => d.git.months)]);
  const tokens = mergeTokenDays(tokenDaySources(primary.months, devices), staleDay);
  return {git, days: [...tokens].map(([date, value]) => ({date, ...value}))};
}

test("replacing legacy Windows with daily evidence changes tokens once and keeps three commits and one push", () => {
  const legacy = observations(dashboardFeeds({legacy: true}));
  const feeds = dashboardFeeds();
  const combined = observations(feeds);
  assert.deepEqual(combined, observations(structuredClone(feeds)));
  assert.deepEqual(legacy.git, combined.git);
  const [project] = combined.git.get("2026-11");
  assert.deepEqual([project.commits, project.pushes, project.activity.length], [3, 1, 4]);
  assert.deepEqual(legacy.days[0], {date: "2026-11-16", tokens: 150, tokensKnowledge: "partial"});
  assert.deepEqual(combined.days[0], {date: "2026-11-16", tokens: 200, tokensKnowledge: "complete"});
  assert.deepEqual(observations(dashboardFeeds({stale:true}), "2026-11-18").days[2],
    {date: "2026-11-18", tokens: 0, tokensKnowledge: "partial"});
});

test("a resumed session, numeric zero, unknown date and missing days contribute distinct evidence", () => {
  const {days} = observations(dashboardFeeds());
  assert.deepEqual(days[2], {date: "2026-11-18", tokens: 0, tokensKnowledge: "complete"});
  assert.deepEqual(days[3], {date: "2026-11-19", tokens: null, tokensKnowledge: "unknown"});
  const week = weekOf("2026-11-16");
  assert.deepEqual(tokenRecap(days, week.start, week.end),
    {tokens: 225, measuredDays: 3, totalDays: 7, tokensKnowledge: "partial"});
  assert.deepEqual(tokenRecap(days, "2026-11-01", "2026-11-30"),
    {tokens: 235, measuredDays: 4, totalDays: 30, tokensKnowledge: "partial"});
  const legacy = observations(dashboardFeeds({legacy:true}));
  assert.equal(selectRange([], legacy.days, {start: "2026-11-01", end: "2026-11-30"}, "2026-11-30").tokens, 185);
});
