import Foundation

@MainActor
final class SnapshotStore: ObservableObject {
    enum State: Equatable {
        case loading
        case startingService
        case ready
        case refreshing
        case error(String)
    }

    @Published private(set) var snapshot: DashboardSnapshot?
    @Published private(set) var periodSummary: PeriodSummary?
    @Published private(set) var selectedPeriod: ActivityPeriod
    @Published private(set) var periodIsLoading = false
    @Published private(set) var usingCachedPeriod = false
    private var periodRequest = 0
    private var savedPeriods: [String: PeriodSummary] = [:]
    @Published private(set) var refreshDetail = "Refreshing collectors…"
    @Published private(set) var state: State

    var sunoURL: URL { baseURL.appending(path: "suno") }

    private let baseURL: URL
    private let session: URLSession
    private let cacheURL: URL
    private let preferences: UserDefaults
    private var requestInFlight = false
    private let serviceLauncher: (() throws -> Void)?

    init(
        baseURL: URL = URL(string: "http://127.0.0.1:4317")!,
        session: URLSession = .shared,
        cacheURL: URL? = nil,
        preferences: UserDefaults = .standard,
        serviceLauncher: (() throws -> Void)? = nil
    ) {
        self.baseURL = baseURL
        self.session = session
        self.preferences = preferences
        self.serviceLauncher = serviceLauncher
        self.cacheURL = cacheURL ?? Self.defaultCacheURL
        let cache = Self.readCache(from: self.cacheURL)
        let savedPeriod = preferences.string(forKey: "worklog.selectedPeriod")
        let period = savedPeriod.flatMap(ActivityPeriod.init(rawValue:)) ?? .month
        snapshot = cache?.snapshot
        savedPeriods = cache?.periods ?? [:]
        selectedPeriod = period
        periodSummary = cache?.periods[period.rawValue]
        state = cache == nil ? .loading : .ready
        usingCachedPeriod = periodSummary != nil
    }

    func metric(_ name: String) -> Double? {
        if let metrics = periodSummary?.metrics {
            switch name {
            case "codex_observed_tokens": return metrics.tokens
            case "codex_agents": return metrics.agents
            case "codex_subagents": return metrics.subagents
            case "commits": return metrics.commits > 0 || snapshot?.metric("commits") != nil ? metrics.commits : nil
            case "pushes": return metrics.pushes > 0 || snapshot?.metric("pushes") != nil ? metrics.pushes : nil
            case "active_days", "active_projects":
                let count = name == "active_days" ? metrics.activeDays : metrics.projects
                return count > 0 || snapshot?.metric("commits") != nil || snapshot?.metric("pushes") != nil ? count : nil
            default: return nil
            }
        }
        // The snapshot's rolling 365 days are not a calendar Year summary.
        return nil
    }

    var meaningfulActivity: [DashboardSnapshot.Activity] {
        if let periodSummary {
            return Array(periodSummary.recentActivity.filter(\.isMeaningful).prefix(5))
        }
        return []
    }

    func selectPeriod(_ period: ActivityPeriod) {
        guard selectedPeriod != period else { return }
        selectedPeriod = period
        periodSummary = savedPeriods[period.rawValue]
        usingCachedPeriod = periodSummary != nil
        preferences.set(period.rawValue, forKey: "worklog.selectedPeriod")
        Task { await fetchPeriodSummary() }
    }

    func load() async {
        guard !requestInFlight else { return }
        await fetchSnapshot(showLoading: snapshot == nil)
    }

    func refresh() async {
        guard !requestInFlight else { return }
        requestInFlight = true
        state = .refreshing
        defer { requestInFlight = false }

        do {
            do {
                try await requestCollectorRefresh()
            } catch {
                guard Self.isConnectionFailure(error) else { throw error }
                try startLocalService()
                state = .startingService
                try await waitForLocalService()
                state = .refreshing
                try await requestCollectorRefresh()
            }
            try await fetchSnapshotWhileLocked()
            await fetchPeriodSummary()
            try await followRunningCollectors()
        } catch is CancellationError {
            state = .ready
        } catch {
            state = .error(Self.calmMessage(for: error, cached: snapshot != nil))
        }
    }

    private func requestCollectorRefresh() async throws {
        var request = URLRequest(url: baseURL.appending(path: "api/sync"))
        request.httpMethod = "POST"
        request.setValue("respond-async", forHTTPHeaderField: "Prefer")
        request.timeoutInterval = 15
        let (_, response) = try await session.data(for: request)
        try Self.requireSuccess(response)
    }

    private func fetchSnapshot(showLoading: Bool) async {
        requestInFlight = true
        if showLoading { state = .loading }
        defer { requestInFlight = false }

        do {
            try await fetchSnapshotWhileLocked()
            await fetchPeriodSummary()
            try await followRunningCollectors()
        } catch is CancellationError {
            state = .ready
        } catch {
            if Self.isConnectionFailure(error) {
                do {
                    try startLocalService()
                    state = .startingService
                    try await waitForLocalService()
                    await fetchPeriodSummary()
                    try await followRunningCollectors()
                    return
                } catch {
                    state = .error(Self.calmMessage(for: error, cached: snapshot != nil))
                    return
                }
            }
            state = .error(Self.calmMessage(for: error, cached: snapshot != nil))
        }
    }

    private struct CollectorHealth: Decodable {
        let githubSync: String
        let codexSync: String
        let codexAccountSync: String
        let sunoSync: String?

        var runningNames: [String] {
            [("GitHub", githubSync), ("Codex sessions", codexSync), ("Codex account", codexAccountSync),
             ("Suno", sunoSync)]
                .filter { $0.1 == "running" }.map { $0.0 }
        }

        var failed: Bool {
            [githubSync, codexSync, codexAccountSync, sunoSync].contains("failed")
        }
    }

    private func followRunningCollectors() async throws {
        while true {
            try Task.checkCancellation()
            var request = URLRequest(url: baseURL.appending(path: "health"))
            request.timeoutInterval = 15
            let (data, response) = try await session.data(for: request)
            try Self.requireSuccess(response)
            let health = try JSONDecoder().decode(CollectorHealth.self, from: data)
            // Read partial results too, so a slow collector never hides completed updates.
            try await fetchSnapshotWhileLocked()
            await fetchPeriodSummary()
            guard !health.runningNames.isEmpty else {
                state = .ready
                if health.failed { state = .error("Some sources failed to refresh · showing available data") }
                return
            }
            refreshDetail = "Refreshing " + health.runningNames.joined(separator: ", ") + "…"
            state = .refreshing
            try await Task.sleep(for: .seconds(2))
        }
    }

    private func startLocalService() throws {
        if let serviceLauncher {
            try serviceLauncher()
            return
        }
        let environment = ProcessInfo.processInfo.environment
        let configuredRoot = Bundle.main.object(forInfoDictionaryKey: "AgentDashboardProjectRoot") as? String
        guard let projectRoot = configuredRoot ?? environment["AGENT_DASHBOARD_PROJECT_ROOT"],
              !projectRoot.isEmpty else {
            throw URLError(.fileDoesNotExist)
        }
        let launcher = URL(fileURLWithPath: projectRoot).appending(path: "launch.command")
        guard FileManager.default.isExecutableFile(atPath: launcher.path) else {
            throw URLError(.fileDoesNotExist)
        }

        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/zsh")
        process.arguments = ["-l", launcher.path]
        // Older launch.command versions open the loopback dashboard by default.
        process.environment = environment.merging(["DASHBOARD_OPEN_BROWSER": "0"]) { _, quiet in quiet }
        process.currentDirectoryURL = URL(fileURLWithPath: projectRoot)
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        try process.run()
    }

    private func waitForLocalService() async throws {
        for _ in 0..<120 {
            try await Task.sleep(for: .milliseconds(500))
            do {
                try await fetchSnapshotWhileLocked()
                return
            } catch {
                if !Self.isConnectionFailure(error) { throw error }
            }
        }
        throw URLError(.timedOut)
    }

    private func fetchSnapshotWhileLocked() async throws {
        var request = URLRequest(url: baseURL.appending(path: "api/snapshot"))
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.timeoutInterval = 15
        let (data, response) = try await session.data(for: request)
        try Self.requireSuccess(response)
        let decoded = try JSONDecoder().decode(DashboardSnapshot.self, from: data)
        if snapshot?.timezone != decoded.timezone {
            savedPeriods = [:]
            periodSummary = nil
        }
        snapshot = decoded
        if state != .refreshing { state = .ready }
        saveCache()
    }

    private func fetchPeriodSummary() async {
        let requestedPeriod = selectedPeriod
        periodRequest += 1
        let requestID = periodRequest
        periodIsLoading = true
        defer { if requestID == periodRequest { periodIsLoading = false } }
        do {
            var components = URLComponents(url: baseURL.appending(path: "api/summary"), resolvingAgainstBaseURL: false)!
            components.queryItems = [URLQueryItem(name: "period", value: requestedPeriod.rawValue)]
            var request = URLRequest(url: components.url!)
            request.setValue("application/json", forHTTPHeaderField: "Accept")
            request.timeoutInterval = 15
            let (data, response) = try await session.data(for: request)
            try Self.requireSuccess(response)
            let decoded = try JSONDecoder().decode(PeriodSummary.self, from: data)
            guard requestID == periodRequest, selectedPeriod == requestedPeriod else { return }
            guard decoded.period == requestedPeriod, decoded.timezone == snapshot?.timezone else {
                throw URLError(.cannotParseResponse)
            }
            periodSummary = decoded
            usingCachedPeriod = false
            savedPeriods[requestedPeriod.rawValue] = decoded
            saveCache()
        } catch {
            if requestID == periodRequest { usingCachedPeriod = periodSummary != nil }
        }
    }

    private static func requireSuccess(_ response: URLResponse) throws {
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
    }

    private static func isConnectionFailure(_ error: Error) -> Bool {
        guard let code = (error as? URLError)?.code else { return false }
        return code == .cannotConnectToHost || code == .cannotFindHost || code == .networkConnectionLost
    }

    private static var defaultCacheURL: URL {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return support
            .appending(path: "AgentDashboard", directoryHint: .isDirectory)
            .appending(path: "snapshot.json")
    }

    // Cache just the decoded native fields, never raw collector/session metadata.
    private struct Cache: Codable {
        let snapshot: DashboardSnapshot
        let periods: [String: PeriodSummary]
    }

    private static func readCache(from url: URL) -> Cache? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        let decoder = JSONDecoder()
        if let cache = try? decoder.decode(Cache.self, from: data) { return cache }
        guard let legacy = try? decoder.decode(DashboardSnapshot.self, from: data) else { return nil }
        return Cache(snapshot: legacy, periods: [:])
    }

    private func saveCache() {
        guard let snapshot, let data = try? JSONEncoder().encode(Cache(snapshot: snapshot, periods: savedPeriods)) else { return }
        try? FileManager.default.createDirectory(
            at: cacheURL.deletingLastPathComponent(),
            withIntermediateDirectories: true
        )
        try? data.write(to: cacheURL, options: .atomic)
    }

    private static func calmMessage(for error: Error, cached: Bool) -> String {
        if cached { return "Showing cached data · service unavailable" }
        if (error as? URLError)?.code == .cannotConnectToHost {
            return "Local service isn’t running"
        }
        return "Dashboard data is temporarily unavailable"
    }
}
