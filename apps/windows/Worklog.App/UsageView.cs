using System.Diagnostics;
using System.Globalization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Controls;
using System.Windows.Controls.Primitives;
using System.Windows.Documents;
using System.Windows.Media;
using Worklog.Core;
using Brush = System.Windows.Media.Brush;
using Button = System.Windows.Controls.Button;
using FontFamily = System.Windows.Media.FontFamily;
using HorizontalAlignment = System.Windows.HorizontalAlignment;
using Pen = System.Windows.Media.Pen;
using Point = System.Windows.Point;
using Size = System.Windows.Size;
using ShapePath = System.Windows.Shapes.Path;

namespace Worklog.App;

public partial class MainWindow
{
    private bool usageExpanded;

    private void RenderUsage()
    {
        var data = snapshot!;
        var now = DateTimeOffset.UtcNow;
        var suno = showSuno ? data.Suno : null;
        var panel = Card();
        var toggle = Action("", () => { usageExpanded = !usageExpanded; Render(); }, focusKey: "usage-details");
        toggle.HorizontalContentAlignment = HorizontalAlignment.Stretch;
        toggle.Padding = new Thickness(0);
        toggle.Margin = new Thickness(0, 0, 0, 8);
        toggle.ToolTip = usageExpanded ? "Hide account details" : "Show account details";
        AutomationProperties.SetName(toggle, $"Usage remaining · {toggle.ToolTip}");
        var header = new DockPanel();
        var icon = new ShapePath
        {
            Data = Geometry.Parse("M 8,1 A 7,7 0 1 0 8,15 A 7,7 0 1 0 8,1 M 8,8 L 12,4 M 4,8 L 4.7,8 M 8,4 L 8,4.7 M 12,8 L 11.3,8"),
            Stroke = Brush("Mint"), StrokeThickness = 1.4, Margin = new Thickness(0, 0, 7, 0),
            VerticalAlignment = VerticalAlignment.Center
        };
        header.Children.Add(icon);
        var resets = Text("Resets in", 11, "Muted");
        resets.FontFamily = new FontFamily("Consolas");
        resets.VerticalAlignment = VerticalAlignment.Center;
        var arrow = new ShapePath
        {
            Data = Geometry.Parse(usageExpanded ? "M1,6 L6,1 L11,6" : "M1,1 L6,6 L11,1"),
            Margin = new Thickness(8, 0, 0, 0), Stroke = Brush("Muted"), StrokeThickness = 1.5,
            VerticalAlignment = VerticalAlignment.Center
        };
        DockPanel.SetDock(arrow, Dock.Right);
        DockPanel.SetDock(resets, Dock.Right);
        header.Children.Add(arrow);
        header.Children.Add(resets);
        var title = Text("Usage remaining", 16);
        title.FontWeight = FontWeights.SemiBold;
        header.Children.Add(title);
        toggle.Content = header;
        panel.Children.Add(toggle);

        var dials = new UniformGrid { Rows = 1 };
        foreach (var dial in UsagePresentation.Codex(data, now, cached)) AddDial(dials, dial);
        if (suno is { Status: not "disconnected" })
            AddDial(dials, UsagePresentation.Suno(suno, now, data.Timezone, cached));
        panel.Children.Add(dials);
        if (suno?.Status == "disconnected") panel.Children.Add(SunoLink(true));
        if (!usageExpanded) return;

        AddAccountDetails(panel, data, now);
        if (suno is { Status: not "disconnected" })
        {
            var info = suno.Present(now, data.Timezone);
            var row = new DockPanel { Margin = new Thickness(0, 10, 0, 2) };
            var manage = SunoLink(false);
            DockPanel.SetDock(manage, Dock.Right);
            row.Children.Add(manage);
            row.Children.Add(Text("Suno · Song credits", 13));
            panel.Children.Add(row);
            panel.Children.Add(Text((cached ? "Saved snapshot · " : "") + info.Label, 12));
            if (info.Detail is string detail) panel.Children.Add(Text(detail, 11, "Muted"));
            if (info.Extras is string extras) panel.Children.Add(Text(extras, 11, "Muted"));
            var cycles = suno.RecentCycles(now);
            if (cycles.Length > 0) panel.Children.Add(Text("Recent cycles · usage at last check", 12));
            foreach (var cycle in cycles)
            {
                var when = Display.Timestamp(cycle.LastObservedAt, data.Timezone, true);
                var refill = cycle.Refill ? " · Refill observed" : "";
                panel.Children.Add(Text($"{when} · {cycle.UsageLabel}{refill}", 11, "Muted"));
            }
        }
    }

    private void AddDial(UniformGrid dials, UsageDial dial)
    {
        var column = new StackPanel { ToolTip = dial.Detail };
        var face = new Grid { Height = 77 };
        if (dial.Percent is double percent)
            face.Children.Add(new UsageArc(percent / 100, Brush("Mint"), Brush("Line"), Brush("Text")));
        var center = new StackPanel { VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 10, 0, 0) };
        var amount = Text(dial.Amount, dial.Percent.HasValue ? 21 : 18);
        amount.FontWeight = FontWeights.SemiBold;
        amount.HorizontalAlignment = HorizontalAlignment.Center;
        amount.Margin = new Thickness(0);
        if (dial.Percent.HasValue)
            amount.Inlines.Add(new Run("%") { Foreground = Brush("Mint"), FontSize = 13 });
        AutomationProperties.SetName(amount, $"{dial.Title} · {dial.Caption} · {dial.Detail}");
        var label = Text(dial.Title, 11);
        label.HorizontalAlignment = HorizontalAlignment.Center;
        label.FontWeight = FontWeights.SemiBold;
        label.Margin = new Thickness(0);
        center.Children.Add(amount);
        center.Children.Add(label);
        face.Children.Add(center);
        column.Children.Add(face);
        var caption = Text(dial.Caption, 11, "Muted");
        caption.FontFamily = new FontFamily("Consolas");
        caption.HorizontalAlignment = HorizontalAlignment.Center;
        column.Children.Add(caption);
        dials.Children.Add(new Border
        {
            Child = column, BorderBrush = Brush("Line"),
            BorderThickness = new Thickness(dials.Children.Count == 0 ? 0 : 1, 0, 0, 0)
        });
    }

    // Draw one lightweight visual per dial instead of a separate control for each tick.
    private sealed class UsageArc(double fraction, Brush accent, Brush line, Brush text) : FrameworkElement
    {
        protected override void OnRender(DrawingContext context)
        {
            Point At(double step, double radius)
            {
                var angle = (140 + 260 * step) * Math.PI / 180;
                return new Point(ActualWidth / 2 + radius * Math.Cos(angle), 45 + radius * Math.Sin(angle));
            }
            var lit = new Pen(accent, 1.5);
            var track = new Pen(line, 1.5);
            for (var i = 0; i < 72; i++)
            {
                var step = (i + 0.5) / 72;
                context.DrawLine(step <= fraction ? lit : track, At(step, 39), At(step, 44));
            }
            void Arc(double end, Pen pen)
            {
                var path = new StreamGeometry();
                using (var geometry = path.Open())
                {
                    geometry.BeginFigure(At(0, 35), false, false);
                    geometry.ArcTo(At(end, 35), new Size(35, 35), 0, end * 260 > 180, SweepDirection.Clockwise, true, false);
                }
                context.DrawGeometry(null, pen, path);
            }
            Arc(1, track);
            if (fraction > 0) Arc(fraction, lit);
            context.DrawEllipse(text, null, At(fraction, 35), 2, 2);
        }
    }

    private void AddAccountDetails(StackPanel panel, Snapshot data, DateTimeOffset now)
    {
        panel.Children.Add(new Border { Height = 1, Background = Brush("Line"), Margin = new Thickness(0, 9, 0, 8) });
        if (data.CodexAccount is not { } usage)
        {
            panel.Children.Add(Text("Sign in with Codex, then refresh Worklog.", 11, "Muted"));
            return;
        }
        var plan = usage.PlanType is string name ? CultureInfo.InvariantCulture.TextInfo.ToTitleCase(name.Replace('_', ' ')) : "Account";
        panel.Children.Add(Text($"Codex · {plan}", 13));
        panel.Children.Add(Text($"Last reported {Display.Timestamp(usage.ObservedAt, data.Timezone, true)}", 11, "Muted"));
        var facts = new UniformGrid { Columns = 3, Margin = new Thickness(0, 4, 0, 4) };
        void Add(string label, string value)
        {
            var cell = new StackPanel { Margin = new Thickness(0, 0, 4, 4) };
            cell.Children.Add(Text(value, 12));
            cell.Children.Add(Text(label, 11, "Muted"));
            facts.Children.Add(cell);
        }
        Add("Lifetime tokens", Display.Number(usage.TokenUsage?.LifetimeTokens));
        Add("Peak day", Display.Number(usage.TokenUsage?.PeakDailyTokens));
        Add("Current streak", usage.TokenUsage?.CurrentStreakDays is double streak ? $"{streak:0}d" : "—");
        Add("Best streak", usage.TokenUsage?.LongestStreakDays is double best ? $"{best:0}d" : "—");
        Add("Longest turn", usage.TokenUsage?.LongestRunningTurnSeconds is double seconds ? $"{seconds / 60:0}m" : "—");
        Add("Banked resets", Display.Number(usage.BankedResetCount));
        Add("Credits", usage.Credits?.Unlimited == true ? "Unlimited" : usage.Credits?.Balance ?? "—");
        panel.Children.Add(facts);
        foreach (var limit in usage.RateLimits ?? [])
        {
            if (limit is null) continue;
            foreach (var window in new[] { limit.Primary, limit.Secondary }.OfType<UsageWindow>())
            {
                var left = window.UsedPercent is >= 0 and <= 100 ? $"{window.Remaining:G}%" : "—";
                var reset = window.ResetsAt is string time ? Display.Timestamp(time, data.Timezone) : "Unavailable";
                panel.Children.Add(Text($"{limit.LimitName ?? limit.LimitId} · {window.Title} · {left} left", 11));
                panel.Children.Add(Text($"Reset {reset} · {window.ResetLabel(now)}", 11, "Muted"));
            }
        }
    }

    private Button SunoLink(bool connect)
    {
        var label = connect ? "Connect Suno" : "Manage Suno";
        var button = Action(label + " ↗", () =>
        {
            try { Process.Start(new ProcessStartInfo("http://127.0.0.1:4317/suno") { UseShellExecute = true }); }
            catch (System.ComponentModel.Win32Exception) { Status.Text = "Could not open Suno settings"; }
        }, focusKey: "suno");
        AutomationProperties.SetName(button, label);
        button.IsEnabled = !cached;
        return button;
    }
}
