# Worklog PC handoff

**For the upcoming Suno update**, start with the [Windows Suno handoff](windows-suno-handoff.md). It identifies which blocks below to reuse and supersedes the December 13 runtime and migration assumptions for this update.

**Migration completed December 13, 2026.** The active checkout is `%LOCALAPPDATA%\WorklogRuntime\source-mirror`. Two independent refreshes verified automatic delivery, and the archive backfill reconciled with the dashboard. [Release evidence](dashboard-build-plan.md#release-record) · [Remaining checks](handoff.md#pending-work)

For routine updates, follow the [Windows update instructions](../apps/windows/README.md#updating). For verification, start with the [acceptance checks](#6-acceptance-checks). The migration steps below are for setup or recovery. Skip steps that already pass. Leave the Mac, server configuration and frontend alone. Do not create scheduled tasks, monitoring jobs or reminders.

## What is already live

- The Mac and site run the source mirror. The primary feed `activity.json` supplies the newest verified Codex account total and daily buckets. A paired PC can advance that reading even with the Mac asleep. Device, project and rolling 24-hour views use separate local observations. Missing data stays unknown.
- This PC must remain the secondary `windows-pc` in `codex-devices.json` with reporting zone `America/Denver`. The December 13 backfill added daily token rows. Check current timestamps before changing anything.
- The host rejects the old Windows uploader to protect private Git activity. Leave the guarded feed link and private pairing file alone. **Never run the publisher without `--device windows-pc` on this PC.** Never copy a Mac ledger, login, account proof or SSH key. Both machines may be off. Visitors should still see the previous report and its age.

## 1. Start from the correct checkout

Use Jimmy’s normal signed-in Windows account and PowerShell. The Dropbox copy of this file can be a starting point. Use current [GitHub main](https://github.com/jimmytheghost/worklog) for all code, scripts and linked instructions. Open [this handoff on main](https://github.com/jimmytheghost/worklog/blob/main/docs/windows-pc-handoff.md) if the synced copy is stale. The Dropbox tree may contain older code that creates a scheduled task. Preserve its conflicts, `.git` pointer, `%LOCALAPPDATA%\Worklog\git` and linked worktrees. Do not reset, clean or repair them.

Use a durable independent checkout outside cloud sync. A fresh clone keeps the previous runtime intact for rollback. If reusing an existing migration checkout, verify its origin, branch and clean status before fast-forwarding. Keep it in place after installation. Run the blocks in order in the same shell. Check each native exit code before continuing. If the existing runtime already meets the acceptance checks, skip the migration and report what you verified.

```powershell
$ErrorActionPreference = 'Stop'
$baseUrl = 'http://127.0.0.1:4317'
$site = 'https://www.jimmyweber.com/worklog'
$stateDir = Join-Path $HOME '.agent-dashboard'
$ledger = Join-Path $stateDir 'agent-dashboard.sqlite'
$publisherDir = Join-Path $stateDir 'website-publisher'
$taskName = 'Worklog Website Publisher (windows-pc)'
$root = Join-Path $env:LOCALAPPDATA 'WorklogRuntime\source-mirror'
$save = Join-Path $env:LOCALAPPDATA ("WorklogBackups\mirror-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Path $save | Out-Null
function Assert-WorklogExit {
    if ($LASTEXITCODE -ne 0) { throw "Worklog command failed with exit code $LASTEXITCODE" }
}
if (-not (Test-Path -LiteralPath $root)) {
    git clone --branch main https://github.com/jimmytheghost/worklog.git $root
    Assert-WorklogExit
}
Set-Location -LiteralPath $root
git status -sb
git remote get-url origin
```

After verifying a clean `main` at the expected repository, run the following.

```powershell
git pull --ff-only origin main
Assert-WorklogExit
git merge-base --is-ancestor c5de9c9 HEAD
Assert-WorklogExit
git rev-parse HEAD
```

Read [AGENTS.md](../AGENTS.md) here. Minimum baseline `c5de9c9` includes the new collector, publisher and sync callback. Use [Windows packaging](../apps/windows/README.md), [current publisher operations](../WEBSITE-HANDOFF.md#current-publishers) and [metric definitions](data-contract.md#public-activity-feeds) from this clone. Older dated instructions are historical.

## 2. Inventory and protect the current installation

1. Check x64 Windows 10/11, Git, Node 24+, pnpm 11 (repo pin 11.18.0), .NET 9 SDK with Windows Desktop Runtime, GitHub CLI, signed-in native Codex CLI, OpenSSH and Python 3.8+. Verify `gh auth status` and `codex login status` privately. Use the existing personal Codex account matching the Mac. Inspect `CODEX_HOME` if present. Local collection normally reads `$HOME\.codex`. Do not open transcripts, print identifiers or copy auth files.
2. Run `python.exe -c "import sys,sqlite3; assert sys.version_info >= (3,8); print(sys.version)"`. The old publisher used `py -3` and `pythonw.exe`. The new service needs real `python.exe` and `ssh.exe` on the user PATH inherited by the tray at sign-in. A Store shortcut or a shell-only alias is insufficient.
3. Note the Worklog executable path, its adjacent `checkout.json` root, the startup preference and existing `HKCU:\Software\Microsoft\Windows\CurrentVersion\Run` value named `Worklog`. The last known runtime was `%LOCALAPPDATA%\WorklogPreviews\windows-all-source-20261117` at `fc347c3`. Trust the live process and package metadata. Preserve the old package, checkout, dependencies and startup command. Record the old startup value privately before switching the tray. Keep backups private under `$save`.
4. Find the listener with `Get-NetTCPConnection -LocalPort 4317 -State Listen`. Check its owning PID with `Get-CimInstance Win32_Process`, the full Node command line and `GET /health`. Expect `@agent-dashboard/service`. Record baseline source times, monthly counts and the latest Windows feed. If the port belongs to another process, leave it alone.
5. Inspect the old registration **without running it**. Use its existing SSH alias and absolute web directory. If absent, consult the installed publisher config and the PC’s verified SSH configuration. Never guess a host or bypass host-key verification.

```powershell
$legacy = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
$configFile = Join-Path $publisherDir 'config.json'
if (Test-Path -LiteralPath $publisherDir) {
    Copy-Item -LiteralPath $publisherDir -Destination (Join-Path $save 'publisher') -Recurse
}
$sshAlias = $null
$webDir = $null
if (Test-Path -LiteralPath $configFile) {
    $cfg = Get-Content -Raw -LiteralPath $configFile | ConvertFrom-Json
    if ($cfg.device -ne 'windows-pc') { throw 'Review conflicting device configuration' }
    $sshAlias = $cfg.host
    $webDir = $cfg.directory
} elseif ($legacy -and @($legacy.Actions).Count -eq 1) {
    $oldArgs = $legacy.Actions[0].Arguments
    if ($oldArgs -match '^"[^"]*publish-activity\.py"\s+([A-Za-z0-9][A-Za-z0-9._-]*)\s+"(/[^"]+)"\s+--device\s+windows-pc\s*$') {
        $sshAlias = $Matches[1]
        $webDir = $Matches[2]
    }
}
```

Confirm the recovered alias belongs to the existing site and the expected directory is `/var/www/html/worklog`. If unclear, complete offline build checks and resolve the destination before any upload. Verify using `ssh.exe -T -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=10 $sshAlias 'test -f /var/www/html/worklog/index.html && test -w /var/www/html/worklog && python3 --version'`. Keep credentials, host configuration, task arguments, raw snapshots and private project details out of chat and Git.

## 3. Build before interrupting the tray

Assign a subagent the Windows model tests, native build and synthetic fixture checks per the [build plan](dashboard-build-plan.md#subagent-assignments). Coordinate runs so tests and builds do not compete for outputs. The lead owns the live PC, service, database, publication, source integration and final verification. Run each check once and review the results.

```powershell
pnpm install --frozen-lockfile
Assert-WorklogExit
pnpm test
Assert-WorklogExit
pnpm typecheck
Assert-WorklogExit
pnpm build
Assert-WorklogExit
pnpm --filter @agent-dashboard/storage exec node -e "const db = require('better-sqlite3')(':memory:'); console.log(db.pragma('quick_check')); db.close()"
Assert-WorklogExit
dotnet run --project apps/windows/Worklog.Tests --configfile apps/windows/NuGet.Config
Assert-WorklogExit
dotnet build apps/windows/Worklog.App --configfile apps/windows/NuGet.Config
Assert-WorklogExit
git diff --check
Assert-WorklogExit
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\apps\windows\scripts\package-app.ps1
Assert-WorklogExit
$exe = Join-Path $root 'apps\windows\dist\Worklog.exe'
$package = Get-Content -Raw .\apps\windows\dist\checkout.json | ConvertFrom-Json
if ($package.root -ne $root -or !(Test-Path $exe) -or !(Test-Path $package.node)) {
    throw 'Check the package paths'
}
if (!$package.codex -or !(Test-Path $package.codex) -or $package.codex -notmatch 'codex\.exe$') {
    throw 'Set CODEX_BINARY to the installed native codex.exe and repackage'
}
```

The host locking tests are POSIX-only. Report platform skips. Resolve actual failures before switching services. Keep `apps\service\dist\server.js` and `packages\storage\drizzle` in the packaged checkout. Copying just the executable will break the launcher.

## 4. Back up, migrate and verify locally

Keep the old scheduled task disabled if already disabled. If still enabled, leave the host guard in place and let registration retire the task. Never trigger it. If an existing publisher config is present during a migration, back it up and move the config temporarily out of the publisher directory before starting the new service so no upload precedes review.

Quit Worklog from the tray. Quitting leaves Node running. Recheck the listener PID and exact old `apps\service\dist\server.js` command immediately before stopping only that PID with `Stop-Process -Id <verified PID>`. Confirm the port is free. Never kill all Node processes. If no service is running, skip the stop. Check the default ledger exists and no conflicting `SERVICE_DATABASE_PATH`, `SERVICE_TIMEZONE` or `SERVICE_MIGRATIONS_PATH` override is set. Investigate an unexpected path before starting an empty database.

Use SQLite’s backup API to include committed WAL data. If backup or integrity checks fail, do not migrate. The previous installation is still available.

```powershell
$backupDb = Join-Path $save 'before.sqlite'
@'
import pathlib, sqlite3, sys
source, target = map(pathlib.Path, sys.argv[1:])
if not source.is_file() or target.exists():
    raise SystemExit("Check ledger and backup paths")
src = sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)
dst = sqlite3.connect(str(target))
src.backup(dst)
def rows(db):
    return db.execute("SELECT count(*) FROM normalized_events").fetchone()[0]
if dst.execute("PRAGMA integrity_check").fetchall() != [("ok",)] or rows(src) != rows(dst):
    raise SystemExit("Backup verification failed")
print("Verified event rows", rows(dst))
dst.close()
src.close()
'@ | python.exe - $ledger $backupDb
Assert-WorklogExit
Start-Process -FilePath $exe
```

Wait for one loopback listener at `127.0.0.1:4317` with the new checkout’s command line. Allow startup syncs to finish. The service applies migrations automatically through `0004_thread_counters.sql` on this baseline. Verify `PRAGMA integrity_check`, retained event IDs against the backup, and the minute, thread baseline, thread delta and allowance tables using a read-only connection. Investigate lost records before publishing.

```powershell
$health = Invoke-RestMethod "$baseUrl/health"
if ($health.service -ne '@agent-dashboard/service') { throw 'Unexpected listener' }
$sync = Invoke-RestMethod -Method Post -ContentType 'application/json' -Body '{}' -Uri "$baseUrl/api/sync" -TimeoutSec 600
$sync.github.status
$sync.codex.status
$sync.codexAccount.status
$local = Invoke-RestMethod "$baseUrl/api/website"
if ($local.publicProjectionVersion -ne 2 -or $local.timeZone -ne 'America/Denver') {
    throw 'Check active service version and reporting zone'
}
$proof = Invoke-RestMethod "$baseUrl/api/website/account-binding"
$eligible = [bool]$proof.binding -and ($proof.observedAt -eq $local.accountTokens.observedAt)
Remove-Variable proof
$eligible
```

A local partial result can reflect missing session files. Confirm successful account collection and a plausible observation time, public Git labels only for confirmed public projects and usable device coverage. A true eligibility flag is only a local check. Only the host can confirm a match. An unpaired computer can still publish safe device activity. Keep that limitation visible and never force pairing.

## 5. Enroll once, then prove automatic delivery

Read both live feeds before registration. Keep the primary `generatedAt`, `coverage`, `accountTokens.observedAt` and the old Windows `generatedAt` for comparison. Use `curl.exe -fsSL -H 'Cache-Control: no-cache'` or a browser if PowerShell receives a site access error. Do not save feed copies in the checkout.

```powershell
if (!$sshAlias -or $webDir -ne '/var/www/html/worklog') { throw 'Verify publisher destination' }
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\apps\windows\scripts\register-website-publisher.ps1 -SshAlias $sshAlias -WebDirectory $webDir -Device windows-pc
Assert-WorklogExit
$installed = Get-Content -Raw -LiteralPath $configFile | ConvertFrom-Json
if ($installed.device -ne 'windows-pc' -or $installed.host -ne $sshAlias -or $installed.directory -ne $webDir) {
    throw 'Verify installed publisher configuration'
}
if ((Get-FileHash "$publisherDir\publish-activity.py").Hash -ne (Get-FileHash .\apps\website\publish-activity.py).Hash) {
    throw 'Publisher script mismatch'
}
if ($legacy) {
    $retired = Get-ScheduledTask -TaskName $taskName -TaskPath '\'
    if ($retired.State -ne 'Disabled') { throw 'Check the old Worklog task' }
}
```

Registration sends the first upload, installs the publisher and disables the matching legacy task. Confirm the Windows feed advanced and no legacy process is still writing. Check for renamed duplicate Worklog publishers. Leave unrelated tasks untouched. **Restart the new service** using the verified tray quit, PID check, stop and relaunch sequence above. The service reads publisher settings only at startup.

Wait for startup traffic to settle. In one shell read a baseline, then perform the following check twice, waiting for delivery between runs. Do not run registration or the Python publisher manually during this test.

```powershell
$headers = @{ 'Cache-Control' = 'no-cache' }
$before = (Invoke-RestMethod "$site/codex-devices.json" -Headers $headers).devices.'windows-pc'
$primaryBefore = Invoke-RestMethod "$site/activity.json" -Headers $headers
$result = Invoke-RestMethod -Method Post -ContentType 'application/json' -Body '{}' -Uri "$baseUrl/api/sync/codex" -TimeoutSec 600
$result.local.status
$result.account.status
$local = Invoke-RestMethod "$baseUrl/api/website"
```

Give publication a few seconds, then re-read the following values. If necessary retry the reads within this session. The service coalesces bursts and retries connection failures twice. A sync response by itself does not prove delivery.

```powershell
$pc = (Invoke-RestMethod "$site/codex-devices.json" -Headers $headers).devices.'windows-pc'
$primary = Invoke-RestMethod "$site/activity.json" -Headers $headers
$before.generatedAt
$pc.generatedAt
$local.coverage.agentsAt
$pc.syncedAt
$primaryBefore.accountTokens.observedAt
$local.accountTokens.observedAt
$primary.accountTokens.observedAt
```

## 6. Acceptance checks

- **Delivery.** The Windows timestamp advances after each independent refresh. Compare `syncedAt` to the successful local coverage time and check Git coverage separately. The PC entry has daily rows and four aligned rolling windows when supported. It contains no account series, allowance history, credentials, pairing value, local paths or private Git details.
- **Account.** For a successful Windows account observation newer than the previous primary reading, verify the same timestamp and totals appear in `activity.json` while Mac `generatedAt`, coverage, local counts and allowance history stay unchanged. If the Mac publishes concurrently, repeat once during a quiet interval. A newer Mac reading alone does not prove PC pairing. Leave both computers’ power settings alone. Never sum account copies.
- **History.** Choose a completed Denver date with numeric PC `tokenDays` after backfill. Compare the same date after both syncs across the read-only ledger, `/api/website`, `devices.windows-pc.months`, the Windows-filtered Tokens table and CSV. Check `projectDays` plus Unattributed against daily tokens, agents and subagents. Include real zeroes. Distinguish absent rows and partial evidence. Minute evidence wins over thread fallback. Do not add the two blindly. Verify `/api/history?month=YYYY-MM` retains older Git activity. If no closed day is measurable, report the gap without inventing a value or scheduling a follow-up.
- **Combined site.** In [Worklog](https://www.jimmyweber.com/worklog/) check Data status, switching Windows → all devices, account vs observed tokens, commits vs pushes, shared Git deduplication and matching 24H boundaries when available. A missing overlap stays partial or unavailable. An open tab should catch up on focus or its next visible-minute check without losing filters.
- **Tray.** Exercise refresh, date ranges, heatmap, cached display and View on Website. Confirm one tray and one service. Preserve the prior Start with Windows preference. If it was enabled, enable it from the new package’s Settings and verify the existing user Run value points to the new executable with `--startup`. If off, leave it off. Do not add a task.

## Recovery and closeout

If publication fails, check user PATH, verified SSH alias, host key, device slug, app checkout, installed publisher hash, config and account identity. Preserve the last verified public data. Move only the new publisher config to private backup and restart the service to suspend uploads while diagnosing. Never remove the host guard or re-enable the old job.

If the service or tray fails, quit the new app, stop only its verified listener, preserve the post-migration database using SQLite backup, and use the preserved previous executable and startup setting. Check compatibility on a disposable database copy before using an older runtime. Do not overwrite a live ledger or discard new observations. If database recovery would lose data, stop and explain the choices to Jimmy.

Report the installed revision and runtime path, backup location, integrity and test results, final listener and startup state, old task status, before/after timestamps, pairing evidence, reconciled date and any remaining gaps. Keep reports free of secrets and private rows. Update the [release record](dashboard-build-plan.md#release-record) and [handoff](handoff.md#next-session-priority) with verified outcomes. Follow AGENTS.md for validation, commits and pushes. Commit only intentional source or documentation changes. Keep all machine state, evidence, binaries and backups outside Git.
