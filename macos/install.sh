#!/bin/bash
# Run from a fresh Git clone. No sudo, package manager, or global Node install.
set -euo pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
unset NODE_OPTIONS NODE_PATH
cd "$(dirname "$0")/.."
fail() { echo "$*" >&2; exit 1; }
[[ $# == 0 || ( $# == 1 && $1 == --build-only ) ]] || fail 'Usage: bash macos/install.sh [--build-only]'
[[ $(uname -sm) == 'Darwin arm64' ]] || fail '需要 Apple 芯片 Mac 和原生 arm64 终端。'
os=$(sw_vers -productVersion)
major=${os%%.*}
minor=${os#*.}
(( major > 13 || (major == 13 && ${minor%%.*} >= 5) )) || fail '需要 macOS 13.5 或更高版本。'
xcrun --find swiftc >/dev/null || fail '请先安装 Xcode Command Line Tools。'
[[ $(git rev-parse --show-toplevel) == "$(pwd -P)" ]] || fail '请从独立的 Git 克隆目录运行。'
changes=$(git status --porcelain)
[[ -z "$changes" ]] || fail '工作区有改动。请另建一个干净的克隆目录。'
target="$HOME/Applications/Agent Pub.app"
if [[ $# == 0 ]]; then
  for path in "$target" "/Applications/Agent Pub.app"; do
    [[ ! -e "$path" && ! -L "$path" ]] || fail '已安装 Agent Pub，未覆盖。需要单独构建请用 --build-only。'
  done
fi
[[ ! -L dist && ! -e "dist/Agent Pub.app" && ! -L "dist/Agent Pub.app" ]] || fail '已有构建输出，请换用新克隆目录。'
tmp=$(mktemp -d "${TMPDIR:-/tmp}/agent-pub-node.XXXXXXXX")
trap 'rm -rf "$tmp"' EXIT
# Update the version and its digest together from the official Node release.
name=node-v24.24.0-darwin-arm64
sha=a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14
echo '正在下载并校验 Node.js 24.24.0（仅用于本次构建和应用内运行）…'
curl -q --fail --silent --show-error --proto '=https' --connect-timeout 15 --max-time 240 --retry 2 \
  "https://nodejs.org/dist/v24.24.0/$name.tar.gz" -o "$tmp/node.tar.gz"
(cd "$tmp" && echo "$sha  node.tar.gz" | shasum -a 256 -c -)
tar -xzf "$tmp/node.tar.gz" -C "$tmp" "$name/bin/node" "$name/LICENSE"
codesign --verify --strict "$tmp/$name/bin/node"
export PATH="$tmp/$name/bin:$PATH"
node scripts/check-public.mjs
bash macos/build.sh --app
if [[ $# == 0 ]]; then
  mkdir -p "$HOME/Applications"
  mv -n 'dist/Agent Pub.app' "$target"
  [[ ! -e 'dist/Agent Pub.app' ]] || fail '未能安装，目标位置已被占用。'
  codesign --verify --deep --strict "$target"
  echo "已安装到 $target"
else
  echo '已生成 dist/Agent Pub.app，未安装。'
fi
