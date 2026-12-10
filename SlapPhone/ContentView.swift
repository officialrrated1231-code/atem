import SwiftUI

struct ContentView: View {
    @EnvironmentObject private var c: SlapController
    @Environment(\.scenePhase) private var scenePhase
    @State private var shake: CGFloat = 0
    @State private var flash = false
    @State private var showSettings = false

    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(white: 0.08), Color(white: 0.02)],
                           startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea()

            Color.red.opacity(flash ? 0.35 * (0.4 + c.lastIntensity) : 0)
                .ignoresSafeArea()
                .allowsHitTesting(false)

            VStack(spacing: 24) {
                header
                Spacer()
                faceView
                Text(c.lastLine.isEmpty ? (c.enabled ? "Go on. Slap me." : "Sleeping…") : c.lastLine)
                    .font(.title2.weight(.bold))
                    .multilineTextAlignment(.center)
                    .frame(minHeight: 70)
                    .padding(.horizontal)
                    .id(c.slapID)
                    .transition(.scale.combined(with: .opacity))
                if c.combo >= 2 {
                    Text("\(c.combo)× COMBO")
                        .font(.headline.monospaced())
                        .foregroundStyle(.orange)
                        .transition(.scale)
                }
                Spacer()
                ForceMeter(detector: c.detector)
                    .frame(height: 14)
                    .padding(.horizontal)
                stats
            }
            .padding()
            .offset(x: shake)
        }
        .animation(.spring(response: 0.25, dampingFraction: 0.5), value: c.slapID)
        .onChange(of: c.slapID) { _ in react() }
        .onChange(of: scenePhase) { phase in c.appBecameActive(phase == .active) }
        .sheet(isPresented: $showSettings) { SettingsView().environmentObject(c) }
    }

    private var header: some View {
        HStack {
            Text("SlapPhone").font(.largeTitle.weight(.heavy))
            Spacer()
            Button { showSettings = true } label: {
                Image(systemName: "slider.horizontal.3").font(.title2)
            }
            .accessibilityLabel("Settings")
        }
    }

    private var faceView: some View {
        Text(c.face)
            .font(.system(size: 160))
            .scaleEffect(c.isHurt ? 1.0 + 0.15 * c.lastIntensity : 1)
            .rotationEffect(.degrees(c.isHurt ? Double.random(in: -12...12) : 0))
            .onTapGesture { c.slap(intensity: 0.5) }   // test without hitting the phone
            .accessibilityLabel("Face. Tap to test a slap.")
    }

    private var stats: some View {
        HStack {
            stat("\(c.totalSlaps)", "slaps")
            Divider().frame(height: 36)
            stat("\(c.bestCombo)", "best combo")
            Divider().frame(height: 36)
            stat(c.pack.emoji, c.pack.name)
        }
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity)
        .background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 16))
    }

    private func stat(_ value: String, _ label: String) -> some View {
        VStack(spacing: 2) {
            Text(value).font(.title2.weight(.bold).monospacedDigit())
            Text(label).font(.caption).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
    }

    private func react() {
        let amp = 10 + 25 * c.lastIntensity
        withAnimation(.easeOut(duration: 0.05)) { flash = true; shake = amp }
        Task { @MainActor in
            for x in [-amp, amp * 0.6, -amp * 0.3, 0] {
                try? await Task.sleep(nanoseconds: 50_000_000)
                withAnimation(.easeOut(duration: 0.05)) { shake = x }
            }
            withAnimation(.easeOut(duration: 0.4)) { flash = false }
        }
    }
}

struct ForceMeter: View {
    @ObservedObject var detector: SlapDetector

    var body: some View {
        GeometryReader { geo in
            let force = detector.liveForce
            let threshold = detector.threshold
            let maxForce = threshold * 2
            let fill = min(1, force / maxForce)
            let mark = 0.5   // threshold sits at the middle of the bar
            ZStack(alignment: .leading) {
                Capsule().fill(.white.opacity(0.08))
                Capsule()
                    .fill(fill >= mark ? Color.red : Color.green)
                    .frame(width: geo.size.width * fill)
                Rectangle().fill(.white.opacity(0.6))
                    .frame(width: 2)
                    .offset(x: geo.size.width * mark)
            }
        }
        .accessibilityLabel("Impact meter")
    }
}

struct SettingsView: View {
    @EnvironmentObject private var c: SlapController
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Toggle("Listening for slaps", isOn: $c.enabled)
                } footer: {
                    Text("Slap detection runs while the app is open. The screen stays awake while listening.")
                }

                Section("Sensitivity") {
                    HStack {
                        Image(systemName: "hand.raised")
                        Slider(value: $c.sensitivity, in: 0...1)
                        Image(systemName: "hand.tap")
                    }
                    Text(String(format: "Triggers at %.1f g of jolt", c.detector.threshold))
                        .font(.caption).foregroundStyle(.secondary)
                }

                Section("Voice") {
                    Picker("Voice pack", selection: $c.packID) {
                        ForEach(VoicePack.all) { p in
                            Text("\(p.emoji)  \(p.name)").tag(p.id)
                        }
                    }
                    .pickerStyle(.inline)
                    .labelsHidden()
                }

                Section("Effects") {
                    Toggle("Slap sound", isOn: $c.slapSound)
                    Toggle("Haptics", isOn: $c.haptics)
                    Button("Test slap") { c.slap(intensity: Double.random(in: 0.3...1)) }
                }

                Section {
                    Button("Reset stats", role: .destructive) { c.resetStats() }
                }
            }
            .navigationTitle("Settings")
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
    }
}
