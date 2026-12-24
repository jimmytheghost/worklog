import Foundation
import SwiftUI
import Testing
@testable import AgentDashboardMenuBar

@Suite("Menu bar allowance dials")
struct UsageViewTests {
    let now = ISO8601DateFormatter().date(from: "2026-12-24T12:00:00Z")!
    let zone = TimeZone(identifier: "America/Denver")!

    private func fixture(freshness: String = "fresh", duplicate: Bool = false) throws -> DashboardSnapshot {
        let bucket = """
        {"limitId":"codex",
          "primary":{"usedPercent":50.25,"windowDurationMinutes":10080,"resetsAt":"2026-12-27T18:00:00Z"},
          "secondary":{"usedPercent":100,"windowDurationMinutes":300,"resetsAt":"2026-12-24T12:15:00Z"}}
        """
        let json = """
        {"schemaVersion":1,"timezone":"America/Denver","generatedAt":"2026-12-24T12:00:00Z",
         "sources":[{"sourceSystem":"codex_account","status":"connected","freshness":"\(freshness)"}],
         "summary":[],"projects":[],"recentActivity":[],
         "codexAccount":{"observedAt":"2026-12-24T12:00:00Z","tokenUsage":{},
           "rateLimits":[\(bucket),\(duplicate ? bucket + "," : "")
            {"limitId":"codex_spark","primary":{"usedPercent":72,"windowDurationMinutes":300}}]},
         "suno":{"status":"connected","credits":{"scope":"monthly","remaining":20,"allowance":100,
            "estimatedResetDate":"2026-12-25","observedAt":"2026-12-24T12:00:00Z"}}}
        """
        return try JSONDecoder().decode(DashboardSnapshot.self, from: Data(json.utf8))
    }

    @Test func codexPreservesZeroAndExpiresEachWindow() throws {
        let snapshot = try fixture()
        let current = UsageDial.codex(snapshot, at: now)
        #expect(current.map(\.fraction) == [0, 0.4975])
        #expect(current.map(\.caption) == ["15m", "3d 6h"])
        let reset = UsageDial.codex(snapshot, at: now.addingTimeInterval(900))
        #expect(reset.map(\.fraction) == [nil, 0.4975])
        #expect(reset.first?.caption == "Reset due")
        for date in [now.addingTimeInterval(-1), now.addingTimeInterval(35 * 60)] {
            #expect(UsageDial.codex(snapshot, at: date).compactMap(\.fraction).isEmpty)
        }
        for invalid in [try fixture(freshness: "stale"), try fixture(duplicate: true)] {
            #expect(UsageDial.codex(invalid, at: now).compactMap(\.fraction).isEmpty)
        }
    }

    @Test func sunoDistinguishesEstimatesAndBalances() throws {
        let suno = try #require(try fixture().suno)
        let current = UsageDial.suno(suno, at: now, zone: zone)
        #expect(current.fraction == 0.2)
        #expect(current.caption.hasPrefix("Est. "))
        let stale = UsageDial.suno(suno, at: now.addingTimeInterval(35 * 60), zone: zone)
        #expect(stale.fraction == nil && stale.credits == nil)
        #expect(stale.detail.contains("Last reported"))
        let balance = try JSONDecoder().decode(DashboardSnapshot.Suno.self, from: Data("""
        {"status":"connected","credits":{"scope":"balance","remaining":0,"observedAt":"2026-12-24T12:00:00Z"}}
        """.utf8))
        let total = UsageDial.suno(balance, at: now, zone: zone)
        #expect(total.credits == 0 && total.fraction == nil)
    }

    @Test func percentageDistinguishesSmallBalancesFromZeroAndFull() {
        let readings = [0, 0.004, 0.996, 1].map {
            UsageDial(title: "Suno", fraction: $0, caption: "", detail: "").percentage
        }
        #expect(readings == ["0", "<1", ">99", "100"])
    }

    @Test @MainActor func gaugesFitOverview() throws {
        let gauges = HStack(spacing: 0) {
            ForEach([0.0, 0.46, 1.0], id: \.self) { fraction in
                UsageGauge(dial: UsageDial(title: "Codex · 5h", fraction: fraction,
                                           caption: "2h 18m", detail: "5-hour allowance"))
            }
        }.frame(width: 344)
        let size = try #require(ImageRenderer(content: gauges).nsImage?.size)
        #expect(size.width == 344 && size.height >= 90 && size.height <= 100)
    }
}
