using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Worklog.Core;

// Only decoded display fields are cached. Unknown service fields are discarded.
public sealed record Snapshot(int SchemaVersion, string GeneratedAt, string Timezone,
    Metric[] Summary, Source[] Sources, DayActivity[]? ActivityDays, Account? CodexAccount, DayActivity[]? HeatmapDays = null,
    SunoAccount? Suno = null)
{
    [System.Text.Json.Serialization.JsonIgnore]
    public DayActivity[] DisplayedHeatmapDays => HeatmapDays ?? (ActivityDays ?? []).TakeLast(90).ToArray();
    public static readonly JsonSerializerOptions Json = new() { PropertyNameCaseInsensitive = true, PropertyNamingPolicy = JsonNamingPolicy.CamelCase };
    public static Snapshot Parse(string json)
    {
        var value = JsonSerializer.Deserialize<Snapshot>(json, Json) ?? throw new JsonException("Empty snapshot");
        if (value.SchemaVersion != 1 || value.Summary is null || value.Sources is null ||
            !DateTimeOffset.TryParse(value.GeneratedAt, out _) || string.IsNullOrWhiteSpace(value.Timezone))
            throw new JsonException("Unsupported snapshot");
        return value;
    }
}
public sealed record Metric([property: System.Text.Json.Serialization.JsonPropertyName("metric")] string Name, double? Value, string? Freshness, string? Completeness);
public sealed record Source(string SourceSystem, string Status, string Freshness, string? Completeness, string? LastSucceededAt);
public sealed record DayActivity(string Date, double? Commits, double? Pushes, double? Agents = null, double? Subagents = null,
    double? Tokens = null, double? Projects = null, string[]? PartialMetrics = null)
{
    public double? HeatmapValue(string mode) => mode switch
    {
        "Commit" => Commits,
        "Push" => Pushes,
        "Both" => Commits + Pushes,
        "Agents" => Agents,
        "Subagents" => Subagents,
        "Tokens" => Tokens,
        "All" => ObservedTotal(),
        _ => null
    };
    private double? ObservedTotal()
    {
        var observed = new[] { Commits, Pushes, Agents, Subagents }.OfType<double>().ToArray();
        return observed.Length == 0 ? null : observed.Sum();
    }
    [System.Text.Json.Serialization.JsonIgnore]
    public string Description => $"{Date} · {Count(Commits)} commits · {Count(Pushes)} pushes · {Count(Agents)} agents · {Count(Subagents)} subagents · {Count(Tokens)} tokens" +
        (PartialMetrics is { Length: > 0 } ? " · Partial " + string.Join(", ", PartialMetrics) : "");
    private static string Count(double? value) => value?.ToString("0", CultureInfo.InvariantCulture) ?? "unavailable";
}
public sealed record Summary(int SchemaVersion, string Period, string Timezone, Totals Metrics, Activity[] RecentActivity, string? GeneratedAt = null)
{
    public static Summary Parse(string json, string period)
    {
        var value = JsonSerializer.Deserialize<Summary>(json, Snapshot.Json) ?? throw new JsonException("Empty summary");
        if (value.SchemaVersion != 1 || value.Period != period || string.IsNullOrWhiteSpace(value.Timezone) || value.Metrics is null || value.RecentActivity is null)
            throw new JsonException("Unexpected summary");
        return value;
    }
}
public sealed record Totals(double? Tokens, [property: JsonRequired] double Commits, [property: JsonRequired] double Pushes,
    [property: JsonRequired] double ActiveDays, [property: JsonRequired] double Projects, double? Agents = null, double? Subagents = null, string? TokensKnowledge = null);
public sealed record Activity([property: JsonIgnore] string? EventId, string EventType, string OccurredAt, string Summary, string? ProjectName = null);
public sealed record Account(string ObservedAt, string? PlanType, Limit[] RateLimits, double? BankedResetCount, Credits? Credits, TokenUsage? TokenUsage);
public sealed record Limit(string LimitId, string? LimitName, UsageWindow? Primary, UsageWindow? Secondary);
public sealed record Credits(bool HasCredits, bool Unlimited, string? Balance);
public sealed record TokenUsage(double? LifetimeTokens, double? PeakDailyTokens, double? CurrentStreakDays, double? LongestStreakDays, double? LongestRunningTurnSeconds);
public sealed record UsageWindow(double? UsedPercent, double? WindowDurationMinutes, string? ResetsAt)
{
    [JsonIgnore]
    public double? Remaining => UsedPercent is double used ? Math.Clamp(100 - used, 0, 100) : null;
    public string Title => WindowDurationMinutes switch { 300 => "5-hour", 10080 => "Weekly", null => "Usage", var n => $"{n / 60:0.#}-hour" };
    public string ResetLabel(DateTimeOffset now)
    {
        if (!DateTimeOffset.TryParse(ResetsAt, out var reset)) return "Reset unavailable";
        if (reset <= now) return "Reset due · refresh";
        var minutes = (long)Math.Ceiling((reset - now).TotalMinutes);
        var days = minutes / 1440; var hours = minutes % 1440 / 60;
        return "Resets in " + (days > 0 ? $"{days}d " : "") + (hours > 0 ? $"{hours}h " : "") + $"{minutes % 60}m";
    }
}
public static class Display
{
    public static string Number(double? value) => value is not double n || !double.IsFinite(n) ? "—" : Math.Abs(n) switch
    {
        >= 1_000_000_000 => (n / 1_000_000_000).ToString("0.#", CultureInfo.InvariantCulture) + "B",
        >= 1_000_000 => (n / 1_000_000).ToString("0.#", CultureInfo.InvariantCulture) + "M",
        >= 1_000 => (n / 1_000).ToString("0.#", CultureInfo.InvariantCulture) + "K",
        _ => n.ToString("0", CultureInfo.InvariantCulture)
    };
    public static string SourceLabel(Source source)
    {
        var name = source.SourceSystem switch { "github" => "GitHub", "codex_local" => "Codex sessions", "codex_account" => "Codex account", _ => source.SourceSystem.Replace('_', ' ') };
        return $"{name}: {source.Status.Replace('_', ' ')} · {source.Freshness} · {source.Completeness ?? "coverage unknown"}";
    }
    public static string Timestamp(string instant, string timezone, bool includeYear = false)
    {
        if (!DateTimeOffset.TryParse(instant, out var date)) return "Time unavailable";
        try { return TimeZoneInfo.ConvertTime(date, TimeZoneInfo.FindSystemTimeZoneById(timezone)).ToString(includeYear ? "MMM d, yyyy, h:mm tt" : "MMM d, h:mm tt", CultureInfo.InvariantCulture); }
        catch (TimeZoneNotFoundException) { return date.ToString("u", CultureInfo.InvariantCulture); }
    }
}
