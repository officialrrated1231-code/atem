# SlapPhone 👋📱

Slap your iPhone. It complains.

An iPhone take on the "slap your laptop and it yelps" idea. SlapPhone listens to
the accelerometer, and when it feels a sharp smack it fires back with a
synthesized *thwack*, a spoken protest, a haptic jolt, a screen shake and a red
flash. Slap it repeatedly and the combo meter climbs, and so does its outrage.

## Features

- **Impact detection with CoreMotion** — sampled at 100 Hz and triggered on
  *jerk* (sudden change in acceleration), so walking around or waving the phone
  doesn't set it off.
- **Adjustable sensitivity** — from "needs a real wallop" (3.2 g) to "a firm tap"
  (0.5 g), with a live impact meter showing where the threshold sits.
- **Voice packs** — Ouch 🤕, Sassy 💅, Shakespeare 🎭, Robot 🤖, Squeaky 🐿️, or
  SFX only. Harder slaps and combos unlock angrier lines.
- **No audio files** — the slap sound is synthesized at launch and the voice is
  iOS's built-in speech synthesizer.
- Haptics, reacting emoji face, slap counter and best-combo record (persisted).
- Tap the face to test without abusing your hardware.
- Plays even with the silent switch on.

## Running it

Requires a Mac with **Xcode 15+** and an **iPhone on iOS 16+** (the simulator
has no accelerometer — tapping the face still works there).

1. Open `SlapPhone.xcodeproj`.
2. Select the **SlapPhone** target → *Signing & Capabilities*, pick your Team
   and change the bundle identifier (e.g. `com.yourname.SlapPhone`).
3. Plug in your iPhone, choose it as the run destination, press ⌘R.
4. First run on a free Apple ID: on the phone, go to *Settings → General → VPN &
   Device Management* and trust your developer certificate.

## How detection works

`SlapDetector` reads `CMDeviceMotion.userAcceleration` (gravity removed) and
computes the vector difference between consecutive samples. A slap produces a
spike far above anything normal handling does. When that jerk crosses the
threshold — and at least 350 ms have passed since the last slap — it reports an
intensity from 0 to 1 based on how far past the threshold it went.

## Limits

- iOS suspends apps in the background, so SlapPhone only listens while it's open.
  The screen is kept awake while listening.
- At maximum sensitivity, setting the phone down hard counts as a slap. That's
  arguably correct.

Please slap responsibly. Your screen is not covered.

## No Mac? Two other ways onto your iPhone

### 1. Web version (instant)

`docs/` holds a web version with the same detection, sounds, voice packs and
stats. It's served by GitHub Pages:

**https://officialrrated1231-code.github.io/atem/**

On your iPhone, open it in **Safari**, tap **Start**, then **Allow** motion
access. Turn off silent mode. For a full-screen app icon, tap
*Share → Add to Home Screen*.

### 2. Cloud-built .ipa (sideload)

Every push that touches the app runs `.github/workflows/ios-build.yml` on a
GitHub macOS runner, which compiles the Xcode project and uploads an
**unsigned** `SlapPhone-unsigned.ipa` as a workflow artifact (Actions tab →
latest run → Artifacts). Sign and install it from a Windows PC or Mac with a
sideloading tool such as Sideloadly or AltStore using your Apple ID. With a free
Apple ID the install expires after 7 days.
