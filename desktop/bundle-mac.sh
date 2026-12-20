#!/bin/sh
# A macOS bundle of an app (compiler plan 0053, U5): bundle-mac.sh <out-dir>
# <engine> <App> <Title> [feed publicKey version]. The bundle opens the
# app on the engine, its links reasonr-<app>:// open its screens, its
# notifications are the system's; signed ad hoc unless SIGN_IDENTITY names
# a Developer ID.
set -eu
out=$1 engine=$2 app=$3 title=$4 feed=${5:-} key=${6:-} version=${7:-0.0.0}
here=$(cd "$(dirname "$0")" && pwd)
scheme=reasonr-$(echo "$app" | tr '[:upper:]' '[:lower:]')
cat > "$here/desktop.json" <<JSON
{ "engine": "$engine", "app": "$app", "title": "$title", "feed": "$feed", "publicKey": "$key", "version": "$version" }
JSON
bundle="$out/$title.app"
rm -rf "$bundle"
mkdir -p "$bundle/Contents/MacOS" "$bundle/Contents/Resources"
(cd "$here" && CGO_ENABLED=1 CGO_LDFLAGS="-mmacosx-version-min=13.0" MACOSX_DEPLOYMENT_TARGET=13.0 go build -ldflags "-s -w" -o "$bundle/Contents/MacOS/reasonr-desktop" .)
printf '{\n  "engine": "",\n  "app": "",\n  "title": "ReasonR"\n}\n' > "$here/desktop.json"
cat > "$bundle/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>dev.reasonr.desktop.$(echo "$app" | tr '[:upper:]' '[:lower:]')</string>
  <key>CFBundleName</key><string>$title</string>
  <key>CFBundleDisplayName</key><string>$title</string>
  <key>CFBundleExecutable</key><string>reasonr-desktop</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$version</string>
  <key>CFBundleVersion</key><string>$version</string>
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>CFBundleURLTypes</key><array><dict>
    <key>CFBundleURLName</key><string>$title</string>
    <key>CFBundleURLSchemes</key><array><string>$scheme</string></array>
  </dict></array>
</dict></plist>
PLIST
codesign --force --deep -s "${SIGN_IDENTITY:--}" "$bundle"
echo "$bundle"
