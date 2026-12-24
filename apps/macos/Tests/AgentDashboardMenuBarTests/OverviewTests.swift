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

    @Test func dailyContextIsBoundedIndependentlyOfPeriodTotals() {
        #expect(ActivityPeriod.day.trendLength == 7)
        #expect(ActivityPeriod.year.trendLength == 90)
        #expect(ActivityPeriod.all.trendLength == 90)
        #expect(WorklogTheme.allCases.map(\.rawValue) == ["Lime", "Neon blue", "Violet", "Coral", "Amber", "Mono"])
    }
}
