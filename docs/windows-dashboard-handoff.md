# Windows dashboard handoff

**December 24, 2026.** The redesign is on GitHub. The [Windows build and WPF render](https://github.com/jimmytheghost/worklog/actions/runs/51640219597) passed on a hosted Windows runner. Installation on Jimmy’s PC, real tray placement, live account access and pairing are still pending. The Mac and public portfolio have already been updated.

## Preview without switching the PC

In a current checkout outside Dropbox, use PowerShell with the .NET 9 Windows Desktop SDK. Run from the repository root.

```powershell
git merge-base --is-ancestor fdd2fe4 HEAD
if ($LASTEXITCODE -ne 0) { throw 'Use current GitHub main with the dashboard update.' }
dotnet run --project apps/windows/Worklog.Tests --configfile apps/windows/NuGet.Config
if ($LASTEXITCODE -ne 0) { throw 'Windows tests failed.' }
dotnet build apps/windows/Worklog.App --configfile apps/windows/NuGet.Config
if ($LASTEXITCODE -ne 0) { throw 'WPF build failed.' }
dotnet run --project apps/windows/Worklog.Preview --configfile apps/windows/NuGet.Config
if ($LASTEXITCODE -ne 0) { throw 'Preview checks failed.' }
Invoke-Item .\tray-previews
```

The [preview program](../apps/windows/Worklog.Preview/Program.cs) loads synthetic values directly into the production controls. It renders 12 PNGs, switches both ways, expands and collapses usage and checks that the selected day survives switching views. It runs separately from the installed app, cache, registry and service. The [manual workflow](../.github/workflows/windows-preview.yml) runs the same checks on Windows. [Overview](images/portfolio/windows-overview-v4.png) · [Heatmap](images/portfolio/windows-heatmap-v4.png)

## Apply on the enrolled PC

1. Complete [inventory and staging](windows-suno-handoff.md#1-stage-the-update-without-disturbing-the-running-tray) from the signed-in Windows account. Identify the running executable, packaged checkout, existing startup command, publisher and port 4317 owner. Preserve the previous checkout and ledger. Skip migrations or account connections already verified on the PC.
2. Use the [build and packaging commands](windows-pc-handoff.md#3-build-before-interrupting-the-tray) in the new durable checkout, followed by the [keyring and package checks](windows-suno-handoff.md#2-build-and-verify-the-tray). The [packaging script](../apps/windows/scripts/package-app.ps1) includes the service checkout path. Keep the built checkout and dependencies in place.
3. Follow the [backup and cutover](windows-suno-handoff.md#3-switch-the-service-and-publisher-safely). Preserve all existing monthly records, startup settings and local caches. Quit only Worklog and stop only its verified Node listener. Use the updated service for daily token, project and partial coverage fields. Check one healthy loopback service, the existing ledger, integrity and monthly counts before restoring the secondary publisher. Keep the device role `windows-pc` and existing automatic refresh.
4. Check the flyout below. Follow [Suno sign-in and delivery checks](windows-suno-handoff.md#4-connect-and-prove-delivery) for the existing account and sharing preferences. Leave credentials on the device. The UI upgrade alone does not authorize changing sharing settings or creating a scheduled task.

## Acceptance and recovery

- On first launch expect Overview, Lime and 30 days. Verify new themes and ranges persist across restarts. Switch back and forth with the grid and pulse icons. Test Today, 7 days, 30 days, Year and All. Check zero, missing, partial and saved values against the same local period and timezone.
- Try all seven heatmap filters, an older date, arrow keys, Home and End. Check focus after refresh, a small work area, normal and high display scale, Escape, click-away dismissal and the tray context menu. Confirm the footer stays reachable. Verify **View on Website** opens the full public dashboard.
- Check source health, reset countdowns, recent work and optional Suno details. Verify offline behavior using fixtures. A saved week must never supply a missing month. A cached allowance must not look current.
- If a check fails, retain the verified backup and follow the [PC recovery instructions](windows-suno-handoff.md). Restore the prior package, startup command and publisher together. Keep newly collected data and reconcile it before any ledger restore. Record the revision, checks and unresolved items without account identifiers, local records or screenshots of private activity.
