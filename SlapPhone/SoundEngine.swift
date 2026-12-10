import AVFoundation

/// Plays a synthesized "thwack" plus a spoken reaction. Everything is
/// generated at runtime, so the app ships with no audio assets.
final class SoundEngine {
    private let engine = AVAudioEngine()
    private let player = AVAudioPlayerNode()
    private let synth = AVSpeechSynthesizer()
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)!
    private var slapBuffers: [AVAudioPCMBuffer] = []
    private let voice = AVSpeechSynthesisVoice(language: "en-US")

    init() {
        let session = AVAudioSession.sharedInstance()
        // .playback so it is audible even with the silent switch on.
        try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
        try? session.setActive(true)

        engine.attach(player)
        engine.connect(player, to: engine.mainMixerNode, format: format)
        slapBuffers = (0..<4).compactMap { makeSlapBuffer(variant: $0) }
        startEngineIfNeeded()

        NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification, object: nil, queue: .main
        ) { [weak self] _ in self?.startEngineIfNeeded() }
    }

    func playSlap(intensity: Double) {
        guard let buffer = slapBuffers.randomElement() else { return }
        startEngineIfNeeded()
        guard engine.isRunning else { return }   // play() on a stopped engine crashes
        player.volume = Float(0.35 + 0.65 * intensity)
        player.scheduleBuffer(buffer, at: nil, options: .interrupts)
        if !player.isPlaying { player.play() }
    }

    func say(_ text: String, pack: VoicePack, intensity: Double) {
        // A new slap cuts the previous complaint off mid-word — funnier that way.
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
        let u = AVSpeechUtterance(string: text)
        u.voice = voice
        // Harder slaps get a slightly higher, faster, louder yelp.
        u.pitchMultiplier = min(2, pack.pitch + Float(intensity) * 0.25)
        u.rate = min(AVSpeechUtteranceMaximumSpeechRate, pack.rate + Float(intensity) * 0.08)
        u.volume = Float(0.7 + 0.3 * intensity)
        u.preUtteranceDelay = 0.05
        synth.speak(u)
    }

    private func startEngineIfNeeded() {
        guard !engine.isRunning else { return }
        try? AVAudioSession.sharedInstance().setActive(true)
        try? engine.start()
    }

    /// A short noise "crack" layered over a low body "thump".
    private func makeSlapBuffer(variant: Int) -> AVAudioPCMBuffer? {
        let sr = format.sampleRate
        let frames = AVAudioFrameCount(sr * 0.28)
        guard let buf = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames),
              let out = buf.floatChannelData?[0] else { return nil }
        buf.frameLength = frames

        var seed = UInt32(0x9E37_79B9) &+ UInt32(variant) &* 2_654_435_761
        func noise() -> Float {
            seed = seed &* 1_664_525 &+ 1_013_904_223
            return Float(seed >> 8) / Float(1 << 24) * 2 - 1
        }

        let thumpHz = 95.0 + Double(variant) * 18
        let crackDecay = 55.0 + Double(variant) * 10
        var lp: Float = 0   // one-pole low-pass for a "skin" texture
        var peak: Float = 0

        for i in 0..<Int(frames) {
            let t = Double(i) / sr
            let n = noise()
            lp += 0.35 * (n - lp)
            let crack = Float(exp(-t * crackDecay)) * (0.55 * n + 0.45 * lp)
            let snap = t < 0.004 ? n * 0.9 : 0                       // initial transient
            let pitchDrop = thumpHz * (1 + 1.5 * exp(-t * 60))       // falling body tone
            let thump = Float(sin(2 * .pi * pitchDrop * t) * exp(-t * 22)) * 0.8
            let s = crack + snap + thump
            out[i] = s
            peak = max(peak, abs(s))
        }
        if peak > 0 { for i in 0..<Int(frames) { out[i] = out[i] / peak * 0.95 } }
        return buf
    }
}
