#if DEBUG && os(iOS)
import Foundation
import Combine
import CoreLocation
import SwiftUI
import UIKit
import Network

/// Feed this object's testLocation into your app's own location provider.
/// There are no changes to CLLocationManager or to other processes.
@MainActor
final class WaylineReceiver: ObservableObject {
    static let shared = WaylineReceiver()
    @Published private(set) var testLocation: CLLocation?
    @Published private(set) var code = ""
    @Published private(set) var message = "Using the app’s normal location"
    @Published private(set) var running = false

    private var listener: NWListener?
    private var client: NWConnection?
    private var input = Data()
    private var authenticated = false
    private var hello = Data()
    private var expiry: Task<Void, Never>?
    private var watchdog: Task<Void, Never>?
    private var backgroundObserver: AnyCancellable?

    private init() {
        backgroundObserver = NotificationCenter.default.publisher(
            for: UIApplication.didEnterBackgroundNotification
        ).sink { [weak self] _ in
            Task { @MainActor in self?.stop() }
        }
    }

    func start(sharing fix: CLLocation? = nil) {
        stop()
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: 49737)
        params.allowLocalEndpointReuse = true
        let appID = Bundle.main.bundleIdentifier ?? "Development app"
        var reply: [String: Any] = ["wayline": 3, "app": appID]
        if let fix, fix.horizontalAccuracy >= 0,
           abs(fix.timestamp.timeIntervalSinceNow) <= 60,
           CLLocationCoordinate2DIsValid(fix.coordinate),
           abs(fix.coordinate.latitude) <= 85 {
            reply["base"] = [fix.coordinate.latitude, fix.coordinate.longitude]
        }
        do {
            hello = try JSONSerialization.data(withJSONObject: reply)
            hello.append(10)
            let server = try NWListener(using: params)
            listener = server
            running = true
            message = "Opening USB test connection…"
            server.stateUpdateHandler = { [weak self, weak server] state in
                Task { @MainActor in
                    guard let self, let server, self.listener === server else { return }
                    switch state {
                    case .ready:
                        guard self.code.isEmpty, !self.authenticated else { return }
                        self.code = String(Int.random(in: 100000...999999))
                        self.message = "Enter this code in Wayline within 3 minutes"
                    case .failed(_):
                        self.stop()
                        self.message = "Cannot open test port. Close another Wayline session and retry."
                    default: break
                    }
                }
            }
            server.newConnectionHandler = { [weak self, weak server] connection in
                Task { @MainActor in
                    guard let self, let server, self.listener === server,
                          self.client == nil, !self.code.isEmpty else {
                        connection.cancel()
                        return
                    }
                    self.client = connection
                    connection.start(queue: .main)
                    self.armTimeout()
                    self.receive(connection)
                }
            }
            server.start(queue: .main)
            expiry = Task { @MainActor [weak self] in
                do { try await Task.sleep(nanoseconds: 180_000_000_000) } catch { return }
                guard let self, !self.authenticated else { return }
                self.stop()
                self.message = "Code expired. Start again."
            }
        } catch {
            stop()
            message = "Cannot open the test connection."
        }
    }

    func stop() {
        expiry?.cancel()
        watchdog?.cancel()
        listener?.cancel()
        client?.cancel()
        listener = nil
        client = nil
        authenticated = false
        input.removeAll()
        hello.removeAll()
        code = ""
        running = false
        testLocation = nil
        message = "Using the app’s normal location"
    }

    private func armTimeout() {
        watchdog?.cancel()
        watchdog = Task { @MainActor [weak self] in
            do { try await Task.sleep(nanoseconds: 8_000_000_000) } catch { return }
            self?.stop()
        }
    }

    private func receive(_ connection: NWConnection) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 512) {
            [weak self, weak connection] data, _, done, error in
            Task { @MainActor in
                guard let self, let connection, self.client === connection else { return }
                if let data {
                    self.input.append(data)
                    while let end = self.input.firstIndex(of: 10) {
                        let line = Data(self.input.prefix(upTo: end))
                        self.input.removeSubrange(...end)
                        guard line.count <= 192, self.process(line, from: connection) else {
                            self.stop()
                            return
                        }
                    }
                }
                if done || error != nil || self.input.count > 192 {
                    self.stop()
                } else {
                    self.receive(connection)
                }
            }
        }
    }

    private func process(_ line: Data, from connection: NWConnection) -> Bool {
        if !authenticated {
            guard line == Data("WAYLINE3 \(code)".utf8) else { return false }
            authenticated = true
            expiry?.cancel()
            listener?.cancel()
            listener = nil
            code = ""
            message = "Connected. Waiting for a marker."
            connection.send(content: hello, completion: .idempotent)
            hello.removeAll()
        } else {
            if line == Data("\"reset\"".utf8) {
                if testLocation != nil {
                    testLocation = nil
                    message = "Connected. Using the app’s normal location."
                }
            } else {
                guard let pair = try? JSONDecoder().decode([Double].self, from: line),
                      pair.count == 2, abs(pair[0]) <= 85, abs(pair[1]) <= 180 else {
                    return false // Includes the explicit stop message.
                }
                testLocation = CLLocation(latitude: pair[0], longitude: pair[1])
                if message != "Wayline test location active" {
                    message = "Wayline test location active"
                }
            }
            connection.send(content: Data("ok\n".utf8), completion: .idempotent)
        }
        armTimeout()
        return true
    }
}

/// Add this panel to a debug screen. Pass an already authorized real fix only
/// if you want to offer the user a one-time start-location sharing option.
@MainActor
struct WaylinePanel: View {
    @ObservedObject private var receiver = WaylineReceiver.shared
    @State private var share = false
    var realFix: CLLocation? = nil

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Wayline").font(.headline)
            Text(receiver.message)
            if !receiver.code.isEmpty {
                Text(receiver.code).font(.largeTitle.monospacedDigit())
            }
            if let point = receiver.testLocation {
                Text(String(format: "%.6f, %.6f", point.coordinate.latitude,
                            point.coordinate.longitude)).monospacedDigit()
            }
            if receiver.running {
                Button("End Wayline test") { receiver.stop() }
            } else {
                if realFix != nil {
                    Toggle("Share one starting point with this PC", isOn: $share)
                }
                Button("Start Wayline") {
                    receiver.start(sharing: share ? realFix : nil)
                    share = false
                }
            }
        }
        .padding()
    }
}
#endif
