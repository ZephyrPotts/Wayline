#if os(iOS)
import CoreLocation
import Combine
import SwiftUI

/// Optional adapter. Send the normal authorized updates to acceptRealFix.
/// Observe location in the feature that you want to test.
@MainActor
final class AppLocationSource: ObservableObject {
    @Published private(set) var realFix: CLLocation?
    @Published private(set) var location: CLLocation?

    init() {
        #if DEBUG
        $realFix.combineLatest(WaylineReceiver.shared.$testLocation)
            .map { real, test in test ?? real }
            .assign(to: &$location)
        #else
        $realFix.assign(to: &$location)
        #endif
    }

    func acceptRealFix(_ fix: CLLocation?) {
        realFix = fix
    }
}

#if DEBUG
/// This screen also works without location permission, using only the test feed.
/// Use the same source instance in the feature under test and on this screen.
@MainActor
struct WaylineCheckView: View {
    @ObservedObject var source: AppLocationSource

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                WaylinePanel(realFix: source.realFix)
                Divider()
                Text("Feature input").font(.headline)
                if let fix = source.location {
                    Text(String(format: "%.6f, %.6f", fix.coordinate.latitude,
                                fix.coordinate.longitude)).monospacedDigit()
                } else {
                    Text("Waiting for a location")
                }
            }
            .padding()
        }
    }
}
#endif
#endif
