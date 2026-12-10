import CoreMotion
import Foundation

/// Watches the accelerometer and reports sharp impacts ("slaps").
///
/// Detection uses *jerk* — the change in user acceleration between two
/// consecutive samples — rather than raw acceleration. A slap produces a
/// near-instant spike, while walking, waving or tilting the phone changes
/// acceleration smoothly, so jerk separates the two far better.
final class SlapDetector: ObservableObject {
    /// Live force reading in g, decaying smoothly for the on-screen meter.
    @Published private(set) var liveForce: Double = 0
    @Published private(set) var isRunning = false

    var isAvailable: Bool { manager.isDeviceMotionAvailable }

    /// 0 (needs a real wallop) … 1 (a gentle tap will do).
    var sensitivity: Double = 0.5

    /// Called on the main thread with an intensity from 0 to 1.
    var onSlap: ((Double) -> Void)?

    private let manager = CMMotionManager()
    private var previous: CMAcceleration?
    private var lastSlap = Date.distantPast
    private var meterPeak: Double = 0

    /// Minimum gap between slaps, so one impact (and its own haptic
    /// buzz) is not counted twice.
    private let cooldown: TimeInterval = 0.35
    private let sampleRate: Double = 100

    /// Jerk threshold in g for the current sensitivity.
    var threshold: Double { 3.2 - sensitivity * 2.7 }   // 3.2g … 0.5g

    func start() {
        guard isAvailable, !manager.isDeviceMotionActive else { return }
        manager.deviceMotionUpdateInterval = 1 / sampleRate
        manager.startDeviceMotionUpdates(to: .main) { [weak self] motion, _ in
            guard let self, let motion else { return }
            self.process(motion.userAcceleration)
        }
        isRunning = true
    }

    func stop() {
        manager.stopDeviceMotionUpdates()
        previous = nil
        isRunning = false
        liveForce = 0
    }

    private func process(_ a: CMAcceleration) {
        defer { previous = a }
        guard let p = previous else { return }

        let jerk = sqrt(pow(a.x - p.x, 2) + pow(a.y - p.y, 2) + pow(a.z - p.z, 2))

        // Meter: jump to peaks, fall back gently.
        meterPeak = max(jerk, meterPeak * 0.92)
        liveForce = meterPeak

        let now = Date()
        guard jerk >= threshold, now.timeIntervalSince(lastSlap) >= cooldown else { return }
        lastSlap = now

        // Map how far past the threshold we went onto 0…1.
        let intensity = min(1, max(0, (jerk - threshold) / (threshold * 2.5)))
        onSlap?(intensity)
    }
}
