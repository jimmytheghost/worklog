import Foundation
import Testing
import SwiftUI
@testable import AgentDashboardMenuBar

@Suite("Suno song credits")
struct SunoTests {
    private func account(_ fixture: String) throws -> DashboardSnapshot.Suno {
        try JSONDecoder().decode(DashboardSnapshot.Suno.self, from: Data(fixture.utf8))
    }

    @Test func monthlyAllowanceUsesItsOwnResetAndKeepsZeroDetails() throws {
        let suno = try account("""
        {"status":"connected","credits":{
          "scope":"monthly","remaining":50,"allowance":200,"observedAt":"2026-12-18T12:00:00.000Z",
          "estimatedResetDate":"2027-01-11","resetsAt":"2026-12-18T05:15:00-07:00","renewsAt":"2027-05-18T12:15:00Z",
          "totalRemaining":60,"monthlyUsed":150,"purchasedRemaining":10,"dailyRemaining":0,
          "downloadRemaining":5,"visualRemaining":0,"plan":"Pro"
        }}
        """)
        let checked = try #require(ISO8601DateFormatter().date(from: "2026-12-18T12:00:00Z"))
        let current = try #require(suno.reading(at: checked))
        let zone = try #require(TimeZone(identifier: "America/Denver"))
        #expect(current.resetLabel(at: checked, timeZone: zone).hasSuffix(" · today"))
        #expect(current.estimatedResetDate == nil)
        #expect(current.fraction == 0.25)
        #expect(current.checked == checked)
        #expect(current.label == "50 of 200 monthly credits left")
        let credits = try #require(suno.credits)
        let facts = Dictionary(uniqueKeysWithValues: credits.details.map { ($0.label, $0.value) })
        #expect(facts == ["Plan": "Pro", "Total available": "60", "Monthly used": "150",
                          "Purchased left": "10", "Daily left": "0", "Downloads left": "5", "Visuals left": "0"])
        #expect(credits.renewalDate != current.reset)
        let expired = try #require(suno.reading(at: checked.addingTimeInterval(15 * 60)))
        #expect(expired.fraction == nil)
        #expect(expired.resetLabel(at: checked.addingTimeInterval(15 * 60), timeZone: zone) == "Reset due · refresh")
        #expect(expired.label == "Last reported · 50 of 200 monthly credits")
    }

    @Test(arguments: [
        ("2026-12-19T06:59:00Z", "2027-01-11", "Est. reset Jan 11 · in 24 days"),
        ("2027-01-10T07:00:00Z", "2027-01-11", "Est. reset Jan 11 · tomorrow"),
        ("2027-01-12T06:59:00Z", "2027-01-11", "Est. reset Jan 11 · today"),
        ("2027-01-12T07:00:00Z", "2027-01-11", "Est. reset Jan 11 · date passed · refresh"),
        ("2027-03-14T07:00:00Z", "2027-03-16", "Est. reset Mar 16 · in 2 days"),
        ("2027-11-07T06:00:00Z", "2027-11-08", "Est. reset Nov 8 · tomorrow"),
        ("2027-02-28T07:00:00Z", "2027-02-29", "Reset unavailable")
    ])
    func estimateCountsDenverDatesWithoutExpiringCredits(instant: String, estimate: String, expected: String) throws {
        let suno = try account("""
        {"status":"connected","credits":{"scope":"monthly","remaining":10,"allowance":100,
          "observedAt":"\(instant)","estimatedResetDate":"\(estimate)"}}
        """)
        let now = try #require(ISO8601DateFormatter().date(from: instant))
        let zone = try #require(TimeZone(identifier: "America/Denver"))
        let reading = try #require(suno.reading(at: now))
        #expect(reading.reset == nil)
        #expect(reading.fraction == 0.1)
        #expect(reading.resetLabel(at: now, timeZone: zone, locale: Locale(identifier: "en_US")) == expected)
    }

    @Test func measuredZeroExpiresAt35MinutesOrOnFailure() throws {
        let suno = try account("""
        {"status":"connected","credits":{"scope":"monthly","remaining":0,"allowance":100,"observedAt":"2026-12-18T12:00:00Z"}}
        """)
        let checked = try #require(ISO8601DateFormatter().date(from: "2026-12-18T12:00:00Z"))
        #expect(suno.credits?.details.isEmpty == true)
        #expect(suno.recentCycles(through: checked).isEmpty)
        #expect(suno.reading(at: checked.addingTimeInterval(35 * 60 - 1))?.fraction == 0)
        #expect(suno.reading(at: checked.addingTimeInterval(35 * 60))?.label == "Last reported · 0 of 100 monthly credits")
        let failed = DashboardSnapshot.Suno(status: "failed", credits: suno.credits)
        #expect(failed.reading(at: checked)?.fraction == nil)
        #expect(failed.reading(at: checked)?.label == "Last reported · 0 of 100 monthly credits")
    }

    @Test func balanceDoesNotImplyMonthlyCredits() throws {
        let suno = try account("""
        {"status":"connected","credits":{
          "scope":"balance","remaining":45,"totalRemaining":45,"dailyRemaining":0,"allowance":50,
          "observedAt":"2026-12-18T12:00:00Z","resetsAt":"2026-12-19T12:00:00Z","estimatedResetDate":"2027-01-11"
        }}
        """)
        let checked = try #require(ISO8601DateFormatter().date(from: "2026-12-18T12:00:00Z"))
        let balance = try #require(suno.reading(at: checked))
        #expect(balance.label == "45 total credits left")
        #expect(balance.fraction == nil)
        #expect(balance.reset == nil)
        #expect(balance.estimatedResetDate == nil)
        #expect(suno.credits?.details.map(\.label) == ["Daily left"])
        #expect(suno.reading(at: checked.addingTimeInterval(-1)) == nil)
    }

    @Test @MainActor
    func recentCyclesShowOnlyObservedUsageAndFitAccountDetails() throws {
        let suno = try account("""
        {"status":"failed","credits":{"scope":"monthly","remaining":200,"allowance":200,"observedAt":"2027-01-11T14:00:00Z"},
         "cycles":[
           {"firstObservedAt":"2027-01-11T13:00:00Z","lastObservedAt":"2027-01-11T14:00:00.000Z",
            "allowance":200,"remaining":200,"used":0,"readings":2,"refill":true},
           {"firstObservedAt":"2026-12-11T12:00:00Z","lastObservedAt":"2027-01-09T07:00:00Z",
            "allowance":200,"remaining":0,"used":205,"readings":12,"refill":true},
           {"firstObservedAt":"2026-11-15T01:00:00Z","lastObservedAt":"2026-11-15T01:00:00Z",
            "allowance":200,"remaining":75,"used":null,"readings":1,"refill":false}
         ]}
        """)
        let checked = try #require(ISO8601DateFormatter().date(from: "2027-01-11T14:00:00Z"))
        let rows = suno.recentCycles(through: checked)
        #expect(rows.map { $0.cycle.usageLabel } == ["0 of 200 used", "205 of 200 used", "Usage unavailable"])
        #expect(rows.first?.lastCheck == checked)
        #expect(rows.map { $0.cycle.refill } == [true, true, false])
        #expect(suno.reading(at: checked)?.fraction == nil)
        #expect(suno.recentCycles(through: checked.addingTimeInterval(-1)).count == 2)
        let zone = try #require(TimeZone(identifier: "America/Denver"))
        let style = Date.FormatStyle(timeZone: zone).year().month(.abbreviated).day().hour().minute()
        let view = SunoCycleHistory(cycles: rows, style: style).frame(width: 280)
        let image = try #require(ImageRenderer(content: view).nsImage)
        #expect(image.size.width == 280)
        #expect(image.size.height > 0 && image.size.height < 130)
    }

    @Test func missingIsNotZero() throws {
        let disconnected = try account(#"{"status":"disconnected"}"#)
        let missing = try account(#"{"status":"connected","credits":{"scope":"monthly","observedAt":"2026-12-18T12:00:00Z"}}"#)
        #expect(disconnected.reading(at: .now) == nil)
        #expect(missing.reading(at: .now) == nil)
    }
}
