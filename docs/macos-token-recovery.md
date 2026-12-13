# MacBook Pro handoff for missing Codex token history

**December 13, 2026 · Investigation pending on the Mac.** When Jimmy asks you to execute this handoff, investigate the primary MacBook Pro, backfill every verifiable local observation and verify automatic delivery to [Worklog](https://www.jimmyweber.com/worklog/?device=primary). This document alone does not authorize a deployment.

The [December 12 Mac replay](daily-token-validation.md#december-12-integration) read only 24 of 857 indexed rollouts. Of 120 activity dates, 95 had numeric subtotals and 25 were unknown. The cause of the 833 unreadable rollouts was never established. On Windows, the index still named plain files after Codex compressed them. [Shared collector fix aa3ec9d](https://github.com/jimmytheghost/worklog/commit/aa3ec9d1c2cea145500594926c9b673e12b47dce) recovered 170 archives there. Measure the Mac independently.

**No scheduled tasks, new LaunchAgents, timers, reminders or monitoring.** Leave Windows, the Mac mini, login items, power settings, frontend, host configuration, pairing and credentials alone. Keep one existing Mac service and ledger. Never copy another machine’s observations or use account usage to fill gaps. Follow [AGENTS.md](../AGENTS.md), the [daily evidence rules](data-contract.md#daily-observed-token-evidence) and [current publisher operations](../WEBSITE-HANDOFF.md#current-publishers). Older scheduled publishing instructions are historical.

## 1. Identify the live installation and count candidates

Use the signed-in Mac account. Confirm the existing `com.jimmyweber.worklog-service` job, its PID and the single listener on `127.0.0.1:4317` agree. Inspect the actual Node binary, service bundle, migration path, ledger, reporting zone, Codex root and packaged app root privately. Do not dump the process environment or plist into chat. Verify `/health` identifies `@agent-dashboard/service`, `/api/website` uses `America/Denver` and projection v2, and the existing primary publisher config has **no device key**. Resolve mismatches before changing the runtime.

Use a fresh independent clone of [GitHub main](https://github.com/jimmytheghost/worklog) outside sync. Preserve the [damaged Dropbox checkout](git-storage.md#mac-release-checkout-november-17-2026) and existing runtime paths. Run the following in one Bash shell, stopping on errors. Match `CODEX_HOME` to the service before proceeding. The commands assume the verified default ledger.

```bash
set -euo pipefail
umask 077
mkdir -p "$HOME/WorklogBackups"
save=$(mktemp -d "$HOME/WorklogBackups/mac-tokens.XXXXXXXX")
base=http://127.0.0.1:4317
site=https://www.jimmyweber.com/worklog
ledger="$HOME/.agent-dashboard/agent-dashboard.sqlite"
export CODEX_HOME="${CODEX_HOME:-$HOME/.codex}"
git clone --branch main https://github.com/jimmytheghost/worklog.git "$save/source"
cd "$save/source"
git merge-base --is-ancestor aa3ec9d HEAD
git rev-parse HEAD
curl -fsS "$base/health"
curl -fsS "$base/api/website" -o "$save/local-before.json"
curl -fsSL -H 'Cache-Control: no-cache' "$site/activity.json" -o "$save/primary-before.json"
curl -fsSL -H 'Cache-Control: no-cache' "$site/codex-devices.json" -o "$save/devices-before.json"
```

This inventory counts paths only. It neither reads transcripts nor treats an existing file as proof of usage. Use Python 3.9+ with the system time zone database.

```bash
python3 - <<'PY'
from collections import Counter
from pathlib import Path
import os, re, sqlite3
root = Path(os.environ["CODEX_HOME"]).resolve(strict=True)
indexes = {int(m[1]): f for f in root.iterdir()
           if (m := re.fullmatch(r"state_(\d+)\.sqlite", f.name))
           and f.is_file() and not f.is_symlink()}
if not indexes:
    raise SystemExit("No versioned state index. Check the service root.")
db = sqlite3.connect(indexes[max(indexes)].as_uri() + "?mode=ro", uri=True)
def classify(raw):
    if not raw:
        return "no path"
    path = root / raw
    if not path.resolve().is_relative_to(root):
        return "outside root"
    if path.suffix == ".zst":
        return "indexed archive" if path.is_file() else "missing"
    if path.suffix != ".jsonl":
        return "other format"
    sibling = Path(str(path) + ".zst")
    if not sibling.resolve().is_relative_to(root):
        return "outside root"
    if path.is_file():
        return "both, prefer plain" if sibling.is_file() else "plain"
    return "archive candidate" if sibling.is_file() else "missing"
counts = Counter(classify(row[0]) for row in db.execute("SELECT rollout_path FROM threads"))
db.close()
print("Indexed", sum(counts.values()), dict(counts))
PY
```

If the schema differs, inspect column names and the [index adapter](../packages/collector-codex/src/sqlite.ts) before adapting the count. Distinguish missing files, permissions, other formats and wrong roots. Check the installed bundle for archive support. Never bulk-import unindexed files, restore files into Codex or extract transcripts to disk. A duplicate or inherited session can appear under another filename. Keep raw identifiers, paths, account proofs, private projects and credentials out of reports and Git.

## 2. Validate and replay offline

Use Node 24+ with Zstandard support in **both** the build and installed runtime. Check the actual service Node can load its existing external dependencies and open an in-memory `better-sqlite3` database. Check that the installed migrations match the build. Review changes since the deployed revision and isolate the collector fix if main now contains unrelated runtime changes. Read the [collector](../packages/collector-codex/src/collector.ts) and [archive reader](../packages/collector-codex/src/rollout.ts). A matching session and a verifiable single frame with a declared size are required for archived input.

```bash
node -e "require('node:zlib').createZstdDecompress().destroy()"
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
pnpm build
git diff --check
```

Use SQLite online backup to include committed WAL data. Keep the original backup untouched. The [audit](../apps/service/scripts/audit-daily-tokens.ts) writes to a disposable database and a new private output, without starting a service or publishing.

```bash
backup_ledger() {
  python3 - "$ledger" "$1" <<'PY'
from pathlib import Path
import sqlite3, sys
source, target = map(Path, sys.argv[1:])
src = sqlite3.connect(source.resolve(strict=True).as_uri() + "?mode=ro", uri=True)
target.touch(mode=0o600, exist_ok=False)
dst = sqlite3.connect(target)
src.backup(dst)
if dst.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
    raise SystemExit("Backup integrity failed")
print("Backup event count", dst.execute("SELECT count(*) FROM normalized_events").fetchone()[0])
dst.close()
src.close()
PY
}
backup_ledger "$save/before.sqlite"
cp "$save/before.sqlite" "$save/replay.sqlite"
pnpm --filter @agent-dashboard/service exec tsx scripts/audit-daily-tokens.ts \
  "$save/replay.sqlite" "$save/replay.json" > "$save/audit.json"
```

Review `audit.json` for files read, buckets, malformed lines, warnings by code and before/after coverage. Require a successful or explained partial first pass, zero new events on identical replay and `replay.stable` true. The live day can grow. Compare completed Denver dates separately using this helper, which also works on the live projections in step 3.

```bash
compare_days() {
  python3 - "$@" <<'PY'
from collections import Counter
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo
import json, sys
today = datetime.now(ZoneInfo("America/Denver")).date().isoformat()
def days(file):
    feed = json.loads(Path(file).read_bytes())
    if feed["timeZone"] != "America/Denver":
        raise SystemExit("Wrong reporting zone")
    rows = [r for m in feed["months"] for r in m["tokenDays"] if r["localDate"] < today]
    result = {r["localDate"]: (r["tokens"], r["tokensKnowledge"]) for r in rows}
    if len(result) != len(rows):
        raise SystemExit("Duplicate date")
    print(Path(file).name, len(rows), dict(Counter(q for n,q in result.values())),
          "observed subtotal", sum(n for n,q in result.values() if n is not None))
    return result
before, after = map(days, sys.argv[1:])
for d in sorted(before.keys() | after.keys()):
    if before.get(d) != after.get(d):
        print(d, before.get(d, "absent"), "->", after.get(d, "absent"))
PY
}
compare_days "$save/local-before.json" "$save/replay.json"
```

- Investigate every lost date, lower subtotal, quality regression or unexplained jump. Compare the same session and Denver day privately. Minute increases replace overlapping same-day checkpoints or compatible thread deltas. Never sum these streams or distribute a first cumulative reading, reset, inherited baseline, gap or account bucket across dates. Keep nulls, observed zeroes and partial subtotals distinct.
- Verify backup event IDs survive, monthly Git history remains intact, and named projects plus Unattributed reconcile to tokens, agents and subagents for every date. Count sessions once per active date and role. Check public allowlists and all warning categories. Do not expose sample session lines.
- If the deployed service already supports archives, use its normal refresh after verification. If the replay finds no recoverable evidence, report that result and leave the installation unchanged. If a format is unsupported, preserve the evidence, test any narrow fix with synthetic fixtures and repeat the isolated audit before rollout. Do not proceed with unexplained differences.

## 3. Apply only verified recovery

Before any live refresh or service change, save the installed service bundle and map, migration directory, version information and file modes privately. Take a fresh `backup_ledger "$save/pre-change.sqlite"`. Confirm that the current publisher is already enrolled for the primary and that automatic publication on startup is safe. Leave the existing publisher, service definition and native package in place.

If the service needs the fix, stage the validated `apps/service/dist/server.js` and map beside the actual installed files and replace them atomically, preserving ownership and modes. Keep unrelated files intact. Do not rebuild from the sync folder. After verifying the existing service job, restart it once with `launchctl kickstart -k "gui/$(id -u)/com.jimmyweber.worklog-service"`. Never create or register a job. If the expected job is absent, identify the actual launcher and avoid a second listener. Wait for startup sync and publication to settle.

Check one healthy service and one responsive menu-bar app. Run `refresh_mac one`, wait for the site to catch up, then run `refresh_mac two` and verify again. Use the existing enrolled sync callback exclusively.

```bash
refresh_mac() {
  curl -fsS --max-time 600 -H 'Content-Type: application/json' -d '{}' \
    "$base/api/sync/codex" -o "$save/sync-$1.json"
  curl -fsS "$base/api/website" -o "$save/local-$1.json"
  compare_days "$save/replay.json" "$save/local-$1.json"
}
check_site() {
  curl -fsSL -H 'Cache-Control: no-cache' "$site/activity.json" -o "$save/primary-$1.json"
  compare_days "$save/local-$1.json" "$save/primary-$1.json"
}
```

Run `check_site one` and `check_site two` after their respective refreshes. Retry the reads briefly in this session if needed. For each pass confirm an advancing primary `generatedAt`, matching `coverage.agentsAt` and matching completed dates. Inspect local and account sync results separately. Account data can advance from a paired Windows PC. Preserve the newest verified account reading and Mac allowance history. Re-read `codex-devices.json` and check the Windows report still exists and its completed dates remain intact, allowing for independent device activity.

Reconcile a newly recovered closed date across read-only SQLite, local API, `activity.json`, the **MacBook Pro** filter in the Tokens table and a downloaded daily CSV with source `local`. Use Denver day boundaries including DST. Check December 9 against its earlier 1,147,800-token subtotal and explain any change. Verify an older `/api/history?month=YYYY-MM` response and SQLite integrity. Recheck retained event IDs against the latest backup. Do not claim a zero day or complete device history without evidence.

## Recovery and closeout

If the new service fails, preserve the post-change ledger with another online backup, verify the previous bundle on a disposable copy and restore only compatible runtime files. Restart only the verified existing service. Never overwrite the live ledger, remove history, force an older public report or bypass publisher guards. If delivery fails, preserve the last verified report, diagnose the enrolled publisher and report any blocked checks separately.

Report the installed revision, backup location, indexed/archive/readable counts, duplicate exclusions, before/after closed dates and subtotals, remaining unknown or partial dates, tests, replay stability, feed timestamps and a reconciled example. Update the [release record](dashboard-build-plan.md#release-record) and [handoff](handoff.md#next-session-priority) with verified outcomes. Validate, commit and push only intentional source or documentation changes from the independent checkout. No follow-up automation.
