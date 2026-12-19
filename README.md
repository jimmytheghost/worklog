# Worklog

I use Worklog to keep track of my GitHub commits and pushes, Codex tokens, agents and subagents. I check the app while I work and use the [website](https://www.jimmyweber.com/worklog/) to look back across projects and machines.

| Where | What I check |
| --- | --- |
| **macOS menu bar or Windows tray** | What have I done on this machine? How much Codex usage do I have left, and when does it reset? |
| **[Worklog dashboard](https://www.jimmyweber.com/worklog/)** | How has my activity changed over time? Which projects did I work on? What do the published records show across devices? |

This was inspired by [CodexBar](https://github.com/steipete/CodexBar), but I also wanted to keep track of my GitHub commits and pushes. Mostly, I wanted to try building my own menu-bar app. This is my first one, and it seemed like a good opportunity to learn.

I'm sharing it as-is in case anyone else wants it. If it's useful, take it. If you want something different, fork it and have your agents, or yourself, make it work the way you want. There's no promise of ongoing support or a release schedule. You don't need to wait on me to change your copy.

<img src="docs/images/worklog-menu-bar.png" alt="Worklog menu-bar app showing current GitHub activity, the 90-day heatmap, and Codex account usage" width="360">

The macOS menu-bar app with my current data, captured October 20, 2026.

## What it does today

Each machine runs one background service and keeps its history in a local SQLite database. The service supplies the native app with local activity and the signed-in account’s current limits. My website combines selected activity data published separately from my MacBook Pro and Windows PC. Installing the app keeps your data local. **View on Website** opens my public dashboard.

- Tracks commits and pushes separately across repositories accessible to your GitHub CLI account.
- Shows Day, rolling Week, rolling Month, Year, and All summaries in a native macOS menu-bar popover or Windows tray flyout.
- Includes a clickable 90-day heatmap. All is the default and sums observed commits, pushes, agents, and subagents. Both combines commits and pushes. macOS also has individual Commit, Push, Agents, and Subagents modes; Windows has Commit and Push. Both apps show all four selected-day counts, with unavailable values kept separate from zero.
- Keeps every recorded project and Git event available by month through the local API at `GET /api/history?month=YYYY-MM`.
- Records local Codex session metadata and observed token counters, with repository attribution when a GitHub remote can be resolved.
- Counts top-level Codex sessions and spawned subagents once per active local day. Range totals sum those daily counts, with historical backfill from retained records.
- Shows the signed-in Codex account's available rate-limit windows, reset countdowns, usage facts, credits, and banked resets.
- Refreshes through one local background service and keeps the last successful snapshot available when that service is temporarily unavailable.

Week includes today and the previous six local calendar days. Month includes today and the previous 29.

## Suno credits

With the current source build, choose **Connect Suno** in the Mac menu bar or Windows tray and sign in through your browser. Connect each computer separately. Worklog requests read access and keeps the refresh credential in the system credential store. Use **Manage** to reconnect or disconnect.

The meter shows song credits left in your Suno subscription month, independent of Worklog’s date filters. Account details show the plan, usage, total available, downloads, other credit balances and billing renewal when Suno provides them. A combined balance can include extra credits. When only that balance is available, Worklog labels it separately. A reading becomes historical after 35 minutes or at the reported reset. Use **Refresh** to check again.

The reset countdown uses calendar days in Worklog’s reporting timezone. When Suno provides no monthly reset for an annual plan, Worklog uses the day of the annual renewal. For example, a July 11 renewal gives an **estimated reset** on the 11th of each month. The countdown says **today** throughout the 11th. The balance changes only when Suno reports new usage.

The service checks on startup, every five minutes by default while running, on return after idle and on manual refresh. A failed check keeps the last verified balance. The local SQLite ledger retains readings by account, including when website sharing is off. Reconnecting the same account restores its history. Mac **Account details** shows up to three recent cycles with usage at the last check.

On each enrolled computer that should contribute, select the sharing checkbox during sign-in or under **Manage** and choose **Save sharing**. The primary publisher controls which account appears on the website. Only verified matches can contribute. The newest balance wins and identical timestamps count once. Turning off sharing on the primary hides all public Suno readings after publication. Turning it off on a secondary withdraws that computer’s contribution. Re-enabling sharing restores previously shared readings and leaves private checks local.

On the website, expand **AI usage → Suno → Monthly usage** for the credits used from the monthly allocation and credits left at each cycle’s last shared check in range. An offline computer can miss the end of a cycle. The [data contract](docs/data-contract.md#suno-song-credits) explains gaps and resets. Existing installations need the current service, ledger migrations and [publisher](WEBSITE-HANDOFF.md).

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

[Open the live dashboard](https://www.jimmyweber.com/worklog/).

Start with **Overview** and choose Today, 7 days, 30 days, All, a month or a custom range. The heatmap has its own trailing 90 or 365 days. Open any day in Work history, then clear the day or go Back to return to your original range. Choose a completed month to compare it with the preceding month. A rolling or custom range uses the preceding equal number of days. Incomplete periods show prior values where available and skip percentage changes.

**Active Git days** counts dates with at least one commit or push. The **Overall index** line averages available metrics after scaling each to its own peak. Toggling individual lines leaves the index unchanged.

**Which token number am I looking at?** With all projects and devices selected, **All** uses the signed-in Codex account’s lifetime figure. Calendar ranges and daily CSV rows use the dates and counts Codex supplies. The last reported date can lag today. Recent local activity is shown separately and never added to the account total.

Selecting a project or device switches to **Local tokens**. The **24H** view shows **Observed tokens**. These are local measurements. The service uses precise session activity where available and can fill gaps from short, same-day changes in the Codex thread index. A first reading establishes a baseline. Missing history stays missing. The account total can be larger than the sum of the available device observations.

Choose a project or recording device in Overview. The Codex device filter changes local usage counts. Shared GitHub history stays visible because observing a commit on a machine does not establish where it was written. The URL keeps your dates and filters. CSV files contain the filtered numbers and coverage without project names or commit text.

| To find out… | Where to look |
| --- | --- |
| How many tokens did I use on a particular day? | Open **Explore**, select **Account tokens** or **Local tokens** as available, and group by day. Use **Data table** or **Export CSV** for exact values. Under the heatmap, use the arrows to inspect recent dates or expand the week for a subtotal and the number of measured days. |
| Which projects did I work on? | Search **Projects** by repository, codename or commit subject. Filter by visibility and sort by activity or local Codex totals. Each timeline scales to the project’s own peak, with commits above and pushes below. Expand a row for exact totals and individual Git events. |
| What happened on a busy day? | Choose a day on the activity heatmap. In **Work history**, search, filter by activity type and load more entries. Codex counts appear by day. |
| Where did the tokens come from? | Compare device coverage in **Codex by device**. Named project totals require one confirmed public GitHub match. Private, missing and ambiguous associations stay in **Unattributed**. A device with monthly totals alone cannot supply daily project figures. |
| How busy were my agents? | Compare **Agents** (top-level sessions) and **Subagents** over the same dates. A session active on three days contributes three to the range total. |
| How current are the numbers? | Open **Data status** for each machine’s collection times. **Usage remaining** shows the latest verified account allowance and reset time, independently of the selected dates. |

**Reading the totals.** Today follows the reporting calendar, which defaults to Denver time. The explorer’s **24H** view uses a rolling 24-hour interval. Shared GitHub commits and identified pushes count once across devices. Local Codex observations add across recording devices. A resumed session contributes the token increase observed on each day. Monthly-only reports cannot fill daily gaps. A partial count is a known subtotal. Unavailable means there is no usable value. [Daily validation and rollout](https://github.com/jimmytheghost/worklog/blob/main/docs/daily-token-validation.md)

**Private project names** are optional display labels. Only add approved names to [project-names.js](apps/website/src/project-names.js), keyed by the 12-character suffix of a published anonymous label. Everyone who can load the site can read this list. A name changes how a project appears in the dashboard and search. It leaves private Git details hidden and preserves the original filters, counts and attribution.

**AI usage** opens on **OpenAI** with the Codex allowance history, which began on December 12, 2026. Choose **Suno** to see monthly song credits remaining, the reset countdown and the credit history recorded while sharing. Both charts follow the selected dates and cover the whole account across projects and devices. Use the arrows or slider to inspect a reading. **Latest** returns to the newest reading in the selected dates. Breaks indicate gaps or resets. A glowing lightning bolt marks the first higher reading after a refill. Expand the usage row below either chart to see the last reading for each observed cycle. OpenAI reports percentages and Suno reports credits. The counters above the charts always use the latest account reports.

**When computers sleep.** The site keeps the last verified publication and shows its age. An enrolled Worklog service publishes after successful or partial syncs, including the next sync after reconnecting. A paired computer can update the shared account figures. Each device can refresh only its own local observations. Open tabs check for changes every visible minute and when you return or reconnect. No separate scheduled publisher is needed.

**Dashboard controls.** Open the color swatch in the header to choose Lime, Neon blue, Violet, Coral, Amber or Mono. The browser remembers your choice when local storage is available. In Work history, **Show less** returns to the first 24 rows and keeps your filters.

**Public data.** The feeds include aggregate Codex activity, Git event counts and timestamps. Public repositories can include names, commit subjects and links. Private repositories use opaque labels and omit original subjects and links. Unconfirmed Codex project matches stay unattributed. Credentials stay on the enrolled machines. The dashboard shows approved display names from the separate public list above. [Live Worklog](https://www.jimmyweber.com/worklog/) · [Website operations and Mac mini setup](WEBSITE-HANDOFF.md)

### Special report

Open the [GTA REPORT](https://www.jimmyweber.com/worklog/#gta-report) banner above Overview or follow the link in [Reports](https://www.jimmyweber.com/worklog/#reports) for my GTA VI vacation graph. It compares September 19–November 18, 2026 with November 19 through the latest published day, independently of the date picker. Choose commits, pushes, agents, or subagents to see the daily chart. The Y-axis defaults to a square-root scale to make smaller counts easier to see. Choose Linear for bar heights proportional to daily counts. Averages include recorded zeros and skip unavailable days. [IG Story](https://www.jimmyweber.com/worklog/#gta-story) opens a 9:16 HTML report with all four comparisons. The banner compares agents per day. The Story combines agents and subagents under **Codex sessions**. Only days with both counts contribute to the combined average. Comparisons omit percentages for incomplete or stale data and zero baselines. The Story keeps the current chart scale and coverage notes. **Save HTML** downloads a self-contained copy with the displayed data and artwork.

## Dashboard build plan

The [dashboard build plan and results](docs/dashboard-build-plan.md) cover metric definitions, privacy limits, subagent assignments and release checks. Both the Mac and Windows services publish automatically after syncs. The [release record](docs/dashboard-build-plan.md#release-record) covers the checks and remaining gaps for each device.

## Make it yours

Start with [AGENTS.md](AGENTS.md) and [the handoff](docs/handoff.md). The [product brief](docs/product-brief.md), [architecture](docs/architecture.md), [data contract](docs/data-contract.md), and [design notes](docs/design-direction.md) explain the existing choices.

The [Windows heatmap handoff](docs/windows-heatmap-handoff.md) covers the pending native tray parity work.

- [`apps/macos/Sources/AgentDashboardMenuBar`](apps/macos/Sources/AgentDashboardMenuBar): native popover, heatmap, settings, and cached API state.
- [`apps/windows`](apps/windows): Windows WPF tray flyout, service launcher, snapshot cache, and startup settings.
- [`apps/website`](apps/website): public dashboard, static build, and SSH publisher.
- [`apps/service/src`](apps/service/src): local routes, refresh coordination, and summaries.
- [`packages/collector-github`](packages/collector-github) and [`packages/collector-codex`](packages/collector-codex): source adapters.
- [`packages/domain`](packages/domain) and [`packages/storage`](packages/storage): event contracts and SQLite ledger.

For browser development, run `pnpm --filter @agent-dashboard/website preview` to serve the public frontend with live published feeds. See the [local preview instructions](WEBSITE-HANDOFF.md#build-and-publish). To review draft names, pass `--project-names /path/to/drafts.json` to `preview.mjs`. Supply a JSON object mapping anonymous suffixes to proposed names, such as `{"012345abcdef":"Example"}`. Keep the draft out of version control and the published files. The loopback server substitutes it in memory for the preview only.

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
