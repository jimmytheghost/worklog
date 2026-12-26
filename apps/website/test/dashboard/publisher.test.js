import assert from "node:assert/strict";
import { gzipSync, gunzipSync } from "node:zlib";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { dashboardFeeds } from "./feeds.js";

const publisher = fileURLToPath(new URL("../../publish-activity.py", import.meta.url));
const python = process.platform === "win32" ? "python" : "python3";

// No local API, GitHub, or SSH calls. Exercise the real publisher on synthetic data.
function project(snapshot, operation) {
  const result = spawnSync(python, ["-B", "-c", `
import gzip, importlib.util, json, sys
from unittest.mock import patch
spec = importlib.util.spec_from_file_location("publisher", sys.argv[1])
p = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p)
snapshot = json.loads(gzip.decompress(sys.stdin.buffer.read()))
if sys.argv[2] == "primary":
    with patch.object(sys, "argv", ["publisher", "test-host", "/fixture"]), \\
         patch.object(p, "read_local", side_effect=lambda path, **kw: snapshot if path == "/api/website" else {}), \\
         patch.object(p, "publish") as install:
        p.main()
        output = install.call_args.args[1]
elif sys.argv[2] == "device":
    output = p.device_activity(snapshot)
elif sys.argv[2] == "gauge":
    output = p.allowance_samples([snapshot["usageRemaining"]], historical=False)
else:
    output = p.primary_history(snapshot)
sys.stdout.buffer.write(gzip.compress(json.dumps(output).encode()))
`, publisher, operation], { input: gzipSync(JSON.stringify(snapshot)), timeout: 15000, maxBuffer: 4 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr?.toString() || result.error?.message);
  return JSON.parse(gunzipSync(result.stdout).toString());
}

const projectDays = [
  {localDate: "2026-11-16", name: "example/clock", agents: 1, subagents: 1, tokens: 120, tokensKnowledge: "complete"},
  {localDate: "2026-11-16", name: null, agents: 0, subagents: 0, tokens: 30, tokensKnowledge: "partial"},
  {localDate: "2026-11-18", name: null, agents: 0, subagents: 0, tokens: 0, tokensKnowledge: "complete"},
  {localDate: "2026-11-19", name: null, agents: 1, subagents: 0, tokens: null, tokensKnowledge: "unknown"},
];
const history = [{
  observedAt: "2026-11-16T19:00:00Z",
  windows: [{durationMinutes: 300, remainingPercent: 0, resetsAt: "2026-11-16T20:00:00Z"},
            {durationMinutes: 10080, remainingPercent: 82, resetsAt: "2026-11-21T20:00:00Z"}],
}];

function syntheticProjection() {
  const {primary} = dashboardFeeds();
  primary.publicProjectionVersion = 2;
  primary.months[0].projects[0].key = "d".repeat(64);
  return primary;
}

function extended() {
  const primary = syntheticProjection();
  primary.months[0].projectDays = projectDays.map(day => ({...day, sessionId: "EXCLUDED", localPath: "EXCLUDED"}));
  primary.usageHistory = history.map(row => ({
    ...row, accountHash: "EXCLUDED", windows: row.windows.map(window => ({...window, extra: "EXCLUDED"})),
  }));
  return primary;
}

test("legacy feeds omit project rows and have no historical allowance", () => {
  const primary = syntheticProjection();
  assert.equal("projectDays" in project(primary, "device").months[0], false);
  assert.deepEqual(project(primary, "history"), []);
});

test("only primary publishes allowance history and both projections strip extra nested metadata", () => {
  const source = extended();
  assert.deepEqual(project(source, "history"), history);
  for (const operation of ["device", "primary"]) {
    const output = project(source, operation);
    assert.deepEqual(output.months[0].projectDays, projectDays);
    if (operation === "device") assert.equal("usageHistory" in output, false);
    else assert.deepEqual(output.usageHistory, history);
    assert.doesNotMatch(JSON.stringify(output), /EXCLUDED/);
  }
});

test("only the primary history carries a confirmed banked reset on the affected window", () => {
  const source = extended();
  const sample = source.usageHistory[0];
  sample.bankedResetCount = 3;
  sample.bankedResetUsed = true;
  sample.windows[1].bankedResetCount = 3;
  sample.windows[1].bankedResetUsed = true;
  source.usageRemaining = sample;
  const expected = structuredClone(history);
  expected[0].windows[1].bankedResetUsed = true;
  const primary = project(source, "primary");
  assert.deepEqual(primary.usageHistory, expected);
  assert.doesNotMatch(JSON.stringify(primary), /bankedResetCount|EXCLUDED/);
  assert.deepEqual(project(source, "gauge"), history);
  assert.doesNotMatch(JSON.stringify(project(source, "device")), /usageHistory|bankedReset/);
});

test("allowance history drops invalid redemption flags without discarding the reading", () => {
  const source = extended();
  source.usageHistory = [false, 1, "true", null, {private: true}].map((bankedResetUsed, i) => ({
    observedAt: "2026-11-16T19:0" + i + ":00Z",
    windows: [{...history[0].windows[1], bankedResetUsed}],
  }));
  assert.deepEqual(project(source, "history"), source.usageHistory.map(({observedAt}) => ({
    observedAt, windows: [history[0].windows[1]],
  })));
});

test("measure the synthetic cost of 30 days with four project rows daily and one allowance window at five-minute intervals", t => {
  const primary = syntheticProjection();
  const rows = [];
  const samples = [];
  for (let day = 1; day <= 30; day++) {
    const localDate = "2026-11-" + String(day).padStart(2, "0");
    for (let n = 1; n <= 4; n++) rows.push({...projectDays[0], localDate, name: "example/project-" + n});
    for (let minute = 0; minute < 1440; minute += 5) {
      const time = Date.UTC(2026, 10, day, 0, minute);
      const week = 7 * 86400000;
      samples.push({observedAt: new Date(time).toISOString(), windows: [
        {durationMinutes: 10080, remainingPercent: 70, resetsAt: new Date((Math.floor(time / week) + 1) * week).toISOString()},
      ]});
    }
  }
  primary.months[0].projectDays = rows;
  primary.usageHistory = samples;
  const result = project(primary, "primary");
  assert.equal(result.months[0].projectDays.length, 120);
  assert.equal(result.usageHistory.length, 8640);
  const size = Buffer.byteLength(JSON.stringify({projectDays: result.months[0].projectDays, usageHistory: result.usageHistory}));
  t.diagnostic(`Additional compact JSON payload: ${size} bytes`);
});
