#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
IOS_DIR="$ROOT_DIR/ios"
RELEASE_DIR="$ROOT_DIR/release/蓝洞水族馆-iPadOS"

echo "1/5 构建前端生产资源..."
cd "$ROOT_DIR"
npm run build

echo "2/5 同步前端资源至 ios/Web 并生成 iOS/iPadOS 图标与 Xcode 工程..."
rm -rf "$IOS_DIR/Web"
mkdir -p "$IOS_DIR/Web"
cp -R "$ROOT_DIR/dist/." "$IOS_DIR/Web/"

swift "$IOS_DIR/generate_ios_icon.swift" "$IOS_DIR/Assets.xcassets"
python3 "$IOS_DIR/generate_xcodeproj.py" "$IOS_DIR"

# Stage build products in /tmp to avoid Desktop iCloud xattr issues during compilation
TMP_BUILD="$(mktemp -d /tmp/bluehole-ios.XXXXXX)"
trap 'rm -rf "$TMP_BUILD"' EXIT

echo "3/5 编译 iPadOS / iOS 模拟器原生应用 (iphonesimulator)..."
xcodebuild \
  -project "$IOS_DIR/BlueHoleAquarium.xcodeproj" \
  -target BlueHoleAquarium \
  -configuration Release \
  -sdk iphonesimulator \
  ARCHS=arm64 \
  ONLY_ACTIVE_ARCH=YES \
  CONFIGURATION_BUILD_DIR="$TMP_BUILD/sim" \
  SYMROOT="$TMP_BUILD/sym" \
  OBJROOT="$TMP_BUILD/obj" \
  CODE_SIGNING_ALLOWED=NO \
  -quiet \
  build

echo "4/5 编译 iPadOS / iOS 真机应用包 (iphoneos arm64 -> .ipa)..."
xcodebuild \
  -project "$IOS_DIR/BlueHoleAquarium.xcodeproj" \
  -target BlueHoleAquarium \
  -configuration Release \
  -sdk iphoneos \
  ARCHS=arm64 \
  CONFIGURATION_BUILD_DIR="$TMP_BUILD/device" \
  SYMROOT="$TMP_BUILD/sym-dev" \
  OBJROOT="$TMP_BUILD/obj-dev" \
  CODE_SIGNING_ALLOWED=NO \
  CODE_SIGNING_REQUIRED=NO \
  -quiet \
  build

mkdir -p "$TMP_BUILD/ipa-stage/Payload"
ditto --norsrc "$TMP_BUILD/device/BlueHoleAquarium.app" "$TMP_BUILD/ipa-stage/Payload/BlueHoleAquarium.app"
(cd "$TMP_BUILD/ipa-stage" && zip -rq "$TMP_BUILD/蓝洞水族馆-iPadOS-unsigned.ipa" Payload)

echo "5/5 输出 iPadOS / iOS 发行产物至 release/蓝洞水族馆-iPadOS/..."
rm -rf "$RELEASE_DIR"
mkdir -p "$RELEASE_DIR"
ditto --norsrc "$TMP_BUILD/sim/BlueHoleAquarium.app" "$RELEASE_DIR/蓝洞水族馆-iPad模拟器.app"
cp "$TMP_BUILD/蓝洞水族馆-iPadOS-unsigned.ipa" "$RELEASE_DIR/蓝洞水族馆-iPadOS-unsigned.ipa"

cat > "$RELEASE_DIR/安装说明-iPad与iPhone.txt" <<'TXT'
蓝洞水族馆 · Blue Hole Focus（iPadOS / iOS 原生版）
======================================================

包含内容：
1. 蓝洞水族馆-iPadOS-unsigned.ipa —— 适用于 iPad / iPhone (arm64, iOS/iPadOS 16.0+) 的原生安装包
2. 蓝洞水族馆-iPad模拟器.app —— 可直接在 Mac Xcode iPad 模拟器中安装运行
3. 完整 Xcode 工程源码：../../ios/BlueHoleAquarium.xcodeproj

安装到真机 iPad / iPhone 的两种方式：

【方式一：使用 Xcode 直接装入真机 iPad（最推荐，只需免费 Apple ID）】
1. 用数据线将 iPad 连接到 Mac，并在 iPad 上点击「信任此电脑」。
2. 双击打开项目目录中的 ios/BlueHoleAquarium.xcodeproj。
3. 在左侧点击 BlueHoleAquarium 工程 → Signing & Capabilities → Team 选择您的免费 Apple ID，并将 Bundle Identifier 改为唯一值（例如 com.你的名字.bluehole）。
4. 顶部设备栏选择您的 iPad，点击左上角 ▶ 运行，即可约 20 秒内安装并启动！
5. 首次打开如提示「未受信任的开发者」，在 iPad「设置 → 通用 → VPN 与设备管理」中点击信任即可。

【方式二：使用 Sideloadly / AltStore / TrollStore 侧载 IPA】
- 将本目录内的「蓝洞水族馆-iPadOS-unsigned.ipa」拖入 Sideloadly / AltStore，输入 Apple ID 签名即可安装到 iPad / iPhone。

核心特性：
- 双运行模式一键切换：「安静模式」（教室噪音实时监测，安静聚鱼、噪音惊吓扣分）与「专注模式」（纯净沉浸专注计时软件，无需麦克风、不受环境噪音影响）。
- 专为 iPad 横屏/竖屏与刘海安全区适配，自动保持屏幕常亮，非常适合放在桌边做沉浸式专注水族箱。
- 内置原生 AVAudioEngine 实时声压监测（绝不录音或上传），支持点击鱼类查看维基百科简介（内置 Safari 视图一键阅读）。
TXT

echo "✅ iPadOS / iOS 原生版构建完成："
ls -lh "$RELEASE_DIR"
