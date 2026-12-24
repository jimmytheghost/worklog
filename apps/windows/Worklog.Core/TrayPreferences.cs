namespace Worklog.Core;

public sealed record TrayPreferences(string Theme = "Lime", string Period = "month",
    bool ShowSuno = true, bool ShowRecent = true)
{
    public static readonly string[] Periods = ["day", "week", "month", "year", "all"];

    public TrayPreferences Validated() => this with
    {
        Theme = TrayPalette.For(Theme).Name,
        Period = Periods.Contains(Period) ? Period : "month"
    };
}

public sealed record TrayPalette(string Name, string Accent, string Surface, string Card)
{
    public static readonly TrayPalette[] All = [
        new("Lime", "#BCF776", "#070B0F", "#0D1319"),
        new("Neon blue", "#55DBFF", "#050C14", "#0B1723"),
        new("Violet", "#C0A0FF", "#0B0913", "#151222"),
        new("Coral", "#FF907F", "#10090C", "#1C1318"),
        new("Amber", "#FFCA62", "#100D08", "#1A1711"),
        new("Mono", "#FFFFFF", "#090909", "#141414")
    ];
    public static TrayPalette For(string name) => All.FirstOrDefault(p => p.Name == name) ?? All[0];
}
