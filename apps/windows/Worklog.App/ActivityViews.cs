using System.Globalization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Effects;
using System.Windows.Shapes;
using Worklog.Core;
using Brush = System.Windows.Media.Brush;
using Brushes = System.Windows.Media.Brushes;
using Button = System.Windows.Controls.Button;
using Color = System.Windows.Media.Color;
using ContextMenu = System.Windows.Controls.ContextMenu;
using FontFamily = System.Windows.Media.FontFamily;
using HorizontalAlignment = System.Windows.HorizontalAlignment;
using MenuItem = System.Windows.Controls.MenuItem;
using Orientation = System.Windows.Controls.Orientation;
using Path = System.Windows.Shapes.Path;
using Point = System.Windows.Point;
using Reading = Worklog.Core.ActivitySeries.Reading;
using Sample = Worklog.Core.ActivitySeries.Sample;

namespace Worklog.App;

public partial class MainWindow
{
    private string? trendMetric;
    private static readonly FontFamily ActivityFont = new("Cascadia Mono, Consolas");
    private static readonly (string Key, string Title)[] ActivityRanges =
        [("day", "Today"), ("week", "7 days"), ("month", "30 days"), ("year", "Year"), ("all", "All")];

    private TextBlock ActivityText(string label, string color = "Muted", double size = 11)
    {
        var text = Text(label, size, color);
        text.FontFamily = ActivityFont;
        text.Margin = new Thickness(0);
        text.TextWrapping = TextWrapping.NoWrap;
        text.VerticalAlignment = VerticalAlignment.Center;
        return text;
    }

    private Brush TintActivity(string key, double opacity)
    {
        var brush = Brush(key).Clone();
        brush.Opacity = opacity;
        return brush;
    }

    private Border ActivityRule() => new() { Height = 1, Margin = new Thickness(-12, 0, -12, 0), Background = Brush("Line") };

    private static StackPanel ActivityRow() => new() { Orientation = Orientation.Horizontal, VerticalAlignment = VerticalAlignment.Center };

    private StackPanel MetricLabel(string key, bool muted = false)
    {
        var row = ActivityRow();
        row.Children.Add(new Ellipse { Fill = Brush(key), Width = 6, Height = 6, Margin = new Thickness(0, 0, 5, 0) });
        row.Children.Add(ActivityText(key, muted ? "Muted" : key));
        return row;
    }

    private void RenderActivity()
    {
        if (snapshot is null) return;
        var panel = Card();
        var row = new DockPanel { Height = 31, Margin = new Thickness(0, 0, 0, 8) };
        var controls = heatmap ? HeatmapMenu() : RangeButtons();
        DockPanel.SetDock(controls, Dock.Right);
        row.Children.Add(controls);
        var heading = ActivityRow();
        heading.Children.Add(ActivityIcon(heatmap));
        var title = Text(heatmap ? "Heatmap" : "Overview", 16);
        title.Margin = new Thickness(7, 0, 0, 0);
        title.FontWeight = FontWeights.SemiBold;
        heading.Children.Add(title);
        row.Children.Add(heading);
        panel.Children.Add(row);
        if (heatmap) HeatmapBody(panel, ActivitySeries.Calendar(snapshot.DisplayedHeatmapDays));
        else OverviewBody(panel, snapshot);
    }

    private Button ActivityMenu(string label, string hint, string current, IEnumerable<(string Key, string Title)> choices,
        Action<string> choose, string focusKey)
    {
        var menu = new ContextMenu { Placement = PlacementMode.Bottom, Background = Brush("Card"),
            BorderBrush = Brush("Line"), Padding = new Thickness(4) };
        foreach (var (key, name) in choices)
        {
            var item = new MenuItem { Header = name, IsChecked = current == key, Foreground = Brush("Text") };
            item.Click += (_, _) => choose(key);
            menu.Items.Add(item);
        }
        var button = Action(label, () => menu.IsOpen = true, focusKey: focusKey);
        menu.PlacementTarget = button;
        button.FontFamily = ActivityFont;
        button.Foreground = Brush("Mint");
        button.Padding = new Thickness(6, 3, 6, 3);
        button.Margin = new Thickness(0);
        button.FontSize = 12;
        button.ToolTip = hint;
        AutomationProperties.SetName(button, hint);
        return button;
    }

    private StackPanel HeatmapMenu()
    {
        var row = ActivityRow();
        row.Children.Add(ActivityText("90 days"));
        string[] modes = ["All", "Commit", "Push", "Both", "Agents", "Subagents", "Tokens"];
        var button = ActivityMenu("⌄ " + mode, "Heatmap metric · " + mode, mode, modes.Select(key => (key, key)),
            key => { mode = key; Render(); }, "heatmap-mode");
        button.ToolTip = "All combines commits, pushes, agents and subagents. Both combines commits and pushes.";
        row.Children.Add(button);
        return row;
    }

    private FrameworkElement RangeButtons()
    {
        var row = ActivityRow();
        foreach (var (key, name) in ActivityRanges.Take(3))
        {
            var button = Action(name, () => ChangePeriod(key), focusKey: "range:" + key);
            button.FontFamily = ActivityFont;
            button.FontSize = 11;
            button.Foreground = Brush(key == period ? "Mint" : "Muted");
            button.Height = 24;
            button.Margin = new Thickness(0);
            button.Padding = new Thickness(7, 0, 7, 0);
            if (key == period)
            {
                button.Background = TintActivity("Mint", .13);
                button.BorderThickness = new Thickness(1);
                button.BorderBrush = TintActivity("Mint", .26);
                AutomationProperties.SetItemStatus(button, "Selected");
            }
            row.Children.Add(button);
        }
        var label = period switch { "year" => "Year ⌄", "all" => "All ⌄", _ => "⌄" };
        row.Children.Add(ActivityMenu(label, "All activity ranges · " + period, period, ActivityRanges,
            key => ChangePeriod(key), "range:options"));
        return new Border
        {
            Child = row, Background = TintActivity("Text", .035), CornerRadius = new CornerRadius(9),
            Padding = new Thickness(2), BorderThickness = new Thickness(1), BorderBrush = Brush("Line")
        };
    }

    private void OverviewBody(StackPanel panel, Snapshot data)
    {
        string[] keys = ["Tokens", "Commits", "Pushes", "Agents", "Subagents", "Projects", "Active"];
        var totals = keys.ToDictionary(key => key, key => ActivitySeries.Total(data, summary, period, key));
        var metrics = new UniformGrid { Columns = 4, Height = 65, Margin = new Thickness(-12, 0, -12, 0) };
        foreach (var key in keys.Take(4)) metrics.Children.Add(TrendButton(key, totals[key], false));
        panel.Children.Add(ActivityRule());
        panel.Children.Add(metrics);
        panel.Children.Add(ActivityRule());
        var samples = ActivitySeries.Trend(data.DisplayedHeatmapDays, period, trendMetric);
        panel.Children.Add(TrendPlot(samples, totals.Values.Any(r => r.Partial)));
        panel.Children.Add(ActivityRule());

        var footer = new DockPanel { Height = 25, Margin = new Thickness(0, 6, 0, -6) };
        footer.Children.Add(TrendButton("Subagents", totals["Subagents"], true));
        var active = totals["Active"];
        var denominator = period switch { "day" => "/1", "week" => "/7", "month" => "/30", _ => "" };
        var row = ActivityRow();
        row.Children.Add(ActivityText("Active "));
        row.Children.Add(ActivityText(active.Value is null ? "—" : Display.Number(active.Value) + denominator +
            (active.Partial ? "*" : ""), "Mint"));
        row.ToolTip = "Days with a commit or push · " + active.Detail;
        DockPanel.SetDock(row, Dock.Right);
        footer.Children.Add(row);
        var projects = TrendButton("Projects", totals["Projects"], true);
        projects.HorizontalAlignment = HorizontalAlignment.Center;
        footer.Children.Add(projects);
        panel.Children.Add(footer);
    }

    private Button TrendButton(string key, Reading reading, bool compact)
    {
        bool selected = trendMetric == key;
        var button = Action(key, () => { trendMetric = selected ? null : key; Render(); }, focusKey: "trend:" + key);
        button.Margin = button.Padding = new Thickness(0);
        button.HorizontalContentAlignment = HorizontalAlignment.Stretch;
        var stack = compact ? ActivityRow() : new StackPanel();
        stack.Children.Add(MetricLabel(key, compact && !selected));
        var amount = compact ? ActivityText(" " + Display.Number(reading.Value), "Text") : Text(Display.Number(reading.Value), 22);
        if (!compact)
        {
            amount.FontWeight = FontWeights.SemiBold;
            amount.Margin = new Thickness(0, 2, 0, 0);
            amount.TextWrapping = TextWrapping.NoWrap;
        }
        var number = ActivityRow();
        number.Children.Add(amount);
        if (reading.Partial)
        {
            var star = ActivityText("*", "Muted", 10);
            star.VerticalAlignment = VerticalAlignment.Top;
            number.Children.Add(star);
        }
        stack.Children.Add(new Viewbox { Child = number, StretchDirection = StretchDirection.DownOnly,
            HorizontalAlignment = HorizontalAlignment.Left });
        button.Content = new Border
        {
            Child = stack, Padding = compact ? new Thickness(0) : new Thickness(12, 0, 0, 0),
            BorderBrush = Brush(key), BorderThickness = new Thickness(0, 0, 0, selected ? 2 : 0)
        };
        if (selected) button.Background = TintActivity(key, .06);
        var name = (key == "Tokens" ? "Observed tokens" : key) + " · " + reading.Detail;
        AutomationProperties.SetName(button, name);
        button.ToolTip = name + (selected ? " · Show overall activity" : " · Show daily trend");
        return button;
    }

    private StackPanel TrendPlot(Sample[] samples, bool partial)
    {
        var tone = trendMetric ?? "Mint";
        string title = trendMetric switch { null => "Overall activity", "Tokens" => "Observed tokens", _ => trendMetric };
        string prefix = summary is null ? "No totals · " : partial || samples.Any(s => s.Partial) ? "* Partial · " : "";
        string caption = $"{prefix}Last {ActivitySeries.TrendLength(period)} days";
        var plot = new StackPanel { Height = 140 };
        var header = new DockPanel { Height = 32,
            ToolTip = "Overall averages daily metrics relative to their own peaks. * Partial coverage or missing observations. Tokens are observed on this PC." };
        header.Children.Add(new Border { Width = 12, Height = 2, Background = Brush(tone), Margin = new Thickness(0, 0, 6, 0) });
        header.Children.Add(ActivityText(title, tone));
        var detail = ActivityText(caption);
        detail.TextAlignment = TextAlignment.Right;
        header.Children.Add(detail);
        plot.Children.Add(header);
        if (!samples.Any(s => s.Height.HasValue))
        {
            var empty = ActivityText("No daily readings for this period");
            empty.Margin = new Thickness(0, 34, 0, 0);
            empty.TextAlignment = TextAlignment.Center;
            plot.Children.Add(empty);
            return plot;
        }
        var canvas = new Canvas { Width = 344, Height = 80, Background = Brushes.Transparent };
        var points = samples.Select((s, i) => s.Height is double h
            ? new Point(7 + 330.0 * i / (samples.Length - 1), 73 - h * 66) : (Point?)null).ToArray();
        DrawTrend(canvas, points, tone);
        var marker = new Border { Width = 14, Height = 14, Background = TintActivity(tone, .2), CornerRadius = new CornerRadius(7),
            Child = new Ellipse { Width = 8, Height = 8, Fill = Brush(tone), Stroke = Brush("Card"), StrokeThickness = 1.6 } };
        canvas.Children.Add(marker);
        int index = samples.Length - 1;
        var button = new Button { Tag = "trend:plot", Cursor = System.Windows.Input.Cursors.Cross };
        button.Click += (_, _) => Inspect(button.IsMouseOver ? index : (index + 1) % samples.Length);
        button.Content = new Viewbox { Child = canvas, Stretch = Stretch.Fill };
        button.Padding = button.Margin = new Thickness(0);
        button.HorizontalContentAlignment = HorizontalAlignment.Stretch;
        button.Height = 80;
        AutomationProperties.SetHelpText(button, "Use left and right to inspect days. Home and End move to the first and last day.");
        void Inspect(int? target)
        {
            index = Math.Clamp(target ?? samples.Length - 1, 0, samples.Length - 1);
            var sample = samples[index];
            var amount = sample.Value is null ? "Unavailable" : trendMetric is null ?
                $"{sample.Value:0} / 100" : sample.Value.Value.ToString("N0", CultureInfo.InvariantCulture);
            var day = sample.Date.ToString("MMM d", CultureInfo.InvariantCulture);
            bool incomplete = sample.Value != null && sample.Partial;
            detail.Text = target == null ? caption : $"{day} · {amount}" + (incomplete ? "*" : "");
            AutomationProperties.SetName(button, $"{title} · {day} · {amount}" + (incomplete ? " (partial)" : ""));
            marker.Visibility = points[index] == null ? Visibility.Hidden : Visibility.Visible;
            if (points[index] is Point p) { Canvas.SetLeft(marker, p.X - 7); Canvas.SetTop(marker, p.Y - 7); }
        }
        Inspect(null);
        button.MouseMove += (_, e) => Inspect((int)Math.Round((e.GetPosition(canvas).X - 7) / 330 * (samples.Length - 1)));
        button.MouseLeave += (_, _) => Inspect(null);
        button.LostKeyboardFocus += (_, _) => Inspect(null);
        button.PreviewKeyDown += (_, e) =>
        {
            int? next = e.Key switch { Key.Left => index - 1, Key.Right => index + 1, Key.Home => 0, Key.End => samples.Length - 1, _ => null };
            if (next != null) { Inspect(next); e.Handled = true; }
        };
        plot.Children.Add(button);
        var ticks = new UniformGrid { Columns = samples.Length == 7 ? 4 : 5, Height = 28 };
        for (int i = 0; i < ticks.Columns; i++)
        {
            var day = samples[(samples.Length - 1) * i / (ticks.Columns - 1)].Date;
            var label = ActivityText(day.ToString("MMM d", CultureInfo.InvariantCulture), "Muted", 10);
            label.TextAlignment = i == 0 ? TextAlignment.Left : i == ticks.Columns - 1 ? TextAlignment.Right : TextAlignment.Center;
            ticks.Children.Add(label);
        }
        plot.Children.Add(ticks);
        return plot;
    }

    private void DrawTrend(Canvas canvas, Point?[] points, string tone)
    {
        foreach (var y in new[] { 7, 40, 73 })
            canvas.Children.Add(new Line { X2 = 344, Y1 = y, Y2 = y, Stroke = Brush("Line"), StrokeDashArray = new DoubleCollection { 3, 5 } });
        var color = ((SolidColorBrush)Brush(tone)).Color;
        var gradient = new LinearGradientBrush(Color.FromArgb(70, color.R, color.G, color.B), Color.FromArgb(0, color.R, color.G, color.B), 90);
        // Draw each uninterrupted run independently. Missing observations must remain visible gaps.
        for (int i = 0; i < points.Length; i++)
        {
            if (points[i] is not Point first) continue;
            if (i + 1 == points.Length || points[i + 1] == null)
            {
                var dot = new Ellipse { Fill = Brush(tone), Width = 5, Height = 5 };
                Canvas.SetLeft(dot, first.X - 2.5); Canvas.SetTop(dot, first.Y - 2.5);
                canvas.Children.Add(dot);
                continue;
            }
            var geometry = new StreamGeometry();
            using (var context = geometry.Open())
            {
                context.BeginFigure(first, true, false);
                var last = first;
                while (i + 1 < points.Length && points[i + 1] is Point next)
                {
                    var x = (last.X + next.X) / 2;
                    context.BezierTo(new Point(x, last.Y), new Point(x, next.Y), next, true, true);
                    last = next;
                    i++;
                }
                context.LineTo(new Point(last.X, 80), false, false);
                context.LineTo(new Point(first.X, 80), false, false);
            }
            geometry.Freeze();
            canvas.Children.Add(new Path { Data = geometry, Stroke = Brush(tone), StrokeThickness = 2.2, Fill = gradient,
                Effect = new DropShadowEffect { Color = color, BlurRadius = 8, Opacity = .45, ShadowDepth = 0 } });
        }
    }

    private void HeatmapBody(StackPanel panel, DayActivity[] days)
    {
        if (days.Length == 0)
        {
            var empty = ActivityText("Activity history is not available yet.");
            empty.TextAlignment = TextAlignment.Center;
            panel.Children.Add(new Border { Height = 233, Child = empty });
            return;
        }
        var start = DateOnly.ParseExact(days[0].Date, "yyyy-MM-dd", CultureInfo.InvariantCulture);
        int offset = ((int)start.DayOfWeek + 6) % 7;
        int weeks = (days.Length + offset + 6) / 7;
        var grid = new Grid { Height = 144, Margin = new Thickness(0, 0, 0, 13) };
        grid.ColumnDefinitions.Add(new ColumnDefinition { Width = new GridLength(26) });
        for (int i = 0; i < weeks; i++) grid.ColumnDefinitions.Add(new ColumnDefinition());
        for (int i = 0; i < 8; i++) grid.RowDefinitions.Add(new RowDefinition());
        void Add(FrameworkElement item, int column, int row)
        {
            Grid.SetColumn(item, column);
            Grid.SetRow(item, row);
            grid.Children.Add(item);
        }
        for (int i = 0; i < 7; i += 2)
            Add(ActivityText(start.AddDays(i + 7 - offset).ToString("ddd", CultureInfo.InvariantCulture), "Muted", 10), 0, i + 1);

        var readings = days.Select(day => ActivitySeries.Daily(day, mode)).ToArray();
        var peak = readings.Max(r => r.Value ?? 0);
        var tone = mode switch { "Commit" => "Commits", "Push" => "Pushes", "All" or "Both" => "Mint", _ => mode };
        var buttons = new Button[days.Length];
        var details = new Border { Height = 75 };
        var current = Array.FindIndex(days, d => d.Date == selectedDay);
        if (current < 0) current = days.Length - 1;
        void Select(int index)
        {
            if (index < 0 || index >= days.Length) return;
            buttons[current].IsTabStop = false;
            buttons[current].BorderBrush = Brushes.Transparent;
            current = index;
            buttons[index].IsTabStop = true;
            buttons[index].BorderBrush = Brush(tone);
            selectedDay = days[index].Date;
            details.Child = DayDetails(days[index], start.AddDays(index));
            buttons[index].Focus();
        }
        for (int i = 0; i < days.Length; i++)
        {
            int index = i;
            var date = start.AddDays(index);
            int column = 1 + (offset + i) / 7;
            if (date.Day == 1 || i == 0 && start.Month == start.AddDays(13 - offset).Month)
            {
                var label = ActivityText(date.ToString("MMM", CultureInfo.InvariantCulture), "Muted", 10);
                label.TextAlignment = TextAlignment.Center;
                Add(label, column, 0);
            }
            var description = days[i].Date + " · " + mode + " · " + readings[i].Detail;
            var button = Action(description, () => Select(index), focusKey: "day:" + days[i].Date);
            buttons[i] = button;
            button.Content = DayMark(readings[i].Value, peak, tone);
            button.Width = button.Height = 18;
            button.IsTabStop = i == current;
            button.Padding = button.Margin = new Thickness(0);
            button.BorderThickness = new Thickness(1);
            button.BorderBrush = i == current ? Brush(tone) : Brushes.Transparent;
            button.ToolTip = description;
            AutomationProperties.SetName(button, description);
            AutomationProperties.SetHelpText(button, "Move by week with left and right or by day with up and down.");
            button.PreviewKeyDown += (_, e) =>
            {
                int? next = e.Key switch { Key.Left => index - 7, Key.Right => index + 7, Key.Up => index - 1,
                    Key.Down => index + 1, Key.Home => 0, Key.End => days.Length - 1, _ => null };
                if (next is int target) { Select(target); e.Handled = true; }
            };
            Add(button, column, 1 + (offset + index) % 7);
        }
        details.Child = DayDetails(days[current], start.AddDays(current));
        panel.Children.Add(grid);
        panel.Children.Add(ActivityRule());
        panel.Children.Add(details);
    }

    private Border DayMark(double? count, double peak, string tone)
    {
        if (ActivitySeries.HeatmapMark(count, peak) is not { } mark)
            return new Border { BorderBrush = Brush("Muted"), BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(4), Width = 7, Height = 7 };
        var radius = new CornerRadius(mark.Radius);
        var dot = new Border { Background = TintActivity("Muted", .38), Width = mark.Diameter, Height = mark.Diameter,
            CornerRadius = radius, Child = new Border { Background = TintActivity(tone, mark.Tint), CornerRadius = radius } };
        if (count == peak && peak > 0)
            dot.Effect = new DropShadowEffect { Color = ((SolidColorBrush)Brush(tone)).Color, BlurRadius = 8, Opacity = .45, ShadowDepth = 0 };
        return dot;
    }

    private StackPanel DayDetails(DayActivity day, DateOnly date)
    {
        var stack = new StackPanel { ToolTip = day.Description };
        var header = new DockPanel { Height = 35 };
        var tokens = ActivitySeries.Daily(day, "Tokens");
        var tokenLabel = ActivityText(tokens.Compact + " tokens", "Tokens");
        DockPanel.SetDock(tokenLabel, Dock.Right);
        header.Children.Add(tokenLabel);
        var title = Text(date.ToString("ddd, MMM d", CultureInfo.InvariantCulture), 14);
        title.FontWeight = FontWeights.SemiBold;
        title.VerticalAlignment = VerticalAlignment.Center;
        title.Margin = new Thickness(0, 0, 10, 0);
        header.Children.Add(title);
        if (ActivitySeries.Daily(day, "All").Partial || tokens.Partial) header.Children.Add(ActivityText("* Partial"));
        stack.Children.Add(header);
        var metrics = new UniformGrid { Columns = 4 };
        foreach (var key in new[] { "Commits", "Pushes", "Agents", "Subagents" })
        {
            var field = new StackPanel();
            field.Children.Add(MetricLabel(key));
            var amount = Text(ActivitySeries.Daily(day, key).Compact, 19);
            amount.FontWeight = FontWeights.SemiBold;
            amount.Margin = new Thickness(0, 1, 0, 0);
            field.Children.Add(amount);
            metrics.Children.Add(field);
        }
        stack.Children.Add(metrics);
        return stack;
    }
}
