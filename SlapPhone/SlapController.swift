import SwiftUI
import UIKit

/// Ties the detector, the sound engine and the UI state together.
@MainActor
final class SlapController: ObservableObject {
    @Published private(set) var lastIntensity: Double = 0
    @Published private(set) var lastLine: String = ""
    @Published private(set) var combo: Int = 0
    @Published private(set) var slapID = 0          // bumps on every slap, drives animations
    @Published private(set) var isHurt = false

    private let defaults = UserDefaults.standard

    @Published var totalSlaps: Int { didSet { defaults.set(totalSlaps, forKey: "totalSlaps") } }
    @Published var bestCombo: Int { didSet { defaults.set(bestCombo, forKey: "bestCombo") } }
    @Published var packID: String { didSet { defaults.set(packID, forKey: "packID") } }
    @Published var sensitivity: Double {
        didSet { defaults.set(sensitivity, forKey: "sensitivity"); detector.sensitivity = sensitivity }
    }
    @Published var slapSound: Bool { didSet { defaults.set(slapSound, forKey: "slapSound") } }
    @Published var haptics: Bool { didSet { defaults.set(haptics, forKey: "haptics") } }
    @Published var enabled: Bool { didSet { defaults.set(enabled, forKey: "enabled"); updateRunning() } }

    let detector = SlapDetector()
    private let sound = SoundEngine()
    private let haptic = UIImpactFeedbackGenerator(style: .heavy)
    private var lastSlapAt = Date.distantPast
    private var recoverTask: Task<Void, Never>?

    var pack: VoicePack { VoicePack.all.first { $0.id == packID } ?? .ouch }

    init() {
        let d = UserDefaults.standard
        d.register(defaults: [
            "packID": VoicePack.ouch.id, "sensitivity": 0.5,
            "slapSound": true, "haptics": true, "enabled": true,
        ])
        totalSlaps = d.integer(forKey: "totalSlaps")
        bestCombo = d.integer(forKey: "bestCombo")
        packID = d.string(forKey: "packID") ?? VoicePack.ouch.id
        sensitivity = d.double(forKey: "sensitivity")
        slapSound = d.bool(forKey: "slapSound")
        haptics = d.bool(forKey: "haptics")
        enabled = d.bool(forKey: "enabled")

        detector.sensitivity = sensitivity
        detector.onSlap = { [weak self] intensity in
            Task { @MainActor in self?.slap(intensity: intensity) }
        }
        updateRunning()
    }

    func appBecameActive(_ active: Bool) {
        // Keep the screen awake while listening; release it otherwise.
        UIApplication.shared.isIdleTimerDisabled = active && enabled
        if active { updateRunning() } else { detector.stop() }
    }

    func resetStats() {
        totalSlaps = 0
        bestCombo = 0
    }

    /// Also used by the "test" button.
    func slap(intensity: Double) {
        let now = Date()
        combo = now.timeIntervalSince(lastSlapAt) < 1.5 ? combo + 1 : 1
        lastSlapAt = now
        bestCombo = max(bestCombo, combo)
        totalSlaps += 1
        lastIntensity = intensity
        slapID += 1
        isHurt = true

        if haptics {
            haptic.impactOccurred(intensity: CGFloat(0.5 + 0.5 * intensity))
            haptic.prepare()
        }
        if slapSound { sound.playSlap(intensity: intensity) }
        if let line = pack.line(intensity: intensity, combo: combo) {
            lastLine = line
            sound.say(line, pack: pack, intensity: intensity)
        } else {
            lastLine = ["*SMACK*", "*THWACK*", "*SLAP*"].randomElement()!
        }

        recoverTask?.cancel()
        recoverTask = Task { [weak self] in
            try? await Task.sleep(nanoseconds: 1_600_000_000)
            guard !Task.isCancelled else { return }
            self?.isHurt = false
            self?.combo = 0
        }
    }

    var face: String {
        guard isHurt else { return enabled ? "🙂" : "😴" }
        if combo >= 8 { return "🤬" }
        if combo >= 5 { return "😡" }
        switch lastIntensity {
        case ..<0.25: return "😣"
        case ..<0.55: return "😖"
        case ..<0.85: return "😫"
        default: return "😵"
        }
    }

    private func updateRunning() {
        if enabled {
            detector.start()
            haptic.prepare()
        } else {
            detector.stop()
        }
        UIApplication.shared.isIdleTimerDisabled = enabled
    }
}
