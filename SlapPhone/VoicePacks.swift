import Foundation

/// A personality the phone responds with.
struct VoicePack: Identifiable, Hashable {
    let id: String
    let name: String
    let emoji: String
    /// Speech pitch multiplier (0.5 … 2.0).
    let pitch: Float
    /// Speech rate (AVSpeechUtterance range 0 … 1, ~0.5 is normal).
    let rate: Float
    let light: [String]
    let hard: [String]
    /// Used once the user is on a slapping spree.
    let combo: [String]

    func line(intensity: Double, combo streak: Int) -> String? {
        if streak >= 5, let l = combo.randomElement() { return l }
        if intensity > 0.55, let l = hard.randomElement() { return l }
        return light.randomElement()
    }

    static let all: [VoicePack] = [ouch, sassy, drama, robot, chipmunk, sfxOnly]

    static let ouch = VoicePack(
        id: "ouch", name: "Ouch", emoji: "🤕", pitch: 1.1, rate: 0.55,
        light: ["Ow!", "Ouch!", "Hey!", "Oof.", "Ah!", "Yikes!"],
        hard: ["OW! That hurt!", "OUCH!", "What was that for?!", "Owwww!"],
        combo: ["Stop it! Stop it!", "OW OW OW OW!", "Okay, I get it!", "Please, have mercy!"]
    )

    static let sassy = VoicePack(
        id: "sassy", name: "Sassy", emoji: "💅", pitch: 1.25, rate: 0.5,
        light: ["Excuse me?", "Rude.", "Um, hello?", "Wow. Okay.", "Was that necessary?"],
        hard: ["Do that again. I dare you.", "I'm telling Siri.", "Unbelievable.", "I'm calling my lawyer."],
        combo: ["I am uninstalling YOU.", "This is harassment.", "One more and I'm deleting your photos."]
    )

    static let drama = VoicePack(
        id: "drama", name: "Shakespeare", emoji: "🎭", pitch: 0.95, rate: 0.42,
        light: ["Alas!", "Forsooth!", "Unhand me, knave!", "Fie upon thee!"],
        hard: ["Et tu, Brute?", "I am slain!", "Thou villain!", "O, I am fortune's fool!"],
        combo: ["A plague o' both your hands!", "The betrayal! The betrayal!", "Is this a slap I see before me?"]
    )

    static let robot = VoicePack(
        id: "robot", name: "Robot", emoji: "🤖", pitch: 0.5, rate: 0.45,
        light: ["Impact detected.", "Beep.", "Minor collision.", "Please refrain."],
        hard: ["Structural integrity compromised.", "Warning. Warning.", "Pain subroutine activated."],
        combo: ["Initiating revenge protocol.", "Error. Error. Error.", "Human hostility logged."]
    )

    static let chipmunk = VoicePack(
        id: "chipmunk", name: "Squeaky", emoji: "🐿️", pitch: 2.0, rate: 0.6,
        light: ["Eep!", "Ow!", "Hey!", "Yip!"],
        hard: ["OWIE!", "That was mean!", "Ouchie ouchie!"],
        combo: ["I'm telling mom!", "Stop stop stop!", "Waaaah!"]
    )

    static let sfxOnly = VoicePack(
        id: "sfx", name: "SFX only", emoji: "👋", pitch: 1, rate: 0.5,
        light: [], hard: [], combo: []
    )
}
