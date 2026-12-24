namespace Worklog.Core;

// Only retain decoded summaries with a usable age. Never substitute a different
// reporting zone or range when the service is unreachable.
public sealed class RangeCache
{
    private readonly Dictionary<string, Summary> summaries = new();

    public void Save(Summary value)
    {
        if (TrayPreferences.Periods.Contains(value.Period) && DateTimeOffset.TryParse(value.GeneratedAt, out _))
            summaries[value.Period] = value;
    }

    public Summary? Read(string period, string timezone) =>
        summaries.TryGetValue(period, out var item) && item.Timezone == timezone ? item : null;

    public IEnumerable<Summary> ForZone(string timezone) => summaries.Values.Where(s => s.Timezone == timezone);
}
