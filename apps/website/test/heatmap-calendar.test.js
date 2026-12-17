import assert from "node:assert/strict";
import test from "node:test";
import { heatmapCalendar } from "../src/heatmap.js";
import { heatmapReading } from "../src/heatmap-metrics.js";

test("the two heatmap windows end on the same reporting day and align to Monday", () => {
  const year = heatmapCalendar([], "2026-12-13", 365);
  const quarter = heatmapCalendar([], "2026-12-13", 90);
  assert.equal(year.days.length, 365);
  assert.equal(year.days[0].date, "2025-12-14");
  assert.equal(year.offset, 6);
  assert.equal(year.weeks, 53);
  assert.equal(quarter.days[0].date, "2026-09-15");
  assert.equal(quarter.offset, 1);
  assert.equal(quarter.weeks, 13);
  assert.deepEqual(year.days.slice(-90), quarter.days);
  assert.equal(quarter.days.at(-1).date, "2026-12-13");
});

test("missing dates keep their own cells across leap day and daylight saving", () => {
  const series = [
    { date: "2024-03-11", commits: 1 },
    { date: "2024-03-09", commits: 0 },
    { date: "2024-02-29", commits: 7 },
  ];
  const { days, weeks } = heatmapCalendar(series, "2024-03-11", 90);
  assert.equal(weeks, 14);
  assert.equal(new Set(days.map(d => d.date)).size, 90);
  assert.equal(days.at(-12).commits, 7);
  assert.equal(days.at(-2).date, "2024-03-10");
  assert.deepEqual(days.slice(-3).map(day => heatmapReading(day, "commits").value), [0, null, 1]);
});
