#!/bin/bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
MACOS_DIR="$ROOT_DIR/macos"
RELEASE_DIR="$ROOT_DIR/release"
APP_NAME="蓝洞水族馆.app"
APP_BUNDLE="$RELEASE_DIR/$APP_NAME"
CONTENTS_DIR="$APP_BUNDLE/Contents"
MACOS_BIN_DIR="$CONTENTS_DIR/MacOS"
RESOURCES_DIR="$CONTENTS_DIR/Resources"
TMP_ICONSET="$MACOS_DIR/.build/AppIcon.iconset"

echo "1/4 构建前端资源..."
cd "$ROOT_DIR"
npm run build

echo "2/4 生成 macOS 应用图标..."
rm -rf "$MACOS_DIR/.build"
mkdir -p "$MACOS_DIR/.build"
swift "$MACOS_DIR/generate_icon.swift" "$TMP_ICONSET"
iconutil -c icns "$TMP_ICONSET" -o "$MACOS_DIR/.build/AppIcon.icns"

echo "3/4 编译原生 Swift 应用 (arm64)..."
rm -rf "$APP_BUNDLE"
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
cp "$MACOS_DIR/.build/AppIcon.icns" "$RESOURCES_DIR/AppIcon.icns"
cp -R "$ROOT_DIR/dist" "$RESOURCES_DIR/dist"

xattr -cr "$APP_BUNDLE"
codesign --force --deep --sign - "$APP_BUNDLE"
codesign --verify --verbose=2 "$APP_BUNDLE"

rm -rf "$MACOS_DIR/.build"

echo "✅ 构建完成：$APP_BUNDLE"
ls -lh "$APP_BUNDLE/Contents/MacOS/QuietGuard"
