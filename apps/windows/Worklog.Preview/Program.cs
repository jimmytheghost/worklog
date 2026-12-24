using System.IO;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Worklog.App;
using Worklog.Core;

// Render the real WPF controls without starting a tray, service, collector or cache.
internal static class Program
{
    [STAThread]
    private static void Main()
    {
        var app = new App();
        app.InitializeComponent();
        var now = DateTimeOffset.UtcNow;
        string Time(int seconds) => now.AddSeconds(seconds).ToString("O");
        int[] values = [3,7,5,0,11,14,8,3,5,7,6,11,19,14,9,4,3,9,8,5,9,15,12,6,7,11,22,17,9,14];
        var days = Enumerable.Range(0, 90).Select(i =>
        {
            int n = values[i % 30];
            return new DayActivity(new DateOnly(2026,12,24).AddDays(i - 89).ToString("yyyy-MM-dd"),
                n, n / 3, n / 2, n / 2, n * 104000, Math.Min(5, n / 3));
        }).ToArray();
        var account = new Account(Time(-120), "Pro",
            [new("codex", null, new(22, 300, Time(8280)), new(54, 10080, Time(280800)))], null, null, null);
        var suno = new SunoAccount("connected", new SunoCredits("monthly", 6400, 10000, Time(1083600), Time(-120),
            null, 3600, null, null, null, null, null, null));
        var data = new Snapshot(1, Time(0), "UTC", [new("commits", 1, "fresh", "partial")],
            [new("codex_account", "connected", "fresh", null, Time(-125))], null, account, days, suno);
        var totals = new Totals(values.Sum() * 104000, values.Sum(), values.Sum(n => n / 3), 29, 5,
            values.Sum(n => n / 2), values.Sum(n => n / 2), "partial");
        var month = new Summary(1, "month", "UTC", totals, [
            new(null, "git.commit.discovered", Time(-480), "Refine the tray", "Worklog"),
            new(null, "github.push.observed", Time(-1440), "Push", "Field Notes"),
            new(null, "github.push.observed", Time(-3200), "Push", "Worklog")], Time(0));
        Directory.CreateDirectory("tray-previews");
        foreach (var palette in TrayPalette.All)
        {
            using var window = new MainWindow(data, month, new(palette.Name));
            window.ShowActivated = false;
            window.Show();
            Capture(window, "overview", "Show Heatmap", palette.Name);
            window.ViewButton.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
            Capture(window, "heatmap", "Show Overview", palette.Name);
            window.ViewButton.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
            if (AutomationProperties.GetName(window.ViewButton) != "Show Heatmap") throw new Exception("Return failed");
            Click(window, "usage-details");
            Click(window, "usage-details");
            window.ViewButton.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
            Click(window, "day:2026-12-21");
            window.ViewButton.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
            window.ViewButton.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
            window.UpdateLayout();
            if (!Find(window.ContentPanel, "day:2026-12-21")!.IsTabStop) throw new Exception("Lost selected date");
            window.Hide();
        }
        app.Shutdown();
    }

    private static Button? Find(DependencyObject element, string key)
    {
        if (element is Button button && button.Tag as string == key) return button;
        for (var i = 0; i < VisualTreeHelper.GetChildrenCount(element); i++)
            if (Find(VisualTreeHelper.GetChild(element, i), key) is { } child) return child;
        return null;
    }

    private static void Click(MainWindow window, string key)
    {
        window.UpdateLayout();
        var button = Find(window.ContentPanel, key) ?? throw new Exception("Missing control " + key);
        button.RaiseEvent(new RoutedEventArgs(Button.ClickEvent));
    }

    private static void Capture(MainWindow window, string view, string label, string theme)
    {
        window.UpdateLayout();
        if (AutomationProperties.GetName(window.ViewButton) != label ||
            !AutomationProperties.GetName(window.ThemeButton).EndsWith(theme))
            throw new Exception("Unexpected view or theme");
        var panel = (FrameworkElement)window.Content;
        int width = (int)Math.Ceiling(panel.ActualWidth), height = (int)Math.Ceiling(panel.ActualHeight);
        if (width != 396 || height < 400 || height > 760) throw new Exception($"Unexpected size {width} × {height}");
        var image = new RenderTargetBitmap(2 * width, 2 * height, 192, 192, System.Windows.Media.PixelFormats.Pbgra32);
        image.Render(panel);
        var encoder = new PngBitmapEncoder();
        encoder.Frames.Add(BitmapFrame.Create(image));
        var file = $"tray-previews/windows-{view}-{theme.ToLowerInvariant().Replace(' ', '-')}.png";
        using var stream = File.Create(file);
        encoder.Save(stream);
        Console.WriteLine($"{file} · {width} × {height} · scroll {window.Scroller.ScrollableHeight}");
    }
}
