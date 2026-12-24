# Worklog Design Direction

Status: implemented baseline for continued refinement

## Product feeling

Worklog should feel like a calm native instrument: compact, immediate, precise, and comfortable in the macOS menu bar or Windows tray all day. The user should be able to open it, understand the current period, and close it in seconds. Both desktop apps use the website’s six palettes.

## Surface hierarchy

### 1. Native popover / tray flyout

On macOS and Windows the header has an icon to switch between Overview and Heatmap, a theme dot with a chevron, and Settings. The theme dropdown pairs each colored name with a line preview. Overview opens first with range totals. The Mac Today trend uses hourly points. Other native trends use daily points. Switching to the heatmap keeps the allowance dials, reset times, recent work and footer in place. Expand Usage remaining for account details. Refresh, View on Website and Quit stay outside the scrolling content.

The popover should remain roughly task-bar sized. A vertical scroll area is acceptable when content exceeds the screen, but sections should not expand merely because more data exists.

### 2. Work History

The local history API provides a complete archive by month. The public site offers search, project grouping, links, and detailed event rows for published activity.

### 3. Public website

The dashboard preview uses a sticky header with section links and a compact menu on narrow screens. Overview combines the selected series in one chart. The full-width heatmap has its own date range. Work history keeps the current filters when you expand or collapse the list. Data status shows each device’s collection times and source health.

Use system sans for headings and large numbers, with Roboto Mono for labels and timestamps. Keep the skull home link and Worklog mark in the selected accent. The theme menu previews Lime (default), Neon blue, Violet, Coral, Amber and Mono. If a metric would share the overall line’s accent, give that metric a distinct color across the dashboard.

[Published behavior and checks](../WEBSITE-HANDOFF.md)

## Visual language

- Near-black canvas with subtle graphite surfaces and separators.
- White primary text and quiet gray secondary labels.
- All three surfaces scale heatmap size and brightness in the selected metric color.
- Windows uses Segoe UI with Cascadia Mono or Consolas for compact labels.
- macOS matches the website’s six palettes, waveform, system headings and Roboto Mono labels. The Mac menu bar itself uses a monochrome template image.
- Rounded native controls and panels, but no floating-card collage or heavy shadows.
- System typography and symbols: native macOS controls and Segoe UI in the Windows WPF flyout.
- Tabular numerals for counts.

Color is never the only carrier of meaning. Icons, labels, selection shapes, and exact values must reinforce it.

## Heatmap behavior

- The native heatmap covers the trailing 90 reporting dates when data is available. The public website uses the latest published date as its endpoint.
- All three surfaces use Monday-first week columns.
- Commit mode scales from daily commit counts.
- All is the default and sums available commits, pushes, agents, and subagents; unavailable components remain visible in the selected-day detail.
- Push mode scales from daily push counts.
- Both mode uses the sum for cell intensity. Selected-day details keep the commit and push counts separate.
- Agents and Subagents use daily counts of their respective session types. Selecting a date shows all four values.
- The heatmap is independent of the main range picker.
- All three surfaces offer a Tokens filter. Zero is a dark dot and unavailable is a hollow circle with a dash in the detail. Positive values grow brighter and larger, reaching a rounded square at peak usage.

## Range control

Both desktop apps show Today, 7 days and 30 days with a menu for Year and All. Week includes today and the previous six local calendar days. Month includes today and the previous 29 local calendar days.

Changing the range updates metric cards and recent work without changing the 90-day heatmap.

## Interaction rules

- Cached content appears immediately on launch and reopen.
- Refresh is manual and automatic, but never blocks opening the popover.
- Healthy status stays quiet; failures explain what is stale and preserve the last successful data.
- Exact counts are available through selection even when abbreviated in cards.
- Links open the relevant GitHub item or the public website.
- Motion is brief and functional. Respect reduced-motion preferences.
- Keyboard focus and VoiceOver labels should cover every control and heatmap cell.

## Layout guardrails

- Keep the header, heatmap, metrics, recent work, and footer visually distinct with spacing and subtle rules.
- Do not add permanent navigation rails, agent graphs, project leaderboards, or dense configuration panels to the popover.
- Do not hide historical projects to make the overview shorter; send exhaustive detail to Work History.
- Avoid decorative charts, neon glow, glass effects, fake terminal chrome, and oversized numbers without context.
- Prefer one useful row over a new panel, and one panel over a new screen.
- Keep Windows account facts smaller than the main range totals. Keep Tokens, Commits, Pushes and Agents together above the trend. Show Subagents, Projects and active days below it.
- Keep the routine explanation of local counters and partial push and agent history in Windows Settings. Continue showing actual source-health, stale-data, and unavailable-data states in the overview.

## Definition of a good tweak

A change is successful when it makes the daily answer faster to read, makes the data more honest, or improves launch/reopen reliability without materially increasing background complexity. If a feature needs its own daemon, agent team, or ongoing supervision, it does not belong in this app by default.
