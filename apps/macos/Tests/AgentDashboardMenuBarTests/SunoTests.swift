import Foundation
import Testing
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
          "resetsAt":"2026-12-18T05:15:00-07:00","renewsAt":"2027-05-18T12:15:00Z",
          "totalRemaining":60,"monthlyUsed":150,"purchasedRemaining":10,"dailyRemaining":0,
          "downloadRemaining":5,"visualRemaining":0,"plan":"Pro"
        }}
        """)
        let checked = try #require(ISO8601DateFormatter().date(from: "2026-12-18T12:00:00Z"))
        let current = try #require(suno.reading(at: checked))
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
        #expect(expired.label == "Last reported · 50 of 200 monthly credits")
    }

    @Test func measuredZeroExpiresAt35MinutesOrOnFailure() throws {
        let suno = try account("""
        {"status":"connected","credits":{"scope":"monthly","remaining":0,"allowance":100,"observedAt":"2026-12-18T12:00:00Z"}}
        """)
        let checked = try #require(ISO8601DateFormatter().date(from: "2026-12-18T12:00:00Z"))
        #expect(suno.credits?.details.isEmpty == true)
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
          "observedAt":"2026-12-18T12:00:00Z","resetsAt":"2026-12-19T12:00:00Z"
        }}
        """)
        let checked = try #require(ISO8601DateFormatter().date(from: "2026-12-18T12:00:00Z"))
        let balance = try #require(suno.reading(at: checked))
        #expect(balance.label == "45 total credits left")
        #expect(balance.fraction == nil)
        #expect(balance.reset == nil)
        #expect(suno.credits?.details.map(\.label) == ["Daily left"])
        #expect(suno.reading(at: checked.addingTimeInterval(-1)) == nil)
    }

    @Test func missingIsNotZero() throws {
        let disconnected = try account(#"{"status":"disconnected"}"#)
        let missing = try account(#"{"status":"connected","credits":{"scope":"monthly","observedAt":"2026-12-18T12:00:00Z"}}"#)
        #expect(disconnected.reading(at: .now) == nil)
        #expect(missing.reading(at: .now) == nil)
    }
}
