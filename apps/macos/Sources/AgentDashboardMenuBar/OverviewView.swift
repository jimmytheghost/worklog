import SwiftUI

enum TrendMetric: String, CaseIterable {
    case tokens = "Tokens", commits = "Commits", pushes = "Pushes", agents = "Agents"
    case subagents = "Subagents", projects = "Projects"

    var key: String {
        switch self {
        case .tokens: "codex_observed_tokens"
        case .agents: "codex_agents"
        case .subagents: "codex_subagents"
        case .projects: "active_projects"
        default: rawValue.lowercased()
        }
    }

    func color(_ theme: WorklogTheme) -> Color {
        switch self {
        case .commits: theme.commits
        case .pushes: theme.pushes
        case .tokens: theme.tokens
        case .agents: theme.agents
        case .subagents: theme.subagents
        case .projects: theme.projects
        }
    }

    func value(_ day: DashboardSnapshot.DayActivity) -> Double? {
        switch self {
        case .commits: day.commits
        case .pushes: day.pushes
        case .agents: day.agents
        case .subagents: day.subagents
        case .tokens: day.tokens
        case .projects: day.projects
        }
    }

    var title: String { self == .tokens ? "Observed tokens" : rawValue }
}

extension ActivityPeriod {
    var shortTitle: String {
        switch self {
        case .day: "Today"
        case .week: "7 days"
        case .month: "30 days"
        case .year, .all: title
        }
    }
    // Daily observations only. Keep context explicit when the chart and totals differ.
    var trendLength: Int {
        switch self {
        case .day, .week: 7
        case .month: 30
        case .year, .all: 90
        }
    }
}

struct ActivityTrend {
    struct Sample {
        let date: String
        let value: Double?
        let height: Double?
        let partial: Bool
    }
    let samples: [Sample]

    init(days: [DashboardSnapshot.DayActivity], period: ActivityPeriod, metric: TrendMetric?) {
        let rows = HeatmapCalendar(days).days.suffix(period.trendLength)
        let metrics = metric.map { [$0] } ?? TrendMetric.allCases
        let peaks = metrics.map { field in max(1, rows.compactMap(field.value).max() ?? 0) }
        samples = rows.map { row in
            // As on the website, overall averages the measured series relative to their own peaks.
            let values = zip(metrics, peaks).compactMap { field, peak in field.value(row).map { $0 / peak } }
            let partial = values.count != metrics.count || metrics.contains {
                row.partialMetrics?.contains($0.rawValue.lowercased()) == true
            }
            let height = values.isEmpty ? nil : values.reduce(0, +) / Double(values.count)
            return Sample(date: row.date, value: metric == nil ? height.map { $0 * 100 } : metric?.value(row),
                          height: height, partial: partial)
        }
    }
}

struct OverviewView: View {
    @ObservedObject var store: SnapshotStore
    let snapshot: DashboardSnapshot
    @Binding var selected: TrendMetric?
    @Environment(\.worklogTheme) private var theme
    @State private var hovered: Int?

    private var period: ActivityPeriod { store.selectedPeriod }
    private var color: Color { selected?.color(theme) ?? theme.accent }
    private var periodChoices: [ActivityPeriod] { [.day, .week, .month] }

    var body: some View {
        let trend = ActivityTrend(days: snapshot.displayedHeatmapDays, period: period, metric: selected)
        VStack(spacing: 0) {
            HStack(spacing: 7) {
                Image(systemName: "waveform.path.ecg").foregroundStyle(theme.accent)
                Text("Overview").font(.system(size: 16, weight: .semibold))
                Spacer(minLength: 0)
                rangePicker
            }
            .padding(.horizontal, 13).frame(height: 51)
            theme.line.frame(height: 1)
            HStack(spacing: 0) {
                ForEach([TrendMetric.tokens, .commits, .pushes, .agents], id: \.self) { metric in
                    metricButton(metric, compact: false)
                }
            }
            .frame(height: 65)
            theme.line.frame(height: 1)
            plot(trend.samples)
                .padding(.horizontal, 14)
                .onChange(of: period) { hovered = nil }
                .onChange(of: selected) { hovered = nil }
            theme.line.frame(height: 1)
            HStack(spacing: 0) {
                metricButton(.subagents, compact: true)
                Spacer(minLength: 3)
                metricButton(.projects, compact: true)
                Spacer(minLength: 3)
                HStack(spacing: 5) {
                    Text("Active").foregroundStyle(theme.muted)
                    Text(activeDays).foregroundStyle(theme.accent)
                }
                .help("Days with a commit or push during the selected period")
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Active days \(activeDays)")
            }
            .font(.worklogMono(11))
            .padding(.horizontal, 13)
            .frame(height: 38)
        }
        .frame(height: 298)
        .worklogPanel()
    }

    private var activeDays: String {
        guard let count = store.metric("active_days") else { return "—" }
        let total: String = switch period {
        case .day: "/1"
        case .week: "/7"
        case .month: "/30"
        default: ""
        }
        return CompactNumber.format(count) + total
    }

    private var rangePicker: some View {
        HStack(spacing: 1) {
            ForEach(periodChoices) { option in
                Button { store.selectPeriod(option) } label: {
                    segment(option.shortTitle, active: period == option)
                }
                .accessibilityAddTraits(period == option ? .isSelected : [])
            }
            Menu {
                ForEach(ActivityPeriod.allCases) { option in
                    Button { store.selectPeriod(option) } label: {
                        if option == period { Label(option.shortTitle, systemImage: "checkmark") }
                        else { Text(option.shortTitle) }
                    }
                }
            } label: {
                if periodChoices.contains(period) {
                    Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold)).frame(width: 18, height: 24)
                } else {
                    segment(period.title, active: true)
                }
            }
            .menuStyle(.borderlessButton)
            .menuIndicator(.hidden)
            .fixedSize()
            .accessibilityLabel("All activity ranges")
            .help("More ranges · Year and All")
        }
        .buttonStyle(.plain)
        .padding(3)
        .foregroundStyle(theme.muted)
        .background(Color.white.opacity(0.035), in: RoundedRectangle(cornerRadius: 9))
        .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(theme.line))
    }

    private func segment(_ title: String, active: Bool) -> some View {
        Text(title).font(.worklogMono(11)).lineLimit(1).fixedSize()
            .padding(.horizontal, 7).frame(height: 24)
            .foregroundStyle(active ? theme.accent : theme.muted)
            .background(theme.accent.opacity(active ? 0.13 : 0), in: RoundedRectangle(cornerRadius: 6))
            .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(theme.accent.opacity(active ? 0.25 : 0)))
            .contentShape(Rectangle())
    }

    private func partial(_ metric: TrendMetric) -> Bool {
        if metric == .tokens { return store.periodSummary?.metrics.tokensKnowledge == "partial" }
        if metric == .projects {
            return partial(.commits) || partial(.pushes) || store.metric("commits") == nil || store.metric("pushes") == nil
        }
        guard let coverage = snapshot.summary.first(where: { $0.metric == metric.key })?.completeness else { return false }
        return coverage != "complete"
    }

    private func metricButton(_ metric: TrendMetric, compact: Bool) -> some View {
        let active = metric == selected
        let tone = metric.color(theme)
        let value = store.metric(metric.key)
        let incomplete = value != nil && partial(metric)
        let label = (value?.formatted() ?? "Unavailable") + (incomplete ? " (partial)" : "")
        let stack = compact ? AnyLayout(HStackLayout(spacing: 4)) : AnyLayout(VStackLayout(alignment: .leading, spacing: 3))
        return Button { selected = active ? nil : metric } label: {
            stack {
                HStack(spacing: 5) {
                    Circle().fill(tone).frame(width: 6, height: 6).shadow(color: tone.opacity(0.45), radius: 3)
                    Text(metric.rawValue).foregroundStyle(compact && !active ? theme.muted : tone)
                }
                .font(.worklogMono(11))
                HStack(alignment: .top, spacing: 1) {
                    Text(CompactNumber.format(value))
                        .font(compact ? .worklogMono(11) : .system(size: 22, weight: .semibold))
                        .monospacedDigit().minimumScaleFactor(0.75)
                    if incomplete { Text("*").font(.worklogMono(10)).foregroundStyle(theme.muted) }
                }
            }
            .lineLimit(1)
            .padding(.leading, compact ? 0 : 12)
            .frame(maxWidth: compact ? nil : .infinity, maxHeight: .infinity, alignment: .leading)
            .background(tone.opacity(active ? 0.06 : 0))
            .overlay(alignment: .bottom) { if active { tone.frame(height: 2) } }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(metric.title)
        .accessibilityValue(label)
        .accessibilityAddTraits(active ? .isSelected : [])
        .help("\(metric.title) · \(label) · " + (active ? "Show overall activity" : "Show daily trend"))
    }

    private func reading(_ sample: ActivityTrend.Sample) -> String {
        let amount = sample.value.map { value in
            selected == nil ? "\(Int(value.rounded())) / 100" : value.formatted()
        } ?? "Unavailable"
        return "\(ActivityDayLabel.formatted(sample.date)) · \(amount)" + (sample.value != nil && sample.partial ? "*" : "")
    }

    private func plot(_ samples: [ActivityTrend.Sample]) -> some View {
        let title = selected?.title ?? "Overall activity"
        let index = hovered.flatMap { samples.indices.contains($0) ? $0 : nil }
        let gaps = samples.contains { $0.partial } || TrendMetric.allCases.contains { partial($0) }
        return VStack(spacing: 6) {
            HStack(spacing: 5) {
                Capsule().fill(color).frame(width: 12, height: 2)
                Text(title).foregroundStyle(color)
                Spacer(minLength: 2)
                if let index {
                    Text(reading(samples[index]))
                } else if store.usingCachedPeriod || store.periodSummary == nil {
                    if store.usingCachedPeriod, let date = store.periodSummary?.generatedAt.flatMap(DashboardSnapshot.timestamp) {
                        Text("Cached \(date.formatted(.relative(presentation: .numeric, unitsStyle: .abbreviated)))")
                    } else {
                        Text(store.usingCachedPeriod ? "Cached" : store.periodIsLoading ? "Loading…" : "No totals")
                    }
                    Text("· \(period.trendLength)d trend")
                } else {
                    if gaps { Text("* Partial") }
                    Text("· Last \(period.trendLength) days")
                }
            }
            .lineLimit(1).minimumScaleFactor(0.82)
            .font(.worklogMono(11))
            .help("Overall averages available daily counts relative to their own peaks. * Partial coverage or missing observations. Tokens are observed on this Mac.")
            if samples.contains(where: { $0.height != nil }) {
                TrendLine(samples: samples, color: color, hovered: index)
                    .overlay {
                        GeometryReader { geo in
                            Color.clear.contentShape(Rectangle()).onContinuousHover { phase in
                                switch phase {
                                case .active(let point):
                                    let fraction = max(0, min(1, (point.x - 7) / max(geo.size.width - 14, 1)))
                                    hovered = Int((fraction * CGFloat(samples.count - 1)).rounded())
                                case .ended: hovered = nil
                                }
                            }
                        }
                    }
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("\(title), last \(period.trendLength) days")
                    .accessibilityValue(reading(samples[index ?? samples.count - 1]))
                    .accessibilityAdjustableAction { direction in
                        let next = (index ?? samples.count - 1) + (direction == .increment ? 1 : -1)
                        if samples.indices.contains(next) { hovered = next }
                    }
                HStack(spacing: 0) {
                    let tickCount = samples.count == 7 ? 4 : 5
                    ForEach(0..<tickCount, id: \.self) { tick in
                        if tick > 0 { Spacer(minLength: 0) }
                        Text(ActivityDayLabel.formatted(samples[(samples.count - 1) * tick / (tickCount - 1)].date))
                            .font(.worklogMono(10)).lineLimit(1)
                    }
                }
            } else {
                Text("No daily readings for this period").font(.callout).frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .foregroundStyle(theme.muted)
        .padding(.vertical, 10)
    }
}

private struct TrendLine: View {
    let samples: [ActivityTrend.Sample]
    let color: Color
    let hovered: Int?
    @Environment(\.worklogTheme) private var theme

    var body: some View {
        Canvas { context, size in
            let baseline = size.height - 7
            for y in [CGFloat(7), size.height / 2, baseline] {
                var line = Path()
                line.move(to: CGPoint(x: 0, y: y))
                line.addLine(to: CGPoint(x: size.width, y: y))
                context.stroke(line, with: .color(theme.line), style: StrokeStyle(lineWidth: 1, dash: [3, 5]))
            }
            let points: [CGPoint?] = samples.enumerated().map { i, sample in
                sample.height.map { CGPoint(x: 7 + (size.width - 14) * CGFloat(i) / CGFloat(max(1, samples.count - 1)),
                                            y: baseline - CGFloat($0) * (baseline - 7)) }
            }
            // Missing values break the line. An isolated reading stays visible as a dot.
            for group in points.split(separator: nil) {
                let run = group.compactMap { $0 }
                guard let first = run.first, let last = run.last else { continue }
                var path = Path()
                path.move(to: first)
                for (a, b) in zip(run, run.dropFirst()) {
                    let x = (a.x + b.x) / 2
                    path.addCurve(to: b, control1: CGPoint(x: x, y: a.y), control2: CGPoint(x: x, y: b.y))
                }
                var fill = path
                fill.addLine(to: CGPoint(x: last.x, y: size.height))
                fill.addLine(to: CGPoint(x: first.x, y: size.height))
                fill.closeSubpath()
                context.fill(fill, with: .linearGradient(Gradient(colors: [color.opacity(0.26), .clear]),
                                                         startPoint: .zero, endPoint: CGPoint(x: 0, y: size.height)))
                context.drawLayer { layer in
                    layer.addFilter(.blur(radius: 4))
                    layer.stroke(path, with: .color(color.opacity(0.45)), lineWidth: 4)
                }
                context.stroke(path, with: .color(color), lineWidth: 2.2)
                if run.count == 1 { context.fill(dot(first, 2.5), with: .color(color)) }
            }
            let i = hovered ?? points.count - 1
            if points.indices.contains(i), let point = points[i] {
                context.fill(dot(point, 7), with: .color(color.opacity(0.18)))
                context.fill(dot(point, 4), with: .color(theme.panel))
                context.fill(dot(point, 2.8), with: .color(color))
            }
        }
    }

    private func dot(_ point: CGPoint, _ radius: CGFloat) -> Path {
        Path(ellipseIn: CGRect(x: point.x - radius, y: point.y - radius, width: radius * 2, height: radius * 2))
    }
}
