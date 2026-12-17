import assert from "node:assert/strict";
import test from "node:test";
import { projectLabel, projectTimeline } from "../src/projects.js";

const commit = date => ({ date, kind: "commit" });
const push = date => ({ date, kind: "push" });
const start = "2024-02-28";

test("daily project counts preserve separate pushes, leap day and empty dates", () => {
  const end = "2024-03-01";
  const events = [push(end), commit("2024-02-27"), push(start), commit(start), push(start), push("2024-03-02")];
  assert.deepEqual(projectTimeline(events, { start, end }), [
    { start, end: start, commits: 1, pushes: 2 },
    { start: "2024-02-29", end: "2024-02-29", commits: 0, pushes: 0 },
    { start: end, end, commits: 0, pushes: 1 },
  ]);
  assert.deepEqual(projectTimeline([], { start, end: start }), [
    { start, end: start, commits: 0, pushes: 0 },
  ]);
});

test("71 days switches to Monday weeks clipped to the selected dates", () => {
  assert.equal(projectTimeline([], { start, end: "2024-05-07" }).length, 70);
  const end = "2024-05-08";
  const events = [
    commit("2024-02-27"), commit(start), push("2024-03-03"), push("2024-03-04"),
    commit("2024-03-10"), commit(end), push("2024-05-09"),
  ];
  const weeks = projectTimeline(events, { start, end });
  assert.equal(weeks.length, 11);
  assert.deepEqual(weeks[0], { start, end: "2024-03-03", commits: 1, pushes: 1 });
  assert.deepEqual(weeks[1], { start: "2024-03-04", end: "2024-03-10", commits: 1, pushes: 1 });
  assert.deepEqual(weeks.at(-1), { start: "2024-05-06", end, commits: 1, pushes: 0 });
  assert.ok(weeks.slice(2, -1).every(row => row.commits === 0 && row.pushes === 0));
});

test("491 days switches to calendar months without counting events outside the selection", () => {
  assert.equal(projectTimeline([], { start, end: "2025-07-01" }).length, 71);
  const end = "2025-07-02";
  const events = [
    push("2024-02-27"), push(start), commit("2024-02-29"), commit("2024-03-01"),
    push("2024-03-31"), push(end), commit("2025-07-03"),
  ];
  const months = projectTimeline(events, { start, end });
  assert.equal(months.length, 18);
  assert.deepEqual(months[0], { start, end: "2024-02-29", commits: 1, pushes: 1 });
  assert.deepEqual(months[1], { start: "2024-03-01", end: "2024-03-31", commits: 1, pushes: 1 });
  assert.deepEqual(months.at(-1), { start: "2025-07-01", end, commits: 0, pushes: 1 });
  assert.ok(months.slice(2, -1).every(row => row.commits === 0 && row.pushes === 0));
});

test("only explicitly mapped anonymous IDs receive names and public names are left alone", () => {
  const names = { "001122334455": "Star map", "abcdef123456": "  ", "example/clock": "Other" };
  assert.equal(projectLabel("Private project 001122334455", names), "Star map");
  for (const name of ["Private project 001122334455x", "Private project abcdef123456",
    "Private project 0123456789ab", "example/clock", "Unattributed"]) {
    assert.equal(projectLabel(name, names), name);
  }
  assert.equal(projectLabel("Private project 001122334455", Object.create(names)), "Private project 001122334455");
});
