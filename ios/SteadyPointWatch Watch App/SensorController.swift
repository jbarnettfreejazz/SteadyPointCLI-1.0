// SIXTY-SEVENTH follow-up — Apple Watch as a motion sensor (link test).
// SIXTY-EIGHTH (68a) follow-up — flow control + diagnostics.
//
// Reads the watch accelerometer at 50 Hz and sends it to the iPhone app over
// Watch Connectivity in binary batches. The values are sent exactly like the
// M5Stick's: raw x, y, z in g, gravity included, no filtering — the phone
// removes each axis's mean itself, so the watch is a like-for-like replacement.
//
// Flow control (68a): round 67's link test showed Watch Connectivity accepting
// 5 messages a second but, at times, delivering them more slowly — a queue
// built up and data arrived up to 30 s late. Now only ONE batch is in flight:
// the next is sent when the phone acknowledges the last (the phone's native
// bridge replies as soon as a batch arrives). Samples collected meanwhile go
// into the next batch, so batches stay small (10 samples, 0.2 s) on a good
// link and grow on their own (up to 100 samples, 2 s) when it slows — no
// queue can build up. Samples more than 3 s old that couldn't be sent yet are
// dropped (counted as "stale") so the phone always gets recent data. An ack
// that hasn't come after 5 s counts as a timeout and the next batch goes out.
//
// Keeping the app running with the wrist down: a WKExtendedRuntimeSession of
// the *physical therapy* type (Background Modes capability, "Physical
// therapy"). It runs in the background for up to 1 hour; shortly before it
// ends the watch taps the wrist and shows "Keep going", which starts a new one
// (a new session can only be started while the app is in front). No workout
// session (App Review risk for a non-workout app).
//
// Batch format (little-endian), version 1, 36-byte header + 12 bytes/sample:
//   0  'S' 'P'          magic
//   2  u8  version = 1
//   3  u8  type    = 1  (accelerometer samples)
//   4  u32 seq          batch number; also advances for batches that could
//                       not be sent, so the phone can count what was lost
//   8  u16 count        samples in this batch (10…100)
//   10 u16 reserved = 0
//   12 f64 firstT       first sample's timestamp (s since watch boot)
//   20 f64 lastT        last sample's timestamp
//   28 f64 sentAt       wall clock when sent (s since 1970) — rough latency
//   36 count × (f32 x, f32 y, f32 z)   in g
// Keep in step with src/utils/watchPacket.js.
//
// Commands from the phone (sendMessage dictionary): ["cmd": "START" | "STOP"],
// same meaning as the M5Stick: nothing is sent before START, STOP pauses.
// Status to the phone every 5 s: ["type": "status", ...counters and
// diagnostics: app state, debugger attached, ack round trip, batch sizes...].

import Foundation
import Combine
import CoreMotion
import Darwin
import WatchConnectivity
import WatchKit

// Xcode 26 makes new targets MainActor-isolated by default. This class is
// called from the motion queue and Watch Connectivity's own queues, so it is
// explicitly nonisolated; @Published values are only changed on the main
// queue, motion-queue state only on the motion queue, and the counters shared
// between queues are guarded by `lock`.
nonisolated final class SensorController: NSObject, ObservableObject, @unchecked Sendable {
  static let shared = SensorController()

  static let sampleRateHz = 50.0
  static let minBatchSamples = 10   // 0.2 s — normal batch on a good link
  static let maxBatchSamples = 100  // 2 s — largest batch when the link is slow
  static let staleSamples = 150     // 3 s — older unsent samples are dropped
  static let ackTimeoutSec = 5.0
  static let statusEverySec = 5.0

  // What the watch screen shows (main thread only).
  @Published private(set) var streaming = false
  @Published private(set) var phoneReachable = false
  @Published private(set) var runtimeState = "off"
  @Published private(set) var runtimeEnds: Date?
  @Published private(set) var needsKeepGoing = false
  @Published private(set) var samplesRead = 0
  @Published private(set) var batchesSent = 0
  @Published private(set) var batchesNotSent = 0
  @Published private(set) var sendErrors = 0
  @Published private(set) var staleDropped = 0
  @Published private(set) var ackTimeouts = 0
  @Published private(set) var lastAckMs = 0
  @Published private(set) var lastBatchSize = 0
  @Published private(set) var lastError = ""

  private let motion = CMMotionManager()
  private let motionQueue: OperationQueue = {
    let q = OperationQueue()
    q.name = "steadypoint.motion"
    q.maxConcurrentOperationCount = 1
    return q
  }()
  private var runtimeSession: WKExtendedRuntimeSession?
  private var uiTimer: Timer?
  private var statusTimer: Timer?

  // Motion-queue state.
  private var pendingXYZ: [Float] = []   // x, y, z per sample
  private var pendingT: [Double] = []    // sample timestamps (watch boot clock)
  private var seq: UInt32 = 0
  private var inFlight = false
  private var inFlightSeq: UInt32 = 0
  private var inFlightSince: Double = 0  // systemUptime when sent

  // Counters written from the motion queue / WC callbacks, copied to the
  // @Published values twice a second (so SwiftUI isn't redrawn at 50 Hz).
  private let lock = NSLock()
  private var cSamples = 0
  private var cSent = 0
  private var cNotSent = 0
  private var cErrors = 0
  private var cStale = 0
  private var cAckTimeouts = 0
  private var cLateAcks = 0
  private var cLastError = ""
  private var cLastAckMs = 0
  private var cLastBatch = 0
  // Per status interval (reset each status message).
  private var iAckMs: [Double] = []
  private var iBatchSizes: [Int] = []

  override init() {
    super.init()
    WKInterfaceDevice.current().isBatteryMonitoringEnabled = true
    if WCSession.isSupported() {
      let s = WCSession.default
      s.delegate = self
      s.activate()
    }
  }

  // MARK: - Start / stop (main thread)

  func start() {
    dispatchPrecondition(condition: .onQueue(.main))
    guard !streaming else { return }
    guard motion.isAccelerometerAvailable else {
      lastError = "No accelerometer on this watch"
      return
    }
    startRuntimeSession()
    motionQueue.addOperation { [weak self] in
      guard let self else { return }
      self.pendingXYZ.removeAll(keepingCapacity: true)
      self.pendingT.removeAll(keepingCapacity: true)
      self.inFlight = false
    }
    motion.accelerometerUpdateInterval = 1.0 / Self.sampleRateHz
    motion.startAccelerometerUpdates(to: motionQueue) { [weak self] data, error in
      guard let self else { return }
      if let error { self.note(error: error.localizedDescription); return }
      guard let d = data else { return }
      self.handle(d)
    }
    streaming = true
    startTimers()
    sendStatus()
  }

  func stop() {
    dispatchPrecondition(condition: .onQueue(.main))
    guard streaming else { return }
    motion.stopAccelerometerUpdates()
    streaming = false
    needsKeepGoing = false
    let s = runtimeSession
    runtimeSession = nil
    s?.invalidate()
    runtimeState = "off"
    runtimeEnds = nil
    refreshCounters()
    sendStatus()
    stopTimers()
  }

  /// "Keep going": the 1-hour physical therapy session is about to end.
  /// Only works while the app is in front (the user just tapped it).
  func keepGoing() {
    dispatchPrecondition(condition: .onQueue(.main))
    needsKeepGoing = false
    let old = runtimeSession
    runtimeSession = nil
    old?.invalidate()
    if streaming { startRuntimeSession() }
  }

  func resetCounters() {
    lock.lock()
    cSamples = 0; cSent = 0; cNotSent = 0; cErrors = 0; cStale = 0
    cAckTimeouts = 0; cLateAcks = 0; cLastError = ""; cLastAckMs = 0; cLastBatch = 0
    iAckMs.removeAll(); iBatchSizes.removeAll()
    lock.unlock()
    lastError = ""
    refreshCounters()
  }

  private func startRuntimeSession() {
    let s = WKExtendedRuntimeSession()
    s.delegate = self
    runtimeSession = s
    runtimeState = "starting"
    s.start()
  }

  // MARK: - Samples and flow control (motion queue)

  private func handle(_ d: CMAccelerometerData) {
    pendingT.append(d.timestamp)
    pendingXYZ.append(Float(d.acceleration.x))
    pendingXYZ.append(Float(d.acceleration.y))
    pendingXYZ.append(Float(d.acceleration.z))
    lock.lock(); cSamples += 1; lock.unlock()

    // Too far behind: drop the oldest so the phone gets recent data.
    if pendingT.count > Self.staleSamples {
      let drop = pendingT.count - Self.staleSamples
      pendingT.removeFirst(drop)
      pendingXYZ.removeFirst(drop * 3)
      lock.lock(); cStale += drop; lock.unlock()
    }

    if inFlight, ProcessInfo.processInfo.systemUptime - inFlightSince > Self.ackTimeoutSec {
      inFlight = false
      lock.lock(); cAckTimeouts += 1; lock.unlock()
    }
    sendIfReady()
  }

  private func sendIfReady() {
    guard !inFlight, pendingT.count >= Self.minBatchSamples else { return }
    let n = min(pendingT.count, Self.maxBatchSamples)
    let data = Self.encodeBatch(seq: seq, firstT: pendingT[0], lastT: pendingT[n - 1],
                                sentAt: Date().timeIntervalSince1970,
                                xyz: Array(pendingXYZ[0..<(n * 3)]))
    pendingT.removeFirst(n)
    pendingXYZ.removeFirst(n * 3)
    let thisSeq = seq
    seq &+= 1

    let session = WCSession.default
    guard session.activationState == .activated, session.isReachable else {
      lock.lock(); cNotSent += 1; lock.unlock()
      return
    }
    inFlight = true
    inFlightSeq = thisSeq
    let sentUptime = ProcessInfo.processInfo.systemUptime
    inFlightSince = sentUptime
    // `self` is the app-lifetime singleton, so capturing it strongly is fine
    // (and avoids nested weak captures, which Swift 6 checks strictly).
    session.sendMessageData(data, replyHandler: { _ in
      self.motionQueue.addOperation { self.acked(thisSeq, sentUptime: sentUptime) }
    }, errorHandler: { error in
      let message = error.localizedDescription
      self.motionQueue.addOperation { self.failed(thisSeq, message: message) }
    })
    lock.lock()
    cSent += 1
    cLastBatch = n
    iBatchSizes.append(n)
    lock.unlock()
  }

  private func acked(_ s: UInt32, sentUptime: Double) {
    let ms = (ProcessInfo.processInfo.systemUptime - sentUptime) * 1000
    lock.lock()
    iAckMs.append(ms)
    cLastAckMs = Int(ms.rounded())
    if !(inFlight && inFlightSeq == s) { cLateAcks += 1 }
    lock.unlock()
    if inFlight && inFlightSeq == s { inFlight = false }
    sendIfReady()
  }

  private func failed(_ s: UInt32, message: String) {
    note(error: message)
    if inFlight && inFlightSeq == s { inFlight = false }
    sendIfReady()
  }

  static func encodeBatch(seq: UInt32, firstT: Double, lastT: Double, sentAt: Double, xyz: [Float]) -> Data {
    let count = xyz.count / 3
    var d = Data(capacity: 36 + xyz.count * 4)
    d.append(contentsOf: [0x53, 0x50, 1, 1])
    appendLE(&d, seq)
    appendLE(&d, UInt16(count))
    appendLE(&d, UInt16(0))
    appendLE(&d, firstT.bitPattern)
    appendLE(&d, lastT.bitPattern)
    appendLE(&d, sentAt.bitPattern)
    for v in xyz.prefix(count * 3) { appendLE(&d, v.bitPattern) }
    return d
  }

  private static func appendLE<T: FixedWidthInteger>(_ d: inout Data, _ v: T) {
    withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) }
  }

  private func note(error: String) {
    lock.lock(); cErrors += 1; cLastError = error; lock.unlock()
  }

  // MARK: - Diagnostics

  /// True when a debugger (Xcode) is attached — standard sysctl P_TRACED check.
  static func debuggerAttached() -> Bool {
    var info = kinfo_proc()
    var size = MemoryLayout<kinfo_proc>.stride
    var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
    let r = sysctl(&mib, UInt32(mib.count), &info, &size, nil, 0)
    return r == 0 && (info.kp_proc.p_flag & P_TRACED) != 0
  }

  /// "active" (screen on, app in front), "inactive" (dimmed / wrist down),
  /// "background". Main queue only.
  private func appStateText() -> String {
    MainActor.assumeIsolated {
      switch WKApplication.shared().applicationState {
      case .active: return "active"
      case .inactive: return "inactive"
      case .background: return "background"
      @unknown default: return "unknown"
      }
    }
  }

  private static func median(_ a: [Double]) -> Double {
    guard !a.isEmpty else { return -1 }
    let s = a.sorted()
    return s[s.count / 2]
  }

  // MARK: - Screen + status updates (main thread)

  private func startTimers() {
    stopTimers()
    uiTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
      self?.refreshCounters()
    }
    statusTimer = Timer.scheduledTimer(withTimeInterval: Self.statusEverySec, repeats: true) { [weak self] _ in
      self?.sendStatus()
    }
  }

  private func stopTimers() {
    uiTimer?.invalidate(); uiTimer = nil
    statusTimer?.invalidate(); statusTimer = nil
  }

  private func refreshCounters() {
    lock.lock()
    let s = cSamples, ok = cSent, no = cNotSent, e = cErrors, le = cLastError
    let st = cStale, to = cAckTimeouts, ack = cLastAckMs, b = cLastBatch
    lock.unlock()
    samplesRead = s; batchesSent = ok; batchesNotSent = no; sendErrors = e
    staleDropped = st; ackTimeouts = to; lastAckMs = ack; lastBatchSize = b
    if !le.isEmpty { lastError = le }
    phoneReachable = WCSession.isSupported() && WCSession.default.isReachable
  }

  private func sendStatus() {
    guard WCSession.isSupported() else { return }
    let session = WCSession.default
    guard session.activationState == .activated, session.isReachable else { return }
    lock.lock()
    let s = cSamples, ok = cSent, no = cNotSent, e = cErrors
    let st = cStale, to = cAckTimeouts, late = cLateAcks
    let acks = iAckMs, sizes = iBatchSizes
    iAckMs.removeAll(); iBatchSizes.removeAll()
    lock.unlock()
    let battery = WKInterfaceDevice.current().batteryLevel // 0...1, -1 unknown
    let msg: [String: Any] = [
      "type": "status",
      "streaming": streaming,
      "runtime": runtimeState,
      "runtimeEndsIn": runtimeEnds.map { max(0, $0.timeIntervalSinceNow) } ?? -1,
      "samplesRead": s,
      "batchesSent": ok,
      "batchesNotSent": no,
      "sendErrors": e,
      "staleDropped": st,
      "ackTimeouts": to,
      "lateAcks": late,
      // This status interval (~5 s):
      "ackMedianMs": Self.median(acks),
      "ackMaxMs": acks.max() ?? -1,
      "batchAvg": sizes.isEmpty ? -1 : Double(sizes.reduce(0, +)) / Double(sizes.count),
      "batchMax": sizes.max() ?? -1,
      "appState": appStateText(),
      "debugger": Self.debuggerAttached(),
      "battery": Double(battery),
      "watchTime": Date().timeIntervalSince1970,
    ]
    session.sendMessage(msg, replyHandler: nil, errorHandler: nil)
  }

  private func handleCommand(_ cmd: String) {
    switch cmd {
    case "START": start()
    case "STOP": stop()
    default: break
    }
  }
}

// Delegate callbacks arrive on background queues. Only plain values (Bool,
// String, Date, ObjectIdentifier) are carried over to the main queue — never
// the WCSession / WKExtendedRuntimeSession objects or reply handlers, which
// aren't Sendable (an error under Swift 6 strict concurrency).
nonisolated extension SensorController: WCSessionDelegate {
  func session(_ session: WCSession, activationDidCompleteWith activationState: WCSessionActivationState, error: Error?) {
    let reachable = session.isReachable
    let message = error?.localizedDescription
    DispatchQueue.main.async {
      if let message { self.lastError = message }
      self.phoneReachable = reachable
    }
  }

  func sessionReachabilityDidChange(_ session: WCSession) {
    let reachable = session.isReachable
    DispatchQueue.main.async {
      self.phoneReachable = reachable
      if reachable { self.sendStatus() }
    }
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any]) {
    guard let cmd = message["cmd"] as? String else { return }
    DispatchQueue.main.async { self.handleCommand(cmd) }
  }

  func session(_ session: WCSession, didReceiveMessage message: [String: Any], replyHandler: @escaping ([String: Any]) -> Void) {
    let cmd = message["cmd"] as? String
    replyHandler(["ok": cmd != nil])
    guard let cmd else { return }
    DispatchQueue.main.async { self.handleCommand(cmd) }
  }
}

// MARK: - Physical therapy runtime session

nonisolated extension SensorController: WKExtendedRuntimeSessionDelegate {
  private func isCurrent(_ id: ObjectIdentifier) -> Bool {
    runtimeSession.map(ObjectIdentifier.init) == id
  }

  func extendedRuntimeSessionDidStart(_ extendedRuntimeSession: WKExtendedRuntimeSession) {
    let id = ObjectIdentifier(extendedRuntimeSession)
    let ends = extendedRuntimeSession.expirationDate
    DispatchQueue.main.async {
      guard self.isCurrent(id) else { return }
      self.runtimeState = "running"
      self.runtimeEnds = ends
    }
  }

  func extendedRuntimeSessionWillExpire(_ extendedRuntimeSession: WKExtendedRuntimeSession) {
    let id = ObjectIdentifier(extendedRuntimeSession)
    DispatchQueue.main.async {
      guard self.isCurrent(id) else { return }
      self.runtimeState = "ending soon"
      self.needsKeepGoing = true
      WKInterfaceDevice.current().play(.notification)
      self.sendStatus()
    }
  }

  func extendedRuntimeSession(_ extendedRuntimeSession: WKExtendedRuntimeSession,
                              didInvalidateWith reason: WKExtendedRuntimeSessionInvalidationReason,
                              error: Error?) {
    let id = ObjectIdentifier(extendedRuntimeSession)
    let message = error?.localizedDescription
    let state: String
    switch reason {
    case .none: state = "ended"
    case .sessionInProgress: state = "already running"
    case .expired: state = "expired (1 h limit)"
    case .resignedFrontmost: state = "ended (app left the screen)"
    case .suppressedBySystem: state = "stopped by watchOS"
    case .error: state = "error"
    @unknown default: state = "ended (\(reason.rawValue))"
    }
    DispatchQueue.main.async {
      guard self.isCurrent(id) else { return } // one we replaced or stopped
      self.runtimeSession = nil
      self.runtimeEnds = nil
      self.runtimeState = state
      if let message { self.lastError = message }
      self.sendStatus()
    }
  }
}
