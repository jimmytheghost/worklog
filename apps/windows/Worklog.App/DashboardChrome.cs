using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Media;
using Worklog.Core;
using Button = System.Windows.Controls.Button;
using Brush = System.Windows.Media.Brush;
using ShapePath = System.Windows.Shapes.Path;
using Orientation = System.Windows.Controls.Orientation;
using HorizontalAlignment = System.Windows.HorizontalAlignment;

namespace Worklog.App;

public partial class MainWindow
{
    private static Brush Paint(string hex) => (Brush)new BrushConverter().ConvertFromString(hex)!;
    private void ApplyTheme()
    {
        var palette = TrayPalette.For(theme);
        var mono = theme == "Mono";
        Resources["Mint"] = Paint(palette.Accent);
        Resources["Surface"] = Paint(palette.Surface);
        Resources["Card"] = Paint(palette.Card);
        Resources["Line"] = Paint(mono ? "#26FFFFFF" : "#26B6D2E0");
        Resources["Muted"] = Paint(mono ? "#B4B4B4" : "#A0AFBC");
        Resources["Commits"] = mono ? Brush("Text") : Paint(theme == "Neon blue" ? "#BCF776" : "#51D8FF");
        Resources["Pushes"] = mono ? Brush("Muted") : Paint("#898EFF");
        Resources["Tokens"] = mono ? Brush("Text") : Paint(theme == "Violet" ? "#BCF776" : "#DF99FF");
        Resources["Agents"] = mono ? Brush("Muted") : Paint("#48E3BC");
        Resources["Subagents"] = mono ? Brush("Text") : Paint(theme == "Coral" ? "#BCF776" : "#FF8E9C");
        Resources["Projects"] = mono ? Brush("Muted") : Paint(theme == "Amber" ? "#BCF776" : "#FFC47D");
        ThemeButton.ToolTip = "Color theme · " + theme;
        AutomationProperties.SetName(ThemeButton, "Color theme · " + theme);
    }

    private System.Windows.Controls.ContextMenu TrayMenu() => new()
    {
        Style = (Style)FindResource("TrayMenu"), Foreground = Brush("Text"), Background = Brush("Card"),
        BorderBrush = Brush("Line"), Placement = System.Windows.Controls.Primitives.PlacementMode.Bottom
    };

    private void Theme_Click(object sender, RoutedEventArgs args)
    {
        var menu = TrayMenu();
        menu.PlacementTarget = ThemeButton;
        foreach (var palette in TrayPalette.All)
        {
            var ink = Paint(palette.Accent);
            var preview = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(2, 4, 8, 4) };
            preview.Children.Add(new ShapePath {
                Data = Geometry.Parse("M1,13 C6,13 6,7 11,7 S15,11 20,11 C26,11 26,3 32,3 S38,9 43,9 C48,9 48,5 52,5"),
                Stroke = ink, StrokeThickness = 2, Width = 60, Height = 16
            });
            preview.Children.Add(new TextBlock { Text = palette.Name, Foreground = ink,
                FontFamily = new System.Windows.Media.FontFamily("Consolas"), FontSize = 13 });
            var item = new MenuItem { Header = preview, IsChecked = palette.Name == theme, Foreground = ink };
            AutomationProperties.SetName(item, palette.Name);
            item.Click += (_, _) => { theme = palette.Name; ApplyTheme(); SavePreferences(); Render(); };
            menu.Items.Add(item);
        }
        menu.IsOpen = true;
    }

    private FrameworkElement ActivityIcon(bool grid)
    {
        if (!grid) return new ShapePath {
            Width = 16, Height = 16, Stroke = Brush("Mint"), StrokeThickness = 1.6,
            Data = Geometry.Parse("M0,9 H4 L6,2 L10,14 L12,7 L14,9 H16")
        };
        var dots = new System.Windows.Controls.Primitives.UniformGrid { Columns = 3, Width = 16, Height = 16 };
        foreach (var side in new double[] { 2, 3, 4, 3, 4, 2, 4, 2, 3 })
            dots.Children.Add(new Border { Width = side, Height = side, Background = Brush("Mint"), CornerRadius = new CornerRadius(1.5) });
        return dots;
    }

    private void View_Click(object sender, RoutedEventArgs e)
    {
        settings = sources = false;
        heatmap = !heatmap;
        Render();
        Scroller.ScrollToTop();
    }

    private void Health_Click(object sender, RoutedEventArgs e)
    {
        settings = false;
        sources = !sources;
        Render();
        Scroller.ScrollToTop();
    }

    private void RenderRecent(Summary? data, string timezone)
    {
        var items = data?.RecentActivity.Where(a => a.EventType is "git.commit.discovered" or "github.push.observed").ToArray();
        var header = new DockPanel { Margin = new Thickness(5, 0, 5, 6) };
        if (items is { Length: > 2 })
        {
            var more = Action(expandedRecent ? "Show less" : $"Show {items.Length}", () => {
                expandedRecent = !expandedRecent; Render();
            }, focusKey: "recent");
            DockPanel.SetDock(more, Dock.Right);
            header.Children.Add(more);
        }
        var title = Text("Recent work", 15);
        title.FontWeight = FontWeights.SemiBold;
        header.Children.Add(title);
        ContentPanel.Children.Add(header);
        if (items is not { Length: > 0 })
        {
            ContentPanel.Children.Add(Text(data is null ? "Selected range unavailable." : "No commits or pushes in this range.", 11, "Muted"));
            return;
        }
        foreach (var item in items.Take(expandedRecent ? items.Length : 2))
        {
            var push = item.EventType == "github.push.observed";
            var row = new DockPanel { Margin = new Thickness(5, 3, 5, 3), ToolTip = item.Summary + "\n" + Display.Timestamp(item.OccurredAt, timezone, true) };
            var when = Text((push ? "Push" : "Commit") + " · " + Age(item.OccurredAt), 11, "Muted");
            DockPanel.SetDock(when, Dock.Right);
            row.Children.Add(when);
            row.Children.Add(Text(push ? "↑   " : "●   ", 12, push ? "Pushes" : "Commits"));
            var name = Text(item.ProjectName ?? item.Summary, 13);
            name.TextWrapping = TextWrapping.NoWrap;
            name.TextTrimming = TextTrimming.CharacterEllipsis;
            name.FontWeight = FontWeights.SemiBold;
            row.Children.Add(name);
            ContentPanel.Children.Add(row);
            if (expandedRecent && item.ProjectName != null) ContentPanel.Children.Add(Text(item.Summary, 11, "Muted"));
        }
    }

    private static string Age(string? value)
    {
        if (!DateTimeOffset.TryParse(value, out var instant)) return "time unknown";
        var span = DateTimeOffset.UtcNow - instant;
        return span.TotalMinutes < -1 ? "check clock" : span.TotalMinutes < 1 ? "just now"
            : span.TotalHours < 1 ? $"{(int)span.TotalMinutes}m ago"
            : span.TotalDays < 1 ? $"{(int)span.TotalHours}h ago" : $"{(int)span.TotalDays}d ago";
    }
}
