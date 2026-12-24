# Worklog website

## Current frontend publisher

Build with `pnpm --filter @agent-dashboard/website build`. Run
`python3 apps/website/publish-site.py prepare > WORKLOG_PLAN.json` to inspect the
production baselines and proposed files. Publish the reviewed plan with
`python3 apps/website/publish-site.py publish --plan WORKLOG_PLAN.json`. The
publisher verifies the encrypted GitHub rollback before installation and
promotes it after the public checks pass. For the next rollback, use
`python3 apps/website/publish-site.py rollback`. The dated commands below are
release history. The separate activity publisher maintains the live feeds.

## Portfolio refreshed December 24, 2026

The [case study](https://www.jimmyweber.com/pages/projects/worklog/) now leads with SwiftUI Overview and the Windows WPF heatmap using sample data. Seven browser captures show the December 24 public dashboard. The gallery, banner and [share image](https://www.jimmyweber.com/assets/img/projects/worklog/preview-v4.jpg) use the new chart. Portfolio release `portfolio-update-a8ccdbcf1026` passed 28 public checks. The dashboard route, its own preview and the feeds were unchanged. [Capture notes](docs/portfolio-refresh.md)

## Private project display name published December 20, 2026

Release `worklog-691459614e63` from `19e452d` added one approved name to [the display list](apps/website/src/project-names.js) and updated the three references that load it. The service and feed format are unchanged. The private recovery tag `worklog--20261220T211344Z-3be9f3e0` restores the prior display list and references.

All 43 public checks passed. The origin matched the build. Chromium checks at 390 and 1280 pixels verified search, the private filter, the project selector and expanded events on the [live dashboard](https://www.jimmyweber.com/worklog/#history-title). Private events retained generic descriptions without repository links.

## Dashboard GitHub link published December 19, 2026

Release `worklog-60bab9418a84` from `e97f6b0` added a [GitHub link](https://github.com/jimmytheghost/worklog) beside the theme picker in `index.html` and updated `styles.css`. The link uses the GitHub mark alone when space is tight. It remains available without JavaScript. The private recovery tag `worklog--20261219T233118Z-d96fc896` restores the previous header.

All 43 public checks passed and the origin comparison was clean. Chromium and WebKit checks covered 26 widths from 320 to 1440 pixels, keyboard navigation, the longest theme label and the stale data indicator.

## Dashboard home link published December 19, 2026

Release `worklog-99b9e031f68d` from `1c4c364` changed only the header link text in `index.html` to JimmyWeber.com. The homepage URL stayed the same. All 43 public checks passed. Chromium and WebKit verified the live header at 14 widths from 320 to 1440 pixels. The private recovery tag `worklog--20261219T232135Z-64d3d3d0` restores the previous label and keeps the new social preview.

## Dashboard social preview published December 19, 2026

Release `worklog-904df12d24a2` from `7d1226b` installed `preview-v3.jpg` and `index.html` for the [live dashboard](https://www.jimmyweber.com/worklog/). All 43 public checks passed. A second comparison found no differences at the origin. The publisher verified and promoted the private recovery tag `worklog--20261219T231427Z-dff3c428`. The [frontend rollback](#current-frontend-publisher) restores the previous share metadata and removes the new JPEG. Services and feeds were unchanged. [Preview verification](#link-preview)

## Matching usage meters published December 19, 2026

Release `worklog-379625e8e6d7` from `14d977c` updated five frontend files. All 42 public checks passed and the origin comparison was clean. The private recovery tag is `worklog--20261219T210143Z-fe89fd34`. The guarded rollback restores the Suno monthly usage release. This update leaves the service and feeds unchanged.

The live OpenAI and Suno tabs had identical dial, percentage, detail, reset and chart bounds and the same collapsed panel height. Chromium and WebKit checks covered 16 widths from 320 to 1440 pixels, including fractional percentages and the OpenAI window selector. Expanded reports can vary in height with the number of observed cycles.

## Suno monthly usage published December 19, 2026

Release `worklog-1aaef9824422` from `5cfc423` updated seven frontend files. All 42 public checks passed and a second origin comparison found no differences. The private recovery tag is `worklog--20261219T181955Z-7adf7004`. The guarded frontend rollback restores the refill marker release. It leaves the service, ledger and activity publisher in place.

The Mac service and activity publisher were upgraded separately. Preserve the SQLite ledger when restoring the service. The host keeps private Suno pairing state in `~/.worklog-suno-binding` outside the public directory. Never copy it into a website release. Only the shared [credit observations](docs/data-contract.md#suno-song-credits) go into `activity.json`. The secondary device feed carries no Suno data.

For Windows contributions, install the current service with its migrations and activity publisher, then connect the same Suno account and enable sharing. Existing Codex enrollment alone does not establish a Suno match. Confirm a new reading in the primary feed after the first successful publication.

## Refill markers published December 19, 2026

Release `worklog-80ab85fbf73e` from `2f22814` updated five frontend files. All 41 public checks passed and the origin comparison was clean. The private recovery tag is `worklog--20261219T180235Z-b6bd1817`. The guarded rollback restores the initial AI usage tabs. Both charts draw the lightning bolt from existing readings. This release leaves the service and feeds unchanged.

## AI usage tabs published December 19, 2026

Release `worklog-fc7051e2a0d2` from `d154ae5` updated five frontend files. All 41 public checks passed and a second origin comparison found no differences. The private recovery tag is `worklog--20261219T174959Z-3c9d04c8`. The guarded frontend rollback restores the December 18 countdown release. The Mac service and activity publisher have separate private backups. Preserve the current Suno file during any rollback because it holds [monthly observations](docs/data-contract.md#suno-song-credits).

The live **AI usage** panel opens on **OpenAI**. Selecting **Suno** switches both the dial and history to monthly song credits. The primary publisher supplied the first two verified readings. Secondary device data carried no Suno fields.

## Suno reset countdown published December 18, 2026

Release `worklog-90a5fafe884e` from `5bc9998` updated three frontend files. All 41 public checks passed. The origin comparison was clean. The private recovery tag is `worklog--20261219T001946Z-cf1c86dd`. The guarded rollback restores the initial Suno counter. The Mac service and publisher include the [estimated reset date](docs/data-contract.md#suno-song-credits) in the primary feed when applicable. The browser and Mac use the same reporting calendar. The annual billing timestamp stays local.

## Suno counter published December 18, 2026

Release `worklog-5fce66aa60f3` updated five frontend files from `10a85b4`. All 41 public checks passed and the origin comparison found no outstanding files. The private recovery tag is `worklog--20261219T000636Z-3c1b6f43`. The rollback at that release restored the December 16 dashboard. The Mac service and feed publisher have separate private backups.

The primary publisher supplies an optional [Suno counter](docs/data-contract.md#suno-song-credits) in `activity.json`. Website sharing is controlled on that Mac under **Manage**. The browser reads only the public balance, scope, monthly allowance, observation time and optional monthly reset. The public report excludes billing dates, plan details, total spendable balance when monthly figures are available, downloads and visual credits. The secondary feed carries no Suno information.

## Dashboard redesign published December 16, 2026

The [dashboard](https://www.jimmyweber.com/worklog/) shipped as `worklog-a2f90eff0835` from `1d91e0f`. The publisher verified 30 installed files and 40 public responses. A fresh comparison found no differences between the build and the server. The private recovery tag is `worklog--20261217T043509Z-2feb8c5f`. At that release, the frontend rollback restored the December 13 dashboard. This release left the live feeds and services untouched.

The complete Roboto Mono license ships as HTML. Cloudflare inserts analytics before the closing body tag, which triggered an automatic rollback on the first publish. Public checks now verify the HTML through the end of the supplied body content. The publisher still checks exact file hashes on the server.

## Source mirror published December 13, 2026

The December 13 frontend was `worklog-a27de4c6d93b` from `d02a05a`. Its private recovery tag is `worklog--20261213T180236Z-4ac9df8f`. The Mac service runs `6cb3eb1` with [verified token recovery and duplicate corrections](docs/macos-token-recovery.md#verified-outcome) and the sync-driven publisher from `2a73677`. See [current publishers](#current-publishers) before updating either machine. Earlier dated instructions document retired configurations.

For frontend rollback use the guarded command above. To suspend publication, move the local publisher config outside its directory and restart the same service. Keep the last sanitized feeds in place. Restore the saved service bundle and matching migration files together if required. Preserve new observations and keep the private pre-migration database backup separate. Never republish the old unredacted exports or reactivate the legacy jobs.

## Dashboard published December 12, 2026

The December 12 frontend was `worklog-e900da990eac` from `705ee93`. The guarded publisher verified 16 changed files and 28 HTTP checks. Its private recovery tag is `worklog--20261213T053823Z-513bd507`. Use the frontend rollback command above only for the static assets. It leaves the live feeds, ledger and collectors in place.

The Mac ran `caf2609` with migration 0003 and the corresponding activity publisher. The retained private backup includes the pre-migration ledger, runtime, migration files, launch agents and publisher. For a runtime rollback restore the prior service bundle, migration directory and publisher together, restart the one service and check health. Preserve newer observations and the additive table. Keep the ledger backup for recovery. Windows verification followed on December 13.

[Release checks and measurements](docs/dashboard-build-plan.md#release-record) · [Field definitions](docs/data-contract.md#project-and-allowance-observations) · [Windows verification](docs/dashboard-build-plan.md#december-13-2026)

## Daily tokens published December 12, 2026

Release `worklog-53250620916a` from `907cb2e` updated the HTML, main stylesheet, dashboard script, date ranges, weekly recap and metric explorer. The publisher verified all six installed hashes and 20 public checks with a separate rollback. The Mac activity publisher and schedule stayed unchanged during this release. Both services switched to automatic publication on December 13. [Daily counts and validation](docs/daily-token-validation.md#december-12-integration)

## Mobile layout published November 29, 2026

This release was `worklog-mobile-20261129-01`. This is a separate presentation-only release over the working usage-remaining feature. Phone date controls now occupy one row, with the month picker beside the Overview heading. Totals use three compact columns with readable labels and mini trends. Usage remaining has its own grouped gauge/reset/update block. All 90 heatmap days fit within the phone width; filters and graph/explorer controls have 44-pixel targets. Selected-day counts remain exact, missing tokens remain unavailable, and redundant chart scroll controls disappear when the plot fits. Project names use their own row above separate commit/push counts. Inputs/selects use 16-pixel text. Desktop layout and all data/publishing/app behavior are unchanged.

Validation: workspace tests, typecheck, build and diff checks passed. Local responsive checks covered 320, 390 and 430 px with no page overflow and no clipped totals/date controls; the entire heatmap fit at every phone width. Checked date/filter switching, selected-day inspection, custom form, chart metric selection, and explorer open/collapse with 44-pixel controls. Desktop 1280 px retained side-by-side charts at the same vertical position. Live 390 px confirmed the three-column totals, usage in the first screen, fitted heatmap, selected day, and explorer controls. Three installed hashes, four public URL/content/MIME/hash checks, and canonical/shortcut preview checks passed. These were responsive browser checks, not a physical iOS/Android device run.

Evidence outside Git: `mobile-pass-overview.jpg` and `mobile-pass-charts.jpg` in `/Users/jimmytheghost/Developer/worklog-site-refresh-evidence/`. Only `styles.css`, `metric-explorer.css`, and `index.html` were deployed. Rollback release `worklog-mobile-20261129-01` restores the preceding layout while retaining working usage remaining and all activity data. Exact command and frozen plan are recorded in website operations. No publisher or native app rollback is needed.


## Usage remaining published November 29, 2026

This release was `worklog-usage-20261129-01`. Usage remaining now works on the website, superseding the unavailable-only notes in earlier release records. At verification the official default Codex bucket reported **95% weekly remaining**, resetting December 1 at 4:45 PM Denver time. Only the returned weekly window was shown; no five-hour window was assumed.

The November 29 publisher read the existing local `/api/snapshot` route and projects only observation time and numeric windows (remaining percent, duration, reset time) into optional `activity.json.usageRemaining`. It exports no account identifiers, plan, credits, credentials, or lifetime usage facts. The service, app, collectors, ledger, and additional-device feed remain unchanged. Missing/failed/old account reports do not block activity publishing. Windows at/past reset and reports at least 35 minutes old are unavailable; zero remains zero. The browser revalidates every minute and refreshes the allowance from the feed every five minutes while visible and on tab return. [Projection contract](docs/data-contract.md#public-usage-remaining)

At this release the Mac retained a 15-minute schedule. The December 13 service upgrade retired it. Its script now runs from a durable copy outside Dropbox at `~/.agent-dashboard/website-publisher/publish-activity.py`; refresh this copy deliberately when changing the publisher. Its original LaunchAgent was backed up before the path change. The first scheduled run completed with exit code 0, and both foreground and scheduled published feeds contained the current allowlisted allowance. Website operations records the backup and exact rollback. No service restart or native app change was required.

Validation: workspace tests, typecheck/build, diff checks, Python compilation, and link-preview checks passed. New tests cover exported field allowlisting, unavailable account reads preserving activity publishing, stale/future/expired/malformed data, real zero/full allowances, unknown/ambiguous buckets, and labels from actual window durations. Local and live browser checks verified the 95% gauge and reset time, usage unchanged by date-range selection, retained charts, and 390 px without horizontal overflow. Four installed hashes and five public asset/content checks passed. Evidence: `usage-desktop.jpg` and `usage-mobile.jpg` in the existing outside-Git evidence directory. Messages-client preview rendering was not tested.

Rollback the static frontend through release `worklog-usage-20261129-01`; optional allowance data can remain safely ignored by the previous frontend. For full publisher rollback, restore the retained LaunchAgent configuration as recorded in the website operations log. The app needs no rollback.


## Visual hierarchy correction, November 29, 2026

This release was `worklog-visual-20261129-02`. This supersedes the earlier refresh below following user review: the main graphs must be visible, the heatmap must retain its side-by-side relationship with the activity chart, and repeated text/link lists must not dominate the page.

The compact header and six totals lead directly into the always-visible heatmap and activity chart. Totals have small bar trends (projects and tokens by month; other metrics follow the summary grouping). Unavailable values remain gaps and unavailable totals have no trend. Opening a detailed metric chart leaves both overview graphs visible. Daily/weekly prose cards were removed from the overview. Project rows compare commits and pushes with two colored bars and exact separate counts. Eight projects show initially; Show all, search, and expandable complete commit history preserve access to every recorded project/event. Usage remaining is one compact, honest unavailable line. Native apps and all data collection/storage are unchanged.

Validation: workspace tests, typecheck, production build, and diff checks passed. Local browser checks covered visible side-by-side charts, six mini trends, metric opening/collapse with overview graphs retained, Show all/fewer, search, and 320/390 px without page overflow. Live desktop checks confirmed both charts at the same vertical position, six mini trends, eight collapsed project rows and no expanded commit links; live 390 px and explorer preservation checks passed. Four installed hashes and five public URL/MIME/content/hash checks passed. An initial bare CSS URL returned an older CDN-cached asset; verification passed against the exact versioned URLs used by the page. The original check plan is retained. Link-preview canonical/shortcut checks passed; Messages rendering was not tested.

Screenshot evidence outside Git: `/Users/jimmytheghost/Developer/worklog-site-refresh-evidence/visual-desktop.jpg` and `visual-mobile.jpg`. Production rollback uses the retained `worklog-visual-20261129-02` backup and restores the preceding refresh. To return further to the pre-refresh production frontend, roll back `worklog-refresh-20261129-02` after this release. Exact guarded commands and frozen plans are in the website workspace operations log. The source correction is one separate revertible commit.


## Visual refresh published November 29, 2026

Release `worklog-refresh-20261129-02` shipped at [Worklog](https://www.jimmyweber.com/worklog/). The overview now leads with projects, commits, pushes, tokens, sessions, and subagents. All recorded history is the default; explicit range links still work. The existing skull, three palettes, heatmap, project history, and metric explorer remain. Weekly project highlights from the existing frontend source are included in this static release. More activity trends and Data status expand on demand. Metric trends open outside the collapsed trends section.

Usage remaining is explicitly unavailable on the website. The public feeds exclude account limits, and the card directs readers to the existing app. Token counts stay separate from account limits; daily totals remain unavailable when only monthly tokens are published. Native apps, collectors, service, publishers, ledgers, and live feeds were not changed.

Validation: `pnpm test`, `pnpm typecheck`, `pnpm build`, and `git diff --check` passed. Local browser checks covered 320/390 px and desktop, range switching, unavailable versus zero, project search, palette selection, metric opening/collapse, and the Data status navigation. Live checks verified the overview, token explorer/collapse, and 390 px without page overflow. Eight installed files and 15 public URL/content/MIME/hash assertions passed. The first HTTP check used an incorrect JavaScript MIME expectation; the original plan is retained and verification passed with `text/javascript`. Link-preview checks covered `/worklog/` and `/worklog`; Messages-client rendering was not tested.

The independent source checkout is outside Dropbox at `/Users/jimmytheghost/Developer/worklog-site-refresh`; existing Dropbox work and Git damage were preserved. Desktop and phone screenshots are outside Git at `/Users/jimmytheghost/Developer/worklog-site-refresh-evidence/`.

For production rollback, use the existing website release runner and the retained `worklog-refresh-20261129-02` backup. This restores the complete preceding frontend independently of source rollback. The frozen plan, exact command, and backup location are recorded in the website workspace's `PROJECTS-OPERATIONS.md`. No activity feeds participate in rollback. The source refresh is a single commit and can also be reverted with `git revert`.


## November 18 dashboard history

By November 18, `worklog-today-20261117-01` had replaced `worklog-evening-20261117-01`. That version used a scrolling activity bar chart and three palettes. The December 16 redesign introduced the current [Overview, heatmap and color themes](README.md#website). [November checkpoint](docs/handoff.md#closing-checkpoint)

Worklog counts each top-level Codex session or spawned subagent once per reporting date with observed activity. Range totals sum those daily counts. Historical coverage depends on retained metadata. Commit subjects open their exact GitHub commit when the export includes a URL. [Local API contract](docs/data-contract.md)

## Daily tokens first

With all projects and devices selected, calendar totals use the provider’s dates. All uses the reported lifetime value. Device and project scopes use local evidence. Rolling 24-hour windows require timestamped activity. The daily chart, table and CSV identify their source. Missing Windows days leave local totals partial.

Windows completed its [migration and backfill](docs/dashboard-build-plan.md#december-13-2026). For future checks, compare the ledger, local API, published device feed and combined dashboard for the same closed date. [Daily token data contract](docs/data-contract.md#daily-observed-token-evidence) · [Remaining checks](docs/handoff.md#pending-work)

## Build and publish

The [build](apps/website/build.mjs) and loopback preview share a [static asset list](apps/website/assets.mjs). Rebuilding removes obsolete static files from `apps/website/dist`. Keep private files, draft names and feed snapshots outside that directory. When changing the asset list, check the independent release list in [publish-site.py](apps/website/publish-site.py). Give changed CSS and JavaScript references a new cache version.

Use the [guarded frontend publisher](#current-frontend-publisher) for an approved release. Keep the plan local and verify the deployed assets and browser behavior at desktop and mobile widths. The [enrolled services](#current-publishers) maintain `activity.json` and `codex-devices.json` independently of frontend releases.

To preview the public dashboard locally, run:

```sh
pnpm --filter @agent-dashboard/website preview
```

Open [Worklog on localhost](http://127.0.0.1:4177/worklog/). The preview builds the public frontend, serves it on loopback, and fetches both published feeds from JimmyWeber.com on demand. A visible preview tab checks for new reports every minute and reloads when either feed changes. For offline testing, run `node apps/website/preview.mjs --feed-dir /path/to/fixtures` after building. Use synthetic schema-version-1 feeds in that directory.

The feeds include public repository names, public commit subjects and links, aggregate counts and event times. Private repositories use opaque labels with generic events and no commit links. The [approved alias list](apps/website/src/project-names.js) ships as public JavaScript. Public account figures include token totals, daily counts, peak, streaks and allowance windows. Keep identifiers, pairing details, draft names, local exports, databases and SSH configuration out of Git. [Public activity contract](docs/data-contract.md#public-activity-feeds)

## Date range picker

The summary header offers Today, 7 days, 30 days, All, recorded months and inclusive custom dates. Preserve links with `range`, `start`/`end` or `month`. The heatmap has an independent 90 or 365 day window. A `day` parameter selects one calendar day in Work history while preserving the dashboard range. The detailed explorer also offers Last 24 hours.

## Metric explorer

**Explore** opens below the heatmap for the selected range. A single visible metric opens directly. Otherwise the explorer starts with commits. Choose another metric from the dropdown. Collapse or Escape returns focus to **Explore**. Curves break at unavailable intervals.

Controls include a rolling 30-day preset, 3/6/12-calendar-month presets, all history, custom dates, daily/weekly/monthly grouping, chart/table views, area fill, points, and aggregate CSV download. The 30D preset includes the latest reported date and the previous 29 calendar days; longer month presets include the latest recorded month through its latest published day. Hover/touch, click-to-pin, arrow keys, and previous/next buttons inspect intervals. Range stats show observed total, average per observed interval, peak, and coverage. Project totals count distinct repositories across the range. Missing intervals remain gaps, observed zero stays zero, and intervals mixing known and unavailable days are partial. Push and Codex observations retain the existing feed coverage limits and Data status.

The explorer uses daily token observations where available. Monthly-only feeds support a legacy monthly view. A measurement from one device remains partial if an expected device has no daily report. CSV exports include the selected aggregate and its coverage.

Validated locally with the published feed snapshot: all six totals matched, chart/table and export worked, empty/reversed custom dates remained recoverable, period changes and collapse preserved the overview, and keyboard/touch inspection worked. Responsive checks covered 320, 390, and 1440 px and the three existing palettes. Model tests cover missing/zero/partial values, distinct projects, Monday-based weeks, and monthly tokens. Published in `worklog-evening-20261117-01`; all three new assets are included in the release.

## Today

Today is the Denver calendar day. Last 24 hours selects the latest shared interval among fresh publishers. Four aligned windows per device allow independent publishing schedules. The interval uses exact instants, including through timezone transitions. Git events need timestamps to qualify. Updated collectors report observed token increases within the window. Missing devices leave combined observations partial. Only the rolling export includes exact window boundaries.

Both MacBook Pro and Windows PC services and publishers have been updated to emit the optional `rolling24Hours` projection and Git timestamps. Existing feeds and clients remain schema-version-1 compatible. `today-range.js` is included in release `worklog-today-20261117-01`. No native UI, ledger, startup, or account-limit data changed.

## Session-end operating state — November 17, 2026

The Windows desktop was intentionally shut down after the releases and Today reporting rollout were verified. The hosted website and retained records remained available independently; offline reports may become stale and Today must qualify partial or unavailable coverage rather than invent zeros. No wake-up or overnight monitoring was requested. The local preview server was stopped, and no frontend publication remained pending.

At the November 18 closing check, Windows had resumed with its existing single service, successful scheduled publisher, durable checkout, local Git metadata, ledger, package, startup setting, and publisher identity. The current Mac freshness follow-up is recorded below. [Session handoff](docs/handoff.md#session-close--november-17-2026)

## Current publishers

The MacBook Pro is the primary publisher. The December 13 upgrade retired its separate publish LaunchAgent. Windows completed the [publisher upgrade](#windows-publisher-registration) the same day and remains secondary `windows-pc`. Its legacy task is disabled; two independent service refreshes automatically advanced device and paired account readings while Mac observation fields stayed unchanged. Confirm current per-source times in [Data status](https://www.jimmyweber.com/worklog/#sync-title). [Windows verification and gaps](docs/dashboard-build-plan.md#release-record)

Each enrolled machine runs one service at `127.0.0.1:4317` with its own default ledger and the same reporting timezone. Install the current `apps/website/publish-activity.py` and a private `config.json` in `~/.agent-dashboard/website-publisher/`. The JSON object takes `host` (an existing noninteractive SSH alias with a verified host key) and `directory` (absolute remote web directory). Add `device` only on additional computers. Use a unique stable slug. Keep authentication local. Restart the existing service to load changes. On the primary Mac use `launchctl kickstart -k "gui/$(id -u)/com.jimmyweber.worklog-service"`.

Successful and partial sync events trigger one coalesced publisher with two bounded retries. A later sync retries missed work. SSH exchanges hashes and missing blocks under a remote lock. The host installs validated files atomically and rejects older reports. The browser revalidates both feeds each visible minute, on return and on reconnect. It keeps the last verified data if a refresh fails.

The primary establishes a private comparison digest in `~/.worklog-account-binding` outside the web root with mode `0600`. A secondary can advance shared account figures only with a matching signed-in personal account and a newer observation. Check the account time separately from Mac collection times. Only the primary contributes allowance history. No device can refresh another device’s local session data.

The host serves `codex-devices.json` through a relative link to `codex-devices-v2.json`. This blocks the old uploader from restoring private Git details. Keep the link in place. On a new host verify link support before enabling `--guard-legacy-devices` with the primary publisher. Use `--unguard-legacy-devices` only if all legacy writers are disabled and a regular sanitized file is required for rollback.

## Windows publisher registration

Follow the [Windows migration checks](apps/windows/README.md#website-publishing) with the upgraded service running. From that checkout use the existing verified SSH alias and device slug.

```powershell
powershell -ExecutionPolicy Bypass -File apps/windows/scripts/register-website-publisher.ps1 `
  -SshAlias SSH_ALIAS -WebDirectory ABSOLUTE_WEB_DIRECTORY -Device windows-pc
```

Registration tests the initial upload, installs the publisher and disables the matching legacy task if present. Restart the service and verify a subsequent sync reaches the site.

## Mac mini enrollment

No Mini is enrolled. If added, use the [macOS build](README.md#macos), its own GitHub and Codex logins and ledger, Denver reporting time and the same service configuration above. First test `/usr/bin/python3 apps/website/publish-activity.py SSH_ALIAS ABSOLUTE_WEB_DIRECTORY --device mac-mini`. Then install the publisher with `device` set to `mac-mini` and restart that service. Verify the new device row, shared Git deduplication and independent collection times. No extra LaunchAgent is needed.

## Release history

Release `worklog-today-20261117-01` published source `14c7eb9` on November 17, 2026. Today appears before 7 days and shows all six metrics for the same reported 24-hour interval across devices. Git timestamp filtering, rolling Codex projections, report freshness, exact-window CSV metadata, and range/explorer synchronization are covered by 173 passing workspace tests, type checking, and builds. Six installed hashes and 22 public content/MIME/checksum assertions passed. Live browser checks verified Today ordering and URL persistence, all six totals, token-window table labeling, switching to 7 days and back, and 320/390/1440-pixel layouts. Synthetic local checks covered midnight, missing sources, observed zero, and stale reporting. Both native reporting services and publishers were updated separately while preserving one service and ledger per machine. The static release did not upload either activity feed or change native UI/startup behavior. The previous evening release and portfolio remain intact.

Release `worklog-evening-20261117-01` published dashboard source `c1f2112` on November 17, 2026. It added the date picker, metric explorer, shared series/CSV model, and persistent scrollbar modules; it replaced the main script, stylesheet, and HTML. The final approved canvas/accent scrollbar styling is included, with no custom heatmap scrollbar. Eight installed hashes and 23 public HTTP content/MIME/checksum assertions passed. Live browser checks covered all six metrics, 30D, custom/reversed ranges, chart/table/CSV, keyboard inspection and collapse, All/Both heatmap filters, scrolling, and 320/390/1440-pixel layouts with all palettes. Canonical and browser/crawler preview-image checks passed for dashboard aliases and the existing portfolio. The activity feeds, native apps, shared website code, and sitemap were outside this static release. The website operations record retains the backup and guarded rollback.

Release `worklog-all-activity-20261117-01` added `heatmap-metrics.js` and updated `activity.js` and `index.html`. All is the page-load default and sums observed commits, pushes, agents, and subagents; Both combines commits and pushes. Aggregate tests distinguish complete, partial, zero, and unavailable activity. Local browser checks covered 320 px; live checks covered 390 and 1440 px, the default selection after reload, Both totals, and unchanged selected-day details. Installed hashes, public script/image hashes, HTML markers, and link-preview metadata checks passed. Public HTML is checked by content because Cloudflare injects analytics markup; its installed checksum matches the frozen payload. The original checksum assertion and revised verification plan are retained in the website release record.

Release `worklog-multi-device-20261116-01` installed `activity.js` and `index.html` with a production backup through the website release workflow. Desktop and mobile checks verified that the live heatmap and monthly token total include the Windows PC alongside the MacBook Pro. The primary and device data files are managed by their publishers and are outside this code release.

Release `worklog-shared-github-20261116-01` added `github-history.js` and updated `activity.js` and `index.html`. Desktop and mobile checks verified the merged commit links and push totals, including the Windows ledger’s nine November 10–11 commits that were missing from the MacBook Pro feed.

Release `worklog-sync-status-20261116-02` installed the Sync status table. Browser checks verified live source timestamps, and fixture checks covered current, stale, and unavailable reports down to a 320-pixel viewport.

Release `worklog-frontend-20261116-01` updated the dashboard layout, charts, and navigation. The charts sit side by side on wide screens and stack on narrow screens. The date controls scroll within each chart, and the heatmap keeps weekday labels visible while scrolling. History and Sync status are reachable from the top navigation. Local and live Chromium checks covered 320–1440 px, month URLs, metric changes, keyboard navigation, project search, commit links, and an unavailable feed. Release `worklog-frontend-20261116-02` corrected the social preview image description. Both releases deployed only static frontend files.

Release `worklog-palettes-20261116-01` added the palette controls and five higher-contrast heatmap tones. Local and live browser checks verified palette changes, persistence, zero and unavailable days, and keyboard and touch controls at 320–1440 px. Git tag `worklog-frontend-green-20261116` identifies the previous frontend.

Release `worklog-header-mark-20261116-01` added the JimmyWeber.com skull-and-crossbones to the Worklog home link. The build packages the site's [canonical skull artwork](https://www.jimmyweber.com/assets/img/brands/JimmyTheGhost-Skull.svg), which matches the shape used by Tipoff's home link. Local and live browser checks verified the mark in all three palettes at 320–1440 px.

The site was first published in release `worklog-dashboard-20261115-01`. Release `worklog-heatmap-20261115-01` added the heatmap and clickable commit subjects. The existing [Worklog portfolio page](https://www.jimmyweber.com/pages/projects/worklog/) links to the dashboard, and the dashboard appears in the XML sitemap. Releases back up site files separately from the live activity feed.

## Rollback

The current production frontend is release `worklog-today-20261117-01`. Its guarded rollback restores `worklog-evening-20261117-01`; rolling back the evening release next restores `worklog-all-activity-20261117-01`. Older frontends ignore the optional rolling-window feed fields, so a frontend rollback does not require removing those fields or changing the reporting services. Keep the machine publishers, live feeds, native packages, startup settings, and ledgers in place during a static rollback.

Earlier checkpoints include `worklog-header-mark-20261116-01` (source `37a3bbc`) and `worklog-palettes-20261116-01`. To return to an older design, use the website's guarded release runner in reverse release order, reviewing each frozen plan and backup. Once newer releases have been unwound, rolling back the header-mark release restores the palette design without the skull; rolling back the palette release restores the single-green design. The website workspace's `PROJECTS-OPERATIONS.md` records the plans, server backups, and commands. [Single-green source checkpoint](https://github.com/jimmytheghost/worklog/tree/worklog-frontend-green-20261116)

## Link preview

The dashboard serves its own [1200 × 630 JPEG](https://www.jimmyweber.com/worklog/preview-v3.jpg) from [the static source](apps/website/src/preview-v3.jpg). It matches the December 19 [portfolio share image](https://www.jimmyweber.com/assets/img/projects/worklog/preview-v3.jpg) byte for byte. The old `preview.png` remains available for existing links. For future replacements, version the filename and update the Open Graph and Twitter tags, build and publish lists, and preview test together.

Browser, Facebook and Twitter user agents verified the initial HTML for `/worklog` and `/worklog/` on both hosts. All variants identified the canonical [www dashboard](https://www.jimmyweber.com/worklog/) and the same image, alt text, JPEG type and dimensions. Each client retrieved the original bytes. Chromium loaded the activity chart at 390 and 1440 px. Messages rendering was not tested.

## Portfolio page refresh

The [Worklog project page](https://www.jimmyweber.com/pages/projects/worklog/) was refreshed December 19, 2026. It includes seven screenshots of the public dashboard, a Mac menu bar capture using sample data, new gallery artwork and a [1200 × 630 share image](https://www.jimmyweber.com/assets/img/projects/worklog/preview-v3.jpg). All 28 release checks passed. The portfolio release left the [dashboard](https://www.jimmyweber.com/worklog/), feeds and native apps unchanged. Maintain the case study through the portfolio site. The November copy and artwork in this repository are historical.

### November 17, 2026

The [Worklog project page](https://www.jimmyweber.com/pages/projects/worklog/) was updated November 17, 2026 with public-dashboard information, real overview/history screenshots, and a new green banner and social preview. Release `worklog-portfolio-20261117-01` passed live content, asset, metadata, and responsive checks. [Artwork provenance, page content, and verification](docs/portfolio-refresh.md).
