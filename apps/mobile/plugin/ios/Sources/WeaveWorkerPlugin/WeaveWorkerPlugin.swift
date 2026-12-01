import BareKit
import Capacitor
import Foundation
import Security
import UIKit

/// Runs the phone app's worker (worklet/main.ts, packed into
/// public/worklet.ios.bundle) on Bare and carries its lines: post() sends one
/// to it, and each line it writes arrives in the WebView as a "message" event.
/// Going to the background suspends the worker; coming back resumes it.
@objc(WeaveWorkerPlugin)
public class WeaveWorkerPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WeaveWorkerPlugin"
    public let jsName = "WeaveWorker"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "post", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hold", returnType: CAPPluginReturnPromise)
    ]

    private var worklet: BareWorklet?
    private var ipc: BareIPC?
    private var partial = Data()
    private var outbox: [Data] = []
    private var writing = false
    /// IPC callbacks come on bare-kit's own queue; everything here goes through this one.
    private let queue = DispatchQueue(label: "app.weave.worker")

    /// This device's key for the worker's home: made once, kept in the Keychain for this device only. It can be read
    /// once the phone was unlocked after starting, so a message can wake the app while the screen is locked.
    private static func deviceKey() -> Data? {
        let item: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "app.weave.home", kSecAttrAccount as String: "device-key"]
        var found: CFTypeRef?
        let read = SecItemCopyMatching(item.merging([kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]) { $1 } as CFDictionary, &found)
        if read == errSecSuccess, let key = found as? Data, key.count == 32 { return key }
        guard read == errSecItemNotFound else {
            CAPLog.print("WeaveWorker: the Keychain didn't give the device's key (\(read))")
            return nil
        }
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
        let key = Data(bytes)
        let added = SecItemAdd(item.merging([kSecValueData as String: key, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]) { $1 } as CFDictionary, nil)
        guard added == errSecSuccess else {
            CAPLog.print("WeaveWorker: the Keychain didn't take the device's key (\(added))")
            return nil
        }
        return key
    }

    override public func load() {
        guard let url = Bundle.main.url(forResource: "worklet.ios", withExtension: "bundle", subdirectory: "public"),
              let source = try? Data(contentsOf: url),
              let worklet = BareWorklet(configuration: nil)
        else {
            CAPLog.print("WeaveWorker: the worker's bundle is missing")
            return
        }
        // The name's extension tells Bare that this is a bundle.
        worklet.start("/worklet.bundle", source: source, arguments: [])
        guard let ipc = BareIPC(worklet: worklet) else { return }
        self.worklet = worklet
        self.ipc = ipc
        ipc.readable = { [weak self] _ in self?.queue.async { self?.drain() } }

        // First: where the worker keeps its file (the phone's key and its computer).
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("weave").path
        // And the key of this device that seals the home's key: in the Keychain, never in a backup or on another device.
        var first: [String: Any] = ["op": "start", "dir": dir]
        if let key = WeaveWorkerPlugin.deviceKey() { first["deviceKey"] = key.base64EncodedString() }
        let start = try? JSONSerialization.data(withJSONObject: first)
        send((start ?? Data()) + Data("\n".utf8))

        let center = NotificationCenter.default
        // A weave: link tapped in another app opens this one (Info.plist names the scheme): it goes to the screens,
        // kept until they listen when it was the link that started the app.
        center.addObserver(forName: .capacitorOpenURL, object: nil, queue: nil) { [weak self] notification in
            guard let opened = notification.object as? [String: Any], let url = opened["url"] as? URL, url.scheme == "weave" else { return }
            self?.notifyListeners("link", data: ["url": url.absoluteString], retainUntilConsumed: true)
        }
        // And a link to Weave's website that iOS gives the app instead of Safari (App.entitlements names the site, and
        // the site names the app): someone's link to join, https://web.martl.io/j/….
        center.addObserver(forName: .capacitorOpenUniversalLink, object: nil, queue: nil) { [weak self] notification in
            guard let opened = notification.object as? [String: Any], let url = opened["url"] as? URL, url.scheme == "https" else { return }
            self?.notifyListeners("link", data: ["url": url.absoluteString], retainUntilConsumed: true)
        }
        center.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: nil) { [weak self] _ in self?.worklet?.suspend() }
        center.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil) { [weak self] _ in self?.worklet?.resume() }
    }

    @objc func post(_ call: CAPPluginCall) {
        guard let message = call.getString("message"), ipc != nil else {
            call.reject(ipc == nil ? "the worker didn't start" : "nothing to send")
            return
        }
        send(Data((message + "\n").utf8))
        call.resolve()
    }

    /// Android keeps the worker running under a room's browser tab; here the
    /// browser opens inside the app, which stays in front, so nothing to do.
    @objc func hold(_ call: CAPPluginCall) {
        call.resolve()
    }

    /// Whole lines from the worker, each to the WebView.
    private func drain() {
        guard let ipc else { return }
        while let data = ipc.read() {
            if data.isEmpty {
                // The worker closed its end.
                ipc.readable = nil
                return
            }
            partial.append(data)
            while let end = partial.firstIndex(of: UInt8(ascii: "\n")) {
                let line = String(decoding: partial[partial.startIndex..<end], as: UTF8.self)
                partial.removeSubrange(partial.startIndex...end)
                notifyListeners("message", data: ["message": line])
            }
        }
    }

    /// Writes go out one at a time: a write may be partial and finish later.
    private func send(_ data: Data) {
        queue.async {
            self.outbox.append(data)
            if !self.writing { self.next() }
        }
    }

    private func next() {
        guard let ipc, !outbox.isEmpty else {
            writing = false
            return
        }
        writing = true
        ipc.write(outbox.removeFirst()) { [weak self] error in
            if let error { CAPLog.print("WeaveWorker: couldn't write to the worker: \(error)") }
            self?.queue.async { self?.next() }
        }
    }
}
