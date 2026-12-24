using System.Globalization;

namespace Worklog.Core;

public sealed record SunoCredits(string Scope, long? Remaining, long? Allowance, string? ResetsAt, string ObservedAt,
    long? TotalRemaining, long? MonthlyUsed, long? DownloadRemaining, long? VisualRemaining, long? PurchasedRemaining,
    long? DailyRemaining, string? Plan, string? RenewsAt, string? EstimatedResetDate = null)
{
    public string? Details(string timezone)
    {
        var parts = new List<string>();
        void Add(long? count, string description)
        {
            if (count is >= 0) parts.Add(count.Value.ToString("N0", CultureInfo.InvariantCulture) + " " + description);
        }
        if (!string.IsNullOrWhiteSpace(Plan)) parts.Add(Plan);
        if (Scope == "monthly") Add(TotalRemaining, "total available");
        Add(MonthlyUsed, "used this month");
        Add(PurchasedRemaining, "purchased");
        Add(DailyRemaining, "daily");
        Add(DownloadRemaining, "downloads");
        Add(VisualRemaining, "visual credits");
        if (DateTimeOffset.TryParse(RenewsAt, out _)) parts.Add($"Billing renewal {Display.Timestamp(RenewsAt!, timezone, includeYear: true)}");
        return parts.Count == 0 ? null : string.Join(" · ", parts);
    }
}
public sealed record SunoDisplay(string Label, double? RemainingPercent, string? Detail, string? Extras = null);

public sealed record SunoCycle(string FirstObservedAt, string LastObservedAt, long Allowance, long? Used, int Readings, bool Refill)
{
    [System.Text.Json.Serialization.JsonIgnore]
    public string UsageLabel => Used is >= 0 ? FormattableString.Invariant($"{Used:N0} of {Allowance:N0} used") : "Usage unavailable";
}

public sealed record SunoAccount(string Status, SunoCredits? Credits, SunoCycle[]? Cycles = null)
{
    public SunoCycle[] RecentCycles(DateTimeOffset now)
    {
        if (Status == "disconnected" || Credits is not { Scope: "monthly" or "balance", Remaining: >= 0 } credits ||
            !DateTimeOffset.TryParse(credits.ObservedAt, out var observed) || observed > now) return [];
        return (Cycles ?? []).Take(3).Where(c => c is { Allowance: > 0, Readings: > 0 } &&
            DateTimeOffset.TryParse(c.FirstObservedAt, out var first) &&
            DateTimeOffset.TryParse(c.LastObservedAt, out var last) && first <= last && last <= observed).ToArray();
    }

    private static string ResetLabel(SunoCredits credits, DateTimeOffset? reset, DateTimeOffset now, string timezone)
    {
        // A date-only estimate has no instant. Count local calendar days even across DST.
        TimeZoneInfo.TryFindSystemTimeZoneById(timezone, out var zone);
        string label;
        DateOnly date;
        if (reset is { } official)
        {
            label = $"Resets {Display.Timestamp(credits.ResetsAt!, timezone)}";
            if (zone is null) return label;
            date = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(official, zone).Date);
        }
        else
        {
            if (credits.ResetsAt != null || !DateOnly.TryParseExact(credits.EstimatedResetDate, "yyyy-MM-dd",
                CultureInfo.InvariantCulture, DateTimeStyles.None, out date)) return "Reset unavailable";
            label = "Est. reset " + date.ToString("MMM d", CultureInfo.InvariantCulture);
            if (zone is null) return label;
        }
        var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, zone).Date);
        var countdown = (date.DayNumber - today.DayNumber) switch
        {
            < 0 => "date passed · Refresh",
            0 => "today",
            1 => "tomorrow",
            var days => $"in {days} days"
        };
        return $"{label} · {countdown}";
    }

    public SunoDisplay Present(DateTimeOffset now, string timezone)
    {
        if (Status == "disconnected") return new("Connect to check monthly credits.", null, null);
        if (Credits is not { Scope: "monthly" or "balance", Remaining: >= 0 } value ||
            !DateTimeOffset.TryParse(value.ObservedAt, out var observed))
            return new(Status == "failed" ? "Refresh failed · Credits unavailable" : "Credits unavailable", null, null);

        var monthly = value.Scope == "monthly";
        var remaining = value.Remaining.Value;
        var allowance = monthly && value.Allowance is > 0 && value.Allowance >= remaining ? value.Allowance : null;
        var amount = remaining.ToString("N0", CultureInfo.InvariantCulture);
        if (allowance is long total) amount += " of " + total.ToString("N0", CultureInfo.InvariantCulture);
        amount += monthly ? " monthly credits" : " total credits";

        var hasReset = DateTimeOffset.TryParse(value.ResetsAt, out var reset) && monthly;
        var expired = hasReset && reset <= now;
        var stale = Status != "connected" || observed > now || now - observed >= TimeSpan.FromMinutes(35)
            || expired || (monthly && value.ResetsAt != null && !hasReset);
        var detail = !monthly ? "Monthly split unavailable"
            : expired ? "Reset passed · Refresh"
            : ResetLabel(value, hasReset ? reset : null, now, timezone);
        if (Status == "failed") detail = "Refresh failed · " + detail;
        else if (stale && !expired) detail = "Stale · " + detail;

        return new(stale ? $"Last reported · {amount}" : $"{amount} left",
            !stale && allowance.HasValue ? 100d * remaining / allowance.Value : null,
            $"{detail} · Observed {Display.Timestamp(value.ObservedAt, timezone)}", value.Details(timezone));
    }
}
