# MacBook Pro handoff for missing Codex token history

**December 13, 2026 · Recovery applied and published.** The MacBook Pro runs [`6cb3eb1`](https://github.com/jimmytheghost/worklog/commit/6cb3eb17116a47f05f352d1591a7b2d77de0cb7f). [Live Mac report](https://www.jimmyweber.com/worklog/?device=primary) · [Release record](dashboard-build-plan.md#release-record)

## Verified outcome

The second pass covered all 49 partial dates and all 20 previously excluded archives. It added **514,641,159** tokens and removed **703,049,799** duplicate tokens. The Mac now reports **9,039,480,584** observed tokens through December 12 in Denver. This excludes the open day and all other devices. Account totals remain separate.

| Closed activity dates | After archive support | After turn verification |
| --- | ---: | ---: |
| Complete for represented sessions | 71 | 82 |
| Partial | 49 | 38 |
| Unknown | 0 | 0 |
| Observed tokens | 9,227,889,224 | 9,039,480,584 |

Of the original 49 partial dates, 32 rose, six fell and 11 held steady. Twelve became complete for the sessions represented. August 16 also changed. Removing 24,876,181 copied tokens reduced that day to 87,216,924 and exposed partial evidence. No activity date disappeared. Missing readings, resets and unverified starting balances still limit coverage. Calendar dates without evidence remain unavailable.

| Evidence through December 12 | Change in observed tokens |
| --- | ---: |
| 118 child sessions matching the turn index, after replacing overlapping checkpoints | +287,996,333 |
| 14 earlier archives with distinct, independently dated readings | +226,644,826 |
| Parent readings copied into 70 forks | −702,247,194 |
| Earlier sibling readings repeated in 21 sessions | −802,605 |
| Net change | −188,408,640 |

The [evidence rules](data-contract.md#daily-observed-token-evidence) require exact turn positions. Three child sessions failed that check, so 9,317,177 potential additional tokens stayed out. Of the six remaining archives, five had no numeric readings and one had 246,443 tokens associated with a different turn owner. Leave these excluded unless independent evidence resolves the conflict.

The isolated audit read all 888 indexed files (53 plain, 834 compressed siblings and one moved archive) and examined 18 additional candidates. Two of the 20 extras lacked an eligible indexed match and had no numeric readings. Replaying the same input inserted zero events and left the report unchanged. One malformed metadata line and one missing-counter warning remain. Migration 0005 preserved the prior state of 1,510 corrected session-minutes, including 1,418 previously absent rows and 92 existing rows. A separate reconstruction matched every closed minute value, including nulls.

The original Mac service published on restart and again after each of two refreshes. Both reports and the downloaded daily CSV matched the replay on all 120 closed activity dates. November 17 rose from 465,223,724 partial to 498,485,716 across 680 minute rows, nine agents and 15 subagents. August 14 fell from 453,250,712 to 122,889,902 partial. October 7 recovered 4,163,474 from independently timed readings, bringing it to 33,063,054 partial. December 9 still has 1,147,800 across eight rows. See the [delivery and integrity checks](dashboard-build-plan.md#release-record).

## First archive recovery

The following figures record the earlier pass at [`4b9fb9a`](https://github.com/jimmytheghost/worklog/commit/4b9fb9aaf39dfb582d5f1bb63fc9f67994e14dac), before turn verification.

The [December 12 replay](daily-token-validation.md#december-12-integration) read 24 of 857 rollouts. The next day's inventory found 880 indexed paths. Only 45 plain files remained. Codex had compressed 834 in place and moved one more to `archived_sessions` while retaining its original path in the index. That thread was marked archived and the exact basename and session metadata matched. All 835 archives passed single-frame verification. Twenty additional archives reused indexed IDs under other filenames. Their numeric observations predated the corresponding indexed starts. They were excluded, as were foreign sections in forked rollouts.

The private replay read 880 files and produced 15,632 session-minute buckets. It inserted 7,880 events on the disposable copy. Repeating the same input inserted zero events and left the projection unchanged. The collector skipped one malformed metadata line on August 9. One November 14 session lacked cumulative counters, so local sync remained partial. Neither gap was filled from account usage.

| Closed Denver activity dates through December 12 | Before | After |
| --- | ---: | ---: |
| Numeric subtotals | 95 | 120 |
| Complete for represented sessions | 5 | 71 |
| Partial | 90 | 49 |
| Unknown | 25 | 0 |
| Observed tokens | 5,803,078,185 | 9,227,889,224 |

Three closed subtotals decreased. On October 7, 20 and 31, one session per date had an earlier checkpoint that counted a carried balance. The first indexed total less the explicitly reported latest increment was 4,163,474, 8,485,305 and 31,049,543 respectively. The replay excluded those balances, counted later increases and preserved all original events. After other recovered sessions, the daily subtotals were 28,899,580, 80,150,629 and 26,057,129 respectively. All three were partial at that stage.

SQLite, the local projection, the primary feed, the live MacBook Pro table and its daily CSV agreed. July 28 went from unknown to 12,939,872 partial tokens across 36 minute rows. August 7 rose from a partial zero to 230,854,505 across 412 rows, three agents and 19 subagents. November 1 used the 25-hour Denver day. December 9 stayed at 1,147,800 across the same eight rows. The CSV reported `local` and matched tokens and quality on all 120 completed activity dates. No measured zero day remained. These are [observed subtotals](data-contract.md#daily-observed-token-evidence), with no claim of exhaustive coverage.

## Procedure for a future authorized recovery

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

If the schema differs, inspect column names and the [index adapter](../packages/collector-codex/src/sqlite.ts) before adapting the count. Distinguish missing files, permissions, other formats and wrong roots. For missing paths, check the indexed archive flag and exact moved basename as described in the [data contract](data-contract.md#daily-observed-token-evidence). Check the installed bundle for archive support. Never bulk-import unindexed files, restore files into Codex or extract transcripts to disk. A duplicate or inherited session can appear under another filename. Keep raw identifiers, paths, account proofs, private projects and credentials out of reports and Git.

## 2. Validate and replay offline

Use Node 24+ with Zstandard support in **both** the build and installed runtime. Check the actual service Node can load its existing external dependencies and open an in-memory `better-sqlite3` database. Compare the installed migrations with the build. Verify every existing migration and test any additions on a disposable backup first. Review changes since the deployed revision and isolate the collector fix if main now contains unrelated runtime changes. Read the [collector](../packages/collector-codex/src/collector.ts) and [archive reader](../packages/collector-codex/src/rollout.ts). A matching session and a verifiable single frame with a declared size are required for archived input.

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
- If the deployed service already supports the verified evidence, use its normal refresh after verification. If the replay finds no recoverable evidence, report that result and leave the installation unchanged. If a format is unsupported, preserve the evidence, test any narrow fix with synthetic fixtures and repeat the isolated audit before rollout. Do not proceed with unexplained differences.

## 3. Apply only verified recovery

Before any live refresh or service change, save the installed service bundle and map, migration directory, version information and file modes privately. Take a fresh `backup_ledger "$save/pre-change.sqlite"`. Confirm that the current publisher is already enrolled for the primary and that automatic publication on startup is safe. Leave the existing publisher, service definition and native package in place.

For the upgrade from `4b9fb9a`, install the validated additive migration 0005 and its journal before the bundle. Preserve existing migrations. If the service needs the fix, stage the validated `apps/service/dist/server.js` and map beside the actual installed files and replace them atomically, preserving ownership and modes. Keep unrelated files intact. Do not rebuild from the sync folder. After verifying the existing service job, restart it once with `launchctl kickstart -k "gui/$(id -u)/com.jimmyweber.worklog-service"`. Never create or register a job. If the expected job is absent, identify the actual launcher and avoid a second listener. Wait for startup sync and publication to settle.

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
