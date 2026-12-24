using System.Text.Json;
using Worklog.Core;

static void Check(bool condition, string message) { if (!condition) throw new Exception(message); }
Check(Display.Number(null) == "—", "Unknown must stay unavailable");
Check(Display.Number(0) == "0", "Known zero must stay zero");
Check(Display.Number(1_500_000) == "1.5M", "Compact numbers");
var now = DateTimeOffset.Parse("2026-10-25T12:00:00Z");
Check(new UsageWindow(120, 300, null).Remaining == 0, "Clamp overspent windows");
Check(new UsageWindow(-10, 10080, null).Remaining == 100, "Clamp remaining windows");
Check(new UsageWindow(25, 300, null).ResetLabel(now) == "Reset unavailable", "Unknown reset");
Check(new UsageWindow(25, 300, "2026-10-25T11:00:00Z").ResetLabel(now) == "Reset due · refresh", "Expired reset");
Check(new UsageWindow(25, 10080, "2026-10-27T13:01:00Z").ResetLabel(now) == "Resets in 2d 1h 1m", "Multi-day reset countdown");
Check(Display.Timestamp("2026-10-25T12:00:00Z", "America/Denver") == "Oct 25, 6:00 AM", "Service reporting timezone");
var raw = """
{"schemaVersion":1,"generatedAt":"2026-10-25T12:00:00Z","timezone":"America/Denver",
 "summary":[{"metric":"commits","value":0,"freshness":"stale","completeness":"partial"}],
 "sources":[{"sourceSystem":"github","status":"connected","freshness":"stale","completeness":"partial"}],
 "activityDays":[],"codexAccount":null,"prompt":"private prompt","toolOutput":"private output","credentials":"private credential"}
""";
var snapshot = Snapshot.Parse(raw);
Check(snapshot.Summary.Single().Name == "commits", "Decode metric names");
Check(snapshot.Summary.Single().Value == 0, "Decode known zero");
Check(Display.SourceLabel(snapshot.Sources.Single()).Contains("stale · partial"), "Preserve freshness and coverage");
Check(snapshot.CodexAccount is null, "Missing account stays unavailable");
var cache = JsonSerializer.Serialize(snapshot, Snapshot.Json);
Check(!cache.Contains("private"), "Cache only display allowlist");
Check(Snapshot.Parse(cache).Summary.Single().Value == 0, "Cache round trip");
Check(snapshot.Suno is null, "Legacy snapshots omit Suno");
var withSuno = Snapshot.Parse(raw.Replace("\"codexAccount\":null", """
    "codexAccount":null,"suno":{"status":"connected","accountId":"private-id","credits":{
      "scope":"monthly","remaining":1250,"allowance":2500,"resetsAt":"2026-11-01T15:00:00Z",
      "observedAt":"2026-10-25T11:55:00Z","estimatedResetDate":"2026-11-02","accessToken":"private-token"}}
    """));
var stored = JsonSerializer.Serialize(withSuno, Snapshot.Json);
Check(!stored.Contains("private") && Snapshot.Parse(stored).Suno == withSuno.Suno, "Only Suno display fields survive caching");
var suno = withSuno.Suno!;
var monthly = suno.Credits!;
var reading = suno.Present(now, withSuno.Timezone);
Check(reading.RemainingPercent == 50 && reading.Label == "1,250 of 2,500 monthly credits left", "Exact monthly balance");
Check(reading.Detail == "Resets Nov 1, 8:00 AM · in 7 days · Observed Oct 25, 5:55 AM", "Official reset overrides estimate across DST");
Check(monthly.EstimatedResetDate == "2026-11-02", "Read Suno estimated reset date");
SunoDisplay Estimate(string instant, string estimate)
{
    var credits = monthly with { ObservedAt = instant, ResetsAt = null, EstimatedResetDate = estimate, Remaining = 0 };
    return (suno with { Credits = credits }).Present(DateTimeOffset.Parse(instant), "America/Denver");
}
var december = Estimate("2026-12-19T06:00:00Z", "2027-01-11");
Check(december.Detail == "Est. reset Jan 11 · in 24 days · Observed Dec 18, 11:00 PM" && december.RemainingPercent == 0,
    "Date-only estimate follows Denver across the year boundary");
Check(Estimate("2026-03-08T07:00:00Z", "2026-03-09").Detail!.StartsWith("Est. reset Mar 9 · tomorrow"), "23-hour day");
Check(Estimate("2026-11-01T06:00:00Z", "2026-11-02").Detail!.StartsWith("Est. reset Nov 2 · tomorrow"), "25-hour day");
Check(Estimate("2027-01-11T16:00:00Z", "2027-01-11").Detail!.StartsWith("Est. reset Jan 11 · today"), "Estimated day");
var past = Estimate("2027-01-12T16:00:00Z", "2027-01-11");
Check(past.Detail!.Contains("date passed · Refresh") && past.RemainingPercent == 0, "Estimate cannot expire a fresh balance");
Check(Estimate("2027-01-12T16:00:00Z", "2027-02-29").Detail!.StartsWith("Reset unavailable"), "Reject impossible date");
SunoDisplay Show(SunoCredits? credits) => (suno with { Credits = credits }).Present(now, "UTC");
Check(reading.Extras is null, "No guessed extras for a monthly-only reading");
var detailed = JsonSerializer.Deserialize<SunoCredits>("""
    {"scope":"monthly","remaining":1250,"observedAt":"2026-10-25T11:55:00Z","plan":"Pro",
     "totalRemaining":1500,"monthlyUsed":1250,"downloadRemaining":0,"visualRemaining":41,
     "purchasedRemaining":250,"dailyRemaining":0,"renewsAt":"2027-01-01T10:00:00Z"}
    """, Snapshot.Json)!;
Check(Show(detailed).Extras == "Pro · 1,500 total available · 1,250 used this month · 250 purchased · " +
    "0 daily · 0 downloads · 41 visual credits · Billing renewal Jan 1, 2027, 10:00 AM", "Separate Suno counters, measured zeros and billing renewal");
var overall = Show(detailed with { Scope = "balance", Remaining = 1500 });
Check(!overall.Extras!.Contains("total available") && overall.Extras.Contains("0 downloads"), "Avoid duplicating total balance");
Check(Show(monthly with { Remaining = 0 }).RemainingPercent == 0, "Suno measured zero");
Check(Show(monthly with { Remaining = null }).Label == "Credits unavailable", "Missing Suno balance is not zero");
Check(Show(monthly with { Allowance = null, ResetsAt = null }) is { RemainingPercent: null, Label: "1,250 monthly credits left" }, "No invented denominator");
Check(Show(monthly with { Scope = "balance" }) is { RemainingPercent: null, Label: "1,250 total credits left" } balance &&
    balance.Detail!.Contains("Monthly split unavailable"), "Total credits are separate from monthly credits");
Check(Show(monthly with { ResetsAt = "2026-10-25T12:00:00Z" }) is { RemainingPercent: null } expired &&
    expired.Label.StartsWith("Last reported") && expired.Detail!.Contains("Reset passed"), "Expired reading");
Check(suno.Present(now.AddMinutes(30).AddSeconds(-1), "UTC").RemainingPercent == 50 &&
    suno.Present(now.AddMinutes(30), "UTC").RemainingPercent is null, "Saved reading expires at 35 minutes");
Check(Show(monthly with { ResetsAt = "unknown" }).RemainingPercent is null, "Invalid reset cannot assert current credits");
Check(suno.Present(now.AddMinutes(-6), "UTC").RemainingPercent is null, "Future reading is not current");
Check((suno with { Status = "failed" }).Present(now, "UTC") is { RemainingPercent: null } failed &&
    failed.Label.StartsWith("Last reported") && failed.Detail!.Contains("Refresh failed"), "Failed refresh keeps last reading");
Check((suno with { Status = "disconnected" }).Present(now, "UTC").Detail is null, "Disconnected accounts show no old reading");
var full = new DayActivity("2026-11-17", 2, 3, 5, 7);
Check(full.HeatmapValue("All") == 17 && full.HeatmapValue("Both") == 5, "All activity includes Codex, Both stays Git only");
var codex = new DayActivity("2026-11-17", null, null, 0, 3);
Check(codex.HeatmapValue("All") == 3 && codex.HeatmapValue("Both") is null, "Codex-only activity and unavailable Git");
Check(new DayActivity("2026-11-17", 0, 0, 0, 0).HeatmapValue("All") == 0, "Known zero activity");
Check(new DayActivity("2026-11-17", null, null).HeatmapValue("All") is null, "Unknown activity stays unavailable");
var daily = snapshot with { HeatmapDays = [codex], ActivityDays = [full] };
Check(daily.DisplayedHeatmapDays.Single() == codex, "Prefer daily projection over Git calendar");
Check((daily with { HeatmapDays = [] }).DisplayedHeatmapDays.Length == 0, "Explicit empty projection has no fallback");
Check((daily with { HeatmapDays = null }).DisplayedHeatmapDays.Single() == full, "Legacy calendar fallback");
var legacy = Snapshot.Parse(raw.Replace("\"activityDays\":[]", "\"activityDays\":[{\"date\":\"2026-11-17\",\"commits\":2,\"pushes\":1}]"));
Check(legacy.DisplayedHeatmapDays.Single().HeatmapValue("All") == 3 && legacy.DisplayedHeatmapDays.Single().Agents is null, "Legacy cache keeps absent agents unavailable");
var dailyCache = JsonSerializer.Serialize(daily, Snapshot.Json);
Check(Snapshot.Parse(dailyCache).DisplayedHeatmapDays.Single() == codex, "Heatmap display fields survive caching");
Check(!dailyCache.Contains("displayedHeatmapDays") && !dailyCache.Contains("description") && !dailyCache.Contains("private"), "Cache only allowlisted stored display fields");
try { Snapshot.Parse(raw.Replace("\"schemaVersion\":1", "\"schemaVersion\":2")); throw new Exception("Accepted unknown schema"); } catch (JsonException) { }
try { Summary.Parse("""{"schemaVersion":1,"period":"week","timezone":"America/Denver","metrics":{"tokens":null,"commits":0,"pushes":0,"activeDays":0,"projects":0},"recentActivity":[]}""", "day"); throw new Exception("Mixed ranges"); } catch (JsonException) { }
Console.WriteLine("Windows model checks passed (missing/zero, cache privacy, ranges, freshness, account windows, Suno credits).");

var prefs = new TrayPreferences("invalid", "unknown", false, true).Validated();
Check(prefs == new TrayPreferences(ShowSuno: false), "Unknown preferences use Lime and 30 days");
Check(TrayPalette.All.Length == 6 && TrayPalette.All.Select(p => p.Accent).Distinct().Count() == 6, "Six theme previews");
Check(new TrayPreferences("Coral", "week", false, false).Validated() is { Theme:"Coral", Period:"week", ShowRecent:false }, "Keep known preferences");
var range = Summary.Parse("""
    {"schemaVersion":1,"generatedAt":"2026-12-23T11:55:00Z","period":"week","timezone":"UTC",
     "metrics":{"tokens":42,"tokensKnowledge":"partial","commits":2,"pushes":1,"activeDays":1,"projects":1},
     "recentActivity":[{"eventId":"private","projectName":"Demo","summary":"Test","eventType":"git.commit.discovered","occurredAt":"2026-12-23T11:54:00Z","prompt":"private"}]}
    ""","week");
var serialized = JsonSerializer.Serialize(range, Snapshot.Json);
Check(!serialized.Contains("private"), "Summary cache omits raw IDs and unknown fields");
var ranges = new RangeCache();
ranges.Save(Summary.Parse(serialized,"week"));
Check(ranges.Read("week","UTC") is { Metrics.TokensKnowledge:"partial", RecentActivity:[{ ProjectName:"Demo" }] }, "Round trip saved totals and projects");
Check(ranges.Read("day","UTC") == null && ranges.Read("week","America/Denver") == null, "Never reuse an unrelated period or timezone");
ranges.Save(range with { GeneratedAt = null, Period = "day" });
Check(ranges.Read("day","UTC") == null, "No saved range of unknown age");
try { JsonSerializer.Deserialize<UsageWindow>("{}", Snapshot.Json); throw new Exception("Missing usage reported as 100%"); } catch (JsonException) { }
ActivityTests.Run();
UsageTests.Run();
Console.WriteLine("Dashboard activity, usage, preferences and range cache checks passed.");
