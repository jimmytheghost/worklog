import Foundation

enum ActivityPeriod: String, CaseIterable, Codable, Identifiable {
    case day, week, month, year, all

    var id: String { rawValue }
    var title: String { rawValue.capitalized }
}

struct PeriodSummary: Codable, Equatable {
    struct Metrics: Codable, Equatable {
        let tokens: Double?
        var tokensKnowledge: String? = nil
        let agents: Double?
        let subagents: Double?
        let commits: Double
        let pushes: Double
        let activeDays: Double
        let projects: Double
        var pushKinds: [String: Int]? = nil

        var pushDetails: String? {
            guard let pushKinds, pushes > 0 else { return nil }
            let names = [("push", "regular push", "regular pushes"),
                         ("force_push", "force push", "force pushes"),
                         ("branch_creation", "branch created", "branches created"),
                         ("branch_deletion", "branch deleted", "branches deleted"),
                         ("unknown", "unknown type", "unknown types")]
            let parts = names.compactMap { key, one, many -> String? in
                guard let count = pushKinds[key], count > 0 else { return nil }
                return "\(count.formatted()) \(count == 1 ? one : many)"
            }
            return parts.isEmpty ? nil : parts.joined(separator: " · ")
        }
    }

    let schemaVersion: Int
    let period: ActivityPeriod
    let timezone: String
    let metrics: Metrics
    let recentActivity: [DashboardSnapshot.Activity]
    var generatedAt: String? = nil
    var hourlyActivity: [DashboardSnapshot.DayActivity]? = nil
}

struct DashboardSnapshot: Codable, Equatable {
    static func timestamp(_ string: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: string) { return date }
        formatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: string)
    }

    struct CodexAccount: Codable, Equatable {
        struct Window: Codable, Equatable {
            let usedPercent: Double
            let windowDurationMinutes: Double?
            let resetsAt: String?

            var remainingPercent: Double { max(0, min(100, 100 - usedPercent)) }
            var resetDate: Date? { resetsAt.flatMap(DashboardSnapshot.timestamp) }

            func remainingLabel(at now: Date) -> String {
                guard let resetDate else { return "\(title) remaining" }
                let seconds = resetDate.timeIntervalSince(now)
                guard seconds > 0 else { return "Reset due · refresh" }
                let minutes = Int(ceil(seconds / 60))
                let days = minutes / 1_440
                let hours = (minutes % 1_440) / 60
                let remainder = minutes % 60
                var parts: [String] = []
                if days > 0 { parts.append("\(days)d") }
                if hours > 0 { parts.append("\(hours)h") }
                if remainder > 0 { parts.append("\(remainder)m") }
                return parts.joined(separator: " ") + " until reset"
            }

            var title: String {
                switch windowDurationMinutes {
                case 300: "5-hour"
                case 10_080: "Weekly"
                case 43_200, 43_800, 44_640: "Monthly"
                case let minutes?: minutes < 60 ? "\(Int(minutes))-minute" : "\(Int(minutes / 60))-hour"
                case nil: "Usage"
                }
            }
        }

        struct RateLimit: Codable, Equatable {
            let limitId: String
            let limitName: String?
            let primary: Window?
            let secondary: Window?
        }

        struct Credits: Codable, Equatable {
            let hasCredits: Bool
            let unlimited: Bool
            let balance: String?
        }

        struct TokenUsage: Codable, Equatable {
            let lifetimeTokens: Double?
            let peakDailyTokens: Double?
            let longestRunningTurnSeconds: Double?
            let currentStreakDays: Double?
            let longestStreakDays: Double?
        }

        let observedAt: String
        let planType: String?
        let rateLimits: [RateLimit]
        let bankedResetCount: Double?
        let credits: Credits?
        let tokenUsage: TokenUsage

        struct LabeledWindow: Equatable {
            let limitId: String
            let name: String?
            let window: Window

            var isSpark: Bool {
                limitId.localizedCaseInsensitiveContains("spark")
                    || (name?.localizedCaseInsensitiveContains("spark") ?? false)
            }
        }

        var windows: [LabeledWindow] {
            rateLimits.flatMap { limit in
                [limit.primary, limit.secondary]
                    .compactMap { $0 }
                    .map { LabeledWindow(limitId: limit.limitId, name: limit.limitName, window: $0) }
            }
        }
        var gaugeWindows: [LabeledWindow] { windows.filter { !$0.isSpark } }
        var sparkWindows: [LabeledWindow] {
            windows.filter(\.isSpark).sorted {
                ($0.window.windowDurationMinutes ?? .infinity)
                    < ($1.window.windowDurationMinutes ?? .infinity)
            }
        }
        var creditLabel: String {
            if credits?.unlimited == true { return "Unlimited" }
            return credits?.balance ?? "—"
        }
    }

    struct Suno: Codable, Equatable {
        struct Credits: Codable, Equatable {
            let scope: String
            let remaining: Int?
            let allowance: Int?
            let resetsAt: String?
            let estimatedResetDate: String?
            let observedAt: String?
            let totalRemaining: Int?
            let monthlyUsed: Int?
            let downloadRemaining: Int?
            let visualRemaining: Int?
            let purchasedRemaining: Int?
            let dailyRemaining: Int?
            let plan: String?
            let renewsAt: String?

            var details: [(label: String, value: String)] {
                let counts = [
                    ("Total available", scope == "monthly" ? totalRemaining : nil),
                    ("Monthly used", monthlyUsed),
                    ("Purchased left", purchasedRemaining),
                    ("Daily left", dailyRemaining),
                    ("Downloads left", downloadRemaining),
                    ("Visuals left", visualRemaining),
                ]
                var facts: [(String, String)] = []
                if let plan, !plan.isEmpty { facts.append(("Plan", plan)) }
                for (label, amount) in counts {
                    if let amount, amount >= 0 { facts.append((label, amount.formatted())) }
                }
                return facts
            }

            var renewalDate: Date? { renewsAt.flatMap(DashboardSnapshot.timestamp) }
        }

        struct Reading {
            let monthly: Bool
            let label: String
            let fraction: Double?
            let checked: Date
            let reset: Date?
            let estimatedResetDate: String?

            func resetLabel(at now: Date, timeZone: TimeZone, locale: Locale = .current, compact: Bool = false) -> String {
                guard monthly else { return "Monthly split unavailable" }
                var calendar = Calendar(identifier: .gregorian)
                calendar.timeZone = timeZone
                let style = Date.FormatStyle(locale: locale, calendar: calendar, timeZone: timeZone)
                    .month(.abbreviated).day()
                let date: Date
                let label: String
                if let reset {
                    guard reset > now else { return "Reset due · refresh" }
                    date = reset
                    label = "Resets \(reset.formatted(style.hour().minute()))"
                } else {
                    // An estimate is a calendar date, never a cutoff for the observed balance.
                    guard let estimatedResetDate else { return "Reset unavailable" }
                    let parser = DateFormatter()
                    parser.locale = Locale(identifier: "en_US_POSIX")
                    parser.calendar = calendar
                    parser.timeZone = timeZone
                    parser.dateFormat = "yyyy-MM-dd"
                    guard let parsed = parser.date(from: estimatedResetDate),
                          parser.string(from: parsed) == estimatedResetDate else { return "Reset unavailable" }
                    date = parsed
                    label = "Est. reset \(date.formatted(style))"
                }
                guard let days = calendar.dateComponents(
                    [.day], from: calendar.startOfDay(for: now), to: calendar.startOfDay(for: date)
                ).day else { return label }
                if compact && reset == nil { return days < 0 ? "Est. passed" : "Est. \(date.formatted(style))" }
                let countdown = switch days {
                case ..<0: "date passed · refresh"
                case 0: "today"
                case 1: "tomorrow"
                default: "in \(days) days"
                }
                return "\(label) · \(countdown)"
            }
        }

        struct Cycle: Codable, Equatable {
            let firstObservedAt: String
            let lastObservedAt: String
            let allowance: Int
            let used: Int?
            let readings: Int
            let refill: Bool

            // Earlier checks can lack a reported usage count. Do not infer it from the balance.
            var usageLabel: String {
                guard let used, used >= 0 else { return "Usage unavailable" }
                return "\(used.formatted()) of \(allowance.formatted()) used"
            }
        }

        let status: String
        let credits: Credits?
        var cycles: [Cycle]? = nil

        func recentCycles(through checked: Date) -> [(cycle: Cycle, lastCheck: Date)] {
            guard status != "disconnected" else { return [] }
            return (cycles ?? []).prefix(3).compactMap { cycle in
                guard cycle.allowance > 0, cycle.readings > 0,
                      let first = DashboardSnapshot.timestamp(cycle.firstObservedAt),
                      let last = DashboardSnapshot.timestamp(cycle.lastObservedAt),
                      first <= last, last <= checked else { return nil }
                return (cycle, last)
            }
        }

        func reading(at now: Date) -> Reading? {
            guard status != "disconnected", let credits,
                  credits.scope == "monthly" || credits.scope == "balance",
                  let remaining = credits.remaining, remaining >= 0,
                  let checked = credits.observedAt.flatMap(DashboardSnapshot.timestamp),
                  checked <= now else { return nil }

            // A total balance can include top-ups and daily credits. It has no monthly denominator.
            let monthly = credits.scope == "monthly"
            let allowance = monthly ? credits.allowance : nil
            var reset: Date?
            if monthly, let timestamp = credits.resetsAt {
                guard let date = DashboardSnapshot.timestamp(timestamp), date > checked else { return nil }
                reset = date
            }
            if let allowance, allowance <= 0 || remaining > allowance { return nil }

            let current = status == "connected" && now.timeIntervalSince(checked) < 35 * 60
                && (reset.map { $0 > now } ?? true)
            let amount = remaining.formatted() + (allowance.map { " of \($0.formatted())" } ?? "")
                + (monthly ? " monthly credits" : " total credits")
            return Reading(
                monthly: monthly,
                label: current ? "\(amount) left" : "Last reported · \(amount)",
                fraction: current ? allowance.map { Double(remaining) / Double($0) } : nil,
                checked: checked, reset: reset,
                estimatedResetDate: monthly && reset == nil ? credits.estimatedResetDate : nil
            )
        }
    }

    struct Metric: Codable, Equatable {
        let metric: String
        let value: Double?
        let unit: String
        let freshness: String
        var completeness: String? = nil
    }

    struct Project: Codable, Equatable {
        let projectId: String
        let name: String
        let status: String
    }

    struct Activity: Codable, Equatable, Identifiable {
        let eventId: String
        let eventType: String
        let occurredAt: String
        let summary: String
        var projectName: String? = nil

        var id: String { eventId }
        var isMeaningful: Bool {
            eventType == "git.commit.discovered" || eventType == "github.push.observed"
        }
    }

    struct Source: Codable, Equatable {
        let sourceSystem: String
        let status: String
        let freshness: String
        let lastSucceededAt: String?
    }

    struct DayActivity: Codable, Equatable, Identifiable {
        let date: String
        let commits: Double?
        let pushes: Double?
        let agents: Double?
        let subagents: Double?

        var id: String { date }
        var tokens: Double? = nil
        var projects: Double? = nil
        var partialMetrics: [String]? = nil
    }

    let schemaVersion: Int
    let generatedAt: String
    let timezone: String
    let codexAccount: CodexAccount?
    let suno: Suno?
    let summary: [Metric]
    let projects: [Project]
    let recentActivity: [Activity]
    let sources: [Source]
    let activityDays: [DayActivity]?
    let heatmapDays: [DayActivity]?

    func metric(_ name: String) -> Double? {
        summary.first(where: { $0.metric == name })?.value
    }

    var activeProjects: Double? {
        if let measured = metric("active_projects") { return measured }
        return Double(projects.filter { $0.status == "active" }.count)
    }

    var meaningfulActivity: [Activity] {
        Array(recentActivity.filter(\.isMeaningful).prefix(5))
    }

    var displayedHeatmapDays: [DayActivity] {
        heatmapDays ?? Array((activityDays ?? []).suffix(90))
    }

    var syncSummary: String {
        let configured = sources.filter { $0.status != "not_configured" }
        if configured.isEmpty { return "Collectors not configured" }
        if configured.contains(where: { $0.status != "connected" }) { return "Collector needs attention" }
        if configured.contains(where: { $0.freshness == "stale" }) { return "Cached data · refresh recommended" }
        return "Up to date"
    }
}

enum CompactNumber {
    static func format(_ value: Double?) -> String {
        guard let value else { return "—" }
        let magnitude = abs(value)
        let divisor: Double
        let suffix: String
        switch magnitude {
        case 1_000_000_000...: (divisor, suffix) = (1_000_000_000, "B")
        case 1_000_000...: (divisor, suffix) = (1_000_000, "M")
        case 1_000...: (divisor, suffix) = (1_000, "K")
        default:
            return String(Int(value.rounded()))
        }
        let scaled = value / divisor
        return scaled.rounded() == scaled
            ? "\(Int(scaled))\(suffix)"
            : String(format: "%.1f%@", locale: Locale(identifier: "en_US_POSIX"), scaled, suffix)
    }
}
