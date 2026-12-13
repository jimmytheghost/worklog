import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const publisher = fileURLToPath(new URL("../publish-activity.py", import.meta.url));
test("device publisher preserves optional rolling windows without adding private fields or changing old snapshots", { skip: process.platform === "win32" ? "Remote POSIX installation requires fcntl; covered on macOS/Linux" : false }, () => {
  const python = process.platform === "win32" ? "python" : "python3";
  const script = `
import importlib.util, json, pathlib, os, sys, tempfile
spec = importlib.util.spec_from_file_location("publisher", sys.argv[1])
p = importlib.util.module_from_spec(spec); spec.loader.exec_module(p)
legacy = {"schemaVersion":1, "timeZone":"UTC", "generatedAt":"2026-11-17T22:37:00.000Z", "coverage":{"agentsAt":"2026-11-17T22:36:00.000Z", "agentsFrom":"2026-01-01", "commitsAt":None, "pushesAt":None}, "months":[{"month":"2026-11", "tokens":None, "agentDays":[], "projects":[]}]}
assert "rolling24Hours" not in p.device_activity(legacy)
window = {"start":"2026-11-16T22:30:00.000Z", "end":"2026-11-17T22:30:00.000Z", "tokens":0, "tokensKnowledge":"partial", "agents":0, "subagents":None, "agentDays":[{"localDate":"2026-11-17", "agents":1, "subagents":0, "PRIVATE_DAY":"excluded"}], "PRIVATE_WINDOW":"excluded"}
expected = {key: value for key, value in window.items() if key != "PRIVATE_WINDOW"}
expected["agentDays"] = [{key:value for key,value in day.items() if key != "PRIVATE_DAY"} for day in window["agentDays"]]
snapshot = dict(legacy, rolling24Hours=[window], PRIVATE_ACCOUNT="excluded", credentials="excluded")
snapshot["months"] = [dict(legacy["months"][0], tokenDays=[{"localDate":"2026-11-17","tokens":0,"tokensKnowledge":"partial","PRIVATE":"excluded"}])]
entry = p.device_activity(snapshot)
assert entry["months"][0]["tokenDays"] == [{"localDate":"2026-11-17","tokens":0,"tokensKnowledge":"partial"}]
assert entry["rolling24Hours"] == [expected]
assert "PRIVATE_ACCOUNT" not in entry and "credentials" not in entry
entry["PRIVATE_ACCOUNT"] = "excluded again"
entry["rolling24Hours"][0]["PRIVATE_WINDOW"] = "excluded again"
entry["rolling24Hours"][0]["agentDays"][0]["PRIVATE_DAY"] = "excluded again"
with tempfile.TemporaryDirectory() as temp:
    os.environ["HOME"]=temp
    root=pathlib.Path(temp)/"site"; root.mkdir(); (root/"index.html").write_text("fixture")
    p.exchange([sys.executable,"-c",p.remote_source(),str(root),"test-device",""], entry, None)
    installed=json.loads((root/"codex-devices.json").read_text())["devices"]["test-device"]
    assert installed["rolling24Hours"] == [expected]
    assert "PRIVATE_ACCOUNT" not in installed
print("Publisher optional rolling window and installation allowlist passed")
`;
  const result = spawnSync(python, ["-B", "-c", script, publisher], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  assert.match(result.stdout, /allowlist passed/);
});

test("account publisher allowlists percentages and fails closed independently of activity publishing", () => {
  const script = `
import importlib.util, json, sys
from datetime import datetime, timezone
from unittest.mock import patch
from urllib.error import URLError
spec = importlib.util.spec_from_file_location("publisher", sys.argv[1])
p = importlib.util.module_from_spec(spec); spec.loader.exec_module(p)
now = datetime(2026,11,29,21,0,tzinfo=timezone.utc)
window = {"usedPercent":5,"windowDurationMinutes":10080,"resetsAt":"2026-12-01T23:45:15Z","private":"omit"}
account = {"observedAt":"2026-11-29T20:55:00Z","email":"omit","sourceInstanceId":"omit","planType":"omit","credits":{"balance":"omit"},"rateLimits":[{"limitId":"codex","primary":window,"secondary":None},{"limitId":"other-account","primary":dict(window,usedPercent=90)}]}
snapshot = {"codexAccount":account,"sources":[{"sourceSystem":"codex_account","status":"connected","freshness":"fresh"}],"private":"omit"}
expected = {"observedAt":"2026-11-29T20:55:00Z","windows":[{"durationMinutes":10080,"remainingPercent":95,"resetsAt":"2026-12-01T23:45:15Z"}]}
assert p.public_usage(snapshot,now) == expected
for used in (0,100):
    changed = dict(account,rateLimits=[{"limitId":"codex","primary":dict(window,usedPercent=used)}])
    assert p.public_usage(dict(snapshot,codexAccount=changed),now)["windows"][0]["remainingPercent"] == 100-used
for observed in ("invalid","2026-11-29T20:25:00Z","2026-11-29T21:01:00Z"):
    assert p.public_usage(dict(snapshot,codexAccount=dict(account,observedAt=observed)),now) is None
for change in ({"usedPercent":-1},{"usedPercent":101},{"usedPercent":True},{"usedPercent":"5"},{"resetsAt":None},{"resetsAt":"2026-11-29T21:00:00Z"},{"windowDurationMinutes":None}):
    changed=dict(account,rateLimits=[{"limitId":"codex","primary":dict(window,**change)}])
    assert p.public_usage(dict(snapshot,codexAccount=changed),now) is None
assert p.public_usage(dict(snapshot,sources=[]),now) is None
assert p.public_usage(dict(snapshot,codexAccount=dict(account,rateLimits=[{"limitId":"unknown"}])),now) is None
assert p.public_usage(dict(snapshot,codexAccount=dict(account,rateLimits=[{"limitId":"codex"},{"limitId":"codex"}])),now) is None
legacy={"schemaVersion":1,"generatedAt":"2026-11-29T21:00:00Z","timeZone":"UTC","coverage":{"commitsAt":"2026-11-29T20:55:00Z","agentsAt":"2026-11-29T20:55:00Z"},"months":[{"month":"2026-11","projects":[]}]}
def local(path,**kwargs):
    if path == "/api/website": return dict(legacy)
    raise URLError("account endpoint unavailable")
with patch.object(sys,"argv",["publisher","test-host","/test/worklog"]), patch.object(p,"read_local",side_effect=local), patch.object(p,"publish") as install:
    p.main()
    payload=install.call_args.args[1]
    assert payload["usageRemaining"] is None
    assert payload["months"] == legacy["months"]
print("Account projection and unavailable fallback passed")
`;
  const result = spawnSync(process.platform === "win32" ? "python" : "python3", ["-B", "-c", script, publisher], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  assert.match(result.stdout, /fallback passed/);
});

test("publisher validates the account proof, history delta and both guarded and regular feed formats", () => {
  const suite = fileURLToPath(new URL("./publisher_cases.py", import.meta.url));
  const result = spawnSync(process.platform === "win32" ? "python" : "python3",
    ["-B", suite], { encoding: "utf8", timeout: 25_000 });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
});
