import SwiftUI

@main
struct AgentDashboardMenuBarApp: App {
    @StateObject private var store = SnapshotStore()

    var body: some Scene {
        MenuBarExtra {
            DashboardMenuView(store: store)
        } label: {
            if let menuBarSymbol {
                Label("Worklog", systemImage: menuBarSymbol)
            } else {
                Image(nsImage: Self.waveform).accessibilityLabel("Worklog")
            }
        }
        .menuBarExtraStyle(.window)
    }

    private static let waveform: NSImage = {
        let image = NSImage(size: NSSize(width: 22, height: 20), flipped: false) { rect in
            guard let context = NSGraphicsContext.current?.cgContext else { return false }
            context.addPath(WaveformMark().path(in: rect).cgPath)
            context.setStrokeColor(NSColor.black.cgColor)
            context.setLineCap(.round)
            context.setLineWidth(1.9)
            context.strokePath()
            return true
        }
        image.isTemplate = true
        return image
    }()

    private var menuBarSymbol: String? {
        switch store.state {
        case .refreshing, .startingService: return "arrow.triangle.2.circlepath"
        case .error: return "exclamationmark.circle"
        default: return nil
        }
    }
}
