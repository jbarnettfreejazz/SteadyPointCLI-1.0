# SteadyPoint — handoff note (Dec 3, 2026)

React Native 0.81.6 app (old architecture; upgraded from 0.75.4 in the
Fifty-fourth follow-up — do not go past 0.81.x, see README) (repo root), on iOS and — since the Fifty-second
follow-up — being brought up on Android, that reads an M5StickC Plus over BLE
and gives tremor biofeedback: live intensity, sonification (pitch follows
intensity or frequency, volume follows intensity), sessions, analytics.
`README.md` logs every change round in detail ("…follow-up" sections, the
newest just above "Roadmap"); code comments are tagged with the same round
names (e.g. `FIFTIETH follow-up`).

## How we work

- Each round: assess first when a change is complex; implement only what
  was approved; deliver the **full project zip** (excluding WAVs and
  `ios/SteadyPointCLI.xcodeproj/project.pbxproj`, files at the zip's top
  level — no wrapping folder) plus a list of changed files.
- James copies files into a local test directory and a separate TestFlight
  directory, builds from the command line / Xcode (always open
  `ios/SteadyPointCLI.xcworkspace`, never the `.xcodeproj`). Android is
  built from the same local test directory: `npm install`, then
  `npx react-native run-android` with the Samsung test phone on USB
  (Android Studio + JDK 17 installed; WAVs already in
  `android/app/src/main/assets/custom/`).
- Run `tests/` (`cd tests && npm install && npm test`) after changes; add
  checks for new behaviour. See `tests/README.md`. Two logic tests need the
  app's own packages: `npm install` in the project root first.
- **Deliver the full zip and unzip it whole into the TestFlight/git folder**
  (Nov 10: copying changed files one by one missed `src/navigation/go.js`
  and broke Archive).
- **Apple Watch (from the 67th)**: the zip also carries
  `ios/SteadyPointWatch Watch App/` (watch app sources + assets) and
  `ios/SteadyPointWatchBridge/` (local pod). The watch *target* lives in
  James's `project.pbxproj` (added by hand once — README, Sixty-seventh
  follow-up); later rounds only replace files in that folder. New iPhone
  native code goes in the local pod, not the Xcode project. Run `pod install`
  when the Podfile or pod changes. Swift can't be compiled in the sandbox —
  say so when delivering watch code.
- **Every change goes to both iOS and Android** (James, Nov 9): implement on
  both, add tests that run as both (`globalThis.__os`), give a device test
  list split by platform, and set `steadypointVersionCode` to the round
  number.

## Current use case (drives recent work)

A friend uses long **Continuous sessions** to find tremor triggers: he
tweaks calibration mid-session (Edit Calibration Settings) so sound plays
only when the tremor is inside a chosen frequency band and intensity
window, then goes about his day waiting for audio nudges. The **tremor
map** (Recording screen, Advanced View since the 62nd) shows the tremor zone
box, intensity 0/100 lines, one dot per reading coloured by state (blue in
zone, red above 100, hollow otherwise — 63rd) and a 60 s
trail; three fixed rows under it explain the current reading.

## Device-tested OK (recent rounds)

- 51st: crash fix with sound on (long sound-on sessions passed on iOS).
- 52nd: Android round 1 (samples, back guard, log share, app ID/name).
- 54th: RN 0.81.6 on both platforms (iOS regression list passed, TestFlight
  build made; Android release APK path documented).
- 55th: Android session foreground service + notification; "Calibrate" label.
- 57th: Edit Calibration during a session as a screen (Android + iOS).

## Waiting on device testing

00000. **68a — Apple Watch link with flow control** (iOS; Android: version 68,
   no watch row). Round 67 was tested Dec 3 (see README, Sixty-eighth
   follow-up): link worked but delivery came in waves with up to 30 s
   delay. 68a adds ack-based flow control on the watch, stale-skipping in the
   playout and diagnostics. James runs the 68a test list (worn, without the
   debugger; then with debugger; then off-wrist) and sends the logs. If the
   delay is fixed → round 68b feeds the watch into sessions.

0000. **66th** — iOS and Android: guardrails off → floor up to 50% of full
   scale (2.000 g at 4.00 g); guardrails back on → min(floor, 0.100, 10% of
   full scale); wizard with a high floor and a smaller measured full scale →
   results screen shows the lowered floor, Save saves both, leaving keeps the
   old calibration; tremor map trail pale and solid (no dark blotches) with a
   halo on the current reading, light and dark mode.

000. **Noise floor 0.100 g + Disable Guardrails (64th, 65th)** — iOS and
   Android: floor up to 0.100 g and at most 10% of full scale (0.100 g at
   1.00 g is allowed since the 65th); switch at the bottom
   of Settings › Calibration, off by default; info button; on → floor up to
   10% of full scale (0.400 g at 4.00 g), also in the session's Edit
   Calibration; off with a floor above 0.100 g → asks, then lowers it.

00. **Tester fixes + design v2 rows (63rd)** — iOS and Android. With the
   tester's settings (full scale 1.00, floor 0, band 0.5–12): dots inside the
   box are blue (no hollow ones from hand wander), sound starts as soon as a
   reading enters the box (quiet but audible at low intensity), floor at the
   bottom, axis from 0 Hz, note under Minimum tremor band. Default settings:
   3.5 Hz with 4–8 band still silent; row 1 as three steady fields; `--`
   formats out of zone; hollow dot below threshold; three-entry legend.
   Listen for overall loudness — low intensities are much louder than before.

0. **Simple View / Advanced View (62nd)** — on iOS and Android: switch
   views; the choice is kept for the next session (also after restarting
   the app); Simple View has no Edit Calibration; "Continuous session" top
   right (countdown on timed sessions); the four design states (in zone /
   above 100 / below threshold / out of zone) with their circle, rows,
   colours and dots; upper limit on → "above your upper limit — no sound";
   band filtering off; dark mode; large system text (iOS Dynamic Type,
   Android Font size) — rows stay one line; a narrow phone or Android
   "Display size" large — row 1 shrinks to fit.

1. **Android audio recovery (58th)** — during a sound-on session: connect a
   Bluetooth speaker, disconnect it, plug/unplug headphones → sound
   continues on the new output each time (logcat "SteadyPoint audio:
   output changed; stream reopened"); a phone call (incoming and outgoing)
   and a video call → SteadyPoint goes quiet and the guide track pauses,
   both resume after hanging up; music/podcasts from another app keep
   playing alongside SteadyPoint (mixing); after End Session, a call ending
   doesn't bring sound back; guide track pick/play/stop on Android.

1b. **Guide-track names + Android version (59th)** — on Android, pick and play
   a guide track with "#" in its name (e.g. "Cello Suite #1….m4a"); it plays
   and shows its original name; a pinned session saved earlier with a "#"
   name now plays; iOS guide tracks still play. Settings shows "SteadyPoint
   Version <steadypointVersionName> (<steadypointVersionCode>)" from
   android/gradle.properties (set them to match iOS).

2. **Tremor map, strict band edges, upper limit, Frequency default (50th)**
   — test list given in chat: rest; in-band shake; slow sway; 3.5 Hz with a
   4–8 Hz band (should now be silent); above band; sway + in-band shake;
   widen band / upper limit / noise floor / filtering off mid-session;
   trail clusters fading after 60 s; Intensity mode; sound off; dark mode;
   new session starts with an empty trail.
   Note: Settings > Sonification > Pitch follows defaults to Frequency only
   on fresh installs; the map and numbers show in both modes.
   (Not explicitly confirmed after later rounds.)

1b2. **Background sound on Android (61st)** — sound-on session with the
   screen off, and with another app in front: shake / rest / shake → the
   sound follows each time; a timed session ends on time in the background
   (summary waiting on return); the session's intensity chart has no gap;
   iOS: same checks, unchanged behaviour.

1c. **Release build (60th)** — the release check in README (Sixtieth
   follow-up), done before setting up the upload key so it installs over the
   debug app; then the upload key set up and `bundleRelease` signed with it.

## Android plan (agreed)

Round 1 done (52nd) and device-tested OK. Android icon done (53rd).
RN 0.81.6 upgrade (Phase 2) done (54th) and device-tested on both platforms.
Session foreground service (55th) and session calibration screen (57th)
device-tested OK. Android audio recovery (58th) — waiting on device testing.
Guide-track file names + Android version in Settings (59th) — waiting on
device testing. Phase 3 complete after that; next is Phase 4 (Play release;
personal Play account; Android version numbers to match iOS — set in
android/gradle.properties since the 59th; steadypointVersionCode = the round
number (James's choice, from the 60th): set it to the round number in every
round's zip; never lower it).
Phase 4 status (Nov 9):
- Done: Google Play **personal** account created and verified (publisher
  James Barnett, Colorado, USA). Round 60 release signing code is in; James
  hasn't run the release steps yet (README, Sixtieth follow-up): release check
  first, then create the upload key. Rounds 59–61 tested OK on Android and iOS.
- Next for James: build a release APK (`./gradlew assembleRelease`, debug-key
  signed) for testers *before* adding the upload key — every sideloaded APK
  must share one key, or testers have to uninstall (losing data). Moving to
  the Play version later also needs an uninstall (Google's key); Play's
  internal testing track was suggested as the alternative.
- Privacy policy drafted as a Claude Doc ("SteadyPoint Privacy Policy",
  https://claude.ai/artifact/9GDtrCzM3nuj1kxf1UGQiv — covers iOS and Android:
  nothing leaves the phone). James and his team are choosing where to host
  it (NOT Google Sites or GitHub Pages). It must be a public, non-PDF URL,
  required by both Play and the App Store (the iOS app is only on TestFlight
  so far). Once the URL is known: add a "Privacy Policy" link in Settings
  (both platforms; Play expects it reachable in-app).
- Testers: ~75 Android testers planned; all need an M5Stick sensor (the
  app can't be used without one). James decided **no simulated sensor**.
  So the Play listing must say the sensor is required, and App access in
  Play Console must explain it for reviewers.
- Still to draft (after hosting is settled): store listing (Health &
  Fitness, wellness/biofeedback wording, sensor required), Data safety (no
  data collected or shared), health apps declaration, foreground-service
  declaration (connectedDevice + mediaPlayback, each with a video: James
  records it with the phone's screen recorder, unlisted YouTube; give him a
  shot list), content rating, target audience 18+, no ads. The 512 px icon
  already exists (android/app/src/main/ic_launcher-playstore.png); a
  1024×500 feature graphic is needed. Then upload key, `bundleRelease`,
  internal test, and the 12+-tester / 14-day closed test, then apply for
  production.
- Known Android gaps (Nov 9): no call detection below Android 12; the
  checkpoint's periodic save pauses in the background; only one phone
  tested (Galaxy A36, Android 16); round 50 tremor map list still to test on
  Android.
Google Play: the user is creating a **personal** developer account (needs a
closed test with 12+ testers for 14 days before going public). Play lists
medical apps as organization-only, so the listing and health declaration
should present SteadyPoint as wellness/biofeedback, not diagnosis.

## Apple Watch sensor (agreed Dec 2)

- watchOS app bundled with the iPhone app; test watch: Apple Watch SE,
  watchOS 11.6.2 (deployment target 11.0). One watch first.
- Stream **raw** accelerometer (g, gravity included, like the M5Stick) and
  feed `pushPacket` through the 50 Hz playout — everything downstream stays
  unchanged. Fallbacks if the link is poor, in order: 1 s batches + longer
  playout delay; raw at 25 Hz; values computed on the watch (last resort —
  duplicates dsp.js, loses wizard and per-axis sound input).
- Background: physical therapy `WKExtendedRuntimeSession` (1 h), wrist tap +
  "Keep going" for longer Continuous sessions (James chose this, option a).
  No workout session. James is asking App Review about the approach (c).
- James's setup: watch target added (Dec 3); watch is an Apple Watch SE on
  watchOS 11.6.2, connected to Xcode after turning on the watch's Wi-Fi.
  James is new to Xcode/Apple — give click-by-click steps. Corrected setup
  steps are in README (One-time Xcode setup). Tests should run with the
  watch worn and Xcode's debugger detached (Stop after Run).
- Round 67 (link test) delivered and tested; **68a** (flow control) delivered.
  **Round 68b** (after 68a results look good): sensor
  choice in Settings (M5Stick / Apple Watch, iPhone only), `sensor.js` in
  front of BLE (connect, START/STOP, connected state), watch samples into
  `pushPacket` with the watch's sample rate (small optional parameter in
  liveSession; M5Stick path unchanged), "waiting for watch" after ~3 s without
  data, disconnect path after ~30 s, `sensorSource` saved per session,
  WCSession activated at app start.
- **Open for round 68 — calibration**: Claude proposed one shared calibration
  (recalibrate when switching sensors); James read it as "a single set of
  default calibration values for any Apple Watch" and liked that. Clarified:
  those are different ideas — watch-specific defaults for people who haven't
  calibrated with a watch is a good addition. Ask James which (or both)
  before building round 68.
- M5Stick firmware facts (both sketches seen): see README, Sixty-seventh
  follow-up. Both sensors advertise as "TremorMonitor".

## Ideas discussed, not started (ask before doing)

- Save actual and in-band frequency per reading with each session →
  whole-session map in Session Detail, with stretches marked where readings
  fell inside the box; and a session "typical frequency" (median) instead
  of the current saved "Dominant freq" (= last reading at intensity ≥ 8,
  older method, can be below the band and is shown without band context).
- Flag a saved dominant frequency outside the band ("1.8 Hz · below band").
- Waveform back on Simple View (design notes left it open; not added).
- Trail length option / fewer trail dots on the map (66th made the trail
  pale and solid; still 60 s, one dot per 300 ms) (1 min / 5 min / whole session, density
  shading for long spans).
- "Include this" / drag the box edges on the map to widen settings.
- Label edge-spill or harmonic in-band readings.
- Deferred earlier: built-in test signal; frequency debug logging.

## Things to know

- React Native 0.81.6, old architecture (`newArchEnabled=false`,
  `RCT_NEW_ARCH_ENABLED=0`, Info.plist `RCTNewArchEnabled=false`). 0.81 is
  the last version allowing it. Navigation goes through
  `src/navigation/go.js` (React Navigation 7, v6 behaviour).
- Audio library is pinned at react-native-audio-api 0.4.18 (patched).
  react-native-sound 0.11.2 is also patched (RN 0.81 resolveAssetSource).
  Don't use `cancelScheduledValues()` (crashes). Newer versions are a major
  API upgrade.
- Flags: `REST_FADE_ENABLED` (audio.js), `STRICT_BAND_EDGES`,
  `MAP_TRAIL_SEC` (liveSession.js), `SONIFICATION_DEBUG_LOGGING` (audio.js,
  off).
- Muting (edge spill / upper limit) sends level 0 to the sound
  (`soundLevel`), so it fades over 0.5 s like any rest; readings and saved
  sessions are unaffected.
- Sessions store g traces (`rmsTraceG` in-band, `rmsAllTraceG` all motion)
  plus calibration segments; intensity is re-scored at display time on the
  current full scale/noise floor; band changes can't be re-scored (marked
  on charts; Analytics compares same-band sessions only).
