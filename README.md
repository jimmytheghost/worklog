# Worklog

A local macOS menu-bar and Windows tray app for keeping track of GitHub commits, pushes, and Codex usage.

This was inspired by [CodexBar](https://github.com/steipete/CodexBar), but I also wanted to keep track of my GitHub commits and pushes. Mostly, I wanted to try building my own menu-bar app. This is my first one, and it seemed like a good opportunity to learn.

I'm sharing it as-is in case anyone else wants it. If it's useful, take it. If you want something different, fork it and have your agents, or yourself, make it work the way you want. There's no promise of ongoing support or a release schedule. You don't need to wait on me to change your copy.

<img src="docs/images/worklog-menu-bar.png" alt="Worklog menu-bar app showing current GitHub activity, the 90-day heatmap, and Codex account usage" width="360">

The macOS menu-bar app with my current data, captured October 20, 2026.

## What it does today

- Keeps a local SQLite ledger of commits and push activity across repositories accessible to your GitHub CLI account.
- Shows Day, rolling Week, rolling Month, Year, and All summaries in a native macOS menu-bar popover or Windows tray flyout.
- Includes a clickable 90-day heatmap. All is the default and sums observed commits, pushes, agents, and subagents. Both combines commits and pushes. macOS also has individual Commit, Push, Agents, and Subagents modes; Windows has Commit and Push. Both apps show all four selected-day counts, with unavailable values kept separate from zero.
- Opens the public Worklog dashboard with **View on Website**. The local API retains complete monthly history at `GET /api/history?month=YYYY-MM`.
- Records local Codex session metadata and observed token counters, with repository attribution when a GitHub remote can be resolved.
- Counts top-level Codex sessions and spawned subagents once per active local day. Range totals sum those daily counts, with historical backfill from retained records.
- Shows the signed-in Codex account's available rate-limit windows, reset countdowns, usage facts, credits, and banked resets.
- Refreshes through one local background service and keeps the last successful snapshot available when that service is temporarily unavailable.

Week includes today and the previous six local calendar days. Month includes today and the previous 29.

## Build it yourself

This is a source-only project. There is no downloadable app release.

Clone into a local directory outside cloud synchronization. The existing Windows Dropbox checkout keeps its Git metadata outside Dropbox; see [Git storage and recovery](docs/git-storage.md) before moving its checkout or metadata.

### Windows

Requires 64-bit Windows 10/11, the .NET 9 SDK (including the Desktop Runtime), Node.js 24+, pnpm 11, and GitHub CLI. Authenticate with `gh auth login`; sign in with `codex login` for Codex account usage. Local session collection needs an existing Codex state index.

From PowerShell:

```powershell
git clone https://github.com/jimmytheghost/worklog.git
Set-Location worklog
pnpm install --frozen-lockfile
pnpm build
powershell -ExecutionPolicy Bypass -File apps/windows/scripts/package-app.ps1
Start-Process apps/windows/dist/Worklog.exe
```

The native WPF app lives in the notification area. Left-click its icon to toggle the 360-unit flyout or right-click for Open, Refresh, View on Website, Settings, and Quit. View on Website opens [the public Worklog dashboard](https://jimmyweber.com/worklog). Account facts use compact pairs in two columns. Local tokens, commits, pushes, active days, and projects share a row, with agent and subagent range totals below. Selected range and heatmap buttons use dark text on mint. The gear opens startup settings and explains local token counters and partial push and agent coverage. Start with Windows is off by default. [Tipoff](https://github.com/jimmytheghost/tipoff) inspired the styling.

Packaging records the checkout and Node paths. Keep both available and repackage if they move. This is an unsigned source build with no standalone installer or automatic updater. To update, quit the tray app, pull changes, repeat the install/build/package commands, and relaunch. Quitting the tray leaves the shared service running; see [Windows build, service restart, cache, and validation notes](apps/windows/README.md) before updating service code.

### macOS

Requirements:

- macOS 14 or newer for the native app.
- Xcode Command Line Tools with Swift 5.9 or newer (`xcode-select --install`).
- Node.js 24 or newer and pnpm 11 (the repository pins pnpm 11.18.0).
- GitHub CLI, authenticated with `gh auth login`.
- Codex CLI, signed in with `codex login`, for Codex account usage. Local session collection also needs an existing Codex state index.

```sh
git clone https://github.com/jimmytheghost/worklog.git
cd worklog
pnpm install --frozen-lockfile
pnpm build
apps/macos/scripts/package-app.sh
open apps/macos/dist/Worklog.app
```

The package script builds a native app for your machine and signs it ad hoc. It does not create a notarized, standalone distribution: the app remembers this checkout's location and needs the checkout and command-line tools to run. Repackage if you move the checkout. Intel and other machines have not been independently verified for this sharing pass.

The app starts or reuses the service at `http://127.0.0.1:4317`. It refreshes GitHub every 15 minutes and Codex every five minutes by default. Click Refresh to request an update sooner. GitHub's first import can take a while for accounts with many repositories.

`launch.command` starts the local service if needed. It installs and builds missing dependencies on first launch. The native app's Settings include an option to start at login. See [the native app notes](apps/macos/README.md) for more detail.

To update, quit Worklog from its popover, pull the changes, and repeat the install, build, and package commands. Quitting the menu-bar app leaves the background service running. Stop the service process recorded in `~/.agent-dashboard/service.pid` before restarting if you need updated service code to take effect; check that the PID still belongs to Worklog first.

## Where it's at

This is a personal work ledger with a few limits that affect what the numbers mean:

- **GitHub coverage:** collection walks live branches in accessible owned, collaborator, and organization-member repositories, matching commit authors to your signed-in GitHub account ID or its configured author emails and deduplicating commits by repository and SHA. Unlinked authors need an explicit email match (see below). It uses your existing CLI permissions, including access to private repositories. Push history is partial because GitHub's activity sources do not expose unlimited historical events. Commit and push counts stay separate.
- **Codex coverage:** local session formats are unsupported and may change. The adapter labels its coverage experimental and partial. Observed session token counters are separate from account limits and are not billing-grade totals. Missing fields stay unavailable.
- **Personal defaults:** reporting uses `America/Denver` unless you set `SERVICE_TIMEZONE` when starting the service. Both native clients expect port 4317. Configuration lives in [the service config](apps/service/src/config.ts); launchers inherit environment variables and do not load a `.env` file.
- **Local service:** the API binds to `127.0.0.1` by default and has no authentication. Keep it local. It exposes repository names, commit subjects, activity, and usage data to local clients.

The local Worklog app sends no telemetry. It makes read-only requests to GitHub through `gh` and asks the local Codex app-server for account information using the existing Codex login. It also reads local Codex files to extract an explicit metadata allowlist. It does not retain source code, prompts, responses, commands, tool output, commit bodies, diffs, or file lists in its ledger. Commit subjects and canonical GitHub links are retained. Worklog does not store Codex credentials or the account email; it stores an account hash and the displayed usage snapshot.

The database lives at `~/.agent-dashboard/agent-dashboard.sqlite` on both platforms. The macOS launcher writes `~/.agent-dashboard/service.log`, and its native app caches its last snapshot in your user Application Support directory. The Windows app caches decoded display fields at `%LOCALAPPDATA%\Worklog\snapshot.json`; its launcher drains service output without saving it. These local files can contain private project metadata, so review them before sharing logs or screenshots.

### Counting commits with unlinked author emails

GitHub may not link a commit to your account when Git used a machine-local address or another email absent from your GitHub account. To count those commits, create `~/.agent-dashboard/github-identities.json` with your numeric GitHub account ID (`gh api user --jq .id`) and the author addresses you have verified as yours:

```json
{
  "schemaVersion": 1,
  "identities": [
    { "accountId": "123456", "email": "you@your-mac.local" },
    { "accountId": "123456", "email": "you@example.com" }
  ]
}
```

The path can be overridden with `GITHUB_IDENTITIES_PATH`. Restart the local service after changing this file, using the service restart instructions above. A changed identity list triggers a historical import; existing repository/SHA pairs remain deduplicated. Email matching ignores case and surrounding whitespace and applies only to unlinked authors for the configured account. Historical addresses with accidental smart quotes can be listed exactly as recorded. It never overrides a different linked GitHub account or matches by display name, pusher, or repository owner. Author emails stay in this local configuration and are not copied into the ledger or API snapshots. Commits that have not reached an accessible live GitHub branch remain outside collection.

## Website

Open **GTA REPORT** above Overview for my GTA VI vacation graph. It compares September 19–November 18, 2026 with November 19 through the latest published day, independently of the date picker. Choose commits, pushes, agents, or subagents to see the daily chart. The Y-axis defaults to a square-root scale to make smaller counts easier to see. Choose Linear for bar heights proportional to daily counts. Averages include recorded zeros and skip unavailable days. [IG Story](https://www.jimmyweber.com/worklog/#gta-story) opens a 9:16 HTML report with all four comparisons. Daily OpenAI Usage measures observed Codex agents plus subagents per day. Only days with both counts contribute to the combined average. The Story uses the current chart scale. **Save HTML** downloads a self-contained copy with the displayed data and artwork.

The public dashboard combines GitHub history and observed Codex usage from the MacBook Pro and Windows PC. Totals, small trend graphs, the 90-day heatmap, and the activity chart lead the page. Project comparison bars expand into searchable commit history. Shared GitHub events count once across devices.

Choose a total for its detailed chart and CSV export. **Today** follows the reporting calendar (Denver by default). **Data status** shows when each source last reported. **Usage remaining** shows the primary publisher's current official Codex allowance and reset time, independently of the selected activity range. Missing reports, reports at least 35 minutes old, and windows past their reset time show unavailable. Only window percentages, durations, reset times, and the observation time are published; account identifiers and credentials stay local.

Updated publishers provide daily observed token totals. A resumed session contributes the increase recorded on that day. Days with incomplete evidence show the observed subtotal as partial, and days without usable observations can be unavailable. Older feeds may provide only a monthly figure. Local session counters and official account limits remain separate. Use the arrows under the heatmap to check a date and expand the week to see how many days have observations. Choose **Tokens** in Overview to inspect the daily series or export a CSV. A device that reports only monthly totals cannot contribute to the daily breakdown. [Validation and rollout record](docs/daily-token-validation.md).

The header squares switch between green, neon blue, and grey. The browser remembers your choice. The heatmap uses five tones from zero to highest activity, and hatching marks unavailable days.

The published feeds include repository names and commit subjects, including those from private repositories, and aggregate Codex counts. GitHub applies repository access rules when visitors follow a commit link. [Live Worklog](https://www.jimmyweber.com/worklog/) · [Website operations and Mac mini setup](WEBSITE-HANDOFF.md)

## Make it yours

Start with [AGENTS.md](AGENTS.md) and [the handoff](docs/handoff.md). The [product brief](docs/product-brief.md), [architecture](docs/architecture.md), [data contract](docs/data-contract.md), and [design notes](docs/design-direction.md) explain the existing choices.

The [Windows heatmap handoff](docs/windows-heatmap-handoff.md) covers the pending native tray parity work.

- [`apps/macos/Sources/AgentDashboardMenuBar`](apps/macos/Sources/AgentDashboardMenuBar): native popover, heatmap, settings, and cached API state.
- [`apps/windows`](apps/windows): Windows WPF tray flyout, service launcher, snapshot cache, and startup settings.
- [`apps/website`](apps/website): public dashboard, static build, and SSH publisher.
- [`apps/service/src`](apps/service/src): local routes, refresh coordination, and summaries.
- [`packages/collector-github`](packages/collector-github) and [`packages/collector-codex`](packages/collector-codex): source adapters.
- [`packages/domain`](packages/domain) and [`packages/storage`](packages/storage): event contracts and SQLite ledger.

For browser development, run `pnpm --filter @agent-dashboard/website preview` to serve the public frontend with live published feeds. See the [local preview instructions](WEBSITE-HANDOFF.md#build-and-publish).

To develop the local API:

```sh
pnpm dev
```

The API listens at `http://127.0.0.1:4317`. To request an initial import during development:

```sh
curl --request POST http://127.0.0.1:4317/api/sync/github
curl --request POST http://127.0.0.1:4317/api/sync/codex
```

Validation commands for code changes:

```sh
pnpm test
pnpm typecheck
pnpm build
```

For native macOS changes, also run `swift test --package-path apps/macos` on macOS. For Windows changes, run:

```powershell
dotnet run --project apps/windows/Worklog.Tests --configfile apps/windows/NuGet.Config
dotnet build apps/windows/Worklog.App --configfile apps/windows/NuGet.Config
```

See [the source-sharing review](docs/public-release-review.md) for the preparation checks and their scope.

## License

The code is available under the [MIT License](LICENSE), with permission to use, modify, and redistribute it under those terms. It's provided as-is, without warranty.

CodexBar is credited as the inspiration. GitHub, OpenAI, and Codex names and marks belong to their respective owners; this project is independent of them. The license covers this project's code, not third-party service data or marks.
