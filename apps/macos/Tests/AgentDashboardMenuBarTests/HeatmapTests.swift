import Foundation
import Testing
@testable import AgentDashboardMenuBar

@Suite("Menu bar heatmap")
struct HeatmapTests {
    typealias Day = DashboardSnapshot.DayActivity

    @Test func keepsTokenSubtotalsOutOfActivity() {
        let day = Day(date: "2026-12-24", commits: 5, pushes: 0, agents: 2, subagents: 1,
                      tokens: 1_000, partialMetrics: ["tokens", "agents"])
        #expect(HeatmapMetric.tokens.value(day) == 1_000)
        #expect(HeatmapMetric.tokens.partial(day))
        #expect(HeatmapMetric.all.value(day) == 8)
        #expect(HeatmapMetric.all.partial(day))
        #expect(!HeatmapMetric.both.partial(day))
        #expect(HeatmapMetric.pushes.description(day) == "Pushes 0")

        let git = Day(date: day.date, commits: 2, pushes: 1, agents: 0, subagents: 0,
                      tokens: 99, partialMetrics: ["tokens"])
        #expect(!HeatmapMetric.all.partial(git))
        #expect(HeatmapMetric.all.value(git) == 3)
        #expect(HeatmapMetric.both.value(git) == 3)
    }

    @Test func distinguishesMissingFromPartialZero() {
        let day = Day(date: "2026-03-08", commits: 0, pushes: nil, agents: 0, subagents: nil)
        #expect(HeatmapMetric.tokens.description(day) == "Tokens unavailable")
        #expect(HeatmapMetric.both.description(day) == "Both unavailable")
        #expect(HeatmapMetric.all.description(day) == "All 0 (partial)")
        let missing = Day(date: day.date, commits: nil, pushes: nil, agents: nil, subagents: nil)
        #expect(!HeatmapMetric.all.partial(missing))
        #expect(HeatmapMetric.all.value(missing) == nil)
    }

    @Test func gapsPreserveWeekdayAndDateAcrossDST() throws {
        let start = Day(date: "2026-09-26", commits: 3, pushes: 1, agents: 0, subagents: 0)
        let end = Day(date: "2026-12-24", commits: 5, pushes: 2, agents: 1, subagents: 0)
        let grid = HeatmapCalendar([start, end])
        #expect(grid.days.count == 90)
        #expect(grid.days.first == start)
        #expect(grid.days.last == end)
        #expect(grid.offset == 5) // Saturday in a Monday-first week
        #expect(grid.columns == 14)
        #expect(grid.days[36].date == "2026-11-01")
        #expect(grid.days[37].date == "2026-11-02")
        #expect(HeatmapMetric.all.value(grid.days[37]) == nil)
        #expect(grid.monthLabel(0).isEmpty)
        #expect(!grid.monthLabel(1).isEmpty)
        #expect(HeatmapCalendar([]).days.isEmpty)
    }

    @Test func marksDistinguishMissingZeroAndPeak() throws {
        #expect(HeatmapMark(nil, peak: 10) == nil)
        let quiet = try #require(HeatmapMark(0, peak: 0))
        #expect(quiet.diameter > 0)
        #expect(quiet.tint == 0)
        let mid = try #require(HeatmapMark(25, peak: 100))
        #expect(mid.diameter == 14 * 0.65)
        #expect(mid.radius == mid.diameter / 2)
        let peak = try #require(HeatmapMark(100, peak: 100))
        #expect(peak.diameter == 14)
        #expect(peak.radius == 14 * 0.24)
        #expect(peak.tint == 1)
    }
}
