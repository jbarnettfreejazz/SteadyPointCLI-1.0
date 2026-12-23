// SIXTY-SEVENTH follow-up — SteadyPoint's Apple Watch app (motion sensor).
// Replaces the app file Xcode's watchOS template creates: delete the
// template's own *App.swift and ContentView.swift (see README, "Sixty-seventh
// follow-up") so there is only one @main.

import SwiftUI

@main
struct SteadyPointWatchApp: App {
  @StateObject private var sensor = SensorController.shared

  var body: some Scene {
    WindowGroup {
      ContentView()
        .environmentObject(sensor)
    }
  }
}
