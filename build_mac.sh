#!/bin/bash
# Builds a signed, notarized Wayline.dmg on a Mac.
#
# One-time setup (Terminal):
#   1. Check your signing identity:   security find-identity -v -p codesigning
#      Copy the "Developer ID Application: Your Name (TEAMID)" line.
#   2. Save notarization credentials in your keychain (uses an app-specific
#      password from appleid.apple.com):
#        xcrun notarytool store-credentials wayline-notary \
#          --apple-id you@example.com --team-id TEAMID
#
# Build:
#   DEVELOPER_ID="Developer ID Application: Your Name (TEAMID)" bash build_mac.sh
#
# Without DEVELOPER_ID it makes an unsigned build for testing on your own Mac.
set -euo pipefail
cd "$(dirname "$0")"

VERSION=3.3
PY=${PYTHON:-python3}
NOTARY_PROFILE=${NOTARY_PROFILE:-wayline-notary}
ID=${DEVELOPER_ID:-}

echo "Preparing Python ($($PY --version))"
$PY -m venv .venv-mac
source .venv-mac/bin/activate
python -m pip install --upgrade pip >/dev/null
python -m pip install pywebview==6.2.1 pyinstaller==6.22.3 pymobiledevice3==11.78.1

echo "Building Wayline.app"
rm -rf build dist
python -m PyInstaller --noconfirm --windowed --name Wayline \
  --icon wayline.icns \
  --osx-bundle-identifier com.zephyr.wayline \
  --add-data "ui:ui" \
  --collect-all webview --collect-all pymobiledevice3 --collect-all pmd_pytcp --collect-all pytun_pmd3 --collect-all pmd_net_addr --collect-all pmd_net_proto --collect-data pygnuutils --recursive-copy-metadata pymobiledevice3 --collect-all pyimg4 \
  app.py

APP=dist/Wayline.app
plutil -replace CFBundleShortVersionString -string "$VERSION" "$APP/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$VERSION" "$APP/Contents/Info.plist"
plutil -replace NSHumanReadableCopyright -string "Made by Zephyr. Free for everyone." "$APP/Contents/Info.plist"

if [ -n "$ID" ]; then
  echo "Signing with: $ID"
  # Python needs these with the hardened runtime that notarization requires
  cat > build/entitlements.plist <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>com.apple.security.cs.allow-unsigned-executable-memory</key><true/>
  <key>com.apple.security.cs.disable-library-validation</key><true/>
</dict></plist>
PLIST
  SIGN=(codesign --force --timestamp --options runtime --entitlements build/entitlements.plist --sign "$ID")
  # sign every Mach-O binary inside the bundle first, then the app itself
  find "$APP/Contents" -type f -print0 | while IFS= read -r -d '' f; do
    if file -b "$f" | grep -q "Mach-O"; then "${SIGN[@]}" "$f"; fi
  done
  "${SIGN[@]}" "$APP"
  codesign --verify --deep --strict --verbose=2 "$APP"
fi

echo "Making Wayline.dmg"
STAGE=$(mktemp -d)
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
DMG="dist/Wayline-$VERSION.dmg"
rm -f "$DMG"
hdiutil create -volname "Wayline $VERSION" -srcfolder "$STAGE" -ov -format UDZO "$DMG" >/dev/null
rm -rf "$STAGE"

if [ -n "$ID" ]; then
  codesign --force --timestamp --sign "$ID" "$DMG"
  echo "Sending to Apple for notarization (usually 2-10 minutes)"
  xcrun notarytool submit "$DMG" --keychain-profile "$NOTARY_PROFILE" --wait
  xcrun stapler staple "$DMG"
  echo "Checking Gatekeeper accepts it"
  spctl --assess --type open --context context:primary-signature --verbose=2 "$DMG"
  echo
  echo "Done: $(pwd)/$DMG is signed and notarized. Anyone can open it with no warnings."
else
  echo
  echo "Done: $(pwd)/$DMG (unsigned, for testing on this Mac only)."
fi
open dist 2>/dev/null || true
