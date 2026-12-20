#!/bin/bash
# Builds Wayline.app and Wayline.dmg on a Mac. Run from this folder:  bash build_mac.sh
set -euo pipefail
cd "$(dirname "$0")"

PY=${PYTHON:-python3}
echo "Preparing Python ($($PY --version))"
$PY -m venv .venv-mac
source .venv-mac/bin/activate
echo "Installing dependencies"
python -m pip install --upgrade pip >/dev/null
python -m pip install pywebview==6.2.1 pyinstaller==6.22.3 pymobiledevice3==11.78.1

echo "Building Wayline.app"
rm -rf build dist
python -m PyInstaller --noconfirm --windowed --name Wayline \
  --icon wayline.icns \
  --osx-bundle-identifier com.wayline.desktop \
  --add-data "ui:ui" \
  --collect-all webview --copy-metadata pymobiledevice3 --collect-data pygnuutils \
  app.py

echo "Making Wayline.dmg"
STAGE=$(mktemp -d)
cp -R dist/Wayline.app "$STAGE/"
ln -s /Applications "$STAGE/Applications"
rm -f dist/Wayline.dmg
hdiutil create -volname Wayline -srcfolder "$STAGE" -ov -format UDZO dist/Wayline.dmg >/dev/null
rm -rf "$STAGE"

echo
echo "Done: $(pwd)/dist/Wayline.dmg"
open dist 2>/dev/null || true
