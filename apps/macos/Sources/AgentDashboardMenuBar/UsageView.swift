import SwiftUI

/// Only a fresh observation with a known denominator may light the arc.
struct UsageDial {
    let title: String
    let fraction: Double?
    let caption: String
    let detail: String
    var credits: Int? = nil

    // Never round a small balance down to an exhausted allowance, or a used one up to full.
    var percentage: String? {
        guard let fraction else { return nil }
        let rounded = Int((fraction * 100).rounded())
        if rounded == 0 && fraction > 0 { return "<1" }
        if rounded == 100 && fraction < 1 { return ">99" }
        return String(rounded)
    }

    static func countdown(to reset: Date, at now: Date) -> String {
        let minutes = Int(ceil(reset.timeIntervalSince(now) / 60))
        guard minutes > 0 else { return "Reset due" }
        if minutes >= 1_440 { return "\(minutes / 1_440)d \(minutes / 60 % 24)h" }
        if minutes >= 60 { return "\(minutes / 60)h \(minutes % 60)m" }
        return "\(minutes)m"
    }

    static func codex(_ snapshot: DashboardSnapshot, at now: Date) -> [Self] {
        let missing = Self(title: "Codex", fraction: nil, caption: "Unavailable",
                           detail: "Codex allowance unavailable. Sign in with Codex, then refresh Worklog.")
        guard let account = snapshot.codexAccount,
              let checked = DashboardSnapshot.timestamp(account.observedAt), checked <= now,
              account.rateLimits.filter({ $0.limitId == "codex" }).count == 1 else { return [missing] }
        let windows = account.gaugeWindows.filter { $0.limitId == "codex" }.map(\.window)
        let durations = windows.compactMap(\.windowDurationMinutes)
        guard !windows.isEmpty, Set(durations).count == durations.count else { return [missing] }
        let source = snapshot.sources.first { $0.sourceSystem == "codex_account" }
        let fresh = now.timeIntervalSince(checked) < 35 * 60 &&
            (source.map { $0.status == "connected" && $0.freshness == "fresh" } ?? true)
        let age = checked.formatted(.relative(presentation: .numeric, unitsStyle: .abbreviated))
        return windows.sorted { ($0.windowDurationMinutes ?? 0) < ($1.windowDurationMinutes ?? 0) }.map { window in
            guard let duration = window.windowDurationMinutes, duration > 0, duration.rounded() == duration,
                  (0...100).contains(window.usedPercent) else { return missing }
            let label = switch duration {
            case 300: "Codex · 5h"
            case 10_080: windows.count > 1 ? "Weekly" : "Codex · 7d"
            default: window.title
            }
            let value = "Last reported \(window.remainingPercent.formatted())% remaining · Checked \(age)"
            guard let reset = window.resetDate, reset > checked else {
                return Self(title: label, fraction: nil, caption: "No reset time", detail: value + " · Reset unavailable")
            }
            let current = fresh && reset > now
            let caption = fresh ? countdown(to: reset, at: now) : "Stale"
            let resetTime = reset.formatted(date: .abbreviated, time: .shortened)
            return Self(title: label, fraction: current ? window.remainingPercent / 100 : nil,
                        caption: caption, detail: "\(value) · Reset \(resetTime)")
        }
    }

    static func suno(_ suno: DashboardSnapshot.Suno, at now: Date, zone: TimeZone) -> Self {
        guard let reading = suno.reading(at: now) else {
            let message = suno.status == "failed" ? "Refresh failed" : "Unavailable"
            return Self(title: "Suno", fraction: nil, caption: message, detail: "Suno credits unavailable")
        }
        let reset = reading.resetLabel(at: now, timeZone: zone)
        let age = reading.checked.formatted(.relative(presentation: .numeric, unitsStyle: .abbreviated))
        let detail = "\(reading.label) · Checked \(age) · \(reset)"
        let caption: String
        if suno.status == "failed" {
            caption = "Refresh failed"
        } else if now.timeIntervalSince(reading.checked) >= 35 * 60 {
            caption = "Stale"
        } else if let date = reading.reset {
            caption = countdown(to: date, at: now)
        } else if !reading.monthly {
            caption = "Total credits"
        } else {
            caption = reading.estimatedResetDate == nil ? "No reset time" :
                reading.resetLabel(at: now, timeZone: zone, compact: true)
        }
        let current = suno.status == "connected" && now.timeIntervalSince(reading.checked) < 35 * 60
            && (reading.reset.map { $0 > now } ?? true)
        return Self(title: "Suno", fraction: reading.fraction, caption: caption, detail: detail,
                    credits: current && reading.fraction == nil ? suno.credits?.remaining : nil)
    }
}

struct UsageView: View {
    let snapshot: DashboardSnapshot
    let sunoURL: URL
    let showSuno: Bool
    @Environment(\.worklogTheme) private var theme
    @State private var expanded = false
    private let columns = Array(repeating: GridItem(.flexible(), spacing: 8), count: 3)
    private var zone: TimeZone { TimeZone(identifier: snapshot.timezone) ?? .current }

    var body: some View {
        TimelineView(.periodic(from: .now, by: 60)) { context in
            let suno = showSuno ? snapshot.suno : nil
            let codex = UsageDial.codex(snapshot, at: context.date)
            VStack(alignment: .leading, spacing: 9) {
                Button { expanded.toggle() } label: {
                    HStack(spacing: 7) {
                        Image(systemName: "gauge.with.dots.needle.67percent").foregroundStyle(theme.accent)
                        Text("Usage remaining").font(.system(size: 16, weight: .semibold))
                        Spacer()
                        Text("Resets in").font(.worklogMono(11)).foregroundStyle(theme.muted)
                        Image(systemName: expanded ? "chevron.up" : "chevron.down")
                            .font(.system(size: 10, weight: .semibold)).foregroundStyle(theme.muted)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Usage remaining, account details")
                .accessibilityValue(expanded ? "Expanded" : "Collapsed")
                .help(expanded ? "Hide account details" : "Show account details")
                HStack(spacing: 0) {
                    ForEach(Array(codex.enumerated()), id: \.offset) { index, item in
                        if index > 0 { separator }
                        UsageGauge(dial: item)
                    }
                    if let suno, suno.status != "disconnected" {
                        separator
                        UsageGauge(dial: .suno(suno, at: context.date, zone: zone))
                    }
                }
                if suno?.status == "disconnected" {
                    Link("Connect Suno", destination: sunoURL).font(.caption)
                }
                if expanded {
                    Divider()
                    accountDetails
                    if let suno, suno.status != "disconnected" {
                        Divider()
                        sunoDetails(suno, at: context.date)
                    }
                }
            }
            .padding(13)
            .foregroundStyle(theme.text)
            .worklogPanel()
        }
    }

    private var separator: some View { theme.line.frame(width: 1, height: 90) }

    @ViewBuilder private var accountDetails: some View {
        if let account = snapshot.codexAccount {
            let usage = account.tokenUsage
            let plan = account.planType?.replacingOccurrences(of: "_", with: " ").capitalized
            Text(plan.map { "Codex · \($0)" } ?? "Codex account").font(.headline)
            if let date = DashboardSnapshot.timestamp(account.observedAt) {
                Text("Last reported \(date.formatted(date: .abbreviated, time: .shortened))")
                    .font(.caption).foregroundStyle(theme.muted)
            }
            LazyVGrid(columns: columns, alignment: .leading, spacing: 8) {
                fact("Lifetime tokens", CompactNumber.format(usage.lifetimeTokens))
                fact("Peak day", CompactNumber.format(usage.peakDailyTokens))
                fact("Current streak", usage.currentStreakDays.map { "\(Int($0))d" })
                fact("Best streak", usage.longestStreakDays.map { "\(Int($0))d" })
                fact("Longest turn", usage.longestRunningTurnSeconds.map { "\(Int(($0 / 60).rounded()))m" })
                fact("Banked resets", CompactNumber.format(account.bankedResetCount))
                fact("Credits", account.creditLabel)
            }
            // Retain Spark and model-specific limits separately from the default Codex dials.
            ForEach(Array(account.windows.enumerated()), id: \.offset) { _, item in
                let label = item.name ?? (item.isSpark ? "Spark" : item.limitId.capitalized)
                let amount = (0...100).contains(item.window.usedPercent) ? "\(item.window.remainingPercent.formatted())%" : "—"
                let when = item.window.resetDate?.formatted(date: .abbreviated, time: .shortened) ?? "Unavailable"
                HStack {
                    Text("\(label) · \(item.window.title) · \(amount) left")
                    Spacer(minLength: 4)
                    Text("Reset \(when)").foregroundStyle(theme.muted)
                }
                .font(.caption).accessibilityElement(children: .combine)
            }
        } else {
            Text("Sign in with Codex, then refresh Worklog.").font(.caption)
        }
    }

    @ViewBuilder private func sunoDetails(_ suno: DashboardSnapshot.Suno, at now: Date) -> some View {
        let style = Date.FormatStyle(timeZone: zone).month(.abbreviated).day().hour().minute()
        HStack {
            Text("Suno · Song credits").font(.headline)
            Spacer()
            Link("Manage Suno", destination: sunoURL).font(.caption)
        }
        if let reading = suno.reading(at: now), let credits = suno.credits {
            let cycles = suno.recentCycles(through: reading.checked)
            VStack(alignment: .leading, spacing: 3) {
                Text(reading.label)
                Text(reading.resetLabel(at: now, timeZone: zone))
                Text("\(suno.status == "failed" ? "Refresh failed · " : "")Checked \(reading.checked.formatted(style)) · \(snapshot.timezone)")
                    .foregroundStyle(theme.muted)
            }.font(.caption)
            LazyVGrid(columns: columns, alignment: .leading, spacing: 8) {
                ForEach(credits.details, id: \.label) { fact($0.label, $0.value) }
            }
            if let renewal = credits.renewalDate {
                Text("Billing renewal · \(renewal.formatted(style.year()))").font(.caption).foregroundStyle(theme.muted)
            }
            if !cycles.isEmpty { SunoCycleHistory(cycles: cycles, style: style.year()) }
        } else {
            Text("Credits unavailable").font(.caption)
        }
    }

    private func fact(_ label: String, _ value: String?) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value ?? "—").font(.worklogMono(12))
            Text(label).font(.caption).foregroundStyle(theme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

struct UsageGauge: View {
    let dial: UsageDial
    @Environment(\.worklogTheme) private var theme

    var body: some View {
        VStack(spacing: 2) {
            ZStack {
                if let fraction = dial.fraction {
                    Canvas { context, size in
                        // 260° sweep with a continuous inner arc and discrete outer ticks.
                        let center = CGPoint(x: size.width / 2, y: 45)
                        func point(_ step: Double, _ radius: Double) -> CGPoint {
                            let angle = (140 + 260 * step) * Double.pi / 180
                            return CGPoint(x: center.x + radius * cos(angle), y: center.y + radius * sin(angle))
                        }
                        for index in 0..<72 {
                            let step = (Double(index) + 0.5) / 72
                            var tick = Path()
                            tick.move(to: point(step, 39))
                            tick.addLine(to: point(step, 44))
                            context.stroke(tick, with: .color(step <= fraction ? theme.accent : theme.line), lineWidth: 1.45)
                        }
                        var arc = Path()
                        arc.addArc(center: center, radius: 35, startAngle: .degrees(140), endAngle: .degrees(400), clockwise: false)
                        context.stroke(arc, with: .color(theme.line), lineWidth: 1.4)
                        context.stroke(arc.trimmedPath(from: 0, to: fraction), with: .color(theme.accent), lineWidth: 1.5)
                        let tip = point(fraction, 35)
                        context.fill(Path(ellipseIn: CGRect(x: tip.x - 2, y: tip.y - 2, width: 4, height: 4)), with: .color(theme.text))
                    }
                }
                VStack(spacing: 2) {
                    if let percentage = dial.percentage {
                        Text("\(percentage)\(Text("%").font(.system(size: 13)).foregroundColor(theme.accent))")
                            .font(.system(size: 21, weight: .semibold)).monospacedDigit()
                    } else {
                        Text(dial.credits?.formatted() ?? "—").font(.system(size: 19, weight: .semibold))
                    }
                    Text(dial.title).font(.system(size: 11, weight: .medium))
                }
                .offset(y: 5)
            }
            .frame(height: 77)
            Text(dial.caption).font(.worklogMono(11)).foregroundStyle(theme.muted)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(dial.title)
        .accessibilityValue("\(dial.caption) · \(dial.detail)")
        .help(dial.detail)
    }
}

struct SunoCycleHistory: View {
    let cycles: [(cycle: DashboardSnapshot.Suno.Cycle, lastCheck: Date)]
    let style: Date.FormatStyle

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Recent cycles · usage at last check").fontWeight(.semibold)
            ForEach(cycles, id: \.cycle.firstObservedAt) { cycle, lastCheck in
                HStack(spacing: 4) {
                    if cycle.refill {
                        Image(systemName: "bolt.fill")
                            .foregroundStyle(.tint)
                            .accessibilityLabel("Refill observed")
                            .help("Refill observed")
                    }
                    Text(lastCheck.formatted(style)).foregroundStyle(.secondary)
                    Spacer(minLength: 4)
                    Text(cycle.usageLabel)
                        .monospacedDigit()
                        .multilineTextAlignment(.trailing)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .font(.caption)
    }
}
