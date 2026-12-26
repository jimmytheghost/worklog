# Worklog

I use Worklog to keep track of my GitHub commits and pushes, Codex sessions and tokens, and Suno song credits. It runs in the menu bar on my Mac and the system tray on my PC.

[Live dashboard](https://www.jimmyweber.com/worklog/) · [Project page](https://www.jimmyweber.com/pages/projects/worklog/) · [Build for macOS](#macos) · [Build for Windows](#windows) · [Connect Suno](#suno-credits)

[![Worklog’s lime waveform and name over the activity chart](docs/images/portfolio/banner-v4.jpg)](https://www.jimmyweber.com/worklog/)

I like GitHub’s activity heat map. I wanted something like that in my menu bar, along with a way to check how much Codex usage I had left. [CodexBar](https://github.com/steipete/CodexBar) gave me the idea, but mostly I wanted to try building a menu bar app. This is my first one.

I’m sharing it as-is. If it’s useful, take it. If you want something different, fork it and have your agents, or yourself, make it work the way you want. There’s no promise of ongoing support or a release schedule.

## What it does today

While I’m working, I can open Worklog to check my Codex allowance, see when it resets and scroll through recent commits and pushes. I can also check how many song credits I have left in my Suno subscription month.

**Installing Worklog keeps your data local.** Each computer runs one background service and keeps its own SQLite history. **View on Website** opens my public dashboard. I’ve enrolled my MacBook Pro and Windows PC to publish selected data there.

<p align="center">
  <img src="docs/images/portfolio/mac-overview-v4.png" alt="Mac Overview in Lime showing 30 days of activity, account balances and recent work" width="330">
  &nbsp;
  <img src="docs/images/portfolio/windows-heatmap-v4.png" alt="Windows tray in Coral with December 24 selected on the 90-day heat map" width="330">
</p>

*The Mac and Windows apps show sample data. The website screenshots show my public dashboard on December 24, 2026.*

- The [Mac menu bar](apps/macos/README.md) and [Windows tray](apps/windows/README.md) open on **Overview**. Click a metric for its trend. Click it again to see overall activity.
- The grid icon opens **Heatmap**. The pulse icon brings you back. Click the colored dot for six themes with line previews.
- Choose **Today**, **7 days**, **30 days**, **Year** or **All** for totals and recent work. On the Mac, **Today** shows hourly activity from midnight. Hover over **Pushes** for a breakdown by operation. The Windows Today chart shows the last seven days. Both apps show daily points for 7 days, 30 days and the last 90 days of longer ranges.
- The heat map covers 90 days. **All** adds the available commits, pushes, agents and subagents. **Both** combines commits and pushes. Individual filters include Commit, Push, Agents, Subagents and observed Tokens.
- Both apps keep the last successful snapshot available if the service goes offline. The local API has the full monthly Git history at `GET /api/history?month=YYYY-MM`.

[Mac Heatmap](docs/images/portfolio/mac-heatmap-v4.png) · [Windows Overview](docs/images/portfolio/windows-overview-v4.png) · [Windows upgrade checklist](docs/windows-dashboard-handoff.md)

## Website

I use the [dashboard](https://www.jimmyweber.com/worklog/) to look back across projects and computers. For example, I can see whether the weeks I made the most commits were also the weeks I used the most tokens.

![Worklog overview with project and device filters, weekly activity lines and the latest Codex and Suno balances](docs/images/portfolio/dashboard-v4.png)

Choose a month, a preset or a custom date range in **Overview**. A completed month compares with the previous month. A rolling or custom range compares with the preceding stretch of the same length. The URL keeps your dates, project and device.

**Today** follows the reporting calendar. **24H** in **Explore** covers the last 24 hours.

When I compare several lines, each metric’s peak is 100. The **Overall index** averages the available metrics, even the ones I’ve hidden. Leaving one metric on gives me the actual counts. In **Explore**, I can group the counts by day, week or month and switch to **Data table** for exact values. **Export CSV** includes the dates, counts and coverage. It leaves out project names and commit text.

The website screenshots use Lime. The color swatch in the header also offers Neon blue, Violet, Coral, Amber and Mono. The browser remembers your choice when local storage is available.

### From the heat map to a commit

The [activity heat map](https://www.jimmyweber.com/worklog/#activity) has its own 90- or 365-day range. Select a date to see the counts, expand the week for a subtotal or choose **View day in history** to open the timeline.

![A year of activity with December 24 selected and separate counts for commits, pushes, agents, subagents and tokens](docs/images/portfolio/heatmap-v4.png)

Here’s [December 24 filtered to Worklog](https://www.jimmyweber.com/worklog/?project=jimmytheghost%2Fworklog&day=2026-12-24#work-history). At 10:52:37 AM I [committed the Mac redesign](https://github.com/jimmytheghost/worklog/commit/21f83b404d628fb75ffdd88564c8352f1f939a48). I pushed it one second later.

![Worklog timeline showing the Mac dashboard commit and push as separate events](docs/images/portfolio/work-history-v4.png)

Search [Projects](https://www.jimmyweber.com/worklog/#history-title) by repository, display name or commit subject. Filter by visibility, sort by activity or local Codex totals, then expand a project to see the individual events. **Work history** lets you filter by type, search and load more entries. Clear the day or go back to return to the original range.

### Mac and Windows

Both computers can see the same GitHub activity. Worklog counts a commit once per repository and SHA, and a shared push once when the GitHub event IDs match. One push can contain several commits. **Active Git days** counts dates with at least one commit or push.

The [device filter](https://www.jimmyweber.com/worklog/#devices) changes which local Codex observations I see. GitHub history stays visible because the computer that saw a commit might be different from the one I wrote it on.

![MacBook Pro and Windows PC with separate weekly activity charts, agent counts and observed tokens](docs/images/portfolio/devices-v4.png)

Each top-level Codex session counts as one **agent** per active reporting day on a device. A session active on three days contributes three to the range total. Worklog counts spawned **subagents** separately using the same rule.

| Token figure | What it covers |
| --- | --- |
| **Account tokens** | With all projects and devices selected, **All** shows the lifetime figure Codex reports. Calendar ranges use the dates and counts Codex supplies. The last reported date can lag today. |
| **Local tokens** | Filtering by project or device uses the token increases observed on those machines, on the dates they were observed. Project attribution requires a unique public GitHub match. Private, missing and ambiguous matches stay under **Unattributed**. |
| **Observed tokens** in **24H** | The local increases recorded in the rolling window. Worklog never adds local measurements to the account total. |

Zero means Worklog measured no activity for that metric. An asterisk marks a known subtotal with gaps. Unavailable means there’s no usable value. A monthly total alone can’t fill in missing days. [How Worklog counts activity](docs/data-contract.md#metric-definitions) · [Daily token checks](docs/daily-token-validation.md)

If a computer goes offline, its last report stays on the site. [Data status](https://www.jimmyweber.com/worklog/#sync-title) shows when each source last checked in. Enrolled services publish after syncs. The open dashboard checks for updates every minute while visible, when you come back and when you reconnect.

### OpenAI and Suno

[AI usage](https://www.jimmyweber.com/worklog/#ai-usage) opens on **OpenAI**. I can see how much of my Codex allowance is left, when it resets and how quickly I used it. A lightning bolt marks a **power-up** when my banked reset count drops and my allowance rises before its deadline. A circular arrow marks a **scheduled reset** when the allowance rises at or after the deadline. The bank balance stays on my computer. Older readings may lack reset history.

![OpenAI weekly allowance with a reset countdown, historical readings and two refill markers](docs/images/portfolio/openai-v4.png)

Switch to **Suno** for monthly song credits. Both history charts follow the selected dates and cover the whole account across projects and devices. Use the arrows or slider to inspect a reading. **Latest** returns to the newest one in range. The counters in Overview always show the latest account reports.

Expand the usage row under either chart for the last shared reading in each cycle. OpenAI shows percentages and Suno shows credits. An offline computer can miss the end of a cycle.

<p align="center">
  <img src="docs/images/portfolio/suno-mobile-v4.png" alt="Mobile Suno credit history with Monthly usage expanded" width="285">
</p>

### Special report

I made the [GTA Report](https://www.jimmyweber.com/worklog/#gta-report) to see how much I coded before, during and after playing GTA VI. I averaged 4.72 agents per day before I started and 1.8 while I played. The [original chart](docs/images/portfolio/gta-report-v4.png) grouped everything since launch together. The live chart shows how work picked up after I beat the game.

| Period | Dates |
| --- | --- |
| Before | September 19 through November 18, 2026 |
| Playing | November 19 through December 13, 2026 |
| After | December 14, 2026 through today |

The gold line marks the days I played. The gold percentage compares **Playing** with **Before**. The pink percentage compares **After** with **Playing**. Both use unrounded daily averages. A dash means one of the two periods has missing, stale or incomparable readings, or the earlier average was zero.

The timeline includes today. Commit and push averages stop at yesterday so an unfinished day doesn't skew the comparison. The asterisk on pushes marks observed activity. Worklog compares those observations only when each day has a later GitHub check and every counted push has a distinct activity ID. GitHub may have additional history that Worklog hasn't seen.

Averages include recorded zeros and skip unavailable days. Dashboard filters leave the report unchanged. Pick a metric to change the chart. The default square-root scale makes small counts easier to see. Choose **Linear** for proportional bar heights.

[IG Story](https://www.jimmyweber.com/worklog/#gta-story) opens a vertical version. Its **Codex sessions** average combines agents and subagents on days with both counts. **Save HTML** downloads a self-contained copy with the chart, artwork and coverage notes.

## Suno credits

Choose **Connect Suno** in the Mac menu bar or Windows tray and sign in through your browser. Connect each computer separately. Worklog requests read access and keeps the refresh credential in the system credential store. Use **Manage** to reconnect or disconnect.

The meter follows your subscription month, regardless of the activity filters. A combined balance can include extra credits. When Suno only supplies that balance, Worklog labels it separately. Account details can include the plan, usage, downloads, other credit balances and renewal date.

On an annual plan with no monthly reset date, Worklog uses the renewal day to **estimate** the next reset. The countdown says **today** throughout that day in the reporting timezone. Only a new reading can change the balance.

Worklog checks on startup, every five minutes by default, on return after idle and when you refresh. If a check fails, Worklog keeps the last verified balance. A reading becomes historical after 35 minutes or at the reported reset. Reconnecting the same account restores its local history.

Expand **Usage remaining** in either desktop app for up to three recent cycles. Live Suno pairing on my Windows PC is still pending. [Windows Suno status](docs/windows-suno-handoff.md)

<details>
<summary>Sharing Suno readings with your own dashboard</summary>

On each enrolled computer that should contribute, select the sharing checkbox during sign-in or under **Manage** and choose **Save sharing**. The primary publisher selects the account. Only verified matches can contribute. The newest balance wins and identical timestamps count once.

Turning off sharing on the primary removes public Suno readings after the next successful publication. Turning it off on a secondary withdraws that computer’s contribution. Re-enabling sharing restores previously shared readings and leaves private checks local.

Existing installations need the current service, ledger migrations and [publisher](WEBSITE-HANDOFF.md). See the [Suno data contract](docs/data-contract.md#suno-song-credits) for gaps, reset estimates and cycle history.

</details>

## Build it yourself

Worklog is a source-only project. There’s no installer or automatic updater. Clone the repository outside cloud sync and keep the checkout after packaging. The app needs it to run. [Git storage and recovery](docs/git-storage.md)

Both platforms need Node.js 24 or newer, pnpm 11 (the repository pins 11.18.0) and GitHub CLI. Sign in with `gh auth login`. For Codex account usage, install Codex CLI and run `codex login`. Local session collection needs an existing Codex state index. Suno is optional.

### macOS

Use macOS 14 or later and Xcode Command Line Tools with Swift 5.9 or newer (`xcode-select --install`).

```sh
git clone https://github.com/jimmytheghost/worklog.git
cd worklog
pnpm install --frozen-lockfile
pnpm build
apps/macos/scripts/package-app.sh
open apps/macos/dist/Worklog.app
```

The script signs the Mac app ad hoc. It isn’t notarized. I haven’t independently verified the Intel build. Enable launch at login in Settings. `launch.command` can also start the local service and build missing dependencies. [Mac app notes](apps/macos/README.md)

### Windows

**Updating Jimmy’s enrolled PC?** Start with the [Windows agent handoff](docs/windows-dashboard-handoff.md). The commands below are for a new installation.

Use 64-bit Windows 10 or 11 and the .NET 9 SDK with the Desktop Runtime. Run these commands in PowerShell.

```powershell
git clone https://github.com/jimmytheghost/worklog.git
Set-Location worklog
pnpm install --frozen-lockfile
pnpm build
powershell -ExecutionPolicy Bypass -File apps/windows/scripts/package-app.ps1
Start-Process apps/windows/dist/Worklog.exe
```

Left-click the tray icon to open the app. Right-click for Open, Refresh, View on Website, Settings and Quit. **Start with Windows** is off by default. The [Windows preview tool](apps/windows/Worklog.Preview) renders both views in all six themes with synthetic data.

The Windows build is unsigned. It records the checkout and Node paths. Keep both available. See the [Windows setup notes](apps/windows/README.md) if the app can’t locate the native Codex executable.

### Refreshing and updating

The app starts or reuses the service at `http://127.0.0.1:4317`. By default, it checks GitHub every 15 minutes and Codex every five minutes. Use **Refresh** for an earlier check. The first GitHub import can take a while if you have many repositories.

To update, quit the app, pull the changes, then repeat the install, build, package and launch steps. Repackage after moving the checkout. **Quitting the app leaves the service running.** If the service code changed, stop the old service before relaunching. On macOS, confirm that the PID in `~/.agent-dashboard/service.pid` still belongs to Worklog before stopping it. On Windows, follow the [service restart instructions](apps/windows/README.md#updating).

## Where it's at

### Coverage and privacy

- **GitHub** uses the repositories your signed-in GitHub CLI account can access, including private repositories. Each refresh checks live branches and the past year of available repository activity. Worklog follows new commit references, including the old side of a force push or deleted branch. That lets it find commits written long before you pushed them. It checks the author against your account ID or configured author emails and counts each commit once per repository. Pushes include force pushes and branch creation and deletion. History can still have gaps when a repository becomes inaccessible or GitHub no longer returns an event or commit.
- **Codex** local session formats can change. The adapter is experimental and coverage can be partial. The first reading from the Codex thread index establishes a baseline. Where session data is missing, short same-day changes in the Codex thread index can supply partial evidence. These observations aren’t billing totals.
- **Local service** binds to `127.0.0.1` by default and has no authentication. Keep it local. Both apps expect port 4317. The reporting timezone defaults to `America/Denver`. Set `SERVICE_TIMEZONE` when starting the service to change it. Launchers inherit environment variables and don’t load a `.env` file. [Service configuration](apps/service/src/config.ts)

Worklog sends no telemetry. It reads GitHub through `gh`, asks the local Codex app-server for account information and reads selected metadata from local Codex files. The ledger keeps commit subjects, canonical GitHub links, a Codex account hash and usage readings. It excludes source code, prompts, responses, commands, tool output, commit bodies, diffs, file lists, Codex credentials and the account email.

The SQLite database at `~/.agent-dashboard/agent-dashboard.sqlite`, logs and cached snapshots can contain private project metadata. Review them before sharing. The Mac launcher writes `~/.agent-dashboard/service.log` and the app caches its last snapshot in Application Support. The Windows app caches display fields in `snapshot.json` and separate range summaries under `%LOCALAPPDATA%\Worklog`. Its launcher discards service output.

**Website publishing is separate.** The public feeds include Git event counts and timestamps, aggregate Codex activity and shared account readings. Public repositories can include names, commit subjects and links. Private repositories use anonymous labels and omit the original subjects and links. Credentials stay on the enrolled computers.

<details>
<summary>Displaying project names on your own website</summary>

Only add approved display names to [project-names.js](apps/website/src/project-names.js), keyed by the 12-character suffix of a published anonymous label. Everyone who can load the site can read this list. A name changes how the project appears in the dashboard and search. It leaves private Git details hidden and preserves the filters, counts and attribution. [Website operations and device setup](WEBSITE-HANDOFF.md)

</details>

### Counting commits with unlinked author emails

GitHub may not link a commit to your account when Git used a machine-local address or another email absent from your GitHub account. To count those commits, create `~/.agent-dashboard/github-identities.json` with your numeric GitHub account ID (`gh api user --jq .id`) and the author addresses you have verified as yours.

```json
{
  "schemaVersion": 1,
  "identities": [
    { "accountId": "123456", "email": "you@your-mac.local" },
    { "accountId": "123456", "email": "you@example.com" }
  ]
}
```

The path can be overridden with `GITHUB_IDENTITIES_PATH`. Restart the local service after changing this file, using the [service restart instructions](#refreshing-and-updating). A changed identity list triggers a historical import. Existing repository/SHA pairs remain deduplicated. Email matching ignores case and surrounding whitespace and applies only to unlinked authors for the configured account. Historical addresses with accidental smart quotes can be listed exactly as recorded. Worklog never overrides a different linked GitHub account or matches by display name, pusher or repository owner. Author emails stay in this local configuration and are not copied into the ledger or API snapshots. Commits that have not reached an accessible live GitHub branch remain outside collection.

## Dashboard build plan

The [dashboard build plan and results](docs/dashboard-build-plan.md) cover metric definitions, privacy limits, subagent assignments and release checks. Enrolled Mac and Windows services publish automatically after syncs. The [release record](docs/dashboard-build-plan.md#release-record) covers the checks and remaining gaps for each device.

## Make it yours

Start with [AGENTS.md](AGENTS.md) and [the handoff](docs/handoff.md). The [product brief](docs/product-brief.md), [architecture](docs/architecture.md), [data contract](docs/data-contract.md), and [design notes](docs/design-direction.md) explain the existing choices.

The [Windows handoff](docs/windows-dashboard-handoff.md) covers staged packaging, activation and on-device checks.

- [`apps/macos/Sources/AgentDashboardMenuBar`](apps/macos/Sources/AgentDashboardMenuBar): native popover, heatmap, settings, and cached API state.
- [`apps/windows`](apps/windows): Windows WPF tray flyout, service launcher, snapshot cache, and startup settings.
- [`apps/website`](apps/website): public dashboard, static build, and SSH publisher.
- [`apps/service/src`](apps/service/src): local routes, refresh coordination, and summaries.
- [`packages/collector-github`](packages/collector-github) and [`packages/collector-codex`](packages/collector-codex): source adapters.
- [`packages/domain`](packages/domain) and [`packages/storage`](packages/storage): event contracts and SQLite ledger.

For browser development, run `pnpm --filter @agent-dashboard/website preview` to serve the public frontend with live published feeds. See the [local preview instructions](WEBSITE-HANDOFF.md#build-and-publish). To review draft names, pass `--project-names /path/to/drafts.json` to `preview.mjs`. Supply a JSON object mapping anonymous suffixes to proposed names, such as `{"012345abcdef":"Example"}`. Keep the draft out of version control and the published files. The loopback server substitutes it in memory for the preview only.

Run the local API in development mode with the following command.

```sh
pnpm dev
```

The API listens at `http://127.0.0.1:4317`. Use these requests for an initial import during development.

```sh
curl --request POST http://127.0.0.1:4317/api/sync/github
curl --request POST http://127.0.0.1:4317/api/sync/codex
```

Run the workspace checks after changing shared code.

```sh
pnpm test
pnpm typecheck
pnpm build
```

For native macOS changes, also run `swift test --package-path apps/macos` on macOS. For Windows changes, run the model checks and build the app.

```powershell
dotnet run --project apps/windows/Worklog.Tests --configfile apps/windows/NuGet.Config
dotnet build apps/windows/Worklog.App --configfile apps/windows/NuGet.Config
```

See [the source-sharing review](docs/public-release-review.md) for the preparation checks and their scope.

## License

The code is available under the [MIT License](LICENSE), with permission to use, modify, and redistribute it under those terms. It's provided as-is, without warranty.

CodexBar is credited as the inspiration. Worklog is independent of GitHub, OpenAI and Suno. Their names and marks belong to their respective owners. Third-party service data and marks are outside the code license.
