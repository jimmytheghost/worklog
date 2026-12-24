using System.Text.Json;
using Worklog.Core;

internal static class UsageTests
{
    private static void Check(bool condition, string message)
    {
        if (!condition) throw new Exception(message);
    }

    public static void Run()
    {
        var now = DateTimeOffset.Parse("2026-12-24T12:00:00Z");
        var weekly = new UsageWindow(50.25, 10080, "2026-12-27T18:00:00Z");
        var shortWindow = new UsageWindow(100, 300, "2026-12-24T12:15:00Z");
        var limit = new Limit("codex", null, weekly, shortWindow);
        var account = new Account("2026-12-24T12:00:00Z", null, [limit, limit with { LimitId = "spark" }], null, null, null);
        var source = new Source("codex_account", "connected", "fresh", null, null);
        var snapshot = new Snapshot(1, account.ObservedAt, "America/Denver", [], [source], null, account);
        var live = UsagePresentation.Codex(snapshot, now, false);
        Check(live is [{ Percent: 0, Caption: "15m" }, { Percent: 49.75, Caption: "3d 6h" }],
            "Measured zero and weekly window in duration order, without Spark");
        Check(UsagePresentation.Codex(snapshot, now.AddMinutes(15), false)
            is [{ Percent: null, Caption: "Reset due" }, { Percent: 49.75 }], "Reset never implies a refill");
        Check(UsagePresentation.Codex(snapshot, now, true).All(d => d.Percent is null && d.Caption == "Saved"),
            "Offline snapshot is not current");
        foreach (var date in new[] { now.AddSeconds(-1), now.AddMinutes(35) })
            Check(UsagePresentation.Codex(snapshot, date, false).All(d => d.Percent is null), "Reject future or stale readings");
        foreach (var invalid in new[]
        {
            snapshot with { CodexAccount = null },
            snapshot with { Sources = [source with { Freshness = "stale" }] },
            snapshot with { CodexAccount = account with { RateLimits = [limit, limit] } },
            snapshot with { CodexAccount = account with { RateLimits = [limit with { Secondary = weekly }] } },
            snapshot with { CodexAccount = account with { RateLimits = [limit with {
                Primary = weekly with { UsedPercent = -1 }, Secondary = shortWindow with { ResetsAt = null } }] } }
        })
            Check(UsagePresentation.Codex(invalid, now, false).All(d => d.Percent is null), "No fabricated Codex allowance");
        Check(new[] { 0d, 0.4, 99.6, 100 }.Select(p => (live[0] with { Percent = p }).Amount)
            .SequenceEqual(["0", "<1", ">99", "100"]), "Distinct percentages near empty or full");
        var missing = JsonSerializer.Deserialize<UsageWindow>("""{"windowDurationMinutes":300,"resetsAt":"2026-12-24T12:15:00Z"}""", Snapshot.Json);
        Check(missing is { Remaining: null }, "Missing usage must not imply a full balance");

        var credits = JsonSerializer.Deserialize<SunoCredits>("""
            {"scope":"monthly","remaining":20,"allowance":100,"estimatedResetDate":"2026-12-25",
             "observedAt":"2026-12-24T12:00:00Z","totalRemaining":60,"dailyRemaining":0}
            """, Snapshot.Json)!;
        var cycle = JsonSerializer.Deserialize<SunoCycle>("""
            {"firstObservedAt":"2026-12-21T09:00:00Z","lastObservedAt":"2026-12-23T12:00:00Z","allowance":200,"used":0,"readings":3,
             "refill":true,"accountId":"private","credential":"private"}
            """, Snapshot.Json)!;
        var report = new SunoAccount("connected", credits, [cycle, cycle with { Used = 205 }, cycle with { Used = null }, cycle]);
        var saved = JsonSerializer.Serialize(snapshot with { Suno = report }, Snapshot.Json);
        var restored = Snapshot.Parse(saved).Suno!.RecentCycles(now);
        Check(!saved.Contains("private") && restored.Length == 3 && restored[0] == cycle && restored[0].Refill &&
            restored.Select(c => c.UsageLabel).SequenceEqual(["0 of 200 used", "205 of 200 used", "Usage unavailable"]),
            "Cache only typed cycle readings, preserve measured zero, overage and unavailable");
        Check((report with { Status = "disconnected" }).RecentCycles(now).Length == 0 &&
            (report with { Cycles = null }).RecentCycles(now).Length == 0 &&
            (report with { Cycles = [cycle with { Readings = 0 }, cycle with { FirstObservedAt = "bad" },
                cycle with { LastObservedAt = "2026-12-25T00:00:00Z" }] }).RecentCycles(now).Length == 0,
            "No disconnected, invalid or future cycles");
        UsageDial Suno(SunoCredits reading, bool cached = false, string status = "connected") =>
            UsagePresentation.Suno(new SunoAccount(status, reading), now, snapshot.Timezone, cached);
        Check(Suno(credits) is { Percent: 20, Caption: "Est. Dec 25" }, "No invented reset instant");
        Check(Suno(credits with { EstimatedResetDate = "2026-12-23" }) is { Percent: 20, Caption: "Est. passed" },
            "A passed estimate does not expire a reading");
        Check(Suno(credits with { ResetsAt = "2026-12-24T12:30:00Z" }).Caption == "30m", "Actual reset takes precedence");
        Check(Suno(credits with { Scope = "balance", Remaining = 0 }) is { Percent: null, Credits: 0 }, "Unscaled total credits");
        Check(Suno(credits with { Allowance = null }) is { Percent: null, Credits: 20 }, "Unknown monthly denominator");
        Check(Suno(credits, cached: true).Percent is null && Suno(credits, status: "failed").Percent is null &&
            Suno(credits with { ResetsAt = account.ObservedAt }).Percent is null, "Suppress historical Suno dials");
        Check(Suno(credits with { ResetsAt = "unknown" }) is { Percent: null, Credits: null } &&
            Suno(credits with { ObservedAt = "2026-12-24T11:25:00Z" }) is { Percent: null, Credits: null },
            "Saved Suno amounts never appear as live counts on invalid or stale reports");
    }
}
