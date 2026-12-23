// SIXTY-SEVENTH follow-up — Apple Watch link test screen.
// SIXTY-EIGHTH (68a): ack time, batch size, stale and timeout counters.
// Start / Stop the sensor, "Keep going" near the 1-hour limit, and the
// counters needed for the link test (also shown on the phone).

import SwiftUI

struct ContentView: View {
  @EnvironmentObject var sensor: SensorController

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        Text("SteadyPoint")
          .font(.headline)

        HStack(spacing: 6) {
          Circle()
            .fill(sensor.phoneReachable ? Color.green : Color.gray)
            .frame(width: 8, height: 8)
          Text(sensor.phoneReachable ? "iPhone connected" : "iPhone not reachable")
            .font(.footnote)
        }

        if sensor.needsKeepGoing {
          Button("Keep going") { sensor.keepGoing() }
            .tint(.orange)
          Text("The 1-hour session is ending. Tap to continue.")
            .font(.footnote)
            .foregroundStyle(.secondary)
        }

        Button(sensor.streaming ? "Stop sensor" : "Start sensor") {
          if sensor.streaming { sensor.stop() } else { sensor.start() }
        }
        .tint(sensor.streaming ? .red : .blue)

        Group {
          row("Session", sensor.runtimeState)
          if let ends = sensor.runtimeEnds {
            HStack {
              Text("Ends").foregroundStyle(.secondary)
              Spacer()
              Text(ends, style: .timer)
            }
          }
          row("Samples", "\(sensor.samplesRead)")
          row("Batches sent", "\(sensor.batchesSent)")
          row("Not sent", "\(sensor.batchesNotSent)")
          row("Send errors", "\(sensor.sendErrors)")
          row("Ack", "\(sensor.lastAckMs) ms")
          row("Batch size", "\(sensor.lastBatchSize)")
          row("Stale dropped", "\(sensor.staleDropped)")
          row("Ack timeouts", "\(sensor.ackTimeouts)")
        }
        .font(.footnote)

        if !sensor.lastError.isEmpty {
          Text(sensor.lastError)
            .font(.footnote)
            .foregroundStyle(.red)
        }

        Button("Reset counters") { sensor.resetCounters() }
          .font(.footnote)
      }
      .padding(.horizontal, 4)
    }
  }

  private func row(_ label: String, _ value: String) -> some View {
    HStack {
      Text(label).foregroundStyle(.secondary)
      Spacer()
      Text(value)
    }
  }
}
