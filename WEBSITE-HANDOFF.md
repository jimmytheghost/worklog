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

## Daily tokens published December 12, 2026

Release `worklog-53250620916a` from `907cb2e` updated the HTML, main stylesheet, dashboard script, date ranges, weekly recap and metric explorer. The publisher verified all six installed hashes and 20 public checks with a separate rollback. The Mac activity publisher and schedule are unchanged. Windows still needs its service and publisher checked for daily reporting. [Daily counts and validation](docs/daily-token-validation.md#december-12-integration)

## Mobile layout published November 29, 2026

Current production is `worklog-mobile-20261129-01`. This is a separate presentation-only release over the working usage-remaining feature. Phone date controls now occupy one row, with the month picker beside the Overview heading. Totals use three compact columns with readable labels and mini trends. Usage remaining has its own grouped gauge/reset/update block. All 90 heatmap days fit within the phone width; filters and graph/explorer controls have 44-pixel targets. Selected-day counts remain exact, missing tokens remain unavailable, and redundant chart scroll controls disappear when the plot fits. Project names use their own row above separate commit/push counts. Inputs/selects use 16-pixel text. Desktop layout and all data/publishing/app behavior are unchanged.

Validation: workspace tests, typecheck, build and diff checks passed. Local responsive checks covered 320, 390 and 430 px with no page overflow and no clipped totals/date controls; the entire heatmap fit at every phone width. Checked date/filter switching, selected-day inspection, custom form, chart metric selection, and explorer open/collapse with 44-pixel controls. Desktop 1280 px retained side-by-side charts at the same vertical position. Live 390 px confirmed the three-column totals, usage in the first screen, fitted heatmap, selected day, and explorer controls. Three installed hashes, four public URL/content/MIME/hash checks, and canonical/shortcut preview checks passed. These were responsive browser checks, not a physical iOS/Android device run.

Evidence outside Git: `mobile-pass-overview.jpg` and `mobile-pass-charts.jpg` in `/Users/jimmytheghost/Developer/worklog-site-refresh-evidence/`. Only `styles.css`, `metric-explorer.css`, and `index.html` were deployed. Rollback release `worklog-mobile-20261129-01` restores the preceding layout while retaining working usage remaining and all activity data. Exact command and frozen plan are recorded in website operations. No publisher or native app rollback is needed.


## Usage remaining published November 29, 2026

Current production is `worklog-usage-20261129-01`. Usage remaining now works on the website, superseding the unavailable-only notes in earlier release records. At verification the official default Codex bucket reported **95% weekly remaining**, resetting December 1 at 4:45 PM Denver time. Only the returned weekly window was shown; no five-hour window was assumed.

The primary publisher now reads the existing local `/api/snapshot` route and projects only observation time and numeric windows (remaining percent, duration, reset time) into optional `activity.json.usageRemaining`. It exports no account identifiers, plan, credits, credentials, or lifetime usage facts. The service, app, collectors, ledger, and additional-device feed remain unchanged. Missing/failed/old account reports do not block activity publishing. Windows at/past reset and reports at least 35 minutes old are unavailable; zero remains zero. The browser revalidates every minute and refreshes the allowance from the feed every five minutes while visible and on tab return. [Projection contract](docs/data-contract.md#public-usage-remaining)

The existing Mac publisher label/schedule is retained (15 minutes). Its script now runs from a durable copy outside Dropbox at `~/.agent-dashboard/website-publisher/publish-activity.py`; refresh this copy deliberately when changing the publisher. Its original LaunchAgent was backed up before the path change. The first scheduled run completed with exit code 0, and both foreground and scheduled published feeds contained the current allowlisted allowance. Website operations records the backup and exact rollback. No service restart or native app change was required.

Validation: workspace tests, typecheck/build, diff checks, Python compilation, and link-preview checks passed. New tests cover exported field allowlisting, unavailable account reads preserving activity publishing, stale/future/expired/malformed data, real zero/full allowances, unknown/ambiguous buckets, and labels from actual window durations. Local and live browser checks verified the 95% gauge and reset time, usage unchanged by date-range selection, retained charts, and 390 px without horizontal overflow. Four installed hashes and five public asset/content checks passed. Evidence: `usage-desktop.jpg` and `usage-mobile.jpg` in the existing outside-Git evidence directory. Messages-client preview rendering was not tested.

Rollback the static frontend through release `worklog-usage-20261129-01`; optional allowance data can remain safely ignored by the previous frontend. For full publisher rollback, restore the retained LaunchAgent configuration as recorded in the website operations log. The app needs no rollback.


## Visual hierarchy correction, November 29, 2026

Current production is `worklog-visual-20261129-02`. This supersedes the earlier refresh below following user review: the main graphs must be visible, the heatmap must retain its side-by-side relationship with the activity chart, and repeated text/link lists must not dominate the page.

The compact header and six totals lead directly into the always-visible heatmap and activity chart. Totals have small bar trends (projects and tokens by month; other metrics follow the summary grouping). Unavailable values remain gaps and unavailable totals have no trend. Opening a detailed metric chart leaves both overview graphs visible. Daily/weekly prose cards were removed from the overview. Project rows compare commits and pushes with two colored bars and exact separate counts. Eight projects show initially; Show all, search, and expandable complete commit history preserve access to every recorded project/event. Usage remaining is one compact, honest unavailable line. Native apps and all data collection/storage are unchanged.

Validation: workspace tests, typecheck, production build, and diff checks passed. Local browser checks covered visible side-by-side charts, six mini trends, metric opening/collapse with overview graphs retained, Show all/fewer, search, and 320/390 px without page overflow. Live desktop checks confirmed both charts at the same vertical position, six mini trends, eight collapsed project rows and no expanded commit links; live 390 px and explorer preservation checks passed. Four installed hashes and five public URL/MIME/content/hash checks passed. An initial bare CSS URL returned an older CDN-cached asset; verification passed against the exact versioned URLs used by the page. The original check plan is retained. Link-preview canonical/shortcut checks passed; Messages rendering was not tested.

Screenshot evidence outside Git: `/Users/jimmytheghost/Developer/worklog-site-refresh-evidence/visual-desktop.jpg` and `visual-mobile.jpg`. Production rollback uses the retained `worklog-visual-20261129-02` backup and restores the preceding refresh. To return further to the pre-refresh production frontend, roll back `worklog-refresh-20261129-02` after this release. Exact guarded commands and frozen plans are in the website workspace operations log. The source correction is one separate revertible commit.


## Visual refresh published November 29, 2026

Release `worklog-refresh-20261129-02` is live at [Worklog](https://www.jimmyweber.com/worklog/). The overview now leads with projects, commits, pushes, tokens, sessions, and subagents. All recorded history is the default; explicit range links still work. The existing skull, three palettes, heatmap, project history, and metric explorer remain. Weekly project highlights from the existing frontend source are included in this static release. More activity trends and Data status expand on demand. Metric trends open outside the collapsed trends section.

Usage remaining is explicitly unavailable on the website. The public feeds exclude account limits, and the card directs readers to the existing app. Token counts stay separate from account limits; daily totals remain unavailable when only monthly tokens are published. Native apps, collectors, service, publishers, ledgers, and live feeds were not changed.

Validation: `pnpm test`, `pnpm typecheck`, `pnpm build`, and `git diff --check` passed. Local browser checks covered 320/390 px and desktop, range switching, unavailable versus zero, project search, palette selection, metric opening/collapse, and the Data status navigation. Live checks verified the overview, token explorer/collapse, and 390 px without page overflow. Eight installed files and 15 public URL/content/MIME/hash assertions passed. The first HTTP check used an incorrect JavaScript MIME expectation; the original plan is retained and verification passed with `text/javascript`. Link-preview checks covered `/worklog/` and `/worklog`; Messages-client rendering was not tested.

The independent source checkout is outside Dropbox at `/Users/jimmytheghost/Developer/worklog-site-refresh`; existing Dropbox work and Git damage were preserved. Desktop and phone screenshots are outside Git at `/Users/jimmytheghost/Developer/worklog-site-refresh-evidence/`.

For production rollback, use the existing website release runner and the retained `worklog-refresh-20261129-02` backup. This restores the complete preceding frontend independently of source rollback. The frozen plan, exact command, and backup location are recorded in the website workspace's `PROJECTS-OPERATIONS.md`. No activity feeds participate in rollback. The source refresh is a single commit and can also be reverted with `git revert`.


Session close 2026-11-18: production is `worklog-today-20261117-01`, following `worklog-evening-20261117-01`. The portfolio refresh is also live. No static release is pending for these features. [Runtime and remaining work](docs/handoff.md#closing-checkpoint)

The MacBook Pro and Windows PC publish to the [live Worklog dashboard](https://www.jimmyweber.com/worklog/). The top navigation links to **History** and **Sync status**. The 90-day heatmap uses the latest published date, while the activity chart follows the selected period. The default All filter sums available commits, pushes, agents, and subagents. Both combines commits and pushes; the four individual filters remain available. All labels partially observed totals as partial, and selected-day details keep unavailable counts distinct from zero. Select a date to see all four counts. Hatching marks unavailable days for the selected heatmap metric. Searchable project history includes direct GitHub commit links where available.

The frontend has persistent horizontal scroll controls to the activity bar chart with square canvas-colored buttons and accent-colored arrows, a canvas-colored proportional thumb with an accent grip, and a checkerboard track. The heatmap keeps its ordinary horizontal scrolling without custom controls. The controls support dragging, arrow/page keys, Home/End, and ordinary chart scrolling. They stay visible when all dates fit, with scrolling disabled. Native overlay scrollbars are hidden only after the custom controls initialize. Desktop and 320-pixel browser checks verified dragging, keyboard/button scrolling, chart metric/range changes, and the disabled state when dates fit. Published in `worklog-evening-20261117-01`.

The header squares switch between green, neon blue, and grey. Green is the default, and the browser remembers the selected palette when storage is available. Each palette has a zero tone and four activity tones scaled to the highest observed day for the selected metric.

Worklog counts each top-level Codex session or spawned subagent once per reporting date with observed activity. Range totals sum those daily counts. Historical coverage depends on retained metadata. Commit subjects open their exact GitHub commit when the export includes a URL. [Local API contract](docs/data-contract.md)

## Daily tokens first

The daily view uses per-device `tokenDays`. Select a heatmap date or use the previous day, Today and next day controls. Expand the week for a Monday-based subtotal through the last elapsed day. The overview, trend, explorer and CSV use the same daily data. When Windows supplies only monthly totals, its figures are excluded from daily sums and the combined counts remain partial. The last 24 hours and official usage remaining have separate sources and time boundaries.

For Windows, update both the service and activity publisher in the retained runtime checkout when the machine is available. Check the ledger, local API, published device feed and combined dashboard for the same closed date. [Daily token data contract](docs/data-contract.md#daily-observed-token-evidence) · [Project handoff](docs/handoff.md#next-session-priority)

## Build and publish

1. Run `pnpm --filter @agent-dashboard/website build`. Publish only `index.html`, `styles.css`, `activity.js`, `week-recap.js`, `plot-scrollbar.js`, `date-ranges.js`, `today-range.js`, `github-history.js`, `heatmap-metrics.js`, `metric-explorer.js`, `metric-series.js`, `metric-explorer.css`, `jimmyweber-skull.svg`, and `preview.png` from `apps/website/dist` to the site's `/worklog/` directory.
2. Run the local Worklog service and allow its GitHub and Codex syncs to finish. The loopback endpoint `GET /api/website` produces the public data feed.
3. The primary publisher runs `python3 apps/website/publish-activity.py SSH_ALIAS ABSOLUTE_WEB_DIRECTORY`. An additional device passes `--device DEVICE-SLUG`. The static frontend reads `activity.json` and `codex-devices.json` alongside `index.html`.

Use the site's existing explicit-file release workflow and retain the production backup. Give changed CSS and JavaScript asset references a new cache version. Verify the deployed assets and browser behavior at desktop and mobile widths. The live JSON feeds are owned by the machine publishers. Keep both out of static releases and Git.

To preview the public dashboard locally, run:

```sh
pnpm --filter @agent-dashboard/website preview
```

Open [Worklog on localhost](http://127.0.0.1:4177/worklog/). The preview builds the public frontend, serves it on loopback, and fetches both published feeds from JimmyWeber.com on demand. A visible preview tab checks for new reports every minute and reloads when either feed changes. For offline testing, serve the built files under `/worklog/` with schema-version-1 fixture feeds alongside them. Keep fixtures outside the static release file list.

The data export carries repository names, commit subjects, and GitHub commit links, including activity from private repositories, and aggregate counts. GitHub handles repository access when visitors follow a commit link. The export excludes Codex session identifiers and account identifiers, commit bodies, and credentials. The primary publisher adds only the optional allowlisted usage-remaining windows documented above. Keep the export, database, and SSH config out of Git. The host serves static files and Worklog's collectors run locally.

## Date range picker

The summary header offers 7/30/90-day, This year, All, individual month, and custom inclusive date ranges. Presets end on the latest published date, using reporting calendar dates. Apply range validates both dates and updates totals, daily or monthly chart, project history, and the metric explorer. The 90-day heatmap remains anchored to the latest report. Links preserve ranges with `range`, `start`/`end`, or the existing `month` query parameter. Monthly tokens are unavailable for ranges that cut through a reporting month; they are never prorated. Publish `date-ranges.js` along with the updated assets. Validation passed: workspace tests, type checking, production builds, and browser checks at desktop, 390 px, and 320 px. Browser checks covered a cross-month custom range, reversed-date recovery, range URLs, filtered totals and projects, explorer synchronization, and no page overflow.

## Metric explorer

Each activity total opens an animated line-chart explorer with rounded controls and smooth curves through the observed points. Curves stay within adjacent values and break at unavailable intervals. The explorer appears in place of the heatmap and bar chart. Collapse or Escape restores the mounted overview and returns focus to the selected metric. The explorer follows the selected summary date range when that period changes; otherwise it starts with all recorded history grouped by month.

Controls include a rolling 30-day preset, 3/6/12-calendar-month presets, all history, custom dates, daily/weekly/monthly grouping, chart/table views, area fill, points, and aggregate CSV download. The 30D preset includes the latest reported date and the previous 29 calendar days; longer month presets include the latest recorded month through its latest published day. Hover/touch, click-to-pin, arrow keys, and previous/next buttons inspect intervals. Range stats show observed total, average per observed interval, peak, and coverage. Project totals count distinct repositories across the range. Missing intervals remain gaps, observed zero stays zero, and intervals mixing known and unavailable days are partial. Push and Codex observations retain the existing feed coverage limits and Sync status.

Outside Today, tokens remain monthly only. In the 30D view, monthly observations appear at their reporting dates and retain their full-month values; the stats explicitly say Published month totals, since an exact 30-day token subtotal is unavailable. Custom ranges expand to whole published months, with the current month ending at the latest report. The explorer consumes the existing public feeds and adds no collector, storage, or account-limit data. CSV contains only dates, the selected aggregate, and its coverage label.

Validated locally with the published feed snapshot: all six totals matched, chart/table and export worked, empty/reversed custom dates remained recoverable, period changes and collapse preserved the overview, and keyboard/touch inspection worked. Responsive checks covered 320, 390, and 1440 px and the three existing palettes. Model tests cover missing/zero/partial values, distinct projects, Monday-based weeks, and monthly tokens. Published in `worklog-evening-20261117-01`; all three new assets are included in the release.

## Today

Today appears before 7 days and selects one exact, half-open 24-hour window shared by reporting devices. Each machine exports four aggregate snapshots ending at aligned UTC quarter hours, so independently scheduled publishers can use the latest common window. The caption shows its actual reporting times; the window is 24 elapsed hours across daylight-saving changes. The 90-day heatmap remains fixed.

Git events are filtered by their exported `occurredAt` instant before totals and project history are built. Shared events still deduplicate across devices, preserving a timestamp when one source is older. Codex agents/subagents and observed token counters come from that same window. Tokens retain the existing local-counter semantics: sessions started within the window, with trustworthy usage snapshots inside it. No sessions or account identifiers are exported. A missing or stale device report never substitutes an entire calendar day or a monthly token value. Known subtotals are qualified as partial; entirely unavailable metrics stay unavailable. The Today explorer and CSV use the same window, with UTC boundaries included in CSV.

Both MacBook Pro and Windows PC services and publishers have been updated to emit the optional `rolling24Hours` projection and Git timestamps. Existing feeds and clients remain schema-version-1 compatible. `today-range.js` is included in release `worklog-today-20261117-01`. No native UI, ledger, startup, or account-limit data changed.

## Session-end operating state — November 17, 2026

The Windows desktop was intentionally shut down after the releases and Today reporting rollout were verified. The hosted website and retained records remained available independently; offline reports may become stale and Today must qualify partial or unavailable coverage rather than invent zeros. No wake-up or overnight monitoring was requested. The local preview server was stopped, and no frontend publication remained pending.

At the November 18 closing check, Windows had resumed with its existing single service, successful scheduled publisher, durable checkout, local Git metadata, ledger, package, startup setting, and publisher identity. The current Mac freshness follow-up is recorded below. [Session handoff](docs/handoff.md#session-close--november-17-2026)

## Current publishers

- **MacBook Pro, primary.** `com.jimmyweber.worklog-service` starts the service at login. `com.jimmyweber.worklog-publish` writes `activity.json` every 15 minutes while the service is reachable. To restart the service after building, run `launchctl kickstart -k "gui/$(id -u)/com.jimmyweber.worklog-service"`. To stop publishing, unload `com.jimmyweber.worklog-publish` with `launchctl bootout` and move its plist out of `~/Library/LaunchAgents/`.
- **Windows PC, `windows-pc`.** Worklog starts at Windows sign-in. The current-user Task Scheduler job `Worklog Website Publisher (windows-pc)` runs at sign-in and every five minutes while signed in. Its script and working directory use `%LOCALAPPDATA%\WorklogPreviews\windows-all-source-20261117`, the same durable checkout as the running Windows service, built at `fc347c3`. It writes that device's entry in `codex-devices.json`. To confirm the scheduler run, use `Get-ScheduledTaskInfo -TaskName 'Worklog Website Publisher (windows-pc)'` and check `LastTaskResult` is `0`. Then confirm the corresponding source times on the site after the local collectors and publisher have both run. [Windows rollout and recovery record](apps/windows/README.md#rolling-24-hour-publisher-update-on-november-17-2026)

At the November 17 Today release verification, both machines supplied four aligned 24-hour observations and timestamped Git events. Windows was the only additional device in the live feed. Reports continue to change independently of static releases; refer to the table for current operating status. [Live Sync status](https://www.jimmyweber.com/worklog/#sync-title)

The closing read-only check on November 18 at 08:09 Denver found a healthy Windows service and successful scheduled publisher. The primary feed was last generated at 05:20 Denver and Windows at 08:06, leaving no exact overlap between their four-window sets. Check the Mac primary service and publisher from that machine next session; retain freshness and unavailable/partial reporting until matching reports resume. This is a reporting-state issue, not an unpublished frontend change.

Keep one primary publisher for `activity.json`. Give each additional machine a unique, stable slug and the same reporting timezone (`America/Denver` for this site). Offline machines retain their last published data. The dashboard adds daily agents, subagents and observed token subtotals across recording devices. Keep Codex session stores and SQLite ledgers local to each machine so copied records cannot count twice.

The Sync status table shows each machine’s last successful GitHub commit, GitHub push, and Codex reports in the reporting timezone. Each source becomes stale at 35 minutes, allowing time for the regular collection and publishing intervals. Sources without a usable timestamp show Unavailable. The site evaluates freshness each time the dashboard loads.

GitHub history combines the published ledgers. Commits count once per repository and SHA. Identified pushes count once per GitHub repository activity ID, preserving distinct pushes on the same day. The publisher hashes repository and push IDs from the existing local monthly history API before upload. For older push records without a matching ID, the dashboard preserves the largest reported count per repository and day as a lower bound. GitHub push history remains partial.

## Windows publisher registration

On Windows, enable **Start with Windows** from the tray settings, then run this from the checkout with Python 3.8+ and an existing noninteractive SSH alias with a verified host key:

```powershell
powershell -ExecutionPolicy Bypass -File apps/windows/scripts/register-website-publisher.ps1 `
  -SshAlias SSH_ALIAS -WebDirectory ABSOLUTE_WEB_DIRECTORY -Device windows-pc
```

Registration verifies an initial upload before creating the scheduled task. Reuse the same slug when updating a machine's publisher.

## Mac mini enrollment

The Mac mini had no feed at the session close. When it is ready:

1. Set up the [macOS source build](README.md#macos) on the Mini. Authenticate GitHub and Codex for that user, use `America/Denver`, and start one local Worklog service. Enable the packaged app's login item or use the existing macOS service launch-agent pattern. Check `http://127.0.0.1:4317/health` and let local GitHub and Codex collection finish. Local Codex reporting requires observed activity on that device.
2. Configure Python 3.8+ and the existing noninteractive SSH connection with a verified host key. From the checkout, run `python3 apps/website/publish-activity.py SSH_ALIAS ABSOLUTE_WEB_DIRECTORY --device mac-mini` using the site's configured alias and directory. Keep credentials and machine-specific connection settings in local configuration.
3. Add a per-user LaunchAgent in `~/Library/LaunchAgents/` with a distinct label such as `com.jimmyweber.worklog-publish-mac-mini`, `RunAtLoad` enabled, and `StartInterval` set to 900 seconds. Its `ProgramArguments` should contain the absolute Python path, absolute path to `publish-activity.py`, SSH alias, absolute remote web directory, `--device`, and `mac-mini` as separate entries. Validate the plist with `plutil -lint` and load it with `launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.jimmyweber.worklog-publish-mac-mini.plist"` if using that label.
4. Open [Sync status](https://www.jimmyweber.com/worklog/#sync-title) and verify the **Mac mini** row alongside the MacBook Pro and Windows PC. After the next scheduled run, reload the site and confirm the Mini's report times advance. Check that a commit visible on two devices appears once in History.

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

`preview.png` is the existing portfolio Worklog banner center-cropped and resized with Lanczos to 1200 × 630. The initial HTML supplies the canonical URL and Open Graph and Twitter image metadata. Browser and Facebook crawler checks verified `/worklog` and `/worklog/`, the preview image MIME type and dimensions, and the release check verified its checksum. Messages rendering was outside these checks.

## Portfolio page refresh

The [Worklog project page](https://www.jimmyweber.com/pages/projects/worklog/) was updated November 17, 2026 with public-dashboard information, real overview/history screenshots, and a new green banner and social preview. Release `worklog-portfolio-20261117-01` passed live content, asset, metadata, and responsive checks. [Artwork provenance, page content, and verification](docs/portfolio-refresh.md).
