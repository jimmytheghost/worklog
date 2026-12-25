# Worklog Handoff

**Windows agent** · [Start here for the current PC upgrade](windows-dashboard-handoff.md). The checklist distinguishes hosted checks from installation on the enrolled PC.

The dashboard redesign shipped December 16, 2026. Both services have published automatically since December 13. [Release record](dashboard-build-plan.md#release-record)

## Start here

Worklog has a native macOS menu-bar popover and a Windows WPF tray flyout. Each machine runs one local Fastify service and keeps its own SQLite ledger. The service provides complete monthly history through its local API. The public website is the sole browser dashboard. It combines the MacBook Pro and Windows PC exports and shows source freshness for each machine. [Live Worklog](https://www.jimmyweber.com/worklog/) · [Website operations](../WEBSITE-HANDOFF.md)

Keep the product small. It is a personal work ledger, not an agent-control center, team analytics platform, or general project-management suite.

## GitHub history

The [December 25 Mac release](dashboard-build-plan.md#december-25-github-history) reconciles live branches and the commit histories referenced by Repository Activity. The first refresh with the new service checks those histories in full. Later refreshes reuse the local fingerprints. Preserve historical events and the existing ledger when upgrading another device. The shared website already includes the Mac recovery.

## Suno counter on Mac and web

The [Windows Suno checks](windows-suno-handoff.md#4-connect-and-prove-delivery) cover sign-in and proof of shared readings. Suno reminders remain on hold.

[Account collection and cache](../apps/service/src/suno.ts) and [loopback setup](../apps/service/src/suno-setup.ts) run on the default service. Native clients read the optional snapshot field. The [website counter](../apps/website/src/suno-remaining.js) and [AI usage tabs](../apps/website/src/ai-view.js) use the primary feed. Migration 0006 moves the old shared observations into [SQLite](../packages/storage/src/suno-history.ts) after [identity verification](../apps/service/src/suno-identity.ts). Preserve both the ledger and the current connection cache when upgrading. See [setup](../README.md#suno-credits) and [credit definitions](data-contract.md#suno-song-credits). The [December 18 rollout](dashboard-build-plan.md#december-18-suno-credits) updated the Mac app, service, installed publisher and frontend. Windows needs the updated service, publisher and native app. Enable sharing on each contributing computer. The primary selects the account. No reminder job is part of the counter.

## Next session priority

The [Mac storage audit](mac-storage-audit.md) found that September 2 depends on two saved checkpoints. Preserve the ledger and existing project associations. The first performance change to consider is sharing the full-range agent and token calculations within one public report. Verify new observations appear on the next request and compare every closed month and project detail. The audit ran on copies and made no runtime changes.

## December 13 migrations and remaining checks

The [MacBook Pro recovery](macos-token-recovery.md#verified-outcome) shipped December 13 in two passes. The installed service runs `6cb3eb1` with migration 0005. After recovering verified readings and removing copies, the 120 closed Denver activity dates through December 12 total 9,039,480,584 observed tokens. Of those dates, 82 are complete for represented sessions and 38 remain partial. The existing publisher delivered both refreshes automatically.

Preserve original checkpoints and correction records. Three child sessions have mismatched file positions. Six earlier archives still lack usable evidence. Review the [rules for accepting readings](data-contract.md#daily-observed-token-evidence) before revisiting them. The Mac account’s WorklogBackups folder contains both December 13 backups. The mac-corrections backup includes the previous service, migrations, SQLite copies and a daily comparison.

The local collector still reports one missing-counter warning. The Mac app process was ready and its main thread was waiting for events. The accessibility check timed out, so opening the menu-bar popover remains unverified. No native package, service registration, publisher configuration or schedule changed. [Release checks](dashboard-build-plan.md#release-record)

The December 13 Windows migration is complete. Its durable independent checkout and package are under `%LOCALAPPDATA%\WorklogRuntime\source-mirror`; the previous runtime and Dropbox work remain preserved. Private SQLite backup and migration evidence are under `%LOCALAPPDATA%\WorklogBackups\mirror-20261213-132925`. One tray, one loopback service and the original default ledger remain. Start with Windows points to the new package; the old publisher task is disabled. No tasks, monitoring jobs or reminders were created. Use the [PC handoff](windows-pc-handoff.md) for future verification and recovery.

The Windows collector now reads indexed Zstandard archives, including extended-length drive paths. The December 13 backfill recovered 170 archives. November 17 now has 73,575,271 observed tokens from 83 minute rows, four agents and zero subagents. The minute evidence supersedes the earlier 2,140,135 checkpoint subtotal. The ledger, API, Windows feed, live table and CSV agree. Two PC refreshes advanced the Windows feed and shared account reading while Mac observations stayed unchanged. See the [release evidence](dashboard-build-plan.md#release-record) and [Windows operations](../apps/windows/README.md#website-publishing).

Private backups and replay evidence are under `%LOCALAPPDATA%\WorklogBackups\tokens-20261213-140320`. Of 75 completed Windows activity dates through December 12, 43 had complete evidence for represented sessions and 31 had partial subtotals. January 23 had two sessions without timestamped token readings. Leave that date unknown. No observed zero day was available for live verification. Keep gaps separate from account usage and undated thread totals.

## Closing checkpoint

Historical snapshot from November 18, 2026. Today now means the reporting calendar day. The explorer retains the rolling interval as **24H**.

- The evening dashboard, Today follow-up, and portfolio refresh are published. Today uses the latest exact 24-hour window shared by the Mac and Windows feeds. The [website handoff](../WEBSITE-HANDOFF.md) records the release checks and guarded rollback chain.
- The combined Today release passed 173 workspace tests, type checking, and production builds. The Windows reporting backend at `fc347c3` separately passed 158 workspace tests, type checking, build, and the native SQLite binding check. These are distinct validation runs; no new native UI was introduced by Today.
- The installed Windows tray includes the `52bfe10` focus/cache/DPI work. Its one running service and scheduled publisher use `%LOCALAPPDATA%\WorklogPreviews\windows-all-source-20261117`, built at `fc347c3`. Startup, the ledger, and package paths were preserved. The [Windows notes](../apps/windows/README.md) record both the rollout and recovered publisher/account refresh failures.
- Windows Git metadata is outside Dropbox. The Mac release used an independent clone outside Dropbox after a shared-object failure; the shared Mac metadata remains unrepaired. Pre-existing Windows source changes, missing tracked files, and conflict copies remain preserved for deliberate reconciliation. [Git storage and recovery](git-storage.md)
- The November 18 read-only check at 08:09 Denver found one healthy Windows service and tray, a successful scheduled publish, and the expected local Git storage. The primary Mac feed was last generated at 05:20 Denver, while Windows had published at 08:06; their four-window sets no longer overlapped. Check the Mac service/publisher from that machine next session. Preserve the site's stale, partial, and unavailable states until fresh matching reports arrive.
- The remaining work is listed under [Pending work](#pending-work). No website release or Windows service restart is pending for the shipped Today feature.

This closing pass changes documentation only. Validation covers links, anchors, content, and diff whitespace, plus read-only runtime/feed checks. The earlier release and native test results below retain their original scope.

## Session close — November 17, 2026

Released frontend source is `14c7eb9`; subsequent documentation is on GitHub `main`. The user intentionally shut down the Windows desktop after verification, with no wake-up or overnight monitoring requested. Its hosted website and retained reports remained available independently. The owned localhost:4178 preview server was stopped; use the public site for the completed release. The November 18 closing check above confirms Windows subsequently resumed with its existing single service and scheduled publisher.

The Mac release checkout at `/tmp/worklog-today-release-source` is temporary and may disappear during cleanup. If it is absent, clone GitHub `main` outside Dropbox rather than relying on the damaged linked worktree. Preserve source edits and conflict copies before any Git repair. [Git storage and recovery notes](git-storage.md)

## What is implemented

- Native macOS menu-bar popover with cached-first loading and no Dock icon.
- Native Windows tray flyout with one instance per session, per-range offline summaries and optional Start with Windows (off by default).
- Both native apps offer **View on Website** at the bottom, opening [the public dashboard](https://jimmyweber.com/worklog). The Windows tray context menu offers the same action.
- Windows [Overview and Heatmap](../apps/windows/Worklog.App/ActivityViews.cs) share [Usage remaining](../apps/windows/Worklog.App/UsageView.cs), recent Git work and a fixed footer. Select the update time for source health.
- Day, Week, Month, Year, and All summaries. Week is today plus the previous six local calendar days; Month is today plus the previous 29.
- macOS starts with [Overview](../apps/macos/Sources/AgentDashboardMenuBar/OverviewView.swift). The grid and pulse icons switch between that view and the [90-day heatmap](../apps/macos/Sources/AgentDashboardMenuBar/ActivityHeatmapView.swift). Seven modes include observed tokens. [Usage](../apps/macos/Sources/AgentDashboardMenuBar/UsageView.swift) stays visible in either view. [WorklogTheme](../apps/macos/Sources/AgentDashboardMenuBar/WorklogTheme.swift) defines the palette and font.
- Windows supports All, Commit, Push, Both, Agents, Subagents and Tokens. All sums available counts except tokens and projects. Both requires both Git counts.
- Observed token, commit, push, active-day, and project totals.
- Daily counts of distinct top-level Codex sessions and spawned subagents. Range totals sum those daily counts.
- Recent commit subjects and repository/ref push descriptions.
- Complete monthly Work History through the local API, with daily Codex activity and GitHub links on commit rows where available.
- The [public dashboard](../README.md#website) offers six color themes, a multi-metric Overview, a 90 or 365 day heatmap, searchable Projects and Work history, and downloadable reports. Explore shows charts, tables and CSV exports. Today follows the reporting calendar. The 24H view uses a rolling interval.
- Shared GitHub commits and identified pushes count once across machines. Unfiltered account totals use Codex readings. Device and project views use local observations. Data status shows freshness per device. [Website operations](../WEBSITE-HANDOFF.md)
- Read-only GitHub collection across accessible owned, collaborator, and organization-member repositories.
- Experimental privacy-safe local Codex metadata/token collection.
- Official signed-in Codex account limits, reset times, lifetime usage facts, credits, and banked-reset collection.
- Durable idempotent SQLite ledger, source health, automatic refresh, and graceful SSE/service shutdown.

## Code map

The Windows Core project decodes display fields, App owns tray, service, cache, and startup behavior, and Tests exercises missing and zero values, schema and range validation, cache privacy, and account windows. [Windows build and usage notes](../apps/windows/README.md)

| Area | Main location |
| --- | --- |
| Native popover composition | `apps/macos/Sources/AgentDashboardMenuBar/DashboardMenuView.swift` |
| Native heatmap | `apps/macos/Sources/AgentDashboardMenuBar/ActivityHeatmapView.swift` |
| Native API/cache state | `apps/macos/Sources/AgentDashboardMenuBar/SnapshotStore.swift` |
| Native decoded models | `apps/macos/Sources/AgentDashboardMenuBar/Models.swift` |
| Windows flyout and settings | `apps/windows/Worklog.App/MainWindow.xaml`, `apps/windows/Worklog.App/MainWindow.xaml.cs` |
| Windows tray and service lifecycle | `apps/windows/Worklog.App/App.xaml.cs`, `apps/windows/Worklog.App/LocalService.cs` |
| Windows display models and checks | `apps/windows/Worklog.Core/Models.cs`, `apps/windows/Worklog.Tests/Program.cs` |
| Local HTTP routes/lifecycle | `apps/service/src/app.ts` |
| Range aggregation | `apps/service/src/period-summary.ts` |
| Snapshot/history aggregation | `apps/service/src/snapshot.ts`, `apps/service/src/history.ts` |
| GitHub synchronization | `apps/service/src/github-sync.ts` |
| Codex synchronization | `apps/service/src/codex-sync.ts`, `apps/service/src/codex-account-sync.ts` |
| Public activity frontend and publisher | `apps/website`, `apps/service/src/public-activity.ts` |
| Website header, palettes and navigation | `apps/website/src/index.html`, `apps/website/src/styles.css`, `apps/website/src/activity.js` |
| Website calendar ranges and exact 24-hour selection | `apps/website/src/date-ranges.js`, `apps/website/src/today-range.js` |
| Filters and prior periods | `apps/website/src/scope.js`, `apps/website/src/comparison.js` |
| AI, recording devices and chronological history | `apps/website/src/ai-view.js`, `apps/website/src/device-view.js`, `apps/website/src/work-history.js` |
| Project evidence and allowance samples | `packages/storage/src/storage.ts`, `packages/storage/src/allowance-history.ts`, `packages/storage/drizzle/0003_allowance_history.sql` |
| Curved metric explorer, qualified series, and CSV | `apps/website/src/metric-explorer.js`, `apps/website/src/metric-series.js` |
| Overview and metric lines | `apps/website/src/overview.js`, `apps/website/src/overview-series.js` |
| Heatmap and weekly details | `apps/website/src/heatmap.js`, `apps/website/src/week-recap.js` |
| Project timelines and approved display names | `apps/website/src/projects.js`, `apps/website/src/project-names.js` |
| Static assets, build and release | `apps/website/assets.mjs`, `apps/website/build.mjs`, `apps/website/publish-site.py` |
| Cross-device GitHub merge and Windows publisher enrollment | `apps/website/src/github-history.js`, `apps/website/publish-activity.py`, `apps/windows/scripts/register-website-publisher.ps1` |
| Durable storage | `packages/storage` |
| Event contracts | `packages/domain` |

## Local API

| Method and route | Meaning |
| --- | --- |
| `GET /health` | Service and collector health |
| `GET /api/snapshot` | Current snapshot, the 365-day Git calendar, and 90 days of `heatmapDays` including observed tokens, distinct Git projects and partial metric labels |
| `GET /api/summary?period=day\|week\|month\|year\|all` | Selected-range totals and recent work |
| `GET /api/history?month=YYYY-MM` | Complete monthly work history and daily observed agent counts |
| `GET /api/website` | Per-machine public projection with Git event timestamps, monthly history, account tokens, daily local token and project rows, allowance history, four aligned rolling 24-hour Codex observations, and source freshness |
| `GET /api/website/account-binding` | Private pairing check for the enrolled publisher |
| `GET /api/events` | Live server-sent refresh notifications |
| `POST /api/sync` | Refresh all collectors |
| `POST /api/sync/github` | Refresh GitHub only |
| `POST /api/sync/codex` | Refresh Codex only |

The service listens on `http://127.0.0.1:4317`. For browser development, [preview the public frontend locally](../WEBSITE-HANDOFF.md#build-and-publish).

## Local state and runtime

- Database: `~/.agent-dashboard/agent-dashboard.sqlite`
- macOS launcher service log: `~/.agent-dashboard/service.log`; Windows launcher output is drained without retention.
- Pre-vNext database backup: `~/.agent-dashboard/backups/agent-dashboard-before-vnext-20260831.sqlite`
- Packaged app: `apps/macos/dist/Worklog.app` (ignored build artifact)
- The package script embeds the repository path in the app bundle. Repackage if the repository moves.
- The packaged app starts the service if it is not healthy and reuses an existing healthy instance.
- Windows package: `apps/windows/dist/Worklog.exe` (ignored build artifact), with checkout/Node/native Codex paths recorded in `checkout.json`.
- Windows runtime checkout: `%LOCALAPPDATA%\WorklogRuntime\source-mirror`, with its package in `apps/windows/dist`. The earlier `%LOCALAPPDATA%\WorklogPreviews\windows-all-source-20261117` and Dropbox executable remain preserved for recovery. Updating only the Dropbox source does not update the active runtime.
- Windows Git metadata: `%LOCALAPPDATA%\Worklog\git`, outside Dropbox. The source checkout's `.git` pointer is Dropbox-ignored; retained worktrees were repaired. [Storage layout, migration checks, and recovery](git-storage.md).
- Windows cache: `%LOCALAPPDATA%\Worklog\snapshot.json`, containing decoded display fields only. Saved-data mode does not reuse stale totals from a different selected range.
- Windows polls snapshots on open and every 30 seconds, or every two seconds during collection. Both native clients leave the service running when quit.

## Verification and packaging

Shared checks and macOS packaging, from the repository root on macOS:

```sh
pnpm test
pnpm typecheck
pnpm build
swift test --package-path apps/macos
apps/macos/scripts/package-app.sh
codesign --verify --deep --strict apps/macos/dist/Worklog.app
plutil -lint apps/macos/dist/Worklog.app/Contents/Info.plist
```

Launch the packaged app with:

```sh
open apps/macos/dist/Worklog.app
```

SwiftPM under Command Line Tools may report a successful test build without printing XCTest execution details. Treat a clean build as useful but retain focused model tests and verify the packaged app interactively for native UI changes.

On Windows, run the shared `pnpm test`, `pnpm typecheck`, and `pnpm build` checks, then:

```powershell
dotnet run --project apps/windows/Worklog.Tests --configfile apps/windows/NuGet.Config
dotnet build apps/windows/Worklog.App --configfile apps/windows/NuGet.Config
powershell -ExecutionPolicy Bypass -File apps/windows/scripts/package-app.ps1
Start-Process apps/windows/dist/Worklog.exe
```

The November 15 macOS heatmap change passed 131 workspace tests, type checking, the production build, and 18 Swift tests. The rebuilt app was relaunched and the heatmap rendered at menu-bar width with live data. Interactive popover inspection timed out.

On November 16 the Windows package was rebuilt and relaunched. The local service, collector output, startup registration, and scheduled publishing were verified. Windows model checks and the WPF build passed. The November 17 native UI, offline-cache, keyboard, and display-scale checks below supersede the earlier layout review.

The November 16 website releases passed 133 workspace tests, type checking, and production builds. Chromium verified the latest header in all three palettes at 320–1440 px, along with the earlier palette, heatmap, history, and Sync status changes. Both production feeds showed current commit, push, and Codex reports at the evening checkpoint. The Windows publisher's last run returned `0`, and the live device feed listed Windows PC as the only secondary publisher. [Release and verification notes](../WEBSITE-HANDOFF.md)

The November 17 heatmap update passed 136 workspace tests, type checking, production builds, and 19 Swift tests. The Mac app was packaged, signature-checked, relaunched, and rendered at menu-bar width with all six labels visible. Interactive native inspection timed out. The Windows source and cache checks were subsequently validated on Windows, along with the native WPF build and package. The website All/Both release passed installed asset and public URL checks, plus local/live browser checks at desktop and phone widths. All defaults to the sum of available commits, pushes, agents, and subagents; missing counts remain visible in day details.

Native Windows validation of source `953ee35` passed all 136 workspace tests, type checking, the production build, model checks, and the WPF build with zero warnings and errors. The packaged tray app was inspected with All selected initially. Switching All, Commit, Push, and Both preserved the selected date and all four exact counts. Live inspection distinguished a Codex-only day from a day with four measured zeros. Missing-value and legacy-cache cases passed the model checks. The package uses the retained Windows checkout outside Dropbox for its next service start and remains at the existing executable path. The single running service, ledger, startup setting, and publisher were preserved. [Windows validation and runtime location](../apps/windows/README.md#windows-validation-on-november-17-2026)

A follow-up Windows check exercised current and legacy saved-data rendering in an isolated harness built from the production view and resources. Refused and dropped loopback connections exercised the saved-data failure path, including clearing an earlier Day summary on a failed Week request. A focus-retention fix keeps keyboard selection usable after control rebuilds. The actual installed package was restarted at 150%/144 DPI and 200%/192 DPI, with mode controls, complete day details, scroll bounds, and taskbar placement checked. Windows scale was restored to 100%, and the rebuilt package returned to normal tray mode. All 152 workspace tests, type checking, production build, Windows model checks, and WPF build passed. [Detailed Windows evidence and test scope](../apps/windows/README.md#offline-cache-and-display-scale-validation-on-november-17-2026)

## Data limits that must remain visible

- GitHub push coverage is partial because GitHub does not expose unlimited historical push activity.
- Codex account limits and lifetime facts come from the official local app-server; local per-session token counters are displayed separately and are not billing-grade totals.
- Codex authentication remains owned by the Codex CLI. Worklog stores no credential or account email.
- The local Codex source format is unsupported and may change; its adapter is intentionally isolated and fail-closed around private content.
- Missing, zero, partial, stale, and unavailable are different states.
- Commits and pushes stay separate even when the heatmap uses Both mode.

## Pending work

- Keep January 23 Windows tokens unknown. Check an observed zero day against the live table and CSV when one becomes available. [Migration results](#december-13-migrations-and-remaining-checks)
- Back up and deliberately migrate or repair the shared Mac Git metadata before reusing its linked worktrees. Use an independent clone outside Dropbox for new work, and reconcile the preserved Windows conflict copies and missing files separately. [Recovery status](git-storage.md)
- Enroll the Mac mini when it is ready. It has no live feed yet. Use [Mac mini enrollment](../WEBSITE-HANDOFF.md#mac-mini-enrollment) from that machine.
- The redesigned tray passed a hosted Windows build and synthetic WPF render. [Install and verify on the PC](windows-dashboard-handoff.md).

## Product guardrail

Keep one local service and one ledger per machine, read-only collectors, and complete monthly history. Publish only the allowlisted website feeds.
