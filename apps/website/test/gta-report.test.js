import test from "node:test";
import assert from "node:assert/strict";
import { vacationStats } from "../src/gta-report.js";

test("two calendar months end the day before GTA VI, and all days since launch count", () => {
  const days = Array.from({ length: 88 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 8, 18 + i)).toISOString().slice(0, 10);
    return { date, commits: date < "2026-11-19" ? 10 : 2, pushes: 4, agents: 0, subagents: 3 };
  });
  const { commits, pushes } = vacationStats(days.reverse(), "2026-12-12");
  assert.equal(commits.before.days[0].date, "2026-09-19");
  assert.equal(commits.before.days.at(-1).date, "2026-11-18");
  assert.equal(commits.before.total, 610);
  assert.equal(commits.after.days[0].date, "2026-11-19");
  assert.equal(commits.after.days.at(-1).date, "2026-12-12");
  assert.equal(commits.after.total, 48);
  assert.equal(commits.change, -.8);
  assert.equal(pushes.change, 0);
  assert.equal(pushes.after.total, 96);
});

test("missing dates and unavailable metrics stay distinct from quiet days and zero baselines", () => {
  const days = [
    { date: "2026-09-19", commits: 20, pushes: 0, agents: 1, subagents: null },
    { date: "2026-11-18", commits: 0, pushes: null, agents: null, subagents: 3 },
    { date: "2026-11-19", commits: 0, pushes: 1, agents: 2, subagents: null },
  ];
  const { commits, pushes, agents, subagents } = vacationStats(days, "2027-01-01");
  assert.equal(commits.before.observed, 2);
  assert.equal(commits.before.rate, 10);
  assert.equal(commits.after.observed, 1);
  assert.equal(commits.after.days.length, 44);
  assert.equal(commits.change, -1);
  assert.equal(pushes.before.rate, 0);
  assert.equal(pushes.change, null);
  assert.equal(agents.change, 1);
  assert.equal(subagents.after.total, null);
  assert.equal(subagents.after.rate, null);
  assert.equal(subagents.change, null);
});

test("wait for the first vacation report and avoid fabricating earlier activity", () => {
  assert.equal(vacationStats([], "2026-11-18"), null);
  const { commits } = vacationStats([{ date: "2026-11-19", commits: 1 }], "2026-11-19");
  assert.equal(commits.after.days.length, 1);
  assert.equal(commits.before.rate, null);
  assert.equal(commits.change, null);
});
