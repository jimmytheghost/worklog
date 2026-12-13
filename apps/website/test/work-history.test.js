import assert from "node:assert/strict";
import test from "node:test";
import { filterHistory, historyRows, historyUrl } from "../src/work-history.js";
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
  assert.equal(rows[0].subject, "Tokens 25 (partial) · Agents 1 · Subagents 0");
  assert.equal(rows.at(-1).subject, "Tokens 200 · Agents 2 · Subagents 1");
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
  assert.equal(rows[0].subject, "Tokens unavailable · Agents 0 · Subagents 3 (partial) · Stale report");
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
