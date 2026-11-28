import ExpoModulesCore
import Foundation

// iCloud key-value storage (NSUbiquitousKeyValueStore): a few kilobytes that follow the Apple ID
// to every device, with no sign-in screen. Used for the anonymous player account only, so a
// player who installs the game on a second iPhone or iPad finds the same account.
public class PairsICloudModule: Module {
  private var store: NSUbiquitousKeyValueStore { NSUbiquitousKeyValueStore.default }

  public func definition() -> ModuleDefinition {
    Name("PairsICloud")

    // Whether the device is signed in to iCloud (otherwise nothing syncs).
    Function("isAvailable") { () -> Bool in
      FileManager.default.ubiquityIdentityToken != nil
    }

    // The value for `key`. On a fresh install iCloud may not have delivered its data yet: then
    // waits for the first change from iCloud, up to `timeoutMs`, before answering.
    AsyncFunction("get") { (key: String, timeoutMs: Int, promise: Promise) in
      let store = self.store
      store.synchronize()
      if let value = store.string(forKey: key) {
        promise.resolve(value)
        return
      }
      guard timeoutMs > 0, FileManager.default.ubiquityIdentityToken != nil else {
        promise.resolve(nil)
        return
      }
      var observer: NSObjectProtocol?
      var settled = false
      let finish: () -> Void = {
        if settled { return }
        settled = true
        if let observer { NotificationCenter.default.removeObserver(observer) }
        promise.resolve(store.string(forKey: key))
      }
      observer = NotificationCenter.default.addObserver(
        forName: NSUbiquitousKeyValueStore.didChangeExternallyNotification,
        object: store,
        queue: .main
      ) { _ in finish() }
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(timeoutMs)) { finish() }
    }

    Function("set") { (key: String, value: String) in
      self.store.set(value, forKey: key)
      self.store.synchronize()
    }

    Function("remove") { (key: String) in
      self.store.removeObject(forKey: key)
      self.store.synchronize()
    }
  }
}
