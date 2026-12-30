#!/bin/bash
# Local Apple Silicon build. Only copy the runtime and tracked application files.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ $# == 0 || ( $# == 1 && $1 == --app ) ]] || exit 2
[[ $(uname -sm) == "Darwin arm64" ]]
runtime="$(node -p 'process.execPath')"
license="$(dirname "$runtime")/../LICENSE"
[[ -s "$license" ]]
node -e 'const [major,minor]=process.versions.node.split(".").map(Number);if(major!==24||minor<12||process.arch!=="arm64")process.exit(1)'
codesign --verify --strict "$runtime"
if otool -L "$runtime" | tail -n +2 | grep -Ev '^[[:space:]]+/(usr/lib/|System/Library/)'; then
  echo "Use the standalone Node.js distribution." >&2
  exit 1
fi
version=$(node -p "require('./package.json').version")
mkdir -p dist
tmp=$(mktemp -d "$PWD/dist/mac.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
image="$tmp/image"
app="$image/Agent Pub.app"
bin="$app/Contents/MacOS"
res="$app/Contents/Resources"
archive=electron-v45.8.2-darwin-arm64.zip
sha=4b70082b29acbb746d1a0d4f20290ca7f988f2c07a29a2082b2b3b88bac79b1e
if [[ -n "${ELECTRON_ZIP:-}" ]]; then
  cp "$ELECTRON_ZIP" "$tmp/$archive"
else
  curl -q --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 20 --max-time 600 --retry 2 \
    "https://github.com/electron/electron/releases/download/v45.8.2/$archive" -o "$tmp/$archive"
fi
(cd "$tmp" && echo "$sha  $archive" | shasum -a 256 -c -)
ditto -x -k "$tmp/$archive" "$tmp/runtime"
mkdir -p "$image" "$tmp/AppIcon.iconset"
mv "$tmp/runtime/Electron.app" "$app"
mkdir -p "$res/app" "$res/server"
rm "$res/default_app.asar"
cp "$tmp/runtime/LICENSE" "$res/Electron-LICENSE.txt"
cp "$tmp/runtime/LICENSES.chromium.html" "$res/"
mv "$bin/Electron" "$bin/AgentPub"
cp macos/main.cjs "$res/app/"
echo "{\"name\":\"agent-pub\",\"productName\":\"Agent Pub\",\"version\":\"$version\",\"main\":\"main.cjs\"}" > "$res/app/package.json"
swift macos/Icon.swift "$tmp/AppIcon.iconset"
swiftc -target arm64-apple-macos13.5 macos/OCR.swift -o "$bin/LocalOCR"
codesign --force --sign - --timestamp=none "$bin/LocalOCR"
cp "$tmp/tray.png" "$res/app/"
iconutil -c icns "$tmp/AppIcon.iconset" -o "$res/AppIcon.icns"
cp "$runtime" "$bin/node"
cp "$license" "$res/Node-LICENSE.txt"
cp LICENSE "$res/LICENSE.txt"
git ls-files -z -- 'src/*.ts' 'apartment-five/*' 'web/*.js' web/index.html web/apartment.html web/style.css web/brand.png web/fish.jpg package.json | while IFS= read -r -d '' path; do
  [[ -f "$path" && ! -L "$path" ]]
  mkdir -p "$res/server/$(dirname "$path")"
  cp "$path" "$res/server/$path"
done
plist="$app/Contents/Info.plist"
plutil -remove ElectronAsarIntegrity "$plist"
plutil -replace CFBundleIdentifier -string dev.agentpub.desktop "$plist"
plutil -replace CFBundleExecutable -string AgentPub "$plist"
plutil -replace CFBundleIconFile -string AppIcon.icns "$plist"
for key in CFBundleName CFBundleDisplayName; do plutil -replace "$key" -string "Agent Pub" "$plist"; done
for key in CFBundleVersion CFBundleShortVersionString; do plutil -replace "$key" -string "$version" "$plist"; done
plutil -replace LSMinimumSystemVersion -string 13.5 "$plist"
plutil -lint "$app/Contents/Info.plist"
for nested in "$app"/Contents/Frameworks/*.framework "$app"/Contents/Frameworks/*.app; do
  codesign --force --sign - --timestamp=none "$nested"
done
codesign --force --sign - --timestamp=none "$app"
codesign --verify --deep --strict "$app"
if [[ $# == 1 ]]; then
  [[ ! -e "dist/Agent Pub.app" && ! -L "dist/Agent Pub.app" ]] || exit 1
  mv "$app" "dist/Agent Pub.app"
  exit 0
fi
ln -s /Applications "$image/Applications"
dest="dist/Agent-Pub-$version-arm64.dmg"
hdiutil create -quiet -volname "Agent Pub" -srcfolder "$image" -format UDZO -fs HFS+ "$tmp/AgentPub.dmg"
hdiutil verify -quiet "$tmp/AgentPub.dmg"
mv "$tmp/AgentPub.dmg" "$dest"
shasum -a 256 "$dest"
