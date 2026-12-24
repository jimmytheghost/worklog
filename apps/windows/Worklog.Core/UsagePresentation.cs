using System.Globalization;

namespace Worklog.Core;

public sealed record UsageDial(string Title, double? Percent, string Caption, string Detail, long? Credits = null)
{
    // Rounding must not turn a small balance into an empty or full window.
    public string Amount => Percent switch
    {
        null => Credits?.ToString("N0", CultureInfo.InvariantCulture) ?? "—",
        > 0 and < 0.5 => "<1",
        >= 99.5 and < 100 => ">99",
        double value => Math.Round(value, MidpointRounding.AwayFromZero).ToString(CultureInfo.InvariantCulture)
    };
}

public static class UsagePresentation
{
    private static readonly TimeSpan Lifetime = TimeSpan.FromMinutes(35);
    private static string Countdown(DateTimeOffset reset, DateTimeOffset now)
    {
        var minutes = (long)Math.Ceiling((reset - now).TotalMinutes);
        return minutes switch
        {
            <= 0 => "Reset due",
            >= 1440 => $"{minutes / 1440}d {minutes / 60 % 24}h",
            >= 60 => $"{minutes / 60}h {minutes % 60}m",
            _ => $"{minutes}m"
        };
    }

    public static UsageDial[] Codex(Snapshot snapshot, DateTimeOffset now, bool cached)
    {
        var missing = new UsageDial("Codex", null, "Unavailable", "Codex allowance unavailable. Sign in and refresh Worklog.");
        var account = snapshot.CodexAccount;
        var limits = account?.RateLimits?.Where(limit => limit?.LimitId == "codex").ToArray();
        if (account is null || limits is not [var limit] ||
            !DateTimeOffset.TryParse(account.ObservedAt, out var observed) || observed > now) return [missing];

        // Keep model-specific windows in details. Never merge duplicates into the default allowance.
        var windows = new[] { limit.Primary, limit.Secondary }.OfType<UsageWindow>().OrderBy(w => w.WindowDurationMinutes).ToArray();
        if (windows.Length == 0 || windows.GroupBy(w => w.WindowDurationMinutes).Any(g => g.Count() > 1)) return [missing];
        var source = snapshot.Sources.FirstOrDefault(s => s?.SourceSystem == "codex_account");
        var fresh = !cached && now - observed < Lifetime && source is null or { Status: "connected", Freshness: "fresh" };
        return windows.Select(window =>
        {
            if (window.WindowDurationMinutes is not double duration || duration <= 0 || !double.IsInteger(duration)
                || window.UsedPercent is not (>= 0 and <= 100)) return missing;
            var title = duration switch
            {
                300 => "Codex · 5h",
                10080 => windows.Length > 1 ? "Weekly" : "Codex · 7d",
                _ => window.Title
            };
            var detail = $"Last reported {window.Remaining:G}% remaining · Observed {Display.Timestamp(account.ObservedAt, snapshot.Timezone)}";
            if (!DateTimeOffset.TryParse(window.ResetsAt, out var reset) || reset <= observed)
                return new UsageDial(title, null, "No reset time", detail + " · Reset unavailable");
            var caption = cached ? "Saved" : fresh ? Countdown(reset, now) : "Stale";
            return new UsageDial(title, fresh && reset > now ? window.Remaining : null, caption,
                $"{detail} · Reset {Display.Timestamp(window.ResetsAt!, snapshot.Timezone)}");
        }).ToArray();
    }

    public static UsageDial Suno(SunoAccount account, DateTimeOffset now, string timezone, bool cached)
    {
        // Present owns the credit scope, monthly denominator and full reset/observation details.
        var display = account.Present(now, timezone);
        var detail = display.Detail is null ? display.Label : $"{display.Label} · {display.Detail}";
        if (cached) return new("Suno", null, "Saved", $"Saved snapshot · {detail}");
        if (account.Status == "failed") return new("Suno", null, "Refresh failed", detail);
        if (account.Status != "connected" || account.Credits is not { Remaining: >= 0 } credits ||
            !DateTimeOffset.TryParse(credits.ObservedAt, out var observed) || observed > now)
            return new("Suno", null, "Unavailable", detail);
        if (now - observed >= Lifetime) return new("Suno", null, "Stale", detail);
        if (credits.Scope == "balance") return new("Suno", null, "Total credits", detail, credits.Remaining);
        if (credits.Scope != "monthly") return new("Suno", null, "Unavailable", detail);

        var caption = "No reset time";
        if (credits.ResetsAt is not null)
        {
            if (!DateTimeOffset.TryParse(credits.ResetsAt, out var reset))
                return new("Suno", null, "Reset unavailable", detail);
            if (reset <= now) return new("Suno", null, "Reset due", detail);
            caption = Countdown(reset, now);
        }
        else if (DateOnly.TryParseExact(credits.EstimatedResetDate, "yyyy-MM-dd",
            CultureInfo.InvariantCulture, DateTimeStyles.None, out var estimate))
        {
            // Date-only estimates have no cutoff time and never expire a current reading.
            caption = TimeZoneInfo.TryFindSystemTimeZoneById(timezone, out var zone)
                && estimate < DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(now, zone).Date)
                ? "Est. passed" : "Est. " + estimate.ToString("MMM d", CultureInfo.InvariantCulture);
        }
        return new("Suno", display.RemainingPercent, caption, detail, display.RemainingPercent is null ? credits.Remaining : null);
    }
}
