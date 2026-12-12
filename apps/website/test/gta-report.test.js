import test from "node:test";
import assert from "node:assert/strict";
import { chartScale, storyData, vacationStats } from "../src/gta-report.js";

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

test("square-root and linear axes preserve zero, peak and original tick units", () => {
  const root = chartScale(100, "sqrt");
  const linear = chartScale(100, "linear");
  assert.equal(root.height(25), 50);
  assert.equal(linear.height(25), 25);
  for (const mode of ["sqrt", "linear"]) {
    for (const peak of [1, 2, 3, 10, 47, 205]) {
      const { height, ticks } = chartScale(peak, mode);
      assert.equal(ticks[0], 0);
      assert.equal(ticks.at(-1), peak);
      assert.equal(height(0), 0);
      assert.equal(height(peak), 100);
      for (const [index, tick] of ticks.entries()) {
        assert.ok(Number.isInteger(tick));
        if (index) assert.ok(height(tick) > height(ticks[index - 1]));
      }
    }
  }
});

const labels = { agents: "Agents", subagents: "Subagents", commits: "Commits", pushes: "Pushes" };

test("Story export follows the selected metric and includes only public numeric history and labels", () => {
  const days = Array.from({ length: 63 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 8, 19 + i)).toISOString().slice(0, 10),
    agents: i < 61 ? 4 : i - 61, subagents: i < 61 ? 1 : 0,
    commits: 5, pushes: i < 61 ? 1 : 3, extra: "excluded",
  }));
  const stats = vacationStats(days, "2026-11-20");
  assert.deepEqual(storyData(stats, labels, "agents"), {
    latest: "2026-11-20", periods: ["Sep 19 – Nov 18", "Nov 19 – Nov 20"],
    label: "Agents", change: "−88%", averages: ["4", "0.5"],
    split: 61, counts: [...Array(61).fill(4), 0, 1],
    others: [{ label: "Subagents", change: "−100%" }, { label: "Commits", change: "0%" },
      { label: "Pushes", change: "+200%" }],
  });
  assert.equal(storyData(stats, labels, "pushes").change, "+200%");
});

test("Story export keeps gaps distinct from zero and skips undefined comparisons", () => {
  const stats = vacationStats([
    { date: "2026-09-19", agents: 1, commits: 0 },
    { date: "2026-11-19", agents: 0, commits: 2 },
  ], "2026-11-20");
  assert.equal(storyData(stats, labels, "commits"), null);
  const story = storyData(stats, labels, "agents");
  assert.deepEqual(story.counts.slice(-2), [0, null]);
  assert.equal(story.others[0].change, "N/A");
});
