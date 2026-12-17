import assert from "node:assert/strict";
import test from "node:test";
import { filterHistory, historyBins, historyMoments, historyRows, historyUrl } from "../src/work-history.js";
import { dashboardFeeds } from "./dashboard/feeds.js";

const date = "2026-11-16";
const next = "2026-11-17";

test("history retains every scoped Git event and a single daily Codex summary after timestamped events", () => {
  const { primary } = dashboardFeeds();
  const days = [
    { date, agents: 2, subagents: 1, tokens: 200, tokensKnowledge: "complete" },
    { date: next, agents: 1, subagents: 0, tokens: 25, tokensKnowledge: "partial" },
  ];
  const rows = historyRows({ months: primary.months, days });
  assert.deepEqual(rows.map(row => row.kind), ["codex", "push", "commit", "commit", "commit", "codex"]);
  assert.equal(rows[0].date, next);
  assert.equal(rows[0].at, null);
  assert.equal(rows[0].subject, "Local tokens 25 (partial) · Agents 1 · Subagents 0");
  assert.equal(rows.at(-1).subject, "Local tokens 200 · Agents 2 · Subagents 1");
  assert.deepEqual(rows.slice(2, 5).map(r => r.subject), ["Fix timer c", "Fix timer b", "Fix timer a"]);
  assert.match(rows[2].url, /commit\/c{40}$/);
  assert.equal(filterHistory(rows, { kind: "push", query: "CLOCK" }).length, 1);
  assert.equal(filterHistory(rows, { date, query: "  timer  " }).length, 3);
  assert.deepEqual(filterHistory(rows, { date: next, kind: "commit" }), []);
});

test("a measured zero, unavailable source and partial count stay distinct", () => {
  const days = [{date, agents: 0, tokens: null, subagents: 3, partialMetrics: ["subagents"], staleMetrics: ["agents"]},
    {date: next, agents: null, tokens: null, subagents: null}];
  const rows = historyRows({ months: [], days });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].subject, "Local tokens unavailable · Agents 0 · Subagents 3 (partial) · Stale report");
});

test("a busy day never truncates identical push descriptions, invents times or links untrusted subjects", () => {
  const activity = Array.from({length: 187}, () => ({date, kind: "push", subject: "Push observed"}));
  activity.push({date, kind: "commit", subject: "Fix", url: "https://example.org/commit/" + "c".repeat(40),
    occurredAt: "2026-02-30T12:00:00Z"});
  const rows = historyRows({ months: [{ projects: [{ name: "example/repo", activity }] }], days: [] });
  assert.equal(filterHistory(rows, { date, kind: "push" }).length, 187);
  assert.equal(rows.length, 188);
  assert.ok(rows.every(row => row.at === null && !row.url));
});

test("history date links preserve shared filters and reject impossible dates", () => {
  const base = "https://example.org/worklog/?project=owner%2Frepo&month=2026-11&device=primary";
  const url = historyUrl(base + "#activity", date);
  assert.equal(url.href, base + "&day=2026-11-16#work-history");
  assert.equal(historyUrl(url, "").href, base + "#work-history");
  assert.equal(historyUrl(url, "2026-02-30").href, base + "#work-history");
});

test("the existing pushes filter retains branch activity with accurate descriptions", () => {
  const activity = ["branch_creation", "branch_deletion", "force_push", "push", undefined]
    .map(gitKind => ({date, kind: "push", gitKind}));
  const rows = historyRows({months:[{projects:[{name:"example/repo", activity}]}], days:[]});
  assert.deepEqual(filterHistory(rows, { kind: "push" }).map(r => r.subject),
    ["Branch created", "Branch deleted", "Force push", "Push observed", "Push observed"]);
});

test("moments group adjacent Git events by project identity, date and absolute minute without losing rows", () => {
  const at = Date.parse(date + "T17:00:00Z");
  const push = { date, kind: "push", project: "Demo", id: "a", at };
  const rows = [
    { ...push, at: at + 60_000 },
    { ...push, at: at + 59_999 }, { ...push }, { ...push, kind: "commit" },
    { ...push, id: "b" }, { ...push },
    { ...push, date: next },
    { date, kind: "push", project: "example/app", at },
    { date, kind: "commit", project: "example/app", at },
    { date, kind: "commit", project: "example/other", at },
    { ...push, at: null }, { ...push, at: null },
    { date, kind: "codex", at: null }, { date, kind: "codex", at: null },
  ];
  const moments = historyMoments(rows);
  assert.deepEqual(moments.map(group => group.length), [1, 3, 1, 1, 1, 2, 1, 1, 1, 1, 1]);
  moments.flat().forEach((row, index) => assert.equal(row, rows[index]));
  assert.deepEqual(historyMoments([]), []);
});

test("quarter-hour bins use the reporting clock from midnight through the last minute, excluding untimed rows", () => {
  const rows = [
    { date, kind: "commit", at: Date.parse("2026-11-16T07:00:00Z") },
    { date, kind: "commit", at: Date.parse("2026-11-16T07:14:59.999Z") },
    { date, kind: "push", at: Date.parse("2026-11-16T07:15:00Z") },
    { date, kind: "push", at: Date.parse("2026-11-17T06:59:59Z") },
    { date, kind: "commit", at: null }, { date, kind: "push", at: null },
    { date, kind: "codex", at: null },
  ];
  const expected = Array.from({ length: 96 }, () => ({ commits: 0, pushes: 0 }));
  expected[0].commits = 2;
  expected[1].pushes = 1;
  expected[95].pushes = 1;
  assert.deepEqual(historyBins(rows, "America/Denver"), expected);
});

test("the repeated fall-back minute occupies one clock bin but two separate moments", () => {
  const rows = ["08:30", "07:30"].map(time => ({
    date: "2026-11-01", project: "example/app", kind: "push", at: Date.parse("2026-11-01T" + time + ":00Z"),
  }));
  assert.equal(historyMoments(rows).length, 2);
  assert.deepEqual(historyBins(rows, "America/Denver")[6], { commits: 0, pushes: 2 });
});

test("a stale Git check does not mislabel fresh local Codex observations", () => {
  const days = [{ date, agents: 1, subagents: 0, tokens: 25, staleMetrics: ["commits", "projects"] }];
  const [row] = historyRows({ months: [], days });
  assert.equal(row.subject, "Local tokens 25 · Agents 1 · Subagents 0");
});

test("a day outside the selection preserves the original range and recording device on clear", () => {
  for (const range of ["7", "24h", "today"]) {
    const selection = "https://example.org/worklog/?range=" + range + "&device=primary";
    const day = historyUrl(selection + "#activity", date);
    assert.equal(day.href, selection + "&day=" + date + "#work-history");
    assert.equal(historyUrl(day, "").href, selection + "#work-history");
  }
});
