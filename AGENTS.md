# Worklog workflow

After each completed change, run the relevant validation, commit the changes for that task, and push the current branch to its GitHub remote before reporting completion. The user has authorized this workflow; do not ask for confirmation each time. Preserve unrelated work, and report any commit or push failure explicitly.

## Windows agent starting point

For a Windows tray update or a resumed PC rollout, open the [Windows agent handoff](docs/windows-dashboard-handoff.md) on [current GitHub main](https://github.com/jimmytheghost/worklog/blob/main/docs/windows-dashboard-handoff.md). Check the live installation before acting. Use that file for the current step and update its resume notes after verification. Earlier PC and Suno handoffs supply the specific procedures it links to.

## Product direction

Worklog mirrors GitHub and Codex for one person. Prefer a direct read of structured source data for each statistic. Use a replaceable cache for speed and offline access. Keep durable evidence for history that cannot reliably be fetched again. Preserve existing monthly records and verify a rebuild before proposing any deletion.

- **Choose the source first.** Follow the [source selection table](docs/dashboard-build-plan.md#which-source-answers-each-question). Keep official account totals and provider dates distinct from time-stamped local observations. Show the scope and freshness. Never add overlapping sources or infer tracking coverage from their ratio.
- **Refresh when work happens.** Prefer startup, wake, reconnect, source changes and explicit refresh. Do not create scheduled tasks or follow-up automations unless explicitly requested. Publish from the enrolled service after source refreshes. Keep authentication on the device. Preserve the last verified report and show its age when devices are offline.

- **Monitor in the app.** Keep the macOS menu bar and Windows tray quick to open and easy to scan. Show this machine’s activity, current account allowance and resets, recent work, and source health. Preserve cached and offline behavior and **View on Website**.
- **Explore on the website.** Put deep history, comparisons, filters, exports and reports in the public dashboard. Cover the full published record across enrolled devices. A short preview must always offer a way to reach the remaining records.
- **Share the definitions.** Counts for the same devices, dates and coverage should agree across the service, feeds, native summaries, website and exports. Explain differences in scope. Keep the site usable on phones and with a keyboard.

Keep [README.md](README.md) grounded in shipped behavior. Worklog is shared as-is, with no promises of support or a release schedule. Use the [build plan](docs/dashboard-build-plan.md) for dashboard scope and rollout status, the [handoff](docs/handoff.md) for the code map and the [data contract](docs/data-contract.md) for metric definitions.

## Data and privacy

- Preserve one loopback service and one local SQLite ledger per machine, read-only collectors, and exhaustive monthly history. Keep the website static and independent of local services. Exchange code through GitHub using a healthy checkout outside cloud sync. See [Git recovery](docs/git-storage.md).
- Keep commits and pushes separate. Deduplicate shared GitHub observations across devices. Distinguish the machine that observed a GitHub event from the machine where the work happened.
- Count top-level agents and subagents separately, once per active session per reporting day per device. Count observed token increases on the date observed. Keep calendar Today separate from Last 24 hours and local counters separate from official account limits.
- Distinguish missing fields, measured zero, partial totals, stale reports and unavailable data in every view and export. Preserve known subtotals and identify gaps. Never allocate missing usage to dates, projects or machines by guesswork.
- Store only allowlisted Codex metadata. Never persist prompts, responses, commands, tool output or credentials. Keep raw session and account identifiers, local paths and private records out of public feeds, exports and fixtures. Review every new public field, including derived fields that could reveal a private project. Use synthetic fixtures.

## Coordinating the dashboard build

For dashboard work, use the [subagent assignments](docs/dashboard-build-plan.md#subagent-assignments). The lead owns shared contracts, integration, commits and pushes. Give each subagent a bounded task, files and tests. Assign one writer per shared file and integrate in dependency order. Subagents work against fixtures and leave live services, ledgers, publishers and deployments to the lead. Keep draft plans separate from authorization to implement or deploy.

## Validation

Run validation appropriate to the change. Documentation-only changes need link/content checks and `git diff --check`. Shared code checks are `pnpm test`, `pnpm typecheck`, and `pnpm build`. For macOS native changes, also run `swift test --package-path apps/macos` on macOS. For Windows native changes, also run `dotnet run --project apps/windows/Worklog.Tests --configfile apps/windows/NuGet.Config` and `dotnet build apps/windows/Worklog.App --configfile apps/windows/NuGet.Config`. Packaging instructions are in apps/macos/README.md and apps/windows/README.md. Never commit local ledgers, logs, snapshots, credentials, or generated app bundles.
