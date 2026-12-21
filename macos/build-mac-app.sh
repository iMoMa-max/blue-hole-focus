#!/bin/bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
MACOS_DIR="$ROOT_DIR/macos"
RELEASE_DIR="$ROOT_DIR/release"
APP_NAME="蓝洞水族馆.app"
APP_BUNDLE="$RELEASE_DIR/$APP_NAME"

# Assemble and codesign in /tmp so iCloud Desktop FileProvider extended attributes
# never cause `codesign: resource fork, Finder information, or similar detritus not allowed`.
STAGE_DIR="$(mktemp -d "${TMPDIR:-/tmp}/bluehole-build.XXXXXX")"
trap 'rm -rf "$STAGE_DIR"' EXIT

STAGE_APP="$STAGE_DIR/$APP_NAME"
CONTENTS_DIR="$STAGE_APP/Contents"
MACOS_BIN_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
TMP_ICONSET="$STAGE_DIR/AppIcon.iconset"

echo "1/4 构建前端资源..."
cd "$ROOT_DIR"
npm run build

echo "2/4 生成 macOS 应用图标..."
swift "$MACOS_DIR/generate_icon.swift" "$TMP_ICONSET"
iconutil -c icns "$TMP_ICONSET" -o "$STAGE_DIR/AppIcon.icns"

echo "3/4 编译原生 Swift 应用 (arm64)..."
mkdir -p "$MACOS_BIN_DIR" "$RESOURCES_DIR"

swiftc -O \
  -target arm64-apple-macosx13.0 \
  -framework Cocoa \
  -framework WebKit \
  -framework AVFoundation \
  -framework CoreAudio \
  -framework CoreMedia \
  -framework AudioToolbox \
  "$MACOS_DIR/Sources/main.swift" \
  -o "$MACOS_BIN_DIR/QuietGuard"

echo "4/4 组装并签名 $APP_NAME..."
cp "$MACOS_DIR/Info.plist" "$CONTENTS_DIR/Info.plist"
cp "$STAGE_DIR/AppIcon.icns" "$RESOURCES_DIR/AppIcon.icns"
cp -R "$ROOT_DIR/dist" "$RESOURCES_DIR/dist"

xattr -cr "$STAGE_APP"
codesign --force --deep --sign - "$STAGE_APP"
codesign --verify --verbose=2 "$STAGE_APP"

mkdir -p "$RELEASE_DIR"
rm -rf "$APP_BUNDLE"
ditto --norsrc "$STAGE_APP" "$APP_BUNDLE"

echo "✅ 构建完成：$APP_BUNDLE"
ls -lh "$APP_BUNDLE/Contents/MacOS/QuietGuard"
