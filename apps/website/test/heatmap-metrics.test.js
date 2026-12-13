import assert from "node:assert/strict";
import test from "node:test";
import { heatmapMark, heatmapReading, heatmapValue, isPartialActivity } from "../src/heatmap-metrics.js";

test("All includes every activity type while Both only combines Git activity", () => {
  const day = { commits: 2, pushes: 3, agents: 5, subagents: 7 };
  assert.equal(heatmapValue(day, "all"), 17);
  assert.equal(heatmapValue(day, "both"), 5);
  for (const metric of ["commits", "pushes", "agents", "subagents"]) {
    assert.equal(heatmapValue(day, metric), day[metric]);
  }
  assert.equal(isPartialActivity(day), false);
});

test("All preserves Codex-only and legacy Git-only activity as partial observations", () => {
  const codex = { commits: null, pushes: null, agents: 0, subagents: 3 };
  const git = { commits: 2, pushes: 1 };
  assert.equal(heatmapValue(codex, "all"), 3);
  assert.equal(heatmapValue(codex, "both"), null);
  assert.equal(heatmapValue(git, "all"), 3);
  assert.equal(isPartialActivity(codex), true);
  assert.equal(isPartialActivity(git), true);
  assert.equal(heatmapValue({ commits: 2, pushes: null }, "both"), null);
});

test("measured zero remains distinct from completely unavailable activity", () => {
  const zero = { commits: 0, pushes: 0, agents: 0, subagents: 0 };
  const missing = { commits: null, pushes: null, agents: null, subagents: null };
  assert.equal(heatmapValue(zero, "all"), 0);
  assert.equal(heatmapValue(zero, "both"), 0);
  assert.equal(heatmapValue(missing, "all"), null);
  assert.equal(heatmapValue({}, "all"), null);
  assert.equal(isPartialActivity(missing), false);
});

test("aggregate readings retain the quality of only their constituent metrics", () => {
  const day = { commits: 2, pushes: 0, agents: 1, subagents: 0, tokens: 200,
    partialMetrics: ["commits"], staleMetrics: ["agents"] };
  assert.deepEqual(heatmapReading(day, "all"), { value: 3, partial: true, stale: true });
  assert.deepEqual(heatmapReading(day, "both"), { value: 2, partial: true, stale: false });
  assert.deepEqual(heatmapReading(day, "pushes"), { value: 0, partial: false, stale: false });
  assert.deepEqual(heatmapReading(day, "agents"), { value: 1, partial: false, stale: true });
  assert.deepEqual(heatmapReading({ commits: 0 }, "all"), { value: 0, partial: true, stale: false });
  const missing = { commits: 0, partialMetrics: ["pushes"], staleMetrics: ["pushes"] };
  assert.deepEqual(heatmapReading(missing, "both"), { value: null, partial: false, stale: true });
});

test("token coverage is independent of activity counts", () => {
  const day = { commits: 1, pushes: 0, agents: 1, subagents: 0, tokens: 4,
    tokensKnowledge: "partial", staleMetrics: ["tokens"] };
  assert.deepEqual(heatmapReading(day, "all"), { value: 2, partial: false, stale: false });
  assert.deepEqual(heatmapReading(day, "tokens"), { value: 4, partial: true, stale: true });
  assert.deepEqual(heatmapReading({ ...day, tokensKnowledge: "unknown" }, "tokens"),
    { value: null, partial: false, stale: true });
});

test("marks grow from dots to full circles before filling the corners", () => {
  assert.equal(heatmapMark(null, 100), null);
  assert.deepEqual(heatmapMark(0, 0), { size: 14, radius: 50, brightness: 0 });
  assert.deepEqual(heatmapMark(25, 100), { size: 65, radius: 50, brightness: 50 });
  assert.deepEqual(heatmapMark(72, 100), { size: 100, radius: 50, brightness: 85 });
  assert.deepEqual(heatmapMark(100, 100), { size: 100, radius: 24, brightness: 100 });
  assert.deepEqual(heatmapMark(1, 1_000_000), { size: 14.5, radius: 50, brightness: 1 });
  let previous = heatmapMark(0, 100);
  for (let value = 1; value <= 100; value++) {
    const mark = heatmapMark(value, 100);
    assert.ok(mark.size >= previous.size && mark.brightness >= previous.brightness);
    assert.ok(mark.radius <= previous.radius);
    if (mark.radius < 50) assert.equal(mark.size, 100);
    previous = mark;
  }
});
