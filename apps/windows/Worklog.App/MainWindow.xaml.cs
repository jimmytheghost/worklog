using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Text.Json;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Threading;
using Microsoft.Win32;
using Worklog.Core;
using Button = System.Windows.Controls.Button;
using Brush = System.Windows.Media.Brush;

namespace Worklog.App;

public partial class MainWindow : Window, IDisposable
{
    private Snapshot? snapshot;
    private Summary? summary;
    private string period = "month", mode = "All", theme = "Lime";
    private bool heatmap, expandedRecent, sources, savedRange, reloadRange;
    private bool showRecent = true, showSuno = true;
    private readonly RangeCache ranges = new();
    private readonly bool sample;
    private static readonly string PreferencesPath = Path.Combine(LocalService.DataDirectory, "tray.json");
    private static string RangePath(string value) => Path.Combine(LocalService.DataDirectory, $"summary-{value}.json");
    private string? selectedDay;
    private bool busy, settings, cached;
    private string? error;
    private DateTimeOffset ignoreDeactivationUntil;
    private readonly DispatcherTimer timer;
    private static readonly string CachePath = Path.Combine(LocalService.DataDirectory, "snapshot.json");
    private const string StartupKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    public bool AutoHide { get; set; } = true;
    public MainWindow() : this(null, null, new()) { }

    internal MainWindow(Snapshot? demo, Summary? totals, TrayPreferences defaults)
    {
        InitializeComponent();
        sample = demo != null;
        var prefs = defaults;
        if (sample) { snapshot = demo; summary = totals; }
        else
        {
            prefs = Load(PreferencesPath, data => JsonSerializer.Deserialize<TrayPreferences>(data, Snapshot.Json)) ?? defaults;
            snapshot = Load(CachePath, Snapshot.Parse);
            cached = snapshot != null;
            foreach (var key in TrayPreferences.Periods)
                if (Load(RangePath(key), data => Summary.Parse(data, key)) is { } item) ranges.Save(item);
        }
        (theme, period, showSuno, showRecent) = prefs.Validated();
        if (!sample) RestoreSummary();
        ApplyTheme();
        Deactivated += (_, _) => { if (AutoHide && DateTimeOffset.UtcNow >= ignoreDeactivationUntil) Hide(); };
        PreviewKeyDown += (_, e) => { if (e.Key == System.Windows.Input.Key.Escape) Hide(); };
        SizeChanged += (_, _) => { if (IsVisible) Position(); };
        Closing += (_, e) => { e.Cancel = true; Hide(); };
        timer = new DispatcherTimer { Interval = TimeSpan.FromSeconds(30) };
        timer.Tick += async (_, _) => await RefreshAsync(false);
        if (!sample) timer.Start();
        Render();
    }
    private static T? Load<T>(string file, Func<string, T?> read) where T : class
    {
        try { return read(File.ReadAllText(file)); }
        catch (Exception e) when (e is IOException or JsonException or UnauthorizedAccessException) { return null; }
    }

    private void SavePreferences()
    {
        if (sample) return;
        try
        {
            Directory.CreateDirectory(LocalService.DataDirectory);
            File.WriteAllText(PreferencesPath + ".tmp", JsonSerializer.Serialize(new TrayPreferences(theme, period, showSuno, showRecent), Snapshot.Json));
            File.Move(PreferencesPath + ".tmp", PreferencesPath, true);
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException) { error = "Preferences could not be saved"; }
    }

    private void RestoreSummary()
    {
        summary = snapshot == null ? null : ranges.Read(period, snapshot.Timezone);
        savedRange = summary != null;
    }

    private void ChangePeriod(string value)
    {
        if (period == value) return;
        period = value;
        expandedRecent = false;
        SavePreferences();
        RestoreSummary();
        Render();
        if (busy) reloadRange = true;
        else _ = RefreshAsync(false);
    }

    public void ShowNearTaskbar()
    {
        ignoreDeactivationUntil = DateTimeOffset.UtcNow.AddMilliseconds(400);
        MaxHeight = Math.Min(760, SystemParameters.WorkArea.Height - 20);
        Scroller.MaxHeight = Math.Max(120, MaxHeight - 125);
        Show(); UpdateLayout(); Position(); Activate();
    }
    private void Position()
    {
        var area = SystemParameters.WorkArea;
        Left = Math.Max(area.Left + 8, area.Right - ActualWidth - 10);
        Top = Math.Max(area.Top + 8, area.Bottom - ActualHeight - 10);
    }
    public async Task RefreshAsync(bool sync)
    {
        if (busy || sample) return;
        busy = true; RefreshButton.IsEnabled = false;
        Status.Text = sync ? "Refreshing sources…" : "Reading local ledger…";
        try
        {
            await LocalService.EnsureAsync();
            if (sync)
            {
                using var request = new HttpRequestMessage(HttpMethod.Post, "api/sync");
                request.Headers.Add("Prefer", "respond-async");
                using var response = await LocalService.Client.SendAsync(request);
                response.EnsureSuccessStatusCode();
            }
            var next = Snapshot.Parse(await LocalService.Client.GetStringAsync("api/snapshot"));
            snapshot = next; cached = false; error = null;
            RestoreSummary();
            try
            {
                var requested = period;
                var nextSummary = Summary.Parse(await LocalService.Client.GetStringAsync($"api/summary?period={requested}"), requested);
                if (nextSummary.Timezone != next.Timezone) throw new JsonException("Unexpected reporting timezone");
                ranges.Save(nextSummary);
                if (period == requested) { summary = nextSummary; savedRange = false; }
            }
            catch (Exception e) when (e is HttpRequestException or JsonException or TaskCanceledException)
            { error = "Range refresh failed"; }
            try
            {
                Directory.CreateDirectory(LocalService.DataDirectory);
                await File.WriteAllTextAsync(CachePath + ".tmp", JsonSerializer.Serialize(next, Snapshot.Json));
                File.Move(CachePath + ".tmp", CachePath, true);
                if (!savedRange && summary is { GeneratedAt: not null } fresh)
                {
                    var file = RangePath(fresh.Period);
                    await File.WriteAllTextAsync(file + ".tmp", JsonSerializer.Serialize(fresh, Snapshot.Json));
                    File.Move(file + ".tmp", file, true);
                }
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException) { error = "Snapshot is live · offline cache could not be saved"; }
            using var health = JsonDocument.Parse(await LocalService.Client.GetStringAsync("health"));
            var states = new[] { "githubSync", "codexSync", "codexAccountSync", "sunoSync" }
                .Select(k => health.RootElement.TryGetProperty(k, out var state) ? state.GetString() : null).ToArray();
            // A collector can finish between the snapshot and health requests.
            timer.Interval = TimeSpan.FromSeconds(sync || states.Contains("running") ? 2 : 30);
            if (states.Contains("running")) error = "Refreshing sources · showing available data";
            else if (states.Contains("failed")) error = "Some sources failed · showing available data";
        }
        catch (Exception e) when (e is IOException or HttpRequestException or JsonException or TaskCanceledException or System.ComponentModel.Win32Exception or UnauthorizedAccessException)
        { cached = snapshot is not null; error = cached ? "Offline" : "Service unavailable"; RestoreSummary(); }
        finally
        {
            busy = false; RefreshButton.IsEnabled = true; Render();
            if (reloadRange) { reloadRange = false; _ = RefreshAsync(false); }
        }
    }
    private Brush Brush(string key) => (Brush)FindResource(key);
    private TextBlock Text(string text, double size = 12, string color = "Text") => new() { Text = text, FontSize = size, Foreground = Brush(color), TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, 2, 0, 2) };
    private StackPanel Card()
    {
        var panel = new StackPanel();
        ContentPanel.Children.Add(new Border { Background = Brush("Card"), BorderThickness = new Thickness(1), BorderBrush = Brush("Line"), CornerRadius = new CornerRadius(15), Padding = new Thickness(12), Margin = new Thickness(0, 0, 0, 10), Child = panel });
        return panel;
    }
    private Button Action(string label, Action action, bool selected = false, string? focusKey = null)
    {
        var button = new Button { Content = label, Tag = focusKey, Margin = new Thickness(0, 0, 4, 0), FontSize = 11, FontFamily = new System.Windows.Media.FontFamily("Consolas"), Padding = new Thickness(6, 5, 6, 5) };
        if (selected) { button.Background = Brush("Mint"); button.Foreground = Brush("Surface"); }
        button.Click += (_, _) => action(); return button;
    }
    private void Render()
    {
        var focusKey = IsKeyboardFocusWithin
            ? (System.Windows.Input.Keyboard.FocusedElement as Button)?.Tag as string
            : null;
        RenderContent();
        if (focusKey is not null)
            Dispatcher.BeginInvoke(DispatcherPriority.Input, new System.Action(() =>
                FindButtons(ContentPanel).FirstOrDefault(button => button.Tag as string == focusKey)?.Focus()));
    }
    private static IEnumerable<Button> FindButtons(DependencyObject parent)
    {
        if (parent is Button button) yield return button;
        for (var index = 0; index < VisualTreeHelper.GetChildrenCount(parent); index++)
            foreach (var child in FindButtons(VisualTreeHelper.GetChild(parent, index))) yield return child;
    }
    private void RenderContent()
    {
        ContentPanel.Children.Clear();
        var destination = heatmap ? "Overview" : "Heatmap";
        ViewButton.Content = ActivityIcon(!heatmap);
        ViewButton.ToolTip = destination;
        System.Windows.Automation.AutomationProperties.SetName(ViewButton, "Show " + destination);
        var stamp = snapshot?.Sources.Select(s => DateTimeOffset.TryParse(s.LastSucceededAt, out var t) ? t : (DateTimeOffset?)null).Max();
        Status.Text = error ?? (snapshot == null ? "Waiting for service" : "Updated " + Age(stamp?.ToString("O") ?? snapshot.GeneratedAt));
        if (cached) Status.Text = (error == "Offline" ? "Offline · " : "") + "Saved snapshot · " + Age(snapshot?.GeneratedAt);
        else if (error == null && snapshot?.Sources.Any(s => s.Freshness == "stale" || s.Status == "failed") == true)
            Status.Text = "Check sources · " + Status.Text;
        if (settings) { RenderSettings(); return; }
        if (snapshot is null)
        {
            ContentPanel.Children.Add(Text("Use Refresh to start the local Worklog service.", 13, "Muted"));
            return;
        }
        if (sources)
        {
            var info = Card();
            info.Children.Add(Text("Source health · " + snapshot.Timezone, 13));
            info.Children.Add(Text("Snapshot · " + Display.Timestamp(snapshot.GeneratedAt, snapshot.Timezone, true), 11, "Muted"));
            foreach (var source in snapshot.Sources)
                info.Children.Add(Text(Display.SourceLabel(source) + " · " + Age(source.LastSucceededAt), 11, "Muted"));
            if (cached && error != null) info.Children.Add(Text(error, 11, "Muted"));
        }
        if (savedRange) ContentPanel.Children.Add(Text("Saved range · " + Age(summary?.GeneratedAt), 11, "Muted"));
        RenderActivity();
        RenderUsage();
        if (showRecent) RenderRecent(summary, snapshot.Timezone);
    }

    private void Preference(string name, bool value, Action<bool> set)
    {
        var box = new System.Windows.Controls.CheckBox { Content = name, IsChecked = value, Foreground = Brush("Text"), Margin = new Thickness(0, 6, 0, 6) };
        box.Click += (_, _) => { set(box.IsChecked == true); SavePreferences(); };
        ContentPanel.Children.Add(box);
    }
    public void ShowSettings() { settings = true; Render(); Scroller.ScrollToTop(); }
    private void RenderSettings()
    {
        ContentPanel.Children.Add(Action("‹ Back", () => { settings = false; Render(); }));
        ContentPanel.Children.Add(Text("Settings", 20));
        Preference("Show Suno credits", showSuno, value => showSuno = value);
        Preference("Show recent work", showRecent, value => showRecent = value);
        var startup = new System.Windows.Controls.CheckBox { Content = "Start Worklog with Windows", Foreground = Brush("Text"), Margin = new Thickness(0, 12, 0, 12) };
        var command = $"\"{Environment.ProcessPath}\" --startup";
        try { using var key = Registry.CurrentUser.OpenSubKey(StartupKey); startup.IsChecked = key?.GetValue("Worklog") as string == command; }
        catch (Exception e) when (e is UnauthorizedAccessException or System.Security.SecurityException or IOException) { ContentPanel.Children.Add(Text("Startup setting unavailable", 11, "Muted")); }
        startup.Click += (_, _) =>
        {
            try { using var key = Registry.CurrentUser.CreateSubKey(StartupKey); if (startup.IsChecked == true) key.SetValue("Worklog", command); else key.DeleteValue("Worklog", false); }
            catch (Exception e) when (e is UnauthorizedAccessException or System.Security.SecurityException or IOException) { startup.IsChecked = false; Status.Text = "Could not update Windows startup"; }
        };
        ContentPanel.Children.Add(startup);
        ContentPanel.Children.Add(Text("Local tokens are observed session counters, separate from account limits. Push and agent history are partial.", 11, "Muted"));
        ContentPanel.Children.Add(Text("Worklog for Windows", 14));
        ContentPanel.Children.Add(Text("A local work ledger. Shared as-is.\n\nOne local service at 127.0.0.1:4317. Quitting the tray leaves the service running.\n\nGitHub: gh auth login\nCodex: codex login\n\nReporting timezone: " + (snapshot?.Timezone ?? "America/Denver") + "\nSet SERVICE_TIMEZONE before starting the service to change it.\n\nSnapshots: " + LocalService.DataDirectory + "\nLedger: ~/.agent-dashboard\n\nLocal metadata only. No telemetry.", 11, "Muted"));
    }
    public static void OpenWebsite() => Process.Start(new ProcessStartInfo("https://jimmyweber.com/worklog") { UseShellExecute = true });
    private void Settings_Click(object sender, RoutedEventArgs e) { settings = !settings; Render(); Scroller.ScrollToTop(); }
    private async void Refresh_Click(object sender, RoutedEventArgs e) => await RefreshAsync(true);
    private void Website_Click(object sender, RoutedEventArgs e) => OpenWebsite();
    private void Quit_Click(object sender, RoutedEventArgs e) => System.Windows.Application.Current.Shutdown();
    public void Dispose() { timer.Stop(); }
}
