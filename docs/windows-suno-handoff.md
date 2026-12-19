# Windows tray handoff for Suno

**Prepared December 19, 2026. Windows installation and live Suno pairing are pending.** Run this on Jimmy’s Windows PC in his usual signed-in account when he is ready. He will need to complete Suno sign-in there if the PC is disconnected. **Leave Suno reminders on hold.** Keep the existing automatic refresh. Do not create scheduled tasks, change the Mac, redeploy the site or repeat the December archive backfill.

## What remains

| Area | Already on GitHub main | Windows work |
| --- | --- | --- |
| Tray | `10a85b4` and `5bc9998` added Connect/Manage, the balance and gauge, plan and extra counters, freshness and the reset countdown. | Add recent billing cycles to the typed cache and WPF flyout. Package and inspect on Windows. |
| Local service | `5cfc423` added verified account history, migration 0006, background refresh and retries. | Build and restart the service against the PC’s existing ledger. Verify Windows credential storage and migration. |
| Website | The Mac primary and dashboard are live. `14d977c` aligned the two web meters. The shared publisher supports multiple computers. | Upgrade the separately installed Windows publisher. Verify an opted-in Windows reading reaches the shared Suno chart. |

Windows model tests and a cross-build passed on the Mac before this handoff. They did not exercise native WPF, the Windows credential store or real two-computer publishing. Check the running installation first and skip completed steps. Start from [current main](https://github.com/jimmytheghost/worklog/tree/main), read [AGENTS.md](../AGENTS.md) and use the [Suno data contract](data-contract.md#suno-song-credits).

## 1. Stage the update without disturbing the running tray

The [December 13 PC handoff](windows-pc-handoff.md) has reusable PowerShell blocks. Use its **inventory, backup and registration** steps with the paths below. Its historical revision and migration numbers predate Suno. The last verified runtime was `%LOCALAPPDATA%\WorklogRuntime\source-mirror`, with Start with Windows enabled and the old publisher task disabled. Verify the executable, adjacent `checkout.json`, listener command line and startup entry. Keep the old runtime intact for rollback. Leave Dropbox and its linked Git metadata alone.

In PowerShell, use a new durable checkout outside cloud sync. Keep this shell for the later blocks.

```powershell
$ErrorActionPreference = 'Stop'
function Assert-WorklogExit {
    if ($LASTEXITCODE -ne 0) { throw "Worklog command failed with exit code $LASTEXITCODE" }
}
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$root = Join-Path $env:LOCALAPPDATA "WorklogRuntime\suno-$stamp"
$save = Join-Path $env:LOCALAPPDATA "WorklogBackups\suno-$stamp"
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
git merge-base --is-ancestor 5cfc423 HEAD
Assert-WorklogExit
git status -sb
git rev-parse HEAD
```

Run [PC inventory step 2](windows-pc-handoff.md#2-inventory-and-protect-the-current-installation) to back up the existing publisher and recover the **verified** destination. Preserve the installed revision and startup command privately. Check x64 Windows, Node 24+, pnpm 11, .NET 9 Desktop SDK/runtime, native Codex, GitHub CLI, Python and SSH on the signed-in user’s PATH. Record baseline health, monthly history and both public feed timestamps. Keep host details, snapshots, local identifiers, keys and credentials out of Git and chat.

## 2. Finish recent cycles in the Windows tray

The service already returns up to three cycles, newest first, under `suno.cycles` in `GET /api/snapshot`. At handoff, Windows decodes only `status` and `credits`. A rebuild alone would silently discard the history.

- Extend [SunoAccount.cs](../apps/windows/Worklog.Core/SunoAccount.cs) with an optional typed cycle list. Mirror [the Mac model](../apps/macos/Sources/AgentDashboardMenuBar/Models.swift) and [the service projection](../apps/service/src/suno.ts). Decode only `firstObservedAt`, `lastObservedAt`, `allowance`, optional `used`, `readings` and `refill`. Old snapshots without Suno or cycles must still work. Preserve the [typed cache](../apps/windows/Worklog.Core/Models.cs) and discard unknown fields, including nested private fields.
- In [MainWindow.xaml.cs](../apps/windows/Worklog.App/MainWindow.xaml.cs), extend `RenderSuno` with a compact **Recent cycles · usage at last check** view like [SunoCycleHistory](../apps/macos/Sources/AgentDashboardMenuBar/DashboardMenuView.swift). Show the last check in the reporting zone, reported usage and an accessible refill indicator only for `refill: true`. Keep the balance, extras, reset, Connect/Manage and View on Website accessible in the 360-unit flyout. Leave deep history on the website.
- Require a valid current or last-reported observation. Hide cycles when disconnected. Take at most the first three rows, require positive allowance and reading count, and validate first check ≤ last check ≤ the account observation. Display measured zero and overage as supplied. Missing or negative usage means **Usage unavailable**. Never derive native usage from the balance or add checks. The site shows consumption from the monthly allocation, which can differ from reported usage with overage.
- Extend [Windows tests](../apps/windows/Worklog.Tests/Program.cs) with synthetic cases from [SunoTests.swift](../apps/macos/Tests/AgentDashboardMenuBarTests/SunoTests.swift). Include zero, 205 of 200 used, missing usage, bad dates, more than three rows, refill flags, offline round trip and nested field exclusion. Compare decoded cycle values structurally. Retain balance-only, stale, failed, disconnected and Denver countdown tests.

Run [PC build step 3](windows-pc-handoff.md#3-build-before-interrupting-the-tray) from the new checkout, including frozen install, workspace tests, typecheck, build, SQLite smoke check, both .NET checks, diff check and packaging. Also verify the native keyring loads without reading any credential.

```powershell
pnpm --filter @agent-dashboard/service exec node -e "const k = require('@napi-rs/keyring'); if (typeof k.AsyncEntry !== 'function') process.exit(1)"
Assert-WorklogExit
```

Confirm the new `checkout.json` references this durable checkout, Node and native `codex.exe`. Keep the checkout, dependencies, built service and migrations in place. The executable alone is insufficient.

## 3. Switch the service and publisher safely

1. Follow [PC backup step 4](windows-pc-handoff.md#4-back-up-migrate-and-verify-locally). Quit the tray. It leaves Node running. Recheck the owner of port 4317 and stop only the verified Worklog listener. Preserve the existing publisher directory, `$stateDir\suno-credits.json` if present and `%LOCALAPPDATA%\Worklog\snapshot.json` privately. Leave credential-store entries untouched. Temporarily move the backed-up publisher config out of the active directory before first launch to prevent an old uploader running during migration.
2. Run the linked SQLite backup block through its exit check. Verify integrity and event counts **before** its final launch command. Launch the new package against the original default ledger. Check for one service at `127.0.0.1:4317` using the new checkout. Verify [migration 0006](../packages/storage/drizzle/0006_suno_credit_history.sql), ledger integrity, retained prior events and closed monthly records. An empty `suno_credit_history` is expected before the first local check on a new connection. Never copy a Mac ledger or seed Windows with public history.
3. Confirm `/health` includes `sunoSync` and `/api/snapshot` includes `suno`. A disconnected installation can report `disabled`. [The service](../apps/service/src/server.ts) enables Suno and publishing only on the default ledger and loopback endpoint. The sharing checkbox is unavailable while publisher config is absent.
4. After local validation, run the **registration block** in [PC step 5](windows-pc-handoff.md#5-enroll-once-then-prove-automatic-delivery) using the verified existing destination and **`-Device windows-pc`**. Registration performs a real initial upload. Verify the installed script hash, device config and disabled legacy task. Never publish as primary. Restart the verified service and tray again to load the installed publisher. Preserve the prior startup preference and point the existing Run entry to the new executable with `--startup` if previously enabled.

## 4. Connect and prove delivery

Open **Connect Suno** or **Manage** in the live tray. The setup page is `http://127.0.0.1:4317/suno`. Have Jimmy complete official sign-in with the same Suno account as the Mac if needed. Use the public sharing checkbox during sign-in or **Save sharing** on an existing connection if he wants this PC contributing. Preserve a local-only choice. Do not copy grants, inspect callback codes or force a pairing. Codex pairing is independent.

- **Native.** Check the connected flyout, refresh, range changes, keyboard focus, scrolling and footer at normal and high DPI. Confirm balance, extras, recent cycles and observation time agree with the snapshot. A total-only balance has no monthly gauge. A failed check retains the last verified time. A reading becomes historical at 35 minutes or a reported reset. The 11th is an estimate from the annual July 11 renewal. Prefer an official reset. No refill follows from a date alone. Use fixtures for outages, account switches, opt-out and refills. Do not spend credits.
- **Local.** After connection, verify one manual refresh and one automatic refresh with the flyout closed. Use tray Refresh or `POST /api/sync` for the manual test. The older PC handoff’s Codex-only request cannot prove Suno refresh. Wait for `sunoSync` to succeed and compare the new UTC observation with the ledger. For the default five-minute interval, watch the ledger or `/api/website` before reopening the tray or requesting `/api/snapshot`, which can itself trigger an idle refresh. Verify sign-in survives a service restart.

To check an observation privately after either refresh, run this in the same shell. It reads the existing ledger without triggering another check. The counts include all local accounts. Compare the specific timestamp with the active account in the tray.

```powershell
(Invoke-RestMethod "$baseUrl/health").sunoSync
@'
import pathlib, sqlite3, sys
path = pathlib.Path(sys.argv[1]).resolve().as_uri() + "?mode=ro"
db = sqlite3.connect(path, uri=True)
print("Local checks, latest UTC", db.execute(
    "SELECT count(*), max(observed_at) FROM suno_credit_history"
).fetchone())
db.close()
'@ | python.exe - $ledger
Assert-WorklogExit
```

- **Shared.** For each opted-in check, compare `sunoCredits` from the PC’s `GET /api/website` with fresh [activity.json](https://www.jimmyweber.com/worklog/activity.json) after publication. Match the exact Windows time and balance when newer, or find its monthly point in `sunoHistory` if the Mac has since published. Retry during a quiet interval if needed. Identical timestamps count once. Unchanged shared readings can be compacted. A fresh Mac timestamp or a successful Windows device upload alone cannot prove Suno pairing.
- **Privacy and regressions.** Verify [AI usage → Suno](https://www.jimmyweber.com/worklog/#ai-usage) with a range containing the checks. Only shared balances, scope, allowance, reset or estimate and observation times belong in the public Suno data. No account keys, pairing proofs, plan, billing details or extras. [codex-devices.json](https://www.jimmyweber.com/worklog/codex-devices.json) must advance for `windows-pc` without Suno fields. Check GitHub and Codex still sync and Mac activity remains independent.

## Recovery and closeout

Use [PC recovery](windows-pc-handoff.md#recovery-and-closeout) if any step fails. Preserve the last public report. Suspend a faulty publisher by moving its config to private backup and restarting the service. Keep both pre- and post-migration evidence. Test older code on a disposable copy before rollback. Never overwrite the live ledger, clear credentials, edit host pairing files or revive the scheduled uploader to fix pairing.

Report the installed revision, tests and platform skips, backup and integrity checks, startup and listener state, two observation times, proof of website delivery and remaining gaps. If Jimmy is unavailable for sign-in, finish independent local checks and mark live pairing pending. Update [the release record](dashboard-build-plan.md#release-record), [Windows README](../apps/windows/README.md) and [handoff](handoff.md#suno-counter-on-mac-and-web) with verified results. Validate, commit and push intentional changes per AGENTS.md.
