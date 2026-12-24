# Worklog menu-bar shell

A minimal native macOS 14+ app for the local Worklog service. It displays cached data immediately, refreshes from `http://127.0.0.1:4317`, and has no Dock icon when packaged. The packaged app quietly starts the one production service when needed.

Worklog opens on **Overview**. Use the grid icon for the 90-day heatmap and the pulse icon to come back. Switching views keeps your chart metric, range and selected date. The colored dot opens six theme previews. The app remembers your theme and range, starting with Lime and 30 days on a new installation.

**Overview** shows totals and recent Git activity for Today, 7 days, 30 days, the calendar year or All. The chevron includes Year and All. **Today** plots each hour from midnight through the current hour in the reporting timezone. Each agent, subagent and project counts in its first active hour that day. Commits, pushes and observed token increases count in the hour they occurred. **7 days** and **30 days** show daily readings through today. Year and All show the last 90 daily readings.

Click a metric to isolate it and click again to return to Overall. Overall averages available counts relative to each metric’s peak in the chart. Hover over the line for an hourly or daily reading. Hover over **Pushes** to see the split between regular pushes, force pushes, branch creations, branch deletions and older operations of unknown type. An asterisk indicates partial coverage. Tokens here are local observations. GitHub activity can include work done on other machines.

**Heatmap** opens with All, the sum of available commits, pushes, agents and subagents. Both combines commits and pushes. Individual filters include Commit, Push, Agents, Subagents and Tokens. Click a date or use the arrow keys on the focused grid. Select the update status to inspect source checks and the reporting timezone.

Expand **Usage remaining** for account facts, model limits and Suno credit details. Settings can hide Suno or recent work. Refresh, [View on Website](https://jimmyweber.com/worklog) and Quit stay accessible while scrolling. The offline cache keeps the last successful summary for each requested range separately.

Heatmap dates follow the local service's reporting timezone and stay fixed when you change the summary range. Each top-level Codex session or spawned subagent counts once per active date. Earlier days depend on retained local records. The selected-day detail shows a dash for an unavailable count and zero for an observed day with no qualifying activity.

Click the header gear to open Settings. **Start on computer startup** uses macOS Login Items to open Worklog when you sign in. The switch reflects the system setting; if macOS requires approval, Settings links to Login Items. Changing startup behavior requires the packaged app, rather than `swift run`.

## Website publishing

The app starts or reuses the local collector. An enrolled service publishes its allowlisted projection after syncs. The separate Mac publisher LaunchAgent was retired on December 13. See the [current MacBook Pro publisher](../../WEBSITE-HANDOFF.md#current-publishers) and [Mac mini enrollment](../../WEBSITE-HANDOFF.md#mac-mini-enrollment).

Website Today and the native Day summary use the reporting calendar. The website’s 24H explorer uses timestamped observations. Unfiltered lifetime and daily account figures come from Codex. Local measurements remain separate. [Release and validation record](../../docs/dashboard-build-plan.md#release-record)

The shared Mac Git metadata encountered an unreadable object during release. Source was preserved and the release completed from an independent clone outside Dropbox. That shared metadata remains unrepaired. Use an independent checkout for development and retain the packaged app's existing runtime path until deliberately migrating it; the temporary release clone is not a runtime dependency. [Git recovery status](../../docs/git-storage.md#mac-release-checkout-november-17-2026)

## Develop

```sh
cd apps/macos
swift run AgentDashboardMenuBar
```

For `swift run`, start the local service yourself or set `AGENT_DASHBOARD_PROJECT_ROOT` to the repository root. Packaged builds remember their repository location and start the service automatically. If startup fails, the last successful snapshot remains visible with a quiet cached-data notice.

## Test

```sh
swift test
```

Check for a test count in the output. If the standalone Command Line Tools report only a successful build, expose the Swift Testing framework to the generated test runner as well. From `apps/macos`, run

```sh
swift test -Xswiftc -F -Xswiftc /Library/Developer/CommandLineTools/Library/Developer/Frameworks --enable-swift-testing --disable-xctest
```

## Package

```sh
./scripts/package-app.sh
open dist/Worklog.app
```

Pass an output directory as the first argument to place `Worklog.app` elsewhere. The script builds a release executable and assembles an `LSUIElement` application bundle, so normal launches show only the menu-bar item.

The repository path is embedded at packaging time. Run the packaging script again if the repository moves. The generated `dist/Worklog.app` is a local build artifact and is not committed.

The package includes the website’s Roboto Mono font and license. Local SwiftPM builds fall back to system monospace. The bundle also includes `Resources/Worklog.icns`, with a mint activity trace on a graphite tile. To regenerate all icon sizes and the PNG preview from the vector drawing:

```sh
swift scripts/generate-icon.swift
```
