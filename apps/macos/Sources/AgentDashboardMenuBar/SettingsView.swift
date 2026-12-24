import AppKit
import ServiceManagement
import SwiftUI

struct SettingsView: View {
    @ObservedObject var loginItem: LoginItemStore
    @Binding var showSuno: Bool
    @Binding var showRecent: Bool
    var close: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack {
                Text("Settings").font(.headline)
                Spacer()
                Button("Done", action: close)
                    .buttonStyle(.borderless)
            }

            VStack(alignment: .leading, spacing: 8) {
                Toggle("Start on computer startup", isOn: Binding(
                    get: { loginItem.isEnabled },
                    set: { loginItem.setEnabled($0) }
                ))
                .toggleStyle(.switch)
                .controlSize(.small)
                .disabled(!loginItem.isPackagedApp)

                Text("Open Worklog in the menu bar when you sign in to your Mac.")
                    .font(.caption)
                    .foregroundStyle(.secondary)

                if !loginItem.isPackagedApp {
                    Text("Open the packaged Worklog app to change this setting.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                } else if loginItem.needsApproval {
                    Text("Allow Worklog in macOS Login Items to enable startup.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Button("Open Login Items…") {
                        SMAppService.openSystemSettingsLoginItems()
                    }
                    .controlSize(.small)
                }

                if let message = loginItem.errorMessage {
                    Text(message)
                        .font(.caption)
                        .foregroundStyle(.orange)
                        .textSelection(.enabled)
                }
            }
            .padding(12)
            .background(Color.primary.opacity(0.045), in: RoundedRectangle(cornerRadius: 9))
            VStack(alignment: .leading, spacing: 10) {
                Toggle("Show Suno credits", isOn: $showSuno)
                Toggle("Show recent work", isOn: $showRecent)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .toggleStyle(.switch).controlSize(.small)
            .padding(12).worklogPanel()
        }
        .padding(14)
        .frame(minHeight: 190)
        .onAppear { loginItem.refresh() }
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            loginItem.refresh()
        }
    }
}
