import SwiftUI
import CoreText

private extension Color {
    init(rgb: Int) {
        self.init(.sRGB, red: Double(rgb >> 16) / 255, green: Double((rgb >> 8) & 255) / 255,
                  blue: Double(rgb & 255) / 255)
    }
}

// Keep these triples and metric colors aligned with the website's dashboard panels.
enum WorklogTheme: String, CaseIterable, Identifiable {
    case lime = "Lime", blue = "Neon blue", violet = "Violet", coral = "Coral", amber = "Amber", mono = "Mono"

    var id: String { rawValue }
    private var palette: (accent: Int, canvas: Int, panel: Int) {
        switch self {
        case .lime: (0xbcf776, 0x070b0f, 0x0d1319)
        case .blue: (0x55dbff, 0x050c14, 0x0b1723)
        case .violet: (0xc0a0ff, 0x0b0913, 0x151222)
        case .coral: (0xff907f, 0x10090c, 0x1c1318)
        case .amber: (0xffca62, 0x100d08, 0x1a1711)
        case .mono: (0xffffff, 0x090909, 0x141414)
        }
    }
    var accent: Color { Color(rgb: palette.accent) }
    var canvas: Color { Color(rgb: palette.canvas) }
    var panel: Color { Color(rgb: palette.panel) }
    var line: Color { Color(rgb: self == .mono ? 0xffffff : 0xb6d2e0).opacity(0.15) }
    var muted: Color { Color(rgb: self == .mono ? 0xb4b4b4 : 0xa0afbc) }
    var text: Color { Color(rgb: 0xf1f6f9) }
    var commits: Color { self == .mono ? text : Color(rgb: self == .blue ? 0xbcf776 : 0x51d8ff) }
    var pushes: Color { self == .mono ? muted : Color(rgb: 0x898eff) }
    var tokens: Color { self == .mono ? text : Color(rgb: self == .violet ? 0xbcf776 : 0xdf99ff) }
    var agents: Color { self == .mono ? muted : Color(rgb: 0x48e3bc) }
    var subagents: Color { self == .mono ? text : Color(rgb: self == .coral ? 0xbcf776 : 0xff8e9c) }
    var projects: Color { self == .mono ? muted : Color(rgb: self == .amber ? 0xbcf776 : 0xffc47d) }
}

private struct ThemeKey: EnvironmentKey {
    static let defaultValue = WorklogTheme.lime
}
extension EnvironmentValues {
    var worklogTheme: WorklogTheme {
        get { self[ThemeKey.self] }
        set { self[ThemeKey.self] = newValue }
    }
}

extension Font {
    private static let hasWorklogFont: Bool = {
        guard let url = Bundle.main.url(forResource: "roboto-mono-latin", withExtension: "woff2") else { return false }
        return CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
    }()
    static func worklogMono(_ size: CGFloat) -> Font {
        hasWorklogFont ? .custom("RobotoMono-Regular", fixedSize: size) : .system(size: size, design: .monospaced)
    }
}

private struct WorklogPanel: ViewModifier {
    @Environment(\.worklogTheme) private var theme
    func body(content: Content) -> some View {
        let box = RoundedRectangle(cornerRadius: 15, style: .continuous)
        content.background(theme.panel, in: box).overlay(box.strokeBorder(theme.line))
    }
}
extension View {
    func worklogPanel() -> some View { modifier(WorklogPanel()) }
}

struct WaveformMark: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        for (index, length) in [5, 19, 34, 14, 26, 14, 6].enumerated() {
            let x = rect.minX + (4 + 6 * CGFloat(index)) * rect.width / 44
            let half = CGFloat(length) * rect.height / 88
            path.move(to: CGPoint(x: x, y: rect.midY - half))
            path.addLine(to: CGPoint(x: x, y: rect.midY + half))
        }
        return path
    }
}

struct ThemePicker: View {
    @Binding var theme: WorklogTheme
    @State private var open = false

    var body: some View {
        Button { open.toggle() } label: {
            HStack(spacing: 7) {
                Circle().fill(theme.accent).frame(width: 10, height: 10)
                    .shadow(color: theme.accent.opacity(0.45), radius: 4)
                Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(theme.muted)
            }
            .frame(width: 46, height: 30)
            .contentShape(Rectangle())
        }
        .accessibilityLabel("Color theme")
        .accessibilityValue(theme.rawValue)
        .help("Color theme · \(theme.rawValue)")
        .popover(isPresented: $open, arrowEdge: .bottom) {
            VStack(alignment: .leading, spacing: 1) {
                Text("Color theme").font(.worklogMono(11)).foregroundStyle(theme.muted).padding(8)
                ForEach(WorklogTheme.allCases) { option in
                    ThemeRow(option: option, selected: option == theme) {
                        theme = option
                        open = false
                    }
                }
            }
            .padding(6)
            .frame(width: 202)
            .background(theme.panel)
            .environment(\.colorScheme, .dark)
        }
    }
}

private struct ThemeRow: View {
    let option: WorklogTheme
    let selected: Bool
    let choose: () -> Void
    @State private var hovered = false

    var body: some View {
        Button(action: choose) {
            HStack(spacing: 10) {
                Path { p in
                    p.move(to: CGPoint(x: 1, y: 13))
                    for (x, y) in [(11, 7), (20, 11), (32, 3), (43, 9), (52, 5)] {
                        let mid = (p.currentPoint!.x + CGFloat(x)) / 2
                        p.addCurve(to: CGPoint(x: x, y: y), control1: CGPoint(x: mid, y: p.currentPoint!.y),
                                   control2: CGPoint(x: mid, y: CGFloat(y)))
                    }
                }
                .stroke(option.accent, style: StrokeStyle(lineWidth: 1.8, lineCap: .round))
                .frame(width: 53, height: 16)
                Text(option.rawValue).font(.worklogMono(12))
                Spacer()
                if selected { Image(systemName: "checkmark").font(.caption.bold()) }
            }
            .foregroundStyle(option.accent)
            .padding(8)
            .background(option.accent.opacity(hovered ? 0.13 : 0), in: RoundedRectangle(cornerRadius: 7))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovered = $0 }
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
