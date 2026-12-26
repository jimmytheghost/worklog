# Worklog dashboard build plan

**December 25, 2026 · GitHub history reconciled on Mac and the website, Windows upgrade pending**

The [README](../README.md#website) covers shipped behavior. See the [release record](#release-record) for live checks and remaining evidence gaps.

## Mirror the source

**Implementation plan · December 13, 2026.** Worklog should read the best available source for each statistic, reflect its corrections and tell the reader how current it is. Keep the menu bar and tray quick to open. Use the same definitions on the website, with full history available on demand.

**First deliverable.** Make the account total and daily chart agree with Codex. A visitor should see the same lifetime figure as in the app, the last date Codex supplied and any more recent local activity separately. This requires no new database. The collector already reads daily account buckets into the latest account snapshot. The website now reads those buckets from the primary feed.

### Release plan and owners

**Offline decision.** Keep Codex and GitHub credentials on enrolled computers. While both are off, serve the last verified publication and compute its age in the visitor’s browser. Do not create a scheduled task, run a public sign-in service or copy credentials to the host. A machine that comes back online refreshes its own sources. It cannot recover the other machine’s local observations.

| Order | Owner | Deliverable and exit test |
| --- | --- | --- |
| 1 | Lead | Define the public projection and private pairing check. Prove that provider dates, measured zeroes and corrected counts survive and that identifiers and private Git details do not. |
| 2A | Local collector subagent | Add optional thread index counters and origin metadata. Prove repeated reads, sleep, reset, conflict and precise minute precedence. Compact repeated allowance samples without rewriting the historical ledger. |
| 2B | Website subagent | Apply account or local scope to charts, search, drill-downs, tables and CSV. Preserve the GTA banner, keyboard interaction and mobile layout. |
| 2C | Publisher subagent | Transfer changes over existing SSH, merge by device under a lock and guard against old writers. Verify stale updates, unknown devices, privacy and rollback using temporary files. |
| 3 | Lead | Connect collection events to publication and browser revalidation. Test offline age, resumed connectivity, matching and mismatched accounts, independent source failures and identical refreshes. |
| 4 | Lead | Validate a disposable ledger, take private backups and update one Mac service. Verify one live listener, sanitized feeds, closed-day reconciliation and guarded frontend deployment. Test a real Windows installation separately when accessible. |

The primary publisher pairs the account using a private comparison value outside the web root. A secondary may replace account data only for a verified match with a newer successful observation. Never add account copies together. An unpaired machine can still supply device activity. The public site receives no pairing information.

### Which source answers each question?

| Question | Source and display rule |
| --- | --- |
| How many tokens did my account use? | Use the most recent verified reading for the signed-in Codex account. Use its lifetime figure for All and its dated buckets for calendar ranges, charts, comparisons and CSV. Publish lifetime, daily and peak counts, streaks and observation time. Preserve provider date labels. Never split a provider day into hours or shift it to Denver midnight. |
| What happened recently, on this device or in this project? | Use **Observed tokens** from local counters for device and project filters and exact 24-hour windows where timestamps support them. Switch the label and export source together. Show recent local activity separately while official dates lag. Never add it to account totals, divide it by lifetime usage as a coverage score or assign an account bucket to a project. |
| Which agents worked? | Read structured thread, turn and parent metadata in place. Keep daily active top-level sessions and subagents separate. A session active on three dates counts three times across those dates. Only offer a distinct-session metric if it can be computed for the selected scope. |
| What changed in GitHub? | Read repository and branch history incrementally. Deduplicate commits by repository and SHA and shared push events by stable identity. Keep branch creation and deletion distinguishable from regular and force pushes. Preserve legacy unknown kinds and version any change to the existing Pushes definition across clients. |
| How many Suno song credits remain? | Read the Suno account’s monthly limit and monthly usage. Keep the total spendable balance, download credits and other balances separate. Prefer the reported monthly reset. For annual plans without one, label the renewal-day countdown as an estimate. Use the [Suno credit rules](data-contract.md#suno-song-credits) for resets, freshness and primary-only sharing. |
| What allowance is left? | Use the current account windows and resets. Expire stale readings. Keep historical observations only to support the existing allowance timeline. Test storing changes plus the last successful check for each uninterrupted period, preserving resets and gaps. Account limits, streaks and peaks each come from the account response. |
| Was a banked reset used? | Compare consecutive banked reset counts and allowance readings from the same account. A balance increase after the scheduled deadline is a separate event. Keep the counts private. |

Retain a single source label beside the affected number. Put collection details in Data status. Keep the current sections and controls. A missing bucket is unknown. A reported zero is measured. If daily and lifetime totals differ, show the source values with their respective coverage. Never manufacture the difference.

### Freshness while machines come and go

1. **Read on demand.** Reuse the one loopback service and existing read-only collectors. Check on launch, wake, reconnect, app open and manual refresh. Reuse an in-flight read, coalesce bursts of changes and respect source limits. Prefer source notifications when available. Let each source succeed or fail independently. Add no scheduled jobs or monitoring automations.
2. **Publish changes.** On a successful change, send a compact, validated public update through the existing publisher. Replace corrected values by stable key. Reject older responses arriving late. Publish atomically, retain the last good version on failure and retry on reconnect. Update freshness metadata separately so a successful unchanged check need not resend all history. Keep authentication on the machine.
3. **Refresh the whole page.** On page open and return to the tab, revalidate both feeds. Reuse the existing visible-page refresh to check for a changed version. Apply a consistent version to the header, charts, history, tables and exports together. Keep filters, selected day, scroll position and keyboard focus. Fetch older detail by month as needed if measurement justifies splitting the feed.
4. **Be explicit offline.** Show the source's last reported date, last successful check and per-device availability. A recent upload does not make an older source current. Until a secondary publisher is upgraded and paired, only the Mac supplies account usage. When a computer sleeps, its local data stops advancing. The static site can still show the last publication. When both machines are offline there is no authenticated collector. Do not wake either machine, put credentials in the browser or introduce an always-on relay.

### What deserves a local copy?

| Data | Retention decision |
| --- | --- |
| Current source values and reproducible views | Read in place or replace the last successful snapshot. Keep a small cache for instant open and offline use. Rebuild derived views from a fresh read. Repeated identical reads must add no history rows. |
| Incremental collection state | Keep only necessary cursors, deduplication keys and the previous trusted counter and observation time per device and thread. Isolate account changes. Store no raw source files. |
| History that can disappear | Preserve existing monthly history and the minimum evidence needed for pushes, commits no longer reachable, dated local deltas, session activity and past allowance readings. Keep missing periods visible. Prove recovery on a disposable copy before considering any removal. |

For local tokens, test the optional thread index counter alongside existing evidence. The first reading establishes a baseline. A reset, long gap or ambiguous cross-day increase must not create a spike on the next day. Prefer precise minute evidence when it exists and never count the same interval twice. Read session files only for otherwise missing detail. Use stored Git origin metadata as a fallback when the checkout is gone, after normalizing locally and rejecting conflicts. Never export a raw remote URL, account or thread identifier, path or session content.

### Build and acceptance order

1. **Define the public boundary.** Inventory existing Git names, links and subjects in both feeds. Earlier feeds included private repositories. Specify explicit public eligibility before expanding attribution. Test private, renamed, deleted, unknown and mixed-visibility cases, including old device feeds. Separate private matches from genuinely unknown work locally. Keep sensitive associations out of public detail.
2. **Wire account usage through the existing path.** Start with the collector snapshot, website projection and primary publisher, then update the existing metric views and CSV. Keep older feeds readable as labeled local observations. Test a delayed day, a corrected old date, an account switch, an absent series and an offline second device. If the account reports 100 tokens and the Mac saw 40, All shows 100 and the Mac filter shows 40. A correction to 105 replaces 100. Replaying it changes nothing.
3. **Verify local counters and refresh.** Compare index and session evidence on a disposable copy. Prove replay safety, reset handling and recovery after sleep. Check that a changed feed updates an already-open page without reloading or losing its filters. Keep the last valid data through a failed or out-of-order refresh. Test a real Windows session when available.
4. **Measure before simplifying storage.** Compare database and index bytes, rows written by an unchanged sync, bytes transferred and time from a source change to a visible update. Compare every closed month, including project drill-downs, before and after rebuilding the cache. Keep the existing ledger and a tested rollback path. Treat any destructive cleanup as a separate decision.

The lead owns the metric definitions, privacy review and integration. For implementation, split independent work across account projection and fixtures, local counter reconciliation, and dashboard refresh and export checks. Use the [handoff rules](#subagent-assignments). Verify the deployed state in the release record before assuming either machine has been upgraded.

## Release record

### December 25 banked resets

The primary Mac service tracks [banked reset evidence](data-contract.md#project-and-allowance-observations) privately. Only a verified power-up flag travels with the historical allowance window. The OpenAI chart separates power-ups and scheduled resets. Secondary devices do not publish this history. The Windows service needs the shared code update to retain its own private readings.

### December 25 GitHub history

The Mac GitHub history update shipped in `2e5d826`. An independent check of the accessible repositories found 142 additional authored commits by following GitHub’s references to histories outside the current branches. All available historical push operations already matched. The service now checks live branch heads and both sides of recorded ref changes on refresh. See the [Git activity rules](data-contract.md#git-activity) for scope and limits.

The replay on a private copy preserved every event. The Mac retained one listener and all 41,989 events from the backup taken before restart. Two successful refreshes published matching GitHub history. The second inserted zero additional events. All 12 monthly histories agreed with the ledger and both public feeds combined. The website CSV files matched the local daily counts for all 334 completed dates from January 25 through December 24. The [Windows installation](windows-dashboard-handoff.md#where-to-resume) remains pending.

### December 24 desktop dashboards

Mac `21f83b4` is installed with one local service. Windows `fdd2fe4` passed [native rendering and model tests](https://github.com/jimmytheghost/worklog/actions/runs/51640219597) on a Windows runner. Both implementations share Overview, seven heatmap modes, usage dials, recent cycles, theme and range preferences. [PC installation and remaining checks](windows-dashboard-handoff.md)

### December 19 Suno ledger and monthly usage

The [monthly usage release](../WEBSITE-HANDOFF.md#suno-monthly-usage-published-december-19-2026) shipped from `5cfc423`. The Mac now stores verified observations per account in SQLite and shows recent cycles. The website groups the shared readings in the selected dates. Both show usage at the last check in each cycle. Estimated dates alone do not confirm refills.

The migration preserved all four prior shared readings, eleven closed months and completed December activity rows. Startup and a subsequent five-minute background refresh brought the ledger to six observations. The public chart retained five points after combining unchanged readings. The latest published balance and timestamp matched SQLite. The live dashboard and the SwiftUI history view rendered from a live snapshot agreed on the credits used and remaining.

Synthetic reports covered matching and mismatched accounts, duplicate observations and withdrawal of sharing. Chromium and WebKit checks covered 320, 390, 720 and 1280 pixel widths. Windows tests and a cross-build passed. Installation and a live second-computer publication remain unverified.

### December 19 AI usage tabs

The [refill marker update](../WEBSITE-HANDOFF.md#refill-markers-published-december-19-2026) adds a colored lightning bolt to both charts. The live OpenAI history showed one early full refill. Synthetic tests covered Suno’s estimated and reported reset dates, ordinary gaps, clock corrections and reduced motion.

The [website release](../WEBSITE-HANDOFF.md#ai-usage-tabs-published-december-19-2026) and primary Mac service and publisher shipped from `d154ae5`. The live dashboard showed the OpenAI allowance by default and switched to the verified Suno balance, reset countdown and monthly credit chart. Suno history began with the existing shared observation. Earlier balances were unavailable. All eleven closed months and completed December activity rows matched before and after installation. Chromium and WebKit checks covered keyboard navigation, filters, feed refresh and phone through desktop layouts.

### December 18 Suno credits

The [countdown update](../WEBSITE-HANDOFF.md#suno-reset-countdown-published-december-18-2026) shipped on Mac and web from `5bc9998`. A live read and the SwiftUI counter rendered in isolation matched the public dashboard’s estimated date and calendar-day countdown. Checks covered the year boundary, daylight saving transitions, a provider reset superseding the estimate and a past estimate preserving the reported balance. The Windows build and model checks passed on macOS. Windows installation and tray verification remain pending.

The Mac app, service, primary publisher and [website](../WEBSITE-HANDOFF.md#suno-counter-published-december-18-2026) shipped from `10a85b4`. Service correction `b390364` reads the provider’s plural visual credit field. The Mac service reconnected using its stored grant after restart. The [counter](data-contract.md#suno-song-credits) and the public report agreed through refresh. The website updated without reloading. Annual billing renewal stayed separate when no monthly reset was supplied.

The Mac retained one loopback service and the existing ledger. Private backups preceded installation. Eleven closed months and the completed daily activity rows in December matched before and after the upgrade. The Mac SwiftUI counter rendered with live data in an isolated test. Windows passed model tests and a cross-build on macOS. Its Suno upgrade and on-device verification remain pending.

### December 16 dashboard redesign

[Release and rollback](../WEBSITE-HANDOFF.md#dashboard-redesign-published-december-16-2026) · All 302 workspace tests, typecheck and build passed. Live browser checks covered Chromium at 320 and 1280 px, WebKit at 390 px and Firefox at 768 px. They verified day selection and browser history, keyboard focus after closing Explore, device filters, CSV totals and the standalone Story download. The November CSV contained 30 days and summed to 845 commits.

### December 13, 2026

| Check | Result |
| --- | --- |
| Source and delivery | `478b71b` added thread evidence, account projection and incremental publishing. `2a73677` connected the sync callback and verified personal account pairing. The Mac runs one service. Its old scheduled publisher was retired. |
| Website | `d02a05a` shipped as `worklog-a27de4c6d93b`. The installer verified 15 changed files and 30 public checks. Both feeds passed checks for private Git details. |
| Accuracy | The 258 reported provider dates summed to lifetime usage through December 12. All 120 previously measured closed local dates matched after migration. The account and Mac filters produced distinct, matching table and CSV results for December 9. |
| Recovery | A live tab retained its report and filters while offline. On reconnect it picked up the account observation published automatically after two service syncs. The Windows report kept its original timestamp. |
| Cost | A staged unchanged transfer reduced the update body from 1,285,072 to 2,627 bytes. This excludes SSH and installer overhead. A changed browser feed still transfers as a whole. No prior ledger history was removed. |
| Validation | 264 workspace test results, type checking, production builds and 19 Swift tests passed. Browser checks covered 320, 390, 820 and 1280 px. Paired and mismatched device updates were tested in isolation. |
| Windows rollout | Installed from current main in `%LOCALAPPDATA%\WorklogRuntime\source-mirror`, preserving the old runtime, Dropbox conflicts and default ledger. SQLite backup and post-migration integrity passed; all 7,466 backup event IDs survived. One tray and one loopback service remain. Start with Windows stays enabled at the new executable. |
| Windows automatic delivery | Registration retired the legacy task without creating a task. Two independent Codex refreshes advanced Windows from `20:36:34.536Z` to `20:37:22.610Z` and `20:37:52.315Z` on December 13. Each published `syncedAt` matched local coverage. The primary received the PC's exact account observation at `20:37:19.185Z` and `20:37:50.305Z`; Mac generated time, coverage, monthly observations, rolling windows and allowance history stayed unchanged. No manual publisher ran during these checks. |
| Initial Windows reconciliation | Before archive recovery, November 17 showed a partial subtotal of 2,140,135 observed tokens from legacy checkpoints. January history retained 11 commits and 28 pushes. |
| Combined live checks | The open tab caught up without reload and retained its Windows filter. Windows and All keep shared Git at 3,012 commits / 3,179 pushes for the frozen reports; replaying overlapping feeds leaves counts unchanged. Both devices share December 12 `20:30Z`–December 13 `20:30Z`; table and CSV show 76,785,123 observed tokens, partial. Account totals remain separate. |
| Windows validation | 260 shared checks passed, six platform checks skipped (one POSIX host-lock test, four unavailable symlink fixtures and one POSIX mode check). Type checking, production build, native SQLite binding, Windows model checks and WPF build/package passed. `d20e005` makes audit fixtures capability-aware; `2147cae` fixes Python selection with multiple Windows PATH matches. Tray ranges, heatmap modes/date retention, saved snapshot with unavailable range totals, recovery, startup and View on Website were exercised. |
| Windows archive recovery | The index still referenced plain files for 170 archived sessions. The collector recovered their [timestamped counters](data-contract.md#daily-observed-token-evidence) and excluded two unindexed archives with duplicate readings. A private replay found 75 numeric dates across 76 activity dates including December 13, up from four across 72. Repeating the same input inserted no events and left the report unchanged. |
| Completed Denver dates | Through December 12, the observed Windows subtotal rose from 124,632,942 to 1,040,269,802 tokens. Of 75 activity dates, 43 had complete evidence for represented sessions and 31 had partial totals. January 23 remains unknown. Its two sessions contained no timestamped counters. |
| Live backfill | SQLite integrity passed and all 7,540 pre-restart event IDs survived. Automatic delivery advanced the Windows report to `21:08:10.773Z`, then `21:08:34.011Z` and `21:08:52.561Z` after two refreshes. Both refreshed reports matched the replay on all completed dates. Project rows plus Unattributed reconciled. November 17 matched across 83 minute rows, API, feed, live table and CSV at 73,575,271 tokens, four agents and zero subagents. The shared account readings matched the PC while Mac observations stayed unchanged. |
| Mac archive recovery | [`4b9fb9a`](macos-token-recovery.md#first-archive-recovery) read 45 plain rollouts, 834 compressed siblings and one moved archive from 880 indexed sessions. Twenty other files reused session IDs and predated the indexed starts. The final audit read 881 of 881 after one new plain rollout. Both identical-input replays inserted zero additional events and produced unchanged reports. |
| Mac closed dates | Through December 12, the observed subtotal increased from 5,803,078,185 to 9,227,889,224 tokens. All 25 unknown dates gained subtotals. Of 120 dates, 71 were complete for represented sessions and 49 partial. Three October subtotals fell after minute evidence excluded carried balances. No measured zero day remained. One malformed metadata line and one missing-counter warning remain. |
| Automatic delivery | The existing Mac publisher generated the startup report at `21:25:02.722Z` on December 13, followed by `21:25:21.978Z` and `21:25:32.318Z` after separate refreshes. Public and local agent coverage matched at `21:25:18.212Z` and `21:25:27.571Z`. Both account syncs succeeded. The primary retained Mac allowance history and the latest account readings at `21:25:20.050Z` and `21:25:30.391Z`. The Windows report kept all completed dates. |
| Mac reconciliation | Both refreshes matched all closed replay dates, roles and project rows including Unattributed. The [MacBook Pro](https://www.jimmyweber.com/worklog/?device=primary) daily CSV matched all 120 dates with source `local`. August 7 matched SQLite, API, primary feed, table and export at 230,854,505 tokens from 412 minute rows. December 9 held at 1,147,800. August history retained 620 commits and 584 pushes. Integrity passed and all 27,739 pre-change event IDs survived. |
| Mac validation | 275 workspace tests and 19 Swift tests passed, along with type checking, build and native SQLite checks. One existing service restarted once. One menu-bar app reported ready with its event loop waiting. The native models decoded the live and cached snapshots and all five periods. Accessibility inspection timed out before the popover could be verified. No frontend, native package, Windows installation or schedule changed. |
| Mac token corrections | [`6cb3eb1`](macos-token-recovery.md#verified-outcome) recovered 514,641,159 additional tokens from 118 child sessions and 14 earlier archives after accounting for overlapping checkpoints. It removed 703,049,799 copied tokens from 70 forks and 21 sibling repeats. The new subtotal through December 12 is 9,039,480,584. Of 120 activity dates, 82 are complete for represented sessions and 38 partial. |
| Mac delivery after correction | The existing publisher generated the startup report at `22:24:08.539Z` and the two refreshes at `22:24:28.151Z` and `22:24:38.528Z` on December 13. Local and published agent coverage matched at `22:24:24.727Z` and `22:24:35.169Z`. Both account syncs succeeded at `22:24:26.231Z` and `22:24:36.600Z`. Mac allowance history and completed Windows dates survived both publishes. |
| Mac live verification | The replay, local API, primary feed and downloaded daily CSV agreed on all 120 closed dates, including quality. Project totals including Unattributed reconciled. The live Mac table showed November 17 at 498,485,716, matching 680 SQLite rows. December 9 stayed at 1,147,800. August retained 620 commits and 584 pushes. SQLite integrity passed. All 35,796 pre-change event IDs and all 15,495 original closed minute readings survived. |
| Mac correction validation | 311 workspace tests, 19 Swift tests, type checking and builds passed. The repeated isolated scan inserted no new events. One service and one ready menu-bar process remained after a single restart. Native models decoded both snapshots and all five periods. Opening the popover remained unverified. No Windows, frontend, native package, publisher configuration or scheduling changes. |

### December 12, 2026

| Check | Result |
| --- | --- |
| Shared definitions and fixtures | `6b45cc9` covers overlapping Git history, daily and legacy evidence, and replay. |
| Static dashboard | `705ee93` shipped as `worklog-e900da990eac`. The publisher verified 16 installed assets and 28 public checks. [Rollback and operations](../WEBSITE-HANDOFF.md#current-frontend-publisher) |
| Mac service and publisher | `caf2609` added daily project rows and allowance samples. A private backup preceded migration. One loopback service remained. The native app and publisher schedule stayed in place. |
| Validation | 235 workspace test results, type checking, production builds and 19 Swift tests passed. The Mac models decoded the live and cached snapshots and all five summary periods. The native website link resolved. |
| Reconciliation | Two Codex syncs preserved closed dates. December 9 showed 1,147,800 tokens in eight Mac minute rows, the API, the primary feed, the Mac dashboard table and its CSV. Project rows reconciled on all 120 represented dates. |
| Browser | Tested 320, 390, 768 and 1280 px, three palettes, keyboard controls, deep links, monthly comparisons, search, drill-down and CSV. A 320 px preview reached all 2,546 November entries and handled a long synthetic name and an empty range. |
| Windows at rollout | The December 10 report lacked daily token rows, so combined totals were partial. [Windows migration and backfill](#december-13-2026) followed the next day. |

### Evidence and cost

The [December 13 Mac audit](mac-storage-audit.md) completed the storage baseline. All closed months and project details matched after rebuilding from retained evidence. Recollecting current files alone lost 1,997,523 observed tokens and changed project rows on six dates. Keep the ledger. The next performance candidate is sharing duplicate daily calculations inside one report. The private prototype reduced median generation from 323.1 to 204.3 ms. No runtime change shipped.

#### December 12 measurements

A disposable Mac replay found the earliest token observations on July 28 and the first matched project on August 30. Roughly 14% of observed tokens matched one confirmed public project. The remainder stays visible in **Unattributed**. Missing session files limit coverage. Project rankings describe only the matched share. Historical account percentages cannot be reconstructed. The first live allowance observation was at 10:37 PM Denver time on December 12.

On the same frozen feeds, the HTML, CSS and JavaScript grew from 174,845 to 226,653 uncompressed bytes. In five local desktop browser runs the median time to visible totals rose from 129 to 153 ms. Switching between All and 30 days with layout took about 13 ms per change, up from 3 ms. These are local measurements.

The replay added about 20 KB for 158 project rows. At one sample every five minutes for 30 days, one allowance window and 120 project rows would add roughly 1.2 MB of uncompressed JSON. Local allowance storage measured about 0.9 MB for one window or 1.8 MB for two. Actual growth depends on uptime and refreshes. Check feed weight as history grows.

## Product goals

The following sections describe the original December 12 build. For future changes, follow [the source selection table](#which-source-answers-each-question).

The native app should answer “How am I doing right now?” in one glance. The website should answer “What happened, when, on which projects, and how does that compare?” across the entire published record.

## What a finished dashboard should do

Imagine selecting September, narrowing the view to one project and comparing it with August. The totals, charts, history and CSV should use the same dates and filters. Selecting a peak day should reveal the work behind it. Clearing the filters should restore the whole record. If part of September is missing, the comparison should say how many days were observed.

| Area | Existing behavior | Planned additions |
| --- | --- | --- |
| **Overview** | Range picker, totals, small trend charts, current allowance | Add active days, previous-period changes and a brief explanation of which devices contributed. Keep the current allowance independent of historical filters. |
| **Activity** | Heatmap, daily details, weekly subtotal, chart, table and CSV | Compare periods and eligible devices. Choose a date to open its history. Keep the 90-day heatmap clearly labeled and make older dates reachable through the range picker. |
| **AI usage** | Daily token observations, top-level sessions and subagents | Show peaks, averages per measured day and coverage. Give official allowance and reset observations their own timeline. |
| **Projects** | Searchable projects with separate commit and push histories | Show attributed tokens, agents and subagents, including projects with only AI activity. Keep unattributed usage visible. |
| **Work history** | All published project events and daily Codex counts | Add one searchable timeline with date, project, activity type and applicable device filters. Group daily aggregates by date, without inventing individual actions or times. |
| **Reports** | GTA Report, Story, share links and downloads | Give special reports a home separate from the main statistics. Preserve their own date ranges and label exactly what each comparison measures. |

Keep **Data status** accessible from all sections. Retain the existing visual style, palette controls, mobile layout and keyboard navigation. Use a single static dashboard with linkable sections. The first screen should stay readable without opening a chart.

## Data boundaries

Each machine keeps its existing read-only collectors, one local service and one SQLite ledger. The app reads local summaries. The website reads the public `activity.json` and `codex-devices.json` feeds. It must work while the recording machines are offline. Preserve complete local monthly history and make every published entry reachable, even with collapsed lists or pagination.

| Question | Evidence and rule |
| --- | --- |
| How many commits and pushes? | Merge shared GitHub records before counting. Use repository identity and SHA for commits and stable event keys for identified pushes. Preserve the existing lower bound for legacy pushes. A push containing three commits is still one push. |
| Which computer did the work? | Compare local Codex observations by recording device. A copy of the same GitHub event on two machines establishes visibility, not authorship by a device. Label Git totals as shared or show device attribution as unavailable. |
| How many agents and tokens? | Count each top-level session and subagent once per active reporting day per device. Sum daily counts for ranges. Sum observed token increases, including resumed sessions. Never add a legacy monthly total to the daily rows or prorate it. |
| Which project used the tokens? | Resolve repository identity locally from existing metadata. Assign each counted contribution once. Keep missing or ambiguous matches in **Unattributed**. Do not infer attribution from a nearby commit. Reconcile attributed plus unattributed subtotals to the same overall observation. |
| How much allowance was left? | The current account snapshot is separate from local tokens. For history, sample only the primary publisher’s permitted numeric windows, timestamps and reset times after a successful refresh. Deduplicate repeats, break the series at resets or account changes, and show gaps. History starts with the first retained sample. Never sum percentages across machines or convert them into token counts. |
| What can visitors see? | Preserve the public allowlist. Keep private names, commit subjects and links out of both feeds. Review new fields and any new associations before publishing. Group unapproved project identities anonymously. Never export local paths, account or session identifiers, prompts, responses, tool output, credentials, diffs or raw ledgers. |

### Date and coverage rules

- Use the configured reporting timezone, currently `America/Denver`. Today is a calendar day. Last 24 hours uses exact timestamps. The weekly recap starts Monday. The rolling seven-day preset includes today and six prior dates.
- Compare a complete calendar month with the prior calendar month. Compare rolling and custom ranges with the preceding equal number of calendar days. For an open period, label it in progress and compare matching elapsed time only when available. Let All stand alone.
- Show absolute differences. Show percentage change only with a positive, comparable baseline and sufficient coverage. For example, a rise from zero to four pushes is **+4 pushes**. For incomplete periods, show observed values and coverage side by side and suppress misleading rankings or percentages.
- A measured zero counts toward averages. A missing date does not. State the denominator. Distinguish an absent field, an unavailable value, a partial subtotal and a stale report. Preserve freshness independently from completeness in charts, tables and downloads.

## Build sequence

### 1. Agree on the numbers

Inventory the existing fields in `packages/domain`, `packages/storage`, `apps/service/src` and both publishers’ projections. Record which values are available now, which can be derived and which require new observations. Align the [product brief](product-brief.md), [data contract](data-contract.md) and [website handoff](../WEBSITE-HANDOFF.md) with current calendar-day and daily-token behavior before using older examples.

Create synthetic Mac and Windows fixtures with a shared commit and push, a resumed session crossing midnight, a subagent, an unattributed project, a measured zero, an unknown day, a stale machine and a legacy monthly feed. Write expected totals by hand for one date, a week and a month.

**Exit check.** Every number has a source, unit, time boundary, privacy classification and expected result. The fixtures prove replay safety and cross-device deduplication. Windows daily reporting remains a separate reconciliation task while the PC is unavailable.

### 2. Deliver the first useful website update

Build shared date, comparison and filter state around the existing website modules. Start with Overview and Activity. Reuse the current metric explorer and CSV. Connect a selected date to a first chronological view using the published Git events and daily AI aggregates already available. Keep existing range URLs and GTA links working.

**Exit check.** Select a completed month, compare it with the previous month, open a peak date, find a commit and export the same interval. The values agree end to end on desktop and mobile. This step needs no new collection or live database migration.

### 3. Add the missing evidence

Prototype project attribution and allowance samples separately. Measure how many observations can be linked reliably, estimate storage and feed growth from a representative sample, and document the oldest trustworthy date. Use additive migrations, idempotent writes and optional feed fields. Keep older publishers and clients working. Validate on disposable copies before a live rollout.

**Exit check.** Repeated syncs do not change closed dates. A project with AI work and no Git events is represented. Ambiguous work stays unattributed. Reset boundaries and missing snapshots stay visible. A public-field test rejects private input fields. Record what cannot be reconstructed.

### 4. Complete the dashboard

Connect the new projections to AI usage, Projects and Work history. Add device comparisons only where the source supports them. Preserve active filters across links, charts, tables and exports. Move special comparisons into Reports without breaking existing shared URLs. Make source freshness, unsupported filters and incomplete data understandable at the point of use.

**Exit check.** A visitor can answer “Which project used the most observed tokens last month?” and “What happened on this day?” or see exactly why the evidence is insufficient. Searching and loading more results reaches the last record of a busy month. The interface handles a single device, mixed publisher versions and an offline device.

### 5. Verify and roll out

Run the checks in [AGENTS.md](../AGENTS.md#validation). Test the dashboard at 320, 390, 768 and 1280 pixels, with keyboard navigation, all palettes, long project names and empty ranges. Check page weight and interaction time against the existing site using the same fixtures. Verify the native clients still read summaries, open cached data and link to the website.

For an authorized release, back up each affected ledger and runtime, validate one machine at a time and keep one service per machine. Compare a closed date across the ledger, local API, public feed, dashboard and CSV after two syncs. Follow the [Windows instructions](../apps/windows/README.md) when that machine is available. Use the [website publisher and rollback procedure](../WEBSITE-HANDOFF.md) separately from feed updates. A frontend rollback must leave live ledgers and feeds intact.

**Exit check.** Record tested revisions, platform results, remaining gaps and rollback evidence. Mark Windows verified only after an actual Windows check. Update public documentation only for shipped behavior.

## Subagent assignments

The lead owns scope, shared definitions, fixture expectations, integration, user updates and release decisions. Plan for up to three concurrent subagents to keep related changes easy to review. Assign a single writer to each file in a wave. The lead owns `index.html`, `activity.js`, `styles.css`, shared URL state and final wiring. Feature owners return isolated modules, tests and a short integration note.

| Wave | Subagent | Task and handoff |
| --- | --- | --- |
| 1 | Data audit | Trace each metric from collector to screen. Return the field inventory, double-counting risks and gaps. Read-only. |
| 1 | UX audit | Map the six areas to the current page. Return desktop and mobile flows, deep links and keyboard behavior. Read-only. |
| 1 | Test design | Create synthetic fixtures and independent expected results in a dedicated test directory. Identify legacy and privacy cases. |
| 2 | Comparisons | Own range and comparison helpers and focused tests. Cover daylight saving, unequal months, zero baselines and incomplete periods. |
| 2 | History | Own timeline grouping, filtering and pagination modules and tests. Prove every published event remains reachable exactly once. |
| 2 | Explorer | Own metric series, explorer and CSV code and tests. Keep values, scope and quality consistent across formats. |
| 3 | Project attribution | Own local repository attribution queries and tests. Return a reconciled aggregate and unattributed remainder. |
| 3 | Account history | Own allowance observation logic, its dedicated storage module and tests. Show replay, reset, account-change and gap behavior. |
| 3 | Feed compatibility | Own synthetic publisher and consumer contract tests for current, extended and legacy feeds. Check the allowlist and payload size. |
| 4 | AI and Projects | Own isolated AI and project detail views and tests using the integrated projections. |
| 4 | Reports and devices | Own special-report navigation, compatible links and device comparison views and tests. |
| 4 | Independent review | Trace fixture totals independently, review privacy and accessibility, and report reproducible defects. Recheck after integration. |

The lead freezes the contract after wave 1, integrates and validates wave 2 before expanding collection, and owns shared schemas, migration order, service routes and publisher wiring after wave 3. When a Windows session is available, assign a subagent the Windows model tests, native build and fixture checks. The lead handles live reconciliation. The lead verifies the integrated result and records any untested platform.

### Example acceptance test

Both feeds report the same three commits and one identified push. The Mac reports 120 tokens for a known project and 30 unattributed tokens. Windows has only a monthly figure. The site must show **3 commits, 1 push and 150 observed tokens (partial)** for the day. The project gets 120 tokens. The remaining 30 stay unattributed. When Windows supplies 50 measured tokens for that project on the same day, the combined subtotal becomes 200 and the project subtotal becomes 170. Replaying either feed leaves those values unchanged. The two Git totals never change.

### Handoff and review

Each handoff lists changed files, tests run, example input and expected output, unresolved risks and dependencies. Subagents must not stage unrelated work, push competing changes, touch live ledgers or publish. The lead validates, commits and pushes each completed task under the [repository workflow](../AGENTS.md).
