# Wayline 3.3

![Wayline](docs/images/Wayline_promo_1_hero.png)

Made by Zephyr. Completely free for all users.

Runs on macOS and Windows. Sends test coordinates over USB to one foreground development app.

Wayline 3 sends test coordinates from Windows to one foreground development app over USB. No Pyto, administrator prompt, Apple ID in Wayline, or network server on the PC is needed. The iPhone app must include the receiver. Running the Windows executable alone cannot change an installed app.

## Add the receiver once

These instructions assume a native Swift app targeting iOS 16 or later. Use a Mac with Xcode or your existing iOS build service to build and sign it. The controller runs on Windows after installation.

1. In Xcode, add WaylineReceiver.swift and AppLocationSource.swift to your iOS app target. Enable target membership. Use DEBUG in the Debug active compilation conditions only.
2. Use one AppLocationSource for the feature under test. If your app already has a location abstraction, you can use WaylineReceiver.shared.$testLocation directly instead of adding the sample adapter.
3. Send normal, authorized fixes from your existing location provider to source.acceptRealFix(fix) on the main actor. Send nil when location becomes unavailable. Keep that provider running as usual. Observe source.location wherever the feature needs a position. Reading CLLocationManager directly will still produce the usual phone location.
4. Add a debug screen that uses the same source. For a quick SwiftUI smoke test, put the following in a view. The first test can run without location permission.

```swift
@StateObject private var source = AppLocationSource()

var body: some View {
    VStack {
        if let fix = source.location {
            Text("Latitude " + String(fix.coordinate.latitude))
        }
        #if DEBUG
        WaylineCheckView(source: source)
        #endif
    }
}
```

For an existing SwiftUI location provider named gps, you could attach the following modifier to a view that stays mounted for the life of the feature. Replace gps.$lastLocation with your actual publisher. Import Combine and Foundation.

```swift
.onReceive(gps.$lastLocation.receive(on: RunLoop.main)) { fix in
    source.acceptRealFix(fix)
}
```

For UIKit, retain the source on the main actor and use UIHostingController(rootView: WaylineCheckView(source: source)) in a DEBUG block. Subscribe to source.$location in the feature. Keep the subscription alive.

5. Build and install the signed Debug app. If your existing app already asks for location permission, the optional switch can share one recent authorized fix when the test starts. The receiver does not request location access itself.
6. Make a Release build as a separate check. With DEBUG absent, the receiver and its panel are excluded, and AppLocationSource passes normal fixes through.

## Run a test from Windows

1. Plug in the unlocked phone and open Wayline. Check the device button at the bottom. If no device appears, verify pairing in Apple Devices for Windows and click Refresh.
2. Open the debug screen on the phone. Tap Start Wayline. The code lasts three minutes. Only start it when you intend to link. Keep this app in the foreground.
3. Click the phone button in Wayline, select the USB entry, enter the code and click Link test. If you mistype the code, tap Start Wayline again to get a new one. Check the app identifier in the phone panel after linking.
4. In Explore, enter 51.51000, -0.09000. Check that Feature input and your feature both receive that coordinate. Move with Joystick, use a route, or import GPX. Wayline sends the current point approximately four times per second while linked. The app supplies a CLLocation with latitude, longitude and a timestamp. This doesn't simulate heading, altitude, or speed sensor readings.
5. Clear removes the test fix and keeps the link open. End test closes it. The app returns to its current normal fix, or nil if none is available. The receiver also clears on backgrounding, loss of connection or an eight-second timeout. For a new session, start again on the phone.

## Privacy and scope

The receiver uses a loopback-only TCP listener on the phone, port 49737, and a short session code. The desktop uses Apple USB multiplexing. Use a trusted PC. Test locations are ordinary values delivered to your code. Other apps, system location services and built-in map user-location indicators are unaffected.

Sharing the starting point is optional. It must be a valid fix no older than 60 seconds within the map bounds. A planned route takes priority over a supplied starting point. Use Clear and then iPhone start to place the marker there. Loading tiles reveals the displayed area to OpenStreetMap or Esri. Online search and routing send queries and stops to Nominatim and routing.openstreetmap.de respectively. Favourites, recent clicks and theme share Wayline 2's local library in %APPDATA%\Wayline. Avoid saving edits in both versions at once.

## Change your iPhone's location (new in 3.3)

1. On the iPhone, turn on **Developer Mode** (Settings › Privacy & Security › Developer Mode) and restart.
2. Plug it in by USB, unlock it and tap Trust.
3. In Wayline, click the phone button and press **Start on iPhone**. The first start downloads and mounts Apple's developer disk image, which needs internet and takes about a minute.
4. Click the map, plan a route or use the joystick. The whole phone follows.
5. **Stop** (or closing Wayline) returns the phone to its real GPS.

This uses Apple's developer location simulation, the same feature as Xcode's Simulate Location, through pymobiledevice3's userspace tunnel. No admin rights, no extra software. It changes the location every app sees, including Find My, so anyone you share your location with sees the simulated one while it's on.

## What's new in 3.2

- Setup guide on first launch (Settings › Help › Run setup guide to see it again).
- Warning in the middle of the screen when no iPhone is connected, with a Continue in preview option.
- News page in the left rail, plus an update card in the bottom-right corner for 60 seconds that then shrinks to a small button.
- Bigger Settings: accent colours, map style, follow and stop-number options, notification and warning switches, clear history, reset settings, and About (made by Zephyr, completely free for all users).
- Progress circle removed from the bottom bar.

## What's new in 3.1

- New look: green accent, rounded pill buttons, W logo and icon. Same layout as before.
- Pause at each stop (10 s, 30 s or 1 min) on Two-spot and Multi-spot routes.
- GPS drift (3, 10 or 25 m): the position sent to the app wanders smoothly like a real fix.
- Speed variation: speed swings gently around the chosen value.
- Undo last stop (Z), Reverse route, Copy position (C).
- Jog preset (10 km/h), trip stepper, send rate setting (1, 2, 4 or 10 fixes a second).
- Bottom bar shows route length, distance done, time left, elapsed time, current leg and a progress ring.
- macOS support: library stored in ~/Library/Application Support/Wayline.

## Windows installer

`installer.nsi` builds Wayline-3.2-Setup.exe with NSIS (`makensis installer.nsi`). Build the app first with PyInstaller using `--onedir` so `dist\Wayline` exists. It installs per user to %LOCALAPPDATA%\Programs\Wayline with Start menu and Desktop shortcuts and an entry in Apps for uninstalling.

## Mac build (.dmg)

On a Mac with Python 3.12 and Xcode command line tools:

1. Find your signing identity: `security find-identity -v -p codesigning` (the "Developer ID Application" line).
2. Once, save notarization credentials: `xcrun notarytool store-credentials wayline-notary --apple-id you@example.com --team-id TEAMID` (it asks for an app-specific password from appleid.apple.com).
3. Build: `DEVELOPER_ID="Developer ID Application: Your Name (TEAMID)" bash build_mac.sh`

You get dist/Wayline-3.2.dmg, signed with your Developer ID, notarized by Apple and stapled, so it opens on any Mac with no warnings. Without DEVELOPER_ID the script makes an unsigned build for testing. On macOS no Apple Devices app is needed; plug in the iPhone, unlock it and tap Trust.

## Both builds from GitHub

Push this folder to a GitHub repository and run the Build Wayline workflow under Actions. It produces Wayline.dmg (macOS runner) and Wayline.exe (Windows runner) as downloadable artifacts.

## Windows rebuild

Extract the source archive. Install Python 3.12 x64 with the Windows launcher. Close the Desktop copy of Wayline 3 and run build.bat. The script creates an isolated environment, builds dist\Wayline.exe and copies it to the Desktop. The iOS files are built separately in your own app.

## Validation

Windows device detection was tested with a paired iPhone 17 Pro. A local stand-in for the app tested the code exchange, app identifier, starting fix, updates, reset and stop. The iOS source was syntax checked only. The actual app project, iOS compilation and on-device session were unavailable during packaging.

