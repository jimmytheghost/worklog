using Worklog.Core;

internal static class ActivityTests
{
    private static void Check(bool condition, string message)
    {
        if (!condition) throw new Exception(message);
    }

    public static void Run()
    {
        // Same independent expectations as the macOS OverviewTests fixture.
        DayActivity[] days = [
            new("2026-12-21", 4, 0, 1, 0, Tokens: 100, Projects: 2),
            new("2026-12-23", 2, 1, Tokens: 0, Projects: 1),
            new("2026-12-24", null, null, Tokens: 25, PartialMetrics: ["tokens"])
        ];
        var trend = ActivitySeries.Trend(days, "week", null);
        Check(trend.Length == 7 && trend[3].Height == 4.0 / 6 && !trend[3].Partial, "Six-metric normalization");
        Check(trend[4].Date == new DateOnly(2026, 12, 22) && trend[4].Height is null, "Gap retains its calendar date");
        Check(trend[5].Height == .5 && trend[5].Partial, "Average only measured metrics");
        Check(trend[6].Value == 25 && trend[6].Partial, "One available metric still contributes");
        var tokens = ActivitySeries.Trend(days, "month", "Tokens");
        Check(tokens.Length == 30 && tokens[27].Value is null && tokens[28].Value == 0 && !tokens[28].Partial,
            "Measured zero differs from a missing sample");
        Check(tokens[29].Height == .25 && tokens[29].Value == 25 && tokens[29].Partial, "Preserve known subtotal");
        Check(ActivitySeries.Trend([], "month", null).Length == 0, "No invented daily samples");
        Check(ActivitySeries.TrendLength("day") == 7 && ActivitySeries.TrendLength("year") == 90 &&
            ActivitySeries.TrendLength("all") == 90, "Chart context differs from totals for these ranges");

        var calendar = ActivitySeries.Calendar(days);
        Check(calendar.Length == 90 && calendar[0].Date == "2026-09-26" && calendar[36].Date == "2026-11-01" &&
            calendar[37].Date == "2026-11-02", "90 reporting dates including the DST boundary");
        var marked = days[0] with { PartialMetrics = ["pushes", "tokens"] };
        Check(ActivitySeries.Daily(marked, "All") is { Value: 5, Partial: true }, "No tokens or projects in All");
        Check(ActivitySeries.Daily(marked, "Both") is { Value: 4, Partial: true }, "Partial Git total");
        Check(ActivitySeries.Daily(days[1], "All").Partial && !ActivitySeries.Daily(days[1], "Both").Partial,
            "Unknown agents affect All but not Both");
        Check(ActivitySeries.Daily(days[2], "All").Value is null && ActivitySeries.Daily(days[2], "Tokens").Compact == "25*",
            "Token-only date");
        Check(ActivitySeries.HeatmapMark(null, 10) is null && ActivitySeries.HeatmapMark(0, 0) is { Tint: 0, Diameter: > 0 } &&
            ActivitySeries.HeatmapMark(10, 10) is { Diameter: 14, Radius: 3.36, Tint: 1 }, "Missing, zero, and peak marks");

        var snapshot = new Snapshot(1, "2026-12-24T00:00:00Z", "UTC",
            [new("commits", 0, "fresh", "complete")], [], null, null);
        var report = new Summary(1, "week", "UTC", new Totals(125, 0, 0, 0, 0, TokensKnowledge: "partial"), []);
        Check(ActivitySeries.Total(snapshot, report, "week", "Tokens").Compact == "125*", "Token subtotal labeled");
        Check(ActivitySeries.Total(snapshot, report, "week", "Commits").Value == 0 &&
            ActivitySeries.Total(snapshot, report, "week", "Pushes").Value == null, "Legacy Git coverage");
        Check(ActivitySeries.Total(snapshot, report, "week", "Projects") is { Value: 0, Partial: true }, "Partial projects");
        Check(ActivitySeries.Total(snapshot, report, "day", "Commits").Value == null &&
            ActivitySeries.Total(snapshot, null, "week", "Commits").Value == null, "No fallback across ranges");
    }
}
