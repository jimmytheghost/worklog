import assert from "node:assert/strict";
import test from "node:test";
import { buildMetricSeries, seriesCsv } from "../src/metric-series.js";
import { compareMetric } from "../src/comparison.js";
import { gitCoverage, gitDayQuality, mergeGitHubHistory } from "../src/github-history.js";

const month = "2026-11";
const date = `${month}-16`;
const commit = (name, sha) => ({ date, kind: "commit", url: `https://github.com/${name}/commit/${sha.repeat(40)}` });
const push = (key) => ({ date, kind: "push", key });
const feed = (...projects) => [{ month, projects }];

test("merges commits and individual pushes across devices and repository renames", () => {
  const primary = { name: "owner/current", key: "repo", activity: [commit("owner/current", "a"), push("1")] };
  const companion = { name: "owner/old", key: "repo", activity: [commit("owner/old", "a"), commit("owner/old", "b"), push("1"), push("2")] };
  const fork = { name: "other/current", key: "fork", activity: [commit("other/current", "a")] };
  const [merged, distinct] = mergeGitHubHistory([feed(primary), feed(companion, fork)]).get(month);
  assert.equal(merged.name, primary.name);
  assert.equal(merged.commits, 2);
  assert.equal(merged.pushes, 2);
  assert.equal(distinct.commits, 1);
});

test("retains the largest legacy daily push count without adding overlapping observations", () => {
  const legacy = { name: "owner/repo", activity: [push(), push(), push()] };
  const device = { name: "Owner/Repo", key: "repo", activity: [push("1"), push("2")] };
  assert.equal(mergeGitHubHistory([feed(legacy), feed(device)]).get(month)[0].pushes, 3);
});

test("retains exact timestamps from a later duplicate without increasing Git totals", () => {
  const time = "2026-11-17T05:30:00.000Z";
  const old = { name: "owner/repo", key: "repo", activity: [commit("owner/repo", "a"), push("1")] };
  const current = { name: "owner/repo", key: "repo", activity: [
    { ...commit("owner/repo", "a"), occurredAt: time }, { ...push("1"), occurredAt: time },
  ] };
  for (const sources of [[feed(old), feed(current)], [feed(current), feed(old)]]) {
    const merged = mergeGitHubHistory(sources).get(month)[0];
    assert.equal(merged.commits, 1);
    assert.equal(merged.pushes, 1);
    assert(merged.activity.every(({ occurredAt }) => occurredAt === time));
  }
});

test("malformed duplicate timestamps cannot hide a trustworthy observation", () => {
  const malformed = { name: "owner/repo", activity: [{ ...commit("owner/repo", "a"), occurredAt: "2026-02-30T12:00:00.000Z" }] };
  const exact = { name: "owner/repo", activity: [{ ...commit("owner/repo", "a"), occurredAt: "2026-11-16T12:00:00.000Z" }] };
  assert.equal(mergeGitHubHistory([feed(malformed), feed(exact)]).get(month)[0].activity[0].occurredAt, "2026-11-16T12:00:00.000Z");
});

test("anonymous commits stay deduplicated and redacted even beside named older observations", () => {
  const name = "example/clock";
  const old = { name, key: "repo", activity: [{ ...commit(name, "a"), subject: "Synthetic subject" }] };
  const current = { name: "Private project xyz", key: "repo", activity: [{date, kind: "commit", key: "xyz"}] };
  for (const sources of [[feed(old), feed(current)], [feed(current), feed(old)]]) {
    const [merged] = mergeGitHubHistory(sources).get(month);
    assert.equal(merged.name, current.name);
    assert.equal(merged.commits, 1);
    assert.doesNotMatch(JSON.stringify(merged), /example|Synthetic|https:/);
  }
});

test("a stale check ten minutes into a Denver day cannot support a full-day decline", () => {
  const now = Date.parse("2026-12-01T07:00:00Z");
  const coverage = gitCoverage([{ commitsAt: "2026-11-17T07:10:00Z" }], "America/Denver", now, 35);
  const day = { date: "2026-11-17", commits: 0, pushes: null };
  const { partial, stale } = gitDayQuality(day, coverage);
  assert.deepEqual([...partial], ["commits", "projects"]);
  assert.deepEqual([...stale], ["commits", "projects"]);
  assert.equal(compareMetric(0, 3, { partial: partial.has("commits") }), "Prior 3");
  const series = buildMetricSeries({ days: [{ ...day, partialMetrics: [...partial], staleMetrics: [...stale] }] },
    "commits", { start: day.date, end: day.date });
  assert.match(seriesCsv(series, "commits"), /,0,partial,true/);
  assert.equal(gitDayQuality({ ...day, date }, coverage).partial.size, 0);
});

test("a later shared check closes earlier dates and ages independently of pushes", () => {
  const now = Date.parse("2026-11-18T07:20:00Z");
  const coverage = gitCoverage([
    { commitsAt: "2026-11-18T06:50:00Z", pushesAt: "2026-11-18T06:45:00Z" },
    { commitsAt: "2026-11-18T07:15:00Z" },
  ], "America/Denver", now, 35);
  const { partial, stale } = gitDayQuality({ date: "2026-11-17", commits: 0, pushes: 2 }, coverage);
  assert.deepEqual([...partial], ["pushes", "projects"]);
  assert.deepEqual([...stale], ["pushes", "projects"]);
  assert.equal(coverage.commits.through, "2026-11-18");
  assert.equal(coverage.pushes.through, "2026-11-17");
});
