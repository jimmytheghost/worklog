import SwiftUI

enum HeatmapMetric: String, CaseIterable, Identifiable {
    case all = "All"
    case commits = "Commit"
    case pushes = "Push"
    case both = "Both"
    case agents = "Agents"
    case subagents = "Subagents"
    case tokens = "Tokens"

    static let activity: [Self] = [.commits, .pushes, .agents, .subagents]
    var id: String { rawValue }
    var label: String {
        switch self {
        case .commits: "Commits"
        case .pushes: "Pushes"
        default: rawValue
        }
    }

    func value(_ day: DashboardSnapshot.DayActivity) -> Double? {
        switch self {
        case .all:
            let observed = [day.commits, day.pushes, day.agents, day.subagents].compactMap { $0 }
            return observed.isEmpty ? nil : observed.reduce(0, +)
        case .commits: return day.commits
        case .pushes: return day.pushes
        case .both:
            guard let commits = day.commits, let pushes = day.pushes else { return nil }
            return commits + pushes
        case .agents: return day.agents
        case .subagents: return day.subagents
        case .tokens: return day.tokens
        }
    }

    func partial(_ day: DashboardSnapshot.DayActivity) -> Bool {
        guard value(day) != nil else { return false }
        if day.partialMetrics?.contains(label.lowercased()) == true { return true }
        switch self {
        case .all: return Self.activity.contains { $0.value(day) == nil || $0.partial(day) }
        case .both: return Self.commits.partial(day) || Self.pushes.partial(day)
        default: return false
        }
    }

    func description(_ day: DashboardSnapshot.DayActivity) -> String {
        guard let value = value(day) else { return "\(label) unavailable" }
        return "\(label) \(value.formatted())" + (partial(day) ? " (partial)" : "")
    }
}

// Match heatmapMark in the website's heatmap-metrics.js. The last 15% of
// intensity fills the corners instead of pushing into neighboring dates.
struct HeatmapMark {
    let diameter: CGFloat
    let radius: CGFloat
    let tint: Double

    init?(_ count: Double?, peak: Double) {
        guard let count, count.isFinite, count >= 0 else { return nil }
        let intensity = sqrt(min(1, count / max(1, peak)))
        let growth = min(1, intensity / 0.85)
        diameter = 14 * (14 + 86 * growth).rounded() / 100
        radius = diameter * (50 - 26 * max(0, (intensity - 0.85) / 0.15)).rounded() / 100
        tint = count == 0 ? 0 : 0.21 + 0.79 * max(1, (100 * intensity).rounded()) / 100
    }
}

struct HeatmapIcon: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        let unit = min(rect.width, rect.height) / 24
        for index in 0..<9 {
            let offset = abs(index / 3 + index % 3 - 2)
            let size = CGFloat([6.0, 4, 3.2][offset]) * unit
            let box = CGRect(
                x: rect.midX + CGFloat(index % 3 - 1) * unit * 8 - size / 2,
                y: rect.midY + CGFloat(index / 3 - 1) * unit * 8 - size / 2,
                width: size, height: size
            )
            let radius = offset == 0 ? size / 4 : size / 2
            path.addRoundedRect(in: box, cornerSize: CGSize(width: radius, height: radius))
        }
        return path
    }
}

enum ActivityDayLabel {
    // These are reporting dates. Use UTC to keep them independent of the Mac's zone and DST.
    static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(secondsFromGMT: 0)!
        return calendar
    }()
    static let iso = Date.ISO8601FormatStyle().year().month().day()

    static func formatted(_ date: String, locale: Locale = .current, weekday: Bool = false) -> String {
        guard let instant = try? iso.parse(date) else { return date }
        let style = Date.FormatStyle(locale: locale, calendar: calendar, timeZone: calendar.timeZone)
            .month(.abbreviated).day()
        return instant.formatted(weekday ? style.weekday(.abbreviated) : style)
    }
}

struct HeatmapCalendar {
    typealias Day = DashboardSnapshot.DayActivity

    let days: [Day]
    let offset: Int
    var columns: Int { (offset + days.count + 6) / 7 }

    init(_ records: [Day]) {
        let calendar = ActivityDayLabel.calendar
        let iso = ActivityDayLabel.iso
        guard let last = records.last, let end = try? iso.parse(last.date),
              let start = calendar.date(byAdding: .day, value: -89, to: end) else {
            days = []
            offset = 0
            return
        }
        offset = (calendar.component(.weekday, from: start) + 5) % 7
        let byDate = Dictionary(records.map { ($0.date, $0) }, uniquingKeysWith: { _, latest in latest })
        days = (0..<90).map { distance in
            let key = start.addingTimeInterval(Double(distance) * 86_400).formatted(iso)
            return byDate[key] ?? Day(date: key, commits: nil, pushes: nil, agents: nil, subagents: nil)
        }
    }

    func monthLabel(_ column: Int) -> String {
        let first = max(0, column * 7 - offset)
        let last = min(days.count - 1, column * 7 + 6 - offset)
        // Skip a short opening stub so consecutive month labels cannot collide.
        let stub = column == 0 && days[0].date.prefix(7) == days[13 - offset].date.prefix(7)
        let key = days[last].date
        guard stub || days[first...last].contains(where: { $0.date.hasSuffix("-01") }),
              let date = try? ActivityDayLabel.iso.parse(key) else { return "" }
        let cal = ActivityDayLabel.calendar
        return date.formatted(Date.FormatStyle(calendar: cal, timeZone: cal.timeZone).month(.abbreviated))
    }
}

struct ActivityHeatmapView: View {
    let days: [DashboardSnapshot.DayActivity]
    @Binding var metric: HeatmapMetric
    @Binding var selectedDate: String?
    @Environment(\.worklogTheme) private var theme
    @FocusState private var gridFocused: Bool

    var body: some View {
        let grid = HeatmapCalendar(days)
        VStack(spacing: 0) {
            header
            if let last = grid.days.last {
                let selected = grid.days.first(where: { $0.date == selectedDate }) ?? last
                calendarGrid(grid, selected: selected.date)
                Spacer(minLength: 0)
                theme.line.frame(height: 1)
                details(selected)
            } else {
                Text("Activity history is not available yet.")
                    .font(.callout)
                    .foregroundStyle(theme.muted)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .frame(height: 298)
        .worklogPanel()
    }

    private var header: some View {
        HStack(spacing: 8) {
            HeatmapIcon().frame(width: 18, height: 18).foregroundStyle(theme.accent)
                .accessibilityHidden(true)
            Text("Heatmap").font(.system(size: 16, weight: .semibold))
            Spacer()
            Text("90 days").foregroundStyle(theme.muted)
            Menu {
                ForEach(HeatmapMetric.allCases) { option in
                    Button {
                        metric = option
                    } label: {
                        if option == metric {
                            Label(option.rawValue, systemImage: "checkmark")
                        } else {
                            Text(option.rawValue)
                        }
                    }
                }
            } label: {
                HStack(spacing: 6) {
                    Text(metric.rawValue)
                    Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold))
                }
                .foregroundStyle(theme.text)
                .padding(.horizontal, 9).frame(height: 28)
                .background(Color.white.opacity(0.025), in: RoundedRectangle(cornerRadius: 8))
                .overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(theme.line))
            }
            .menuStyle(.borderlessButton)
            .menuIndicator(.hidden)
            .fixedSize()
            .help("All combines commits, pushes, agents and subagents. Both combines commits and pushes.")
            .accessibilityLabel("Heatmap metric")
            .accessibilityValue(metric.rawValue)
        }
        .font(.worklogMono(11))
        .padding(.horizontal, 14)
        .frame(height: 51)
    }

    private func color(_ option: HeatmapMetric) -> Color {
        switch option {
        case .all, .both: theme.accent
        case .commits: theme.commits
        case .pushes: theme.pushes
        case .agents: theme.agents
        case .subagents: theme.subagents
        case .tokens: theme.tokens
        }
    }

    private func calendarGrid(_ grid: HeatmapCalendar, selected: String) -> some View {
        let peak = grid.days.compactMap(metric.value).max() ?? 0
        let weekdays = ["", "Mon", "", "Wed", "", "Fri", "", "Sun"]
        return HStack(spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(weekdays.indices, id: \.self) { i in
                    Text(weekdays[i]).frame(height: 18)
                }
            }
            .frame(width: 26, alignment: .leading)
            .accessibilityHidden(true)
            ForEach(0..<grid.columns, id: \.self) { column in
                VStack(spacing: 0) {
                    Text(grid.monthLabel(column))
                        .lineLimit(1).minimumScaleFactor(0.7)
                        .frame(height: 18).accessibilityHidden(true)
                    ForEach(0..<7, id: \.self) { row in
                        let index = column * 7 + row - grid.offset
                        if grid.days.indices.contains(index) {
                            let day = grid.days[index]
                            dayButton(day, peak: peak, selected: day.date == selected)
                        } else {
                            Color.clear.frame(height: 18)
                        }
                    }
                }
                .frame(maxWidth: .infinity)
            }
        }
        .font(.worklogMono(10))
        .foregroundStyle(theme.muted)
        .padding(.horizontal, 14)
        .focusable()
        .focused($gridFocused)
        .onMoveCommand { direction in
            guard let index = grid.days.firstIndex(where: { $0.date == selected }) else { return }
            let step: Int
            switch direction {
            case .up: step = -1
            case .down: step = 1
            case .left: step = -7
            case .right: step = 7
            @unknown default: return
            }
            if grid.days.indices.contains(index + step) { selectedDate = grid.days[index + step].date }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Daily activity")
        .accessibilityHint("Move by day with up and down, or by week with left and right.")
    }

    private func dayButton(_ day: DashboardSnapshot.DayActivity, peak: Double, selected: Bool) -> some View {
        let count = metric.value(day)
        let series = color(metric)
        let date = ActivityDayLabel.formatted(day.date, weekday: true)
        let reading = metric.description(day)
        return Button {
            selectedDate = day.date
            gridFocused = true
        } label: {
            ZStack {
                if let mark = HeatmapMark(count, peak: peak) {
                    let shape = RoundedRectangle(cornerRadius: mark.radius, style: .circular)
                    shape.fill(theme.muted.opacity(0.38))
                        .overlay(shape.fill(series.opacity(mark.tint)))
                        .frame(width: mark.diameter, height: mark.diameter)
                        .shadow(color: series.opacity(count == peak && peak > 0 ? 0.45 : 0), radius: 4)
                } else {
                    Circle().strokeBorder(theme.muted.opacity(0.8)).frame(width: 7, height: 7)
                }
                if selected {
                    RoundedRectangle(cornerRadius: 5).strokeBorder(series).frame(width: 18, height: 18)
                }
            }
            .frame(maxWidth: .infinity, minHeight: 18, maxHeight: 18)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .focusable(false)
        .accessibilityLabel(date)
        .accessibilityValue(reading)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .help("\(date) · \(reading)")
    }

    private func details(_ day: DashboardSnapshot.DayActivity) -> some View {
        let date = ActivityDayLabel.formatted(day.date, weekday: true)
        let fields = HeatmapMetric.activity + [.tokens]
        let partial = metric.partial(day) || fields.contains(where: { $0.partial(day) })
        let description = fields.map { $0.description(day) }.joined(separator: ", ")
        return VStack(spacing: 9) {
            HStack {
                Text(date).font(.system(size: 14, weight: .semibold))
                if partial { Text("* Partial").foregroundStyle(theme.muted) }
                Spacer()
                Text("\(amount(.tokens, day)) tokens").foregroundStyle(theme.tokens)
            }
            HStack(spacing: 0) {
                ForEach(HeatmapMetric.activity) { field in
                    let tint = color(field)
                    VStack(alignment: .leading, spacing: 3) {
                        HStack(spacing: 5) {
                            Circle().fill(tint).frame(width: 6, height: 6)
                            Text(field.label)
                        }
                        .foregroundStyle(tint)
                        Text(amount(field, day))
                            .font(.system(size: 19, weight: .semibold).monospacedDigit())
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        .font(.worklogMono(11))
        .lineLimit(1)
        .minimumScaleFactor(0.8)
        .padding(.horizontal, 14)
        .frame(height: 89)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(date)
        .accessibilityValue(description)
        .help("\(date) · \(description)")
    }

    private func amount(_ field: HeatmapMetric, _ day: DashboardSnapshot.DayActivity) -> String {
        CompactNumber.format(field.value(day)) + (field.partial(day) ? "*" : "")
    }
}
