using System.Globalization;

namespace Worklog.Core;

public static class ActivitySeries
{
    public readonly record struct Reading(double? Value, bool Partial)
    {
        public string Compact => Display.Number(Value) + (Partial ? "*" : "");
        public string Detail => Value is null ? "Unavailable" : Value.Value.ToString("N0", CultureInfo.InvariantCulture)
            + (Partial ? " (partial)" : "");
    }

    public readonly record struct Sample(DateOnly Date, double? Value, double? Height, bool Partial);
    public readonly record struct Mark(double Diameter, double Radius, double Tint);

    // Keep dates in the ledger's reporting calendar even when Windows uses a different zone.
    public static DayActivity[] Calendar(DayActivity[] records)
    {
        if (records.Length == 0 ||
            !DateOnly.TryParseExact(records[^1].Date, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var end) ||
            end.DayNumber < 89) return [];
        var byDate = new Dictionary<string, DayActivity>();
        foreach (var day in records) byDate[day.Date] = day;
        return Enumerable.Range(-89, 90).Select(offset =>
        {
            var key = end.AddDays(offset).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
            return byDate.TryGetValue(key, out var day) ? day : new DayActivity(key, null, null);
        }).ToArray();
    }

    public static int TrendLength(string period) => period switch { "day" or "week" => 7, "month" => 30, _ => 90 };

    public static Reading Total(Snapshot snapshot, Summary? summary, string period, string metric)
    {
        if (summary is null || summary.Period != period || summary.Timezone != snapshot.Timezone) return default;
        var totals = summary.Metrics;
        Metric? Field(string name) => snapshot.Summary.FirstOrDefault(field => field.Name == name);
        bool Incomplete(string name) => Field(name)?.Completeness is not (null or "complete");
        // A zero in older summaries can mean no Git source has ever reported.
        bool commits = totals.Commits > 0 || Field("commits")?.Value != null;
        bool pushes = totals.Pushes > 0 || Field("pushes")?.Value != null;
        bool partialGit = !commits || !pushes || Incomplete("commits") || Incomplete("pushes");
        return metric switch
        {
            "Tokens" when totals.Tokens is not null => new(totals.Tokens, totals.TokensKnowledge == "partial"),
            "Commits" when commits => new(totals.Commits, Incomplete("commits")),
            "Pushes" when pushes => new(totals.Pushes, Incomplete("pushes")),
            "Agents" when totals.Agents is not null => new(totals.Agents, Incomplete("codex_agents")),
            "Subagents" when totals.Subagents is not null => new(totals.Subagents, Incomplete("codex_subagents")),
            "Projects" when totals.Projects > 0 || commits || pushes => new(totals.Projects, partialGit),
            "Active" when totals.ActiveDays > 0 || commits || pushes => new(totals.ActiveDays, partialGit),
            _ => default
        };
    }

    public static Reading Daily(DayActivity day, string metric)
    {
        var key = metric switch { "Commits" => "Commit", "Pushes" => "Push", _ => metric };
        var value = key == "Projects" ? day.Projects : day.HeatmapValue(key);
        if (value is null) return default;
        bool Flag(string name) => day.PartialMetrics?.Contains(name, StringComparer.OrdinalIgnoreCase) == true;
        bool partial = key switch
        {
            "All" => day.Commits is null || day.Pushes is null || day.Agents is null || day.Subagents is null ||
                Flag("commits") || Flag("pushes") || Flag("agents") || Flag("subagents") || Flag("all"),
            "Both" => Flag("commits") || Flag("pushes") || Flag("both"),
            "Commit" => Flag("commits"),
            "Push" => Flag("pushes"),
            _ => Flag(key)
        };
        return new(value, partial);
    }

    // Same normalized six-series average as the dashboard. A missing series is
    // omitted from that day's denominator; missing days break the plotted line.
    public static Sample[] Trend(DayActivity[] records, string period, string? metric)
    {
        var days = Calendar(records).TakeLast(TrendLength(period)).ToArray();
        if (days.Length == 0) return [];
        string[] metrics = metric is null ? ["Tokens", "Commits", "Pushes", "Agents", "Subagents", "Projects"] : [metric];
        var peaks = metrics.Select(key => Math.Max(1, days.Max(day => Daily(day, key).Value ?? 0))).ToArray();
        return days.Select(day =>
        {
            var readings = metrics.Select(key => Daily(day, key)).ToArray();
            var height = readings.Select((r, i) => r.Value / peaks[i]).Average();
            var partial = readings.Any(r => r.Value is null || r.Partial);
            return new Sample(DateOnly.ParseExact(day.Date, "yyyy-MM-dd", CultureInfo.InvariantCulture),
                metric is null ? height * 100 : readings[0].Value, height, partial);
        }).ToArray();
    }

    // Only the brightest 15% of the intensity scale fills the corners.
    public static Mark? HeatmapMark(double? count, double peak)
    {
        if (count is not double value || !double.IsFinite(value) || value < 0) return null;
        static double Round(double n) => Math.Round(n, MidpointRounding.AwayFromZero);
        var intensity = Math.Sqrt(Math.Min(1, value / Math.Max(1, peak)));
        var size = 14 * Round(14 + 86 * Math.Min(1, intensity / .85)) / 100;
        var radius = size * Round(50 - 26 * Math.Max(0, (intensity - .85) / .15)) / 100;
        var tint = value == 0 ? 0 : .21 + .79 * Math.Max(1, Round(100 * intensity)) / 100;
        return new Mark(size, radius, tint);
    }
}
