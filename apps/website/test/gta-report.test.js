import test from "node:test";
import assert from "node:assert/strict";
import { chartScale, galleryPreview, storyData, vacationStats } from "../src/gta-report.js";

test("two calendar months end before launch and the play period stops at the latest day", () => {
  const days = Array.from({ length: 88 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 8, 18 + i)).toISOString().slice(0, 10);
    return { date, commits: date < "2026-11-19" ? 10 : 2, pushes: 4, agents: 0, subagents: 3 };
  });
  const { commits, pushes } = vacationStats(days.reverse(), "2026-12-12");
  assert.equal(commits.before.days[0].date, "2026-09-19");
  assert.equal(commits.before.days.at(-1).date, "2026-11-18");
  assert.equal(commits.before.total, 610);
  assert.equal(commits.playing.days[0].date, "2026-11-19");
  assert.equal(commits.playing.days.at(-1).date, "2026-12-12");
  assert.equal(commits.playing.total, 48);
  assert.equal(commits.after, null);
  assert.equal(commits.change, -.8);
  assert.equal(commits.rebound, null);
  assert.equal(pushes.change, 0);
  assert.equal(pushes.playing.total, 96);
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
  assert.equal(commits.playing.observed, 1);
  assert.equal(commits.playing.rate, 0);
  assert.equal(commits.playing.days.length, 25);
  assert.equal(commits.after.observed, 0);
  assert.equal(commits.after.days.length, 19);
  assert.equal(commits.change, null);
  assert.equal(pushes.before.rate, 0);
  assert.equal(pushes.change, null);
  assert.equal(agents.change, null);
  assert.equal(subagents.after.total, null);
  assert.equal(subagents.after.rate, null);
  assert.equal(subagents.change, null);
});

test("wait for the first vacation report and avoid fabricating earlier activity", () => {
  assert.equal(vacationStats([], "2026-11-18"), null);
  const { commits } = vacationStats([{ date: "2026-11-19", commits: 1 }], "2026-11-19");
  assert.equal(commits.playing.days.length, 1);
  assert.equal(commits.before.rate, null);
  assert.equal(commits.change, null);
});

test("gallery compares agent rates and flags only agent coverage issues", () => {
  const days = Array.from({ length: 63 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 8, 19 + i)).toISOString().slice(0, 10),
    agents: i < 61 ? 4 : 1, subagents: 8, partialMetrics: ["pushes"], staleMetrics: ["subagents"],
  }));
  const preview = () => galleryPreview(vacationStats(days, "2026-11-20"));
  const expected = {
    change: -.75, rebound: null, partial: false, stale: false, split: 61, playEnd: 63,
    days: days.map(({ date, agents }) => ({ date, count: agents, partial: false, stale: false })),
  };
  assert.deepEqual(preview(), expected);
  days[0].partialMetrics.push("agents");
  expected.days[0].partial = true;
  assert.deepEqual(preview(), { ...expected, change: null, partial: true });
  days.at(-1).staleMetrics.push("agents");
  expected.days.at(-1).stale = true;
  assert.deepEqual(preview(), { ...expected, change: null, partial: true, stale: true });
});

test("gallery preserves missing days and measured zero and waits for a valid comparison", () => {
  assert.equal(galleryPreview(vacationStats([], "2026-11-18")), null);
  const preview = galleryPreview(vacationStats([
    { date: "2026-11-18", agents: 0 },
    { date: "2026-11-20", agents: 2 },
  ], "2026-11-20"));
  assert.equal(preview.change, null);
  assert.equal(preview.partial, true);
  assert.deepEqual(preview.days.slice(-3).map(({ date, count }) => ({ date, count })), [
    { date: "2026-11-18", count: 0 },
    { date: "2026-11-19", count: null },
    { date: "2026-11-20", count: 2 },
  ]);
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

test("the play window includes Dec 13 and the next average starts on Dec 14", () => {
  const days = [
    { date: "2026-11-19", agents: 0, subagents: 0 },
    { date: "2026-12-13", agents: 0, subagents: 0 },
    { date: "2026-12-14", agents: 6, subagents: 3 },
  ];
  const through = latest => storyData(vacationStats(days, latest), labels);
  assert.deepEqual(through("2026-12-12").playRange, {
    start: 61, end: 85, completed: false, label: "Started GTA VI Nov 19",
  });
  const finished = through("2026-12-13");
  assert.deepEqual(finished.playRange, {
    start: 61, end: 86, completed: true, label: "Started GTA VI Nov 19 → Beat it Dec 13",
  });
  assert.deepEqual(finished.periods, ["Sep 19 – Nov 18", "Nov 19 – Dec 13"]);
  const next = vacationStats(days, "2026-12-14");
  assert.equal(next.agents.after.days.length, 1);
  const resumed = storyData(next, labels);
  assert.equal(resumed.periods[2], "Dec 14");
  assert.deepEqual(resumed.averages, ["N/A", "0*", "9"]);
  const preview = galleryPreview(next);
  assert.equal(preview.playEnd, 86);
  assert.equal(preview.days[preview.playEnd].date, "2026-12-14");
  const later = through("2027-01-01");
  assert.deepEqual(later.playRange, finished.playRange);
  assert.equal(later.periods[2], "Dec 14 – Jan 1, 2027");
  const { start, end } = later.playRange;
  assert.equal(later.days[start].date, "2026-11-19");
  assert.equal(later.days[end - 1].date, "2026-12-13");
  assert.equal(later.days[end].count, 9);
  assert.deepEqual(later.averages, ["N/A", "0*", "9*"]);
});

function threePeriods() {
  return Array.from({ length: 88 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 8, 19 + i)).toISOString().slice(0, 10);
    if (i < 61) return { date, agents: 4, subagents: 1, commits: 5, pushes: 1, extra: "excluded" };
    if (i < 86) return { date, agents: 1, subagents: 0, commits: 5, pushes: 3 };
    if (i === 86) return { date, agents: 4, subagents: 0, commits: 10, pushes: 0 };
    return { date, agents: 12, subagents: 4, commits: 10, pushes: 0 };
  });
}

function githubPeriods(today = "2026-12-15") {
  const days = threePeriods().filter(day => day.date <= today).map(day => ({
    ...day, pushesIdentified: true, partialMetrics: ["pushes"],
  }));
  Object.assign(days.at(-1), { commits: 80, pushes: 90, partialMetrics: ["pushes", "commits"] });
  const through = { today, commits: { through: today, stale: false }, pushes: { through: today, stale: false } };
  return { days, through };
}

test("GitHub rates use completed days while the timeline and Codex averages include today", () => {
  const { days, through } = githubPeriods();
  const stats = vacationStats(days, through.today, through);
  const { commits, pushes } = stats;
  assert.equal(commits.after.days.at(-1).date, through.today);
  assert.equal(commits.after.readings.at(-1).count, 80);
  assert.equal(pushes.after.readings.at(-1).count, 90);
  assert.equal(commits.after.rate, 10);
  assert.equal(commits.rebound, 1);
  assert.equal(pushes.after.rate, 0);
  assert.equal(pushes.partial, true);
  assert.equal(pushes.change, 2);
  assert.equal(pushes.rebound, -1);
  const story = storyData(stats, labels);
  assert.deepEqual(story.averages, ["5", "1", "10"]);
  assert.deepEqual(story.metrics[3].rates.map(rate => rate.label), ["1*", "3*", "0*"]);
  assert.match(story.coverage, /Dec(?:ember)? 14|12[-/]14/i);
  assert.match(story.coverage, /observed/i);
  assert.match(story.coverage, /pushes/i);
});

test("the first day after finishing has no completed GitHub day yet", () => {
  const { days, through } = githubPeriods("2026-12-14");
  const stats = vacationStats(days, through.today, through);
  for (const metric of [stats.commits, stats.pushes]) {
    assert.equal(metric.after.rate, null);
    assert.equal(metric.rebound, null);
    assert.equal(metric.after.readings.length, 1);
  }
  assert.equal(stats.agents.after.rate, 4);
});

test("observed push percentages require identified counts and fresh checks after each day", () => {
  const { days, through } = githubPeriods();
  const read = () => vacationStats(days, through.today, through).pushes;
  assert.equal(vacationStats(days, through.today).pushes.change, null);
  days[61].pushesIdentified = false;
  assert.equal(read().change, null);
  assert.equal(read().rebound, null);
  days[61].pushesIdentified = true;
  days[61].pushes = null;
  assert.equal(read().change, null);
  days[61].pushes = 3;
  through.pushes.stale = true;
  assert.equal(read().rebound, null);
  through.pushes = { through: "2026-12-14", stale: false };
  assert.equal(read().change, 2);
  assert.equal(read().rebound, null);
});

test("Story compares playing to before and after to playing for each metric", () => {
  const stats = vacationStats(threePeriods(), "2026-12-15");
  const story = storyData(stats, labels);
  assert.equal(stats.agents.rebound, 7);
  assert.equal(stats.subagents.rebound, null);
  assert.equal(story.metrics[1].reboundQuality, "Zero baseline");
  assert.equal(galleryPreview(stats).rebound, 7);
  assert.equal(story.change, "−80%");
  assert.equal(story.rebound, "+900%");
  assert.deepEqual(story.averages, ["5", "1", "10"]);
  assert.deepEqual(story.periods, ["Sep 19 – Nov 18", "Nov 19 – Dec 13", "Dec 14 – Dec 15"]);
  assert.equal(story.split, 61);
  assert.equal(story.peak.count, 5);
  assert.equal(story.days[story.split].count, 1);
  assert.equal(story.days.at(-1).count, 16);
  assert.equal(story.partial, false);
  assert.deepEqual(story.metrics.map(m => [m.label, m.change, m.rebound, ...m.rates.map(r => r.label)]), [
    ["Agents", "−75%", "+700%", "4", "1", "8"], ["Subagents", "−100%", "—", "1", "0", "2"],
    ["Commits", "0%", "+100%", "5", "5", "10"], ["Pushes", "+200%", "−100%", "1", "3", "0"],
  ]);
  assert.deepEqual(story.metrics[0].rates.map(r => r.width), [50, 12.5, 100]);
  assert.equal(storyData(stats, labels, "linear").days[story.split].height, 6.25);
  assert.ok(story.days[story.split].height > 6.25);
  assert.ok(!JSON.stringify(story).includes("excluded"));
});

test("rebound uses unrounded daily rates even when the before period is unavailable", () => {
  const days = Array.from({ length: 28 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 10, 19 + i)).toISOString().slice(0, 10),
    agents: i === 0 || i === 25 ? 1 : 0, subagents: 0, commits: 1,
  }));
  const stats = vacationStats(days, "2026-12-16");
  assert.equal(stats.agents.change, null);
  assert.equal(stats.commits.rebound, 0);
  const story = storyData(stats, labels);
  assert.deepEqual(story.averages, ["N/A", "0.04", "0.33"]);
  assert.equal(story.change, "—");
  assert.equal(story.rebound, "+733%"); // One session in 3 days versus one in 25.
});

test("gaps and stale counts only affect comparisons involving their period", () => {
  const days = threePeriods();
  days[0].staleMetrics = ["pushes"];
  days[86].staleMetrics = ["agents"];
  days[87].agents = null;
  days[61].partialMetrics = ["commits"];
  const stats = vacationStats(days, "2026-12-15");
  assert.equal(stats.agents.partial, true);
  assert.equal(stats.agents.stale, true);
  assert.equal(stats.agents.change, -.75);
  assert.equal(stats.agents.rebound, null);
  assert.equal(galleryPreview(stats).change, -.75);
  assert.equal(galleryPreview(stats).rebound, null);
  assert.equal(stats.commits.change, null);
  assert.equal(stats.commits.rebound, null);
  assert.equal(stats.pushes.change, null);
  assert.equal(stats.pushes.rebound, -1);
  const story = storyData(stats, labels);
  assert.equal(story.change, "−80%");
  assert.equal(story.rebound, "—");
  assert.equal(story.reboundQuality, "Partial data · Stale report");
  assert.equal(story.quality, "");
  assert.deepEqual(story.averages, ["5", "1", "4*†"]);
  assert.deepEqual(story.metrics[2].rates.map(r => r.label), ["5", "5*", "10"]);
});

test("Story requires both session counts on the same day and distinguishes gaps from zero", () => {
  const stats = vacationStats([
    { date: "2026-09-19", agents: 1, subagents: 2 },
    { date: "2026-09-20", agents: 50, subagents: null },
    { date: "2026-11-19", agents: 0, subagents: 0 },
    { date: "2026-12-14", agents: 0, subagents: 0 },
    { date: "2026-12-15", agents: null, subagents: 3 },
  ], "2026-12-15");
  const story = storyData(stats, labels);
  assert.equal(story.partial, true);
  assert.deepEqual(story.averages, ["3*", "0*", "0*"]);
  assert.equal(story.metrics[1].rates[2].label, "1.5");
  assert.equal(story.change, "—");
  assert.equal(story.peak.count, 3);
  assert.deepEqual(story.days.slice(-2).map(d => d.height), [0, null]);
  assert.equal(story.metrics[2].rates[0].label, "N/A");
  const missing = storyData(vacationStats([], "2026-11-19"), labels);
  assert.equal(missing.change, "—");
  assert.equal(missing.peak, null);
});

test("partial and stale numeric observations qualify reports and saved Story without hiding measured rates", () => {
  const days = Array.from({ length: 63 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 8, 19 + i)).toISOString().slice(0, 10),
    agents: i < 61 ? 4 : 1, subagents: 0, commits: i < 61 ? 8 : 0, pushes: 1,
  }));
  const read = () => vacationStats(days, "2026-11-20");
  const clean = read();
  assert.equal(clean.agents.change, -.75);
  assert.equal(clean.subagents.change, null);
  assert.equal(clean.commits.change, -1);
  assert.equal(storyData(clean, labels).coverage, "");
  days.at(-1).staleMetrics = ["subagents"];
  const stale = read();
  assert.equal(stale.agents.change, -.75);
  assert.equal(storyData(stale, labels).change, "—");
  assert.equal(storyData(stale, labels).quality, "Stale report");
  days[0].partialMetrics = ["agents"];
  days.at(-1).staleMetrics.push("agents");
  const partial = read();
  assert.equal(partial.agents.change, null);
  assert.equal(partial.agents.playing.rate, 1);
  assert.equal(galleryPreview(partial).change, null);
  const story = storyData(partial, labels);
  assert.equal(story.quality, "Partial data · Stale report");
  assert.equal(story.coverage, "* Partial data · † Stale report");
  assert.equal(story.change, "—");
  assert.deepEqual(story.averages, ["4*", "1†"]);
  assert.deepEqual(story.metrics.map(m => m.change), ["—", "—", "−100%", "0%"]);
  assert.deepEqual(story.metrics[0].rates.map(r => r.label), ["4*", "1†"]);
  assert.equal(story.days[0].flags, "*");
  assert.equal(story.days.at(-1).flags, "†");
});
