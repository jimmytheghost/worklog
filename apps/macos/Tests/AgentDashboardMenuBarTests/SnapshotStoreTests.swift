import Foundation
import Testing
@testable import AgentDashboardMenuBar

private final class RefreshURLProtocol: URLProtocol {
    static var handler: ((URLRequest) throws -> (Int, String))?
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        let result: (Int, String)
        do {
            result = try Self.handler!(request)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
            return
        }
        let (status, body) = result
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}

@Suite("Refresh monitoring", .serialized)
struct SnapshotStoreTests {
    @Test @MainActor
    func offlineSummariesStayInTheirOwnRange() async throws {
        let id = UUID().uuidString
        let preferences = try #require(UserDefaults(suiteName: id))
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [RefreshURLProtocol.self]
        let session = URLSession(configuration: config)
        let cache = FileManager.default.temporaryDirectory.appending(path: id)
        defer {
            preferences.removePersistentDomain(forName: id)
            session.invalidateAndCancel()
            RefreshURLProtocol.handler = nil
            try? FileManager.default.removeItem(at: cache)
        }
        let json = """
        {"schemaVersion":1,"generatedAt":"2026-11-10T12:00:00Z","timezone":"UTC",
         "summary":[{"metric":"commits","unit":"count","freshness":"fresh","value":456}],
         "projects":[],"recentActivity":[],"sources":[],"agents":[{"sessionId":"unused-test-field"}]}
        """
        try Data(json.utf8).write(to: cache)
        let makeStore = { @MainActor in SnapshotStore(session: session, cacheURL: cache, preferences: preferences) }
        let store = makeStore()
        #expect(store.selectedPeriod == .month)
        #expect(store.snapshot?.metric("commits") == 456)
        #expect(store.metric("commits") == nil)
        RefreshURLProtocol.handler = { request in
            switch request.url?.path {
            case "/api/snapshot": return (200, json)
            case "/api/summary" where request.url?.query == "period=day": return (200, """
                {"schemaVersion":1,"period":"day","timezone":"UTC","generatedAt":"2026-11-10T00:10:00Z",
                 "metrics":{"tokens":13,"commits":1,"pushes":0,"activeDays":1,"projects":1},
                 "recentActivity":[],"hourlyActivity":[{"date":"2026-11-10T00:00:00Z","tokens":13,"commits":1}]}
                """)
            case "/api/summary": return (200, """
                {"schemaVersion":1,"period":"month","timezone":"UTC","generatedAt":"2026-11-10T12:00:00Z",
                 "metrics":{"tokens":0,"tokensKnowledge":"partial","commits":2,"pushes":0,"activeDays":1,"projects":1},
                 "recentActivity":[{"eventType":"git.commit.discovered","eventId":"1","occurredAt":"2026-11-10T10:00:00Z",
                                    "projectName":"Sample","summary":"Sample change"}]}
                """)
            default: return (200, """
                {"githubSync":"succeeded","codexSync":"succeeded","codexAccountSync":"succeeded"}
                """)
            }
        }
        await store.load()
        #expect(!store.usingCachedPeriod)
        #expect(store.metric("pushes") == nil)
        #expect(store.metric("codex_observed_tokens") == 0)
        #expect(store.periodSummary?.metrics.tokensKnowledge == "partial")
        let saved = try String(contentsOf: cache, encoding: .utf8)
        #expect(!saved.contains("unused-test-field"))
        let restored = makeStore()
        #expect(restored.usingCachedPeriod && restored.metric("commits") == 2)
        #expect(restored.meaningfulActivity.first?.projectName == "Sample")
        preferences.set("day", forKey: "worklog.selectedPeriod")
        let day = makeStore()
        await day.load()
        let offline = makeStore()
        #expect(offline.usingCachedPeriod && offline.metric("commits") == 1)
        #expect(offline.periodSummary?.hourlyActivity?.first?.tokens == 13)
        preferences.set("month", forKey: "worklog.selectedPeriod")
        let month = makeStore()
        #expect(month.metric("commits") == 2 && month.periodSummary?.hourlyActivity == nil)
        preferences.set("year", forKey: "worklog.selectedPeriod")
        let year = makeStore()
        await year.load() // Mismatched response must not replace the calendar-year summary.
        #expect(year.selectedPeriod == .year)
        #expect(year.metric("commits") == nil && year.meaningfulActivity.isEmpty)
    }

    @Test @MainActor
    func retriesStartupAfterAnEarlierLaunchFailed() async throws {
        try await checkServiceRecovery(refresh: false)
    }

    @Test @MainActor
    func refreshRestartsAStoppedService() async throws {
        try await checkServiceRecovery(refresh: true)
    }

    @MainActor
    private func checkServiceRecovery(refresh: Bool) async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [RefreshURLProtocol.self]
        let session = URLSession(configuration: config)
        let cache = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer {
            session.invalidateAndCancel()
            RefreshURLProtocol.handler = nil
            try? FileManager.default.removeItem(at: cache)
        }
        var serviceRunning = false
        var launches = 0
        var syncs = 0
        RefreshURLProtocol.handler = { request in
            guard serviceRunning else { throw URLError(.cannotConnectToHost) }
            switch request.url!.path {
            case "/api/sync":
                syncs += 1
                return (202, "{}")
            case "/health":
                return (200, """
                {"githubSync":"succeeded","codexSync":"succeeded","codexAccountSync":"succeeded"}
                """)
            case "/api/snapshot":
                return (200, """
                {"schemaVersion":1,"generatedAt":"2026-11-10T12:00:00Z","timezone":"America/Denver","summary":[],"projects":[],"activityDays":[],"recentActivity":[],"sources":[]}
                """)
            default: return (503, "{}")
            }
        }
        let store = SnapshotStore(session: session, cacheURL: cache, serviceLauncher: {
            launches += 1
            if launches == 1 { throw URLError(.fileDoesNotExist) }
            serviceRunning = true
        })
        await store.load()
        #expect(launches == 1)
        #expect(store.snapshot == nil)
        if refresh {
            await store.refresh()
        } else {
            await store.load()
        }
        #expect(launches == 2)
        #expect(store.state == .ready)
        #expect(store.snapshot != nil)
        #expect(syncs == (refresh ? 1 : 0))

        // A later service exit can also recover within the same app session.
        serviceRunning = false
        if refresh {
            await store.refresh()
        } else {
            await store.load()
        }
        #expect(launches == 3)
        #expect(store.state == .ready)
    }

    @Test @MainActor
    func waitsForSunoAndPreservesItsLastResultOffline() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [RefreshURLProtocol.self]
        let session = URLSession(configuration: config)
        let cache = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer {
            session.invalidateAndCancel()
            RefreshURLProtocol.handler = nil
            try? FileManager.default.removeItem(at: cache)
        }
        var checks = 0
        RefreshURLProtocol.handler = { request in
            switch request.url!.path {
            case "/api/sync": return (202, "{}")
            case "/health":
                checks += 1
                return (200, """
                {"githubSync":"disabled","codexSync":"disabled","codexAccountSync":"disabled","sunoSync":"\(checks == 1 ? "running" : "succeeded")"}
                """)
            case "/api/snapshot":
                let suno = checks < 2 ? #"{"status":"disconnected"}"# : """
                {"status":"connected","credits":{"scope":"monthly","remaining":0,"observedAt":"2026-12-18T12:00:00Z"},
                 "cycles":[{"firstObservedAt":"2026-12-11T12:00:00Z","lastObservedAt":"2026-12-18T12:00:00Z",
                   "used":200,"remaining":0,"allowance":200,"refill":true,"readings":5}]}
                """
                return (200, """
                {"schemaVersion":1,"generatedAt":"2026-12-18T12:00:00Z","timezone":"UTC","summary":[],"projects":[],
                 "recentActivity":[],"sources":[],"suno":\(suno)}
                """)
            default: return (503, "{}")
            }
        }
        let store = SnapshotStore(session: session, cacheURL: cache)
        #expect(store.sunoURL.absoluteString == "http://127.0.0.1:4317/suno")
        await store.refresh()
        #expect(checks == 2)
        #expect(store.state == .ready)
        #expect(store.snapshot?.suno?.credits?.remaining == 0)
        let offline = SnapshotStore(session: session, cacheURL: cache)
        #expect(offline.snapshot?.suno == store.snapshot?.suno)
        #expect(offline.snapshot?.suno?.cycles?.first?.used == 200)
    }

    @Test @MainActor
    func showsCompletedUpdatesWhileLocalSessionsAreStillRunning() async throws {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [RefreshURLProtocol.self]
        let session = URLSession(configuration: config)
        let cache = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer {
            session.invalidateAndCancel()
            RefreshURLProtocol.handler = nil
            try? FileManager.default.removeItem(at: cache)
        }
        var healthReads = 0
        var snapshotReads = 0
        var usedAsyncPreference = false
        RefreshURLProtocol.handler = { request in
            switch request.url!.path {
            case "/api/sync":
                usedAsyncPreference = request.value(forHTTPHeaderField: "Prefer") == "respond-async" && request.timeoutInterval == 15
                return (202, "{\"status\":\"running\"}")
            case "/health":
                healthReads += 1
                return (200, """
                {"githubSync":"succeeded","codexSync":"\(healthReads == 1 ? "running" : "failed")","codexAccountSync":"succeeded"}
                """)
            case "/api/snapshot":
                snapshotReads += 1
                return (200, """
                {"schemaVersion":1,"generatedAt":"2026-10-20T12:00:00Z","timezone":"America/Denver","summary":[{"metric":"commits","value":\(snapshotReads),"unit":"count","freshness":"fresh"}],"projects":[],"activityDays":[],"recentActivity":[],"sources":[]}
                """)
            default: return (503, "{}")
            }
        }
        let store = SnapshotStore(session: session, cacheURL: cache)
        let task = Task { await store.refresh() }
        for _ in 0..<200 {
            if store.refreshDetail == "Refreshing Codex sessions…" { break }
            try await Task.sleep(for: .milliseconds(10))
        }
        #expect(store.state == .refreshing)
        #expect(store.refreshDetail == "Refreshing Codex sessions…")
        #expect(store.snapshot?.metric("commits") == 2)
        #expect(usedAsyncPreference)
        await task.value
        #expect(healthReads == 2)
        #expect(store.snapshot?.metric("commits") == 3)
        #expect(store.state == .error("Some sources failed to refresh · showing available data"))
    }
}
