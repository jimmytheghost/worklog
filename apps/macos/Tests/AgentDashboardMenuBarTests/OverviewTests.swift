import Foundation
import Testing
@testable import AgentDashboardMenuBar

@Suite("Menu bar overview")
struct OverviewTests {
    typealias Day = DashboardSnapshot.DayActivity
    let days = [
        Day(date: "2026-12-21", commits: 4, pushes: 0, agents: 1, subagents: 0, tokens: 100, projects: 2),
        Day(date: "2026-12-23", commits: 2, pushes: 1, agents: nil, subagents: nil, tokens: 0, projects: 1),
        Day(date: "2026-12-24", commits: nil, pushes: nil, agents: nil, subagents: nil, tokens: 25,
            partialMetrics: ["tokens"]),
    ]

    @Test func overallMatchesWebsiteNormalizationAndPreservesGaps() throws {
        let samples = ActivityTrend(days: days, period: .week, metric: nil).samples
        #expect(samples.count == 7)
        #expect(samples[3].height == 4.0 / 6)
        #expect(!samples[3].partial)
        #expect(samples[4].date == "2026-12-22")
        #expect(samples[4].height == nil)
        #expect(samples[5].height == 0.5)
        #expect(samples[5].partial)
        #expect(samples[6].value == 25)
        #expect(samples[6].partial)
    }

    @Test func selectedMetricKeepsRawCountsAndMeasuredZero() {
        let samples = ActivityTrend(days: days, period: .month, metric: .tokens).samples
        #expect(samples.count == 30)
        #expect(samples[27].value == nil)
        #expect(samples[28].value == 0 && !samples[28].partial)
        #expect(samples[29].height == 0.25 && samples[29].partial)
        #expect(ActivityTrend(days: [], period: .month, metric: .tokens).samples.isEmpty)
    }

    @Test func todayUsesCachedReportingHoursAndWeekUsesCalendarDays() throws {
        let json = """
        {"schemaVersion":1,"period":"day","timezone":"America/Denver","metrics":{"commits":3,"pushes":1,"activeDays":1,"projects":1},
         "recentActivity":[],"hourlyActivity":[
            {"date":"2026-12-24T07:00:00.000Z","commits":0,"pushes":0,"tokens":null},
            {"date":"2026-12-24T08:00:00.000Z","commits":3,"pushes":1,"tokens":12,"partialMetrics":["commits"]}
         ]}
        """
        let decoded = try JSONDecoder().decode(PeriodSummary.self, from: Data(json.utf8))
        let summary = try JSONDecoder().decode(PeriodSummary.self, from: JSONEncoder().encode(decoded))
        let today = ActivityTrend(days: days, period: .day, metric: .commits, summary: summary)
        #expect(today.samples.map(\.label) == ["00:00", "01:00"])
        #expect(today.samples.map(\.value) == [0, 3])
        #expect(today.samples.last?.partial == true)
        #expect(today.tickIndices == [0, 1])
        let overall = ActivityTrend(days: days, period: .day, metric: nil, summary: summary)
        #expect(overall.samples.map(\.value) == [0, 100])
        let week = ActivityTrend(days: days, period: .week, metric: .commits, summary: summary)
        #expect(week.samples.count == 7)
        #expect(week.samples.first?.date == "2026-12-18")
        #expect(week.samples.last?.date == "2026-12-24")
        #expect(week.tickIndices == [0, 2, 4, 6])
        #expect(ActivityTrend(days: days, period: .day, metric: nil).samples.isEmpty)
    }

    @Test func pushDetailsExplainTheTotalWithoutGuessingLegacyKinds() {
        var metrics = PeriodSummary.Metrics(tokens: nil, agents: nil, subagents: nil, commits: 3,
                                            pushes: 8, activeDays: 1, projects: 1)
        #expect(metrics.pushDetails == nil)
        metrics.pushKinds = ["push": 4, "force_push": 0, "branch_creation": 2, "branch_deletion": 1, "unknown": 1]
        #expect(metrics.pushDetails == "4 regular pushes · 2 branches created · 1 branch deleted · 1 unknown type")
    }

    @Test func todayHandlesOnePointRepeatedHoursAndOlderCaches() {
        var summary = PeriodSummary(schemaVersion: 1, period: .day, timezone: "America/Denver",
                                    metrics: .init(tokens: nil, agents: nil, subagents: nil, commits: 1,
                                                   pushes: 0, activeDays: 1, projects: 1), recentActivity: [])
        func trend() -> ActivityTrend { ActivityTrend(days: days, period: .day, metric: .commits, summary: summary) }
        #expect(trend().samples.isEmpty)
        summary.hourlyActivity = [Day(date: "2026-11-01T06:00:00Z", commits: 1, pushes: 0, agents: nil, subagents: nil)]
        #expect(trend().tickIndices == [0])
        for h in ["07", "08"] {
            summary.hourlyActivity?.append(Day(date: "2026-11-01T\(h):00:00Z", commits: 0, pushes: 0, agents: nil, subagents: nil))
        }
        let labels = trend().samples.map(\.label)
        #expect(labels[1].hasPrefix("01:00") && labels[2].hasPrefix("01:00") && labels[1] != labels[2])
    }

    @Test func dailyContextIsBoundedIndependentlyOfPeriodTotals() {
        #expect(ActivityPeriod.day.trendLength == 1)
        #expect(ActivityPeriod.week.trendLength == 7)
        #expect(ActivityPeriod.year.trendLength == 90)
        #expect(ActivityPeriod.all.trendLength == 90)
        #expect(WorklogTheme.allCases.map(\.rawValue) == ["Lime", "Neon blue", "Violet", "Coral", "Amber", "Mono"])
    }
}
