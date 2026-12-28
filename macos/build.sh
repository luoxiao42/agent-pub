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
mkdir -p "$bin" "$res/server" "$tmp/AppIcon.iconset"
swiftc -target arm64-apple-macos13.5 -O macos/Launcher.swift -o "$bin/AgentPub"
swift macos/Icon.swift "$tmp/AppIcon.iconset"
iconutil -c icns "$tmp/AppIcon.iconset" -o "$res/AppIcon.icns"
cp "$runtime" "$bin/node"
cp "$license" "$res/Node-LICENSE.txt"
cp LICENSE "$res/LICENSE.txt"
git ls-files -z -- 'src/*.ts' 'web/*.js' web/index.html web/style.css package.json | while IFS= read -r -d '' path; do
  [[ -f "$path" && ! -L "$path" ]]
  mkdir -p "$res/server/$(dirname "$path")"
  cp "$path" "$res/server/$path"
done
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>dev.agentpub.desktop</string>
<key>CFBundleExecutable</key><string>AgentPub</string>
<key>CFBundleName</key><string>Agent Pub</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleIconFile</key><string>AppIcon</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
<key>LSMinimumSystemVersion</key><string>13.5</string>
<key>LSUIElement</key><true/>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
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
