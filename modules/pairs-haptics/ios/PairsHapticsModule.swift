import CoreHaptics
import ExpoModulesCore

// Core Haptics instead of UIFeedbackGenerator (what expo-haptics uses): the feedback generators
// only offer a handful of fixed taps, play nothing when "System Haptics" is off in Settings, and
// can't be chained into a pattern. A game wants strong, layered hits it can shape itself.
public class PairsHapticsModule: Module {
  private var engine: CHHapticEngine?

  public func definition() -> ModuleDefinition {
    Name("PairsHaptics")

    Function("isSupported") { () -> Bool in
      CHHapticEngine.capabilitiesForHardware().supportsHaptics
    }

    // Each event: time (ms from now), intensity and sharpness (0…1), and a duration (ms) for a
    // continuous rumble — without one it's a single sharp hit.
    Function("play") { (events: [[String: Double]]) in
      self.play(events)
    }

    OnDestroy {
      self.engine?.stop()
    }
  }

  private func makeEngine() -> CHHapticEngine? {
    guard CHHapticEngine.capabilitiesForHardware().supportsHaptics else { return nil }
    do {
      let engine = try CHHapticEngine()
      engine.playsHapticsOnly = true
      // Sleeps on its own when idle; started again before every pattern.
      engine.isAutoShutdownEnabled = true
      engine.resetHandler = { [weak self] in
        try? self?.engine?.start()
      }
      return engine
    } catch {
      return nil
    }
  }

  private func play(_ events: [[String: Double]]) {
    if engine == nil { engine = makeEngine() }
    guard let engine, !events.isEmpty else { return }

    let hapticEvents = events.map { event -> CHHapticEvent in
      let parameters = [
        CHHapticEventParameter(parameterID: .hapticIntensity, value: Float(event["intensity"] ?? 1)),
        CHHapticEventParameter(parameterID: .hapticSharpness, value: Float(event["sharpness"] ?? 0.5)),
      ]
      let time = (event["time"] ?? 0) / 1000
      if let duration = event["duration"], duration > 0 {
        return CHHapticEvent(eventType: .hapticContinuous, parameters: parameters, relativeTime: time, duration: duration / 1000)
      }
      return CHHapticEvent(eventType: .hapticTransient, parameters: parameters, relativeTime: time)
    }

    do {
      try engine.start()
      let pattern = try CHHapticPattern(events: hapticEvents, parameters: [])
      let player = try engine.makePlayer(with: pattern)
      try player.start(atTime: CHHapticTimeImmediate)
    } catch {
      // A haptic that can't play is never worth an error in the game.
    }
  }
}
