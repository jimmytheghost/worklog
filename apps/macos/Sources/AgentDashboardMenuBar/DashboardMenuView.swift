import AppKit
import SwiftUI

struct DashboardMenuView: View {
    @ObservedObject var store: SnapshotStore
    @StateObject private var loginItem = LoginItemStore()
    @AppStorage("worklog.theme") private var theme = WorklogTheme.lime
    @AppStorage("worklog.showSuno") private var showSuno = true
    @AppStorage("worklog.showRecent") private var showRecent = true
    @State private var showingSettings = false
    @State private var showingHeatmap = false
    @State private var trend: TrendMetric?
    @State private var metric: HeatmapMetric = .all
    @State private var selectedDate: String?
    @State private var expandedRecent = false
    @State private var showingSources = false

    var body: some View {
        VStack(spacing: 0) {
            header
            if showingSettings {
                SettingsView(loginItem: loginItem, showSuno: $showSuno, showRecent: $showRecent) {
                    showingSettings = false
                }
            } else if let snapshot = store.snapshot {
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(spacing: 10) {
                            Group {
                                if showingHeatmap {
                                    ActivityHeatmapView(days: snapshot.displayedHeatmapDays,
                                                        metric: $metric, selectedDate: $selectedDate)
                                } else {
                                    OverviewView(store: store, snapshot: snapshot, selected: $trend)
                                }
                            }
                            .id("activity")
                            UsageView(snapshot: snapshot, sunoURL: store.sunoURL, showSuno: showSuno)
                            if showRecent { recentWork }
                        }
                        .padding(.horizontal, 12)
                        .padding(.bottom, 10)
                    }
                    .onChange(of: showingHeatmap) { proxy.scrollTo("activity", anchor: .top) }
                }
                .scrollBounceBehavior(.basedOnSize)
                .frame(height: min(showRecent ? 575 : 485, max(280, (NSScreen.main?.visibleFrame.height ?? 800) - 155)))
            } else {
                emptyState
            }
            theme.line.frame(height: 1)
            actions
        }
        .frame(width: 396)
        .foregroundStyle(theme.text)
        .background(theme.canvas)
        .tint(theme.accent)
        .environment(\.worklogTheme, theme)
        .environment(\.colorScheme, .dark)
        .task { await store.load() }
    }

    private var header: some View {
        VStack(spacing: 10) {
            HStack(spacing: 8) {
                WaveformMark().stroke(theme.accent, style: StrokeStyle(lineWidth: 2.6, lineCap: .round))
                    .frame(width: 28, height: 28)
                    .shadow(color: theme.accent.opacity(0.36), radius: 5)
                    .accessibilityHidden(true)
                Text("Worklog").font(.system(size: 24, weight: .semibold)).tracking(-1)
                Spacer()
                if store.periodIsLoading || store.state == .refreshing {
                    ProgressView().controlSize(.small)
                }
                Button {
                    showingSettings = false
                    showingHeatmap.toggle()
                } label: {
                    Group {
                        if showingHeatmap {
                            Image(systemName: "waveform.path.ecg").font(.system(size: 15, weight: .medium))
                        } else {
                            HeatmapIcon().frame(width: 17, height: 17)
                        }
                    }
                    .foregroundStyle(theme.accent)
                    .frame(width: 32, height: 30)
                    .contentShape(Rectangle())
                }
                .accessibilityLabel(showingHeatmap ? "Show overview" : "Show heatmap")
                .help(showingHeatmap ? "Show overview" : "Show 90-day heatmap")
                .headerControl(theme)
                ThemePicker(theme: $theme).headerControl(theme)
                Button { showingSettings.toggle() } label: {
                    Image(systemName: showingSettings ? "xmark" : "gearshape")
                        .font(.system(size: 15, weight: .medium))
                        .frame(width: 32, height: 30)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel(showingSettings ? "Close settings" : "Settings")
                .help(showingSettings ? "Close settings" : "Settings")
                .headerControl(theme)
            }
            HStack(spacing: 5) {
                Label("This Mac", systemImage: "laptopcomputer").fixedSize()
                Spacer(minLength: 0)
                Button { showingSources.toggle() } label: {
                    TimelineView(.periodic(from: .now, by: 60)) { context in
                        HStack(spacing: 5) {
                            let status = status(at: context.date)
                            Image(systemName: status.warning ? "exclamationmark.circle" : "checkmark.circle")
                                .foregroundStyle(status.warning ? Color.orange : theme.accent)
                            Text(status.label)
                        }
                        .multilineTextAlignment(.trailing)
                        .fixedSize(horizontal: false, vertical: true)
                        .contentShape(Rectangle())
                    }
                }
                .help("Source status and last successful checks")
                .accessibilityHint("Show source status")
                .popover(isPresented: $showingSources, arrowEdge: .bottom) { sources }
            }
            .font(.worklogMono(11))
            .foregroundStyle(theme.muted)
        }
        .buttonStyle(.plain)
        .padding(.horizontal, 17).padding(.top, 15).padding(.bottom, 12)
    }

    private func status(at now: Date) -> (label: String, warning: Bool) {
        switch store.state {
        case .loading: return ("Loading…", false)
        case .startingService: return ("Starting service…", false)
        case .refreshing: return (store.refreshDetail, false)
        case .error(let message): return (message, true)
        case .ready:
            guard let snapshot = store.snapshot else { return ("Offline", true) }
            guard snapshot.syncSummary == "Up to date" else { return (snapshot.syncSummary, true) }
            guard let last = snapshot.sources.compactMap({ $0.lastSucceededAt.flatMap(DashboardSnapshot.timestamp) }).max()
            else { return ("No recent check", true) }
            let stale = now.timeIntervalSince(last) >= 35 * 60
            return ((stale ? "Last check " : "Updated ") + Self.age(last, at: now), stale)
        }
    }

    private static func age(_ date: Date, at now: Date) -> String {
        let minutes = Int(now.timeIntervalSince(date) / 60)
        if minutes < 1 { return "just now" }
        if minutes < 60 { return "\(minutes)m ago" }
        if minutes < 1440 { return "\(minutes / 60)h ago" }
        return "\(minutes / 1440)d ago"
    }

    private var sources: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Source status").font(.headline)
            if let snapshot = store.snapshot {
                ForEach(snapshot.sources.filter { $0.sourceSystem != "openai_usage" }, id: \.sourceSystem) { source in
                    let names = ["codex_local": "Codex sessions", "codex_account": "Codex account", "github": "GitHub"]
                    HStack {
                        Text(names[source.sourceSystem] ?? source.sourceSystem)
                        Spacer()
                        Text(source.status == "connected" ? source.freshness : source.status.replacingOccurrences(of: "_", with: " "))
                            .foregroundStyle(theme.muted)
                    }
                    if let date = source.lastSucceededAt.flatMap(DashboardSnapshot.timestamp) {
                        Text(date.formatted(date: .abbreviated, time: .shortened)).foregroundStyle(theme.muted)
                    }
                }
                Divider()
                Text("Reporting zone · \(snapshot.timezone)")
                if let date = DashboardSnapshot.timestamp(snapshot.generatedAt) {
                    Text("Snapshot · \(date.formatted(date: .abbreviated, time: .shortened))")
                }
                if let date = store.periodSummary?.generatedAt.flatMap(DashboardSnapshot.timestamp) {
                    Text("Totals · \(date.formatted(date: .abbreviated, time: .shortened))")
                }
                Text("GitHub observations can include work from other devices. Observed tokens and agents are local to this Mac. * marks partial coverage.")
                    .foregroundStyle(theme.muted).fixedSize(horizontal: false, vertical: true)
            } else { Text("Waiting for the local service.") }
        }
        .font(.worklogMono(11)).padding(15).frame(width: 306, alignment: .leading)
        .foregroundStyle(theme.text).background(theme.panel).environment(\.colorScheme, .dark)
    }

    private var recentWork: some View {
        let rows = store.meaningfulActivity
        return VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 7) {
                Image(systemName: "clock.arrow.circlepath").foregroundStyle(theme.accent)
                Text("Recent work").font(.system(size: 15, weight: .semibold))
                Spacer()
                if rows.count > 2 {
                    Button(expandedRecent ? "Show less" : "Show \(rows.count)") { expandedRecent.toggle() }
                        .font(.worklogMono(11)).buttonStyle(.plain).foregroundStyle(theme.muted)
                }
            }
            if rows.isEmpty {
                Text(store.periodSummary != nil ? "No recent commits or pushes." :
                        (store.periodIsLoading ? "Loading recent work…" : "Recent work unavailable"))
                    .foregroundStyle(theme.muted).font(.callout)
            }
            ForEach(rows.prefix(expandedRecent ? 5 : 2)) { activity in
                let push = activity.eventType == "github.push.observed"
                HStack(spacing: 7) {
                    Group {
                        if push {
                            Image(systemName: "arrow.up.circle").foregroundStyle(theme.pushes)
                        } else {
                            Path { path in
                                path.move(to: CGPoint(x: 1, y: 8))
                                path.addLine(to: CGPoint(x: 5, y: 8))
                                path.addEllipse(in: CGRect(x: 5, y: 5, width: 6, height: 6))
                                path.move(to: CGPoint(x: 11, y: 8))
                                path.addLine(to: CGPoint(x: 15, y: 8))
                            }.stroke(theme.commits, style: StrokeStyle(lineWidth: 1.5, lineCap: .round))
                        }
                    }
                    .frame(width: 16, height: 16)
                    .accessibilityHidden(true)
                    Text(activity.projectName ?? activity.summary)
                        .font(.system(size: 13, weight: .medium)).lineLimit(1)
                    Spacer(minLength: 0)
                    TimelineView(.periodic(from: .now, by: 60)) { context in
                        let age = DashboardSnapshot.timestamp(activity.occurredAt).map { Self.age($0, at: context.date) }
                        Text((push ? "Push" : "Commit") + (age.map { " · " + $0 } ?? ""))
                            .foregroundStyle(theme.muted).font(.worklogMono(11)).fixedSize()
                    }
                }
                .frame(height: 24)
                .accessibilityElement(children: .combine)
                .accessibilityHint(activity.summary)
                .help(activity.summary)
            }
        }
        .padding(.horizontal, 5).padding(.top, 4)
    }

    private var emptyState: some View {
        VStack(spacing: 10) {
            if case let .error(message) = store.state {
                Image(systemName: "wifi.slash").font(.title2)
                Text("Worklog is offline").font(.headline)
                Text(message).foregroundStyle(theme.muted)
                Button("Try Again") { Task { await store.load() } }
            } else {
                ProgressView().controlSize(.small)
                Text("Loading your worklog…")
            }
        }
        .frame(maxWidth: .infinity, minHeight: 190)
    }

    private var actions: some View {
        HStack {
            Button { Task { await store.refresh() } } label: {
                Label("Refresh", systemImage: "arrow.clockwise")
            }
            .disabled(store.state == .refreshing || store.state == .startingService)
            Spacer()
            Button("Quit") { NSApplication.shared.terminate(nil) }.help("Quit Worklog")
        }
        .foregroundStyle(theme.muted)
        .overlay {
            Link(destination: URL(string: "https://jimmyweber.com/worklog")!) {
                HStack(spacing: 5) {
                    Text("View on Website")
                    Image(systemName: "arrow.up.right")
                }.foregroundStyle(theme.accent)
            }
        }
        .font(.system(size: 12, weight: .medium)).buttonStyle(.plain)
        .padding(.horizontal, 17).frame(height: 44)
    }
}

private extension View {
    func headerControl(_ theme: WorklogTheme) -> some View {
        background(theme.panel, in: RoundedRectangle(cornerRadius: 9))
            .overlay(RoundedRectangle(cornerRadius: 9).strokeBorder(theme.line))
    }
}
