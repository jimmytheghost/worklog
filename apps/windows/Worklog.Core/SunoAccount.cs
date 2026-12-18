using System.Globalization;

namespace Worklog.Core;

public sealed record SunoCredits(string Scope, long? Remaining, long? Allowance, string? ResetsAt, string ObservedAt,
    long? TotalRemaining, long? MonthlyUsed, long? DownloadRemaining, long? VisualRemaining, long? PurchasedRemaining,
    long? DailyRemaining, string? Plan, string? RenewsAt)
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

public sealed record SunoAccount(string Status, SunoCredits? Credits)
{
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
            : hasReset ? $"Resets {Display.Timestamp(value.ResetsAt!, timezone)}"
            : "Reset unavailable";
        if (Status == "failed") detail = "Refresh failed · " + detail;
        else if (stale && !expired) detail = "Stale · " + detail;

        return new(stale ? $"Last reported · {amount}" : $"{amount} left",
            !stale && allowance.HasValue ? 100d * remaining / allowance.Value : null,
            $"{detail} · Observed {Display.Timestamp(value.ObservedAt, timezone)}", value.Details(timezone));
    }
}
