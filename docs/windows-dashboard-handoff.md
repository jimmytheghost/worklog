# Windows agent handoff

[Current copy on GitHub](https://github.com/jimmytheghost/worklog/blob/main/docs/windows-dashboard-handoff.md) · [Repository instructions](../AGENTS.md) · [Overview reference](images/portfolio/windows-overview-v4.png) · [Heatmap reference](images/portfolio/windows-heatmap-v4.png)

## Message to give the Windows agent

> Upgrade Worklog on this Windows PC using https://github.com/jimmytheghost/worklog/blob/main/docs/windows-dashboard-handoff.md. Start from current GitHub main, check what’s already installed, finish the remaining steps and verify the running app. Preserve my history, startup preference and existing sharing settings. Report what passed and anything still pending.

## Where to resume

**December 25, 2026.** The [Mac GitHub recovery](dashboard-build-plan.md#december-25-github-history) is live on the shared website. The Windows service upgrade is still pending. The first sync with the new collector checks full branch histories and available Repository Activity. Allow that pass to finish before verifying a second refresh. Compare shared GitHub events by identity across devices.

**December 24, 2026.** The Windows UI is implemented. [Windows runner checks](https://github.com/jimmytheghost/worklog/actions/runs/51640219597) passed at [fdd2fe4](https://github.com/jimmytheghost/worklog/commit/fdd2fe4202b4c42a6fd00a9bb953c5b510792340) with synthetic readings. The runner built the app, rendered all 12 view and theme combinations, toggled usage details and verified date selection across views. The Mac app, website portfolio and GitHub screenshots are complete.

**Remaining work on Jimmy’s PC** is to install the current tray and service, preserve the enrolled secondary publisher, check real tray behavior and verify existing account connections. Suno sign-in and live pairing have not been verified on this PC. The last recorded installation used `%LOCALAPPDATA%\WorklogRuntime\source-mirror`, Start with Windows enabled, and the old scheduled publisher disabled. Inspect the machine before relying on those details.

- If the installed build already includes these changes, verify the [running installation](#4-verify-the-running-installation) and finish only missing checks. Keep a working package in place.
- If the request is for review only, stop after [build and preview](#2-build-and-preview). A link to this document alone does not change account or sharing permissions.
- Use GitHub main even when this file was opened in Dropbox. Preserve synced files, conflicts and Git metadata. Leave the Mac, hosted dashboard, portfolio, host configuration and prior backfill alone. Do not add tasks, reminders or monitors.

## 1. Identify the current installation

Use Jimmy’s usual signed-in Windows account. Work in one PowerShell session. Read [AGENTS.md](../AGENTS.md). Keep the old checkout, package and dependencies intact. Keep paths, account identifiers, raw API responses, logs, screenshots of real activity and credentials out of public reports and Git.

1. Locate the running `Worklog.exe` and its adjacent `checkout.json`. Verify the recorded checkout, Node and Codex paths privately. Check the current user’s `Run\Worklog` startup entry and Windows Startup Apps state. Record the existing revision and settings for recovery. Source HEAD alone does not prove which binary is running.
2. Identify the owner of `127.0.0.1:4317` with `Get-NetTCPConnection` and `Get-CimInstance Win32_Process`. Match its Node command to that checkout’s `apps\service\dist\server.js` and check that `GET /health` identifies `@agent-dashboard/service`. Never stop an unknown listener or launch a second service.
3. Confirm the existing ledger at `$HOME\.agent-dashboard\agent-dashboard.sqlite`, reporting zone `America/Denver` and any service overrides. Compare closed months before and after the switch using `GET /api/history?month=YYYY-MM`. Preserve counts privately. If the ledger is missing, resolve the location before launching anything that could create an empty one.
4. Verify the existing publisher’s `config.json` identifies `windows-pc`. Record its destination privately and the current Windows report time in [the device feed](https://www.jimmyweber.com/worklog/codex-devices.json). Leave the legacy task disabled. If enrollment is missing or ambiguous, continue with the isolated build and investigate before changing the installed service or uploading.

## 2. Build and preview

Use x64 Windows 10 or 11 with Git, Node 24+, pnpm 11, the .NET 9 SDK and Windows Desktop Runtime, GitHub CLI, native Codex CLI, Python 3.8+ and OpenSSH. Verify CLI sign-ins privately. Keep this independent checkout outside cloud sync. On resuming a staged upgrade, reuse the verified candidate and its backup directory instead of creating another pair.

```powershell
$ErrorActionPreference = 'Stop'
function Assert-WorklogExit {
    if ($LASTEXITCODE -ne 0) { throw "Worklog command failed with exit code $LASTEXITCODE" }
}
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$root = Join-Path $env:LOCALAPPDATA "WorklogRuntime\dashboard-$stamp"
$save = Join-Path $env:LOCALAPPDATA "WorklogBackups\dashboard-$stamp"
$stateDir = Join-Path $HOME '.agent-dashboard'
$ledger = Join-Path $stateDir 'agent-dashboard.sqlite'
$publisherDir = Join-Path $stateDir 'website-publisher'
$taskName = 'Worklog Website Publisher (windows-pc)'
$baseUrl = 'http://127.0.0.1:4317'
$site = 'https://www.jimmyweber.com/worklog'
New-Item -ItemType Directory -Path $save | Out-Null
git clone --branch main https://github.com/jimmytheghost/worklog.git $root
Assert-WorklogExit
Set-Location -LiteralPath $root
git merge-base --is-ancestor fdd2fe4 HEAD
Assert-WorklogExit
git status -sb
git rev-parse HEAD
```

From this clone, use these specific sections in order. Return here after each one. Skip the older checkout instructions and historical migration targets.

1. [Inventory and protect the current installation](windows-pc-handoff.md#2-inventory-and-protect-the-current-installation) backs up the publisher and resolves `$configFile`, `$legacy`, `$sshAlias` and `$webDir`. Verify the destination before any upload. Never guess an alias or use the primary publisher.
2. [Build before interrupting the tray](windows-pc-handoff.md#3-build-before-interrupting-the-tray) runs the frozen install, shared checks, SQLite smoke test, Windows tests, WPF build and [packaging script](../apps/windows/scripts/package-app.ps1). Its output is `$exe`. Also check the keyring and synthetic UI below. Resolve failures before switching. Report any platform skips.

### Preview without switching the PC

```powershell
pnpm --filter @agent-dashboard/service exec node -e "const k = require('@napi-rs/keyring'); if (typeof k.AsyncEntry !== 'function') process.exit(1)"
Assert-WorklogExit
dotnet run --project apps/windows/Worklog.Preview --configfile apps/windows/NuGet.Config
Assert-WorklogExit
if (@(Get-ChildItem .\tray-previews\windows-*.png).Count -ne 12) { throw 'Check preview output' }
```

The [preview program](../apps/windows/Worklog.Preview/Program.cs) runs without the live service, registry or cache. Check both views in `tray-previews`. Keep the whole packaged checkout in place after activation. The executable depends on its adjacent configuration, built service and migrations.

## 3. Switch the tray and service

1. Quit Worklog from the tray. Recheck the verified listener’s identity immediately before stopping only its PID. Confirm port 4317 is free. Preserve the startup command, `snapshot.json`, `summary-*.json`, `tray.json` and any existing `suno-credits.json` privately. Leave credentials in the Windows credential store.
2. Confirm the publisher backup in `$save\publisher`. With the old service stopped, move its active `config.json` to a distinct private backup path before the first launch. This keeps automatic publication paused during local checks.
3. Run **only the first PowerShell block** in [Back up, migrate and verify locally](windows-pc-handoff.md#4-back-up-migrate-and-verify-locally). It takes a SQLite backup including committed WAL data, checks integrity and event counts, then starts `$exe`. Its backup is `$backupDb`. Do not proceed on a failed backup. The current service includes [migration 0006](../packages/storage/drizzle/0006_suno_credit_history.sql).
4. Wait for startup syncs to settle. Check one Worklog tray and one loopback listener from the new checkout. Run the local verification below **before** restoring publication. Once verified, preserve the original startup preference. If enabled, point the existing user entry at the new package with `--startup` through Settings. Leave it disabled if previously off.

## 4. Verify the running installation

Use the original ledger and the verified pre-switch backup for this read-only comparison after migration. If resuming in a new shell, set `$ledger` and `$backupDb` to the verified paths and define `Assert-WorklogExit` from step 2. Run this block only when both files exist. On an already upgraded PC, use the corresponding retained backup if available. Report missing evidence separately. Never create a new backup and describe it as pre-upgrade evidence.

```powershell
@'
import pathlib, sqlite3, sys
live, backup = [pathlib.Path(p).resolve().as_uri() + "?mode=ro" for p in sys.argv[1:]]
db = sqlite3.connect(live, uri=True)
db.execute("ATTACH DATABASE ? AS prior", (backup,))
if db.execute("PRAGMA main.integrity_check").fetchall() != [("ok",)]:
    raise SystemExit("Ledger integrity check failed")
missing = db.execute("""
    SELECT count(*) FROM prior.normalized_events AS old
    WHERE NOT EXISTS (SELECT 1 FROM main.normalized_events AS cur WHERE cur.event_id = old.event_id)
""").fetchone()[0]
if missing:
    raise SystemExit("Pre-upgrade events missing")
db.execute("SELECT 1 FROM main.suno_credit_history LIMIT 1")
db.close()
print("Ledger integrity, prior event retention and Suno table verified")
'@ | python.exe - $ledger $backupDb
Assert-WorklogExit
```

- **Data.** Reconcile closed monthly counts. Check `/health`, `/api/snapshot` and all five `/api/summary?period=` values (`day`, `week`, `month`, `year`, `all`). Verify matching reporting zones, daily tokens, projects and partial flags. Distinguish measured zero, missing readings, stale values and partial totals. Check separate saved ranges with fixtures.
- **Tray.** Fresh preferences start on Overview in Lime at 30 days. Check the icon-only grid and pulse switch, colored dot and chevron, six named line previews, theme and range persistence, and selected date across views. Exercise all seven heatmap modes, arrows, Home and End, refresh, source health, usage resets and recent work. Check Escape, click-away dismissal, context menu, scaled displays, scrolling and **View on Website**. Restore the user’s preferences after testing.
- **Publication.** For an upgraded enrolled service, use the [registration block](windows-pc-handoff.md#5-enroll-once-then-prove-automatic-delivery) with the verified existing destination and `-Device windows-pc`. This sends a real upload. Check the installed script hash and config, then restart the verified tray and listener to load them. Skip registration on an already current, working installation. Confirm the Windows timestamp advances after two separate refreshes without manual publishing. Preserve the last verified public data.
- **Suno.** Follow [connection and delivery checks](windows-suno-handoff.md#4-connect-and-prove-delivery) for the existing sharing choice. Jimmy completes sign-in if required. Keep a local-only account local. Verify an opted-in reading by its Windows observation time. A successful device upload alone cannot establish pairing. If sign-in is unavailable, finish independent checks and record pairing as pending.

## Recovery and handoff to the next agent

If the switch fails, preserve the old and new evidence. Follow [PC recovery](windows-pc-handoff.md#recovery-and-closeout) and [publisher recovery](windows-suno-handoff.md#recovery-and-closeout). Restore the previous package, startup command and publisher together after testing compatibility on a disposable ledger copy. Never overwrite the live ledger, discard new observations or reactivate the scheduled uploader.

Update **Where to resume** above with the date, verified revision, completed steps, outstanding checks and next action. Keep the stable filename so the same link works next time. Update the [release record](dashboard-build-plan.md#release-record), [Windows README](../apps/windows/README.md) and [project handoff](handoff.md) when rollout status changes. Validate, commit and push intentional changes per AGENTS.md. Report the build, backup and history checks, startup and listener state, delivery evidence and any unresolved issues without posting private machine details.
